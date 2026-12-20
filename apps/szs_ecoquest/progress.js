'use strict';
/**
 * progress.js - a player's progress and how a finished trip changes it. Pure (no I/O), Node 8, never throws on a bad
 * saved state (it is repaired: missing parts get their defaults).
 *
 *   newPlayer(id, name, nowMs)                        a fresh player
 *   repair(state, cfg)                                a saved state made whole (unknown keys kept)
 *   ensurePeriods(state, nowMs)                       today's 3 daily and this week's 2 weekly challenges, the month's season
 *   applyTrip(state, trip, cfg, prices, nowMs)        -> report: what the trip earned (the state is changed in place)
 *   earnedOf(trip, cfg, prices)                       what a trip saved, PLN (the live page shows it while driving)
 *   view(state, cfg, nowMs)                           what the pages show: level, tier, gate, waiting XP, multiplier, ...
 *   liveView(state, live, cfg, nowMs)                 the same with the trip under way's points as XP already (the
 *                                                     streak multiplier), liveXp: those XP; the state
 *                                                     itself is not touched. Challenges and rewards come at the end.
 *   ranking(states, cfg, nowMs, by)                   the players side by side, sorted by season XP (by 'earned': this
 *                                                     month's earnings)
 *
 * "Earned" is what the drive saved (shown as earnings): the fuel not burnt on electric km minus the electricity, plus
 * the energy won back; per trip, per month (the season) and in total.
 *
 * XP: the trip's points x the streak multiplier, plus the challenge rewards (XP). The level is held at the top of the
 * player's tier until the tier's gate is met; the XP keeps counting meanwhile ("waiting") and flows on once the gate is
 * met. A new tier unlocks its theme. (Saves from before 0.1.3 may still carry backpack / cards fields: kept, unused.)
 */
const Rl = require('./rules');

const isNum = (x) => typeof x === 'number' && isFinite(x);
const round2 = (x) => Math.round(x * 100) / 100;

function newPlayer(id, name, nowMs) {
    return repair({ v: 1, id, name, created: nowMs }, null);
}
function repair(s0, cfg) {
    const s = s0 && typeof s0 === 'object' ? s0 : {};
    const obj = (k, d) => { if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k]) !== Array.isArray(d)) s[k] = d; };
    s.v = 1;
    if (!isNum(s.xp) || s.xp < 0) s.xp = 0;
    if (!isNum(s.tier) || s.tier < 0 || s.tier >= Rl.TIERS.length) s.tier = 0;
    s.double = s.double === true;
    if (!isNum(s.boostUntil)) s.boostUntil = 0;
    obj('backpack', {});
    ['shield', 'reroll', 'double', 'boost'].forEach((k) => { if (!isNum(s.backpack[k]) || s.backpack[k] < 0) s.backpack[k] = 0; });
    obj('cards', {});
    obj('streak', { days: 0, best: 0, lastDay: null });
    obj('wallet', { pln: 0, kwh: 0, evKm: 0, fuelL: 0 });
    obj('totals', {});
    obj('records', {});
    obj('ach', {});
    obj('days', {});
    obj('flags', {});
    obj('seasons', {});
    obj('history', []);
    obj('themes', []);
    const first = cfg && cfg.themes ? cfg.themes[0] : 'm_tricolour';
    if (s.themes.indexOf(first) < 0) s.themes.unshift(first);
    ['trips', 'km', 'evKm', 'regenKwh', 'smooth', 'hard', 'coastSec', 'good60', 'weeklyDone', 'allDaily', 'dailyDone', 'gentle', 'shieldsUsed']
        .forEach((k) => { if (!isNum(s.totals[k])) s.totals[k] = 0; });
    return s;
}

