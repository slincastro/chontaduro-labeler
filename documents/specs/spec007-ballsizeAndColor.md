# SPEC-007: Tamano y Color de los Nodos del Grafo

## 1. Control del Documento

- Spec ID: SPEC-007
- Nombre: Tamano y Color de los Nodos del Grafo
- Estado: Draft para implementacion
- Dependencias: SPEC-005 (Navegacion y Lectura del Grafo), SPEC-006 (Layout Semantico)
- Target release: V2.6
- Owner: Chontaduro Labeler maintainers

## 2. Contexto

Hoy el nodo del grafo tiene dos atributos visuales y ninguno de los dos dice nada del codigo:

| Atributo | Estado actual | Que codifica |
|---|---|---|
| Radio | `nodeRadius(node)` en `media/graph-layout.js`, de 6 a 20 px segun grado | acoplamiento, que las aristas ya muestran |
| Relleno | `#2c7fb8` fijo (`media/styles.css`, `.graph-node`) | nada; solo hay variantes para `external` y `selected` |

Al mismo tiempo, SPEC-005 ya dejo construido todo lo que hace falta para darles significado:

- `computeMetricBaselines` calcula media y sigma por metrica sobre el conjunto filtrado.
- `computeNodeDeviations` da el `z` de cada metrica de un nodo contra esa referencia.
- El contrato `Metric` declara la `polarity` de cada metrica (`higher-is-worse`, `higher-is-better`, `neutral`).

Es decir: el dato existe y esta probado, pero solo se usa en el panel de detalle, que muestra un nodo a la vez. El grafo completo sigue siendo monocromo.

## 3. Problema

1. **El tamano codifica lo que ya se ve.** El grado esta dibujado literalmente: son las aristas que salen del nodo. Gastar el canal de tamano en repetirlo desperdicia el canal mas visible que tiene el grafo.
2. **El color no codifica nada.** Todos los nodos son del mismo azul, asi que para saber cual conviene mirar hay que ir uno por uno al panel de detalle.
3. **No hay leyenda.** Cualquier codificacion que se agregue es ilegible sin una escala que la nombre.

## 4. Objetivo del Spec

Que el grafo se pueda leer de un vistazo: el tamano dice cuanto codigo hay en el archivo, y el color dice cuanto se aparta de lo normal del proyecto.

## 5. Alcance

### 5.1 In scope

- Tamano del nodo derivado de `lineCount`.
- Score de anomalia por nodo, agregando las desviaciones de SPEC-005.
- Bandas de color por score.
- Leyenda de escala para ambos canales.
- Score en el panel de detalle.
- Comportamiento definido para nodos sin metricas.
- Canales de relevo para el caso en que el color no llega.

### 5.2 Out of scope

- Nuevas metricas o cambios en su calculo.
- Color o grosor de las aristas.
- Cambios en el layout (SPEC-006) o en los filtros.
- Configurar los umbrales de banda desde settings.

## 6. Modelo Conceptual

### 6.1 Tamano: area, no radio

`lineCount` se mapea al **area** del circulo, no a su radio. Es la diferencia entre una lectura correcta y una exagerada: si el valor va al radio, un archivo con 4 veces mas lineas se ve **16 veces** mas grande. La percepcion sigue al area, asi que el radio debe ir con la raiz del valor.

Segundo problema: `lineCount` esta muy sesgado a la derecha. Un archivo de 5000 lineas junto a treinta de 80 comprime a los treinta contra el tamano minimo y la escala deja de distinguir nada en el rango donde estan casi todos los archivos.

Por eso el dominio se acota a un rango **robusto** del conjunto visible (un percentil, no el maximo): los archivos por encima de esa referencia saturan en el tamano maximo en lugar de aplastar al resto. El minimo y el maximo que piden las notas son justamente lo que hace posible esa saturacion.

Hay ademas una **restriccion dura** que conviene tener presente al calibrar: con el radio acotado entre 6 y 20 y el area proporcional al valor, el rango de valores representable con fidelidad es `(20/6)^2`, o sea unas **11 veces**. Un repositorio con archivos de 12 y de 3200 lineas abarca 267 veces; no hay mapeo lineal en area que muestre eso completo en ese rango de radios. Algo tiene que saturar, y la unica decision real es donde poner la ventana representable.

