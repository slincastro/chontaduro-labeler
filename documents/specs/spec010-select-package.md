# SPEC-010: Navegacion en Profundidad por Paquetes

## 1. Control del Documento

| Campo | Valor |
|---|---|
| Id | SPEC-010 |
| Estado | Propuesto |
| Depende de | SPEC-008 (agrupamiento, cuya maquinaria de prefijo se reusa), SPEC-005 (seleccion, foco y referencia), SPEC-007 (tamano y color), SPEC-002 (filtros) |
| Notas originales | Anexo A |

## 2. Contexto

SPEC-008 dejo el grafo agrupable por carpetas con un slider de nivel. El nivel es **global**: elegir nivel 2 colapsa todo el proyecto a dos segmentos desde la raiz comun, y para ver el interior de una carpeta hay que subir el nivel de **todas**.

Eso sirve para comparar carpetas entre si, y no sirve para lo que uno hace en la practica: ver un paquete, entrar, mirar que hay adentro, entrar en uno de sus subpaquetes, y volver. La navegacion que falta es **de profundidad**, no de nivel: un ambito que se abre y se cierra.

Las notas piden exactamente eso: doble click entra al paquete y muestra su interior con sus relaciones y su color; doble click adentro sigue bajando hasta llegar a los archivos; un label dice donde estamos; y `Clear selection` vuelve al grafo general.

## 3. Problema

1. **Bajar de nivel para ver una carpeta hace ilegible el resto.** Para abrir `app/api` hay que llevar el slider a un nivel donde tambien se abren `app/db`, `app/workers` y todo lo demas. El grafo pasa de 12 nodos a 300 para responder una pregunta sobre una carpeta.
2. **Hay dos mecanismos que mueven el mismo eje.** El slider fija un nivel global y el drill-down un ambito local. Si no se fija la relacion entre los dos, cada uno va a pisar al otro.
3. **Entrar a un paquete repinta el paquete, y el color deja de significar lo mismo.** No es una hipotesis: esta medido en §6.3. Los seis peores archivos del proyecto, mirados dentro de su propio paquete, se pintan de verde.
4. **Adentro de un paquete las aristas que salen desaparecen, y con ellas la razon de haber entrado.** Peor: los nodos quedan marcados como aislados cuando no lo estan (§6.4).
5. **`Clear selection` va a hacer bastante mas que limpiar la seleccion**, y hoy se llama asi y aparece solo cuando hay seleccion (§6.7).

## 4. Objetivo del Spec

Definir el ambito como concepto de navegacion, su relacion con el nivel de agrupamiento, y las invariantes que impiden que entrar a un paquete cambie el significado de lo que se ve.

## 5. Alcance

### 5.1 In scope

- Doble click para entrar a un paquete, con ambito anidable hasta el nivel de archivo.
- Miga de pan con el ambito actual y salida a cualquier nivel intermedio (§6.5).
- Vista mixta dentro de un ambito: subpaquetes como cuadrados, archivos sueltos como circulos (§6.1).
- Invariante de encoding: referencia, tamano, bandas y grado se calculan **sin** ambito (§6.3, §6.4).
- Representacion de las relaciones que cruzan el borde del paquete (§6.4).
- `Clear selection` como reset completo, con su nombre corregido (§6.7).
- Persistencia del ambito en el estado de vista.

### 5.2 Out of scope

- Cambiar el slider de nivel de SPEC-008. Sigue existiendo y sigue significando lo mismo; el ambito le pone un piso (§6.2).
- Zoom semantico automatico (abrir paquetes al acercarse). Es otra interaccion y otro spec.
- Animar la transicion de entrada y salida. Deseable, no necesario para que la funcionalidad exista.
- Entrar a nodos externos (`external:`, `unresolved:`). No tienen contenido.
- Cambiar el layout. Adentro de un ambito se usa el mismo que afuera.

## 6. Modelo Conceptual

### 6.1 El ambito es un prefijo, y SPEC-008 ya tiene la maquinaria

Un ambito es una ruta: `backend/app/api`. Estar dentro de un ambito significa dos cosas:

1. **Solo se dibujan los nodos que estan debajo de ese prefijo.**
2. **Se agrupan al primer nivel por debajo del ambito**, no desde la raiz.

Y eso segundo es literalmente lo que SPEC-008 §6.1.1 ya resuelve. `groupKeyFor(node, level, rootDepth)` corta `directories.slice(0, rootDepth + level)`: el ambito no necesita un algoritmo de agrupamiento nuevo, necesita **mover el prefijo**. Con `commonRootDepth` de la raiz comun y un ambito de `d` segmentos:

```
level dentro del ambito = d - commonRootDepth + 1
```

Comprobacion con `commonRootDepth = 1` (todo bajo `backend/`) y ambito `backend/app`: `level = 2 - 1 + 1 = 2`, y `groupKeyFor` corta en 3 segmentos, que da `backend/app/api`, `backend/app/db`. Correcto.

