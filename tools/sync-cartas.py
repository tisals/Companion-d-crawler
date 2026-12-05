# -*- coding: utf-8 -*-
"""
Genera `cards_metadata.json` (datos, NO codigo) desde el Excel de cartas.

Fuente de verdad: "listado de cartas2.xlsx" (hojas "Cartas" y "otras").
Este tool reemplaza a `tools/sync-enemigos.py`, que horneaba los datos DENTRO
de index.html y filtraba `Tipo == "Enemigo"` (tirando abajo las filas de
Equipo / Habilidad / Heroe).

Uso:
    python tools/sync-cartas.py [ruta_al_excel.xlsx]

Resolucion del Excel (en este orden):
    1) argumento de la linea de comandos
    2) variable de entorno KIKIN_EXCEL
    3) raiz del repo  (BASE/listado de cartas2.xlsx)
    4) ruta legacy de OneDrive (EXCEL_LEGACY)

Reglas de oro:
  - Ningun valor inventado: si a una celda le falta el dato, va `null`.
  - Si una celda con formula llega con el valor cacheado VACIO, se ABORTA
    (nunca se escribe 0 en el catalogo): hay que abrir el Excel, dejar que
    recalcule y guardar (Ctrl+S) antes de sincronizar.
  - El Excel se copia a una carpeta temporal antes de leerlo (puede estar
    abierto en Excel, que bloquea el archivo); la copia se borra al terminar.
"""
import argparse
import json
import os
import re
import shutil
import sys
import tempfile
import unicodedata
from datetime import datetime, timezone

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except AttributeError:  # pragma: no cover - Python < 3.7
    pass


# --------------------------------------------------------------------------
# Rutas
# --------------------------------------------------------------------------
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALIDA = os.path.join(BASE, "cards_metadata.json")
EXCEL_NOMBRE = "listado de cartas2.xlsx"
EXCEL_LEGACY = (
    r"D:\OneDrive\Documentos personales\Documentos personales\entrenimiento Personal"
    r"\juegos de Mesa\3 propios\Kikin battles\listado de cartas2.xlsx"
)
RUTA_CARTAS = os.path.join(BASE, "imagenes", "Cartas")
PREFIJO_CARTAS = "./imagenes/Cartas/"


# --------------------------------------------------------------------------
# Precio en oro del mercado (decision del DM, 2026-12-05)
# --------------------------------------------------------------------------
# El Excel todavia NO tiene la columna "Costo Oro". Mientras no exista, el
# precio de una carta de equipo/habilidad se calcula con esta formula:
#     oro = max(ORO_MINIMO, round(PD * ORO_POR_PUNTO))   si PD > 0
#     oro = ORO_POR_DEFECTO_SIN_PD                         si no hay PD
# Si algun dia el Excel trae la columna "Costo Oro", la columna MANDA y esta
# formula deja de usarse (queda documentada como fallback).
ORO_POR_PUNTO = 25            # oro por punto de despliegue
ORO_MINIMO = 5                # piso del precio de una carta con PD
ORO_POR_DEFECTO_SIN_PD = 10   # precio de una carta sin PD (fila incompleta)


# --------------------------------------------------------------------------
# Alias de arte: nombre de la carta en el Excel -> nombre del arte
# --------------------------------------------------------------------------
ALIAS_IMAGEN = {
    "Cria Dragón": "Dragón",
    "Serpedraco": "Serpendraco",
    "Cíclope": "Ciclope",
    "Huggy-Kissy": "Huggy-Kissy",
}

# Nombres de enemigos en los eventos -> nombres en el catalogo.
# El Excel ya usa los nombres del catalogo, asi que el diccionario es una red
# de seguridad (mismo proposito que el ALIAS de tools/sync-enemigos.py).
ALIAS_EVENTOS = {
    "Dragón": "Cria Dragón",
    "Serpendraco": "Serpedraco",
    "Ciclope": "Cíclope",
    "Huggy Kissy": "Huggy-Kissy",
}

