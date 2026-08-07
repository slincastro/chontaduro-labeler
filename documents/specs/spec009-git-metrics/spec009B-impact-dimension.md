# SPEC-009-B: Dimension de Impacto del Cambio

## 1. Control del Documento

| Campo | Valor |
|---|---|
| Id | SPEC-009-B |
| Tipo | Superspec hermano de SPEC-009: misma vision de dimension, otra dimension |
| Estado | Propuesto |
| Depende de | **SPEC-009.1** (indice de historia de git) y **SPEC-009** §6.1 (modelo de dimension, que este spec generaliza) |
| Reusa | SPEC-008 (agrupamiento), SPEC-003 (superficies), SPEC-002 (filtros) |
| Spec hermano | [SPEC-009-A](spec009A-behavioral-dimension.md): dimension de Comportamiento, con las cinco metricas escalares por archivo |
| Notas originales | [`super-spec-git-metrics.md`](super-spec-git-metrics.md) |

**Metricas cubiertas.** Las cinco de segundo orden: Hotspot Score, Change Coupling, Change Complexity, Defects Associated with Changes y Context Volatility.

**Code Churn no esta aca.** Quedo en la dimension de comportamiento de SPEC-009-A, como su metrica de tamano. Consecuencia para este spec: **ninguna de sus cinco metricas es un escalar por nodo**, asi que la generalizacion de `primarySurface` de §6.7 no es una comodidad sino la unica forma de que esta dimension entre en el modelo.

## 2. Contexto

SPEC-009 agrega una segunda dimension de metricas: `Behavioral`, la historia de git leida como cinco escalares por archivo. Y al clasificar las diez metricas de las notas por forma, encontro que cinco no caben en ningun canal de un nodo: el grafo tiene tres canales por nodo —posicion, tamano, color— y los tres esperan un numero por archivo.

Esas cinco quedaron afuera, y la pregunta que este spec responde es **como entran**. La respuesta no es "vistas suplementarias colgadas del dashboard": es que forman **una tercera dimension**, con la misma vision que SPEC-009 —un conmutador, un lente, todo el tablero reorganizado alrededor de lo elegido— pero con una superficie primaria que no es el grafo.

Lo que las une no es "ser raras". Las cinco son de **segundo orden**: ninguna cuenta algo del codigo ni algo de la historia, todas **relacionan el cambio con otra cosa**.

| Metrica | Relaciona el cambio con... | Pregunta que responde |
|---|---|---|
| Hotspot Score | la complejidad del codigo | donde duele cambiar |
| Change Coupling | otros archivos | que se arrastra cuando cambio esto |
| Change Complexity | la cantidad de archivos tocados | cuanto cuesta un cambio |
| Defects | los bugs posteriores | cuanto cuesta equivocarse |
| Context Volatility | el conocimiento alrededor | cuanto se movio el piso |

Todas responden la misma pregunta de fondo: **cuanto cuesta cambiar este sistema**. Eso es una dimension, y es la que cierra el argumento de las notas sobre IA: la IA hace que un cambio sea barato de **escribir**, y estas cinco miden lo que un cambio realmente **cuesta**.

## 3. Problema

1. **El modelo de dimension de SPEC-009 §6.1 asume que el grafo es la superficie.** Una dimension es hoy `{metricKey, sizeMetric}`: de que campo salen las metricas y cual pinta el tamano. Esta dimension no tiene un escalar por nodo que poner ahi, asi que el modelo no le alcanza.
2. **Proyectar a un escalar destruye la metrica.** Se puede: Hotspot como producto, Change Complexity como promedio. Pero el producto pierde cual de los dos factores manda (§6.1), y el promedio pierde la distribucion, que es la respuesta (§6.3). La proyeccion es posible y es mentira.
3. **Cinco vistas nuevas sin un lente que las agrupe son cinco graficos sueltos.** Sin la dimension, el usuario tiene que saber que existen y buscarlas. Con la dimension, hay un solo control que ya usa.
4. **SPEC-003 quito la barra de tabs a proposito.** Cinco vistas la reintroducirian de rebote. Hay que resolverlo sin deshacer esa decision (§6.6).
5. **Dos de las cinco no tienen los datos.** Defects necesita un oraculo que git no tiene; Context Volatility necesita archivos que el colector no junta. Aproximarlas produce numeros con aspecto de dato.

## 4. Objetivo del Spec

Generalizar el modelo de dimension de SPEC-009 para que admita una dimension cuya superficie primaria no sea el grafo, y definir la dimension `Impact`: sus cinco metricas, su forma, su vista, su paleta y su relacion con el grafo que ya existe.

## 5. Alcance

### 5.1 In scope

- Generalizacion del modelo de dimension: superficie primaria y vistas declaradas (§6.7).
- Las cinco metricas con su forma y su vista (§6.1 a §6.5).
- El grafo como **vista secundaria vinculada** de esta dimension, no como canvas principal (§6.5).
- Donde vive la superficie de analisis, sin reintroducir tabs (§6.6).
- Paletas y especificaciones de marca, **validadas** (§8).
- Reuso del agrupamiento de SPEC-008 como mecanismo de escala.
- El punto de extension del oraculo de defectos, sin implementarlo.

### 5.2 Out of scope

