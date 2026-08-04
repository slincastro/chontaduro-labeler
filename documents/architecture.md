# Chontaduro Labeler: Arquitectura Detallada

## 1. Resumen Ejecutivo

Chontaduro Labeler es una extension de VS Code orientada a analisis estatico liviano por archivo, con visualizacion en un Webview lateral y persistencia de etiquetado de metricas en formato JSONL.

El sistema sigue un modelo de arquitectura por capas dentro del host de VS Code:

- Capa de Integracion VS Code: activacion, comandos, eventos de editor y estado visual (status bar).
- Capa de Aplicacion: orquestacion de navegacion, renderizado y despacho de mensajes del Webview.
- Capa de Dominio: catalogo/registro de metricas y extractores por lenguaje.
- Capa de Infraestructura: persistencia JSONL, decoraciones de resaltado, template HTML/CSS/JS y acceso opcional a OpenAI.

## 2. Contexto del Sistema

```mermaid
flowchart LR
		Dev[Developer in VS Code] -->|Edita/Navega archivos| VSC[VS Code Host]
		VSC --> Ext[Chontaduro Extension]
		Ext --> WV[Sidebar Webview UI]
		Ext --> FS[(Workspace Files)]
		Ext --> JSONL[(metrics-data/metrics.jsonl)]
		Ext --> OpenAI[(OpenAI API opcional)]

		WV -->|Mensajes UI -> comandos| Ext
		Ext -->|Resultados de metricas + estado| WV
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
	- `NavigationManager` para recorrido de archivos.
	- `MetricsJSONLManager` para persistencia.
	- `MetricsRenderer` para construir HTML dinamico de metricas.
	- `MessageHandlerRegistry` para comandos entrantes desde Webview.

### 3.3 Dominio de metricas

- `src/metrics/Metric.ts`: contrato (`Metric`, `MetricResult`).
- `src/metrics/MetricRegistry.ts`: registro singleton de metricas comunes y especificas por lenguaje.
- `src/metrics/MetricFactory.ts`: bootstrap del catalogo por lenguaje.

### 3.4 Persistencia y navegacion

- `src/jsonl/MetricsJSONLManager.ts`: crea y escribe `metrics-data/metrics.jsonl`.
- `src/navigation/NavigationManager.ts`: carga lista de archivos del proyecto, navega previo/siguiente y dispara guardado al avanzar.

### 3.5 Presentacion y UX tecnica

- `src/metrics/renderization/MetricsRenderer.ts`: extrae metricas, ordena y renderiza bloques colapsables.
- `src/highlight/HighlightManager.ts`: decoraciones de editor para duplicacion, metodos, loops, constructores y profundidad.
- `src/webview/view.ts`: compila `media/template.html` con Handlebars e inyecta recursos.
- `media/webview.js`: logica cliente de UI y postMessage.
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
			I[MetricsJSONLManager]
			J[HighlightManager]
			K[LanguageDetector]
			L[SingleResponsibilityMetric\nOpenAI optional]
		end

		subgraph WebviewUI[Webview]
			M[template.html]
			N[webview.js]
			O[styles.css]
		end

		P[(metrics-data/metrics.jsonl)]

		A --> B
		B --> C
		B --> D
		B --> E
		E --> F
		D --> G
		G --> H
		D --> J
		B --> I
		I --> K
		H --> L

		D --> M
		M --> N
		M --> O
		N -->|postMessage| E
		B -->|postMessage| N

		I --> P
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

### 5.2 Flujo de navegacion y etiquetado

```mermaid
sequenceDiagram
		participant WV as Webview UI
		participant Provider as LineCountViewProvider
		participant Nav as NavigationManager
		participant Jsonl as MetricsJSONLManager
		participant VSC as VS Code Editor

		WV->>Provider: navigate(next|prev)
		Provider->>Nav: setNeedsRefactoring(flag)
		Provider->>Nav: navigateFile(direction)
		Nav->>Jsonl: saveMetricsToJSONL(currentDoc, needsRefactoring)
		Jsonl->>Jsonl: append JSON line
		Nav->>VSC: showTextDocument(next|prev)
		Provider->>WV: resetRefactoringCheckbox
		Provider->>Provider: update()
```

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

### 6.1 Estructura de registro JSONL

Cada linea en `metrics-data/metrics.jsonl` guarda un documento procesado:

```json
{
	"uuid": "<uuid>",
	"timestamp": "2026-08-04T12:34:56.000Z",
	"labelingDateTime": "8/4/2026, 7:34:56 AM",
	"filename": "example.py",
	"filePath": "/workspace/example.py",
	"language": "Python",
	"needsRefactoring": true,
	"metrics": {
		"lineCount": 120,
		"loopCount": 4,
		"codeDuplicationV2": 12.5
	}
}
```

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
- Impacto: onboarding/confianza afectados.

5. Riesgo bajo: legado CSV no integrado
- Existe `MetricsCSVManager`, pero el flujo activo usa JSONL y el boton UI mantiene etiqueta CSV por compatibilidad.
- Impacto: confusion semantica y mantenimiento innecesario.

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
- Renombrar acciones/labels CSV a JSONL o reinstaurar flujo CSV real.
- Eliminar codigo no usado si aplica.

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

La arquitectura actual es modular y extensible para un analizador de metricas por archivo dentro de VS Code. El diseno de contratos de metrica y el registro por lenguaje facilitan crecimiento incremental.

Los principales puntos a resolver para madurez productiva son: seguridad de Webview, eficiencia de renderizado de metricas y coherencia entre cobertura declarada y flujo real de navegacion/persistencia.
