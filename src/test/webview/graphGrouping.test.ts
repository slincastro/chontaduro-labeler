import * as assert from 'assert';
import { MetricFactory } from '../../metrics/MetricFactory';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const grouping = require('../../../media/graph-grouping') as {
  groupGraph(graph: Graph, level: unknown, aggregations: Aggregations, rootDepth?: number): GroupedGraph;
  groupKeyFor(node: FileNode, level: number, rootDepth?: number): string;
  groupLabelFor(groupId: string): string;
  groupPathFrom(groupId: string, rootDepth: number): string;
  aggregateNodes(nodes: FileNode[], level: number, aggregations: Aggregations, rootDepth?: number): GroupNode[];
  aggregateEdges(edges: Edge[], groupOf: (id: string) => string | undefined): AggregatedEdges;
  commonRootDepth(nodes: FileNode[]): number;
  normalizeGroupingLevel(value: unknown): number;
  normalizeRootDepth(value: unknown): number;
  maxUsefulGroupingLevel(nodes: FileNode[], rootDepth?: number): number;
  clearGroupingCache(): void;
  NO_GROUPING: number;
  MAX_GROUPING_LEVEL: number;
  ROOT_GROUP_ID: string;
  EXTERNAL_GROUP_ID: string;
};

type Aggregations = Record<string, string>;
interface FileNode { id: string; filePath?: string; metrics?: Record<string, number>; }
interface Edge { source: string; target: string; relationType: string; }
interface Graph { nodes: FileNode[]; edges: Edge[]; }
interface GroupNode {
  id: string; label: string; fileCount: number; memberIds: string[];
  metrics: Record<string, number>; metricsPerFile: Record<string, number>;
  internalEdges: number; inDegree: number; outDegree: number; isIsolated: boolean;
}
interface AggregatedEdges {
  edges: Array<{ id: string, source: string, target: string, relationType: string, weight: number }>;
  internalByGroup: Map<string, number>;
  droppedEdges: number;
}
interface GroupedGraph {
  nodes: GroupNode[]; edges: AggregatedEdges['edges']; level: number; rootDepth: number;
  grouped: boolean;
  groupOfNode: Map<string, string>; internalEdges: number; droppedEdges: number;
}

const {
  groupGraph, groupKeyFor, aggregateNodes, aggregateEdges, commonRootDepth,
  normalizeGroupingLevel, maxUsefulGroupingLevel, clearGroupingCache,
  ROOT_GROUP_ID, EXTERNAL_GROUP_ID
} = grouping;

setup(() => clearGroupingCache());

const AGG: Aggregations = {
  lineCount: 'sum',
  ifCount: 'sum',
  commentRatio: 'average',
  nestingDepth: 'max',
  objectType: 'none'
};

function file(id: string, metrics?: Record<string, number>): FileNode {
  return { id, filePath: id, metrics };
}

function edge(source: string, target: string, relationType = 'IMPORTS'): Edge {
  return { source, target, relationType };
}

suite('Grouping level normalization Test Suite', () => {
  test('Should accept levels inside the range', () => {
    assert.strictEqual(normalizeGroupingLevel(0), 0);
    assert.strictEqual(normalizeGroupingLevel(3), 3);
    assert.strictEqual(normalizeGroupingLevel(grouping.MAX_GROUPING_LEVEL), grouping.MAX_GROUPING_LEVEL);
  });

  test('Should fall back to ungrouped for anything invalid', () => {
    // Grouping is a user decision; a corrupt state must never switch it on.
    for (const value of [undefined, null, '', 'abc', NaN, Infinity, {}, -1, 99]) {
      assert.strictEqual(normalizeGroupingLevel(value), 0, `failed for ${String(value)}`);
    }
  });

  test('Should truncate a fractional level', () => {
    assert.strictEqual(normalizeGroupingLevel(2.9), 2);
    assert.strictEqual(normalizeGroupingLevel('3'), 3);
  });

  test('Should report the deepest level that still changes anything', () => {
    const nodes = [file('a.py'), file('app/b.py'), file('app/services/orders/c.py')];
    assert.strictEqual(maxUsefulGroupingLevel(nodes), 3);
  });

  test('Should ignore nodes outside the workspace when measuring depth', () => {
    assert.strictEqual(maxUsefulGroupingLevel([file('a.py'), { id: 'external:requests' }]), 0);
  });
});

