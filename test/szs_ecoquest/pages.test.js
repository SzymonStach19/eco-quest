'use strict';
/* The pages drawn from real progress: the comparison with the driver's best similar trip, the streak after a missed day,
 * nothing on top of each other with five players and long names. */
const assert = require('assert');
const path = require('path');
const Module = require('module');

const KIT = path.join(__dirname, '..', '..', 'kit', 'runtime'), APP = path.join(__dirname, '..', '..', 'apps', 'szs_ecoquest');
const real = Module._resolveFilename;
Module._resolveFilename = function (req, parent) { return real.call(this, /^\.\/kit\//.test(req) ? path.join(KIT, req.slice(6)) : req, parent); };
const P = require(path.join(APP, 'pages.js'));
Module._resolveFilename = real;
const { Recorder } = require(path.join(KIT, 'record.js'));
const cfg = require(path.join(APP, 'config.js')), Pg = require(path.join(APP, 'progress.js')), L = require(path.join(APP, 'league.js'));
const t = require(path.join(KIT, 'themes.js')).theme('m_tricolour');

const DAY = 86400000, T0 = new Date('2026-12-14T08:00:00').getTime();
const trip = (score, km, at) => ({ km, evKm: km, regenKwh: 0.1, coastSec: 60, driveSec: 900, stops: 5, slows: 1, smooth: 5, hard: 0, launches: 4, gentle: 4, hardLaunch: 0, kicks: 0,
    regenBonus: 0, points: 300, score, maxLaunchG: 0.15, startMs: at - 900000, endMs: at, ambient: 5, startHour: 8 });
/** Every text of page i with where it goes: [{ s, x0, x1, y }]. */
function texts(i, m) {
    const r = new Recorder(1600, 520, { textScale: 1 }).reset(), draw = r.text.bind(r), out = [];
    r.text = function (s, x, y, size, c, o) {
        const w = r.textWidth(String(s), size, o || {}), a = (o && o.align) || 'left', x0 = a === 'right' ? x - w : a === 'center' ? x - w / 2 : x;
        out.push({ s: String(s), x0, x1: x0 + w, y, size });
        return draw(s, x, y, size, c, o);
    };
    P.draw(i, r, t, m);
    return out;
}
const onTop = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1 && Math.abs(a.y - b.y) < Math.min(a.size, b.size) * 0.7;
function clashes(list) {
    const bad = [];
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => { if (a.s.trim() && b.s.trim() && onTop(a, b)) bad.push(a.s + ' / ' + b.s); }));
    return bad;
}
function model(states, now, over) {
    const st = states[0], v = Pg.view(st, cfg, now), last = st.history[0], pr = Pg.ranking(states, cfg, now);
    return Object.assign({ v, me: st.id, parked: true, achPage: 0, table: 'ranking', sort: 'season', act: {}, toast: null, seasonName: 'grudzień 2026', league: cfg.league,
        trip: { live: null, last, events: [], ghost: last && last.ghost }, rank: pr, ach: v.ach }, over);
}
const NAMES = ['Kierowca-Z-Długą Nazwą Ąę', 'Szymon', 'Kierowca O Dłuższej Nazwie', 'Ola', 'Gość'];
function players(n, now) {
    return NAMES.slice(0, n).map((name, i) => {
        const s = Pg.newPlayer('p' + (i + 1), name.slice(0, 24), now);
        for (let d = 0; d < 3; d++) { const tr = trip(60 + 10 * d, 8 + i, now - (2 - d) * DAY); Pg.applyTrip(s, tr, cfg, null, now - (2 - d) * DAY); L.applyTrip(s, tr, cfg, {}, now - (2 - d) * DAY); }
        return s;
    });
}

module.exports = [
    ['Trasa compares the last trip with the best similar one before it; not while driving, not without one', () => {
        const s = Pg.newPlayer('p1', 'Szymon', T0);
        const line = (m) => texts(1, m).map((x) => x.s).filter((x) => /najlepszej podobnej/.test(x));
        Pg.applyTrip(s, trip(70, 8, T0), cfg, null, T0);
        assert.deepStrictEqual(line(model([s], T0)), [], 'the first one has nothing to beat');
        Pg.applyTrip(s, trip(82, 8.4, T0 + DAY), cfg, null, T0 + DAY);
        assert.deepStrictEqual(line(model([s], T0 + DAY)), ['+12 pkt względem Twojej najlepszej podobnej trasy']);
        Pg.applyTrip(s, trip(75, 8.1, T0 + 2 * DAY), cfg, null, T0 + 2 * DAY);
        const saved = JSON.parse(JSON.stringify(s));
        assert.deepStrictEqual(line(model([saved], T0 + 2 * DAY)), ['-7 pkt względem Twojej najlepszej podobnej trasy']);
        Pg.applyTrip(s, trip(90, 30, T0 + 3 * DAY), cfg, null, T0 + 3 * DAY);
        assert.deepStrictEqual(line(model([s], T0 + 3 * DAY)), [], 'another length');
    }],
    ['the streak shown, and what it multiplies, is the one a missed day has left', () => {
        const s = Pg.newPlayer('p1', 'Szymon', T0);
        for (let d = 0; d < 8; d++) Pg.applyTrip(s, trip(80, 8, T0 + d * DAY), cfg, null, T0 + d * DAY);
        const at = (d) => { const v = Pg.view(s, cfg, T0 + d * DAY); return [v.streak.days, v.mult]; };
        assert.deepStrictEqual(at(7), [8, 1.4]);
        assert.deepStrictEqual(at(8), [8, 1.4], 'today can still go on with it');
        assert.deepStrictEqual(at(9), [4, 1.2], 'a day missed');
        assert.deepStrictEqual(at(20), [4, 1.2]);
        const live = Pg.liveView(s, { points: 100 }, cfg, T0 + 9 * DAY);
        assert.strictEqual(live.liveXp, 120, 'as it will be counted');
        const rep = Pg.applyTrip(s, trip(30, 8, T0 + 9 * DAY), cfg, null, T0 + 9 * DAY);      // a poor trip adds no day
        assert.strictEqual(rep.mult, 1.2);
        Pg.applyTrip(s, trip(80, 8, T0 + 9 * DAY), cfg, null, T0 + 9 * DAY);
        assert.strictEqual(s.streak.days, 5);
    }],
    ['no text on top of another, with five players and long names, on any page', () => {
        const now = T0 + 5 * DAY, all = players(5, now);
        const ev = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ kind: 'smooth', points: i % 4 ? 20 : -10, text: i % 4 ? 'Płynne zatrzymanie' : 'Mocne hamowanie' }));
        [0, 1, 2, 3, 4].forEach((i) => {
            const m = model(all, now, {}); m.trip.events = ev;
            assert.deepStrictEqual(clashes(texts(i, m)), [], P.TABS[i]);
        });
        [1, 4, 5].forEach((n) => {
            const some = all.slice(0, n);
            assert.deepStrictEqual(clashes(texts(5, model(some, now))), [], 'the ranking of ' + n);
            const rows = L.table(some, cfg, now).map((r) => Object.assign({ tier: 'Nowicjusz', level: 3 }, r));
            assert.deepStrictEqual(clashes(texts(5, model(some, now, { table: 'league', sort: 'pts', rank: rows }))), [], 'the league of ' + n);
        });
    }],
];