- Las cinco metricas escalares de comportamiento y el conmutador `code` / `behavioral`: son SPEC-009.
- La coleccion de historia: es SPEC-009.1, y es la unica dependencia de datos.
- La referencia robusta de SPEC-009.3: **ninguna vista de aca usa bandas de anomalia**. Es lo que permite hacer las dos ramas en paralelo.
- Implementar el oraculo de defectos o integrar un issue tracker.
- 3D.

## 6. Modelo Conceptual

### 6.1 Hotspot Score: un scatter, no un producto

**Forma**: compuesto de dos ejes que viven en dimensiones distintas. Frecuencia de cambio es comportamiento; complejidad es codigo.

SPEC-009 resolvia esto calculando el producto en la coleccion y guardandolo como una metrica de comportamiento ya resuelta. Funciona, y paga un precio que no hace falta pagar: **el producto pierde cual de los dos factores manda**, que es lo que decide que hacer.

| | poco complejo | muy complejo |
|---|---|---|
| **cambia mucho** | churn sano: config, constantes, fixtures. No se refactoriza | **hotspot**: aca se actua |
| **cambia poco** | codigo sano y estable | complejidad dormida: riesgo real, pero **no lo toques** |

Cuatro celdas, cuatro acciones distintas, y el producto las manda a dos valores: alto y medio. Los dos casos "medios" —mucho cambio simple y mucha complejidad quieta— son opuestos y quedan indistinguibles.

Un **scatter** con frecuencia en x y complejidad en y no colapsa nada: la posicion en el plano *es* el diagnostico. Es la vista canonica del hotspot y responde la pregunta de las notas —"donde deberia usar IA primero, donde no"— que es literalmente una pregunta por cuadrante.

- **Los cuadrantes se cortan por la mediana de cada eje**, no por la media. Con cola pesada la media no parte el conjunto por la mitad: SPEC-009 §6.4 lo mide, media 960 contra mediana 10.
- **Eje x en escala logaritmica**, por lo mismo.
- **Los cuadrantes se rotulan como anotacion, no se pintan de cuatro colores.** Cuatro rellenos usarian la paleta de estado para algo que no es un estado por nodo y dejarian el significado en el color solo.
- **Esto no es un grafico de doble eje.** Un scatter tiene dos medidas por construccion; lo prohibido son dos escalas *y* para dos series sobre la misma x. Queda escrito para que nadie lo "arregle".
- Etiquetas directas solo para los N mas extremos por distancia al origen.
- Un archivo sin metricas de codigo no tiene punto. No se le asigna complejidad 0 ni factor 1.

### 6.2 Change Coupling: una tabla, una matriz, y la arista al final

**Forma**: relacion entre pares, asimetrica. Dos numeros la definen:

- **soporte**: en cuantos commits aparecieron juntos. Filtra la coincidencia anecdotica.
- **confianza**: de los commits que tocaron A, que fraccion tambien toco B. Es **asimetrica**, y ahi esta lo interesante: "cuando toco el modelo siempre toco la migracion" no implica lo inverso.

Lo que importa es **el contraste con las relaciones de codigo**. Un par que cambia junto y ademas se importa no informa nada: ya sabiamos que dependen. El que informa es el que **no tiene dependencia declarada** — el acoplamiento oculto del que hablan las notas. La vista principal no es "el acoplamiento": es la **diferencia** entre acoplamiento por cambio y dependencia declarada.

Tres vistas, en orden de valor por unidad de trabajo:

**(a) Tabla de acoplamiento oculto.** Los pares ordenados por confianza donde **no** existe IMPORTS ni EXTENDS. Una tabla es la forma correcta cuando la respuesta es "estos pares concretos", y no tiene problema de escala ni de layout. Es lo primero que hay que hacer de todo el spec.

**(b) Matriz de co-cambio.** Archivos x archivos, **ordenados por ruta**, con la intensidad de la celda proporcional a la confianza. Los bloques sobre la diagonal son modulos bien delimitados; los bloques fuera de la diagonal son fugas arquitectonicas. Responde la pregunta de frontera —"bounded contexts mal definidos"— que la tabla no responde porque la tabla no muestra estructura.

- **Orden por ruta y no por clustering.** Un clustering reordenaria las filas y perderia la lectura de "esta carpeta es un modulo", que es justo lo que se esta evaluando; y seria no determinista salvo que se fije, contra NFR-2 de SPEC-009.
- **La escala se resuelve reusando el agrupamiento de SPEC-008.** Una matriz de 500 archivos son 250 000 celdas: ilegible. A nivel de carpeta es exactamente la vista que se quiere. Opera sobre el grafo agrupado y hereda el slider de nivel que ya existe.

**(c) Aristas `CHANGES_WITH` sobre el grafo, como capa opcional** y **apagada por defecto**: en cualquier repo con historia densa el grafo se llena de aristas y las relaciones de codigo se pierden dentro. Se mantiene porque hay una lectura que solo se consigue asi —acoplamiento oculto sobre el layout semantico de SPEC-006— pero es la tercera de tres, no la primera.

**Guarda de complejidad.** Un commit que toca *k* archivos genera *k(k-1)/2* pares: un commit de reformateo de 1000 archivos genera **499 500 pares** de un solo tiron, y ademas contamina cada frontera del repo con acoplamiento inexistente. El tope de archivos por commit que SPEC-009 §6.8 pedia contra la contaminacion de churn resulta ser el mismo mecanismo que hace falta aca por costo. Un tope, dos motivos.

