# Kikin Battles — v1.3: jugabilidad de la mazmorra (fidelidad a la carta y exploración con objetivo)

**Objetivo:** corregir los 8 problemas reportados por el DM en la sesión de prueba (2026-12-06): el daño y la vida que no representan la carta del Excel, los botones de daño imposibles, el botón "Reportar" sin explicación, las rachas de pasillos sin salas, la loseta inicial que no es de la ambientación elegida, la mazmorra que se cerraba con las opciones de la app, el objetivo de la exploración que nunca se veía, y los monstruos principales que nunca aparecían.
**Rama:** `fix/v1-3-jugabilidad-mazmorra` (desde `main`). **Entrega:** `ask-on-risk` → el DM pidió mandarlo; PR único con `size:exception` recomendado (los cambios del núcleo y los de la app son una sola unidad). **Commits:** work units de ~400 líneas autorales c/u, con tests y docs en el mismo commit.
**PR:** https://github.com/tisals/Companion-d-crawler/pull/6 (issue #5, `type:bug`).
**Runner de tests:** `node tools/test-algoritmo.mjs` (Node ≥18) + verificación manual en navegador (chrome-devtools MCP).
**Alcance:** app PWA local-first (`index.html` + `js/algoritmo.js` + `js/catalogo.js` + `sw.js`). Sin backend.

---

## Specs

### S1 — Los daños y la vida de los enemigos no representan la carta del Excel

> "los danos de los enemigos no son representativos con la cartas (excel) en la app salen casi duplicados"

**Estado actual (código verificado)**
- `js/algoritmo.js` `escalarVida(vidaBase, jugadores, escaladoActivo)` suma `+25` de vida por cada jugador extra. `index.html:1280` deja `escaladoVida: true` **por defecto y sin ningún control en la UI**.
- Con 2 jugadores, Medusa (Excel: Vida 24 c/u x 3 = 72) queda con **49 de vida por miniatura y 147 de vida de grupo**: el doble de la carta, sin que el DM lo haya pedido.
- `index.html:4117` muestra `carta 24` al lado de `147 / 147 HP`, pero el número que se ve es el del grupo: la ficha no representa a la carta.
- `index.html:4032` arma los botones de daño con el rango de la carta del **enemigo** (`ed.dmgMin`/`ed.dmgMax`), no con el daño que el héroe le va a aplicar.

**Qué hay que hacer**
1. La vida de cada miniatura es **exactamente** la de la carta (`Vida (C/U)` del Excel). El escalado `+25 por jugador extra` pasa a ser **opt-in y visible**: un toggle en Ajustes que arranca apagado, con la regla escrita al lado.
2. La ficha del enemigo dice el daño **por miniatura** y la vida como `N miniaturas x HP de la carta`, para que el DM pueda compararla con la carta física de un vistazo.
3. Las partidas ya guardadas con el escalado implícito se migran al valor nuevo (la carta manda) en la carga.

**Aceptación:** con 2 jugadores, Medusa muestra 24 de vida por miniatura y 72 de vida de grupo; con el escalado encendido muestra el `+25` explícito.

### S2 — Botones de daño con valores fijos

> "al aplicar dano salen opciones locas -12.,-21--13 o repite -10 en vez de dejar valores fijos de -10, -5, -1 y -20"

**Estado actual:** `js/algoritmo.js` `quickDamageOptions()` devuelve `-1`, `-dmgMin`, `-dmgMax`, `-10`: los valores salen de la carta del enemigo y se repiten (`-10` aparece siempre, y con `dmgMin === 10` se duplica la etiqueta).

**Qué hay que hacer:** los botones de daño son **valores fijos**: `-1`, `-5`, `-10`, `-20` (de a uno, de a cinco, de a diez y de a veinte). El input numérico libre + "Aplicar" y "Derrotar grupo" se quedan. El rango real de la carta se muestra en la ficha del enemigo, no en los botones.

**Aceptación:** la fila de daño de cada copia muestra exactamente `-1 -5 -10 -20`, sin etiquetas repetidas y sin valores derivados de la carta.

### S3 — El botón "Reportar" al lado de "Cerrar Consola"