De ahi que la referencia sea **p75** y no un percentil mas alto: en muestras chicas un p90 se interpola hacia el outlier —con ocho archivos cuyo maximo es 3200, p90 da 1296— y la ventana se va a la cola, dejando al grueso de los archivos contra el minimo. p75 mantiene la ventana donde estan la mayoria, al precio de que el cuarto superior sature.

### 6.2 Color: una escala secuencial de calor semantico

El color responde a "cuanto se aparta este archivo de lo normal". Es **magnitud**, no polaridad: hay un cero natural (estar exactamente en el promedio) y crece en una sola direccion. Le corresponde una escala secuencial, no divergente.

Las notas piden verde a rojo. Sobre eso hay que ser preciso:

- Un degradado **verde a rojo directo** es un secuencial multi-hue sin vecindad, que es un anti-patron: el rojo y el verde son justamente el par que no distingue la forma mas comun de daltonismo.
- Un degradado **verde -> amarillo -> naranja -> rojo** si es admisible: cae en la excepcion de "calor semantico" con hues analogos, **siempre que haya leyenda de escala**.

Se adopta la segunda, con los pasos de la **paleta de estado** ya documentada, que existe exactamente para significar bueno/malo:

| Banda | Token | Hex | Significado |
|---|---|---|---|
| 0 | good | `#0ca30c` | dentro de lo normal |
| 1 | warning | `#fab219` | se empieza a apartar |
| 2 | serious | `#ec835a` | claramente fuera de lo normal |
| 3 | critical | `#d03b3b` | muy fuera de lo normal |

Cuatro bandas discretas y no un degradado continuo: interpolar entre los tokens produciria colores que no estan en la paleta documentada, y cuatro bandas se pueden nombrar en una leyenda.

Los dos canales son **independientes por construccion**: `lineCount` alimenta el tamano y queda excluido del score (FR-2). Tamano y color responden preguntas distintas —cuanto codigo hay, y que tan sano es— asi que un nodo grande y verde (mucho codigo, sano) o chico y rojo (poco codigo, problematico) son lecturas posibles y utiles, no contradicciones.

### 6.3 El costo medido de esta escala

Medido contra la superficie real del canvas (`#fff`):

| Banda | Contraste vs superficie | Luminancia (contraste vs negro) |
|---|---|---|
| good | 3.35 | 6.26 |
| warning | 1.83 | 11.45 |
| serious | 2.64 | 7.96 |
| critical | 4.80 | 4.37 |

Dos hechos que hay que asumir explicitamente:

1. **La luminancia no es monotona**: sube de verde a amarillo y despues baja hasta el rojo. En escala de grises o bajo daltonismo severo, verde y naranja quedan cerca y el orden de la escala se pierde. La convencion del semaforo es aprendida culturalmente, no perceptualmente robusta.
2. **`warning` y `serious` quedan por debajo de 3:1** contra el blanco. En la paleta esto es deliberado y su mitigacion habitual es acompañar el color con icono y etiqueta, que en un nodo de grafo no es practico.

De ahi que FR-4 y FR-7 no sean adornos: son la condicion para que esta escala sea legitima.

## 7. Requerimientos Funcionales

### FR-1 Tamano por `lineCount`

- El area del circulo es proporcional a `lineCount`; el radio, a su raiz.
- Dominio acotado a un rango robusto del conjunto **base filtrado** (el mismo conjunto que la referencia de SPEC-005), no del subgrafo enfocado.
- Radio acotado entre un minimo y un maximo documentados como constantes del modulo.
- Un nodo sin `lineCount` usable toma el radio minimo.

Criterios de aceptacion:

- Un archivo con cuatro veces mas lineas que otro se dibuja con el doble de radio, no con el cuadruple.
- Un archivo enorme aislado no reduce al resto al tamano minimo.
- El radio nunca sale del rango documentado, con cualquier entrada.
- Enfocar un nodo no cambia el tamano de los nodos que siguen visibles.

### FR-2 Score de anomalia

Por cada nodo se agrega en un solo numero cuanto se apartan sus metricas de la referencia.

