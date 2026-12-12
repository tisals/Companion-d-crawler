/* =============================================================
   Kikin Battles — Suite de tests del núcleo de algoritmo
   -------------------------------------------------------------
   Runner: `node tools/test-algoritmo.mjs` (Node >= 18, sin dependencias).

   Cubre S13 (algoritmo determinista, testeable y separado de la UI) y la
   garantia anti-alucinacion de S12:
     - RNG sembrado y reproducible
     - plan de expedicion (sala/pasillo alternados + sala del trono)
     - jefe de mision obligatorio en la sala 5
     - no repeticion de enemigos dentro de la expedicion
     - copias de cuadrilla con vida individual
     - dano derivado de la carta
     - botin sin repeticion
     - rotacion de mercado (3-5 por categoria, sin inventar cartas)
     - presupuesto de despliegue por cantidad de jugadores
     - escala de peligro
     - catalogo sin datos inventados + preservacion de ediciones manuales

   Los modulos son CommonJS y este archivo es ESM: se cargan con
   createRequire, en este orden (algoritmo.js publica global.KB y
   catalogo.js lo consume).
   ============================================================= */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const KB = require('../js/algoritmo.js');
const KBCatalogo = require('../js/catalogo.js');

/* -------------------------------------------------------------
   Mini harness de asserts (sin dependencias)
   ------------------------------------------------------------- */
const tests = [];

function test(nombre, fn) {
    tests.push({ nombre, fn });
}

function run() {
    let ok = 0;
    const fallos = [];

    console.log('Kikin Battles — tests del nucleo de algoritmo');
    console.log('='.repeat(60));

    for (const t of tests) {
        try {
            t.fn();
            ok++;
            console.log('OK    ' + t.nombre);
        } catch (err) {
            fallos.push({ nombre: t.nombre, err });
            console.log('FAIL  ' + t.nombre);
            console.log('      ' + (err && err.message ? err.message : String(err)));
        }
    }

    console.log('='.repeat(60));
    console.log(ok + ' de ' + tests.length + ' tests OK');
    if (fallos.length) {
        console.log(fallos.length + ' fallo(s):');
        for (const f of fallos) console.log('  - ' + f.nombre);
        process.exitCode = 1;
        return false;
    }
    console.log('Todo OK.');
    return true;
}

/* -------------------------------------------------------------
   Fixtures
   ------------------------------------------------------------- */
function enemigo(nombre, categoria, vida, dmgMin, dmgMax, defensa) {
    return {
        nombre,
        categoria,
        vida,
        dmgMin,
        dmgMax,
        defensa,
        cantidad: 1
    };
}

const ENEMIGOS = [
    enemigo('Jefe Cthulhu', 'Jefe', 120, 25, 35, 4),
    enemigo('Principal Elementales', 'Principal', 42, 22, 28, 4),
    enemigo('Principal Pictal', 'Principal', 26, 15, 19, 0),
    enemigo('Secundario Slime', 'Secundario', 20, 4, 6, 1),
    enemigo('Secundario Murcielago', 'Secundario', 15, 3, 5, 0)
];

/* -------------------------------------------------------------
   1. RNG determinista
   ------------------------------------------------------------- */
test('1. RNG determinista: createRng("x") dos veces => misma secuencia', () => {
    const a = KB.createRng('x');
    const b = KB.createRng('x');

    const seqA = [a.next(), a.next(), a.next(), a.next(), a.next()];
    const seqB = [b.next(), b.next(), b.next(), b.next(), b.next()];

    assert.equal(a.seed, b.seed);
    assert.deepEqual(seqA, seqB);
    for (const v of seqA) {
        assert.ok(v >= 0 && v < 1, 'el RNG debe devolver floats en [0,1)');
    }
});

test('1b. RNG determinista: semillas distintas => secuencias distintas', () => {
    const a = KB.createRng('semilla-a');
    const b = KB.createRng('semilla-b');
    assert.notEqual(a.seed, b.seed);

    const seqA = [];
    const seqB = [];
    for (let i = 0; i < 8; i++) {
        seqA.push(a.next());
        seqB.push(b.next());
    }
    assert.notDeepEqual(seqA, seqB);
});

/* -------------------------------------------------------------
   2. Plan de expedicion
   ------------------------------------------------------------- */
test('2. buildExpeditionPlan({salas:5}) => 13 slots, 5 salas + 8 pasillos, ultimo es trono', () => {
    const plan = KB.buildExpeditionPlan({ salas: 5 });

    assert.equal(plan.length, 13, '5 salas + 8 pasillos = 13 slots');

    const tipos = plan.map(s => s.tipo);
    assert.equal(tipos[0], 'sala', 'empieza en sala');
    assert.equal(tipos[tipos.length - 1], 'sala', 'termina en sala');

    const tronos = plan.filter(s => s.esTrono);
    assert.equal(tronos.length, 1, 'hay exactamente un slot de trono');
    assert.equal(plan[plan.length - 1].esTrono, true, 'el ultimo slot es el trono');

    const salas = plan.filter(s => s.tipo === 'sala');
    assert.equal(salas.length, 5);
    assert.equal(plan.filter(s => s.tipo === 'pasillo').length, 8);

    // Nunca hay mas de 2 pasillos seguidos: el plan no cae en rachas de
    // pasillos sin sala (S4).
    let racha = 0;
    let maxRacha = 0;
    for (const s of plan) {
        if (s.tipo === 'pasillo') {
            racha++;
            if (racha > maxRacha) maxRacha = racha;
        } else {
            racha = 0;
        }
    }
    assert.ok(maxRacha <= 2, 'nunca hay mas de 2 pasillos seguidos (maximo ' + maxRacha + ')');

    // Entre dos salas hay exactamente 2 pasillos.
    for (let i = 1; i < salas.length; i++) {
        const idx = plan.indexOf(salas[i]);
        assert.equal(plan[idx - 1].tipo, 'pasillo', 'el pasillo intermedio no se repite');
        assert.equal(plan[idx - 2].tipo, 'pasillo');
        assert.equal(plan[idx - 3].tipo, 'sala', 'la sala anterior esta 2 pasillos antes');
    }

    // The throne room is the last room of the expedition.
    assert.equal(salas[salas.length - 1].esTrono, true);
    assert.equal(salas[salas.length - 1].numeroSala, 5);
    for (let i = 0; i < salas.length - 1; i++) {
        assert.equal(salas[i].esTrono, false, 'solo la ultima sala es trono');
    }
});

