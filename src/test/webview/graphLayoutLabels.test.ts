import * as assert from 'assert';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const graphLayout = require('../../../media/graph-layout') as {
  resolveLabelPlacements(
    nodes: LabelNode[],
    positions: Map<string, Point>,
    radiusByNode?: Map<string, number>,
    options?: { emphasizedNodeId?: string, bandByNode?: Map<string, number> }
  ): Map<string, Placement>;
  estimateLabelWidth(text: string): number;
  LABEL_LINE_HEIGHT: number;
  LABEL_MAX_OFFSET: number;
};

/** Radius the placer assumes when the caller supplies none. */
const FALLBACK_RADIUS = 6;

interface LabelNode { id: string; label?: string; inDegree?: number; outDegree?: number; }
interface Point { x: number; y: number; }
interface Placement { y: number; visible: boolean; emphasized: boolean; }

const { resolveLabelPlacements, estimateLabelWidth, LABEL_LINE_HEIGHT, LABEL_MAX_OFFSET } = graphLayout;

function node(id: string, inDegree = 0, outDegree = 0): LabelNode {
  return { id, label: id, inDegree, outDegree };
}

/** The box a label occupies, mirroring what the placer reserves. */
function labelBox(nodeItem: LabelNode, point: Point, placement: Placement, radius = FALLBACK_RADIUS) {
  const left = point.x + radius + 2;
  return {
    left,
    right: left + estimateLabelWidth(nodeItem.label || nodeItem.id),
    top: placement.y - (LABEL_LINE_HEIGHT / 2),
    bottom: placement.y + (LABEL_LINE_HEIGHT / 2)
  };
}

function overlaps(a: ReturnType<typeof labelBox>, b: ReturnType<typeof labelBox>) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function assertNoVisibleOverlap(
  nodes: LabelNode[],
  positions: Map<string, Point>,
  radiusByNode?: Map<string, number>
) {
  const placements = resolveLabelPlacements(nodes, positions, radiusByNode);
  const visible = nodes
    .filter((item) => placements.get(item.id)?.visible)
    .map((item) => ({
      item,
      box: labelBox(
        item,
        positions.get(item.id)!,
        placements.get(item.id)!,
        radiusByNode?.get(item.id) ?? FALLBACK_RADIUS
      )
    }));

  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      assert.ok(
        !overlaps(visible[i].box, visible[j].box),
        `${visible[i].item.id} and ${visible[j].item.id} still overlap`
      );
    }
  }

  return { placements, visibleCount: visible.length };
}

suite('Label width estimate Test Suite', () => {
  test('Should grow with the text length', () => {
    assert.ok(estimateLabelWidth('order_repository') > estimateLabelWidth('main'));
  });

  test('Should never report a zero width', () => {
    assert.ok(estimateLabelWidth('') > 0);
    assert.ok(estimateLabelWidth(undefined as unknown as string) > 0);
  });
});