**Los archivos sueltos del ambito son un caso aparte, y hay que resolverlo.** `backend/app/main.py` tiene directorios `[backend, app]`, asi que al cortar en 3 segmentos devuelve `backend/app` — o sea el ambito mismo, convertido en un pseudo-grupo que se contiene a si mismo. Eso no es lo que nadie espera ver.

Regla: **cuando la clave de grupo coincide con el ambito, sus miembros se emiten como archivos individuales.** El interior de `app` es entonces `api/` y `db/` como cuadrados, mas `main.py` como circulo. Es lo que hace cualquier explorador de archivos, y la distincion de forma de SPEC-008 §6.5 —circulo es archivo, cuadrado es agregado— pasa de decorativa a portante: es lo unico que distingue "esto se puede abrir" de "esto se puede leer".

Consecuencia: un ambito cuyo contenido es solo archivos se dibuja todo con circulos, y ahi la navegacion termina sola. No hace falta detectar el caso hoja.

### 6.2 El nivel sigue siendo absoluto; el ambito le pone un piso

La tentacion es hacer que el nivel pase a ser relativo al ambito. No hace falta y saldria caro: el nivel esta persistido, se traza, y lo consume todo el pipeline de SPEC-008.

Se mantiene **absoluto** —segmentos desde la raiz comun— y se deriva:

- **Entrar a un ambito de profundidad `d`** fija `groupingLevel = d - commonRootDepth + 1`.
- **El slider sigue funcionando adentro**, y significa lo mismo: mas nivel es mas fino. Lo unico que cambia es su minimo: no puede bajar por debajo del nivel del ambito, porque un nivel mas grueso agruparia nodos que estan **fuera** del ambito y no se estan dibujando.
- **Salir del ambito no restaura el nivel anterior.** El nivel es del usuario y una salida no deberia adivinarlo; queda donde lo dejo, y el slider lo muestra.

Asi el drill-down no compite con el slider: lo posiciona. Entrar es "poneme en el nivel de esta carpeta y mostrame solo su interior".

### 6.3 Entrar a un paquete no puede repintarlo

Este es el punto donde la implementacion obvia rompe algo, y esta medido.

`currentBaselines()` calcula la referencia sobre `getBaseFilteredGraph().nodes`. Si el ambito se aplica ahi, la referencia se encoge al contenido del paquete y **cada archivo se compara contra sus propios companeros**.

Medicion sobre un proyecto de 60 archivos donde los 6 de `app/api` son los peores del conjunto por lejos:

| Referencia | bandas 0/1/2/3 de los 6 archivos | El peor archivo del proyecto lee |
|---|---|---|
| del proyecto (60 archivos) | **0/0/0/6** | banda 3, *Far off the norm* |
| del paquete (6 archivos) | 4/1/1/0 | **banda 0, *Within the norm*** |

Los seis peores archivos del proyecto se pintan de verde cuando se los mira dentro de su propio paquete. Es exactamente la inversion que el color existe para evitar.

Y hay un segundo modo de falla, en paquetes chicos:

| Referencia | Resultado |
|---|---|
| del proyecto | los 2 archivos en banda 3 |
| del paquete (2 archivos) | **sin banda**: `MIN_BASELINE_SAMPLES = 3` no se alcanza, los dos nodos pierden el color entero |

Entrar a un paquete de dos archivos apagaria el color, sin ninguna senal de por que.

El tamano se degrada menos pero tampoco es inocente: el dominio p75 pasa de 122 a 775 —un factor 6— asi que los radios dejan de ser comparables con lo que se estaba viendo un segundo antes de entrar. En la muestra medida los seis saturan igual en los dos casos, asi que el efecto no se ve; en un paquete con dispersion interna, si.

**Invariante, y es la regla central del spec:**

> El ambito decide **que nodos se dibujan**. Nunca decide **como se codifican**. Referencia, desviaciones, bandas, tamano y grado se calculan sobre el conjunto filtrado **sin ambito**.

No es una regla nueva: SPEC-007 FR-1 ya la fijo para el foco por profundidad —el tamano se calcula a nivel de filtro para que enfocar un nodo no cambie el tamano de los demas— y SPEC-005 FR-5.1 la fijo para la referencia. El ambito es un tercer recorte y obedece la misma regla. Lo que hace falta es que el pipeline tenga **dos conjuntos** explicitos y que nadie los confunda:

```
snapshot -> filtros -> agrupamiento -> [conjunto de encoding]  referencia / bandas / tamano / grado
                                            └─ ambito -> [conjunto de dibujo]  nodos, aristas, plots, panel
                                                            └─ foco
```

Los **plots si** son del ambito: "las metricas de este paquete" es justamente lo que se quiere ver adentro. La referencia contra la que se comparan, no.

### 6.4 Las aristas que salen del paquete, y la mentira de "isolated"

