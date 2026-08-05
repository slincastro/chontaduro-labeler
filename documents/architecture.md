# Chontaduro Labeler: Arquitectura Detallada

## 1. Resumen Ejecutivo

Chontaduro Labeler es una extension de VS Code orientada a analisis estatico de codigo: metricas por archivo en un Webview lateral y analisis de workspace con grafo de relaciones en un panel de editor.

El sistema sigue un modelo de arquitectura por capas dentro del host de VS Code:

- Capa de Integracion VS Code: activacion, comandos, eventos de editor y estado visual (status bar).
- Capa de Aplicacion: orquestacion de superficies, navegacion, renderizado y despacho de mensajes del Webview.
- Capa de Dominio: catalogo/registro de metricas, extractores por lenguaje y extraccion de relaciones.
- Capa de Infraestructura: artefactos de analisis de workspace, decoraciones de resaltado, template HTML/CSS/JS y acceso opcional a OpenAI.

Nota historica: el plugin nacio como herramienta de etiquetado manual (marcar archivos como "debe refactorizarse" y persistirlos en JSONL). Ese flujo fue retirado; el nombre del paquete conserva la palabra "labeler" por compatibilidad de publicacion.

## 2. Contexto del Sistema

```mermaid
flowchart LR
		Dev[Developer in VS Code] -->|Edita/Navega archivos| VSC[VS Code Host]
		VSC --> Ext[Chontaduro Extension]
		Ext --> SB[Sidebar Webview UI]
		Ext --> DB[Chontaduro Dashboard Panel]
		Ext --> FS[(Workspace Files)]
		Ext --> ART[(metrics-data/ artefactos de run y grafo)]
		Ext --> OpenAI[(OpenAI API opcional)]

		SB -->|Mensajes UI -> comandos| Ext
		DB -->|Mensajes UI -> comandos| Ext
		Ext -->|Resultados de metricas + estado| SB
		Ext -->|Snapshot de grafo + estado| DB
		Ext -->|Decoraciones| VSC
```

## 3. Modulos Principales

### 3.1 Punto de entrada y orquestacion

- `src/extension.ts`
- Responsabilidades:
	- Activar la extension y registrar comandos.
	- Crear `LineCountViewProvider` (orquestador central).
	- Reaccionar a eventos de editor (`onDidChangeActiveTextEditor`, `onDidChangeTextDocument`) y refrescar metricas.
	- Gestionar estado de carga para metricas IA via status bar.

### 3.2 Proveedor de vista (Application Service)

- `LineCountViewProvider` en `src/extension.ts`.
- Coordina:
	- `WebviewSurfaceRegistry` como unico dueno de las superficies vivas (sidebar y dashboard).
	- `DashboardPanelController` para el ciclo de vida del panel de editor.
	- `NavigationManager` para recorrido de archivos.
	- `MetricsRenderer` para construir HTML dinamico de metricas.
	- `MessageHandlerRegistry` para comandos entrantes desde Webview.

### 3.3 Dominio de metricas

- `src/metrics/Metric.ts`: contrato (`Metric`, `MetricResult`).
- `src/metrics/MetricRegistry.ts`: registro singleton de metricas comunes y especificas por lenguaje.
- `src/metrics/MetricFactory.ts`: bootstrap del catalogo por lenguaje.

### 3.4 Navegacion y persistencia

- `src/navigation/NavigationManager.ts`: carga la lista de archivos del proyecto y navega previo/siguiente. No escribe nada a disco.
- `src/workspace/storage/WorkspaceGraphStorage.ts`: unico escritor de `metrics-data/` (runs y snapshot de grafo).
- `src/workspace/storage/GraphViewStateStorage.ts`: estado de vista del grafo en `workspaceState`.

### 3.5 Presentacion y UX tecnica

- `src/metrics/renderization/MetricsRenderer.ts`: extrae metricas, ordena y renderiza bloques colapsables.
- `src/highlight/HighlightManager.ts`: decoraciones de editor para duplicacion, metodos, loops, constructores y profundidad.
- `src/webview/view.ts`: compila `media/template.html` con Handlebars segun el `SurfaceRenderContext` recibido.
- `src/webview/WebviewSurfaceRegistry.ts`: operaciones dispose-safe sobre las superficies y derivacion del modo del sidebar.
- `src/webview/DashboardPanelController.ts`: creacion, revelado y cierre del panel del dashboard.
- `media/webview.js`: logica cliente de UI y postMessage, compartida por ambas superficies.
- `src/webview/MessageHandlers.ts`: handlers por comando de UI.

## 4. Vista de Componentes

