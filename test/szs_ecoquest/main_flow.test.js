'use strict';
/* main.js end to end: the kit's real Car on a fake signal link, the real cluster-render client against the fake
 * service. It starts with no data and draws the Start page; driving starts a trip; a high recuperation needle puts the
 * indicator on the cluster (one image layer, made visible) and it goes once the needle drops; the buttons wait while
 * moving; P ends the trip; there is no driver button (the BMW profile picks the player); exit closes the layer. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { createFake } = require('./fake_cluster_render');

const KIT = path.join(__dirname, '..', '..', 'kit', 'runtime');
const APP = path.join(__dirname, '..', '..', 'apps', 'szs_ecoquest');
const MAIN = path.join(APP, 'main.js');
const SPEC = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
const { Recorder } = require(path.join(KIT, 'record.js'));
const themes = require(path.join(KIT, 'themes.js'));
const I = { CDS: 'de.bmw.infotainment.vehicle.CDS', V2: 'de.bmw.infotainment.vehicle.Vehicle2', CDS2: 'de.bmw.infotainment.vehicle.CDS2',
    VI: 'de.bmw.infrastructure.VehicleInformation', EFF2: 'de.bmw.infotainment.drivingexcitement.Efficiencytainment2',
    FES: 'de.bmw.infotainment.drivingexcitement.FES', SM: 'de.bmw.infotainment.personalization.SessionManager',
    ACC: 'de.bmw.infotainment.personalization.UserAccount' };
const wait = (ms) => new Promise((res) => setTimeout(res, ms));
async function until(fn, ms, what) {
    const end = Date.now() + (ms || 3000);
    while (Date.now() < end) { if (fn()) return; await wait(10); }
    throw new Error('timed out waiting for ' + what);
}

/** files: { name: content } written to the data folder before the app starts (the default: the logo off, logo.json). */
let starts = 0;
async function start(files) {
    const sock = path.join(os.tmpdir(), 'eq-main-' + process.pid + '-' + (++starts) + '.sock'); // its own: an earlier test's app must not reach this one's fake
    const frames = [], tabs = {}, watched = [], msgs = [], lines = [], subs = {}, clicks = {}, values = {}, listeners = [];
    const fake = createFake(sock, (m) => msgs.push(m), null, { lingerMs: 100 });
    SPEC.settings.forEach((s) => { values[s.key] = s.default; });
    const settings = { get: (k) => values[k], set: (k, v) => { values[k] = v; listeners.forEach((fn) => fn(k, v)); }, onChange: (fn) => listeners.push(fn) };
    const log = { info: (m) => lines.push(m), warn: (m) => lines.push('WARN ' + m), error: (m) => lines.push('ERR ' + m) };
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-main-data-'));
    const seed = files || { 'logo.json': JSON.stringify({ on: false }) };
    Object.keys(seed).forEach((n) => fs.writeFileSync(path.join(dataDir, n), seed[n]));
    const drawn = [];
    const ctx = {
        settings, log, dataDir, spec: SPEC, onTab: (fn) => { tabs.fn = fn; },
        signals: { watch: (iface, inst, h) => { watched.push(iface + '@' + inst); (subs[iface] = subs[iface] || []).push(h); (subs[iface + '@' + inst] = subs[iface + '@' + inst] || []).push(h); return Promise.resolve({ iface, available: true, proxy: null, error: null }); } },
        ui: { isVisible: () => true, onVisible: () => {}, onClick: (n, fn) => { clicks[n] = fn; }, image: () => Promise.resolve(), open: () => Promise.resolve() },
        loop: () => {}, theme: () => themes.theme('m_tricolour'),
        canvas: (w, h) => {
            const r = new Recorder(w, h, { textScale: 1 }).reset(), text = r.text.bind(r);
            frames.push(r);
            r.text = function (s) { drawn.push(String(s)); return text.apply(null, arguments); };
            return r;
        },
    };
    const realResolve = Module._resolveFilename;
    Module._resolveFilename = function (req, parent) {
        if (/^\.\/kit\//.test(req) && parent && parent.filename && path.dirname(parent.filename) === APP) return realResolve.call(this, path.join(KIT, req.slice(6)), parent);
        return realResolve.apply(this, arguments);
    };
    let app = null;
    const id = path.join(KIT, 'mgu.js');
    try {
        process.env.ECOQUEST_CR_SOCKET = sock;
        require.cache[id] = { id, filename: id, loaded: true, exports: { run: (a) => { app = a; } } };
        delete require.cache[MAIN];
        require(MAIN);
        await app.start(ctx);
    } finally {
        Module._resolveFilename = realResolve;
        delete require.cache[id];
        delete process.env.ECOQUEST_CR_SOCKET;
    }
    const feed = (iface, field, v) => (subs[iface] || []).forEach((h) => { if (h[field]) h[field](v); });
    const car = { kmh: null, recup: 0 };
    const timer = setInterval(() => {
        if (car.kmh === null) return;
        feed(I.CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 0 });
        feed(I.EFF2, 'statusPowerRelativHybrid', { displayActualValuePowerRelativeDrivingElectric: car.recup || car.coast ? 0 : 20, displayActualValuePowerRelativeRecuperation: car.recup });
        feed(I.CDS2, 'statusLongitudinalAccelerationMassCenter', { longitudinalAccelerationCentreOfGravity: Math.round(((car.recup ? -0.1 : 0) * 9.80665 + 65) / 0.002) });
        feed(I.V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(car.kmh / 0.015625) });
    }, 50);
    // the page's buttons in the last frame drawn (Recorder targets), pressed as a tap or the controller would
    const press = (key) => { const f = frames[frames.length - 1], t = f && f.targets.filter((x) => x.key === key)[0]; if (!t) throw new Error('no page button ' + key + ' (have ' + frames.slice(-4).map((g) => g.w + 'x' + g.h + ':' + g.targets.map((x) => x.key).join('+')).join(' | ') + ')'); t.run(); };
    const tab = (i) => tabs.fn(i);
    return { press, tab, frames, watched, msgs, lines, clicks, settings, drawn, dataDir, feed, car, fake,
        stop: () => new Promise((res) => { clearInterval(timer); process.emit('exit'); fake.close(res); }) };
}
/** The indicator layer's visibility as the service last heard it (its layer message, then each set). */
const visibleNow = (msgs) => { const v = msgs.filter((m) => (m.op === 'layer' || m.op === 'set') && m.visible !== undefined); return v.length ? !!v[v.length - 1].visible : null; };
const layerOps = (msgs) => msgs.filter((m) => m.op === 'layer' || m.op === 'set');
/** One layer's visibility as the service last heard it (ref: its layer). */
const visibleOf = (msgs, ref) => { const v = msgs.filter((m) => (m.op === 'layer' || m.op === 'set') && m.ref === ref && m.visible !== undefined); return v.length ? !!v[v.length - 1].visible : null; };

