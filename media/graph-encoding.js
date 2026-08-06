/*  ──────────────────────────────────────────────────────────────────────────
    Archivo: media/graph-encoding.js

    Codificacion visual de los nodos del grafo (SPEC-007). Modulo puro: se carga
    como global en el Webview y se requiere como modulo desde la suite de tests.

    Separado de graph-layout.js a proposito: ese modulo responde "donde va el
    nodo" y este "como se ve".

    Fase 1: tamano por lineCount. El color llega en las fases siguientes.
    ────────────────────────────────────────────────────────────────────────── */

(function (root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.ChontaduroGraphEncoding = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MIN_RADIUS = 6;
  const MAX_RADIUS = 20;

  /**
   * Percentil del conjunto visible a partir del cual el tamano satura.
   *
   * Usar el maximo dejaria que un unico archivo de 5000 lineas fijara la escala y comprimiera a
   * todos los demas contra el radio minimo.
   *
   * p75 y no p90 por una restriccion dura: con el radio entre 6 y 20 y el area proporcional al
   * valor, el rango de valores que se puede representar fielmente es (20/6)^2 ~ 11x. Todo lo que
   * exceda eso tiene que saturar o recortarse; no es una decision de gusto. Y en muestras chicas
   * p90 se interpola hacia el outlier —con ocho archivos cuyo maximo es 3200, p90 da 1296— con lo
   * que la ventana representable se va a la cola y el grueso de los archivos queda contra el
   * minimo. p75 mantiene esa ventana donde estan la mayoria de los archivos, al precio de que el
   * cuarto superior sature.
   */
  const SIZE_SATURATION_PERCENTILE = 0.75;

  /** Metrica que alimenta el canal de tamano. */
  const SIZE_METRIC = 'lineCount';

  /**
   * Metricas excluidas del score de anomalia por tener ya su propio canal visual (SPEC-007 FR-2).
   * Es una constante y no una condicion suelta: si otra metrica recibe un canal, se agrega aca.
   */
  const METRICS_WITH_OWN_CHANNEL = new Set([SIZE_METRIC]);

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /** Percentil por interpolacion lineal sobre valores ya ordenados. */
  function percentile(sortedValues, fraction) {
    if (sortedValues.length === 0) {
      return 0;
    }
    if (sortedValues.length === 1) {
      return sortedValues[0];
    }

    const position = clamp(fraction, 0, 1) * (sortedValues.length - 1);
    const lowerIndex = Math.floor(position);
    const upperIndex = Math.ceil(position);
    const weight = position - lowerIndex;

    return sortedValues[lowerIndex] + ((sortedValues[upperIndex] - sortedValues[lowerIndex]) * weight);
  }

  function readSizeMetric(node) {
    const value = Number(node?.metrics?.[SIZE_METRIC]);
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  /**
   * Rango de `lineCount` del conjunto visible.
   *
   * Se calcula sobre el conjunto a nivel de filtro y no sobre el subgrafo enfocado, para que
   * enfocar un nodo no cambie el tamano de los que siguen a la vista (SPEC-007 FR-1).
   * Los nodos sin la metrica —los externos y los no resueltos— no participan.
   */
  function computeSizeDomain(nodes) {
    const values = [];
    for (const node of nodes || []) {
      const value = readSizeMetric(node);
      if (value !== null) {
        values.push(value);
      }
    }

    if (values.length === 0) {
      return { saturation: 0, min: 0, max: 0, sampleSize: 0 };
    }

    values.sort((a, b) => a - b);

    return {
      saturation: percentile(values, SIZE_SATURATION_PERCENTILE),
      min: values[0],
      max: values[values.length - 1],
      sampleSize: values.length
    };
  }

  /**
   * Radio de un nodo a partir de su `lineCount`.
   *
   * El **area** es proporcional al valor, asi que el radio va con su raiz: mapear el valor
   * directamente al radio haria que un archivo con cuatro veces mas lineas se viera dieciseis
   * veces mas grande, porque la percepcion sigue al area.
   */
  function radiusForLineCount(lineCount, domain) {
    const value = Number(lineCount);

    // Sin dato usable o sin escala: el minimo. Es el caso de los nodos externos.
    if (!Number.isFinite(value) || value <= 0 || !domain || !(domain.saturation > 0)) {
      return MIN_RADIUS;
    }

    // Sin dispersion no hay informacion de tamano que mostrar: todos al medio del rango, antes
    // que todos al maximo, que solo agregaria peso visual sin decir nada.
    if (domain.min === domain.max) {
      return (MIN_RADIUS + MAX_RADIUS) / 2;
    }

    const ratio = Math.min(1, value / domain.saturation);

    return clamp(MAX_RADIUS * Math.sqrt(ratio), MIN_RADIUS, MAX_RADIUS);
  }

  /* Cache de una entrada: el render consulta el tamano varias veces por interaccion. */
  let sizingCache = null;

  function sizingSignature(nodes) {
    return (nodes || [])
      .map((node) => `${node.id}:${readSizeMetric(node) ?? '-'}`)
      .sort()
      .join('|');
  }

  /**
   * Radio de cada nodo del conjunto visible, mas el dominio con el que se calculo.
   */
  function computeNodeSizing(nodes) {
    const signature = sizingSignature(nodes);
    if (sizingCache && sizingCache.signature === signature) {
      return sizingCache.result;
    }

    const domain = computeSizeDomain(nodes);
    const radiusByNode = new Map();

    for (const node of nodes || []) {
      radiusByNode.set(node.id, radiusForLineCount(node?.metrics?.[SIZE_METRIC], domain));
    }

    const result = { radiusByNode, domain };
    sizingCache = { signature, result };

    return result;
  }

  /* ╭────────── Score de anomalia y bandas ──────────╮ */

  /**
   * Umbrales de banda sobre el score. Constantes y no percentiles del conjunto: un archivo no
   * debe cambiar de color porque haya entrado otro peor al grafo (SPEC-007 NFR-3).
   */
  const BAND_THRESHOLDS = [0.5, 1.0, 2.0];

  const BAND_NAMES = ['Within the norm', 'Drifting', 'Off the norm', 'Far off the norm'];

  /**
   * Score de anomalia de un nodo: promedio de sus desviaciones en la direccion mala.
   *
   * Sobre el denominador: se divide por **todas** las metricas consideradas, no solo por las
   * malas. Asi un archivo con una metrica mala entre catorce puntua menos que uno con cinco,
   * que es lo que pide "mas rojas mientras mas metricas tengan lejos del average".
   *
   * `deviations` viene de `computeNodeDeviations` (SPEC-005). `valenceOf` se recibe en lugar de
   * reimplementarse para que la regla de polaridad tenga una sola fuente de verdad.
   *
   * @returns el score, o `undefined` si no hay ninguna metrica con referencia usable.
   */
  function computeAnomalyScore(deviations, valenceOf) {
    const considered = (deviations || []).filter((deviation) =>
      deviation?.colorable && !METRICS_WITH_OWN_CHANNEL.has(deviation.metricName));

    if (considered.length === 0) {
      return undefined;
    }

    const badTotal = considered.reduce((total, deviation) =>
      total + (valenceOf(deviation) === 'concerning' ? Math.abs(deviation.z) : 0), 0);

    return badTotal / considered.length;
  }

  function bandForScore(score) {
    if (!Number.isFinite(score)) {
      return undefined;
    }

    for (let band = 0; band < BAND_THRESHOLDS.length; band++) {
      if (score < BAND_THRESHOLDS[band]) {
        return band;
      }
    }

    return BAND_THRESHOLDS.length;
  }

  function bandName(band) {
    return BAND_NAMES[band] ?? 'No baseline';
  }

  /**
   * Score y banda de cada nodo visible, mas los conteos para la traza de NFR-5.
   *
   * `deviationsFor` es una funcion que devuelve las desviaciones de un nodo. Se recibe en vez de
   * calcularse aca para no acoplar este modulo con graph-filters por orden de carga.
   */
  function computeNodeAnomalies(nodes, deviationsFor, valenceOf) {
    const scoreByNode = new Map();
    const bandByNode = new Map();
    const bandCounts = { 0: 0, 1: 0, 2: 0, 3: 0 };
    let unscoredCount = 0;

    for (const node of nodes || []) {
      const score = computeAnomalyScore(deviationsFor(node), valenceOf);
      const band = bandForScore(score);

      scoreByNode.set(node.id, score);

      if (band === undefined) {
        unscoredCount += 1;
        continue;
      }

      bandByNode.set(node.id, band);
      bandCounts[band] += 1;
    }

    return { scoreByNode, bandByNode, bandCounts, unscoredCount };
  }

  /* ╭────────── Forma ──────────╮ */

  /**
   * Lado del cuadrado que tiene la misma area que un circulo de radio `r`.
   *
   * Sin esto, usar `2r` como lado daria area `4r²` frente a `πr² ≈ 3.14r²` del circulo: los
   * grupos se verian un 27% mas grandes de lo que su valor indica, y el tamano dejaria de ser
   * comparable entre formas (SPEC-008 §6.5).
   */
  const SQUARE_SIDE_FACTOR = Math.sqrt(Math.PI);

  function squareSideFor(radius) {
    return radius * SQUARE_SIDE_FACTOR;
  }

  /**
   * Cuanto se extiende la marca a cada lado de su centro. Para un circulo es el radio; para un
   * cuadrado, medio lado. Lo consumen la colocacion de etiquetas y el encuadre, que necesitan
   * saber donde termina la marca, no de que forma es.
   */
  function halfExtentFor(radius, isGroup) {
    return isGroup ? squareSideFor(radius) / 2 : radius;
  }

  /** Orden de apilado de un nodo. Los que no tienen score van al fondo: no dicen nada. */
  const UNSCORED_STACK_ORDER = -1;

  /**
   * Orden de dibujo. En SVG el orden de documento es el orden de apilado, asi que esta lista se
   * recorre de atras hacia adelante: primero lo menos informativo, ultimo lo que debe quedar
   * arriba de todo.
   *
   * Criterio: sin score al fondo, despues banda ascendente —los sanos detras, los criticos
   * adelante— y el seleccionado siempre al frente. Sin esto, un nodo critico puede quedar tapado
   * por uno sano justo cuando el color existe para hacerlo notar.
   */
  function sortNodesForDrawing(nodes, bandByNode, selectedNodeId) {
    const stackOrder = (node) => bandByNode?.get?.(node.id) ?? UNSCORED_STACK_ORDER;

    return (nodes || []).slice().sort((a, b) => {
      const selectionDelta = Number(a.id === selectedNodeId) - Number(b.id === selectedNodeId);
      if (selectionDelta !== 0) {
        return selectionDelta;
      }

      const bandDelta = stackOrder(a) - stackOrder(b);
      if (bandDelta !== 0) {
        return bandDelta;
      }

      return String(a.id).localeCompare(String(b.id));
    });
  }

  function clearEncodingCache() {
    sizingCache = null;
  }

  return {
    computeSizeDomain,
    radiusForLineCount,
    computeNodeSizing,
    computeAnomalyScore,
    bandForScore,
    bandName,
    computeNodeAnomalies,
    sortNodesForDrawing,
    squareSideFor,
    halfExtentFor,
    clearEncodingCache,
    percentile,
    MIN_RADIUS,
    MAX_RADIUS,
    SIZE_SATURATION_PERCENTILE,
    SQUARE_SIDE_FACTOR,
    SIZE_METRIC,
    METRICS_WITH_OWN_CHANNEL,
    BAND_THRESHOLDS,
    BAND_NAMES
  };
});