test('2b. buildExpeditionPlan: patron valido para 1..8 salas', () => {
    const k = KB.PASILLOS_POR_SALA;
    for (let salas = 1; salas <= 8; salas++) {
        const plan = KB.buildExpeditionPlan({ salas });
        assert.equal(plan.length, salas + k * (salas - 1), 'slots para ' + salas + ' salas');
        assert.equal(plan[0].tipo, 'sala');
        assert.equal(plan[plan.length - 1].tipo, 'sala');
        assert.equal(plan[plan.length - 1].esTrono, true);
        assert.equal(plan.filter(s => s.tipo === 'sala').length, salas);
        assert.equal(plan.filter(s => s.tipo === 'pasillo').length, k * (salas - 1));
        assert.equal(plan.filter(s => s.esTrono).length, 1, 'un solo slot de trono');
    }
});

test('2c. resumenDelPlan: cuenta salas, pasillos, trono pendiente y siguiente slot', () => {
    const plan = KB.buildExpeditionPlan({ salas: 5 });
    const r = KB.resumenDelPlan(plan);

    assert.equal(r.slots, 13);
    assert.equal(r.salas, 5);
    assert.equal(r.pasillos, 8);
    assert.equal(r.trono.tipo, 'sala', 'el trono esta pendiente al empezar');
    assert.equal(r.siguiente.tipo, 'sala', 'el primer slot es una sala');
    assert.equal(r.siguiente.numeroSala, 1);

    // Al completar la primera sala, el siguiente slot es un pasillo.
    plan[0].completado = true;
    const r2 = KB.resumenDelPlan(plan);
    assert.equal(r2.siguiente.tipo, 'pasillo');
    assert.equal(r2.trono.esTrono, true);
});

test('2d. buildExpeditionPlan por defecto: 4 salas (la del trono es la ultima) + 2 pasillos', () => {
    const plan = KB.buildExpeditionPlan();

    assert.equal(plan.length, 10, '4 salas + 6 pasillos = 10 slots');
    assert.equal(plan.filter(s => s.tipo === 'sala').length, 4);
    assert.equal(plan.filter(s => s.tipo === 'pasillo').length, 6);
    assert.equal(plan[plan.length - 1].esTrono, true, 'la ultima sala es la del trono');
    assert.equal(plan.filter(s => s.tipo === 'sala').slice(-1)[0].numeroSala, 4);
    // Cuatro salas es lo que entra siempre en la mesa 6x6: con cinco, el 2x2
    // de la sala del trono se quedaba sin sitio (S4).
});

/* -------------------------------------------------------------
   2e. tronoEsPrimerPendiente: el objetivo no sale de primera
   ------------------------------------------------------------- */
test('2e. tronoEsPrimerPendiente: detecta cuando el trono quedo como primer paso', () => {
    const plan = KB.buildExpeditionPlan({ salas: 4 });
    assert.equal(KB.tronoEsPrimerPendiente(plan), false,
        'en un plan nuevo el trono NO es el primer paso');

    // Partida empezada: todo el plan cumplido menos el trono (pasó en una
    // partida migrada) => el trono quedaría como primer paso: hay que detectarlo.
    plan.forEach(s => { s.completado = true; });
    plan[plan.length - 1].completado = false;
    assert.equal(KB.tronoEsPrimerPendiente(plan), true,
        'el trono como único pendiente SÍ es el primer paso');

    // Si queda algo pendiente antes, no hace falta re-armar el camino.
    plan[0].completado = false;
    assert.equal(KB.tronoEsPrimerPendiente(plan), false,
        'con una sala pendiente antes, el trono no es el primer paso');

    // El trono ya cumplido: nunca es el primer paso.
    const plan2 = KB.buildExpeditionPlan({ salas: 4 });
    plan2.forEach(s => { s.completado = true; });
    assert.equal(KB.tronoEsPrimerPendiente(plan2), false,
        'el trono cumplido no es el primer paso');
});

/* -------------------------------------------------------------
   3. slotDeSala
   ------------------------------------------------------------- */
test('3. slotDeSala(plan, 3) => 3ra sala; slotDeSala(plan, 5) => sala del trono', () => {
    const plan = KB.buildExpeditionPlan({ salas: 5 });

    const s3 = KB.slotDeSala(plan, 3);
    assert.ok(s3, 'la sala 3 existe en el plan');
    assert.equal(s3.tipo, 'sala');
    assert.equal(s3.numeroSala, 3);
    assert.equal(s3.esTrono, false);

    const s5 = KB.slotDeSala(plan, 5);
    assert.ok(s5, 'la sala 5 existe en el plan');
    assert.equal(s5.tipo, 'sala');
    assert.equal(s5.numeroSala, 5);
    assert.equal(s5.esTrono, true);
    assert.equal(s5, plan[plan.length - 1], 'la sala 5 es el ultimo slot del plan');

    assert.equal(KB.slotDeSala(plan, 6), null, 'una sala inexistente devuelve null');
});

/* -------------------------------------------------------------
   4. selectEnemigoParaSlot
   ------------------------------------------------------------- */
test('4a. slot de trono + jefe de mision => devuelve exactamente ese jefe', () => {
    const res = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: true },
        enemigos: ENEMIGOS,
        jefeMision: 'Jefe Cthulhu',
        rng: KB.createRng('trono')
    });

    assert.ok(res, 'el trono siempre tiene enemigo');
    assert.equal(res.enemigo.nombre, 'Jefe Cthulhu');
    assert.equal(res.forzado, true);
});

test('4b. slot de sala => devuelve un enemigo Principal', () => {
    const res = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: false },
        enemigos: ENEMIGOS,
        rng: KB.createRng('sala')
    });

    assert.ok(res, 'la sala tiene enemigo');
    assert.equal(res.categoria, 'Principal');
    assert.equal(res.enemigo.categoria, 'Principal');
});

