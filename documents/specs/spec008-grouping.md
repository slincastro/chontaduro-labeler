# SPEC-008: Agrupamiento del Grafo por Jerarquia de Directorios

## 1. Control del Documento

- Spec ID: SPEC-008
- Nombre: Agrupamiento del Grafo por Jerarquia de Directorios
- Estado: Draft para implementacion
- Dependencias: SPEC-005 (Navegacion y Lectura), SPEC-006 (Layout Semantico), SPEC-007 (Tamano y Color)
- Target release: V2.7
- Owner: Chontaduro Labeler maintainers

## 2. Contexto

El grafo dibuja un nodo por archivo. En un repositorio real eso son cientos de nodos, y aun con filtros, profundidad de foco y layout semantico, la unidad de lectura sigue siendo el archivo: no hay forma de preguntarle al grafo "que paquetes dependen de que paquetes".

Todo lo construido hasta ahora opera sobre el conjunto de nodos visibles, sin asumir que un nodo sea un archivo:

- SPEC-005 calcula referencia y desviaciones sobre el conjunto filtrado.
- SPEC-006 clasifica roles por **ruta** y posiciona por afinidad.
- SPEC-007 deriva tamano de `lineCount` y color del score de anomalia.
- Los plots consumen el mismo conjunto filtrado.

Esa propiedad es la que hace barato este spec: si el agrupamiento se aplica como una transformacion del grafo filtrado, todo lo demas sigue funcionando sin enterarse.

## 3. Problema

1. **No hay lectura por encima del archivo.** El acoplamiento entre paquetes existe en los datos pero no se puede ver.
2. **El volumen tapa la estructura.** A partir de unos cientos de nodos el dibujo deja de responder preguntas aunque sea tecnicamente legible.
3. **No hay forma de acercarse ni alejarse conceptualmente.** El zoom cambia el tamano, no el nivel de detalle.

## 4. Objetivo del Spec

Un control de nivel de agrupamiento que colapse el grafo por jerarquia de directorios, conservando metricas, relaciones, filtros, color y plots, de modo que el usuario pueda subir de archivo a carpeta a paquete y volver.

## 5. Alcance

### 5.1 In scope

- Nivel de agrupamiento por jerarquia de directorios, con slider.
- Agregacion de metricas segun la naturaleza de cada una.
- Agregacion de relaciones, con peso y acoplamiento interno.
- Forma distinta para los nodos agregados.
- Filtros, color, tamano, layout y plots operando sobre el grafo agrupado.
- Panel de detalle de un grupo.
- Persistencia del nivel.

### 5.2 Out of scope

- Agrupar por criterios que no sean la jerarquia fisica (por rol de SPEC-006, por lenguaje, por autor).
- Expandir o colapsar grupos individualmente. El nivel es global.
- Navegar al interior de un grupo con doble click (drill-down).
- Encoding visual del peso de las aristas.
- Cambiar como el analisis persiste el snapshot: el agrupamiento es una transformacion de vista.

## 6. Modelo Conceptual

### 6.1 El nivel se cuenta desde la raiz, no desde el archivo

Para `app/services/orders/handler.py` hay dos maneras de definir "subir un nivel":

| | Nivel 1 | Nivel 2 |
|---|---|---|
| Conservando segmentos desde la raiz | `app` | `app/services` |
| Descartando segmentos desde el archivo | `app/services/orders` | `app/services` |

Se adopta la primera. La segunda produce agrupaciones incoherentes entre archivos de distinta profundidad: en nivel 1, `app/main.py` daria el grupo `app` mientras `app/services/orders/handler.py` daria `app/services/orders`, o sea dos grupos que no estan al mismo nivel conceptual. Contando desde la raiz, todo lo que vive bajo `app/services` cae junto sin importar cuan profundo este.

Definicion:

- **Nivel 0**: sin agrupar. Un nodo por archivo. Es el comportamiento actual.
- **Nivel N >= 1**: el grupo es el prefijo de los primeros `raiz comun + N` segmentos de directorio de la ruta, con la raiz comun definida en §6.1.1.
- Un archivo cuyo directorio tiene menos segmentos que eso se agrupa por su directorio completo.
- Un archivo en la raiz del workspace cae en un grupo unico, rotulado como raiz.
- Los nodos `external:` y `unresolved:` no tienen ruta de workspace: en cualquier nivel `>= 1` colapsan en un unico grupo externo.