Dentro de `app/api`, una arista de `app/api/users.py` a `app/db/repo.py` apunta afuera del ambito. Si se descarta, pasan dos cosas y la segunda es peor:

1. **Se pierde la pregunta que motivo entrar.** Uno entra a un paquete para ver de que depende. Sin las aristas de salida, el paquete se ve autocontenido.
2. **`isIsolated` miente.** Es un campo del snapshot que la UI usa, y si los grados se recalculan sobre el conjunto recortado, un archivo con cinco imports aparece como aislado. La UI diria algo falso, no algo incompleto.

La segunda se resuelve con la invariante de §6.3: **grado e aislamiento salen del conjunto sin ambito.** El panel ya distingue el grado total del grado en vista —"Degree N · in · out" contra "In view: N in / M out"— asi que la distincion existe y solo hay que respetarla.

La primera necesita una decision. Tres opciones:

| | Que se ve | Costo |
|---|---|---|
| Descartarlas | el paquete se ve autocontenido | ninguno, y es enganoso |
| Solo el conteo en el panel | "7 relaciones fuera de este paquete" | bajo, pero no se ve **con que** |
| **Nodos de borde** | los paquetes externos con los que se conecta, colapsados y distinguidos | mas trabajo, y es la respuesta |

Se adoptan los **nodos de borde**: al entrar a `app/api` se dibuja su contenido mas un nodo colapsado por cada paquete de afuera con el que se relaciona. Ahi el drill-down responde "api depende de db y de domain", que es la lectura util.

Los nodos de borde:

- **Doble click sobre uno cambia el ambito a ese paquete.** Es lo que vuelve la exploracion **continua**: en lugar de subir a la raiz y volver a bajar por otra rama, se camina el grafo. Es la propiedad que justifica la opcion, y no la tendria ninguna de las otras dos.
- **Se distinguen visualmente** de los nodos del ambito. El tratamiento de los nodos externos que ya existe es el punto de partida.
- **No participan de ninguna referencia** — ya estaban afuera del conjunto de encoding por §6.3, asi que esto sale gratis.

Va en su propia fase (§11 Fase 3) para que se pueda cortar sin perder el resto. Mientras no este, el panel informa **cuantas** relaciones salen del ambito.

#### 6.4.1 A que nivel se colapsa lo de afuera

Un nodo de borde es un nodo de afuera colapsado, y "colapsado a que" tiene tres casos que conviene fijar antes de implementarlos, porque los tres van a aparecer en cualquier repo real.

**Caso normal: se colapsa al nivel del ambito.** Con el mismo `groupKeyFor` y el mismo nivel derivado de §6.2. Estando en `backend/app/api`, una relacion a `backend/app/db/repo.py` da el nodo de borde `backend/app/db`. Si la ruta de afuera es mas corta que el nivel, `groupKeyFor` ya se comporta como el directorio completo —SPEC-008 lo definio asi— y no hay nada que agregar.

**Caso externo: los nodos `external:` y `unresolved:` tambien son borde.** Estan fuera del ambito por definicion, y SPEC-008 ya los colapsa en un unico grupo externo. Aparecen como un nodo de borde mas, y es informacion util: "este paquete habla con tres librerias de afuera". Doble click sobre el no hace nada, porque no tiene contenido (FR-1 ya lo dice).

**Caso ancestro, que es el que rompe.** Estando en `backend/app/api`, una relacion a `backend/app/main.py` colapsa a `backend/app` — que es el **padre del ambito**. Dibujar un cuadrado `app` al lado del contenido de `api` es una paradoja de contencion: el nodo que te contiene, adentro tuyo. Y su doble click te sacaria para arriba, que no es lo que un nodo de borde promete.

Regla: **si lo de afuera colapsa a un ancestro del ambito, se muestra el nodo sin colapsar.** `app/main.py` aparece como un archivo de borde, no como el paquete `app`. Es la unica forma de que el conjunto dibujado no se contenga a si mismo, y ademas es mas informativo: dice exactamente que archivo de arriba se esta usando.

### 6.5 El label es una miga de pan

Las notas piden un label con el paquete en el que estamos. Conviene que sea una **miga de pan**, porque resuelve gratis un problema que el label solo no resuelve: como se sale.

Con `Clear selection` como unica salida —que segun las notas resetea todo—, bajar cuatro niveles y querer subir uno obliga a resetear y volver a bajar tres veces. La miga de pan lo arregla sin agregar ningun control:

```
Proyecto  /  backend  /  app  /  api
```

- Cada segmento es clickeable y lleva el ambito a ese punto.
- `Proyecto` vuelve al ambito raiz **conservando el nivel de agrupamiento**. Es navegacion, no reset; el reset es `Clear selection` (§6.7). Son dos afordancias distintas y conviene que no se confundan.
- El ultimo segmento es el ambito actual y no es clickeable.
- Los segmentos se muestran relativos a la raiz comun de SPEC-008: si todo el proyecto vive bajo `backend/`, ese segmento no aporta y no se muestra. Es el mismo criterio de §6.1.1 de ese spec.