suite('Common root trimming Test Suite', () => {
  test('Should skip the folders the whole project shares', () => {
    // The reported problem: a repo living entirely under backend/ spent level 1 on a single
    // group holding everything (SPEC-008 §6.1.1).
    const nodes = [
      file('backend/app/api/users.py'),
      file('backend/app/routers/orders.py'),
      file('backend/app/services/billing.py')
    ];

    assert.strictEqual(commonRootDepth(nodes), 2);
    assert.strictEqual(groupKeyFor(nodes[0], 1, 2), 'backend/app/api');
    assert.strictEqual(groupKeyFor(nodes[1], 1, 2), 'backend/app/routers');
  });

  test('Should make level one separate something, always', () => {
    // This is the property the conservative definition buys: the trim stops at the first level
    // that splits, so level 1 can never be the single-group case that started this.
    const projects = [
      [file('backend/app/api/a.py'), file('backend/app/api/b.py'), file('backend/tests/c.py')],
      [file('src/a.py'), file('src/nested/b.py')],
      [file('a/b/c/d/e.py'), file('a/b/c/x/y.py')]
    ];

    for (const nodes of projects) {
      const depth = commonRootDepth(nodes);
      const keys = new Set(nodes.map((node) => groupKeyFor(node, 1, depth)));
      assert.ok(keys.size > 1, `level 1 collapsed into one group for ${nodes[0].id}`);
    }
  });

  test('Should stop trimming where files sit, not where directories branch', () => {
    // backend/manage.py cannot be pushed into a subgroup, so backend is a real boundary and the
    // trim has to stop there even though app/ is the only subdirectory.
    const nodes = [file('backend/manage.py'), file('backend/app/api/a.py'), file('backend/app/db/b.py')];

    assert.strictEqual(commonRootDepth(nodes), 1);
    assert.strictEqual(groupKeyFor(nodes[0], 1, 1), 'backend');
    assert.strictEqual(groupKeyFor(nodes[1], 1, 1), 'backend/app');
  });

  test('Should not trim when a file lives at the workspace root', () => {
    // There the root does distinguish: setup.py is genuinely not part of backend/.
    assert.strictEqual(commonRootDepth([file('setup.py'), file('backend/app/a.py')]), 0);
  });

  test('Should ignore nodes outside the workspace, which have no path', () => {
    const nodes = [file('backend/app/a.py'), file('backend/app/b.py'), { id: 'external:requests' }];

    assert.strictEqual(commonRootDepth(nodes), 2);
  });

  test('Should report no useful level when every file shares one folder', () => {
    // Everything trimmed means there is nothing left to group by, and the control hides.
    const nodes = [file('app/a.py'), file('app/b.py')];

    assert.strictEqual(commonRootDepth(nodes), 1);
    assert.strictEqual(maxUsefulGroupingLevel(nodes, 1), 0);
  });

  test('Should count the useful levels after the trim', () => {
    const nodes = [file('backend/app/api/users.py'), file('backend/app/services/deep/nested/x.py')];

    assert.strictEqual(commonRootDepth(nodes), 2);
    assert.strictEqual(maxUsefulGroupingLevel(nodes, 2), 3);
  });

  test('Should survive an empty or path-less node set', () => {
    assert.strictEqual(commonRootDepth([]), 0);
    assert.strictEqual(commonRootDepth([{ id: 'external:a' }]), 0);
    assert.strictEqual(maxUsefulGroupingLevel([], 4), 0);
  });

  test('Should keep the full path as the group id', () => {
    // The id stays a real path: SPEC-006 classifies roles from its segments, and the details
    // panel shows it. Only the level arithmetic ignores the shared prefix.
    const grouped = groupGraph(
      { nodes: [file('backend/app/api/a.py'), file('backend/app/db/b.py')], edges: [] },
      1,
      AGG,
      2
    );

    assert.deepStrictEqual(grouped.nodes.map((group) => group.id), ['backend/app/api', 'backend/app/db']);
    assert.deepStrictEqual(grouped.nodes.map((group) => group.label), ['api', 'db']);
    assert.strictEqual(grouped.rootDepth, 2);
  });

  test('Should disambiguate twin folders without the shared prefix', () => {
    const nodes = [
      file('backend/app/api/v1/models/a.py'),
      file('backend/app/workers/models/b.py')
    ];
    const groups = aggregateNodes(nodes, 3, AGG, 2);

    // Both end in `models`, so the short label is ambiguous and the path takes over — but
    // relative to the project root, not from the filesystem.
    assert.deepStrictEqual(groups.map((group) => group.label).sort(), ['api/v1/models', 'workers/models']);
  });

  test('Should treat an invalid trim as no trim', () => {
    const node = file('backend/app/api/a.py');

    for (const value of [undefined, null, -3, NaN, 'abc', {}]) {
      assert.strictEqual(groupKeyFor(node, 1, value as number), 'backend', `failed for ${String(value)}`);
    }
  });
});

