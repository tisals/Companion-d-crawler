# Kikin Battles — v1.2: equilibrio de mesa, mercado y pipeline de cartas

**Objetivo:** corregir los 11 problemas reportados en la sesión de prueba del 2026-12-05 y blindar el generador contra datos inventados, cargando la plantilla de cartas del Excel como fuente de verdad en runtime.
**Rama:** `feature/v1-2-equilibrio-mercado-mazmorra` (desde `feat/misiones-eventos-e-incidencias` — la rama viva que publica GitHub Pages; `origin/HEAD` apunta ahí, no a `main`). **Entrega:** `ask-on-risk` (preguntar antes de push/PR). **Commits:** work units de ~400 líneas autorales c/u, con tests y docs en el mismo commit.
**Repo de trabajo canónico:** `D:\desarrollo\kikin-battles` (clon de `https://github.com/tisals/Companion-d-crawler.git`). El clon original en `D:\OneDrive\Documentos personales\...\Kikin battles` queda **congelado por Defender CFA** (es la carpeta conocida *Documents* de Windows): sólo lectura, y ni siquiera se puede escribir o borrar ahí. GitHub es la fuente canónica; el push desde la ruta nueva publica el mismo sitio de Pages.
**Runner de tests:** `node tools/test-algoritmo.mjs` (Node ≥18) + `python tools/sync-cartas.py` + verificación manual en navegador (chrome-devtools MCP).
**Alcance:** app PWA local-first (`index.html` + `sw.js` + JSON de catálogo + `tools/`). Sin backend.

---

## Cómo usar la v1.2 (resumen de 2 minutos)

1. **Cambias el Excel** (`listado de cartas2.xlsx`: vida, daño, equipo, habilidades, misiones, eventos).
2. **Regenerás el catálogo**: `python tools/sync-cartas.py` → escribe `cards_metadata.json`.
   El tool te dice qué Excel usó y de dónde salió cada precio.
3. **Verificás**: `python tools/verificar-assets.py` (que toda imagen exista) y
   `node tools/test-algoritmo.mjs` (la suite del núcleo puro).
4. **La app lo toma solo** al abrirse: el catálogo se carga en runtime y el generador de la
   mazmorra deja de inventar datos.

En la app:
- **Bitácora → 👑 Jefe de la misión**: elegís cuál de los 4 jefes querés derrotar (la sala del
  trono lo trae).
- **Mercado → 🛒**: 3 a 5 cartas de equipo y 3 a 5 de habilidades del mazo, con precio en oro;
  comprás, equipás (1 equipo + 1 habilidad por héroe, según tu Excel) y la defensa/ataque del
  héroe cambian.
- **Mesa → 🗺️ Armar mapa** (modo Competitivo): mapa completo con una base por jugador y
  presupuesto de despliegue por cantidad de jugadores (50 / 50 / 40 / 40 / 20).
- **Mesa → 🎴 Evento**: los eventos se sacan a mano (el mazo físico manda).

---

## Specs

### S1 — Los tiles exteriores muestran siempre la imagen del interior

> "Al seleccionar los zetas exteriores del mapa, no muestra las imágenes del mapa exterior, siempre muestra solo las imágenes del mapa interior."

**Estado actual (código verificado)**
- `index.html:3038` — el mazo se filtra por string exacto: `appState.tiles.filter(t => t.env === env)` con `env = appState.roomEnv` (`index.html:3029`). Si el catálogo guardado en `localStorage` quedó desalineado (nombres de ambientación viejos, catálogo editado a mano, entrada/salida consumida), el pool puede quedar **vacío**.
- `index.html:3122-3124` — con pool vacío, el fallback escribe un pasillo de mazmorra: `img: './imagenes/Tiles/Pasillo interior x2.webp'`. Ese path queda **grabado en la celda**.
- `index.html:2369-2376` — al renderizar, manda `cell.tileImg` (el path viejo); el catálogo sólo se consulta si el path está **vacío**.
- `index.html:1808-1812` — al cargar, `tileImg` sólo se rellena si está vacío: un `tileImg` viejo equivocado **nunca** se corrige.
- `index.html:3924` — en el catálogo, un `onerror` reemplaza **en silencio** cualquier imagen rota por la del pasillo interior.

**Qué hay que hacer**
1. Resolver la imagen **por nombre de tile** contra el catálogo vigente en cada render (el catálogo es la fuente de verdad); `cell.tileImg` queda sólo como override de arte propio subido por el usuario.
2. Fallback de pool **consciente de la ambientación**: si no quedan losetas de la ambientación activa, registrar aviso visible en la Bitácora ("No quedan losetas de Exterior") y NO colocar un tile interior.
3. Eliminar el `onerror` silencioso del catálogo: mostrar chip "⚠️ falta imagen" con el path.
4. `tools/verificar-assets.py`: recorre `tiles_metadata.json` + `cards_metadata.json` y falla si algún `imagen` no existe en disco (case-sensitive) o si un `.webp` está vacío/corrupto.

**Aceptación:** con `localStorage` limpio y con uno viejo, revelar un pasillo exterior muestra el arte exterior; un path roto muestra aviso, nunca una imagen de interior.

### S2 — Daño sólo en múltiplos de 10: falta reducir de uno en uno

> "Al generar daño a un monstruo solo genera por múltiplos de 10, pero si le hago doce de daño no tengo cómo marcarlo. Hace falta el botón de reducir de uno en uno."

**Estado actual:** `index.html:800-805` expone `-10 HP / -25 HP / -50 HP / Derrotar`; `damageActiveEnemy(amount)` (`index.html:3422-3433`) resta un número fijo y no acepta entrada arbitraria.

**Qué hay que hacer:** fila de daño con `-1`, `-5`, `-10`, `-25`, `-50`, un input numérico libre + "Aplicar", y "Derrotar". Clamp en 0 (nunca negativo). El `-1` es un botón de un toque, grande y con etiqueta "−1".

**Aceptación:** se puede marcar exactamente 12 de daño y el HP/barra quedan en −12 respecto del valor inicial.

### S3 — El daño no está relacionado con la carta

> "El daño asociado a los monstruos no está muy relacionado con las cartas, entonces, se confunde. Preferiría que estuviera más asociado al daño que tiene la carta específicamente."

**Estado actual**
- `index.html:1978-1981` — la vida mostrada **no** es la de la carta: `maxHp = baseHp + (players - 1) * 25`. En mesa el DM ve 145 y en la carta 120, sin explicación.
- `index.html:1968-1976` — los stats se parsean con regex sobre el string `stats` (`/Vida:\s*(\d+)/`, `/Atq:\s*([^|]+)/`, `/Def:\s*(\d+)/`); si falta un campo, la app **inventa** defaults: vida 80, ataque `15-25`, defensa `1`.
- `index.html:1965` — si no hay candidatos, la app **inventa** enemigos: Cthulhu `Vida: 125` / Espectro `Vida: 22`.

**Qué hay que hacer**
1. La **carta manda**: la vida mostrada es la del Excel; el escalado por jugadores pasa a ser una línea explícita ("Vida de carta 120 · Mesa 145 (+25 × 1 jugador)") con toggle de escalado.
2. Los botones de daño rápido pasan a derivarse de la carta: `−dmgMin`, `−dmgMax`, `−1`, `−10`, `−50` (los valores vienen del dato, no de constantes).
3. Se eliminan los defaults inventados: si el Excel no trae un campo, la ficha muestra "⚠️ falta dato" y **esa entidad no entra al azar** (ver S12).
4. La ficha de combate muestra siempre: Vida (carta), Vida (mesa), Atq min-max, Def, Energía, Coste, Movimiento, Modificadores, Efecto — igual que la carta impresa.

**Aceptación:** con 1 jugador la vida en mesa == la de la carta; con 2 jugadores se ve el delta explícito; ningún botón de daño es un número arbitrario sin relación con la carta.

### S4 — El menú inferior se sobrepone y tapa las estadísticas

> "El menú inferior se sobrepone sobre el área de la aplicación, entonces, no se ven las estadísticas en la parte inferior de la pantalla."

**Estado actual:** `<nav class="fixed bottom-0 ...">` (`index.html:690`, `z-40`) flota sobre `main`; el espaciado es un valor fijo `.safe-bottom { padding-bottom: calc(6rem + env(safe-area-inset-bottom)) }` (`index.html:62`), que sólo reserva espacio **al final del scroll**, no bajo el nav. Cualquier bloque sticky/absolute de `main` (leyenda de tokens `index.html:306-312`, panel de amenazas, tarjeta de estadísticas de Ajustes `index.html:563-587`) queda **debajo** del nav.

**Qué hay que hacer:** el nav deja de ser `fixed` y entra en el flujo flex (`body` ya es `flex flex-col`, `index.html:135`): header `shrink-0` / `main flex-1 overflow-y-auto` / nav `shrink-0`. En desktop sigue oculto (`md:flex` para el nav superior, `index.html:183`). El padding de `safe-bottom` se recalcula por CSS (`env(safe-area-inset-bottom)`) sin valor mágico.

