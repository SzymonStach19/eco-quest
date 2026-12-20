'use strict';
/* Whose trip it is, and which day's: a driver signed in late, the moments of somebody else's trip, a trip cut short
 * before midnight, the last park judged only once it is sure who drives. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('../../apps/szs_ecoquest/config');
const Rl = require('../../apps/szs_ecoquest/rules');
const { createStore } = require('../../apps/szs_ecoquest/store');
const { createSession } = require('../../apps/szs_ecoquest/session');

const quiet = { info() {}, warn() {}, error() {} };
function make(dir, car) {
    const d = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'eq-drv-'));
    const store = createStore(fs, d, cfg, quiet), ended = [];
    while (store.players().length < 3) store.add();
    const ss = createSession({ cfg, store, fs, dir: d, log: quiet, prices: () => ({}), energy: car ? () => car : undefined, onEnd: (rep, sum, id) => ended.push(id) });
    return { d, store, ss, ended };
}
/** Sets off to 50 km/h, drives sec seconds, stops; park: into P at the end. -> the time */
function drive(ss, t0, sec, park, during) {
    let t = t0;
    const n = sec * 10, at = (i) => (i < 100 ? i / 2 : i > n - 100 ? (n - i) / 2 : 50);
    for (let i = 0; i <= n; i++) { t += 100; ss.sample({ speed: at(i), rpm: 0, gLong: 0, drive: 20, recup: 0, stage: 'D' }, t); ss.tick(t); if (during) during(i, t); }
    if (park !== false) { t += 100; ss.sample({ speed: 0, stage: 'P' }, t); ss.tick(t); }
    return t;
}
const T0 = new Date('2026-12-20T09:00:00').getTime(), H = 3600000;

module.exports = [
    ['a trip handed over counts for the driver who signed in late, all of it', () => {
        const r = make();
        drive(r.ss, T0, 60, true, (i, t) => { if (i === 200) r.ss.handTo('p2', t); });
        assert.deepStrictEqual(r.ended, ['p2']);
        assert.strictEqual(r.store.load('p1').history.length, 0);
        assert.ok(r.store.load('p2').history[0].km > 0.5, 'from the start: ' + r.store.load('p2').history[0].km);
    }],
    ['the power cut right after that: the new driver\'s trip all the same', () => {
        const r = make();
        drive(r.ss, T0, 60, false, (i, t) => { if (i === 400) r.ss.handTo('p2', t); });
        const r2 = make(r.d);
        r2.ss.recover(T0 + H);
        assert.deepStrictEqual(r2.ended, ['p2']);
    }],
    ['a trip whose player is gone meanwhile still counts for somebody', () => {
        const r = make();
        r.store.setActive('p3');
        drive(r.ss, T0, 60, true, (i) => { if (i === 300) { r.store.setActive('p1'); assert.ok(r.store.removeEmpty('p3')); } });
        assert.deepStrictEqual(r.ended, ['p1']);
    }],
    ['the moments shown are those of the driver\'s own last trip', () => {
        const r = make();
        let t = drive(r.ss, T0, 60);
        assert.ok(r.ss.events('p1').length > 0, 'p1 sees them');
        assert.deepStrictEqual(r.ss.events('p2'), [], 'p2 does not');
        const was = r.ss.events('p1').length;
        t = drive(r.ss, t + 60000, 21);                 // a hop too short to count
        assert.strictEqual(r.ss.events('p1').length, was, 'the last trip that counted');
        r.store.setActive('p2');
        drive(r.ss, t + 60000, 60, false);
        assert.ok(r.ss.events('p2').length > 0 && r.ss.events('p1').length === 0, 'the trip under way is p2\'s');
    }],
    ['a trip cut short before midnight counts for that day, not for the next start\'s', () => {
        const r = make(), late = new Date('2026-12-20T23:40:00').getTime();
        drive(r.ss, late, 400, false);
        const r2 = make(r.d), rep = r2.ss.recover(new Date('2026-12-21T07:30:00').getTime());
        assert.ok(rep && rep.xp > 0);
        const st = r2.store.load('p1');
        assert.deepStrictEqual([st.streak.lastDay, Object.keys(st.days), st.daily.key], ['2026-12-20', ['2026-12-20'], '2026-12-20']);
    }],
    ['...but never takes back a day that has begun already (a clock that was wrong)', () => {
        const r = make();
        drive(r.ss, T0, 60, false);
        const st = r.store.load('p1'), next = T0 + 30 * H;
        st.daily = { key: Rl.dayKey(next), ids: ['d_ev5', 'd_smooth3', 'd_gentle3'], prog: { d_ev5: 4 }, done: {}, allPaid: false };
        r.store.save(st);
        const r2 = make(r.d);
        r2.ss.recover(next);
        const d = r2.store.load('p1').daily;
        assert.strictEqual(d.key, Rl.dayKey(next));
        assert.ok(d.prog.d_ev5 > 4, 'today\'s progress kept: ' + JSON.stringify(d.prog));
    }],
    ['an empty battery is nobody\'s fault when it is the same driver, signed in late', () => {
        const car = { soc: 10, fuel: 40 }, r = make(null, car);
        let t = drive(r.ss, T0, 60);                                                      // p1 leaves it at 10 %
        r.store.setActive('p2');                                                          // the next morning: somebody else at first...
        t = drive(r.ss, t + 9 * H, 60, true, (i, ms) => { if (i === 150) { r.store.setActive('p1'); r.ss.handTo('p1', ms); } });   // ...it is p1
        assert.strictEqual(r.store.load('p1').league.empty, 0, 'not left to someone else');
        assert.strictEqual(r.store.load('p1').league.chances, 1, 'a chance to plug in it was');
        r.store.setActive('p2');
        drive(r.ss, t + 9 * H, 60);                                                       // p2 for real
        assert.strictEqual(r.store.load('p1').league.empty, 1);
    }],
];
