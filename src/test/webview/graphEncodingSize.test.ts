import * as assert from 'assert';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const graphEncoding = require('../../../media/graph-encoding') as {
  computeSizeDomain(nodes: EncodedNode[]): SizeDomain;
  radiusForLineCount(lineCount: unknown, domain: SizeDomain): number;
  computeNodeSizing(nodes: EncodedNode[]): { radiusByNode: Map<string, number>, domain: SizeDomain };
  clearEncodingCache(): void;
  percentile(sortedValues: number[], fraction: number): number;
  MIN_RADIUS: number;
  MAX_RADIUS: number;
  SIZE_SATURATION_PERCENTILE: number;
  METRICS_WITH_OWN_CHANNEL: Set<string>;
};

interface EncodedNode { id: string; metrics?: Record<string, number>; }
interface SizeDomain { saturation: number; min: number; max: number; sampleSize: number; }

const {
  computeSizeDomain,
  radiusForLineCount,
  computeNodeSizing,
  clearEncodingCache,
  percentile,
  MIN_RADIUS,
  MAX_RADIUS
} = graphEncoding;

setup(() => clearEncodingCache());

function node(id: string, lineCount?: number): EncodedNode {
  return lineCount === undefined ? { id } : { id, metrics: { lineCount } };
}

/** A domain wide enough that neither clamp interferes with the tests. */
function domainWithSaturation(saturation: number): SizeDomain {
  return { saturation, min: 1, max: saturation, sampleSize: 10 };
}

suite('Percentile Test Suite', () => {
  test('Should interpolate between the surrounding values', () => {
    assert.strictEqual(percentile([0, 10], 0.5), 5);
    assert.strictEqual(percentile([0, 100], 0.9), 90);
  });

  test('Should return the ends at the extremes', () => {
    assert.strictEqual(percentile([5, 10, 15], 0), 5);
    assert.strictEqual(percentile([5, 10, 15], 1), 15);
  });

  test('Should tolerate short inputs', () => {
    assert.strictEqual(percentile([], 0.9), 0);
    assert.strictEqual(percentile([42], 0.9), 42);
  });
});

suite('Size domain Test Suite', () => {
  test('Should saturate at an upper percentile, not at the maximum', () => {
    // This is what stops one huge file from setting the scale for everybody else.
    const nodes = Array.from({ length: 10 }, (_, index) => node(`f${index}.py`, (index + 1) * 10));
    const domain = computeSizeDomain(nodes);

    assert.strictEqual(domain.max, 100);
    assert.ok(domain.saturation < domain.max, 'saturation should sit below the maximum');
    assert.strictEqual(domain.saturation, 77.5);
  });

  test('Should not let a small skewed sample drag the reference into the tail', () => {
    // Eight files where one is an order of magnitude bigger. A percentile too close to the top
    // interpolates towards that outlier and crushes the ordinary files against the minimum.
    const nodes = [12, 48, 95, 140, 210, 260, 480, 3200]
      .map((lineCount, index) => node(`f${index}.py`, lineCount));
    const domain = computeSizeDomain(nodes);

    assert.ok(
      domain.saturation < 600,
      `the reference landed in the tail at ${domain.saturation}`
    );
  });

  test('Should ignore nodes without the size metric', () => {
    // External and unresolved nodes have no metrics and must not distort the domain (FR-5).
    const domain = computeSizeDomain([
      node('a.py', 100),
      node('b.py', 200),
      node('external:requests')
    ]);

    assert.strictEqual(domain.sampleSize, 2);
  });

  test('Should ignore non-positive and malformed values', () => {
    const domain = computeSizeDomain([
      node('a.py', 100),
      node('b.py', 0),
      node('c.py', -5),
      node('d.py', NaN)
    ]);

    assert.strictEqual(domain.sampleSize, 1);
  });

  test('Should report an empty domain when nothing has the metric', () => {
    const domain = computeSizeDomain([node('external:a'), node('external:b')]);

    assert.strictEqual(domain.saturation, 0);
    assert.strictEqual(domain.sampleSize, 0);
  });
});