suite('Group key Test Suite', () => {
  const node = file('app/services/orders/handler.py');

  test('Should count levels from the root, not from the file', () => {
    // Counting from the file would put files of different depths in groups that are not at the
    // same conceptual level (SPEC-008 §6.1).
    assert.strictEqual(groupKeyFor(node, 1), 'app');
    assert.strictEqual(groupKeyFor(node, 2), 'app/services');
    assert.strictEqual(groupKeyFor(node, 3), 'app/services/orders');
  });

  test('Should return the file itself at level zero', () => {
    assert.strictEqual(groupKeyFor(node, 0), node.id);
  });

  test('Should behave as the deepest useful level when the level overshoots', () => {
    assert.strictEqual(groupKeyFor(file('app/x.py'), 5), 'app');
    assert.strictEqual(groupKeyFor(file('app/x.py'), 5), groupKeyFor(file('app/x.py'), 1));
  });

  test('Should group files at the workspace root together', () => {
    assert.strictEqual(groupKeyFor(file('main.py'), 2), ROOT_GROUP_ID);
  });

  test('Should collapse everything outside the workspace into one group', () => {
    assert.strictEqual(groupKeyFor({ id: 'external:requests' }, 1), EXTERNAL_GROUP_ID);
    assert.strictEqual(groupKeyFor({ id: 'unresolved:mystery' }, 3), EXTERNAL_GROUP_ID);
  });

  test('Should not let a directory named external collide with the external group', () => {
    // The reserved id carries a colon, which a directory prefix never produces.
    assert.notStrictEqual(groupKeyFor(file('external/mail.py'), 1), EXTERNAL_GROUP_ID);
    assert.strictEqual(groupKeyFor(file('external/mail.py'), 1), 'external');
  });

  test('Should normalize Windows separators', () => {
    assert.strictEqual(groupKeyFor({ id: 'app\\services\\x.py', filePath: 'app\\services\\x.py' }, 2), 'app/services');
  });

  test('Should preserve case, because the id is shown to the user', () => {
    assert.strictEqual(groupKeyFor(file('App/Services/x.py'), 2), 'App/Services');
  });
});

suite('Node aggregation Test Suite', () => {
  const nodes = [
    file('app/api/users.py', { lineCount: 100, commentRatio: 10, nestingDepth: 3, objectType: 1 }),
    file('app/api/orders.py', { lineCount: 300, commentRatio: 20, nestingDepth: 7, objectType: 2 }),
    file('app/db/repo.py', { lineCount: 50, commentRatio: 5, nestingDepth: 2, objectType: 1 })
  ];

  test('Should sum extensive metrics', () => {
    const groups = aggregateNodes(nodes, 2, AGG);
    const api = groups.find((group) => group.id === 'app/api')!;

    assert.strictEqual(api.metrics.lineCount, 400);
  });

  test('Should average intensive metrics', () => {
    const api = aggregateNodes(nodes, 2, AGG).find((group) => group.id === 'app/api')!;

    assert.strictEqual(api.metrics.commentRatio, 15);
  });

  test('Should take the maximum of peak metrics', () => {
    const api = aggregateNodes(nodes, 2, AGG).find((group) => group.id === 'app/api')!;

    assert.strictEqual(api.metrics.nestingDepth, 7);
  });

  test('Should drop metrics that cannot be aggregated', () => {
    // objectType is a type code: a group's "average type" means nothing.
    const api = aggregateNodes(nodes, 2, AGG).find((group) => group.id === 'app/api')!;

    assert.strictEqual('objectType' in api.metrics, false);
  });

  test('Should drop metrics with no declared aggregation', () => {
    const api = aggregateNodes(nodes, 2, {}).find((group) => group.id === 'app/api')!;

    assert.deepStrictEqual(api.metrics, {});
  });

  test('Should expose extensive metrics per file for the anomaly score', () => {
    // Without this, a big folder would go red for being big (SPEC-008 §6.4).
    const api = aggregateNodes(nodes, 2, AGG).find((group) => group.id === 'app/api')!;

    assert.strictEqual(api.metricsPerFile.lineCount, 200);
    assert.strictEqual(api.metricsPerFile.commentRatio, 15, 'intensive metrics are already per file');
    assert.strictEqual(api.metricsPerFile.nestingDepth, 7);
  });

  test('Should leave a one-file group with the values of that file', () => {
    const db = aggregateNodes(nodes, 2, AGG).find((group) => group.id === 'app/db')!;

    assert.strictEqual(db.fileCount, 1);
    assert.strictEqual(db.metrics.lineCount, 50);
    assert.strictEqual(db.metrics.commentRatio, 5);
    assert.strictEqual(db.metrics.nestingDepth, 2);
  });

  test('Should record the members in a stable order', () => {
    const api = aggregateNodes(nodes, 2, AGG).find((group) => group.id === 'app/api')!;

    assert.deepStrictEqual(api.memberIds, ['app/api/orders.py', 'app/api/users.py']);
  });

  test('Should label a group by its last segment', () => {
    const api = aggregateNodes(nodes, 2, AGG).find((group) => group.id === 'app/api')!;

    assert.strictEqual(api.label, 'api');
  });

  test('Should fall back to the full path when two groups share a last segment', () => {
    const ambiguous = [
      file('app/orders/handlers/a.py'),
      file('app/billing/handlers/b.py')
    ];
    const groups = aggregateNodes(ambiguous, 3, AGG);

    assert.deepStrictEqual(
      groups.map((group) => group.label).sort(),
      ['app/billing/handlers', 'app/orders/handlers']
    );
  });

  test('Should ignore non-numeric metric values', () => {
    const groups = aggregateNodes([
      file('app/a.py', { lineCount: 100 }),
      file('app/b.py', { lineCount: NaN as unknown as number })
    ], 1, AGG);

    assert.strictEqual(groups[0].metrics.lineCount, 100);
  });
});