**Aceptación:** a 360×640, con la app scrolleada al final, la leyenda de tokens y la tarjeta de estadísticas quedan totalmente visibles; ningún elemento queda tapado por el nav.

### S5 — Mercado de equipo y habilidades con oro

> "La aplicación va acumulando oro, pero no me permite comprar equipo o habilidades que pueda equiparle a los héroes antes de iniciar cada partida. Debería haber como un módulo de mercado de compra, donde se expongan no todas las cartas de equipo, sino un mercado de 3 a 5 máximo cartas para habilidades y 3 a 5 para equipo con el costo correspondiente."

**Estado actual:** el oro sólo se acumula (`adjustGold`, `index.html:2129-2134`); las tablas de botín (`index.html:1547-1570`) dan oro pero no existe inventario, ni compra, ni equipment por héroe. Los héroes (`LOCKED_HEROES`, `index.html:1037-1044`) no tienen slot de equipo ni de habilidad.

**Qué hay que hacer**
1. Nueva sección **🛒 Mercado** (pestaña propia) con dos widgets: **Equipo** (3-5 cartas) y **Habilidades** (3-5 cartas), con **costo en oro** por carta.
2. **El mercado no inventa nada: rota sobre las cartas de equipo del catálogo** (decisión del DM, 2026-12-05: *"si propon mobiliario, el mercado sale de las cartas de equipo"*). El mercado es una *vista* del mazo de cartas, no una lista paralela. Si el Excel todavía no tiene filas de Equipo/Habilidad, hay que crearlas en el Excel: la app sólo expone subconjuntos rotativos de lo que exista en el mazo. La rotación se genera con el RNG sembrado de la campaña: **no** es aleatorio "en vivo"; el contenido sale del catálogo de datos (S12), nunca inventado.
3. Botón **Renovar mercado** (costo en oro, definido en el catálogo) para cambiar la rotación.
4. Compra → ítem al **inventario** de la campaña. Antes de iniciar la partida, cada héroe tiene **1 slot de equipo + 1 slot de habilidad** equipable, y la UI muestra el costo en puntos de despliegue (S11).
5. Los efectos de equipo/habilidad **modifican las estadísticas del héroe** (Def, Atq, Vida, Movimiento) — es lo que hace falta para que S7 sea un hecho y no un texto.

**Aceptación:** con oro suficiente se compra un ítem del mercado, aparece en el inventario, se equipa a un héroe y la estadística del héroe cambia de forma visible; el mercado nunca muestra más de 5 cartas por categoría.

### S6 — Las cuadrillas se derrotan enteras, no monstruo por monstruo

> "Cuando aparece un monstruo que es compuesto por una cuadrilla de dos o tres y derroto a uno específico, la aplicación no me muestra, sino como que tengo que derrotar toda la cuadrilla. No me permite ir derrotando monstruo por monstruo."

**Estado actual:** el Excel trae `Cantidad` (`copies`: Elementales 2, Neofitos 3, Impostor 4, …) y la app lo guarda (`index.html:1067-1106`), pero al generar la loseta crea **un solo token** con la vida escalada (`index.html:1983-2004`) y `interactWithEnemy` (`index.html:3559-3562`) hace `tokens.enemy = false` → desaparece el grupo entero. `copies` hoy es sólo decorativo en el bestiario.

**Qué hay que hacer:** `tokens.enemyData` (grupo) pasa a `tokens.enemyGroup = [{ uid, name, hp, maxHp, alive, def, atq }]` con **una entrada por copia**, cada una con la vida **de la carta** (sin escalado de grupo). La UI lista las copias con HP individual; al bajar a 0 se retira **sólo esa copia**; el grupo se elimina cuando todas mueren. El drawer de enemigos (`index.html:3260-3303`) y el modal de combate muestran la lista de copias.

**Aceptación:** Elementales (2 copias) aparecen como 2 entradas; marcar 12 de daño sobre la primera la deja a 0 y la segunda sigue viva y atacable.

### S7 — Mobiliario: escudo con +1 defensa y repetido

> "Al buscar el mobiliario nos generó dos veces equipo de escudo, pero con solo una estadística de uno de defensa. Debería ser por lo menos de cinco para que sea algo representativo de que los monstruos están muy difíciles de vencer."

**Estado actual:** `FURNITURE_TABLE` (`index.html:1564-1570`) es una constante hardcodeada: `"Armero en Ruinas — Escudo abollado pero funcional (+1 Defensa táctica). gold: 15"`. Problemas: (a) +1 de defensa no existe como estadística en ninguna parte de la app (se pierde); (b) no hay regla anti-repetición → el mismo ítem puede salir dos veces; (c) la tabla vive en el código, no en el Excel.

**Qué hay que hacer**
1. La tabla pasa al catálogo de datos (hoja `Mobiliario` del Excel → `cards_metadata.json`), con efectos numéricos explícitos.
2. `Armero en Ruinas` → **+5 Defensa** (mínimo pedido), y la defensa pasa a ser una estadística real del héroe (base de carta + equipo + mobiliario + botín), visible en la columna de héroes.
3. Regla anti-repetición: el mismo hallazgo no se repite dentro de la misma partida (se lleva el set de ítems ya usados); el armorero puede volver en partidas distintas.
4. Todo ítem de mobiliario con defensa se registra como "equipo" y queda disponible para equipar (integrado con S5).

**Aceptación:** registrar mobiliario dos veces nunca da el mismo ítem seguido; el Armero en Ruinas otorga +5 Defensa y la defensa del héroe sube de forma visible.

### S8 — El algoritmo genera más salas que pasillos

> "En la exploración me generó las cinco salas con solamente dos pasillos. Deberíamos tener por lo menos que haya sala, pasillo, sala, pasillo. El algoritmo está botando salas más que pasillos."

**Estado actual:** `discoverAndAssignRandomTile` (`index.html:3050-3105`) calcula `roomChance`: 1.0 si `corridors >= roomThreshold` (2 o 3), 0.70 con 1 pasillo, 0.30 con 0 pasillos → en la práctica salen 2 salas por cada pasillo, no al revés. No existe un plan de expedición: cada loseta sortea por separado.

**Qué hay que hacer:** generar **primero el plan de expedición** (S1..S5) y luego llenarlo. Estructura mínima garantizada: `Sala → Pasillo → Sala → Pasillo → Sala` (nunca dos salas seguidas; nunca dos pasillos seguidos salvo el último). Cada slot del plan se materializa contra la grilla física (2×2 libre + puertas conectables) y, si no se puede, degrada a pasillo y re-planifica (nunca a otra sala).

**Aceptación:** una expedición de 5 salas tiene **al menos un pasillo entre cada par de salas**; el orden final queda registrado en la Bitácora.

### S9 — No hay monstruo final, se repiten elementales y pictales, y falta elegir jefe de misión

> "Adicionalmente in las salas me botó pictales and me botó elementales repetidos. No me botó ningún monstruo final. The objective is that if you have the quinta sala, obligatory debe aparecer un monstruo final. And you can carry the mission desde el principio que se va a derrotar al jefe 1, al 2, al 3, al 4. Escoger qual de los jefes quiero derrotar como mission principal."

**Estado actual:** `getRandomEnemyForTile` (`index.html:1933-2005`) sortea uniforme sobre `BOSS_CATEGORIES = ['Jefe','Principal','Semi-Héroe']` (`index.html:1918-1921`). En el Excel hay 4 cartas `Jefe` (Cthulhu, Drácula, Nixar, Serpedraco), 5 `Principal` (Elementales, Neofitos, Cíclope, Dragón, Pictal) y 1 `Semi-Héroe` (Huggy Kissy) → en una sala 16x16 puede caer cualquiera, incluso dos veces la misma `Principal` (Elementales tiene 2 copias). No existe el concepto de "monstruo final" ni de "jefe de misión": `GAME_MISSIONS` (`index.html:1518-1524`) son las 5 misiones de campaña del Excel, sin enemigo asociado.

**Qué hay que hacer**
1. **Selección de jefe de misión** al armar la campaña: el DM elige 1 de los 4 jefes (`Jefe`) como objetivo principal. Se persiste (`appState.mission.boss`).
2. **Sala 5 = sala del trono**: el plan de expedición (S8) marca el último slot como sala del trono y esa sala **obliga** al jefe de misión (con sus copias completas).
3. Reparto por tipo de sala: salas 1-4 → `Principal` sin repetir dentro de la expedición (si se agotan, se completa con `Secundario` marcado); pasillos → `Secundario`; sala del trono → jefe de misión.
4. La Bitácora muestra el jefe de misión elegido y su progreso.

**Aceptación:** la quinta sala siempre contiene al jefe elegido; en una expedición no se repite la misma carta `Principal` salvo que el Excel marque `copies > 1` y sea el jefe final.

### S10 — Eventos automáticos, HUD confuso y UI sin organizar

> "No hay que se generar eventos de forma automática, sino solo manual, y el peligro tampoco es representative. Cuando habla de AP no dice que la ayuda no está muy representativa. Los iconos de la parte de arriba, esas divisas no se saben qué son. El dinero tampoco se puede consultar fácilmente. Hay que organizar un poquito la UI."

