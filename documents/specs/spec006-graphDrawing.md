# SPEC-006: Layout Semantico del Grafo (View 2.0, experimental)

## 1. Control del Documento

- Spec ID: SPEC-006
- Nombre: Layout Semantico del Grafo (View 2.0, experimental)
- Estado: Draft para implementacion
- Dependencias: SPEC-002 (Graph Interactivo), SPEC-005 (Navegacion y Lectura del Grafo)
- Target release: V2.5 (detras de toggle, apagado por defecto)
- Owner: Chontaduro Labeler maintainers
- Naturaleza: experimento. El layout actual no se toca y sigue siendo el default.

## 2. Contexto

`computeNodePositions` (`media/webview.js`) reparte los nodos sobre una circunferencia por indice de array:

```js
const angle = (index / Math.max(nodes.length, 1)) * Math.PI * 2;
```

Dos consecuencias:

1. **La posicion no significa nada.** El angulo depende del orden del array, que depende del resultado del filtrado. Filtrar repinta el grafo con los nodos en otros lugares, y no hay nada que aprender de donde quedo cada uno.
2. **No escala con la profundidad.** SPEC-005 FR-3 permite abrir la vecindad a 2, 3 y 4 anillos, mas todas las aristas entre nodos retenidos. A partir de dos niveles el circulo se llena y el dibujo deja de ser legible, que es exactamente el problema que origina este spec.

La funcion se invoca desde tres sitios (`renderGraph`, `centerGraphOnNode`, `fitGraphToScreen`), siempre con el mismo grafo filtrado.

## 3. Problema

El usuario puede llegar al conjunto de nodos correcto —filtros, busqueda, profundidad— y aun asi no poder leer la topologia, porque el dibujo no ordena nada. Falta que la posicion de cada nodo diga algo sobre su papel en la arquitectura.

## 4. Objetivo del Spec

Un layout alternativo, activable por toggle, donde la posicion de un nodo codifique su rol arquitectonico: que tan cerca esta de la entrada del sistema, de la persistencia, de la mensajeria y de los servicios externos.

## 5. Alcance

### 5.1 In scope

- Toggle `View 2.0` en el dashboard, apagado por defecto.
- Clasificacion de nodos en roles arquitectonicos por patrones de ruta/modulo.
- Posicionamiento por afinidad relativa a cada rol, propagada por el grafo.
- Resolucion determinista de solapamientos.
- Rotulos de los cuatro lados del canvas.
- Estado vacio cuando la clasificacion no encuentra anclas.
- Persistencia y sincronizacion del modo de layout.

### 5.2 Out of scope

- Reemplazar el layout circular. Sigue siendo el default y no se modifica.
- Layout dirigido por fuerzas con simulacion iterativa.
- Enrutado de aristas (curvas, ortogonal, evitar cruces).
- Agrupamiento visual por paquete (cajas, hulls).
- Arrastrar nodos manualmente y guardar posiciones.
- Deteccion de roles por analisis de codigo (AST, tipos). V1 usa patrones de ruta.

## 6. Modelo Conceptual

### 6.1 Dos ejes, no cuatro lados

Las notas de origen describen cuatro lados. Tratarlos como cuatro categorias excluyentes obligaria a elegir un lado por nodo, y un repositorio que publica eventos pertenece a dos.

Los cuatro lados son en realidad **los extremos de dos ejes independientes**:

```
                      messaging (y = 0)
                            ▲
                            │
   entrypoint  ◄────────────┼────────────►  persistence
     (x = 0)                │                  (x = 1)
                            │
                            ▼
                   external services (y = 1)
```

- Eje X: cercania al usuario (izquierda) frente a cercania al dato (derecha).
- Eje Y: mensajeria (arriba) frente a servicios externos (abajo).

Un nodo tiene una coordenada en cada eje, de forma independiente. Un repositorio con mucha mensajeria queda a la derecha y arriba. Nada obliga a elegir.

### 6.2 Roles

| Rol | Lado | Ejemplos de las notas | Significado |
|---|---|---|---|
| `entrypoint` | izquierda | api, endpoints, routes, controllers | lo que el usuario toca primero |
| `persistence` | derecha | repository, cache, dao | donde vive el dato |
| `messaging` | arriba | colas, topicos, eventos | comunicacion asincrona |
| `external` | abajo | bedrock, clientes de terceros | lo que esta fuera del sistema |
| `unclassified` | ninguno | el resto | posicion derivada de sus vecinos |