suite('Label placement Test Suite', () => {
  test('Should keep a lone label at its natural position', () => {
    const nodes = [node('main.py')];
    const positions = new Map([['main.py', { x: 100, y: 200 }]]);

    const placements = resolveLabelPlacements(nodes, positions);
    assert.strictEqual(placements.get('main.py')!.visible, true);
    assert.strictEqual(placements.get('main.py')!.y, 203);
  });

  test('Should nudge a colliding label on the Y axis', () => {
    // Same y and overlapping x ranges: the second label has to move.
    const nodes = [node('app/api/first_endpoint.py'), node('app/api/second_endpoint.py')];
    const positions = new Map([
      ['app/api/first_endpoint.py', { x: 100, y: 200 }],
      ['app/api/second_endpoint.py', { x: 130, y: 200 }]
    ]);

    const { placements, visibleCount } = assertNoVisibleOverlap(nodes, positions);

    assert.strictEqual(visibleCount, 2, 'both labels should still be shown');
    const ys = nodes.map((item) => placements.get(item.id)!.y);
    assert.notStrictEqual(ys[0], ys[1], 'one of them should have moved');
  });

  test('Should not move a label that does not collide', () => {
    // Far enough apart on x that the boxes never meet.
    const nodes = [node('a.py'), node('b.py')];
    const positions = new Map([
      ['a.py', { x: 100, y: 200 }],
      ['b.py', { x: 600, y: 200 }]
    ]);

    const placements = resolveLabelPlacements(nodes, positions);
    assert.strictEqual(placements.get('a.py')!.y, 203);
    assert.strictEqual(placements.get('b.py')!.y, 203);
  });

  test('Should never move a label further than the documented offset', () => {
    const nodes = Array.from({ length: 8 }, (_, index) => node(`app/api/endpoint_${index}.py`));
    const positions = new Map(nodes.map((item, index) => [item.id, { x: 100 + index * 6, y: 200 }]));

    const placements = resolveLabelPlacements(nodes, positions);

    for (const item of nodes) {
      const placement = placements.get(item.id)!;
      if (!placement.visible) {
        continue;
      }
      const drift = Math.abs(placement.y - (200 + 3));
      assert.ok(drift <= LABEL_MAX_OFFSET, `${item.id} drifted ${drift}px from its node`);
    }
  });

  test('Should hide labels instead of stacking them when there is no room', () => {
    // Twenty nodes on the same row: the offsets available cannot fit them all, so some labels
    // must be dropped rather than drawn on top of each other.
    const nodes = Array.from({ length: 20 }, (_, index) => node(`app/domain/entity_${index}.py`));
    const positions = new Map(nodes.map((item, index) => [item.id, { x: 100 + index * 4, y: 200 }]));

    const { placements, visibleCount } = assertNoVisibleOverlap(nodes, positions);

    assert.ok(visibleCount < 20, 'some labels should have been hidden');
    assert.ok(visibleCount > 0, 'at least one label should survive');
    assert.strictEqual(placements.size, 20, 'every node still gets a placement decision');
  });

  test('Should keep the label of the busiest node when one has to go', () => {
    // A hub and a leaf competing for the same spot: the hub keeps its name.
    const hub = node('app/services/hub.py', 20, 20);
    const leaf = node('app/domain/leaf.py', 0, 1);
    const positions = new Map([
      [hub.id, { x: 100, y: 200 }],
      [leaf.id, { x: 104, y: 200 }]
    ]);

    const placements = resolveLabelPlacements([leaf, hub], positions);

    assert.strictEqual(placements.get(hub.id)!.y, 203, 'the hub should hold the natural position');
    assert.notStrictEqual(placements.get(leaf.id)!.y, 203);
  });

  test('Should place labels reproducibly regardless of input order', () => {
    const nodes = Array.from({ length: 10 }, (_, index) => node(`app/api/endpoint_${index}.py`, index));
    const positions = new Map(nodes.map((item, index) => [item.id, { x: 100 + index * 8, y: 200 }]));

    const straight = resolveLabelPlacements(nodes, positions);
    const reversed = resolveLabelPlacements([...nodes].reverse(), positions);

    for (const item of nodes) {
      assert.deepStrictEqual(
        reversed.get(item.id),
        straight.get(item.id),
        `${item.id} was placed differently when the input order changed`
      );
    }
  });

  test('Should skip nodes with no resolved position', () => {
    const nodes = [node('present.py'), node('missing.py')];
    const positions = new Map([['present.py', { x: 100, y: 200 }]]);

    const placements = resolveLabelPlacements(nodes, positions);

    assert.strictEqual(placements.has('present.py'), true);
    assert.strictEqual(placements.has('missing.py'), false);
  });

  test('Should tolerate an empty node list', () => {
    assert.strictEqual(resolveLabelPlacements([], new Map()).size, 0);
  });

  test('Should always keep the emphasized label at its natural position', () => {
    // The selected node is the one the user is looking at, so it is placed first and can never
    // be the one that gets nudged or dropped.
    const nodes = Array.from({ length: 15 }, (_, index) => node(`app/domain/entity_${index}.py`, index));
    const positions = new Map(nodes.map((item, index) => [item.id, { x: 100 + index * 4, y: 200 }]));
    const chosen = nodes[0];   // the lowest degree, so without emphasis it would lose

    const placements = resolveLabelPlacements(nodes, positions, new Map(), { emphasizedNodeId: chosen.id });

    assert.strictEqual(placements.get(chosen.id)!.visible, true);
    assert.strictEqual(placements.get(chosen.id)!.y, 203);
    assert.strictEqual(placements.get(chosen.id)!.emphasized, true);
  });

  test('Should lose its natural spot without the emphasis', () => {
    // The counterpart of the test above: the same node, unemphasized, does get displaced.
    const nodes = Array.from({ length: 15 }, (_, index) => node(`app/domain/entity_${index}.py`, index));
    const positions = new Map(nodes.map((item, index) => [item.id, { x: 100 + index * 4, y: 200 }]));
    const chosen = nodes[0];

    const placement = resolveLabelPlacements(nodes, positions, new Map()).get(chosen.id)!;

    assert.ok(!placement.visible || placement.y !== 203, 'expected it to be nudged or dropped');
  });

  test('Should reserve a bigger box for the emphasized label', () => {
    // If the box were reserved at the normal size, the bigger text would overlap its neighbours.
    const emphasized = node('app/services/a_very_long_module_name.py');
    const neighbour = node('app/services/b.py');
    const positions = new Map([
      [emphasized.id, { x: 100, y: 200 }],
      [neighbour.id, { x: 100 + (estimateLabelWidth(emphasized.label!) * 1.1), y: 200 }]
    ]);

    const placements = resolveLabelPlacements([emphasized, neighbour], positions, new Map(), { emphasizedNodeId: emphasized.id });

    // The neighbour sits inside the enlarged box but outside the normal one, so it has to move.
    assert.strictEqual(placements.get(emphasized.id)!.y, 203);
    assert.notStrictEqual(placements.get(neighbour.id)!.y, 203);
  });

  test('Should mark only the emphasized node as such', () => {
    const nodes = [node('a.py'), node('b.py')];
    const positions = new Map([
      ['a.py', { x: 100, y: 200 }],
      ['b.py', { x: 600, y: 200 }]
    ]);

    const placements = resolveLabelPlacements(nodes, positions, new Map(), { emphasizedNodeId: 'a.py' });

    assert.strictEqual(placements.get('a.py')!.emphasized, true);
    assert.strictEqual(placements.get('b.py')!.emphasized, false);
  });

  test('Should account for the supplied node radius when reserving the label box', () => {
    // A big node pushes its own label further right, which changes who it can collide with.
    const big = node('app/services/hub.py', 20, 20);
    const small = node('app/domain/leaf.py');
    const positions = new Map([
      [big.id, { x: 100, y: 200 }],
      [small.id, { x: 100, y: 200 }]
    ]);
    const radii = new Map([[big.id, 20], [small.id, 6]]);

    assertNoVisibleOverlap([big, small], positions, radii);
  });

  test('Should shift the label box right when the node is bigger', () => {
    const nodeItem = node('app/services/hub.py');
    const positions = new Map([[nodeItem.id, { x: 100, y: 200 }]]);

    // A wide node and a narrow one at the same spot: only the wide one clears the blocker.
    const blocker = node('blocker.py');
    const blockerPositions = new Map([
      [nodeItem.id, { x: 100, y: 200 }],
      [blocker.id, { x: 0, y: 200 }]
    ]);

    assertNoVisibleOverlap([nodeItem, blocker], blockerPositions, new Map([[nodeItem.id, 20]]));
    assert.strictEqual(resolveLabelPlacements([nodeItem], positions, new Map()).get(nodeItem.id)!.visible, true);
  });

  test('Should let a critical node claim its label before a healthy hub', () => {
    // Coherence with the stacking order: bringing a critical node to the front while dropping
    // its name in favour of a healthy one would be self-defeating.
    const hub = node('app/services/healthy_hub.py', 30, 30);
    const critical = node('app/legacy/tangled.py', 1, 0);
    const positions = new Map([
      [hub.id, { x: 100, y: 200 }],
      [critical.id, { x: 104, y: 200 }]
    ]);
    const bandByNode = new Map([[hub.id, 0], [critical.id, 3]]);

    const placements = resolveLabelPlacements([hub, critical], positions, new Map(), { bandByNode });

    assert.strictEqual(placements.get(critical.id)!.y, 203, 'the critical node keeps its spot');
    assert.notStrictEqual(placements.get(hub.id)!.y, 203);
  });

  test('Should still let the selected node outrank a critical one', () => {
    const critical = node('app/legacy/tangled.py', 1, 0);
    const chosen = node('app/domain/order.py', 1, 0);
    const positions = new Map([
      [critical.id, { x: 100, y: 200 }],
      [chosen.id, { x: 104, y: 200 }]
    ]);
    const bandByNode = new Map([[critical.id, 3], [chosen.id, 0]]);

    const placements = resolveLabelPlacements(
      [critical, chosen], positions, new Map(), { emphasizedNodeId: chosen.id, bandByNode });

    assert.strictEqual(placements.get(chosen.id)!.y, 203);
    assert.notStrictEqual(placements.get(critical.id)!.y, 203);
  });
});