function ensurePeriods(s, now) {
    const day = Rl.dayKey(now), week = Rl.weekKey(now), month = Rl.monthKey(now);
    if (!s.daily || s.daily.key !== day) s.daily = { key: day, ids: Rl.pickChallenges(Rl.DAILY, 3, s.id + ':' + day), prog: {}, done: {}, allPaid: false };
    if (!s.weekly || s.weekly.key !== week) s.weekly = { key: week, ids: Rl.pickChallenges(Rl.WEEKLY, 2, s.id + ':' + week), prog: {}, done: {} };
    if (s.season && !isNum(s.season.pln)) s.season.pln = 0;
    if (!s.season || s.season.key !== month) {
        if (s.season && s.season.key) s.seasons[s.season.key] = { points: s.season.points || 0, pln: s.season.pln || 0 };
        s.season = { key: month, points: 0, pln: 0 };
    }
    // keep 60 days of per-day totals (the Silver gate looks at 7)
    const keys = Object.keys(s.days).sort();
    while (keys.length > 60) delete s.days[keys.shift()];
    return s;
}

/** The level, tier and gate as the pages show them; tierUps: tiers the XP crossed into (applyTrip moves s.tier). */
function levelState(s, today) {
    let t = s.tier;
    const ups = [];
    for (;;) {
        const tier = Rl.TIERS[t], lv = Rl.levelOf(s.xp, tier.to);
        // the next rank once the rank's top level is full (lv.capped) and the gate is met
        if (t < Rl.TIERS.length - 1 && lv.capped && Rl.gateMet(tier, s, today)) { t++; ups.push(t); continue; }
        return { tier: t, lv, ups };
    }
}

/** Whole days from day a to day b ('YYYY-MM-DD'). */
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
/** The streak as it stands on a day: a missed day has halved it already (the next good trip adds its day to what is left). */
function streakNow(s, day) {
    const days = s.streak.days || 0;
    return s.streak.lastDay && daysBetween(s.streak.lastDay, day) > 1 ? Math.floor(days / 2) : days;
}
/** The XP multiplier now: the streak's. */
function multiplier(s, cfg, now) {
    const S = cfg.streak;
    return Math.round((1 + S.perDay * Math.min(streakNow(s, Rl.dayKey(now)), S.maxDays)) * 100) / 100;
}

