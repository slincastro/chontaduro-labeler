# SPEC-005: Navegacion y Lectura del Grafo

## 1. Control del Documento

- Spec ID: SPEC-005
- Nombre: Navegacion y Lectura del Grafo
- Estado: Draft para implementacion
- Dependencias: SPEC-002 (Graph Interactivo), SPEC-003 (Experiencia de Navegacion)
- Target release: V2.4
- Owner: Chontaduro Labeler maintainers

## 2. Contexto

El dashboard ya renderiza el grafo, los plots de metricas y el panel de detalle. Los filtros viven en el sidebar en modo `filters` y se sincronizan al dashboard via `graphViewStateSynced` (SPEC-003 FR-4).

Al seleccionar un nodo, `applySelectedNodeFocus` reduce el grafo visible al nodo y sus vecinos directos. Esa reduccion es util para leer una vecindad, pero hoy es un callejon: no hay forma evidente de volver, no se puede regular cuanto contexto traer, y el panel de detalle no ayuda a interpretar lo que se esta viendo.

Este spec cubre la lectura y la navegacion del grafo una vez que el usuario ya selecciono algo.

## 3. Problema

### 3.1 Deseleccionar es un gesto oculto y su listener esta mal registrado

La unica forma de deseleccionar es hacer click en el fondo del SVG. Ese handler se registra asi (`media/webview.js:1090-1099`):

```js
svg.addEventListener('click', () => { ... }, { once: true });
```

Dos defectos:

1. **No es descubrible.** Nada en la UI indica que el fondo es clickeable. La alternativa visible, `Reset Filters`, tambien borra todos los filtros, que no es lo que el usuario quiere cuando solo desea salir del foco.
2. **Los listeners se acumulan.** `renderGraph` hace `svg.innerHTML = ''`, lo que elimina los hijos del SVG pero no los listeners del elemento SVG mismo. Cada llamada a `renderGraph` agrega un listener `once` nuevo. Si hay N renders sin click de fondo, un solo click dispara N handlers, cada uno con su `persistGraphViewState()` y su `renderGraph(false)`.

### 3.2 Exclusion de test files: alcance real y cobertura del heuristico

El filtro `excludeTestFiles` se aplica en `getBaseFilteredGraph()`, y tanto el grafo como los plots consumen ese resultado (`renderGraph` pasa `baseFilteredGraph` a `renderGraphCharts`). En el codigo actual la exclusion **si** alcanza a ambos.

Antes de SPEC-003 no era asi: el dashboard solo re-renderizaba al recibir estado sincronizado si `graphState.activeTab === 'graph'`, condicion que fallaba con frecuencia, de modo que cambiar el checkbox en el sidebar a menudo no repintaba nada. Esa ruta ya se corrigio.

Lo que queda genuinamente en alcance es la **cobertura del heuristico** (`isTestFilePath`, `media/webview.js`):

- Nombres: solo reconoce `test_*.py`, `*_test.py`, `*_tests.py` y `conftest.py`.
- Directorios: solo coincidencia exacta de segmento contra `test`, `tests`, `__tests__`, `spec`, `specs`.

Quedan fuera casos comunes: `tests.py`, `test.py`, `*_spec.py`, y directorios como `testing/`, `unit_tests/`, `integration-tests/`. Un archivo que el usuario considera de test y el heuristico no, sigue apareciendo en grafo y plots, y se lee como si el filtro no funcionara.

Riesgo secundario: `selectGraphNodeFromChart` cae a `graphSnapshot.nodes.find(...)` cuando el nodo no esta en el conjunto filtrado, lo que permite seleccionar un nodo excluido por el filtro.

### 3.3 La profundidad de foco esta fija en 1

`applySelectedNodeFocus` retiene solo las aristas que tocan el nodo seleccionado, y los nodos en el extremo de esas aristas. Es una estrella de radio 1, sin regulacion.

Dos limitaciones:

1. No se puede ampliar el contexto a 2 o 3 saltos para entender una cadena de dependencias.
2. Aun en radio 1, se pierden las aristas **entre vecinos**: solo sobreviven las que tocan el nodo seleccionado, asi que la vecindad se ve como una estrella aunque los vecinos esten acoplados entre si.