### 6.1.1 La raiz comun no cuenta como nivel

Contar desde la raiz del filesystem tiene un problema que solo aparece con repos reales: casi ninguno tiene el codigo en la raiz. En un proyecto cuyo codigo vive entero bajo `backend/app/`, el nivel 1 da un unico grupo `backend` con todo adentro y el nivel 2 da un unico grupo `backend/app`. Los dos primeros niveles del slider se gastan sin separar nada, y el usuario tiene que atravesarlos para llegar a lo que le interesa: `api`, `routers`, `services`, los modulos.

Esos segmentos iniciales no son una decision de diseno del proyecto —son el lugar donde quedo montado— asi que no deberian consumir niveles. Se define:

> **Raiz comun**: la cantidad de segmentos iniciales de directorio que, contados desde la raiz, **producen un unico grupo** para todos los nodos del workspace. Los niveles se cuentan a partir de ahi.

Sobre la eleccion de la definicion. La alternativa era comprimir mientras hubiera una sola **carpeta** hija, ignorando los archivos que viven en el camino. Es mas agresiva: en un `backend/` con cuarenta archivos sueltos y un solo `app/`, saltaria por encima de `backend` y dejaria esos cuarenta archivos en un grupo al que el slider ya no llega. La definicion adoptada se detiene ahi, y a cambio da dos propiedades que valen mas que la agresividad:

1. **El nivel 1 siempre separa.** Si el conjunto admite mas de un grupo, el nivel 1 los produce. Es exactamente el defecto que origino esta seccion, eliminado por construccion y no por heuristica.
2. **Ningun archivo queda por encima del recorte.** Un archivo mas superficial que la raiz comun no puede existir, porque su sola presencia habria detenido el recorte antes.

Consecuencias que hay que fijar:

- **El id del grupo conserva la ruta completa** (`backend/app/api`, no `api`). Es una ruta real: la clasificacion de roles de SPEC-006 se evalua sobre sus segmentos y el panel de detalle la muestra. El recorte afecta la aritmetica del nivel, no la identidad.
- **El rotulo de desempate es relativo a la raiz comun.** Dos carpetas `models` en distintas ramas muestran `api/v1/models` y `workers/models`, sin arrastrar el prefijo que comparten con todo el resto.
- **La raiz comun se calcula sobre el snapshot completo, nunca sobre el conjunto filtrado.** Es una propiedad del proyecto. Derivarla de lo filtrado haria que ocultar los tests corriera la raiz y cambiara en silencio el significado de cada nivel y, con el, todos los ids de grupo.
- **Un archivo suelto en la raiz del workspace desactiva el recorte.** Correcto: ahi la raiz si distingue, y `setup.py` genuinamente no es parte de `backend/`.
- **Niveles utiles = profundidad maxima − raiz comun.** Un workspace de una sola carpeta da 0 y el control se oculta: no hay nada por lo que agrupar. Antes ofrecia un nivel que producia un solo grupo.

### 6.2 El agrupamiento es una transformacion, no un modo

El pipeline queda:

```
snapshot -> filtros -> AGRUPAMIENTO -> baseline / color / tamano / layout / foco / plots / detalle
```

Insertado en ese punto, ningun componente aguas abajo necesita saber que existe el agrupamiento: recibe un grafo de nodos y aristas como siempre. En particular la clasificacion de roles de SPEC-006 sigue funcionando tal cual, porque el id de un grupo **es** una ruta y los patrones de rol se evaluan sobre segmentos de ruta.

Consecuencia de orden que hay que fijar: **primero se filtra, despues se agrupa**. Excluir tests y luego agrupar da el tamano real de cada carpeta sin sus tests; agrupar y luego filtrar no podria hacerlo, porque el grupo ya habria absorbido los archivos de test.

### 6.3 Agregar metricas: promediar no siempre es lo correcto

Las notas piden el promedio de las metricas. El promedio es correcto para algunas y equivocado para otras, y la diferencia es de tipo, no de gusto:

| Naturaleza | Que significa | Agregacion | Ejemplos |
|---|---|---|---|
| **Extensiva** | escala con la cantidad de codigo | **suma** | `lineCount`, `ifCount`, `loopCount`, `methodCount`, `classCount`, `commentLineCount`, `usingCount`, `lambdaCount`, `constructorCount`, `getterSetterCount`, `cognitiveComplexity` |
| **Intensiva** | ya viene normalizada | **promedio** | `commentRatio`, `methodCohesion`, `averageMethodSize`, `codeDuplication` |
| **De pico** | es un maximo del archivo | **maximo** | `nestingDepth` |
| **No agregable** | no es una magnitud | **ninguna** | `objectType` (codigo de tipo), `singleResponsibility` |

Promediar `lineCount` diria "el archivo promedio de esta carpeta tiene 200 lineas", que no es lo que uno quiere saber de una carpeta; sumar dice "esta carpeta tiene 10.000 lineas", que si. Al reves, sumar `commentRatio` daria un numero sin significado.

Esto obliga a un dato nuevo por metrica, igual que la polaridad de SPEC-005: la **naturaleza de agregacion**, declarada en el contrato `Metric` para que agregar una metrica obligue a decidirla, y propagada al webview junto con la polaridad.

### 6.4 El color de un grupo no puede decir "esta carpeta es grande"

Si el score de anomalia usara las metricas extensivas ya sumadas, una carpeta con muchos archivos acumularia desviacion en todas ellas a la vez y saldria roja por tener mucho codigo. Seria el mismo problema que SPEC-007 resolvio al sacar `lineCount` del score, pero amplificado y en todas las metricas de conteo.

Por eso el agrupamiento produce **dos vistas de cada metrica**:

- **Agregada** segun §6.3, para mostrar en el panel de detalle y para el canal de tamano.
- **Por archivo**, dividiendo las extensivas por la cantidad de archivos del grupo, para el score de anomalia.

Con eso se mantiene la separacion de canales de SPEC-007 tambien a nivel de grupo: el tamano dice cuanto codigo hay en la carpeta, el color dice que tan sano es el archivo tipico de esa carpeta.

### 6.5 Forma: el circulo es un archivo, el cuadrado es un agregado

Los grupos se dibujan como cuadrados y los archivos siguen siendo circulos. Asi la forma comunica "esto no es un archivo, es un conjunto", y en nivel 0 el dibujo es identico al actual.

Detalle que hay que respetar: SPEC-007 mapea `lineCount` al **area**. Un cuadrado de lado `2r` tiene area `4r²` frente a `πr² ≈ 3.14r²` de un circulo de radio `r`, o sea que usar el radio como medio lado haria ver los grupos un 27% mas grandes de lo que su valor indica. El lado se deriva de la misma area:

```
lado = r * sqrt(PI)   ~ 1.772 * r
```

## 7. Requerimientos Funcionales

### FR-1 Control de nivel

- Slider en la barra del dashboard, junto a `Depth` y `View 2.0`.
- Rango de 0 a la profundidad maxima del conjunto filtrado **menos la raiz comun** (§6.1.1), con un tope duro documentado.
- Valor por defecto 0, que preserva el comportamiento actual.
- La etiqueta muestra el nivel y cuantos grupos produce, para que el usuario vea el efecto antes de soltar.

**El numero del nivel y la direccion del slider no coinciden, y hay que cuidarlo.** El nivel cuenta segmentos desde la raiz comun (§6.1, §6.1.1), asi que un nivel **mas bajo** es el mas grueso: en un proyecto bajo `backend/app/`, el nivel 1 es `backend/app/services` y el nivel 2 `backend/app/services/orders`. Ordenados de fino a grueso, los estados son:

```
archivos (0)  →  N segmentos  →  ...  →  2 segmentos  →  1 segmento
   mas fino                                                mas grueso
```

El slider debe presentarlos en ese orden para que moverlo en una direccion signifique siempre "mas agrupamiento", igual que el `All` de SPEC-005 se ubico en el extremo inclusivo aunque su valor almacenado sea 0. El valor persistido sigue siendo la cantidad de segmentos; la inversion es solo de presentacion.

