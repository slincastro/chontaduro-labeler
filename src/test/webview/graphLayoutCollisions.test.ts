import * as assert from 'assert';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const graphLayout = require('../../../media/graph-layout') as {
  computeGraphLayout(graph: LayoutGraph, width: number, height: number): LayoutResult;
  normalizeLayoutMode(value: unknown): string;
  drawableBox(width: number, height: number): Box;
  clearLayoutCache(): void;
  COLLISION_ANCHOR_REACH: number;
  DEFAULT_LAYOUT_MODE: string;
};

interface LayoutNode { id: string; filePath?: string; }
interface LayoutEdge { source: string; target: string; }
interface LayoutGraph { nodes: LayoutNode[]; edges: LayoutEdge[]; }
interface Box { left: number; right: number; top: number; bottom: number; }
interface Point { x: number; y: number; }
interface LayoutResult {
  positions: Map<string, Point>;
  normalized: Map<string, Point>;
  anchorCounts: Record<string, number>;
  unclassifiedCount: number;
  hasAnchors: boolean;
  cellSize: number;
  cols: number;
  rows: number;
  overlapping: number;
}

const { computeGraphLayout, normalizeLayoutMode, drawableBox, clearLayoutCache } = graphLayout;

const WIDTH = 800;
const HEIGHT = 400;

setup(() => clearLayoutCache());

function unclassifiedNodes(count: number): LayoutNode[] {
  return Array.from({ length: count }, (_, index) => {
    const id = `app/domain/entity_${String(index).padStart(3, '0')}.py`;
    return { id, filePath: id };
  });
}

function minimumSeparation(positions: Map<string, Point>): number {
  const points = Array.from(positions.values());
  let smallest = Number.POSITIVE_INFINITY;

  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const distance = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
      smallest = Math.min(smallest, distance);
    }
  }

  return smallest;
}

suite('Layout mode normalization Test Suite', () => {
  test('Should accept the two known modes', () => {
    assert.strictEqual(normalizeLayoutMode('circular'), 'circular');
    assert.strictEqual(normalizeLayoutMode('semantic'), 'semantic');
  });

  test('Should fall back to circular for anything unknown', () => {
    // The experimental layout must never switch itself on by accident (SPEC-006 FR-7).
    assert.strictEqual(normalizeLayoutMode('view2'), 'circular');
    assert.strictEqual(normalizeLayoutMode(undefined), 'circular');
    assert.strictEqual(normalizeLayoutMode(null), 'circular');
    assert.strictEqual(normalizeLayoutMode(1), 'circular');
    assert.strictEqual(normalizeLayoutMode({}), 'circular');
  });

  test('Should default to circular', () => {
    assert.strictEqual(graphLayout.DEFAULT_LAYOUT_MODE, 'circular');
  });
});