**La miga se deriva del ambito, no es un historial.** Con los nodos de borde de §6.4 la navegacion deja de ser un descenso por un arbol y pasa a ser un paseo por el grafo: de `app/api` se puede saltar de costado a `app/db`. La miga se recalcula desde `scopePath` y por lo tanto **no crece** con los saltos laterales — despues de saltar a `app/db` dice `Proyecto / app / db`, no la historia de por donde se paso.

Eso es lo correcto para una miga de pan, que es espacial y no temporal, y deja abierta una pregunta que solo aparece con los saltos laterales: despues de un salto de costado, "subir" ya no lleva a donde uno venia. Queda como decision abierta (§15.1) en lugar de resolverse con un historial que nadie pidio.

### 6.6 Doble click, click simple y pan

Tres gestos sobre el mismo elemento, y hay que ordenarlos.

**El doble click dispara dos clicks antes.** O se retrasa el click simple ~250 ms para poder distinguirlos, o se dejan pasar los dos. Se elige **dejarlos pasar**: retrasar la seleccion le agrega latencia al gesto mas frecuente para beneficiar al menos frecuente. El efecto colateral es deseable — el primer click selecciona y muestra el detalle del paquete, asi que uno ve que hay adentro justo antes de entrar.

**El pan.** Ya existe la guarda de 4 px de SPEC-005 (`exceedsDragThreshold`) porque arrastrar siempre emite un click. La misma guarda aplica al doble click: arrastrar sobre un paquete no debe entrar en el.

**La seleccion al cambiar de ambito.** El grupo que se acaba de abrir deja de existir como nodo dentro de su propio ambito. `applyFocusDepth` ya tolera un `selectedNodeId` que no esta en el conjunto —devuelve el grafo completo— asi que no se rompe nada, pero deja dos cosas mal: el control de foco deja de tener efecto sin decirlo, y el panel de detalle sigue mostrando un nodo que no esta en pantalla. Entonces: **cambiar de ambito limpia la seleccion.** El ambito pasa a estar representado por la miga de pan, que es informacion mas precisa que la que daba la seleccion.

**Doble click sobre un archivo.** Un gesto que funciona sobre la mitad de los nodos y sobre la otra mitad no hace nada se lee como un bug. Se recomienda que **abra el archivo**, que es lo que hace un explorador y lo que ya hace el boton `Open File` del panel con `openGraphNodeFile`.

### 6.7 `Clear selection` hace mas de lo que dice su nombre

Las notas: "clear selection volvera al grafo general sin seleccion ni nivel de agrupacion". O sea que resetea seleccion, ambito y nivel.

Dos consecuencias que hay que fijar:

- **El boton tiene que aparecer tambien cuando hay ambito y no hay seleccion.** Hoy esta `hidden` salvo que haya seleccion, asi que estando dentro de un paquete sin nada seleccionado no habria salida.
- **Con ese alcance, el nombre esta mal.** Un boton que dice "Clear selection" y ademas te saca del paquete y te mueve el slider es un boton mal rotulado. Se recomienda **`Reset view`**, con el detalle de lo que hace en el `title`.

Y resetea tambien zoom y pan, reusando `resetGraphSelectionAndView`, que existe justamente para cuando el conjunto de nodos cambia por completo. Salir de un ambito profundo es ese caso.

### 6.8 Lo que no cambia

- **El layout.** Adentro de un ambito se usa el mismo modo que afuera. Los roles de SPEC-006 se clasifican por segmentos de ruta y un ambito no cambia las rutas.
- **Los filtros y la busqueda.** El ambito es un recorte mas en la cadena, y va **despues** de los filtros: excluir tests y despues entrar da el contenido real del paquete sin sus tests, que es el mismo orden que fijo SPEC-008 §6.2.
- **La raiz comun.** Se sigue calculando sobre el snapshot completo. Un ambito no la mueve, por el mismo motivo por el que los filtros no la mueven (SPEC-008 §6.1.1).
- **El panel de metricas.** Muestra lo mismo que siempre para el nodo seleccionado; lo unico que cambia es contra que referencia, y por §6.3 no cambia.
- **El foco por profundidad.** Compone con el ambito: primero se recorta por ambito, despues por foco. Lo que si hay que cuidar es el estado vacio (§7 FR-7).

## 7. Requerimientos Funcionales

### FR-1 Entrar a un paquete

- Doble click sobre un nodo de grupo fija el ambito a la ruta de ese grupo.
- El nivel de agrupamiento pasa a `profundidad del ambito - raiz comun + 1` (§6.2).
- La seleccion se limpia; el zoom y el pan se recentran, porque el conjunto cambia por completo.
- La guarda de arrastre de 4 px aplica: arrastrar sobre un paquete no entra en el.
- Doble click sobre un nodo externo o no resuelto no hace nada.