suite('Radius from line count Test Suite', () => {
  test('Should double the radius for four times the lines', () => {
    // The whole point of mapping the value to the area: a linear radius would make a file with
    // four times the lines look sixteen times bigger. Values chosen so neither clamp interferes.
    const domain = domainWithSaturation(1000);

    const small = radiusForLineCount(160, domain);
    const large = radiusForLineCount(640, domain);

    assert.strictEqual(small, 8);
    assert.strictEqual(large, 16);
    assert.ok(Math.abs((large / small) - 2) < 1e-9, `expected a 2x ratio, got ${large / small}`);
  });

  test('Should let the minimum clamp override proportionality at the low end', () => {
    // Below the clamp the ratio no longer holds, and that is intended: the point of the floor is
    // that a tiny file stays visible and clickable rather than shrinking towards nothing.
    const domain = domainWithSaturation(1600);

    assert.strictEqual(radiusForLineCount(100, domain), MIN_RADIUS);
    assert.strictEqual(radiusForLineCount(25, domain), MIN_RADIUS);
  });

  test('Should reach the maximum radius at the saturation point', () => {
    assert.strictEqual(radiusForLineCount(1000, domainWithSaturation(1000)), MAX_RADIUS);
  });

  test('Should saturate rather than grow past the maximum', () => {
    assert.strictEqual(radiusForLineCount(50000, domainWithSaturation(1000)), MAX_RADIUS);
  });

  test('Should never fall below the minimum radius', () => {
    assert.strictEqual(radiusForLineCount(1, domainWithSaturation(100000)), MIN_RADIUS);
  });

  test('Should stay inside the documented range for any input', () => {
    const domain = domainWithSaturation(500);
    const inputs = [0, 1, 250, 500, 1e9, -1, NaN, Infinity, undefined, null, 'abc', {}];

    for (const input of inputs) {
      const radius = radiusForLineCount(input, domain);
      assert.ok(
        radius >= MIN_RADIUS && radius <= MAX_RADIUS,
        `radius ${radius} out of range for input ${String(input)}`
      );
    }
  });

  test('Should fall back to the minimum without a usable domain', () => {
    assert.strictEqual(radiusForLineCount(300, { saturation: 0, min: 0, max: 0, sampleSize: 0 }), MIN_RADIUS);
    assert.strictEqual(radiusForLineCount(300, undefined as unknown as SizeDomain), MIN_RADIUS);
  });

  test('Should use the middle of the range when every file is the same size', () => {
    // No spread means no size information, so drawing everything at maximum would add visual
    // weight without saying anything.
    const domain = { saturation: 100, min: 100, max: 100, sampleSize: 5 };

    assert.strictEqual(radiusForLineCount(100, domain), (MIN_RADIUS + MAX_RADIUS) / 2);
  });
});

suite('Node sizing Test Suite', () => {
  test('Should not let one huge file crush the rest', () => {
    // The acceptance criterion the robust domain exists for.
    const nodes = [
      ...Array.from({ length: 12 }, (_, index) => node(`small_${index}.py`, 60 + (index * 10))),
      node('giant.py', 8000)
    ];
    const { radiusByNode } = computeNodeSizing(nodes);

    const smallRadii = nodes
      .filter((item) => item.id.startsWith('small_'))
      .map((item) => radiusByNode.get(item.id)!);

    assert.strictEqual(radiusByNode.get('giant.py'), MAX_RADIUS);
    assert.ok(
      smallRadii.every((radius) => radius > MIN_RADIUS),
      `the ordinary files were crushed to the minimum: ${smallRadii.join(', ')}`
    );
    assert.ok(
      Math.max(...smallRadii) - Math.min(...smallRadii) > 1,
      'the ordinary files should still be distinguishable from each other'
    );
  });

  test('Should give the minimum radius to nodes with no metrics', () => {
    const { radiusByNode } = computeNodeSizing([node('a.py', 300), node('external:requests')]);

    assert.strictEqual(radiusByNode.get('external:requests'), MIN_RADIUS);
  });

  test('Should order radii by line count', () => {
    const nodes = [node('a.py', 50), node('b.py', 200), node('c.py', 800)];
    const { radiusByNode } = computeNodeSizing(nodes);

    assert.ok(radiusByNode.get('a.py')! < radiusByNode.get('b.py')!);
    assert.ok(radiusByNode.get('b.py')! <= radiusByNode.get('c.py')!);
  });

  test('Should produce the same sizing regardless of input order', () => {
    const nodes = [node('a.py', 50), node('b.py', 200), node('c.py', 800)];
    const straight = computeNodeSizing(nodes);
    clearEncodingCache();
    const reversed = computeNodeSizing([...nodes].reverse());

    for (const item of nodes) {
      assert.strictEqual(reversed.radiusByNode.get(item.id), straight.radiusByNode.get(item.id));
    }
  });

  test('Should serve a repeated call from the cache', () => {
    const nodes = [node('a.py', 50), node('b.py', 200)];
    const first = computeNodeSizing(nodes);

    assert.strictEqual(computeNodeSizing(nodes), first);
  });

  test('Should recompute when the node set changes', () => {
    const nodes = [node('a.py', 50), node('b.py', 200)];
    const first = computeNodeSizing(nodes);
    const second = computeNodeSizing([...nodes, node('c.py', 5000)]);

    assert.notStrictEqual(second, first);
  });

  test('Should depend only on the value and the domain, never on the neighbours', () => {
    // This is the invariance that makes focusing safe: the caller computes the domain once over
    // the filter-level set, and every node's radius follows from its own value against it.
    const domain = domainWithSaturation(1000);
    const alone = radiusForLineCount(300, domain);
    const crowded = computeNodeSizing([node('a.py', 300)]).domain;

    assert.strictEqual(radiusForLineCount(300, domain), alone);
    assert.notStrictEqual(crowded.saturation, domain.saturation, 'a different population, a different domain');
    assert.strictEqual(radiusForLineCount(300, domain), alone, 'same domain, same radius');
  });

  test('Should rescale when the visible population changes', () => {
    // Filtering genuinely changes what "big" means, the same way it changes the metric baseline
    // in SPEC-005. Pinned here so the behaviour is a decision and not a surprise.
    const nodes = Array.from({ length: 20 }, (_, index) => node(`f${index}.py`, 100 + (index * 50)));
    const full = computeNodeSizing(nodes);
    clearEncodingCache();
    const withoutTheBiggest = computeNodeSizing(nodes.slice(0, 19));

    assert.notStrictEqual(withoutTheBiggest.domain.saturation, full.domain.saturation);
    assert.ok(
      withoutTheBiggest.radiusByNode.get('f0.py')! >= full.radiusByNode.get('f0.py')!,
      'dropping the biggest file should not shrink the rest'
    );
  });

  test('Should tolerate an empty node list', () => {
    const { radiusByNode, domain } = computeNodeSizing([]);

    assert.strictEqual(radiusByNode.size, 0);
    assert.strictEqual(domain.sampleSize, 0);
  });
});

