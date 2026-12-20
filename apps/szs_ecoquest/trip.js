'use strict';
/**
 * trip.js - one drive, sample by sample: what the driver did and the points it earns. Pure, Node 8, never throws.
 *
 *   const trip = createTrip(cfg, startMs);
 *   trip.feed(sample, tMs) -> [event, ...]   sample: { speed km/h, rpm, gLong g (+ speeding up), recup %, drive %,
 *                                            nm (drive torque, Nm), ambient C, eco: false outside ECO PRO }
 *                                            (missing fields are null); events as they finish:
 *                                            { kind, points, text } (kind: smooth, stop, hardStop, slow, gentle,
 *                                            launch, hardLaunch, coast, kick, ev); a braking or a start also has
 *                                            note: what was measured, for the app's log
 *   trip.summary(endMs) -> { km, evKm, regenKwh, coastSec, driveSec, stops, smooth, hard, launches, gentle,
 *                            hardLaunch, kicks, points, score 0..100, maxLaunchG, startMs, endMs, startHour, ambient }
 *                            (ends the open phases: call it once, at the end)
 *   trip.peek(tMs)       -> the same while driving, the open phases left as they are (the live page, the checkpoint)
 *   trip.now()           -> what goes on this moment, for the cluster's indicator: { coastSec (0 when not coasting),
 *                            recup %, drive %, ev (engine off and moving), speed, t }
 *   trip.measured()      -> for the app's log, to check the rules on the car: { rolling: { coast, engine, unknown, needle,
 *                            torque, regen, sensor } the seconds over coastFromKmh in ECO PRO, by what made them coasting or
 *                            not; driveKw, recupKw: the kW one percent of the needle stands for (null: not seen) }
 *
 * How hard the car brakes or speeds up comes from its speed (createAccel), not from the acceleration sensor: the sensor
 * also feels hills (6 % reads as 0.06 g) and potholes, which made soft stops and starts look rough.
 *
 * The rules (cfg.trip, config.js): a braking phase starts below brakeG from over brakeFromKmh and ends at a stop
 * (under 3 km/h), or when the car is let roll for brakeEndSec. A slow-down counts only when the sensor felt a brake (or
 * recuperation) for brakeFeltSec: with the foot off on a climb the hill slows the car and the sensor feels only the drag. Under brakeRollKmh rolling does not end it: brakes, a few
 * metres of rolling, then the stop is one stop. Its peak deceleration rates it (smooth / normal / hard), a regen bonus when
 * the recuperation needle stayed high. A launch is from under 10 km/h until the car stops speeding up, over launchMinKmh,
 * or reaches 50 (or brakes); every start has its own peak, and one that does not get that far does not count.
 * Coasting is over coastFromKmh with the petrol engine off and the foot off the gas: the electric needle at zero, no drive
 * torque, little regen and nothing but the drag on the sensor, only in ECO PRO (eco not false). The needle shows the
 * e-motor alone (zero while the petrol engine pulls) and reads 2 % at a steady 50 km/h (both seen on the X5 45e). What
 * is not known (no needle, no engine speed) is no coasting. Electric km are with the engine off.
 * A kick (full power or over kickG) costs points, once per kickCooldownMs.
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const STEADY_MS = 1500;                                             // the speed unchanged for this long: no acceleration
const SLOT_MS = 50;                                                 // speeds that come closer together than this are one point

/**
 * The car's own acceleration in g from how its speed changes: least squares over the last winMs (the speed comes about
 * ten times a second). feed(v km/h, tMs) -> g, 0 while the speed is steady and for the first moments after a standstill
 * (a wheel sensor's jump from 0 to 2 km/h is no launch). from() -> the speed at the start of that window.
 * Samples that waited while the app was busy all come at one time: only the newest of them is true now, so it is the one
 * point of that moment (several speeds at one time read as a much steeper change), and a speed that was steady was so
 * until the sample before that moment, or one usual gap between samples ago (gaps: not every car need send ten a second).
 */