- Se consideran solo las metricas con referencia usable, segun las reglas ya definidas en SPEC-005 FR-5.1 (`sigma > 0` y al menos tres archivos en la referencia).
- Las metricas de polaridad `neutral` **quedan fuera**. La distancia al promedio de un codigo de tipo como `objectType` no significa nada, y contarla ensuciaria el score.
- Las metricas que **ya tienen su propio canal visual quedan fuera**. Hoy eso es exactamente `lineCount`, que es el canal de tamano (FR-1). Que participara del score haria que los dos canales dijeran lo mismo: un archivo grande se veria grande *y* rojo por ser grande, y el color dejaria de aportar informacion nueva. Con la exclusion, el tamano responde "cuanto codigo hay" y el color responde "que tan sano es ese codigo", que son dos preguntas distintas.
- **Solo cuentan las desviaciones en la direccion mala**, segun la polaridad de cada metrica. Una desviacion en la direccion buena aporta cero, no aporta rojo.
- El score es el promedio de esas desviaciones malas. Sube tanto cuando mas metricas se apartan como cuando se apartan mas, que es lo que piden las notas.

La lista de metricas excluidas por tener canal propio es una constante documentada del modulo, no una condicion suelta en el codigo: si en el futuro otra metrica recibe un canal visual, la regla ya dice que hacer con ella.

Nota sobre lo que **no** se excluye: `averageMethodSize` y `methodCount` correlacionan con el tamano del archivo pero son señales genuinamente distintas. Un archivo grande de metodos chicos y otro grande de metodos enormes tienen el mismo `lineCount` y muy distinta salud; esa diferencia es justamente lo que el color debe mostrar.

Sobre la tercera regla: las notas dicen "lejos de ese average" sin distinguir direccion. Tomarlo literal pintaria de rojo un archivo por tener **mejor** cohesion o **mas** comentarios que el promedio, que es la misma inversion que SPEC-005 §5.2 ya resolvio para el panel de detalle. Se mantiene el mismo criterio por coherencia; la lectura literal queda como decision abierta.

Criterios de aceptacion:

- Un archivo con todas sus metricas en el promedio tiene score 0.
- Un archivo con una sola metrica muy desviada tiene score menor que uno con cinco igual de desviadas.
- Un archivo con cohesion muy por encima del promedio no aumenta su score por eso.
- Un archivo con `objectType` lejos del promedio no aumenta su score por eso.
- Sin referencia suficiente, el score es indefinido y no se codifica color.

### FR-3 Bandas de color

- Cuatro bandas segun umbrales de score documentados como constantes.
- Se usan exactamente los cuatro hex de §6.2, sin interpolar.
- `external` reemplaza el relleno: son nodos sin metricas, asi que no hay banda que mostrar.
- **`selected` no reemplaza el relleno.** La seleccion se marca con el borde y conserva la banda debajo. El relleno es el canal de riesgo, y sustituirlo dejaria sin esa lectura precisamente al nodo que el usuario esta mirando. La seleccion es un estado de vista que se **suma** al dato, no que lo tapa.
- El color de los estados de vista viene de **fuera de la escala de estado**. La seleccion usa el violeta categorico `#4a3aa7`: ademas de no competir con ninguna banda, evita el problema del naranja original, que quedaba a ΔE 7.6 del rojo critico —el peor par de todo el grafo— y hacia que un nodo seleccionado se leyera como el mas problematico.

Criterio adicional de aceptacion: un nodo seleccionado sigue mostrando su banda de riesgo.

Criterios de aceptacion:

- Un nodo seleccionado se ve como seleccionado, sin importar su banda.
- Un nodo externo se ve como externo, sin importar su banda.
- Dos nodos con el mismo score caen en la misma banda.
- Un nodo sin score usable no toma ninguno de los cuatro colores.

### FR-4 Leyenda de escala

Obligatoria, no opcional: es la condicion que hace admisible una escala multi-hue (§6.2).

- Nombra las cuatro bandas de color con su significado.
- Nombra el canal de tamano: que representa y en que rango.
- Vive en el dashboard, junto al canvas, y no se desplaza con el pan ni escala con el zoom.
- Su texto usa tokens de tinta; el color viaja en una muestra al lado, nunca en las letras.

Criterios de aceptacion:

- La leyenda es visible siempre que el grafo tenga nodos.
- Nombra las cuatro bandas y el canal de tamano.
- No tapa nodos ni el panel de detalle.

### FR-5 Nodos sin metricas

Los nodos `external:` y `unresolved:` no tienen metricas: no son archivos del workspace.

- Radio minimo.
- Sin banda de color: conservan su estilo `external` actual.
- No entran en el calculo de la referencia ni del dominio de tamano.

Criterios de aceptacion:

- Un nodo externo no distorsiona el dominio de tamano del resto.
- Un nodo externo no aparece coloreado como si tuviera score.

### FR-6 Score en el panel de detalle

El panel de nodo de SPEC-005 FR-4 agrega el score y su banda, en texto.

Ademas de ser util, es el canal de relevo que exige la escala: el numero dice lo que el color no puede garantizar (§6.3).

Criterios de aceptacion:

- El panel muestra el score con su banda nombrada.
- Un nodo sin score usable lo dice explicitamente en lugar de mostrar 0.

### FR-7 Canales de relevo

Ninguna informacion depende solo del color:

- El score en texto en el panel de detalle (FR-6).
- La leyenda (FR-4).
- Bajo `forced-colors: active`, donde el sistema descarta los rellenos, la banda se expresa con un grosor de trazo creciente.

Criterios de aceptacion:

- Con los rellenos anulados, las cuatro bandas siguen siendo distinguibles entre si.
- Ninguna banda queda identificada unicamente por su hue.

## 8. Requerimientos No Funcionales

### NFR-1 Performance

- La referencia y las desviaciones se calculan **una vez por conjunto base filtrado** y se reutilizan para todos los nodos. Hoy `showNodeDetails` recalcula la referencia en cada seleccion; con el color, el calculo pasa a ser por render y debe memoizarse igual que el layout de SPEC-006.
- Objetivo: sin costo perceptible sobre el presupuesto de re-render vigente (<= 300 ms para 200 nodos / 1000 aristas).

### NFR-2 Accesibilidad

- Escala multi-hue admitida solo por la excepcion de calor semantico, con leyenda obligatoria (§6.2).
- Limitaciones medidas y asumidas en §6.3, con los relevos de FR-7 como condicion.
- El texto nunca lleva el color del dato.

### NFR-3 Determinismo

- Mismo conjunto de nodos y aristas produce los mismos tamanos y las mismas bandas.
- Los umbrales son constantes, no percentiles del conjunto: un nodo no cambia de banda porque haya entrado otro archivo peor al grafo.

### NFR-4 No regresion

- El tamano y el color son independientes del modo de layout: aplican igual en circular y en View 2.0.
- La seleccion, el foco, los filtros y la colocacion de etiquetas no cambian. Nota: `nodeRadius` alimenta el calculo de etiquetas de SPEC-006 FR-8, asi que cambiar el radio cambia que etiquetas caben. Es esperado, no una regresion.

### NFR-5 Observabilidad

- `graphNodeEncoding lineCountDomain=<min>..<max> bands=<n0>/<n1>/<n2>/<n3> unscored=<n>`

## 9. Contratos de Datos

```ts
type AnomalyBand = 0 | 1 | 2 | 3;

interface NodeEncoding {
  nodeId: string;
  radius: number;
  lineCount?: number;
  /** Promedio de desviaciones en direccion mala. Undefined si no hay referencia usable. */
  anomalyScore?: number;
  band?: AnomalyBand;
}

interface GraphEncoding {
  byNode: Map<string, NodeEncoding>;
  lineCountDomain: { min: number, max: number };
  bandCounts: Record<AnomalyBand, number>;
  unscoredCount: number;
}
```

## 10. Arquitectura y Plan de Componentes

### 10.1 Nuevos componentes

1. `media/graph-encoding.js`
   - Modulo puro con el mismo shim que `graph-filters.js` y `graph-layout.js`.
   - Dominio robusto de `lineCount`, radio por area, score de anomalia, bandas y memoizacion.
   - Se separa de `graph-layout.js` porque ese modulo responde "donde va el nodo" y este "como se ve".

### 10.2 Cambios en existentes

1. `media/graph-layout.js`
   - `nodeRadius` deja de derivar del grado. Como lo consume la colocacion de etiquetas, pasa a recibir el radio ya calculado en lugar de calcularlo.

