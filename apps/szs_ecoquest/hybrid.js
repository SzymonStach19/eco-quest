'use strict';
/**
 * hybrid.js - the PHEV signals of M Hybrid Cluster, decoded. Pure, Node 8, never throws (a bad value is null).
 * Field names and ranges follow Cluster+ (chyiz/idrive7-cluster-plus apps/cluster_metrics/signals.js, GPL-3.0; only the
 * names and limits are taken, the code here is our own), which reads them on a G30 530e. [U] on other PHEVs (X5 45e).
 *
 *   decodeNeedle(x)      Efficiencytainment2.statusPowerRelativHybrid -> { drive, recup } (% of the eDRIVE / CHARGE needle;
 *                        one of them is always 0)
 *   decodeSoc(x)         Efficiencytainment2.statusChargeOfBatteryHybrid -> HV charge 0..100 %: the raw value counts
 *                        half percent (0..200; seen on the X5 45e: 109..115 while it charged), more is no value
 *   decodeHvTemp(x, sc)  Efficiencytainment2.statusBatteryTemperature -> C (sc: main.js's scaling, key batteryTemp)
 *   decodeOpMode(x)      Efficiencytainment2.statusOperatingModeHybrid -> the raw mode number (not mapped yet)
 *   decodeErange(x, mi)  KombiIF.displayRangeElectricVehicle -> km (mi: the value comes in miles)
 *   decodeDriveMode(x)   FES.statusFESVehicleDynamicSwitchHMI -> { name, eco } (the driving experience switch; eco: an
 *                        ECO PRO mode, where BMW's coasting works, incl. HYBRID ECO PRO) or null: also for what the
 *                        car says while it starts up or falls asleep (INITIALISIERUNG, SIGNAL_UNBEFUELLT). Names and
 *                        wire numbers as the kit's ambient_config reads them.
 *   edriveRpm(v, d, cfg, now)  the rpm the tach shows for "eDRIVE on the tach": the needle's drive % on the tach's scale
 *                        while the engine is off and the needle is fresh, else the engine's own rpm
 */
const KM_PER_MI = 1.609344;
const isNum = (x) => typeof x === 'number' && isFinite(x);

/** The record that holds a field: the value itself, or the first element of a list under any key. */
function recordWith(x, field) {
    if (!x || typeof x !== 'object') return null;
    if (x[field] !== undefined) return x;
    const keys = Object.keys(x);
    for (let i = 0; i < keys.length; i++) {
        const sub = x[keys[i]];
        if (Array.isArray(sub) && sub[0] && typeof sub[0] === 'object' && sub[0][field] !== undefined) return sub[0];
    }
    return null;
}
/** A plain number, or that field of the record. */
function fieldOf(x, field) {
    if (isNum(x)) return x;
    const r = recordWith(x, field);
    return r ? r[field] : undefined;
}

function decodeNeedle(x) {
    const r = recordWith(x, 'displayActualValuePowerRelativeDrivingElectric');
    if (!r) return null;
    const d = r.displayActualValuePowerRelativeDrivingElectric, c = r.displayActualValuePowerRelativeRecuperation;
    if (!isNum(d) || !isNum(c) || d < 0 || c < 0 || d > 254 || c > 254) return null;    // 255: no value
    if (d > 0 && c > 0) return null;                    // driving and recuperating at once: the signal not filled (15 / 15, seen parked)
    return { drive: Math.min(d, 100), recup: Math.min(c, 100) };
}

function decodeSoc(x) {
    const s = fieldOf(x, 'displayChargingConditionHighVoltageStorage');
    return isNum(s) && s >= 0 && s <= 200 ? s / 2 : null;
}

function decodeHvTemp(x, sc) {
    const raw = fieldOf(x, 'actualValueTemperatureHighVoltageStorage');
    const t = typeof sc === 'function' ? sc('batteryTemp', raw) : null;
    return isNum(t) && t > -40 && t < 85 ? t : null;
}

function decodeOpMode(x) {
    const m = fieldOf(x, 'displayOperatingModeDriveHybrid');
    return isNum(m) && m >= 0 && m < 4095 && Math.floor(m) === m ? m : null;
}

function decodeErange(x, inMiles) {
    const r = fieldOf(x, 'displayRangeElectricVehicle');
    if (!isNum(r) || r < 0 || r >= 4095) return null;
    return inMiles ? r * KM_PER_MI : r;
}

// actualValueModeDrivingExperience: wire numbers -> names (a name may also come as it is)
const MODES = {
    1: 'SPORT_DYNAMIC', 2: 'SPORT_EXPERT', 3: 'SPORT_INDIVIDUAL', 4: 'COMFORT', 5: 'COMFORT_PLUS', 6: 'COMFORT_INDIVIDUAL',
    7: 'ECO_PRO_EFFICIENT', 8: 'ECO_PRO_PLUS', 9: 'ECO_PRO_INDIVIDUAL', 10: 'ADAPTIVE', 15: 'PHEV_SPORT_STANDARD',
    16: 'PHEV_SPORT_INDIVIDUAL', 17: 'PHEV_HYBRID_STANDARD', 18: 'PHEV_HYBRID_ECO', 19: 'PHEV_HYBRID_COMFORT',
    20: 'PHEV_ELECTRIC_STANDARD', 21: 'PHEV_ELECTRIC_INDIVIDUAL', 23: 'PHEV_SPORT_PLUS', 28: 'BOOST',
};

function decodeDriveMode(x) {
    const raw = x && typeof x === 'object' ? fieldOf(x, 'actualValueModeDrivingExperience') : x;
    if (raw === undefined || raw === null || raw === '') return null;
    const n = isNum(raw) ? raw : /^\d+$/.test(String(raw)) ? Number(raw) : null;
    const name = n !== null ? MODES[n] : String(raw).toUpperCase();
    if (!name || /^(SIGNAL|INIT|NICHT|UNBEKANNT|FEHLER|RESERV)/.test(name)) return null;
    return { name, eco: /ECO/.test(name) };
}

function edriveRpm(v, d, cfg, now) {
    const H = cfg.hybrid, rpm = isNum(d.rpm) ? d.rpm : null;
    if (!v.hybridTach) return rpm;
    const fresh = isNum(v.needleAt) && now - v.needleAt >= 0 && now - v.needleAt <= H.needleStaleMs;
    const engineOff = rpm === null || rpm < H.engineOffRpm;
    if (!engineOff || !fresh || !isNum(v.driveNeedle)) return rpm;
    return Math.max(0, Math.min(100, v.driveNeedle)) / 100 * cfg.tach.max;
}

module.exports = { decodeNeedle, decodeSoc, decodeHvTemp, decodeOpMode, decodeErange, decodeDriveMode, edriveRpm, recordWith };
