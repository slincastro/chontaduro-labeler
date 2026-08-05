import * as assert from 'assert';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const graphFilters = require('../../../media/graph-filters') as {
  exceedsDragThreshold(dx: number, dy: number): boolean;
  DRAG_THRESHOLD_PX: number;
  normalizeFocusDepth(value: unknown): number;
  collectNodesWithinDepth(edges: GraphEdge[], startNodeId: string, depth: number): Set<string>;
  applyFocusDepth(graph: Graph, selectedNodeId: string | undefined, depth: unknown): Graph;
  FOCUS_DEPTH_ALL: number;
  FOCUS_DEPTH_MIN: number;
  FOCUS_DEPTH_MAX: number;
  FOCUS_DEPTH_DEFAULT: number;
};

interface GraphNode { id: string; }
interface GraphEdge { id: string; source: string; target: string; }
interface Graph { nodes: GraphNode[]; edges: GraphEdge[]; }

const { normalizeFocusDepth, collectNodesWithinDepth, applyFocusDepth } = graphFilters;

/**
 * a — b — c — d — e   (a chain), plus b — f so that b has two neighbours,
 * and a triangle a — b — g — a so neighbours are coupled to each other.
 */
function buildGraph(): Graph {
  const edges: GraphEdge[] = [
    { id: 'a>b', source: 'a', target: 'b' },
    { id: 'b>c', source: 'b', target: 'c' },
    { id: 'c>d', source: 'c', target: 'd' },
    { id: 'd>e', source: 'd', target: 'e' },
    { id: 'b>f', source: 'b', target: 'f' },
    { id: 'a>g', source: 'a', target: 'g' },
    { id: 'g>b', source: 'g', target: 'b' },
    { id: 'x>y', source: 'x', target: 'y' }
  ];

  const nodes: GraphNode[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'x', 'y'].map((id) => ({ id }));

  return { nodes, edges };
}

function idsOf(graph: Graph): string[] {
  return graph.nodes.map((node) => node.id).sort();
}

function edgeIdsOf(graph: Graph): string[] {
  return graph.edges.map((edge) => edge.id).sort();
}

suite('Graph pan versus click Test Suite', () => {
  const { exceedsDragThreshold, DRAG_THRESHOLD_PX } = graphFilters;

  test('Should treat a still pointer as a click', () => {
    assert.strictEqual(exceedsDragThreshold(0, 0), false);
  });

  test('Should absorb the jitter of a click on a hand-held mouse', () => {
    assert.strictEqual(exceedsDragThreshold(1, 1), false);
    assert.strictEqual(exceedsDragThreshold(2, 2), false);
    assert.strictEqual(exceedsDragThreshold(DRAG_THRESHOLD_PX, 0), false);
  });

  test('Should treat a real drag as a pan', () => {
    assert.strictEqual(exceedsDragThreshold(20, 0), true);
    assert.strictEqual(exceedsDragThreshold(0, 20), true);
    assert.strictEqual(exceedsDragThreshold(-30, -30), true);
  });

  test('Should measure distance, not per-axis movement', () => {
    // 3-4-5 triangle: neither axis passes the threshold on its own, the distance does.
    assert.strictEqual(exceedsDragThreshold(3, 4), true);
  });

  test('Should treat malformed deltas as no movement', () => {
    assert.strictEqual(exceedsDragThreshold(NaN, NaN), false);
    assert.strictEqual(exceedsDragThreshold(undefined as unknown as number, 0), false);
  });
});

suite('Graph focus depth normalization Test Suite', () => {
  test('Should keep valid depths untouched', () => {
    assert.strictEqual(normalizeFocusDepth(1), 1);
    assert.strictEqual(normalizeFocusDepth(2), 2);
    assert.strictEqual(normalizeFocusDepth(3), 3);
    assert.strictEqual(normalizeFocusDepth(4), 4);
  });

  test('Should keep the All sentinel untouched', () => {
    assert.strictEqual(normalizeFocusDepth(0), graphFilters.FOCUS_DEPTH_ALL);
  });

  test('Should fall back to the default for out-of-range values', () => {
    const fallback = graphFilters.FOCUS_DEPTH_DEFAULT;
    assert.strictEqual(normalizeFocusDepth(5), fallback);
    assert.strictEqual(normalizeFocusDepth(99), fallback);
    assert.strictEqual(normalizeFocusDepth(-1), fallback);
    assert.strictEqual(normalizeFocusDepth(-100), fallback);
  });

  test('Should fall back to the default for non-numeric values', () => {
    const fallback = graphFilters.FOCUS_DEPTH_DEFAULT;
    assert.strictEqual(normalizeFocusDepth(undefined), fallback);
    assert.strictEqual(normalizeFocusDepth(null), fallback);
    assert.strictEqual(normalizeFocusDepth('abc'), fallback);
    assert.strictEqual(normalizeFocusDepth(NaN), fallback);
    assert.strictEqual(normalizeFocusDepth(Infinity), fallback);
    assert.strictEqual(normalizeFocusDepth({}), fallback);
  });

  test('Should truncate fractional depths', () => {
    assert.strictEqual(normalizeFocusDepth(2.7), 2);
    assert.strictEqual(normalizeFocusDepth('3'), 3);
  });
});