**Estado actual**
- `index.html:3153` — cada loseta revelada dispara `triggerAutomaticDungeonEvent()`, que sortea evento con 35% de probabilidad (`index.html:1481-1492`).
- `index.html:1404-1418` — el toggle "Eventos automáticos" existe pero **el default es ON** (`appState.eventosAuto !== false`).
- `index.html:138-180` — el header muestra 👥 / 🪙 ORO / ⚡ AP / 🔥 PELIGRO; el bloque de **oro está oculto en mobile** (`hidden sm:flex`, `index.html:159`) y en pantallas chicas las etiquetas "AP"/"PELIGRO" también se ocultan (`hidden sm:inline`), dejando 3 íconos sin leyenda.
- AP y Peligro son números crudos sin escala ni significado; el oro sólo se consulta en Ajustes (`index.html:569-573`).

**Qué hay que hacer**
1. **Eventos sólo manuales**: se elimina la llamada automática de `index.html:3153`; el toggle queda como "Sorteo automático de eventos: APAGADO" y por defecto **OFF**; el evento se saca con 🎴 (Mesa) o "📜 Generar Evento" (consola DM).
2. **HUD de campaña unificado** (header + tarjeta): fichas con etiqueta SIEMPRE visible — "Jugadores 2", "Oro 120", "AP 3 (acciones del grupo)", "Peligro 2/10 (Baja)"; el oro deja de estar oculto en mobile.
3. **Escala de Peligro 0-10** con etiquetas (Baja / Media / Alta / Crítica) y explicación de qué dispara cada punto (trampa, evento de terror, jefe) — "representativa" en el sentido de que el número significa algo.
4. **AP explicado**: qué consume AP (explorar = 1 AP en coop, 3 en competitivo, 2 en crawler), visible junto al contador.
5. Reorganización: el header queda compacto (una fila) y el detalle de partida (oro, AP, peligro, stats) vive en una tarjeta "Estado de campaña" accesible desde el header.

**Aceptación:** no aparece ningún evento sin que el DM lo pida; en 360px el oro, los AP y el peligro se leen con etiqueta; el Peligro tiene escala y leyenda.

### S11 — Modo competitivo: mapa completo desde el inicio y puntos de despliegue

> "Y en el modo competitivo, pues se debería armar el mapa completo desde el principio, dependiendo la cantidad de jugadores que se elijan para escoger una base para cada jugador, entre 2 y 6 jugadores. Para 6 jugadores, pues debería tener solamente 20 puntos de despliegue para poder escoger. Para dos jugadores hasta 50 puntos de despliegue. Entonces, dos y tres más o menos lo mismo. 4 y 5 heroes, 40 puntos, perdón."

**Estado actual:** `setGameMode('competitive')` (`index.html:4326-4340`) sólo cambia un badge; el mapa se sigue revelando loseta por loseta, no hay bases, no hay presupuesto. El concepto de "Puntos Despliegue" **ya existe en el Excel** (columna `Puntos Despliegue` → campo `cost`, `tools/sync-enemigos.py:120`) y en los héroes (`cost` 10-12, `index.html:1037-1044`), pero la app no lo usa para nada.

**Qué hay que hacer**
1. En competitivo, **armar el mapa completo al inicio**: plan de expedición completo (S8) + contenido generado (monstruos, trampas, tesoros) + **una base (entrada) por jugador**, colocadas de forma simétrica en el borde de la grilla.
2. Presupuesto de despliegue por jugador, en función de la cantidad de jugadores:

   | Jugadores | Puntos de despliegue |
   |---|---|
   | 2 | 50 |
   | 3 | 50 |
   | 4 | 40 |
   | 5 | 40 |
   | 6 | 20 |

3. El selector de héroes de competitivo muestra el presupuesto por jugador, el costo de cada carta y bloquea la elección que lo exceda. El equipo/habilidad comprado en el mercado (S5) también consume puntos, con su costo en el catálogo.
4. La base de cada jugador queda registrada (entrada + color/número) y el DM ve la grilla completa desde el arranque.

**Aceptación:** con 6 jugadores la mesa arranca con el mapa completo, 6 bases y 20 puntos por jugador; con 2 jugadores, 50 puntos; la UI no permite gastar de más.

### S12 — Cargar la plantilla de Excel de cartas como base de datos (anti-alucinación)

> "incluyendo la carga de la plantilla de excel de cartas a la base de datos para evitar alucinaciones del algoritmo y la actualización del mismo."

**Estado actual**
- La fuente de verdad **sí** es el Excel (`listado de cartas2.xlsx`, hoja `Cartas`), pero el flujo actual la **hornea dentro del binario**: `tools/sync-enemigos.py` reescribe constantes JS en `index.html` (`DEFAULT_CUSTOM_ENTITIES`, `GAME_MISSIONS`, `GAME_EVENTS` — `tools/sync-enemigos.py:247-343`). Si el sync no se corre, la app sigue sirviendo los datos viejos **sin avisar**.
- La app inventa datos cuando falta algo: defaults de stats (`index.html:1968-1976`) y enemigos completos hardcodeados (`index.html:1965`).
- Ya existe el patrón correcto para tiles: `tiles_metadata.json` + `fetchTilesMetadata()` (`index.html:4229-4238`) + `applyTilesMetadataFromJSON()` (`index.html:4241-4266`), que corre **antes** de cargar la partida.

**Qué hay que hacer**
1. Nuevo `tools/sync-cartas.py`: lee el Excel (hojas `Cartas`, `otras`, y las nuevas `Mercado` y `Mobiliario`) y escribe **`cards_metadata.json`** (datos, no código), con cabecera de trazabilidad: `fuente`, `generado`, `version`.
2. La app carga `cards_metadata.json` en boot con el **mismo patrón** que `tiles_metadata.json` (`index.html:4472-4506`): primero el catálogo, después el estado, después aplicar.
3. `sync-enemigos.py` deja de reescribir `index.html` y pasa a generar el JSON (se conserva compatible, con aviso de deprecación).
4. **Anti-alucinación**: si a una entidad le falta un campo del Excel, la ficha muestra "⚠️ falta dato (nombre del campo)" y la entidad **queda fuera de los pools aleatorios** hasta que el dato esté. No hay defaults inventados en ningún punto.
5. La UI del bestiario muestra la fuente y la fecha del catálogo cargado, con un aviso si el JSON no se pudo leer (se usa el respaldo embebido, marcado como "respaldo, no catálogo").
6. `sw.js`: sumar `cards_metadata.json` al `SHELL` (`sw.js:8-19`) y bumpear `CACHE_NAME` (`sw.js:5`).

**Aceptación:** cambiar una celda del Excel + correr `python tools/sync-cartas.py` cambia el dato en la app **sin tocar `index.html`**; si falta un dato, se ve el aviso y no aparece un valor inventado.

### S13 — Algoritmo determinista, testeable y separado de la UI

> "…y la actualización del mismo."

**Estado actual:** todo el generador vive en `index.html` mezclado con el DOM y usa `Math.random()` en cada tirada (`index.html:1963`, `2015`, `2032`, `2040`, `2055`, `3092-3100`, `3365`, `3566`, `3621`, `3642`): una partida no es reproducible y un bug de balance no se puede aislar en un test.

**Qué hay que hacer**
1. Extraer el núcleo puro a `js/algoritmo.js` (sin DOM): RNG `mulberry32` sembrado, plan de expedición, elección de enemigos/copias, rotación de mercado, presupuesto de despliegue, secuencia sala/pasillo, jefe final.
2. El catálogo (datos) vive en `js/catalogo.js`: carga y valida `tiles_metadata.json` + `cards_metadata.json`.
3. `appState.seed` + `appState.expeditionSeed`: la misma semilla reproduce la misma expedición (replay/auditoría).
4. `tools/test-algoritmo.mjs` (Node, sin dependencias): tests deterministas para (a) secuencia sala/pasillo, (b) sala 5 con jefe de misión, (c) no repetición de enemigos, (d) copias spawneadas una por una, (e) presupuesto de despliegue por cantidad de jugadores (2/3/4/5/6), (f) rotación de mercado (3-5 por categoría), (g) catálogo sin datos inventados.
5. `index.html` sigue siendo la app; los tests no leen `index.html` ni dependen de un navegador.

**Aceptación:** `node tools/test-algoritmo.mjs` pasa; dos corridas con la misma semilla dan el mismo mapa.

---

### S14 — La vida es por miniatura (columna "Vida (C/U)" del Excel)

> "la vida de heroes y monstruos es por miniatura, puedes ver que astro tiene 3 osea 18 x 3 y asi para todos minstruos y heroes"

**Regla:** la columna `Vida (C/U)` del Excel es la vida de **una** miniatura; `Cantidad` es
cuántas miniaturas trae la carta. La vida total de la entidad es el producto, y el combate se
juega por miniatura: cada copia se derrota de a una.

**Qué se hizo**
1. `js/algoritmo.js`: `vidaTotalPorMiniaturas(vida, cantidad)` y `describirVida(vida, cantidad)`
   (`'18 c/u × 3 = 54'`; con una sola miniatura muestra sólo el número; sin vida devuelve `?`).