> "la app muestra un opcion de reportar al lado de cerrar consola esto no se indica para que es tampoce parece hacer nada"

**Estado actual:** `index.html:943` muestra el botón **🐞 Reportar** en el pie de la consola DM de la celda, junto a "Cerrar Consola". Es un canal de feedback de desarrollo (v1.1) que no aporta nada durante la partida.

**Qué hay que hacer:** quitar ese botón (y la función `reportarCelda` que queda sin uso). El canal de incidencias del bestiario (🐞 en la ficha del enemigo) y el panel **Ajustes -> Incidencias** se mantienen: esos sí están etiquetados.

**Aceptación:** la consola de la celda cierra con "Cerrar Consola" y ningún otro botón.

### S4 — Rachas de pasillos sin salas

> "en el juego salieron 12 pasillos seguids sin salas"

**Estado actual (código verificado)**
- `js/algoritmo.js` `buildExpeditionPlan({salas: 5})` arma **9 slots** (5 salas + 4 pasillos). Agotado el plan, `index.html:3573` `siguienteSlotDelPlan()` devuelve `null` y **todas** las losetas siguientes son pasillo: de ahí la racha de 12.
- `index.html:3660` solo busca el anclaje 2x2 **alrededor de la celda que se clickeó** (`findValid2x2PlacementsForCell`). Si no entra un 2x2 ahí, la sala del plan **degrada a pasillo** (`slot.degradadoAPasillo`), se consume el slot y la sala prometida nunca aparece.
- Con 5 salas degradadas, el plan queda sin salas y la sala del trono **nunca se coloca**: el jefe de misión no aparece nunca.

**Qué hay que hacer**
1. El plan cubre la mesa entera: **5 salas con 3 pasillos entre ellas** (17 slots, 32 de las 36 casillas), con la sala del trono al final. Nunca hay más de 3 pasillos seguidos.
2. Cuando el plan se agota, **se extiende** con un tramo nuevo (sala + pasillos) en vez de caer en pasillos sin fin.
3. La sala se busca en **cualquier anclaje 2x2 libre que toque el camino revelado**, no solo junto a la celda clickeada.
4. Si una sala degrada a pasillo, el DM lo ve en la Bitácora y en el panel de objetivo ("salas colocadas: N de 5"). Si la sala del trono degrada, **se reprograma** al final del plan: el objetivo no se pierde.

**Aceptación:** con la mesa vacía, los primeros 17 revelados son 5 salas y 12 pasillos, con la sala del trono en el slot 17; nunca hay 4 pasillos seguidos.

### S5 — La loseta inicial no es de la ambientación elegida

> "al seleccionar exterior la lozeta inicial no coloca la imagen de exterior ya las siguientes lozetas si las coloca de exteriores"

**Estado actual:** `index.html:2010` `initGrid6x6()` escribe a mano `tileName: 'Entrada y Salida'` y `tileImg: './imagenes/Tiles/ENTRADA-SALIDA X2.webp'` (arte de interior) sin mirar `appState.roomEnv`. Las losetas siguientes sí se eligen por ambientación (`index.html:3630`), por eso el error se ve solo en la primera. `index.html:5524` (mapa competitivo) y `index.html:1962` (carga de partida) tienen el mismo problema.

**Qué hay que hacer:** la loseta inicial se toma **del catálogo de la ambientación activa** (nombre, imagen y puertas del tile de entrada de esa ambientación), en los tres caminos: grilla nueva, carga de partida y mapa competitivo.

**Aceptación:** con `Ambientación = Exterior (Zona Abierta)` y la mesa reiniciada, la celda inicial muestra `ENTRADA-SALIDA ext X2.webp` y su nombre es "Entrada y Salida Exterior".

### S6 — La mazmorra se cerraba con las opciones que elegía la app

> "en la colocacion de lozetas el dungeon se cerro mas de tres veces con las opciones elegidas por la app, nos toco girar las lozetas para poder continuar con la exploracion"

