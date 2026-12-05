# Protocolo de prueba física + app (v1.1)

Objetivo: jugar una partida real con el tablero físico usando la app como herramienta
del DM, y que cada hallazgo quede **registrado con contexto** para convertirlo en
tareas concretas de la v1.1.

---

## 1. Antes de empezar la sesión

| Paso | Por qué |
|------|---------|
| Instalá la app en el celu desde <https://tisals.github.io/Companion-d-crawler/> | Es la versión que vamos a probar |
| Abrí **Ajustes & PWA → Eventos automáticos → APAGADOS** | Los eventos salen del mazo físico: si la app sortea los suyos, se contradicen |
| **Exportá el JSON** (Ajustes & PWA → 📥 Exportar JSON) y guardalo | Respaldo: si algo sale mal, la partida no se pierde |
| Anotá en un papel la fecha y la ambientación | Para identificar la sesión después |

La app ya trae las **5 misiones** (pestaña Bitácora) y el **mazo de 17 eventos**
(21 cartas: uno por enemigo + el genérico + los dos de Terror).

---

## 2. Qué verificar en cada momento de la partida

| Momento | Qué mirar | Qué anotar si falla |
|---------|-----------|--------------------|
| **Armado** | La ambientación (Caverna / Exterior) y que las salas 16x16 ocupen 2x2 | "¿Qué sala quedó mal pesada?" |
| **Entrada** | Que la puerta de la entrada apunte al lado correcto (el arte: línea roja = muro, punteada = salida) | Celda + lado esperado vs real |
| **Cada loseta revelada** | Las puertas del app vs el arte de la loseta | "¿La puerta N está donde no?" + celda |
| **Sala 16x16** | Los 8 segmentos (N1/N2/S1/S2/E1/E2/O1/O2) contra el arte | Segmento exacto (ej: "falta E2") |
| **Rotación de la sala** | Que al rotar la sala las puertas giren bien | Ángulo + puerta que quedó mal |
| **Enemigo que aparece** | La carta física contra la ficha del app: vida, atq (daño min-max), modificador de ataque, energía, movimiento, categoría, cantidad de copias | Enemigo + campo que difiere |
| **Combate** | El flujo de la ventana de combate: ¿alcanzás a todo rápido? ¿falta algún dato para tirar los dados? | Qué faltó y en qué momento |
| **Trampa / Tesoro / Mobiliario** | Las tablas de la app contra las cartas físicas | Tipo + valor |
| **Evento del mazo** | Sacá la carta del mazo físico y apretá **🎴** en esa misma carta de la app (o **🎴 Evento** en la Mesa para que sortee). ¿La regla se entiende? ¿Falta el enemigo a activar? | "El evento X no dice a quién activar" |
| **Misión / objetivo** | Marcá en **Bitácora → Misiones** la misión que está en curso y la que ya se hizo. ¿Sirve para llevar el objetivo? | "No sé cuál marcar" |
| **Fin de partida** | Si la Bitácora sirve como registro de lo que pasó | "¿Falta registrar X?" |
| **Entre partidas** | Exportar el JSON y pasarlo a las incidencias | — |

---

## 3. Cómo se anota

Corto y con ubicación. La app guarda el contexto sola (celda, tile, enemigo), así que
alcanza con:

> **Qué** pasó · **dónde** (celda 3,4 / sala / enemigo) · **qué esperabas** vs **qué pasó**

Ejemplos:
- "La puerta E de la Sala del Trono no aparece en el app, en la carta está abierta al este" → celda 2,3
- "La ficha de Drácula dice 32-44 en el app, la carta dice 26-32" → enemigo Drácula
- "Al rotar la sala al este, las puertas no giran"

---

## 4. Botón 🐞 Reportar

En la app:

- **En el modal de una celda** y **en la ficha de un enemigo**: botón **🐞 Reportar**.
  Se abre una caja de texto y se guarda la incidencia con el contexto automático
  (celda + tile, o enemigo + stats que muestra el app en ese momento).