### 6.3 Change Complexity: la distribucion, no el promedio

**Forma**: propiedad de un **commit**. "Cuantos archivos toca un cambio" es del commit, no del archivo.

Se puede proyectar a un archivo —el promedio de la amplitud de los commits que lo tocaron, o sea "cuando este archivo cambia, cuantos cambian con el"— y la proyeccion es legitima. Pero esconde lo que se quiere ver. La pregunta de las notas es de arquitectura: "cambiar un boton toca 1 archivo o 35". Eso es una **distribucion**, y un promedio de 6 puede venir de "casi todos los cambios tocan 1 o 2, salvo tres commits que tocaron 200" o de "todos los cambios tocan 6". Son arquitecturas distintas y el promedio las iguala.

**(a) Histograma de amplitud de commits.** Cuantos commits tocan 1 archivo, 2–5, 6–20, 21+. Una arquitectura evolucionable tiene la masa a la izquierda.

**(b) Tendencia de la amplitud mediana por mes.** Serie unica, asi que sin caja de leyenda: el titulo la nombra. Mediana y no promedio, por lo de arriba.

La (b) sostiene el argumento de las notas sobre IA: si la amplitud mediana crece mientras crece la frecuencia, el equipo cambia mas rapido y cada cambio cuesta mas — velocidad pagada con arquitectura. Es un dato, no una opinion. Es la unica metrica de este spec que necesita el eje del tiempo por definicion.

### 6.4 Defects y Context Volatility: sin insumo no hay metrica

Las dos comparten una propiedad que las separa de las otras tres: **les falta el dato**, no la vista.

**Defects Associated with Changes.** Git no sabe que es un bug.

| Oraculo | Costo | Problema |
|---|---|---|
| Convencion de mensaje de commit (`fix:`, `fixes #123`) | bajo | mide la disciplina del equipo tanto como los defectos. Un equipo que no usa la convencion sale con cero defectos |
| Issue tracker | integracion | correcto, y es un sistema externo con auth, rate limits y modelo de datos propio |

**Regla dura: sin oraculo configurado, la metrica no existe y su vista no aparece.** No se aproxima con la palabra "fix" y no se rellena con ceros. En la vista que las notas quieren —"la IA mejora la calidad o solo la velocidad"— un cero falso responde exactamente al reves. Lo que este spec entrega es la **interfaz** del oraculo, con dos implementaciones previstas y ninguna activa por defecto.

Vistas, cuando haya oraculo: tabla de archivos por tasa de correccion —"el problema no es el cambio, es el modulo"— y serie temporal de la tasa del repo, que es la que responde la pregunta sobre IA.

**Context Volatility.** Los ADRs, especificaciones, prompts y reglas de negocio no son `.py`, y el colector solo junta `.py`. Es la metrica favorita de las notas, asi que no se descarta: se le pone precio.

- **(a) Extender la coleccion a globs de contexto configurables.** No al colector de metricas de codigo —a esos archivos no se les extrae complejidad— sino al lector de historia, que es agnostico al lenguaje y ya recorre todos los cambios del repo. El costo es bajo: los datos ya pasan por ahi y hoy se descartan.
- **(b) Decidir que son.**

| | Nodos del grafo | Conjunto aparte |
|---|---|---|
| Que implica | un `.md` es un nodo sin metricas de codigo | los artefactos de contexto viven solo en esta dimension |
| Ventaja | se ve que codigo cambia junto a que spec, reusando co-cambio | no contamina el grafo con nodos sin la mitad de los canales |
| Costo | nodos sin tamano ni color: hay que inventar como se dibuja "no aplica" | no se puede cruzar con el grafo |

Recomendacion: **conjunto aparte**. Meter nodos sin metricas de codigo obliga a inventar una representacion de "no aplica" para tamano y color, que es el mismo error que este spec existe para evitar. El cruce se agrega despues sobre la tabla de §6.2, que no necesita que sean nodos.

**Vista: dos series contra el tiempo, y no puede ser de doble eje.** La lectura interesante es de adelanto y retraso: el churn de especificaciones **precede** al de codigo o va detras? Son dos medidas de escala distinta, y la salida prohibida es ponerles dos ejes y. Se indexan las dos a una base comun —cada serie como fraccion de su propia mediana del periodo— sobre un solo eje. Es lo que permite leerlas una contra la otra, que es el punto; con small multiples se pierde la comparacion.

### 6.5 En esta dimension el grafo es una vista secundaria, no desaparece

La vision de las notas es que al elegir una dimension **todo** se reorganice alrededor de ella. Con `Impact` eso no puede significar "el grafo se pinta con estas metricas", porque ninguna es un escalar por nodo. Pero tampoco puede significar "el grafo se va": las relaciones de codigo se mantienen, por pedido explicito, y son el mapa donde el resto se ubica.

El grafo pasa a ser una **vista vinculada**:

- **Brushing del scatter al grafo.** Seleccionar el cuadrante de hotspots resalta esos nodos en el grafo. Ahi se ve si los hotspots estan concentrados en un modulo o desparramados, que es una pregunta arquitectonica que ni el scatter ni el grafo responden solos.
- **Seleccionar una celda de la matriz** resalta el par en el grafo, con su camino de dependencia si existe.
- **Seleccionar un nodo en el grafo** filtra las tres vistas a ese archivo y sus pares.

