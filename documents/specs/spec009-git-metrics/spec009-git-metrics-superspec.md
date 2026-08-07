# SPEC-009: Dimensiones de Metricas de Historia (Superspec)

## 1. Control del Documento

| Campo | Valor |
|---|---|
| Id | SPEC-009 |
| Tipo | **Superspec**: fija el modelo, los contratos y los invariantes; delega el detalle a specs hijos |
| Estado | Propuesto |
| Depende de | SPEC-001 (coleccion), SPEC-005 (navegacion/referencia), SPEC-006 (layout), SPEC-007 (tamano y color), SPEC-008 (agrupamiento) |
| Notas originales | [`super-spec-git-metrics.md`](super-spec-git-metrics.md) |
| Specs hijos | SPEC-009.1 a SPEC-009.4 (§11) |
| Specs hermanos | [SPEC-009-A](spec009A-behavioral-dimension.md): dimension de **Comportamiento** — como se comporta en el tiempo y quien lo sostiene (5 metricas)<br>[SPEC-009-B](spec009B-impact-dimension.md): dimension de **Impacto del Cambio** — cuanto cuesta cambiarlo (5 metricas) |
| Rol de este spec | el modelo y la infraestructura que las dos dimensiones comparten. **No define un catalogo de metricas propio** (§6.3) |

## 2. Contexto

Hoy el grafo se dibuja alrededor de **metricas de codigo**: lo que se puede leer de un archivo abriendolo. `lineCount` alimenta el tamano, el resto alimenta el score de anomalia y el color, y todo se compara contra una referencia del proyecto.

Esas metricas describen **como esta escrito** el codigo. No dicen nada de **como se comporta en el tiempo**: cuantas veces cambio, quien lo toca, cuanto se reescribio, hace cuanto que nadie lo mira. Esa informacion existe y esta gratis en el repositorio: es la historia de git.

Las notas piden agregar esa dimension entera, no unas metricas mas: al seleccionar `Behavioral metrics`, todo el dibujo debe reorganizarse alrededor de ellas en lugar de las de codigo, con paridad de funcionalidad. Las relaciones de codigo se mantienen.

## 3. Problema

Cinco problemas concretos, en orden de que tan facil es equivocarse en ellos:

1. **El contrato de metrica no admite metricas de historia.** `Metric.extract(document)` es por documento, sincronico y solo mira contenido. La historia no vive en el documento, se lee del repositorio completo de una sola pasada y es asincronica.
2. **De las diez metricas propuestas, solo cinco son un escalar por archivo.** Las otras cinco no caben en ningun canal de un nodo: una es una relacion entre pares, una es una propiedad de un commit, una cruza dos dimensiones, una necesita un oraculo de defectos que git no tiene, y una habla de archivos que hoy no son nodos. Implementarlas como "una metrica mas" produciria cinco numeros falsos. Salen de este spec y se tratan en [SPEC-009-B](spec009B-impact-dimension.md), que les da la vista que cada una necesita.
3. **El color, tal como esta calibrado, pinta de verde exactamente los archivos que la dimension existe para encontrar.** No es una hipotesis: esta medido en §6.4. Las metricas de git tienen distribucion de cola pesada y la referencia actual usa media y sigma.
4. **Las bandas de color no son comparables entre dimensiones.** El score divide por la cantidad de metricas consideradas, y despues de las exclusiones a `behavioral` le quedan **tres** donde la de codigo tiene ~14. La misma gravedad real cae en bandas distintas, y la dimension mas chica es la que mas sobrealarma (§6.5).
5. **La historia de git miente si no se la lee con cuidado.** Renames sin seguimiento producen archivos "recien nacidos"; los merges duplican churn; un mismo autor con tres emails infla la fragmentacion de propiedad; un commit de reformateo masivo destruye la escala de todo el repo.

## 4. Objetivo del Spec

Definir la **dimension de metricas** como concepto de primera clase, con sus contratos y sus invariantes, de modo que:

- agregar la dimension de comportamiento no sea un caso especial sino la primera instancia de un mecanismo,
- cada metrica propuesta este clasificada por **forma** antes de implementarse, y las que no son escalares por archivo tengan un lugar correcto o un motivo escrito para no estar,
- los canales visuales que hoy asumen metricas de codigo queden parametrizados en lugar de duplicados,
- y el trabajo quede partido en specs hijos que se puedan implementar y verificar de a uno.

## 5. Alcance

### 5.1 In scope

- Modelo de dimension y **contrato compartido de descriptor de metrica**: `polarity`, `aggregation`, `scale`, y la migracion de las ~30 clases existentes.
- Capa de coleccion de historia de git durante el analisis de workspace, con su indice y sus artefactos.
- Conmutador de dimension y paridad de las funcionalidades existentes (§7 FR-4, matriz en §7.5).
- Referencia y bandas de color validas para distribuciones multiplicativas.
- Persistencia, versionado de artefactos y compatibilidad con snapshots viejos.

### 5.2 Out of scope

- **3D.** Las notas lo mencionan como "talvez". Este spec no lo disena; solo evita cerrarle la puerta (§6.7 decide el formato de datos que lo haria posible).
- **Las cinco metricas escalares por archivo** (§6.3): Change Frequency, Code Churn, Knowledge Ownership, Ownership Fragmentation y Code Age. Son [SPEC-009-A](spec009A-behavioral-dimension.md), que ademas extiende el contrato de polaridad para metricas no monotonas.
- **Las cinco metricas de impacto** (§6.3): Hotspot Score, Change Coupling, Change Complexity, Defects y Context Volatility. Son [SPEC-009-B](spec009B-impact-dimension.md).
- **Vistas que no son el grafo.** Scatters, matrices, histogramas y series temporales viven en SPEC-009-B. Aca solo se tocan los canales de nodo y los paneles que ya existen.
- Metricas de comportamiento para lenguajes distintos de Python. La coleccion de git es agnostica al lenguaje, pero el conjunto de nodos hoy es Python; no se amplia aca.
- Comparacion entre repositorios o entre ramas.
- Cambiar como se dibujan las relaciones de codigo. Se mantienen tal cual, por pedido explicito.

