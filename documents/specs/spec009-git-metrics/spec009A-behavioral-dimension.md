# SPEC-009-A: Dimension de Comportamiento

## 1. Control del Documento

| Campo | Valor |
|---|---|
| Id | SPEC-009-A |
| Tipo | Superspec hermano de SPEC-009: misma vision de dimension, otra dimension |
| Estado | Propuesto |
| Depende de | **SPEC-009.1** (indice de historia de git), **SPEC-009.2** (contrato de descriptor) y **SPEC-009** §6.1 (modelo de dimension) |
| Reusa | SPEC-005 (referencia y desviaciones), SPEC-007 (tamano y color), SPEC-008 (agrupamiento) |
| Spec hermano | [SPEC-009-B](spec009B-impact-dimension.md): dimension de Impacto, con las cinco metricas de segundo orden |
| Notas originales | [`super-spec-git-metrics.md`](super-spec-git-metrics.md) |

**Metricas cubiertas.** Las cinco escalares por archivo: **Change Frequency**, **Code Churn**, **Knowledge Ownership**, **Ownership Fragmentation** y **Code Age / Abandonment**. Es la dimension `behavioral` que SPEC-009 anticipaba; este spec la define entera y SPEC-009 queda como el modelo y la infraestructura que comparte con SPEC-009-B.

## 2. Contexto

SPEC-009 clasifico las diez metricas de las notas por forma, y cinco son un escalar por archivo. Esas cinco son esta dimension. Miradas juntas tienen **dos lobulos** que se leen bien uno al lado del otro:

| Lobulo | Metrica | Que mide | Que responde |
|---|---|---|---|
| **Actividad** | Change Frequency | cuantas veces se toco | sigue vivo? |
| | Code Churn | cuanto codigo se agrego, borro y reescribio | cuanto se movio? |
| | Code Age / Abandonment | hace cuanto no se toca | lo abandonamos? |
| **Propiedad** | Knowledge Ownership | que fraccion escribio el autor principal | cuanta gente sabe de esto? |
| | Ownership Fragmentation | cuanta gente distinta lo toca | tiene dueno, o demasiados? |

Juntas responden **como se comporta este archivo en el tiempo y quien lo sostiene** — que es literalmente lo que las notas piden con `Behavioral metrics`. Es una pregunta distinta de "como esta escrito" (dimension `code`) y de "cuanto cuesta cambiarlo" (SPEC-009-B).

Los dos lobulos no son subdimensiones: comparten referencia, bandas y score. Son una ayuda de lectura, del mismo tipo que los tres grupos que proponen las notas al final.

### 2.1 Cuatro de las cinco no necesitan `--numstat`, y conviene no perderlo

Hay una asimetria tecnica que vale declarar porque tiene consecuencias operativas:

| Metrica | Formula | Insumo |
|---|---|---|
| Change Frequency | commits que tocan la ruta | ruta |
| Code Age | hoy − fecha del ultimo commit | ruta + fecha |
| Knowledge Ownership | max sobre autores de (sus commits / total) | ruta + autor |
| Ownership Fragmentation | autores distintos | ruta + autor |
| **Code Churn** | **suma de lineas agregadas + borradas** | **ruta + conteo de lineas** |

Las primeras cuatro salen de `(ruta, autor, fecha)`: `git log --name-only` alcanza. **Churn es la unica que necesita `--numstat`**, que es muchisima mas salida que parsear y que ademas no significa nada en binarios ni en archivos generados.

Eso no es un argumento para sacar churn —es la metrica del argumento mas fuerte de las notas sobre IA: "produces 10 000 lineas, pero si despues borras 9 000, el costo fue enorme"—. Es un argumento para que la dimension tenga **modo degradado explicito**: si numstat no esta disponible o su costo no cierra en la medicion de NFR-1, la dimension entrega **cuatro de cinco** metricas y lo dice, en lugar de no estar. Ninguna otra dimension del producto tiene esa propiedad, y se pierde si churn se trata como una metrica mas (FR-2, NFR-1).

## 3. Problema

1. **Dos de las cinco no son monotonas, y el contrato de metrica no lo admite.** Las notas lo dicen: en fragmentacion "debe existir equilibrio", y la edad "no siempre es malo... puede significar codigo perfecto, o codigo olvidado". `MetricPolarity` solo tiene `higher-is-worse`, `higher-is-better` y `neutral`, y los tres asumen que una punta es peor que la otra. Declararlas `neutral` las deja **fuera del score de anomalia**: se recolectan y despues se ignoran.
2. **Knowledge Ownership y Ownership Fragmentation miden el mismo hecho invertido.** El score promedia sobre las metricas consideradas, asi que un archivo con un solo dueno recibe **dos** desviaciones malas por **un** solo hecho. Medido en §6.2: sube una banda entera.
3. **Cinco metricas en el catalogo no son cinco en el score: son tres.** Churn se va por tener canal propio y Knowledge Ownership por colinealidad, y un denominador de 3 es el peor caso de sobrealarma de todo el producto. Medido en §6.5.
4. **El valor de propiedad de una carpeta se puede invertir al agregarlo.** No es imprecision: una carpeta con tres archivos, cada uno 100% de un autor distinto, agrega a "un solo dueno, riesgo maximo" cuando la verdad es el caso mas sano posible. Medido en §6.3.
5. **La edad no se puede guardar.** Depende de la hora en que se mira, y guardarla romperia el determinismo que pide SPEC-009 NFR-2.
6. **Dos de las cinco miden personas con nombre y apellido**, y el artefacto suele estar versionado. En SPEC-009 esto era una nota al pie sobre dos de diez metricas.