2. `js/catalogo.js`: enemigos y héroes exponen `vida` (por miniatura), `cantidad` y `vidaTotal`;
   el texto de `stats` describe la vida con el multiplicador.
3. `index.html`: `statsDeHeroe` toma `vida`/`cantidad` del catálogo (antes parseaba un string
   hardcodeado) y devuelve `vidaPorMiniatura`, `miniaturas`, `vida` total y `vidaTexto`. La
   columna de héroes, el selector competitivo y el panel de equipamiento muestran ese texto.
4. `LOCKED_HEROES` lleva `vida` y `minis` como respaldo si el catálogo no cargó: Robotex 70,
   Astro 18×3, Bicis 30×2, Gemelos 31×2, Nucis 19×3, Huggy 31×2.
5. **Ataque y defensa también salen del catálogo**: `statsDeHeroe` toma `dmgMin`/`dmgMax` y
   `defensa` del Excel (no del string hardcodeado). `describirAtaque(min, max)` da `6-14` o `20`
   cuando son iguales, y `heroeAEntidad` expone `stats` con ese formato.

**Aceptación:** `node tools/test-algoritmo.mjs` (36/36) y las fichas muestran
`Vida 18 c/u × 3 = 54 | Atq: 6-14 | Def: 2` en Astro y `Vida 24 c/u × 3 = 72` en Neofitos.

---

### S15 — Mercado con checkout: la compra se confirma, el comprado desaparece y se puede revertir

> "pero hay que crear un checkout para el mercado, proque 1 no desaparece la opcion comprada y 2 no se sabe si se compro o no y tampoco se puede revertir."

**Qué se hizo**
1. **Checkout**: el botón "Comprar" ya no compra. Abre un modal con la carta, su descripción,
   sus bonuses, el precio, el oro actual y cuánto queda, y los botones Cancelar / Confirmar.
   Si no alcanza el oro, el modal lo dice y el Confirmar queda deshabilitado.
2. **El comprado desaparece**: el bug real era que `comprarItem` llamaba `generarMercado()` **sin
   avanzar `appState.mercadoVez`**, así que regeneraba la MISMA rotación con la misma semilla y
   la carta comprada seguía ahí. Ahora `confirmarCompra` saca sólo esa carta de la rotación
   vigente (`KB.quitarDeRotacion`) y deja el resto de la oferta en pie.
3. **Las cartas compradas no vuelven**: `construirRotacionMercado` acepta `excluidos` y
   `generarMercado` pasa los nombres del inventario, así que ni una renovación vuelve a
   ofrecer una carta ya comprada.
4. **Se sabe si se compró**: el mercado muestra "✓ Compraste X por N de oro" y la bitácora
   registra "Compra confirmada" con el oro que queda.
5. **Se puede revertir**: cada ítem del inventario tiene el botón ↩️, que abre un modal con el
   detalle; al revertir vuelve el oro, la carta sale del inventario (y se desequipa si estaba
   equipada) y vuelve al mercado.

**Aceptación:** `node tools/test-algoritmo.mjs` (40/40) y el ciclo comprar → revertir verificado
en la app: oro 100 → 40 → 100, la carta sale y vuelve de la oferta, aviso y bitácora actualizados.

---

## Tasks

| ID | Specs | Route | Tareas | Riesgo | Estado |
|----|-------|-------|--------|--------|--------|
| T1 | S12, S13 | inline | `tools/sync-cartas.py` → `cards_metadata.json` (Cartas, otras, Mercado, Mobiliario); carga en runtime con el patrón de tiles; borrar defaults inventados; `sw.js` (SHELL + CACHE_NAME); badge de fuente en el bestiario | 1 (formato persistido: migración de storage) | hecho |
| T2 | S13 | inline | Extraer `js/algoritmo.js` + `js/catalogo.js`; RNG sembrado; `appState.seed`; `tools/test-algoritmo.mjs` | 3 (contrato interno consumido por la app) | hecho |
| T3 | S1 | inline | Resolver imagen por nombre contra el catálogo; fallback de pool consciente de ambientación + aviso; quitar `onerror` silencioso; `tools/verificar-assets.py` | 3 (contrato de rutas que consume el catálogo) | hecho |
| T4 | S2, S3, S6 | inline | Botones `-1`/input libre; daño derivado de la carta; vida de carta explícita + escalado visible; `enemyGroup` con copias individuales; drawer/modal por copia | 1 (migración de tokens enemigos guardados) | hecho |
| T5 | S8, S9 | inline | Plan de expedición (sala/pasillo alternados + sala del trono); pools por tipo de sala sin repetir; jefe de misión obligatorio en la sala 5 | 3 (contrato del generador) | hecho |
| T6 | S5, S7 | inline | Sección Mercado (3-5 equipo + 3-5 habilidades, costos, inventario); equipar 1+1 por héroe; estadísticas de héroe con Def/Atq/Vida/Movimiento; mobiliario data-driven con `+5 Def` y anti-repetición | 1 (estado de campaña nuevo) | hecho |
| T7 | S4, S10 | inline | Nav en flujo flex (sin `fixed`); HUD de campaña con etiquetas; oro visible en mobile; escala de Peligro 0-10; AP explicado; eventos sólo manuales (default OFF) | 3 (layout compartido por toda la app) | hecho |
| T8 | S11 | inline | Competitivo: mapa completo + base por jugador + presupuesto por jugador (50/50/40/40/20) | 1 (nuevo estado de partida) | hecho |
| T9 | S9 (UI) | inline | Selector de jefe de misión al inicio de campaña + progreso en Bitácora | 3 (misión es contenido compartido) | hecho |
| T10 | S1-S13 | inline | `agents.md` (arquitectura del pipeline y de los archivos nuevos), `PRUEBAS.md` (protocolo de prueba nuevo), `DEPLOY.md` (sync + bump de SW), `odd/tasks/…` (cierre) | none | hecho |
| T11 | S14 | inline | Vida por miniatura: funciones puras en el núcleo, catálogo con `vidaTotal`, ficha de héroe y enemigo con `c/u × N`; tests 18–18e | none (aditivo: campos nuevos, sin romper el contrato de stats) | hecho |
| T12 | S15 | inline | Checkout de compra; la carta comprada sale de la rotación y no vuelve; aviso de compra; reversión con devolución de oro | none (estado nuevo opcional: `appState.ultimaCompra`) | hecho |

**Orden:** T1 → T2 → (T3, T4) → T5 → T9 → T6 → T7 → T8 → T10.
**Por qué:** T1 fija la fuente de verdad (todo lo demás lee del catálogo); T2 da funcs puras testeables; T3/T4 son las correcciones de percepción que más ruido generan; T5/T9 dependen de T1/T2; T6 depende de las stats de héroe de T4; T7 y T8 son independientes entre sí y pueden ir en cualquier momento.

**Estrategia de entrega:** `ask-on-risk`. Cada work unit es un commit con su test y su doc. Si el acumulado supera ~400 líneas autorales, se encadena (stacked-to-main) **sólo cuando el usuario pida publicar**. Push/PR siguen siendo decisión del usuario.

**Riesgos altos declarados:** T1 (formato persistido → migración de `STORAGE_KEY` v8 → v9), T4 (tokens de enemigos guardados → migración), T6 (nuevo estado), T8 (nuevo estado). Cada uno necesita su tarea de migración en el mismo commit.

---

## Log

### L1 — Petición original (2026-12-05, verbatim)

> debug app:
> 1. Al seleccionar los zetas exteriores del mapa, no muestra las imágenes del mapa exterior, siempre muestra solo las imágenes del mapa interior.
> 2. Al generar daño a un monstruo solo genera por múltiplos de 10, pero si le hago doce de daño no tengo cómo marcarlo. Hace falta el botón de reducir de uno en uno.
> 3. El daño asociado a los monstruos no está muy relacionado con las cartas, entonces, se confunde. Preferiría que estuviera más asociado al daño que tiene la carta específicamente.
> 4. El menú inferior se sobrepone sobre el área de la aplicación, entonces, no se ven las estadísticas en la parte inferior de la pantalla.
> 5. La aplicación va acumulando oro, pero no me permite comprar equipo o habilidades que pueda equiparle a los héroes antes de iniciar cada partida. Debería haber como un módulo de mercado de compra, donde se expongan no todas las cartas de equipo, sino un mercado de 3 a 5 máximo cartas para habilidades y 3 a 5 para equipo con el costo correspondiente.
> 6. Cuando aparece un monstruo que es compuesto por una cuadrilla de dos o tres y derroto a uno específico, la aplicación no me muestra, sino como que tengo que derrotar toda la cuadrilla. No me permite ir derrotando monstruo por monstruo.
> 7. Al buscar el mobiliario nos generó dos veces equipo de escudo, pero con solo una estadística de uno de defensa. Debería ser por lo menos de cinco para que sea algo representativo de que los monstruos están muy difíciles de vencer.
> 8. En la exploración me generó las cinco salas con solamente dos pasillos. Deberíamos tener por lo menos que haya sala, pasillo, sala, pasillo. El algoritmo está botando salas más que pasillos.
> 9.Adicionalmente in las salas me botó pictales and me botó elementales repetidos. No me botó ningún monstruo final. The objective is that if you have the quinta sala, obligatory debe aparecer un monstruo final. And you can carry the mission desde el principio que se va a derrotar al jefe 1, al 2, al 3, al 4. Escoger qual de los jefes quiero derrotar como mission principal.
> 10. No hay que se generar eventos de forma automática, sino solo manual, y el peligro tampoco es representative. Cuando habla de AP no dice que la ayuda no está muy representativa. Los iconos de la parte de arriba, esas divisas no se saben qué son. El dinero tampoco se puede consultar fácilmente. Hay que organizar un poquito la UI.
> 11. Y en el modo competitivo, pues se debería armar el mapa completo desde el principio, dependiendo la cantidad de jugadores que se elijan para escoger una base para cada jugador, entre 2 y 6 jugadores. Para 6 jugadores, pues debería tener solamente 20 puntos de despliegue para poder escoger. Para dos jugadores hasta 50 puntos de despliegue. Entonces, dos y tres más o menos lo mismo. 4 y 5 heroes, 40 puntos, perdón.
>
> organiza y documenta el plan primero para ajustar todo.
> incluyendo la carga de la plantilla de excel de cartas a la base de datos para evitar alucinaciones del algoritmo y la actualización del mismo.