suite('Edge aggregation Test Suite', () => {
  const groupOf = (id: string) => ({
    'app/api/a.py': 'app/api',
    'app/api/b.py': 'app/api',
    'app/db/r.py': 'app/db'
  } as Record<string, string>)[id];

  test('Should collapse repeated edges into one with a weight', () => {
    const result = aggregateEdges(
      [edge('app/api/a.py', 'app/db/r.py'), edge('app/api/b.py', 'app/db/r.py')],
      groupOf
    );

    assert.strictEqual(result.edges.length, 1);
    assert.strictEqual(result.edges[0].weight, 2);
  });

  test('Should keep relation types apart', () => {
    const result = aggregateEdges([
      edge('app/api/a.py', 'app/db/r.py', 'IMPORTS'),
      edge('app/api/a.py', 'app/db/r.py', 'EXTENDS')
    ], groupOf);

    assert.strictEqual(result.edges.length, 2);
  });

  test('Should count an edge inside a group as internal coupling', () => {
    const result = aggregateEdges([edge('app/api/a.py', 'app/api/b.py')], groupOf);

    assert.strictEqual(result.edges.length, 0, 'no self-loops in the grouped graph');
    assert.strictEqual(result.internalByGroup.get('app/api'), 1);
  });

  test('Should drop edges whose endpoints are not in the node set', () => {
    const result = aggregateEdges([edge('app/api/a.py', 'gone.py')], groupOf);

    assert.strictEqual(result.edges.length, 0);
    assert.strictEqual(result.droppedEdges, 1);
  });

  test('Should conserve every edge across the three buckets', () => {
    // The safety net against silent aggregation bugs: nothing appears or disappears.
    const edges = [
      edge('app/api/a.py', 'app/db/r.py'),
      edge('app/api/b.py', 'app/db/r.py'),
      edge('app/api/a.py', 'app/api/b.py'),
      edge('app/db/r.py', 'app/api/a.py'),
      edge('app/api/a.py', 'gone.py')
    ];
    const result = aggregateEdges(edges, groupOf);

    const weightTotal = result.edges.reduce((total, item) => total + item.weight, 0);
    const internalTotal = Array.from(result.internalByGroup.values())
      .reduce((total, count) => total + count, 0);

    assert.strictEqual(weightTotal + internalTotal + result.droppedEdges, edges.length);
  });
});