### 3.4 El panel de detalle no ayuda a decidir

Hoy `showNodeDetails` muestra ID, Path, Degree, entrantes/salientes, top 5 metricas y el boton Open File. Problemas:

1. **El path domina visualmente** sin aportar: es largo, se corta, y el ID ya identifica el nodo.
2. **El "top 5" se ordena por valor absoluto crudo.** `lineCount` (cientos) siempre le gana a `commentRatio` (0..1). El ranking no informa: muestra que metricas tienen numeros grandes, no cuales son notables para este archivo.
3. **No hay baseline.** Un `cognitiveComplexity: 34` no dice nada sin saber si el promedio del proyecto es 8 o 40.

## 4. Objetivo del Spec

Convertir el grafo en algo navegable y el panel de detalle en algo interpretable: salir del foco con un gesto explicito, regular la profundidad de la vecindad, y leer las metricas del nodo contra la referencia del proyecto.

## 5. Alcance

### 5.1 In scope

- Accion explicita de deseleccion y correccion del registro de listeners.
- Cobertura del heuristico de test files y consistencia de la exclusion.
- Control de profundidad de la vecindad enfocada.
- Rediseno del contenido del panel de detalle de nodo.
- Codificacion visual de la desviacion de cada metrica respecto a la referencia.
- Persistencia del nuevo estado de vista.

### 5.2 Out of scope

- Cambios en la extraccion de metricas o de relaciones.
- Layout del grafo (sigue siendo circular; un layout dirigido por fuerzas es trabajo aparte).
- Nuevos tipos de grafico en la seccion de plots.
- Filtros nuevos mas alla de la cobertura de test files.

## 6. User Stories

1. Como usuario, salgo del foco de un nodo con un boton, sin perder mis filtros.
2. Como usuario, decido cuantos saltos de relacion quiero ver alrededor del nodo seleccionado.
3. Como usuario, al excluir tests dejo de verlos tanto en el grafo como en los plots, sin importar como esten nombrados.
4. Como usuario, veo de un vistazo que metricas de este archivo se salen de lo normal del proyecto y en que direccion.

## 7. Requerimientos Funcionales

### FR-1 Deseleccion explicita

- Boton `Clear selection` en la barra del dashboard, junto a `Fit to screen`.
- Limpia `selectedNodeId` y `selectedEdgeId`, restaura el grafo al conjunto filtrado completo y devuelve el panel de detalle a su estado vacio.
- **No** modifica filtros, zoom ni pan.
- Visible o habilitado solo cuando hay algo seleccionado.
- El click en el fondo se mantiene como atajo, pero registrado una sola vez sobre el elemento SVG, fuera del ciclo de `renderGraph`.

Criterios de aceptacion:

- Con un nodo seleccionado, el boton devuelve el grafo completo filtrado en un click.
- Los filtros activos siguen aplicados despues de deseleccionar.
- Un click en el fondo dispara exactamente un ciclo de deseleccion, sin importar cuantos renders hubo antes.

### FR-2 Exclusion de test files consistente

Ampliar `isTestFilePath` para cubrir:

- Nombres: `test_*.py`, `*_test.py`, `*_tests.py`, `test.py`, `tests.py`, `*_spec.py`, `conftest.py`.
- Directorios: cualquier segmento que sea `test`/`tests`/`spec`/`specs`/`__tests__` o que empiece o termine con `test`/`tests` separado por `_` o `-` (por ejemplo `unit_tests`, `integration-tests`, `testing`).

Ademas:

- El filtro aplica al grafo, a los plots y al calculo de la referencia de FR-5, por construccion: los tres consumen el mismo conjunto base filtrado.
- Un nodo excluido por filtro no puede quedar seleccionado. `selectGraphNodeFromChart` deja de caer al snapshot completo.

Criterios de aceptacion:

- Con la exclusion activa, ningun archivo que coincida con el heuristico aparece como nodo, como barra en los plots ni en la referencia de comparacion.
- El hint del sidebar refleja el conteo con la exclusion aplicada.
- Desactivar la exclusion los devuelve sin recargar el dashboard.

