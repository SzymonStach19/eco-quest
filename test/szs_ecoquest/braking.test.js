'use strict';
/* How braking and setting off are rated on drives as the car sends them: the speed about ten times a second, the
 * acceleration sensor fifty times, and the sensor also feels hills, the body's shake and potholes. */
const assert = require('assert');
const cfg = require('../../apps/szs_ecoquest/config');
const { createTrip, createAccel } = require('../../apps/szs_ecoquest/trip');

const G = 9.80665, T0 = new Date('2026-12-19T10:00:00').getTime();
/**
 * plan: steps { a: m/s2, to: km/h } or { a, sec }, each with slope (%), coast: no pedal at all; o: { holes: potholes a
 * second, speedMs: how often the speed comes, eco }.
 * The pedal moves at 2.5 m/s3, as a foot does; the last bit of braking goes at once when the car stands.
 */
function road(plan, o) {
    o = Object.assign({ holes: 0, speedMs: 100, eco: false }, o);
    const trip = createTrip(cfg, T0), events = [];
    let seed = 7, t = T0, v = 0, a = 0, speed = 0, shake = 0;
    const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
    const step = (target, slope, coast) => {
        a += Math.max(-0.05, Math.min(0.05, target - a));
        v = Math.max(0, v + a * 0.02 * 3.6);
        if (v === 0 && a < 0) a = 0;
        shake = shake * 0.8 + (rnd() - 0.5) * 0.02;
        if (v > 10 && rnd() < o.holes * 0.02) shake += (rnd() < 0.5 ? -1 : 1) * (0.12 + 0.1 * rnd());
        t += 20;
        if ((t - T0) % o.speedMs === 0) speed = Math.round(v * 64) / 64;
        trip.feed({ speed, rpm: 0, gLong: a / G + (slope || 0) / 100 + shake, recup: a < -0.3 && !coast ? 35 : 0, drive: a > 0.3 && !coast ? 30 : 0, eco: o.eco }, t)
            .forEach((e) => { if (['ev', 'coast', 'regen'].indexOf(e.kind) < 0) events.push(e); });
    };
    plan.forEach((p) => {
        if (p.sec) { for (let i = 0; i < p.sec * 50; i++) step(p.a || 0, p.slope, p.coast); return; }
        const up = p.to > v;
        for (let i = 0; i < 6000 && (up ? v < p.to : v > p.to); i++) step(p.a, p.slope);
    });
    return { kinds: events.map((e) => e.kind), events, sum: trip.summary(t) };
}
const go = (a, to, slope) => [{ a, to, slope }, { sec: 5, slope }], halt = (a, slope) => [{ a: -a, to: 0, slope }, { sec: 5, slope }];
const times = (n, x) => { let out = []; for (let i = 0; i < n; i++) out = out.concat(x); return out; };