```mermaid
flowchart TB
		subgraph VSCodeHost[VS Code Extension Host]
			A[extension.ts\nactivate/deactivate]
			B[LineCountViewProvider]
			C[NavigationManager]
			D[MetricsRenderer]
			E[MessageHandlerRegistry]
			F[MessageHandlers]
			G[MetricFactory + MetricRegistry]
			H[Metric Extractors\ncommon + python + others]
			J[HighlightManager]
			K[LanguageDetector]
			L[SingleResponsibilityMetric\nOpenAI optional]
			Q[WebviewSurfaceRegistry]
			R[DashboardPanelController]
			S[WorkspaceAnalysisManager]
			T[WorkspaceGraphStorage]
		end

		subgraph WebviewUI[Webview surfaces]
			M[template.html]
			N[webview.js]
			O[styles.css]
		end

		P[(metrics-data/ runs + grafo)]

		A --> B
		B --> C
		B --> D
		B --> E
		B --> Q
		B --> R
		B --> S
		R --> Q
		E --> F
		D --> G
		D --> Q
		G --> H
		D --> J
		D --> K
		H --> L
		S --> T

		D --> M
		M --> N
		M --> O
		N -->|postMessage| E
		Q -->|postMessage| N

		T --> P
```

## 5. Flujos de Ejecucion

### 5.1 Flujo de refresco de metricas al editar/cambiar archivo

```mermaid
sequenceDiagram
		participant User as Developer
		participant VSC as VS Code
		participant Ext as extension.ts
		participant Provider as LineCountViewProvider
		participant Factory as MetricFactory/Registry
		participant Renderer as MetricsRenderer
		participant WV as Webview

		User->>VSC: Edita archivo o cambia editor activo
		VSC->>Ext: onDidChangeTextDocument / onDidChangeActiveTextEditor
		Ext->>Provider: update()
		Provider->>Factory: getMetricsForLanguage(languageId)
		Provider->>Renderer: renderMetrics(document, metrics,...)
		Renderer->>Renderer: metric.extract(document) para cada metrica
		Renderer->>WV: webview.html actualizado
		Provider->>WV: setLanguageInfo
```

### 5.2 Flujo de navegacion entre archivos

```mermaid
sequenceDiagram
		participant WV as Webview UI
		participant Provider as LineCountViewProvider
		participant Nav as NavigationManager
		participant VSC as VS Code Editor

		WV->>Provider: navigate(next|prev)
		Provider->>Provider: clearHighlights()
		Provider->>Nav: navigateFile(direction)
		Nav->>VSC: showTextDocument(next|prev)
		Provider->>Provider: update()
```

La navegacion no tiene efectos en disco: solo cambia el documento activo y refresca el sidebar.

### 5.3 Flujo de metrica SRP con OpenAI (opcional)

```mermaid
sequenceDiagram
		participant Renderer as MetricsRenderer
		participant SRP as SingleResponsibilityMetric
		participant Cmd as VS Code Commands
		participant OpenAI as OpenAI API
		participant UI as StatusBar/Webview

		Renderer->>SRP: extract(document)
		alt Primer analisis del documento
				SRP->>Cmd: chontaduro.startLoading
				SRP->>OpenAI: chat.completions.create(...)
				OpenAI-->>SRP: JSON followsSRP/explanation
				SRP->>Cmd: chontaduro.stopLoading
				SRP->>Cmd: chontaduro.updateAIMetrics
		else Ya existe cache en memoria
				SRP-->>Renderer: valor cacheado
		end
```

## 6. Modelo de Datos de Persistencia

Las metricas por archivo del sidebar son efimeras: se calculan en cada render y no se persisten. El unico dato que llega a disco proviene del analisis de workspace.

### 6.1 Artefactos en `metrics-data/`

| Archivo | Contenido | Escritor |
|---|---|---|
| `workspace-runs.jsonl` | Un `WorkspaceFileResult` por linea | `WorkspaceGraphStorage` |
| `workspace-graph.json` | `WorkspaceGraphSnapshot` del ultimo run | `WorkspaceGraphStorage` |
| `workspace-graph-index.json` | Metadata de runs y puntero al ultimo `runId` | `WorkspaceGraphStorage` |
| `workspace-run-detail-<runId>.json` | Reporte de detalle por run | `WorkspaceGraphStorage` |

Contratos detallados en `documents/specs/spec001-metrics-collection-py.md` §9.

### 6.2 Estado de vista

`GraphViewStateStorage` guarda filtros, seleccion y zoom/pan del grafo en `workspaceState`, fuera del workspace del usuario.

Nota: `metrics-data/metrics.csv` puede existir en workspaces antiguos como remanente del flujo de etiquetado retirado. Ningun componente lo lee ni lo escribe.

## 7. Catalogo de Lenguajes y Metricas

`MetricFactory` registra:

- Metricas comunes (ejemplo): lineas, duplicacion, using, if, loops.
- Metricas por lenguaje:
	- csharp
	- javascript
	- typescript
	- python
	- java

Nota operativa: la navegacion de archivos actual en `NavigationManager` considera solo `*.cs` y `*.py`, lo que introduce una brecha funcional respecto al catalogo de metricas multi-lenguaje.

## 8. Decisiones Arquitectonicas Observadas

### 8.1 Aciertos

- Contrato de metrica simple y extensible (`Metric.extract`).
- Registro centralizado de metricas por lenguaje (facil de extender).
- Separacion clara entre orquestacion (`LineCountViewProvider`) y UI Webview.
- Sistema de handlers de mensajes desacoplado (`MessageHandlerRegistry`).
- Superficies con responsabilidades disjuntas y operaciones dispose-safe centralizadas (`WebviewSurfaceRegistry`).

### 8.2 Deuda tecnica y riesgos

1. Riesgo alto: seguridad Webview
- `media/template.html` carga script externo de Font Awesome y no define CSP explicita.
- Impacto: superficie de ataque mayor en un contexto privilegiado de extension.

2. Riesgo alto: recomputacion excesiva de metricas en render
- `MetricsRenderer` vuelve a ejecutar `m.extract(document)` repetidamente para mapear labels/metricas.
- Impacto: degradacion de rendimiento y activaciones redundantes de logica costosa.

3. Riesgo medio: inconsistencia funcional lenguaje vs navegacion
- `MetricFactory` soporta JS/TS/Java, pero `NavigationManager` recorre solo C# y Python.
- Impacto: expectativa de cobertura mayor que comportamiento real del recorrido.

4. Riesgo medio: deriva documental
- README indica que no existen settings, pero hay configuracion `lineCounter.openai.*`.
- El nombre publicado sigue siendo "Chontaduro Labeler" pese a que el flujo de etiquetado ya no existe.
- Impacto: onboarding/confianza afectados.

5. Riesgo bajo: handler sin superficie
- `OpenRunDetailReportHandler` sigue registrado, pero ningun control de la UI emite `openRunDetailReport`.
- Impacto: funcionalidad inalcanzable y mantenimiento innecesario.

## 9. Recomendaciones de Evolucion

1. Endurecer Webview
- Definir CSP estricta en template.
- Eliminar dependencias remotas o empaquetarlas localmente.

2. Optimizar renderizado
- Calcular cada metrica una sola vez por ciclo de render.
- Construir mapa `metricName -> result` para evitar `extract` repetitivo.

3. Alinear producto y cobertura
- Extender `NavigationManager.loadProjectFiles()` a los lenguajes soportados por `MetricFactory` o restringir oficialmente alcance.

4. Limpiar deuda de legado
- Exponer `openRunDetailReport` en el dashboard o eliminar su handler.
- Evaluar el renombre del paquete ahora que el etiquetado no forma parte del producto.

5. Fortalecer pruebas no funcionales
- Tests de rendimiento basico sobre archivos medianos/grandes.
- Tests de seguridad Webview (CSP y recursos permitidos).

## 10. Mapa de Dependencias (Dominio de Metricas)

```mermaid
classDiagram
		class Metric {
			<<interface>>
			+name: string
			+description: string
			+extract(document) MetricResult
		}

		class MetricResult {
			+label: string
			+value: number
			+lineNumber?: number
			+duplicatedBlocks?: []
			+loopBlocks?: []
			+methodBlocks?: []
			+constructorBlocks?: []
		}

		class MetricRegistry {
			-commonMetrics: Map
			-languageMetrics: Map
			+registerCommonMetrics(metrics)
			+registerLanguageMetrics(language, metrics)
			+getMetricsForLanguage(language)
		}

		class MetricFactory {
			+initializeRegistry()
			+getMetricsForLanguage(language)
			+getCommonMetrics()
		}

		class SingleResponsibilityMetric {
			+extract(document) MetricResult
			-analyzeWithOpenAI(document) Promise
		}

		MetricRegistry --> Metric
		MetricFactory --> MetricRegistry
		SingleResponsibilityMetric ..|> Metric
		Metric --> MetricResult
```

## 11. Conclusiones

La arquitectura actual es modular y extensible para un analizador de metricas por archivo y de relaciones a nivel de workspace dentro de VS Code. El diseno de contratos de metrica y el registro por lenguaje facilitan crecimiento incremental, y el split de superficies deja claro que responsabilidad vive en cada UI.

Los principales puntos a resolver para madurez productiva son: seguridad de Webview, eficiencia de renderizado de metricas y coherencia entre la cobertura de lenguajes declarada y la que el recorrido de archivos realmente alcanza.