## 4. Objetivo del Spec

Definir la dimension `behavioral` sobre esas cinco metricas, resolviendo las cuatro cosas que las separan de las metricas de codigo: que no todas son monotonas, que dos son colineales, que el score se queda con tres, y que dos se agregan mal por carpeta.

## 5. Alcance

### 5.1 In scope

- La dimension `behavioral` como opcion del conmutador de SPEC-009 FR-4.
- Las cinco metricas con formula, polaridad, agregacion y escala.
- Extension del contrato de polaridad para metricas no monotonas (§6.1).
- Tratamiento de la colinealidad y del denominador del score (§6.2, §6.5).
- Agregacion por carpeta correcta o marcada como cota, nunca invertida (§6.3).
- Edad derivada en la vista, no persistida (§6.4).
- Modo degradado sin `--numstat`, con cuatro de cinco metricas (§2.1).
- Restriccion de reporte sobre metricas de personas (§6.6).
- Reuso completo de los canales de nodo: tamano, color, referencia, plots y paneles. `primarySurface: 'graph'`.

### 5.2 Out of scope

- Las cinco metricas de segundo orden y sus vistas: son SPEC-009-B.
- La coleccion de historia: es SPEC-009.1, y es la dependencia de datos.
- El contrato base de descriptor y la migracion de las ~30 clases: es SPEC-009.2. Este spec lo **extiende** con dos valores (§6.1), no lo crea.
- Vistas nuevas. Esta dimension **no agrega ninguna superficie**: usa el grafo y los paneles que ya existen. Es lo que la hace la mas barata de las dos dimensiones de historia.
- Identificar personas por productividad, ranking o comparacion. Prohibido por §6.6, no omitido.

## 6. Modelo Conceptual

### 6.1 Dos de las cinco son malas en las dos puntas, y hoy eso no se puede declarar

Las notas son explicitas:

> **Ownership Fragmentation.** Mucha fragmentacion puede significar mala coordinacion, demasiados equipos, falta de dueno. Muy poca puede indicar silos, dependencia de expertos. **Debe existir equilibrio.**

> **Code Age.** No siempre es malo. Puede significar codigo perfecto. O codigo olvidado.

El contrato actual es:

```ts
export type MetricPolarity = 'higher-is-worse' | 'higher-is-better' | 'neutral';
```

Los tres valores asumen monotonia. Y no es un problema de documentacion: `deviationValence` tiene tres ramas y las metricas `neutral` devuelven `'neutral'` siempre, con lo cual `computeAnomalyScore` —que solo suma las `concerning`— **las ignora por completo**. Una metrica declarada `neutral` se recolecta, se muestra en el panel, y no participa del color. Para fragmentacion eso es exactamente lo contrario de lo que se quiere: los dos extremos son los casos que hay que ver.

Se agrega un cuarto valor:

```ts
export type MetricPolarity =
  | 'higher-is-worse'
  | 'higher-is-better'
  | 'extremes-are-worse'   // nuevo: las dos puntas son malas, el medio es sano
  | 'neutral';
```

Consecuencias, todas en modulos puros y todas testeables:

- **`deviationValence`** para `extremes-are-worse` devuelve `'concerning'` en las dos direcciones, con magnitud `|z|`. Nunca `'reassuring'`: alejarse de la mediana nunca es tranquilizador para estas metricas.
- **La barra divergente del panel de detalle** deja de tener dos brazos de significado opuesto. Los dos brazos son rojos, y el brazo largo indica de que lado esta el problema —silo o desbande— sin decir que uno de los dos esta bien. Es un cambio de CSS mas que de logica: `data-valence="concerning"` en las dos direcciones, con `data-side` para saber cual.
- **El score no cambia de formula.** Suma `|z|` de las `concerning` igual que hoy; simplemente ahora hay metricas que aportan desde las dos puntas.

Polaridad de las cinco, con la escala **medida** en §6.5:

| Metrica | Polaridad | Por que |
|---|---|---|
| Change Frequency | `higher-is-worse` | volatilidad alta es la senal; baja se lee por Code Age |
| Code Churn | `higher-is-worse` | retrabajo. Monotona y sin ambiguedad |
| Code Age | `extremes-are-worse` | recien tocado y nunca tocado son dos problemas distintos y los dos son problemas |
| Knowledge Ownership | `higher-is-worse` | concentracion es riesgo. El piso lo cubre fragmentacion |
| Ownership Fragmentation | `extremes-are-worse` | textual en las notas: debe existir equilibrio |

### 6.2 Knowledge Ownership y Ownership Fragmentation son el mismo hecho, contado dos veces

Si un autor escribio el 95%, entonces hay pocos autores. Las dos metricas se mueven juntas por construccion, y el score las cuenta como dos evidencias independientes.

Medido, con un archivo de bus factor 1 y el resto de las metricas en la mediana:

| Metricas que aportan | score | banda |
|---|---|---|
| 4, con las dos de propiedad marcando z = 2 | 1.00 | **2 - Off the norm** |
| 3, con una sola senal de propiedad | 0.67 | 1 - Drifting |

**Una banda entera de diferencia por un solo hecho contado dos veces.**

Tres salidas, y conviene descartar las dos malas explicitamente:

- **Sacar una de las dos del catalogo.** Barato y equivocado: no son redundantes en el detalle. "95% de un autor" y "7 autores distintos" describen situaciones distintas cuando el archivo es grande, y el panel las necesita a las dos.
- **Ponderar cada metrica en el score.** Resuelve esto e introduce un numero mas que calibrar sin base.
- **Elegida: las dos siguen en el catalogo y en el panel, y solo una entra al score.** El score usa **Ownership Fragmentation**, porque con `extremes-are-worse` cubre las dos patologias —silo y desbande— mientras que Knowledge Ownership solo cubre el silo. La otra queda como metrica de lectura, igual que la metrica de tamano queda fuera del score por tener su propio canal (SPEC-007 FR-2).

Esto generaliza el mecanismo que ya existe: `METRICS_WITH_OWN_CHANNEL` es hoy el conjunto de metricas excluidas del score. Se renombra a algo como `METRICS_EXCLUDED_FROM_SCORE` y se le agrega el **motivo** por metrica —`own-channel` o `collinear`—, para que la exclusion sea documentada y no una lista opaca. Con churn en la dimension hay dos motivos distintos conviviendo, asi que la lista sin motivo dejaria de ser legible.

### 6.3 El valor de propiedad de una carpeta se puede invertir

SPEC-008 agrega una carpeta combinando los valores por archivo con `sum`, `average` o `max`. Para Knowledge Ownership eso no da un valor impreciso: da el valor **opuesto**.

Medido, con una carpeta de tres archivos, cada uno 100% de un autor distinto:

| | Valor |
|---|---|
| ownership por archivo | 1.00, 1.00, 1.00 |
| agregado con `average` o `max` | **1.00** → "un solo dueno, riesgo maximo" |
| verdad recalculada desde los registros | **0.33** → tres autores, bus factor 3, el caso mas sano |

El agregado dice el peor caso donde la verdad es el mejor. Un color rojo sobre una carpeta que esta perfectamente distribuida.

Lo mismo, mas suave, con Ownership Fragmentation: los autores distintos de una carpeta no son la suma, ni el promedio, ni el maximo de los autores por archivo.

Y con Change Frequency, la trampa que SPEC-009 §6.9 ya documento: tres archivos con 10 commits cada uno no dan una carpeta de 30, porque un commit que toca dos se cuenta dos veces.

Tratamiento, metrica por metrica:

| Metrica | Agregacion | Estado del valor de grupo |
|---|---|---|
| Change Frequency | `sum` | **exacto**, redefinida como "eventos de cambio de archivo": cuantas veces se toco un archivo aca adentro. Eso si es aditivo y si es lo que se le pregunta a una carpeta |
| Code Churn | `sum` | **exacto**. Las lineas de un commit se atribuyen a un archivo cada una, asi que sumarlas por carpeta no duplica nada. Es la unica de las cinco que se agrega sin ninguna salvedad |
| Code Age | `min` | **exacto** definida como "hace cuanto no se toca **nada** aca", que es el minimo de las edades. Obliga a agregar `min` al contrato, que hoy tiene `sum`, `average`, `max` y `none` |
| Knowledge Ownership | `none` | **no agregable**. Declarada `none` en lugar de dar un numero invertido. El panel de grupo la muestra recalculada desde los registros si el indice esta persistido, y si no, no la muestra |
| Ownership Fragmentation | `max` | **cota inferior**, marcada como tal en el panel |

Vale notar el contraste: churn es la unica que se agrega limpio, y es tambien la unica que necesita `--numstat`. Las cuatro baratas de recolectar son las cuatro problematicas de agregar.

La decision de fondo: **antes que un numero invertido, ninguno.** `none` ya existe en el contrato para `objectType` con el mismo criterio —"mejor que falte a mostrar un numero que no sabemos interpretar"— y aca se usa por un motivo mas fuerte: no es que no sepamos interpretarlo, es que sabemos que dice lo contrario.

Se mantiene la normalizacion por archivo de SPEC-008 §6.4 para las agregables.

### 6.4 La edad no se guarda, se deriva

Code Age es `hoy − fecha del ultimo commit`. Los dos terminos tienen que ir a lugares distintos:

- **En el snapshot va la fecha**, absoluta.
- **La edad se calcula al renderizar.**

Dos motivos independientes, y los dos son suficientes:

1. **Correctitud.** Un dashboard abierto sobre un snapshot de hace tres meses mostraria todas las edades tres meses viejas, sin ninguna senal de que estan viejas.
2. **Determinismo.** SPEC-009 NFR-2 pide que dos analisis del mismo commit den artefactos identicos salvo timestamps del run. Una edad persistida cambia con la hora de reloj, asi que guardarla rompe la propiedad.

