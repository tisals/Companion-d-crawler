# -*- coding: utf-8 -*-
"""
Verifica que todo asset referenciado por los catalogos exista en disco.

Recorre:
  - tiles_metadata.json  -> campo "imagen" de cada tile
  - cards_metadata.json  -> campo "imagen" de enemigos / equipo / habilidades /
                            heroes

Para cada ruta:
  1) existencia EXACTA (case-sensitive) del archivo en el repo
  2) el archivo no esta vacio (> 0 bytes)
  3) el archivo es una imagen real: con Pillow (Image.open(p).verify()) si esta
     disponible; si no, se validan los bytes magicos (WEBP: "RIFF"+"WEBP";
     PNG: "\x89PNG").

Ademas verifica que cada enemigo con imagen apunte a un archivo existente.

Uso:
    python tools/verificar-assets.py

Salida: codigo 1 si hay cualquier error.
"""
import json
import os
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except AttributeError:  # pragma: no cover - Python < 3.7
    pass

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

TILES_METADATA = "tiles_metadata.json"
CARDS_METADATA = "cards_metadata.json"

MAGIC_WEBP = (b"RIFF", b"WEBP")
MAGIC_PNG = (b"\x89PNG",)


def try_pillow():
    """Devuelve el modulo Image de Pillow, o None si no esta instalado."""
    try:
        from PIL import Image  # noqa: F401
        return Image
    except ImportError:
        return None


def ruta_relativa(valor):
    """Normaliza la ruta del catalogo a una ruta relativa al repo."""
    if valor is None:
        return ""
    s = str(valor).strip().replace("\\", "/")
    while s.startswith("./"):
        s = s[2:]
    return s


def existe_exacto(rel):
    """
    Existencia case-sensitive.

    Windows no distingue mayusculas, asi que os.path.exists daria True para
    "ENE-CTHULHU.WEBP" aunque en disco sea "ene-cthulhu.webp". Por eso se
    compara el nombre REAL del archivo listado en el directorio.
    """
    if not rel:
        return False, "ruta vacia"
    partes = rel.split("/")
    if any(p == ".." for p in partes):
        return False, "la ruta sale del repo"
    destino = os.path.join(BASE, *partes)
    if not os.path.exists(destino):
        return False, "no existe en disco"
    directorio = os.path.dirname(destino) or BASE
    base = os.path.basename(destino)
    try:
        nombres = os.listdir(directorio)
    except OSError as exc:
        return False, "no se pudo leer el directorio (%s)" % exc
    if base not in nombres:
        real = [n for n in nombres if n.lower() == base.lower()]
        if real:
            return False, "el nombre en disco difiere en mayusculas: %r" % real[0]
        return False, "no existe en disco"
    return True, ""


def validar_imagen(absoluta, image_mod):
    """Valida que el archivo sea una imagen real. Devuelve "" o el problema."""
    try:
        with open(absoluta, "rb") as fh:
            cabecera = fh.read(16)
    except OSError as exc:
        return "no se pudo leer (%s)" % exc

    extension = os.path.splitext(absoluta)[1].lower()
    if extension == ".webp":
        magico = cabecera[0:4] == MAGIC_WEBP[0] and cabecera[8:12] == MAGIC_WEBP[1]
    elif extension == ".png":
        magico = cabecera.startswith(MAGIC_PNG[0])
    else:
        magico = True  # formato desconocido: solo se valida que se pueda abrir

    if image_mod is not None:
        try:
            with image_mod.open(absoluta) as img:
                img.verify()
        except Exception as exc:  # noqa: BLE001 - Pillow lanza muchas excepciones
            return "imagen corrupta segun Pillow (%s)" % exc
        if not magico:
            return "los bytes magicos no corresponden a un %s" % extension.upper()
        return ""

    # Sin Pillow: solo bytes magicos.
    if extension == ".webp" and not magico:
        return "no es un WEBP valido (faltan los bytes magicos RIFF/WEBP)"
    if extension == ".png" and not magico:
        return "no es un PNG valido (falta la firma PNG)"
    return ""


def leer_json(nombre):
    """Lee un JSON del repo. utf-8-sig tolera el BOM que mete el Bloc de
    notas / PowerShell al guardar a mano. Devuelve (datos, error)."""
    ruta = os.path.join(BASE, nombre)
    if not os.path.isfile(ruta):
        return None, "%s no existe" % nombre
    try:
        with open(ruta, encoding="utf-8-sig") as fh:
            return json.load(fh), ""
    except (ValueError, OSError) as exc:
        return None, "%s no se pudo leer (%s)" % (nombre, exc)


