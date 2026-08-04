# SPEC-002: Graph Interactivo (Webview)

## 1. Control del Documento

- Spec ID: SPEC-002
- Nombre: Graph Interactivo (Webview)
- Estado: Draft
- Dependencia: SPEC-001 (Workspace Metrics and Relations Graph, Python-first)
- Target release: V2.1
- Owner: Chontaduro Labeler maintainers

## 2. Contexto

En V2.0 (SPEC-001) ya existe pipeline de analisis masivo Python con:

- Extraccion de metricas por archivo.
- Extraccion de relaciones (IMPORTS y EXTENDS).
- Construccion de snapshot de grafo en `metrics-data/workspace-graph.json`.
- Persistencia de runs y metadata.
- Preview textual basico en Webview.

Falta convertir ese preview en una experiencia interactiva completa dentro de la extension.

## 3. Problema

El usuario puede generar el grafo, pero no puede explorarlo visualmente de forma eficiente para:

- identificar hotspots de acoplamiento,
- navegar por relaciones,
- filtrar ruido,
- abrir archivos desde nodos,
- entender rapidamente la topologia del workspace.

## 4. Objetivo del Spec

Entregar un Graph Tab interactivo y usable en el Webview, orientado a repos Python, que permita exploracion visual con filtros y detalles accionables.

## 5. Alcance

### 5.1 In scope

- Nuevo tab Graph en el Webview.
- Render interactivo de nodos y aristas.
- Filtros basicos:
  - tipo de relacion (`IMPORTS`, `EXTENDS`)
  - lenguaje (para V2.1 quedara en `python`, pero se deja contrato extensible)
  - threshold de metrica (ej. `cognitiveComplexity`).
- Busqueda por nombre/ruta de archivo.
- Panel de detalle de nodo/arista.
- Accion abrir archivo desde nodo.
- Ajuste de layout y zoom/pan.
- Carga de datos desde artifacts locales (`workspace-graph.json`).

### 5.2 Out of scope

- Edicion manual del grafo.
- Grafo en tiempo real mientras se escribe codigo.
- Analitica avanzada (community detection, pagerank).
- Soporte completo multi-workspace en una sola vista.

## 6. User Stories

1. Como developer, quiero ver el grafo completo para ubicar modulos altamente acoplados.
2. Como reviewer, quiero filtrar por `EXTENDS` para revisar jerarquias.
3. Como maintainer, quiero buscar un archivo y ver sus dependencias directas.
4. Como arquitecto, quiero abrir rapidamente el archivo fuente desde el nodo seleccionado.

## 7. Requerimientos Funcionales

### FR-1 Graph Tab y carga inicial

- La UI debe incluir tabs: `Metrics` y `Graph`.
- Al abrir `Graph`, se carga el ultimo snapshot disponible.
- Si no existe snapshot, mostrar empty-state con CTA: `Analyze Workspace`.

Criterios de aceptacion:

- Tab visible sin romper flujo actual de metricas.
- Empty-state claro cuando no hay datos.

### FR-2 Render interactivo

- Renderizar nodos y aristas con layout por fuerzas (force-directed) o equivalente.
- Permitir `zoom`, `pan` y `fit-to-screen`.
- Resaltar nodo seleccionado y sus vecinos inmediatos.

Criterios de aceptacion:

- En grafo de 200 nodos, interaccion fluida sin bloqueos visibles del Webview.

### FR-3 Filtros

- Filtro por `relationType` multiseleccion.
- Filtro por umbral de metrica numerica (>= threshold).
- Filtro por texto (nombre de archivo/ruta parcial).

Criterios de aceptacion:

- Cambios de filtro aplican en < 300ms para 200 nodos / 1000 aristas.

### FR-4 Detalle contextual

Al seleccionar nodo:

- fileId
- path
- inDegree / outDegree / degree total
- top metricas (max 5)
- conteo de relaciones entrantes/salientes por tipo

Al seleccionar arista:

- source
- target
- relationType
- confidence
- targetKind

Criterios de aceptacion:

- Panel lateral actualiza estado sin recargar todo el grafo.

### FR-5 Navegacion hacia codigo

- Boton `Open File` en detalle de nodo.
- Debe abrir documento en editor activo o nuevo tab segun comportamiento VS Code default.

Criterios de aceptacion:

- Accion funciona para nodos `targetKind=workspace`.
- Para nodos externos/no resueltos, deshabilitar accion con mensaje explicativo.

### FR-6 Persistencia de preferencias de vista

Guardar en storage local de extension:

- ultimo tab activo,
- filtros seleccionados,
- ultimo nodo seleccionado (si existe en run actual),
- zoom level opcional.

Criterios de aceptacion:

- Al cerrar/reabrir vista, se restauran preferencias validas.

## 8. Requerimientos No Funcionales

### NFR-1 Performance

- Tiempo de primera renderizacion objetivo:
  - <= 1.5s para 200 nodos / 1000 aristas.
- Re-render por filtro:
  - <= 300ms objetivo.

### NFR-2 Estabilidad

- No bloquear hilo de UI por parsing/render.
- Manejar snapshots corruptos con fallback a empty-state + error controlado.

### NFR-3 Seguridad

- Mantener compatibilidad con CSP strict (sin `eval`, sin inyecciones dinamicas inseguras).
- Evitar dependencias remotas CDN para runtime del grafo.

### NFR-4 Observabilidad

- Loggear eventos clave en output channel:
  - graphLoaded
  - graphLoadFailed
  - filtersApplied
  - nodeOpened

## 9. Contratos de Datos

## 9.1 Entrada principal

`metrics-data/workspace-graph.json` (producido por SPEC-001), contrato base:

- `runId`
- `schemaVersion`
- `createdAt`
- `nodes[]`
- `edges[]`

## 9.2 Contrato de ViewModel en frontend

```ts
interface GraphViewModel {
  runId: string;
  nodes: GraphNodeVM[];
  edges: GraphEdgeVM[];
  filters: GraphFilterState;
  selectedNodeId?: string;
  selectedEdgeId?: string;
}

interface GraphNodeVM {
  id: string;
  label: string;
  filePath: string;
  metrics: Record<string, number>;
  inDegree: number;
  outDegree: number;
  isIsolated: boolean;
  hidden?: boolean;
}

interface GraphEdgeVM {
  id: string;
  source: string;
  target: string;
  relationType: 'IMPORTS' | 'EXTENDS';
  targetKind: 'workspace' | 'external' | 'unresolved';
  confidence: number;
  hidden?: boolean;
}

interface GraphFilterState {
  relationTypes: Array<'IMPORTS' | 'EXTENDS'>;
  minMetric?: {
    name: string;
    value: number;
  };
  searchText?: string;
}
```

## 10. Contrato de Mensajeria Webview <-> Extension

### 10.1 Mensajes Webview -> Extension

- `loadWorkspaceGraph`
- `openGraphNodeFile` `{ filePath: string }`
- `saveGraphViewState` `{ state: GraphViewState }`
- `loadGraphViewState`

### 10.2 Mensajes Extension -> Webview

- `workspaceGraphLoaded` `{ snapshot }`
- `workspaceGraphLoadFailed` `{ error }`
- `graphViewStateLoaded` `{ state }`
- `graphNodeOpenResult` `{ ok: boolean, error?: string }`

## 11. Arquitectura Objetivo

### 11.1 Nuevos componentes

1. `src/workspace/graph/GraphQueryService.ts`
- lee snapshot y aplica filtros base server-side opcionales.

2. `src/webview/GraphMessageHandlers.ts` o extensiones en `MessageHandlers.ts`
- handlers de carga/apertura/estado del grafo.

3. `src/workspace/storage/GraphViewStateStorage.ts`
- persiste preferencias de vista.

### 11.2 Cambios en existentes

