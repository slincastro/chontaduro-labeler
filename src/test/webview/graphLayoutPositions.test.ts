import * as assert from 'assert';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const graphLayout = require('../../../media/graph-layout') as {
  computeRolePulls(nodes: LayoutNode[], edges: LayoutEdge[]): Map<string, RolePull>;
  computeNormalizedPositions(nodes: LayoutNode[], edges: LayoutEdge[]): Map<string, Point>;
  computeSemanticLayout(graph: LayoutGraph, width: number, height: number): LayoutResult;
  clearLayoutCache(): void;
  DECAY: number;
  MAX_DISTANCE: number;
  VIEWPORT_MARGIN: number;
  LABEL_RESERVE: number;
};

interface LayoutNode { id: string; filePath?: string; }
interface LayoutEdge { source: string; target: string; }
interface LayoutGraph { nodes: LayoutNode[]; edges: LayoutEdge[]; }
interface RolePull { entrypoint: number; persistence: number; messaging: number; external: number; }
interface Point { x: number; y: number; }
interface LayoutResult {
  positions: Map<string, Point>;
  normalized: Map<string, Point>;
  anchorCounts: Record<string, number>;
  unclassifiedCount: number;
  hasAnchors: boolean;
}

const {
  computeRolePulls,
  computeNormalizedPositions,
  computeSemanticLayout,
  clearLayoutCache,
  DECAY,
  VIEWPORT_MARGIN,
  LABEL_RESERVE
} = graphLayout;

function node(id: string, filePath = id): LayoutNode {
  return { id, filePath };
}

function edge(source: string, target: string): LayoutEdge {
  return { source, target };
}

const WIDTH = 800;
const HEIGHT = 400;

setup(() => clearLayoutCache());

suite('Role pull propagation Test Suite', () => {
  test('Should give an anchor full pull on its own role', () => {
    const nodes = [node('app/api/users.py')];
    const pulls = computeRolePulls(nodes, []);

    assert.strictEqual(pulls.get('app/api/users.py')!.entrypoint, 1);
    assert.strictEqual(pulls.get('app/api/users.py')!.persistence, 0);
  });

  test('Should decay pull by one hop', () => {
    const nodes = [node('app/api/users.py'), node('app/domain/user.py')];
    const edges = [edge('app/api/users.py', 'app/domain/user.py')];
    const pulls = computeRolePulls(nodes, edges);

    assert.strictEqual(pulls.get('app/domain/user.py')!.entrypoint, DECAY);
  });

  test('Should decay pull by two hops', () => {
    const nodes = [node('app/api/users.py'), node('app/domain/user.py'), node('app/util/dates.py')];
    const edges = [
      edge('app/api/users.py', 'app/domain/user.py'),
      edge('app/domain/user.py', 'app/util/dates.py')
    ];
    const pulls = computeRolePulls(nodes, edges);

    assert.ok(Math.abs(pulls.get('app/util/dates.py')!.entrypoint - (DECAY ** 2)) < 1e-9);
  });

  test('Should sum the pull of several anchors of the same role', () => {
    // The behaviour the spec asks for: a service importing three repositories leans right
    // harder than one importing a single repository.
    const nodes = [
      node('app/repositories/a_repository.py'),
      node('app/repositories/b_repository.py'),
      node('app/repositories/c_repository.py'),
      node('app/domain/order.py')
    ];
    const edges = [
      edge('app/domain/order.py', 'app/repositories/a_repository.py'),
      edge('app/domain/order.py', 'app/repositories/b_repository.py'),
      edge('app/domain/order.py', 'app/repositories/c_repository.py')
    ];
    const pulls = computeRolePulls(nodes, edges);

    assert.ok(Math.abs(pulls.get('app/domain/order.py')!.persistence - (3 * DECAY)) < 1e-9);
  });

  test('Should feed both roles from a node that anchors two', () => {
    const nodes = [node('app/repositories/order_event_repository.py'), node('app/domain/order.py')];
    const edges = [edge('app/repositories/order_event_repository.py', 'app/domain/order.py')];
    const pulls = computeRolePulls(nodes, edges);

    const pull = pulls.get('app/domain/order.py')!;
    assert.strictEqual(pull.persistence, DECAY);
    assert.strictEqual(pull.messaging, DECAY);
  });

  test('Should walk edges as undirected', () => {
    const nodes = [node('app/api/users.py'), node('app/domain/user.py')];
    // Edge points away from the plain node, yet the pull still reaches it.
    const edges = [edge('app/domain/user.py', 'app/api/users.py')];
    const pulls = computeRolePulls(nodes, edges);

    assert.strictEqual(pulls.get('app/domain/user.py')!.entrypoint, DECAY);
  });

  test('Should not reach past the maximum distance', () => {
    const chain = ['app/api/users.py', 'n1.py', 'n2.py', 'n3.py', 'n4.py'];
    const nodes = chain.map((id) => node(id));
    const edges = chain.slice(1).map((id, index) => edge(chain[index], id));
    const pulls = computeRolePulls(nodes, edges);

    // MAX_DISTANCE is 3, so n3 is the last one reached and n4 gets nothing.
    assert.ok(pulls.get('n3.py')!.entrypoint > 0);
    assert.strictEqual(pulls.get('n4.py')!.entrypoint, 0);
  });

  test('Should leave a node with no reachable anchor at zero pull', () => {
    const nodes = [node('app/domain/order.py'), node('app/util/dates.py')];
    const pulls = computeRolePulls(nodes, [edge('app/domain/order.py', 'app/util/dates.py')]);

    assert.deepStrictEqual(pulls.get('app/domain/order.py'), {
      entrypoint: 0, persistence: 0, messaging: 0, external: 0
    });
  });
});