## 6. Modelo Conceptual

### 6.1 Una dimension es un perfil de metricas, no un modo de la aplicacion

La tentacion es agregar un `if (dimension === 'behavioral')` en cada consumidor. Eso duplicaria el pipeline entero y garantizaria que las dos ramas se desincronicen.

El modelo correcto es el mismo que resolvio SPEC-008 con el agrupamiento: **una transformacion en un punto, y nadie aguas abajo se entera**. Una dimension es un dato:

```
Dimension = {
  id              'code' | 'behavioral' | 'impact'
  label           lo que muestra el conmutador
  primarySurface  'graph' | 'analytics'
  metricKey       de que campo del nodo salen las metricas   (solo si primarySurface = graph)
  sizeMetric      que metrica alimenta el canal de tamano    (solo si primarySurface = graph)
  available       si el proyecto tiene los datos para calcularla
}
```

`code` y `behavioral` son `'graph'` y usan los canales de nodo; `impact` es `'analytics'` y no tiene ninguna metrica escalar, asi que ni `metricKey` ni `sizeMetric` le aplican. La generalizacion la introduce [SPEC-009-B](spec009B-impact-dimension.md) §6.7, y esta declarada aca desde el principio para que el modelo no tenga que cambiar de forma despues.

El pipeline pasa a ser:

```
snapshot -> filtros -> agrupamiento -> [DIMENSION] -> referencia / color / tamano / plots / detalle
                                                       layout y foco: independientes de la dimension
```

Consecuencias que hay que fijar:

- **`SIZE_METRIC` deja de ser una constante** de `graph-encoding.js` y pasa a ser un parametro. Es el unico lugar donde la dimension se filtra hacia un modulo puro.
- **El layout y el foco no cambian.** Los roles de SPEC-006 se clasifican por segmentos de ruta y el foco recorre aristas: ninguno de los dos lee metricas. La dimension no los toca.
- **El agrupamiento agrega las dos dimensiones**, no solo la activa. Asi cambiar de dimension no obliga a reagrupar, y el nivel del slider significa lo mismo en las dos.
- **Una dimension no disponible se deshabilita con motivo visible**, no se muestra vacia. Un workspace sin `.git` no tiene metricas de comportamiento y el conmutador tiene que decirlo (§6.8).

### 6.2 Las metricas de git no caben en `Metric`, y forzarlas seria el error

`Metric.extract(document: TextDocument): MetricResult` no sirve para historia por cuatro razones independientes:

| | `Metric` asume | La historia requiere |
|---|---|---|
| Fuente | el contenido del documento | el repositorio completo |
| Granularidad | un archivo por llamada | una pasada para todos los archivos |
| Sincronia | sincronico | proceso externo, asincronico |
| Forma del resultado | un escalar | escalares, pares y distribuciones |

La cuarta es la decisiva: llamar `git log` una vez por archivo en un repo de 2000 archivos son 2000 procesos. Una sola pasada de `git log --numstat` da todo.

**Lo que si hay que compartir es el descriptor, no el extractor.** Todo el pipeline aguas abajo esta indexado por dos campos que hoy viven en `Metric`: `polarity` (para saber si desviarse hacia arriba es malo) y `aggregation` (para saber como colapsar una carpeta). Una metrica de comportamiento necesita declarar exactamente lo mismo. Entonces:

```
MetricDescriptor  { name, description, polarity, aggregation, scale }
Metric            extends MetricDescriptor { extract(document) }        <- codigo
BehavioralMetric  extends MetricDescriptor { computeFrom(historyIndex) } <- comportamiento
```

`scale` es un campo nuevo y **requerido**, por el motivo medido en §6.4. Requerido y no opcional-con-default por la misma razon por la que `polarity` y `aggregation` lo son: el compilador obliga a que una metrica nueva declare como se interpreta, en lugar de que el pipeline adivine. El costo es real y hay que decirlo: son ~30 clases de metrica de codigo que hay que tocar. Es mecanico, y es la oportunidad de auditar cuales de ellas tambien son multiplicativas.

### 6.3 Las diez metricas no son una dimension: son dos, mas su modelo

Esta es la seccion mas importante del spec. Las notas presentan las diez al mismo nivel, y no lo estan. Clasificadas por **forma** y por **pregunta**:

| # | Metrica | Forma | Pregunta | Destino |
|---|---|---|---|---|
| 1 | Change Frequency | escalar por archivo | como se comporta | [SPEC-009-A](spec009A-behavioral-dimension.md) |
| 2 | Code Churn | escalar por archivo | como se comporta | [SPEC-009-A](spec009A-behavioral-dimension.md), como metrica de tamano |
| 5 | Knowledge Ownership | escalar por archivo | quien lo sostiene | [SPEC-009-A](spec009A-behavioral-dimension.md) |
| 6 | Ownership Fragmentation | escalar por archivo | quien lo sostiene | [SPEC-009-A](spec009A-behavioral-dimension.md) |
| 7 | Code Age / Abandonment | escalar por archivo | como se comporta | [SPEC-009-A](spec009A-behavioral-dimension.md) |
| 3 | Hotspot Score | compuesto: cruza dos dimensiones | cuanto cuesta | [SPEC-009-B](spec009B-impact-dimension.md) |
| 4 | Change Coupling | relacion entre pares | cuanto cuesta | [SPEC-009-B](spec009B-impact-dimension.md) |
| 9 | Change Complexity | propiedad de un **commit** | cuanto cuesta | [SPEC-009-B](spec009B-impact-dimension.md) |
| 8 | Defects | escalar sin insumo: git no sabe que es un bug | cuanto cuesta | [SPEC-009-B](spec009B-impact-dimension.md) |
| 10 | Context Volatility | escalar sobre archivos que **hoy no son nodos** | cuanto cuesta | [SPEC-009-B](spec009B-impact-dimension.md) |

