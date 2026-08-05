/*  ──────────────────────────────────────────────────────────────────────────
    Archivo: media/graph-filters.js

    Logica pura de filtrado del grafo. Vive fuera de webview.js para que pueda
    cargarse como global en el Webview y requerirse como modulo desde la suite
    de tests, sin duplicar reglas entre ambos.
    ────────────────────────────────────────────────────────────────────────── */

(function (root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.ChontaduroGraphFilters = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const TEST_DIR_NAMES = new Set(['test', 'tests', 'spec', 'specs', '__tests__', 'testing']);

  /* Separator required on both sides so `latest` or `contest` are not read as test dirs. */
  const TEST_DIR_PREFIX = /^(test|tests)[_-]/;
  const TEST_DIR_SUFFIX = /[_-](test|tests)$/;

  function isTestDirSegment(segment) {
    return TEST_DIR_NAMES.has(segment)
      || TEST_DIR_PREFIX.test(segment)
      || TEST_DIR_SUFFIX.test(segment);
  }

  function isTestFileName(fileName) {
    return /^test_.*\.py$/.test(fileName)
      || /^.+_tests?\.py$/.test(fileName)
      || /^.+_spec\.py$/.test(fileName)
      || fileName === 'test.py'
      || fileName === 'tests.py'
      || fileName === 'conftest.py';
  }

  /**
   * Heuristic for "this file is test code". Applied to graph nodes, metric plots and the
   * comparison baseline alike, so the three never disagree about what is in scope.
   */
  function isTestFilePath(filePath) {
    const normalizedPath = String(filePath || '').toLowerCase().replace(/\\/g, '/');
    const segments = normalizedPath.split('/').filter(Boolean);
    if (segments.length === 0) {
      return false;
    }

    const fileName = segments[segments.length - 1];
    const directorySegments = segments.slice(0, -1);

    return directorySegments.some(isTestDirSegment) || isTestFileName(fileName);
  }

  /* Focus depth. 0 means "no focus": the whole filtered graph stays visible. */
  const FOCUS_DEPTH_ALL = 0;
  const FOCUS_DEPTH_MIN = 1;
  const FOCUS_DEPTH_MAX = 4;
  const FOCUS_DEPTH_DEFAULT = 1;

  /**
   * Any stored or user-supplied value becomes a usable depth. Out-of-range falls back to the
   * default rather than throwing, so a state written by another version can never block a render.
   */
  function normalizeFocusDepth(value) {
    // Guard before coercion: Number(null), Number(false) and Number('') are all 0, which is the
    // "All" sentinel. Without this, a missing value would silently disable the focus.
    const isNumericInput = typeof value === 'number'
      || (typeof value === 'string' && value.trim() !== '');
    if (!isNumericInput) {
      return FOCUS_DEPTH_DEFAULT;
    }

    const numeric = Math.trunc(Number(value));
    if (!Number.isFinite(numeric)) {
      return FOCUS_DEPTH_DEFAULT;
    }
    if (numeric === FOCUS_DEPTH_ALL) {
      return FOCUS_DEPTH_ALL;
    }
    if (numeric < FOCUS_DEPTH_MIN || numeric > FOCUS_DEPTH_MAX) {
      return FOCUS_DEPTH_DEFAULT;
    }
    return numeric;
  }

  function buildUndirectedAdjacency(edges) {
    const adjacency = new Map();

    const link = (from, to) => {
      let neighbors = adjacency.get(from);
      if (!neighbors) {
        neighbors = new Set();
        adjacency.set(from, neighbors);
      }
      neighbors.add(to);
    };

    for (const edge of edges || []) {
      link(edge.source, edge.target);
      link(edge.target, edge.source);
    }

    return adjacency;
  }

  /**
   * Node ids within `depth` hops of the start node, walking edges as undirected.
   */
  function collectNodesWithinDepth(edges, startNodeId, depth) {
    const retained = new Set([startNodeId]);
    if (depth <= 0) {
      return retained;
    }

    const adjacency = buildUndirectedAdjacency(edges);
    let frontier = [startNodeId];

    for (let ring = 0; ring < depth && frontier.length > 0; ring++) {
      const nextFrontier = [];

      for (const nodeId of frontier) {
        for (const neighbor of adjacency.get(nodeId) || []) {
          if (retained.has(neighbor)) {
            continue;
          }
          retained.add(neighbor);
          nextFrontier.push(neighbor);
        }
      }

      frontier = nextFrontier;
    }

    return retained;
  }

  /**
   * Reduces a graph to the neighbourhood of the selected node.
   *
   * Every edge between two retained nodes survives, not only the ones touching the selection,
   * so the reader sees how the neighbours are coupled to each other and not just a star.
   */
  function applyFocusDepth(graph, selectedNodeId, depth) {
    const nodes = graph?.nodes || [];
    const edges = graph?.edges || [];
    const normalizedDepth = normalizeFocusDepth(depth);

    if (normalizedDepth === FOCUS_DEPTH_ALL || !selectedNodeId) {
      return { nodes, edges };
    }

    if (!nodes.some((node) => node.id === selectedNodeId)) {
      return { nodes, edges };
    }

    const retained = collectNodesWithinDepth(edges, selectedNodeId, normalizedDepth);

    return {
      nodes: nodes.filter((node) => retained.has(node.id)),
      edges: edges.filter((edge) => retained.has(edge.source) && retained.has(edge.target))
    };
  }

  /**
   * Slack in pixels before a press-and-release counts as a pan instead of a click.
   * Without it, panning the canvas ends in a click event that would clear the selection.
   */
  const DRAG_THRESHOLD_PX = 4;

  function exceedsDragThreshold(dx, dy) {
    return Math.hypot(Number(dx) || 0, Number(dy) || 0) > DRAG_THRESHOLD_PX;
  }

  /* Below this many files the spread is not meaningful, so no deviation is claimed. */
  const MIN_BASELINE_SAMPLES = 3;

  /**
   * Mean and standard deviation per metric over a set of nodes.
   *
   * The caller decides which nodes: it must be the filter-level set, never the focused
   * neighbourhood, or a node would be compared against its own two neighbours (SPEC-005 FR-5.1).
   */
  function computeMetricBaselines(nodes) {
    const series = new Map();

    for (const node of nodes || []) {
      for (const [metricName, rawValue] of Object.entries(node.metrics || {})) {
        const numericValue = Number(rawValue);
        if (!Number.isFinite(numericValue)) {
          continue;
        }

        let values = series.get(metricName);
        if (!values) {
          values = [];
          series.set(metricName, values);
        }
        values.push(numericValue);
      }
    }

    const baselines = {};
    for (const [metricName, values] of series) {
      const n = values.length;
      const mean = values.reduce((total, value) => total + value, 0) / n;
      const variance = values.reduce((total, value) => total + ((value - mean) ** 2), 0) / n;

      baselines[metricName] = { metricName, n, mean, sigma: Math.sqrt(variance) };
    }

    return baselines;
  }

  /**
   * Deviation of one node's metrics against the baselines, sorted by how far each one sits from
   * the reference rather than by raw value — a raw sort just ranks metrics by their unit size.
   */
  function computeNodeDeviations(node, baselines, polarities) {
    const deviations = [];

    for (const [metricName, rawValue] of Object.entries(node?.metrics || {})) {
      const value = Number(rawValue);
      if (!Number.isFinite(value)) {
        continue;
      }

      const baseline = baselines?.[metricName];
      const polarity = (polarities || {})[metricName] || 'neutral';

      const hasBaseline = !!baseline && baseline.n >= MIN_BASELINE_SAMPLES;
      const hasSpread = hasBaseline && baseline.sigma > 0;
      const z = hasSpread ? (value - baseline.mean) / baseline.sigma : 0;

      deviations.push({
        metricName,
        value,
        mean: baseline ? baseline.mean : undefined,
        sigma: baseline ? baseline.sigma : undefined,
        n: baseline ? baseline.n : 0,
        z,
        polarity,
        // Neutral metrics carry no judgement, so they are never painted even with a good spread.
        colorable: hasSpread && polarity !== 'neutral'
      });
    }

    return deviations.sort((a, b) => {
      const byDeviation = Math.abs(b.z) - Math.abs(a.z);
      return byDeviation !== 0 ? byDeviation : a.metricName.localeCompare(b.metricName);
    });
  }

  /**
   * Which arm of the diverging scale a deviation belongs to.
   * `concerning` and `reassuring` are the two poles; `neutral` is the gray midpoint.
   */
  function deviationValence(deviation) {
    if (!deviation || !deviation.colorable || deviation.z === 0) {
      return 'neutral';
    }

    const isAbove = deviation.z > 0;
    if (deviation.polarity === 'higher-is-worse') {
      return isAbove ? 'concerning' : 'reassuring';
    }
    if (deviation.polarity === 'higher-is-better') {
      return isAbove ? 'reassuring' : 'concerning';
    }

    return 'neutral';
  }

  /* Equal step count per arm, as a diverging scale requires. */
  const DEVIATION_STEPS = 3;
  const DEVIATION_STEP_BOUNDS = [1, 2];

  /**
   * Which step of the arm a deviation lands on: 0 is the neutral midpoint, 3 the far end.
   */
  function deviationStep(deviation) {
    if (deviationValence(deviation) === 'neutral') {
      return 0;
    }

    const magnitude = Math.abs(deviation.z);
    if (magnitude < DEVIATION_STEP_BOUNDS[0]) {
      return 1;
    }
    if (magnitude < DEVIATION_STEP_BOUNDS[1]) {
      return 2;
    }
    return DEVIATION_STEPS;
  }

  /**
   * How far the bar reaches, 0..1, saturating at the far end of the scale. The sign of `z`
   * decides the direction (below or above the baseline); the valence decides the colour.
   */
  function deviationMagnitudeRatio(deviation) {
    if (!deviation || !deviation.colorable) {
      return 0;
    }
    return Math.min(Math.abs(deviation.z) / DEVIATION_STEPS, 1);
  }

  return {
    isTestFilePath,
    normalizeFocusDepth,
    collectNodesWithinDepth,
    applyFocusDepth,
    computeMetricBaselines,
    computeNodeDeviations,
    deviationValence,
    deviationStep,
    deviationMagnitudeRatio,
    exceedsDragThreshold,
    DRAG_THRESHOLD_PX,
    DEVIATION_STEPS,
    FOCUS_DEPTH_ALL,
    FOCUS_DEPTH_MIN,
    FOCUS_DEPTH_MAX,
    FOCUS_DEPTH_DEFAULT,
    MIN_BASELINE_SAMPLES
  };
});