test('4c. slot de pasillo => devuelve un enemigo Secundario', () => {
    const res = KB.selectEnemigoParaSlot({
        slot: { tipo: 'pasillo', esTrono: false },
        enemigos: ENEMIGOS,
        rng: KB.createRng('pasillo')
    });

    assert.ok(res, 'el pasillo tiene enemigo');
    assert.equal(res.categoria, 'Secundario');
    assert.equal(res.enemigo.categoria, 'Secundario');
});

test('4d. no devuelve un enemigo ya usado', () => {
    const usados = ['Principal Elementales'];

    const res = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: false },
        enemigos: ENEMIGOS,
        usados: usados,
        rng: KB.createRng('sala')
    });

    assert.ok(res);
    assert.notEqual(res.enemigo.nombre, 'Principal Elementales');
    assert.equal(res.enemigo.categoria, 'Principal');

    const pasillo = KB.selectEnemigoParaSlot({
        slot: { tipo: 'pasillo' },
        enemigos: ENEMIGOS,
        usados: ['Secundario Slime'],
        rng: KB.createRng('pasillo')
    });
    assert.ok(pasillo);
    assert.notEqual(pasillo.enemigo.nombre, 'Secundario Slime');
});

test('4e. sin enemigos usables => null (no inventa enemigos)', () => {
    const rotos = [
        { nombre: 'Roto', categoria: 'Principal', dmgMin: 5, dmgMax: 9, defensa: 1 },
        { nombre: 'Tambien Roto', categoria: 'Secundario', vida: 10, dmgMin: 2, defensa: 1 }
    ];

    const res = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: false },
        enemigos: rotos,
        rng: KB.createRng('vacio')
    });
    assert.equal(res, null, 'no hay enemigo usable => null');

    const sinLista = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: false },
        enemigos: [],
        rng: KB.createRng('vacio')
    });
    assert.equal(sinLista, null);

    const tronoSinJefe = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: true },
        enemigos: ENEMIGOS,
        rng: KB.createRng('trono')
    });
    assert.equal(tronoSinJefe, null, 'el trono sin jefe de mision devuelve null');
});

/* -------------------------------------------------------------
   5. esEnemigoUsable
   ------------------------------------------------------------- */
test('5. esEnemigoUsable false si falta vida/dmgMin/dmgMax/defensa', () => {
    const completo = { nombre: 'Completo', vida: 10, dmgMin: 1, dmgMax: 2, defensa: 1 };
    assert.equal(KB.esEnemigoUsable(completo), true);

    assert.equal(KB.esEnemigoUsable(Object.assign({}, completo, { vida: undefined })), false);
    assert.equal(KB.esEnemigoUsable(Object.assign({}, completo, { dmgMin: undefined })), false);
    assert.equal(KB.esEnemigoUsable(Object.assign({}, completo, { dmgMax: null })), false);
    assert.equal(KB.esEnemigoUsable(Object.assign({}, completo, { defensa: '' })), false);
    assert.equal(KB.esEnemigoUsable({ nombre: 'Sin datos' }), false);
    assert.equal(KB.esEnemigoUsable(null), false);
});

test('5b. enemigo incompleto queda fuera del sorteo', () => {
    const enemigos = [
        { nombre: 'Roto', categoria: 'Principal', dmgMin: 5, dmgMax: 9, defensa: 1 },
        enemigo('Secundario Slime', 'Secundario', 20, 4, 6, 1)
    ];

    const res = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: false },
        enemigos: enemigos,
        rng: KB.createRng('sorteo')
    });

    assert.ok(res);
    assert.notEqual(res.enemigo.nombre, 'Roto', 'el enemigo sin datos no entra al azar');
});

/* -------------------------------------------------------------
   6. spawnCopias
   ------------------------------------------------------------- */
test('6. spawnCopias: 2 copias de Elementales, cada una con vida 42', () => {
    const copias = KB.spawnCopias({
        nombre: 'Elementales',
        cantidad: 2,
        vida: 42,
        dmgMin: 22,
        dmgMax: 28,
        defensa: 4
    });

    assert.equal(copias.length, 2, 'una entrada por copia');
    for (const c of copias) {
        assert.equal(c.vida, 42, 'la vida de la copia es la de la carta');
        assert.equal(c.vidaMax, 42);
        assert.equal(c.alive, true);
        assert.equal(c.nombre, 'Elementales');
        assert.equal(c.atqMin, 22);
        assert.equal(c.atqMax, 28);
        assert.equal(c.defensa, 4);
    }
    assert.notEqual(copias[0].uid, copias[1].uid, 'cada copia tiene su propio uid');
    assert.equal(KB.quedanVivas(copias), 2);
});

/* -------------------------------------------------------------
   7. aplicarDanoACopia
   ------------------------------------------------------------- */
test('7. aplicarDanoACopia: 12 de dano deja 30 de vida y el grupo sigue vivo', () => {
    const copias = KB.spawnCopias({
        nombre: 'Elementales',
        cantidad: 2,
        vida: 42,
        dmgMin: 22,
        dmgMax: 28,
        defensa: 4
    });

    const res = KB.aplicarDanoACopia(copias, copias[0].uid, 12);

    assert.ok(res.copia, 'la copia golpeada se devuelve');
    assert.equal(res.copia.vida, 30);
    assert.equal(res.copia.alive, true);
    assert.equal(res.grupoVivo, true);
    assert.equal(res.derrotada, false);
    assert.equal(KB.quedanVivas(copias), 2, 'la otra copia sigue viva');
});

test('7b. al matar la ultima copia => derrotada:true', () => {
    const copias = KB.spawnCopias({
        nombre: 'Elementales',
        cantidad: 2,
        vida: 42,
        dmgMin: 22,
        dmgMax: 28,
        defensa: 4
    });

    const primera = KB.aplicarDanoACopia(copias, copias[0].uid, 42);
    assert.equal(primera.copia.vida, 0);
    assert.equal(primera.copia.alive, false);
    assert.equal(primera.grupoVivo, true, 'la segunda copia sigue viva');
    assert.equal(primera.derrotada, false);
    assert.equal(KB.quedanVivas(copias), 1);

    const segunda = KB.aplicarDanoACopia(copias, copias[1].uid, 42);
    assert.equal(segunda.copia.vida, 0);
    assert.equal(segunda.copia.alive, false);
    assert.equal(segunda.grupoVivo, false);
    assert.equal(segunda.derrotada, true, 'al morir la ultima copia el grupo cae');
    assert.equal(KB.quedanVivas(copias), 0);
});