### FR-3 Profundidad de la vecindad

Control deslizante en el dashboard, activo solo con un nodo seleccionado.

- Rango 1..4, mas una posicion `All` que desactiva el foco.
- Valor por defecto 1, que preserva el comportamiento actual.
- Semantica: se retienen los nodos a distancia de grafo `<= d` del seleccionado, tratando las aristas como **no dirigidas**, y **todas** las aristas entre nodos retenidos.

La segunda parte es un cambio de comportamiento deliberado respecto a hoy: en `d = 1` apareceran aristas entre vecinos que actualmente se descartan. Es lo correcto — la vecindad de un nodo incluye como estan acoplados sus vecinos entre si — pero hara que `d = 1` se vea mas denso que antes.

Criterios de aceptacion:

- `d = 1` muestra el nodo, sus vecinos directos y las aristas entre ellos.
- Cada incremento de `d` agrega exactamente el siguiente anillo.
- El recuento de nodos y aristas del status refleja el subgrafo enfocado.
- Cambiar `d` sin seleccion no altera la vista.

### FR-4 Contenido del panel de detalle de nodo

Al seleccionar un nodo se muestra:

1. **ID** del nodo.
2. **Grado**: total, entrante y saliente, y el conteo de relaciones por tipo dentro del subgrafo visible.
3. **Metricas comparadas contra la referencia** (FR-5), ordenadas por magnitud de desviacion descendente, no por valor crudo.
4. Accion `Open File`.

El **path deja de mostrarse** como campo. Sigue disponible como `title` del ID para inspeccion puntual, y es lo que usa `Open File`.

Criterios de aceptacion:

- El panel no muestra el path como linea propia.
- El orden de las metricas responde a cuanto se aleja cada una de la referencia.
- Un nodo externo o no resuelto, sin metricas, muestra un estado vacio explicito en lugar de una lista en blanco.

### FR-5 Codificacion de la desviacion respecto a la referencia

#### 5.1 Definicion de la referencia

La referencia es el conjunto **base filtrado**: todos los nodos que pasan los filtros activos, **sin** aplicar el foco de seleccion. Es el mismo conjunto que alimenta los plots, de modo que panel y plots nunca cuentan historias distintas.

Consecuencia buscada: si el usuario excluye tests, la referencia tambien los excluye. Consecuencia a evitar: la referencia **no** puede reducirse al subgrafo enfocado, o comparariamos el nodo contra sus dos vecinos.

Para cada metrica se calcula sobre ese conjunto la media y la desviacion estandar, y la desviacion normalizada del nodo:

```
z = (valor_nodo - media) / sigma
```

Casos de borde con comportamiento obligatorio:

- `sigma = 0` (todos los archivos tienen el mismo valor): desviacion cero, sin color.
- `n < 3` nodos en la referencia: no se codifica color; se muestran los valores crudos y una nota de que no hay base suficiente.
- Metrica ausente en el nodo: no se lista.

#### 5.2 Polaridad por metrica

La propuesta de origen asume que **por encima del promedio es peor**. Eso es cierto para complejidad, anidamiento, duplicacion o tamano de metodo, y **falso** para `methodCohesion` y `commentRatio`, donde mas alto es mejor. Pintar de rojo un archivo por tener alta cohesion seria una lectura invertida.

Se requiere una tabla de polaridad por metrica con tres valores:

| Polaridad | Significado | Ejemplos |
|---|---|---|
| `higher-is-worse` | desviacion positiva es negativa | `cognitiveComplexity`, `nestingDepth`, `codeDuplicationV2`, `averageMethodSize`, `lineCount` |
| `higher-is-better` | desviacion positiva es positiva | `methodCohesion`, `commentRatio` |
| `neutral` | sin juicio de valor | `classCount`, `objectType` |

Las metricas `neutral` muestran la desviacion sin codificar valencia.

#### 5.3 Escala de color

El trabajo que hace el color es **polaridad respecto a una linea base**, es decir una escala divergente. Las reglas de la escala divergente son:

- **Dos hues opuestos mas un punto medio gris neutro**, con la misma cantidad de pasos por brazo.
- **Nunca un hue en el punto medio.**