### L2 — Análisis (2026-12-05)

- La app es un único `index.html` de 4514 líneas con la lógica, el DOM y los datos hardcodeados juntos; `dungeon_master_hub.html` es un prototipo anterior **fuera de alcance** (no se toca).
- El pipeline de datos existente (`tools/sync-enemigos.py` → reescribe `index.html`) es la causa estructural de S12: la app sirve datos horneados en el binario y, cuando falta un dato, **inventa** (defaults de stats y enemigos completos). El patrón correcto ya existe y está en producción para tiles (`tiles_metadata.json` + `fetchTilesMetadata`), así que S12 se resuelve replicando ese patrón para cartas.
- S1 no es un problema de assets: verifiqué que los `.webp` exteriores existen y son imágenes válidas (ej. `imagenes/Tiles/Pasillo ext x2.webp`). El problema es la **resolución por path**: un `tileImg` viejo (o el fallback interior de `index.html:3122`) queda grabado en la celda y gana siempre sobre el catálogo (`index.html:2369`).
- S6 tiene el dato ya disponible (`copies` viene del Excel) pero sin efecto: la app genera un token único por grupo.
- S7: la "defensa" que da el Armero en Ruinas (+1) no existe como estadística en ninguna parte de la app → el efecto se pierde. Por eso hace falta un stat de defensa real en el héroe (parte de T6).
- S11: "Puntos Despliegue" ya existe en el Excel (columna `Puntos Despliegue` → `cost`) y los héroes ya tienen costo 10-12; la app simplemente no lo usa.
- El presupuesto de despliegue del punto 11 quedó fijado en 50 / 50 / 40 / 40 / 20 para 2 / 3 / 4 / 5 / 6 jugadores, según la corrección textual del usuario ("4 y 5 heroes, 40 puntos").

### L3 — Supuestos (a confirmar si alguno no aplica)

- **A1** — "Base de datos" = el catálogo local de la app (`cards_metadata.json` + `localStorage`), no una base de datos server-side: el proyecto es una PWA local-first sin backend (ver `agents.md`). Montar un backend es otro producto.
- **A2** — El Excel de cartas (`listado de cartas2.xlsx`) vive **fuera** del repo por `.gitignore` (línea 21: *"es el origen de los datos y vive en OneDrive. Los valores ya están reflejados en index.html"*). Eso es exactamente lo que S12 elimina: la app pasa a leer un **catálogo JSON generado desde el Excel** (`cards_metadata.json`, versionado) en runtime. El Excel sigue siendo la fuente de verdad del DM; `tools/sync-cartas.py` lo resuelve por ruta (argumento → variable de entorno → raíz del repo → ruta legacy de OneDrive) y genera el JSON.
- **A2b** — **Mobiliario ≠ Mercado.** Mobiliario es lo que se *encuentra* en la sala (botín: el Armero en Ruinas da **+5 Def**). Mercado es lo que se *compra* con oro y sale de las **cartas de equipo** del mazo. Si además un hallazgo de mobiliario es una carta de equipo, puede terminar en el inventario y equiparse (integración con S5).
- **A2c** — La rotación del mercado es por campaña (semilla fija) y se renueva con un costo en oro; no rota sola en cada loseta.
- **A4** — "La quinta sala" = el último slot del plan de expedición, que corresponde a la sala del trono (16x16), y es la que lleva al jefe de misión.
- **A5** — "Jefe" del punto 9 = las 4 cartas con categoría `Jefe` en el Excel (Cthulhu, Drácula, Nixar, Serpedraco). Si el DM prefiere otro criterio de jefe (p. ej. incluir `Principal`), se ajusta el catálogo.

### L4 — Correcciones de rumbo (2026-12-05, sesión de planificación)

- **Repositorio bloqueado por Defender CFA.** El repo original vive en `D:\OneDrive\Documentos personales\...`, que es la carpeta conocida *Documents* de Windows: con *Controlled Folder Access* activo (`EnableControlledFolderAccess=1`, `IsTamperProtection=True`) **ningún** proceso escritor puede modificarla (bloqueados `opencode.exe`, `powershell.exe`, `cmd.exe`, `node.exe`, `tar`, `robocopy`, `xcopy`). El error visible es `FileNotFoundException 0x80070002` (artefacto de CFA, **no** "access denied"), y los `write`/`edit` dejan el archivo de 0 bytes antes de fallar. Descartados como causa: atributo `ReadOnly`, ACLs, longitud de ruta (139 chars) y reparse points.
- **Decisión del DM:** el repo de trabajo canónico pasa a `D:\desarrollo\kikin-battles` (clon del remoto GitHub, con `origin` re-apuntado a `https://github.com/tisals/Companion-d-crawler.git`). GitHub sigue siendo la fuente canónica: el push desde la ruta nueva publica el mismo sitio de Pages. El clon de Documents queda como fuente de sólo lectura.
- **Rama base corregida:** `feature/v1-2-equilibrio-mercado-mazmorra` sale de `feat/misiones-eventos-e-incidencias`, que es la rama viva (`origin/HEAD` → esa rama) y la que publica GitHub Pages. `main` y `feat/mapa-zoom-paneo` quedan intactas.
- **Causa raíz de S12 confirmada en el repo:** `.gitignore` línea 21 excluye `listado de cartas2.xlsx` con el comentario *"los valores ya están reflejados en index.html (DEFAULT_CUSTOM_ENTITIES)"*. El diseño actual hornea el Excel dentro del binario; por eso la app no conoce el mazo de cartas y termina inventando datos (`index.html:1965`, `1968-1976`). Además `tools/sync-enemigos.py:112` filtra `Tipo == "Enemigo"`, así que cualquier fila de Equipo/Habilidad/Mascota del Excel se descarta en silencio (por eso "Lobo Alfa" está hardcodeado en el HTML).
- **Corrección del DM sobre el mercado:** *"si propon mobiliario, el mercado sale de las cartas de equipo"*. El mercado rota sobre las **cartas de equipo** del mazo (no una lista inventada) y el mobiliario queda como hallazgo en sala (ver A2b). S5 reescrito en consecuencia.

### L5 — Implementación de la v1.2 (2026-12-05)

**Hallazgo que cambió el diseño del mercado:** el volcado real del Excel (`tools/_dump_excel.txt`)
mostró que la hoja `Cartas` tiene **42 filas**: 14 Enemigo, **11 Equipo**, **8 Habilidad** y **9 Héroe**.
El sync anterior filtraba `Tipo == "Enemigo"`, así que las 28 filas de equipo/habilidad/héroe se
descartaban en silencio. La app nunca vio su propio mazo: por eso "Lobo Alfa" estaba
hardcodeado en el HTML.

| Tipo | Filas | Nombres |
|------|-------|---------|
| Equipo | 11 | Espada, Dagas Gemelas, Arco Corto, **Escudo de Madera (+2 Def)**, Varita Mágica, Capa Espectral, Lanza Cohetes, Cañón Láser, Rifle Francotirador, Núcleo de Energía, Runas enanas |
| Habilidad | 8 | Correr, Esquiva Táctica, Descansar (Curación), Buscar Objeto, Destello de Luz, Berserker, Conocimiento de Batalla, Levitar / Teletransporte |
| Héroe | 9 | Robotex, Astro, Huggy y Kissy, Lobo, mono Araña, dino wompi, bicis, nucis, gemelos |

- Los héroes del Excel traen **"Soporta hasta N Habilidades y M Equipos"** y **Puntos Despliegue**
  (≈12 para todos los héroes): la app los usa para los slots de equipo y para el presupuesto del
  competitivo. Cruce de nombres: `HEROE_EXCEL_ALIAS` (p. ej. `Huggy Guardián` ↔ `Huggy y Kissy`).