**Estado actual**
- `index.html:3485` `getBestRotationForTile()` se queda con la **primera** rotación que coincide con alguna puerta de entrada, sin mirar las demás. Con losetas asimétricas (cruces en T y giros en L) la loseta puede quedar con la puerta mirando hacia un lado que no conecta.
- `index.html:3708` elige la loseta de pasillo **al azar** del mazo: puede caer la loseta que menos puertas deja abiertas y el camino se estanca.

**Qué hay que hacer**
1. La rotación se puntúa: primero las que **conectan con todas** las puertas de entrada, después las que dejan **más puertas hacia la niebla** (camino abierto) y por último las que abren puertas contra un muro (se penalizan).
2. La loseta de pasillo se elige entre las que **dejan el camino más abierto** (mismo puntaje), manteniendo variación al azar.

**Aceptación:** con una entrada al norte y una loseta en T, la rotación elegida tiene la puerta norte abierta; la loseta elegida es de las que más puertas dejan hacia la niebla.

### S7 — El objetivo de la exploración nunca se mostró

> "nunca se mostro el objetivo de la exploracion se termina aburriendo andando sin sentido en la mazmorra"

**Estado actual:** el jefe de misión sólo se elige en **Bitacora -> Jefe de la mision** (`index.html:5043`). Durante la partida, en la mesa, no hay ningún cartel que diga cuál es el objetivo, cuántas salas faltan ni cuál es la siguiente loseta del plan. El jugador de la captura de pantalla tiene la mesa llena y ninguna guía.

**Qué hay que hacer:** un cartel **siempre visible en la mesa** con: el objetivo ("llegar a la sala del trono" + jefe de misión), la sala del trono revelada o pendiente, la siguiente loseta del plan (sala N de M / pasillo) y el progreso (salas colocadas, losetas reveladas).

**Aceptación:** al abrir la app en la mesa, el cartel muestra el objetivo, el jefe elegido y el próximo paso del plan.

### S8 — Monstruos principales, vida de la carta y trampas

> "en la exploracion solo esta generando monsrtuos secundarios en las lozetas de pasillo, nunca ha generado monstruos principales, y al generar solo pasillos lleva a que se hayan repetido los monstruos aunque nunca genero a medusa que es secundaria tambien, y con el problema de la vida casi duplicada y las trampas de 26 hace el juego mas dificil de lo esperado."

**Estado actual (código verificado)**
- Las salas 16x16 **no se colocaban** (S4), así que `selectEnemigoParaSlot` nunca recibía un slot de tipo `sala` y sólo aparecían Secundarios de pasillo.
- `index.html:3755` `placeRevealedTileOnCell()` recibe el slot del plan, pero la colocación manual (`index.html:3514`) lo llama **sin slot**: el tile manual siempre se genera con reglas de pasillo y sin tokens (`apply2x2RoomToGrid` sin `tokens` en `index.html:4429`).
- `index.html:2147` `getRandomTrapRequirement()` pide **24 de daño mínimo** para romper una trampa y penaliza con **25 de daño** al héroe: con los botones de daño de la mesa (-1, -5, -10, -20) eso es 2 o 3 golpes por trampa.

**Qué hay que hacer**
1. Con las salas colocándose (S4), las salas traen **monstruos principales** y el trono trae al jefe de misión (ya está en `KB.selectEnemigoParaSlot`).
2. La colocación manual **consume el slot del plan** y genera los tokens de la loseta (sala = principal, pasillo = secundario).
3. El requisito y la penalización de las trampas entran en la escala de daño de la mesa: requisitos **5 / 10 / 15 / 20** y penalizaciones de **5 / 10 / 15** de daño.

**Aceptación:** al colocar una sala, la ficha del enemigo dice "Principal"; al colocar una loseta a mano, la loseta genera sus tokens y el plan avanza.

---

## Tasks

| # | Tarea | Specs | Ruta | Estado | Commit |
|---|-------|-------|------|--------|--------|
| T1 | Botones de daño fijos + vida de la carta (opt-in) | S1, S2 | inline | hecho | `fix(nucleo)` |
| T2 | Plan que no se agota + salas siempre + rotación que no cierra | S4, S6 | inline | hecho | `fix(nucleo)` |
| T3 | Objetivo visible + entrada de la ambientación + trampas + quitar "Reportar" | S3, S5, S7, S8 | inline | hecho | `fix(app)` |
| T4 | Tests del núcleo + documentación (AGENTS.md, PRUEBAS.md) | S1-S8 | inline | hecho | `docs(v1.3)` |