La escala propuesta en las notas — verde en el promedio, rojo hacia arriba, verde claro hacia abajo — no cumple:

1. Pone un hue (verde) en el punto medio, que debe leerse como "nada".
2. Usa el mismo hue para el punto medio y para el polo inferior, de modo que "esta en el promedio" y "esta muy por debajo del promedio" se ven casi igual. Esa es justamente la distincion que el panel existe para mostrar.

Escala requerida:

- Par divergente **azul ↔ rojo** (frio/calido, se leen como opuestos).
- Punto medio gris: `#f0efec` en claro, `#383835` en oscuro.
- Brazos con igual numero de pasos, escalonados por lightness monotona.
- Para `higher-is-worse`: brazo rojo hacia arriba, brazo azul hacia abajo. Para `higher-is-better`, invertido. La polaridad decide **que brazo**, la magnitud decide **que paso**.

Validacion obligatoria antes de dar por cerrada la implementacion:

- Ejecutar el validador de paleta contra la superficie real del webview en ambos modos.
- Para una rampa divergente el criterio es monotonia de lightness por brazo, no separacion CVD de adyacentes; correr el validador categorico sobre una rampa divergente falla por diseno y ese fallo no debe "arreglarse".

#### 5.4 El color no puede cargar el significado solo

- Cada fila muestra el valor y la desviacion en texto (por ejemplo `34 · +2.1σ`). Ese numero es a la vez la informacion y el canal de accesibilidad.
- El texto usa tokens de tinta, nunca el color de la serie. El color viaja en una marca (barra o chip) junto a la etiqueta, no en las letras.
- El modo oscuro usa pasos elegidos para la superficie oscura, no una inversion automatica del claro. El webview hereda el tema de VS Code, asi que ambos modos son casos reales.
- Bajo `forced-colors` / alto contraste, la codificacion cae al numero y a un indicador no cromatico.

#### 5.5 Forma

Barra divergente compacta por metrica, anclada en el promedio, con la marca creciendo a izquierda o derecha segun el signo.

Restriccion conocida: la columna de detalle mide 180px (`media/styles.css`, `.graph-layout`), insuficiente para una barra divergente legible con etiqueta y numero. Ensanchar esa columna, o adoptar una disposicion de dos lineas por metrica, es parte de este trabajo.

Criterios de aceptacion:

- El punto medio de la escala es gris neutro, no un hue.
- Los dos extremos usan hues opuestos.
- Una metrica `higher-is-better` por encima del promedio no se pinta con el color de alarma.
- Cada fila es legible sin color: valor y desviacion estan en texto.
- La escala se valido en modo claro y oscuro contra la superficie real.

### FR-6 Persistencia del estado nuevo

`GraphViewState` incorpora `focusDepth`. Se persiste y sincroniza como el resto del estado (SPEC-003 FR-4), y se restaura al reabrir el dashboard.

Criterios de aceptacion:

- La profundidad elegida sobrevive al cierre y reapertura del dashboard.
- Un `focusDepth` fuera de rango en el estado almacenado se normaliza al valor por defecto sin error.

## 8. Requerimientos No Funcionales

### NFR-1 Performance

- El calculo de la vecindad es un BFS acotado por `focusDepth`; debe ejecutarse en el mismo presupuesto de re-render de SPEC-002 (<= 300 ms para 200 nodos / 1000 aristas).
- Las estadisticas de referencia se calculan una vez por conjunto base filtrado y se reutilizan para todas las metricas del panel, no una pasada por metrica.
- Con `All` o profundidades altas el subgrafo tiende al grafo completo; aplica el limite de nodos vigente y debe informarse el truncado, no aplicarse en silencio.

### NFR-2 Accesibilidad

- Ninguna informacion se transmite solo por color (FR-5.4).
- El slider es operable por teclado y expone su valor como texto.

### NFR-3 No regresion sobre SPEC-003

- Los controles nuevos del dashboard son de exploracion, no de filtrado: los filtros siguen viviendo en el sidebar.
- La deseleccion y la profundidad se propagan por el mismo canal `graphViewStateSynced`, sin rutas paralelas.

