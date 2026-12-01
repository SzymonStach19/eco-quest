'use strict';
/* The BMW driver profile picks the driver (profiles.js), the driving mode decoder and no coasting in SPORT / SPORT+. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cfg = require('../../apps/szs_ecoquest/config');
const { createStore } = require('../../apps/szs_ecoquest/store');
const { createProfiles, profileOf } = require('../../apps/szs_ecoquest/profiles');
const { decodeDriveMode } = require('../../apps/szs_ecoquest/hybrid');
const { createTrip } = require('../../apps/szs_ecoquest/trip');

const quiet = { info() {}, warn() {}, error() {} };
function make(n, dir) {
    const d = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'eq-prof-'));
    const store = createStore(fs, d, cfg, quiet);
    while (store.players().length < n) store.add();
    const pr = createProfiles({ store, drivers: () => store.players().slice(0, n), log: quiet });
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
    ['the first profile goes to the active driver, a second to the next free one, and they switch back', () => {
        const r = make(2);
        assert.strictEqual(r.pr.seen('A', false), null, 'p1 drives already');
        assert.strictEqual(r.store.links().A, 'p1');
        const b = r.pr.seen('B', false);
        assert.strictEqual(b.id, 'p2'); assert.strictEqual(r.store.active(), 'p2');
        assert.strictEqual(r.pr.seen('A', false).id, 'p1');
        assert.strictEqual(r.pr.seen('A', false), null, 'the same again changes nothing');
    }],
    ['during a trip the driver changes only when it ends', () => {
        const r = make(2);
        r.pr.seen('A', false);
        assert.strictEqual(r.pr.seen('B', true), null);
        assert.strictEqual(r.store.active(), 'p1');
        assert.strictEqual(r.pr.settle().id, 'p2');
        assert.strictEqual(r.pr.settle(), null);
    }],
    ['every driver taken: the new profile stays on the active one, unlinked', () => {
        const r = make(1);
        r.pr.seen('A', false);
        assert.strictEqual(r.pr.seen('B', false), null);
        assert.strictEqual(r.store.links().B, undefined);
        assert.strictEqual(r.store.active(), 'p1');
    }],
    ['"Zmień kierowcę" moves the signed-in profile to the picked driver, kept on disk', () => {
        const r = make(3);
        r.pr.seen('A', false);
        r.store.setActive('p3'); r.pr.manual('p3');
        const again = make(3, r.d);
        assert.strictEqual(again.store.links().A, 'p3');
        again.store.setActive('p1');
        assert.strictEqual(again.pr.seen('A', false).id, 'p3');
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
    ['the linked driver takes the BMW profile name, as a string or a record', () => {
        const { nameOf } = require('../../apps/szs_ecoquest/profiles');
        assert.strictEqual(nameOf({ name: 'Szymon' }), 'Szymon');
        assert.strictEqual(nameOf({ firstName: ' Ola ' }), 'Ola');
        assert.strictEqual(nameOf(''), null);
        const r = make(2);
        r.pr.seen('A', false);
        assert.strictEqual(r.pr.named('A', { name: 'Szymon' }), true);
        assert.strictEqual(r.store.players()[0].name, 'Szymon');
        assert.strictEqual(r.store.load('p1').name, 'Szymon');
        assert.strictEqual(r.pr.named('A', 'Szymon'), false, 'the same name: no change');
        assert.strictEqual(r.pr.named('B', 'Gość'), false, 'a profile with no driver renames nobody');
    }]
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
        function FakeCR() { conns++; }
        FakeCR.prototype.on = () => {};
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
        assert.deepStrictEqual(made.map((m) => m.target), ['hud', 'panel']);
        assert.ok(out.shown('panel') && out.shown('hud'));
        out.show(e, placesOf('panel'));
        assert.ok(out.shown('panel') && !out.shown('hud'), 'the HUD hidden');
        out.hide();
        assert.ok(!out.shown());
        assert.strictEqual(conns, 1, 'one connection');
    }]
);
module.exports.push(
    ['a Guest profile gets no driver: its link is undone and the driver before it drives again', () => {
        const { guestOf } = require('../../apps/szs_ecoquest/profiles');
        assert.ok(guestOf('GUEST', null)); assert.ok(guestOf(null, 'Gość')); assert.ok(!guestOf('DRIVER', 'Szymon'));
        const r = make(2);
        r.pr.seen('A', false);                                   // p1
        assert.strictEqual(r.pr.seen('G', false).id, 'p2', 'linked before its type is known');
        const back = r.pr.guest('G');
        assert.strictEqual(back.id, 'p1'); assert.strictEqual(r.store.active(), 'p1');
        assert.strictEqual(r.store.links().G, undefined);
        assert.strictEqual(r.pr.named('G', 'Gość'), false, 'no renaming for a guest');
        assert.strictEqual(r.pr.seen('A', false), null);
        assert.strictEqual(r.pr.seen('G', false), null, 'a guest again: nothing changes');
        assert.strictEqual(r.store.active(), 'p1');
        r.pr.manual('p2');
        assert.strictEqual(r.store.links().G, undefined, 'a pick never links the guest');
    }],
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