La mayoria de los archivos de un repositorio real caeran en `unclassified`. Eso no es un fallo del clasificador: es el caso normal y el que el posicionamiento por afinidad tiene que resolver bien.

### 6.3 Posicion por afinidad relativa

Las notas piden que "que tan cerca esta de cada uno de los bordes depende de que tan cerca relativamente estara del lado mencionado". Se implementa como propagacion desde anclas:

1. Los nodos clasificados son **anclas** de su rol.
2. Para cada nodo `n` y cada rol `r`, la atraccion es la suma sobre las anclas de ese rol, decayendo con la distancia de grafo:

```
pull(n, r) = Σ  decay ^ dist(n, a)      para cada ancla a de rol r, con dist(n, a) <= maxDist
```

`dist` se mide sobre aristas no dirigidas, igual que el foco de SPEC-005. Un nodo que es ancla de su propio rol tiene `dist = 0` y por lo tanto atraccion 1.

3. Las coordenadas normalizadas combinan **direccion** y **fuerza de la evidencia**. Para el eje X, con `pE = pull(n, entrypoint)` y `pP = pull(n, persistence)`:

```
total    = pE + pP
balance  = (pP - pE) / total                    // -1..1, hacia que lado
strength = min(1, total / FULL_STRENGTH_PULL)   // 0..1, cuanta evidencia hay
x        = 0.5 + 0.5 * balance * strength
```

El eje Y es analogo con `messaging` y `external`.

4. Si `total` es 0, la coordenada de ese eje es 0.5: sin evidencia, el nodo se queda en la linea media. No se inventa un lado.

Por que el factor `strength` y no solo el balance: un nodo a tres saltos de un unico repositorio tiene atraccion 0.125 y balance 1, o sea que el balance puro lo mandaria al extremo derecho, al mismo lugar que el repositorio mismo, con una octava parte de la evidencia. Con `FULL_STRENGTH_PULL = 1`, una ancla de su propio rol llega al extremo, un vecino directo se queda a medio camino, y un nodo lejano apenas se despega del centro. Eso es lo que las notas piden con "que tan cerca esta de cada uno de los bordes".

Consecuencia buscada: un servicio que importa tres repositorios y un endpoint se recuesta a la derecha, en proporcion a esa mezcla. Un modulo de utilidades que no toca nada se queda en el centro.

Consecuencia deseable adicional: la posicion depende del rol y de las relaciones del nodo, no de su indice en el array. Filtrar deja de mover los nodos que sobreviven, al contrario del layout circular.

## 7. Requerimientos Funcionales

### FR-1 Toggle de View 2.0

- Control en la barra del dashboard, junto a `Depth`, `Clear selection` y `Fit to screen`.
- Etiqueta `View 2.0`, con indicacion de que es experimental.
- Estado por defecto: apagado. El layout circular es el que se sigue viendo si nadie lo activa.
- Al alternar, el grafo se redibuja sin recargar el snapshot ni perder la seleccion.

Criterios de aceptacion:

- Con el toggle apagado, el dibujo es identico al actual.
- Alternar no altera filtros, profundidad, seleccion ni zoom.
- El modo persiste y se restaura al reabrir el dashboard.

### FR-2 Clasificacion de nodos en roles

Clasificacion por patrones sobre la ruta del nodo, con la misma disciplina que `isTestFilePath`: segmentos de directorio y nombre de archivo normalizados, separador obligatorio para evitar falsos positivos.

Tabla base propuesta (V1):

| Rol | Patrones de segmento |
|---|---|
| `entrypoint` | `api`, `apis`, `endpoint(s)`, `route(s)`, `controller(s)`, `handler(s)`, `view(s)`, `resource(s)` |
| `persistence` | `repository`, `repositories`, `repo(s)`, `dao`, `cache`, `store`, `storage`, `db`, `database`, `persistence`, `migration(s)` |
| `messaging` | `messaging`, `message(s)`, `queue(s)`, `topic(s)`, `event(s)`, `broker`, `consumer(s)`, `producer(s)`, `pubsub`, `kafka`, `sqs`, `sns`, `rabbit` |
| `external` | `external`, `client(s)`, `gateway(s)`, `provider(s)`, `integration(s)`, `thirdparty`, `third_party`, `bedrock`, `sdk` |