### NFR-4 Observabilidad

- `graphSelectionCleared`
- `graphFocusDepthChanged depth=<n>`
- `graphBaselineComputed metric=<name> n=<n> mean=<m> sigma=<s>`

## 9. Contratos de Datos

### 9.1 Estado de vista

```ts
interface GraphViewState {
  relationTypes?: Array<'IMPORTS' | 'EXTENDS'>;
  minMetricName?: string;
  minMetricValue?: number;
  searchText?: string;
  excludeTestFiles?: boolean;
  selectedNodeId?: string;
  focusDepth?: number;   // 1..4, o 0 para "All" (sin foco)
  zoom?: number;
  panX?: number;
  panY?: number;
}
```

### 9.2 Referencia y desviacion

```ts
interface MetricBaseline {
  metricName: string;
  n: number;
  mean: number;
  sigma: number;
}

type MetricPolarity = 'higher-is-worse' | 'higher-is-better' | 'neutral';

interface MetricDeviation {
  metricName: string;
  value: number;
  z: number;                  // 0 cuando sigma es 0
  polarity: MetricPolarity;
  colorable: boolean;         // false si n < 3 o sigma = 0
}
```

## 10. Arquitectura y Plan de Componentes

### 10.1 Nuevos componentes

1. `media/graph-baseline.js` o modulo equivalente dentro de `media/webview.js`
   - Calcula `MetricBaseline` por metrica sobre el conjunto base filtrado y deriva `MetricDeviation`.

2. Tabla de polaridad por metrica
   - Debe vivir junto al catalogo de metricas, no en el cliente, para que agregar una metrica obligue a declarar su polaridad. Candidato natural: una propiedad en el contrato `Metric` (`src/metrics/Metric.ts`), propagada al snapshot del grafo.

### 10.2 Cambios en existentes

1. `media/webview.js`
   - `applySelectedNodeFocus` pasa a BFS por profundidad con aristas entre nodos retenidos.
   - Registro del listener de fondo fuera de `renderGraph`.
   - `showNodeDetails` reescrito contra el nuevo contenido.
   - `isTestFilePath` con cobertura ampliada.
   - `selectGraphNodeFromChart` sin fallback al snapshot completo.

2. `media/template.html`
   - Boton `Clear selection` y slider de profundidad en la barra del dashboard.

3. `media/styles.css`
   - Ancho de la columna de detalle y estilos de la barra divergente, con variables por modo.

4. `src/workspace/storage/GraphViewStateStorage.ts`
   - `focusDepth` en el contrato y normalizacion al cargar.

## 11. Plan de Implementacion

### Phase 1 - Navegacion

- Boton `Clear selection` y correccion del listener de fondo.
- Cobertura ampliada de test files y bloqueo de seleccion de nodos filtrados.

DoD: se entra y se sale del foco sin efectos colaterales; la exclusion no deja escapes.

### Phase 2 - Profundidad

- BFS por `focusDepth`, slider, persistencia y sincronizacion.
- Aristas entre nodos retenidos.

DoD: cada incremento agrega exactamente un anillo y el estado sobrevive a reaperturas.

### Phase 3 - Panel de detalle

- Nuevo contenido, calculo de referencia y ordenamiento por desviacion.
- Sin color todavia: valores y desviaciones en texto.

DoD: el panel es legible e informativo en monocromo.

### Phase 4 - Codificacion de color

- Tabla de polaridad, escala divergente, modo claro y oscuro, `forced-colors`.
- Validacion de la escala contra la superficie real.

DoD: la escala pasa la validacion en ambos modos y ninguna metrica queda mal valorada por polaridad.

Que Phase 3 entregue el panel sin color es deliberado: obliga a que la informacion viva en el texto y deja el color como refuerzo, que es el orden correcto.

## 12. Estrategia de Testing

### 12.1 Unit

- BFS de vecindad para profundidades 1..4 y `All`, incluyendo aristas entre vecinos.
- `isTestFilePath` sobre una tabla de casos positivos y negativos, con los que hoy fallan.
- Calculo de referencia: media, sigma, y los bordes `sigma = 0` y `n < 3`.
- Ordenamiento por magnitud de desviacion frente al orden por valor crudo.
- Aplicacion de polaridad: una metrica `higher-is-better` sobre el promedio no cae en el brazo de alarma.
- Normalizacion de `focusDepth` fuera de rango.