function applyTrip(s, trip, cfg, prices, now) {
    repair(s, cfg);
    ensurePeriods(s, now);
    const P = Object.assign({}, cfg.wallet, prices || {}), day = Rl.dayKey(now), rep = { xpTrip: 0, xpBonus: 0, lines: [], ach: [], tierUps: [], rewards: [] };
    const before = levelState(s, day);
    rep.levelBefore = before.lv.level; rep.tierBefore = s.tier;
    // the ghost: the best earlier trip of a similar length (within 15 %)
    const similar = s.history.filter((h) => trip.km >= 1 && Math.abs(h.km - trip.km) <= 0.15 * trip.km);
    if (similar.length) { const best = Math.max.apply(null, similar.map((h) => h.score)); trip.ghostDelta = trip.score - best; rep.ghost = trip.ghostDelta; }
    // totals and records
    const Tt = s.totals;
    Tt.trips++; Tt.km += trip.km; Tt.evKm += trip.evKm; Tt.regenKwh += trip.regenKwh; Tt.smooth += trip.smooth; Tt.hard += trip.hard;
    Tt.coastSec += trip.coastSec; Tt.gentle += trip.gentle;
    if (trip.score >= 60) Tt.good60++;
    const Rr = s.records;
    Rr.bestScore = Math.max(Rr.bestScore || 0, trip.score); Rr.mostSmooth = Math.max(Rr.mostSmooth || 0, trip.smooth);
    Rr.longestEvKm = Math.max(Rr.longestEvKm || 0, trip.evKm); Rr.mostGentle = Math.max(Rr.mostGentle || 0, trip.gentle);
    if (trip.km >= 10 && trip.hard + trip.hardLaunch + trip.kicks === 0) Rr.cleanTrip10 = true;
    // the streak: a day with a qualifying trip; a missed day halves it instead of wiping it
    const S = cfg.streak;
    if (trip.km >= S.minKm && trip.score >= S.minScore && s.streak.lastDay !== day) {
        const gap = s.streak.lastDay ? daysBetween(s.streak.lastDay, day) : null;
        s.streak.days = gap === 1 ? s.streak.days + 1 : gap === null ? 1 : Math.floor(s.streak.days / 2) + 1;
        s.streak.lastDay = day; s.streak.best = Math.max(s.streak.best, s.streak.days);
        rep.lines.push('Seria ' + s.streak.days + (s.streak.days === 1 ? ' dzień' : ' dni'));
    }
    // XP from the trip
    rep.mult = multiplier(s, cfg, now);
    let xp = trip.points * rep.mult;
    rep.xpTrip = Math.round(xp);
    // challenges
    const chal = (box, pool, reward, weekly) => box.ids.forEach((id) => {
        const c = pool.filter((x) => x.id === id)[0];
        if (!c || box.done[id]) return;
        const v = c.metric(trip);
        box.prog[id] = round2((box.prog[id] || 0) + (isNum(v) ? v : 0));
        if (box.prog[id] >= c.goal) {
            box.done[id] = true; rep.xpBonus += reward; rep.lines.push((weekly ? 'Tygodniowe: ' : 'Dzienne: ') + c.text + ' +' + reward + ' XP');
            if (weekly) Tt.weeklyDone++; else Tt.dailyDone++;
        }
    });
    chal(s.daily, Rl.DAILY, Rl.REWARD.daily, false);
    chal(s.weekly, Rl.WEEKLY, Rl.REWARD.weekly, true);
    if (!s.daily.allPaid && s.daily.ids.every((id) => s.daily.done[id])) {
        s.daily.allPaid = true; Tt.allDaily++; rep.xpBonus += Rl.REWARD.allDaily; 
        rep.lines.push('Wszystkie dzienne +' + Rl.REWARD.allDaily + ' XP');
    }
    const gained = rep.xpTrip + rep.xpBonus;
    s.xp += gained;
    s.season.points += gained;
    s.days[day] = s.days[day] || { evKm: 0, xp: 0, km: 0 };
    s.days[day].evKm = round2(s.days[day].evKm + trip.evKm); s.days[day].km = round2(s.days[day].km + trip.km); s.days[day].xp += gained;
    // the wallet: fuel not burnt on the electric km (minus the electricity), and the energy won back
    rep.pln = earnedOf(trip, cfg, prices);
    s.wallet.pln = round2(s.wallet.pln + rep.pln); s.season.pln = round2(s.season.pln + rep.pln); s.wallet.kwh = round2(s.wallet.kwh + trip.regenKwh); s.wallet.evKm = round2(s.wallet.evKm + trip.evKm);
    s.wallet.fuelL = round2(s.wallet.fuelL + trip.evKm * P.baseL100 / 100);
    // tiers
    const after = levelState(s, day);
    after.ups.forEach((t) => {
        const tier = Rl.TIERS[t];
        rep.tierUps.push(tier.name);
        if (tier.theme && s.themes.indexOf(tier.theme) < 0) { s.themes.push(tier.theme); rep.lines.push('Nowy motyw: ' + tier.theme); }
    });
    s.tier = after.tier;
    rep.levelAfter = after.lv.level;
    // achievements (after everything else, so the tier and the totals are current)
    rep.ach = checkAchievements(s, trip, now);
    // the trip into the history (newest first)
    // the trip as the Trasa page shows it after the drive (hard: every hard moment; hardStops, hardLaunch, kicks apart)
    s.history.unshift({ at: trip.endMs || now, km: round2(trip.km), evKm: round2(trip.evKm), score: trip.score, xp: gained, points: trip.points,
        smooth: trip.smooth, stops: trip.stops, slows: trip.slows, gentle: trip.gentle, launches: trip.launches,
        hard: trip.hard + trip.hardLaunch + trip.kicks, hardStops: trip.hard, hardLaunch: trip.hardLaunch, kicks: trip.kicks,
        coastSec: Math.round(trip.coastSec || 0), regenKwh: round2(trip.regenKwh), pln: rep.pln, ghost: rep.ghost });
    if (s.history.length > cfg.trips.historyKeep) s.history.length = cfg.trips.historyKeep;
    rep.xp = gained;
    return rep;
}