2. `media/webview.js`
   - Aplicar radio y banda al dibujar cada nodo.
   - Score y banda en `showNodeDetails`.
   - Reutilizar una unica referencia por render entre color y panel.

3. `media/template.html` y `media/styles.css`
   - Leyenda, colores de banda y grosores de trazo para `forced-colors`.

## 11. Plan de Implementacion

### Phase 1 - Tamano

- Dominio robusto, radio por area, minimo y maximo.
- Desacople de `nodeRadius` respecto del grado y ajuste de la colocacion de etiquetas.

DoD: el tamano dice lineas y ningun archivo grande aplasta la escala.

### Phase 2 - Score de anomalia

- Agregacion con polaridad, exclusion de `neutral`, bordes sin referencia.
- Memoizacion compartida con el panel de detalle.

DoD: el score es verificable sin pintar nada.

### Phase 3 - Color, leyenda y relevos

- Bandas, prioridad de `external` y `selected`, leyenda, `forced-colors`.
- Score en el panel de detalle.

DoD: el grafo se lee de un vistazo y nada depende solo del color.

## 12. Estrategia de Testing

### 12.1 Unit

- Radio: proporcionalidad al area (cuadruple de lineas, doble de radio), saturacion en los extremos, respeto del minimo y el maximo, entrada ausente o malformada.
- Dominio robusto: un outlier no comprime al resto.
- Score: cero en el promedio; crece con la cantidad de metricas desviadas; ignora `neutral`; ignora desviaciones en direccion buena; ignora `lineCount`; indefinido sin referencia.
- Independencia de canales: dos archivos con el mismo perfil de metricas y `lineCount` muy distinto caen en la misma banda y con radios distintos.
- Bandas: umbrales, estabilidad ante la entrada de un nodo peor.
- Determinismo con el orden de entrada alterado.

### 12.2 Integration

- `external` y `selected` mantienen prioridad sobre la banda.
- El panel de detalle y el color coinciden en el score del mismo nodo.
- Tamano y color identicos en los dos modos de layout.

### 12.3 Visual

- Grafos de 50, 200 y 500 nodos.
- Leyenda sin solapamiento con nodos ni panel.
- Verificacion en escala de grises y con `forced-colors`, para comprobar que los relevos de FR-7 hacen el trabajo que §6.3 dice que hay que hacer.

## 13. Riesgos y Mitigaciones

1. **La escala verde-rojo no es robusta en escala de grises ni bajo daltonismo severo** (§6.3, con numeros).
   - Mitigacion: leyenda obligatoria, score en texto y grosor de trazo bajo `forced-colors`. Alternativa de un solo hue en §15.
2. **Correlacion residual entre tamano y color.** Resuelto en lo principal: `lineCount` esta excluido del score (FR-2), asi que ser grande no colorea de rojo por si mismo. Queda una correlacion indirecta, porque metricas como `averageMethodSize` o `cognitiveComplexity` tienden a crecer en archivos grandes.
   - Mitigacion: es correlacion real del codigo, no del encoding, y es informacion legitima. Si en la practica los dos canales resultan indistinguibles, el siguiente candidato a revisar es normalizar las metricas de conteo por tamano de archivo antes de calcular el score.
3. **Se pierde la lectura del grado en el tamano.**
   - Mitigacion: el grado sigue visible en las aristas y en el panel de detalle. Es un canal que se libera a proposito.
4. **Umbrales de banda mal calibrados** pintan todo verde o todo rojo.
   - Mitigacion: constantes documentadas y la traza de NFR-5, que reporta cuantos nodos cayeron en cada banda.

## 14. Criterios de Aceptacion (Measurable)