test('7c. aplicarDanoACopia: la vida nunca queda negativa', () => {
    const copias = KB.spawnCopias({
        nombre: 'Elementales',
        cantidad: 1,
        vida: 42,
        dmgMin: 22,
        dmgMax: 28,
        defensa: 4
    });

    const res = KB.aplicarDanoACopia(copias, copias[0].uid, 999);
    assert.equal(res.copia.vida, 0);
    assert.equal(res.copia.alive, false);
    assert.equal(res.derrotada, true);
});

/* -------------------------------------------------------------
   8. quickDamageOptions
   ------------------------------------------------------------- */
test('8. quickDamageOptions devuelve valores FIJOS: -1, -5, -10 y -20', () => {
    const ops = KB.quickDamageOptions({ dmgMin: 22, dmgMax: 28 });

    assert.deepEqual(ops.map(o => o.etiqueta), ['-1', '-5', '-10', '-20'],
        'los botones de dano son valores fijos, no el rango de la carta');
    assert.deepEqual(ops.map(o => o.cantidad), [1, 5, 10, 20]);

    // El rango de la carta del enemigo NO aparece en los botones.
    assert.ok(!ops.some(o => o.etiqueta === '-22'), 'el minimo de la carta no es un boton');
    assert.ok(!ops.some(o => o.etiqueta === '-28'), 'el maximo de la carta no es un boton');
});

test('8b. quickDamageOptions no repite etiquetas (caso dmgMin = dmgMax = 10)', () => {
    const ops = KB.quickDamageOptions({ dmgMin: 10, dmgMax: 10 });
    const etiquetas = ops.map(o => o.etiqueta);

    assert.deepEqual(etiquetas, ['-1', '-5', '-10', '-20']);
    assert.equal(new Set(etiquetas).size, etiquetas.length, 'ninguna etiqueta se repite');
});

test('8c. rotarPuertas: 90 grados gira las puertas en sentido horario', () => {
    assert.deepEqual(KB.rotarPuertas(['N', 'S'], 0), ['N', 'S']);
    assert.deepEqual(KB.rotarPuertas(['N', 'S'], 90), ['E', 'O']);
    assert.deepEqual(KB.rotarPuertas(['N', 'S'], 180), ['S', 'N']);
    assert.deepEqual(KB.rotarPuertas(['N', 'S'], 270), ['O', 'E']);
    assert.deepEqual(KB.rotarPuertas(['N', 'E', 'O'], 90), ['E', 'S', 'N']);
});

/* -------------------------------------------------------------
   8d. puntuarRotaciones: la rotacion que no cierra la mazmorra
   ------------------------------------------------------------- */
test('8d. puntuarRotaciones: conecta con la entrada y deja puertas hacia la niebla', () => {
    // Loseta en T con puertas al norte, sur y este. Entra por el norte.
    // La rotacion 0 ya tiene puerta norte: gana.
    const r0 = KB.puntuarRotaciones({
        doors: ['N', 'S', 'E'],
        incomingDirs: ['N'],
        vecinos: { N: 'conecta', S: 'niebla', E: 'niebla', O: 'niebla' }
    });
    assert.equal(r0.rotacion, 0);
    assert.equal(r0.conexiones, 1);
    assert.ok(r0.puertasANiebla >= 2, 'deja el camino abierto hacia la niebla');
});

test('8e. puntuarRotaciones: sin entrada valida gana la que mas puertas deja a la niebla', () => {
    // Loseta recta E-O. Entra por el norte: la rotacion 90 (N-S) es la que
    // conecta de verdad. La rotacion 0 no conecta con nadie.
    const r = KB.puntuarRotaciones({
        doors: ['E', 'O'],
        incomingDirs: ['N'],
        vecinos: { N: 'conecta', S: 'niebla', E: 'niebla', O: 'niebla' }
    });
    assert.equal(r.rotacion, 90, 'la puerta queda mirando al norte, donde viene el camino');
    assert.equal(r.conexiones, 1);
    assert.ok(r.puertas.indexOf('N') >= 0);
});

test('8f. puntuarRotaciones: penaliza las puertas que quedan mirando a un muro', () => {
    // Dos rotaciones conectan; la que ademas abre hacia la niebla gana.
    const r = KB.puntuarRotaciones({
        doors: ['N', 'S', 'E'],
        incomingDirs: ['N'],
        vecinos: { N: 'conecta', S: 'niebla', E: 'niebla', O: 'muro' }
    });
    assert.ok(r.puertasANiebla >= 2);
    assert.ok(r.aMuro <= 1, 'no abre puertas contra muros si puede evitarlo');
});

test('8g. puntuarRotaciones: sin entrada devuelve la rotacion 0', () => {
    const r = KB.puntuarRotaciones({
        doors: ['N', 'S'],
        incomingDirs: [],
        vecinos: { N: 'niebla', S: 'niebla', E: 'niebla', O: 'niebla' }
    });
    assert.equal(r.rotacion, 0);
    assert.equal(r.conexiones, 0);
});

/* -------------------------------------------------------------
   9. escalarVida
   ------------------------------------------------------------- */
test('9. escalarVida(120, 2, true)=145 y escalarVida(120, 2, false)=120', () => {
    assert.equal(KB.escalarVida(120, 2, true), 145);
    assert.equal(KB.escalarVida(120, 2, false), 120);
    assert.equal(KB.escalarVida(120, 1, true), 120, 'con 1 jugador no hay delta');
    assert.equal(KB.escalarVida(120, 3, true), 170, 'con 3 jugadores el delta es 2x25');
});

/* -------------------------------------------------------------
   10. pickBotin
   ------------------------------------------------------------- */