suite('Metrics with their own channel Test Suite', () => {
  test('Should reserve lineCount for the size channel', () => {
    // SPEC-007 FR-2: what already has a visual channel stays out of the colour score, so size
    // and colour answer different questions.
    assert.strictEqual(graphEncoding.METRICS_WITH_OWN_CHANNEL.has('lineCount'), true);
  });

  test('Should not reserve metrics that are genuinely separate signals', () => {
    for (const metricName of ['cognitiveComplexity', 'averageMethodSize', 'methodCount', 'commentRatio']) {
      assert.strictEqual(
        graphEncoding.METRICS_WITH_OWN_CHANNEL.has(metricName),
        false,
        `${metricName} should still feed the colour score`
      );
    }
  });
});

suite('Shape and extent Test Suite', () => {
  const shapes = graphEncoding as unknown as {
    squareSideFor(radius: number): number;
    halfExtentFor(radius: number, isGroup: boolean): number;
    SQUARE_SIDE_FACTOR: number;
  };

  test('Should give a square the same area as the circle it replaces', () => {
    // Using 2r as the side would make a group look 27% bigger than its value says, and size
    // would stop being comparable between shapes (SPEC-008 §6.5).
    for (const radius of [6, 10, 13.5, 20]) {
      const side = shapes.squareSideFor(radius);
      const squareArea = side * side;
      const circleArea = Math.PI * radius * radius;

      assert.ok(
        Math.abs(squareArea - circleArea) < 1e-9,
        `radius ${radius}: square ${squareArea.toFixed(2)} vs circle ${circleArea.toFixed(2)}`
      );
    }
  });

  test('Should make the square side wider than the radius but narrower than the diameter', () => {
    const side = shapes.squareSideFor(10);

    assert.ok(side > 10 && side < 20, `unexpected side ${side}`);
  });

  test('Should report the radius as the half extent of a file', () => {
    assert.strictEqual(shapes.halfExtentFor(12, false), 12);
  });

  test('Should report half the side as the half extent of a group', () => {
    assert.strictEqual(shapes.halfExtentFor(12, true), shapes.squareSideFor(12) / 2);
  });

  test('Should make an equal-area square narrower across than the circle', () => {
    // Half a side is r * sqrt(PI) / 2 ~ 0.886r, so the flat edge sits *inside* the circle; what
    // sticks out is the corner, at ~1.25r. The label starts at the flat edge, which is why the
    // half extent is the right measure for it and the radius is not.
    const radius = 12;
    const halfSide = shapes.halfExtentFor(radius, true);
    const cornerReach = halfSide * Math.SQRT2;

    assert.ok(halfSide < radius, `half side ${halfSide} should sit inside the radius`);
    assert.ok(cornerReach > radius, `the corner ${cornerReach} should stick out past the radius`);
  });
});