Reglas:

- Un nodo puede coincidir con mas de un rol. En ese caso es ancla de todos los roles con los que coincide, y su propia posicion sale del balance, sin desempate arbitrario.
- Coincidencia por segmento de directorio y por nombre de archivo, con el nombre pesando igual que el directorio.
- Los nodos `external:` y `unresolved:` del snapshot son ancla de `external` por definicion: son, literalmente, lo que esta fuera del workspace.

Criterios de aceptacion:

- Un archivo en `app/api/users.py` es ancla `entrypoint`.
- Un archivo en `app/infra/user_repository.py` es ancla `persistence`.
- Un archivo llamado `latest_client.py` es ancla `external`; uno llamado `clientele.py` no lo es.
- Un archivo en `app/services/order_service.py` queda `unclassified`.

### FR-3 Posicionamiento

- Coordenadas normalizadas segun §6.3, mapeadas al canvas con un margen que garantice que ningun nodo ni su etiqueta se corten en los bordes. Las etiquetas se dibujan a la derecha del nodo, asi que ese lado reserva mas espacio que el resto.
- `decay`, `maxDist` y `FULL_STRENGTH_PULL` son constantes documentadas del modulo, no numeros sueltos en el codigo.
- El layout se calcula sobre el grafo a nivel de filtro, no sobre el subgrafo enfocado: si dependiera del foco, abrir un nodo quitaria de la vista las anclas que sostienen las posiciones y todo se reacomodaria. El que dibuja busca por id y omite lo que no este.
- El resultado es determinista: mismo grafo y mismo modo producen las mismas posiciones, sin aleatoriedad ni dependencia del orden de iteracion.

Criterios de aceptacion:

- Redibujar dos veces el mismo grafo filtrado da posiciones identicas.
- Un nodo sin ninguna relacion con anclas queda en el centro exacto.
- Un nodo ancla de `entrypoint` sin otras relaciones queda pegado al margen izquierdo.
- Cambiar un filtro que no afecta a un nodo no mueve ese nodo.

### FR-4 Resolucion determinista de solapamientos

El posicionamiento por afinidad concentra nodos: todos los `unclassified` sin relacion con anclas comparten el centro exacto.

Requerimiento: tras calcular las posiciones objetivo, resolver colisiones ocupando la ranura libre mas cercana de una rejilla, recorrida en espiral desde la celda objetivo, con los nodos procesados en orden estable por id.

- La rejilla se dimensiona segun la cantidad de nodos visibles y el tamano del viewport.
- La resolucion nunca mueve un nodo al otro lado de un eje: el desplazamiento es local.

Criterios de aceptacion:

- Con 50 nodos sin clasificar, ninguno queda superpuesto a otro.
- El desplazamiento por colision es reproducible entre renders.
- Un nodo ancla no se desplaza mas alla de la mitad de su cuadrante.

### FR-5 Rotulos de los ejes

La posicion solo comunica si el lector sabe que significa cada lado. El canvas rotula los cuatro extremos:

- izquierda: `Entrypoints`
- derecha: `Persistence`
- arriba: `Messaging`
- abajo: `External`

Los rotulos son texto recesivo, no compiten con los nodos, y solo aparecen en View 2.0.

Criterios de aceptacion:

- Los cuatro rotulos son visibles al activar el modo.
- No se solapan con nodos ni con el panel de detalle.
- Al volver al layout circular desaparecen.

### FR-6 Estado sin anclas

Si el grafo filtrado no produce ninguna ancla, todos los nodos quedarian en el centro y la vista se veria rota.

Requerimiento: detectar ese caso y mostrar un aviso explicito en el estado del grafo, indicando que la clasificacion no reconocio ningun paquete y que la vista cae al layout circular.

Criterios de aceptacion:

- Un workspace cuyo vocabulario no coincide con la tabla no produce un amontonamiento silencioso en el centro.
- El aviso nombra el motivo, no un error genérico.

### FR-7 Persistencia del modo

`GraphViewState` incorpora `layoutMode: 'circular' | 'semantic'`, persistido y sincronizado por el canal de SPEC-003 FR-4. Un valor desconocido en el estado almacenado se normaliza a `circular`.

Criterios de aceptacion:

- El modo sobrevive al cierre y reapertura del dashboard.
- Un `layoutMode` invalido no rompe el render.