Esto es lo que convierte cinco graficos en una dimension: **un mismo conjunto seleccionado, cinco maneras de mirarlo.** Sin el vinculo son cinco pestanas que el usuario tiene que correlacionar de memoria.

Y resuelve el problema 2: no hace falta proyectar Hotspot a un color de nodo para "ver el hotspot en el grafo". Se ve por seleccion, sin inventar un escalar.

### 6.6 Donde vive la superficie, sin reintroducir tabs

SPEC-003 quito la barra de tabs del dashboard a proposito y `activeTab` salio del estado de vista. Cinco vistas nuevas la reintroducirian de rebote.

La salida esta en el propio modelo de dimension: **el conmutador de dimension es el selector de superficie.** No hace falta un control nuevo. `code` y `behavioral` muestran el canvas del grafo con sus paneles; `Impact` muestra el canvas de analisis con el grafo como vista vinculada al costado o debajo.

| Opcion | A favor | En contra |
|---|---|---|
| **A. El conmutador cambia el canvas** | un solo control, cero controles nuevos, SPEC-003 intacto | el canvas de analisis tiene que caber con el grafo visible para que el vinculo de §6.5 sirva |
| B. Secciones apiladas bajo el grafo | reusa `graphChartsSection` | con cinco vistas el scroll es el problema, y el vinculo se pierde de vista |
| C. Panel aparte | cada vista con su espacio | otra superficie que registrar; el vinculo cruza paneles y se rompe |

Se adopta **A**. El vinculo de §6.5 es el que obliga: grafo y vista de analisis tienen que estar visibles a la vez, y eso descarta B por scroll y C por superficies separadas. Dentro del canvas de analisis, las cinco vistas se seleccionan con un control propio — ahi si, porque son alternativas de una misma superficie y no lentes del producto.

### 6.7 La generalizacion del modelo de dimension

SPEC-009 §6.1 define:

```
Dimension = { id, label, metricKey, sizeMetric, available }
```

Eso asume que la superficie es el grafo y que la dimension aporta escalares por nodo. Se generaliza con dos campos, sin romper nada:

```
Dimension = {
  id              'code' | 'behavioral' | 'impact'
  label           lo que muestra el conmutador
  available       si el proyecto tiene los datos
  primarySurface  'graph' | 'analytics'      <- nuevo
  metricKey       de que campo del nodo salen las metricas   (solo si primarySurface = graph)
  sizeMetric      que metrica alimenta el tamano             (solo si primarySurface = graph)
  views           las vistas de la superficie de analisis    <- nuevo
}
```

- `code` y `behavioral`: `primarySurface: 'graph'`, `views: []`. **Identicas a lo que especifica SPEC-009**, sin cambio de comportamiento.
- `impact`: `primarySurface: 'analytics'`, sin `metricKey` ni `sizeMetric`, con las cinco vistas.

El pipeline de SPEC-009 §6.1 no cambia para las dimensiones de grafo. Para `impact` se agrega una rama que sale antes de los canales de nodo:

```
snapshot -> filtros -> agrupamiento -> [DIMENSION]
                                          ├─ graph:     referencia / color / tamano / plots / detalle
                                          └─ analytics: vistas + grafo vinculado (§6.5)
```

Lo que **no** cambia en ningun caso: layout, foco, agrupamiento, nivel y raiz comun, filtros y busqueda. Ninguno lee metricas.

Coordinacion con SPEC-009: su §6.1 tiene que declarar `primarySurface: 'graph'` para las dos dimensiones que define. Es una linea, y es el unico cambio que este spec le pide.

### 6.8 Los tres grupos de las notas no son dimensiones

Las notas cierran proponiendo Velocidad, Arquitectura e Ingenieria. Son una **agrupacion de presentacion**: ordenan la lectura en leyendas y paneles. No cambian ningun canal visual y no son dimensiones. Aplican tanto a las escalares de SPEC-009 como a las vistas de aca.

## 7. Requerimientos Funcionales

### FR-1 La dimension `Impact` en el conmutador

- Tercera opcion del mismo control de SPEC-009 FR-4, sin controles nuevos.
- `primarySurface: 'analytics'`: seleccionarla cambia el canvas (§6.6), no agrega una seccion.
- No disponible sin indice de historia: deshabilitada con motivo, nunca vacia.
- Conserva seleccion, zoom, pan, nivel de agrupamiento y foco al entrar y al salir.

Aceptacion: `code` y `behavioral` se comportan exactamente como especifica SPEC-009. Entrar a `Impact` y volver deja el grafo en el mismo estado.

### FR-2 Scatter de hotspots

- Frecuencia en x (log), complejidad de codigo en y, cuadrantes por mediana rotulados como anotacion.
- Archivos sin metricas de codigo no aparecen; se informa cuantos quedaron fuera.
- Hover con archivo, ambos valores y nombre del cuadrante. Brushing al grafo (§6.5).

Aceptacion: un archivo de alta frecuencia y baja complejidad y otro inverso caen en cuadrantes distintos y distinguibles. Con un producto compuesto caerian en el mismo valor.

### FR-3 Tabla de acoplamiento oculto