function createAccel(winMs) {
    let p = [], seen = null, slot = null, before = null, gaps = [100];            // p: [ms, km/h, its slot's start] at every change of the speed
    return {
        from: () => p[0][1],
        feed(v, t) {
            const last = p[p.length - 1];
            if (slot === null || t < slot || t - slot >= SLOT_MS) { before = seen; slot = t; }      // before: the last sample before this moment's
            if (!last || t < seen || t - seen > 2000 || (v > 0) !== (last[1] > 0)) p = [[t, v, t]];
            else if (v !== last[1]) {
                // steady until now: until the sample before this one, as far back as samples usually lie apart
                const gap = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1];
                if (seen - last[0] > STEADY_MS) p = [[Math.min(before, t - gap), last[1], -Infinity]];
                else if (t - last[2] >= SLOT_MS && last[2] > 0) { gaps.push(t - last[0]); if (gaps.length > 9) gaps.shift(); }
                if (t - last[2] < SLOT_MS) { last[0] = t; last[1] = v; } else p.push([t, v, t]);
            }
            seen = t;
            while (p.length > 3 && t - p[0][0] > winMs) p.shift();
            const end = p[p.length - 1], t0 = p[0][0];
            if (p.length < 2 || t - t0 < winMs / 2 || t - end[0] > STEADY_MS) return 0;
            let n = 0, st = 0, sv = 0, stt = 0, stv = 0;
            const add = (ms, kmh) => { const x = (ms - t0) / 1000; n++; st += x; sv += kmh; stt += x * x; stv += x * kmh; };
            p.forEach((q) => add(q[0], q[1]));
            if (t > end[0]) add(t, v);                              // it still has that speed now
            const d = n * stt - st * st;
            return d > 0 ? (n * stv - st * sv) / d / 3.6 / 9.80665 : 0;
        },
    };
}

/** The acceleration sensor without the shake: its mean over about half a second. (g, tMs) -> g */
function createSmooth() {
    let s = null, at = 0;
    return (g, t) => {
        s = s === null || t < at || t - at > 2000 ? g : s + (g - s) * (1 - Math.exp((at - t) / 400));
        at = t;
        return s;
    };
}

