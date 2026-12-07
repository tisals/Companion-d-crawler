# Kikin Battles - Companion Táctico & Dungeon Master Hub

## Arquitectura del Proyecto

- **Paradigma**: Local-First & Mobile-First Single-Page Application (PWA).
- **Core Entry Point**: `index.html` en la raíz.
- **PWA Assets**: `manifest.json` y `sw.js` (Service Worker offline-first).
- **Almacenamiento**: `localStorage` reactivo (`kikin_battles_hub_v4`) + Exportación / Importación en JSON.
- **Assets Locales**:
  - Cartas de Héroes y Enemigos: `./imagenes/Cartas/*.png`
  - Tiles y losetas: `./imagenes/Tiles/*.png`

## Convenciones de Juego de Mesa

1. **Escala de Grilla**:
   - Casilla estándar: representa una loseta de 8x8 (pasillo, giro L, cruce T).
   - Sala Plegable: representa una pieza de 16x16 (ocupa 2x2 casillas en la grilla física y lógica).
   - Sin espacios en blanco (`gap: 0`): los tiles se conectan visualmente ocupando el 100% de la celda.
2. **Rotación de Tiles**:
   - Cada tile y sala puede rotarse en incrementos de 90° (`0°`, `90°`, `180°`, `270°`) para alinear puertas y entradas con el resto de la mazmorra.
3. **Tokens Superpuestos (1 a 4 por Tile)**:
   - 👾 **Enemigo** (amenaza presente en la sala).
   - ⚠️ **Trampa** (resorte oculto o mecanismo activo).
   - 💰 **Tesoro** (cofre o botín disponible).
   - 💎 **Mobiliario / Gema** (altar, biblioteca, mesa de pociones).
4. **Reglas de Entidades**:
   - **Héroes oficiales**: Inmutables y fijos (Robotex, Astro, Bicis, Gemelos, Nucis, Huggy). No se pueden borrar ni editar sus stats base.
   - **Enemigos y Mascotas**: Totalmente editables y parametrizables por campaña.
5. **Protocolo de Apertura de Sala**:
   - Integrado directamente en la vista de Mesa.
   - Flujo por tiempos: Revelar -> Sala en tensión -> Decisión de acción (Buscar / Trampa D6 / Avanzar sin buscar).

## Arquitectura v1.2 (datos en runtime, sin alucinaciones)

- **Fuente de verdad de las cartas:** el Excel `listado de cartas2.xlsx` (hojas `Cartas` y `otras`).
  Los datos ya **no** se hornean dentro de `index.html`: el Excel se compila a un catálogo de datos.
- **Pipeline:**
  `listado de cartas2.xlsx` -> `python tools/sync-cartas.py` -> `cards_metadata.json` -> la app lo carga en runtime.
- **Archivos nuevos:**

  | Archivo | Qué hace |
  |---------|----------|
  | `js/algoritmo.js` | Núcleo puro (sin DOM): RNG sembrado, plan de expedición, selección de enemigos, cuadrillas, daño derivado de la carta, botín, mercado, presupuesto de despliegue, escala de peligro. |
  | `js/catalogo.js` | Normaliza y valida `cards_metadata.json`; marca como `incompleto` las cartas sin datos de combate. |
  | `cards_metadata.json` | Catálogo de cartas generado desde el Excel (versionado en git). |
  | `tools/sync-cartas.py` | Excel -> `cards_metadata.json`. |
  | `tools/verificar-assets.py` | Verifica que toda imagen referenciada exista en disco (case-sensitive). |
  | `tools/test-algoritmo.mjs` | Tests del núcleo puro: `node tools/test-algoritmo.mjs`. |
  | `odd/tasks/` | Documentos de trabajo: specs, tareas y bitácora de cada feature. |

- **Regla anti-alucinación:** si a una carta le falta un campo de combate, la app la muestra con
  "falta dato" y **no** la sortea. No hay valores por defecto inventados (ni stats, ni enemigos).
- **Almacenamiento:** `localStorage` `kikin_battles_hub_v9` (migración desde v8) + Exportación / Importación en JSON.

## Reglas de la v1.3 (jugabilidad)

1. **Estructura de la mazmorra:** el plan de expedición es `sala, pasillo, pasillo, sala, ...`:
   **4 salas** (la última es la **sala del trono**, que siempre trae al jefe de la misión elegido)
   con 2 pasillos entre ellas = 10 losetas. Cuatro salas es lo que entra **siempre** en la mesa
   6x6: con 5, el 2x2 del trono se quedaba sin sitio. Si el plan se agota se extiende con
   pasillos (nunca con una racha de pasillos sin sala).
2. **Cuadrillas:** una carta con `Cantidad = N` genera N fichas con vida propia; se derrotan de a una.
3. **Daño:** los botones de la mesa son **valores fijos** (`-1`, `-5`, `-10`, `-20`) + input libre.
   El rango real de la carta (`Daño min` / `Daño max`) se muestra en la ficha del enemigo, como
   "daño por miniatura": nunca en los botones.
4. **Vida:** la de la carta manda (`Vida (C/U)` del Excel, por miniatura). El escalado por jugadores
   (+25 por jugador extra) es **opt-in**: se enciende en Ajustes y, cuando está activo, la ficha
   del enemigo muestra el `+25` explícito.
5. **Mercado:** rota sobre las cartas de equipo y habilidad del mazo (3 a 5 por categoría), con precio en oro.
6. **Puntos de despliegue (competitivo):** 2-3 jugadores -> 50 pts | 4-5 -> 40 pts | 6 -> 20 pts.
7. **Eventos:** siempre manuales (el mazo de eventos físico manda).
8. **Objetivo siempre visible:** el cartel de la mesa dice cuál es el objetivo (sala del trono + jefe),
   el próximo paso del plan y el progreso. Si la sala del trono no entra por falta de espacio, el
   cartel lo dice: la app no promete una sala que no puede colocar.
9. **Rotaciones y losetas:** la app elige la rotación que **conecta** con el camino y deja más
   puertas hacia la niebla, y la loseta que menos fragmenta la mesa. Si no hay 2x2 libre para las
   salas que faltan, avisa en vez de comerse el espacio.
10. **Trampas:** requisito de daño y penalización en la escala de la mesa (`5 / 10 / 15 / 20` y
    `5 / 10 / 15` de daño).