- **Discrepancia detectada (no resuelta a ciegas):** la vida de los héroes en el Excel
  (Astro 18, bicis 30, nucis 19) **no coincide** con la de la app (75 / 65 / 65). Los héroes
  oficiales son inmutables por regla (`agents.md`), así que la app conserva sus valores y el
  Excel queda como referencia. Queda para que el DM lo unifique en el Excel.
- **"Runas enenas"** viene sin ningún dato: el sync la marca `completo: false` y la app la deja
  **fuera del mercado** (es la regla anti-alucinación funcionando, no un bug).
- La hoja `Tiles` del Excel dice que la caja tiene **8 pasillos + 6 giros + 8 cruces + 6 salas por
  ambientación**, pero el catálogo de la app tiene 4 + 3 + 4 + 5 (y el arte sólo existe para esas
  16): faltan 12 losetas por ambientación en el catálogo. No se inventaron: queda reportado.
- `meta.mobiliarioOrigen = "respaldo (sin hoja en el Excel)"`: la hoja `Mobiliario` todavía no
  existe, así que el set de 5 ítems vive en `tools/sync-cartas.py` (con el Armero en Ruinas ya en
  **+5 Def** por decisión del DM). Si el DM crea la hoja, el sync la toma y el respaldo se ignora.

**Precio del mercado (supuesto A6, ya resuelto):** el precio en oro sale de la **columna
"Costo Oro"** de la hoja `Cartas` del Excel (la aggregate con una escala de precios propuesta, que
el DM ajusta a vontade). Como el Excel maestro vive en OneDrive y **no se puede escribir ahí**
(Defender CFA bloquea a los procesos del agente), el precio tiene tres niveles y el tool **los
imprime en su resumen** para que nunca haya sorpresas:

1. Columna **"Costo Oro"** del Excel (fuente de verdad).
2. `tools/precios-mercado.csv` — tabla editable (abrila con Excel) que el DM ajusta sin depender
   de que el agente le toque el Excel maestro.
3. Fórmula de respaldo documentada: `oro = max(5, round(PD × 25))` (Escudo de Madera con PD 0 → 10).

**Hoja `Mobiliario` (A2):** también agregada al Excel del repo con los 5 ítems y sus efectos
numéricos (Armero en Ruinas con **+5 Def**). Cuando el DM la mantenga en su Excel maestro, el
sync la toma y `meta.mobiliarioOrigen` pasa de "respaldo" a la hoja real.

**Trampa corregida (L8):** la resolución del Excel en el sync priorizaba la copia del repo por
encima del Excel maestro de OneDrive: el DM editaba su Excel, corría el sync y **nada cambiaba,
sin aviso**. Ahora el sync elige el archivo más reciente entre los candidatos, **imprime siempre
la ruta usada** y avisa si tomó la copia del repo.

**Verificaciones ejecutadas:**
- `node tools/test-algoritmo.mjs` → **29 de 29 tests OK** (26 originales + 3 de regresión `11b`/`10b`/`4f`; dos corridas idénticas).
- `python tools/verificar-assets.py` → 54 imágenes verificadas, **0 problemas**.
- `python tools/sync-cartas.py` → 14 enemigos, 11 equipo, 8 habilidades, 9 héroes, 5 mobiliario,
  5 misiones, 17 eventos; diferencial contra el Excel: **0 discrepancias**; diferencial contra
  los enemigos horneados en `index.html`: **0 discrepancias**.
- `node --check` sobre los 2 scripts inline de `index.html` y sobre `js/algoritmo.js` y
  `js/catalogo.js`: OK.
- Dos bugs reales encontrados y corregidos por los workers: (1) `js/catalogo.js` validaba con
  `nombre` cuando la entidad usa `name` (dejaba **14/14 enemigos** fuera del sorteo);
  (2) `stringStats(vida, atqMin, atqMax, …)` con variables inexistentes (ReferenceError por enemigo).

### L6 — Verificación en navegador (2026-12-05, app servida en `http://127.0.0.1:8765`)

**Consola del navegador: 0 errores** (sólo el aviso propio de Tailwind y el registro del Service Worker).

| Comprobación | Resultado observado |
|---|---|
| Catálogo en runtime | `catalogoFuente = "listado de cartas2.xlsx"`, 14 enemigos, **0 avisos** |
| Plan de expedición | `sala, pasillo, sala, pasillo, sala, pasillo, sala, pasillo, sala(trono)` |
| Jefes de misión | 4 cartas `Jefe` (Cthulhu, Drácula, Nixar, Serpedraco) |
| Mercado | 3 equipo + 3 habilidades (dentro del rango 3-5), con precio en oro y efecto de la carta |
| Compra + equipo | Oro 200 → 150 (Lanza Cohetes, 50 oro) → inventario → equipado: `+35 Ataque` |
| Puntos de despliegue | 26 / 50 pts con 2 héroes + 1 equipo (12 + 12 + 2) |
| Cuadrilla | Espectro con **2 copias** (`Copia 1 de 2`, `Copia 2 de 2`), botones `-1 / -15 / -21 / -10` |
| Vida de carta | `63 / 63 HP · carta 38` (el escalado por jugadores queda explícito) |
| Reparto por slot | Salas → `Principal` (Elementales x2, Neofitos x3, Cria Dragón x3, **sin repetir carta**); pasillos → `Secundario` (Medusa x3, Camuflador x3, Espectro x2, Impostor x4); **ningún jefe en pasillo** |
| Copias | Medusa 3, Impostor 4, Espectro 2, Elementales 2, Neofitos 3, Cria Dragón 3 → coinciden con `Cantidad` del Excel |
| HUD | `👥 Jugadores 2` · `🪙 Oro 70` · `⚡ AP 3` · `🔥 Peligro 1 Baja` — **todo con etiqueta**, oro visible en 380px |
| Menú inferior | 6 pestañas en flujo: el contenido **no** queda tapado (380×800) |
| "Runas enenas" | **Fuera** del mercado, con aviso visible en el catálogo |

**Cuatro bugs encontrados y corregidos durante la verificación en navegador** (ninguno estaba
cubierto por los tests, porque los fixtures usaban la forma `nombre` del JSON crudo):
1. `construirRotacionMercado` filtraba por `nombre` → el mercado salía **vacío** con las
   entidades reales (`name`).
2. El mercado vacío **quedaba persistido** en `localStorage` y el boot no lo regeneraba
   (`if (!appState.mercado)`): ahora se regenera si está vacío y no se persiste una rotación vacía.
3. `categoriaDe` leía `categoria` en vez de `category` → los filtros de categoría no filtraban nada
   y caían **Principales en los pasillos**.
4. `selectEnemigoParaSlot` comparaba `e.nombre` contra el jefe de misión → la **sala del trono
   quedaba sin jefe**.

Los cuatro tienen ahora test de regresión con la forma real del catálogo (`name` / `category`):
`11b`, `10b`, `4f`.

### L7 — Cierre (2026-12-05) y pendientes para el DM
**Estado:** los 13 specs están implementados y verificados (tests + navegador). La feature queda
en la rama `feature/v1-2-equilibrio-mercado-mazmorra` con 3 work-unit commits. **No se hizo push**:
publicar es decisión del DM.

**Decisiones que quedan del lado del DM (no bloquean nada):**
1. **Vida de los héroes**: el Excel dice Astro 18 / bicis 30 / nucis 19 y la app usa 75 / 65 / 65.
   La app conserva los valores oficiales (inmutables por regla); si el Excel es la fuente correcta,
   hay que unificarlo **en el Excel** y correr `tools/sync-cartas.py` (la app no pisa los stats de
   los héroes).
2. **Hoja `Mobiliario`**: agregada al Excel del repo con los 5 ítems y sus efectos numéricos
   (Armero en Ruinas con **+5 Def**). El sync la toma y `meta.mobiliarioOrigen` pasa a la hoja real.
   **Pendiente del DM:** copiá esa hoja a tu Excel maestro (o creala con esos valores) para que
   sea tu fuente de verdad.
3. **Precios del mercado**: columna **"Costo Oro"** agregada a la hoja `Cartas` del Excel del repo
   (19 precios propuestos) + capa editable `tools/precios-mercado.csv`. El sync informa de dónde
   salió cada precio. **Pendiente del DM:** ajustá los números a tu balance y copiá la columna a
   tu Excel maestro.
4. **Losetas faltantes**: la caja física tiene 28 losetas por ambientación (8 pasillos + 6 giros +
   8 cruces + 6 salas) y el catálogo tiene 16 + 5. Faltan 12 losetas por ambientación y no hay arte
   para ellas: hay que exportarlas o actualizar el catálogo.
5. **Repo**: el clon de `D:\OneDrive\Documentos personales\...` quedó congelado por Defender CFA
   (sólo lectura). El repo canónico ahora es `D:\desarrollo\kikin-battles`. Si querés liberar la
   carpeta original, hay que sacar la exclusión de Defender (admin) — es decisión del DM.