Criterios de aceptacion:

- En nivel 0 el grafo es identico al actual.
- Ningun nivel produce mas nodos que archivos hay.
- Conservar mas segmentos nunca fusiona grupos: la particion se refina, no se mezcla.
- Mover el slider hacia el lado "mas agrupamiento" nunca aumenta la cantidad de nodos.
- El maximo del slider no produce un nivel vacio ni un unico grupo trivial salvo que el workspace realmente sea plano.
- El extremo mas grueso del slider produce mas de un grupo siempre que el conjunto admita mas de uno (§6.1.1), y el control se oculta cuando no lo admite.

### FR-2 Agrupamiento de nodos

- Clave de grupo segun §6.1, calculada sobre el conjunto **ya filtrado**, con la raiz comun tomada del snapshot **sin filtrar** (§6.1.1).
- Cada grupo expone: id (la ruta del prefijo), rotulo, cantidad de archivos, metricas agregadas y metricas por archivo.
- Rotulo: el ultimo segmento de la ruta. Si dos grupos visibles comparten ese ultimo segmento, ambos pasan a mostrar su ruta relativa a la raiz comun.

Criterios de aceptacion:

- Dos archivos bajo el mismo prefijo caen en el mismo grupo, sin importar su profundidad.
- Un archivo en la raiz cae en el grupo raiz, rotulado de forma explicita.
- Los nodos externos y no resueltos caen en un unico grupo externo.
- La cantidad de archivos de un grupo coincide con los nodos filtrados que lo componen.

### FR-3 Agregacion de metricas

- Cada metrica se agrega segun su naturaleza declarada (§6.3).
- Las metricas `none` no aparecen en un nodo agrupado: no se muestran ni entran en ningun calculo.
- Se calcula ademas la version por archivo de las extensivas, para el score (§6.4).

Criterios de aceptacion:

- `lineCount` de un grupo es la suma de sus archivos.
- `commentRatio` de un grupo es el promedio de sus archivos.
- `nestingDepth` de un grupo es el maximo de sus archivos.
- `objectType` no aparece en un grupo.
- Un grupo de un solo archivo tiene, en las metricas intensivas y de pico, exactamente los valores de ese archivo.

### FR-4 Agregacion de relaciones

- Una arista entre dos archivos de **grupos distintos** se convierte en una arista entre esos grupos.
- Varias aristas entre el mismo par de grupos colapsan en una sola, con un `weight` igual a la cantidad de aristas originales.
- Una arista entre dos archivos del **mismo grupo** no se dibuja: se cuenta en el grupo como `internalEdges`.
- El tipo de relacion se conserva: dos grupos pueden estar unidos por una arista `IMPORTS` y otra `EXTENDS`.

Criterios de aceptacion:

- El grafo agrupado no tiene bucles sobre un mismo nodo.
- La suma de `weight` de las aristas entre grupos mas la suma de `internalEdges` iguala la cantidad de aristas filtradas.
- `inDegree` y `outDegree` de un grupo se recalculan sobre las aristas agrupadas.

### FR-5 Todo lo aguas abajo opera sobre el grafo agrupado

Sin cambios de comportamiento propios, por construccion (§6.2):

- Referencia y desviaciones de SPEC-005 se calculan entre grupos.
- El score y las bandas de SPEC-007 colorean grupos.
- El tamano usa la metrica agregada.
- El layout semantico de SPEC-006 clasifica el rol del grupo por su ruta.
- El foco por profundidad opera sobre las aristas agrupadas.
- Los plots grafican la distribucion **entre grupos**.

Criterios de aceptacion:

- Al subir de nivel, los plots pasan a mostrar tantos puntos como grupos haya.
- Un grupo cuyo prefijo es `app/api` se clasifica como `entrypoint` en View 2.0.
- El color de un grupo responde a la salud de sus archivos, no a su tamano (§6.4).

### FR-6 Forma de los nodos agregados

- Nivel 0: circulos, como hoy.
- Nivel >= 1: cuadrados, con lado derivado del area segun §6.5.
- El grupo externo conserva el estilo de externo.
- Seleccion y bandas de color se aplican igual que a los circulos: borde para la seleccion, relleno para la banda.

