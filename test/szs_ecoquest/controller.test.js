'use strict';
/* kit display: a renderer READY that says "no controller" is asked again (the connection dropped, so the client
 * connects again and gets a new READY), until it says yes; then it stops asking. */
const assert = require('assert');
const path = require('path');
const D = require(path.join(__dirname, '..', '..', 'kit', 'runtime', 'display.js'));

module.exports = [
    ['no controller at READY: the connection is dropped after 10 s, for a minute at most; a yes stops it', () => {
        const Display = D.Display || D;
        const proto = Display.prototype;
        const timers = [], lines = [];
        const realSet = global.setTimeout, realClear = global.clearTimeout;
        global.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
        global.clearTimeout = () => {};
        try {
            let drops = 0;
            const gpu = { native: true, info: { controller: false }, sock: { destroy: () => { drops++; } } };
            const self = { gpu, log: { info: (m) => lines.push(m), warn: (m) => lines.push('WARN ' + m) } };
            proto._controllerCheck.call(self, gpu);
            assert.strictEqual(timers.length, 1); assert.strictEqual(timers[0].ms, 10000);
            assert.ok(lines.some((l) => /no controller for us/.test(l)));
            timers[0].fn();
            assert.strictEqual(drops, 1, 'dropped to connect again');
            for (let i = 0; i < 5; i++) proto._controllerCheck.call(self, gpu);
            assert.strictEqual(timers.length, 6, 'six tries in all');
            proto._controllerCheck.call(self, gpu);
            assert.strictEqual(timers.length, 6, 'then it stops');
            assert.ok(lines.some((l) => /not asking again/.test(l)));
            gpu.info.controller = true;
            const before = timers.length;
            proto._controllerCheck.call(self, gpu);
            assert.strictEqual(timers.length, before, 'no more asking');
            assert.ok(lines.some((l) => /has the controller for us now/.test(l)));
            assert.strictEqual(self.ctlTries, 0);
        } finally { global.setTimeout = realSet; global.clearTimeout = realClear; }
    }],
];
