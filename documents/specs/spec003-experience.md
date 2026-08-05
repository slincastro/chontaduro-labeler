# SPEC-003: Experiencia de Navegacion (Sidebar + Chontaduro Dashboard)

## 1. Control del Documento

- Spec ID: SPEC-003
- Nombre: Experiencia de Navegacion (Sidebar + Chontaduro Dashboard)
- Estado: Draft para implementacion
- Dependencias: SPEC-001 (Workspace Metrics and Relations Graph), SPEC-002 (Graph Interactivo)
- Target release: V2.2
- Owner: Chontaduro Labeler maintainers

## 2. Contexto

La extension ya tiene dos superficies de UI vivas:

1. Sidebar (`WebviewView` `lineCounterView`), resuelto en `LineCountViewProvider.resolveWebviewView`.
2. Chontaduro Dashboard (`WebviewPanel` `chontaduroDashboard`), creado en `openDashboardEditorTab` y lanzado por el comando `chontaduro.openDashboardTab`.

Ambas superficies comparten el mismo template (`media/template.html`) y el mismo script (`media/webview.js`). La diferenciacion actual es solo por dos flags de render:

| Superficie | `showGraph` | `showWorkspaceSummary` |
|---|---|---|
| Sidebar | `false` | `true` |
| Dashboard | `true` | `false` |

Consecuencia de esos flags en el template:

- El card `graphFiltersCard` se renderiza con `{{#unless showGraph}}`, es decir solo en el sidebar.
- El tab-nav `Metrics | Graph`, el canvas del grafo, el panel de detalle y la seccion de charts se renderizan con `{{#if showGraph}}`, es decir solo en el dashboard.
- La seccion `metricsTab` con `{{{content}}}` (metricas del archivo activo) se renderiza **siempre**, en ambas superficies.

Existe ya un mecanismo de notificacion de visibilidad: `dashboardVisibilityChanged` (`isOpen: boolean`), emitido en `resolveWebviewView`, en `openDashboardEditorTab` y en `panel.onDidDispose`. En el cliente solo alimenta `updateGraphFiltersVisibility()`, que muestra/oculta el card de filtros.

## 3. Problema

### 3.1 Roles de superficie ambiguos

El sidebar y el dashboard renderizan simultaneamente las metricas del archivo activo. El usuario no tiene una lectura clara de que superficie sirve para que: el sidebar deberia ser el launcher y el contexto del archivo; el dashboard deberia ser el espacio de analisis del workspace.

### 3.2 El sidebar no cambia de modo

Cuando el dashboard esta abierto, el sidebar muestra al mismo tiempo:

- Graph Filters (correcto, ya implementado),
- metricas del archivo activo (incorrecto: compite por espacio vertical y no aplica al contexto de analisis).

`updateGraphFiltersVisibility()` (`media/webview.js:114-121`) solo togglea `graphFiltersCard`. No existe ninguna logica que oculte `metricsTab` en el sidebar.

Ademas, el dashboard no se puede abrir desde el sidebar: el unico punto de entrada es el icono de `view/title` o la Command Palette, lo que contradice el principio de "el sidebar es el punto de entrada".

### 3.3 Bug: `Webview is disposed` al reabrir el dashboard

Sintoma reportado: cerrar el Chontaduro Dashboard y volver a abrirlo produce el error `Webview is disposed`.

Sitios de codigo sin proteccion contra disposicion (confirmados por lectura de codigo):

1. `src/extension.ts:281` - `this.editorPanel.reveal(vscode.ViewColumn.Active)` se invoca sin verificar si el panel referenciado sigue vivo.
2. `src/extension.ts:436-447` - `update()` verifica `if (this.editorPanel)` y luego llama `renderMetrics`, que hace `host.webview.html = ...` (`src/metrics/renderization/MetricsRenderer.ts:216`). Esa asignacion lanza si el webview fue dispuesto, y ocurre dentro del callback de `vscode.workspace.openTextDocument(uri).then(...)`, por lo que el throw escapa como unhandled rejection.
3. `src/extension.ts:81-91` - `onDidChangeActiveTextEditor` y `onDidChangeTextDocument` disparan `update()` en cada cierre de tab. El orden entre ese evento y `panel.onDidDispose` no esta garantizado, de modo que `update()` puede correr con `this.editorPanel` apuntando a un panel ya dispuesto.
4. `tryPostMessage` (`src/extension.ts:350-372`) es el unico camino endurecido, y solo cubre `postMessage`. La asignacion de `.html` y `reveal()` quedan fuera de esa proteccion.