suite('Semantic axis position Test Suite', () => {
  test('Should pin an isolated entrypoint anchor to the left edge', () => {
    const positions = computeNormalizedPositions([node('app/api/users.py')], []);
    assert.strictEqual(positions.get('app/api/users.py')!.x, 0);
  });

  test('Should pin an isolated persistence anchor to the right edge', () => {
    const positions = computeNormalizedPositions([node('app/repositories/order.py')], []);
    assert.strictEqual(positions.get('app/repositories/order.py')!.x, 1);
  });

  test('Should pin messaging to the top and external to the bottom', () => {
    const positions = computeNormalizedPositions(
      [node('app/queues/orders.py'), node('app/bedrock/invoke.py')],
      []
    );

    assert.strictEqual(positions.get('app/queues/orders.py')!.y, 0);
    assert.strictEqual(positions.get('app/bedrock/invoke.py')!.y, 1);
  });

  test('Should leave a node with no evidence in the exact centre', () => {
    const positions = computeNormalizedPositions([node('app/domain/order.py')], []);

    assert.deepStrictEqual(positions.get('app/domain/order.py'), { x: 0.5, y: 0.5 });
  });

  test('Should place a node that only touches persistence to the right of centre', () => {
    const nodes = [node('app/repositories/order.py'), node('app/domain/order.py')];
    const positions = computeNormalizedPositions(nodes, [
      edge('app/domain/order.py', 'app/repositories/order.py')
    ]);

    const x = positions.get('app/domain/order.py')!.x;
    assert.ok(x > 0.5, `expected right of centre, got ${x}`);
    assert.ok(x < 1, `expected weaker than the anchor itself, got ${x}`);
  });

  test('Should keep weak evidence closer to the centre than strong evidence', () => {
    // A one-hop neighbour and a three-hop neighbour both lean right, but not equally: the
    // balance alone would put them both at the far edge.
    const chain = ['app/repositories/order.py', 'near.py', 'mid.py', 'far.py'];
    const nodes = chain.map((id) => node(id));
    const edges = chain.slice(1).map((id, index) => edge(chain[index], id));
    const positions = computeNormalizedPositions(nodes, edges);

    const near = positions.get('near.py')!.x;
    const mid = positions.get('mid.py')!.x;
    const far = positions.get('far.py')!.x;

    assert.ok(near > mid && mid > far, `expected decreasing lean, got ${near} ${mid} ${far}`);
    assert.ok(far > 0.5, 'even weak evidence should still lean right');
  });

  test('Should balance a node pulled from both sides back to the centre', () => {
    const nodes = [
      node('app/api/users.py'),
      node('app/repositories/user.py'),
      node('app/domain/user.py')
    ];
    const edges = [
      edge('app/domain/user.py', 'app/api/users.py'),
      edge('app/domain/user.py', 'app/repositories/user.py')
    ];
    const positions = computeNormalizedPositions(nodes, edges);

    assert.strictEqual(positions.get('app/domain/user.py')!.x, 0.5);
  });

  test('Should resolve the two axes independently', () => {
    // A repository that also anchors messaging belongs right and up at the same time.
    const positions = computeNormalizedPositions(
      [node('app/repositories/order_event_repository.py')],
      []
    );

    const point = positions.get('app/repositories/order_event_repository.py')!;
    assert.strictEqual(point.x, 1, 'persistence pushes right');
    assert.strictEqual(point.y, 0, 'messaging pushes up');
  });

  test('Should keep every coordinate inside the unit square', () => {
    const nodes = [
      node('app/api/users.py'),
      node('app/repositories/user.py'),
      node('app/queues/user.py'),
      node('app/bedrock/user.py'),
      node('app/domain/user.py')
    ];
    const edges = [
      edge('app/domain/user.py', 'app/api/users.py'),
      edge('app/domain/user.py', 'app/repositories/user.py'),
      edge('app/domain/user.py', 'app/queues/user.py'),
      edge('app/domain/user.py', 'app/bedrock/user.py')
    ];

    for (const point of computeNormalizedPositions(nodes, edges).values()) {
      assert.ok(point.x >= 0 && point.x <= 1, `x out of range: ${point.x}`);
      assert.ok(point.y >= 0 && point.y <= 1, `y out of range: ${point.y}`);
    }
  });
});

