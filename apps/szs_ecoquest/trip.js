'use strict';
/**
 * trip.js - one drive, sample by sample: what the driver did and the points it earns. Pure, Node 8, never throws.
 *
 *   const trip = createTrip(cfg, startMs);
 *   trip.feed(sample, tMs) -> [event, ...]   sample: { speed km/h, rpm, gLong g (+ speeding up), recup %, drive %,
 *                                            soc %, ambient C, eco: false outside ECO PRO } (missing fields
 *                                            are null); events as they finish:
 *                                            { kind, points, text } (kind: smooth, stop, hardStop, slow, gentle,
 *                                            launch, hardLaunch, coast, kick, ev)
 *   trip.summary(endMs) -> { km, evKm, regenKwh, coastSec, driveSec, stops, smooth, hard, launches, gentle,
 *                            hardLaunch, kicks, points, score 0..100, maxLaunchG, startMs, endMs, startHour, ambient }
 *                            (ends the open phases: call it once, at the end)
 *   trip.peek(tMs)       -> the same while driving, the open phases left as they are (the live page, the checkpoint)
 *   trip.now()           -> what goes on this moment, for the cluster's indicator: { coastSec (0 when not coasting),
 *                            recup %, drive %, ev (engine off and moving), speed, t }
 *
 * The rules (cfg.trip, config.js): a braking phase starts below brakeG with the car over 15 km/h and ends at a stop
 * (under 3 km/h) or when it stops braking; its peak deceleration rates it (smooth / normal / hard), a regen bonus when
 * the recuperation needle stayed high. A launch is from under 10 to over 50 km/h, rated by its peak acceleration.
 * Coasting is over 20 km/h with no drive power, little regen and no acceleration, only in ECO PRO (eco not false). Electric km are with the engine off.
 * A kick (full power or over kickG) costs points, once per kickCooldownMs.
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function createTrip(cfg, startMs) {
    const C = cfg.trip;
    const s = {
        startMs, lastT: null, km: 0, evKm: 0, regenKwh: 0, coastSec: 0, driveSec: 0,
        stops: 0, slows: 0, smooth: 0, hard: 0, launches: 0, gentle: 0, hardLaunch: 0, kicks: 0, points: 0, evPointKm: 0,
        maxLaunchG: 0, ambient: null, brake: null, launch: null, coast: null, lastKick: -Infinity, regenBonus: 0,
        cur: { coastSec: 0, recup: 0, drive: 0, ev: false, speed: 0, t: null },
    };
    const ev = (out, kind, points, text) => { s.points += points; out.push({ kind, points, text }); };

    function endBrake(out, stopped) {
        const b = s.brake;
        s.brake = null;
        if (!b) return;
        const drop = b.v0 - b.vMin;
        if (!stopped && drop < C.slowDropKmh) return;          // a brush of the brake: nothing
        const peak = b.peak, regen = b.n ? b.recupSum / b.n : 0;
        if (stopped) s.stops++; else s.slows++;
        if (peak > C.hardG) { s.hard++; ev(out, 'hardStop', C.pts.hardStop, 'Mocne hamowanie'); return; }
        const smooth = peak <= C.smoothG;
        if (smooth) s.smooth++;
        const base = stopped ? (smooth ? C.pts.smoothStop : C.pts.stop) : (smooth ? C.pts.smoothSlow : C.pts.slow);
        ev(out, stopped ? (smooth ? 'smooth' : 'stop') : 'slow', base, stopped ? (smooth ? 'Płynne zatrzymanie' : 'Zatrzymanie') : (smooth ? 'Płynne zwolnienie' : 'Zwolnienie'));
        if (regen >= C.regenBonusPct) { s.regenBonus++; ev(out, 'regen', C.pts.regenBonus, 'Pełny odzysk'); }
    }
    function endCoast(out) {
        const c = s.coast;
        s.coast = null;
        if (!c || c.sec < C.coastMinSec) return;
        ev(out, 'coast', Math.round(c.sec * C.pts.coastPerSec), 'Toczenie się ' + Math.round(c.sec) + ' s');
    }

    function feed(x, t) {
        const out = [];
        if (!x || !isNum(t)) return out;
        const dt = s.lastT === null ? 0 : clamp((t - s.lastT) / 1000, 0, 2);      // a gap over 2 s counts as 2 s
        s.lastT = t;
        const v = isNum(x.speed) ? Math.max(0, x.speed) : null;
        if (v === null) return out;
        const g = isNum(x.gLong) ? x.gLong : 0, recup = isNum(x.recup) ? x.recup : 0, drive = isNum(x.drive) ? x.drive : 0;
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
        if (!s.brake && g < -C.brakeG && v > 15) s.brake = { v0: v, vMin: v, peak: 0, recupSum: 0, n: 0, calm: 0 };
        if (s.brake) {
            const b = s.brake;
            b.peak = Math.max(b.peak, -g); b.vMin = Math.min(b.vMin, v); b.recupSum += recup; b.n++;
            b.calm = g > -C.brakeEndG ? b.calm + dt : 0;
            if (v < 3) endBrake(out, true);
            else if (b.calm >= C.brakeEndSec) endBrake(out, false);
        }
        // launches
        if (!s.launch && v < 10) s.launch = { peak: 0, armed: true };
        if (s.launch) {
            s.launch.peak = Math.max(s.launch.peak, g);
            if (v >= 50) {
                const p = s.launch.peak;
                s.launch = null; s.launches++; s.maxLaunchG = Math.max(s.maxLaunchG, p);
                if (p > C.hardLaunchG) { s.hardLaunch++; ev(out, 'hardLaunch', C.pts.hardLaunch, 'Ostre ruszanie'); }
                else if (p <= C.gentleG) { s.gentle++; ev(out, 'gentle', C.pts.gentle, 'Łagodne ruszanie'); }
                else ev(out, 'launch', C.pts.launch, 'Ruszanie');
            }
        }
        // coasting: only in ECO PRO, where BMW's coasting works (elsewhere a lifted foot is engine braking or regen);
        // eco left out (the mode not read) counts as ECO PRO
        const coasting = v > 20 && x.eco !== false && drive <= C.coastMaxDrive && recup <= C.coastMaxRecup && Math.abs(g) < C.coastMaxG;
        if (coasting) { s.coast = s.coast || { sec: 0 }; s.coast.sec += dt; s.coastSec += dt; } else endCoast(out);
        s.cur = { coastSec: s.coast ? s.coast.sec : 0, recup, drive, ev: engineOff && v > 2, speed: v, t };
        // kicks: full power or a hard push, at most one a cooldown
        if (v > 5 && (drive >= C.kickDrive || g > C.kickG) && t - s.lastKick >= C.kickCooldownMs) {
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
    return { feed, summary, peek: (t) => summary(t, true), now: () => Object.assign({}, s.cur), live: () => ({ km: s.km, evKm: s.evKm, points: Math.max(0, Math.round(s.points)), regenKwh: s.regenKwh }) };
}

module.exports = { createTrip };