Dos cortes independientes, y los dos importan:

**Por forma.** Solo cinco son un escalar por archivo. El grafo tiene tres canales por nodo —posicion, tamano, color— y los tres esperan un numero. Las otras cinco no lo tienen: una es un par, una es una propiedad de commit, una cruza dimensiones, y dos no tienen el dato. Forzarlas a un canal de nodo no las haria dificiles, las haria falsas.

**Por pregunta.** Las cinco escalares describen el archivo en el tiempo: cuanto se mueve, quien lo mueve, hace cuanto. Las cinco de impacto relacionan el cambio con otra cosa —complejidad, otros archivos, bugs, conocimiento— y responden **cuanto cuesta cambiar este sistema**. Son dos lentes distintos y no conviene mezclarlos en una sola dimension: la referencia, las bandas y el denominador del score se calculan **dentro** de la dimension activa, asi que juntarlos diluye las dos.

Los dos cortes coinciden: **las cinco que caben en un canal de nodo son las mismas cinco que hablan del archivo en el tiempo.** Por eso las dos dimensiones salen tan limpias, y por eso `primarySurface` (§6.1) alcanza para distinguirlas — una usa el grafo, la otra necesita sus propias vistas.

De ahi que este spec deje de definir una dimension propia y pase a ser lo que sostiene a las dos: el modelo de dimension (§6.1), el descriptor compartido (§6.2), la referencia valida para distribuciones sesgadas (§6.4, §6.5), la coleccion de historia (§6.7, §6.8) y las trampas de agregacion (§6.9).

Los tres grupos que proponen las notas al final —Velocidad, Arquitectura, Ingenieria— se conservan como **agrupacion de presentacion** en la leyenda y el panel de detalle. No son dimensiones: no cambian ningun canal visual, solo ordenan la lectura.

### 6.4 El color actual pinta de verde los archivos que buscamos

La referencia de SPEC-005 es **media y sigma** sobre los valores del conjunto visible, y las bandas de SPEC-007 son umbrales fijos sobre z. Eso funciona con metricas de codigo, que son moderadamente sesgadas. Las metricas de git no lo son: churn y frecuencia de cambio siguen leyes de potencia.

Medicion sobre una distribucion de churn realista (200 archivos, `churn ~ rank^-1.3`, mas un archivo tocado por un commit de reformateo masivo):

| Metrica | sigma / media |
|---|---|
| `lineCount` (hoy) | 0.67 |
| `churn` | **13.2** |

Y el efecto sobre el color, contando cuantos archivos caen en cada banda:

| Esquema de referencia | banda 0 | banda 1 | banda 2 | banda 3 | z del peor archivo real (churn 4000, 400x la mediana) |
|---|---|---|---|---|---|
| media/sigma lineal (**hoy**) | **200** | 0 | 0 | 1 | **0.24 -> verde** |
| mediana/IQR lineal | 135 | 15 | 15 | 36 | 283 |
| **media/sigma sobre log1p** | 160 | 17 | 15 | 9 | **4.05 -> critico** |
| mediana/IQR sobre log1p | 132 | 24 | 23 | 22 | 6.06 |

Con el esquema actual, 200 de 201 archivos quedan en "Within the norm" y el hotspot real se pinta **verde**, porque el archivo reformateado se lleva toda la sigma. La dimension entera seria inutil: el color existe justamente para encontrar ese archivo.

La conclusion no es "usar mediana/IQR". Con cola pesada el IQR es diminuto y casi todo lo que supera la mediana queda lejos: 36 archivos criticos de 201 tampoco es un triage. La conclusion es que **estas metricas son multiplicativas y hay que puntuarlas en escala logaritmica**: `log1p` y despues media/sigma da 160/17/15/9, una forma de triage plausible, con el hotspot en critico y la mediana en z = -0.32.

De ahi el campo `scale` requerido en el descriptor (§6.2). Y una consecuencia para el panel de detalle: con escala logaritmica, la referencia que hay que **mostrar** es la media geometrica, no la aritmetica. En esta muestra la media aritmetica del churn es **960** y la geometrica **15.9**, con mediana 10. Mostrar "media: 960" cuando el 96% de los archivos esta por debajo no es un resumen, es un error de lectura. Se codifica con el valor transformado y se **muestra** el valor crudo contra la referencia geometrica.

Esto vuelve no diferible la decision abierta de SPEC-005 §15.1 y SPEC-007 §15.7. Aca deja de ser una mejora y pasa a ser un prerrequisito: sin ella, el conmutador de SPEC-009.4 entrega una funcionalidad que se ve bien y miente.

### 6.5 Las bandas no son comparables entre dimensiones

`computeAnomalyScore` divide la suma de desviaciones malas por **la cantidad de metricas consideradas**. Eso fue deliberado en SPEC-007: un archivo con una metrica mala entre catorce debe puntuar menos que uno con cinco. Pero el denominador cambia con la dimension.

Medicion, con el mismo perfil de gravedad (dos metricas malas con z = 2):

| Metricas en la dimension | score | banda |
|---|---|---|
| 14 — `code` | 0.29 | 0 - Within the norm |
| 6 — `impact` con churn | 0.67 | 1 - Drifting |
| **3 — `behavioral`, despues de sus exclusiones** | **1.33** | **2 - Off the norm** |

La misma gravedad real se lee tres bandas distintas. Y el caso peor es justamente el de SPEC-009-A: con cuatro metricas, dos desviaciones de z = 2 dan score 1.00 y caen en banda 2, donde en la dimension de codigo darian banda 0. **La dimension mas chica sobrealarma mas**, y es la que menos metricas tiene por diseno, no por accidente.

Eso se agrava con la colinealidad que SPEC-009-A §6.2 mide: si dos de esas cuatro cuentan el mismo hecho, el denominador de 4 amplifica un dato duplicado. Las dos correcciones son independientes y las dos hacen falta.

Dos salidas, y hay que elegir una explicitamente:

- **Umbrales por dimension.** Calibrados con datos reales de cada una. Honesto y verificable, pero rompe la propiedad de SPEC-007 NFR-3 de que los umbrales son constantes universales, y obliga a re-calibrar cada vez que se agrega una metrica.
- **Normalizar el denominador**, por ejemplo dividiendo por la raiz de la cantidad de metricas consideradas, de modo que agregar metricas no diluya linealmente.

Recomendacion: **umbrales por dimension**, declarados en el perfil de §6.1 y con los valores actuales para `code` (no hay regresion), mas la obligacion de que la leyenda diga a que dimension corresponde la escala. La normalizacion es mas elegante pero cambiaria el color de la dimension de codigo, que hoy funciona.

### 6.6 El canal de tamano sobrevive sin cambios

Contraparte de §6.4, y vale decirlo porque el instinto es tocar todo: **el tamano no se rompe**. Medicion sobre la misma distribucion, contando cuantos radios enteros distintos se usan de los 15 posibles:

| Metrica de tamano | p75 | saturados | al minimo | radios distintos |
|---|---|---|---|---|
| `lineCount` (hoy) | 102.3 | 50 | 0 | 6 / 15 |
| `churn` lineal | 25.0 | 51 | 0 | **13 / 15** |
| `churn` sobre log1p | 3.3 | 51 | 0 | 7 / 15 |

El diseno de SPEC-007 —area proporcional al valor, saturacion en p75— ya absorbe la cola pesada, y de hecho el churn **usa mejor** el rango de radios que `lineCount`. Aplicarle log lo empeora: comprime a 7 de 15.

Entonces: `scale` afecta la **referencia y el color**, no el tamano. Son dos preguntas distintas —"cuanto se desvia de lo normal" y "cuanto hay"— y solo la primera necesita la transformacion. Metrica de tamano de la dimension de comportamiento: **churn**, por ser extensiva y responder "cuanto codigo paso por aca", que es el analogo directo de `lineCount`.

### 6.7 Sin ventana temporal ninguna de estas metricas significa algo

"Cambio 40 veces" no dice nada sin "en cuanto tiempo". La ventana es parte de la definicion de cada metrica, no un filtro opcional.

La pregunta de diseno es **donde vive**:

| | A: ventana fija en la coleccion | B: indice de commits persistido |
|---|---|---|
| Que se guarda | agregados por archivo | un registro por (archivo, commit): fecha, autor, +, - |
| Cambiar de ventana | re-analizar el workspace | control de vista, inmediato |
| Tamano del artefacto | KB | MB en repos con historia |
| Habilita 3D / tendencias | no | si |
| Costo de calculo | una vez | en cada cambio de ventana |

Recomendacion: **B, acotada**. Se recolecta una ventana maxima (por defecto 12 meses) y dentro de ella la ventana es un control de vista. Razones: es lo que convierte "todas las funcionalidades" en algo que incluye el tiempo, es el unico camino que no cierra el 3D que mencionan las notas, y el costo esta acotado por dos topes duros —meses de historia y cantidad maxima de registros— con degradacion explicita y trazada cuando se alcanzan.

La contra hay que decirla: el snapshot viaja al webview por `postMessage`, o sea una copia estructurada por carga. Es un NFR con obligacion de medicion (§8 NFR-1), no un detalle. Si la medicion en un repo real no cierra, la salida es A con la ventana registrada en el snapshot, y el resto del spec no cambia.

### 6.8 La historia miente si no se la lee con cuidado

Cinco trampas, todas conocidas y todas silenciosas. Ninguna produce un error: producen numeros plausibles y equivocados.

| Trampa | Que produce | Mitigacion |
|---|---|---|
| **Renames sin seguimiento** | un archivo renombrado parece recien creado: edad 0, churn minimo, frecuencia 1. Rompe las cuatro metricas a la vez | `git log -M` con reconstruccion de la cadena de alias y canonicalizacion a la ruta actual |
| **Merges** | duplican churn de todo lo que ya venia en la rama | `--no-merges` por defecto, documentado |
| **Un autor con varios emails** | infla Ownership Fragmentation y baja Knowledge Ownership: el bus factor real se ve mejor de lo que es | usar el nombre resuelto por mailmap (`%aN`), que es gratis y ya lo hace git |
| **Commits de reformateo masivo** | destruyen la escala de todo el repo, como se ve en §6.4 | tope de archivos por commit configurable, y lista de shas a ignorar |
| **Clon shallow** | historia truncada sin aviso: todo parece joven y estable | detectar con `git rev-parse --is-shallow-repository` y marcar la dimension como degradada, no como valida |

De estas, la de renames es la unica que puede invalidar la funcionalidad entera en repos con refactors: por eso es requisito de aceptacion de SPEC-009.1 y no una mejora.

### 6.9 Agregar por carpeta: hay metricas que no son descomponibles

SPEC-008 agrega una carpeta combinando los valores por archivo con `sum`, `average` o `max`. Eso asume que el valor del grupo es funcion de los valores de sus miembros. Para algunas metricas de comportamiento **no lo es**:

- **Frecuencia de cambio**: si tres archivos de una carpeta tienen 10 commits cada uno, la carpeta no cambio 30 veces. Un commit que toca dos de ellos se cuenta dos veces.
- **Autores distintos**: la cantidad de autores de una carpeta no es la suma, ni el promedio, ni el maximo de los autores por archivo.

Las salidas posibles eran tres, y conviene decir por que se descarta la obvia. Agregar una agregacion tipo `distinct` obligaria al modulo de agrupamiento a leer los registros crudos, y ese modulo es puro y no los tiene: romperia la propiedad que lo hace testeable.

Se adopta en cambio **redefinir la metrica para que sea aditiva de verdad**: la unidad no es "commits" sino **eventos de cambio de archivo** — cuantas veces se toco un archivo aca adentro. Eso si es aditivo, si es lo que uno le pregunta a una carpeta ("absorbio 30 modificaciones de archivo"), y no requiere ningun mecanismo nuevo. El nombre de la metrica tiene que reflejarlo; el arreglo es en la semantica, no en la agregacion.

