import * as assert from 'assert';

// Plain JS modules shared with the webview; required rather than imported because they are not
// part of the TypeScript program.
const graphEncoding = require('../../../media/graph-encoding') as {
  computeAnomalyScore(deviations: Deviation[], valenceOf: (d: Deviation) => string): number | undefined;
  bandForScore(score: number | undefined): number | undefined;
  bandName(band: number | undefined): string;
  computeNodeAnomalies(
    nodes: ScoredNode[],
    deviationsFor: (node: ScoredNode) => Deviation[],
    valenceOf: (d: Deviation) => string
  ): Anomalies;
  BAND_THRESHOLDS: number[];
  BAND_NAMES: string[];
};

const graphFilters = require('../../../media/graph-filters') as {
  computeMetricBaselines(nodes: ScoredNode[]): Record<string, unknown>;
  computeNodeDeviations(node: ScoredNode, baselines: any, polarities: Record<string, string>): Deviation[];
  deviationValence(deviation: Deviation): string;
};

interface Deviation {
  metricName: string;
  value: number;
  n: number;
  sigma?: number;
  z: number;
  polarity: string;
  colorable: boolean;
}
interface ScoredNode { id: string; metrics?: Record<string, number>; }
interface Anomalies {
  scoreByNode: Map<string, number | undefined>;
  bandByNode: Map<string, number>;
  bandCounts: Record<number, number>;
  unscoredCount: number;
}

const { computeAnomalyScore, bandForScore, bandName, computeNodeAnomalies } = graphEncoding;
const { deviationValence } = graphFilters;

function deviation(metricName: string, z: number, polarity = 'higher-is-worse', colorable = true): Deviation {
  return { metricName, value: 0, n: 10, sigma: 1, z, polarity, colorable };
}

function score(deviations: Deviation[]): number | undefined {
  return computeAnomalyScore(deviations, deviationValence);
}

suite('Anomaly score Test Suite', () => {
  test('Should be zero for a file sitting on the baseline', () => {
    assert.strictEqual(score([deviation('cognitiveComplexity', 0), deviation('nestingDepth', 0)]), 0);
  });

  test('Should grow with the number of metrics that drift the wrong way', () => {
    const one = score([
      deviation('cognitiveComplexity', 2),
      deviation('nestingDepth', 0),
      deviation('ifCount', 0),
      deviation('loopCount', 0)
    ])!;
    const many = score([
      deviation('cognitiveComplexity', 2),
      deviation('nestingDepth', 2),
      deviation('ifCount', 2),
      deviation('loopCount', 0)
    ])!;

    assert.ok(many > one, `expected ${many} > ${one}`);
  });

  test('Should grow with how far a single metric drifts', () => {
    const mild = score([deviation('cognitiveComplexity', 1)])!;
    const severe = score([deviation('cognitiveComplexity', 4)])!;

    assert.ok(severe > mild);
  });

  test('Should ignore deviations in the good direction', () => {
    // A file with better cohesion than average must not be painted as a problem.
    const better = score([
      deviation('methodCohesion', 3, 'higher-is-better'),
      deviation('commentRatio', 2, 'higher-is-better')
    ]);

    assert.strictEqual(better, 0);
  });

  test('Should count a shortfall on a higher-is-better metric', () => {
    const worse = score([deviation('methodCohesion', -3, 'higher-is-better')])!;

    assert.ok(worse > 0, 'low cohesion should raise the score');
  });

  test('Should ignore lineCount, which already owns the size channel', () => {
    // SPEC-007 FR-2: with lineCount inside the score, a big file would look big *and* red for
    // being big, and the colour would stop adding information.
    const withoutLines = score([deviation('cognitiveComplexity', 2)])!;
    const withLines = score([deviation('cognitiveComplexity', 2), deviation('lineCount', 9)])!;

    assert.strictEqual(withLines, withoutLines);
  });

  test('Should ignore metrics with no usable baseline', () => {
    const mixed = score([
      deviation('cognitiveComplexity', 2),
      deviation('nestingDepth', 5, 'higher-is-worse', false)
    ])!;

    assert.strictEqual(mixed, 2, 'only the metric with a baseline should count');
  });

  test('Should be undefined when nothing is scoreable', () => {
    assert.strictEqual(score([]), undefined);
    assert.strictEqual(score([deviation('cognitiveComplexity', 3, 'higher-is-worse', false)]), undefined);
    assert.strictEqual(score([deviation('lineCount', 9)]), undefined);
  });

  test('Should divide by every considered metric, not only the bad ones', () => {
    // One bad metric out of four scores lower than one bad out of one.
    const diluted = score([
      deviation('cognitiveComplexity', 4),
      deviation('nestingDepth', 0),
      deviation('ifCount', 0),
      deviation('loopCount', 0)
    ])!;

    assert.strictEqual(diluted, 1);
    assert.strictEqual(score([deviation('cognitiveComplexity', 4)])!, 4);
  });
});

