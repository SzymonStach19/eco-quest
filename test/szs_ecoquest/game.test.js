'use strict';
/* Eco Quest's rules end to end on simulated drives: the trip engine's events and score, XP and levels held at a tier's
 * top until its gate is met, streaks, challenges, chests, the wallet, achievements, the ghost, the store. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('../../apps/szs_ecoquest/config');
const Rl = require('../../apps/szs_ecoquest/rules');
const Pg = require('../../apps/szs_ecoquest/progress');
const { createTrip } = require('../../apps/szs_ecoquest/trip');
const { createStore } = require('../../apps/szs_ecoquest/store');

/**
 * A drive at 10 Hz: legs of [seconds, from km/h, to km/h, opts]; opts: { ev: engine off, recup %, drive % }.
 * The acceleration follows the speed change (g = dv/dt / 9.81).
 */
function drive(legs, t0) {
    const trip = createTrip(cfg, t0), events = [];
    let t = t0;
    legs.forEach((leg) => {
        const sec = leg[0], a = leg[1], b = leg[2], o = leg[3] || {}, n = Math.round(sec * 10);
        const g = (b - a) / 3.6 / sec / 9.81;
        for (let i = 0; i <= n; i++) {
            const v = a + (b - a) * i / n;
            t += 100;
            const braking = g < -0.02, cruising = Math.abs(g) < 0.01;
            const ev = trip.feed({ speed: v, rpm: o.ev ? 0 : 1500, gLong: g, recup: braking ? (o.recup === undefined ? 40 : o.recup) : 0,
                drive: braking || (cruising && o.coast) ? 0 : (o.drive === undefined ? 20 : o.drive), ambient: o.ambient === undefined ? 10 : o.ambient }, t);
            Array.prototype.push.apply(events, ev);
        }
    });
    return { trip, events, end: t };
}
// one city block: launch to 50, cruise, coast, brake to a stop
const gentleBlock = (ev) => [[9, 0, 50, { ev }], [20, 50, 50, { ev }], [8, 50, 50, { ev, coast: true }], [10, 50, 0, { ev, recup: 45 }], [3, 0, 0, { ev }]];
const roughBlock = [[2.5, 0, 50, { drive: 100 }], [20, 50, 50], [2.2, 50, 0, { recup: 10 }], [3, 0, 0]];
const repeat = (block, n) => { let out = []; for (let i = 0; i < n; i++) out = out.concat(block); return out; };
const DAY = 86400000, T0 = new Date('2026-11-30T08:00:00').getTime();