- Pares sobre los umbrales de soporte y confianza **sin** IMPORTS ni EXTENDS entre ellos, ordenados por confianza.
- Confianza en las dos direcciones: es asimetrica.
- Umbrales configurables, con sus defaults visibles en la vista.

Aceptacion: un par que se importa no aparece; uno que cambia junto sin importarse, si. Con umbral de soporte 1 la tabla incluye coincidencias anecdoticas y con el default no.

### FR-4 Matriz de co-cambio

- Sobre el grafo agrupado de SPEC-008, heredando su nivel.
- Orden por ruta, determinista. Rampa de §8.1. Celda vacia sin borde.
- Distincion oculto/explicado con color mas codificacion secundaria.

Aceptacion: dos analisis del mismo commit producen la misma matriz celda por celda. En un repo con modulos bien delimitados los bloques quedan sobre la diagonal.

### FR-5 Histograma y tendencia de amplitud de commits

- Bins 1, 2–5, 6–20, 21+, declarados en la vista.
- Tendencia por mediana mensual, serie unica.

Aceptacion: un repo cuyos commits tocan casi siempre un archivo tiene la masa en el primer bin. La mediana mensual no se mueve por un unico commit masivo.

### FR-6 Aristas `CHANGES_WITH` como capa opcional

- Cuarto tipo de relacion, **apagado por defecto**, con umbrales propios.
- Distincion visual entre acoplamiento oculto y explicado.
- Independiente de la dimension activa: es una relacion, no una metrica.

Aceptacion: prenderlo no altera ninguna arista IMPORTS ni EXTENDS. Con el default, la cantidad de aristas visibles es identica a la de hoy.

### FR-7 Volatilidad de contexto

- Globs de contexto configurables, leidos por el lector de historia, no por el colector de metricas.
- Artefactos de contexto como conjunto aparte, no como nodos.
- Dos series **indexadas a una base comun sobre un solo eje**. Doble eje y prohibido.

Aceptacion: las dos series se leen una contra otra en la misma escala. Sin globs configurados la vista no aparece, con motivo.

### FR-8 Oraculo de defectos

- Interfaz con dos implementaciones previstas y ninguna activa por defecto.
- Sin oraculo: metrica ausente y vista ausente. **Nunca cero.**

Aceptacion: sin oraculo configurado ninguna vista de defectos aparece y ningun archivo tiene tasa de correccion 0.

### FR-9 Vinculo entre vistas y grafo

- Seleccionar en una vista resalta en el grafo; seleccionar en el grafo filtra las vistas.
- La seleccion es una sola para toda la dimension.

Aceptacion: seleccionar el cuadrante de hotspots resalta esos nodos y solo esos. Seleccionar un nodo deja las vistas mostrando ese archivo y sus pares.

### FR-10 Guarda de amplitud de commit

- Tope configurable de archivos por commit para el calculo de pares, compartido con el tope de contaminacion de churn de SPEC-009 §6.8.
- Lo descartado se traza. **Un tope silencioso se lee como cobertura completa.**

Aceptacion: un commit de 1000 archivos no genera 499 500 pares y queda registrado con su cantidad.

## 8. Especificacion Visual

Las paletas de esta seccion estan **validadas con el validador**, no elegidas a ojo. Los numeros son los que devolvio.

### 8.1 Rampa secuencial de la matriz de co-cambio

Un solo hue, de claro a oscuro. Magnitud, no valencia.

```
#86b6ef  #5b95e3  #3070d2  #1c5cab
```

| Chequeo | Resultado |
|---|---|
| Luminosidad monotona | PASS |
| ΔL entre pasos adyacentes >= 0.06 | PASS |
| Contraste del paso mas claro vs superficie `#fbfbfb` | PASS, 2.04:1 (piso 2:1) |
| Un solo hue | PASS, dispersion 6° |

Los dos extremos son tokens que la aplicacion ya usa (`#86b6ef` y `#1c5cab`, el brazo tranquilizador del par divergente de `styles.css`); solo los dos pasos intermedios son nuevos. Los candidatos mas claros que probe —`#d3e4f8`, `#b8d3f4`, `#a9c9f0`, `#9cc2ee`— **fallan** el piso de contraste, entre 1.25:1 y 1.79:1: una celda de acoplamiento debil quedaria indistinguible del fondo, que es el peor error posible en una matriz porque se lee como **ausencia**.

Celda vacia = superficie, sin borde. La ausencia de acoplamiento no es un valor.

### 8.2 Dos categorias: acoplamiento oculto vs explicado

```
#e34948  oculto (sin dependencia declarada)
#3987e5  explicado por IMPORTS o EXTENDS
```

| Chequeo | Resultado |
|---|---|
| Banda de luminosidad | PASS |
| Piso de croma | PASS |
| Separacion CVD (protan/deutan) | PASS, ΔE 23.6 — target 8 |
| Piso de vision normal | PASS, ΔE 31.9 — piso 15 |
| Contraste vs superficie | PASS, ambos >= 3:1 |

Son los tokens de valencia que ya existen, y la asignacion es semanticamente correcta: el acoplamiento oculto **es** el caso preocupante.

Con ΔE 23.6 no hace falta codificacion secundaria por CVD, pero **igual va**: una celda de matriz no puede llevar etiqueta directa, asi que la distincion necesita textura o borde ademas del color. Leyenda obligatoria: son dos series.

