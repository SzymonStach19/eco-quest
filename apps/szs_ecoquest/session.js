'use strict';
/**
 * session.js - the drive as the app lives it: when a trip starts and ends, whose it is, its checkpoint on disk, what
 * the cluster shows now. No signals and no screens here (main.js wires those), so the tests drive it with plain
 * samples. Node 8, never throws out of sample() or tick().
 *
 *   const ss = createSession({ cfg, store, fs, dir, log, prices: () => ({ fuelPrice, ... }), onEvent(e), onEnd(rep, sum, id) })
 *   ss.recover(nowMs)          a trip the power cut short (its last checkpoint) is counted: -> report or null
 *   ss.sample(x, tMs)          x: { speed km/h, rpm, gLong g, recup %, drive %, ambient C, stage 'P'|'R'|'N'|'D', eco }
 *   ss.tick(tMs)               the clock: ends a trip after cfg.trips.endParkedMs standing (at once standing in P), or
 *                              after as long with no data; writes the checkpoint every cfg.checkpointMs
 *   ss.stage(s)                the selector's position as it comes (P comes standing still, with no new sample)
 *   ss.end(tMs, why)           ends the trip under way now (the app exits)
 *   ss.trip()                  the trip under way or null; ss.driver() its driver's id; ss.events() its moments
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

const isNum = (x) => typeof x === 'number' && isFinite(x);
const OPEN = 'trip_open.json';

function createSession(o) {
    const cfg = o.cfg, T = cfg.trips;
    const file = path.join(o.dir, OPEN);
    const warn = (m) => { try { o.log.warn(m); } catch (e) { /* no log */ } };
    const info = (m) => { try { o.log.info(m); } catch (e) { /* no log */ } };
    let trip = null, driver = null, events = [], lastT = null, lastSpeed = null, lastStage, lowSince = null, savedAt = 0, evWhole = 0;
    let ind = createIndicator(cfg);

    function writeOpen(t) {
        if (!trip) return;
        try {
            fs().writeFileSync(file + '.tmp', JSON.stringify({ v: 1, driver, at: t, sum: trip.peek(t) }));
            fs().renameSync(file + '.tmp', file);
        } catch (e) { warn('session: checkpoint not saved: ' + e); }
        savedAt = t;
    }
    const fs = () => o.fs;
    function dropOpen() { try { fs().unlinkSync(file); } catch (e) { /* none */ } }

    /** A finished trip into its driver's progress: -> the report, or null for a trip too short. */
    function count(sum, id, now) {
        if (!sum || !(sum.km >= cfg.trip.minKm)) { info('session: trip of ' + (sum && isNum(sum.km) ? sum.km.toFixed(2) : '?') + ' km not counted (under ' + cfg.trip.minKm + ' km)'); return null; }
        const st = o.store.load(id);
        const rep = Pg.applyTrip(st, sum, cfg, o.prices(), now);
        o.store.save(st);
        info('session: trip ' + sum.km.toFixed(1) + ' km, score ' + sum.score + ', +' + rep.xp + ' XP, ' + rep.pln + ' zł for ' + id);
        try { if (o.onEnd) o.onEnd(rep, sum, id); } catch (e) { warn('session: onEnd: ' + e); }
        return rep;
    }
    function end(t, why) {
        if (!trip) return null;
        const sum = trip.summary(isNum(lastT) ? lastT : t), id = driver;
        trip = null; driver = null; lowSince = null; ind = createIndicator(cfg);
        dropOpen();
        info('session: trip ended (' + why + ')');
        return count(sum, id, t);
    }

    return {
        recover(now) {
            let raw = null;
            try { raw = JSON.parse(fs().readFileSync(file, 'utf8')); } catch (e) { return null; }
            dropOpen();
            if (!raw || !raw.sum || typeof raw.driver !== 'string') return null;
            info('session: a trip cut short at ' + new Date(raw.at).toISOString() + ' is counted now');
            return count(raw.sum, raw.driver, now);
        },
        sample(x, t) {
            if (!x || !isNum(t)) return;
            const v = isNum(x.speed) ? x.speed : null;
            if (x.stage !== undefined) lastStage = x.stage;
            if (v === null) return;
            lastT = t; lastSpeed = v;
            if (!trip && v >= T.startKmh) {
                trip = createTrip(cfg, t); driver = o.store.active(); events = []; savedAt = t; evWhole = 0;
                info('session: trip started for ' + driver);
            }
            if (!trip) return;
            lowSince = v < T.startKmh ? (lowSince === null ? t : lowSince) : null;
            const out = trip.feed(x, t);
            out.forEach((e) => {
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
        trip: () => trip,
        driver: () => driver,
        events: () => events.slice(),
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