Para las que no admiten ese tratamiento —autores distintos— se declara `max` y se documenta que **el valor del grupo es una cota inferior**, con el valor exacto disponible en el panel de detalle si el indice de commits esta persistido (§6.7 opcion B). Un numero etiquetado como cota es informacion; un numero presentado como exacto que no lo es, no.

Se mantiene la normalizacion por archivo de SPEC-008 §6.4: el color de una carpeta tiene que decir "sus archivos estan sanos", no "esta carpeta es grande".

### 6.10 Las metricas de propiedad miden personas

Knowledge Ownership y Ownership Fragmentation no miden codigo: miden a los companeros de trabajo del usuario, con nombre y apellido, y el resultado se escribe en un artefacto dentro del repositorio.

Dos restricciones de diseno, no de implementacion:

1. **La unidad de reporte es la concentracion de riesgo, nunca el ranking de personas.** "Bus factor 1" es la lectura correcta y es la que piden las notas. "Slin escribio el 95%" presentado como logro o como falta, no. La UI muestra el porcentaje de concentracion y la cantidad de autores; la identidad aparece en el detalle porque sin ella la metrica no es accionable, y no en ningun ranking ni ordenamiento por persona.
2. **La identidad de autor es dato personal y el artefacto suele estar versionado.** Hace falta un modo anonimo (identidades estables pero opacas) y una decision explicita de default. Recomendacion: identidades visibles en la UI, **hash estable en el artefacto persistido**, porque la UI es local y el artefacto se commitea.

## 7. Requerimientos Funcionales

Los FR de un superspec son gruesos: fijan la obligacion y el criterio de aceptacion verificable, y el spec hijo define el como.

### FR-1 Coleccion de historia -> SPEC-009.1

- Una sola pasada de `git log` por analisis, con parseo por streaming (no bufferizar la salida completa).
- Seguimiento de renames, exclusion de merges, identidades por mailmap, deteccion de clon shallow.
- Cache propio, con clave **sha de HEAD + ventana + opciones**. El cache de contenido existente no sirve: el churn de un archivo cambia cuando cambia la historia, no cuando cambia el contenido.
- Degradacion, nunca falla del analisis: sin `.git`, con git ausente del PATH, o con repo shallow, el analisis de codigo termina igual y la dimension queda no disponible con motivo.

Aceptacion: en un repo con un archivo renombrado, la edad y el churn del archivo incluyen su historia previa al rename. En un workspace sin `.git`, el analisis termina exitoso y la dimension aparece deshabilitada con motivo.

### FR-2 Metricas de comportamiento -> SPEC-009.2

- Las cinco escalares de §6.3, cada una con formula, `polarity`, `aggregation` y `scale` declaradas.
- Ninguna metrica se inventa cuando falta su insumo: se omite. Un archivo sin historia no tiene metricas de comportamiento; no tiene ceros.

Aceptacion: cada metrica declara sus cuatro atributos y el compilador lo verifica. Un archivo agregado en el working tree y no commiteado no aporta ceros a ninguna referencia.

### FR-3 Referencia y color validos para distribuciones multiplicativas -> SPEC-009.3

- La referencia respeta el `scale` del descriptor.
- Umbrales de banda por dimension (§6.5).
- El panel de detalle muestra el valor crudo contra la referencia correspondiente a la escala; con escala logaritmica, la geometrica.
- La dimension de codigo no cambia de color: mismos valores, mismas bandas.

Aceptacion: con la distribucion de §6.4, el peor archivo real cae en banda 3 y no en banda 0. El reparto de bandas de la dimension de codigo es identico antes y despues, archivo por archivo.

### FR-4 Conmutador de dimension y paridad -> SPEC-009.4

- Control de dimension en la barra del dashboard, persistido en el estado de vista.
- Toda funcionalidad de la matriz §7.5 opera en las dos dimensiones o tiene un motivo escrito para no hacerlo.
- **La dimension activa es visible sin abrir el control.** Un grafo coloreado por comportamiento y uno coloreado por codigo son indistinguibles a simple vista y significan cosas opuestas: hace falta un indicador permanente, y la leyenda tiene que nombrar la dimension.
- Cambiar de dimension conserva seleccion, zoom, pan, nivel de agrupamiento y foco. Solo cambia lo que la dimension define.
- El filtro por metrica se resetea si la metrica seleccionada no existe en la dimension nueva, y el reset se traza.

Aceptacion: la matriz §7.5 sin casillas vacias. Cambiar de dimension y volver deja el grafo en el mismo estado, salvo el filtro por metrica si no aplicaba.

### FR-5 Persistencia y compatibilidad -> SPEC-009.1

- `schemaVersion` sube a 2. Un snapshot v1 se lee sin error: la dimension de comportamiento queda no disponible y la de codigo funciona igual.
- Identidades de autor con hash estable en el artefacto (§6.10).

Aceptacion: un `workspace-graph.json` producido antes de este spec abre el dashboard sin errores y con la dimension de codigo completa.

### 7.5 Matriz de paridad

Esto es lo que "hacer match de todas las funcionalidades" quiere decir, y es el criterio de que SPEC-009.4 esta terminado.