Consecuencia en el contrato: `behavioralMetrics` es `Record<string, number>` y una fecha no es un numero. Se guarda como epoch en milisegundos, que sigue siendo un numero y ademas es determinista. El nombre de la metrica en el snapshot es la fecha (`lastChangedAt`) y la que se muestra y se puntua es la edad derivada (`codeAge`). Esa distincion tiene que estar explicita, porque una metrica que aparece en el snapshot con un nombre y en la UI con otro es una trampa para el que la lea despues.

### 6.5 Las cinco no comparten escala: dos son logaritmicas y tres son lineales

SPEC-009 §6.4 midio que el churn es multiplicativo y que puntuarlo en escala lineal pinta de verde sus propios outliers. Eso podria leerse como "las metricas de git son logaritmicas". **No lo son**, y aplicar log a las tres que no lo necesitan las empeora.

Medicion sobre distribuciones plausibles de 200 archivos, contando el reparto de bandas (0/1/2/3):

| Metrica | sigma / media | lineal | sobre log1p | Escala |
|---|---|---|---|---|
| Change Frequency | 3.51 | 190/4/2/4 | **175/6/8/11** | `logarithmic` |
| Code Churn | 13.2 (SPEC-009 §6.4) | 200/0/0/1 | **160/17/15/9** | `logarithmic` |
| Code Age | 1.11 | **51/111/25/13** | 54/60/86/0 | `linear` |
| Knowledge Ownership | 0.34 | **53/68/72/7** | 52/64/81/3 | `linear` |
| Ownership Fragmentation | 0.55 | **60/67/73/0** | 60/67/73/0 | `linear` |

Lectura:

- **Las dos de volumen colapsan en lineal.** Churn deja 200 de 201 en banda 0 y Change Frequency 190 de 200: el mismo modo de falla, y es el que hace que el peor archivo del repo se pinte de verde. Las dos necesitan log.
- **Code Age empeora con log**: la banda 3 queda **vacia** y 86 archivos se amontonan en banda 2. Tiene sentido: la edad esta acotada por la vida del repo, no crece multiplicativamente.
- **Las dos de propiedad son indiferentes**, porque una es una fraccion en [0, 1] y la otra un entero chico. Aplicar log a una fraccion no tiene ni siquiera un significado.

Dos de cinco logaritmicas y tres lineales. Por eso `scale` es un campo **por metrica** y no una propiedad de la dimension: si fuera de la dimension, esta tendria que elegir entre romper las de volumen o romper la edad.

### 6.5.1 Cinco metricas en el catalogo, tres en el score

Las exclusiones de §6.2 y del canal de tamano no son independientes del color: **reducen el denominador**. Con churn alimentando el tamano (§6.7) y Knowledge Ownership afuera por colinealidad, al score le quedan tres: Change Frequency, Code Age y Ownership Fragmentation.

Y tres es el peor denominador de todo el producto. Medido, con el mismo perfil de gravedad:

| Metricas en el score | dos malas con z = 2 | **una sola** mala con z = 2 |
|---|---|---|
| 14 — `code` | 0.29 → banda 0 | 0.14 → banda 0 |
| 5 | 0.80 → banda 1 | 0.40 → banda 0 |
| **3 — esta dimension** | **1.33 → banda 2** | **0.67 → banda 1** |

Con tres metricas, **una sola desviacion de z = 2 ya lee "Drifting"**, donde la misma desviacion en la dimension de codigo lee "Within the norm". No es un error del score: es que el promedio sobre pocas metricas es sensible por construccion.

Dos consecuencias que hay que fijar:

1. **Los umbrales por dimension de SPEC-009 §6.5 dejan de ser una mejora y pasan a ser un requisito de esta dimension.** Sin ellos, el primer repo que se abra en `behavioral` va a estar lleno de naranja.
2. **Agregar una metrica al catalogo puede endurecer el color en lugar de suavizarlo**, si la metrica se lleva un canal. Es contraintuitivo y conviene que este escrito: churn entra al catalogo, se va del score, y el score queda mas sensible que antes.

### 6.6 Dos de las cinco miden personas

En SPEC-009 §6.10 esto era una restriccion sobre dos de diez metricas. Aca son dos de cinco, y la restriccion pasa de nota al pie a requisito de primera linea.

1. **La unidad de reporte es la concentracion de riesgo, nunca el ranking de personas.** "Bus factor 1" es la lectura correcta y es la que piden las notas. "Ana escribio el 95%", presentado como merito o como falta, no. La UI muestra la concentracion y la cantidad de autores; la identidad aparece en el detalle porque sin ella la metrica no es accionable, y **en ninguna vista se ordena, rankea ni compara por persona**.
2. **Ninguna vista agrega por autor.** No hay "archivos de Ana". Ese corte convierte la herramienta en otra cosa, y una vez que existe no se puede controlar como se usa.
3. **El artefacto persistido lleva la identidad con hash estable.** La UI es local; el artefacto se commitea. Es la asimetria que decide el default.
4. **El texto de la UI nombra el riesgo, no a la persona.** "Knowledge concentrated in 1 author" antes que el nombre. El nombre esta un nivel mas abajo, para quien lo necesita.

Esto no es decoracion etica: es tambien correctitud de producto. La pregunta que la metrica responde bien es "que pasa si esta persona se va", y esa pregunta no necesita comparar personas entre si.

### 6.7 Churn resuelve la metrica de tamano