### 8.3 Marcas

- **Scatter**: marca >= 8px, anillo de 2px del color de la superficie donde se solapan. Un solo hue: la posicion carga el dato. Etiqueta directa solo en los extremos.
- **Histograma**: barras finas, extremo de dato redondeado 4px anclado a la linea base, 2px de separacion entre barras adyacentes.
- **Series de tiempo**: linea de 2px, marcador >= 8px. Serie unica sin caja de leyenda; dos series con leyenda y etiqueta directa.
- **Grilla y ejes recesivos** en todas.
- **Capa de hover por defecto**: crosshair mas tooltip en las de linea, tooltip por marca en scatter, barras y celdas. Blanco de click mas grande que la marca.
- **Vista de tabla** para cada grafico, y textura en `forced-colors`, coherente con lo que `styles.css` ya hace.

Nota heredada: el webview tiene los colores claros escritos a mano, sin tokens `--vscode-*` ni `prefers-color-scheme`. **Modo oscuro sigue bloqueado**, y esta dimension lo empeora porque agrega superficie. No se resuelve aca, pero no conviene seguir acumulando sin ticket.

## 9. Requerimientos No Funcionales

### NFR-1 Escala, con obligacion de medir

- El calculo de pares es cuadratico en la amplitud del commit: acotado por FR-10.
- La matriz a nivel de archivo no se ofrece sobre un umbral de filas; se exige un nivel de agrupamiento y se dice por que.
- Medicion obligatoria de cantidad de pares y tiempo de calculo en un repo real antes de cerrar la fase 1.

### NFR-2 Determinismo

Igual que SPEC-009 NFR-2: mismo commit, mismos resultados. Ningun orden depende de la salida de git ni de la iteracion de un `Map`. La matriz es el caso sensible.

### NFR-3 No regresion

- Con la dimension en `code`, la aplicacion se comporta exactamente como hoy.
- Con `CHANGES_WITH` en su default apagado, la cantidad de aristas visibles es identica a la de hoy.
- El unico cambio que este spec le pide a SPEC-009 es declarar `primarySurface: 'graph'` en sus dos dimensiones.

### NFR-4 Observabilidad

- `coChangePairs commits=<n> pairs=<n> dropped=<n> maxBreadth=<n> ms=<n>`
- `hiddenCoupling pairs=<n> support=<n> confidence=<f>`
- `commitBreadth p50=<n> p90=<n> max=<n>`
- `impactViewChanged view=<id> linkedSelection=<0|1>`
- `contextVolatility globs=<n> files=<n>` / `defectOracle=<none|convention|tracker>`

### NFR-5 Accesibilidad

Leyenda cuando hay dos o mas series, etiquetas directas selectivas, vista de tabla, textura en `forced-colors`. Ninguna identidad codificada solo por color.

## 10. Contratos de Datos

```ts
/** Superficie primaria de una dimension. Generaliza SPEC-009 §6.1. */
export type DimensionSurface = 'graph' | 'analytics';

/** Par de co-cambio. Asimetrico: la confianza de A->B no es la de B->A. */
export interface CoChangePair {
  source: string;
  target: string;
  /** Commits en los que los dos cambiaron. */
  support: number;
  /** De los commits que tocaron source, fraccion que tambien toco target. */
  confidence: number;
  /** Si existe IMPORTS o EXTENDS entre ellos. Define oculto vs explicado. */
  explainedByCodeRelation: boolean;
}

/** Amplitud de un commit: la unidad de Change Complexity. */
export interface CommitBreadth {
  sha: string;
  date: string;
  filesTouched: number;
  /** Si se descarto por FR-10. Se conserva para poder trazarlo. */
  exceededBreadthCap: boolean;
}

/** Oraculo de defectos. Ninguna implementacion activa por defecto (FR-8). */
export interface DefectOracle {
  readonly id: 'convention' | 'tracker';
  isCorrective(commit: { sha: string, message: string }): boolean;
}
```

`CoChangePair` y `CommitBreadth` se derivan del indice de historia de SPEC-009.1 y **no van en `GraphNode`**: no son propiedades de un nodo, y ese es el punto del spec.

Estado de vista: `dimension` de SPEC-009 §9.3 admite `'impact'`, mas `impactView?: string` para recordar cual de las cinco vistas estaba activa.

## 11. Arquitectura y Plan de Componentes

### 11.1 Nuevos componentes

| Componente | Responsabilidad |
|---|---|
| `src/workspace/history/CoChangeIndex.ts` | pares con soporte y confianza desde el indice, con la guarda de FR-10 |
| `src/workspace/history/DefectOracle.ts` | interfaz mas las dos implementaciones, ninguna activa |
| `media/graph-dimensions.js` | perfiles, superficie primaria y resolucion de la vista activa. Modulo puro (compartido con SPEC-009) |
| `media/impact-views.js` | scatter, matriz, histograma y series. Calculo puro, separado del DOM |

`impact-views.js` sigue el patron UMD-lite de `graph-filters` / `graph-layout` / `graph-encoding` / `graph-grouping`: global en el webview y `require` desde los tests.

### 11.2 Cambios en existentes

