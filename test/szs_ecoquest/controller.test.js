'use strict';
/* kit display and the iDrive controller, over a real socket to a stand-in for the renderer. The renderer says at READY
 * whether the controller is free just then: right after a Store update it is not (the Store is on screen and holds it
 * with a renderer of its own). What counts is that the app goes on asking (X_GRAB, twice a second): the renderer hands
 * it over to the app on screen once it is free, on the same connection (native/mgu-render src/main.c ctl_gate_update). */
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const KIT = path.join(__dirname, '..', '..', 'kit', 'runtime');
const X = { GRAB: 0x4d520002, READY: 0x4d520101, STATE: 0x4d520102, CCU: 0x4d520103 };
const wait = (ms) => new Promise((res) => setTimeout(res, ms));
const pack = (type, words) => { const b = Buffer.alloc(8 + words.length * 4); b.writeUInt32LE(type, 0); b.writeUInt32LE(words.length * 4, 4); words.forEach((w, i) => b.writeUInt32LE(w >>> 0, 8 + i * 4)); return b; };

/** A renderer that answers HELLO as mgu-render does; free(): the controller may be had. It sends a knob event only to an app that asks and only while free. */
function renderer(sock, free) {
    const seen = { hellos: 0, grabs: 0, conn: null };
    const srv = net.createServer((c) => {
        let buf = Buffer.alloc(0);
        c.on('error', () => {});
        c.on('data', (d) => {
            buf = Buffer.concat([buf, d]);
            while (buf.length >= 8 && buf.length >= 8 + buf.readUInt32LE(4)) {
                const type = buf.readUInt32LE(0), len = buf.readUInt32LE(4), p = buf.slice(8, 8 + len);
                buf = buf.slice(8 + len);
                if (type === 1) { seen.hellos++; seen.conn = c; c.write(Buffer.concat([pack(X.READY, [1, 1, 1 | (free() ? 2 : 0) | 4]), pack(101, [1, 1920, 720, 1]), pack(X.STATE, [1, 1, 1])])); }
                if (type === X.GRAB && len >= 4) seen.grabs = p.readUInt32LE(0) ? seen.grabs + 1 : 0;
            }
        });
    });
    seen.turn = (count) => { if (free() && seen.grabs) seen.conn.write(Buffer.concat([Buffer.from(new Uint32Array([X.CCU, 8]).buffer), Buffer.from([1, count >> 8, count & 255, 0, 0, 0, 0, 0])])); };
    seen.close = () => new Promise((res) => { if (seen.conn) seen.conn.destroy(); srv.close(res); });
    return new Promise((res) => srv.listen(sock, () => res(seen)));
}

function display(sock) {
    process.env.MGU_RENDERD_SOCKET = sock;
    const mine = ['renderd.js', 'display.js'].map((f) => path.join(KIT, f)), kept = mine.map((f) => require.cache[f]);
    mine.forEach((f) => { delete require.cache[f]; });
    const { Display } = require(mine[1]);
    mine.forEach((f, i) => { if (kept[i]) require.cache[f] = kept[i]; else delete require.cache[f]; });
    delete process.env.MGU_RENDERD_SOCKET;
    const vis = [], lines = [];
    let on = false;
    const ui = { onVisible: (fn) => vis.push(fn), onFocus: () => {}, isVisible: (n) => n === 'MAIN' && on, hasFocus: () => true, visible: () => {}, rhmi: { getByName: () => null }, close: () => Promise.resolve() };
    const log = { info: (m) => lines.push(m), warn: (m) => lines.push('WARN ' + m), error: (m) => lines.push('ERR ' + m) };
    const spec = { id: 'szs_test', title: 'Test', screens: [{ name: 'MAIN', kind: 'canvas', buttons: [['BTN_SETTINGS', 'Settings']] }] };
    const d = new Display(ui, log, spec, { get: () => undefined, onChange: () => {} }, () => require(path.join(KIT, 'themes.js')).theme('m_tricolour'));
    return { d, lines, show: (v) => { on = v; vis.forEach((fn) => fn('MAIN', v)); } };
}

module.exports = [
    ['the controller was not free when the app connected: it goes on asking, and the knob comes once it is, without a new connection', async () => {
        const sock = path.join(os.tmpdir(), 'eq-ctl-' + process.pid + '.sock');
        let store = true;                                                           // the Store is on screen
        const r = await renderer(sock, () => !store);
        const a = display(sock);
        a.d.tabInfo = { tabs: ['One', 'Two', 'Three'], sel: 0, badges: [] };
        try {
            const end = Date.now() + 3000;
            while (!a.d.gpu.ready && Date.now() < end) await wait(10);
            assert.ok(a.d.gpu.ready && a.d.gpu.info && a.d.gpu.info.controller === false, 'READY said no');
            store = false; a.show(true);                                            // the Store left, the app opened
            await wait(1300);
            assert.ok(r.grabs >= 2, 'asked again and again: ' + r.grabs);
            r.turn(100); r.turn(101); r.turn(102);
            await wait(150);
            assert.strictEqual(a.d.focusKey, 'tab:1', 'the knob moves along the tabs');
            assert.strictEqual(r.hellos, 1, 'on the one connection: the picture never goes');
            assert.ok(!a.lines.some((l) => /^ERR/.test(l)), a.lines.join('\n'));
        } finally { a.d.gpu.close(); clearInterval(a.d.keepTimer); await r.close(); try { fs.unlinkSync(sock); } catch (e) { /* gone with the server */ } }
    }],
];