function createTrip(cfg, startMs) {
    const C = cfg.trip, acc = createAccel(C.accWinMs), sensor = createSmooth();
    const s = {
        startMs, lastT: null, km: 0, evKm: 0, regenKwh: 0, coastSec: 0, driveSec: 0,
        stops: 0, slows: 0, smooth: 0, hard: 0, launches: 0, gentle: 0, hardLaunch: 0, kicks: 0, points: 0, evPointKm: 0,
        maxLaunchG: 0, ambient: null, brake: null, stood: false, launch: null, coast: null, lastKick: -Infinity, regenBonus: 0,
        cur: { coastSec: 0, recup: 0, drive: 0, ev: false, speed: 0, t: null },
        rolling: {}, scale: { drive: { pct: 0, kws: 0 }, recup: { pct: 0, kws: 0 } },
    };
    const ev = (out, kind, points, text, note) => { s.points += points; out.push(note ? { kind, points, text, note } : { kind, points, text }); };

    function endBrake(out, stopped) {
        const b = s.brake;
        s.brake = null;
        if (!b) return;
        const drop = b.v0 - b.vMin;
        if (!stopped && (drop < C.slowDropKmh || !b.braked)) return;       // a brush of the brake, or only a hill: nothing
        const peak = b.peak, regen = b.n ? b.recupSum / b.n : 0;
        const note = (stopped ? 'stop' : 'slow-down') + ' from ' + Math.round(b.v0) + (stopped ? '' : ' to ' + Math.round(b.vMin)) + ' km/h, peak ' + peak.toFixed(2) + ' g';
        if (stopped) s.stops++; else s.slows++;
        if (peak > C.hardG) { s.hard++; ev(out, 'hardStop', C.pts.hardStop, 'Mocne hamowanie', note); return; }
        const smooth = peak <= C.smoothG;
        if (smooth) s.smooth++;
        const base = stopped ? (smooth ? C.pts.smoothStop : C.pts.stop) : (smooth ? C.pts.smoothSlow : C.pts.slow);
        ev(out, stopped ? (smooth ? 'smooth' : 'stop') : 'slow', base, stopped ? (smooth ? 'Płynne zatrzymanie' : 'Zatrzymanie') : (smooth ? 'Płynne zwolnienie' : 'Zwolnienie'), note);
        if (regen >= C.regenBonusPct) { s.regenBonus++; ev(out, 'regen', C.pts.regenBonus, 'Pełny odzysk'); }
    }
    function endCoast(out) {
        const c = s.coast;
        s.coast = null;
        if (!c || c.sec < C.coastMinSec) return;
        ev(out, 'coast', Math.round(c.sec * C.pts.coastPerSec), 'Żeglowanie ' + Math.round(c.sec) + ' s');
    }

    /** Rolling over coastFromKmh: 'coast', or the first thing that makes it no coasting (null: not asked, slower or not ECO PRO). */
    function rollingAs(x, v, push, nm) {
        if (v <= C.coastFromKmh || x.eco === false) return null;                  // eco left out (the mode not read) counts as ECO PRO
        if (!isNum(x.rpm) || !isNum(x.drive) || !isNum(x.recup)) return 'unknown';
        if (x.rpm >= C.engineOffRpm) return 'engine';
        if (x.drive > C.coastMaxDrive) return 'needle';
        if (nm !== null && nm > C.coastMaxNm) return 'torque';
        if (x.recup > C.coastMaxRecup) return 'regen';
        return Math.abs(push) < C.coastMaxG ? 'coast' : 'sensor';
    }
    /** What a percent of the needle is in kW here: the force the sensor feels and the drag, times the speed (gentle driving only). */
    function weigh(x, v, push, dt) {
        const M = C.measure;
        if (v < 20 || Math.abs(push) > M.maxG || !isNum(x.drive) || !isNum(x.recup)) return;
        const kw = (force) => M.massKg * 9.81 * force * v / 3600, drag = M.rollG + M.airG * v * v;
        if (x.drive > 0 && isNum(x.rpm) && x.rpm < C.engineOffRpm) { s.scale.drive.pct += x.drive * dt; s.scale.drive.kws += kw(push + drag) * dt; }
        else if (x.recup > 0) { s.scale.recup.pct += x.recup * dt; s.scale.recup.kws += kw(-push - drag) * dt; }
    }

    function feed(x, t) {
        const out = [];
        if (!x || !isNum(t)) return out;
        const dt = s.lastT === null ? 0 : clamp((t - s.lastT) / 1000, 0, 2);      // a gap over 2 s counts as 2 s
        s.lastT = t;
        const v = isNum(x.speed) ? Math.max(0, x.speed) : null;
        if (v === null) return out;
        const g = acc.feed(v, t), recup = isNum(x.recup) ? x.recup : 0, drive = isNum(x.drive) ? x.drive : 0;
        const push = isNum(x.gLong) ? sensor(x.gLong, t) : g, nm = isNum(x.nm) ? x.nm : null;
        if (isNum(x.ambient)) s.ambient = x.ambient;
        // distance, electric distance, energy recovered, time on the move
        const dKm = v * dt / 3600;
        s.km += dKm;
        if (v > 2) s.driveSec += dt;
        const engineOff = !isNum(x.rpm) || x.rpm < C.engineOffRpm;
        if (engineOff && v > 2) {
            s.evKm += dKm; s.evPointKm += dKm;
            while (s.evPointKm >= C.evPointEveryKm) { s.evPointKm -= C.evPointEveryKm; s.points += C.pts.evStep; }
        }
        if (recup > 0) s.regenKwh += recup / 100 * C.regenKwAtFull * dt / 3600;
        // braking phases
        // the speed-based g comes about 0.4 s late, so the speed it began from counts; once a stop: not again from the same window
        if (v > 10) s.stood = false;
        const v0 = Math.max(v, acc.from());
        if (!s.brake && !s.stood && g < -C.brakeG && v0 > C.brakeFromKmh) s.brake = { v0, vMin: v, peak: 0, recupSum: 0, n: 0, calm: 0, felt: 0, braked: false };
        if (s.brake) {
            const b = s.brake;
            b.peak = Math.max(b.peak, -g); b.vMin = Math.min(b.vMin, v);
            if (g < -C.brakeEndG) { b.recupSum += recup; b.n++; }   // only while it brakes
            b.calm = g > -C.brakeEndG ? b.calm + dt : 0;
            b.felt = push < -C.brakeFeltG ? b.felt + dt : 0;
            if (b.felt >= C.brakeFeltSec) b.braked = true;
            if (v < 3) { s.stood = true; endBrake(out, true); }
            else if (v >= C.brakeRollKmh ? b.calm >= C.brakeEndSec : v > b.vMin + 5) endBrake(out, false);
        }
        // launches: every one from its own start
        if (v < 10 && g < C.launchEndG) s.launch = { peak: 0, calm: 0, top: 0 };
        else if (s.launch) {
            const l = s.launch;
            l.peak = Math.max(l.peak, g); l.top = Math.max(l.top, v);
            l.calm = g < C.launchEndG ? l.calm + dt : 0;
            // it is over once the car stops speeding up, or brakes at once (up to a red light: the speed falls again)
            if (v >= 50 || (l.top >= C.launchMinKmh && (l.calm >= C.launchEndSec || g < -C.brakeG))) {
                const p = l.peak, note = 'start to ' + Math.round(l.top) + ' km/h, peak ' + p.toFixed(2) + ' g';
                s.launch = null; s.launches++; s.maxLaunchG = Math.max(s.maxLaunchG, p);
                if (p > C.hardLaunchG) { s.hardLaunch++; ev(out, 'hardLaunch', C.pts.hardLaunch, 'Ostre ruszanie', note); }
                else if (p <= C.gentleG) { s.gentle++; ev(out, 'gentle', C.pts.gentle, 'Łagodne ruszanie', note); }
                else ev(out, 'launch', C.pts.launch, 'Ruszanie', note);
            }
        }
        // coasting: only in ECO PRO, where BMW's coasting works (elsewhere a lifted foot is engine braking or regen). Here
        // the sensor is the better judge: on any hill a car that rolls freely makes it feel only the drag, while its speed
        // grows or falls by itself
        const as = rollingAs(x, v, push, nm);
        if (as) s.rolling[as] = (s.rolling[as] || 0) + dt;
        if (as === 'coast') { s.coast = s.coast || { sec: 0 }; s.coast.sec += dt; s.coastSec += dt; } else endCoast(out);
        weigh(x, v, push, dt);
        s.cur = { coastSec: s.coast ? s.coast.sec : 0, recup, drive, ev: engineOff && v > 2, speed: v, t };
        // kicks: full power (by the needle, or the drive torque at the engine's revs) or a hard push, at most one a cooldown
        const kw = nm !== null && isNum(x.rpm) ? nm * x.rpm / 9549 : 0;
        if (v > 5 && (drive >= C.kickDrive || kw >= C.kickKw || g > C.kickG) && t - s.lastKick >= C.kickCooldownMs) {
            s.lastKick = t; s.kicks++; ev(out, 'kick', C.pts.kick, 'Kick-down');
        }
        return out;
    }

    function summary(endMs, peek) {
        if (!peek) { const flush = []; endCoast(flush); endBrake(flush, false); }
        const ratio = (a, b, dflt) => (b > 0 ? a / b : dflt);
        const S = C.score, decel = s.stops + s.slows;
        const raw = S.smooth * ratio(s.smooth, decel, 0.5) + S.gentle * ratio(s.gentle, s.launches, 0.5) +
            S.ev * ratio(s.evKm, s.km, 0) + S.coast * Math.min(1, ratio(s.coastSec, s.driveSec, 0) * S.coastFull) -
            S.penalty * (s.hard + s.hardLaunch + s.kicks);
        return {
            km: s.km, evKm: s.evKm, regenKwh: s.regenKwh, coastSec: s.coastSec, driveSec: s.driveSec,
            stops: s.stops, slows: s.slows, smooth: s.smooth, hard: s.hard, launches: s.launches, gentle: s.gentle, hardLaunch: s.hardLaunch,
            kicks: s.kicks, regenBonus: s.regenBonus, points: Math.max(0, Math.round(s.points)), score: Math.round(clamp(raw, 0, 100)),
            maxLaunchG: s.maxLaunchG, startMs: s.startMs, endMs: isNum(endMs) ? endMs : s.lastT, ambient: s.ambient,
            startHour: new Date(s.startMs).getHours(),
        };
    }
    function measured() {
        const per = (k) => (k.pct >= C.measure.minPctSec ? k.kws / k.pct : null);
        return { rolling: Object.assign({}, s.rolling), driveKw: per(s.scale.drive), recupKw: per(s.scale.recup) };
    }
    return { feed, summary, measured, peek: (t) => summary(t, true), now: () => Object.assign({}, s.cur), live: () => ({ km: s.km, evKm: s.evKm, points: Math.max(0, Math.round(s.points)), regenKwh: s.regenKwh }) };
}

module.exports = { createTrip, createAccel };