Conclusion de diagnostico: el manejo de ciclo de vida esta parcialmente endurecido (mensajeria) y sin endurecer en las dos operaciones que efectivamente rompen (render de HTML y reveal). El spec exige cerrar el ciclo completo, no parchear un solo sitio.

## 4. Objetivo del Spec

Definir un modelo de dos superficies con responsabilidades disjuntas, un sidebar con modos explicitos segun la visibilidad del dashboard, y un ciclo de vida de webviews a prueba de disposicion.

## 5. Alcance

### 5.1 In scope

- Modelo de superficies y contrato de responsabilidades (sidebar vs dashboard).
- Boton de apertura del dashboard desde el sidebar.
- Modos del sidebar: `file` y `filters`, con transicion automatica.
- Sincronizacion de filtros sidebar -> render del grafo en dashboard.
- Ciclo de vida robusto del panel: open / reveal / close / reopen.
- Correccion del bug `Webview is disposed`.
- Persistencia y restauracion del estado de vista y del modo.

### 5.2 Out of scope

- Cambios en el pipeline de analisis de SPEC-001.
- Cambios en algoritmos de metricas o de extraccion de relaciones.
- Nuevos tipos de grafico (cubierto por el trabajo de outliers).
- Multiples dashboards simultaneos.
- Soporte multi-workspace en una sola vista.

## 6. Modelo Conceptual de Superficies

### 6.1 Contrato de responsabilidades

| Responsabilidad | Sidebar | Dashboard |
|---|---|---|
| Lanzar `Analyze Workspace` / `Cancel` | Si | No |
| Abrir Settings | Si | No |
| Abrir el Dashboard | Si | n/a |
| Workspace Summary (conteo por tipo) | Si | No |
| Metricas del archivo activo + highlights | Si (modo `file`) | No |
| Navegacion prev/next + checkbox de refactor | Si (modo `file`) | No |
| Graph Filters + busqueda + scope | Si (modo `filters`) | No |
| Graph view (canvas, zoom/pan, seleccion) | No | Si |
| Metric plots (distribuciones, outliers) | No | Si |
| Details de nodo/arista | No | Si |

Principio rector: **una sola superficie renderiza cada bloque**. Nada se duplica entre sidebar y dashboard.

### 6.2 Maquina de estados del sidebar

```
                 dashboard abierto (openDashboard / reveal)
   ┌──────────────────────────────────────────────────────┐
   │                                                      ▼
[modo: file]                                      [modo: filters]
   ▲                                                      │
   └──────────────────────────────────────────────────────┘
                 dashboard cerrado (panel.onDidDispose)
```

- Estado inicial al resolver el sidebar: `file` si no hay dashboard abierto; `filters` si ya hay uno abierto (caso de recarga de ventana con el tab restaurado).
- El modo es funcion pura de la visibilidad del dashboard. No hay toggle manual en V2.2.

## 7. Requerimientos Funcionales

### FR-1 Sidebar como punto de entrada unico

El sidebar debe exponer, siempre visibles e independientes del modo:

- `Analyze Workspace` (deshabilitado durante un run activo)
- `Cancel` (visible solo durante un run activo)
- `Open Chontaduro Dashboard`
- acceso a Settings
- bloque de estado del run (`workspaceAnalysisStatus`)

Criterios de aceptacion:

- Existe un boton en el sidebar que abre o revela el dashboard, con el mismo efecto que `chontaduro.openDashboardTab`.
- El comando de Command Palette y el boton del sidebar convergen en la misma ruta de codigo.
- Los controles de run y el status del run permanecen visibles en ambos modos del sidebar.

### FR-2 Dashboard como unica superficie de analisis