/** What a trip saved, PLN: the fuel not burnt on its electric km minus the electricity, plus the energy won back. */
function earnedOf(trip, cfg, prices) {
    const P = Object.assign({}, cfg.wallet, prices || {});
    const saveEv = (trip.evKm || 0) * (P.baseL100 / 100 * P.fuelPrice - P.evKwh100 / 100 * P.elecPrice), saveRegen = (trip.regenKwh || 0) * P.elecPrice;
    return round2(Math.max(0, saveEv) + saveRegen);
}

function checkAchievements(s, trip, now) {
    const got = [];
    Rl.ACHIEVEMENTS.forEach((a) => {
        if (s.ach[a.id]) return;
        let ok = false;
        try { ok = !!a.check(s, trip); } catch (e) { ok = false; }
        if (ok) { s.ach[a.id] = now; got.push(a); }
    });
    return got;
}

const cfg0 = (opts) => (opts && opts.cfg) || null;

function view(s, cfg, now) {
    repair(s, cfg);
    ensurePeriods(s, now);
    const day = Rl.dayKey(now), ls = levelState(s, day), tier = Rl.TIERS[ls.tier], lv = ls.lv;
    // the level stands (its XP waiting) only once the rank's top level is full
    const atTop = tier.to !== Infinity && lv.capped;
    const gate = tier.gate ? Rl.gateOf(tier, s, day) : null;
    return {
        name: s.name, level: lv.level, into: atTop ? Math.min(lv.into, lv.need) : lv.into, need: lv.need,
        waiting: atTop ? Math.max(0, lv.into - lv.need) : 0, atTop, tier: tier.name, tierIndex: ls.tier, nextTier: Rl.TIERS[ls.tier + 1] ? Rl.TIERS[ls.tier + 1].name : null,
        gate, stars: Rl.starsOf(ls.tier, lv.level), mult: multiplier(s, cfg, now), streak: Object.assign({}, s.streak, { days: streakNow(s, day) }), last: s.history[0] || null,
        earned: { total: s.wallet.pln, month: s.season.pln, last: s.history[0] ? s.history[0].pln : 0 }, wallet: s.wallet, season: s.season,
        seasonGoal: cfg.seasonGoal, totals: s.totals, records: s.records, themes: s.themes,
        daily: s.daily.ids.map((id) => chalView(Rl.DAILY, s.daily, id)), weekly: s.weekly.ids.map((id) => chalView(Rl.WEEKLY, s.weekly, id)),
        achieved: Rl.ACHIEVEMENTS.filter((a) => s.ach[a.id]).length, achTotal: Rl.ACHIEVEMENTS.length,
        ach: Rl.ACHIEVEMENTS.map((a) => ({ id: a.id, name: a.name, desc: a.desc, rarity: a.rarity, hidden: a.hidden, got: !!s.ach[a.id], f: Rl.achProgress(a.id, s) })),
    };
}
function chalView(pool, box, id) {
    const c = pool.filter((x) => x.id === id)[0] || { text: id, goal: 1 };
    return { id, text: c.text, goal: c.goal, now: Math.min(c.goal, box.prog[id] || 0), done: !!box.done[id] };
}

/** The players side by side (the ranking), best first: by season XP, or by this month's earnings (by 'earned'). */
function ranking(states, cfg, now, by) {
    const rows = states.map((s) => { const v = view(s, cfg, now); return { id: s.id, name: s.name, level: v.level, tier: v.tier, stars: v.stars,
        season: v.season.points, earned: v.earned.month, streak: v.streak.days, best: s.records.bestScore || 0 }; });
    const key = by === 'earned' ? 'earned' : 'season';
    return rows.sort((a, b) => b[key] - a[key] || b.level - a.level || (a.id < b.id ? -1 : 1)).map((r, i) => Object.assign(r, { place: i + 1 }));
}

function liveView(s, live, cfg, now) {
    if (!live || !isNum(live.points)) return view(s, cfg, now);
    const c = JSON.parse(JSON.stringify(s));
    repair(c, cfg);
    const gain = Math.max(0, Math.round(live.points * multiplier(c, cfg, now)));
    c.xp += gain;
    return Object.assign(view(c, cfg, now), { liveXp: gain });
}

module.exports = { earnedOf, liveView, ranking, streakNow, newPlayer, repair, ensurePeriods, applyTrip, view, levelState, multiplier, checkAchievements };