| Funcionalidad | Origen | En dimension de comportamiento |
|---|---|---|
| Tamano del nodo | SPEC-007 | churn en lugar de `lineCount` (§6.6) |
| Color y bandas | SPEC-007 | score sobre metricas de comportamiento, umbrales propios (§6.5) |
| Orden de apilado por riesgo | SPEC-007 | igual, sobre las bandas de la dimension activa |
| Referencia y desviaciones | SPEC-005 | respeta `scale` (§6.4) |
| Filtro por metrica y minimo | SPEC-002 | metricas de la dimension activa; reset trazado si no aplica |
| Graficos de barras | SPEC-002 | generico sobre `node.metrics`; solo cambia de que campo lee |
| Panel de detalle | SPEC-005 | filas de la dimension activa; distribucion de autores en propiedad |
| Panel de detalle de grupo | SPEC-008 | agregados de comportamiento, con las cotas marcadas (§6.9) |
| Agrupamiento por carpeta | SPEC-008 | agrega las dos dimensiones (§6.1) |
| Nivel y raiz comun | SPEC-008 | sin cambios: no lee metricas |
| Layout semantico y roles | SPEC-006 | sin cambios: clasifica por ruta |
| Foco por profundidad | SPEC-005 | sin cambios: recorre aristas |
| Excluir tests, busqueda | SPEC-002 | sin cambios |
| Metricas del sidebar | SPEC-001 | bloque de historia del archivo activo, con la fecha del run: el dato viene del snapshot y puede estar viejo |
| Leyenda | SPEC-007 | nombra la dimension y su escala |

La matriz cubre **lo que ya existe**. Las vistas nuevas —scatter, matriz, histograma, series— no son paridad: son funcionalidad nueva y estan en [SPEC-009-B](spec009B-impact-dimension.md). Mezclarlas aca convertiria "terminar la paridad" en un objetivo sin fondo.

## 8. Requerimientos No Funcionales

### NFR-1 Performance, con obligacion de medir

- Una sola invocacion de git por analisis; parseo por streaming.
- Con HEAD sin moverse, un segundo analisis no vuelve a leer la historia.
- **Medicion obligatoria** antes de cerrar SPEC-009.1, en un repo real de al menos 5000 commits: tiempo de la pasada de git, tamano del artefacto, y tiempo del `postMessage` del snapshot al webview. El resultado decide A o B de §6.7, y se escribe en el spec hijo.

### NFR-2 Determinismo

- Dos analisis del mismo commit dan artefactos identicos byte a byte, salvo timestamps del run.
- Ningun orden depende del orden de salida de git: se ordena por id antes de acumular.

### NFR-3 No regresion

- La dimension de codigo no cambia: mismas metricas, mismos tamanos, mismas bandas, mismo layout.
- Con la dimension de comportamiento no disponible, la aplicacion se comporta exactamente como hoy.
- Este spec no agrega ni quita aristas: el grafo inicial es identico al actual.

### NFR-4 Observabilidad

- `gitHistoryCollected commits=<n> files=<n> renames=<n> window=<d> shallow=<0|1> ms=<n>`
- `gitHistoryUnavailable reason=<no_repo|no_git|shallow|failed>`
- `dimensionChanged from=<id> to=<id> metricFilterReset=<0|1>`
- `behavioralBaseline metric=<name> scale=<linear|log> n=<n> reference=<v> spread=<v>`

### NFR-5 Privacidad

- Identidad de autor con hash estable en artefactos persistidos (§6.10).
- Ninguna vista ordena ni rankea por persona.

## 9. Contratos de Datos

### 9.1 Descriptor compartido

```ts
export type MetricScale = 'linear' | 'logarithmic';

export interface MetricDescriptor {
  name: string;
  description: string;
  polarity: MetricPolarity;
  aggregation: MetricAggregation;
  /**
   * Como se distribuyen los valores en un proyecto. Requerido: puntuar una metrica
   * multiplicativa en escala lineal pinta de verde sus propios outliers (SPEC-009 §6.4).
   */
  scale: MetricScale;
}
```

### 9.2 Nodo del grafo

```ts
export interface GraphNode {
  // ... campos actuales sin cambios
  /** Metricas de comportamiento. Ausente si el proyecto no tiene historia utilizable. */
  behavioralMetrics?: Record<string, number>;
}
```

Se agrega un campo en lugar de mezclar en `metrics` a proposito: el snapshot queda auto-descriptivo, ningun consumidor actual de `metrics` cambia de comportamiento, y el conmutador de dimension es un cambio de puntero y no un filtro por prefijo de string, que se filtraria a las etiquetas.

### 9.3 Estado de vista

```ts
export interface GraphViewState {
  // ... campos actuales
  /** Dimension activa. `code` es el default y el comportamiento historico. */
  dimension?: 'code' | 'behavioral';
  /** Ventana en dias, dentro de la recolectada. Solo si §6.7 resuelve B. */
  historyWindowDays?: number;
}
```

### 9.4 Indice de historia

Contrato a definir en SPEC-009.1, condicionado por la medicion de NFR-1. Campos minimos por registro: ruta canonica, sha del commit, fecha, autor con hash, lineas agregadas, lineas eliminadas, amplitud del commit.

## 10. Arquitectura y Plan de Componentes

### 10.1 Nuevos componentes

| Componente | Responsabilidad |
|---|---|
| `src/workspace/history/GitHistoryReader.ts` | invoca git y parsea por streaming. Unico que sabe de procesos |
| `src/workspace/history/GitHistoryIndex.ts` | los registros, canonicalizados por rename. Sin logica de metricas |
| `src/workspace/history/BehavioralMetricRegistry.ts` | catalogo de metricas de comportamiento, analogo a `MetricRegistry` |
| `src/workspace/history/GitHistoryCache.ts` | cache por sha de HEAD |
| `media/graph-dimensions.js` | perfiles y resolucion de la metrica activa. Modulo puro, testeable desde la suite |

`graph-dimensions.js` sigue el patron UMD-lite de `graph-filters` / `graph-layout` / `graph-encoding` / `graph-grouping`: global en el webview y `require` desde los tests.

### 10.2 Cambios en existentes

| Archivo | Cambio |
|---|---|
| `src/metrics/Metric.ts` | extraer `MetricDescriptor`, agregar `scale` requerido |
| ~30 clases de metrica | declarar `scale`. Mecanico |
| `WorkspaceAnalysisManager` | una fase de historia antes del loop por archivo; degradacion si no hay repo |
| `GraphBuilder` | poblar `behavioralMetrics` |
| `types.ts` | `schemaVersion` 2. `RelationType` **no cambia**: los tipos de relacion nuevos son de SPEC-009-B |
| `graph-encoding.js` | `SIZE_METRIC` pasa a parametro; umbrales de banda por dimension |
| `graph-filters.js` | referencia sensible a `scale` |
| `graph-grouping.js` | agregar tambien `behavioralMetrics` |
| `webview.js` | resolutor de metrica activa en un solo lugar; conmutador; indicador permanente |
| `template.html` / `styles.css` | control de dimension, indicador, leyenda por dimension |

