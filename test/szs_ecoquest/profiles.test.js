'use strict';
/* Every BMW profile is a player of its own, named after it (profiles.js), the driving mode decoder and no coasting in SPORT / SPORT+. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('../../apps/szs_ecoquest/config');
const { createStore } = require('../../apps/szs_ecoquest/store');
const { createProfiles, profileOf, nameOf, guestOf } = require('../../apps/szs_ecoquest/profiles');
const { decodeDriveMode } = require('../../apps/szs_ecoquest/hybrid');
const { createTrip } = require('../../apps/szs_ecoquest/trip');

const quiet = { info() {}, warn() {}, error() {} };
function make(n, dir) {
    const d = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'eq-prof-'));
    const store = createStore(fs, d, cfg, quiet);
    while (store.players().length < n) store.add();
    const pr = createProfiles({ store, cfg, log: quiet });
    return { d, store, pr };
}

module.exports = [
    ['a profile id from either shape; junk is no profile', () => {
        assert.strictEqual(profileOf('abc-123'), 'abc-123');
        assert.strictEqual(profileOf({ currentUserAccountReference: 'u1' }), 'u1');
        assert.strictEqual(profileOf(''), null);
        assert.strictEqual(profileOf({}), null);
        assert.strictEqual(profileOf('bad id with spaces'), null);
    }],
    ['driving modes: ECO PRO ones by number or name, the rest not', () => {
        assert.deepStrictEqual(decodeDriveMode({ actualValueModeDrivingExperience: 18 }), { name: 'PHEV_HYBRID_ECO', eco: true });
        assert.strictEqual(decodeDriveMode({ actualValueModeDrivingExperience: 'ECO_PRO_PLUS' }).eco, true);
        [7, 8, 9].forEach((m) => assert.strictEqual(decodeDriveMode({ actualValueModeDrivingExperience: m }).eco, true, String(m)));
        ['17', 19, 20, 21, 4, 10, 15, 23, 28].forEach((m) => assert.strictEqual(decodeDriveMode({ actualValueModeDrivingExperience: m }).eco, false, String(m)));
        assert.strictEqual(decodeDriveMode({ actualValueModeDrivingExperience: 99 }), null);
        assert.strictEqual(decodeDriveMode(null), null);
    }],
    ['coasting counted only in ECO PRO (or with the mode unknown)', () => {
        const run = (eco) => {
            const t = createTrip(cfg, 0);
            for (let i = 1; i <= 200; i++) t.feed({ speed: 60, rpm: 1500, gLong: 0, recup: 0, drive: 0, eco }, i * 100);
            return t.summary(20100).coastSec;
        };
        assert.ok(run(true) > 15, 'coasting in ECO PRO');
        assert.ok(run(undefined) > 15, 'the mode not read: counted');
        assert.strictEqual(run(false), 0, 'none in HYBRID / SPORT+');
    }],
];
module.exports.push(
);
module.exports.push(
    ['the level bar moves while driving: the live points as XP, the state untouched', () => {
        const Pg = require('../../apps/szs_ecoquest/progress');
        const st = Pg.newPlayer('p1', 'Kierowca 1', Date.now()), now = Date.now();
        const before = Pg.view(st, cfg, now), v = Pg.liveView(st, { points: 120 }, cfg, now);
        assert.ok(v.liveXp >= 120, 'liveXp ' + v.liveXp);
        assert.ok(v.level > before.level || v.into > before.into, 'the bar moved');
        assert.strictEqual(st.xp, 0, 'nothing saved');
        assert.strictEqual(Pg.liveView(st, { points: -30 }, cfg, now).liveXp, 0);
    }]
);
module.exports.push(
    ['the indicator goes where the setting says: HUD, cluster, both or nowhere, on one connection', () => {
        const { createKombiOut, placesOf } = require('../../apps/szs_ecoquest/kombi');
        const made = [], sets = [];
        let conns = 0, n = 0;
        const on = {};
        function FakeCR() { conns++; this.targets = 'map:1088x480,panel:1920x720,hud:800x480,badge:1920x720'; }
        FakeCR.prototype.on = (ev, fn) => { on[ev] = fn; };
        FakeCR.prototype.status = () => {};
        FakeCR.prototype.connect = () => {};
        FakeCR.prototype.close = () => {};
        FakeCR.prototype.image = (o) => { made.push(o); return ++n; };
        FakeCR.prototype.pixels = () => {};
        FakeCR.prototype.set = (ref, o) => sets.push([made[ref - 1].target, o.visible]);
        const Canvas = function (w, h) { this.d = new Uint8Array(w * h * 4); };
        const out = createKombiOut({ ClusterRender: FakeCR, Canvas, draw: () => {}, cfg, log: quiet, guard: (n0, f) => f });
        const e = { kind: 'coast', label: 'Żeglowanie', value: '5', unit: 's', f: 0.2 };
        assert.deepStrictEqual(placesOf(undefined), { panel: false, hud: true }, 'HUD by default');
        assert.deepStrictEqual(placesOf('off'), { panel: false, hud: false });
        out.show(e, placesOf('hud'));
        assert.deepStrictEqual(made.map((m) => m.target), ['hud']);
        assert.ok(!made[0].exclusive && !made[0].contend);
        out.show(e, placesOf('both'));
        assert.deepStrictEqual(made.map((m) => m.target), ['hud'], 'nothing on the cluster before the service said which places it has');
        out.poll(); on.ready();
        out.show(e, placesOf('both'));
        assert.deepStrictEqual(made.map((m) => m.target), ['hud', 'badge']);
        assert.ok(out.shown('panel') && out.shown('hud'));
        out.show(e, placesOf('panel'));
        assert.ok(out.shown('panel') && !out.shown('hud'), 'the HUD hidden');
        out.hide();
        assert.ok(!out.shown());
        assert.strictEqual(conns, 1, 'one connection');
    }]
);
module.exports.push(
    ['reset: the driver starts over, the old file kept aside, the name kept', () => {
        const Pg = require('../../apps/szs_ecoquest/progress');
        const r = make(1);
        const st = r.store.load('p1'); st.xp = 999; r.store.rename('p1', 'Szymon'); r.store.save(st);
        assert.ok(r.store.reset('p1', Date.now()));
        assert.strictEqual(r.store.load('p1').xp, 0);
        assert.strictEqual(r.store.load('p1').name, 'Szymon');
        assert.ok(fs.readdirSync(r.d).some((f) => /^player_p1\.json\.reset-/.test(f)), 'kept aside');
        const again = make(1, r.d);
        assert.strictEqual(again.store.load('p1').xp, 0, 'saved');
        assert.ok(Pg.view(again.store.load('p1'), cfg, Date.now()).level >= 1);
    }],
    ['the HUD indicator moves with its own setting', () => {
        const { createKombiOut, placesOf } = require('../../apps/szs_ecoquest/kombi');
        const made = [], sets = [];
        function FakeCR() {}
        FakeCR.prototype.on = () => {}; FakeCR.prototype.connect = () => {}; FakeCR.prototype.close = () => {};
        FakeCR.prototype.image = (o) => { made.push(o); return made.length; };
        FakeCR.prototype.pixels = () => {};
        FakeCR.prototype.set = (ref, o) => sets.push([made[ref - 1].target, o]);
        const Canvas = function (w, h) { this.d = new Uint8Array(w * h * 4); };
        const out = createKombiOut({ ClusterRender: FakeCR, Canvas, draw: () => {}, cfg, log: quiet, guard: (n0, f) => f });
        out.setHudOffset(-50);
        out.show({ kind: 'ev', label: 'x', value: '1', unit: 'km', f: 1 }, placesOf('hud'));
        assert.strictEqual(made[0].y, cfg.hud.y - 50);
        out.setHudOffset(50);
        assert.ok(sets.some((s) => s[0] === 'hud' && s[1].y === cfg.hud.y + 50));
    }]
);
module.exports.push(
    ['a new profile waits for its name: the first takes over the player from before, the next ones get new players', () => {
        const r = make(1);
        assert.strictEqual(r.pr.seen('A', false, 0), null, 'waits for the name');
        assert.strictEqual(r.store.links().A, undefined);
        assert.strictEqual(r.pr.named('A', { name: 'Szymon' }, false, 100), null, 'p1 drives already: no switch');
        assert.strictEqual(r.store.links().A, 'p1'); assert.strictEqual(r.store.players()[0].name, 'Szymon');
        r.pr.seen('B', false, 200);
        const b = r.pr.named('B', 'Ola', false, 300);
        assert.deepStrictEqual(b, { id: 'p2', name: 'Ola' });
        assert.strictEqual(r.store.players().length, 2); assert.strictEqual(r.store.active(), 'p2');
        assert.strictEqual(r.pr.seen('A', false, 400).id, 'p1', 'a known profile switches at once');
        assert.strictEqual(r.pr.seen('A', false, 500), null, 'the same again changes nothing');
        assert.strictEqual(r.pr.named('A', 'Szymon S.', false, 600), null);
        assert.strictEqual(r.store.load('p1').name, 'Szymon S.', 'a renamed profile renames its player');
        const again = make(0, r.d);
        assert.strictEqual(again.store.links().B, 'p2', 'kept on disk');
    }],
    ['no name in time: the player is made anyway after nameWaitMs', () => {
        const r = make(1);
        r.pr.named('A', 'Szymon', false, 0); r.pr.seen('A', false, 0);
        r.pr.seen('B', false, 1000);
        assert.strictEqual(r.pr.settle(1000 + cfg.profiles.nameWaitMs - 1), null);
        const b = r.pr.settle(1000 + cfg.profiles.nameWaitMs);
        assert.strictEqual(b.id, 'p2'); assert.strictEqual(r.store.links().B, 'p2');
    }],
    ['during a trip the switch waits for its end', () => {
        const r = make(1);
        r.pr.named('A', 'Szymon', false, 0); r.pr.seen('A', false, 0);
        r.pr.named('B', 'Ola', false, 0);
        assert.strictEqual(r.pr.seen('B', true, 10), null);
        assert.strictEqual(r.store.active(), 'p1');
        assert.strictEqual(r.pr.settle(20).id, 'p2');
        assert.strictEqual(r.pr.settle(30), null);
    }],
    ['every Guest profile shares one player "Gość"; one found out late joins it and its empty player goes', () => {
        assert.ok(guestOf('GUEST', null)); assert.ok(guestOf(null, 'Gość')); assert.ok(!guestOf('DRIVER', 'Szymon'));
        assert.strictEqual(nameOf({ firstName: ' Ola ' }), 'Ola'); assert.strictEqual(nameOf(''), null);
        const r = make(1);
        r.pr.named('A', 'Szymon', false, 0); r.pr.seen('A', false, 0);
        r.pr.seen('G1', false, 10);
        assert.strictEqual(r.pr.named('G1', 'Gość', true, 20).name, 'Gość');
        const g = r.store.guest();
        assert.ok(g); assert.strictEqual(r.store.links().G1, g);
        r.pr.seen('A', false, 30);
        r.pr.seen('G2', false, 40);
        r.pr.named('G2', 'Gast', false, 50);                     // its name came first: looks like a driver...
        const made = r.store.links().G2;
        r.pr.named('G2', null, true, 60);                         // ...then its type says Guest
        assert.strictEqual(r.store.links().G2, g, 'joins the guests');
        assert.ok(!r.store.players().some((p) => p.id === made) || made === g, 'the empty player is gone');
        assert.strictEqual(r.store.players().filter((p) => p.name === 'Gość').length, 1);
    }],
    ['at the most players a new profile drives as the active player', () => {
        const r = make(1);
        for (let i = 0; i < cfg.players.max; i++) { r.pr.seen('P' + i, false, i * 10); r.pr.named('P' + i, 'K' + i, false, i * 10 + 1); }
        assert.strictEqual(r.store.players().length, cfg.players.max);
        const was = r.store.active();
        r.pr.seen('X', false, 1000); r.pr.named('X', 'Za dużo', false, 1001);
        assert.strictEqual(r.store.players().length, cfg.players.max);
        assert.strictEqual(r.store.active(), was);
    }],
    ['the guests never take a player with someone\'s progress; a late Guest gives back the name it took', () => {
        const Pg = require('../../apps/szs_ecoquest/progress');
        const r = make(2);                                         // p1, p2 from before profiles, p2 with trips
        const st2 = r.store.load('p2'); st2.totals.trips = 5; r.store.save(st2); r.store.rename('p2', 'Kierowca 2');
        r.pr.named('A', 'Szymon', false, 0); r.pr.seen('A', false, 0);          // A takes the active p1
        r.pr.seen('G', false, 10); r.pr.named('G', 'Gość', true, 11);
        assert.notStrictEqual(r.store.links().G, 'p2', 'not the player with progress');
        assert.strictEqual(r.store.load('p2').name, 'Kierowca 2');
        const s = make(2);
        const t2 = s.store.load('p2'); t2.totals.trips = 5; s.store.save(t2); s.store.rename('p2', 'Ola stara');
        s.pr.named('A', 'Szymon', false, 0); s.pr.seen('A', false, 0);
        s.pr.seen('X', false, 10); s.pr.named('X', 'Gast', false, 11);       // a Guest that looked like a driver: takes p2...
        assert.strictEqual(s.store.links().X, 'p2');
        s.pr.named('X', null, true, 12);                                       // ...then its type says Guest
        assert.strictEqual(s.store.load('p2').name, 'Ola stara', 'p2 gets its old name back');
        assert.notStrictEqual(s.store.links().X, 'p2', 'and the guest a player of its own');
        assert.strictEqual(s.store.players().filter((p) => p.name === 'Gość').length, 1);
        assert.ok(Pg);
    }],
    ['a profile with no room never renames someone else\'s player', () => {
        const r = make(1);
        for (let i = 0; i < cfg.players.max; i++) { r.pr.seen('P' + i, false, i * 10); r.pr.named('P' + i, 'K' + i, false, i * 10 + 1); }
        r.pr.seen('X', false, 1000); r.pr.named('X', 'Intruz', false, 1001); r.pr.settle(99999);
        assert.ok(!r.store.players().some((p) => p.name === 'Intruz'));
        assert.strictEqual(r.store.links().X, undefined);
    }]
);
module.exports.push(
    ['the top level of a rank: it fills as any other, waits only once full, and the rank moves on only then', () => {
        const Pg = require('../../apps/szs_ecoquest/progress'), Rl = require('../../apps/szs_ecoquest/rules');
        const upTo = (L) => { let x = 0; for (let i = 1; i < L; i++) x += Rl.xpForLevel(i); return x; };
        const realGate = Rl.gateMet, now = Date.now();
        try {
            Rl.gateMet = () => false;
            const s = Pg.newPlayer('p1', 'Kierowca 1', now);
            s.xp = upTo(5) + Math.round(Rl.xpForLevel(5) / 2);       // halfway through level 5
            let v = Pg.view(s, cfg, now);
            assert.deepStrictEqual([v.level, v.atTop, v.waiting], [5, false, 0], 'level 5 still filling: no "XP czeka"');
            s.xp = upTo(6) + 300;                                     // level 5 full, 300 XP past it
            v = Pg.view(s, cfg, now);
            assert.deepStrictEqual([v.level, v.atTop, v.waiting, v.tierIndex], [5, true, 300, 0]);
            Rl.gateMet = () => true;
            s.xp = upTo(5) + 10;                                      // the gate met, level 5 not full: no Brąz yet
            assert.strictEqual(Pg.levelState(s, Rl.dayKey(now)).tier, 0);
            s.xp = upTo(6) + 300;
            const ls = Pg.levelState(s, Rl.dayKey(now));
            assert.strictEqual(ls.tier, 1, 'Brąz once level 5 is full');
            assert.strictEqual(ls.lv.level, 6, 'at level 6 with what waited');
        } finally { Rl.gateMet = realGate; }
    }]
);
module.exports.push(
    ['the HV charge counts half percent: 0..200 raw is 0..100 %', () => {
        const H = require('../../apps/szs_ecoquest/hybrid');
        assert.strictEqual(H.decodeSoc({ displayChargingConditionHighVoltageStorage: 115 }), 57.5);
        assert.strictEqual(H.decodeSoc({ displayChargingConditionHighVoltageStorage: 200 }), 100);
        assert.strictEqual(H.decodeSoc({ displayChargingConditionHighVoltageStorage: 0 }), 0);
        assert.strictEqual(H.decodeSoc({ displayChargingConditionHighVoltageStorage: 255 }), null);
    }]
);
