'use strict';
/* session.js on simulated drives with their own clock: a trip starts at walking pace and ends in P or after standing,
 * a short one is not counted, the checkpoint survives a power cut and is counted at the next start, the cluster's
 * indicator (coasting with its seconds, recuperation, the hold, an electric km), the trip's live figures. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('../../apps/szs_ecoquest/config');
const { createStore } = require('../../apps/szs_ecoquest/store');
const { createSession, OPEN } = require('../../apps/szs_ecoquest/session');
const { createIndicator, keyOf } = require('../../apps/szs_ecoquest/kombi');

const quiet = { info() {}, warn() {}, error() {} };
function make(dir) {
    const d = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'eq-sess-'));
    const store = createStore(fs, d, cfg, quiet), ended = [], events = [];
    const ss = createSession({ cfg, store, fs, dir: d, log: quiet, prices: () => ({}), onEvent: (e) => events.push(e), onEnd: (rep, sum, id) => ended.push({ rep, sum, id }) });
    return { d, store, ss, ended, events };
}
/** legs of [seconds, from, to, opts] at 10 Hz from t; opts { ev, recup, coast, stage }; returns the end time. */
function drive(ss, legs, t0) {
    let t = t0;
    legs.forEach((leg) => {
        const sec = leg[0], a = leg[1], b = leg[2], o = leg[3] || {}, n = Math.round(sec * 10), g = (b - a) / 3.6 / sec / 9.81;
        for (let i = 0; i <= n; i++) {
            t += 100;
            const br = g < -0.02, cr = Math.abs(g) < 0.01;
            ss.sample({ speed: a + (b - a) * i / n, rpm: o.ev ? 0 : 1500, gLong: g, recup: br ? (o.recup === undefined ? 40 : o.recup) : 0,
                drive: br || (cr && o.coast) ? 0 : 20, stage: o.stage }, t);
            ss.tick(t);
        }
    });
    return t;
}
const T0 = new Date('2026-11-30T08:00:00').getTime();

module.exports = [
    ['a trip starts moving and ends in P, counted for the driver who started it', () => {
        const r = make();
        let t = drive(r.ss, [[10, 0, 60], [60, 60, 60], [10, 60, 0, { recup: 45 }]], T0);
        assert.ok(r.ss.trip(), 'a trip under way');
        assert.strictEqual(r.ss.driver(), 'p1');
        assert.ok(r.events.some((e) => e.kind === 'smooth' || e.kind === 'stop'), 'the stop scored');
        t = drive(r.ss, [[1, 0, 0, { stage: 'P' }]], t);
        assert.strictEqual(r.ss.trip(), null, 'ended in P');
        assert.strictEqual(r.ended.length, 1);
        assert.ok(r.ended[0].sum.km > 1, 'km ' + r.ended[0].sum.km);
        const st = r.store.load('p1');
        assert.strictEqual(st.history.length, 1);
        assert.ok(st.xp > 0);
        assert.ok(!fs.existsSync(path.join(r.d, OPEN)), 'no checkpoint left');
    }],
    ['standing in D ends the trip only after endParkedMs; a short trip is not counted', () => {
        const r = make();
        let t = drive(r.ss, [[5, 0, 20], [5, 20, 0]], T0);
        r.ss.tick(t + cfg.trips.endParkedMs - 1000);
        assert.ok(r.ss.trip(), 'still the same trip at a long red light');
        r.ss.tick(t + cfg.trips.endParkedMs + 1000);
        assert.strictEqual(r.ss.trip(), null);
        assert.strictEqual(r.ended.length, 0, 'under minKm: not counted');
        assert.strictEqual(r.store.load('p1').history.length, 0);
    }],
    ['a power cut: the checkpoint is counted at the next start, once', () => {
        const r = make();
        drive(r.ss, [[10, 0, 60, { ev: true }], [90, 60, 60, { ev: true }]], T0);
        assert.ok(fs.existsSync(path.join(r.d, OPEN)), 'checkpoint written while driving');
        const r2 = make(r.d);                   // the app starts again, the old session is gone
        const rep = r2.ss.recover(T0 + 3600000);
        assert.ok(rep && rep.xp > 0, 'counted');
        assert.ok(r2.store.load('p1').history[0].evKm > 1);
        assert.strictEqual(r2.ss.recover(T0 + 3600001), null, 'only once');
    }],
    ['the indicator: coasting with its seconds, recuperation as a bar, held 2 s, an electric km', () => {
        const ind = createIndicator(cfg);
        assert.strictEqual(ind.step({ coastSec: 2, recup: 0 }, 0), null, 'too short yet');
        const c = ind.step({ coastSec: 12.4, recup: 0 }, 1000);
        assert.deepStrictEqual([c.kind, c.value, c.unit, c.sec], ['coast', '12', 's', 12]);
        const g = ind.step({ coastSec: 0, recup: 45 }, 1100);
        assert.strictEqual(g.kind, 'regen'); assert.strictEqual(g.f, 0.45); assert.strictEqual(g.value + g.unit, '45%');
        assert.strictEqual(ind.step({ coastSec: 0, recup: 0 }, 2000).kind, 'regen', 'held');
        assert.strictEqual(ind.step({ coastSec: 0, recup: 0 }, 3200), null, 'gone after the hold');
        ind.evKm(3, 4000);
        assert.strictEqual(ind.step({ coastSec: 0, recup: 0 }, 4100).value, '3');
        assert.strictEqual(ind.step(null, 9000), null);
        assert.notStrictEqual(keyOf({ kind: 'coast', value: '12', unit: 's' }), keyOf({ kind: 'coast', value: '13', unit: 's' }));
    }],
    ['the session shows coasting on the cluster while it goes on, and live figures', () => {
        const r = make();
        let t = drive(r.ss, [[10, 0, 60], [5, 60, 60], [6, 60, 60, { coast: true, ev: true }]], T0);
        const e = r.ss.indicator(t);
        assert.ok(e && e.kind === 'coast', JSON.stringify(e));
        assert.ok(e.sec >= 5, 'seconds ' + e.sec);
        assert.strictEqual(r.ss.indicator(t + cfg.kombi.staleMs + cfg.kombi.holdMs + 100), null, 'no fresh data: nothing');
        const live = r.ss.live(t);
        assert.ok(live.km > 0.1 && live.pln >= 0);
        assert.ok(r.ss.trip(), 'peeking did not end anything');
    }],
];