Sin churn, esta dimension no tenia con que llenar el canal de tamano: ninguna de las otras cuatro es una magnitud extensiva del tipo "cuanto hay aca", y la unica candidata —Change Frequency— ya alimenta el color. La recomendacion iba a ser reusar `lineCount` de la dimension de codigo.

Churn lo resuelve sin prestamos. Es extensiva, responde exactamente "cuanto codigo paso por aca" —el analogo directo de `lineCount`— y SPEC-009 §6.6 ya la **midio** como la mejor de las candidatas: con la saturacion en p75 y el area proporcional al valor, churn usa 13 de los 15 radios enteros disponibles contra 6 de 15 de `lineCount`. Usa mejor el canal que la metrica que hoy lo ocupa.

`sizeMetric: 'codeChurn'`. Y la leyenda tiene que decirlo, porque el mismo circulo grande significa "mucho codigo" en una dimension y "mucho movimiento" en la otra.

La contra, ya anotada en §6.5.1: al tomar el canal, churn sale del score y el denominador baja a tres.

### 6.8 Lo que esta dimension no cambia

Es la mas barata de las dos dimensiones de historia precisamente por esto:

- **No agrega superficie.** `primarySurface: 'graph'`, `views: []`. Usa el grafo, la leyenda, los plots y los dos paneles de detalle que ya existen.
- **No agrega tipos de relacion.** Las relaciones de codigo quedan intactas.
- **No toca layout, foco, agrupamiento, nivel, raiz comun, filtros ni busqueda.** Ninguno lee metricas.
- **No agrega ningun canal.** Reusa tamano y color con otras metricas, que es exactamente lo que el modelo de dimension de SPEC-009 §6.1 existe para permitir.

## 7. Requerimientos Funcionales

### FR-1 La dimension `Behavioral` en el conmutador

- Opcion del mismo control de SPEC-009 FR-4, sin controles nuevos. `primarySurface: 'graph'`, `views: []`, `sizeMetric: 'codeChurn'`.
- No disponible sin indice de historia: deshabilitada con motivo, nunca vacia.
- Conserva seleccion, zoom, pan, nivel de agrupamiento y foco al entrar y al salir.
- El indicador permanente de dimension de SPEC-009 FR-4 la nombra, y la leyenda dice que metrica alimenta el tamano.

Aceptacion: entrar y volver deja el grafo en el mismo estado. Con `code` activa, la aplicacion se comporta exactamente como hoy.

### FR-2 Las cinco metricas, con modo degradado

- Formula, `polarity`, `aggregation` y `scale` declaradas segun §6.1, §6.3 y §6.5.
- Las cuatro de metadatos se calculan con `(ruta, autor, fecha)`; **churn es la unica que consume `--numstat`** (§2.1).
- **Modo degradado**: sin numstat disponible o utilizable, la dimension entrega cuatro de cinco metricas y lo declara. No queda no disponible, y churn no se rellena con ceros.
- Sin churn, el canal de tamano cae a `lineCount` y la leyenda lo dice.
- Un archivo sin ningun commit en la ventana no tiene metricas de comportamiento; **no tiene ceros**.
- Identidades de autor resueltas por mailmap (SPEC-009 §6.8), o la fragmentacion queda inflada.

Aceptacion: el compilador verifica los cuatro atributos de cada una. En modo degradado el grafo se dibuja con cuatro metricas y el tamano por `lineCount`, con el aviso visible. Un archivo nuevo sin commitear no aporta valores a ninguna referencia. Un autor con dos emails cuenta como uno.

### FR-3 Polaridad de extremos

- Cuarto valor `extremes-are-worse` en `MetricPolarity`.
- `deviationValence` devuelve `concerning` en las dos direcciones para esas metricas, con magnitud `|z|`.
- El panel de detalle muestra los dos brazos como preocupantes, con indicacion de lado.
- Las tres polaridades existentes no cambian de comportamiento.

Aceptacion: un archivo con fragmentacion muy por debajo de la mediana y otro muy por encima **los dos** aportan al score. Con `neutral` ninguno aportaria: es el caso de test que fija la diferencia.

### FR-4 Exclusiones del score y umbrales de banda

- Knowledge Ownership queda fuera del score por **colinealidad**; churn queda fuera por **canal propio**. Las dos dentro del panel.
- La constante de exclusion registra el motivo por metrica, no solo el nombre: con dos motivos distintos conviviendo, una lista de nombres deja de ser legible.
- **Umbrales de banda propios de la dimension** (SPEC-009 §6.5): con tres metricas en el score, los umbrales de la dimension de codigo sobrealarman de forma sistematica (§6.5.1).

Aceptacion: un archivo de bus factor 1 puntua igual que si tuviera una sola senal de propiedad, no una banda mas. Un archivo con una unica desviacion de z = 2 no cae en banda 1 solo por estar en una dimension de tres metricas.

### FR-5 Agregacion por carpeta

- `min` agregado al contrato de agregacion, para Code Age.
- Knowledge Ownership declarada `none`: **no se muestra un valor de grupo invertido**.
- Ownership Fragmentation marcada como cota inferior en el panel de grupo.
- Change Frequency redefinida como eventos de cambio de archivo, exacta y aditiva.
- Code Churn `sum`, exacta y sin salvedades, con la normalizacion por archivo de SPEC-008 §6.4 para el color.