El dashboard debe contener graph view, metric plots y details, y **no** debe renderizar las metricas del archivo activo ni el Workspace Summary.

Criterios de aceptacion:

- El dashboard ya no renderiza la seccion `metricsTab` con contenido por archivo.
- Al eliminarse el tab `Metrics` del dashboard, el tab-nav se retira y el contenido de grafo/plots/details se muestra directamente.
- `update()` deja de renderizar HTML de metricas hacia el panel; el panel solo se refresca por datos de grafo.

Nota de diseno: esto convierte `showGraph` / `showWorkspaceSummary` en un unico parametro de superficie (ver FR-3), lo que elimina la combinatoria implicita de flags actual.

### FR-3 Modos del sidebar

El template debe pasar de dos booleanos independientes a un contrato explicito de superficie y modo:

- superficie: `sidebar` | `dashboard`
- modo (solo aplica a `sidebar`): `file` | `filters`

Comportamiento requerido:

- Modo `file`: se muestran metricas del archivo activo, badge de lenguaje, navegacion prev/next, checkbox de refactor y Workspace Summary. Los Graph Filters estan ocultos.
- Modo `filters`: se muestran los Graph Filters (relation type, metric name, min value, search, scope, reset). Las metricas del archivo activo estan ocultas.
- La transicion no debe requerir recarga completa del HTML del sidebar si el estado del cliente ya esta cargado; debe bastar el mensaje de visibilidad.

Criterios de aceptacion:

- Abrir el dashboard oculta las metricas del archivo en el sidebar y muestra los filtros, en un solo paso y sin flicker perceptible.
- Cerrar el dashboard restaura las metricas del archivo activo en el sidebar sin necesidad de cambiar de archivo ni reabrir el panel.
- Si el dashboard esta abierto y el usuario cambia de archivo activo, el sidebar permanece en modo `filters` (no revierte a `file`).

### FR-4 Sincronizacion de filtros entre superficies

Los filtros viven en el sidebar y el grafo se renderiza en el dashboard, por lo que el estado de filtro debe cruzar de webview a webview.

Requerimientos:

- Todo cambio de filtro en el sidebar persiste el estado via `saveGraphViewState` y se propaga al dashboard via `graphViewStateSynced`.
- El dashboard aplica el estado recibido y re-renderiza el grafo y los plots sin recargar su HTML.
- Si el dashboard no esta abierto, el cambio de filtro solo persiste; no debe producir errores ni mensajes al vacio.
- El campo `activeTab` del estado de vista deja de ser necesario al retirarse el tab-nav; debe eliminarse del contrato o marcarse como deprecado sin uso.

Criterios de aceptacion:

- Cambiar `Relation Type`, `Min Metric Value`, `Search` o `Exclude test files` en el sidebar actualiza el grafo del dashboard en <= 300 ms para 200 nodos / 1000 aristas.
- `Reset Filters` en el sidebar restablece el grafo del dashboard al estado por defecto.

### FR-5 Ciclo de vida del dashboard a prueba de disposicion

Requerimientos:

1. Toda operacion sobre un webview (`postMessage`, asignacion de `.html`, `reveal`) debe pasar por una capa que verifique vitalidad y capture fallos de disposicion, registrando en el output channel y limpiando la referencia.
2. `openDashboardEditorTab` debe revelar el panel existente solo si esta vivo; si la referencia esta stale, debe descartarla y crear un panel nuevo.
3. `panel.onDidDispose` debe limpiar de forma idempotente: quitar de `webviewTargets`, anular `editorPanel`, anular `currentMessageWebview` si aplica, liberar el listener de mensajes y emitir la visibilidad.
4. `update()` debe resolver los destinos de render en el momento del render (no antes del `await`), y omitir los destinos ya dispuestos en lugar de lanzar.
5. Los disposables por superficie no deben acumularse indefinidamente en `context.subscriptions` a lo largo de multiples ciclos resolve/dispose.

Criterios de aceptacion:

- Abrir y cerrar el dashboard 10 veces consecutivas no produce ningun error visible ni entrada de error en el output channel.
- Cerrar el dashboard mientras un `Analyze Workspace` esta corriendo no interrumpe el run ni produce errores; el sidebar sigue recibiendo progreso.
- Cerrar el dashboard mientras se cambia de editor activo no produce `Webview is disposed`.
- Reabrir el dashboard tras cerrarlo restaura grafo, filtros aplicados y seleccion vigente.

### FR-6 Persistencia y restauracion

Debe persistirse en `workspaceState` (via `GraphViewStateStorage`):

- filtros seleccionados,
- nodo/arista seleccionados si siguen existiendo en el run actual,
- zoom y pan.

Criterios de aceptacion:

- Cerrar y reabrir el dashboard restaura filtros, zoom/pan y seleccion valida.
- Recargar la ventana de VS Code con el tab del dashboard restaurado deja el sidebar en modo `filters`.
- Una seleccion que ya no existe en el snapshot actual se descarta sin error.

### FR-7 Estados vacios, carga y error

- Sin snapshot: el dashboard muestra empty-state con CTA que dispara `Analyze Workspace` en el sidebar.
- Snapshot corrupto o ilegible: mensaje de error controlado en el dashboard, sin romper el sidebar ni la mensajeria.
- Durante un run: el dashboard indica que hay analisis en curso y refresca al recibir `workspaceAnalysisCompleted`.

Criterios de aceptacion:

- Un `workspace-graph.json` invalido produce error controlado en el dashboard y el sidebar sigue plenamente funcional.

## 8. Requerimientos No Funcionales

### NFR-1 Performance

- Transicion de modo del sidebar: <= 100 ms percibidos, sin recarga completa de HTML cuando el cliente ya esta inicializado.
- Propagacion de filtro sidebar -> dashboard: <= 300 ms objetivo para 200 nodos / 1000 aristas.

### NFR-2 Robustez de ciclo de vida

- Cero errores no capturados por operaciones sobre webviews dispuestos.
- Idempotencia en apertura, cierre y reapertura del dashboard.

### NFR-3 Seguridad

- Mantener compatibilidad con CSP strict: sin `eval`, sin inyeccion dinamica insegura.
- No introducir dependencias remotas nuevas. Nota de deuda vigente: `media/template.html:7` carga Font Awesome desde CDN y el template no declara CSP; queda registrado como riesgo preexistente (ver `documents/architecture.md` §8.2) y no se agrava en este spec.

### NFR-4 Observabilidad

Eventos a loggear en el output channel:

- `dashboardOpened`
- `dashboardRevealed`
- `dashboardClosed`
- `dashboardTargetDisposed` (con el sitio de origen)
- `sidebarModeChanged` (con el modo resultante)
- `graphFiltersSynced`

## 9. Contrato de Mensajeria

### 9.1 Webview -> Extension

| Mensaje | Payload | Estado |
|---|---|---|
| `openDashboard` | - | nuevo |
| `analyzeWorkspace` | - | existente |
| `cancelWorkspaceAnalysis` | - | existente |
| `loadWorkspaceGraph` | - | existente |
| `saveGraphViewState` | `{ state }` | existente |
| `loadGraphViewState` | - | existente |
| `openGraphNodeFile` | `{ filePath }` | existente |

### 9.2 Extension -> Webview

| Mensaje | Payload | Estado |
|---|---|---|
| `dashboardVisibilityChanged` | `{ isOpen: boolean }` | existente, se le agrega efecto sobre el modo del sidebar |
| `graphViewStateSynced` | `{ state }` | existente, pasa a ser el canal principal de sincronizacion de filtros |
| `workspaceGraphLoaded` | `{ snapshot }` | existente |
| `workspaceGraphLoadFailed` | `{ error }` | existente |
| `workspaceAnalysisStarted` / `Progress` / `Completed` / `Canceled` / `Failed` | ver SPEC-001 | existente |
| `workspaceFileSummary` | `{ summary }` | existente |

### 9.3 Contrato de superficie en el template

```ts
type WebviewSurface = 'sidebar' | 'dashboard';
type SidebarMode = 'file' | 'filters';

interface SurfaceRenderContext {
  surface: WebviewSurface;
  sidebarMode?: SidebarMode;   // requerido cuando surface === 'sidebar'
}
```