- Todas las incidencias quedan listadas en **Ajustes & PWA → 🐞 Incidencias**.
- **Exportar incidencias** genera un archivo `.md` con la lista completa: se manda tal
  cual y de ahí salen las tareas de la v1.1.

Durante la partida: reportá y seguí jugando. No hace falta parar.

---

## 5. Qué NO mirar en esta sesión (para no distraerse)

Esto ya está decidido o es trabajo grande; anotalo si te aparece, pero no le des vueltas:

- **Categorías de las cartas**: Drácula y Nixar ya dicen "Jefe" en el app (en las cartas
  viejas decía "Principal"). Si re-imprimís cartas, fijate que coincidan.
- **Espectro**: el app dice Mueve 3 (Excel) y la carta dice 2. Anotá cuál usás.
- **Los dos eventos de Terror**: la app muestra la regla pero **no la aplica sola**
  (no hay posición de los héroes en el tablero): aplicála en la mesa y anotá si haría
  falta que la app la ejecute.
- **Misiones**: la app las muestra y las podés marcar, pero no las crea ni las valida
  contra el tablero. Si el objetivo necesita más (ej.: "encontrar el carro" → dónde
  va el carro), anotalo.

---

## 6. Después de la partida

1. En la app: **Ajustes & PWA → 🐞 Incidencias → Exportar** (`.md`).
2. **Exportá el JSON** de la partida y guardalo junto al `.md`.
3. Con esos dos archivos alcanza para armar la lista de la v1.1 sin volver a la mesa.

---

## 7. Protocolo de prueba v1.2 (equilibrio, mercado y pipeline)

Objetivo: verificar los cambios de la v1.2 contra la app y contra el tablero físico.

### 7.1 Antes de la sesión

| Paso | Por qué |
|------|---------|
| `python tools/sync-cartas.py` | El Excel es la fuente de verdad: sin esto la app usa el catálogo viejo. |
| `python tools/verificar-assets.py` | Confirma que ninguna imagen referenciada falte en disco. |
| `node tools/test-algoritmo.mjs` | Tests del núcleo puro: tienen que pasar antes de jugar. |
| Exportar el JSON | Respaldo de la partida en curso. |

### 7.2 Qué verificar en la partida (marcá ✓ o ✗)

| # | Qué mirar | OK cuando |
|---|-----------|-----------|
| 1 | Ambientación **Exterior** y una loseta nueva | aparece el arte exterior, nunca el del interior |
| 2 | Daño a un monstruo | el botón **-1** y el input "Aplicar" permiten marcar 12 exactos |
| 3 | Ficha del enemigo | la vida muestra `carta N` cuando hay escalado por jugadores |
| 4 | Última fila de la app | el menú inferior **no** tapa las estadísticas |
| 5 | Pestaña **Mercado** | 3 a 5 de equipo y 3 a 5 de habilidades con precio en oro; comprar y equipar cambia la defensa del héroe |
| 6 | Enemigo con `Cantidad = 2` (Elementales) | aparecen 2 fichas; al matar una, la otra sigue viva |
| 7 | Registrar mobiliario dos veces | no sale el mismo ítem dos veces; el Armero en Ruinas suma **+5 Defensa** |
| 8 | Explorar 5 salas | entre sala y sala hay siempre un pasillo |
| 9 | La quinta sala | trae al jefe de la misión elegido; no se repite la misma carta `Principal` |
| 10 | Revelar una loseta | **no** aparece ningún evento solo; el HUD muestra Oro, AP y Peligro con etiqueta |
| 11 | Modo Competitivo con 6 jugadores | mapa completo desde el inicio, 6 bases y 20 puntos de despliegue por jugador |

### 7.3 Si algo falla

1. Anotalo con el formato de la sección 3 (qué · dónde · qué esperabas vs qué pasó).
2. Si el dato viene del Excel, corregilo en el Excel y volvé a correr `tools/sync-cartas.py`.
   **No** edites `cards_metadata.json` a mano: se regenera.
3. Si es un problema de lógica, corré `node tools/test-algoritmo.mjs` y anexá la salida.