module.exports = [
    ['trip: a gentle electric city drive earns smooth stops, gentle launches, coasting and electric km; it scores high', () => {
        const d = drive(repeat(gentleBlock(true), 6), T0), s = d.trip.summary(d.end);
        assert.strictEqual(s.stops, 6); assert.strictEqual(s.smooth, 6); assert.strictEqual(s.hard, 0);
        assert.strictEqual(s.launches, 6); assert.strictEqual(s.gentle, 6);
        assert.ok(s.coastSec >= 40, 'coasting ' + s.coastSec);
        assert.ok(Math.abs(s.evKm - s.km) < 0.01 && s.km > 1.5, s.km + ' km, ' + s.evKm + ' on electric');
        assert.ok(s.regenKwh > 0, 'energy back');
        assert.ok(s.score >= 85, 'score ' + s.score);
        assert.ok(d.events.some((e) => e.kind === 'regen'), 'full regen bonus');
        assert.ok(s.points > 300, 'points ' + s.points);
    }],
    ['trip: a rough drive gets hard stops, hard launches and kick-downs; it scores low and earns few points', () => {
        const d = drive(repeat(roughBlock, 6), T0), s = d.trip.summary(d.end);
        assert.strictEqual(s.hard, 6); assert.strictEqual(s.hardLaunch, 6); assert.ok(s.kicks >= 1);
        assert.strictEqual(s.evKm, 0);
        assert.ok(s.score <= 15, 'score ' + s.score);
        assert.strictEqual(s.points, 0, 'points never go under 0');
    }],
    ['trip: bad samples (no speed, garbage, a time gap) are skipped or capped, never thrown', () => {
        const trip = createTrip(cfg, T0);
        assert.deepStrictEqual(trip.feed(null, T0), []);
        assert.deepStrictEqual(trip.feed({ speed: 'x' }, T0 + 100), []);
        trip.feed({ speed: 50 }, T0 + 200); trip.feed({ speed: 50 }, T0 + 60 * 60 * 1000);   // a 1 h gap counts as 2 s
        assert.ok(trip.summary().km < 0.05);
    }],
    ['levels: XP per level grows; the level is held at the tier top until its gate, then the waiting XP flows on', () => {
        assert.ok(Rl.xpForLevel(10) > Rl.xpForLevel(2));
        const s = Pg.newPlayer('p1', 'Driver 1', T0);
        s.xp = 5000;
        let v = Pg.view(s, cfg, T0);
        assert.deepStrictEqual([v.level, v.tier, v.atTop], [5, 'Nowicjusz', true]);
        assert.ok(v.waiting > 0, 'XP waiting');
        assert.deepStrictEqual(v.gate.map((c) => [c.now, c.goal, c.done]), [[0, 5, false], [0, 10, false], [0, 1, false]]);
        s.totals.good60 = 5; s.totals.smooth = 10;
        assert.strictEqual(Pg.levelState(s, Rl.dayKey(T0)).tier, 0, 'one condition still open: held');
        s.totals.dailyDone = 1;
        const ls = Pg.levelState(s, Rl.dayKey(T0));
        assert.ok(ls.tier >= 1 && ls.lv.level > 5, 'every condition met: through the gate, level ' + ls.lv.level);
        assert.ok(Rl.TIERS.slice(0, -1).every((t) => t.gate.length >= 3), 'every gate has 3 or more conditions');
    }],
    ['a season of good trips: streak and multiplier rise, challenges pay XP, the tier goes up with a theme, achievements unlock', () => {
        const s = Pg.newPlayer('p1', 'Driver 1', T0);
        let reps = [];
        for (let day = 0; day < 8; day++) {
            const t = T0 + day * DAY, d = drive(repeat(gentleBlock(true), 6), t), sum = d.trip.summary(d.end);
            reps.push(Pg.applyTrip(s, sum, cfg, null, d.end));
        }
        assert.strictEqual(s.streak.days, 8); assert.strictEqual(s.streak.best, 8);
        assert.ok(reps[7].mult > reps[0].mult, 'multiplier ' + reps[0].mult + ' -> ' + reps[7].mult);
        assert.ok(s.totals.dailyDone >= 8, 'dailies ' + s.totals.dailyDone);
        assert.ok(reps.some((r) => r.xpBonus > 0), 'challenges paid XP');
        assert.ok(reps.every((r) => r.rewards.length === 0), 'no items any more');
        assert.ok(s.tier >= 1, 'tier ' + s.tier);
        assert.ok(s.themes.indexOf('ice') >= 0, 'Bronze theme');
        ['first_trip', 'smooth_5', 'streak_7'].forEach((id) => assert.ok(s.ach[id], id));
        assert.ok(s.wallet.pln > 0 && s.wallet.kwh > 0, 'wallet ' + JSON.stringify(s.wallet));
        const v = Pg.view(s, cfg, T0 + 7 * DAY);
        assert.ok(v.earned.total > 0 && v.earned.month > 0 && v.earned.last > 0, 'earned ' + JSON.stringify(v.earned));
        assert.ok(s.history.length === 8 && s.history[0].at > s.history[7].at, 'history newest first');
        const h = s.history[0];
        ['stops', 'slows', 'gentle', 'launches', 'hardStops', 'hardLaunch', 'kicks', 'coastSec', 'points'].forEach((k) => assert.ok(typeof h[k] === 'number', 'the last trip keeps ' + k));
        assert.strictEqual(h.hard, h.hardStops + h.hardLaunch + h.kicks);
        assert.ok(isFinite(reps[7].ghost), 'ghost delta against similar trips');
    }],
    ['streak: a missed day halves it (not to 0); a short or poor trip does not count', () => {
        const s = Pg.newPlayer('p1', 'Driver 1', T0);
        s.streak = { days: 6, best: 6, lastDay: Rl.dayKey(T0 - 3 * DAY) };
        const good = drive(repeat(gentleBlock(true), 6), T0);
        Pg.applyTrip(s, good.trip.summary(good.end), cfg, null, good.end);
        assert.strictEqual(s.streak.days, 4, '6 -> 3 + today');
        const rough = drive(repeat(roughBlock, 6), T0 + DAY);
        Pg.applyTrip(s, rough.trip.summary(rough.end), cfg, null, rough.end);
        assert.strictEqual(s.streak.lastDay, Rl.dayKey(T0), 'the rough trip did not count');
    }],
    ['a weekly challenge done pays its XP and counts, no item', () => {
        const s2 = Pg.newPlayer('p2', 'Kierowca 2', T0);
        Pg.ensurePeriods(s2, T0); s2.weekly.ids = ['w_smooth15', 'w_ev30']; s2.weekly.prog.w_smooth15 = 14;
        const d3 = drive(repeat(gentleBlock(true), 2), T0), rep3 = Pg.applyTrip(s2, d3.trip.summary(d3.end), cfg, null, d3.end);
        assert.strictEqual(s2.totals.weeklyDone, 1);
        assert.ok(rep3.xpBonus >= Rl.REWARD.weekly, 'weekly XP ' + rep3.xpBonus);
        assert.deepStrictEqual(rep3.rewards, []);
    }],
    ['ranking: the players by season XP (or by this month\'s earnings), places 1..n', () => {
        const a = Pg.newPlayer('p1', 'Driver 1', T0), b = Pg.newPlayer('p2', 'Driver 2', T0);
        Pg.ensurePeriods(a, T0); Pg.ensurePeriods(b, T0);
        a.season.points = 500; a.season.pln = 4; b.season.points = 300; b.season.pln = 9;
        assert.deepStrictEqual(Pg.ranking([b, a], cfg, T0).map((r) => [r.place, r.id]), [[1, 'p1'], [2, 'p2']]);
        assert.deepStrictEqual(Pg.ranking([a, b], cfg, T0, 'earned').map((r) => [r.place, r.id, r.earned]), [[1, 'p2', 9], [2, 'p1', 4]]);
    }],
    ['early bird: a good trip between 5 and 7 am', () => {
        const s = Pg.newPlayer('p1', 'Driver 1', T0), t = new Date('2026-11-30T06:00:00').getTime(), d = drive(repeat(gentleBlock(true), 4), t);
        Pg.applyTrip(s, d.trip.summary(d.end), cfg, null, d.end);
        assert.ok(s.ach.early_bird);
    }],
    ['challenges: 3 daily and 2 weekly, the same all day, new ones the next day', () => {
        const s = Pg.newPlayer('p1', 'Driver 1', T0);
        Pg.ensurePeriods(s, T0);
        const a = s.daily.ids.slice();
        Pg.ensurePeriods(s, T0 + 3600000);
        assert.deepStrictEqual(s.daily.ids, a);
        assert.strictEqual(a.length, 3); assert.strictEqual(s.weekly.ids.length, 2);
        assert.strictEqual(new Set(a).size, 3);
        Pg.ensurePeriods(s, T0 + DAY);
        assert.strictEqual(s.daily.key, Rl.dayKey(T0 + DAY));
    }],
    ['a damaged saved state is repaired, never thrown', () => {
        const s = Pg.repair({ xp: 'lots', tier: 99, streak: 3, history: {}, totals: null }, cfg);
        assert.deepStrictEqual([s.xp, s.tier, Array.isArray(s.history), s.totals.trips], [0, 0, true, 0]);
        assert.doesNotThrow(() => Pg.view(s, cfg, T0));
    }],
    ['store: players saved and loaded, at most 5, the active one kept; a damaged file is set aside', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecoq-'));
        const st = createStore(fs, dir, cfg, null);
        assert.deepStrictEqual(st.players().map((p) => p.id), ['p1']);
        const p2 = st.add();
        assert.strictEqual(p2, 'p2');
        for (let i = 0; i < 5; i++) st.add();
        assert.strictEqual(st.players().length, 5);
        st.setActive('p2');
        const s = st.load('p2'); s.xp = 1234; st.save(s);
        const st2 = createStore(fs, dir, cfg, null);
        assert.deepStrictEqual([st2.active(), st2.load('p2').xp, st2.load('p2').name], ['p2', 1234, 'Kierowca 2']);
        fs.writeFileSync(path.join(dir, 'player_p3.json'), '{broken');
        const st3 = createStore(fs, dir, cfg, null);
        assert.strictEqual(st3.load('p3').xp, 0);
        assert.ok(fs.existsSync(path.join(dir, 'player_p3.json.bad')));
    }],
];