Criterios de aceptacion:

- Un grupo y un archivo con el mismo valor de tamano ocupan la misma area en pantalla.
- La leyenda explica que el cuadrado es un grupo y el circulo un archivo.

### FR-7 Panel de detalle de un grupo

Al seleccionar un grupo se muestra:

- Ruta del grupo y cantidad de archivos.
- Grado y relaciones por tipo, con el peso agregado.
- Acoplamiento interno (`internalEdges`).
- Metricas agregadas comparadas contra la referencia entre grupos, con la misma barra divergente de SPEC-005.
- Score y banda.

`Open File` no aplica a un grupo. En su lugar se muestra la lista de archivos que lo componen, acotada, con la cantidad total.

Criterios de aceptacion:

- El panel de un grupo no ofrece `Open File`.
- La lista de archivos permite identificar que hay dentro sin salir del dashboard.
- Un grupo sin referencia suficiente lo dice, igual que un archivo.

### FR-8 Persistencia

`GraphViewState` incorpora `groupingLevel`, persistido y sincronizado por el canal de SPEC-003 FR-4. Un valor invalido o fuera de rango se normaliza a 0.

Criterios de aceptacion:

- El nivel sobrevive al cierre y reapertura del dashboard.
- Un nivel mayor a la profundidad disponible no rompe el render: se comporta como el maximo util.

### FR-9 Continuidad de la seleccion al cambiar de nivel

Al subir de nivel, el nodo seleccionado deja de existir como tal.

- Si habia un archivo seleccionado, la seleccion pasa al grupo que lo contiene.
- Al bajar a nivel 0, la seleccion de un grupo se descarta.

Criterios de aceptacion:

- Subir de nivel con un archivo seleccionado deja seleccionado su grupo, no nada.
- Bajar de nivel no deja seleccionado un id que ya no existe.

## 8. Requerimientos No Funcionales

### NFR-1 Performance

- El agrupamiento es una pasada sobre nodos y aristas con `Map`: O(V+E).
- Memoizado por (conjunto de nodos, conjunto de aristas, nivel), como el layout de SPEC-006.
- Objetivo: sin costo perceptible sobre el presupuesto vigente (<= 300 ms para 200 nodos / 1000 aristas). Al subir de nivel el trabajo aguas abajo **disminuye**, porque hay menos nodos.

### NFR-2 Determinismo

- El mismo conjunto y nivel producen los mismos grupos, con los mismos ids y los mismos agregados.
- El orden de iteracion no afecta sumas ni promedios mas alla del redondeo de punto flotante; los miembros se recorren en orden de id.

### NFR-3 No regresion

- Nivel 0 es identico al comportamiento actual, incluidos forma, tamano, color, layout y plots.
- Ningun componente aguas abajo cambia su contrato: siguen recibiendo nodos y aristas.

### NFR-4 Observabilidad

- `graphGroupingLevelChanged level=<n>`
- `graphGrouped level=<n> rootDepth=<n> files=<n> groups=<n> internalEdges=<n> droppedEdges=<n>`

`rootDepth` esta en la traza porque sin el la linea es ambigua: el mismo `level=1` significa carpetas distintas en dos proyectos con raices de distinta profundidad.

## 9. Contratos de Datos

### 9.1 Estado de vista

```ts
interface GraphViewState {
  // ...campos existentes
  groupingLevel?: number;   // 0 = sin agrupar
}
```

### 9.2 Contrato de metrica

```ts
type MetricAggregation = 'sum' | 'average' | 'max' | 'none';

interface Metric {
  // ...campos existentes
  polarity: MetricPolarity;
  aggregation: MetricAggregation;   // requerido, por la misma razon que polarity
}
```

Se propaga al webview junto a `metricPolarity`, en el mensaje `workspaceGraphLoaded`.

### 9.3 Nodo agrupado