**Ruta:** todo inline. Las unidades comparten `index.html` y `js/algoritmo.js`, así que no hay superficies de edición disjuntas que justifiquen delegation (Writer trigger no aplica).

### Evidencia

- `node tools/test-algoritmo.mjs` → **48 de 48 tests OK** (núcleo puro: plan, daño fijo, puntaje de rotaciones, catálogo).
- Simulación en navegador (chrome-devtools, 30 expediciones con RNG determinista y la peor
  exploración posible: siempre la primera casilla con puerta): **30/30 con la sala del trono
  y el jefe colocados** (con 5 salas fallaba 1 de cada 3: el 2x2 del trono no entraba).
- Verificado en el navegador: botones `-1 -5 -10 -20`, ficha `Atq: 10-12 (por miniatura)` y
  `18 / 18 HP · carta 4 × 18`, trampas `5 / 10 / 15 / 20`, consola de celda sin "🐞 Reportar",
  entrada exterior `ENTRADA-SALIDA ext X2.webp`, cartel `🎯 Objetivo` en la mesa.
- `gentle-ai review assess` (RDD on): `risk: medium`, `review_due: false`, razón `under_budget`
  → no hay revisión nativa que ejecutar; la verificación propia (tests + navegador) hace de
  control. Riesgo del cambio: **none** (los cambios de reglas son los pedidos por el DM y el
  formato del plan guardado tiene migración versionada `planVersion`).

**Commits:** `fa32bd2` (núcleo + tests) · `6d46920` (app) · `08477da` + `5e56f8f` (docs).

### L5 — Segundo pase, en la mesa del DM (2026-12-06)

Dos hallazgos del DM jugando la v1.3 ya mergeada:

1. **La sala del trono salía de primera.** La migración del plan copiaba la *cuenta* de slots
   cumplidos del plan viejo (9 slots) al plan nuevo (10 slots): una partida con el plan viejo
   agotado dejaba **solo el slot del trono pendiente** → el objetivo aparecía en la primera
   loseta que se revelaba. La migración ahora **deriva el estado del tablero** (salas
   colocadas, pasillos y si el jefe ya está en la mesa) y hay una regla dura: el trono nunca
   es el primer paso pendiente (`KB.tronoEsPrimerPendiente`); si lo fuera, se re-arma el
   tramo previo (una sala y dos pasillos).
2. **Exterior seguía mostrando el arte equivocado.** La entrada y las losetas reveladas
   conservaban el arte de la ambientación anterior: la mesa quedaba mezclando interior y
   exterior (en la mesa física no se puede). Ahora, cambiar la ambientación con la mesa
   explorada **pregunta y reinicia la mesa**, y si la mesa es de otra ambientación que la
   activa, el cartel 🎯 lo avisa.

**Verificado:** partida migrada → pendientes `[sala, pasillo, pasillo, sala(TRONO)]` (el
trono no es el primero); partida nueva → el trono es el slot 10 de 10; jefe ya en la mesa →
"✅ Objetivo alcanzado"; cambio de ambientación → mesa reiniciada con
`ENTRADA-SALIDA ext X2.webp`. Tests: **49 de 49 OK**.

### L6 — Tercer pase: el botón de actualizar y el objetivo (2026-12-06)

1. **El botón "Actualizar" no hacía nada.** Con `skipWaiting()` en el service worker, el
   worker nuevo se activa solo: el botón encontraba que no había nada nuevo, decía "ya estás
   en la última versión" y **no recargaba** → la página seguía con el código viejo y el DM
   pensaba que el botón estaba roto. Ahora recarga siempre (el SW es network-first) y lo
   dice; si la recarga no ocurre, avisa a los 4 s.
2. **La app no sabía que estaba vieja.** Ahora compara su `APP_VERSION` con la versión
   publicada (la de `sw.js`) al abrir: si difieren, avisa y resalta el botón.