# Slots de heroe: "Soporta hasta 4 Habilidades y 2 Equipos."
RE_SLOTS = re.compile(r"Soporta hasta (\d+) Habilidades y (\d+) Equipos")


# --------------------------------------------------------------------------
# Mobiliario de respaldo (el Excel todavia NO tiene la hoja "Mobiliario")
# --------------------------------------------------------------------------
# Decision del DM del 2026-12-05: el Armero en Ruinas otorga +5 Defensa
# (antes era +1 y ese stat no existia en la app).
MOBILIARIO_RESPALDO = [
    {
        "nombre": "Biblioteca Antigua",
        "descripcion": "Leen un pergamino de táctica (+1 AP).",
        "efecto": "Leen un pergamino de táctica (+1 AP).",
        "oro": 10,
        "ap": 1,
        "peligro": None,
        "bonoDef": None,
        "bonoAtq": None,
        "bonoVida": None,
        "bonoMov": None,
        "completo": True,
    },
    {
        "nombre": "Mesa Alquímica",
        "descripcion": "Pociones listas: +20 HP y frasco útil.",
        "efecto": "Pociones listas: +20 HP y frasco útil.",
        "oro": 25,
        "ap": None,
        "peligro": None,
        "bonoDef": None,
        "bonoAtq": None,
        "bonoVida": None,
        "bonoMov": None,
        "completo": True,
    },
    {
        "nombre": "Sarcófago de Piedra",
        "descripcion": "Reliquia funeraria con 40 de oro.",
        "efecto": "Reliquia funeraria con 40 de oro.",
        "oro": 40,
        "ap": None,
        "peligro": None,
        "bonoDef": None,
        "bonoAtq": None,
        "bonoVida": None,
        "bonoMov": None,
        "completo": True,
    },
    {
        "nombre": "Altar Oscuro",
        "descripcion": "Símbolos oscuros aumentan la tensión (+1 Peligro, +30 Oro).",
        "efecto": "Símbolos oscuros aumentan la tensión (+1 Peligro, +30 Oro).",
        "oro": 30,
        "ap": None,
        "peligro": 1,
        "bonoDef": None,
        "bonoAtq": None,
        "bonoVida": None,
        "bonoMov": None,
        "completo": True,
    },
    {
        "nombre": "Armero en Ruinas",
        "descripcion": "Escudo abollado pero funcional (+5 Defensa táctica).",
        "efecto": "Escudo abollado pero funcional (+5 Defensa táctica).",
        "oro": 15,
        "ap": None,
        "peligro": None,
        "bonoDef": 5,
        "bonoAtq": None,
        "bonoVida": None,
        "bonoMov": None,
        "completo": True,
    },
]

# Encabezados aceptados si algún día existe la hoja "Mobiliario" del Excel.
COLS_MOBILIARIO = {
    "nombre": ("Nombre",),
    "descripcion": ("Descripción", "Descripcion"),
    "efecto": ("Efecto", "Efecto / Acción Especial"),
    "oro": ("Oro", "Costo Oro"),
    "ap": ("AP",),
    "peligro": ("Peligro",),
    "bonoDef": ("Bono Def", "BonoDef", "Defensa"),
    "bonoAtq": ("Bono Atq", "BonoAtq", "Ataque"),
    "bonoVida": ("Bono Vida", "BonoVida", "Vida"),
    "bonoMov": ("Bono Mov", "BonoMov", "Movimiento"),
}


# --------------------------------------------------------------------------
# Utilidades de valores: nada inventado, nada en cero por defecto
# --------------------------------------------------------------------------
def valor(v):
    """Devuelve el valor de la celda. None si la celda esta vacia."""
    if v is None:
        return None
    if isinstance(v, str):
        s = v.strip()
        return s if s else None
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, (int, float)):
        return v
    return str(v)


def entero(v):
    """Entero redondeado. None si la celda esta vacia (nunca 0 inventado)."""
    v = valor(v)
    if v is None:
        return None
    if isinstance(v, int):
        return v
    try:
        return int(round(float(v)))
    except (TypeError, ValueError):
        return None