Reemplaza el par `showGraph` / `showWorkspaceSummary` que hoy recibe `Webview.getHtml` (`src/webview/view.ts:10-18`).

## 10. Arquitectura Objetivo

### 10.1 Nuevos componentes

1. `src/webview/WebviewSurfaceRegistry.ts`
   - Registro de superficies vivas. Unico dueno de `webviewTargets`.
   - API dispose-safe: `post(surface, message)`, `postAll(message)`, `setHtml(surface, html)`, `isAlive(surface)`.
   - Centraliza la limpieza de referencias stale que hoy esta repartida en `tryPostMessage`.

2. `src/webview/DashboardPanelController.ts`
   - Dueno del `WebviewPanel`: crear, revelar, cerrar, suscribir, disponer.
   - Expone `isOpen` y un evento `onDidChangeVisibility` que el provider traduce a `dashboardVisibilityChanged`.

### 10.2 Cambios en existentes

1. `src/extension.ts`
   - `LineCountViewProvider` delega ciclo de vida al registry y al controller; deja de manejar `editorPanel` y `webviewTargets` directamente.
   - Registrar el comando de apertura del dashboard como unica ruta compartida con el boton del sidebar.
   - Nota: el archivo tiene 826 lineas y concentra provider, ciclo de vida de webviews, analisis de workspace y summary de archivos. La extraccion de FR-5 es la oportunidad natural para bajar esa concentracion.

2. `src/webview/view.ts`
   - `getHtml` recibe `SurfaceRenderContext` en lugar de los dos booleanos.

3. `src/metrics/renderization/MetricsRenderer.ts`
   - `renderMetrics` deja de asignar `.html` directamente; escribe a traves del registry.

4. `media/template.html`
   - Bloques condicionados por `surface` y `sidebarMode`.
   - Boton `Open Dashboard` en el sidebar.
   - Retiro del tab-nav y del `metricsTab` en la superficie `dashboard`.

5. `media/webview.js`
   - `applySidebarMode(mode)` sustituye a `updateGraphFiltersVisibility()`, togglando filtros y metricas de forma complementaria.
   - Filtros emiten siempre `saveGraphViewState`; el render del grafo se dispara desde `graphViewStateSynced` en la superficie dashboard.
   - Retiro de `switchMainTab` y del campo `activeTab`.

## 11. Plan de Implementacion

### Phase 1 - Ciclo de vida y bugfix

- Extraer `WebviewSurfaceRegistry` y `DashboardPanelController`.
- Enrutar `postMessage`, `.html` y `reveal` por la capa dispose-safe.
- Resolver destinos de render despues del await en `update()`.

DoD: abrir/cerrar/reabrir el dashboard 10 veces sin errores; bug de §3.3 cerrado con test de regresion.

### Phase 2 - Contrato de superficie y modos

- Reemplazar los flags por `SurfaceRenderContext`.
- Implementar `applySidebarMode` y el toggle complementario filtros/metricas.
- Agregar el boton `Open Dashboard` en el sidebar.

DoD: el sidebar cambia de modo correctamente en ambas direcciones; ninguna superficie duplica bloques.

### Phase 3 - Sincronizacion de filtros

- Filtros del sidebar propagados al dashboard por `graphViewStateSynced`.
- Retiro de tab-nav, `metricsTab` del dashboard y `activeTab` del estado.

DoD: filtrar en el sidebar actualiza el grafo del dashboard dentro del presupuesto de 300 ms.

### Phase 4 - Persistencia y hardening

- Restauracion de filtros, zoom/pan y seleccion valida.
- Empty/loading/error states.
- Trazas de observabilidad de NFR-4.

DoD: estado restaurado tras cerrar/reabrir y tras recargar la ventana.

## 12. Estrategia de Testing

### 12.1 Unit

- Transiciones de `SidebarMode` en funcion de la visibilidad del dashboard.
- `WebviewSurfaceRegistry`: post/setHtml sobre target dispuesto no lanza y elimina la referencia.
- Normalizacion y merge del estado de vista al recibir `graphViewStateSynced`.
- Descarte de seleccion inexistente en el snapshot actual.