### FR-8 Etiquetas de nodo sin solapamiento

La rejilla de FR-4 separa los **centros** de los nodos, pero una etiqueta se extiende a la derecha tanto como su texto. Dos nodos en celdas contiguas pueden tener los centros separados y los nombres pisados.

Requerimientos:

- La etiqueta se desplaza **solo en el eje Y** para buscar un hueco libre. Mover en X la separaria de su nodo.
- El desplazamiento esta acotado: mas alla de un limite, la etiqueta deja de leerse como perteneciente a su nodo.
- Si no hay hueco al alcance, la etiqueta **se oculta**. El nodo sigue siendo seleccionable y el panel de detalle da su identidad completa, asi que ocultar cuesta menos que superponer.
- Cuando hay que sacrificar una etiqueta, se sacrifica la del nodo de menor grado: si una queda, que sea la del hub.
- El resultado es determinista: el mismo grafo oculta siempre las mismas etiquetas.

Aplica en los dos modos de layout (ver NFR-3).

Criterios de aceptacion:

- Dos nodos en la misma fila con nombres largos no se pisan los nombres.
- Ninguna etiqueta visible se aleja de su nodo mas que el limite documentado.
- Con veinte nodos en la misma fila, algunas etiquetas se ocultan y ninguna queda superpuesta.
- Ante un hub y una hoja compitiendo por el mismo lugar, la etiqueta que sobrevive en su posicion natural es la del hub.

## 8. Requerimientos No Funcionales

### NFR-1 Performance

- El calculo de roles y afinidades es un BFS acotado por `maxDist` desde cada conjunto de anclas: cuatro recorridos sobre el grafo filtrado.
- Objetivo: layout completo en <= 150 ms para 200 nodos / 1000 aristas, dentro del presupuesto de re-render de SPEC-002.
- `computeNodePositions` se invoca hoy tres veces por interaccion con la misma entrada. Este layout es mas caro que el circular, asi que el resultado debe memoizarse por (conjunto de nodos, conjunto de aristas, modo, tamano del viewport) y reutilizarse en las tres llamadas.

### NFR-2 Determinismo

- Sin `Math.random()` ni dependencia del orden de inserción de `Map`/`Set` para nada que afecte la posicion final.
- El orden de resolucion de colisiones se fija por id de nodo.

### NFR-3 No regresion

- Con el toggle apagado, la **posicion de los nodos** es identica a la del layout circular actual.
- El layout semantico no altera el modelo de seleccion, foco, zoom ni pan.

Excepcion consciente: la colocacion de etiquetas de FR-8 aplica en **los dos modos**. Las etiquetas superpuestas son un defecto, no un comportamiento a preservar, y tenerlas resueltas en un modo y no en el otro haria que la comparacion entre ambos midiera dos cosas a la vez en lugar de solo la posicion.

### NFR-4 Codificacion visual

Los roles se codifican **por posicion, no por color**.

Ademas de ser lo que piden las notas, es lo correcto por el metodo de visualizacion: colorear cuatro roles seria una paleta categorica de cuatro series en una forma donde cualquier par de marcas puede quedar contiguo (el mismo caso que un scatter). Bajo ese criterio, la paleta documentada valida como maximo **tres** slots, y el cuarto pone amarillo junto a naranja, par que no pasa los pisos. Con cuatro roles, el color no es una opcion disponible; la posicion si.

Si en el futuro se quisiera reforzar el rol con color, el camino no es una cuarta serie sino plegar roles o facetar la vista.

### NFR-5 Observabilidad

- `graphLayoutModeChanged mode=<circular|semantic>`
- `graphLayoutAnchors entrypoint=<n> persistence=<n> messaging=<n> external=<n> unclassified=<n>`
- `graphLayoutNoAnchors` cuando aplica FR-6

## 9. Contratos de Datos

### 9.1 Estado de vista

```ts
type GraphLayoutMode = 'circular' | 'semantic';

interface GraphViewState {
  // ...campos existentes
  layoutMode?: GraphLayoutMode;   // default 'circular'
}
```

### 9.2 Contratos internos del layout