module.exports = [
    ['main: starts, drives, shows the indicator on the HUD, ends the trip in P, switches drivers', async () => {
        const r = await start();
        try {
            await until(() => r.drawn.length > 10, 2000, 'the Start page');
            assert.ok(!r.lines.some((l) => /^ERR/.test(l)), r.lines.join('\n'));
            assert.strictEqual(layerOps(r.msgs).length, 0, 'no layer before anything happens');
            assert.ok(r.drawn.some((s) => /Zarobione/.test(s)), 'Start: ' + r.drawn.slice(0, 12).join(','));
            r.car.kmh = 50;
            await until(() => r.lines.some((l) => /trip started/.test(l)), 3000, 'a trip');
            assert.deepStrictEqual(Object.keys(r.clicks).sort(), ['BTN_SETTINGS'].filter((k) => r.clicks[k]), 'no bar buttons but Settings');
            r.drawn.length = 0; r.tab(5);
            await until(() => r.drawn.some((x) => /^Sortuj: /.test(x)), 2000, 'the ranking page with its buttons');
            r.drawn.length = 0;
            r.press('sort');
            await until(() => r.drawn.indexOf('Na postoju') >= 0, 2000, 'the moving note');
            r.tab(0);
            r.car.recup = 45;
            try { await until(() => visibleNow(r.msgs) === true, 3000, 'the indicator shown'); } catch (e) {
                throw new Error(e.message + ': ' + JSON.stringify(r.msgs.slice(0, 6)).slice(0, 900) + ' | ' + r.lines.filter((l) => /kombi|cluster|trip/.test(l)).join('; '));
            }
            assert.ok(r.msgs.some((m) => m.op === 'frame'), 'its pixels went');
            const layer = r.msgs.filter((m) => m.op === 'layer')[0];
            assert.strictEqual(layer.target, 'hud', 'the HUD by default'); assert.strictEqual(layer.kind, 'image');
            r.car.recup = 0;
            await until(() => visibleNow(r.msgs) === false, 5000, 'the indicator hidden');
            r.car.kmh = 0;
            await wait(200);
            r.feed(I.VI, 'statusGearboxDrive', { statusActualStageDrive: 'P' });
            r.car.kmh = null;
            await until(() => r.lines.some((l) => /trip ended \(P\)/.test(l)), 3000, 'the trip ended in P');
            assert.strictEqual(r.clicks.BTN_DRIVER, undefined, 'no "Zmień kierowcę": the BMW profile picks the player');
            r.settings.set('reset', 'yes');
            await until(() => r.lines.some((l) => /^reset: p/.test(l)), 2000, 'the reset');
            assert.strictEqual(r.settings.get('reset'), 'no', 'the choice goes back to Nie');
            // the ranking's two buttons: Sortuj goes XP -> earnings, the table button shows Liga hybrydy, whose own
            // Sortuj goes points -> km on electricity -> cost; each table keeps its own sorting
            r.drawn.length = 0; r.tab(5);
            await until(() => r.drawn.some((x) => x === 'Sortuj: XP sezonu'), 2000, 'the ranking by season XP');
            r.drawn.length = 0; r.press('sort');
            await until(() => r.drawn.some((x) => x === 'Sortuj: zarobione'), 2000, 'by earnings');
            r.drawn.length = 0; r.press('table');
            await until(() => r.drawn.some((x) => /^Liga hybrydy/.test(x)) && r.drawn.some((x) => x === 'Sortuj: punkty'), 2000, 'Liga hybrydy by points');
            r.drawn.length = 0; r.press('sort');
            await until(() => r.drawn.some((x) => x === 'Sortuj: km na prądzie'), 2000, 'the league by electric km');
            r.drawn.length = 0; r.press('table');
            await until(() => r.drawn.some((x) => x === 'Pokaż ligę hybrydy') && r.drawn.some((x) => x === 'Sortuj: zarobione'), 2000, 'the ranking keeps its sorting');

            assert.ok(!r.lines.some((l) => /^ERR/.test(l)), r.lines.filter((l) => /^ERR/.test(l)).join('\n'));
        } finally { await r.stop(); }
    }],
    ['main: every BMW profile is a player named after it; outside ECO PRO no coasting reaches the cluster', async () => {
        const r = await start();
        try {
            await until(() => r.drawn.length > 10, 2000, 'the Start page');
            const reg = () => JSON.parse(fs.readFileSync(path.join(r.dataDir, 'players.json'), 'utf8'));
            r.feed(I.SM, 'currentUserAccountReference', 'profileA');
            await until(() => r.watched.indexOf(I.ACC + '@profileA') >= 0, 2000, 'the name of profile A asked for');
            // the surname and the first name come apart, in any order and again: the first name wins
            r.feed(I.ACC + '@profileA', 'firstName', { firstName: 'Szymon' });
            r.feed(I.ACC + '@profileA', 'name', { name: 'Kowalski' });
            r.feed(I.ACC + '@profileA', 'firstName', { firstName: 'Szymon' });
            r.feed(I.ACC + '@profileA', 'name', { name: 'Kowalski' });
            await until(() => reg().players.some((p) => p.id === 'p1' && p.name === 'Szymon'), 2000, 'p1 called Szymon');
            await wait(100);
            assert.ok(reg().players.some((p) => p.id === 'p1' && p.name === 'Szymon'), 'not the surname: ' + JSON.stringify(reg().players));
            r.feed(I.SM, 'currentUserAccountReference', { currentUserAccountReference: 'profileB' });
            await until(() => r.watched.indexOf(I.ACC + '@profileB') >= 0, 2000, 'the name of profile B asked for');
            r.feed(I.ACC + '@profileB', 'name', { name: 'Ola' });
            await until(() => reg().players.some((p) => p.id === 'p2' && p.name === 'Ola') && reg().active === 'p2', 2000, 'a new player Ola drives');
            await until(() => r.drawn.some((x) => /Jedzie: Ola/.test(x)), 2000, 'told on screen');
            r.feed(I.SM, 'currentUserAccountReference', 'profileA');
            await until(() => reg().active === 'p1', 2000, 'p1 back for profile A');
            assert.strictEqual(reg().players.length, 2);
            r.feed(I.FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 23 });
            await until(() => r.lines.some((l) => /driving mode: PHEV_SPORT_PLUS \(no coasting\)/.test(l)), 2000, 'the mode logged');
            r.car.kmh = 60; r.car.recup = 0;
            r.car.coast = true;
            await wait(cfgCoastWait());
            assert.ok(!r.lines.some((l) => /cluster: coast/.test(l)), 'no coasting in SPORT+');
            r.feed(I.FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 18 });
            await until(() => r.lines.some((l) => /cluster: coast/.test(l)), cfgCoastWait() + 2000, 'coasting in HYBRID ECO PRO');
            assert.ok(!r.lines.some((l) => /^ERR/.test(l)), r.lines.filter((l) => /^ERR/.test(l)).join('\n'));
        } finally { await r.stop(); }
    }],
    ['main: "Gdzie pokazywać wskaźnik" is each BMW profile\'s own: a change is saved for the driver, a new driver gets theirs back', async () => {
        const r = await start();
        try {
            await until(() => r.drawn.length > 10, 2000, 'the Start page');
            const reg = () => JSON.parse(fs.readFileSync(path.join(r.dataDir, 'players.json'), 'utf8'));
            r.feed(I.SM, 'currentUserAccountReference', 'profileA');
            r.feed(I.ACC + '@profileA', 'firstName', { firstName: 'Szymon' });
            await until(() => reg().players.some((p) => p.id === 'p1' && p.name === 'Szymon'), 2000, 'p1 called Szymon');
            r.settings.set('kombiWhere', 'off');
            await until(() => reg().where && reg().where.p1 === 'off', 2000, 'Szymon: nowhere, saved');
            r.feed(I.SM, 'currentUserAccountReference', 'profileB');
            r.feed(I.ACC + '@profileB', 'name', { name: 'Ola' });
            await until(() => reg().active === 'p2', 2000, 'Ola drives');
            assert.strictEqual(r.settings.get('kombiWhere'), 'off', 'a driver who never chose keeps the setting as it is');
            r.settings.set('kombiWhere', 'hud');
            await until(() => reg().where.p2 === 'hud', 2000, 'Ola: the HUD, saved');
            assert.strictEqual(reg().where.p1, 'off', 'Szymon\'s choice untouched');
            r.feed(I.SM, 'currentUserAccountReference', 'profileA');
            await until(() => reg().active === 'p1' && r.settings.get('kombiWhere') === 'off', 2000, 'Szymon back: nowhere again');
            r.feed(I.SM, 'currentUserAccountReference', 'profileB');
            await until(() => reg().active === 'p2' && r.settings.get('kombiWhere') === 'hud', 2000, 'Ola back: the HUD again');
            assert.deepStrictEqual(reg().where, { p1: 'off', p2: 'hud' });
            assert.ok(!r.lines.some((l) => /^ERR/.test(l)), r.lines.filter((l) => /^ERR/.test(l)).join('\n'));
        } finally { await r.stop(); }
    }],
    ['main: the M logo (on by default) is its own layer at the top of the cluster; the indicator then goes at the bottom of the cluster, never the HUD; the Logo M page moves and resizes it', async () => {
        const r = await start({});
        try {
            const LC = require('../../apps/szs_ecoquest/config');
            await until(() => r.msgs.some((m) => m.op === 'layer' && m.kind === 'image' && m.target === 'panel' && m.z === LC.logo.z), 3000, 'the logo layer');
            const lg = r.msgs.filter((m) => m.op === 'layer' && m.z === LC.logo.z)[0];
            assert.ok(lg.y + lg.h / 2 < 260, 'at the top of the cluster: y ' + lg.y);
            assert.ok(Math.abs(lg.x + lg.w / 2 - 960) <= 1, 'in the middle');
            await until(() => visibleOf(r.msgs, lg.ref) === true, 2000, 'the logo shown');
            assert.ok(r.msgs.some((m) => m.op === 'frame' && m.ref === lg.ref), 'its pixels went');
            // driving: the indicator (default "HUD") goes on the cluster, at the bottom, under the logo
            r.car.kmh = 50;
            await until(() => r.lines.some((l) => /trip started/.test(l)), 3000, 'a trip');
            r.car.recup = 45;
            await until(() => r.msgs.some((m) => m.op === 'layer' && m.z === LC.kombi.z), 3000, 'the indicator layer');
            const ind = r.msgs.filter((m) => m.op === 'layer' && m.z === LC.kombi.z)[0];
            assert.strictEqual(ind.target, 'panel', 'with the logo on: the cluster, not the HUD: ' + JSON.stringify(r.msgs.filter((m) => m.op === 'layer').map((m) => [m.ref, m.target, m.z, m.y])));
            assert.ok(ind.y > 520, 'at the bottom of the cluster: y ' + ind.y);
            assert.ok(!r.msgs.some((m) => m.op === 'layer' && m.target === 'hud'), 'nothing on the HUD');
            r.car.recup = 0; r.car.kmh = 0;
            // the Logo M page: 10 px up, a size bigger (a new layer), the switch off hides it
            r.drawn.length = 0; r.tab(6);
            await until(() => r.drawn.some((x) => x === 'Logo M na zegarach'), 2000, 'the Logo M page');
            const reg = () => JSON.parse(fs.readFileSync(path.join(r.dataDir, 'logo.json'), 'utf8'));
            r.press('logo:lift:+');
            await until(() => fs.existsSync(path.join(r.dataDir, 'logo.json')) && reg().lift === LC.logo.lift.def + 10, 2000, '10 px up, saved');
            await until(() => r.msgs.some((m) => m.op === 'set' && m.ref === lg.ref && m.y === lg.y - 10), 2000, 'the layer moved 10 px up');
            r.press('logo:size:+');
            await until(() => r.msgs.some((m) => m.op === 'drop' && m.ref === lg.ref), 2000, 'the old size dropped');
            await until(() => r.msgs.filter((m) => m.op === 'layer' && m.z === LC.logo.z).length === 2, 2000, 'a bigger logo layer');
            assert.strictEqual(reg().size, 48);
            r.press('logo:on:!');
            await until(() => reg().on === false, 2000, 'the logo off, saved');
            const lg2 = r.msgs.filter((m) => m.op === 'layer' && m.z === LC.logo.z)[1];
            await until(() => visibleOf(r.msgs, lg2.ref) === false, 2000, 'the logo hidden');
            assert.ok(!r.lines.some((l) => /^ERR/.test(l)), r.lines.filter((l) => /^ERR/.test(l)).join('\n'));
        } finally { await r.stop(); }
    }],
];
function cfgCoastWait() { return (require('../../apps/szs_ecoquest/config').kombi.coastMinSec + 1) * 1000; }