3. **El objetivo decía "alcanzado" con la mesa vacía.** El cartel se guiaba por el plan, que
   recuerda la partida anterior: tras "Reiniciar Mesa" seguía diciendo "objetivo alcanzado"
   con una sola loseta revelada. Ahora **el objetivo sale del tablero** (se cumple cuando el
   jefe está en la mesa) y "Reiniciar Mesa" rearma el plan y el objetivo.

**Verificado:** partida nueva → "Llegar a la sala del trono…"; jefe en la mesa → "✅ Objetivo
alcanzado"; tras reiniciar la mesa → vuelve a "Llegar a la sala del trono…" con 1 loseta
revelada. Versión 1.3.1 + cache v29.

### L7 — Cuarto pase: el plan decía que el trono ya estaba (2026-12-06)

Con el objetivo saliendo del tablero (L6), apareció un caso más: una partida vieja tiene el
plan **agotado** (el slot del trono marcado como hecho) y **sin jefe en la mesa** → el cartel
decía "llegar a la sala del trono" pero el plan no iba a colocar nunca esa sala: el objetivo
era inalcanzable.

Ahora `rearmarTronoSiFalta()`: si el objetivo sigue pendiente y el plan da el trono por
hecho, se rearma (y se re-arma también el tramo previo). Verificado: pendientes
`[sala, pasillo, pasillo, sala(TRONO)]` → el próximo paso es una sala, no el trono.

### L8 — El objetivo era uno solo y la expedición se cerraba sin salida (2026-12-06)

El cartel decía una sola cosa ("llegar a la sala del trono") y, cuando la expedición se
cerraba (mesa llena, sin camino abierto o sin espacio para las salas), no ofrecía ninguna
alternativa: el grupo se aburría y abandonaba.

- El cartel ahora muestra **la misión de campaña en curso** (la primera sin marcar, con su
  texto y un tick para marcarla) arriba de todo: el objetivo real del juego son las 5
  misiones, no el trono. La sala del trono queda como el objetivo *de la mazmorra*.
- La sala del trono se nombra con su loseta real (**Muelle** en Exterior, **Cámara del Trono
  Maldita** en la mazmorra): el objetivo tiene que ser concreto para el grupo. La UI ya
  muestra el nombre real solo (ejemplo: "Llegar a Muelle y derrotar a Cthulhu"), sin
  envolverlo en el apodo "sala del trono (Muelle)".
- Cuando la expedición se cierra, el cartel muestra **alternativas**: 🔄 Nueva expedición ·
  🗺️ Cambiar ambientación · 🏪 Mercado · 📜 Misiones.

### L9 — Cierre de la v1.3 (2026-12-06)

- PR #6 (v1.3.0) mergeado → release **v1.3.0**.
- PR #8 + #9 (v1.3.1) mergeados → el botón "Actualizar" recarga siempre y avisa, la app
  detecta que está vieja y el objetivo sale del tablero.
- PR #10 (v1.3.2) mergeado → el trono se rearma si el plan lo daba por hecho y el objetivo
  muestra las misiones con alternativas cuando la expedición se cierra.
- Releases publicados: **v1.2.0**, **v1.2.1**, **v1.3.0**, **v1.3.2** (con tag y notas).
- Versión final: **1.3.2**, cache `kikin-battles-v30`.

**Pendiente para el DM (no bloqueante):** en Exterior, la sala del trono es el *Muelle* pero
el jefe de misión es uno de la mazmorra (Cthulhu, Drácula, Nixar o Serpedraco). Si quiere un
jefe propio para Exterior, es un cambio de catálogo (el Excel).

---

## Log

### L1 — Pedido original (2026-12-06)