def recoger_tiles():
    """[(origen, ruta)] con las rutas de imagen de tiles_metadata.json."""
    datos, error = leer_json(TILES_METADATA)
    if error:
        if "no existe" in error:
            error += " (correr el sync de tiles)"
        return None, error
    items = datos if isinstance(datos, list) else datos.get("tiles", [])
    salida = []
    for i, tile in enumerate(items):
        salida.append(("%s[%d] %s" % (TILES_METADATA, i, tile.get("nombre", "?")),
                       ruta_relativa(tile.get("imagen"))))
    return salida, ""


def recoger_cartas():
    """[(origen, ruta, es_enemigo)] con las rutas de imagen de cards_metadata.json."""
    datos, error = leer_json(CARDS_METADATA)
    if error:
        if "no existe" in error:
            error += " (correr: python tools/sync-cartas.py)"
        return None, error
    salida = []
    for clave in ("enemigos", "equipo", "habilidades", "heroes"):
        for i, carta in enumerate(datos.get(clave, [])):
            salida.append((
                "%s.%s[%d] %s" % (CARDS_METADATA, clave, i, carta.get("nombre", "?")),
                ruta_relativa(carta.get("imagen")),
                clave == "enemigos",
            ))
    return salida, ""


def main():
    image_mod = try_pillow()
    problemas = []
    avisos = []
    verificadas = 0

    print("Verificacion de assets")
    print("  Pillow: %s" % ("disponible" if image_mod is not None
                            else "no instalado (se validan bytes magicos)"))
    print("")

    tiles, error = recoger_tiles()
    if error:
        problemas.append((TILES_METADATA, "-", "-", error))
    else:
        for origen, rel in tiles:
            if not rel:
                continue
            ok, motivo = existe_exacto(rel)
            if not ok:
                problemas.append((TILES_METADATA, origen, rel, motivo))
                continue
            absoluta = os.path.join(BASE, *rel.split("/"))
            if os.path.getsize(absoluta) <= 0:
                problemas.append((TILES_METADATA, origen, rel, "el archivo esta vacio"))
                continue
            problema = validar_imagen(absoluta, image_mod)
            if problema:
                problemas.append((TILES_METADATA, origen, rel, problema))
                continue
            verificadas += 1

    cartas, error = recoger_cartas()
    if error:
        problemas.append((CARDS_METADATA, "-", "-", error))
    else:
        enemigos_con_imagen = 0
        for origen, rel, es_enemigo in cartas:
            if not rel:
                if es_enemigo:
                    avisos.append((CARDS_METADATA, origen, rel,
                                   "enemigo sin imagen (puede ser correcto)"))
                continue
            ok, motivo = existe_exacto(rel)
            if not ok:
                problemas.append((CARDS_METADATA, origen, rel, motivo))
                continue
            absoluta = os.path.join(BASE, *rel.split("/"))
            if os.path.getsize(absoluta) <= 0:
                problemas.append((CARDS_METADATA, origen, rel, "el archivo esta vacio"))
                continue
            problema = validar_imagen(absoluta, image_mod)
            if problema:
                problemas.append((CARDS_METADATA, origen, rel, problema))
                continue
            verificadas += 1
            if es_enemigo:
                enemigos_con_imagen += 1

        # Verificacion explicita: cada enemigo con imagen apunta a un archivo
        # existente (esta vez tambien se cuenta como referencia valida).
        for origen, rel, es_enemigo in cartas:
            if not es_enemigo or not rel:
                continue
            ok, motivo = existe_exacto(rel)
            if not ok:
                problemas.append((CARDS_METADATA + " (enemigos)", origen, rel, motivo))

    if problemas:
        print("PROBLEMAS (%d)" % len(problemas))
        print("%-24s %-46s %-42s %s" % ("ARCHIVO", "ORIGEN", "RUTA", "PROBLEMA"))
        print("-" * 150)
        for archivo, origen, rel, problema in problemas:
            print("%-24s %-46s %-42s %s" % (archivo, origen[:46], rel[:42], problema))
        print("")

    if avisos:
        print("AVISOS (%d)" % len(avisos))
        for archivo, origen, rel, aviso in avisos:
            print("  %-46s %s" % (origen[:46], aviso))
        print("")

    print("Resumen:")
    print("  imagenes verificadas: %d" % verificadas)
    print("  problemas:            %d" % len(problemas))
    print("  avisos:               %d" % len(avisos))

    if problemas:
        print("")
        print("FALLO: hay assets referenciados que no sirven.", file=sys.stderr)
        return 1
    print("OK: todos los assets referenciados existen, no estan vacios y son imagenes validas.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
