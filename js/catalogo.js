/* =============================================================
   Kikin Battles — Catalogo de cartas (carga y validacion)
   -------------------------------------------------------------
   Lee cards_metadata.json (generado desde el Excel por
   tools/sync-cartas.py) y lo normaliza para la app.

   Regla central: la app NO inventa datos. Si a una carta le
   falta un campo obligatorio, la entidad queda marcada como
   incompleta, se reporta como incidencia visible y queda FUERA
   de los sorteos. Nunca se rellena con un valor por defecto.

   Se carga como script clasico (global KBCatalogo) y como
   modulo CommonJS en los tests.
   ============================================================= */
(function (global) {
    'use strict';

    // KB (js/algoritmo.js) puede cargarse despues que este archivo:
    // se resuelve en cada uso para no perder la validacion por orden
    // de carga de los scripts.
    function kb() {
        return global.KB || {};
    }

    const RUTA_CATALOGO_DEFECTO = './cards_metadata.json';

    /* ---------------------------------------------------------
       1. Normalizacion
       --------------------------------------------------------- */
    function texto(v) {
        return (v === null || v === undefined) ? '' : String(v).trim();
    }

    function numero(v, porDefecto) {
        if (v === null || v === undefined || v === '') {
            return (porDefecto === undefined) ? null : porDefecto;
        }
        const n = Number(v);
        return isNaN(n) ? ((porDefecto === undefined) ? null : porDefecto) : n;
    }

    function stringStats(vida, atqMin, atqMax, defensa, cantidad) {
        const f = kb().describirVida;
        let v;
        if (vida === null || vida === undefined) {
            v = '?';
        } else if (typeof f === 'function') {
            v = f(vida, cantidad);
        } else {
            const n = Math.max(1, Number(cantidad) || 1);
            v = (n === 1) ? String(vida) : (vida + ' c/u × ' + n + ' = ' + Math.round(vida * n));
        }
        const fa = kb().describirAtaque;
        let a;
        if (atqMin === null || atqMin === undefined || atqMax === null || atqMax === undefined) {
            a = '?';
        } else if (typeof fa === 'function') {
            a = fa(atqMin, atqMax);
        } else {
            a = (atqMin === atqMax) ? String(atqMin) : atqMin + '-' + atqMax;
        }
        const d = (defensa === null || defensa === undefined) ? '?' : defensa;
        return 'Vida: ' + v + ' | Atq: ' + a + ' | Def: ' + d;
    }

    function vidaTotal(vida, cantidad) {
        const f = kb().vidaTotalPorMiniaturas;
        if (typeof f === 'function') return f(vida, cantidad);
        const v = Number(vida);
        if (!isFinite(v) || v <= 0) return 0;
        return Math.round(v * Math.max(1, Number(cantidad) || 1));
    }

    // Enemigo del JSON -> entidad de la app (stats + campos numericos).
    function enemigoAEntidad(e, issues) {
        const nombre = texto(e.nombre);
        const vida = numero(e.vida);
        const cantidad = Math.max(1, numero(e.cantidad, 1));
        const dmgMin = numero(e.dmgMin);
        const dmgMax = numero(e.dmgMax);
        const defensa = numero(e.defensa);
        const entidad = {
            type: 'Enemigo',
            name: nombre,
            cost: numero(e.puntosDespliegue, 0),
            stats: stringStats(vida, dmgMin, dmgMax, defensa, cantidad),
            img: texto(e.imagen),
            locked: false,
            // Campos extendidos del Excel (los que ya existian).
            category: texto(e.categoria),
            copies: cantidad,
            energy: numero(e.energia),
            move: numero(e.mueve),
            attack: numero(e.ataque),
            dmgMin: dmgMin,
            dmgMax: dmgMax,
            attackType: texto(e.tipoAtaque),
            energyCost: numero(e.costeEnergia),
            atkMod: texto(e.modAtaque) || '—',
            defMod: texto(e.modDefensa) || '—',
            defRating: numero(e.califDefensa),
            effect: texto(e.efecto),
            // Campos numericos nuevos: la app deja de parsear 'stats'.
            // 'vida' es la de CADA miniatura ("Vida (C/U)" del Excel);
            // 'vidaTotal' es vida x cantidad.
            vida: vida,
            vidaTotal: vidaTotal(vida, cantidad),
            defensa: defensa,
            puntosDespliegue: numero(e.puntosDespliegue, 0),
            // Se completa con el catalogado (ver normalizeCardsCatalog).
            incompleto: false
        };
        const algoritmo = kb();
        if (!algoritmo.esEnemigoUsable) {
            return entidad;
        }
        // La entidad de la app usa 'name'; el validador del algoritmo
        // usa 'nombre'. Se le pasa un probe con la forma del dato crudo
        // para reutilizar la misma regla sin cambiar el contrato.
        const probe = {
            nombre: nombre,
            vida: vida,
            dmgMin: dmgMin,
            dmgMax: dmgMax,
            defensa: defensa
        };
        if (!algoritmo.esEnemigoUsable(probe)) {
            entidad.incompleto = true;
            issues.push({
                nivel: 'error',
                tipo: 'enemigo',
                nombre: nombre,
                mensaje: 'Faltan datos de combate en el Excel (' +
                    algoritmo.CAMPOS_ENEMIGO_OBLIGATORIOS.join(', ') + '). La carta queda fuera del sorteo.'
            });
        }
        return entidad;
    }

    function itemAEntidad(it, tipo, issues) {
        const nombre = texto(it.nombre);
        const entidad = {
            type: tipo,
            name: nombre,
            cost: numero(it.puntosDespliegue, 0),
            stats: stringStats(numero(it.vida), numero(it.dmgMin), numero(it.dmgMax), numero(it.defensa)),
            img: texto(it.imagen),
            locked: false,
            categoria: texto(it.categoria) || tipo,
            descripcion: texto(it.descripcion),
            // Efectos numericos (los que la app aplica de verdad).
            oro: numero(it.oro, 0),
            ap: numero(it.ap, 0),
            peligro: numero(it.peligro, 0),
            bonoDef: numero(it.bonoDef, 0),
            bonoAtq: numero(it.bonoAtq, 0),
            bonoVida: numero(it.bonoVida, 0),
            bonoMov: numero(it.bonoMov, 0),
            puntosDespliegue: numero(it.puntosDespliegue, 0),
            // El flag 'completo' viene del Excel: una carta sin datos queda fuera
            // del mercado y se reporta como aviso.
            completo: it.completo !== false
        };
        if (!nombre) {
            entidad.completo = false;
            issues.push({
                nivel: 'error',
                tipo: tipo.toLowerCase(),
                nombre: '(sin nombre)',
                mensaje: 'Fila sin nombre en el Excel: se ignora.'
            });
        } else if (entidad.completo === false) {
            issues.push({
                nivel: 'aviso',
                tipo: tipo.toLowerCase(),
                nombre: nombre,
                mensaje: 'La carta no tiene datos de juego en el Excel: queda fuera del mercado.'
            });
        }
        return entidad;
    }

    function heroeAEntidad(h) {
        const nombre = texto(h.nombre);
        const vida = numero(h.vida);
        const cantidad = Math.max(1, numero(h.cantidad, 1));
        const dmgMin = numero(h.dmgMin);
        const dmgMax = numero(h.dmgMax);
        const defensa = numero(h.defensa);
        return {
            type: 'Héroe',
            name: nombre,
            categoria: texto(h.categoria),
            cantidad: cantidad,
            vida: vida,
            vidaTotal: vidaTotal(vida, cantidad),
            stats: stringStats(vida, dmgMin, dmgMax, defensa, cantidad),
            ataque: numero(h.ataque),
            dmgMin: dmgMin,
            dmgMax: dmgMax,
            defensa: defensa,
            califDefensa: numero(h.califDefensa),
            energia: numero(h.energia),
            mueve: numero(h.mueve),
            costeEnergia: numero(h.costeEnergia),
            puntosDespliegue: numero(h.puntosDespliegue, 0),
            ponderado: numero(h.ponderado),
            efecto: texto(h.efecto),
            slotsHabilidades: numero(h.slotsHabilidades, 1),
            slotsEquipos: numero(h.slotsEquipos, 1),
            imagen: texto(h.imagen),
            descripcion: texto(h.efecto)
        };
    }

    function normalizeCardsCatalog(raw) {
        const out = {
            meta: {},
            enemigos: [],
            equipo: [],
            habilidades: [],
            heroes: [],
            mobiliario: [],
            misiones: [],
            eventos: [],
            issues: []
        };
        if (!raw || typeof raw !== 'object') {
            out.issues.push({
                nivel: 'error',
                tipo: 'catalogo',
                nombre: '-',
                mensaje: 'No se pudo leer el catalogo de cartas (cards_metadata.json). Se usan los datos de respaldo.'
            });
            return out;
        }

        out.meta = raw.meta || {};
        const lista = function (v) { return Array.isArray(v) ? v : []; };

        const enemigosRaw = lista(raw.enemigos);
        for (let i = 0; i < enemigosRaw.length; i++) {
            const ent = enemigoAEntidad(enemigosRaw[i], out.issues);
            if (ent.name) out.enemigos.push(ent);
        }

        const equipoRaw = lista(raw.equipo);
        for (let i = 0; i < equipoRaw.length; i++) {
            const ent = itemAEntidad(equipoRaw[i], 'Equipo', out.issues);
            if (ent.name) out.equipo.push(ent);
        }

        const habRaw = lista(raw.habilidades);
        for (let i = 0; i < habRaw.length; i++) {
            const ent = itemAEntidad(habRaw[i], 'Habilidad', out.issues);
            if (ent.name) out.habilidades.push(ent);
        }

        // Héroes: referencia del Excel (puntos de despliegue y slots de equipo/habilidad).
        const heroeRaw = lista(raw.heroes);
        for (let i = 0; i < heroeRaw.length; i++) {
            const ent = heroeAEntidad(heroeRaw[i]);
            if (ent.name) out.heroes.push(ent);
        }

        const mobRaw = lista(raw.mobiliario);
        for (let i = 0; i < mobRaw.length; i++) {
            const ent = itemAEntidad(mobRaw[i], 'Mobiliario', out.issues);
            if (ent.name) out.mobiliario.push(ent);
        }

        const misRaw = lista(raw.misiones);
        for (let i = 0; i < misRaw.length; i++) {
            const m = misRaw[i];
            const num = numero(m.num, null);
            if (num === null) continue;
            out.misiones.push({ num: num, texto: texto(m.texto) });
        }

        const evRaw = lista(raw.eventos);
        for (let i = 0; i < evRaw.length; i++) {
            const ev = evRaw[i];
            const num = numero(ev.num, null);
            if (num === null) continue;
            out.eventos.push({
                num: num,
                copias: numero(ev.copias, 1),
                texto: texto(ev.texto),
                enemigo: texto(ev.enemigo),
                efecto: texto(ev.efecto),
                peligro: (ev.peligro !== null && ev.peligro !== undefined && ev.peligro !== '') ? ev.peligro : null
            });
        }

        if (!out.enemigos.length) {
            out.issues.push({
                nivel: 'error',
                tipo: 'catalogo',
                nombre: '-',
                mensaje: 'El catalogo no tiene enemigos: el generador no puede llenar la mazmorra.'
            });
        }

        return out;
    }

    /* ---------------------------------------------------------
       2. Aplicacion sobre el estado de la app
       --------------------------------------------------------- */
    function aplicarCatalogo(state, catalog) {
        if (!state || !catalog) return;
        state.cardsCatalog = catalog;

        // Enemigos: se reemplazan los del respaldo con los del Excel.
        // Se preservan las ediciones a mano del DM (por nombre).
        const previos = Array.isArray(state.customEntities) ? state.customEntities : [];
        const porNombre = {};
        for (let i = 0; i < previos.length; i++) {
            if (previos[i] && previos[i].name) porNombre[previos[i].name.toLowerCase()] = previos[i];
        }

        const entidades = [];
        for (let i = 0; i < catalog.enemigos.length; i++) {
            const nuevo = catalog.enemigos[i];
            const previo = porNombre[nuevo.name.toLowerCase()];
            if (previo && previo.editadoManualmente) {
                entidades.push(previo);
            } else {
                entidades.push(nuevo);
            }
        }
        state.customEntities = entidades;

        if (catalog.misiones && catalog.misiones.length) {
            state.misiones = catalog.misiones;
        }
        if (catalog.eventos && catalog.eventos.length) {
            state.eventos = catalog.eventos;
        }
    }

    /* ---------------------------------------------------------
       3. Carga por red (mismo patron que tiles_metadata.json)
       --------------------------------------------------------- */
    function fetchCardsCatalog(url) {
        const ruta = url || RUTA_CATALOGO_DEFECTO;
        return fetch(ruta + (ruta.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now())
            .then(function (res) {
                if (!res.ok) throw new Error('No se pudo cargar ' + ruta);
                return res.json();
            })
            .then(function (json) {
                return normalizeCardsCatalog(json);
            });
    }

    const KBCatalogo = {
        RUTA_CATALOGO_DEFECTO: RUTA_CATALOGO_DEFECTO,
        normalizeCardsCatalog: normalizeCardsCatalog,
        enemigoAEntidad: enemigoAEntidad,
        itemAEntidad: itemAEntidad,
        aplicarCatalogo: aplicarCatalogo,
        fetchCardsCatalog: fetchCardsCatalog,
        texto: texto,
        numero: numero,
        stringStats: stringStats
    };

    global.KBCatalogo = KBCatalogo;
    if (typeof module !== 'undefined' && module.exports) module.exports = KBCatalogo;
})(typeof globalThis !== 'undefined' ? globalThis : this);