> fix:
> 1. los danos de los enemigos no son representativos con la cartas (excel) en la app salen casi duplicados
> 2. al aplicar dano salen opciones locas -12.,-21--13 o repite -10 en vez de dejar valores fijos de -10, -5, -1 y -20
> 3. la app muestra un opcion de reportar al lado de cerrar consola esto no se indica para que es tampoce parece hacer nada
> 4. en el juego salieron 12 pasillos seguids sin salas
> 5. al seleccionar exterior la lozeta inicial no coloca la imagen de exterior ya las siguientes lozetas si las coloca de exteriores
> 6. en la colocacion de lozetas el dungeon se cerro mas de tres veces con las opciones elegidas por la app, nos toco girar las lozetas para poder continuar con la exploracion
> 7. nunca se mostro el objetivo de la exploracion se termina aburriendo andando sin sentido en la mazmorra
> 8. en la exploracion solo esta generando monsrtuos secundarios en las lozetas de pasillo, nunca ha generado monstruos principales, y al generar solo pasillos lleva a que se hayan repetido los monstruos aunque nunca genero a medusa que es secundaria tambien, y con el problema de la vida casi duplicada y las trampas de 26 hace el juego mas dificil de lo esperado.

### L2 — Análisis (2026-12-06)

Causas verificadas en el código (no en el Excel: el catálogo `cards_metadata.json` coincide con `listado de cartas2.xlsx`):

- **S1/S2:** `escaladoVida: true` por defecto y sin control en la UI (`index.html:1280`) suma +25 de vida por jugador extra; con 2 jugadores la vida de la carta queda duplicada. Los botones de daño salen del rango de la carta del enemigo (`js/algoritmo.js` `quickDamageOptions`), de ahí los valores que el DM vio.
- **S4:** el plan tiene 9 slots y al agotarse devuelve `null` -> pasillos sin fin; además la sala sólo se busca en los 4 anclajes 2x2 de la celda clickeada, y si no entra degrada a pasillo: el plan se queda sin salas y el trono nunca aparece (de ahí que S8 no tuviera principales).
- **S5:** `initGrid6x6()` escribe el nombre y la imagen de la entrada de interior a mano.
- **S6:** la rotación se queda con la primera coincidencia y la loseta de pasillo se elige al azar.
- **S7:** el objetivo sólo existe en la pestaña Bitácora; en la mesa no hay ningún cartel de objetivo (visible en la captura de pantalla del DM).
- **S8:** la colocación manual llama a `placeRevealedTileOnCell()` sin slot y `apply2x2RoomToGrid()` sin tokens.

### L3 — Decisiones

- El daño de las trampas y los botones de daño comparten escala: -1, -5, -10, -20 (S2). Los requisitos de trampa quedan en 5/10/15/20 y las penalizaciones en 5/10/15.
- El escalado de vida por jugadores deja de ser implícito: es un toggle en Ajustes, apagado por defecto.
- La sala se busca en cualquier anclaje 2x2 libre que toque el camino; si no hay ninguno que
  conecte, se coloca igual (con aviso) para no perder la sala del trono.

### L4 — Corrección del plan (2026-12-06)

Al verificar en el navegador, la sala del trono **no se generaba** en 1 de cada 3 expediciones:
el objetivo prometía una sala que la app ya no podía colocar. Causas y arreglo:

1. **El plan era demasiado grande para la mesa.** Con 5 salas (20 casillas) + 8 pasillos + la
   entrada, la mesa 6x6 (36 casillas) se llenaba antes de que el 2x2 del trono entrara, y los
   pasillos fragmentaban el espacio libre. Medido con RNG determinista y la peor exploración
   posible: **5 salas -> 20/30 con el trono; 4 salas -> 30/30**. El plan queda con **4 salas
   (3 comunes + el trono) y 2 pasillos entre ellas** (10 losetas).
2. **La mesa se fragmentaba.** La app colocaba la sala en un anclaje 2x2 al azar y la loseta de
   pasillo al azar. Ahora: el anclaje se ordena por el espacio que deja libre (capacidad 2x2
   real, sin solapar) y la loseta se elige entre las que dejan el camino más abierto.
3. **El objetivo mentía.** El cartel 🎯 ahora avisa cuando la sala del trono no entra
   ("no queda un 2×2 libre") y un pasillo ya no se come el último espacio 2×2 de la mesa.

**Evidencia:** 30/30 expediciones simuladas (RNG determinista, exploración greedily peora)
terminan con la sala del trono y el jefe `Cthulhu` colocados.
