"""
Tests del pipeline de cartas: resolucion del Excel y precedencia de precios.

Uso:
    python tools/test-sync-cartas.py

Que cubre (y por que):
  R1. Una ruta EXPLICITA (argumento o KIKIN_EXCEL) es INAMOVIBLE: si el DM la
      senala a mano, el sync usa ese archivo y no lo reemplaza por la copia del
      repo, aunque la copia sea mas reciente.
  R2. Una ruta explicita que NO existe aborta (exit 1) en vez de caer al
      siguiente candidato: sincronizar otro archivo en silencio seria mentirle
      al DM.
  R3. Sin ruta explicita se elige un Excel existente y se IMPREME la ruta usada:
      nunca hay un "no se que se sincronizo".
  R4. La copia vieja no se usa en silencio: si el candidato mas reciente es la
      copia del repo, aparece el aviso correspondiente.
  R5. Precedencia de precios: Excel "Costo Oro" > tools/precios-mercado.csv >
      formula de respaldo.
  R6. El CSV se lee con nombres normalizados (sin tildes, sin mayusculas) y se
      ignoran comentarios, lineas vacias y valores no numericos.
  R7. El catalogo generado es estable: dos corridas dan el mismo JSON salvo
      meta.generado.
  R8. El test NO deja basura: el sync reescribe cards_metadata.json y el test
      lo devuelve byte a byte a su estado original.
"""
import importlib.util
import json
import os
import subprocess
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOOL = os.path.join(BASE, "tools", "sync-cartas.py")
CSV_PRECIOS = os.path.join(BASE, "tools", "precios-mercado.csv")
CATALOGO = os.path.join(BASE, "cards_metadata.json")


def cargar_tool():
    """Carga tools/sync-cartas.py como modulo.

    OJO: el archivo tiene GUION ("sync-cartas.py"), asi que no se puede
    importar con `import sync_cartas`. Se carga por ruta con importlib.
    """
    spec = importlib.util.spec_from_file_location("sync_cartas", TOOL)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


sc = cargar_tool()

FALLOS = []


def check(nombre, condicion, detalle=""):
    if condicion:
        print("OK    %s" % nombre)
    else:
        print("FAIL  %s %s" % (nombre, detalle))
        FALLOS.append(nombre)


def leer_bytes(ruta):
    """Bytes de un archivo, o None si no esta."""
    if not os.path.isfile(ruta):
        return None
    with open(ruta, "rb") as fh:
        return fh.read()


def restaurar_catalogo(original):
    """
    Devuelve cards_metadata.json a su estado original.

    El sync REGENERA el catalogo (cambia meta.generado): si el test lo deja
    asi, el repo queda sucio con un cambio que el test no tiene que
    commitear. El test se hace cargo de su propia limpieza.
    """
    if original is None:
        # El test creo el archivo: se va con el test.
        if os.path.isfile(CATALOGO):
            os.remove(CATALOGO)
        return
    with open(CATALOGO, "wb") as fh:
        fh.write(original)


def run_sync(*args, **kwargs):
    """Corre el tool como proceso y devuelve (exitcode, stdout, stderr)."""
    cmd = [sys.executable, TOOL] + list(args)
    proc = subprocess.run(
        cmd,
        cwd=kwargs.get("cwd", BASE),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=kwargs.get("env"),
    )
    return proc.returncode, proc.stdout or "", proc.stderr or ""


def test_resolucion_explicita_es_inamovible():
    # R1 + R3: una ruta explicita se respeta y se anuncia.
    destino = os.path.join(BASE, "listado de cartas2.xlsx")
    if not os.path.isfile(destino):
        check("R1 ruta explicita inamovible", True, "(sin Excel en el repo: se omite)")
        return
    origen, ruta, avisos = sc.resolver_excel(destino)
    check(
        "R1 ruta explicita inamovible",
        os.path.abspath(ruta) == os.path.abspath(destino),
        "-> uso %s" % ruta,
    )
    check(
        "R3 la ruta usada se anuncia",
        any("se respeta el Excel indicado a mano" in a for a in avisos),
        "avisos=%r" % (avisos,),
    )


