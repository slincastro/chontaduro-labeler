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
  let graphSnapshot = null;
  let workspacePythonFiles = 0;
  let graphStateLoaded = false;
  let graphState = {
    activeTab: 'metrics',
    relationTypes: ['IMPORTS', 'EXTENDS'],
    minMetricName: '',
    minMetricValue: 0,
    searchText: '',
    selectedNodeId: undefined,
    selectedEdgeId: undefined,
    zoom: 1,
    panX: 0,
    panY: 0
  };
  let isGraphDragging = false;
  let graphDragStartX = 0;
  let graphDragStartY = 0;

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
  function openCsvFile()                   { send('openCsvFile');                                  }
  function openRunDetailReport()           { send('openRunDetailReport');                          }
  function analyzeWorkspace()              { send('analyzeWorkspace');                             }
  function cancelWorkspaceAnalysis()       { send('cancelWorkspaceAnalysis');                      }
  function loadWorkspaceGraph()            { send('loadWorkspaceGraph');                           }

  function switchMainTab(tab) {
    const metricsTab = document.getElementById('metricsTab');
    const graphTab = document.getElementById('graphTab');
    const metricsBtn = document.getElementById('tabMetricsBtn');
    const graphBtn = document.getElementById('tabGraphBtn');
    if (!metricsTab || !graphTab || !metricsBtn || !graphBtn) {
      return;
    }

    const isMetrics = tab === 'metrics';
    metricsTab.classList.toggle('active', isMetrics);
    graphTab.classList.toggle('active', !isMetrics);
    metricsBtn.classList.toggle('active', isMetrics);
    graphBtn.classList.toggle('active', !isMetrics);

    graphState.activeTab = isMetrics ? 'metrics' : 'graph';
    persistGraphViewState();

    if (!isMetrics) {
      if (!graphSnapshot) {
        updateGraphStatus('Loading workspace graph...');
        loadWorkspaceGraph();
      } else {
        renderGraph();
      }
    }
  }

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

  function renderGraphCharts(filteredGraph) {
    const section = document.getElementById('graphChartsSection');
    const body = document.getElementById('graphChartsBody');
    const hint = document.getElementById('graphChartsHint');
    if (!section || !body || !hint) {
      return;
    }

    if (graphState.minMetricName) {
      section.style.display = 'none';
      body.innerHTML = '';
      hint.textContent = 'Bar charts are shown when all metrics are selected.';
      return;
    }

    section.style.display = 'block';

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

    body.innerHTML = metrics.map((metric) => {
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
    }).join('');

    hint.textContent = `${metrics.length} metric charts across ${filteredGraph.nodes.length} visible Python nodes.`;
  }

  function updateWorkspaceSummary(summary) {
    const summaryText = document.getElementById('workspaceSummaryText');
    const summaryTypes = document.getElementById('workspaceSummaryTypes');
    if (!summaryText || !summaryTypes) {
      return;
    }

    const totalFiles = Number(summary?.totalFiles || 0);
    const totalTypes = Number(summary?.totalTypes || 0);
    const typeList = Array.isArray(summary?.byType) ? summary.byType : [];
    const pyEntry = typeList.find((item) => String(item.type || '').toLowerCase() === 'py');
    const pyFiles = Number(pyEntry?.count || 0);
    workspacePythonFiles = pyFiles;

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
      viewport.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (event) => {
      if (!isGraphDragging) {
        return;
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
  }

  function applyControlsFromGraphState() {
    const relationTypes = graphState.relationTypes || ['IMPORTS', 'EXTENDS'];
    const importsCheck = document.getElementById('filterImports');
    const extendsCheck = document.getElementById('filterExtends');
    const metricName = document.getElementById('metricFilterName');
    const metricValue = document.getElementById('metricFilterValue');
    const searchInput = document.getElementById('graphSearchInput');

    if (importsCheck) importsCheck.checked = relationTypes.includes('IMPORTS');
    if (extendsCheck) extendsCheck.checked = relationTypes.includes('EXTENDS');
    if (metricName) metricName.value = graphState.minMetricName || '';
    if (metricValue) metricValue.value = String(graphState.minMetricValue || 0);
    if (searchInput) searchInput.value = graphState.searchText || '';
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

  function getFilteredGraph() {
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

    const finalNodes = Array.from(candidateNodes.values());

    return {
      nodes: finalNodes,
      edges: visibleEdges
    };
  }

  function computeNodePositions(nodes, width, height) {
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

  function showNodeDetails(node, filteredGraph) {
    const body = document.getElementById('graphDetailsBody');
    if (!body || !node) {
      return;
    }

    const edgesIn = filteredGraph.edges.filter((edge) => edge.target === node.id);
    const edgesOut = filteredGraph.edges.filter((edge) => edge.source === node.id);
    const topMetrics = Object.entries(node.metrics || {})
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 5)
      .map(([name, value]) => `<li>${escapeHtml(name)}: ${escapeHtml(value)}</li>`)
      .join('');

    body.innerHTML = `
      <div><strong>Node</strong></div>
      <div><strong>ID:</strong> ${escapeHtml(node.id)}</div>
      <div><strong>Path:</strong> ${escapeHtml(node.filePath || node.id)}</div>
      <div><strong>Degree:</strong> ${escapeHtml(node.inDegree + node.outDegree)} (in=${escapeHtml(node.inDegree)}, out=${escapeHtml(node.outDegree)})</div>
      <div><strong>Incoming:</strong> ${edgesIn.length} | <strong>Outgoing:</strong> ${edgesOut.length}</div>
      <div style="margin-top:6px;"><strong>Top metrics</strong></div>
      <ul>${topMetrics || '<li>No metrics</li>'}</ul>
      <button class="graph-btn" onclick="openSelectedGraphNodeFile()">Open File</button>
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
    const filteredGraph = getFilteredGraph();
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
        graphState.selectedEdgeId = edge.id;
        graphState.selectedNodeId = undefined;
        showEdgeDetails(edge);
        persistGraphViewState();
        renderGraph(false);
      });
      root.appendChild(line);
    }

    for (const node of filteredGraph.nodes) {
      const pos = positions.get(node.id);
      if (!pos) {
        continue;
      }

      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', String(pos.x));
      circle.setAttribute('cy', String(pos.y));
      const radius = Math.max(6, Math.min(20, 6 + ((node.inDegree + node.outDegree) * 0.8)));
      circle.setAttribute('r', String(radius));
      circle.setAttribute('class', `graph-node ${node.id.startsWith('external:') || node.id.startsWith('unresolved:') ? 'external' : ''} ${graphState.selectedNodeId === node.id ? 'selected' : ''}`);
      circle.addEventListener('click', (event) => {
        event.stopPropagation();
        graphState.selectedNodeId = node.id;
        graphState.selectedEdgeId = undefined;
        showNodeDetails(node, filteredGraph);
        persistGraphViewState();
        renderGraph(false);
      });
      root.appendChild(circle);

      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', String(pos.x + radius + 2));
      text.setAttribute('y', String(pos.y + 3));
      text.setAttribute('class', 'graph-label');
      text.textContent = node.label;
      root.appendChild(text);
    }

    svg.addEventListener('click', () => {
      graphState.selectedNodeId = undefined;
      graphState.selectedEdgeId = undefined;
      const details = document.getElementById('graphDetailsBody');
      if (details) {
        details.textContent = 'Select a node or edge.';
      }
      persistGraphViewState();
      renderGraph(false);
    }, { once: true });

    applyGraphTransform();

    const selectedNode = getSelectedNode(filteredGraph);
    if (selectedNode) {
      showNodeDetails(selectedNode, filteredGraph);
    }

    const totalPythonNodes = graphSnapshot?.nodes?.length || 0;
    const pythonFilesHint = workspacePythonFiles > 0 ? ` | Python files: ${workspacePythonFiles}` : '';
    updateGraphStatus(`Nodes: ${filteredGraph.nodes.length}/${totalPythonNodes} | Edges: ${filteredGraph.edges.length}${pythonFilesHint}`);
    renderGraphCharts(filteredGraph);
    if (shouldPersist) {
      persistGraphViewState();
    }
  }

  function applyGraphFilters() {
    updateGraphStateFromControls();
    persistGraphViewState();

    if (!graphSnapshot) {
      return;
    }
    renderGraph(false);
  }

  function resetGraphFilters() {
    graphState.relationTypes = ['IMPORTS', 'EXTENDS'];
    graphState.minMetricName = '';
    graphState.minMetricValue = 0;
    graphState.searchText = '';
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

    for (const node of filteredGraph.nodes) {
      const pos = positions.get(node.id);
      if (!pos) {
        continue;
      }

      const radius = Math.max(6, Math.min(20, 6 + ((node.inDegree + node.outDegree) * 0.8)));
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

  function persistGraphViewState() {
    if (!graphStateLoaded) {
      return;
    }
    send('saveGraphViewState', {
      state: {
        activeTab: graphState.activeTab,
        relationTypes: graphState.relationTypes,
        minMetricName: graphState.minMetricName,
        minMetricValue: graphState.minMetricValue,
        searchText: graphState.searchText,
        selectedNodeId: graphState.selectedNodeId,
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
  window.openCsvFile = openCsvFile;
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
  window.switchMainTab = switchMainTab;
  window.applyGraphFilters = applyGraphFilters;
  window.resetGraphFilters = resetGraphFilters;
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
        break;
      case 'workspaceAnalysisProgress':
        updateWorkspaceAnalysisStatus(`Analyzing ${msg.current}/${msg.total}: ${msg.filePath?.split('/').pop() || ''}`, true);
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
        if (document.getElementById('metricFilterName') || graphState.activeTab === 'graph') {
          loadWorkspaceGraph();
        }
        break;
      }
      case 'workspaceFileSummary':
        updateWorkspaceSummary(msg.summary || {});
        break;
      case 'workspaceGraphLoaded':
        graphSnapshot = msg.snapshot;
        populateMetricFilterOptions();
        applyControlsFromGraphState();
        renderGraph(false);
        break;
      case 'workspaceGraphLoadFailed':
        graphSnapshot = null;
        updateGraphStatus(msg.error || 'Failed to load graph snapshot.');
        renderGraphCharts({ nodes: [], edges: [] });
        break;
      case 'graphViewStateLoaded': {
        graphState = {
          ...graphState,
          ...(msg.state || {})
        };
        graphStateLoaded = true;
        applyControlsFromGraphState();
        switchMainTab(graphState.activeTab || 'metrics');
        break;
      }
      case 'graphViewStateSynced': {
        graphState = {
          ...graphState,
          ...(msg.state || {})
        };
        applyControlsFromGraphState();
        if (graphSnapshot && graphState.activeTab === 'graph') {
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
  send('loadGraphViewState');
  loadWorkspaceGraph();
  setTimeout(() => send('webviewReady'), 100);
})();