| Archivo | Cambio |
|---|---|
| `graph-dimensions.js` | `primarySurface` y `views` (§6.7) |
| `types.ts` | `RelationType` con `CHANGES_WITH` |
| `GraphBuilder` | aristas `CHANGES_WITH` cuando la capa esta prendida |
| `webview.js` | canvas por superficie primaria, seleccion compartida entre vistas y grafo |
| `template.html` / `styles.css` | canvas de analisis, selector de vista, leyendas |

## 12. Descomposicion en Specs Hijos

| Spec | Titulo | Entrega |
|---|---|---|
| **SPEC-009-B.1** | Indice de co-cambio y tabla de acoplamiento oculto | la vista de mas valor por unidad de trabajo, mas la guarda de FR-10 |
| **SPEC-009-B.2** | La dimension `Impact` y su superficie | el conmutador con tres opciones, el canvas y el vinculo de §6.5 |
| **SPEC-009-B.3** | Scatter de hotspots | la vista que reemplaza al producto compuesto |
| **SPEC-009-B.4** | Amplitud de commits: histograma y tendencia | la unica que necesita eje temporal |
| **SPEC-009-B.5** | Matriz de co-cambio y capa `CHANGES_WITH` | sobre el grafo agrupado |
| **SPEC-009-B.6** | Volatilidad de contexto y oraculo de defectos | las que dependen de insumos que no tenemos |

```
SPEC-009.1 ──► B.1 ──┐
                     ├──► B.2 ──► B.3
SPEC-009.4 ──────────┘      ├──► B.4 ──► B.6
   (conmutador)             └──► B.5
```

Dependencias hacia SPEC-009, con precision:

- **B.1 depende solo de SPEC-009.1.** Es una tabla sobre el indice: no necesita el conmutador, ni la referencia, ni el canvas. Se monta como seccion provisoria y se muda en B.2. Es deliberado: **la primera entrega no depende de la decision de superficie**, que es la mas cara de revertir.
- **B.2 en adelante necesita el conmutador de SPEC-009.4**, porque `Impact` es la tercera opcion de ese control (FR-1). Ahi las dos ramas se vuelven a juntar.
- **Nada de este spec depende de la referencia robusta de SPEC-009.3.** Ninguna vista usa bandas de anomalia.

O sea: la rama se abre en B.1 apenas exista el indice, avanza sola, y solo vuelve a necesitar a SPEC-009 cuando llega el momento de tener superficie propia.

## 13. Plan de Implementacion

**Fase 1 - B.1.** Indice de co-cambio con la guarda de FR-10, tabla de acoplamiento oculto en una seccion bajo el grafo. Cierra con la medicion de NFR-1. Es la vista que valida el enfoque entero.

**Fase 2 - B.2.** `primarySurface`, tercera opcion del conmutador, canvas de analisis, seleccion compartida. La tabla de la fase 1 se muda ahi. Aca la dimension existe.

**Fase 3 - B.3.** Scatter con cuadrantes por mediana y brushing al grafo. Aca se decide la metrica de complejidad del eje y, mirando datos reales.

**Fase 4 - B.4.** Histograma y tendencia. Introduce el eje temporal.

**Fase 5 - B.5.** Matriz sobre el grafo agrupado y capa `CHANGES_WITH`.

**Fase 6 - B.6.** Globs de contexto y oraculo, cada uno con su propia decision de si vale la pena.

## 14. Estrategia de Testing

### 14.1 Unit

- Pares: asimetria de la confianza, soporte con commits repetidos, el tope de FR-10 con un commit de 1000 archivos, determinismo del orden.
- Cuadrantes: un archivo en cada uno, mas los casos de borde exactamente en la mediana.
- Bins: los limites 1/2/5/6/20/21 exactos.
- Indexado a base comun: dos series de escalas muy distintas quedan comparables.
- Oculto vs explicado contra un grafo con IMPORTS conocidos.
- Perfiles de dimension: que `code` y `behavioral` resuelven `primarySurface: 'graph'` y que `impact` no expone `sizeMetric`.

### 14.2 Integration

Reusa el repo de prueba fabricado de SPEC-009 —commits con fechas, autores, renames, un merge, un commit masivo— extendido con: un par que cambia junto sin importarse, un par que se importa y cambia junto, y archivos de contexto `.md`.

Mas: ida y vuelta entre las tres dimensiones conservando estado, y seleccion compartida entre vista y grafo.

### 14.3 Visual

Pendiente en el Extension Development Host, como en todos los specs anteriores:

- Que los cuadrantes del scatter se lean sin leyenda de color.
- Que una celda de acoplamiento debil se distinga del fondo (el fallo medido en §8.1).
- Que el canvas de analisis y el grafo quepan a la vez lo suficiente para que el vinculo sirva. Es el supuesto central de §6.6 y el unico que no se puede verificar sin verlo.

## 15. Riesgos y Mitigaciones

