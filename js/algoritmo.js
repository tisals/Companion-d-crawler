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
       Estructura garantizada: sala, pasillo, pasillo, pasillo,
       sala, ... La ultima sala del plan es la SALA DEL TRONO: ahi
       va obligatorio el jefe de la mision (S9).

       El plan cubre la mesa: 4 salas (4 casillas cada una) y 2
       pasillos entre ellas = 23 de las 36 casillas de la grilla 6x6
       (mas la entrada). Cuatro salas es lo que entra SIEMPRE en la
       mesa con la exploracion mas avarazada: con 5 salas el ultimo
       2x2 (la sala del trono) se quedaba sin sitio y el objetivo se
       perdia. Nunca hay mas de 2 pasillos seguidos, y el plan se
       extiende si se agota (ver extenderPlanExpedicion en la app)
       para no caer en una racha interminable de pasillos.
       --------------------------------------------------------- */
    const PASILLOS_POR_SALA = 2;

    function buildExpeditionPlan(options) {
        const o = options || {};
        const salas = Math.max(1, o.salas || 4);
        const pasillos = Math.max(0, o.pasillosPorSala != null ? o.pasillosPorSala : PASILLOS_POR_SALA);
        const plan = [];
        for (let i = 0; i < salas; i++) {
            if (i > 0) {
                for (let p = 0; p < pasillos; p++) {
                    plan.push({
                        index: plan.length,
                        tipo: 'pasillo',
                        esTrono: false,
                        completado: false
                    });
                }
            }
            plan.push({
                index: plan.length,
                tipo: 'sala',
                esTrono: i === salas - 1,
                numeroSala: i + 1,
                completado: false
            });
        }
        return plan;
    }

    // Conteo de slots de sala y de pasillo del plan (para el cartel de objetivo).
    function resumenDelPlan(plan) {
        const p = plan || [];
        let salas = 0, pasillos = 0, trono = null, siguiente = null;
        for (let i = 0; i < p.length; i++) {
            const slot = p[i];
            if (slot.tipo === 'sala') salas++;
            else pasillos++;
            if (slot.esTrono && !slot.completado) trono = slot;
            if (!siguiente && !slot.completado) siguiente = slot;
        }
        return { slots: p.length, salas: salas, pasillos: pasillos, trono: trono, siguiente: siguiente };
    }

    // ¿La sala del trono quedo como primer paso pendiente? Si es asi, el
    // objetivo "sale de primera" y hay que re-armar el tramo previo (S4/S7).
    function tronoEsPrimerPendiente(plan) {
        const p = plan || [];
        let trono = null;
        let primero = null;
        for (let i = 0; i < p.length; i++) {
            const slot = p[i];
            if (slot.esTrono && !slot.completado && !trono) trono = slot;
            if (!slot.completado && !primero) primero = slot;
        }
        return !!trono && primero === trono;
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
       5. Daño de la mesa (S2, S3)
       Los botones son valores FIJOS: el DM tira los dados en la
       mesa y marca ese número. El rango real de la carta se
       muestra en la ficha del enemigo, no en los botones: ahí
       están los valores que el DM confundía como daño ("-12",
       "-21", "-13"...) y que se repetían.
       --------------------------------------------------------- */
    const DAÑOS_RAPIDOS = [1, 5, 10, 20];

    function quickDamageOptions(enemigo) {
        return DAÑOS_RAPIDOS.map(function (n) {
            return { etiqueta: '-' + n, cantidad: n };
        });
    }

    /* ---------------------------------------------------------
       5c. Rotacion que no cierra la mazmorra (S6)
       La rotacion de una loseta no se decide "a la primera que
       coincide": se puntua. Primero las que conectan con TODAS las
       puertas de entrada, despues las que dejan mas puertas hacia
       la niebla (camino abierto) y por ultimo se penalizan las
       puertas que quedan mirando a un muro.
       --------------------------------------------------------- */
    const DIRECCIONES = ['N', 'E', 'S', 'O'];

    // Rota las puertas de una loseta 8x8 (0, 90, 180 o 270 grados).
    function rotarPuertas(doors, rotDeg) {
        if (!doors) return ['N', 'S', 'E', 'O'];
        if (!doors.length) return [];
        const shift = (Math.round(((rotDeg % 360) + 360) % 360 / 90) % 4);
        return doors.map(function (d) {
            const idx = DIRECCIONES.indexOf(d);
            if (idx === -1) return d;
            return DIRECCIONES[(idx + shift) % 4];
        });
    }

    // Estado de cada vecino de la celda destino:
    //   'niebla'  -> celda sin revelar (ahi puede seguir el camino)
    //   'conecta' -> celda revelada con puerta abierta hacia esta celda
    //   'muro'    -> celda revelada sin puerta (o fuera de la mesa)
    function puntuarRotaciones(opts) {
        const o = opts || {};
        const doors = o.doors || [];
        const incoming = o.incomingDirs || [];
        const vecinos = o.vecinos || {};
        const rotaciones = [0, 90, 180, 270];
        let mejor = null;
        for (let i = 0; i < rotaciones.length; i++) {
            const rot = rotaciones[i];
            const puertas = rotarPuertas(doors, rot);
            let conexiones = 0;
            for (let j = 0; j < incoming.length; j++) {
                if (puertas.indexOf(incoming[j]) >= 0) conexiones++;
            }
            let aNiebla = 0, conectadas = 0, aMuro = 0;
            for (let j = 0; j < puertas.length; j++) {
                const estado = vecinos[puertas[j]] || 'muro';
                if (estado === 'niebla') aNiebla++;
                else if (estado === 'conecta') conectadas++;
                else aMuro++;
            }
            const res = {
                rotacion: rot,
                puertas: puertas,
                conexiones: conexiones,
                puertasANiebla: aNiebla,
                conectadas: conectadas,
                aMuro: aMuro,
                puntaje: conexiones * 100 + aNiebla * 10 + conectadas * 4 - aMuro * 6
            };
            if (!mejor || res.puntaje > mejor.puntaje) mejor = res;
        }
        // Sin entrada (o sin ninguna rotacion que conecte) manda la rotacion 0.
        if (mejor && mejor.conexiones === 0) {
            const base = mejor.rotacion === 0 ? mejor : null;
            if (base) return base;
            const c0 = rotarPuertas(doors, 0);
            let aNiebla = 0, conectadas = 0, aMuro = 0;
            for (let j = 0; j < c0.length; j++) {
                const estado = vecinos[c0[j]] || 'muro';
                if (estado === 'niebla') aNiebla++;
                else if (estado === 'conecta') conectadas++;
                else aMuro++;
            }
            return {
                rotacion: 0,
                puertas: c0,
                conexiones: 0,
                puertasANiebla: aNiebla,
                conectadas: conectadas,
                aMuro: aMuro,
                puntaje: aNiebla * 10 + conectadas * 4 - aMuro * 6
            };
        }
        return mejor;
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
       10. Dificultad cooperativa, probabilidades y rondas
       --------------------------------------------------------- */
    const DIFICULTADES_COOP = {
        facil: {
            id: 'facil',
            etiqueta: 'Fácil',
            peligroInicial: 1,
            peligroMinimo: 0,
            cadaRondasPeligro: 2,
            soloConAmenazas: false,
            probEventoBase: 0.35
        },
        media: {
            id: 'media',
            etiqueta: 'Media',
            peligroInicial: 3,
            peligroMinimo: 1,
            cadaRondasPeligro: 1,
            soloConAmenazas: true,
            probEventoBase: 0.65
        },
        dificil: {
            id: 'dificil',
            etiqueta: 'Difícil',
            peligroInicial: 6,
            peligroMinimo: 4,
            cadaRondasPeligro: 1,
            soloConAmenazas: false,
            probEventoBase: 0.90
        }
    };

    function configDificultadCoop(dificultad) {
        const key = String(dificultad || 'media').toLowerCase();
        return DIFICULTADES_COOP[key] || DIFICULTADES_COOP.media;
    }

    function clampPeligro(valor, minOpcional) {
        const min = Math.max(0, Number(minOpcional) || 0);
        const v = Number(valor);
        if (!isFinite(v)) return min;
        return Math.max(min, Math.min(10, Math.round(v)));
    }

    function bandaPeligroIndex(valor) {
        const v = Math.max(0, Number(valor) || 0);
        for (let i = 0; i < ESCALA_PELIGRO.length; i++) {
            if (v <= ESCALA_PELIGRO[i].hasta) return i;
        }
        return ESCALA_PELIGRO.length - 1;
    }

    function bandaPeligroPorEtiqueta(etiqueta) {
        const norm = String(etiqueta || '').trim().toLowerCase();
        if (!norm) return 0;
        for (let i = 0; i < ESCALA_PELIGRO.length; i++) {
            if (ESCALA_PELIGRO[i].etiqueta.toLowerCase() === norm) return i;
        }
        if (norm === 'critica') return 3;
        return 0;
    }

    const PROB_BASE_LOSETA = {
        sala: {
            facil: { enemy: 0.70, trap: 0.30, treasure: 0.95, furniture: 0.90 },
            media: { enemy: 0.90, trap: 0.50, treasure: 0.85, furniture: 0.75 },
            dificil: { enemy: 0.98, trap: 0.75, treasure: 0.55, furniture: 0.45 }
        },
        pasillo: {
            facil: { enemy: 0.25, trap: 0.20, treasure: 0.25, furniture: 0.20 },
            media: { enemy: 0.35, trap: 0.35, treasure: 0.15, furniture: 0.10 },
            dificil: { enemy: 0.55, trap: 0.50, treasure: 0.08, furniture: 0.05 }
        }
    };

    function clamp01(n, min, max) {
        return Math.max(min, Math.min(max, n));
    }

    function calcularProbabilidadesLoseta(opts) {
        const o = opts || {};
        const esSala = !!o.esSala;
        const esTrono = !!o.esTrono;
        const gameMode = o.gameMode || 'coop';

        if (gameMode === 'competitive') {
            return esSala
                ? { enemy: 0, trap: 0.50, treasure: 0.90, furniture: 0.80 }
                : { enemy: 0, trap: 1 / 3, treasure: 0, furniture: 0 };
        }

        const cfg = configDificultadCoop(o.dificultad);
        const tabla = esSala ? PROB_BASE_LOSETA.sala : PROB_BASE_LOSETA.pasillo;
        const base = tabla[cfg.id] || tabla.media;
        const banda = bandaPeligroIndex(o.peligro != null ? o.peligro : cfg.peligroInicial);

        const hostilOffset = banda * 0.05;
        const botinOffset = banda * (esSala ? 0.04 : 0.03);

        return {
            enemy: esTrono ? 1 : clamp01(base.enemy + hostilOffset, 0, 1),
            trap: clamp01(base.trap + hostilOffset, 0, 0.95),
            treasure: clamp01(base.treasure - botinOffset, esSala ? 0.25 : 0.02, 1),
            furniture: clamp01(base.furniture - botinOffset, esSala ? 0.20 : 0, 1)
        };
    }

    function sortearTokensLoseta(opts) {
        const o = opts || {};
        const rng = o.rng || createRng(o.seed || 'kikin-battles');
        const probs = calcularProbabilidadesLoseta(o);
        return {
            enemy: rng.chance(probs.enemy),
            trap: rng.chance(probs.trap),
            treasure: rng.chance(probs.treasure),
            furniture: rng.chance(probs.furniture),
            probabilidades: probs
        };
    }

    function filtrarEventosPorPeligro(eventos, peligro, usados) {
        const lista = Array.isArray(eventos) ? eventos : [];
        const u = usados || {};
        const pNum = Math.max(0, Number(peligro) || 0);
        const bandaActual = bandaPeligroIndex(pNum);

        return lista.filter(function (ev) {
            if (!ev) return false;
            const copias = Math.max(1, Number(ev.copias) || 1);
            if ((u[ev.num] || 0) >= copias) return false;
            if (ev.peligro === null || ev.peligro === undefined || ev.peligro === '') return true;
            if (typeof ev.peligro === 'number' || !isNaN(Number(ev.peligro))) {
                return pNum >= Number(ev.peligro);
            }
            return bandaActual >= bandaPeligroPorEtiqueta(ev.peligro);
        });
    }

    function avanzarRondaCoop(opts) {
        const o = opts || {};
        const cfg = configDificultadCoop(o.dificultad);
        const rng = o.rng || createRng(o.seed || 'kikin-battles');
        const rondaAnterior = Math.max(1, Number(o.ronda) || 1);
        const rondaNueva = rondaAnterior + 1;
        const peligroAnterior = clampPeligro(
            o.peligro != null ? o.peligro : cfg.peligroInicial,
            cfg.peligroMinimo
        );
        const amenazas = Math.max(0, Number(o.amenazasActivas) || 0);

        let subePeligro = false;
        if (cfg.cadaRondasPeligro <= 1) {
            subePeligro = !cfg.soloConAmenazas || amenazas > 0 || (rondaNueva % 2 === 0);
        } else {
            subePeligro = (rondaNueva % cfg.cadaRondasPeligro === 0);
        }

        const peligroNuevo = clampPeligro(
            peligroAnterior + (subePeligro ? 1 : 0),
            cfg.peligroMinimo
        );
        const banda = bandaPeligroIndex(peligroNuevo);
        const probEvento = clamp01(cfg.probEventoBase + banda * 0.10, 0, 1);

        let evento = null;
        if (rng.chance(probEvento)) {
            const candidatos = filtrarEventosPorPeligro(o.eventos, peligroNuevo, o.usados);
            if (candidatos.length) {
                evento = rng.pick(candidatos);
            }
        }

        return {
            ronda: rondaNueva,
            dificultad: cfg.id,
            peligroAnterior: peligroAnterior,
            peligroNuevo: peligroNuevo,
            nivelPeligro: nivelPeligro(peligroNuevo),
            probEvento: probEvento,
            evento: evento
        };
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
        resumenDelPlan: resumenDelPlan,
        tronoEsPrimerPendiente: tronoEsPrimerPendiente,
        PASILLOS_POR_SALA: PASILLOS_POR_SALA,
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
        DAÑOS_RAPIDOS: DAÑOS_RAPIDOS,
        rotarPuertas: rotarPuertas,
        puntuarRotaciones: puntuarRotaciones,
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
        // Peligro, dificultad y rondas
        nivelPeligro: nivelPeligro,
        DIFICULTADES_COOP: DIFICULTADES_COOP,
        configDificultadCoop: configDificultadCoop,
        clampPeligro: clampPeligro,
        bandaPeligroIndex: bandaPeligroIndex,
        calcularProbabilidadesLoseta: calcularProbabilidadesLoseta,
        sortearTokensLoseta: sortearTokensLoseta,
        filtrarEventosPorPeligro: filtrarEventosPorPeligro,
        avanzarRondaCoop: avanzarRondaCoop
    };

    global.KB = KB;
    if (typeof module !== 'undefined' && module.exports) module.exports = KB;
})(typeof globalThis !== 'undefined' ? globalThis : this);