test('10. pickBotin: con 2 de 3 items usados devuelve el tercero', () => {
    const catalogo = [
        { nombre: 'Armero en Ruinas' },
        { nombre: 'Cofre de Oro' },
        { nombre: 'Pergamino Antiguo' }
    ];
    const usados = ['Armero en Ruinas', 'Cofre de Oro'];

    const elegido = KB.pickBotin(catalogo, usados, KB.createRng('botin'));
    assert.ok(elegido);
    assert.equal(elegido.nombre, 'Pergamino Antiguo');

    const segundo = KB.pickBotin(catalogo, usados.concat(['Pergamino Antiguo']), KB.createRng('botin'));
    assert.equal(segundo, null, 'sin items libres no se inventa botin');
});

/* -------------------------------------------------------------
   11. construirRotacionMercado
   ------------------------------------------------------------- */
test('11. construirRotacionMercado: 3-5 por categoria y determinista', () => {
    const equipo = [];
    const habilidades = [];
    for (let i = 1; i <= 8; i++) {
        equipo.push({ nombre: 'Equipo ' + i, puntosDespliegue: i });
        habilidades.push({ nombre: 'Habilidad ' + i, puntosDespliegue: i });
    }

    const rot1 = KB.construirRotacionMercado({ equipo, habilidades, seed: 'mercado-1' });

    assert.ok(rot1.equipo.length >= 3 && rot1.equipo.length <= 5,
        'el mercado expone 3 a 5 cartas de equipo (obtuvo ' + rot1.equipo.length + ')');
    assert.ok(rot1.habilidades.length >= 3 && rot1.habilidades.length <= 5,
        'el mercado expone 3 a 5 habilidades (obtuvo ' + rot1.habilidades.length + ')');

    const nombresEquipo = equipo.map(e => e.nombre);
    for (const e of rot1.equipo) {
        assert.ok(nombresEquipo.includes(e.nombre), 'el mercado no inventa cartas de equipo');
    }
    const nombresHabilidades = habilidades.map(h => h.nombre);
    for (const h of rot1.habilidades) {
        assert.ok(nombresHabilidades.includes(h.nombre), 'el mercado no inventa habilidades');
    }

    const rot2 = KB.construirRotacionMercado({ equipo, habilidades, seed: 'mercado-1' });
    assert.deepEqual(rot1.equipo.map(e => e.nombre), rot2.equipo.map(e => e.nombre),
        'misma semilla => misma rotacion de equipo');
    assert.deepEqual(rot1.habilidades.map(h => h.nombre), rot2.habilidades.map(h => h.nombre),
        'misma semilla => misma rotacion de habilidades');
});

/* -------------------------------------------------------------
   11b. construirRotacionMercado con la forma REAL del catalogo
   (las entidades usan 'name', no 'nombre')
   ------------------------------------------------------------- */
test('11b. construirRotacionMercado acepta entidades con name (forma del catalogo)', () => {
    const equipo = [];
    const habilidades = [];
    for (let i = 1; i <= 11; i++) {
        equipo.push({ type: 'Equipo', name: 'Equipo ' + i, oro: 25, puntosDespliegue: 1 });
        habilidades.push({ type: 'Habilidad', name: 'Habilidad ' + i, oro: 10, puntosDespliegue: 1 });
    }
    const rot = KB.construirRotacionMercado({ equipo, habilidades, seed: 'catalogo-1' });
    assert.ok(rot.equipo.length >= 3 && rot.equipo.length <= 5,
        'con entidades del catalogo el mercado expone 3 a 5 de equipo (obtuvo ' + rot.equipo.length + ')');
    assert.ok(rot.habilidades.length >= 3 && rot.habilidades.length <= 5,
        'con entidades del catalogo el mercado expone 3 a 5 de habilidades (obtuvo ' + rot.habilidades.length + ')');
    for (const e of rot.equipo) {
        assert.ok(equipo.some(x => x.name === e.name), 'la rotacion usa cartas de equipo reales');
    }
});

/* -------------------------------------------------------------
   10b. pickBotin con la forma REAL del catalogo ('name')
   ------------------------------------------------------------- */
test('10b. pickBotin acepta entidades con name y no repite hallazgos', () => {
    const catalogo = [
        { type: 'Mobiliario', name: 'Armero en Ruinas', oro: 15, bonoDef: 5 },
        { type: 'Mobiliario', name: 'Altar Oscuro', oro: 30, peligro: 1 }
    ];
    const elegido = KB.pickBotin(catalogo, [], KB.createRng('mob'));
    assert.ok(elegido, 'devuelve un hallazgo');
    assert.ok(catalogo.some(x => x.name === elegido.name), 'el hallazgo viene del catalogo');
    const segundo = KB.pickBotin(catalogo, [elegido.name], KB.createRng('mob'));
    assert.ok(segundo && segundo.name !== elegido.name, 'no repite el hallazgo ya usado');
});

/* -------------------------------------------------------------
   4f. selectEnemigoParaSlot con la forma REAL del catalogo ('name')
   ------------------------------------------------------------- */
test('4f. el jefe de mision y los esbirros se eligen con entidades del catalogo', () => {
    const enemigos = [
        { name: 'Cthulhu', category: 'Jefe', vida: 120, dmgMin: 25, dmgMax: 35, defensa: 4 },
        { name: 'Elementales', category: 'Principal', vida: 42, dmgMin: 22, dmgMax: 28, defensa: 4 },
        { name: 'Medusa', category: 'Secundario', vida: 24, dmgMin: 12, dmgMax: 15, defensa: 0 },
        { name: 'Impostor', category: 'Secundario', vida: 18, dmgMin: 10, dmgMax: 12, defensa: 0 }
    ];
    const trono = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: true },
        enemigos: enemigos,
        rng: KB.createRng('trono'),
        usados: [],
        jefeMision: 'Cthulhu'
    });
    assert.ok(trono, 'el slot del trono siempre trae enemigo');
    assert.equal(trono.enemigo.name, 'Cthulhu', 'el slot del trono trae al jefe de la mision');

    const sala = KB.selectEnemigoParaSlot({
        slot: { tipo: 'sala', esTrono: false },
        enemigos: enemigos,
        rng: KB.createRng('sala'),
        usados: [],
        jefeMision: 'Cthulhu'
    });
    assert.equal(sala.enemigo.category, 'Principal',
        'una sala comun NO trae al jefe de la mision (queda para la sala del trono)');

    // Pasillo: nunca un jefe, aunque se agoten los esbirros.
    const pasillo = KB.selectEnemigoParaSlot({
        slot: { tipo: 'pasillo' },
        enemigos: enemigos,
        rng: KB.createRng('pasillo'),
        usados: ['Medusa', 'Impostor', 'Elementales', 'Cthulhu'],
        jefeMision: 'Cthulhu'
    });
    assert.ok(pasillo === null || pasillo.enemigo.category !== 'Jefe',
        'un pasillo nunca recibe a un jefe');
});