| Riesgo | Impacto | Mitigacion |
|---|---|---|
| Explosion de pares en commits masivos | calculo inviable y fronteras contaminadas | FR-10, con traza |
| El canvas de analisis y el grafo no caben juntos | el vinculo de §6.5 no sirve y la dimension queda como cinco graficos | verificacion visual en fase 2, antes de construir las cinco vistas |
| Matriz ilegible por tamano | la vista existe y no sirve | nivel de agrupamiento obligatorio sobre un umbral de filas |
| Reintroducir tabs sin decidirlo | deshace SPEC-003 de rebote | §6.6: el conmutador de dimension es el selector de superficie |
| Oraculo aproximado con "fix" | metrica falsa que responde al reves la pregunta sobre IA | FR-8: sin oraculo no hay metrica |
| Celdas debiles invisibles | ausencia y valor bajo se confunden | rampa validada de §8.1, con el piso de contraste medido |
| Tres dimensiones con semanticas distintas | el usuario no sabe que esta mirando | el indicador permanente de SPEC-009 FR-4 nombra la dimension activa; con tres opciones deja de ser opcional |
| Modo oscuro sigue bloqueado y hay mas superficie | inconsistencia visible | no se resuelve aca; queda anotado |

## 16. Criterios de Aceptacion (Measurable)

1. `code` y `behavioral` se comportan exactamente como especifica SPEC-009; el unico cambio es declarar `primarySurface`.
2. Un archivo de alta frecuencia y baja complejidad y otro inverso caen en cuadrantes distintos.
3. Un par que se importa no aparece en la tabla de acoplamiento oculto; uno que no, si.
4. La confianza se muestra en las dos direcciones y los dos valores difieren cuando deben.
5. Un commit de 1000 archivos no genera 499 500 pares y queda trazado.
6. Dos analisis del mismo commit producen la misma matriz celda por celda.
7. El paso mas claro de la rampa de la matriz tiene contraste >= 2:1 contra la superficie.
8. Sin oraculo configurado, ninguna vista de defectos aparece y ningun archivo tiene tasa 0.
9. Las dos series de volatilidad de contexto comparten un solo eje.
10. Con `CHANGES_WITH` en su default, la cantidad de aristas del grafo es identica a la de hoy.
11. Seleccionar el cuadrante de hotspots resalta esos nodos en el grafo y solo esos.
12. Entrar a `Impact` y volver deja seleccion, zoom, pan, nivel y foco intactos.
13. Cada vista tiene su equivalente en tabla.

## 17. Decisiones Abiertas

1. **Metrica de complejidad del eje y del scatter.** Candidatas: complejidad cognitiva, profundidad de anidamiento, `lineCount`. Se decide mirando un repo real; es la unica decision que no se puede tomar desde el escritorio.
2. **Que el canvas de analisis y el grafo quepan a la vez (§6.6).** Es un supuesto, no un hecho: se valida en la fase 2 y si no cierra, la salida es el panel aparte perdiendo el vinculo, o el vinculo diferido.
3. **Artefactos de contexto: nodos o conjunto aparte (§6.4).** Recomendado conjunto aparte.
4. **Oraculo de defectos: convencion o tracker (§6.4).** Decision de producto, no tecnica.
5. **Umbrales de soporte y confianza.** No hay valor teorico correcto; se calibran con un repo real y quedan configurables.
6. **Si Hotspot y Change Complexity se proyectan ademas como escalares por nodo.** Recomendado no: la proyeccion es posible y pierde justo lo que el scatter y el histograma muestran. Si se hace, rotuladas como proyeccion.
7. **Si esta dimension deberia tener alguna metrica de nodo.** Hoy no tiene ninguna: churn se quedo en SPEC-009-A. Eso la deja como la unica dimension puramente analitica, lo cual es coherente con §6.7 pero significa que al conmutar a `Impact` el grafo pierde color y tamano. La alternativa es que el grafo conserve el encoding de la dimension anterior mientras dura `Impact`, que es menos limpio y quizas mas usable. Se decide viendolo.

## 18. Siguiente Paso Recomendado

**SPEC-009-B.1**, en cuanto SPEC-009.1 entregue el indice. La tabla de acoplamiento oculto es la vista mas valiosa por unidad de trabajo de los dos specs: no necesita color, ni bandas, ni referencia, ni dimension, ni layout —es una tabla sobre datos que ya estarian recolectados— y responde la pregunta que ninguna vista del producto responde hoy, que es **donde estan las fronteras arquitectonicas que el codigo no declara**.

Y por ser independiente de la decision de superficie (§6.6, decision abierta 2), entrega valor antes de comprometerse con lo mas caro de revertir.

## Anexo A: Diferencias con las notas originales

| Notas | Spec | Motivo |
|---|---|---|
| diez metricas al mismo nivel | cinco escalares en SPEC-009, cinco de segundo orden aca | forma: solo cinco caben en un canal de nodo |
| Hotspot como score compuesto | scatter de cuadrantes | el producto pierde cual factor manda (§6.1) |
| Change Coupling como metrica | tabla, matriz, y arista al final | es un par asimetrico, no un numero (§6.2) |
| Change Complexity como numero | distribucion mas tendencia | el promedio iguala arquitecturas distintas (§6.3) |
| Defects en el conjunto | diferida al oraculo | git no sabe que es un bug (§6.4) |
| Context Volatility en el conjunto | conjunto aparte, dos series indexadas | sus archivos no son nodos (§6.4) |
| tres grupos: Velocidad, Arquitectura, Ingenieria | agrupacion de presentacion | no cambian ningun canal visual (§6.8) |
| — | el grafo como vista vinculada | es lo que convierte cinco graficos en una dimension (§6.5) |
| — | superficie primaria en el modelo de dimension | una dimension sin escalares por nodo no cabia en el modelo (§6.7) |
