'use strict';
/* Liga hybrydy: the pure rules (league.js) and the whole flow in session.js with a made-up HV charge and tank:
 * the trip's energy and cost, the park judged at the next start (plugged in, empty battery left to someone else),
 * the month's table, the last month kept. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('../../apps/szs_ecoquest/config');
const L = require('../../apps/szs_ecoquest/league');
const { createStore } = require('../../apps/szs_ecoquest/store');
const { createSession } = require('../../apps/szs_ecoquest/session');

const quiet = { info() {}, warn() {}, error() {} };
const T0 = new Date('2026-12-02T08:00:00').getTime(), H = 3600000;
const P = { fuelPrice: 6.5, elecPrice: 1.0, baseL100: 9.5, evKwh100: 24 };

/** A 2 km trip at 50 km/h from t (10 Hz), electric or not, ending in P; returns the end time. */
function drive(ss, t0, ev) {
    let t = t0;
    for (let i = 0; i <= 1600; i++) { t += 100; const v = i < 100 ? i / 2 : i > 1500 ? (1600 - i) / 2 : 50; ss.sample({ speed: v, rpm: ev ? 0 : 1500, gLong: 0, drive: 20, recup: 0 }, t); ss.tick(t); }
    t += 100; ss.sample({ speed: 0, stage: 'P' }, t); ss.tick(t);
    return t;
}
function make() {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-league-'));
    const store = createStore(fs, d, cfg, quiet), car = { soc: 60, fuel: 40 };
    const ss = createSession({ cfg, store, fs, dir: d, log: quiet, prices: () => P, energy: () => ({ soc: car.soc, fuel: car.fuel }) });
    store.add();
    return { store, ss, car };
}