```ts
interface GroupedNode {
  id: string;                             // ruta del prefijo, o el id del grupo externo
  label: string;
  filePath: string;                       // igual a id; mantiene el contrato de GraphNode
  isGroup: true;
  fileCount: number;
  memberIds: string[];                    // ordenados por id
  metrics: Record<string, number>;        // agregadas segun §6.3
  metricsPerFile: Record<string, number>; // extensivas divididas por fileCount
  internalEdges: number;
  inDegree: number;
  outDegree: number;
  isIsolated: boolean;
}

interface GroupedEdge {
  id: string;
  source: string;
  target: string;
  relationType: 'IMPORTS' | 'EXTENDS';
  weight: number;
}
```

## 10. Arquitectura y Plan de Componentes

### 10.1 Nuevos componentes

1. `media/graph-grouping.js`
   - Modulo puro con el mismo shim que los otros tres.
   - Clave de grupo, agregacion de nodos y aristas, normalizacion del nivel, memoizacion.

### 10.2 Cambios en existentes

1. `src/metrics/Metric.ts` y las 31 metricas
   - Campo `aggregation` requerido.

2. `src/metrics/MetricRegistry.ts` / `MetricFactory.ts`
   - `getMetricAggregations()`, en espejo de `getMetricPolarities()`.

3. `src/extension.ts`
   - Enviar `metricAggregation` con el snapshot.

4. `media/webview.js`
   - Aplicar el agrupamiento entre el filtrado y todo lo demas.
   - Slider, continuidad de seleccion, detalle de grupo.

5. `media/graph-encoding.js`
   - Usar `metricsPerFile` para el score cuando el nodo es un grupo.
   - Lado del cuadrado a partir del area.

6. `media/template.html`, `media/styles.css`
   - Slider, forma cuadrada, leyenda de forma.

7. `src/workspace/storage/GraphViewStateStorage.ts`
   - `groupingLevel`.

## 11. Plan de Implementacion

### Phase 1 - Agrupamiento puro

- Clave de grupo, agregacion de nodos y aristas, normalizacion del nivel.
- Campo `aggregation` en el contrato de metrica y su propagacion.

DoD: el grafo agrupado es verificable sin dibujar nada.

### Phase 2 - Integracion en el pipeline

- Insertar la transformacion despues del filtrado.
- Slider, persistencia, continuidad de seleccion.
- Score sobre `metricsPerFile`.

DoD: subir de nivel colapsa el grafo y todo lo aguas abajo lo sigue.

### Phase 3 - Presentacion

- Cuadrados con lado por area, leyenda de forma, panel de detalle de grupo.

DoD: se distingue de un vistazo un grupo de un archivo, y el detalle dice que hay dentro.

## 12. Estrategia de Testing

### 12.1 Unit

- Clave de grupo por nivel, incluyendo archivos mas someros que el nivel y archivos en la raiz.
- Nodos externos colapsando en un unico grupo.
- Agregacion por naturaleza: suma, promedio, maximo y exclusion de `none`.
- `metricsPerFile` frente a metricas agregadas.
- Aristas: colapso con peso, descarte de intra-grupo con conteo, conservacion del tipo, grados recalculados.
- Conservacion: peso total mas internas igual al total filtrado.
- Nivel invalido o fuera de rango normalizado.
- Determinismo con el orden de entrada alterado.
- Grupo de un solo archivo equivalente al archivo.
- Lado del cuadrado con la misma area que el circulo equivalente.

### 12.2 Integration

- Filtrar y despues agrupar da distinto —y correcto— que agrupar y despues filtrar.
- Subir de nivel con seleccion activa mantiene la seleccion en el grupo.
- Los plots pasan a graficar grupos.
- Un grupo bajo `app/api` se clasifica `entrypoint` en View 2.0.
- Nivel restaurado al reabrir el dashboard.

### 12.3 Visual

- Niveles 0 a 3 sobre un repo Python real.
- Cuadrado y circulo del mismo valor ocupando la misma area.
- Leyenda de forma legible.

## 13. Riesgos y Mitigaciones

1. **El color de los grupos termina diciendo "carpeta grande".**
   - Mitigacion: §6.4, score sobre metricas por archivo. Es el riesgo principal y esta resuelto por diseno, pero conviene verificarlo con datos reales al terminar la Phase 2.
2. **La agregacion queda mal declarada al agregar una metrica.**
   - Mitigacion: campo requerido en el contrato, igual que `polarity`.