module.exports = [
    ['setting off counts in town too, without ever reaching 50 km/h', () => {
        const r = road(times(6, go(1.3, 45).concat(halt(1.4))));
        assert.deepStrictEqual([r.sum.launches, r.sum.gentle, r.sum.stops, r.sum.smooth], [6, 6, 6, 6]);
    }],
    ['every start has its own peak: a brisk one does not spoil the gentle one after it', () => {
        const r = road(go(2.6, 45).concat(halt(1.4), go(1.3, 55), halt(1.4)));
        assert.deepStrictEqual(r.kinds, ['launch', 'smooth', 'gentle', 'smooth']);
    }],
    ['creeping in a queue is neither a start nor a stop', () => {
        const r = road(times(5, [{ a: 1.0, to: 12 }, { sec: 2 }, { a: -0.8, to: 0 }, { sec: 4 }]));
        assert.deepStrictEqual(r.kinds, []);
    }],
    ['a hill does not count as the pedal: gentle up a 6 % climb, soft down a 6 % descent', () => {
        assert.deepStrictEqual(road(go(1.3, 55, 6).concat(halt(1.4, 6))).kinds, ['gentle', 'smooth']);
        assert.deepStrictEqual(road(go(1.3, 55, -6).concat(halt(1.5, -6))).kinds, ['gentle', 'smooth']);
    }],
    ['potholes do not turn a soft drive into a rough one', () => {
        const r = road(times(4, go(1.3, 55).concat(halt(1.4))), { holes: 0.33 });
        assert.deepStrictEqual(r.kinds, times(4, ['gentle', 'smooth']));
        assert.strictEqual(r.sum.kicks, 0);
    }],
    ['brakes, rolls up to the line, stops: one stop, not a slow-down and a lost stop', () => {
        const r = road(go(1.3, 55).concat([{ a: -1.4, to: 13 }, { sec: 6 }], halt(1.0)));
        assert.deepStrictEqual(r.kinds, ['gentle', 'smooth']);
        assert.deepStrictEqual([r.sum.stops, r.sum.slows], [1, 0]);
    }],
    ['brakes for a bend and drives on: a slow-down, not a stop', () => {
        const r = road(go(1.3, 60).concat([{ a: -1.4, to: 18 }, { sec: 3 }, { a: 1.2, to: 48 }, { sec: 4 }]));
        assert.deepStrictEqual([r.sum.stops, r.sum.slows, r.sum.smooth], [0, 1, 1]);
    }],
    ['really hard driving is still seen', () => {
        const r = road(times(2, go(4.2, 55).concat(halt(5.0))));
        assert.deepStrictEqual([r.sum.hardLaunch, r.sum.hard, r.sum.gentle, r.sum.smooth], [2, 2, 0, 0]);
        assert.ok(r.sum.kicks >= 1);
    }],
    ['coasting counts on hills and over potholes; with a foot on a pedal it does not', () => {
        // rolling freely the sensor feels only the drag (-0.02 g): the speed grows on a descent, falls on a climb
        const roll = (slope, sec) => ({ a: (-0.02 - slope / 100) * G, sec, slope, coast: true });
        const coasted = (p, o) => Math.round(road(go(1.3, 60).concat(p), Object.assign({ eco: true }, o)).sum.coastSec);
        const base = coasted([]);                                   // the five steady seconds after the start
        [[-4, 20], [-9, 8], [3, 10], [6, 5]].forEach((h) => {
            const s = coasted([roll(h[0], h[1])]) - base;
            assert.ok(Math.abs(s - h[1]) <= 2, h[0] + ' %: ' + s + ' of ' + h[1] + ' s');
        });
        assert.ok(coasted([roll(-4, 20)], { holes: 0.33 }) - coasted([], { holes: 0.33 }) >= 16, 'potholes do not end it');
        assert.ok(coasted([{ a: -0.2 * G, sec: 4, coast: true }]) - base <= 2, 'the brake pedal does');
    }],
    ['a middling stop (0.28 g) and start (0.24 g) are ordinary ones', () => {
        assert.deepStrictEqual(road(go(2.35, 55).concat(halt(2.75))).kinds, ['launch', 'stop']);
    }],
    ['a car that sends its speed only once a second is rated the same', () => {
        const r = road(times(3, go(1.3, 55).concat(halt(1.4))).concat(go(4.2, 55), halt(5.0)), { speedMs: 1000 });
        assert.deepStrictEqual([r.sum.gentle, r.sum.smooth, r.sum.hardLaunch, r.sum.hard], [3, 3, 1, 1]);
    }],
    ['the log gets what was measured', () => {
        const notes = road(go(1.3, 55).concat(halt(1.4))).events.map((e) => e.note);
        assert.strictEqual(notes.length, 2);
        assert.ok(/^start to \d+ km\/h, peak 0\.1\d g$/.test(notes[0]), notes[0]);
        assert.ok(/^stop from 5\d km\/h, peak 0\.1\d g$/.test(notes[1]), notes[1]);
    }],
    ['the acceleration from the speed: right on a ramp, 0 when steady, no jump as the wheels start to turn', () => {
        const acc = createAccel(cfg.trip.accWinMs);
        let t = T0, g = 0, v = 0, top = 0;
        for (let i = 0; i < 30; i++) { t += 100; g = acc.feed(0, t); }
        assert.strictEqual(g, 0);
        for (let i = 0; i < 40; i++) { t += 100; v = 2.8 + i * 0.53; g = acc.feed(v, t); top = Math.max(top, g); }   // 0.15 g, first seen at 2.8 km/h
        assert.ok(Math.abs(g - 0.15) < 0.005 && top < 0.16, g + ', at most ' + top);
        for (let i = 0; i < 20; i++) { t += 100; g = acc.feed(v, t); }
        assert.strictEqual(g, 0);
        assert.strictEqual(acc.feed(v - 30, t + 60000), 0, 'a gap is no braking');
        assert.strictEqual(acc.feed(v, t - 5000), 0, 'nor is a clock set back');
    }],
];