```ts
type NodeRole = 'entrypoint' | 'persistence' | 'messaging' | 'external';

interface RoleClassification {
  nodeId: string;
  roles: NodeRole[];        // vacio cuando el nodo es unclassified
}

interface NodeAffinity {
  nodeId: string;
  pull: Record<NodeRole, number>;
  x: number;                // 0..1, 0.5 cuando el eje no tiene evidencia
  y: number;                // 0..1
}

interface LayoutResult {
  positions: Map<string, { x: number, y: number }>;   // pixeles del viewport
  anchorCounts: Record<NodeRole, number>;
  unclassifiedCount: number;
  hasAnchors: boolean;
}
```

## 10. Arquitectura y Plan de Componentes

### 10.1 Nuevos componentes

1. `media/graph-layout.js`
   - Modulo puro, con el mismo shim que `media/graph-filters.js` para ser global en el Webview y requerible desde la suite de tests.
   - Contiene: clasificacion de roles, propagacion de afinidad, normalizacion a coordenadas, resolucion de colisiones y memoizacion.
   - Motivo de archivo aparte y no dentro de `graph-filters.js`: filtrado y dibujo son responsabilidades distintas, y este modulo va a crecer si el experimento sobrevive.

### 10.2 Cambios en existentes

1. `media/webview.js`
   - `computeNodePositions` pasa a delegar segun `graphState.layoutMode`, y recibe las aristas (el layout semantico las necesita; el circular las ignora).
   - Toggle y su handler.
   - Aviso de FR-6 en el estado del grafo.

2. `media/template.html`
   - Control del toggle en la barra del dashboard.
   - Contenedores de los rotulos de los cuatro lados.

3. `media/styles.css`
   - Rotulos de lado en tinta recesiva.

4. `src/workspace/storage/GraphViewStateStorage.ts`
   - `layoutMode` en el contrato.

5. `src/webview/view.ts`
   - URI del nuevo modulo, cargado antes de `webview.js`.

## 11. Plan de Implementacion

### Phase 1 - Clasificacion

- Tabla de patrones y clasificador, en `graph-layout.js`.
- Tests de casos positivos y negativos, incluyendo los falsos positivos por subcadena.

DoD: la clasificacion es verificable sin dibujar nada.

### Phase 2 - Posicionamiento

- Propagacion de afinidad, normalizacion a los dos ejes, mapeo al viewport.
- Memoizacion.

DoD: posiciones deterministas y reproducibles para grafos de prueba conocidos.

### Phase 3 - Integracion visual

- Toggle, persistencia, rotulos de lado, resolucion de colisiones.
- Aviso de FR-6.

DoD: el modo se activa, se ve ordenado y se restaura.

### Phase 4 - Evaluacion del experimento

- Probar sobre repos Python reales con profundidad 2 y 3.
- Decidir: promover a default, mantener como opcion, o retirar.

DoD: decision registrada, con el criterio que la sustenta.

Que la Phase 4 sea una decision explicita y no un "queda ahi" es parte del spec: un experimento sin criterio de salida se convierte en deuda.

## 12. Estrategia de Testing

### 12.1 Unit

- Clasificacion por directorio y por nombre de archivo, con falsos positivos por subcadena (`clientele` no es `client`, `database_utils` si es `persistence`).
- Nodo que coincide con dos roles.
- Nodos `external:` y `unresolved:` como ancla `external`.
- Afinidad: ancla propia, vecino directo, vecino a dos saltos, nodo aislado.
- Balance de ejes: sin evidencia da 0.5; solo un lado da el extremo; mezcla da un valor intermedio proporcional.
- Determinismo: dos corridas sobre la misma entrada dan el mismo mapa.
- Resolucion de colisiones: 50 nodos en el mismo objetivo quedan sin solaparse y de forma reproducible.
- Normalizacion de un `layoutMode` invalido.

### 12.2 Integration

- Alternar el modo conserva filtros, profundidad, seleccion y zoom.
- Modo restaurado al reabrir el dashboard.
- Grafo sin anclas produce el aviso de FR-6.

### 12.3 Visual

- Grafos de 50, 200 y 500 nodos en ambos modos.
- Rotulos sin solapamiento con nodos ni con el panel de detalle.
- Profundidad 2 y 3 con seleccion activa: el caso que motiva el spec.

## 13. Riesgos y Mitigaciones

1. **El vocabulario de patrones no coincide con el proyecto del usuario.** Es el riesgo principal: la tabla de §7 sale de los ejemplos de las notas, que describen una arquitectura concreta.
   - Mitigacion: FR-6 avisa en lugar de amontonar en silencio, y la configurabilidad es la primera decision abierta.