1. Cuatro veces mas lineas dan el doble de radio.
2. Un archivo enorme no reduce al resto al radio minimo.
3. El radio siempre queda dentro del rango documentado.
4. Un archivo con todo en el promedio queda en la banda 0.
5. Un archivo con mejor cohesion que el promedio no sube de banda por eso.
6. Un archivo con `objectType` lejos del promedio no sube de banda por eso.
7. Un archivo con muchas mas lineas que el promedio no sube de banda por eso: se ve mas grande, no mas rojo.
8. Dos archivos con el mismo perfil de metricas y `lineCount` muy distinto caen en la misma banda con radios distintos.
9. Un nodo con cinco metricas desviadas queda en banda mayor que uno con una sola igual de desviada.
10. Los nodos seleccionados y externos conservan su estilo por encima de la banda.
11. La leyenda nombra las cuatro bandas y el canal de tamano.
12. El panel de detalle muestra el score, y dice cuando no hay referencia en lugar de mostrar 0.
13. Con los rellenos anulados, las cuatro bandas siguen distinguiendose.
14. Tamano y banda son identicos en circular y en View 2.0.

## 15. Decisiones Abiertas

1. **Direccion del score.** El spec cuenta solo las desviaciones malas. La lectura literal de las notas —cualquier distancia al promedio— convertiria el color en un detector de rarezas antes que de problemas, y pintaria de rojo un archivo ejemplarmente documentado. Recomendacion: mantener la version con polaridad y revisar si en repos reales aparecen archivos que uno esperaria rojos y salen verdes.
2. **Escala de un solo hue como alternativa.** Un secuencial azul claro a oscuro seria plenamente robusto en grises y bajo daltonismo, a cambio de perder la connotacion bueno/malo. Vale ofrecerlo como opcion si algun usuario lo necesita.
3. Estadistico del score: promedio de desviaciones malas frente a conteo de metricas sobre un umbral. El promedio es mas estable; el conteo se parece mas a la letra de las notas.
4. Percentil de saturacion de `lineCount`. Implementado con **p75**, elegido por lo que explica §6.1: p90 se va a la cola en muestras chicas. Vale revisarlo con repos grandes, donde la interpolacion es menos sensible y un percentil mas alto podria hacer saturar a menos archivos.
5. Umbrales de banda sobre el score. Implementados con `0.5`, `1.0`, `2.0`. Calibracion observada: en un conjunto de 30 archivos con gradiente de salud reparten 20/4/6/0, y un archivo patologico llega a 2.54, o sea que la banda 3 es alcanzable pero reservada a casos extremos. Que la banda 0 concentre dos tercios es esperado —la mayoria de los archivos de un repositorio **son** normales— y es justamente lo que hace resaltar a los pocos que no.

7. **Robustez del estadistico de referencia.** Al probar el color aparecio evidencia concreta de algo que SPEC-005 §15.1 dejo abierto: en una muestra de 9 archivos con un unico archivo patologico, ese archivo infla la `sigma` de cada metrica y **enmascara a los moderadamente malos**, que caen todos a score 0. El resultado es una escala bimodal que usa dos bandas de cuatro. Con 30 archivos y una distribucion suave el efecto se diluye, pero la causa sigue ahi: la desviacion estandar no es robusta justo frente a lo que se quiere detectar. Es el argumento mas fuerte hasta ahora para pasar la referencia a mediana e IQR, y conviene resolverlo en SPEC-005 antes que aca, porque el panel de detalle tiene el mismo problema.
6. Si las metricas de conteo (`ifCount`, `loopCount`, `methodCount`, `usingCount`) deberian normalizarse por tamano de archivo antes de entrar al score. Sin normalizar, un archivo grande acumula desviacion en varias de ellas a la vez, que es la correlacion residual del riesgo 2. Recomendacion: dejarlo sin normalizar en V1 y medirlo en repos reales, porque normalizar tiene su propio sesgo (premia diluir codigo malo en archivos grandes).

## 16. Siguiente Paso Recomendado

Phase 1 sola. El tamano es el canal mas facil de validar a ojo —se ve si la escala distingue o aplasta— y no arrastra ninguna de las decisiones de color. Ademas obliga a desacoplar `nodeRadius` del grado, que es el cambio del que dependen las dos fases siguientes.

---

## Anexo A: Notas originales

Notas de partida que originaron este spec, conservadas sin editar:

> necesitamos darle una connotacion al tamño de las bolitas de los nodes y tambien al color
>
> tamaño deberia estar directamente relacionado al numberof lines teniendo un max y min size para evadir problemas
>
> el color deberia ir en verde mientras mas cerca a los averages del proyecto esten y mas rojas mientras mas metricas tengan lejos de ese average