6. **Doble partida**: `localStorage` es por origen, así que la partida guardada en el celu
   (`github.io`) no se ve afectada por estos cambios; la de `127.0.0.1` es de pruebas.
7. **Despliegue**: `sw.js` quedó en `CACHE_NAME = 'kikin-battles-v26'` con `cards_metadata.json` y
   los dos módulos nuevos en el `SHELL`. Al publicar, el celu baja la versión nueva (el SW revalida
   el código contra el servidor).

### L8 — El Excel como fuente completa (2026-12-05, cierre del pipeline)

- **El Excel del repo quedó completo**: columna **"Costo Oro"** (columna U, después de "Ponderado";
  la columna T con `=LEN()` quedó intacta) con los 19 precios propuestos, y hoja **"Mobiliario"**
  con los 5 ítems. `cards_metadata.json` regenerado: los precios salen del Excel y
  `meta.mobiliarioOrigen` = "hoja 'Mobiliario' del Excel".
- **El Excel NO se editó con openpyxl**: su re-serializado borra el valor cacheado de las **208
  fórmulas** de `Cartas` y `Tiles`, y el sync abortaría con "fórmulas sin cache" (que es justamente
  la protección anti-alucinación). Se editó **a nivel OOXML** (ZIP + XML), con validación cruzada
  de openpyxl y de **Excel real por COM**: abre sin diálogo de reparación, conserva las 208
  fórmulas con su caché, y S2/H2/T2 siguen calculando.
- **Precedencia del precio en oro** (el sync la informa en su resumen):
  `columna "Costo Oro" del Excel` → `tools/precios-mercado.csv` → `max(5, round(PD × 25))`.
  El CSV existe porque el Excel maestro no se puede escribir desde el agente (CFA) y el DM
  necesita una vía editable sin fricción: se abre con Excel y se edita como tabla.
- **Trampa de la copia vieja, corregida**: la resolución del Excel priorizaba la copia del repo
  por encima del Excel maestro de OneDrive → el DM editaba su Excel, corría el sync y **nada
  cambiaba, sin aviso**. Ahora:
  - se elige el **más reciente** entre los candidatos (CLI → `KIKIN_EXCEL` → OneDrive → repo),
  - se imprime **siempre** `Excel: <ruta>` al arrancar,
  - y se avisa en los dos sentidos: "usamos la copia del repo porque es más reciente" y
    "tu Excel de OneDrive quedó viejo".
  - Una ruta **explícita** (argumento o `KIKIN_EXCEL`) es **inamovible**: si la apuntás a mano,
  - el sync usa ese archivo y no lo reemplaza por la copia del repo, e imprime **siempre** el
  - comprobante `AVISO: se respeta el Excel indicado a mano` (también cuando la ruta indicada es
  - justamente la copia del repo: ahí no se le pide al DM que la sobreescriba ni que la borre,
  - porque la pidió a mano).
- **Pendiente de una sola acción manual (CFA)**: el Excel maestro de OneDrive no puede escribirse
  desde acá. Hay que copiar a mano la columna "Costo Oro" y la hoja "Mobiliario" desde
  `D:\desarrollo\kikin-battles\listado de cartas2.xlsx` al Excel de OneDrive (abriéndolo con Excel
  y "Guardar como" sobre el maestro).

### L9 — Cierre final (2026-12-05)

- **Catálogo final verificado en la app** (0 errores de consola):
  `meta.fuente = "listado de cartas2.xlsx"`, `meta.hojas = ["Cartas", "otras", "Mobiliario"]`,
  `meta.mobiliarioOrigen = "hoja 'Mobiliario' del Excel"`, y los **19 precios** tomados de la
  columna "Costo Oro" (Escudo de Madera 15, Lanza Cohetes 60, Cañón Láser 70, Espada 25,
  Runas enanas 20, Correr 20, Berserker 40, Conocimiento de Batalla 45…).
- **Tests permanentes del pipeline**: `tools/test-sync-cartas.py` (R1-R7) cubre lo que el Excel
  puede romper en silencio:
  - R1 la ruta explícita (argumento / `KIKIN_EXCEL`) es **inamovible**;
  - R2 una ruta explícita inexistente **aborta** (no syncia otro archivo en silencio);
  - R3 la ruta usada **se imprime siempre** (`Excel: <ruta>`);
  - R4 la copia del repo **se avisa**, nunca se usa en silencio;
  - R5/R6 precedencia de precios `Excel > CSV > fórmula` y match de nombres normalizado
    (sin tildes ni mayúsculas), ignorando comentarios, vacías y valores no numéricos;
  - R7 el catálogo es **estable**: dos corridas dan el mismo JSON salvo `meta.generado`.
- **Agujero cerrado por el worker**: el comprobante "se respeta el Excel indicado a mano" sólo
  se imprimía cuando la ruta explícita era *otra* cosa; con la ruta explícita apuntando a la copia
  del repo, el tool le pedía al DM "borrá la copia del repo" — es decir, borrar el archivo que
  acababa de señalar a mano. Ahora el comprobante se imprime **siempre** que la ruta es explícita y
  el aviso de OneDrive es factual.
- **Excel verificado celda por celda**: 5 hojas, **208 fórmulas** (Cartas 196 + Tiles 12) que
  conservan **fórmula y caché**, columna T con sus 41 `=LEN(B)` intactas, columna U con los 19
  precios, hoja `Mobiliario` con los 5 ítems. Se editó **a nivel OOXML**, no con openpyxl
  (openpyxl borra el caché y el sync abortaría). Excel lo abre **sin diálogo de reparación**.
- **Commits de la feature** (rama `feature/v1-2-equilibrio-mercado-mazmorra`, sin push):
  `cd957fd` datos · `26d6a50` app · `88c7fe1` docs · `36b2092` cierre de docs ·
  `ffe2736` precios + mobiliario desde el Excel · + test del pipeline.

### L10 — Publicación (2026-12-05) y cómo se publica en este repo

**Estado: la v1.2 está publicada y verificada en el sitio real.**

- `main` estaba en `a8f1618` (la build del 2026-11-17) → fast-forward a `5e38fc5` (v1.1 + v1.2) →
  push a `main` → `0c77e92` (`.nojekyll`). La rama `feature/v1-2-equilibrio-mercado-mazmorra` y
  `feat/misiones-eventos-e-incidencias` también quedaron publicadas en `5e38fc5`.
- **Verificado en `https://tisals.github.io/Companion-d-crawler/`**: `sw.js` con
  `kikin-battles-v26` y `cards_metadata.json` en el `SHELL`; `cards_metadata.json` → 200 con
  `meta.fuente = "listado de cartas2.xlsx"`; `index.html` con las 6 marcas de la v1.2 (pestaña
  Mercado, `APP_VERSION = '1.2.0'`, `kikin_battles_hub_v9`, "Sorteo automático de eventos",
  "Mercado de Campaña", "Incidencias de la Partida"); `js/algoritmo.js` y `js/catalogo.js` → 200.
  La app real corre con **0 errores de consola**, SW activo, plan `sala pasillo … sala*`, 4 jefes,
  `Runas enanas` avisada y la partida migrada de `kikin_battles_hub_v8` a `_v9` (conviven ambas
  claves en `localStorage`: la v8 se leyó como fuente legada).
- **La v1.1 nunca estuvo publicada**: entre el build del 2026-11-17 (`a8f1618`) y la publicación
  de hoy **no hubo ninguna otra build de Pages** — el historial pasa directo de `a8f1618` a
  `5e38fc5` (v1.2). Lo que el DM probaba en el celu era la build de noviembre.

**LA REGLA DE PUBLICACIÓN DE ESTE REPO (importante):**
1. **GitHub Pages construye desde `main`** (`gh api .../pages` → `build_type: legacy`,
   `source.branch: main`; las corridas del workflow lo confirman con `head_branch: main`).
   *Pushear una rama de feature no publica nada.*
2. La rama por defecto del repo **también es `main`** (`git ls-remote --symref origin HEAD` →
   `refs/heads/main`). El `refs/remotes/origin/HEAD` **local** puede apuntar a otra cosa: es un
   ref stale del clon y hay que ignorarlo.
3. El flujo correcto: `git push origin <rama-de-feature>` → `git checkout main` →
   `git merge --ff-only <rama-de-feature>` → `git push origin main`.
4. **Verificar la publicación en tres capas**, siempre con cache-busting (`?t=<timestamp>`):
   (a) `raw.githubusercontent.com/<repo>/<rama>/<archivo>` → el contenido está en el repo;
   (b) `https://<sitio>/<archivo>?t=…` → la build de Pages ya se reconstruyó (tarda ~2 min);
   (c) abrir el sitio real y mirar la consola → corre de verdad. Un push "ok" **no** implica
   sitio actualizado, y `raw` también sirve copias stale si no se busta la caché.
5. Se agregó **`.nojekyll`** (vacío): Pages usa el camino legacy de Jekyll, que puede transformar
   archivos (`.md`, los que empiezan con `_`) y hacer que lo servido difiera del repo. Con
   `.nojekyll` los archivos se sirven byte a byte. En esta build los bytes coincidieron
   exactamente con los blobs commiteados (comparado con `git hash-object`), pero fue coincidencia.