Aceptacion: una carpeta con tres archivos, cada uno 100% de un autor distinto, **no** muestra ownership 1.00. Es el caso medido en §6.3 y es el test central del spec.

### FR-6 Edad derivada

- El snapshot guarda `lastChangedAt` en epoch ms; la UI deriva y muestra `codeAge`.
- La correspondencia entre los dos nombres esta documentada donde se define la metrica.

Aceptacion: dos analisis del mismo commit producen artefactos identicos. Abrir un snapshot viejo muestra edades actualizadas a hoy, no congeladas.

### FR-7 Reporte de metricas de personas

- Concentracion y cantidad de autores en el nivel principal; identidad un nivel mas abajo.
- **Ninguna vista ordena, agrupa, rankea ni compara por autor.**
- Identidad con hash estable en artefactos persistidos.
- Los textos de UI nombran el riesgo antes que la persona.

Aceptacion: no existe ningun control que agrupe por autor. Ningun artefacto persistido contiene nombres ni emails en claro.

## 8. Requerimientos No Funcionales

### NFR-1 Nucleo barato, churn aparte

- Las cuatro de metadatos **no consumen `--numstat`**. Es una propiedad a preservar, no una optimizacion: es lo que permite el modo degradado de FR-2 y lo que hace que la dimension funcione en repos donde el conteo de lineas es inutil o gigante.
- **Medicion comparativa obligatoria** de la pasada con numstat contra la de solo metadatos, en un repo real. Dos numeros: tiempo y bytes de salida. El resultado decide si churn se recolecta siempre o solo cuando se pide.
- Con HEAD sin moverse, un segundo analisis no vuelve a leer la historia (heredado de SPEC-009 NFR-1).

### NFR-2 Determinismo

Mismo commit, artefactos identicos. La edad, que es lo unico dependiente del reloj, no se persiste (§6.4).

### NFR-3 No regresion

- Con la dimension en `code`, todo se comporta como hoy.
- Agregar `extremes-are-worse` y `min` no cambia el comportamiento de ninguna metrica existente. Test archivo por archivo sobre la dimension de codigo.

### NFR-4 Observabilidad

- `behavioralMetrics files=<n> authors=<n> mailmapMerged=<n> numstat=<0|1> ms=<n>`
- `behavioralDegraded reason=<no_numstat|numstat_too_large> metrics=4 sizeMetric=lineCount`
- `polarityExtremes metric=<name> belowMedian=<n> aboveMedian=<n>`
- `scoreDenominator dimension=behavioral considered=<n> excluded=<name:reason,...>`
- `groupAggregationSkipped metric=<name> reason=not_decomposable`
- `codeAgeDerivedAt=<iso> snapshotRunAt=<iso>` — para que se vea cuando el snapshot es viejo

### NFR-5 Privacidad

Es NFR y es FR (FR-7), a proposito: dos de las cinco metricas miden personas.

## 9. Contratos de Datos

```ts
/** Cuarto valor: las dos puntas son malas y el medio es sano (SPEC-009-A §6.1). */
export type MetricPolarity =
  | 'higher-is-worse'
  | 'higher-is-better'
  | 'extremes-are-worse'
  | 'neutral';

/** `min` se agrega para Code Age: la carpeta es tan vieja como su archivo mas reciente. */
export type MetricAggregation = 'sum' | 'average' | 'max' | 'min' | 'none';

/** Motivo por el que una metrica no entra al score de anomalia (§6.2, §6.5.1). */
export type ScoreExclusion = 'own-channel' | 'collinear';

/** Descriptores de las cinco. Los valores son los medidos en §6.1, §6.3 y §6.5. */
export const BEHAVIORAL_METRICS = [
  { name: 'changeFrequency',        polarity: 'higher-is-worse',     aggregation: 'sum',   scale: 'logarithmic' },
  { name: 'codeChurn',              polarity: 'higher-is-worse',     aggregation: 'sum',   scale: 'logarithmic', excludedFromScore: 'own-channel' },
  { name: 'lastChangedAt',          polarity: 'extremes-are-worse',  aggregation: 'min',   scale: 'linear' },
  { name: 'knowledgeOwnership',     polarity: 'higher-is-worse',     aggregation: 'none',  scale: 'linear',      excludedFromScore: 'collinear' },
  { name: 'ownershipFragmentation', polarity: 'extremes-are-worse',  aggregation: 'max',   scale: 'linear' }
] as const;

/** Requiere `--numstat`. Sin ella la dimension corre degradada con cuatro metricas (§2.1, FR-2). */
export const METRICS_REQUIRING_NUMSTAT = ['codeChurn'] as const;

/** Distribucion de autoria de un archivo, para el panel de detalle. Identidad hasheada. */
export interface OwnershipBreakdown {
  /** Hash estable, no nombre ni email (§6.6). */
  authorId: string;
  /** Nombre para mostrar, solo en memoria; nunca se persiste. */
  displayName?: string;
  commits: number;
  share: number;
}
```

Estado de vista: el `dimension` de SPEC-009 §9.3 admite `'behavioral'`, y se agrega `behavioralDegraded?: boolean` para que la UI pueda avisar (FR-2).