Aceptacion: entrar a un paquete de 6 archivos y 2 subpaquetes muestra 8 nodos. Arrastrar el canvas empezando sobre un paquete no cambia el ambito.

### FR-2 Vista mixta dentro del ambito

- Los subpaquetes se dibujan como grupos (cuadrados), con sus metricas agregadas segun SPEC-008 §6.3.
- Los archivos sueltos del ambito se dibujan como archivos (circulos), **no** como un grupo que coincide con el ambito (§6.1).
- Un ambito sin subpaquetes se dibuja todo con circulos y ahi la navegacion termina.

Aceptacion: en un ambito con `api/`, `db/` y `main.py`, hay dos cuadrados y un circulo, y ningun nodo cuyo id sea el ambito.

### FR-3 El encoding no depende del ambito

- Referencia, desviaciones, bandas, score y tamano se calculan sobre el conjunto filtrado **sin** ambito.
- Grado total y aislamiento tambien. El grado "en vista" del panel si es del ambito, y ya esta rotulado asi.

Aceptacion: la banda de un archivo es la misma vista desde el grafo general y vista desde dentro de su paquete. Con el caso medido en §6.3, los seis archivos siguen en banda 3 adentro. Un paquete de dos archivos conserva su color.

### FR-4 Miga de pan

- Muestra el ambito actual, con un segmento por nivel, relativos a la raiz comun.
- Cada segmento anterior es clickeable y lleva el ambito a ese punto, conservando el nivel de agrupamiento.
- El primer segmento vuelve al ambito raiz.
- Cuando no hay ambito, la miga de pan no ocupa lugar.
- **Se deriva de `scopePath`.** Un salto lateral por un nodo de borde la reemplaza, no la alarga (§6.5).

Aceptacion: desde `backend/app/api/v1`, un click en `app` deja el ambito en `backend/app` con su nivel correspondiente. Saltar de `app/api` a `app/db` por un nodo de borde deja la miga en `Proyecto / app / db`, con tres segmentos y no con cinco. En el grafo general la miga no se muestra.

### FR-5 Relaciones que cruzan el borde

- Los paquetes externos al ambito con los que este se relaciona se dibujan como nodos de borde, distinguidos visualmente.
- **Doble click sobre un nodo de borde mueve el ambito a ese paquete**, lo que hace la exploracion continua (§6.4).
- Se colapsan al nivel del ambito, con las tres reglas de §6.4.1:
  - lo de afuera colapsa al nivel del ambito con el mismo `groupKeyFor`;
  - `external:` y `unresolved:` aparecen como el nodo de borde externo, y su doble click no hace nada;
  - **si colapsaria a un ancestro del ambito, se muestra sin colapsar**, para que el conjunto dibujado no se contenga a si mismo.
- Los nodos de borde no participan de ninguna referencia ni de ninguna banda: por §6.3 ya estaban fuera del conjunto de encoding.
- Mientras esta fase no este, el panel del ambito informa **cuantas** relaciones salen, y la UI no afirma que ningun nodo este aislado.

Aceptacion: un paquete que importa de otros dos muestra dos nodos de borde. Un paquete que importa de un archivo de su carpeta padre muestra **ese archivo**, no el paquete padre. Doble click en un nodo de borde deja el ambito en ese paquete, con la miga reemplazada y no alargada. Ningun archivo con imports aparece marcado como aislado estando dentro de un ambito.

### FR-6 `Reset view`

- Resetea seleccion, ambito, nivel de agrupamiento, zoom y pan.
- Visible cuando hay seleccion **o** ambito.
- Rotulado por lo que hace, no solo por la seleccion (§6.7).

Aceptacion: estando cuatro niveles adentro y sin seleccion, el boton esta visible y deja el grafo como al abrirlo.

### FR-7 Estados vacios distinguibles

- Un ambito cuyo contenido desaparece por los filtros dice **eso**, y ofrece salir.
- No se puede confundir con "el foco no dejo nada" ni con "los filtros no dejaron nada".

Aceptacion: entrar a un paquete de solo tests y despues activar "excluir tests" muestra un mensaje que nombra el ambito y ofrece salir, no un canvas vacio.

### FR-8 Persistencia

- El ambito se guarda en el estado de vista, igual que el nivel, la seleccion y el zoom.
- Un ambito que ya no existe en el snapshot nuevo se descarta al cargar, y se traza.

Aceptacion: cerrar y reabrir el dashboard vuelve al mismo ambito. Un ambito que quedo de un snapshot viejo no deja el grafo vacio.

### FR-9 Doble click sobre un archivo

- Abre el archivo en el editor, como el boton `Open File`.

Aceptacion: doble click sobre un circulo abre ese archivo.

## 8. Requerimientos No Funcionales

### NFR-1 Performance

