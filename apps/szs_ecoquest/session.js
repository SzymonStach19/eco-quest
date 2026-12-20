'use strict';
/**
 * session.js - the drive as the app lives it: when a trip starts and ends, whose it is, its checkpoint on disk, what
 * the cluster shows now. No signals and no screens here (main.js wires those), so the tests drive it with plain
 * samples. Node 8, never throws out of sample() or tick().
 *
 *   const ss = createSession({ cfg, store, fs, dir, log, prices: () => ({ fuelPrice, ... }), energy: () => ({ soc, fuel }),
 *                              onEvent(e), onEnd(rep, sum, id) })
 *     energy (optional): the HV charge % and the tank's litres now (null each when not known), for Liga hybrydy: the
 *     trip takes the first known values as its start and the last as its end (sum.socStart / socEnd / fuelStart /
 *     fuelEnd); once the start charge is known, and the trip old enough that no late sign-in changes its driver
 *     (cfg.profiles.lateMs, or its end), the last park is judged (league.js: plugged in / empty battery left)
 *   ss.recover(nowMs)          a trip the power cut short (its last checkpoint) is counted, for the day it was driven: -> report or null
 *   ss.sample(x, tMs)          x: { speed km/h, rpm, gLong g, recup %, drive %, nm, ambient C, stage 'P'|'R'|'N'|'D', eco }
 *   ss.tick(tMs)               the clock: ends a trip after cfg.trips.endParkedMs standing (at once standing in P), or
 *                              after as long with no data; writes the checkpoint every cfg.checkpointMs
 *   ss.stage(s)                the selector's position as it comes (P comes standing still, with no new sample)
 *   ss.end(tMs, why)           ends the trip under way now (the app exits)
 *   ss.handTo(id, tMs)         the trip under way is this driver's, from its start (they were signed in late)
 *   ss.trip()                  the trip under way or null; ss.driver() its driver's id
 *   ss.events(id)              the moments of that driver's trip under way, else of the last one that counted ([]: not theirs)
 *   ss.live(tMs)               the trip's figures so far ({ ...trip.peek, pln }) or null
 *   ss.indicator(tMs)          what the cluster shows now (kombi.createIndicator) or null
 *   ss.moving()                over cfg.trips.startKmh at the last sample (the screen's buttons wait while moving)
 *
 * A trip starts at cfg.trips.startKmh. One shorter than cfg.trip.minKm is dropped. The checkpoint (trip_open.json) is
 * the trip's figures so far: after a power cut the next start counts them as the trip.
 */
const path = require('path');
const { createTrip } = require('./trip');
const Pg = require('./progress');
const { createIndicator } = require('./kombi');
const L = require('./league');
const { dayKey } = require('./rules');

const isNum = (x) => typeof x === 'number' && isFinite(x);
const OPEN = 'trip_open.json';