suite('Grouped graph Test Suite', () => {
  function buildGraph(): Graph {
    return {
      nodes: [
        file('app/api/users.py', { lineCount: 100, commentRatio: 10, nestingDepth: 3 }),
        file('app/api/orders.py', { lineCount: 300, commentRatio: 20, nestingDepth: 7 }),
        file('app/db/repo.py', { lineCount: 50, commentRatio: 5, nestingDepth: 2 }),
        file('main.py', { lineCount: 20, commentRatio: 0, nestingDepth: 1 }),
        { id: 'external:requests' }
      ],
      edges: [
        edge('app/api/users.py', 'app/db/repo.py'),
        edge('app/api/orders.py', 'app/db/repo.py'),
        edge('app/api/users.py', 'app/api/orders.py'),
        edge('main.py', 'app/api/users.py'),
        edge('app/db/repo.py', 'external:requests')
      ]
    };
  }

  test('Should return the graph untouched at level zero', () => {
    const graph = buildGraph();
    const grouped = groupGraph(graph, 0, AGG);

    assert.strictEqual(grouped.grouped, false);
    assert.strictEqual(grouped.nodes, graph.nodes);
    assert.strictEqual(grouped.edges, graph.edges);
  });

  test('Should get coarser as the level keeps fewer path segments', () => {
    // The level counts segments from the root, so a *lower* level is the coarser one. Level 0 is
    // the special case: no grouping at all, the finest partition of them all.
    const graph = buildGraph();
    const countAt = (level: number) => {
      clearGroupingCache();
      return groupGraph(graph, level, AGG).nodes.length;
    };

    const files = countAt(0);
    const byLevel = [1, 2, 3].map(countAt);

    for (let index = 1; index < byLevel.length; index++) {
      assert.ok(
        byLevel[index] >= byLevel[index - 1],
        `keeping more segments should not merge groups: ${byLevel.join(',')}`
      );
    }

    assert.ok(
      files >= byLevel[byLevel.length - 1],
      `no grouping should be the finest of all: files=${files} vs ${byLevel.join(',')}`
    );
  });

  test('Should never produce more nodes than there are files', () => {
    const graph = buildGraph();

    for (const level of [1, 2, 3, 6]) {
      clearGroupingCache();
      assert.ok(groupGraph(graph, level, AGG).nodes.length <= graph.nodes.length);
    }
  });

  test('Should place root files and external nodes in their own groups', () => {
    const grouped = groupGraph(buildGraph(), 2, AGG);
    const ids = grouped.nodes.map((node) => node.id).sort();

    assert.deepStrictEqual(ids, [ROOT_GROUP_ID, 'app/api', 'app/db', EXTERNAL_GROUP_ID].sort());
  });

  test('Should recompute degrees over the grouped edges', () => {
    const grouped = groupGraph(buildGraph(), 2, AGG);
    const api = grouped.nodes.find((node) => node.id === 'app/api')!;

    // api -> db, and root -> api. The api-internal edge is not a degree.
    assert.strictEqual(api.outDegree, 1);
    assert.strictEqual(api.inDegree, 1);
    assert.strictEqual(api.internalEdges, 1);
    assert.strictEqual(api.isIsolated, false);
  });

  test('Should conserve every edge once grouped', () => {
    const graph = buildGraph();
    const grouped = groupGraph(graph, 2, AGG);
    const weightTotal = grouped.edges.reduce((total, item) => total + item.weight, 0);

    assert.strictEqual(weightTotal + grouped.internalEdges + grouped.droppedEdges, graph.edges.length);
  });

  test('Should map every file to its group', () => {
    const grouped = groupGraph(buildGraph(), 2, AGG);

    assert.strictEqual(grouped.groupOfNode.get('app/api/users.py'), 'app/api');
    assert.strictEqual(grouped.groupOfNode.get('main.py'), ROOT_GROUP_ID);
    assert.strictEqual(grouped.groupOfNode.get('external:requests'), EXTERNAL_GROUP_ID);
  });

  test('Should be deterministic regardless of input order', () => {
    const graph = buildGraph();
    const straight = groupGraph(graph, 2, AGG);
    clearGroupingCache();
    const reversed = groupGraph(
      { nodes: [...graph.nodes].reverse(), edges: [...graph.edges].reverse() },
      2,
      AGG
    );

    assert.deepStrictEqual(
      reversed.nodes.map((node) => [node.id, node.fileCount, node.metrics.lineCount]),
      straight.nodes.map((node) => [node.id, node.fileCount, node.metrics.lineCount])
    );
    assert.deepStrictEqual(
      reversed.edges.map((item) => item.id),
      straight.edges.map((item) => item.id)
    );
  });

  test('Should serve a repeated call from the cache', () => {
    const graph = buildGraph();
    const first = groupGraph(graph, 2, AGG);

    assert.strictEqual(groupGraph(graph, 2, AGG), first);
  });

  test('Should recompute when the level changes', () => {
    const graph = buildGraph();
    const atTwo = groupGraph(graph, 2, AGG);
    const atOne = groupGraph(graph, 1, AGG);

    assert.notStrictEqual(atOne, atTwo);
    assert.ok(atOne.nodes.length < atTwo.nodes.length);
  });

  test('Should tolerate an empty graph', () => {
    const grouped = groupGraph({ nodes: [], edges: [] }, 2, AGG);

    assert.deepStrictEqual(grouped.nodes, []);
    assert.deepStrictEqual(grouped.edges, []);
  });
});