def decimal(v, digitos=2):
    """Numero decimal redondeado. None si la celda esta vacia."""
    v = valor(v)
    if v is None:
        return None
    try:
        return round(float(v), digitos)
    except (TypeError, ValueError):
        return None


def normalizar(texto):
    """minusculas + sin acentos + solo alfanumericos."""
    if texto is None:
        return ""
    s = unicodedata.normalize("NFKD", str(texto).lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return "".join(c for c in s if c.isascii() and c.isalnum())


# --------------------------------------------------------------------------
# Lectura del Excel
# --------------------------------------------------------------------------
def resolver_excel(arg_cli):
    """
    Resolucion del Excel: argumento CLI > KIKIN_EXCEL > raiz del repo > legacy.

    Un caminho pedido explicitamente es AUTORITATIVO: si no existe, se aborta
    (no se cae al siguiente de la lista, que syncaria otro archivo en
    silencio y el DM creeria que sincronizo el que pidio).
    """
    explicitas = []
    if arg_cli:
        explicitas.append(("argumento de la linea de comandos", os.path.abspath(arg_cli)))
    env = os.environ.get("KIKIN_EXCEL")
    if env:
        explicitas.append(("variable de entorno KIKIN_EXCEL", os.path.abspath(env)))

    for origen, ruta in explicitas:
        if not os.path.isfile(ruta):
            sys.exit(
                "ERROR: no se encuentra el Excel indicado por %s:\n  %s" % (origen, ruta)
            )

    candidatas = list(explicitas)
    candidatas.append(("raiz del repo", os.path.join(BASE, EXCEL_NOMBRE)))
    candidatas.append(("ruta legacy de OneDrive", EXCEL_LEGACY))

    for origen, ruta in candidatas:
        if os.path.isfile(ruta):
            return origen, ruta
    detalle = "\n".join("  - %s: %s" % (o, r) for o, r in candidatas)
    sys.exit(
        "ERROR: no se encuentra el Excel de cartas.\n"
        "Se busco, en este orden:\n%s\n"
        "Pasalo por argumento (python tools/sync-cartas.py <ruta>) "
        "o con KIKIN_EXCEL=<ruta>." % detalle
    )


def copiar_excel(origen):
    """Copia el Excel a una carpeta temporal (puede estar abierto en Excel)."""
    tmpdir = tempfile.mkdtemp(prefix="kikin_sync_cartas_")
    destino = os.path.join(tmpdir, os.path.basename(origen))
    shutil.copyfile(origen, destino)
    return tmpdir, destino


def verificar_cache_formulas(wb_valores, wb_formulas, hojas):
    """
    Aborta si una celda con formula llega con el valor cacheado vacio.
    Escribir 0 ahi seria inventar un dato: se prefiere fallar.
    """
    problemas = []
    for nombre in hojas:
        if nombre not in wb_valores.sheetnames:
            continue
        wsv = wb_valores[nombre]
        wsf = wb_formulas[nombre]
        for fila in wsf.iter_rows():
            for celda in fila:
                if isinstance(celda.value, str) and celda.value.startswith("="):
                    if wsv[celda.coordinate].value is None:
                        problemas.append((nombre, celda.coordinate, celda.value))
    if problemas:
        detalle = "\n".join(
            "  - %s!%s  formula %s" % (h, c, f) for h, c, f in problemas[:20]
        )
        sys.exit(
            "ERROR: %d celda(s) con formula llegaron SIN valor calculado.\n%s\n"
            "       Abri el Excel, deja que recalcule y guardalo (Ctrl+S) "
            "antes de sincronizar." % (len(problemas), detalle)
        )


class Hoja(object):
    """Acceso por nombre de encabezado a una hoja del Excel."""

    def __init__(self, ws):
        self.ws = ws
        filas = list(ws.iter_rows(values_only=True))
        self.head = []
        self.filas = []
        if filas:
            self.head = [str(h).strip() if h is not None else "" for h in filas[0]]
            self.filas = filas[1:]

    def indice(self, nombre):
        try:
            return self.head.index(nombre)
        except ValueError:
            return -1

    def tiene(self, nombre):
        return self.indice(nombre) >= 0

    def celda(self, fila, nombre):
        i = self.indice(nombre)
        if i < 0:
            return None
        return fila[i] if i < len(fila) else None

    def primera_de(self, fila, nombres):
        for n in nombres:
            i = self.indice(n)
            if i >= 0:
                return fila[i] if i < len(fila) else None
        return None


# --------------------------------------------------------------------------
# Arte de las cartas
# --------------------------------------------------------------------------
# (prefijo en el archivo, prefijo ya normalizado, familia)
# OJO: el prefijo normalizado tiene UN caracter menos que el del archivo
# (la normalizacion se come el guion). Hay que usar el largo normalizado
# para recortar la clave, o las claves de familia salen corridas.
PREFIJOS_FAMILIA = (("ene-", "ene", "enemigo"), ("hero-", "hero", "heroe"))


def construir_indice_imagenes(ruta):
    """
    indice = {clave_normalizada_sin_prefijo_ene: (filename_exacto, familia)}

    - Los arte de enemigo (ene-*.webp) pierden el prefijo "ene":
      "ene-Cthulhu.webp" -> clave "cthulhu".
    - Los de heroe (Hero-*.webp) conservan el prefijo en la clave global
      ("herorobotex") para NO colisionar con los enemigos: "Huggy-Kissy"
      existe como ene- (clave "huggykissy") y como Hero- (clave "hero...").
      Ademas cada familia tiene su propio indice, que es el que se consulta
      primero (asi un heroe nunca se queda con el arte de un enemigo).
    """
    indice = {}
    por_familia = {}
    if not os.path.isdir(ruta):
        return indice, por_familia
    for nombre in sorted(os.listdir(ruta)):
        if not nombre.lower().endswith(".webp"):
            continue
        stem = nombre[: -len(".webp")]
        bajo = stem.lower()
        clave = normalizar(stem)
        familia, clave_familia = "otro", clave
        for prefijo, prefijo_norm, fam in PREFIJOS_FAMILIA:
            if bajo.startswith(prefijo):
                familia = fam
                clave_familia = clave[len(prefijo_norm):]
                break
        # clave global: normalizada y sin el prefijo "ene"
        clave_global = clave[len("ene"):] if clave.startswith("ene") else clave
        indice.setdefault(clave_global, (nombre, familia))
        por_familia.setdefault(familia, {}).setdefault(clave_familia, nombre)
    return indice, por_familia


def candidatos_nombre(nombre):
    """Claves normalizadas que se prueban, en orden de prioridad."""
    claves = []
    alias = ALIAS_IMAGEN.get(nombre)
    if alias:
        claves.append(normalizar(alias))
    claves.append(normalizar(nombre))
    # Variante sin la conjuncion " y " ("Huggy y Kissy" -> "HuggyKissy").
    sin_conjuncion = normalizar(re.sub(r"\s+y\s+", "", nombre))
    if sin_conjuncion and sin_conjuncion not in claves:
        claves.append(sin_conjuncion)
    return claves


def resolver_imagen(nombre, familia, indice, por_familia):
    """
    Devuelve el nombre de archivo EXACTO del arte, o "" si no hay match.

    Orden de busqueda:
      1) coincidencia directa en el indice de la familia (enemigo/heroe).
      2) coincidencia directa en el indice global (clave sin prefijo "ene"),
         aceptando solo archivos de la MISMA familia (si no, un heroe se
         quedaria con el arte de un enemigo con el mismo nombre).
      3) contencion: una clave dentro de la otra (empieza por la mas corta).
      4) sin match: imagen "" + WARN por stderr.
    """
    claves = candidatos_nombre(nombre)
    fam = por_familia.get(familia, {})

    # 1) directa por familia
    for c in claves:
        if c and c in fam:
            return fam[c]
    # 2) directa global (misma familia)
    for c in claves:
        if not c:
            continue
        hit = indice.get(c)
        if hit and hit[1] == familia:
            return hit[0]
    # 3) contencion: primero dentro de la familia, despues en el global
    for c in claves:
        if not c:
            continue
        for k in sorted(fam.keys(), key=len):
            if k and (c in k or k in c):
                return fam[k]
    for c in claves:
        if not c:
            continue
        for k in sorted(indice.keys(), key=len):
            if not k or not (c in k or k in c):
                continue
            if indice[k][1] != familia:
                continue
            return indice[k][0]
    return ""


# --------------------------------------------------------------------------
# Construccion del catalogo
# --------------------------------------------------------------------------
def filas_por_tipo(hoja):
    """Agrupa las filas de la hoja "Cartas" por su columna Tipo."""
    grupos = {"Enemigo": [], "Equipo": [], "Habilidad": [], "Héroe": []}
    for fila in hoja.filas:
        tipo = valor(hoja.celda(fila, "Tipo"))
        if tipo in grupos:
            grupos[tipo].append(fila)
    return grupos


def construir_enemigo(hoja, fila, indice, por_familia, avisos):
    nombre = valor(hoja.celda(fila, "Nombre"))
    vida = entero(hoja.celda(fila, "Vida (C/U)"))
    ataque = entero(hoja.celda(fila, "Ataque"))
    dmg_min = entero(hoja.celda(fila, "Daño min"))
    dmg_max = entero(hoja.celda(fila, "Daño max"))
    defensa = entero(hoja.celda(fila, "Defensa"))
    pd = entero(hoja.celda(fila, "Puntos Despliegue"))

    imagen = resolver_imagen(nombre, "enemigo", indice, por_familia)
    if not imagen:
        avisos.append(
            "enemigo sin arte: %r (se probaron: %s)"
            % (nombre, ", ".join(candidatos_nombre(nombre)))
        )

    completo = all(v is not None for v in (vida, dmg_min, dmg_max, defensa))

    return {
        "nombre": nombre,
        "tipo": valor(hoja.celda(fila, "Tipo")),
        "categoria": valor(hoja.celda(fila, "Categoría")),
        "cantidad": entero(hoja.celda(fila, "Cantidad")),
        "vida": vida,
        "ataque": ataque,
        "dmgMin": dmg_min,
        "dmgMax": dmg_max,
        "defensa": defensa,
        "califDefensa": entero(hoja.celda(fila, "Calif Defensa")),
        "energia": entero(hoja.celda(fila, "Energía")),
        "mueve": entero(hoja.celda(fila, "Mueve")),
        "costeEnergia": entero(hoja.celda(fila, "Costo Energía")),
        "tipoAtaque": valor(hoja.celda(fila, "Tipo ataque")),
        "modAtaque": valor(hoja.celda(fila, "Modificador Ataque")),
        "modDefensa": valor(hoja.celda(fila, "Modificador Defensa")),
        "efecto": valor(hoja.celda(fila, "Efecto / Acción Especial")),
        "puntosDespliegue": pd,
        "ponderado": decimal(hoja.celda(fila, "Ponderado")),
        "imagen": (PREFIJO_CARTAS + imagen) if imagen else "",
        "completo": completo,
    }


def construir_equipo_o_habilidad(hoja, fila, tipo, avisos):
    """
    Equipo y Habilidad comparten la misma forma.

    OJO con "Vida (C/U)": en estas filas NO es vida, son Puntos de Energia
    (ej: "Nucleo de Energia" -> 10 PE). Se mapea a `bonoEnergia` y NUNCA a la
    vida de un heroe: la vida de heroe sale de la fila del heroe.
    """
    nombre = valor(hoja.celda(fila, "Nombre"))
    pd = entero(hoja.celda(fila, "Puntos Despliegue"))
    ataque = entero(hoja.celda(fila, "Ataque"))
    defensa = entero(hoja.celda(fila, "Defensa"))
    efecto = valor(hoja.celda(fila, "Efecto / Acción Especial"))
    bonus_energia = entero(hoja.celda(fila, "Vida (C/U)"))

    # Precio de mercado: la columna "Costo Oro" del Excel manda; si no existe
    # (hoy no existe) se aplica la formula documentada arriba.
    if hoja.tiene("Costo Oro"):
        oro_columna = entero(hoja.celda(fila, "Costo Oro"))
    else:
        oro_columna = None
    if oro_columna is not None:
        oro = oro_columna
    elif pd is not None and pd > 0:
        oro = max(ORO_MINIMO, int(round(pd * ORO_POR_PUNTO)))
    else:
        oro = ORO_POR_DEFECTO_SIN_PD

    completo = any(v is not None for v in (pd, ataque, defensa, efecto))
    if not completo:
        avisos.append(
            "%s incompleto: %r no tiene PD, Ataque, Defensa ni Efecto" % (tipo, nombre)
        )

    return {
        "nombre": nombre,
        "categoria": valor(hoja.celda(fila, "Categoría")),
        "cantidad": entero(hoja.celda(fila, "Cantidad")),
        "descripcion": efecto,
        "efecto": efecto,
        "ataque": ataque,
        "dmgMin": entero(hoja.celda(fila, "Daño min")),
        "dmgMax": entero(hoja.celda(fila, "Daño max")),
        "defensa": defensa,
        "bonoDef": defensa,
        "bonoAtq": ataque,
        "bonoEnergia": bonus_energia,
        "puntosDespliegue": pd,
        "ponderado": decimal(hoja.celda(fila, "Ponderado")),
        "oro": oro,
        # Equipo y Habilidades no tienen arte propio.
        "imagen": "",
        "completo": completo,
    }


def construir_heroe(hoja, fila, indice, por_familia, avisos):
    nombre = valor(hoja.celda(fila, "Nombre"))
    efecto = valor(hoja.celda(fila, "Efecto / Acción Especial"))

    slots_h, slots_e = 1, 1
    m = RE_SLOTS.search(efecto or "")
    if m:
        slots_h = int(m.group(1))
        slots_e = int(m.group(2))

    imagen = resolver_imagen(nombre, "heroe", indice, por_familia)
    if not imagen:
        avisos.append(
            "heroe sin arte: %r (se probaron: %s)"
            % (nombre, ", ".join(candidatos_nombre(nombre)))
        )

    return {
        "nombre": nombre,
        "categoria": valor(hoja.celda(fila, "Categoría")),
        "cantidad": entero(hoja.celda(fila, "Cantidad")),
        "vida": entero(hoja.celda(fila, "Vida (C/U)")),
        "ataque": entero(hoja.celda(fila, "Ataque")),
        "dmgMin": entero(hoja.celda(fila, "Daño min")),
        "dmgMax": entero(hoja.celda(fila, "Daño max")),
        "defensa": entero(hoja.celda(fila, "Defensa")),
        "califDefensa": entero(hoja.celda(fila, "Calif Defensa")),
        "energia": entero(hoja.celda(fila, "Energía")),
        "mueve": entero(hoja.celda(fila, "Mueve")),
        "costeEnergia": entero(hoja.celda(fila, "Costo Energía")),
        "puntosDespliegue": entero(hoja.celda(fila, "Puntos Despliegue")),
        "ponderado": decimal(hoja.celda(fila, "Ponderado")),
        "efecto": efecto,
        "slotsHabilidades": slots_h,
        "slotsEquipos": slots_e,
        "imagen": (PREFIJO_CARTAS + imagen) if imagen else "",
    }


def leer_mobiliario_del_excel(hoja):
    """Lee la hoja "Mobiliario" si existe. Devuelve la lista de items."""
    items = []
    for fila in hoja.filas:
        nombre = valor(hoja.primera_de(fila, COLS_MOBILIARIO["nombre"]))
        if not nombre:
            continue
        descripcion = valor(hoja.primera_de(fila, COLS_MOBILIARIO["descripcion"]))
        efecto = valor(hoja.primera_de(fila, COLS_MOBILIARIO["efecto"])) or descripcion
        numeros = {}
        for campo in ("oro", "ap", "peligro", "bonoDef", "bonoAtq", "bonoVida", "bonoMov"):
            numeros[campo] = entero(hoja.primera_de(fila, COLS_MOBILIARIO[campo]))
        completo = bool(descripcion) or any(v is not None for v in numeros.values())
        item = {"nombre": nombre, "descripcion": descripcion, "efecto": efecto}
        item.update(numeros)
        item["completo"] = completo
        items.append(item)
    return items


def parsear_otras(hoja):
    """Misiones y eventos de la hoja "otras" (misma logica que sync-enemigos)."""
    filas = []
    for fila in hoja.filas:
        if not fila or fila[0] is None:
            continue
        tipo = str(fila[0]).strip()
        if tipo not in ("mision", "Evento"):
            continue
        try:
            numero = int(fila[1])
        except (TypeError, ValueError):
            continue
        filas.append({
            "tipo": tipo,
            "num": numero,
            "copias": int(fila[2]) if fila[2] is not None else 1,
            "texto": str(fila[3]).strip() if len(fila) > 3 and fila[3] is not None else "",
        })
    return filas


def parsear_evento(texto):
    """Enemigo y efecto del evento. Logica copiada de tools/sync-enemigos.py."""
    enemigo = None
    efecto = None
    if "roba otra carta de evento" in texto:
        efecto = "roba"
    elif "retroceder 2 casillas" in texto:
        efecto = "retroceder"
    elif "no puedes moverte" in texto:
        efecto = "agotamiento"
    elif "Todos los enemigos se activan" in texto:
        efecto = "activar-todos"
    # Enemigo al que se refiere el evento ("Activa a X si esta en el tablero")
    if texto.startswith("Activa a "):
        resto = texto[len("Activa a "):]
        for sep in (" si ", ":"):
            if sep in resto:
                resto = resto.split(sep, 1)[0]
                break
        enemigo = ALIAS_EVENTOS.get(resto.strip(), resto.strip())
    return enemigo, efecto


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(
        description="Genera cards_metadata.json desde el Excel de cartas.",
        epilog="El Excel se resuelve por: argumento CLI > KIKIN_EXCEL > raiz "
               "del repo > ruta legacy de OneDrive.",
    )
    ap.add_argument(
        "excel",
        nargs="?",
        default=None,
        help="ruta al Excel (opcional: por defecto se resuelve sola)",
    )
    args = ap.parse_args()

    try:
        import openpyxl
    except ImportError:
        sys.exit("Falta openpyxl. Instalalo con:  pip install openpyxl")

    origen_excel, ruta_excel = resolver_excel(args.excel)

    tmpdir, copia = copiar_excel(ruta_excel)
    try:
        wb_valores = openpyxl.load_workbook(copia, data_only=True)
        wb_formulas = openpyxl.load_workbook(copia, data_only=False)

        if "Cartas" not in wb_valores.sheetnames:
            sys.exit("ERROR: el Excel no tiene la hoja 'Cartas'.")

        hojas_leidas = ["Cartas"]
        verificar_cache_formulas(
            wb_valores, wb_formulas, ["Cartas", "otras", "Mobiliario"]
        )

        hoja_cartas = Hoja(wb_valores["Cartas"])
        grupos = filas_por_tipo(hoja_cartas)

        indice, por_familia = construir_indice_imagenes(RUTA_CARTAS)
        avisos = []

        enemigos = [
            construir_enemigo(hoja_cartas, f, indice, por_familia, avisos)
            for f in grupos["Enemigo"]
        ]
        equipo = [
            construir_equipo_o_habilidad(hoja_cartas, f, "Equipo", avisos)
            for f in grupos["Equipo"]
        ]
        habilidades = [
            construir_equipo_o_habilidad(hoja_cartas, f, "Habilidad", avisos)
            for f in grupos["Habilidad"]
        ]
        heroes = [
            construir_heroe(hoja_cartas, f, indice, por_familia, avisos)
            for f in grupos["Héroe"]
        ]

        # --- misiones y eventos (hoja "otras") ---
        misiones = []
        eventos = []
        if "otras" in wb_valores.sheetnames:
            hojas_leidas.append("otras")
            for fila in parsear_otras(Hoja(wb_valores["otras"])):
                if fila["tipo"] == "mision":
                    misiones.append({"num": fila["num"], "texto": fila["texto"]})
                else:
                    enemigo, efecto = parsear_evento(fila["texto"])
                    eventos.append({
                        "num": fila["num"],
                        "copias": fila["copias"],
                        "texto": fila["texto"],
                        "enemigo": enemigo,
                        "efecto": efecto,
                    })
            misiones.sort(key=lambda m: m["num"])
            eventos.sort(key=lambda e: e["num"])

        # --- mobiliario (hoja "Mobiliario" si existe; si no, respaldo) ---
        if "Mobiliario" in wb_valores.sheetnames:
            hojas_leidas.append("Mobiliario")
            mobiliario = leer_mobiliario_del_excel(Hoja(wb_valores["Mobiliario"]))
            origen_mobiliario = "hoja 'Mobiliario' del Excel"
        else:
            mobiliario = [dict(item) for item in MOBILIARIO_RESPALDO]
            origen_mobiliario = "respaldo (sin hoja en el Excel)"

        catalogo = {
            "meta": {
                "fuente": os.path.basename(ruta_excel),
                "generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "version": "1.0",
                "hojas": hojas_leidas,
                "mobiliarioOrigen": origen_mobiliario,
                "resumen": {
                    "enemigos": len(enemigos),
                    "equipo": len(equipo),
                    "habilidades": len(habilidades),
                    "heroes": len(heroes),
                    "misiones": len(misiones),
                    "eventos": len(eventos),
                },
            },
            "enemigos": enemigos,
            "equipo": equipo,
            "habilidades": habilidades,
            "heroes": heroes,
            "mobiliario": mobiliario,
            "misiones": misiones,
            "eventos": eventos,
        }
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)

    with open(SALIDA, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(catalogo, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    # --- resumen ---
    print("cards_metadata.json generado.")
    print("  Excel   : %s  (origen: %s)" % (ruta_excel, origen_excel))
    print("  Salida  : %s" % SALIDA)
    print("")
    print("Conteos por array:")
    for clave in ("enemigos", "equipo", "habilidades", "heroes",
                  "mobiliario", "misiones", "eventos"):
        print("  %-13s %3d" % (clave, len(catalogo[clave])))

    incompletas = []
    for clave in ("enemigos", "equipo", "habilidades", "mobiliario"):
        for item in catalogo[clave]:
            if item.get("completo") is False:
                incompletas.append((clave, item["nombre"]))
    print("")
    print("Filas marcadas incompletas (completo=false): %d" % len(incompletas))
    for clave, nombre in incompletas:
        print("  - %s: %s" % (clave, nombre))

    sin_combate = []
    for e in enemigos:
        if not e["completo"]:
            sin_combate.append(("enemigo", e["nombre"]))
    for clave in ("equipo", "habilidades"):
        for item in catalogo[clave]:
            if not item["completo"]:
                sin_combate.append((clave.lower(), item["nombre"]))
    print("")
    print("Filas sin datos de combate: %d" % len(sin_combate))
    for tipo, nombre in sin_combate:
        print("  - %s: %s" % (tipo, nombre))

    con_imagen = [e for e in enemigos if e["imagen"]]
    hero_con_imagen = [h for h in heroes if h["imagen"]]
    sin_imagen_heroe = [h["nombre"] for h in heroes if not h["imagen"]]
    print("")
    print("Imagenes:")
    print("  enemigos con arte : %d/%d" % (len(con_imagen), len(enemigos)))
    print("  heroes con arte   : %d/%d" % (len(hero_con_imagen), len(heroes)))
    print("  sin resolver      : %d" % len(sin_imagen_heroe))
    for nombre in sin_imagen_heroe:
        print("    - heroe sin arte: %r" % (nombre,))
    print("  equipo/habilidades: sin arte por diseno (%d cartas)"
          % (len(equipo) + len(habilidades)))

    if avisos:
        print("", file=sys.stderr)
        for aviso in avisos:
            print("WARN: %s" % aviso, file=sys.stderr)


if __name__ == "__main__":
    main()