function createSession(o) {
    const cfg = o.cfg, T = cfg.trips;
    const file = path.join(o.dir, OPEN);
    const warn = (m) => { try { o.log.warn(m); } catch (e) { /* no log */ } };
    const info = (m) => { try { o.log.info(m); } catch (e) { /* no log */ } };
    let trip = null, driver = null, events = [], lastT = null, lastSpeed = null, lastStage, lowSince = null, savedAt = 0, evWhole = 0;
    let startT = 0, counted = null;                 // when the trip began; the last trip that counted: { driver, events }
    let ind = createIndicator(cfg);
    let en = null;          // the trip's energy: { socStart, socAt, fuelStart, socEnd, fuelEnd, judged }

    const energyNow = () => { try { const e = o.energy ? o.energy() : null; return e || {}; } catch (err) { return {}; } };
    /** The trip's start / end charge and fuel as they become known; the last park judged once the start charge is (last: now at the latest). */
    function feedEnergy(t, last) {
        try { feedEnergy0(t, last); } catch (e) { warn('league: ' + e); }
    }
    function feedEnergy0(t, last) {
        if (!trip || !en) return;
        const e = energyNow();
        if (isNum(e.soc)) { if (!isNum(en.socStart)) { en.socStart = e.soc; en.socAt = t; } en.socEnd = e.soc; }
        if (isNum(e.fuel) && e.fuel >= cfg.league.fuelOk[0] && e.fuel <= cfg.league.fuelOk[1]) { if (!isNum(en.fuelStart)) en.fuelStart = e.fuel; en.fuelEnd = e.fuel; }
        if (!en.judged && isNum(en.socStart) && (last || t - startT >= cfg.profiles.lateMs)) { en.judged = true; judge(driver, en.socAt, en.socStart); }
    }
    /** The last park against the trip after it: who drove off, when, at what charge. */
    function judge(who, at, soc) {
        const park = o.store.park();
        if (!park) return;
        const v = L.judgePark(park, { driver: who, at, soc }, cfg);
        o.store.setPark(null);
        if (!(v.chance || v.empty)) { info('league: park of ' + park.driver + ' not judged (short stop or full battery)'); return; }
        if (!exists(park.driver)) return;
        const st = o.store.load(park.driver), pts = L.applyPark(st, v, cfg, at);
        o.store.save(st);
        info('league: park of ' + park.driver + ' at ' + park.soc + ' %, now ' + soc + ' %: ' + (v.plugged ? 'plugged in' : 'not plugged in') + (v.empty ? ', empty battery left' : '') + ' (' + (pts >= 0 ? '+' : '') + pts + ')');
    }
    const exists = (id) => o.store.players().some((p) => p.id === id);

    function writeOpen(t) {
        if (!trip) return;
        try {
            fs().writeFileSync(file + '.tmp', JSON.stringify({ v: 1, driver, at: t, judged: !!(en && en.judged), sum: Object.assign(trip.peek(t), energyOf()) }));
            fs().renameSync(file + '.tmp', file);
        } catch (e) { warn('session: checkpoint not saved: ' + e); }
        savedAt = t;
    }
    const fs = () => o.fs;
    const energyOf = () => (en ? { socStart: en.socStart, socEnd: en.socEnd, fuelStart: en.fuelStart, fuelEnd: en.fuelEnd } : {});
    function dropOpen() { try { fs().unlinkSync(file); } catch (e) { /* none */ } }

    /** A finished trip into its driver's progress (a player gone meanwhile: whoever is active): -> the report, or null for a trip too short. */
    function count(sum, who, now, moments) {
        if (!sum || !(sum.km >= cfg.trip.minKm)) { info('session: trip of ' + (sum && isNum(sum.km) ? sum.km.toFixed(2) : '?') + ' km not counted (under ' + cfg.trip.minKm + ' km)'); return null; }
        const id = exists(who) ? who : o.store.active(), st = o.store.load(id);
        counted = { driver: id, events: moments || [] };
        const rep = Pg.applyTrip(st, sum, cfg, o.prices(), now);
        rep.league = L.applyTrip(st, sum, cfg, o.prices(), now);
        o.store.save(st);
        info('session: trip ' + sum.km.toFixed(1) + ' km, score ' + sum.score + ', +' + rep.xp + ' XP, ' + rep.pln + ' zł for ' + id +
            '; league +' + rep.league.pts + ', cost ' + rep.league.pln + ' zł (' + rep.league.kwh + ' kWh, ' + rep.league.fuelL + ' l)');
        try { if (o.onEnd) o.onEnd(rep, sum, id); } catch (e) { warn('session: onEnd: ' + e); }
        return rep;
    }
    function end(t, why) {
        if (!trip) return null;
        feedEnergy(t, true);
        const sum = Object.assign(trip.summary(isNum(lastT) ? lastT : t), energyOf()), id = driver;
        info('session: trip ended (' + why + ')');
        try { logMeasured(trip.measured()); } catch (e) { /* only for the log */ }
        trip = null; driver = null; lowSince = null; ind = createIndicator(cfg); en = null;
        dropOpen();
        // where the car was left (any trip, even one too short to count): the next start judges it. With no charge known
        // the chain is broken: an older park must not be judged against a later trip
        try { if (isNum(sum.socEnd)) o.store.setPark(L.parkOf(id, sum, t)); else if (o.store.park()) o.store.setPark(null); } catch (e) { warn('league: park not saved: ' + e); }
        return count(sum, id, t, events);
    }
    /** Where the time over 20 km/h in ECO PRO went and what the needle's percents are worth: to check the rules on the car. */
    function logMeasured(m) {
        const r = m.rolling, sec = (k) => Math.round(r[k] || 0), kw = (x) => (isNum(x) ? x.toFixed(1) + ' kW' : '-');
        info('session: rolling in ECO PRO: coasting ' + sec('coast') + ' s; not: gas by the needle ' + sec('needle') + ', by the torque ' + sec('torque') + ', engine on ' + sec('engine') +
            ', recuperating ' + sec('regen') + ', slowing or pushed ' + sec('sensor') + ', not known ' + sec('unknown') + '; 1 % of the needle: ' + kw(m.driveKw) + ' driving, ' + kw(m.recupKw) + ' recuperating');
    }
    /** The time a trip cut short counts for: its last checkpoint's, unless that driver's next day has begun since (a clock that was wrong). */
    function dayOf(raw, now) {
        const at = isNum(raw.at) && raw.at <= now ? raw.at : now, st = exists(raw.driver) ? o.store.load(raw.driver) : null;
        return st && st.daily && st.daily.key > dayKey(at) ? now : at;
    }

    return {
        recover(now) {
            let raw = null;
            try { raw = JSON.parse(fs().readFileSync(file, 'utf8')); } catch (e) { return null; }
            dropOpen();
            if (!raw || !raw.sum || typeof raw.driver !== 'string') return null;
            info('session: a trip cut short at ' + (isNum(raw.at) ? new Date(raw.at).toISOString() : '?') + ' is counted now');
            try { if (raw.judged === false && isNum(raw.sum.socStart)) judge(raw.driver, raw.sum.startMs, raw.sum.socStart); } catch (e) { warn('league: ' + e); }
            try { if (isNum(raw.sum.socEnd)) o.store.setPark(L.parkOf(raw.driver, Object.assign({ endMs: raw.at }, raw.sum), raw.at)); else if (o.store.park()) o.store.setPark(null); } catch (e) { warn('league: park not saved: ' + e); }
            return count(raw.sum, raw.driver, dayOf(raw, now));
        },
        sample(x, t) {
            if (!x || !isNum(t)) return;
            const v = isNum(x.speed) ? x.speed : null;
            if (x.stage !== undefined) lastStage = x.stage;
            if (v === null) return;
            lastT = t; lastSpeed = v;
            if (!trip && v >= T.startKmh) {
                trip = createTrip(cfg, t); driver = o.store.active(); events = []; savedAt = t; startT = t; evWhole = 0;
                en = { socStart: null, socAt: t, fuelStart: null, socEnd: null, fuelEnd: null, judged: false };
                info('session: trip started for ' + driver);
            }
            if (!trip) return;
            feedEnergy(t);
            lowSince = v < T.startKmh ? (lowSince === null ? t : lowSince) : null;
            const out = trip.feed(x, t);
            out.forEach((e) => {
                if (e.note) info('session: ' + e.kind + ', ' + e.note);
                events.push(e);
                if (events.length > 40) events.shift();
                try { if (o.onEvent) o.onEvent(e); } catch (err) { warn('session: onEvent: ' + err); }
            });
            const km = trip.live().evKm;
            if (Math.floor(km) > evWhole) { evWhole = Math.floor(km); ind.evKm(evWhole, t); }
        },
        tick(t) {
            if (!trip) return;
            const standing = !(lastSpeed >= T.startKmh);
            if (standing && lastStage === 'P') { end(t, 'P'); return; }
            if (standing && lowSince !== null && t - lowSince >= T.endParkedMs) { end(t, 'standing'); return; }
            if (isNum(lastT) && t - lastT >= T.endParkedMs) { end(t, 'no data'); return; }
            if (t - savedAt >= cfg.checkpointMs || t < savedAt) writeOpen(t);
        },
        end,
        stage(s) { if (s !== undefined) lastStage = s; },
        checkpoint: (t) => writeOpen(t),
        handTo(id, t) {
            if (!trip || id === driver || !exists(id)) return;
            info('session: the trip under way is ' + id + '\'s, not ' + driver + '\'s (signed in late)');
            driver = id;
            writeOpen(isNum(t) ? t : savedAt);
        },
        trip: () => trip,
        driver: () => driver,
        events(id) {
            const w = trip ? { driver, events } : counted;
            return w && (id === undefined || w.driver === id) ? w.events.slice() : [];
        },
        moving: () => lastSpeed >= T.startKmh,
        live(t) {
            if (!trip) return null;
            const s = trip.peek(t);
            return Object.assign(s, { pln: Pg.earnedOf(s, cfg, o.prices()) });
        },
        indicator(t) {
            if (!trip || !isNum(lastT) || t - lastT > cfg.kombi.staleMs) return ind.step(null, t);
            return ind.step(trip.now(), t);
        },
    };
}

module.exports = { createSession, OPEN };
