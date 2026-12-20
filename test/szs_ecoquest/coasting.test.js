'use strict';
/* What counts as coasting: the petrol engine off and the foot off the gas. The values are such as the X5 45e's logs show:
 * the electric needle goes 0, 2, 3, 4, 7, 9 %, and read 2 % at a steady 45-50 km/h on electricity; the drive torque
 * moves with the engine off too (0 to some 150 Nm); parked the needle reads 15 / 15. */
const assert = require('assert');
const cfg = require('../../apps/szs_ecoquest/config');
const H = require('../../apps/szs_ecoquest/hybrid');
const { createTrip } = require('../../apps/szs_ecoquest/trip');

/** sec seconds at a steady speed (ten samples a second) after two seconds that count nothing; x: what differs. */
function steady(sec, x) {
    const t = createTrip(cfg, 0), got = [];
    let ms = 0;
    for (let i = 0; i < 20; i++) { ms += 100; t.feed({ speed: 50, rpm: 0, gLong: 0, drive: 20, recup: 0, eco: true }, ms); }
    for (let i = 0; i < sec * 10; i++) { ms += 100; t.feed(Object.assign({ speed: 50, rpm: 0, gLong: 0, drive: 0, recup: 0, eco: true }, x), ms).forEach((e) => got.push(e)); }
    return { sec: t.summary(ms).coastSec, got, t };
}
const counts = (x) => Math.round(steady(10, x).sec);

module.exports = [
    ['coasting: the engine off and the needle at zero; light recuperation too', () => {
        assert.strictEqual(counts({}), 10);
        assert.strictEqual(counts({ recup: 3 }), 10, 'the foot off: a little recuperation');
        assert.strictEqual(counts({ recup: 12 }), 0, 'recuperating is no coasting');
    }],
    ['light gas on electricity is no coasting: the needle reads 2 % at a steady 50 km/h', () => {
        [2, 3, 4, 7].forEach((drive) => assert.strictEqual(counts({ drive }), 0, drive + ' %'));
    }],
    ['with the petrol engine running it is no coasting, though the electric needle stays at zero', () => {
        [800, 1300, 2500].forEach((rpm) => assert.strictEqual(counts({ rpm }), 0, rpm + ' rpm'));
        assert.strictEqual(counts({ rpm: 1300, nm: 40 }), 0);
    }],
    ['what is not known is not coasting: no needle, or no engine speed', () => {
        assert.strictEqual(counts({ drive: null, recup: null }), 0);
        assert.strictEqual(counts({ drive: undefined, recup: undefined }), 0);
        assert.strictEqual(counts({ rpm: null }), 0);
    }],
    ['gas too light for the needle shows in the drive torque', () => {
        assert.strictEqual(counts({ nm: 0 }), 10);
        assert.strictEqual(counts({ nm: 5 }), 10, 'next to nothing');
        assert.strictEqual(counts({ nm: 35 }), 0);
        assert.strictEqual(counts({ nm: null }), 10, 'a car without that signal: by the needle');
    }],
    ['the trip says for the log where the time went, and what a percent of the needle is in kW', () => {
        const m = steady(40, { drive: 2 }).t.measured();
        assert.strictEqual(Math.round(m.rolling.needle), 42, JSON.stringify(m.rolling));
        assert.strictEqual(Math.round(m.rolling.coast || 0), 0);
        assert.ok(m.driveKw > 0.1 && m.driveKw < 10, 'kW a percent: ' + m.driveKw);
        assert.ok(Math.round(steady(10, { nm: 35 }).t.measured().rolling.torque) === 10);
        assert.ok(Math.round(steady(10, { rpm: 1300 }).t.measured().rolling.engine) === 10);
    }],
    ['the needle with both ends up (parked, the signal not filled) is no value', () => {
        const needle = (d, c) => H.decodeNeedle({ displayActualValuePowerRelativeDrivingElectric: d, displayActualValuePowerRelativeRecuperation: c });
        assert.strictEqual(needle(15, 15), null);
        assert.deepStrictEqual(needle(2, 0), { drive: 2, recup: 0 });
        assert.deepStrictEqual(needle(0, 6), { drive: 0, recup: 6 });
        assert.deepStrictEqual(needle(0, 0), { drive: 0, recup: 0 });
        assert.strictEqual(needle(255, 255), null);
    }],
    ['the car starting up or falling asleep names no driving mode', () => {
        const mode = (m) => H.decodeDriveMode({ actualValueModeDrivingExperience: m });
        ['SIGNAL_UNBEFUELLT', 'INITIALISIERUNG', 'SIGNAL_UNGUELTIG', 0, 255].forEach((m) => assert.strictEqual(mode(m), null, String(m)));
        assert.deepStrictEqual(mode('PHEV_HYBRID_ECO'), { name: 'PHEV_HYBRID_ECO', eco: true });
        assert.deepStrictEqual(mode('PHEV_SPORT_PLUS'), { name: 'PHEV_SPORT_PLUS', eco: false });
    }],
    ['full power is a kick-down, also where the car is too fast for 0.4 g', () => {
        const kicks = (nm, rpm) => {
            const t = createTrip(cfg, 0);
            for (let ms = 100; ms <= 4000; ms += 100) t.feed({ speed: 110, rpm, nm, gLong: 0.2, drive: 0, recup: 0 }, ms);
            return t.summary(4000).kicks;
        };
        assert.strictEqual(kicks(550, 3200), 1, '184 kW');
        assert.strictEqual(kicks(400, 2500), 0, 'brisk: 105 kW');
        assert.strictEqual(kicks(null, 3200), 0);
    }],
];
