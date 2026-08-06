/*  ──────────────────────────────────────────────────────────────────────────
    Archivo: media/graph-grouping.js

    Agrupamiento del grafo por jerarquia de directorios (SPEC-008). Modulo puro:
    se carga como global en el Webview y se requiere como modulo desde la suite
    de tests.

    Fase 1: clave de grupo, agregacion de nodos y aristas, normalizacion del
    nivel. La integracion en el pipeline de dibujo llega despues.
    ────────────────────────────────────────────────────────────────────────── */

(function (root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.ChontaduroGraphGrouping = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const NO_GROUPING = 0;

  /** Tope duro del nivel. Cubre arboles razonables sin volver inutil el control. */
  const MAX_GROUPING_LEVEL = 6;

  /**
   * Ids reservados para los dos grupos que no salen de un prefijo de ruta.
   * Llevan un caracter que un prefijo de directorio nunca produce, para que una carpeta
   * llamada `external` no colisione con el grupo de lo que esta fuera del workspace.
   */
  const ROOT_GROUP_ID = '.';
  const EXTERNAL_GROUP_ID = 'external:';

  const ROOT_GROUP_LABEL = '(root)';
  const EXTERNAL_GROUP_LABEL = '(external)';

  const OUTSIDE_WORKSPACE_PREFIXES = ['external:', 'unresolved:'];

  function isOutsideWorkspace(nodeId) {
    const normalized = String(nodeId || '').toLowerCase();
    return OUTSIDE_WORKSPACE_PREFIXES.some((prefix) => normalized.startsWith(prefix));
  }

  /**
   * Segmentos de directorio de un nodo, sin el nombre de archivo.
   * No se pasa a minusculas: el id de un grupo es identidad y se muestra al usuario.
   */
  function directorySegments(node) {
    const path = String(node?.filePath || node?.id || '').replace(/\\/g, '/');
    const segments = path.split('/').filter(Boolean);
    return segments.slice(0, -1);
  }

  /**
   * Segmentos iniciales que todos los archivos comparten y que por lo tanto no separan nada.
   *
   * Un repo cuyo codigo vive entero bajo `backend/app/` haria que el nivel 1 fuera `backend` —un
   * unico grupo con todo adentro— y el 2 `backend/app`, otra vez uno solo. Los primeros niveles se
   * gastarian en carpetas que no son una decision de diseno del proyecto sino el lugar donde
   * quedo montado. Recortando ese prefijo, el nivel 1 cae directo sobre los modulos:
   * `backend/app/api`, `backend/app/routers`, `backend/app/services` (SPEC-008 §6.1.1).
   *
   * La definicion es la conservadora: se descuenta un nivel solo mientras **produzca un unico
   * grupo**. Por construccion entonces el nivel 1 siempre separa, y ningun archivo puede quedar
   * mas arriba del recorte. Un archivo suelto en la raiz del workspace lo desactiva por completo,
   * que es correcto: ahi la raiz si distingue.
   */
  function commonRootDepth(nodes) {
    const segmentsByNode = [];
    let deepest = 0;

    for (const node of nodes || []) {
      if (isOutsideWorkspace(node?.id)) {
        continue;
      }

      const segments = directorySegments(node);
      segmentsByNode.push(segments);
      deepest = Math.max(deepest, segments.length);
    }

    if (segmentsByNode.length === 0) {
      return 0;
    }

    let depth = 0;
    while (depth < deepest) {
      const candidate = segmentsByNode[0].slice(0, depth + 1).join('/');
      const shared = segmentsByNode.every(
        (segments) => segments.slice(0, depth + 1).join('/') === candidate);

      if (!shared) {
        break;
      }
      depth += 1;
    }

    return depth;
  }

  function normalizeRootDepth(value) {
    const numeric = Math.trunc(Number(value));
    return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
  }

  /**
   * Nivel valido. Fuera de rango o no numerico cae a 0, o sea sin agrupar: el nivel es una
   * decision del usuario y nunca debe activarse por un estado corrupto.
   */
  function normalizeGroupingLevel(value) {
    const isNumericInput = typeof value === 'number'
      || (typeof value === 'string' && value.trim() !== '');
    if (!isNumericInput) {
      return NO_GROUPING;
    }

    const numeric = Math.trunc(Number(value));
    if (!Number.isFinite(numeric) || numeric < NO_GROUPING || numeric > MAX_GROUPING_LEVEL) {
      return NO_GROUPING;
    }

    return numeric;
  }

  /**
   * Nivel mas profundo que produce grupos distintos en este conjunto. Por encima de el, subir el
   * slider no cambia nada.
   *
   * Los niveles se cuentan despues del recorte de raiz comun, asi que un workspace de una sola
   * carpeta devuelve 0 y el control se oculta: no hay nada por lo que agrupar.
   */
  function maxUsefulGroupingLevel(nodes, rootDepth) {
    const trimmed = normalizeRootDepth(rootDepth);
    let deepest = 0;

    for (const node of nodes || []) {
      if (isOutsideWorkspace(node?.id)) {
        continue;
      }
      deepest = Math.max(deepest, directorySegments(node).length);
    }

    return Math.max(0, Math.min(deepest - trimmed, MAX_GROUPING_LEVEL));
  }

  /**
   * Grupo al que pertenece un nodo.
   *
   * El nivel se cuenta **desde la raiz comun**, no desde el archivo: nivel 2 de
   * `app/services/orders/handler.py` es `app/services`. Contarlo desde el archivo agruparia
   * archivos de distinta profundidad en niveles conceptuales distintos (SPEC-008 §6.1).
   *
   * `rootDepth` es el prefijo compartido por todo el proyecto, que no se cuenta como nivel porque
   * no separa nada (§6.1.1). El id del grupo si lo conserva: es una ruta real y los patrones de
   * rol de SPEC-006 se evaluan sobre ella.
   *
   * Un nivel mayor a la profundidad del archivo se comporta como su directorio completo, asi que
   * pasarse de nivel nunca rompe: simplemente deja de cambiar nada.
   */
  function groupKeyFor(node, level, rootDepth) {
    if (level <= NO_GROUPING) {
      return node?.id;
    }

    if (isOutsideWorkspace(node?.id)) {
      return EXTERNAL_GROUP_ID;
    }

    const directories = directorySegments(node);
    if (directories.length === 0) {
      return ROOT_GROUP_ID;
    }

    return directories.slice(0, normalizeRootDepth(rootDepth) + level).join('/');
  }

  function groupLabelFor(groupId) {
    if (groupId === ROOT_GROUP_ID) {
      return ROOT_GROUP_LABEL;
    }
    if (groupId === EXTERNAL_GROUP_ID) {
      return EXTERNAL_GROUP_LABEL;
    }

    const segments = String(groupId).split('/');
    return segments[segments.length - 1] || groupId;
  }

  /**
   * Ruta del grupo relativa a la raiz comun. Es el rotulo de desempate: sirve para distinguir dos
   * carpetas homonimas sin arrastrar el prefijo que comparte todo el proyecto.
   */
  function groupPathFrom(groupId, rootDepth) {
    if (groupId === ROOT_GROUP_ID || groupId === EXTERNAL_GROUP_ID) {
      return groupLabelFor(groupId);
    }

    const relative = String(groupId).split('/').slice(normalizeRootDepth(rootDepth)).join('/');
    return relative || String(groupId);
  }

  /**
   * Combina una serie de valores segun la naturaleza de la metrica (SPEC-008 §6.3).
   * Una metrica sin naturaleza declarada se omite: mejor que falte a mostrar un numero que no
   * sabemos interpretar.
   */
  function combine(values, aggregation) {
    if (values.length === 0) {
      return undefined;
    }

    switch (aggregation) {
      case 'sum':
        return values.reduce((total, value) => total + value, 0);
      case 'average':
        return values.reduce((total, value) => total + value, 0) / values.length;
      case 'max':
        return Math.max(...values);
      default:
        return undefined;
    }
  }

  function aggregateMetrics(members, aggregations) {
    const series = new Map();

    for (const member of members) {
      for (const [metricName, rawValue] of Object.entries(member?.metrics || {})) {
        const value = Number(rawValue);
        if (!Number.isFinite(value)) {
          continue;
        }

        let values = series.get(metricName);
        if (!values) {
          values = [];
          series.set(metricName, values);
        }
        values.push(value);
      }
    }

    const metrics = {};
    const metricsPerFile = {};

    for (const [metricName, values] of series) {
      const aggregation = aggregations?.[metricName];
      const combined = combine(values, aggregation);
      if (combined === undefined) {
        continue;
      }

      metrics[metricName] = combined;

      // Las extensivas se normalizan por archivo para el score: sin esto, el color de un grupo
      // diria "esta carpeta es grande" en lugar de "sus archivos estan sanos" (SPEC-008 §6.4).
      metricsPerFile[metricName] = aggregation === 'sum' ? combined / members.length : combined;
    }

    return { metrics, metricsPerFile };
  }

  /**
   * Colapsa los nodos por nivel. El rotulo es el ultimo segmento, salvo que dos grupos visibles
   * lo compartan: ahi los dos pasan a mostrar la ruta completa para no ser ambiguos.
   */
  function aggregateNodes(nodes, level, aggregations, rootDepth) {
    const membersByGroup = new Map();

    for (const node of nodes || []) {
      const groupId = groupKeyFor(node, level, rootDepth);
      let members = membersByGroup.get(groupId);
      if (!members) {
        members = [];
        membersByGroup.set(groupId, members);
      }
      members.push(node);
    }

    const labelCounts = new Map();
    for (const groupId of membersByGroup.keys()) {
      const label = groupLabelFor(groupId);
      labelCounts.set(label, (labelCounts.get(label) || 0) + 1);
    }

    const groups = [];
    for (const [groupId, members] of membersByGroup) {
      members.sort((a, b) => String(a.id).localeCompare(String(b.id)));

      const shortLabel = groupLabelFor(groupId);
      const label = labelCounts.get(shortLabel) > 1 ? groupPathFrom(groupId, rootDepth) : shortLabel;
      const { metrics, metricsPerFile } = aggregateMetrics(members, aggregations);

      groups.push({
        id: groupId,
        label,
        filePath: groupId,
        isGroup: true,
        fileCount: members.length,
        memberIds: members.map((member) => member.id),
        metrics,
        metricsPerFile,
        internalEdges: 0,
        inDegree: 0,
        outDegree: 0,
        isIsolated: true
      });
    }

    return groups.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }

  /**
   * Colapsa las aristas. Las que quedan dentro de un mismo grupo no se dibujan: se cuentan como
   * acoplamiento interno de ese grupo, que es informacion util sobre si la carpeta esta bien
   * delimitada.
   *
   * Propiedad de conservacion, util como red de seguridad: la suma de pesos entre grupos, mas las
   * internas, mas las descartadas, iguala el total de aristas de entrada.
   */
  function aggregateEdges(edges, groupOf) {
    const mergedEdges = new Map();
    const internalByGroup = new Map();
    let droppedEdges = 0;

    for (const edge of edges || []) {
      const source = groupOf(edge?.source);
      const target = groupOf(edge?.target);

      if (source === undefined || target === undefined) {
        droppedEdges += 1;
        continue;
      }

      if (source === target) {
        internalByGroup.set(source, (internalByGroup.get(source) || 0) + 1);
        continue;
      }

      const relationType = edge.relationType;
      const key = `${source}|${target}|${relationType}`;
      const existing = mergedEdges.get(key);

      if (existing) {
        existing.weight += 1;
        continue;
      }

      mergedEdges.set(key, {
        id: key,
        source,
        target,
        relationType,
        weight: 1
      });
    }

    const aggregated = Array.from(mergedEdges.values())
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));

    return { edges: aggregated, internalByGroup, droppedEdges };
  }

  /* Cache de una entrada, como el resto de los modulos. */
  let groupingCache = null;

  function groupingSignature(graph, level, aggregations, rootDepth) {
    const nodeIds = (graph?.nodes || []).map((node) => node.id).sort().join('|');
    const edgeIds = (graph?.edges || [])
      .map((edge) => `${edge.source}>${edge.target}:${edge.relationType}`)
      .sort()
      .join('|');
    const aggregationIds = Object.keys(aggregations || {}).sort().join(',');

    return `${level}@${rootDepth}#${aggregationIds}#${nodeIds}#${edgeIds}`;
  }

  /**
   * Grafo agrupado. En nivel 0 devuelve el grafo tal cual, sin copiarlo ni tocarlo: el
   * comportamiento sin agrupar tiene que ser identico al de siempre.
   */
  function groupGraph(graph, level, aggregations, rootDepth) {
    const normalizedLevel = normalizeGroupingLevel(level);
    const normalizedRootDepth = normalizeRootDepth(rootDepth);

    if (normalizedLevel === NO_GROUPING) {
      return {
        nodes: graph?.nodes || [],
        edges: graph?.edges || [],
        level: NO_GROUPING,
        rootDepth: normalizedRootDepth,
        grouped: false,
        groupOfNode: new Map(),
        internalEdges: 0,
        droppedEdges: 0
      };
    }

    const signature = groupingSignature(graph, normalizedLevel, aggregations, normalizedRootDepth);
    if (groupingCache && groupingCache.signature === signature) {
      return groupingCache.result;
    }

    const sourceNodes = graph?.nodes || [];
    const groups = aggregateNodes(sourceNodes, normalizedLevel, aggregations, normalizedRootDepth);

    const groupOfNode = new Map();
    for (const group of groups) {
      for (const memberId of group.memberIds) {
        groupOfNode.set(memberId, group.id);
      }
    }

    const { edges, internalByGroup, droppedEdges } = aggregateEdges(
      graph?.edges,
      (nodeId) => groupOfNode.get(nodeId)
    );

    const inDegrees = new Map();
    const outDegrees = new Map();
    for (const edge of edges) {
      outDegrees.set(edge.source, (outDegrees.get(edge.source) || 0) + 1);
      inDegrees.set(edge.target, (inDegrees.get(edge.target) || 0) + 1);
    }

    let internalEdges = 0;
    for (const group of groups) {
      group.internalEdges = internalByGroup.get(group.id) || 0;
      group.inDegree = inDegrees.get(group.id) || 0;
      group.outDegree = outDegrees.get(group.id) || 0;
      group.isIsolated = (group.inDegree + group.outDegree) === 0;
      internalEdges += group.internalEdges;
    }

    const result = {
      nodes: groups,
      edges,
      level: normalizedLevel,
      rootDepth: normalizedRootDepth,
      grouped: true,
      groupOfNode,
      internalEdges,
      droppedEdges
    };

    groupingCache = { signature, result };
    return result;
  }

  /**
   * Archivo que representa a una seleccion. Si lo seleccionado era un grupo, su primer miembro
   * sirve de ancla para reencontrar el grupo equivalente en otro nivel.
   */
  function anchorFileFor(selectedId, grouped) {
    if (!selectedId) {
      return undefined;
    }

    if (!grouped?.grouped) {
      return selectedId;
    }

    const group = grouped.nodes.find((node) => node.id === selectedId);
    return group?.memberIds?.[0] ?? selectedId;
  }

  /**
   * Traslada la seleccion de un nivel a otro (SPEC-008 FR-9).
   *
   * Al subir de nivel, un archivo seleccionado pasa a serlo su grupo: perder la seleccion cada
   * vez que se mueve el slider haria imposible explorar. Al volver a nivel 0 la seleccion se
   * descarta, porque elegir un miembro cualquiera del grupo seria arbitrario.
   */
  function remapSelection(selectedId, previousGrouped, nextGrouped) {
    if (!selectedId) {
      return undefined;
    }

    if (!nextGrouped?.grouped) {
      return previousGrouped?.grouped ? undefined : selectedId;
    }

    const anchor = anchorFileFor(selectedId, previousGrouped);
    return nextGrouped.groupOfNode.get(anchor);
  }

  function clearGroupingCache() {
    groupingCache = null;
  }

  return {
    groupGraph,
    groupKeyFor,
    groupLabelFor,
    groupPathFrom,
    aggregateNodes,
    aggregateEdges,
    commonRootDepth,
    normalizeGroupingLevel,
    normalizeRootDepth,
    maxUsefulGroupingLevel,
    remapSelection,
    anchorFileFor,
    directorySegments,
    clearGroupingCache,
    NO_GROUPING,
    MAX_GROUPING_LEVEL,
    ROOT_GROUP_ID,
    EXTERNAL_GROUP_ID,
    ROOT_GROUP_LABEL,
    EXTERNAL_GROUP_LABEL
  };
});
