import * as assert from 'assert';
import { MetricFactory } from '../../metrics/MetricFactory';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const graphFilters = require('../../../media/graph-filters') as {
  computeMetricBaselines(nodes: Node[]): Record<string, Baseline>;
  computeNodeDeviations(node: Node, baselines: Record<string, Baseline>, polarities: Record<string, string>): Deviation[];
  deviationValence(deviation: Deviation): string;
  deviationStep(deviation: Deviation): number;
  deviationMagnitudeRatio(deviation: Deviation): number;
  MIN_BASELINE_SAMPLES: number;
  DEVIATION_STEPS: number;
};

interface Node { id: string; metrics: Record<string, number>; }
interface Baseline { metricName: string; n: number; mean: number; sigma: number; }
interface Deviation {
  metricName: string;
  value: number;
  n: number;
  sigma?: number;
  z: number;
  polarity: string;
  colorable: boolean;
}

const {
  computeMetricBaselines,
  computeNodeDeviations,
  deviationValence,
  deviationStep,
  deviationMagnitudeRatio
} = graphFilters;

/** Five files whose lineCount is 10,20,30,40,50 → mean 30, sigma 14.142. */
function buildNodes(): Node[] {
  return [10, 20, 30, 40, 50].map((lineCount, index) => ({
    id: `file${index}.py`,
    metrics: { lineCount, methodCohesion: 50, objectType: index }
  }));
}

suite('Metric baseline Test Suite', () => {
  test('Should compute mean and sigma per metric', () => {
    const baselines = computeMetricBaselines(buildNodes());

    assert.strictEqual(baselines.lineCount.n, 5);
    assert.strictEqual(baselines.lineCount.mean, 30);
    assert.ok(Math.abs(baselines.lineCount.sigma - 14.1421) < 0.001);
  });

  test('Should report zero spread when every file shares a value', () => {
    const baselines = computeMetricBaselines(buildNodes());

    assert.strictEqual(baselines.methodCohesion.mean, 50);
    assert.strictEqual(baselines.methodCohesion.sigma, 0);
  });

  test('Should ignore non-numeric metric values', () => {
    const baselines = computeMetricBaselines([
      { id: 'a', metrics: { lineCount: 10 } },
      { id: 'b', metrics: { lineCount: NaN as unknown as number } },
      { id: 'c', metrics: { lineCount: 20 } }
    ]);

    assert.strictEqual(baselines.lineCount.n, 2);
    assert.strictEqual(baselines.lineCount.mean, 15);
  });

  test('Should return an empty baseline set for no nodes', () => {
    assert.deepStrictEqual(computeMetricBaselines([]), {});
  });
});

suite('Metric deviation Test Suite', () => {
  const polarities = {
    lineCount: 'higher-is-worse',
    methodCohesion: 'higher-is-better',
    objectType: 'neutral'
  };

  test('Should compute the z score against the baseline', () => {
    const nodes = buildNodes();
    const baselines = computeMetricBaselines(nodes);
    const deviations = computeNodeDeviations(
      { id: 'hot.py', metrics: { lineCount: 58.28 } },
      baselines,
      polarities
    );

    assert.strictEqual(deviations.length, 1);
    assert.ok(Math.abs(deviations[0].z - 2) < 0.01, `expected ~2 sigma, got ${deviations[0].z}`);
  });

  test('Should sort by deviation magnitude, not by raw value', () => {
    // lineCount is in the hundreds and commentRatio in the units, but commentRatio is the
    // metric that actually stands out. A raw sort would rank lineCount first.
    const nodes = [
      { id: 'a', metrics: { lineCount: 100, commentRatio: 10 } },
      { id: 'b', metrics: { lineCount: 110, commentRatio: 11 } },
      { id: 'c', metrics: { lineCount: 90, commentRatio: 9 } }
    ];
    const baselines = computeMetricBaselines(nodes);
    const deviations = computeNodeDeviations(
      { id: 'odd.py', metrics: { lineCount: 105, commentRatio: 40 } },
      baselines,
      { lineCount: 'higher-is-worse', commentRatio: 'higher-is-better' }
    );

    assert.strictEqual(deviations[0].metricName, 'commentRatio');
    assert.strictEqual(deviations[1].metricName, 'lineCount');
  });

  test('Should not claim a deviation when the baseline has no spread', () => {
    const baselines = computeMetricBaselines(buildNodes());
    const deviations = computeNodeDeviations(
      { id: 'x.py', metrics: { methodCohesion: 90 } },
      baselines,
      polarities
    );

    assert.strictEqual(deviations[0].z, 0);
    assert.strictEqual(deviations[0].colorable, false);
  });

  test('Should not claim a deviation below the minimum sample size', () => {
    const nodes = [
      { id: 'a', metrics: { lineCount: 10 } },
      { id: 'b', metrics: { lineCount: 90 } }
    ];
    const baselines = computeMetricBaselines(nodes);
    const deviations = computeNodeDeviations(
      { id: 'c.py', metrics: { lineCount: 500 } },
      baselines,
      polarities
    );

    assert.strictEqual(deviations[0].n, 2);
    assert.strictEqual(deviations[0].z, 0);
    assert.strictEqual(deviations[0].colorable, false);
  });

  test('Should never colour a neutral metric', () => {
    // objectType is a type code, so a distance from its mean carries no meaning.
    const baselines = computeMetricBaselines(buildNodes());
    const deviations = computeNodeDeviations(
      { id: 'x.py', metrics: { objectType: 4 } },
      baselines,
      polarities
    );

    assert.strictEqual(deviations[0].polarity, 'neutral');
    assert.strictEqual(deviations[0].colorable, false);
    assert.strictEqual(deviationValence(deviations[0]), 'neutral');
  });

  test('Should default an undeclared metric to neutral', () => {
    const baselines = computeMetricBaselines(buildNodes());
    const deviations = computeNodeDeviations(
      { id: 'x.py', metrics: { lineCount: 50 } },
      baselines,
      {}
    );

    assert.strictEqual(deviations[0].polarity, 'neutral');
    assert.strictEqual(deviations[0].colorable, false);
  });
});

