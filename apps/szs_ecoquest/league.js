'use strict';
/**
 * league.js - Liga hybrydy: who gets the most out of the car being a plug-in hybrid, month by month. Pure (no I/O),
 * Node 8, never throws on a bad saved state. The rules (cfg.league; in words: ZASADY.md):
 *
 *   +1 point per electric km (the trip's evKm)
 *   +plugPts when the car you parked was plugged in before its next drive (the HV charge rose by at least plugMinPct
 *    between your trip's end and the next trip's start); a park counts as a chance only when the battery was under
 *    chanceBelowPct and the car stood at least minParkMin
 *   -emptyPts when you left the battery at or under emptyPct, it was not charged, and someone else drove next after at
 *    least emptyParkH hours (the family member who got an empty battery)
 *   cost per 100 km, shown, no points: electricity (HV charge used x usableKwh x chargeLoss x elecPrice) plus fuel (the
 *    tank's litres used, or the combustion km x baseL100 when the tank level is not known) x fuelPrice
 *
 *   ensure(state, nowMs)                         the player's league for this month (last month kept in state.leagues)
 *   tripEnergy(trip, cfg, prices)                -> { kwh, fuelL, pln } of a trip with socStart / socEnd / fuelStart / fuelEnd
 *   applyTrip(state, trip, cfg, prices, nowMs)   the trip into the month's league -> { pts, pln }
 *   parkOf(driver, trip, nowMs)                  -> the park record a finished trip leaves: { driver, at, soc }
 *   judgePark(park, next, cfg)                   park = the last park, next = { driver, at, soc } (the next trip's start)
 *                                                -> { chance, plugged, empty } (all false when it cannot tell)
 *   applyPark(state, verdict, cfg, nowMs)        the verdict into the parker's league -> points (+ / -)
 *   table(states, cfg, nowMs)                    the league rows, best first: { id, name, pts, evShare, plugs, chances,
 *                                                empty, per100, km, place }
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);
const round2 = (x) => Math.round(x * 100) / 100;
const monthKey = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); };
const FIELDS = ['pts', 'km', 'evKm', 'kwh', 'fuelL', 'pln', 'plugs', 'chances', 'empty'];

function ensure(s, now) {
    if (!s.leagues || typeof s.leagues !== 'object' || Array.isArray(s.leagues)) s.leagues = {};
    const key = monthKey(now);
    if (!s.league || typeof s.league !== 'object' || s.league.key !== key) {
        if (s.league && s.league.key) s.leagues[s.league.key] = s.league;
        s.league = { key };
    }
    FIELDS.forEach((k) => { if (!isNum(s.league[k])) s.league[k] = 0; });
    const keys = Object.keys(s.leagues).sort();
    while (keys.length > 12) delete s.leagues[keys.shift()];          // a year of months
    return s.league;
}

function tripEnergy(trip, cfg, prices) {
    const L = cfg.league, P = Object.assign({}, cfg.wallet, prices || {});
    const socUsed = isNum(trip.socStart) && isNum(trip.socEnd) ? Math.max(0, trip.socStart - trip.socEnd) : null;
    // the HV charge used; without it, the electric km at the usual consumption
    const kwh = socUsed !== null ? socUsed / 100 * L.usableKwh : (trip.evKm || 0) * P.evKwh100 / 100;
    // the tank's litres used (a rise is a refuel on the way: unknown); without it, the combustion km at the usual rate
    const tank = isNum(trip.fuelStart) && isNum(trip.fuelEnd) && trip.fuelEnd <= trip.fuelStart + 0.5 ? Math.max(0, trip.fuelStart - trip.fuelEnd) : null;
    const fuelL = tank !== null ? tank : Math.max(0, (trip.km || 0) - (trip.evKm || 0)) * P.baseL100 / 100;
    return { kwh: round2(kwh), fuelL: round2(fuelL), pln: round2(kwh * L.chargeLoss * P.elecPrice + fuelL * P.fuelPrice) };
}

function applyTrip(s, trip, cfg, prices, now) {
    const lg = ensure(s, now), e = tripEnergy(trip, cfg, prices), was = Math.round(lg.evKm);
    lg.km = round2(lg.km + (trip.km || 0)); lg.evKm = round2(lg.evKm + (trip.evKm || 0));
    const pts = (Math.round(lg.evKm) - was) * cfg.league.evKmPts;      // whole km of the month: many short trips add up too
    lg.kwh = round2(lg.kwh + e.kwh); lg.fuelL = round2(lg.fuelL + e.fuelL); lg.pln = round2(lg.pln + e.pln);
    lg.pts += pts;
    return { pts, pln: e.pln, kwh: e.kwh, fuelL: e.fuelL };
}

function parkOf(driver, trip, now) {
    return { driver, at: isNum(trip.endMs) ? trip.endMs : now, soc: isNum(trip.socEnd) ? trip.socEnd : null };
}

function judgePark(park, next, cfg) {
    const L = cfg.league, no = { chance: false, plugged: false, empty: false };
    if (!park || !next || typeof park.driver !== 'string' || !isNum(park.at) || !isNum(park.soc) || !isNum(next.at) || !isNum(next.soc)) return no;
    const minutes = (next.at - park.at) / 60000;
    if (minutes < L.minParkMin) return no;
    const plugged = next.soc >= park.soc + L.plugMinPct;
    const chance = park.soc < L.chanceBelowPct;
    const empty = !plugged && park.soc <= L.emptyPct && minutes >= L.emptyParkH * 60 && next.driver !== park.driver;
    return { chance: chance || plugged, plugged, empty };
}

function applyPark(s, v, cfg, now) {
    if (!v || !(v.chance || v.empty)) return 0;
    const lg = ensure(s, now), L = cfg.league;
    let pts = 0;
    if (v.chance) lg.chances++;
    if (v.plugged) { lg.plugs++; pts += L.plugPts; }
    if (v.empty) { lg.empty++; pts -= L.emptyPts; }
    lg.pts += pts;
    return pts;
}

function table(states, cfg, now) {
    const rows = states.map((s) => {
        const lg = ensure(s, now);
        return { id: s.id, name: s.name, pts: lg.pts, km: lg.km, evShare: lg.km > 0 ? lg.evKm / lg.km : null, plugs: lg.plugs, chances: lg.chances,
            empty: lg.empty, per100: lg.km >= cfg.league.per100MinKm ? lg.pln / lg.km * 100 : null };
    });
    return rows.sort((a, b) => b.pts - a.pts || (b.evShare || 0) - (a.evShare || 0) || (a.id < b.id ? -1 : 1)).map((r, i) => Object.assign(r, { place: i + 1 }));
}

module.exports = { ensure, tripEnergy, applyTrip, parkOf, judgePark, applyPark, table, monthKey };