suite('Metric aggregation registry Test Suite', () => {
  test('Should declare an aggregation for every registered metric', () => {
    MetricFactory.initializeRegistry();
    const aggregations = MetricFactory.getMetricAggregations();
    const valid = new Set(['sum', 'average', 'max', 'none']);

    assert.ok(Object.keys(aggregations).length > 20);
    for (const [metricName, aggregation] of Object.entries(aggregations)) {
      assert.ok(valid.has(aggregation), `${metricName} has an invalid aggregation: ${aggregation}`);
    }
  });

  test('Should sum the metrics that scale with the amount of code', () => {
    MetricFactory.initializeRegistry();
    const aggregations = MetricFactory.getMetricAggregations();

    for (const metricName of ['lineCount', 'ifCount', 'loopCount', 'cognitiveComplexity']) {
      assert.strictEqual(aggregations[metricName], 'sum', metricName);
    }
  });

  test('Should average the metrics that are already normalized', () => {
    MetricFactory.initializeRegistry();
    const aggregations = MetricFactory.getMetricAggregations();

    for (const metricName of ['commentRatio', 'methodCohesion', 'averageMethodSize']) {
      assert.strictEqual(aggregations[metricName], 'average', metricName);
    }
  });

  test('Should take the maximum of nesting depth and skip the type code', () => {
    MetricFactory.initializeRegistry();
    const aggregations = MetricFactory.getMetricAggregations();

    assert.strictEqual(aggregations.nestingDepth, 'max');
    assert.strictEqual(aggregations.objectType, 'none');
  });
});

suite('Selection continuity across levels Test Suite', () => {
  const remapSelection = (grouping as unknown as {
    remapSelection(selectedId: string | undefined, previous: GroupedGraph | null, next: GroupedGraph): string | undefined;
  }).remapSelection;

  function graphOf(): Graph {
    return {
      nodes: [
        file('app/api/users.py', { lineCount: 100 }),
        file('app/api/orders.py', { lineCount: 200 }),
        file('app/db/repo.py', { lineCount: 50 })
      ],
      edges: [edge('app/api/users.py', 'app/db/repo.py')]
    };
  }

  function at(level: number): GroupedGraph {
    clearGroupingCache();
    return groupGraph(graphOf(), level, AGG);
  }

  test('Should carry a selected file up to its group', () => {
    // Losing the selection every time the slider moves would make exploring impossible.
    const files = at(0);
    const grouped = at(2);

    assert.strictEqual(remapSelection('app/api/users.py', files, grouped), 'app/api');
  });

  test('Should carry a selected group across grouping levels', () => {
    const fine = at(2);
    const coarse = at(1);

    assert.strictEqual(remapSelection('app/api', fine, coarse), 'app');
  });

  test('Should carry a selection back down to the finer group', () => {
    const coarse = at(1);
    const fine = at(2);

    // The anchor is the group's first member, so it lands on that member's finer group.
    assert.strictEqual(remapSelection('app', coarse, fine), 'app/api');
  });

  test('Should drop the selection when going back to files', () => {
    // Picking one arbitrary member would be a guess, so FR-9 discards instead.
    assert.strictEqual(remapSelection('app/api', at(2), at(0)), undefined);
  });

  test('Should keep a file selected when grouping stays off', () => {
    assert.strictEqual(remapSelection('app/api/users.py', at(0), at(0)), 'app/api/users.py');
  });

  test('Should return nothing when nothing was selected', () => {
    assert.strictEqual(remapSelection(undefined, at(0), at(2)), undefined);
  });

  test('Should return nothing for a selection that no longer exists', () => {
    assert.strictEqual(remapSelection('gone.py', at(0), at(2)), undefined);
  });
});