## 10. Arquitectura y Plan de Componentes

### 10.1 Nuevos componentes

| Componente | Responsabilidad |
|---|---|
| `src/workspace/history/BehavioralMetrics.ts` | las cinco sobre el indice de historia. Sin acceso a contenido de archivos |
| `src/workspace/history/AuthorIdentity.ts` | resolucion por mailmap y hash estable |

No hay modulo nuevo en `media/`: esta dimension no agrega vistas.

### 10.2 Cambios en existentes

| Archivo | Cambio |
|---|---|
| `src/metrics/Metric.ts` | `extremes-are-worse` en `MetricPolarity`, `min` en `MetricAggregation` |
| `media/graph-filters.js` | `deviationValence` para la polaridad de extremos |
| `media/graph-encoding.js` | exclusiones del score con motivo; `SIZE_METRIC` como parametro; umbrales de banda por dimension |
| `media/graph-grouping.js` | `min` en `combine`; `none` que omite en lugar de inventar |
| `media/graph-dimensions.js` | perfil `behavioral`, con `sizeMetric` y degradacion (modulo introducido por SPEC-009) |
| `media/webview.js` | distribucion de autoria en el panel; edad derivada al renderizar |
| `media/styles.css` | brazo divergente con los dos lados preocupantes |
| `GraphBuilder` | poblar las cinco en `behavioralMetrics`; omitir churn en modo degradado |

Ninguno de estos archivos cambia de comportamiento para la dimension de codigo. Es verificable con el test de no regresion de NFR-3.

## 11. Descomposicion en Specs Hijos

| Spec | Titulo | Entrega |
|---|---|---|
| **SPEC-009-A.1** | Las cinco metricas sobre el indice | valores en el snapshot, con el nucleo de cuatro separado de churn. Verificable en el artefacto |
| **SPEC-009-A.2** | Polaridad de extremos y colinealidad | el contrato extendido y el score correcto. La dimension de codigo no cambia |
| **SPEC-009-A.3** | Agregacion por carpeta | `min`, `none` que omite, cotas marcadas. El test de la inversion |
| **SPEC-009-A.4** | La dimension en el conmutador y el panel | distribucion de autoria, edad derivada, leyenda |

```
SPEC-009.1 ──► A.1 ──► A.2 ──► A.4
                  └──► A.3 ──┘
```

**A.2 antes de A.4**, por el mismo motivo por el que SPEC-009.3 va antes de 009.4: si el conmutador llega primero, la mitad de la dimension no aporta al color —las dos metricas no monotonas serian `neutral` e invisibles— y el usuario ve un grafo que dice que todo esta bien.

A.3 es independiente de A.2 y se puede hacer en paralelo. Su test —la carpeta de tres duenos distintos— es el que evita el error mas grave del spec.

## 12. Plan de Implementacion

**Fase 1 - A.1.** Las cinco metricas sobre el indice de historia, con mailmap, hash de identidad y el modo degradado sin numstat. Sin UI. Cierra con la medicion comparativa de NFR-1.

**Fase 2 - A.2.** `extremes-are-worse` en el contrato, `deviationValence`, exclusion de la colineal, CSS del brazo doble. Con test de no regresion archivo por archivo sobre la dimension de codigo.

**Fase 3 - A.3.** `min`, `none` que omite, cotas marcadas en el panel de grupo.

**Fase 4 - A.4.** La dimension en el conmutador, distribucion de autoria en el panel, edad derivada, leyenda. Aca se vuelve visible.

## 13. Estrategia de Testing

### 13.1 Unit

- Las cinco metricas sobre un indice sintetico con el valor esperado calculado a mano.
- **Modo degradado**: sin numstat, cuatro metricas presentes, churn ausente (no cero) y el tamano cae a `lineCount`.
- **Polaridad de extremos**: un archivo muy por debajo y otro muy por encima de la mediana, los dos `concerning`. Con `neutral` ninguno aportaria — es el test que fija la diferencia.
- **La inversion de §6.3**: la carpeta de tres archivos con un dueno distinto cada uno no reporta ownership 1.00.
- **Colinealidad**: el score de un archivo de bus factor 1 con y sin la exclusion.
- **Escala**: las distribuciones de §6.5 con su reparto de bandas esperado, incluyendo que Code Age en log deja la banda 3 vacia. Es el test que impide "aplicar log a todas las metricas de git".
- **`min`** en `combine`, y `none` que omite en lugar de devolver 0.
- **Edad derivada**: el mismo snapshot leido en dos fechas distintas da edades distintas y artefactos identicos.
- Mailmap: dos emails de un autor cuentan como uno.

### 13.2 Integration

Reusa el repo de prueba fabricado de SPEC-009 —fechas, autores, renames, un merge, un commit masivo— extendido con: un archivo de un solo autor, uno de seis autores, uno sin tocar en dos anos, y una carpeta con tres archivos de tres duenos distintos.

Mas: ida y vuelta entre dimensiones conservando estado, y snapshot v1 sin metricas de comportamiento.

### 13.3 Visual

Pendiente en el Extension Development Host, como en todos los specs anteriores:

- Que el brazo divergente con los dos lados rojos se entienda, y que se vea de que lado esta el problema.
- Que el panel de grupo deje claro cuales valores son cotas y cual falta por no ser agregable.
- Que ningun texto de la UI se lea como una evaluacion de una persona.

## 14. Decisiones Abiertas

1. **Umbrales de banda de esta dimension (§6.5.1).** Con tres metricas en el score hay que calibrarlos con datos reales. Es la unica decision que puede hacer que la dimension se vea inutilizable el primer dia.
2. **Si churn se recolecta siempre o a pedido.** Depende de la medicion de NFR-1: si numstat resulta caro en repos grandes, el default razonable pasa a ser el nucleo de cuatro con churn opcional.
3. **Si Knowledge Ownership entra al score con peso** en lugar de quedar afuera (§6.2). Recomendado afuera, para no introducir un peso que no se puede calibrar.
4. **Umbral de "abandonado"** para Code Age. Hoy la polaridad de extremos lo resuelve relativo a la mediana del proyecto, que es lo correcto por defecto. Un umbral absoluto —"dos anos"— seria mas legible y menos transferible entre repos.
5. **Si la fragmentacion usa cantidad de autores o entropia.** El conteo es legible; la entropia distingue "cinco autores con 20% cada uno" de "cinco autores donde uno tiene el 90%". Esa distincion es justamente la que Knowledge Ownership ya cubre, asi que probablemente el conteo alcance.
6. **Si los dos lobulos de §2 merecen ser dos dimensiones.** Actividad y propiedad responden preguntas relacionadas pero distintas, y separarlas daria denominadores de score de 2 y 2, que es peor que 3. Recomendado no separarlas por eso mismo, pero la lectura del panel podria agruparlas visualmente.

## 15. Criterios de Aceptacion (Measurable)

1. Las cuatro metricas de metadatos se calculan sin leer conteos de lineas, verificable en el comando de git invocado.
2. Sin numstat, la dimension entrega cuatro metricas con aviso visible, el tamano cae a `lineCount`, y churn esta **ausente**, no en cero.
3. Un archivo con fragmentacion muy por debajo y otro muy por encima de la mediana los dos aportan al score.
4. Un archivo de bus factor 1 no sube de banda por contar la propiedad dos veces.
5. El score de esta dimension considera exactamente tres metricas, y las dos exclusiones estan trazadas con su motivo.
6. Una carpeta con tres archivos de tres duenos distintos no reporta ownership 1.00.
7. Change Frequency de una carpeta es exactamente la suma de eventos de cambio de sus archivos; churn es la suma de las lineas.
8. Code Age de una carpeta es la edad de su archivo mas recientemente tocado.
9. Dos analisis del mismo commit producen artefactos identicos.
10. Un snapshot abierto un mes despues muestra edades actualizadas.
11. Un autor con dos emails cuenta como uno.
12. Ningun artefacto persistido contiene nombres ni emails de autor en claro.
13. No existe ningun control que agrupe, ordene o rankee por autor.
14. El reparto de bandas de la dimension de codigo es identico antes y despues, archivo por archivo.
15. Un archivo sin commits en la ventana no tiene metricas de comportamiento y no aporta a ninguna referencia.

## 16. Siguiente Paso Recomendado

**SPEC-009-A.1**, apenas exista el indice de historia. Es la mas barata de las dos dimensiones: cinco metricas sobre el indice, sin vistas nuevas y sin canales nuevos.

Dentro de ella, lo primero es la **medicion comparativa de NFR-1** —numstat contra solo metadatos— porque decide la decision abierta 2 y define si el modo degradado es un caso de borde o el camino principal.

Y en paralelo conviene calibrar los umbrales de banda (decision 1) sobre el primer repo real que se analice, antes de que la dimension llegue al conmutador en A.4. Es el equivalente en esta rama del "009.3 antes de 009.4" de SPEC-009: si el color llega sin calibrar, la funcionalidad se ve mal el primer dia.

## Anexo A: Diferencias con las notas originales

| Notas | Spec | Motivo |
|---|---|---|
| las cinco entre las diez, sin relacion entre si | una dimension con dos lobulos: actividad y propiedad | responden "como se comporta en el tiempo y quien lo sostiene" (§2) |
| "debe existir equilibrio" en fragmentacion | polaridad `extremes-are-worse` | el contrato no podia expresarlo y las dejaba fuera del color (§6.1) |
| Knowledge Ownership y Fragmentation como dos metricas | dos en el panel, una en el score | miden el mismo hecho invertido y lo contaban dos veces (§6.2) |
| — | agregacion `none` para ownership | el valor de grupo se invierte, no se aproxima (§6.3) |
| Code Age como "hace cuanto no cambia" | fecha en el snapshot, edad en la vista | guardar la edad rompe el determinismo (§6.4) |
| — | escala por metrica | tres de las cinco son lineales; log las empeoraria (§6.5) |
| — | modo degradado sin numstat | cuatro de las cinco no lo necesitan y conviene no perder esa propiedad (§2.1) |
| churn como una metrica mas | metrica de tamano, y fuera del score | es la unica extensiva, y usa mejor el canal que `lineCount` (§6.7) |
| "95% → Slin" como ejemplo | concentracion primero, identidad un nivel abajo, sin ranking | dos de las cinco miden personas (§6.6) |