3. **El rotulo de un grupo es ambiguo** (`handlers` aparece en tres arboles).
   - Mitigacion: FR-2, ruta completa cuando el ultimo segmento se repite entre grupos visibles.
4. **Los grupos ocultan el acoplamiento interno**, que es informacion util para decidir si una carpeta esta bien delimitada.
   - Mitigacion: `internalEdges` en el nodo y en el panel de detalle. Encoding visual queda como decision abierta.
5. **Un nivel intermedio puede no existir** en repos con arboles de profundidad muy dispar.
   - Mitigacion: los archivos mas someros se agrupan por su directorio completo, y el slider se acota a la profundidad presente.

## 14. Criterios de Aceptacion (Measurable)

1. Nivel 0 produce un grafo identico al actual.
2. Ningun nivel produce mas nodos que archivos hay, y conservar mas segmentos nunca fusiona grupos.
3. Dos archivos bajo el mismo prefijo caen en el mismo grupo, con distinta profundidad.
4. `lineCount` de un grupo es la suma; `commentRatio`, el promedio; `nestingDepth`, el maximo.
5. `objectType` no aparece en ningun grupo.
6. El grafo agrupado no tiene bucles.
7. Peso total de aristas entre grupos mas internas iguala el total filtrado.
8. Excluir tests y luego agrupar da grupos sin archivos de test.
9. El color de un grupo no sube de banda solo por tener muchos archivos.
10. Un cuadrado y un circulo del mismo valor ocupan la misma area.
11. El panel de un grupo lista sus archivos y no ofrece `Open File`.
12. Subir de nivel con un archivo seleccionado deja seleccionado su grupo.
13. El nivel se restaura al reabrir el dashboard.
14. Los plots muestran tantos puntos como grupos.

## 15. Decisiones Abiertas

1. **Encoding del peso de las aristas.** Con grupos, el peso pasa a ser informacion de primer orden —cuantos imports cruzan entre dos paquetes— y hoy no se ve. El grosor de linea es el canal natural. Queda fuera del alcance de este spec para no mezclarlo, pero es el siguiente candidato.
2. Si el acoplamiento interno merece encoding visual (por ejemplo un borde mas grueso en el cuadrado) o alcanza con el panel de detalle.
3. Tope duro del slider. Propuesta: 6 niveles, que cubre arboles razonables sin dejar el control inutilizable.
4. Si conviene un modo "profundidad automatica" que elija el nivel con mejor relacion entre cantidad de grupos y legibilidad, en lugar de que el usuario tantee.
5. Si `singleResponsibility` deberia agregarse como promedio en lugar de quedar excluida. Es un 0/1 por archivo, asi que su promedio seria "proporcion de archivos que cumplen SRP", que es interpretable. Se deja fuera en V1 porque hoy esa metrica no llega al snapshot del grafo.
6. Si al bajar de nivel conviene descartar la seleccion (lo especificado) o seleccionar todos los archivos del grupo que estaba seleccionado.

## 16. Siguiente Paso Recomendado

Phase 1. El agrupamiento es logica pura y verificable en aislamiento, y la propiedad de conservacion —peso agregado mas aristas internas igual al total— es una red de seguridad fuerte contra errores silenciosos de agregacion. Ademas obliga a declarar la naturaleza de agregacion de cada metrica, que es la decision de la que dependen las otras dos fases.

---

## Anexo A: Notas originales

Notas de partida que originaron este spec, conservadas sin editar:

> ahora quiero agrupar los nodos en grupos mas grandes
>
> debemos definir un nivel de grouping, creo que el fisico deberia ser la forma
>
> ej , el mas profundo es por archivo , de ahi por carpeta , de ahi se sube un directorio
> muestra el average de metrics igualmente , las relaciones , se filtra por el filter
> se muestran las graficas en los plots basados en esta agrupacion, y permite ir subiendo de nivel de agrupacion
>
> los nodos deben dejar de ser redondos , deberian ser cuadrados talvez, se sigue la misma logica de colores , filtros , relaciones , pero ahora debe ser por un nivel de agrupamiento indicado por un slider