suite('Deviation valence Test Suite', () => {
  const nodes = buildNodes();
  const baselines = computeMetricBaselines(nodes);

  function deviationFor(metricName: string, value: number, polarity: string): Deviation {
    return computeNodeDeviations(
      { id: 'x.py', metrics: { [metricName]: value } },
      baselines,
      { [metricName]: polarity }
    )[0];
  }

  test('Should flag a high higher-is-worse metric as concerning', () => {
    assert.strictEqual(deviationValence(deviationFor('lineCount', 60, 'higher-is-worse')), 'concerning');
  });

  test('Should read a low higher-is-worse metric as reassuring', () => {
    assert.strictEqual(deviationValence(deviationFor('lineCount', 5, 'higher-is-worse')), 'reassuring');
  });

  test('Should not flag a high higher-is-better metric as concerning', () => {
    // The inversion the original proposal would have got wrong: high cohesion is not an alarm.
    assert.strictEqual(deviationValence(deviationFor('lineCount', 60, 'higher-is-better')), 'reassuring');
  });

  test('Should flag a low higher-is-better metric as concerning', () => {
    assert.strictEqual(deviationValence(deviationFor('lineCount', 5, 'higher-is-better')), 'concerning');
  });

  test('Should place a value at the baseline on the neutral midpoint', () => {
    assert.strictEqual(deviationValence(deviationFor('lineCount', 30, 'higher-is-worse')), 'neutral');
  });
});

suite('Deviation scale steps Test Suite', () => {
  function fakeDeviation(z: number, polarity = 'higher-is-worse', colorable = true): Deviation {
    return { metricName: 'm', value: 0, n: 10, sigma: 1, z, polarity, colorable };
  }

  test('Should use the neutral step at the midpoint', () => {
    assert.strictEqual(deviationStep(fakeDeviation(0)), 0);
    assert.strictEqual(deviationStep(fakeDeviation(1.5, 'neutral')), 0);
    assert.strictEqual(deviationStep(fakeDeviation(1.5, 'higher-is-worse', false)), 0);
  });

  test('Should step up with magnitude, symmetrically on both arms', () => {
    assert.strictEqual(deviationStep(fakeDeviation(0.5)), 1);
    assert.strictEqual(deviationStep(fakeDeviation(-0.5)), 1);
    assert.strictEqual(deviationStep(fakeDeviation(1.5)), 2);
    assert.strictEqual(deviationStep(fakeDeviation(-1.5)), 2);
    assert.strictEqual(deviationStep(fakeDeviation(2.5)), 3);
    assert.strictEqual(deviationStep(fakeDeviation(-2.5)), 3);
  });

  test('Should saturate the bar length at the far end of the scale', () => {
    assert.strictEqual(deviationMagnitudeRatio(fakeDeviation(0)), 0);
    assert.ok(Math.abs(deviationMagnitudeRatio(fakeDeviation(1.5)) - 0.5) < 0.001);
    assert.strictEqual(deviationMagnitudeRatio(fakeDeviation(3)), 1);
    assert.strictEqual(deviationMagnitudeRatio(fakeDeviation(99)), 1);
    assert.strictEqual(deviationMagnitudeRatio(fakeDeviation(-99)), 1);
  });
});

suite('Metric polarity registry Test Suite', () => {
  test('Should declare a polarity for every registered metric', () => {
    MetricFactory.initializeRegistry();
    const polarities = MetricFactory.getMetricPolarities();
    const valid = new Set(['higher-is-worse', 'higher-is-better', 'neutral']);

    assert.ok(Object.keys(polarities).length > 20, 'expected the registry to be populated');

    for (const [metricName, polarity] of Object.entries(polarities)) {
      assert.ok(valid.has(polarity), `${metricName} has an invalid polarity: ${polarity}`);
    }
  });

  test('Should not treat a type code as a quality signal', () => {
    MetricFactory.initializeRegistry();
    const polarities = MetricFactory.getMetricPolarities();

    assert.strictEqual(polarities.objectType, 'neutral');
  });

  test('Should treat cohesion and comment ratio as higher-is-better', () => {
    MetricFactory.initializeRegistry();
    const polarities = MetricFactory.getMetricPolarities();

    assert.strictEqual(polarities.methodCohesion, 'higher-is-better');
    assert.strictEqual(polarities.commentRatio, 'higher-is-better');
  });

  test('Should treat complexity and duplication as higher-is-worse', () => {
    MetricFactory.initializeRegistry();
    const polarities = MetricFactory.getMetricPolarities();

    assert.strictEqual(polarities.cognitiveComplexity, 'higher-is-worse');
    assert.strictEqual(polarities.codeDuplicationV2, 'higher-is-worse');
    assert.strictEqual(polarities.nestingDepth, 'higher-is-worse');
  });
});