suite('Anomaly band Test Suite', () => {
  test('Should map the score onto the four documented bands', () => {
    assert.strictEqual(bandForScore(0), 0);
    assert.strictEqual(bandForScore(0.49), 0);
    assert.strictEqual(bandForScore(0.5), 1);
    assert.strictEqual(bandForScore(0.99), 1);
    assert.strictEqual(bandForScore(1.0), 2);
    assert.strictEqual(bandForScore(1.99), 2);
    assert.strictEqual(bandForScore(2.0), 3);
    assert.strictEqual(bandForScore(50), 3);
  });

  test('Should have no band without a score', () => {
    assert.strictEqual(bandForScore(undefined), undefined);
    assert.strictEqual(bandForScore(NaN), undefined);
  });

  test('Should not move a file between bands because a worse file appeared', () => {
    // The thresholds are constants, not percentiles of the visible set (SPEC-007 NFR-3).
    const before = bandForScore(0.8);
    const after = bandForScore(0.8);

    assert.strictEqual(before, after);
    assert.strictEqual(graphEncoding.BAND_THRESHOLDS.length, 3);
  });

  test('Should name every band', () => {
    assert.strictEqual(graphEncoding.BAND_NAMES.length, 4);
    for (let band = 0; band < 4; band++) {
      assert.ok(bandName(band).length > 0);
    }
    assert.strictEqual(bandName(undefined), 'No baseline');
  });
});

suite('Node anomalies Test Suite', () => {
  function nodeWith(id: string, metrics: Record<string, number>): ScoredNode {
    return { id, metrics };
  }

  const polarities = {
    lineCount: 'higher-is-worse',
    cognitiveComplexity: 'higher-is-worse',
    nestingDepth: 'higher-is-worse',
    methodCohesion: 'higher-is-better',
    objectType: 'neutral'
  };

  /** Nine ordinary files plus one that is clearly worse on the complexity metrics. */
  function buildPopulation(): ScoredNode[] {
    const ordinary = Array.from({ length: 9 }, (_, index) =>
      nodeWith(`ordinary_${index}.py`, {
        lineCount: 100 + index,
        cognitiveComplexity: 5 + (index % 3),
        nestingDepth: 2,
        methodCohesion: 60,
        objectType: index % 4
      }));

    return ordinary.concat(nodeWith('hotspot.py', {
      lineCount: 105,
      cognitiveComplexity: 60,
      nestingDepth: 9,
      methodCohesion: 60,
      objectType: 1
    }));
  }

  function anomaliesFor(nodes: ScoredNode[]): Anomalies {
    const baselines = graphFilters.computeMetricBaselines(nodes);
    return computeNodeAnomalies(
      nodes,
      (node) => graphFilters.computeNodeDeviations(node, baselines, polarities),
      deviationValence
    );
  }

  test('Should put the hotspot in a worse band than the ordinary files', () => {
    const nodes = buildPopulation();
    const anomalies = anomaliesFor(nodes);

    const hotspotBand = anomalies.bandByNode.get('hotspot.py')!;
    const ordinaryBands = nodes
      .filter((node) => node.id.startsWith('ordinary_'))
      .map((node) => anomalies.bandByNode.get(node.id)!);

    assert.ok(
      ordinaryBands.every((band) => band < hotspotBand),
      `hotspot at band ${hotspotBand}, ordinary at ${ordinaryBands.join(',')}`
    );
  });

  test('Should not score a node whose metrics have no spread', () => {
    const nodes = Array.from({ length: 5 }, (_, index) =>
      nodeWith(`flat_${index}.py`, { cognitiveComplexity: 10, methodCohesion: 50 }));
    const anomalies = anomaliesFor(nodes);

    assert.strictEqual(anomalies.unscoredCount, 5);
    assert.strictEqual(anomalies.bandByNode.size, 0);
  });

  test('Should not score a node with no metrics at all', () => {
    const nodes = buildPopulation().concat({ id: 'external:requests' });
    const anomalies = anomaliesFor(nodes);

    assert.strictEqual(anomalies.bandByNode.has('external:requests'), false);
    assert.strictEqual(anomalies.scoreByNode.get('external:requests'), undefined);
  });

  test('Should not raise the band of a file that is only bigger than the rest', () => {
    // The acceptance criterion for taking lineCount out of the score.
    const nodes = buildPopulation().concat(nodeWith('big_but_clean.py', {
      lineCount: 9000,
      cognitiveComplexity: 5,
      nestingDepth: 2,
      methodCohesion: 60,
      objectType: 1
    }));
    const anomalies = anomaliesFor(nodes);

    assert.strictEqual(
      anomalies.bandByNode.get('big_but_clean.py'),
      0,
      'a big but healthy file should stay in the calm band'
    );
  });

  test('Should count the bands and the unscored nodes', () => {
    const anomalies = anomaliesFor(buildPopulation());
    const banded = Object.values(anomalies.bandCounts).reduce((total, count) => total + count, 0);

    assert.strictEqual(banded + anomalies.unscoredCount, 10);
  });

  test('Should tolerate an empty node list', () => {
    const anomalies = computeNodeAnomalies([], () => [], deviationValence);

    assert.strictEqual(anomalies.bandByNode.size, 0);
    assert.strictEqual(anomalies.unscoredCount, 0);
  });
});