## 11. Descomposicion en Specs Hijos

| Spec | Titulo | Entrega verificable |
|---|---|---|
| **SPEC-009.1** | Coleccion de historia de git | indice y artefactos en disco, `schemaVersion` 2, nada visual. Renames y shallow resueltos |
| **SPEC-009.2** | Contrato de descriptor de metrica | `scale` requerido, `MetricDescriptor` extraido, las ~30 clases migradas. Ninguna metrica cambia de valor |
| **SPEC-009.3** | Referencia robusta y bandas por dimension | resuelve SPEC-005 §15.1 y SPEC-007 §15.7. La dimension de codigo no cambia |
| **SPEC-009.4** | Conmutador de dimension y paridad | la matriz §7.5 completa, con las dimensiones que aporten 009-A y 009-B |

009.2 **es el contrato, no el catalogo**. Los catalogos viven en las dimensiones: las cinco escalares en SPEC-009-A y las cinco de segundo orden en SPEC-009-B. Es la consecuencia de §6.3: este spec dejo de tener metricas propias y quedo como lo que las dos dimensiones comparten.

Dependencias de las tres ramas:

```
009.1 ──► 009.2 ──► 009.3 ──► 009.4
   │                            ▲
   ├──► SPEC-009-A (A.1 … A.4) ─┤
   └──► SPEC-009-B (B.1 … B.6) ─┘
```

**009.3 va antes de 009.4, y no es negociable.** Si el conmutador llega primero, la primera cosa que el usuario ve al elegir una dimension de historia es un grafo casi todo verde con el peor archivo del repo en verde (§6.4). Es peor que no tener la funcionalidad: parece que el proyecto esta sano.

**Las dos dimensiones arrancan con 009.1 y vuelven a necesitar a este spec en 009.4**, cuando pasan a ser opciones del conmutador. En el medio avanzan solas:

- **SPEC-009-A** necesita ademas 009.2, porque extiende el contrato con `extremes-are-worse` y `min`.
- **SPEC-009-B** no necesita 009.2 ni 009.3 para su primera entrega: la tabla de acoplamiento oculto es una tabla sobre el indice, sin descriptor, sin referencia y sin canales de nodo. Es la pieza de mas valor por unidad de trabajo de los tres specs.

La ventana temporal como control de vista (§6.7 opcion B) queda en 009.1 como formato de datos y su control de UI en 009.4, junto al resto de la barra: agregar controles en momentos distintos a la misma barra es como se llega a una barra que no se puede usar.

## 12. Plan de Implementacion

Cada fase deja la aplicacion en un estado usable y verificable.

**Fase 1 - SPEC-009.1.** Lectura de historia, canonicalizacion de renames, cache por HEAD, artefacto v2, degradacion. Sin nada visual. Cierra con la medicion de NFR-1 y con la decision A/B de §6.7 escrita.

**Fase 2 - SPEC-009.2.** `MetricDescriptor` extraido, `scale` requerido, las ~30 clases de metrica migradas. Ninguna metrica cambia de valor: es una migracion de contrato, verificable con un test de no regresion archivo por archivo.

**Fase 3 - SPEC-009.3.** Referencia sensible a escala, umbrales por dimension, referencia geometrica en el detalle. Con test de no regresion sobre la dimension de codigo.

**Fase 4 - SPEC-009.4.** Conmutador, resolutor de metrica activa, paridad de la matriz §7.5, indicador permanente, control de ventana, persistencia. Aca la funcionalidad se vuelve visible, con las dimensiones que hayan entregado 009-A y 009-B.

A partir de la Fase 1 se abren las dos ramas hermanas en paralelo: [SPEC-009-A](spec009A-behavioral-dimension.md) y [SPEC-009-B](spec009B-impact-dimension.md).

## 13. Estrategia de Testing

### 13.1 Unit

- Parseo de `git log`: renames en cadena (A->B->C), merges, commits vacios, rutas con espacios y con UTF-8, `--numstat` con binarios (`-`/`-`).
- Cada metrica sobre un indice sintetico con el valor esperado calculado a mano.
- Referencia: la distribucion de §6.4 como caso de test, con el reparto de bandas esperado. Es el test que impide la regresion mas peligrosa del spec.
- Score: el caso de §6.5 con 14 y 6 metricas, verificando que los umbrales por dimension lo corrigen.
- Agregacion: que "eventos de cambio de archivo" suma exacto y que autores distintos esta marcado como cota.
- Perfiles de dimension: resolucion de metrica activa, metrica de tamano, disponibilidad.

### 13.2 Integration

- Repo de prueba fabricado con commits controlados: fechas, autores, renames, un merge, un commit masivo. Es el fixture central del spec, y SPEC-009-B lo reusa extendido.
- Workspace sin `.git`: analisis exitoso, dimension deshabilitada con motivo.
- Snapshot v1: abre sin error, dimension de codigo intacta.
- Ida y vuelta entre dimensiones conservando estado.

### 13.3 Visual

Pendiente de verificacion en el Extension Development Host, que sigue siendo el hueco de todos los specs anteriores:

- Que la dimension activa se reconozca sin abrir el control.
- Que la barra de herramientas siga siendo usable: ya tiene status, Depth, Group, View 2.0, Clear selection, Fit to screen, y ahora la dimension y posiblemente la ventana.

## 14. Riesgos y Mitigaciones