/* -------------------------------------------------------------
   12. presupuestoDespliegue
   ------------------------------------------------------------- */
test('12. presupuestoDespliegue: 2=>50, 3=>50, 4=>40, 5=>40, 6=>20', () => {
    assert.equal(KB.presupuestoDespliegue(2), 50);
    assert.equal(KB.presupuestoDespliegue(3), 50);
    assert.equal(KB.presupuestoDespliegue(4), 40);
    assert.equal(KB.presupuestoDespliegue(5), 40);
    assert.equal(KB.presupuestoDespliegue(6), 20);
});

/* -------------------------------------------------------------
   13. nivelPeligro
   ------------------------------------------------------------- */
test('13. nivelPeligro: 0=>Baja, 3=>Media, 6=>Alta, 9=>Critica', () => {
    assert.equal(KB.nivelPeligro(0), 'Baja');
    assert.equal(KB.nivelPeligro(3), 'Media');
    assert.equal(KB.nivelPeligro(6), 'Alta');
    assert.equal(KB.nivelPeligro(9), 'Crítica');
});

/* -------------------------------------------------------------
   14. normalizeCardsCatalog: enemigos incompletos
   ------------------------------------------------------------- */
test('14. normalizeCardsCatalog: enemigo sin vida => incompleto + issue de error', () => {
    const catalog = KBCatalogo.normalizeCardsCatalog({
        meta: { fuente: 'test' },
        enemigos: [
            { nombre: 'Roto', categoria: 'Principal', dmgMin: 5, dmgMax: 9, defensa: 1 },
            { nombre: 'Completo', categoria: 'Secundario', vida: 20, dmgMin: 3, dmgMax: 6, defensa: 1 }
        ]
    });

    assert.equal(catalog.enemigos.length, 2);

    const roto = catalog.enemigos.find(e => e.name === 'Roto');
    assert.ok(roto, 'el enemigo incompleto sigue en el catalogo, marcado');
    assert.equal(roto.incompleto, true, 'el enemigo sin datos de combate queda incompleto');
    assert.ok(roto.stats.indexOf('?') >= 0, 'el stats del incompleto muestra el dato faltante');

    const completo = catalog.enemigos.find(e => e.name === 'Completo');
    assert.ok(completo, 'el enemigo completo esta en el catalogo');
    assert.equal(completo.incompleto, false, 'el enemigo completo NO queda incompleto');
    assert.ok(completo.stats.indexOf('?') < 0, 'el stats del completo no inventa ni marca faltantes');

    const issuesEnemigo = catalog.issues.filter(i => i.nivel === 'error' && i.tipo === 'enemigo');
    assert.equal(issuesEnemigo.length, 1, 'un issue por enemigo incompleto');
    assert.equal(issuesEnemigo[0].nombre, 'Roto');

    const issuesCompleto = catalog.issues.filter(i => i.nombre === 'Completo');
    assert.equal(issuesCompleto.length, 0, 'el enemigo completo no genera issue');
});

/* -------------------------------------------------------------
   15. normalizeCardsCatalog: JSON invalido
   ------------------------------------------------------------- */
test('15. normalizeCardsCatalog(null) => issues de error y listas vacias', () => {
    const catalog = KBCatalogo.normalizeCardsCatalog(null);

    assert.ok(Array.isArray(catalog.issues));
    assert.ok(catalog.issues.length >= 1, 'deja constancia del error');
    assert.equal(catalog.issues[0].nivel, 'error');
    assert.equal(catalog.issues[0].tipo, 'catalogo');

    assert.deepEqual(catalog.enemigos, []);
    assert.deepEqual(catalog.equipo, []);
    assert.deepEqual(catalog.habilidades, []);
    assert.deepEqual(catalog.mobiliario, []);
    assert.deepEqual(catalog.misiones, []);
    assert.deepEqual(catalog.eventos, []);
});

/* -------------------------------------------------------------
   16. aplicarCatalogo
   ------------------------------------------------------------- */
test('16. aplicarCatalogo reemplaza customEntities y preserva editadoManualmente', () => {
    const catalog = KBCatalogo.normalizeCardsCatalog({
        enemigos: [
            { nombre: 'Cthulhu', categoria: 'Jefe', vida: 120, dmgMin: 25, dmgMax: 35, defensa: 4 },
            { nombre: 'Elementales', categoria: 'Principal', vida: 42, dmgMin: 22, dmgMax: 28, defensa: 4 }
        ]
    });

    const manual = {
        type: 'Enemigo',
        name: 'Elementales',
        cost: 99,
        stats: 'editado a mano',
        editadoManualmente: true
    };

    const state = {
        customEntities: [
            manual,
            { type: 'Enemigo', name: 'Enemigo Del Partido', cost: 3 }
        ]
    };

    KBCatalogo.aplicarCatalogo(state, catalog);

    assert.equal(state.cardsCatalog, catalog, 'el catalogo queda adjunto al estado');
    assert.equal(state.customEntities.length, 2, 'customEntities queda con los enemigos del catalogo');

    const elementales = state.customEntities.find(e => e.name === 'Elementales');
    assert.ok(elementales);
    assert.equal(elementales.editadoManualmente, true, 'la edicion manual se preserva');
    assert.equal(elementales.cost, 99, 'la edicion manual conserva sus valores');
    assert.equal(elementales.stats, 'editado a mano');

    const cthulhu = state.customEntities.find(e => e.name === 'Cthulhu');
    assert.ok(cthulhu, 'el enemigo del catalogo entra al estado');
    assert.equal(cthulhu.editadoManualmente, undefined);

    const viejo = state.customEntities.find(e => e.name === 'Enemigo Del Partido');
    assert.equal(viejo, undefined, 'las entidades que no estan en el catalogo se reemplazan');
});

