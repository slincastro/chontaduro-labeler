/*  ──────────────────────────────────────────────────────────────────────────
    Archivo: media/webview.js
    Contiene TODO el JavaScript que antes vivía embebido en la plantilla.
    Mantiene exactamente la misma funcionalidad y nombres de comandos.
    ────────────────────────────────────────────────────────────────────────── */

/* global acquireVsCodeApi */
(() => {
  const vscode = acquireVsCodeApi();
  const GRAPH_MIN_ZOOM = 0.25;
  const GRAPH_MAX_ZOOM = 3;

  /* Which surface this script instance is running in. Set server-side by the template so the
     same bundle drives both the sidebar and the dashboard (SPEC-003 §9.3). */
  const SURFACE = document.body.dataset.surface === 'dashboard' ? 'dashboard' : 'sidebar';
  const isSidebarSurface = SURFACE === 'sidebar';
  const isDashboardSurface = SURFACE === 'dashboard';

  let graphSnapshot = null;
  let metricPolarity = {};
  let metricAggregation = {};
  let workspacePythonFiles = 0;
  let isDashboardVisible = false;
  let graphStateLoaded = false;
  let graphState = {
    relationTypes: ['IMPORTS', 'EXTENDS'],
    minMetricName: '',
    minMetricValue: 0,
    searchText: '',
    excludeTestFiles: false,
    selectedNodeId: undefined,
    selectedEdgeId: undefined,
    focusDepth: 1,
    layoutMode: 'circular',
    groupingLevel: 0,
    zoom: 1,
    panX: 0,
    panY: 0
  };
  let isGraphDragging = false;
  let graphDragStartX = 0;
  let graphDragStartY = 0;
  let graphPointerDownX = 0;
  let graphPointerDownY = 0;
  let graphPointerPanned = false;
  let lastSemanticLayout = null;
  let lastGroupedGraph = null;
  let commonRootDepthCache = null;
  let lastLoggedLayoutSummary = '';
  let lastLoggedGroupingSummary = '';
  let lastLoggedEncodingSummary = '';

  /* ╭────────── Utilidades de UI ──────────╮ */

  function setLanguageInfo(name, icon, color) {
    const container   = document.getElementById('languageInfoContainer');
    const iconElement = document.getElementById('languageIconElement');
    const nameElement = document.getElementById('languageNameElement');
    const fileElement = document.getElementById('fileNameElement');
    if (!container || !iconElement || !nameElement || !fileElement) return;

    container.style.backgroundColor = color;
    iconElement.className           = `${icon} language-icon`;
    nameElement.textContent         = name;

    /* Si el título lleva la ruta completa, quédate solo con el archivo */
    const txt = fileElement.textContent || '';
    if (txt.includes('/')) fileElement.textContent = txt.split('/').pop();
  }

  /* ╭────────── Comunicación con la extensión ──────────╮ */
  const send = (command, payload = {}) => vscode.postMessage({ command, ...payload });

  function navigate(direction)             { send('navigate',              { direction });        }
  function openRunDetailReport()           { send('openRunDetailReport');                          }
  function analyzeWorkspace()              { send('analyzeWorkspace');                             }
  function cancelWorkspaceAnalysis()       { send('cancelWorkspaceAnalysis');                      }
  function loadWorkspaceGraph()            { send('loadWorkspaceGraph');                           }
  function openDashboard()                 { send('openDashboard');                                }

  function updateWorkspaceAnalysisStatus(text, isRunning = false) {
    const status = document.getElementById('workspaceAnalysisStatus');
    const analyzeBtn = document.getElementById('analyzeWorkspaceBtn');
    const cancelBtn = document.getElementById('cancelWorkspaceBtn');

    if (status) {
      status.textContent = text;
    }

    if (analyzeBtn) {
      analyzeBtn.disabled = isRunning;
    }

    if (cancelBtn) {
      cancelBtn.style.display = isRunning ? 'inline-flex' : 'none';
    }
  }

  function updateGraphStatus(text) {
    const status = document.getElementById('graphStatus');
    if (status) {
      status.textContent = text;
    }
  }

  function currentSidebarMode() {
    return isDashboardVisible ? 'filters' : 'file';
  }

  /**
   * View 2.0 (SPEC-006 FR-1). Solo cambia el dibujo: filtros, profundidad, seleccion y zoom
   * quedan intactos.
   */
  function applyGraphLayoutMode(useSemantic) {
    const mode = useSemantic ? 'semantic' : 'circular';
    if (mode === normalizeLayoutMode(graphState.layoutMode)) {
      return;
    }

    graphState.layoutMode = mode;
    lastLoggedLayoutSummary = '';
    updateLayoutControls();
    persistGraphViewState();
    renderGraph(false);
  }

  function updateLayoutControls() {
    const mode = normalizeLayoutMode(graphState.layoutMode);
    const isSemantic = mode === 'semantic';

    const toggle = document.getElementById('graphLayoutToggle');
    if (toggle) {
      toggle.checked = isSemantic;
    }

    // Los rotulos solo tienen sentido cuando la posicion codifica algo (FR-5).
    const axisLabels = document.getElementById('graphAxisLabels');
    if (axisLabels) {
      axisLabels.hidden = !(isSemantic && lastSemanticLayout?.hasAnchors);
    }
  }

  /* ╭────────── Nivel de agrupamiento ──────────╮ */

  /**
   * El nivel cuenta segmentos desde la raiz, asi que un nivel mas bajo es el mas grueso. El
   * slider se presenta al reves para que moverlo hacia la derecha signifique siempre "mas
   * agrupamiento" (SPEC-008 FR-1): posicion 0 son archivos, y de ahi en adelante se va perdiendo
   * un segmento por paso hasta llegar al mas grueso.
   */
  /**
   * Prefijo de directorios que comparte todo el proyecto y que el nivel no cuenta (SPEC-008
   * §6.1.1).
   *
   * Se calcula sobre el snapshot **completo** y no sobre el conjunto filtrado a proposito: la
   * raiz del proyecto es una propiedad del proyecto. Derivarla de lo filtrado haria que ocultar
   * los tests corriera la raiz y cambiara en silencio el significado de cada nivel.
   */
  function commonRootDepth() {
    if (!graphSnapshot) {
      return 0;
    }
    if (commonRootDepthCache === null) {
      commonRootDepthCache = graphGrouping.commonRootDepth(graphSnapshot.nodes);
    }
    return commonRootDepthCache;
  }

  function groupingSliderMax() {
    return graphGrouping.maxUsefulGroupingLevel(getFilteredFileGraph().nodes, commonRootDepth());
  }

  function levelFromSliderPosition(position, maxUseful) {
    const numeric = Math.trunc(Number(position));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return 0;
    }
    return Math.max(1, maxUseful - Math.min(numeric, maxUseful) + 1);
  }

  function sliderPositionFromLevel(level, maxUseful) {
    const normalized = graphGrouping.normalizeGroupingLevel(level);
    if (normalized === 0 || maxUseful === 0) {
      return 0;
    }
    return Math.max(1, maxUseful - Math.min(normalized, maxUseful) + 1);
  }

  function groupingLabel(level, groupCount, fileCount) {
    return level === 0 ? `Files (${fileCount})` : `${groupCount} groups`;
  }

  function updateGroupingControls() {
    const control = document.getElementById('graphGroupingControl');
    const slider = document.getElementById('graphGroupingSlider');
    const value = document.getElementById('graphGroupingValue');
    if (!control) {
      return;
    }

    const maxUseful = groupingSliderMax();

    // Un workspace plano no tiene niveles que ofrecer.
    control.hidden = maxUseful === 0;
    if (control.hidden) {
      return;
    }

    const level = graphGrouping.normalizeGroupingLevel(graphState.groupingLevel);
    const position = sliderPositionFromLevel(level, maxUseful);

    if (slider) {
      slider.max = String(maxUseful);
      slider.value = String(position);
      slider.setAttribute('aria-valuetext', groupingLabel(level, lastGroupedGraph?.nodes?.length ?? 0, getFilteredFileGraph().nodes.length));
    }
    if (value) {
      value.textContent = groupingLabel(
        level,
        lastGroupedGraph?.nodes?.length ?? 0,
        getFilteredFileGraph().nodes.length
      );
    }
  }

  /**
   * Cambia el nivel y traslada la seleccion al equivalente del nuevo nivel, en lugar de perderla
   * cada vez que se mueve el slider (SPEC-008 FR-9).
   */
  function applyGraphGroupingLevel(sliderPosition) {
    const maxUseful = groupingSliderMax();
    const nextLevel = levelFromSliderPosition(sliderPosition, maxUseful);
    if (nextLevel === graphGrouping.normalizeGroupingLevel(graphState.groupingLevel)) {
      return;
    }

    const previousGrouped = lastGroupedGraph;

    graphState.groupingLevel = nextLevel;
    graphGrouping.clearGroupingCache();
    baselineCache = null;
    lastLoggedGroupingSummary = '';

    const nextGrouped = getBaseFilteredGraph();
    graphState.selectedNodeId = graphGrouping.remapSelection(
      graphState.selectedNodeId,
      previousGrouped,
      nextGrouped
    );
    graphState.selectedEdgeId = undefined;

    if (!graphState.selectedNodeId) {
      resetGraphDetailsPanel();
    }

    updateSelectionControls();
    updateGroupingControls();
    persistGraphViewState();
    renderGraph(false);
  }

  /** Resumen del agrupamiento, trazado solo cuando cambia (SPEC-008 NFR-4). */
  function reportGroupingSummary(grouped, fileCount) {
    const signature = `${grouped.level}|${grouped.rootDepth}|${fileCount}|${grouped.nodes.length}|${grouped.internalEdges}`;
    if (signature === lastLoggedGroupingSummary) {
      return;
    }

    lastLoggedGroupingSummary = signature;
    send('graphGroupingSummary', {
      level: grouped.level,
      rootDepth: grouped.rootDepth,
      files: fileCount,
      groups: grouped.nodes.length,
      internalEdges: grouped.internalEdges,
      droppedEdges: grouped.droppedEdges
    });
  }

  /** Reparto de bandas, trazado solo cuando cambia (SPEC-007 NFR-5). */
  function reportEncodingSummary(anomalies) {
    const counts = anomalies.bandCounts;
    const signature = `${counts[0]}|${counts[1]}|${counts[2]}|${counts[3]}|${anomalies.unscoredCount}`;
    if (signature === lastLoggedEncodingSummary) {
      return;
    }

    lastLoggedEncodingSummary = signature;
    send('graphEncodingSummary', {
      bandCounts: counts,
      unscoredCount: anomalies.unscoredCount,
      lineCountDomain: currentNodeSizing().domain
    });
  }

  /**
   * Traza el resumen de clasificacion una sola vez por resultado distinto, para que arrastrar el
   * zoom o repintar no llene el output channel (NFR-5).
   */
  function reportLayoutSummary(layout) {
    const counts = layout.anchorCounts;
    const signature = `${layout.hasAnchors}|${counts.entrypoint}|${counts.persistence}|${counts.messaging}|${counts.external}|${layout.unclassifiedCount}`;
    if (signature === lastLoggedLayoutSummary) {
      return;
    }

    lastLoggedLayoutSummary = signature;
    send('graphLayoutSummary', {
      hasAnchors: layout.hasAnchors,
      anchorCounts: counts,
      unclassifiedCount: layout.unclassifiedCount
    });
  }

  /**
   * Sidebar mode is a pure function of dashboard visibility: graph filters replace the
   * per-file metrics while the dashboard is on screen, and the metrics come back as soon as it
   * is not — closed, or just behind another editor tab (SPEC-003 FR-3).
   * Toggling attributes here keeps the transition free of an HTML reload.
   */
  function applySidebarMode(mode) {
    if (!isSidebarSurface) {
      return;
    }

    const isFiltersMode = mode === 'filters';
    const filtersCard = document.getElementById('graphFiltersCard');
    const fileMetrics = document.getElementById('fileMetricsSection');

    if (filtersCard) {
      filtersCard.hidden = !isFiltersMode;
    }
    if (fileMetrics) {
      fileMetrics.hidden = isFiltersMode;
    }

    document.body.dataset.sidebarMode = mode;

    if (isFiltersMode) {
      updateFiltersHint();
    }
  }

  /**
   * The sidebar owns the filters but not the canvas, so it reports match counts instead.
   */
  function updateFiltersHint() {
    const hint = document.getElementById('graphFiltersHint');
    if (!hint) {
      return;
    }

    if (!graphSnapshot) {
      hint.textContent = 'No graph snapshot loaded yet.';
      return;
    }

    const filtered = getBaseFilteredGraph();
    const totalNodes = graphSnapshot.nodes?.length || 0;
    hint.textContent = `Matching nodes: ${filtered.nodes.length}/${totalNodes} | edges: ${filtered.edges.length}`;
  }

  /**
   * Dashboard empty and error states (SPEC-003 FR-7). Passing a message renders the error
   * variant; omitting it falls back to the "run an analysis first" call to action.
   */
  function updateGraphEmptyState(errorMessage) {
    const emptyState = document.getElementById('graphEmptyState');
    const layout = document.getElementById('graphLayout');
    const charts = document.getElementById('graphChartsSection');
    if (!emptyState) {
      return;
    }

    const hasGraph = !!graphSnapshot && Array.isArray(graphSnapshot.nodes) && graphSnapshot.nodes.length > 0;
    const showEmpty = !hasGraph;

    emptyState.hidden = !showEmpty;
    if (layout) {
      layout.hidden = showEmpty;
    }
    if (charts) {
      charts.hidden = showEmpty;
    }

    if (showEmpty) {
      const text = document.getElementById('graphEmptyText');
      if (text) {
        text.textContent = errorMessage
          ? `Could not load the graph snapshot: ${errorMessage}`
          : 'Run a workspace analysis to build the Python relations graph.';
      }
    }
  }

  function centerGraphOnNode(nodeId, filteredGraph) {
    const viewport = document.getElementById('graphViewport');
    if (!viewport || !nodeId || !filteredGraph?.nodes?.length) {
      return;
    }

    const width = viewport.clientWidth || 600;
    const height = viewport.clientHeight || 370;
    const positions = computeNodePositions(filteredGraph.nodes, width, height);
    const targetPos = positions.get(nodeId);
    if (!targetPos) {
      return;
    }

    const zoom = graphState.zoom || 1;
    graphState.panX = (width / 2) - (targetPos.x * zoom);
    graphState.panY = (height / 2) - (targetPos.y * zoom);
  }

  function selectGraphNodeFromChart(nodeId) {
    if (!nodeId || !graphSnapshot) {
      return;
    }

    const baseFilteredGraph = getBaseFilteredGraph();
    const focusedGraph = applySelectedNodeFocus(baseFilteredGraph);

    // No fallback to the raw snapshot: a node the active filters exclude must not become
    // selectable through a chart point (SPEC-005 FR-2).
    const node = baseFilteredGraph.nodes.find((item) => item.id === nodeId);
    if (!node) {
      updateGraphStatus('The selected chart point is outside the current graph filter.');
      return;
    }

    graphState.selectedNodeId = node.id;
    graphState.selectedEdgeId = undefined;
    centerGraphOnNode(node.id, focusedGraph);
    showNodeDetails(node, focusedGraph);
    updateSelectionControls();
    persistGraphViewState();
    renderGraph(false);
  }

  function quantile(sortedValues, q) {
    if (!sortedValues.length) {
      return 0;
    }
    const index = (sortedValues.length - 1) * q;
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    if (lower === upper) {
      return sortedValues[lower];
    }
    const weight = index - lower;
    return sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
  }

  function mean(values) {
    if (!values.length) {
      return 0;
    }
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  function stdDev(values, avg) {
    if (values.length <= 1) {
      return 0;
    }
    const variance = values.reduce((sum, value) => sum + ((value - avg) ** 2), 0) / values.length;
    return Math.sqrt(variance);
  }

  function buildHistogram(values, binCount = 8) {
    if (!values.length) {
      return [];
    }
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    if (minValue === maxValue) {
      return [{ start: minValue, end: maxValue, count: values.length }];
    }

    const width = (maxValue - minValue) / binCount;
    const bins = Array.from({ length: binCount }, (_, index) => ({
      start: minValue + (index * width),
      end: minValue + ((index + 1) * width),
      count: 0
    }));

    for (const value of values) {
      const rawIndex = Math.floor((value - minValue) / width);
      const safeIndex = Math.min(binCount - 1, Math.max(0, rawIndex));
      bins[safeIndex].count += 1;
    }

    return bins;
  }

  function buildDensity(values, samples = 24) {
    if (!values.length) {
      return [];
    }
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const avg = mean(values);
    const sigma = stdDev(values, avg) || 1;
    const bandwidth = Math.max(sigma * 0.6, (maxValue - minValue || 1) / 10, 0.5);
    const points = [];

    for (let index = 0; index < samples; index++) {
      const t = samples === 1 ? 0 : index / (samples - 1);
      const x = minValue + ((maxValue - minValue || 1) * t);
      let y = 0;
      for (const value of values) {
        const z = (x - value) / bandwidth;
        y += Math.exp(-0.5 * z * z);
      }
      points.push({ x, y });
    }

    return points;
  }

  function computeSelectedMetricStats(samples) {
    const values = samples.map((sample) => sample.value);
    const sorted = [...values].sort((a, b) => a - b);
    const minValue = sorted[0] ?? 0;
    const maxValue = sorted[sorted.length - 1] ?? 0;
    const q1 = quantile(sorted, 0.25);
    const median = quantile(sorted, 0.5);
    const q3 = quantile(sorted, 0.75);
    const avg = mean(values);
    const sigma = stdDev(values, avg);
    const iqr = q3 - q1;
    const lowerFence = q1 - (1.5 * iqr);
    const upperFence = q3 + (1.5 * iqr);
    const enriched = samples.map((sample, index) => {
      const zScore = sigma > 0 ? (sample.value - avg) / sigma : 0;
      const isOutlier = sample.value < lowerFence || sample.value > upperFence;
      return {
        ...sample,
        zScore,
        isOutlier,
        jitter: (((index % 5) - 2) * 0.18)
      };
    });

    return {
      values,
      sorted,
      minValue,
      maxValue,
      q1,
      median,
      q3,
      avg,
      sigma,
      iqr,
      lowerFence,
      upperFence,
      samples: enriched,
      outliers: enriched.filter((sample) => sample.isOutlier),
      histogram: buildHistogram(values, 8),
      density: buildDensity(values, 24)
    };
  }

  function valueScale(value, minValue, maxValue, start, end) {
    if (minValue === maxValue) {
      return (start + end) / 2;
    }
    return start + (((value - minValue) / (maxValue - minValue)) * (end - start));
  }

  function miniCard(title, subtitle, content) {
    return `
      <section class="graph-metric-chart graph-metric-chart-stat">
        <div class="graph-metric-chart-header graph-metric-chart-header-stack">
          <span class="graph-bar-label">${escapeHtml(title)}</span>
          <span class="graph-bar-value">${escapeHtml(subtitle)}</span>
        </div>
        <div class="graph-metric-chart-body graph-metric-chart-body-stat">${content}</div>
      </section>
    `;
  }

  function swapFirstTwoColumns(cards, columnCount) {
    if (!Array.isArray(cards) || columnCount < 2) {
      return cards;
    }

    const reordered = [...cards];
    for (let index = 0; index < cards.length; index += columnCount) {
      if ((index + 1) < cards.length) {
        reordered[index] = cards[index + 1];
        reordered[index + 1] = cards[index];
      }
    }

    return reordered;
  }

  function moveSecondRowToTop(cards, columnCount) {
    if (!Array.isArray(cards) || columnCount <= 0 || cards.length <= columnCount) {
      return cards;
    }

    const rows = [];
    for (let index = 0; index < cards.length; index += columnCount) {
      rows.push(cards.slice(index, index + columnCount));
    }

    if (rows.length < 2) {
      return cards;
    }

    const [firstRow, secondRow, ...restRows] = rows;
    return [...secondRow, ...restRows.flat(), ...firstRow];
  }

  function chartPointAttributes(sample) {
    const classes = [sample.isOutlier ? 'mini-point-outlier' : 'mini-point', 'mini-point-clickable'];
    const title = `${sample.fileLabel}: ${sample.value.toFixed(1)}`;
    return `class="${classes.join(' ')}" data-node-id="${escapeHtml(sample.nodeId)}" title="${escapeHtml(title)}"`;
  }

  function renderBoxPlot(stats) {
    const left = 20;
    const right = 180;
    const centerY = 46;
    const boxTop = 26;
    const boxHeight = 40;
    const minX = valueScale(stats.minValue, stats.minValue, stats.maxValue, left, right);
    const q1X = valueScale(stats.q1, stats.minValue, stats.maxValue, left, right);
    const medianX = valueScale(stats.median, stats.minValue, stats.maxValue, left, right);
    const q3X = valueScale(stats.q3, stats.minValue, stats.maxValue, left, right);
    const maxX = valueScale(stats.maxValue, stats.minValue, stats.maxValue, left, right);

    return `
      <svg viewBox="0 0 200 92" class="graph-mini-svg" role="img" aria-label="Box plot">
        <line x1="${minX}" y1="${centerY}" x2="${q1X}" y2="${centerY}" class="mini-stroke" />
        <line x1="${q3X}" y1="${centerY}" x2="${maxX}" y2="${centerY}" class="mini-stroke" />
        <rect x="${q1X}" y="${boxTop}" width="${Math.max(2, q3X - q1X)}" height="${boxHeight}" class="mini-box" />
        <line x1="${medianX}" y1="${boxTop}" x2="${medianX}" y2="${boxTop + boxHeight}" class="mini-median" />
        <line x1="${minX}" y1="${boxTop + 8}" x2="${minX}" y2="${boxTop + boxHeight - 8}" class="mini-stroke" />
        <line x1="${maxX}" y1="${boxTop + 8}" x2="${maxX}" y2="${boxTop + boxHeight - 8}" class="mini-stroke" />
      </svg>
    `;
  }

  function renderViolinPlot(stats) {
    const density = stats.density;
    if (!density.length) {
      return '<div class="graph-chart-empty">No density available.</div>';
    }
    const maxDensity = Math.max(...density.map((point) => point.y), 1);
    const points = density.map((point) => {
      const y = valueScale(point.x, stats.minValue, stats.maxValue, 82, 10);
      const halfWidth = (point.y / maxDensity) * 34;
      return { leftX: 100 - halfWidth, rightX: 100 + halfWidth, y };
    });
    const leftPath = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.leftX.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
    const rightPath = [...points].reverse().map((point) => `L ${point.rightX.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
    return `
      <svg viewBox="0 0 200 92" class="graph-mini-svg" role="img" aria-label="Violin plot">
        <path d="${leftPath} ${rightPath} Z" class="mini-violin" />
        <line x1="100" y1="10" x2="100" y2="82" class="mini-axis-soft" />
      </svg>
    `;
  }

  function renderHistogram(stats) {
    const bins = stats.histogram;
    const maxCount = Math.max(...bins.map((bin) => bin.count), 1);
    const barWidth = 160 / Math.max(bins.length, 1);
    return `
      <svg viewBox="0 0 200 92" class="graph-mini-svg" role="img" aria-label="Histogram">
        ${bins.map((bin, index) => {
          const height = (bin.count / maxCount) * 64;
          const x = 20 + (index * barWidth);
          const y = 82 - height;
          return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${Math.max(8, barWidth - 4).toFixed(2)}" height="${height.toFixed(2)}" class="mini-bar" />`;
        }).join('')}
      </svg>
    `;
  }

  function renderKde(stats) {
    const density = stats.density;
    if (!density.length) {
      return '<div class="graph-chart-empty">No density available.</div>';
    }
    const maxDensity = Math.max(...density.map((point) => point.y), 1);
    const path = density.map((point, index) => {
      const x = valueScale(point.x, stats.minValue, stats.maxValue, 16, 184);
      const y = 82 - ((point.y / maxDensity) * 64);
      return `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
    }).join(' ');
    return `
      <svg viewBox="0 0 200 92" class="graph-mini-svg" role="img" aria-label="KDE density">
        <path d="${path}" class="mini-density" />
      </svg>
    `;
  }

  function renderOutlierScatter(stats) {
    return `
      <svg viewBox="0 0 200 92" class="graph-mini-svg" role="img" aria-label="Scatter outliers">
        ${stats.samples.map((sample, index) => {
          const x = valueScale(index, 0, Math.max(stats.samples.length - 1, 1), 18, 182);
          const y = valueScale(sample.value, stats.minValue, stats.maxValue, 82, 10);
          return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="3.2" ${chartPointAttributes(sample)} />`;
        }).join('')}
      </svg>
    `;
  }

  function renderJitterPlot(stats) {
    return `
      <svg viewBox="0 0 200 92" class="graph-mini-svg" role="img" aria-label="Jitter plot">
        ${stats.samples.map((sample) => {
          const x = 100 + (sample.jitter * 54);
          const y = valueScale(sample.value, stats.minValue, stats.maxValue, 82, 10);
          return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="3" ${chartPointAttributes(sample)} />`;
        }).join('')}
      </svg>
    `;
  }

  function renderIqrRangeBar(stats) {
    const left = 20;
    const right = 180;
    const lowerX = valueScale(stats.lowerFence, stats.minValue, stats.maxValue, left, right);
    const q1X = valueScale(stats.q1, stats.minValue, stats.maxValue, left, right);
    const q3X = valueScale(stats.q3, stats.minValue, stats.maxValue, left, right);
    const upperX = valueScale(stats.upperFence, stats.minValue, stats.maxValue, left, right);
    return `
      <svg viewBox="0 0 200 92" class="graph-mini-svg" role="img" aria-label="IQR range bar">
        <line x1="${left}" y1="46" x2="${right}" y2="46" class="mini-axis-soft" />
        <rect x="${Math.max(left, lowerX)}" y="34" width="${Math.max(2, Math.min(right, upperX) - Math.max(left, lowerX))}" height="24" class="mini-iqr-band" />
        <rect x="${q1X}" y="28" width="${Math.max(2, q3X - q1X)}" height="36" class="mini-box" />
      </svg>
    `;
  }

  function renderZScoreChart(stats) {
    const maxAbsZ = Math.max(...stats.samples.map((sample) => Math.abs(sample.zScore)), 2.5);
    return `
      <svg viewBox="0 0 200 92" class="graph-mini-svg" role="img" aria-label="Z-score anomalies">
        <line x1="100" y1="10" x2="100" y2="82" class="mini-axis-soft" />
        ${stats.samples.map((sample, index) => {
          const y = valueScale(index, 0, Math.max(stats.samples.length - 1, 1), 12, 80);
          const x = valueScale(sample.zScore, -maxAbsZ, maxAbsZ, 24, 176);
          return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="3.1" ${chartPointAttributes({ ...sample, isOutlier: Math.abs(sample.zScore) >= 2 || sample.isOutlier })} />`;
        }).join('')}
      </svg>
    `;
  }

  function renderSelectedMetricDashboard(filteredGraph, metricName) {
    const body = document.getElementById('graphChartsBody');
    const hint = document.getElementById('graphChartsHint');
    if (!body || !hint) {
      return;
    }

    const samples = (filteredGraph.nodes || [])
      .map((node) => ({
        nodeId: node.id,
        fileLabel: node.label || node.id,
        value: Number(node.metrics?.[metricName] || 0)
      }))
      .filter((sample) => Number.isFinite(sample.value));

    if (samples.length === 0) {
      body.className = 'graph-charts-body graph-charts-body-selected';
      body.innerHTML = '<div class="graph-chart-empty">No values found for the selected metric.</div>';
      hint.textContent = 'No visualizations available for the selected metric.';
      return;
    }

    const stats = computeSelectedMetricStats(samples);
    body.className = 'graph-charts-body graph-charts-body-selected';
    const selectedMetricCards = [
      miniCard('Jitter Plot', 'value spread', renderJitterPlot(stats)),
      miniCard('Outlier Scatter', 'highlighted anomalies', renderOutlierScatter(stats)),
      miniCard('IQR Range', 'fences and spread', renderIqrRangeBar(stats)),
      miniCard('Z-score Anomalies', 'warning accent >= 2', renderZScoreChart(stats)),
      miniCard('Box Plot', 'quartiles + median', renderBoxPlot(stats)),
      miniCard('Violin Plot', 'distribution shape', renderViolinPlot(stats)),
      miniCard('Histogram', 'frequency bins', renderHistogram(stats)),
      miniCard('KDE Density', 'smoothed density', renderKde(stats))
    ];
    body.innerHTML = swapFirstTwoColumns(selectedMetricCards, 4).join('');
    hint.textContent = `${metricName} across ${samples.length} visible Python files. Outliers are highlighted in warning orange.`;
  }

  function renderGraphCharts(filteredGraph) {
    const section = document.getElementById('graphChartsSection');
    const body = document.getElementById('graphChartsBody');
    const hint = document.getElementById('graphChartsHint');
    if (!section || !body || !hint) {
      return;
    }

    if (graphState.minMetricName) {
      section.style.display = 'block';
      renderSelectedMetricDashboard(filteredGraph, graphState.minMetricName);
      return;
    }

    section.style.display = 'block';
    body.className = 'graph-charts-body';

    const metricSeries = new Map();
    for (const node of filteredGraph.nodes || []) {
      for (const [metricName, rawValue] of Object.entries(node.metrics || {})) {
        const numericValue = Number(rawValue);
        if (!Number.isFinite(numericValue)) {
          continue;
        }

        const current = metricSeries.get(metricName) || [];
        current.push({
          fileLabel: node.label || node.id,
          value: numericValue
        });
        metricSeries.set(metricName, current);
      }
    }

    const metrics = Array.from(metricSeries.entries())
      .map(([name, items]) => {
        const sortedItems = items
          .filter((item) => item.value > 0)
          .sort((a, b) => b.value - a.value || a.fileLabel.localeCompare(b.fileLabel))
          .slice(0, 8);

        return {
          name,
          items: sortedItems,
          max: sortedItems.length > 0 ? Math.max(...sortedItems.map((item) => item.value)) : 0
        };
      })
      .filter((metric) => metric.items.length > 0)
      .sort((a, b) => b.max - a.max || a.name.localeCompare(b.name))
      .slice(0, 12);

    if (metrics.length === 0) {
      body.innerHTML = '<div class="graph-chart-empty">No metric data is available for the current graph selection.</div>';
      hint.textContent = 'No bars available for the current selection.';
      return;
    }

    const metricCards = metrics.map((metric) => {
      const metricMax = Math.max(metric.max, 1);
      return `
        <section class="graph-metric-chart">
          <div class="graph-metric-chart-header">
            <span class="graph-bar-label">${escapeHtml(metric.name)}</span>
            <span class="graph-bar-value">x = value | y = file</span>
          </div>
          <div class="graph-metric-chart-body">
            ${metric.items.map((item) => {
              const widthPercent = Math.max(2, Math.round((item.value / metricMax) * 100));
              return `
                <div class="graph-file-bar-row">
                  <div class="graph-file-bar-name" title="${escapeHtml(item.fileLabel)}">${escapeHtml(item.fileLabel)}</div>
                  <div class="graph-file-bar-track">
                    <div class="graph-file-bar-fill" style="width:${widthPercent}%;"></div>
                    <span class="graph-file-bar-number">${escapeHtml(item.value.toFixed(1))}</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      `;
    });

    body.innerHTML = moveSecondRowToTop(metricCards, 4).join('');

    hint.textContent = `${metrics.length} metric charts across ${filteredGraph.nodes.length} visible Python nodes.`;
  }

  function updateWorkspaceSummary(summary) {
    const totalFiles = Number(summary?.totalFiles || 0);
    const totalTypes = Number(summary?.totalTypes || 0);
    const typeList = Array.isArray(summary?.byType) ? summary.byType : [];
    const pyEntry = typeList.find((item) => String(item.type || '').toLowerCase() === 'py');
    const pyFiles = Number(pyEntry?.count || 0);

    // Recorded before the element guard: the dashboard has no summary card but still shows
    // the Python file count in its graph status line.
    workspacePythonFiles = pyFiles;

    const summaryText = document.getElementById('workspaceSummaryText');
    const summaryTypes = document.getElementById('workspaceSummaryTypes');
    if (!summaryText || !summaryTypes) {
      return;
    }

    summaryText.textContent = `Python files: ${pyFiles} | Total files: ${totalFiles} | File types: ${totalTypes}`;

    const topTypes = typeList.slice(0, 8);
    summaryTypes.innerHTML = topTypes.length > 0
      ? topTypes.map((item) => {
        const rawType = String(item.type || 'unknown');
        const normalizedType = rawType === 'no_ext' ? 'without extension' : rawType;
        const safeType = escapeHtml(normalizedType);
        const count = Number(item.count || 0);
        const safeCount = escapeHtml(count);
        const noun = count === 1 ? 'file' : 'files';
        return `<span class="workspace-summary-chip">${safeCount} ${safeType} ${noun}</span>`;
      }).join('')
      : '<span class="workspace-summary-empty">No files detected.</span>';

    if (typeList.length > topTypes.length) {
      const remaining = typeList.length - topTypes.length;
      summaryTypes.insertAdjacentHTML(
        'beforeend',
        `<span class="workspace-summary-chip workspace-summary-chip-muted">+${remaining} more types</span>`
      );
    }
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function ensureGraphControlsBound() {
    const viewport = document.getElementById('graphViewport');
    if (!viewport || viewport.dataset.bound === '1') {
      return;
    }

    viewport.dataset.bound = '1';

    // Bound once on the SVG element, not per render: renderGraph clears the SVG children but
    // not its listeners, so registering here would stack one handler per render (SPEC-005 §3.1).
    const svg = document.getElementById('graphSvg');
    if (svg) {
      svg.addEventListener('click', () => {
        // A pan ends in a click on the background; only a real click deselects.
        if (wasGraphPan()) {
          return;
        }
        clearGraphSelection();
      });
    }

    viewport.addEventListener('wheel', (event) => {
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.1 : -0.1;
      graphState.zoom = Math.max(GRAPH_MIN_ZOOM, Math.min(GRAPH_MAX_ZOOM, (graphState.zoom || 1) + delta));
      applyGraphTransform();
      persistGraphViewState();
    }, { passive: false });

    viewport.addEventListener('mousedown', (event) => {
      isGraphDragging = true;
      graphDragStartX = event.clientX - (graphState.panX || 0);
      graphDragStartY = event.clientY - (graphState.panY || 0);
      graphPointerDownX = event.clientX;
      graphPointerDownY = event.clientY;
      graphPointerPanned = false;
      viewport.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (event) => {
      if (!isGraphDragging) {
        return;
      }

      if (!graphPointerPanned && graphFilters.exceedsDragThreshold(
        event.clientX - graphPointerDownX,
        event.clientY - graphPointerDownY
      )) {
        graphPointerPanned = true;
      }

      graphState.panX = event.clientX - graphDragStartX;
      graphState.panY = event.clientY - graphDragStartY;
      applyGraphTransform();
    });

    window.addEventListener('mouseup', () => {
      if (!isGraphDragging) {
        return;
      }
      isGraphDragging = false;
      viewport.style.cursor = 'grab';
      persistGraphViewState();
    });
  }

  function getActiveRelationTypes() {
    const importsControl = document.getElementById('filterImports');
    const extendsControl = document.getElementById('filterExtends');
    if (!importsControl && !extendsControl) {
      return null;
    }

    const relationTypes = [];
    if (importsControl?.checked) {
      relationTypes.push('IMPORTS');
    }
    if (extendsControl?.checked) {
      relationTypes.push('EXTENDS');
    }
    return relationTypes;
  }

  function updateGraphStateFromControls() {
    const relationTypes = getActiveRelationTypes();
    const metricNameEl = document.getElementById('metricFilterName');
    const metricValueEl = document.getElementById('metricFilterValue');
    const searchEl = document.getElementById('graphSearchInput');
    const excludeTestsEl = document.getElementById('excludeTestFiles');

    if (relationTypes) {
      graphState.relationTypes = relationTypes;
    }
    if (metricNameEl) {
      graphState.minMetricName = (metricNameEl.value || '').trim();
    }
    if (metricValueEl) {
      graphState.minMetricValue = Number(metricValueEl.value || 0);
    }
    if (searchEl) {
      graphState.searchText = (searchEl.value || '').trim().toLowerCase();
    }
    if (excludeTestsEl) {
      graphState.excludeTestFiles = Boolean(excludeTestsEl.checked);
    }
  }

  function applyControlsFromGraphState() {
    const relationTypes = graphState.relationTypes || ['IMPORTS', 'EXTENDS'];
    const importsCheck = document.getElementById('filterImports');
    const extendsCheck = document.getElementById('filterExtends');
    const metricName = document.getElementById('metricFilterName');
    const metricValue = document.getElementById('metricFilterValue');
    const searchInput = document.getElementById('graphSearchInput');
    const excludeTests = document.getElementById('excludeTestFiles');

    if (importsCheck) importsCheck.checked = relationTypes.includes('IMPORTS');
    if (extendsCheck) extendsCheck.checked = relationTypes.includes('EXTENDS');
    if (metricName) metricName.value = graphState.minMetricName || '';
    if (metricValue) metricValue.value = String(graphState.minMetricValue || 0);
    if (searchInput) searchInput.value = graphState.searchText || '';
    if (excludeTests) excludeTests.checked = Boolean(graphState.excludeTestFiles);

    updateLayoutControls();
    updateGroupingControls();
  }

  /* Provided by media/graph-filters.js and media/graph-layout.js, loaded before this script. */
  const graphFilters = globalThis.ChontaduroGraphFilters;
  const graphLayout = globalThis.ChontaduroGraphLayout;
  const graphEncoding = globalThis.ChontaduroGraphEncoding;
  const graphGrouping = globalThis.ChontaduroGraphGrouping;
  const normalizeLayoutMode = graphLayout.normalizeLayoutMode;

  /**
   * Vista de un nodo para comparar contra la referencia.
   *
   * Un grupo se compara por sus valores **por archivo**, no por los agregados: si no, una carpeta
   * con muchos archivos acumularia desviacion en todas las metricas de conteo a la vez y el color
   * terminaria diciendo "esta carpeta es grande" (SPEC-008 §6.4). El tamano si usa el agregado.
   *
   * La referencia y las desviaciones tienen que usar la misma vista, o los z quedan sin sentido.
   */
  function comparisonNode(node) {
    return node?.isGroup ? { ...node, metrics: node.metricsPerFile || {} } : node;
  }

  function comparisonNodes(nodes) {
    return (nodes || []).map(comparisonNode);
  }

  /** Medio ancho de cada marca: el radio si es circulo, medio lado si es cuadrado. */
  function currentHalfExtents(nodes, radiusByNode) {
    const halfExtents = new Map();

    for (const node of nodes || []) {
      const radius = radiusByNode.get(node.id) ?? graphEncoding.MIN_RADIUS;
      halfExtents.set(node.id, graphEncoding.halfExtentFor(radius, !!node.isGroup));
    }

    return halfExtents;
  }

  /** Tamano de cada nodo, sobre el conjunto a nivel de filtro para que enfocar no lo cambie. */
  function currentNodeSizing() {
    return graphEncoding.computeNodeSizing(getBaseFilteredGraph().nodes);
  }

  /**
   * Referencia de metricas del conjunto a nivel de filtro, memoizada por render: la consumen el
   * color de los nodos y el panel de detalle, y recalcularla dos veces no aporta nada.
   */
  let baselineCache = null;

  function currentBaselines() {
    const nodes = getBaseFilteredGraph().nodes;
    const signature = nodes.map((node) => node.id).sort().join('|');

    if (!baselineCache || baselineCache.signature !== signature) {
      baselineCache = {
        signature,
        baselines: graphFilters.computeMetricBaselines(comparisonNodes(nodes))
      };
    }

    return baselineCache.baselines;
  }

  /** Score y banda de cada nodo visible. */
  function currentNodeAnomalies() {
    const baselines = currentBaselines();

    return graphEncoding.computeNodeAnomalies(
      getBaseFilteredGraph().nodes,
      (node) => graphFilters.computeNodeDeviations(comparisonNode(node), baselines, metricPolarity),
      graphFilters.deviationValence
    );
  }
  const isTestFilePath = graphFilters.isTestFilePath;
  const normalizeFocusDepth = graphFilters.normalizeFocusDepth;

  /* The "All" stop sits at the inclusive end of the slider, past the deepest ring. */
  const DEPTH_SLIDER_ALL_POSITION = graphFilters.FOCUS_DEPTH_MAX + 1;

  /** Cuantos archivos de un grupo se listan antes de resumir el resto. */
  const GROUP_MEMBERS_SHOWN = 8;

  function sliderPositionFromDepth(depth) {
    return depth === graphFilters.FOCUS_DEPTH_ALL ? DEPTH_SLIDER_ALL_POSITION : depth;
  }

  function depthFromSliderPosition(position) {
    const numeric = Number(position);
    return numeric >= DEPTH_SLIDER_ALL_POSITION
      ? graphFilters.FOCUS_DEPTH_ALL
      : normalizeFocusDepth(numeric);
  }

  function focusDepthLabel(depth) {
    return depth === graphFilters.FOCUS_DEPTH_ALL ? 'All' : String(depth);
  }

  function populateMetricFilterOptions() {
    const metricSelect = document.getElementById('metricFilterName');
    if (!metricSelect) {
      return;
    }

    const metrics = new Set();
    if (graphSnapshot?.nodes) {
      for (const node of graphSnapshot.nodes) {
        for (const metricName of Object.keys(node.metrics || {})) {
          metrics.add(metricName);
        }
      }
    }

    const currentSelection = graphState.minMetricName || '';
    metricSelect.innerHTML = '<option value="">All metrics</option>';

    Array.from(metrics)
      .sort((a, b) => a.localeCompare(b))
      .forEach((metricName) => {
        const option = document.createElement('option');
        option.value = metricName;
        option.textContent = metricName;
        metricSelect.appendChild(option);
      });

    metricSelect.value = currentSelection;

    if (currentSelection && !Array.from(metrics).includes(currentSelection)) {
      graphState.minMetricName = '';
      metricSelect.value = '';
    }
  }

  function applyGraphTransform() {
    const root = document.getElementById('graphRoot');
    if (!root) {
      return;
    }
    const panX = graphState.panX || 0;
    const panY = graphState.panY || 0;
    const zoom = graphState.zoom || 1;
    root.setAttribute('transform', `translate(${panX}, ${panY}) scale(${zoom})`);
  }

  /**
   * Grafo a nivel de filtro, todavia con un nodo por archivo.
   *
   * Casi nada deberia consumir esto directamente: el resto del pipeline usa
   * `getBaseFilteredGraph()`, que le aplica encima el agrupamiento.
   */
  function getFilteredFileGraph() {
    if (!graphSnapshot) {
      return { nodes: [], edges: [] };
    }

    updateGraphStateFromControls();

    const relationTypeSet = new Set(graphState.relationTypes || []);
    const metricName = graphState.minMetricName;
    const metricValue = Number.isFinite(graphState.minMetricValue) ? graphState.minMetricValue : 0;
    const searchText = (graphState.searchText || '').toLowerCase();

    const candidateNodes = new Map();
    for (const node of graphSnapshot.nodes) {
      if (graphState.excludeTestFiles && isTestFilePath(node.filePath || node.id)) {
        continue;
      }

      const textMatch = !searchText
        || (node.label || '').toLowerCase().includes(searchText)
        || (node.filePath || '').toLowerCase().includes(searchText)
        || (node.id || '').toLowerCase().includes(searchText);
      if (!textMatch) {
        continue;
      }

      if (metricName) {
        const val = Number(node.metrics?.[metricName] || 0);
        if (val < metricValue) {
          continue;
        }
      }

      candidateNodes.set(node.id, node);
    }

    const visibleEdges = graphSnapshot.edges.filter((edge) => {
      const typeMatch = relationTypeSet.size === 0 ? true : relationTypeSet.has(edge.relationType);
      return typeMatch && candidateNodes.has(edge.source) && candidateNodes.has(edge.target);
    });

    return {
      nodes: Array.from(candidateNodes.values()),
      edges: visibleEdges
    };
  }

  /**
   * El grafo que consume todo el pipeline: filtrado y despues agrupado.
   *
   * El agrupamiento se inserta aca a proposito (SPEC-008 §6.2). Desde este punto en adelante
   * —referencia, color, tamano, layout, foco, plots, detalle— nadie necesita saber si un nodo es
   * un archivo o una carpeta: recibe nodos y aristas como siempre.
   *
   * El orden importa: primero se filtra y despues se agrupa, para que excluir tests de el tamano
   * real de cada carpeta sin ellos.
   */
  function getBaseFilteredGraph() {
    const grouped = graphGrouping.groupGraph(
      getFilteredFileGraph(),
      graphState.groupingLevel,
      metricAggregation,
      commonRootDepth()
    );

    lastGroupedGraph = grouped;
    return grouped;
  }

  function applySelectedNodeFocus(filteredGraph) {
    return graphFilters.applyFocusDepth(
      filteredGraph,
      graphState.selectedNodeId,
      graphState.focusDepth
    );
  }

  function getFilteredGraph() {
    return applySelectedNodeFocus(getBaseFilteredGraph());
  }

  /**
   * Layout semantico sobre el grafo a nivel de filtro. Devuelve null cuando no aplica, de modo
   * que el llamador cae al circular: modo apagado, sin snapshot, o sin ninguna ancla (FR-6).
   */
  function computeSemanticNodePositions(width, height) {
    if (!graphSnapshot) {
      return null;
    }

    const layout = graphLayout.computeGraphLayout(getBaseFilteredGraph(), width, height);
    lastSemanticLayout = layout;
    reportLayoutSummary(layout);

    return layout.hasAnchors ? layout.positions : null;
  }

  function computeNodePositions(nodes, width, height) {
    if (normalizeLayoutMode(graphState.layoutMode) === 'semantic') {
      // Las posiciones cubren el conjunto filtrado completo, que es un superconjunto del
      // enfocado, asi que todo nodo dibujado tiene entrada.
      const semantic = computeSemanticNodePositions(width, height);
      if (semantic) {
        return semantic;
      }
    } else {
      lastSemanticLayout = null;
    }

    const map = new Map();
    if (nodes.length === 0) {
      return map;
    }

    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.max(60, Math.min(width, height) * 0.35);

    nodes.forEach((node, index) => {
      const angle = (index / Math.max(nodes.length, 1)) * Math.PI * 2;
      map.set(node.id, {
        x: cx + radius * Math.cos(angle),
        y: cy + radius * Math.sin(angle)
      });
    });

    return map;
  }

  function formatDeviation(deviation) {
    if (deviation.n < graphFilters.MIN_BASELINE_SAMPLES) {
      return 'no baseline';
    }
    if (deviation.sigma === 0) {
      return 'flat';
    }

    const sign = deviation.z > 0 ? '+' : '';
    return `${sign}${deviation.z.toFixed(1)}σ`;
  }

  function formatMetricValue(value) {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }

  function renderRelationCounts(nodeId, filteredGraph) {
    const counts = new Map();

    for (const edge of filteredGraph.edges) {
      const direction = edge.source === nodeId ? 'out' : (edge.target === nodeId ? 'in' : null);
      if (!direction) {
        continue;
      }

      // Una arista agrupada representa varias del grafo de archivos: cuenta por su peso.
      const key = `${edge.relationType} ${direction}`;
      counts.set(key, (counts.get(key) || 0) + (edge.weight || 1));
    }

    if (counts.size === 0) {
      return '<div class="graph-detail-muted">No relations in view.</div>';
    }

    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, count]) => `<div class="graph-detail-relation">${escapeHtml(key)}: ${escapeHtml(count)}</div>`)
      .join('');
  }

  /**
   * Every row is readable without colour: the value and the deviation are text (SPEC-005 FR-5.4).
   */
  function renderDeviationRows(deviations) {
    if (deviations.length === 0) {
      return '<div class="graph-detail-muted">This node has no metrics.</div>';
    }

    return deviations.map((deviation) => {
      const valence = graphFilters.deviationValence(deviation);
      const step = graphFilters.deviationStep(deviation);
      const ratio = graphFilters.deviationMagnitudeRatio(deviation);

      // Direction encodes the sign against the baseline; colour encodes whether that is a
      // concern, which depends on the metric's polarity. Two channels, two different jobs.
      const isAbove = deviation.z > 0;
      const fillWidth = (ratio * 50).toFixed(1);
      const fillStyle = isAbove
        ? `left:50%;width:${fillWidth}%;`
        : `right:50%;width:${fillWidth}%;`;

      return `
        <div class="graph-metric-row" data-valence="${escapeHtml(valence)}" data-step="${escapeHtml(step)}">
          <div class="graph-metric-row-name" title="${escapeHtml(deviation.metricName)}">${escapeHtml(deviation.metricName)}</div>
          <div class="graph-metric-row-figures">
            <div class="graph-metric-row-track" aria-hidden="true">
              <div class="graph-metric-row-fill" style="${fillStyle}"></div>
            </div>
            <span class="graph-metric-row-value">${escapeHtml(formatMetricValue(deviation.value))}</span>
            <span class="graph-metric-row-deviation">${escapeHtml(formatDeviation(deviation))}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  /** Cuanto codigo hay en el grupo: el total agregado, que las filas por archivo no dicen. */
  function renderGroupSummary(node) {
    if (!node.isGroup) {
      return '';
    }

    const totalLines = node.metrics?.lineCount;
    const linesText = Number.isFinite(totalLines) ? ` · ${Math.round(totalLines)} lines` : '';
    const fileWord = node.fileCount === 1 ? 'file' : 'files';

    return `
      <div class="graph-detail-degree">${escapeHtml(node.fileCount)} ${fileWord}${escapeHtml(linesText)}</div>
      <div class="graph-detail-relation">Internal coupling: ${escapeHtml(node.internalEdges || 0)}</div>
    `;
  }

  /** Un grupo no se puede abrir, asi que en lugar del boton se dice que hay adentro. */
  function renderGroupMembers(node) {
    const members = node.memberIds || [];
    if (members.length === 0) {
      return '<div class="graph-detail-muted">This group has no files in view.</div>';
    }

    const shown = members.slice(0, GROUP_MEMBERS_SHOWN);
    const remaining = members.length - shown.length;

    return `
      <div class="graph-detail-section">Files</div>
      <ul class="graph-detail-members">
        ${shown.map((memberId) => `<li title="${escapeHtml(memberId)}">${escapeHtml(memberId)}</li>`).join('')}
      </ul>
      ${remaining > 0 ? `<div class="graph-detail-muted">+${escapeHtml(remaining)} more</div>` : ''}
    `;
  }

  function showNodeDetails(node, filteredGraph) {
    const body = document.getElementById('graphDetailsBody');
    if (!body || !node) {
      return;
    }

    const edgesIn = filteredGraph.edges.filter((edge) => edge.target === node.id);
    const edgesOut = filteredGraph.edges.filter((edge) => edge.source === node.id);

    // Baseline over the filter-level set, never the focused one.
    const baselines = currentBaselines();
    const deviations = graphFilters.computeNodeDeviations(comparisonNode(node), baselines, metricPolarity);

    const sampleSize = deviations.length > 0 ? deviations[0].n : 0;
    const baselineNote = sampleSize < graphFilters.MIN_BASELINE_SAMPLES
      ? `<div class="graph-detail-muted">Not enough files in view to compare against a baseline.</div>`
      : `<div class="graph-detail-muted">Compared against ${escapeHtml(sampleSize)} files in view.</div>`;

    // El numero que el color no puede garantizar por si solo (SPEC-007 FR-6/FR-7).
    const score = graphEncoding.computeAnomalyScore(deviations, graphFilters.deviationValence);
    const band = graphEncoding.bandForScore(score);
    const scoreRow = band === undefined
      ? '<div class="graph-detail-muted">No baseline to score this file against.</div>'
      : `<div class="graph-detail-score" data-band="${escapeHtml(band)}">
           <span class="graph-detail-score-swatch" aria-hidden="true"></span>
           <span>${escapeHtml(graphEncoding.bandName(band))} · ${escapeHtml(score.toFixed(2))}</span>
         </div>`;

    // The path is deliberately not a field: it is long, it wraps, and the ID already identifies
    // the node. It stays reachable as the ID tooltip and is what Open File uses.
    body.innerHTML = `
      <div class="graph-detail-id" title="${escapeHtml(node.filePath || node.id)}">${escapeHtml(node.id)}</div>
      ${renderGroupSummary(node)}
      <div class="graph-detail-degree">Degree ${escapeHtml(node.inDegree + node.outDegree)} · in ${escapeHtml(node.inDegree)} · out ${escapeHtml(node.outDegree)}</div>
      <div class="graph-detail-degree">In view: ${edgesIn.length} in / ${edgesOut.length} out</div>
      ${renderRelationCounts(node.id, filteredGraph)}
      <div class="graph-detail-section">Anomaly</div>
      ${scoreRow}
      <div class="graph-detail-section">Metrics vs baseline</div>
      ${baselineNote}
      ${node.isGroup ? '<div class="graph-detail-muted">Values are per file, so folders of different sizes stay comparable.</div>' : ''}
      <div class="graph-metric-rows">${renderDeviationRows(deviations)}</div>
      ${node.isGroup ? renderGroupMembers(node) : '<button class="graph-btn" onclick="openSelectedGraphNodeFile()">Open File</button>'}
    `;
  }

  function showEdgeDetails(edge) {
    const body = document.getElementById('graphDetailsBody');
    if (!body || !edge) {
      return;
    }

    body.innerHTML = `
      <div><strong>Edge</strong></div>
      <div><strong>Source:</strong> ${escapeHtml(edge.source)}</div>
      <div><strong>Target:</strong> ${escapeHtml(edge.target)}</div>
      <div><strong>Type:</strong> ${escapeHtml(edge.relationType)}</div>
      <div><strong>Target Kind:</strong> ${escapeHtml(edge.targetKind)}</div>
      <div><strong>Confidence:</strong> ${escapeHtml(edge.confidence)}</div>
    `;
  }

  function getSelectedNode(filteredGraph) {
    if (!graphState.selectedNodeId) {
      return null;
    }
    return filteredGraph.nodes.find((node) => node.id === graphState.selectedNodeId) || null;
  }

  function renderGraph(shouldPersist = true) {
    const svg = document.getElementById('graphSvg');
    if (!svg) {
      return;
    }

    ensureGraphControlsBound();
    const baseFilteredGraph = getBaseFilteredGraph();
    const filteredGraph = applySelectedNodeFocus(baseFilteredGraph);
    svg.innerHTML = '';

    const viewport = document.getElementById('graphViewport');
    const width = viewport?.clientWidth || 600;
    const height = viewport?.clientHeight || 370;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const root = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    root.setAttribute('id', 'graphRoot');
    svg.appendChild(root);

    const positions = computeNodePositions(filteredGraph.nodes, width, height);

    for (const edge of filteredGraph.edges) {
      const p1 = positions.get(edge.source);
      const p2 = positions.get(edge.target);
      if (!p1 || !p2) {
        continue;
      }

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(p1.x));
      line.setAttribute('y1', String(p1.y));
      line.setAttribute('x2', String(p2.x));
      line.setAttribute('y2', String(p2.y));
      line.setAttribute('class', `graph-edge ${edge.relationType === 'EXTENDS' ? 'extends' : ''} ${graphState.selectedEdgeId === edge.id ? 'selected' : ''}`);
      line.addEventListener('click', (event) => {
        event.stopPropagation();
        if (wasGraphPan()) {
          return;
        }
        graphState.selectedEdgeId = edge.id;
        graphState.selectedNodeId = undefined;
        showEdgeDetails(edge);
        persistGraphViewState();
        renderGraph(false);
      });
      root.appendChild(line);
    }

    const radiusByNode = currentNodeSizing().radiusByNode;
    const halfExtentByNode = currentHalfExtents(filteredGraph.nodes, radiusByNode);
    const anomalies = currentNodeAnomalies();
    reportEncodingSummary(anomalies);
    updateGroupingControls();
    if (lastGroupedGraph?.grouped) {
      reportGroupingSummary(lastGroupedGraph, getFilteredFileGraph().nodes.length);
    }

    // Las etiquetas se corren en Y para no pisarse; las que no encuentran hueco se omiten. Su caja
    // arranca al borde del circulo, asi que dependen del radio ya calculado. La del nodo
    // seleccionado se reserva mas grande, porque asi se dibuja.
    const labelPlacements = graphLayout.resolveLabelPlacements(
      filteredGraph.nodes,
      positions,
      halfExtentByNode,
      { emphasizedNodeId: graphState.selectedNodeId, bandByNode: anomalies.bandByNode }
    );

    // Los sanos al fondo, los criticos adelante, el seleccionado arriba de todo.
    const drawOrder = graphEncoding.sortNodesForDrawing(
      filteredGraph.nodes,
      anomalies.bandByNode,
      graphState.selectedNodeId
    );

    for (const node of drawOrder) {
      const pos = positions.get(node.id);
      if (!pos) {
        continue;
      }

      const radius = radiusByNode.get(node.id) ?? graphEncoding.MIN_RADIUS;
      const halfExtent = halfExtentByNode.get(node.id) ?? radius;

      // El cuadrado dice "esto es un conjunto, no un archivo". Su lado sale de la misma area que
      // el circulo equivalente, para que el tamano siga siendo comparable entre formas.
      const circle = node.isGroup
        ? document.createElementNS('http://www.w3.org/2000/svg', 'rect')
        : document.createElementNS('http://www.w3.org/2000/svg', 'circle');

      if (node.isGroup) {
        const side = graphEncoding.squareSideFor(radius);
        circle.setAttribute('x', String(pos.x - (side / 2)));
        circle.setAttribute('y', String(pos.y - (side / 2)));
        circle.setAttribute('width', String(side));
        circle.setAttribute('height', String(side));
      } else {
        circle.setAttribute('cx', String(pos.x));
        circle.setAttribute('cy', String(pos.y));
        circle.setAttribute('r', String(radius));
      }

      const isExternal = node.id.startsWith('external:') || node.id.startsWith('unresolved:');
      const isSelected = graphState.selectedNodeId === node.id;
      circle.setAttribute('class', `graph-node ${isExternal ? 'external' : ''} ${isSelected ? 'selected' : ''}`);

      // La banda se aplica tambien al nodo seleccionado: la seleccion se marca con el borde, no
      // con el relleno, para no tapar el riesgo justo del nodo que se esta mirando (FR-3).
      // Los externos no tienen metricas, asi que no tienen banda.
      const band = anomalies.bandByNode.get(node.id);
      if (!isExternal && band !== undefined) {
        circle.setAttribute('data-band', String(band));
      }
      circle.addEventListener('click', (event) => {
        event.stopPropagation();
        // Dragging from a node pans the canvas; it must not also select the node.
        if (wasGraphPan()) {
          return;
        }
        graphState.selectedNodeId = node.id;
        graphState.selectedEdgeId = undefined;
        showNodeDetails(node, filteredGraph);
        persistGraphViewState();
        renderGraph(false);
      });
      root.appendChild(circle);

      const placement = labelPlacements.get(node.id);
      if (!placement || !placement.visible) {
        continue;
      }

      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', String(pos.x + halfExtent + 2));
      text.setAttribute('y', String(placement.y));
      text.setAttribute('class', `graph-label ${placement.emphasized ? 'emphasized' : ''}`);
      text.textContent = node.label;
      root.appendChild(text);
    }

    applyGraphTransform();
    updateSelectionControls();

    const selectedNode = getSelectedNode(filteredGraph);
    if (selectedNode) {
      showNodeDetails(selectedNode, filteredGraph);
    }

    updateLayoutControls();

    const totalPythonNodes = graphSnapshot?.nodes?.length || 0;
    const pythonFilesHint = workspacePythonFiles > 0 ? ` | Python files: ${workspacePythonFiles}` : '';
    const baseStatus = `Nodes: ${filteredGraph.nodes.length}/${totalPythonNodes} | Edges: ${filteredGraph.edges.length}${pythonFilesHint}`;

    // FR-6: sin anclas el layout semantico amontonaria todo en el centro, asi que se cae al
    // circular y se dice por que, en lugar de mostrar un dibujo roto sin explicacion.
    const semanticRequested = normalizeLayoutMode(graphState.layoutMode) === 'semantic';
    if (semanticRequested && lastSemanticLayout && !lastSemanticLayout.hasAnchors) {
      updateGraphStatus(`${baseStatus} | View 2.0: no package roles recognised in these files, using the circular layout.`);
    } else {
      updateGraphStatus(baseStatus);
    }
    renderGraphCharts(baseFilteredGraph);
    if (shouldPersist) {
      persistGraphViewState();
    }
  }

  function resetGraphDetailsPanel() {
    const details = document.getElementById('graphDetailsBody');
    if (details) {
      details.textContent = 'Select a node or edge.';
    }
  }

  function hasGraphSelection() {
    return !!(graphState.selectedNodeId || graphState.selectedEdgeId);
  }

  /**
   * True when the gesture that just ended was a pan rather than a click. A mouse drag always
   * emits a click on release, so every selection handler has to filter it out.
   */
  function wasGraphPan() {
    return graphPointerPanned;
  }

  function updateSelectionControls() {
    const hasSelection = hasGraphSelection();

    const clearBtn = document.getElementById('clearSelectionBtn');
    if (clearBtn) {
      clearBtn.hidden = !hasSelection;
    }

    // Depth only means something while a node is focused.
    const depthControl = document.getElementById('graphDepthControl');
    if (depthControl) {
      depthControl.hidden = !graphState.selectedNodeId;
    }

    updateDepthControl();
  }

  function updateDepthControl() {
    const depth = normalizeFocusDepth(graphState.focusDepth);
    const slider = document.getElementById('graphDepthSlider');
    const value = document.getElementById('graphDepthValue');

    if (slider) {
      slider.value = String(sliderPositionFromDepth(depth));
      slider.setAttribute('aria-valuetext', focusDepthLabel(depth));
    }
    if (value) {
      value.textContent = focusDepthLabel(depth);
    }
  }

  /**
   * Depth changes only the focused neighbourhood; filters, zoom and pan are untouched.
   */
  function applyGraphFocusDepth(sliderPosition) {
    const depth = depthFromSliderPosition(sliderPosition);
    const changed = depth !== normalizeFocusDepth(graphState.focusDepth);

    graphState.focusDepth = depth;
    updateDepthControl();

    if (!changed) {
      return;
    }

    persistGraphViewState();
    renderGraph(false);
  }

  /**
   * Leaves the node focus without touching filters, zoom or pan (SPEC-005 FR-1).
   */
  function clearGraphSelection() {
    if (!hasGraphSelection()) {
      return;
    }

    graphState.selectedNodeId = undefined;
    graphState.selectedEdgeId = undefined;
    resetGraphDetailsPanel();
    updateSelectionControls();
    persistGraphViewState();
    renderGraph(false);
  }

  /**
   * Used when filters change: on top of dropping the selection it recenters the viewport,
   * because the surviving node set can be completely different.
   */
  function resetGraphSelectionAndView() {
    graphState.selectedNodeId = undefined;
    graphState.selectedEdgeId = undefined;
    graphState.zoom = 1;
    graphState.panX = 0;
    graphState.panY = 0;

    resetGraphDetailsPanel();
    updateSelectionControls();
  }

  /**
   * Filter entry point. On the sidebar the change is persisted and the extension echoes it to
   * the dashboard, which is the surface that owns the canvas (SPEC-003 FR-4).
   */
  function applyGraphFilters() {
    updateGraphStateFromControls();
    resetGraphSelectionAndView();
    persistGraphViewState();

    if (!graphSnapshot) {
      updateFiltersHint();
      return;
    }

    updateFiltersHint();
    renderGraph(false);
  }

  function resetGraphFilters() {
    graphState.relationTypes = ['IMPORTS', 'EXTENDS'];
    graphState.minMetricName = '';
    graphState.minMetricValue = 0;
    graphState.searchText = '';
    graphState.excludeTestFiles = false;
    applyControlsFromGraphState();
    applyGraphFilters();
  }

  function fitGraphToScreen() {
    graphState.zoom = 1;
    graphState.panX = 0;
    graphState.panY = 0;

    const viewport = document.getElementById('graphViewport');
    const svg = document.getElementById('graphSvg');
    if (!viewport || !svg || !graphSnapshot) {
      applyGraphTransform();
      persistGraphViewState();
      return;
    }

    const filteredGraph = getFilteredGraph();
    if (filteredGraph.nodes.length === 0) {
      applyGraphTransform();
      persistGraphViewState();
      return;
    }

    const width = viewport.clientWidth || 600;
    const height = viewport.clientHeight || 370;
    const positions = computeNodePositions(filteredGraph.nodes, width, height);

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    const radiusByNode = currentNodeSizing().radiusByNode;
    const halfExtentByNode = currentHalfExtents(filteredGraph.nodes, radiusByNode);

    for (const node of filteredGraph.nodes) {
      const pos = positions.get(node.id);
      if (!pos) {
        continue;
      }

      const radius = halfExtentByNode.get(node.id) ?? graphEncoding.MIN_RADIUS;
      minX = Math.min(minX, pos.x - radius);
      minY = Math.min(minY, pos.y - radius);
      maxX = Math.max(maxX, pos.x + radius);
      maxY = Math.max(maxY, pos.y + radius);
    }

    const contentWidth = Math.max(1, maxX - minX);
    const contentHeight = Math.max(1, maxY - minY);
    const padding = 48;
    const scaleX = (width - padding * 2) / contentWidth;
    const scaleY = (height - padding * 2) / contentHeight;
    const fitZoom = Math.max(GRAPH_MIN_ZOOM, Math.min(GRAPH_MAX_ZOOM, Math.min(scaleX, scaleY)));

    const centeredX = width / 2 - ((minX + maxX) / 2) * fitZoom;
    const centeredY = height / 2 - ((minY + maxY) / 2) * fitZoom;

    graphState.zoom = fitZoom;
    graphState.panX = centeredX;
    graphState.panY = centeredY;

    persistGraphViewState();
    renderGraph(false);
  }

  function openSelectedGraphNodeFile() {
    if (!graphSnapshot || !graphState.selectedNodeId) {
      return;
    }

    const node = graphSnapshot.nodes.find((item) => item.id === graphState.selectedNodeId);
    if (!node || !node.filePath) {
      updateGraphStatus('Selected node has no workspace file path.');
      return;
    }

    send('openGraphNodeFile', { filePath: node.filePath });
  }

  /**
   * Drops a selection that is not visible in the current view. Covers both a node from a stale
   * run (SPEC-003 FR-6) and a node the active filters exclude (SPEC-005 FR-2): checking against
   * the base filtered set catches both, since that set is the snapshot minus the filters.
   *
   * Must run after the controls have been synced from state, because getBaseFilteredGraph reads
   * the filter controls back into graphState.
   */
  function pruneSelection() {
    if (graphState.selectedNodeId && graphSnapshot?.nodes) {
      const visible = getBaseFilteredGraph();
      if (!visible.nodes.some((node) => node.id === graphState.selectedNodeId)) {
        graphState.selectedNodeId = undefined;
        graphState.selectedEdgeId = undefined;
        resetGraphDetailsPanel();
      }
    }

    // Always run: a restored state with no selection still has to sync the depth control.
    updateSelectionControls();
  }

  function persistGraphViewState() {
    if (!graphStateLoaded) {
      return;
    }
    send('saveGraphViewState', {
      state: {
        relationTypes: graphState.relationTypes,
        minMetricName: graphState.minMetricName,
        minMetricValue: graphState.minMetricValue,
        searchText: graphState.searchText,
        excludeTestFiles: graphState.excludeTestFiles,
        selectedNodeId: graphState.selectedNodeId,
        focusDepth: normalizeFocusDepth(graphState.focusDepth),
        layoutMode: normalizeLayoutMode(graphState.layoutMode),
        groupingLevel: graphGrouping.normalizeGroupingLevel(graphState.groupingLevel),
        zoom: graphState.zoom,
        panX: graphState.panX,
        panY: graphState.panY
      }
    });
  }

  /* Highlights */
  function highlightDuplicatedCode()       { send('highlightDuplicatedCode'); }
  function highlightLoops()                { send('highlightLoops');          }
  function highlightMethods()              { send('highlightMethods');        }
  function highlightMaxDepth()             { send('highlightMaxDepth');       }
  function highlightIfs()                  { send('highlightIfs');            }
  function highlightConstructors()         { send('highlightConstructors');   }
  function highlightLambdas()              { send('highlightLambdas');        }

  /* ╭────────── Collapsibles ──────────╮ */
  function toggleCollapsible(el) {
    el.classList.toggle('active');
    const content = el.nextElementSibling;

    if (content.style.maxHeight) {
      content.style.maxHeight = null;
      el.querySelector('.collapsible-dots').textContent = '...';
    } else {
      content.style.maxHeight = `${content.scrollHeight}px`;
      el.querySelector('.collapsible-dots').textContent = '▼';
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    Array.from(document.getElementsByClassName('collapsible'))
      .forEach(el => el.addEventListener('click', () => toggleCollapsible(el)));

    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const point = target.closest('[data-node-id]');
      if (!point) {
        return;
      }

      const nodeId = point.getAttribute('data-node-id');
      if (nodeId) {
        selectGraphNodeFromChart(nodeId);
      }
    });
  });

  /* ╭────────── Panel de configuración ──────────╮ */
  function openSettings()  {
    document.getElementById('settingsPanel').style.display = 'flex';
    send('getSettings');
  }
  function closeSettings() {
    document.getElementById('settingsPanel').style.display = 'none';
  }
  function saveSettings()  {
    send('saveSettings', {
      settings: {
        apiKey: document.getElementById('apiKey').value,
        model:  document.getElementById('model').value
      }
    });
    closeSettings();
  }

  // Expose actions for inline onclick handlers in template and rendered metric cards.
  window.navigate = navigate;
  window.openRunDetailReport = openRunDetailReport;
  window.openSettings = openSettings;
  window.closeSettings = closeSettings;
  window.saveSettings = saveSettings;
  window.highlightDuplicatedCode = highlightDuplicatedCode;
  window.highlightLoops = highlightLoops;
  window.highlightMethods = highlightMethods;
  window.highlightMaxDepth = highlightMaxDepth;
  window.highlightIfs = highlightIfs;
  window.highlightConstructors = highlightConstructors;
  window.highlightLambdas = highlightLambdas;
  window.analyzeWorkspace = analyzeWorkspace;
  window.cancelWorkspaceAnalysis = cancelWorkspaceAnalysis;
  window.openDashboard = openDashboard;
  window.applyGraphFilters = applyGraphFilters;
  window.resetGraphFilters = resetGraphFilters;
  window.clearGraphSelection = clearGraphSelection;
  window.applyGraphFocusDepth = applyGraphFocusDepth;
  window.applyGraphLayoutMode = applyGraphLayoutMode;
  window.applyGraphGroupingLevel = applyGraphGroupingLevel;
  window.fitGraphToScreen = fitGraphToScreen;
  window.openSelectedGraphNodeFile = openSelectedGraphNodeFile;

  /* ╭────────── Mensajes desde la extensión ──────────╮ */
  window.addEventListener('message', (event) => {
    const msg = event.data;

    switch (msg.command) {
      case 'setLanguageInfo':
        setLanguageInfo(msg.name, msg.icon, msg.color);
        break;
      case 'setSettings':
        document.getElementById('apiKey').value = msg.settings?.apiKey || '';
        document.getElementById('model').value  = msg.settings?.model  || 'gpt-3.5-turbo';
        break;
      case 'openSettings':
        openSettings();
        break;
      case 'workspaceAnalysisStarted':
        updateWorkspaceAnalysisStatus('Analyzing workspace...', true);
        if (isDashboardSurface) {
          updateGraphStatus('Workspace analysis running...');
        }
        break;
      case 'workspaceAnalysisProgress':
        updateWorkspaceAnalysisStatus(`Analyzing ${msg.current}/${msg.total}: ${msg.filePath?.split('/').pop() || ''}`, true);
        if (isDashboardSurface) {
          updateGraphStatus(`Workspace analysis running: ${msg.current}/${msg.total}`);
        }
        break;
      case 'workspaceAnalysisCanceled':
        updateWorkspaceAnalysisStatus('Workspace analysis canceled.', false);
        break;
      case 'workspaceAnalysisFailed':
        updateWorkspaceAnalysisStatus(`Workspace analysis failed: ${msg.error || 'Unknown error'}`, false);
        break;
      case 'workspaceAnalysisCompleted': {
        const summary = msg.summary?.meta;
        const statusText = summary
          ? `Run done. analyzed=${summary.filesAnalyzed}, skipped=${summary.filesSkipped}, failed=${summary.filesFailed}, edges=${summary.graphEdgeCount}`
          : 'Workspace analysis completed.';
        updateWorkspaceAnalysisStatus(statusText, false);
        loadWorkspaceGraph();
        break;
      }
      case 'workspaceFileSummary':
        updateWorkspaceSummary(msg.summary || {});
        break;
      case 'dashboardVisibilityChanged':
        isDashboardVisible = Boolean(msg.isVisible);
        applySidebarMode(currentSidebarMode());
        break;
      case 'workspaceGraphLoaded':
        graphSnapshot = msg.snapshot;
        metricPolarity = msg.metricPolarity || {};
        metricAggregation = msg.metricAggregation || {};
        commonRootDepthCache = null;
        graphGrouping.clearGroupingCache();
        baselineCache = null;
        lastLoggedEncodingSummary = '';
        graphEncoding.clearEncodingCache();
        populateMetricFilterOptions();
        applyControlsFromGraphState();
        pruneSelection();
        updateGraphEmptyState();
        updateFiltersHint();
        renderGraph(false);
        break;
      case 'workspaceGraphLoadFailed':
        graphSnapshot = null;
        commonRootDepthCache = null;
        updateGraphStatus(msg.error || 'Failed to load graph snapshot.');
        updateGraphEmptyState(msg.error);
        updateFiltersHint();
        renderGraphCharts({ nodes: [], edges: [] });
        break;
      case 'graphViewStateLoaded': {
        graphState = {
          ...graphState,
          ...(msg.state || {})
        };
        graphStateLoaded = true;
        applyControlsFromGraphState();
        pruneSelection();
        updateFiltersHint();
        if (graphSnapshot) {
          renderGraph(false);
        }
        break;
      }
      case 'graphViewStateSynced': {
        // Only surfaces other than the origin receive this, so applying it never fights with
        // the control the user is currently editing.
        graphState = {
          ...graphState,
          ...(msg.state || {})
        };
        applyControlsFromGraphState();
        pruneSelection();
        updateFiltersHint();
        if (graphSnapshot) {
          renderGraph(false);
        }
        break;
      }
      case 'graphNodeOpenResult':
        if (!msg.ok) {
          updateGraphStatus(`Failed to open file: ${msg.error || 'unknown error'}`);
        }
        break;
    }
  });

  /* ╭────────── Inicialización ──────────╮ */
  setLanguageInfo('Loading...', 'fas fa-code', '#808080');
  updateWorkspaceAnalysisStatus('Workspace analysis idle.', false);
  updateWorkspaceSummary({ totalFiles: 0, totalTypes: 0, byType: [] });
  updateGraphStatus('Load a graph snapshot to start exploring.');
  updateGraphEmptyState();

  /* The template already rendered the correct mode; this keeps the client state in sync. */
  isDashboardVisible = isDashboardSurface || document.body.dataset.sidebarMode === 'filters';
  applySidebarMode(currentSidebarMode());

  send('loadGraphViewState');
  loadWorkspaceGraph();
  setTimeout(() => send('webviewReady'), 100);
})();