- El ambito es un filtro por prefijo de ruta: `O(n)` sobre los nodos, sin recalcular el agrupamiento desde cero mas alla de lo que SPEC-008 ya memoiza.
- **El conjunto de encoding se cachea aparte del de dibujo.** Si comparten cache, entrar a un ambito invalidaria la referencia del proyecto y la recalcularia en cada entrada y salida, que es justo lo que §6.3 prohibe.

### NFR-2 Determinismo

Entrar y salir del mismo ambito con los mismos filtros da exactamente el mismo grafo. Ningun orden depende de la iteracion de un `Map`.

### NFR-3 No regresion

- Sin ambito, el grafo es identico al de hoy: mismos nodos, mismas bandas, mismos tamanos, mismo layout.
- El slider de SPEC-008 conserva su semantica y su valor persistido.

### NFR-4 Observabilidad

- `graphScopeEntered scope=<path> level=<n> nodes=<n> files=<n> packages=<n> boundary=<n>`
- `graphScopeExited scope=<path> to=<path|root>`
- `graphScopeDropped scope=<path> reason=not_in_snapshot`
- `graphViewReset scope=<path> level=<n>` — para poder distinguir el reset de una salida normal

### NFR-5 Accesibilidad

- La miga de pan es navegable por teclado y sus segmentos son botones, no texto con `onclick`.
- El doble click tiene un equivalente accesible: `Enter` sobre el nodo enfocado entra al paquete. Un gesto que solo existe como doble click con mouse deja la funcionalidad fuera del alcance de quien no lo usa.

## 9. Contratos de Datos

```ts
export interface GraphViewState {
  // ... campos actuales
  /**
   * Paquete dentro del que se esta navegando, como ruta desde la raiz del workspace.
   * Vacio o ausente es el grafo general. El nivel de agrupamiento se deriva de el (§6.2).
   */
  scopePath?: string;
}
```

Modulo puro nuevo, `media/graph-scope.js`, con el patron UMD-lite del resto:

```js
/** Nodos debajo del ambito. Un ambito vacio devuelve el conjunto tal cual. */
function applyScope(graph, scopePath)

/** Nivel absoluto que corresponde a un ambito, dada la raiz comun (§6.2). */
function levelForScope(scopePath, commonRootDepth)

/** Segmentos de la miga de pan, relativos a la raiz comun (§6.5). */
function scopeBreadcrumb(scopePath, commonRootDepth)

/** Ambito valido: existe en el snapshot y no es un nodo externo. */
function normalizeScope(scopePath, nodes)

/** Paquetes de afuera con los que el ambito se relaciona (§6.4). */
function collectBoundaryPackages(graph, scopePath, level, commonRootDepth)
```

## 10. Arquitectura y Plan de Componentes

### 10.1 Nuevo

| Componente | Responsabilidad |
|---|---|
| `media/graph-scope.js` | ambito, nivel derivado, miga de pan, nodos de borde. Puro y testeable desde la suite |

### 10.2 Cambios

| Archivo | Cambio |
|---|---|
| `media/webview.js` | separar el conjunto de encoding del de dibujo (§6.3); handler de doble click; miga de pan; `Reset view` |
| `media/graph-grouping.js` | emitir como archivos los miembros cuyo grupo coincide con el ambito (§6.1) |
| `media/template.html` | miga de pan en la barra; rotulo del boton |
| `media/styles.css` | miga de pan; nodos de borde |
| `GraphViewStateStorage` | `scopePath` |
| `src/extension.ts` | trazas de NFR-4 |

El cambio de mas riesgo es el primero: hoy `getBaseFilteredGraph()` es la unica fuente y la usan la referencia, el tamano, el layout, los plots y el panel. Partirlo en dos requiere revisar cada consumidor y decidir de que lado esta. Es el trabajo central de la Fase 1 y el unico que puede introducir una regresion silenciosa.

## 11. Plan de Implementacion

**Fase 1 - Los dos conjuntos.** Separar encoding de dibujo en `webview.js`, con el ambito todavia fijo en raiz. No cambia nada visible: es refactor con red. Cierra con el test de FR-3 sobre el caso medido de §6.3, que sin la separacion falla.

**Fase 2 - Entrar y salir.** `graph-scope.js`, doble click, nivel derivado, miga de pan, `Reset view`, persistencia, estados vacios. Aca la funcionalidad existe.

**Fase 3 - Nodos de borde.** Las relaciones que cruzan el borde (FR-5), con las tres reglas de colapso de §6.4.1 y el salto lateral por doble click. Es la que convierte el drill-down en una herramienta de arquitectura y la ultima que se puede cortar sin perder el resto — si se corta, queda el conteo en el panel.

**Fase 4 - Doble click sobre archivo y accesibilidad.** FR-9 y el equivalente de teclado de NFR-5.

La Fase 1 antes que la 2 no es negociable: si el ambito llega antes de la separacion, el primer paquete que se abra va a mostrar sus peores archivos en verde, y es el tipo de error que se descubre tarde porque el grafo se ve bien.

## 12. Estrategia de Testing

### 12.1 Unit