/* -------------------------------------------------------------
   17. Orden de carga de los modulos (scripts clasicos en la app)
   ------------------------------------------------------------- */
test('17. catalogo cargado antes que algoritmo no pierde la validacion', () => {
    const repoRoot = fileURLToPath(new URL('..', import.meta.url));
    const catalogoPath = path.join(repoRoot, 'js', 'catalogo.js');
    const algoritmoPath = path.join(repoRoot, 'js', 'algoritmo.js');

    // Proceso NUEVO: simula el orden de los <script> del navegador.
    const script = `
        const C = require(${JSON.stringify(catalogoPath)});
        require(${JSON.stringify(algoritmoPath)});
        const cat = C.normalizeCardsCatalog({
            enemigos: [{ nombre: 'Roto', categoria: 'Principal', dmgMin: 5, dmgMax: 9, defensa: 1 }]
        });
        console.log(JSON.stringify({
            incompleto: cat.enemigos[0].incompleto,
            issues: cat.issues.length
        }));
    `;

    const salida = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' });
    const res = JSON.parse(salida.trim());

    assert.equal(res.incompleto, true, 'el enemigo sin datos de combate se marca incompleto');
    assert.equal(res.issues, 1, 'se reporta el issue de error');
});

/* -------------------------------------------------------------
   18. Vida por miniatura (columna "Vida (C/U)" del Excel)
   ------------------------------------------------------------- */
test('18. vidaTotalPorMiniaturas: 18 x 3 miniaturas => 54', () => {
    assert.equal(KB.vidaTotalPorMiniaturas(18, 3), 54);
    assert.equal(KB.vidaTotalPorMiniaturas(70, 1), 70);
    assert.equal(KB.vidaTotalPorMiniaturas(24, 3), 72);
});

test('18b. vidaTotalPorMiniaturas: sin miniatura valida cuenta como 1', () => {
    assert.equal(KB.vidaTotalPorMiniaturas(31, 0), 31);
    assert.equal(KB.vidaTotalPorMiniaturas(31, null), 31);
    assert.equal(KB.vidaTotalPorMiniaturas(31, 'x'), 31);
    assert.equal(KB.vidaTotalPorMiniaturas(0, 3), 0, 'vida 0 no se inventa');
    assert.equal(KB.vidaTotalPorMiniaturas(null, 3), 0, 'vida desconocida no se inventa');
});

test('18c. describirVida: muestra c/u y total solo cuando hay varias miniaturas', () => {
    assert.equal(KB.describirVida(18, 3), '18 c/u × 3 = 54');
    assert.equal(KB.describirVida(70, 1), '70');
    assert.equal(KB.describirVida(null, 3), '?');
});

test('18d. catalogo: la vida del enemigo es por miniatura y el total respeta la cantidad', () => {
    const cat = KBCatalogo.normalizeCardsCatalog({
        enemigos: [{
            nombre: 'Neofitos', categoria: 'Principal',
            vida: 24, cantidad: 3, dmgMin: 20, dmgMax: 26, defensa: 0
        }]
    });
    const e = cat.enemigos[0];
    assert.equal(e.vida, 24, 'la vida de la carta es la de cada miniatura');
    assert.equal(e.copies, 3, 'la cantidad de miniaturas se conserva');
    assert.equal(e.vidaTotal, 72, 'la vida total es 24 x 3');
    assert.match(e.stats, /24 c\/u × 3 = 72/);
});

test('18e. catalogo: Astro Guerrero (18 x 3) reporta 54 de vida total', () => {
    const cat = KBCatalogo.normalizeCardsCatalog({
        heroes: [{ nombre: 'Astro', vida: 18, cantidad: 3, ataque: 20, dmgMin: 17, dmgMax: 22, defensa: 1 }]
    });
    const h = cat.heroes[0];
    assert.equal(h.vida, 18);
    assert.equal(h.cantidad, 3);
    assert.equal(h.vidaTotal, 54);
});

test('18f. describirAtaque: rango del Excel con min y max', () => {
    assert.equal(KB.describirAtaque(6, 14), '6-14');
    assert.equal(KB.describirAtaque(20, 20), '20');
    assert.equal(KB.describirAtaque(null, 5), '?');
});

test('18g. catalogo: el ataque y la defensa del heroe salen del Excel', () => {
    const cat = KBCatalogo.normalizeCardsCatalog({
        heroes: [{ nombre: 'Astro', vida: 18, cantidad: 3, ataque: 20, dmgMin: 6, dmgMax: 14, defensa: 2 }]
    });
    const h = cat.heroes[0];
    assert.equal(h.dmgMin, 6, 'dano min del Excel');
    assert.equal(h.dmgMax, 14, 'dano max del Excel');
    assert.equal(h.defensa, 2, 'defensa del Excel');
    assert.equal(h.ataque, 20, 'ataque base del Excel');
    assert.match(h.stats || '', /Vida: 18 c\/u × 3 = 54 \| Atq: 6-14 \| Def: 2/);
});

/* -------------------------------------------------------------
   19. Mercado: checkout, el comprado desaparece y se puede revertir
   ------------------------------------------------------------- */
test('19. construirRotacionMercado excluye las cartas ya compradas', () => {
    const equipo = [
        { name: 'Lanza Cohetes' }, { name: 'Escudo Fierro' }, { name: 'Anillo Magico' },
        { name: 'Capa Sombra' }, { name: 'Bota Ligera' }
    ];
    const rot = KB.construirRotacionMercado({
        equipo, habilidades: [], rng: KB.createRng('x'), min: 3, max: 5,
        excluidos: ['Lanza Cohetes', 'Capa Sombra']
    });
    assert.ok(rot.equipo.length >= 3, 'sigue ARMANDO el mercado con las que quedan');
    assert.ok(rot.equipo.length <= 3, 'no puede exponer mas de las disponibles');
    rot.equipo.forEach(i => {
        assert.notEqual(i.name, 'Lanza Cohetes', 'la carta comprada no vuelve al mercado');
        assert.notEqual(i.name, 'Capa Sombra', 'la carta comprada no vuelve al mercado');
    });
});