2. **Los nodos `unclassified` dominan y todo tiende al centro.** En un repo donde solo unos pocos archivos son anclas, la mayoria queda con poca evidencia.
   - Mitigacion: `maxDist` suficiente para que la afinidad alcance, mas la resolucion de colisiones para que el centro siga siendo legible. Si aun asi el dibujo no ordena, es un resultado valido del experimento y alimenta la Phase 4.

3. **El layout es mas caro que el circular y se invoca tres veces por interaccion.**
   - Mitigacion: NFR-1, memoizacion por entrada.

4. **Dos ejes semanticos pueden leerse como un grafico de dos escalas.**
   - Mitigacion: no son magnitudes medidas, son afinidades normalizadas al mismo rango [0,1] en ambos ejes, y los rotulos de lado nombran los extremos.

5. **El experimento queda encendido a medias y nadie decide.**
   - Mitigacion: Phase 4 con DoD de decision registrada.

## 14. Criterios de Aceptacion (Measurable)

1. Con el toggle apagado, el dibujo es identico al actual.
2. Un archivo en un directorio `api` queda contra el borde izquierdo; uno en `repository`, contra el derecho.
3. Un archivo sin relacion con ninguna ancla queda en el centro exacto.
4. Un servicio que solo se relaciona con persistencia queda a la derecha del centro.
5. Dos renders del mismo grafo dan posiciones identicas.
6. Con 50 nodos sin clasificar, ninguno queda superpuesto.
7. Los cuatro lados estan rotulados en View 2.0 y no aparecen en el layout circular.
8. Un grafo sin anclas muestra el aviso de FR-6.
9. El modo se restaura al reabrir el dashboard.
10. Alternar el modo no altera filtros, profundidad, seleccion ni zoom.
11. Los roles no se codifican por color.

## 15. Decisiones Abiertas

1. **Configurabilidad de la tabla de patrones.** El vocabulario es propio de cada arquitectura. Recomendacion: V1 con la tabla incorporada, y un setting `lineCounter.graph.rolePatterns` que agregue patrones por rol sin reemplazar los base. Sin eso, el feature funciona bien en el repo que lo inspiro y mal en el resto.
2. Valores de `decay`, `maxDist` y `FULL_STRENGTH_PULL`. Implementados con `0.5`, `3` y `1`. Se afinan en la Phase 4 con repos reales; `FULL_STRENGTH_PULL` es el que mas cambia la lectura, porque decide cuanto se despega del centro un nodo con evidencia parcial.
3. Si el eje Y debe ser `messaging` arriba / `external` abajo, como dicen las notas, o si conviene un eje mas general de "infraestructura asincrona" frente a "infraestructura sincrona". Las notas mandan en V1.
4. Si los nodos aislados (`isIsolated`) merecen una zona propia en lugar del centro, donde compiten con los `unclassified`.
5. Si al promover el modo a default conviene conservar el circular como opcion o retirarlo.

## 16. Siguiente Paso Recomendado

Phase 1 sola: la tabla de patrones y el clasificador, con tests. Es la pieza de la que depende todo lo demas y la que puede invalidar el enfoque mas temprano — si la clasificacion no reconoce nada en repos reales, el resto del spec no vale la pena y conviene saberlo antes de escribir el posicionamiento.

---

## Anexo A: Notas originales

Notas de partida que originaron este spec, conservadas sin editar:

> quiero empezar a experimentar con una nueva vista de el grafo
> con un toggle activando la View 2.0
>
> a parte de ver el grafo quiero empezar a verlo de una manera mas digerible , entonces cada nodo debe tener una posicion mas adecuada
> el canvas va a tener asignado cada lado a un tipo de paquete
>
> el lado izquierdo seran los paquetes mas cercanos al usuario
> ej un api , endpoints , sera mas cercano al usuario ,
>
> el lado derecho sera la persistencia ,
> ej un repository un cache , etc etc
>
> el lado superior , sera una dependencia , de mensajeria
> el lado inferior servicios externos , bedrock etc etc
>
> que tan cerca esta de cada uno de los bordes , depende de que tan cerca relativamente estara del lado mencionado ,
>
> este feature es para ordenar mejor la visata de grafos ya que ahora con 2 niveles de profundidad , se vuelve circular