| Riesgo | Impacto | Mitigacion |
|---|---|---|
| Color de comportamiento sin referencia robusta | la funcionalidad miente y parece funcionar | 009.3 antes de 009.4, con el test de §6.4 |
| Renames no seguidos | cuatro metricas mal a la vez, sin sintoma | requisito de aceptacion de 009.1, no mejora |
| Tamano del snapshot con indice de commits | carga lenta del dashboard | topes duros, medicion obligatoria, fallback a A |
| Historia contaminada por commits masivos | escala destruida en todo el repo | tope de archivos por commit, lista de shas ignorados, trazado. El mismo tope lo necesita SPEC-009-B por costo de pares |
| Barra de herramientas saturada | la funcionalidad existe y no se encuentra | revisar el conjunto completo de controles en 009.4, no solo agregar |
| Bandas incomparables entre dimensiones | sobrealarma sistematica | umbrales por dimension y leyenda que nombra la dimension |
| Metricas de propiedad usadas para evaluar personas | dano real, fuera de lo tecnico | §6.10 como restriccion de diseno: concentracion, nunca ranking |
| `scale` requerido toca ~30 archivos | friccion de implementacion | mecanico, y con valor: auditar cuales metricas de codigo tambien son multiplicativas |
| Dimension exclusiva impide comparar | "este archivo esta sano en codigo y podrido en historia" no se puede ver de una | aceptado en el primer corte por pedido explicito. §16 lo deja abierto |

## 15. Criterios de Aceptacion (Measurable)

1. Un analisis de workspace en un repo con historia produce metricas de comportamiento para el 100% de los archivos que tienen al menos un commit en la ventana.
2. Un archivo renombrado conserva su historia previa en edad, churn y frecuencia.
3. Un workspace sin `.git` completa el analisis y muestra la dimension deshabilitada con motivo.
4. Un snapshot v1 abre el dashboard sin errores, con la dimension de codigo completa.
5. Sobre la distribucion de §6.4, el archivo de churn 4000 cae en banda 3.
6. El reparto de bandas de la dimension de codigo es identico antes y despues del spec, archivo por archivo.
7. La cantidad de aristas visibles del grafo es identica a la de hoy: este spec no toca relaciones.
8. Cada casilla de la matriz §7.5 esta implementada o tiene motivo escrito.
9. Cambiar de dimension y volver deja seleccion, zoom, pan, nivel y foco intactos.
10. Un segundo analisis sin mover HEAD no vuelve a leer la historia.
11. Ningun artefacto persistido contiene nombres ni emails de autor en claro.
12. Dos analisis del mismo commit producen artefactos identicos salvo timestamps.

## 16. Decisiones Abiertas

1. **Ventana temporal: A o B (§6.7).** Recomendacion B acotada; la decision se cierra con la medicion de NFR-1 en Fase 1. Es la unica decision que cambia materialmente el tamano del trabajo.
2. **Umbrales por dimension o normalizar el denominador (§6.5).** Recomendacion umbrales por dimension, por no tocar el color de la dimension de codigo.
3. **Exclusividad de las dimensiones.** Las notas piden exclusividad y asi esta especificado. Con tres dimensiones el argumento del cruce se vuelve mas fuerte: "sano en codigo, de un solo autor, y caro de cambiar" son tres lecturas que hoy hay que hacer una por vez. Un modo de comparacion es un spec propio, no una variante de este.
4. **Que hace el grafo en la dimension `Impact`.** Es la unica que no tiene ninguna metrica de nodo, asi que al conmutar el grafo pierde color y tamano. La alternativa es que conserve el encoding de la dimension anterior. SPEC-009-B §17 decision 7.
5. **3D.** Fuera de alcance. La unica cosa que este spec hace al respecto es no cerrar la puerta, eligiendo B en §6.7.

Las decisiones propias de cada dimension —umbral de abandono, oraculo de defectos, volatilidad de contexto, superficie de analisis— viven en el §14 de SPEC-009-A y el §17 de SPEC-009-B, junto a las metricas a las que pertenecen.

## 17. Siguiente Paso Recomendado

**SPEC-009.1**, y dentro de ella lo primero es la medicion de NFR-1 sobre un repo real: decide la decision abierta 1 —la ventana temporal—, la unica que cambia el tamano del resto del trabajo. Escribir el spec hijo despues de medir, no antes.

La misma pasada de medicion resuelve la decision abierta 2 de SPEC-009-A: cuanto cuesta `--numstat` contra solo metadatos. Conviene medir las dos juntas.

Apenas exista el indice, las dos ramas hermanas se abren en paralelo. Por valor sobre trabajo, en este orden:

1. **SPEC-009-B.1** — tabla de acoplamiento oculto. No necesita descriptor, ni referencia, ni dimension, ni canales de nodo: una tabla sobre el indice que responde algo que ninguna vista del producto responde hoy.
2. **SPEC-009-A.1** — las cinco metricas de comportamiento. Cuatro salen de metadatos de commit y solo churn necesita `--numstat`; sin vistas nuevas y sin canales nuevos.

## Anexo A: Notas originales

En [`super-spec-git-metrics.md`](super-spec-git-metrics.md), sin editar.

Diferencias entre las notas y este spec, con su motivo:

| Notas | Spec | Motivo |
|---|---|---|
| diez metricas al mismo nivel | **dos dimensiones**: cinco escalares en SPEC-009-A, cinco de segundo orden en SPEC-009-B | los dos cortes coinciden — las que caben en un canal de nodo son las que hablan del archivo en el tiempo (§6.3) |
| una dimension `Behavioral` | este spec no define ninguna: es el modelo y la infraestructura de las dos | referencia, bandas y denominador del score se calculan dentro de la dimension, asi que mezclar los dos lentes diluye los dos (§6.3) |
| tres grupos: Velocidad, Arquitectura, Ingenieria | agrupacion de presentacion | no cambian ningun canal visual |
| "hacer match de todas las funcionalidades" | matriz de paridad §7.5 | para que sea verificable y no una intencion |
| — | ventana temporal | ninguna de las metricas significa algo sin ella (§6.7) |
| — | escala logaritmica en la referencia | sin ella el color pinta verde los hotspots (§6.4) |
| — | restriccion etica en metricas de propiedad | miden personas (§6.10) |