- `applyScope`: prefijo exacto, prefijo parcial que no debe entrar (`app/api` no incluye `app/apiv2`), ambito vacio, ambito inexistente.
- `levelForScope`: con y sin raiz comun, ambito de un segmento, ambito mas profundo que `MAX_GROUPING_LEVEL`.
- `scopeBreadcrumb`: relativo a la raiz comun, ambito raiz, un solo segmento.
- **Archivos sueltos del ambito** (§6.1): un ambito con subcarpetas y archivos propios emite ambos, y ningun nodo con el id del ambito.
- **La invariante de §6.3**: la banda de un archivo es la misma dentro y fuera de su paquete. Es el test que fija el spec; con el conjunto compartido falla.
- **Paquete de dos archivos**: conserva color. Con referencia local no tendria (`MIN_BASELINE_SAMPLES`).
- **Aislamiento**: un archivo con imports fuera del ambito no queda marcado como aislado.
- `collectBoundaryPackages`: sin relaciones externas devuelve vacio; una relacion a dos paquetes devuelve dos.
- **Colapso al nivel del ambito**: una relacion a `app/db/repo.py` desde `app/api` da `app/db`, no `repo.py`.
- **Caso ancestro** (§6.4.1): una relacion a `app/main.py` desde `app/api` da el archivo, **no** `app`. Es el test que impide que el conjunto se contenga a si mismo.
- **Caso externo**: una relacion a `external:requests` da el nodo de borde externo, y no intenta colapsarlo por ruta.
- **Salto lateral**: la miga despues de saltar de `app/api` a `app/db` tiene la profundidad del destino, no la del recorrido.

### 12.2 Integration

- Entrar tres niveles, volver por la miga a uno intermedio, y comparar contra entrar directo a ese nivel: mismo grafo.
- `Reset view` desde cuatro niveles con seleccion y foco.
- Ambito persistido que no existe en el snapshot nuevo.
- Ambito mas filtros: excluir tests y entrar da el paquete sin tests; entrar y despues excluir da el estado vacio de FR-7.

### 12.3 Visual

Pendiente en el Extension Development Host, como en todos los specs anteriores:

- Que se distinga un cuadrado abrible de un circulo legible a 6–20 px, que es lo que ahora carga el significado de "se puede entrar".
- Que los nodos de borde se lean como "esto esta afuera" y no como contenido del paquete.
- Que la barra siga siendo usable: ya tiene status, Depth, Group, View 2.0, Fit to screen, el boton de reset, y ahora la miga de pan.

## 13. Riesgos y Mitigaciones

| Riesgo | Impacto | Mitigacion |
|---|---|---|
| Ambito aplicado al conjunto de encoding | el color se invierte y en paquetes chicos desaparece | Fase 1 antes que la 2, con el test de §6.3 |
| Grados recalculados sobre el conjunto recortado | la UI afirma que nodos con imports estan aislados | misma invariante; el panel ya separa total de "in view" |
| Aristas de salida descartadas | el paquete se ve autocontenido y entrar pierde sentido | Fase 3; y mientras no este, informar el conteo |
| Nodo de borde que colapsa a un ancestro | el padre dibujado adentro del hijo, y su doble click saca para arriba | regla de §6.4.1: los ancestros no se colapsan |
| Salto lateral sin forma de volver | uno se pierde despues de dos saltos | la miga siempre dice donde esta; si la falta se siente, §15.1 |
| Doble click y click simple compitiendo | la seleccion parpadea o la entrada no dispara | sin debounce, y guarda de arrastre en los dos |
| Solo `Reset view` para salir | bajar cuatro niveles y subir uno obliga a rehacer todo | miga de pan (FR-4), que es el label que las notas ya piden |
| Boton mal rotulado | el usuario pierde el nivel de agrupamiento sin querer | renombrar a `Reset view` y detallar en el `title` |
| Barra de herramientas saturada | la funcionalidad existe y no se encuentra | revisar el conjunto completo de controles en la Fase 2, no solo agregar |
| Gesto solo con mouse | funcionalidad inalcanzable por teclado | `Enter` sobre el nodo enfocado (NFR-5) |

## 14. Criterios de Aceptacion (Measurable)

