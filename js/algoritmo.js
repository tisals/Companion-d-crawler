/* =============================================================
   Kikin Battles — Nucleo de algoritmo (funciones puras, sin DOM)
   -------------------------------------------------------------
   Todo lo que decide el juego vive aca: RNG sembrado, plan de
   expedicion, eleccion de enemigos y copias, botin, mercado y
   presupuesto de despliegue.

   Reglas de este modulo:
   - Sin DOM, sin localStorage, sin fetch: son funciones puras.
   - Sin Math.random(): todo sale del RNG con semilla.
   - Sin valores inventados: si al dato le falta un campo, la
     entidad se marca como incompleta y queda FUERA de los sorteos
     (ver esEnemigoUsable / normalizeCardsCatalog en catalogo.js).

   Se carga como script clasico en la app (global KB) y como
   modulo CommonJS en los tests (module.exports).
   ============================================================= */
(function (global) {
    'use strict';

    /* ---------------------------------------------------------
       1. RNG determinista (mulberry32)
       --------------------------------------------------------- */
    function mulberry32(seed) {
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // FNV-1a: convierte un texto en una semilla numerica estable.
    function hashString(str) {
        let h = 2166136261 >>> 0;
        const s = String(str == null ? '' : str);
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        return h >>> 0;
    }

    function createRng(seed) {
        const semilla = (typeof seed === 'number' && isFinite(seed))
            ? (seed >>> 0)
            : hashString(seed == null ? 'kikin-battles' : seed);
        const next = mulberry32(semilla);
        return {
            seed: semilla,
            next: next,
            float: function () { return next(); },
            // Entero inclusivo entre min y max.
            int: function (min, max) {
                if (max < min) return min;
                return min + Math.floor(next() * (max - min + 1));
            },
            pick: function (arr) {
                if (!arr || arr.length === 0) return null;
                return arr[Math.floor(next() * arr.length)];
            },
            // Fisher-Yates: no muta el original.
            shuffle: function (arr) {
                const a = (arr || []).slice();
                for (let i = a.length - 1; i > 0; i--) {
                    const j = Math.floor(next() * (i + 1));
                    const tmp = a[i];
                    a[i] = a[j];
                    a[j] = tmp;
                }
                return a;
            },
            chance: function (p) { return next() < p; }
        };
    }

    /* ---------------------------------------------------------
       2. Plan de expedicion (S8)
       Estructura garantizada: sala, pasillo, sala, pasillo...
       La ultima sala del plan es la SALA DEL TRONO: ahi va
       obligatorio el jefe de la mision (S9).
       --------------------------------------------------------- */
    function buildExpeditionPlan(options) {
        const o = options || {};
        const salas = Math.max(1, o.salas || 5);
        const plan = [];
        for (let i = 0; i < salas; i++) {
            if (i > 0) {
                plan.push({ index: plan.length, tipo: 'pasillo', esTrono: false });
            }
            plan.push({
                index: plan.length,
                tipo: 'sala',
                esTrono: i === salas - 1,
                numeroSala: i + 1
            });
        }
        return plan;
    }

    // Devuelve el slot del plan que corresponde a la sala N (1-based).
    function slotDeSala(plan, numeroSala) {
        if (!plan) return null;
        for (let i = 0; i < plan.length; i++) {
            if (plan[i].tipo === 'sala' && plan[i].numeroSala === numeroSala) return plan[i];
        }
        return null;
    }

    // Cuenta de salas que ya seRevelaron (para saber si toca trono).
    function contarSalasReveladas(grid) {
        if (!grid) return 0;
        let n = 0;
        const vistos = {};
        for (let i = 0; i < grid.length; i++) {
            const c = grid[i];
            if (!c || !c.revealed || c.isRoomChild) continue;
            if (c.size === '16x16' || (c.tipo && c.tipo.indexOf('16x16') >= 0)) {
                const key = c.parentOrigin
                    ? c.parentOrigin.row + ',' + c.parentOrigin.col
                    : c.row + ',' + c.col;
                if (vistos[key]) continue;
                vistos[key] = true;
                n++;
            }
        }
        return n;
    }

    /* ---------------------------------------------------------
       3. Enemigos: elegibilidad y seleccion (S9)
       --------------------------------------------------------- */
    const CATEGORIA_JEFE = 'Jefe';
    const CATEGORIA_PRINCIPAL = 'Principal';
    const CATEGORIA_SECUNDARIO = 'Secundario';
    const CATEGORIA_SEMIHEROE = 'Semi-Héroe';

    // Campos que la app necesita para pelear con una carta.
    // Si falta alguno, la entidad NO entra al azar: la ficha lo
    // muestra como incompleta y el DM completa el Excel.
    const CAMPOS_ENEMIGO_OBLIGATORIOS = ['vida', 'dmgMin', 'dmgMax', 'defensa'];

    function esEnemigoUsable(enemigo) {
        if (!enemigo) return false;
        // Acepta la forma cruda del JSON ('nombre') y la entidad de la app ('name').
        const nombre = enemigo.nombre || enemigo.name;
        if (!nombre) return false;
        for (let i = 0; i < CAMPOS_ENEMIGO_OBLIGATORIOS.length; i++) {
            const campo = CAMPOS_ENEMIGO_OBLIGATORIOS[i];
            const v = enemigo[campo];
            if (v === null || v === undefined || v === '' || isNaN(Number(v))) return false;
        }
        return true;
    }

    function categoriaDe(enemigo) {
        if (!enemigo) return '';
        // La entidad de la app usa 'category'; el JSON crudo usa 'categoria'.
        return enemigo.categoria || enemigo.category || '';
    }

    // Nombre de una entidad, acepte la forma del JSON ('nombre') o de la app ('name').
    function nombreDe(entidad) {
        if (!entidad) return '';
        return entidad.nombre || entidad.name || '';
    }

    function esJefeDeMision(nombre) {
        return !!nombre;
    }

    // Elige el enemigo de un slot del plan.
    //   - slot de trono  -> SIEMPRE el jefe de la mision
    //   - sala normal   -> Principal (Jefe de la mision primero),
    //                       sin repetir dentro de la expedicion
    //   - pasillo       -> Secundario (o Semi-Héroe si no hay mas)
    // Devuelve null si no hay candidatos usables: la app avisa en
    // vez de inventar un enemigo.
    function selectEnemigoParaSlot(opts) {
        const o = opts || {};
        const slot = o.slot || {};
        const rng = o.rng || createRng(o.seed || 'kikin-battles');
        const enemigos = (o.enemigos || []).filter(esEnemigoUsable);
        const usados = (o.usados || []).map(function (n) { return String(n).toLowerCase(); });
        const jefeMision = o.jefeMision || null;

        if (!enemigos.length) return null;

        // Sala del trono: el jefe de la mision, sin alternativa.
        if (slot.esTrono) {
            if (!jefeMision) return null;
            const jefe = enemigos.filter(function (e) {
                return String(nombreDe(e)).toLowerCase() === String(jefeMision).toLowerCase();
            })[0];
            return jefe ? { enemigo: jefe, categoria: categoriaDe(jefe), forzado: true } : null;
        }

        const noUsados = function (e) {
            return usados.indexOf(String(nombreDe(e)).toLowerCase()) < 0;
        };

        let candidatas = [];
        let categoria = CATEGORIA_SECUNDARIO;

        if (slot.tipo === 'sala') {
            // El jefe de la misión NO aparece en las salas comunes: sólo en la sala
            // del trono (la quinta), que es el objetivo de la campaña.
            if (false) { /* el jefe de la misión va sólo en la sala del trono */ }
            candidatas = enemigos.filter(function (e) {
                return categoriaDe(e) === CATEGORIA_PRINCIPAL && noUsados(e);
            });
            categoria = CATEGORIA_PRINCIPAL;
            if (!candidatas.length) {
                // Se agotaron los Principales: completa con Secundarios.
                candidatas = enemigos.filter(function (e) {
                    return categoriaDe(e) === CATEGORIA_SECUNDARIO && noUsados(e);
                });
                categoria = CATEGORIA_SECUNDARIO;
            }
        } else {
            candidatas = enemigos.filter(function (e) {
                return categoriaDe(e) === CATEGORIA_SECUNDARIO && noUsados(e);
            });
            categoria = CATEGORIA_SECUNDARIO;
            if (!candidatas.length) {
                candidatas = enemigos.filter(function (e) {
                    return categoriaDe(e) === CATEGORIA_SEMIHEROE && noUsados(e);
                });
                categoria = CATEGORIA_SEMIHEROE;
            }
        }

        if (!candidatas.length) {
            // Ultimo recurso: cualquiera que no se haya usado todavia. En un pasillo
            // NUNCA puede caer un jefe: si no quedan esbirros, la loseta queda sin enemigo.
            candidatas = enemigos.filter(noUsados);
            if (slot.tipo !== 'sala') {
                const sinJefes = candidatas.filter(function (e) {
                    return categoriaDe(e) !== CATEGORIA_JEFE;
                });
                if (sinJefes.length) candidatas = sinJefes;
                else return null;
            }
            categoria = categoriaDe(candidatas[0]);
        }
        if (!candidatas.length) return null;

        const elegido = rng.pick(candidatas);
        return { enemigo: elegido, categoria: categoria, forzado: false };
    }

    /* ---------------------------------------------------------
       4. Cuadrillas: una ficha por copia (S6)
       La vida de cada copia es la de la carta: sin escalado de
       grupo. El grupo desaparece cuando TODAS las copias mueren.
       --------------------------------------------------------- */
    function spawnCopias(enemigo, opciones) {
        const o = opciones || {};
        if (!enemigo) return [];
        const cantidad = Math.max(1, Number(enemigo.cantidad) || 1);
        const copias = [];
        for (let i = 0; i < cantidad; i++) {
            copias.push({
                uid: (o.prefijo || 'e') + '_' + (enemigo.nombre || 'enemigo') + '_' + i,
                nombre: enemigo.nombre,
                imagen: enemigo.imagen || '',
                vida: Number(enemigo.vida) || 0,
                vidaMax: Number(enemigo.vida) || 0,
                atqMin: Number(enemigo.dmgMin) || 0,
                atqMax: Number(enemigo.dmgMax) || 0,
                defensa: Number(enemigo.defensa) || 0,
                alive: true
            });
        }
        return copias;
    }

    function quedanVivas(copias) {
        if (!copias) return 0;
        let n = 0;
        for (let i = 0; i < copias.length; i++) if (copias[i] && copias[i].alive) n++;
        return n;
    }

    // Aplica dano a UNA copia. Devuelve el estado del grupo.
    function aplicarDanoACopia(copias, uid, cantidad) {
        const res = { copia: null, grupoVivo: false, derrotada: false };
        if (!copias) return res;
        const d = Math.max(0, Number(cantidad) || 0);
        for (let i = 0; i < copias.length; i++) {
            const c = copias[i];
            if (!c || c.uid !== uid || !c.alive) continue;
            c.vida = Math.max(0, c.vida - d);
            if (c.vida === 0) c.alive = false;
            res.copia = c;
            res.grupoVivo = quedanVivas(copias) > 0;
            res.derrotada = !res.grupoVivo;
            return res;
        }
        res.grupoVivo = quedanVivas(copias) > 0;
        return res;
    }

    /* ---------------------------------------------------------
       5. Daño derivado de la carta (S2, S3)
       Los botones de daño salen del rango de la carta: el DM
       marca el rango real que dispara la tabla, no multiplos
       inventados.
       --------------------------------------------------------- */
    function quickDamageOptions(enemigo) {
        const ops = [];
        if (!enemigo) return ops;
        const min = Number(enemigo.dmgMin) || 0;
        const max = Number(enemigo.dmgMax) || 0;
        ops.push({ etiqueta: '-1', cantidad: 1 });
        if (min > 0) ops.push({ etiqueta: '-' + min, cantidad: min });
        if (max > min) ops.push({ etiqueta: '-' + max, cantidad: max });
        ops.push({ etiqueta: '-10', cantidad: 10 });
        return ops;
    }

    // Vida de carta + escalado opcional por jugadores.
    // Con escalado: baseHp + (jugadores - 1) * 25 (regla actual).
    function escalarVida(vidaBase, jugadores, escaladoActivo) {
        const base = Number(vidaBase) || 0;
        if (!escaladoActivo) return base;
        const n = Math.max(1, Number(jugadores) || 1);
        return base + (n - 1) * 25;
    }

    /* ---------------------------------------------------------
       5b. Vida por miniatura (columna "Vida (C/U)" del Excel)
       Cada carta del Excel trae la vida de UNA miniatura y la
       cantidad de miniaturas que la componen. La vida total de la
       entidad es el producto; el combate se juega por miniatura.
       --------------------------------------------------------- */
    function vidaTotalPorMiniaturas(vidaPorMiniatura, cantidad) {
        const v = Number(vidaPorMiniatura);
        if (!isFinite(v) || v <= 0) return 0;
        const n = Math.max(1, Number(cantidad) || 1);
        return Math.round(v * n);
    }

    // Texto de vida de una carta: sin cantidad muestra el numero solo;
    // con varias miniaturas muestra "18 c/u × 3 = 54".
    function describirVida(vidaPorMiniatura, cantidad) {
        const v = Number(vidaPorMiniatura);
        if (!isFinite(v) || v <= 0) return '?';
        const n = Math.max(1, Number(cantidad) || 1);
        if (n === 1) return String(v);
        return v + ' c/u × ' + n + ' = ' + Math.round(v * n);
    }

    // Rango de dano del Excel ("Daño min" / "Daño max"): 6-14, o 20 si son iguales.
    function describirAtaque(dmgMin, dmgMax) {
        if (dmgMin === null || dmgMin === undefined || dmgMin === '' ||
            dmgMax === null || dmgMax === undefined || dmgMax === '') return '?';
        const a = Number(dmgMin);
        const b = Number(dmgMax);
        if (!isFinite(a) || !isFinite(b)) return '?';
        return a === b ? String(a) : a + '-' + b;
    }

    /* ---------------------------------------------------------
       6. Botin sin repeticion (S7)
       El mismo hallazgo no se repite dentro de la misma partida.
       --------------------------------------------------------- */
    function pickBotin(catalogo, usados, rng) {
        const items = (catalogo || []).filter(function (it) {
            if (!it) return false;
            const nombre = it.nombre || it.name;
            if (!nombre) return false;
            const usadosNorm = usados || [];
            for (let i = 0; i < usadosNorm.length; i++) {
                if (String(usadosNorm[i]).toLowerCase() === String(nombre).toLowerCase()) return false;
            }
            return true;
        });
        if (!items.length) return null;
        return rng ? rng.pick(items) : items[0];
    }

    /* ---------------------------------------------------------
       7. Mercado (S5)
       El mercado rota sobre las CARTAS DE EQUIPO del mazo: no
       inventa items. Expone 3 a 5 por categoria.
       --------------------------------------------------------- */
    function construirRotacionMercado(opts) {
        const o = opts || {};
        const rng = o.rng || createRng(o.seed || 'kikin-battles');
        const min = o.min || 3;
        const max = o.max || 5;
        // Las cartas ya compradas no vuelven a ofrecerse (S15).
        const excluidos = {};
        (o.excluidos || []).forEach(function (n) {
            if (n) excluidos[String(n).trim().toLowerCase()] = true;
        });
        function disponible(e) {
            if (!e || !(e.nombre || e.name)) return false;
            const n = String(e.nombre || e.name).trim().toLowerCase();
            return !excluidos[n];
        }
        const equipo = (o.equipo || []).filter(disponible);
        const habilidades = (o.habilidades || []).filter(disponible);

        function rotar(items) {
            if (!items.length) return [];
            const cuantos = Math.min(items.length, rng.int(min, max));
            return rng.shuffle(items).slice(0, cuantos);
        }

        return {
            equipo: rotar(equipo),
            habilidades: rotar(habilidades)
        };
    }

    // Saca de la rotacion vigente SOLO la carta comprada, sin rotar el resto.
    // Devuelve una rotacion nueva: la original no se muta.
    function quitarDeRotacion(rotacion, nombre) {
        const vacia = { equipo: [], habilidades: [] };
        if (!rotacion || !nombre) return vacia;
        const objetivo = String(nombre).trim().toLowerCase();
        function filtrar(lista) {
            return (Array.isArray(lista) ? lista : []).filter(function (it) {
                if (!it) return false;
                const n = String(it.nombre || it.name || '').trim().toLowerCase();
                return n !== objetivo;
            });
        }
        return { equipo: filtrar(rotacion.equipo), habilidades: filtrar(rotacion.habilidades) };
    }

    /* ---------------------------------------------------------
       8. Puntos de despliegue (S11)
       2-3 jugadores: 50 | 4-5 jugadores: 40 | 6 jugadores: 20
       --------------------------------------------------------- */
    const PRESUPUESTO_POR_JUGADORES = {
        1: 50,
        2: 50,
        3: 50,
        4: 40,
        5: 40,
        6: 20
    };

    function presupuestoDespliegue(jugadores) {
        const n = Math.max(1, Math.min(6, Number(jugadores) || 2));
        return PRESUPUESTO_POR_JUGADORES[n];
    }

    function costoDeDespliegue(carta) {
        if (!carta) return 0;
        const v = carta.puntosDespliegue != null ? carta.puntosDespliegue : carta.costo;
        const n = Number(v);
        return isNaN(n) ? 0 : n;
    }

    /* ---------------------------------------------------------
       9. Peligro con escala (S10)
       --------------------------------------------------------- */
    const ESCALA_PELIGRO = [
        { hasta: 2, etiqueta: 'Baja' },
        { hasta: 5, etiqueta: 'Media' },
        { hasta: 8, etiqueta: 'Alta' },
        { hasta: 99, etiqueta: 'Crítica' }
    ];

    function nivelPeligro(valor) {
        const v = Math.max(0, Number(valor) || 0);
        for (let i = 0; i < ESCALA_PELIGRO.length; i++) {
            if (v <= ESCALA_PELIGRO[i].hasta) return ESCALA_PELIGRO[i].etiqueta;
        }
        return ESCALA_PELIGRO[ESCALA_PELIGRO.length - 1].etiqueta;
    }

    /* ---------------------------------------------------------
       Exports
       --------------------------------------------------------- */
    const KB = {
        // RNG
        mulberry32: mulberry32,
        hashString: hashString,
        createRng: createRng,
        // Plan
        buildExpeditionPlan: buildExpeditionPlan,
        slotDeSala: slotDeSala,
        contarSalasReveladas: contarSalasReveladas,
        // Enemigos
        esEnemigoUsable: esEnemigoUsable,
        categoriaDe: categoriaDe,
        selectEnemigoParaSlot: selectEnemigoParaSlot,
        spawnCopias: spawnCopias,
        quedanVivas: quedanVivas,
        aplicarDanoACopia: aplicarDanoACopia,
        CAMPOS_ENEMIGO_OBLIGATORIOS: CAMPOS_ENEMIGO_OBLIGATORIOS,
        CATEGORIA_JEFE: CATEGORIA_JEFE,
        CATEGORIA_PRINCIPAL: CATEGORIA_PRINCIPAL,
        CATEGORIA_SECUNDARIO: CATEGORIA_SECUNDARIO,
        CATEGORIA_SEMIHEROE: CATEGORIA_SEMIHEROE,
        // Combate
        quickDamageOptions: quickDamageOptions,
        escalarVida: escalarVida,
        vidaTotalPorMiniaturas: vidaTotalPorMiniaturas,
        describirVida: describirVida,
        describirAtaque: describirAtaque,
        // Botin
        pickBotin: pickBotin,
        // Mercado
        construirRotacionMercado: construirRotacionMercado,
        quitarDeRotacion: quitarDeRotacion,
        // Despliegue
        presupuestoDespliegue: presupuestoDespliegue,
        costoDeDespliegue: costoDeDespliegue,
        PRESUPUESTO_POR_JUGADORES: PRESUPUESTO_POR_JUGADORES,
        // Peligro
        nivelPeligro: nivelPeligro
    };

    global.KB = KB;
    if (typeof module !== 'undefined' && module.exports) module.exports = KB;
})(typeof globalThis !== 'undefined' ? globalThis : this);