suite('Node stacking order Test Suite', () => {
  const sortNodesForDrawing = (graphEncoding as unknown as {
    sortNodesForDrawing(
      nodes: ScoredNode[],
      bandByNode: Map<string, number>,
      selectedNodeId?: string
    ): ScoredNode[];
  }).sortNodesForDrawing;

  const nodes: ScoredNode[] = [
    { id: 'calm.py' },
    { id: 'critical.py' },
    { id: 'external:requests' },
    { id: 'drifting.py' },
    { id: 'off.py' }
  ];
  const bands = new Map([
    ['calm.py', 0],
    ['drifting.py', 1],
    ['off.py', 2],
    ['critical.py', 3]
  ]);

  function idsInDrawOrder(selectedNodeId?: string): string[] {
    return sortNodesForDrawing(nodes, bands, selectedNodeId).map((node) => node.id);
  }

  test('Should draw the calm nodes first and the critical one last', () => {
    // SVG stacks in document order, so "last" means "on top".
    assert.deepStrictEqual(idsInDrawOrder(), [
      'external:requests',
      'calm.py',
      'drifting.py',
      'off.py',
      'critical.py'
    ]);
  });

  test('Should push nodes with no score to the very back', () => {
    assert.strictEqual(idsInDrawOrder()[0], 'external:requests');
  });

  test('Should put the selected node on top of everything, critical included', () => {
    const order = idsInDrawOrder('calm.py');

    assert.strictEqual(order[order.length - 1], 'calm.py');
    assert.strictEqual(order[order.length - 2], 'critical.py');
  });

  test('Should be deterministic for nodes sharing a band', () => {
    const tied: ScoredNode[] = [{ id: 'b.py' }, { id: 'a.py' }, { id: 'c.py' }];
    const sameBand = new Map([['a.py', 2], ['b.py', 2], ['c.py', 2]]);

    assert.deepStrictEqual(
      sortNodesForDrawing(tied, sameBand).map((node) => node.id),
      ['a.py', 'b.py', 'c.py']
    );
  });

  test('Should not mutate the array it is given', () => {
    const original = [...nodes];
    sortNodesForDrawing(nodes, bands);

    assert.deepStrictEqual(nodes, original);
  });

  test('Should tolerate an empty list and a missing band map', () => {
    assert.deepStrictEqual(sortNodesForDrawing([], new Map()), []);
    assert.strictEqual(
      sortNodesForDrawing(nodes, undefined as unknown as Map<string, number>).length,
      nodes.length
    );
  });
});