1. Doble click sobre un paquete muestra su contenido inmediato: subpaquetes como cuadrados y archivos propios como circulos.
2. Ningun nodo dentro de un ambito tiene como id el ambito mismo.
3. La banda de un archivo es identica vista desde el grafo general y desde dentro de su paquete.
4. Con el caso medido de §6.3, los seis archivos de `app/api` estan en banda 3 tambien adentro.
5. Un paquete de dos archivos conserva su color al entrar.
6. Ningun archivo con relaciones aparece marcado como aislado dentro de un ambito.
7. La miga de pan lleva a cualquier nivel intermedio, y el grafo resultante es identico a haber entrado directo.
8. `Reset view` desde cualquier profundidad deja el grafo como al abrirlo.
9. El boton de reset es visible con ambito y sin seleccion.
10. Un ambito vaciado por los filtros muestra un mensaje que lo nombra y ofrece salir.
11. Arrastrar el canvas empezando sobre un paquete no cambia el ambito.
12. Sin ambito, el grafo es identico al de hoy: nodos, bandas, tamanos y layout.
13. El ambito sobrevive a cerrar y reabrir el dashboard; uno invalido se descarta con traza.
14. `Enter` sobre un paquete enfocado hace lo mismo que el doble click.
15. Un paquete que se relaciona con otros dos muestra exactamente dos nodos de borde, distinguibles de su contenido.
16. Un paquete que usa un archivo de su carpeta padre muestra ese archivo, y **no** un nodo que represente al padre.
17. Doble click sobre un nodo de borde deja el ambito en ese paquete, y la miga de pan queda con la profundidad del destino, no con la suma del recorrido.
18. Ningun nodo de borde tiene banda ni participa de ninguna referencia.

## 15. Decisiones Abiertas

1. **Si hace falta un "volver" temporal ademas de la miga espacial (§6.5).** Aparece recien con los saltos laterales de §6.4: despues de saltar de `app/api` a `app/db`, la miga te ofrece subir a `app`, no volver a `api`. Recomendado **no** agregar historial en la primera version —la miga espacial es la que responde "donde estoy", que es lo que pedian las notas— y ver si la falta se siente al usarlo. Si se siente, es un control mas en una barra que ya esta cargada, asi que conviene medirlo antes de agregarlo.
2. **Si salir restaura el nivel de agrupamiento que habia antes de entrar.** Recomendado no: el nivel es del usuario y adivinarlo sorprende. La alternativa —guardar el nivel al entrar y restaurarlo al salir— es defendible y se decide usandolo.
3. **Rotulo del boton.** `Reset view` es lo recomendado. Alternativa: dejar `Clear selection` y agregar un `Exit package` aparte, que son dos botones donde hoy hay uno y una barra que ya esta cargada.
4. **Si el doble click sobre un archivo abre el archivo (§6.6, FR-9).** Recomendado si, para que el gesto no quede a medias. Es la unica parte del spec que agrega comportamiento que las notas no piden.
5. **Profundidad maxima.** `MAX_GROUPING_LEVEL` es 6. Un ambito mas profundo que eso puede existir en el arbol pero el nivel derivado se corta. Hay que decidir si se sube el tope o si a partir de ahi el ambito muestra archivos directamente.
6. **Si la miga de pan reemplaza al slider adentro de un ambito.** Con ambito, el slider queda acotado por abajo y su rango util se angosta. Puede ser mas claro esconderlo adentro y dejar la navegacion solo a la miga, o puede ser una perdida. Se decide viendolo.

## 16. Siguiente Paso Recomendado

**Fase 1**, la separacion de los dos conjuntos, con el test de FR-3 escrito **antes** del cambio: hoy tiene que fallar, y despues de la separacion tiene que pasar. Es un refactor que no cambia nada visible y que es la unica forma de que las fases siguientes no entreguen una funcionalidad que se ve bien y miente.

## Anexo A: Notas originales

Notas de partida que originaron este spec, conservadas sin editar:

> cuando este en agrupado en moo por paquetes al dar doble click sobre el nodo deberia mostrarme los paquetes archivos con su relacion color etc , y si doy double click en otro paquete se abre y muestra su interior asi sucesivamente hasta llegar al nivel raiz , debe mostrar el paquete en el que estamos en un label , se mostraran las metricas y todo , y clear selection volvera al grafo general sin seleccion ni nivel de agrupacion

Diferencias entre las notas y este spec, con su motivo:

| Notas | Spec | Motivo |
|---|---|---|
| "muestra su interior" | ambito = prefijo, con el nivel derivado | reusa la maquinaria de prefijo de SPEC-008 en lugar de un mecanismo nuevo (§6.1) |
| — | archivos sueltos del ambito como circulos | si no, se emiten como un grupo que coincide con el ambito (§6.1) |
| "con su relacion color etc" | el encoding no depende del ambito | medido: el peor archivo del proyecto se pinta verde dentro de su paquete (§6.3) |
| — | nodos de borde, con doble click que salta de costado | sin ellos el paquete se ve autocontenido y `isIsolated` miente; con el salto la exploracion es continua (§6.4) |
| — | un ancestro no se colapsa | dibujar al padre adentro del hijo es una paradoja de contencion (§6.4.1) |
| "mostrar el paquete en un label" | miga de pan | el label solo no da forma de subir un nivel (§6.5) |
| "clear selection vuelve al grafo general" | igual, y renombrado `Reset view` | con ese alcance el nombre es incorrecto, y el boton tiene que verse sin seleccion (§6.7) |
| — | doble click sobre archivo abre el archivo | un gesto que funciona en la mitad de los nodos se lee como un bug (§6.6) |