test('19b. construirRotacionMercado: sin cartas disponibles devuelve una rotacion vacia', () => {
    const rot = KB.construirRotacionMercado({
        equipo: [{ name: 'Lanza Cohetes' }], habilidades: [],
        rng: KB.createRng('x'), min: 3, max: 5, excluidos: ['Lanza Cohetes']
    });
    assert.deepEqual(rot.equipo, []);
});

test('19c. quitarDeRotacion saca SOLO el comprado y deja el resto de la rotacion', () => {
    const rot = { equipo: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], habilidades: [{ name: 'D' }] };
    const nueva = KB.quitarDeRotacion(rot, 'B');
    assert.deepEqual(nueva.equipo.map(i => i.name), ['A', 'C']);
    assert.equal(nueva.habilidades.length, 1, 'las habilidades no se tocan');
    assert.equal(rot.equipo.length, 3, 'la rotacion original no se muta');
});

test('19d. quitarDeRotacion: si el nombre no esta, no cambia nada', () => {
    const rot = { equipo: [{ name: 'A' }], habilidades: [] };
    const nueva = KB.quitarDeRotacion(rot, 'ZZZ');
    assert.equal(nueva.equipo.length, 1);
});

/* -------------------------------------------------------------
   20. Dificultad cooperativa, probabilidades y fin de ronda
   ------------------------------------------------------------- */
test('20. clampPeligro acota a 0..10 y respeta minimo opcional', () => {
    assert.equal(KB.clampPeligro(-3), 0);
    assert.equal(KB.clampPeligro(15), 10);
    assert.equal(KB.clampPeligro(2, 4), 4);
    assert.equal(KB.clampPeligro(7, 4), 7);
});

test('20b. calcularProbabilidadesLoseta: dificil > media > facil en enemigos/trampas y viceversa en botin', () => {
    for (const esSala of [true, false]) {
        const f = KB.calcularProbabilidadesLoseta({ dificultad: 'facil', peligro: 3, esSala, gameMode: 'coop' });
        const m = KB.calcularProbabilidadesLoseta({ dificultad: 'media', peligro: 3, esSala, gameMode: 'coop' });
        const d = KB.calcularProbabilidadesLoseta({ dificultad: 'dificil', peligro: 3, esSala, gameMode: 'coop' });

        assert.ok(d.enemy > m.enemy && m.enemy > f.enemy, `enemy debe subir con dificultad (sala=${esSala})`);
        assert.ok(d.trap > m.trap && m.trap > f.trap, `trap debe subir con dificultad (sala=${esSala})`);
        assert.ok(f.treasure > m.treasure && m.treasure > d.treasure, `treasure debe bajar con dificultad (sala=${esSala})`);
        assert.ok(f.furniture > m.furniture && m.furniture > d.furniture, `furniture debe bajar con dificultad (sala=${esSala})`);
    }
});

test('20c. calcularProbabilidadesLoseta: subir peligro incrementa amenazas y reduce botin', () => {
    const baja = KB.calcularProbabilidadesLoseta({ dificultad: 'media', peligro: 1, esSala: true, gameMode: 'coop' });
    const critica = KB.calcularProbabilidadesLoseta({ dificultad: 'media', peligro: 9, esSala: true, gameMode: 'coop' });
    assert.ok(critica.enemy > baja.enemy);
    assert.ok(critica.trap > baja.trap);
    assert.ok(critica.treasure < baja.treasure);
    assert.ok(critica.furniture < baja.furniture);

    const trono = KB.calcularProbabilidadesLoseta({ dificultad: 'facil', peligro: 0, esSala: true, esTrono: true, gameMode: 'coop' });
    assert.equal(trono.enemy, 1);

    const comp = KB.calcularProbabilidadesLoseta({ dificultad: 'dificil', peligro: 10, esSala: true, gameMode: 'competitive' });
    assert.equal(comp.enemy, 0);
});

test('20d. filtrarEventosPorPeligro filtra por umbral numerico, etiqueta y copias', () => {
    const eventos = [
        { num: 1, copias: 1, texto: 'Base', peligro: null },
        { num: 2, copias: 1, texto: 'Medio', peligro: 4 },
        { num: 3, copias: 1, texto: 'Alto', peligro: 'Alta' }
    ];
    assert.deepEqual(KB.filtrarEventosPorPeligro(eventos, 2, {}).map(e => e.num), [1]);
    assert.deepEqual(KB.filtrarEventosPorPeligro(eventos, 4, {}).map(e => e.num), [1, 2]);
    assert.deepEqual(KB.filtrarEventosPorPeligro(eventos, 6, {}).map(e => e.num), [1, 2, 3]);
    assert.deepEqual(KB.filtrarEventosPorPeligro(eventos, 6, { 1: 1 }).map(e => e.num), [2, 3]);
});

test('20e. avanzarRondaCoop es determinista y escala peligro segun dificultad', () => {
    const eventos = [
        { num: 1, copias: 3, texto: 'Activa enemigos', peligro: 1 },
        { num: 16, copias: 2, texto: 'Terror', peligro: 6 }
    ];
    const r1 = KB.avanzarRondaCoop({
        dificultad: 'dificil',
        peligro: 6,
        ronda: 1,
        amenazasActivas: 1,
        eventos,
        usados: {},
        rng: KB.createRng('ronda-test')
    });
    const r2 = KB.avanzarRondaCoop({
        dificultad: 'dificil',
        peligro: 6,
        ronda: 1,
        amenazasActivas: 1,
        eventos,
        usados: {},
        rng: KB.createRng('ronda-test')
    });
    assert.deepEqual(r1, r2);
    assert.equal(r1.ronda, 2);
    assert.equal(r1.peligroNuevo, 7);
    assert.ok(r1.evento !== null, 'en dificil con peligro 7 debe disparar evento');
});

/* -------------------------------------------------------------
   Run
   ------------------------------------------------------------- */
run();