1. `media/template.html`
- estructura de tabs y contenedor de canvas.

2. `media/webview.js`
- controlador de estado del grafo, eventos de filtros y render.

3. `media/styles.css`
- layout 3 columnas (filtros, canvas, detalle) responsive.

4. `src/extension.ts`
- exponer comandos para abrir archivo desde nodo y cargar snapshot.

## 12. UX Especifica

### 12.1 Layout desktop

- Columna izquierda: filtros + busqueda.
- Centro: canvas grafo.
- Columna derecha: detalle nodo/arista.

### 12.2 Layout mobile/narrow

- Filtros y detalle colapsables.
- Canvas ocupa ancho principal.

### 12.3 Empty, loading y error states

- Loading: spinner + texto de progreso de carga del snapshot.
- Empty: sin datos + boton analyze.
- Error: mensaje + boton retry.

## 13. Plan de Implementacion

### Phase 1 - Data plumbing + tab shell

- Crear mensajes `loadWorkspaceGraph` y `workspaceGraphLoaded`.
- Construir tab Graph con placeholders.
- Cargar snapshot desde disco y mostrar counts.

DoD:

- Usuario cambia a Graph y ve datos base del snapshot.

### Phase 2 - Render interactivo minimo

- Integrar renderer de grafo (sin CDN).
- Zoom/pan, seleccion de nodo/arista, highlight vecinos.
- Panel de detalle funcional.

DoD:

- Seleccionar nodo muestra metadata y relaciones.

### Phase 3 - Filtros + busqueda + open file

- relationType filters.
- threshold metric filter.
- search text filter.
- open file action.

DoD:

- Usuario encuentra y abre archivo desde grafo en <= 3 interacciones.

### Phase 4 - Persistencia de vista + hardening

- Guardar/restaurar estado de vista.
- Manejo robusto de errores de snapshot.
- tuning de performance y trazas.

DoD:

- Estado de vista persiste entre cierres de panel.

## 14. Estrategia de Testing

### 14.1 Unit

- filtro por relationType,
- filtro por threshold,
- filtro por texto,
- selector de neighbors,
- normalizacion de datos del snapshot.

### 14.2 Integration

- carga de snapshot real,
- open file action,
- restore view state.

### 14.3 Visual/UX

- smoke test en grafos de 50, 200 y 500 nodos.
- verificacion responsive.

## 15. Riesgos y Mitigaciones

1. Render lento en grafos grandes.
- Mitigacion: virtualizacion parcial, throttling de eventos, limites por defecto.

2. UI saturada visualmente.
- Mitigacion: filtros iniciales por defecto y modo focus on selection.

3. Dependencia de libreria no compatible con CSP.
- Mitigacion: escoger libreria sin eval y empaquetada localmente.

4. Desalineacion entre schema de snapshot y frontend.
- Mitigacion: validacion de schemaVersion y parser defensivo.

## 16. Criterios de Aceptacion (Measurable)

1. Graph tab muestra snapshot real sin errores en un workspace Python analizado.
2. Usuario puede hacer zoom/pan y seleccionar nodos/aristas.
3. Filtros por relationType y threshold funcionan y actualizan vista en <= 300ms (objetivo para 200/1000).
4. Open File desde nodo workspace abre el archivo correcto.
5. Estado de vista se restaura al reabrir panel.
6. Snapshot invalido muestra error controlado sin romper todo el Webview.

## 17. Decisiones Abiertas

1. Libreria exacta de render de grafo (opcion A: Cytoscape.js local bundle, opcion B: D3 force custom).
2. Politica de truncado para grafos > N nodos (N inicial sugerido: 800).
3. Si mostrar o no nodos externos por defecto.

## 18. Siguiente Paso Recomendado

Implementar un spike tecnico corto con Cytoscape.js empaquetado localmente para validar:

1. performance base,
2. compatibilidad CSP,
3. complejidad de integracion con Webview actual.