module.exports = [
    ['league: a trip\'s energy and cost from the charge and the tank; estimates without them', () => {
        const e = L.tripEnergy({ km: 20, evKm: 10, socStart: 60, socEnd: 40, fuelStart: 40, fuelEnd: 39 }, cfg, P);
        assert.strictEqual(e.kwh, 4.2);                       // 20 % of 21 kWh
        assert.strictEqual(e.fuelL, 1);
        assert.strictEqual(e.pln, Math.round((4.2 * 1.1 * 1 + 6.5) * 100) / 100);
        const est = L.tripEnergy({ km: 20, evKm: 10 }, cfg, P);
        assert.strictEqual(est.kwh, 2.4); assert.strictEqual(est.fuelL, 0.95);
        assert.strictEqual(L.tripEnergy({ km: 20, evKm: 0, fuelStart: 10, fuelEnd: 50 }, cfg, P).fuelL, 1.9, 'a refuel on the way: estimated');
    }],
    ['league: judging a park', () => {
        const park = { driver: 'p1', at: T0, soc: 30 };
        assert.deepStrictEqual(L.judgePark(park, { driver: 'p1', at: T0 + 8 * H, soc: 95 }, cfg), { chance: true, plugged: true, empty: false });
        assert.deepStrictEqual(L.judgePark(park, { driver: 'p1', at: T0 + 8 * H, soc: 30 }, cfg), { chance: true, plugged: false, empty: false });
        assert.strictEqual(L.judgePark(park, { driver: 'p1', at: T0 + 10 * 60000, soc: 30 }, cfg).chance, false, 'a short stop is no chance');
        assert.strictEqual(L.judgePark({ driver: 'p1', at: T0, soc: 90 }, { driver: 'p1', at: T0 + 8 * H, soc: 90 }, cfg).chance, false, 'full battery: no chance');
        const empty = { driver: 'p1', at: T0, soc: 8 };
        assert.strictEqual(L.judgePark(empty, { driver: 'p2', at: T0 + 9 * H, soc: 8 }, cfg).empty, true);
        assert.strictEqual(L.judgePark(empty, { driver: 'p1', at: T0 + 9 * H, soc: 8 }, cfg).empty, false, 'only to someone else');
        assert.strictEqual(L.judgePark(empty, { driver: 'p2', at: T0 + 2 * H, soc: 8 }, cfg).empty, false, 'not overnight');
        assert.deepStrictEqual(L.judgePark(null, { driver: 'p2', at: T0, soc: 8 }, cfg), { chance: false, plugged: false, empty: false });
    }],
    ['league: the whole flow: electric km points, plugged in overnight, an empty battery left to someone else', () => {
        const r = make();
        let t = drive(r.ss, T0, true);                                    // p1 drives 2 km on electricity
        let st1 = r.store.load('p1');
        assert.strictEqual(st1.league.evKm >= 1.5, true, 'ev km ' + st1.league.evKm);
        assert.strictEqual(st1.league.pts, Math.round(st1.league.evKm));
        assert.ok(r.store.park() && r.store.park().driver === 'p1', 'the park left');
        r.car.soc = 95;                                                    // charged overnight
        t = drive(r.ss, t + 10 * H, true);                                 // p1 again
        st1 = r.store.load('p1');
        assert.strictEqual(st1.league.plugs, 1); assert.strictEqual(st1.league.chances, 1);
        r.car.soc = 10;                                                    // p1 leaves it nearly empty
        t = drive(r.ss, t, false);
        r.store.setActive('p2');
        t = drive(r.ss, t + 9 * H, false);                                 // p2 the next morning, battery still empty
        st1 = r.store.load('p1');
        assert.strictEqual(st1.league.empty, 1);
        const rows = L.table([st1, r.store.load('p2')], cfg, t);
        assert.strictEqual(rows.length, 2); assert.ok(rows.every((x) => x.place >= 1));
        const p1 = rows.filter((x) => x.id === 'p1')[0];
        assert.strictEqual(p1.pts, Math.round(st1.league.pts));
        assert.ok(p1.evShare > 0 && p1.evShare < 1);
    }],
    ['league: short electric trips add up: a point a km of the month, whatever the trips', () => {
        const s = { id: 'p1' };
        for (let i = 0; i < 10; i++) L.applyTrip(s, { km: 0.4, evKm: 0.4 }, cfg, P, T0);
        assert.deepStrictEqual([s.league.evKm, s.league.pts], [4, 4]);
        for (let i = 0; i < 10; i++) L.applyTrip(s, { km: 1.6, evKm: 1.6 }, cfg, P, T0);
        assert.deepStrictEqual([s.league.evKm, s.league.pts], [20, 20]);
    }],
    ['league: a new month starts at zero and keeps the last one', () => {
        const s = { id: 'p1' };
        L.applyTrip(s, { km: 10, evKm: 10 }, cfg, P, T0);
        assert.strictEqual(s.league.pts, 10);
        L.ensure(s, new Date('2027-01-03T10:00:00').getTime());
        assert.strictEqual(s.league.pts, 0); assert.strictEqual(s.leagues['2026-12'].pts, 10);
        const bad = { id: 'x', league: 'nonsense', leagues: [] };
        assert.strictEqual(L.ensure(bad, T0).pts, 0);
    }],
    ['league: a trip with no charge known breaks the chain: the older park is not judged against a later trip', () => {
        const r = make();
        let t = drive(r.ss, T0, false);                                    // p1 parks at 10 % ...
        r.car.soc = 10; t = drive(r.ss, t, false);
        assert.strictEqual(r.store.park().soc, 10);
        r.car.soc = null; r.store.setActive('p2');
        t = drive(r.ss, t + 2 * H, false);                                 // ...p2 drives with no charge signal...
        assert.strictEqual(r.store.park(), null, 'the chain is broken');
        r.car.soc = 10;
        t = drive(r.ss, t + 9 * H, false);                                 // ...so the next morning nobody is blamed
        assert.strictEqual(r.store.load('p1').league.empty, 0);
    }],
];