### 12.2 Integration

- Secuencia open -> close -> open del dashboard (regresion directa de §3.3).
- Cierre del dashboard concurrente con `onDidChangeActiveTextEditor`.
- Cierre del dashboard durante un `Analyze Workspace` activo.
- Filtro aplicado en sidebar reflejado en el grafo del dashboard.

### 12.3 UX

- Verificacion visual de que ninguna superficie duplica bloques.
- Sidebar angosto: filtros usables sin scroll horizontal.
- Smoke test de modos con grafos de 50, 200 y 500 nodos.

## 13. Riesgos y Mitigaciones

1. La sincronizacion cross-webview introduce desfase de estado entre superficies.
   - Mitigacion: una sola fuente de verdad en `workspaceState`; el dashboard nunca deriva filtros de su propio estado local.

2. Retirar el tab `Metrics` del dashboard puede percibirse como perdida de funcionalidad.
   - Mitigacion: las metricas por archivo siguen completas en el sidebar en modo `file`; documentar el cambio en el CHANGELOG.

3. La refactorizacion de ciclo de vida toca el camino critico de render.
   - Mitigacion: Phase 1 aislada, con tests de regresion antes de tocar el contrato de superficie.

4. El orden de eventos de VS Code (dispose vs cambio de editor activo) no es contractual.
   - Mitigacion: no depender del orden; verificar vitalidad en el punto de uso.

## 14. Criterios de Aceptacion (Measurable)

1. El dashboard se abre desde un boton del sidebar y desde la Command Palette, con la misma ruta de codigo.
2. Con el dashboard abierto, el sidebar muestra Graph Filters y oculta las metricas del archivo activo.
3. Con el dashboard cerrado, el sidebar muestra las metricas del archivo activo y oculta Graph Filters.
4. El dashboard no renderiza metricas por archivo ni Workspace Summary.
5. Abrir y cerrar el dashboard 10 veces consecutivas no produce el error `Webview is disposed` ni ningun otro error visible.
6. Cerrar el dashboard durante un run de analisis no interrumpe el run.
7. Un cambio de filtro en el sidebar actualiza el grafo del dashboard en <= 300 ms para 200 nodos / 1000 aristas.
8. Filtros, zoom/pan y seleccion valida se restauran al reabrir el dashboard.
9. Un snapshot invalido produce error controlado sin degradar el sidebar.

## 15. Decisiones Abiertas

1. Retiro total del tab-nav del dashboard versus conservarlo para futuras vistas (por ejemplo un tab `Runs`). El spec asume retiro en V2.2.
2. Si `Settings` debe permanecer como panel overlay compartido por ambas superficies o pasar a exclusividad del sidebar.
3. Si el sidebar debe ofrecer un modo manual (pin de filtros) en una version posterior, o el modo queda siempre derivado de la visibilidad del dashboard.
4. Si `Workspace Summary` debe seguir visible en modo `filters` o replegarse para dar espacio vertical a los filtros.

## 16. Siguiente Paso Recomendado

Ejecutar Phase 1 de forma aislada: extraer `WebviewSurfaceRegistry` y `DashboardPanelController`, enrutar las tres operaciones sobre webview por la capa dispose-safe, y cubrir la secuencia open/close/open con un test de integracion. Es el cambio de menor superficie funcional y el que desbloquea el resto del spec.

---

## Anexo A: Notas originales

Notas de partida que originaron este spec, conservadas sin editar:

> el side bar es el punto de entrada del plugin
> desde el side bar se lanzan los analisis del repositorio , la configuracion
> etc
>
> de ahi tenemos el chontaduro dashboard , ahi van :
> - graph view
> - metrics plots
> - details
>
> cuando abro el chontaduro dashboard el side panel se convierte en el filtro entonces debe aparecer el graph filter y ocultarse las metricas en el sidebar y cuando no estemos en la pagina de chontaduro dashboard el sidebar deberia mostrar lo de el archivo
>
> ahora aparece un error cuando cierro el chontaduro dashboard y quiero abrerlo denuevo me dice : webview is disposed