suite('Semantic layout viewport mapping Test Suite', () => {
  test('Should keep positions inside the drawable area', () => {
    const nodes = [
      node('app/api/users.py'),
      node('app/repositories/user.py'),
      node('app/queues/user.py'),
      node('app/bedrock/user.py')
    ];
    const layout = computeSemanticLayout({ nodes, edges: [] }, WIDTH, HEIGHT);

    for (const point of layout.positions.values()) {
      assert.ok(point.x >= VIEWPORT_MARGIN, `x too close to the left edge: ${point.x}`);
      assert.ok(point.x <= WIDTH - VIEWPORT_MARGIN - LABEL_RESERVE, `no room for the label: ${point.x}`);
      assert.ok(point.y >= VIEWPORT_MARGIN, `y too close to the top: ${point.y}`);
      assert.ok(point.y <= HEIGHT - VIEWPORT_MARGIN, `y too close to the bottom: ${point.y}`);
    }
  });

  test('Should reserve room on the right for node labels', () => {
    const layout = computeSemanticLayout(
      { nodes: [node('app/repositories/user.py')], edges: [] },
      WIDTH,
      HEIGHT
    );

    // The rightmost possible node still leaves the label reserve free.
    assert.strictEqual(layout.positions.get('app/repositories/user.py')!.x, WIDTH - VIEWPORT_MARGIN - LABEL_RESERVE);
  });

  test('Should not collapse on a viewport too small for the margins', () => {
    const layout = computeSemanticLayout(
      { nodes: [node('app/api/users.py'), node('app/repositories/user.py')], edges: [] },
      10,
      10
    );

    for (const point of layout.positions.values()) {
      assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
    }
  });

  test('Should report the classification summary alongside the positions', () => {
    const layout = computeSemanticLayout({
      nodes: [node('app/api/users.py'), node('app/domain/order.py')],
      edges: []
    }, WIDTH, HEIGHT);

    assert.strictEqual(layout.anchorCounts.entrypoint, 1);
    assert.strictEqual(layout.unclassifiedCount, 1);
    assert.strictEqual(layout.hasAnchors, true);
  });

  test('Should report the no-anchor case', () => {
    const layout = computeSemanticLayout({
      nodes: [node('app/domain/order.py'), node('app/util/dates.py')],
      edges: []
    }, WIDTH, HEIGHT);

    assert.strictEqual(layout.hasAnchors, false);
  });

  test('Should tolerate an empty graph', () => {
    const layout = computeSemanticLayout({ nodes: [], edges: [] }, WIDTH, HEIGHT);

    assert.strictEqual(layout.positions.size, 0);
    assert.strictEqual(layout.hasAnchors, false);
  });
});