suite('Graph neighbourhood BFS Test Suite', () => {
  test('Should return only the start node at depth 0', () => {
    const retained = collectNodesWithinDepth(buildGraph().edges, 'a', 0);
    assert.deepStrictEqual(Array.from(retained).sort(), ['a']);
  });

  test('Should walk edges as undirected', () => {
    // c is only reachable from d by traversing d>e... backwards through c>d.
    const retained = collectNodesWithinDepth(buildGraph().edges, 'd', 1);
    assert.deepStrictEqual(Array.from(retained).sort(), ['c', 'd', 'e']);
  });

  test('Should add exactly one ring per depth increment', () => {
    const edges = buildGraph().edges;
    assert.deepStrictEqual(Array.from(collectNodesWithinDepth(edges, 'e', 1)).sort(), ['d', 'e']);
    assert.deepStrictEqual(Array.from(collectNodesWithinDepth(edges, 'e', 2)).sort(), ['c', 'd', 'e']);
    assert.deepStrictEqual(Array.from(collectNodesWithinDepth(edges, 'e', 3)).sort(), ['b', 'c', 'd', 'e']);
    assert.deepStrictEqual(
      Array.from(collectNodesWithinDepth(edges, 'e', 4)).sort(),
      ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    );
  });

  test('Should stop early when the component is exhausted', () => {
    const retained = collectNodesWithinDepth(buildGraph().edges, 'x', 4);
    assert.deepStrictEqual(Array.from(retained).sort(), ['x', 'y']);
  });

  test('Should never reach a disconnected component', () => {
    const retained = collectNodesWithinDepth(buildGraph().edges, 'a', 4);
    assert.strictEqual(retained.has('x'), false);
    assert.strictEqual(retained.has('y'), false);
  });

  test('Should handle an isolated node', () => {
    const retained = collectNodesWithinDepth([], 'lonely', 3);
    assert.deepStrictEqual(Array.from(retained), ['lonely']);
  });
});

suite('Graph focus application Test Suite', () => {
  test('Should keep the whole graph when nothing is selected', () => {
    const graph = buildGraph();
    const focused = applyFocusDepth(graph, undefined, 1);
    assert.deepStrictEqual(idsOf(focused), idsOf(graph));
    assert.deepStrictEqual(edgeIdsOf(focused), edgeIdsOf(graph));
  });

  test('Should keep the whole graph at depth All', () => {
    const graph = buildGraph();
    const focused = applyFocusDepth(graph, 'a', graphFilters.FOCUS_DEPTH_ALL);
    assert.deepStrictEqual(idsOf(focused), idsOf(graph));
    assert.deepStrictEqual(edgeIdsOf(focused), edgeIdsOf(graph));
  });

  test('Should keep the whole graph when the selection is not present', () => {
    const graph = buildGraph();
    const focused = applyFocusDepth(graph, 'missing-node', 1);
    assert.deepStrictEqual(idsOf(focused), idsOf(graph));
  });

  test('Should retain edges between neighbours at depth 1', () => {
    // The regression this phase targets: a, b and g form a triangle, so focusing on a must
    // show g>b, not just the two edges touching a.
    const focused = applyFocusDepth(buildGraph(), 'a', 1);

    assert.deepStrictEqual(idsOf(focused), ['a', 'b', 'g']);
    assert.deepStrictEqual(edgeIdsOf(focused), ['a>b', 'a>g', 'g>b']);
  });

  test('Should drop edges that leave the retained set', () => {
    const focused = applyFocusDepth(buildGraph(), 'a', 1);
    assert.strictEqual(focused.edges.some((edge) => edge.id === 'b>c'), false);
    assert.strictEqual(focused.edges.some((edge) => edge.id === 'b>f'), false);
  });

  test('Should widen the neighbourhood one ring at a time', () => {
    const graph = buildGraph();
    assert.deepStrictEqual(idsOf(applyFocusDepth(graph, 'a', 1)), ['a', 'b', 'g']);
    assert.deepStrictEqual(idsOf(applyFocusDepth(graph, 'a', 2)), ['a', 'b', 'c', 'f', 'g']);
    assert.deepStrictEqual(idsOf(applyFocusDepth(graph, 'a', 3)), ['a', 'b', 'c', 'd', 'f', 'g']);
    assert.deepStrictEqual(idsOf(applyFocusDepth(graph, 'a', 4)), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });

  test('Should normalize an out-of-range depth instead of failing', () => {
    const graph = buildGraph();
    // 99 is not a valid depth, so it falls back to the default of 1.
    assert.deepStrictEqual(idsOf(applyFocusDepth(graph, 'a', 99)), idsOf(applyFocusDepth(graph, 'a', 1)));
    assert.deepStrictEqual(idsOf(applyFocusDepth(graph, 'a', undefined)), idsOf(applyFocusDepth(graph, 'a', 1)));
  });

  test('Should tolerate an empty graph', () => {
    const focused = applyFocusDepth({ nodes: [], edges: [] }, 'a', 2);
    assert.deepStrictEqual(focused.nodes, []);
    assert.deepStrictEqual(focused.edges, []);
  });
});