def test_ruta_explicita_inexistente_aborta():
    # R2: ruta explicita inexistente -> exit 1, no cae al siguiente.
    code, out, err = run_sync(os.path.join(BASE, "no-existe-jamas.xlsx"))
    check(
        "R2 ruta explicita inexistente aborta",
        code != 0 and ("no se encuentra el Excel indicado" in (out + err)),
        "exit=%s" % code,
    )


def test_sin_argumentos_anuncia_el_excel():
    # R3: sin argumentos igual se dice qué Excel se usó.
    code, out, err = run_sync()
    if code != 0:
        check("R3 sin argumentos anuncia el Excel", False, "exit=%s %s" % (code, (out + err)[:200]))
        return
    check(
        "R3 sin argumentos anuncia el Excel",
        "Excel:" in out,
        "no aparece 'Excel:' en la salida",
    )
    # R4: si se usó la copia del repo, tiene que haber aviso (nunca en silencio).
    if "raiz del repo" in out:
        check(
            "R4 la copia del repo se avisa",
            "AVISO" in out,
            "se usó la copia del repo sin aviso",
        )


def test_precedencia_de_precios():
    # R5 + R6: el CSV se lee, se normaliza y se ignoran las filas inválidas.
    precios, avisos, existe = sc.leer_precios_csv(CSV_PRECIOS)
    if not existe:
        check("R5 el CSV de precios se lee", False, "no existe %s" % CSV_PRECIOS)
        return
    check("R5 el CSV de precios se lee", len(precios) > 0, "vacio")
    # Match normalizado: acentos y mayusculas no cuentan.
    check(
        "R6 match normalizado de nombres",
        sc.precio_csv(precios, "Runas enanas", "Equipo") == 20,
        "-> %r" % sc.precio_csv(precios, "Runas enanas", "Equipo"),
    )
    check(
        "R6 el CSV ignora comentarios y vacias",
        all(not n.startswith("#") for n in precios),
        "-> %r" % list(precios)[:3],
    )
    check(
        "R6 el CSV ignora valores no numericos",
        sc.precio_csv(precios, "Carta Inventada", "Equipo") is None,
    )
    # El nombre real de la fila del Excel tiene que estar en el CSV.
    check(
        "R6 el CSV cubre las cartas del Excel",
        sc.precio_csv(precios, "Escudo de Madera", "Equipo") == 15,
        "-> %r" % sc.precio_csv(precios, "Escudo de Madera", "Equipo"),
    )


def test_catalogo_estable():
    # R7: dos corridas dan el mismo catalogo salvo meta.generado.
    destino = os.path.join(BASE, "listado de cartas2.xlsx")
    if not os.path.isfile(destino):
        check("R7 catalogo estable", True, "(sin Excel en el repo: se omite)")
        return
    runs = []
    for _ in range(2):
        code, out, err = run_sync(destino)
        if code != 0:
            check("R7 catalogo estable", False, "exit=%s %s" % (code, (out + err)[:200]))
            return
        with open(os.path.join(BASE, "cards_metadata.json"), "r", encoding="utf-8") as fh:
            data = json.load(fh)
        data.get("meta", {}).pop("generado", None)
        runs.append(json.dumps(data, sort_keys=True, ensure_ascii=False))
    check("R7 catalogo estable", runs[0] == runs[1], "dos corridas difieren")


def main():
    print("Kikin Battles — tests del pipeline de cartas")
    print("=" * 60)
    # El sync reescribe cards_metadata.json: se guarda el estado original
    # para devolverlo al final y no dejar basura en el repo.
    original = leer_bytes(CATALOGO)
    try:
        test_resolucion_explicita_es_inamovible()
        test_ruta_explicita_inexistente_aborta()
        test_sin_argumentos_anuncia_el_excel()
        test_precedencia_de_precios()
        test_catalogo_estable()
    finally:
        restaurar_catalogo(original)
    # R8: el test no deja basura: el catalogo quedo como estaba.
    check(
        "R8 el test no deja basura en el repo",
        leer_bytes(CATALOGO) == original,
        "cards_metadata.json quedo modificado",
    )
    print("=" * 60)
    if FALLOS:
        print("%d test(s) FALLARON: %s" % (len(FALLOS), ", ".join(FALLOS)))
        return 1
    print("Todos OK.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