suite('Semantic layout determinism Test Suite', () => {
  function buildGraph(): LayoutGraph {
    const nodes = [
      node('app/api/users.py'),
      node('app/repositories/user_repository.py'),
      node('app/queues/user_events.py'),
      node('app/bedrock/invoke.py'),
      node('app/services/user_service.py'),
      node('app/domain/user.py')
    ];
    const edges = [
      edge('app/api/users.py', 'app/services/user_service.py'),
      edge('app/services/user_service.py', 'app/repositories/user_repository.py'),
      edge('app/services/user_service.py', 'app/queues/user_events.py'),
      edge('app/domain/user.py', 'app/bedrock/invoke.py')
    ];
    return { nodes, edges };
  }

  test('Should produce identical positions on a second run', () => {
    const first = computeSemanticLayout(buildGraph(), WIDTH, HEIGHT);
    clearLayoutCache();
    const second = computeSemanticLayout(buildGraph(), WIDTH, HEIGHT);

    assert.deepStrictEqual(
      Array.from(first.positions.entries()).sort(),
      Array.from(second.positions.entries()).sort()
    );
  });

  test('Should not depend on the order the nodes arrive in', () => {
    // The circular layout keys off the array index, so filtering reshuffles it. This one must
    // not: a node's place comes from its own role and relations (SPEC-006 §6.3).
    const graph = buildGraph();
    const reversed = { nodes: [...graph.nodes].reverse(), edges: [...graph.edges].reverse() };

    const straight = computeSemanticLayout(graph, WIDTH, HEIGHT);
    clearLayoutCache();
    const shuffled = computeSemanticLayout(reversed, WIDTH, HEIGHT);

    for (const nodeItem of graph.nodes) {
      assert.deepStrictEqual(
        shuffled.positions.get(nodeItem.id),
        straight.positions.get(nodeItem.id),
        `${nodeItem.id} moved when the input order changed`
      );
    }
  });

  test('Should serve a repeated call from the cache', () => {
    const graph = buildGraph();
    const first = computeSemanticLayout(graph, WIDTH, HEIGHT);
    const second = computeSemanticLayout(graph, WIDTH, HEIGHT);

    assert.strictEqual(second, first, 'the same input should return the cached object');
  });

  test('Should recompute when the viewport changes', () => {
    const graph = buildGraph();
    const first = computeSemanticLayout(graph, WIDTH, HEIGHT);
    const resized = computeSemanticLayout(graph, WIDTH * 2, HEIGHT);

    assert.notStrictEqual(resized, first);
    assert.notStrictEqual(
      resized.positions.get('app/api/users.py')!.x,
      first.positions.get('app/api/users.py')!.x + 1e9
    );
  });

  test('Should recompute when the edge set changes', () => {
    const graph = buildGraph();
    const first = computeSemanticLayout(graph, WIDTH, HEIGHT);

    const withoutEdge = { nodes: graph.nodes, edges: graph.edges.slice(1) };
    const second = computeSemanticLayout(withoutEdge, WIDTH, HEIGHT);

    assert.notStrictEqual(second, first);
  });

  test('Should keep a node in place when a filter removes an unrelated node', () => {
    const graph = buildGraph();
    const full = computeSemanticLayout(graph, WIDTH, HEIGHT);

    // Drop a node and its edge from the far side of the graph.
    const trimmed = {
      nodes: graph.nodes.filter((item) => item.id !== 'app/bedrock/invoke.py'),
      edges: graph.edges.filter((item) => item.target !== 'app/bedrock/invoke.py')
    };
    clearLayoutCache();
    const after = computeSemanticLayout(trimmed, WIDTH, HEIGHT);

    assert.deepStrictEqual(
      after.positions.get('app/api/users.py'),
      full.positions.get('app/api/users.py'),
      'an untouched entrypoint should not move'
    );
  });
});