### 12.2 Integration

- Seleccionar, cambiar profundidad, deseleccionar: los filtros sobreviven.
- Excluir tests con un nodo seleccionado que es un test.
- Estado restaurado al reabrir el dashboard.

### 12.3 Visual

- Escala divergente en claro y oscuro sobre la superficie real del webview.
- Panel legible en monocromo y bajo `forced-colors`.
- Columna de detalle sin desbordes con nombres de metrica largos.

## 13. Riesgos y Mitigaciones

1. Profundidades altas degradan el render.
   - Mitigacion: limite de nodos vigente, con aviso explicito de truncado.

2. La tabla de polaridad queda incompleta al agregar metricas.
   - Mitigacion: declararla en el contrato `Metric`, de modo que una metrica nueva sin polaridad sea visible en compilacion o caiga a `neutral` por defecto.

3. La media y sigma son fragiles en distribuciones sesgadas, y varias metricas lo son (`lineCount` sobre todo).
   - Mitigacion: bordes definidos en FR-5.1 y decision abierta sobre mediana/IQR.

4. `d = 1` se vera mas denso que hoy por las aristas entre vecinos.
   - Mitigacion: es el cambio buscado; documentarlo en el CHANGELOG para que no se lea como regresion.

## 14. Criterios de Aceptacion (Measurable)

1. Un boton devuelve el grafo completo filtrado sin tocar filtros, zoom ni pan.
2. Un click en el fondo dispara un solo ciclo de deseleccion tras cualquier numero de renders.
3. Con la exclusion activa, ningun archivo de test aparece en grafo, plots ni referencia, incluyendo los nombres que hoy escapan al heuristico.
4. El slider recorre 1..4 y `All`, y cada paso agrega exactamente un anillo.
5. En `d = 1` se ven las aristas entre vecinos.
6. El panel de detalle no muestra el path como campo.
7. Las metricas se ordenan por magnitud de desviacion.
8. El punto medio de la escala de color es gris neutro y los polos son hues opuestos.
9. Una metrica `higher-is-better` por encima del promedio no se pinta como alarma.
10. Toda fila es interpretable sin color.
11. `focusDepth` se restaura al reabrir el dashboard.

## 15. Decisiones Abiertas

1. **Media/sigma frente a mediana/IQR.** Las notas piden "promedio", y el spec lo toma literal. Las distribuciones de metricas de codigo son marcadamente sesgadas a la derecha, y `computeSelectedMetricStats` ya calcula cuartiles y vallas IQR para los plots de outliers. Usar mediana y IQR daria una referencia mas robusta y coherente con lo que los plots ya muestran. Recomendacion: evaluarlo en Phase 3, cuando el panel este en texto y el cambio sea barato.
2. Rango maximo del slider: 4 es una propuesta. Depende de que tan profundas sean las cadenas reales de imports.
3. Si `All` debe ser una posicion del slider o un boton aparte.
4. Si la barra divergente debe compartir componente con los plots del dashboard o ser propia del panel.
5. Si el panel debe fijar la escala por metrica o normalizarla para que todas las filas sean comparables entre si.

## 16. Siguiente Paso Recomendado

Phase 1. Son dos correcciones acotadas —un boton y un listener mal registrado— mas la cobertura del heuristico, y quita la friccion que hoy hace incomodo explorar el grafo. Las fases 2 a 4 dependen de tener una navegacion en la que entrar y salir del foco no cueste nada.

---

## Anexo A: Notas originales

Notas de partida que originaron este spec, conservadas sin editar:

> we need to have a button that unselect the node and show everything again
> when exclude text files is selected all the ftest files needs to be hiden from the graph and the plots
> i want to have a slider to choose the dept of relations of the selected node
>
> in details section when i select a node , the information needs to be :
>
> ID
> hide the path
> show the metrics comparing with the average of the application , and more far top from the average more red , more close to average more green , more far to bottom more ligther green