suite('Layout collision resolution Test Suite', () => {
  test('Should separate 50 nodes that all target the centre', () => {
    // Every one of these is unclassified, so the semantic step puts them on the exact same
    // point. The grid is what makes them readable (SPEC-006 FR-4).
    const nodes = unclassifiedNodes(50);
    const layout = computeGraphLayout({ nodes, edges: [] }, WIDTH, HEIGHT);

    assert.strictEqual(layout.positions.size, 50);
    assert.strictEqual(layout.overlapping, 0, 'every node should have found a free slot');
    assert.ok(
      minimumSeparation(layout.positions) >= layout.cellSize - 1e-9,
      `nodes ended up closer than one cell: ${minimumSeparation(layout.positions)} < ${layout.cellSize}`
    );
  });

  test('Should give every node a distinct position', () => {
    const nodes = unclassifiedNodes(40);
    const layout = computeGraphLayout({ nodes, edges: [] }, WIDTH, HEIGHT);

    const seen = new Set(Array.from(layout.positions.values()).map((p) => `${p.x},${p.y}`));
    assert.strictEqual(seen.size, 40);
  });

  test('Should keep every resolved position inside the drawable box', () => {
    const nodes = unclassifiedNodes(60);
    const layout = computeGraphLayout({ nodes, edges: [] }, WIDTH, HEIGHT);
    const box = drawableBox(WIDTH, HEIGHT);

    for (const point of layout.positions.values()) {
      assert.ok(point.x >= box.left && point.x <= box.right, `x outside the box: ${point.x}`);
      assert.ok(point.y >= box.top && point.y <= box.bottom, `y outside the box: ${point.y}`);
    }
  });

  test('Should resolve collisions reproducibly', () => {
    const nodes = unclassifiedNodes(30);
    const first = computeGraphLayout({ nodes, edges: [] }, WIDTH, HEIGHT);
    clearLayoutCache();
    const second = computeGraphLayout({ nodes: [...nodes].reverse(), edges: [] }, WIDTH, HEIGHT);

    for (const nodeItem of nodes) {
      assert.deepStrictEqual(
        second.positions.get(nodeItem.id),
        first.positions.get(nodeItem.id),
        `${nodeItem.id} landed elsewhere when the input order changed`
      );
    }
  });

  test('Should not displace an anchor beyond its allowed reach', () => {
    // Anchors are placed first and with a short search radius, because their position means
    // something. FR-4 caps it at a fraction of the short side of the box.
    const anchors: LayoutNode[] = Array.from({ length: 12 }, (_, index) => {
      const id = `app/api/endpoint_${index}.py`;
      return { id, filePath: id };
    });
    const layout = computeGraphLayout({ nodes: anchors.concat(unclassifiedNodes(30)), edges: [] }, WIDTH, HEIGHT);
    const box = drawableBox(WIDTH, HEIGHT);
    const shortSide = Math.min(box.right - box.left, box.bottom - box.top);
    const allowedReach = (shortSide * graphLayout.COLLISION_ANCHOR_REACH) + layout.cellSize;

    for (const anchor of anchors) {
      const semanticTarget = layout.normalized.get(anchor.id)!;
      const targetX = box.left + (semanticTarget.x * (box.right - box.left));
      const targetY = box.top + (semanticTarget.y * (box.bottom - box.top));
      const resolved = layout.positions.get(anchor.id)!;

      const displacement = Math.hypot(resolved.x - targetX, resolved.y - targetY);
      assert.ok(
        displacement <= allowedReach,
        `${anchor.id} moved ${displacement.toFixed(1)}px, over the ${allowedReach.toFixed(1)}px reach`
      );
    }
  });

  test('Should keep the semantic ordering after resolving collisions', () => {
    // The grid must not scramble the reading: entrypoints still sit left of persistence.
    const nodes: LayoutNode[] = [
      { id: 'app/api/a.py', filePath: 'app/api/a.py' },
      { id: 'app/api/b.py', filePath: 'app/api/b.py' },
      { id: 'app/repositories/a.py', filePath: 'app/repositories/a.py' },
      { id: 'app/repositories/b.py', filePath: 'app/repositories/b.py' }
    ];
    const layout = computeGraphLayout({ nodes, edges: [] }, WIDTH, HEIGHT);

    const entrypointX = Math.max(
      layout.positions.get('app/api/a.py')!.x,
      layout.positions.get('app/api/b.py')!.x
    );
    const persistenceX = Math.min(
      layout.positions.get('app/repositories/a.py')!.x,
      layout.positions.get('app/repositories/b.py')!.x
    );

    assert.ok(entrypointX < persistenceX, `entrypoints at ${entrypointX} should stay left of ${persistenceX}`);
  });

  test('Should keep messaging above external after resolving collisions', () => {
    const nodes: LayoutNode[] = [
      { id: 'app/queues/a.py', filePath: 'app/queues/a.py' },
      { id: 'app/bedrock/a.py', filePath: 'app/bedrock/a.py' }
    ];
    const layout = computeGraphLayout({ nodes, edges: [] }, WIDTH, HEIGHT);

    assert.ok(
      layout.positions.get('app/queues/a.py')!.y < layout.positions.get('app/bedrock/a.py')!.y,
      'messaging should sit above external'
    );
  });

  test('Should serve a repeated call from the cache', () => {
    const graph = { nodes: unclassifiedNodes(10), edges: [] };
    const first = computeGraphLayout(graph, WIDTH, HEIGHT);
    const second = computeGraphLayout(graph, WIDTH, HEIGHT);

    assert.strictEqual(second, first);
  });

  test('Should tolerate an empty graph', () => {
    const layout = computeGraphLayout({ nodes: [], edges: [] }, WIDTH, HEIGHT);

    assert.strictEqual(layout.positions.size, 0);
    assert.strictEqual(layout.overlapping, 0);
  });

  test('Should report the no-anchor case so the caller can fall back', () => {
    const layout = computeGraphLayout({ nodes: unclassifiedNodes(5), edges: [] }, WIDTH, HEIGHT);

    assert.strictEqual(layout.hasAnchors, false);
  });
});
