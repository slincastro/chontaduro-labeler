/*  ──────────────────────────────────────────────────────────────────────────
    Archivo: media/graph-layout.js

    Layout semantico del grafo (SPEC-006, View 2.0). Modulo puro: se carga como
    global en el Webview y se requiere como modulo desde la suite de tests.

    Fase 1: clasificacion de nodos en roles arquitectonicos. El posicionamiento
    llega en la fase siguiente.
    ────────────────────────────────────────────────────────────────────────── */

(function (root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.ChontaduroGraphLayout = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  /**
   * Los cuatro roles son los extremos de dos ejes independientes, no cuatro categorias
   * excluyentes (SPEC-006 §6.1): entrypoint↔persistence en X, messaging↔external en Y.
   * Un nodo puede ser ancla de mas de uno; su posicion sale del balance, no de un desempate.
   */
  const ROLES = ['entrypoint', 'persistence', 'messaging', 'external'];

  /**
   * Vocabulario por rol. Se compara palabra completa, nunca subcadena: `clientele` no es
   * `client`. Las formas plurales van enumeradas en lugar de derivadas, para que la tabla se
   * pueda auditar de un vistazo y no haya sorpresas del tipo `sns` -> `sn`.
   *
   * Ausencia deliberada: `service` y `services`. La capa de servicio es el medio del sistema,
   * no un borde; anclarla desplazaria hacia un lado justo lo que deberia quedar en el centro.
   */
  const ROLE_WORDS = {
    entrypoint: new Set([
      'api', 'apis',
      'endpoint', 'endpoints',
      'route', 'routes', 'router', 'routers',
      'controller', 'controllers',
      'handler', 'handlers',
      'view', 'views',
      'resource', 'resources'
    ]),
    persistence: new Set([
      'repository', 'repositories', 'repo', 'repos',
      'dao', 'daos',
      'cache', 'caches',
      'store', 'stores', 'storage',
      'db', 'database', 'databases',
      'persistence',
      'migration', 'migrations'
    ]),
    messaging: new Set([
      'messaging', 'message', 'messages',
      'queue', 'queues',
      'topic', 'topics',
      'event', 'events',
      'broker', 'brokers',
      'consumer', 'consumers',
      'producer', 'producers',
      'pubsub',
      'kafka', 'sqs', 'sns', 'rabbit', 'rabbitmq'
    ]),
    external: new Set([
      'external',
      'client', 'clients',
      'gateway', 'gateways',
      'provider', 'providers',
      'integration', 'integrations',
      'thirdparty', 'third_party', 'third-party',
      'bedrock',
      'sdk'
    ])
  };

  /* Prefijos que el snapshot usa para lo que no vive en el workspace. */
  const OUTSIDE_WORKSPACE_PREFIXES = ['external:', 'unresolved:'];

  function stripExtension(fileName) {
    const lastDot = fileName.lastIndexOf('.');
    return lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
  }

  function tokenize(segment) {
    return segment.split(/[_\-.]+/).filter(Boolean);
  }

  /**
   * Un segmento coincide con un rol si el segmento completo esta en el vocabulario, o si alguno
   * de sus tokens lo esta. Lo primero cubre entradas de varias palabras como `third_party`; lo
   * segundo cubre `user_repository` sin admitir `apiclient`.
   */
  function segmentMatchesRole(segment, role) {
    const words = ROLE_WORDS[role];
    if (words.has(segment)) {
      return true;
    }

    return tokenize(segment).some((token) => words.has(token));
  }

  function isOutsideWorkspace(nodeId) {
    const normalized = String(nodeId || '').toLowerCase();
    return OUTSIDE_WORKSPACE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
  }

  /**
   * Segmentos significativos de una ruta: los directorios tal cual, y el nombre de archivo sin
   * extension. El nombre pesa igual que el directorio (SPEC-006 FR-2).
   */
  function pathSegments(filePath) {
    const normalized = String(filePath || '').toLowerCase().replace(/\\/g, '/');
    const segments = normalized.split('/').filter(Boolean);
    if (segments.length === 0) {
      return [];
    }

    const directories = segments.slice(0, -1);
    const fileName = stripExtension(segments[segments.length - 1]);

    return fileName ? directories.concat(fileName) : directories;
  }

  /**
   * Roles de los que el nodo es ancla. Vacio significa `unclassified`, que es el caso normal
   * para la mayoria de los archivos de un repositorio real.
   *
   * El orden del resultado sigue ROLES, no el orden de deteccion, para que sea determinista.
   */
  function classifyNodeRoles(node) {
    const nodeId = node?.id;

    // Lo que esta fuera del workspace es, literalmente, externo.
    if (isOutsideWorkspace(nodeId)) {
      return ['external'];
    }

    const segments = pathSegments(node?.filePath || nodeId);
    if (segments.length === 0) {
      return [];
    }

    return ROLES.filter((role) => segments.some((segment) => segmentMatchesRole(segment, role)));
  }

  /**
   * Clasificacion de todo el conjunto visible, mas los conteos que necesitan el aviso de
   * FR-6 y las trazas de NFR-5.
   */
  function summarizeRoles(nodes) {
    const byNode = new Map();
    const anchorCounts = { entrypoint: 0, persistence: 0, messaging: 0, external: 0 };
    let unclassifiedCount = 0;

    for (const node of nodes || []) {
      const roles = classifyNodeRoles(node);
      byNode.set(node.id, roles);

      if (roles.length === 0) {
        unclassifiedCount += 1;
        continue;
      }

      for (const role of roles) {
        anchorCounts[role] += 1;
      }
    }

    const hasAnchors = ROLES.some((role) => anchorCounts[role] > 0);

    return { byNode, anchorCounts, unclassifiedCount, hasAnchors };
  }

  /* ╭────────── Afinidad y posicionamiento ──────────╮ */

  /** Cuanto se atenua la atraccion de un ancla por cada salto de distancia. */
  const DECAY = 0.5;

  /** Mas alla de esta distancia un ancla ya no aporta. Acota el costo del BFS. */
  const MAX_DISTANCE = 3;

  /**
   * Atraccion total que equivale a "evidencia completa" en un eje. Un nodo que es ancla de su
   * propio rol llega a 1 y se va al extremo; un vecino directo llega a 0.5 y se queda a medio
   * camino. Sin esto, un nodo a tres saltos de un unico repositorio caeria en el extremo
   * derecho igual que el repositorio mismo, con una octava parte de la evidencia.
   */
  const FULL_STRENGTH_PULL = 1;

  const VIEWPORT_MARGIN = 32;

  /** Las etiquetas se dibujan a la derecha del nodo, asi que ese lado necesita mas aire. */
  const LABEL_RESERVE = 64;

  function emptyPull() {
    return { entrypoint: 0, persistence: 0, messaging: 0, external: 0 };
  }

  /**
   * Adyacencia no dirigida. Deliberadamente propia y no importada de graph-filters: mantener los
   * dos modulos independientes evita acoplarlos por orden de carga en el Webview.
   */
  function buildAdjacency(edges) {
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
   * Reparte la atraccion de un ancla sobre su vecindad. Cada nodo alcanzado recibe
   * `DECAY ^ distancia` en cada rol del que el ancla es ancla.
   */
  function accumulatePullFromAnchor(adjacency, anchorId, roles, pulls) {
    const visited = new Set([anchorId]);
    let frontier = [anchorId];

    for (let distance = 0; distance <= MAX_DISTANCE && frontier.length > 0; distance++) {
      const weight = Math.pow(DECAY, distance);

      for (const nodeId of frontier) {
        const pull = pulls.get(nodeId);
        if (!pull) {
          continue;
        }
        for (const role of roles) {
          pull[role] += weight;
        }
      }

      if (distance === MAX_DISTANCE) {
        break;
      }

      const nextFrontier = [];
      for (const nodeId of frontier) {
        for (const neighbor of adjacency.get(nodeId) || []) {
          if (visited.has(neighbor)) {
            continue;
          }
          visited.add(neighbor);
          nextFrontier.push(neighbor);
        }
      }
      frontier = nextFrontier;
    }
  }

  /**
   * Atraccion por rol de cada nodo, sumada sobre todas las anclas alcanzables.
   *
   * Las anclas se recorren en orden de id: como se acumulan flotantes, un orden fijo es lo que
   * garantiza el mismo resultado bit a bit ante el mismo grafo (SPEC-006 NFR-2).
   */
  function computeRolePulls(nodes, edges) {
    const pulls = new Map();
    for (const node of nodes || []) {
      pulls.set(node.id, emptyPull());
    }

    const adjacency = buildAdjacency(edges);

    const anchors = (nodes || [])
      .map((node) => ({ id: node.id, roles: classifyNodeRoles(node) }))
      .filter((anchor) => anchor.roles.length > 0)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));

    for (const anchor of anchors) {
      accumulatePullFromAnchor(adjacency, anchor.id, anchor.roles, pulls);
    }

    return pulls;
  }

  /**
   * Posicion de un eje a partir de las dos atracciones opuestas.
   *
   * El balance decide la direccion; la evidencia total decide cuanto se despega del centro. Sin
   * evidencia el nodo se queda en 0.5: no se inventa un lado.
   */
  function axisPosition(pullTowardZero, pullTowardOne) {
    const total = pullTowardZero + pullTowardOne;
    if (total <= 0) {
      return 0.5;
    }

    const balance = (pullTowardOne - pullTowardZero) / total;
    const strength = Math.min(1, total / FULL_STRENGTH_PULL);

    return 0.5 + (0.5 * balance * strength);
  }

  /**
   * Coordenadas normalizadas 0..1 en los dos ejes semanticos:
   * X va de entrypoint (0) a persistence (1); Y va de messaging (0) a external (1).
   */
  function computeNormalizedPositions(nodes, edges) {
    const pulls = computeRolePulls(nodes, edges);
    const positions = new Map();

    for (const node of nodes || []) {
      const pull = pulls.get(node.id) || emptyPull();
      positions.set(node.id, {
        x: axisPosition(pull.entrypoint, pull.persistence),
        y: axisPosition(pull.messaging, pull.external)
      });
    }

    return positions;
  }

  function drawableBox(width, height) {
    const left = VIEWPORT_MARGIN;
    const right = Math.max(left + 1, width - VIEWPORT_MARGIN - LABEL_RESERVE);
    const top = VIEWPORT_MARGIN;
    const bottom = Math.max(top + 1, height - VIEWPORT_MARGIN);

    return { left, right, top, bottom };
  }

  function mapToViewport(normalized, width, height) {
    const box = drawableBox(width, height);

    return {
      x: box.left + (normalized.x * (box.right - box.left)),
      y: box.top + (normalized.y * (box.bottom - box.top))
    };
  }

  /* ╭────────── Resolucion de solapamientos ──────────╮ */

  const COLLISION_MIN_CELL = 22;
  const COLLISION_MAX_CELL = 56;

  /** Cuantas celdas de mas se dejan por nodo, para que haya adonde desplazarse. */
  const COLLISION_CELL_SLACK = 2;

  /** Tope duro del radio de busqueda, en celdas. */
  const COLLISION_MAX_RINGS = 12;

  /**
   * Un ancla no se desplaza mas alla de esta fraccion del lado corto del area dibujable
   * (SPEC-006 FR-4). Los nodos sin clasificar no tienen cuadrante propio, asi que pueden
   * recorrer mas: estan en el centro justamente porque no hay evidencia de su lugar.
   */
  const COLLISION_ANCHOR_REACH = 0.25;

  const spiralCache = new Map();

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /**
   * Desplazamientos de celda en espiral desde el objetivo: anillo por anillo, y dentro de cada
   * anillo en orden fijo. El orden es parte del contrato: es lo que hace reproducible que celda
   * termina ocupando cada nodo.
   */
  function spiralOffsets(maxRing) {
    const cached = spiralCache.get(maxRing);
    if (cached) {
      return cached;
    }

    const offsets = [];
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) {
            offsets.push({ dx, dy, ring });
          }
        }
      }
    }

    spiralCache.set(maxRing, offsets);
    return offsets;
  }

  function chooseCellSize(box, nodeCount) {
    const area = (box.right - box.left) * (box.bottom - box.top);
    const ideal = Math.sqrt(area / Math.max(1, nodeCount * COLLISION_CELL_SLACK));

    return clamp(ideal, COLLISION_MIN_CELL, COLLISION_MAX_CELL);
  }

  /**
   * Reparte los nodos en celdas de una rejilla, ocupando la ranura libre mas cercana al objetivo
   * semantico. Cuantizar a la rejilla es deliberado: convierte la nube en una retícula, que es
   * mas facil de leer que posiciones exactas que casi se pisan.
   *
   * Las anclas se colocan primero y con radio de busqueda corto, porque su posicion significa
   * algo. Los nodos sin clasificar se acomodan despues, en el espacio que quede.
   */
  function resolveOverlaps(rawPositions, rolesByNode, box, nodeCount) {
    const cell = chooseCellSize(box, nodeCount);
    const cols = Math.max(1, Math.floor((box.right - box.left) / cell));
    const rows = Math.max(1, Math.floor((box.bottom - box.top) / cell));

    const shortSide = Math.min(box.right - box.left, box.bottom - box.top);
    const anchorRings = clamp(Math.floor((shortSide * COLLISION_ANCHOR_REACH) / cell), 1, COLLISION_MAX_RINGS);
    const looseRings = clamp(Math.ceil(Math.sqrt(nodeCount)), 2, COLLISION_MAX_RINGS);

    const isAnchor = (nodeId) => (rolesByNode.get(nodeId) || []).length > 0;

    // Orden estable: anclas primero, y dentro de cada grupo por id.
    const ids = Array.from(rawPositions.keys()).sort((a, b) => {
      const anchorDelta = Number(isAnchor(b)) - Number(isAnchor(a));
      return anchorDelta !== 0 ? anchorDelta : String(a).localeCompare(String(b));
    });

    const occupied = new Set();
    const positions = new Map();
    let displacedBeyondGrid = 0;

    for (const nodeId of ids) {
      const target = rawPositions.get(nodeId);
      const targetCol = clamp(Math.floor((target.x - box.left) / cell), 0, cols - 1);
      const targetRow = clamp(Math.floor((target.y - box.top) / cell), 0, rows - 1);
      const maxRing = isAnchor(nodeId) ? anchorRings : looseRings;

      let placed = null;
      for (const offset of spiralOffsets(maxRing)) {
        const col = targetCol + offset.dx;
        const row = targetRow + offset.dy;
        if (col < 0 || col >= cols || row < 0 || row >= rows) {
          continue;
        }

        const slot = `${col},${row}`;
        if (occupied.has(slot)) {
          continue;
        }

        occupied.add(slot);
        placed = { col, row };
        break;
      }

      if (!placed) {
        // Sin ranura libre al alcance. Se conserva el objetivo semantico antes que mandar el
        // nodo a un lugar arbitrario: aceptamos el solape y lo contamos.
        displacedBeyondGrid += 1;
        positions.set(nodeId, target);
        continue;
      }

      positions.set(nodeId, {
        x: box.left + ((placed.col + 0.5) * cell),
        y: box.top + ((placed.row + 0.5) * cell)
      });
    }

    return { positions, cellSize: cell, cols, rows, overlapping: displacedBeyondGrid };
  }

  /**
   * Firma exacta de la entrada del layout. Se ordenan ids y aristas para que el mismo conjunto
   * produzca la misma clave sin importar en que orden llegue del filtrado.
   *
   * El tipo de relacion no entra: el layout trata las aristas como no dirigidas y sin tipo, asi
   * que dos tipos entre el mismo par dan el mismo dibujo.
   */
  function layoutSignature(graph, width, height) {
    const nodeIds = (graph?.nodes || []).map((node) => node.id).sort().join('|');
    const edgeIds = (graph?.edges || [])
      .map((edge) => `${edge.source}>${edge.target}`)
      .sort()
      .join('|');

    return `${Math.round(width)}x${Math.round(height)}#${nodeIds}#${edgeIds}`;
  }

  /* Cache de una sola entrada: computeNodePositions se invoca tres veces por interaccion con la
     misma entrada (renderGraph, centerGraphOnNode, fitGraphToScreen). */
  let layoutCache = null;

  /**
   * Layout semantico completo, en pixeles del viewport.
   *
   * Se calcula sobre el grafo a nivel de filtro, no sobre el subgrafo enfocado: si dependiera del
   * foco, abrir un nodo quitaria de la vista las anclas que sostienen las posiciones y todo se
   * reacomodaria. El que dibuja busca por id y omite lo que no este.
   */
  function computeSemanticLayout(graph, width, height) {
    const signature = layoutSignature(graph, width, height);
    if (layoutCache && layoutCache.signature === signature) {
      return layoutCache.result;
    }

    const nodes = graph?.nodes || [];
    const edges = graph?.edges || [];
    const summary = summarizeRoles(nodes);
    const normalized = computeNormalizedPositions(nodes, edges);

    const positions = new Map();
    for (const [nodeId, point] of normalized) {
      positions.set(nodeId, mapToViewport(point, width, height));
    }

    const result = {
      positions,
      normalized,
      anchorCounts: summary.anchorCounts,
      unclassifiedCount: summary.unclassifiedCount,
      hasAnchors: summary.hasAnchors
    };

    layoutCache = { signature, result };
    return result;
  }

  /* Cache del pipeline completo, tambien de una entrada. */
  let resolvedCache = null;

  /**
   * Pipeline completo: clasificar, propagar afinidad, mapear al viewport y resolver solapamientos.
   * Es lo que consume el dibujo; `computeSemanticLayout` queda expuesto para inspeccionar el paso
   * semantico sin la cuantizacion de la rejilla.
   */
  function computeGraphLayout(graph, width, height) {
    const signature = layoutSignature(graph, width, height);
    if (resolvedCache && resolvedCache.signature === signature) {
      return resolvedCache.result;
    }

    const semantic = computeSemanticLayout(graph, width, height);
    const nodes = graph?.nodes || [];
    const rolesByNode = summarizeRoles(nodes).byNode;
    const box = drawableBox(width, height);
    const resolved = resolveOverlaps(semantic.positions, rolesByNode, box, nodes.length);

    const result = {
      positions: resolved.positions,
      normalized: semantic.normalized,
      anchorCounts: semantic.anchorCounts,
      unclassifiedCount: semantic.unclassifiedCount,
      hasAnchors: semantic.hasAnchors,
      cellSize: resolved.cellSize,
      cols: resolved.cols,
      rows: resolved.rows,
      overlapping: resolved.overlapping
    };

    resolvedCache = { signature, result };
    return result;
  }

  /* ╭────────── Colocacion de etiquetas ──────────╮ */

  /** Debe seguir a `.graph-label` en media/styles.css. */
  const LABEL_FONT_SIZE = 10;

  /** Ancho medio de caracter como fraccion del tamano de fuente. Se estima por lo alto: pasarse
      esconde alguna etiqueta de mas, quedarse corto deja solapes, que es el defecto a evitar. */
  const LABEL_CHAR_RATIO = 0.6;

  /** Separacion entre el borde del nodo y el inicio de su etiqueta. */
  const LABEL_GAP = 2;

  /** Alto de la caja de una etiqueta. */
  const LABEL_LINE_HEIGHT = 12;

  /** Desplazamiento vertical maximo. Mas alla, la etiqueta deja de leerse como del nodo. */
  const LABEL_MAX_OFFSET = 18;

  const LABEL_OFFSET_STEP = 6;

  /** Alineacion vertical de la etiqueta respecto al centro del nodo. */
  const LABEL_BASELINE_SHIFT = 3;

  /**
   * Cuanto crece la etiqueta del nodo seleccionado. Debe seguir a `.graph-label.emphasized` en
   * media/styles.css: si el render la agranda y el calculo reserva la caja chica, la etiqueta
   * pisa a sus vecinas justo donde el usuario esta mirando.
   */
  const LABEL_EMPHASIS_SCALE = 1.3;

  /**
   * Medio ancho a asumir cuando el llamador no aporta uno. El valor real lo decide graph-encoding
   * a partir de `lineCount` y de la forma del nodo (SPEC-007 FR-1, SPEC-008 §6.5); aca solo se
   * necesita para saber donde termina la marca, que es donde arranca su etiqueta.
   */
  const FALLBACK_HALF_EXTENT = 6;

  function halfExtentOf(nodeId, halfExtentByNode) {
    const halfExtent = halfExtentByNode?.get?.(nodeId);
    return Number.isFinite(halfExtent) ? halfExtent : FALLBACK_HALF_EXTENT;
  }

  function estimateLabelWidth(text) {
    const length = String(text ?? '').length;
    return Math.max(1, length) * LABEL_FONT_SIZE * LABEL_CHAR_RATIO;
  }

  /** Desplazamientos a probar: primero el natural, luego alternando arriba y abajo. */
  function labelOffsets() {
    const offsets = [0];
    for (let step = LABEL_OFFSET_STEP; step <= LABEL_MAX_OFFSET; step += LABEL_OFFSET_STEP) {
      offsets.push(-step, step);
    }
    return offsets;
  }

  function boxesOverlap(a, b) {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  }

  /**
   * Coloca las etiquetas sin que se solapen, moviendolas solo en el eje Y.
   *
   * La rejilla de FR-4 separa los centros de los nodos, pero una etiqueta se extiende a la derecha
   * tanto como su texto, asi que dos nodos en celdas contiguas pueden pisarse los nombres. Aca se
   * corrige eso: se busca un desplazamiento vertical libre y, si no hay ninguno al alcance, la
   * etiqueta se oculta. Ocultar es preferible a superponer: el nodo sigue siendo seleccionable y
   * el panel de detalle da su identidad completa.
   *
   * Prioridad de colocacion, de mayor a menor: el nodo enfatizado —el seleccionado—, despues los
   * de banda mas critica, despues los de mayor grado. Quien se coloca primero se queda con su
   * posicion natural y nunca es el que se oculta.
   *
   * La banda entra en la prioridad por coherencia con el apilado: no tendria sentido traer al
   * frente un nodo critico y a la vez descartar su nombre en favor del de uno sano.
   *
   * @param options `{ emphasizedNodeId, bandByNode }`
   */
  function resolveLabelPlacements(nodes, positions, halfExtentByNode, options) {
    const emphasizedNodeId = options?.emphasizedNodeId;
    const bandByNode = options?.bandByNode;

    const placements = new Map();
    const placedBoxes = [];

    const emphasisRank = (node) => (node?.id === emphasizedNodeId ? 1 : 0);
    const bandRank = (node) => bandByNode?.get?.(node?.id) ?? -1;
    const degreeRank = (node) => (node?.inDegree || 0) + (node?.outDegree || 0);

    const ordered = (nodes || []).slice().sort((a, b) => {
      const emphasisDelta = emphasisRank(b) - emphasisRank(a);
      if (emphasisDelta !== 0) {
        return emphasisDelta;
      }

      const bandDelta = bandRank(b) - bandRank(a);
      if (bandDelta !== 0) {
        return bandDelta;
      }

      const degreeDelta = degreeRank(b) - degreeRank(a);
      return degreeDelta !== 0 ? degreeDelta : String(a?.id).localeCompare(String(b?.id));
    });

    for (const node of ordered) {
      const point = positions.get(node.id);
      if (!point) {
        continue;
      }

      const emphasized = node.id === emphasizedNodeId;
      const scale = emphasized ? LABEL_EMPHASIS_SCALE : 1;
      const lineHeight = LABEL_LINE_HEIGHT * scale;

      const left = point.x + halfExtentOf(node.id, halfExtentByNode) + LABEL_GAP;
      const right = left + (estimateLabelWidth(node.label || node.id) * scale);
      const baseY = point.y + LABEL_BASELINE_SHIFT;

      let chosenY = null;
      for (const offset of labelOffsets()) {
        const y = baseY + offset;
        const box = {
          left,
          right,
          top: y - (lineHeight / 2),
          bottom: y + (lineHeight / 2)
        };

        if (placedBoxes.some((other) => boxesOverlap(box, other))) {
          continue;
        }

        placedBoxes.push(box);
        chosenY = y;
        break;
      }

      placements.set(node.id, chosenY === null
        ? { y: baseY, visible: false, emphasized }
        : { y: chosenY, visible: true, emphasized });
    }

    return placements;
  }

  const LAYOUT_MODES = ['circular', 'semantic'];
  const DEFAULT_LAYOUT_MODE = 'circular';

  /**
   * Un modo desconocido en el estado almacenado cae al circular (SPEC-006 FR-7): el layout
   * experimental nunca se activa por accidente.
   */
  function normalizeLayoutMode(value) {
    return LAYOUT_MODES.includes(value) ? value : DEFAULT_LAYOUT_MODE;
  }

  function clearLayoutCache() {
    layoutCache = null;
    resolvedCache = null;
  }

  return {
    classifyNodeRoles,
    summarizeRoles,
    computeRolePulls,
    computeNormalizedPositions,
    computeSemanticLayout,
    computeGraphLayout,
    resolveOverlaps,
    resolveLabelPlacements,
    estimateLabelWidth,
    drawableBox,
    normalizeLayoutMode,
    clearLayoutCache,
    ROLES,
    ROLE_WORDS,
    LAYOUT_MODES,
    DEFAULT_LAYOUT_MODE,
    DECAY,
    MAX_DISTANCE,
    FULL_STRENGTH_PULL,
    VIEWPORT_MARGIN,
    LABEL_RESERVE,
    COLLISION_ANCHOR_REACH,
    LABEL_LINE_HEIGHT,
    LABEL_MAX_OFFSET,
    LABEL_EMPHASIS_SCALE
  };
});