### L11 — Corrección del modo competitivo (2026-12-05)

El DM pidió verificar tres reglas del competitivo. **Dos de tres fallaban** (medido sobre la app
en ejecución, no sobre el código):

| Regla | Antes | Ahora |
|-------|-------|-------|
| Sin apariciones de monstruos | ❌ **9 celdas con monstruos** (Neofitos, Elementales, Cria Dragón, Medusa, Espectro, Impostor, Camuflador, Huggy-Kissy, Pictal) | ✅ **0 celdas con monstruos** |
| Tablero 100% revelado | ✅ 36/36 | ✅ 36/36 |
| Cuadrillas por jugador según puntos de despliegue | ❌ presupuesto **global** (24 pts usados contra 20) | ✅ **una cuadrilla por jugador**, cada una con su presupuesto |

**Qué se cambió**
1. `generateRandomTileTokens` respeta el modo: en **competitivo no se generan enemigos** (se
   juegan los jugadores entre sí). El modo se consulta una sola vez, por token.
2. **Cuadrillas por jugador** (`appState.escuadrones`): `{ <jugador>: [índices de héroe] }`.
   - `puntosDeCuadrilla(jugador)` = costo de sus héroes + el PD del equipamiento que llevan.
   - `puedeAnadirHeroeEnCuadrilla(jugador, héroe)` bloquea si se pasa el presupuesto; quitar
     siempre se puede; un héroe no puede estar en dos cuadrillas.
   - El presupuesto por jugador es el mismo que la regla: **2-3 jugadores → 50 pts · 4-5 → 40 ·
     6 → 20**.
   - `sincronizarPartyDesdeEscuadrones()` deja la columna de héroes como la suma de las
     cuadrillas, así el resto de la app no cambia.
3. **Selector competitivo** (`🛒 Mercado → Cuadrillas por jugador → ✏️ Ajustar cuadrillas`): una
   pestaña por jugador con su consumo, los puntos que le quedan y la lista de héroes (marca
   `✓` los de esa cuadrilla y `· Pn` los de otro jugador).
4. `adjustPlayers` en competitivo **agrega o quita jugadores** (y su cuadrilla) en vez de heroes.
5. `setGameMode('competitive')` arma las cuadrillas desde el grupo actual y avisa si alguna
   cuadrilla pasa el presupuesto.

**Verificado en ejecución (app en el navegador):**
- Competitivo con 6 jugadores: 36/36 celdas reveladas, **0 monstruos**, 6 bases
  (`P1@0,0` … `P4@5,5`), 5 salas, `P1: Robotex(12) = 12/20` · `P2: Astro(12) = 12/20` ·
  `P3..P6 vacías = 0/20`.
- Enforcement: 6 jugadores (20 pts) → con 12 pts usados, **no** entra un segundo héroe;
  2 jugadores (50 pts) → entran 4 héroes (48 pts); 4 jugadores (40 pts) → con 36 pts, el cuarto
  **no** entra; el equipamiento también consume (12 + 2 del Lanza Cohetes = 14).
- Panel: `P1: Robotex (12 pts) · Gemelos Tácticos (12 pts) = 24/40` · `P2: Astro Guerrero (12) =
  12/40` · `P3/P4: sin héroes = 0/40`.
- **Etiqueta de la columna de héroes**: en competitivo la etiqueta `Pn` ahora sale del **jugador
  dueño** del héroe (según `appState.escuadrones`), no de su posición en la lista, y muestra su
  costo en puntos. Antes, con 3 jugadores, todos los héroes salían como `P1`,`P2`,`P3`,`P4` por
  orden de lista aunque P1 tuviera dos héroes. Verificado: Robotex `P1 · 12 pts`, Gemelos `P1 ·
  12 pts`, Astro `P2 · 12 pts`, Bicis `P3 · 12 pts`.

### L12 — La vida es por miniatura (2026-12-05)

El DM aclaró de dónde sale la vida: la columna `Vida (C/U)` del Excel es **por miniatura** y
`Cantidad` es cuántas miniaturas trae la carta. Astro trae `18 × 3 = 54`; los 75 que mostraba la
app eran un valor hardcodeado viejo, no el del Excel.

| Héroe | Antes (app) | Ahora (Excel) |
|-------|-------------|---------------|
| Robotex | 70 | 70 (1 miniatura) |
| Astro Guerrero | 75 | **18 c/u × 3 = 54** |
| Bicis Explorador | 65 | 30 c/u × 2 = 60 |
| Gemelos Tácticos | 80 | 31 c/u × 2 = 62 |
| Nucis Místico | 65 | 19 c/u × 3 = 57 |
| Huggy Guardián | 80 | 31 c/u × 2 = 62 |

Los enemigos ya spawneaban una copia por miniatura con la vida de la carta; ahora el texto de su
ficha también lo dice (`Neofitos: Vida 24 c/u × 3 = 72`, `Elementales: 42 c/u × 2 = 84`).

**Evidencia:** tests 18, 18b, 18c, 18d, 18e en `tools/test-algoritmo.mjs` → **34/34 OK**;
`node --check` de los 2 scripts inline OK; en la app: Astro `Vida 18 c/u × 3 = 54 | Atq 17-22 ·
3 miniaturas`, Neofitos `Vida 24 c/u × 3 = 72`, 0 errores de consola.

**Pendiente de decisión del DM (no se tocó):** el Excel también tiene `Daño min`/`Daño max` y
`Defensa` distintos de los que muestra la app (ej. Astro: Excel `6-14`/`Def 2` vs app `17-22`/
`Def 1`; Gemelos: Excel `9-11`/`Def 3` vs app `18-24`/`Def 2`). Se dejaron los valores actuales
porque el DM sólo pidió la vida; cambiarlos altera el balance y necesita su confirmación.

### L13 — Ataque y defensa también desde el Excel (2026-12-06)

El DM confirmó que el Excel también maneja ataque y defensa, y pidió que la app no los engañe.
Se extendió S14: `statsDeHeroe` lee `dmgMin`, `dmgMax` y `defensa` del catálogo, y
`describirAtaque` arma el rango.

| Héroe | Antes (app) | Ahora (Excel) |
|-------|-------------|---------------|
| Robotex | 16-21 / Def 1 | 11-21 / Def 1 |
| Astro Guerrero | 17-22 / Def 1 | **6-14 / Def 2** |
| Bicis Explorador | 15-20 / Def 1 | 12-14 / Def 1 |
| Gemelos Tácticos | 18-24 / Def 2 | 9-11 / Def 3 |
| Nucis Místico | 15-20 / Def 1 | 8-10 / Def 0 |
| Huggy Guardián | 18-24 / Def 2 | 8-15 / Def 0 |

**Evidencia:** tests 18f y 18g → **36/36 OK**; `node --check` de los 2 scripts inline OK; en la
app las 6 fichas muestran el valor del Excel (Astro `Vida 18 c/u × 3 = 54 | Atq 6-14 | Def 2`),
0 errores de consola. Commit `004f894` publica la vida; este cierre va en el commit siguiente.

### L14 — Mercado con checkout (2026-12-06)

El DM reportó tres problemas del mercado: faltaba el checkout, la carta comprada no desaparecía
y no se sabía si se había comprado ni se podía revertir.

**Causa raíz del bug de la carta que no desaparecía:** `comprarItem` llamaba `generarMercado()`
sin avanzar `appState.mercadoVez`. Como la semilla del mercado es
`(seed + '|mercado|' + mercadoVez)`, se regeneraba **la misma rotación**: el ítem comprado
seguía en la oferta y podía comprarse otra vez.

**Qué cambió**
- `comprarItem` abre el **checkout** (`mostrarCheckoutMercado`): carta, descripción, bonuses,
  precio, oro actual, oro restante y Cancelar / Confirmar. Sin oro suficiente, avisa y el
  Confirmar queda deshabilitado.
- `confirmarCompra` cobra, suma al inventario, saca **sólo esa carta** de la rotación vigente
  (`KB.quitarDeRotacion`) y deja en pie el resto de la oferta.
- `construirRotacionMercado` acepta `excluidos`; `generarMercado` pasa los nombres del
  inventario, así que una carta comprada **no vuelve** ni renovando el mercado.
- Feedback: el mercado muestra "✓ Compraste X por N de oro" y la bitácora registra
  "Compra confirmada" con el oro que queda.
- **Reversión**: botón ↩️ en cada ítem del inventario → modal con el detalle → al confirmar
  vuelve el oro, el ítem sale del inventario (desequipado si estaba equipado) y vuelve al mercado.
  La bitácora registra "Compra revertida".

**Evidencia:** tests 19, 19b, 19c, 19d → **40/40 OK**. En la app: comprar la Lanza Cohetes
(60 de oro) deja 40 de oro, la saca de la oferta y la deja en el inventario; revertir devuelve
100 de oro y la devuelve a la oferta. Dos renovaciones seguidas no la ofrecen de nuevo.
0 errores de consola.
