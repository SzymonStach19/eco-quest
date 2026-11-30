'use strict';
/**
 * rules.js - the reward bank of Eco Quest: levels, tiers (gated level bands), achievements, daily and weekly
 * challenges, item and badge rewards and theme unlocks. Pure data and small functions, Node 8. Texts are Polish (the app's Manrope atlases have its letters).
 *
 *   xpForLevel(L)             XP from level L to L + 1
 *   levelOf(xp, cap)          { level, into, need, capped }: the level xp reaches, held at cap (a tier's top)
 *   TIERS                     the level bands; each but the last has a gate to the next: gate.progress(state) -> [now, goal]
 *   ACHIEVEMENTS              { id, name, desc, rarity: common | rare | epic, hidden, check(state, trip) -> bool }
 *   DAILY, WEEKLY             challenge pools: { id, text, goal, metric(trip) -> amount }
 *   pickChallenges(pool, n, seed)   n distinct challenges for a day / week (seeded: the same all day)
 *   pickItem(rand), pickCard(rand)  a reward item / a collection badge at random
 *   rng(seed)                 a small seeded PRNG (mulberry32), rand() -> [0, 1)
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);

const xpForLevel = (L) => Math.round(100 * Math.pow(Math.max(1, L), 1.4));
function levelOf(xp, cap) {
    let L = 1, left = Math.max(0, Math.floor(xp || 0));
    const top = isNum(cap) ? cap : Infinity;
    while (L < top && left >= xpForLevel(L)) { left -= xpForLevel(L); L++; }
    return { level: L, into: left, need: xpForLevel(L), capped: L >= top && left >= xpForLevel(L) };
}

/** Electric km driven in the last 7 days (state.days: { 'YYYY-MM-DD': { evKm } }), up to today. */
function evLast7(state, today) {
    const days = state.days || {}, t = today ? new Date(today + 'T12:00:00') : new Date();
    let km = 0;
    for (let i = 0; i < 7; i++) {
        const d = new Date(t.getTime() - i * 86400000), k = dayKey(d.getTime());
        if (days[k]) km += days[k].evKm || 0;
    }
    return km;
}
function dayKey(ms) {
    const d = new Date(ms), p = (n) => (n < 10 ? '0' : '') + n;
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
/** ISO-like week key (Monday-based): 'YYYY-Www'. */
function weekKey(ms) {
    const d = new Date(ms), day = (d.getDay() + 6) % 7, mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
    const jan1 = new Date(mon.getFullYear(), 0, 1), w = Math.floor((mon - jan1) / (7 * 86400000)) + 1;
    return mon.getFullYear() + '-W' + (w < 10 ? '0' : '') + w;
}
const monthKey = (ms) => dayKey(ms).slice(0, 7);

const T = (s) => s.totals || {};
const R = (s) => s.records || {};
const best = (s) => (s.streak && s.streak.best) || 0;
/** The average score of the last n trips (0 with fewer than n). */
function avgLast(s, n) {
    const h = (s.history || []).slice(0, n);
    return h.length < n ? 0 : Math.round(h.reduce((a, x) => a + (x.score || 0), 0) / n);
}
const achCount = (s) => Object.keys(s.ach || {}).length;
/** A gate condition: text and progress(state, today) -> [now, goal]. */
const G = (text, progress) => ({ text, progress });
/**
 * The tiers: a band of levels each. Reaching the band's top level holds the level there (the XP keeps counting, shown
 * as waiting) until EVERY condition of the band's gate is met, then the waiting XP flows on. The last tier has no top
 * (a star every 5 levels).
 */
const TIERS = [
    { id: 'rookie', name: 'Nowicjusz', from: 1, to: 5, theme: null, gate: [
        G('5 tras z oceną 60+', (s) => [T(s).good60 || 0, 5]),
        G('10 płynnych zatrzymań łącznie', (s) => [T(s).smooth || 0, 10]),
        G('1 wyzwanie dzienne', (s) => [T(s).dailyDone || 0, 1]),
    ] },
    { id: 'bronze', name: 'Brąz', from: 6, to: 10, theme: 'ice', gate: [
        G('Seria 3 dni', (s) => [best(s), 3]),
        G('25 km na prądzie łącznie', (s) => [Math.floor(T(s).evKm || 0), 25]),
        G('5 łagodnych ruszeń na jednej trasie', (s) => [R(s).mostGentle || 0, 5]),
        G('3 wyzwania dzienne', (s) => [T(s).dailyDone || 0, 3]),
    ] },
    { id: 'silver', name: 'Srebro', from: 11, to: 15, theme: 'm_red', gate: [
        G('50 km na prądzie w ciągu 7 dni', (s, today) => [Math.floor(evLast7(s, today)), 50]),
        G('Seria 5 dni', (s) => [best(s), 5]),
        G('Trasa z oceną 80+', (s) => [R(s).bestScore >= 80 ? 1 : 0, 1]),
        G('1 wyzwanie tygodniowe', (s) => [T(s).weeklyDone || 0, 1]),
        G('3 kWh odzyskane łącznie', (s) => [Math.floor((T(s).regenKwh || 0) * 10) / 10, 3]),
    ] },
    { id: 'gold', name: 'Złoto', from: 16, to: 20, theme: 'amber', gate: [
        G('10 płynnych zatrzymań na jednej trasie', (s) => [R(s).mostSmooth || 0, 10]),
        G('2 wyzwania tygodniowe', (s) => [T(s).weeklyDone || 0, 2]),
        G('Trasa 10 km+ bez mocnego zdarzenia', (s) => [R(s).cleanTrip10 ? 1 : 0, 1]),
        G('Seria 7 dni', (s) => [best(s), 7]),
        G('10 osiągnięć', (s) => [achCount(s), 10]),
    ] },
    { id: 'platinum', name: 'Platyna', from: 21, to: 25, theme: null, gate: [
        G('Seria 14 dni', (s) => [best(s), 14]),
        G('500 km na prądzie łącznie', (s) => [Math.floor(T(s).evKm || 0), 500]),
        G('Trasa z oceną 90+', (s) => [R(s).bestScore >= 90 ? 1 : 0, 1]),
        G('4 wyzwania tygodniowe', (s) => [T(s).weeklyDone || 0, 4]),
        G('Średnia 75+ z ostatnich 10 tras', (s) => [avgLast(s, 10), 75]),
    ] },
    { id: 'legend', name: 'Legenda', from: 26, to: Infinity, theme: null, gate: null },
];
/** Each condition of a tier's gate with its progress: [{ text, now, goal, done }]. */
const gateOf = (tier, s, today) => (tier.gate || []).map((c) => { const p = c.progress(s, today); return { text: c.text, now: p[0], goal: p[1], done: p[0] >= p[1] }; });
/** Stars of the Legend tier: one every 5 levels past its start. */
const starsOf = (tierIndex, level) => (tierIndex === TIERS.length - 1 ? Math.floor((level - TIERS[tierIndex].from) / 5) : 0);
const gateMet = (tier, s, today) => gateOf(tier, s, today).every((c) => c.done);

const A = (id, name, desc, rarity, check, hidden) => ({ id, name, desc, rarity, hidden: !!hidden, check });
const ACHIEVEMENTS = [
    A('first_trip', 'Pierwsza trasa', 'Ukończ pierwszą trasę', 'common', (s) => T(s).trips >= 1),
    A('trips_10', 'Bywalec', 'Ukończ 10 tras', 'common', (s) => T(s).trips >= 10),
    A('trips_100', 'Weteran drogi', 'Ukończ 100 tras', 'epic', (s) => T(s).trips >= 100),
    A('ev_10', 'Na prądzie', '10 km na prądzie', 'common', (s) => T(s).evKm >= 10),
    A('ev_100', 'Cichy biegacz', '100 km na prądzie', 'rare', (s) => T(s).evKm >= 100),
    A('ev_1000', 'Elektryczna dusza', '1000 km na prądzie', 'epic', (s) => T(s).evKm >= 1000),
    A('regen_1', 'Energia wraca', 'Odzyskaj 1 kWh', 'common', (s) => T(s).regenKwh >= 1),
    A('regen_10', 'Elektrownia', 'Odzyskaj 10 kWh', 'rare', (s) => T(s).regenKwh >= 10),
    A('regen_100', 'Perpetuum mobile', 'Odzyskaj 100 kWh', 'epic', (s) => T(s).regenKwh >= 100),
    A('smooth_5', 'Jedwabne hamulce', '5 płynnych zatrzymań na jednej trasie', 'common', (s, t) => !!t && t.smooth >= 5),
    A('smooth_10', 'Szklanka wody', '10 płynnych zatrzymań na jednej trasie', 'rare', (s, t) => !!t && t.smooth >= 10),
    A('clean_10', 'Czysty przejazd', '10 km+ bez żadnego mocnego zdarzenia', 'rare', (s, t) => !!t && t.km >= 10 && t.hard + t.hardLaunch + t.kicks === 0),
    A('score_90', 'Mistrz eko', 'Trasa z oceną 90+', 'rare', (s, t) => !!t && t.score >= 90),
    A('score_100', 'Perfekcja', 'Trasa z oceną 100', 'epic', (s, t) => !!t && t.score >= 100),
    A('ev_trip_30', 'Daleki zasięg', '30 km na prądzie na jednej trasie', 'rare', (s, t) => !!t && t.evKm >= 30),
    A('coast_120', 'Szybowiec', '2 minuty toczenia się na jednej trasie', 'rare', (s, t) => !!t && t.coastSec >= 120),
    A('streak_7', 'Tydzień skupienia', 'Seria 7 dni', 'rare', (s) => (s.streak && s.streak.best) >= 7),
    A('streak_30', 'Żelazny nawyk', 'Seria 30 dni', 'epic', (s) => (s.streak && s.streak.best) >= 30),
    A('night_owl', 'Nocny marek', 'Dobra trasa między północą a 4:00', 'rare', (s, t) => !!t && t.startHour < 4 && t.score >= 60),
    A('early_bird', 'Ranny ptaszek', 'Dobra trasa między 5:00 a 7:00', 'common', (s, t) => !!t && t.startHour >= 5 && t.startHour < 7 && t.score >= 60),
    A('winter', 'Zimowy wojownik', 'Ocena 70+ przy temperaturze poniżej 0°C', 'rare', (s, t) => !!t && isNum(t.ambient) && t.ambient < 0 && t.score >= 70),
    A('all_daily', 'Dzienny komplet', 'Wszystkie 3 wyzwania jednego dnia', 'common', (s) => T(s).allDaily >= 1),
    A('weekly_4', 'Zaangażowany', '4 ukończone wyzwania tygodniowe', 'rare', (s) => T(s).weeklyDone >= 4),
    A('cards_6', 'Pół kolekcji', 'Zbierz 6 z 12 odznak', 'rare', (s) => CARDS.filter((c) => s.cards && s.cards[c.id]).length >= 6),
    A('earned_10', 'Pierwszy zarobek', 'Zarób 10 zł na jeździe', 'common', (s) => (s.wallet && s.wallet.pln) >= 10),
    A('earned_100', 'Skarbonka', 'Zarób 100 zł na jeździe', 'rare', (s) => (s.wallet && s.wallet.pln) >= 100),
    A('earned_500', 'Złota rączka', 'Zarób 500 zł na jeździe', 'epic', (s) => (s.wallet && s.wallet.pln) >= 500),
    A('collector', 'Kolekcjoner', 'Zbierz wszystkie 12 odznak', 'epic', (s) => CARDS.every((c) => s.cards && s.cards[c.id])),
    A('shielded', 'Uratowany przez tarczę', 'Tarcza uratowała Twoją serię', 'common', (s) => T(s).shieldsUsed >= 1, true),
    A('tier_silver', 'Srebrny kierowca', 'Zdobądź rangę Srebro', 'common', (s) => s.tier >= 2),
    A('tier_gold', 'Złoty kierowca', 'Zdobądź rangę Złoto', 'rare', (s) => s.tier >= 3),
    A('tier_legend', 'Legenda', 'Zdobądź rangę Legenda', 'epic', (s) => s.tier >= 5),
    A('feather', 'Lekka stopa', '5 km+ tylko z łagodnymi ruszeniami i bez mocnych zdarzeń', 'epic',
        (s, t) => !!t && t.km >= 5 && t.launches >= 2 && t.gentle === t.launches && t.hard + t.kicks === 0, true),
    A('ghost', 'Pobij samego siebie', 'Pobij swoją najlepszą podobną trasę o 10 pkt', 'rare', (s, t) => !!t && isNum(t.ghostDelta) && t.ghostDelta >= 10, true),
];

/** How far along an achievement with a count is (0..1), for its badge's tiles; others are 0 until won. */
const W_ = (s) => (s.wallet && s.wallet.pln) || 0, cardsOf = (s) => CARDS.filter((c) => s.cards && s.cards[c.id]).length;
const PROGRESS = {
    trips_10: (s) => T(s).trips / 10, trips_100: (s) => T(s).trips / 100, ev_10: (s) => T(s).evKm / 10, ev_100: (s) => T(s).evKm / 100,
    ev_1000: (s) => T(s).evKm / 1000, regen_1: (s) => T(s).regenKwh, regen_10: (s) => T(s).regenKwh / 10, regen_100: (s) => T(s).regenKwh / 100,
    streak_7: (s) => best(s) / 7, streak_30: (s) => best(s) / 30, weekly_4: (s) => T(s).weeklyDone / 4, earned_10: (s) => W_(s) / 10,
    earned_100: (s) => W_(s) / 100, earned_500: (s) => W_(s) / 500, cards_6: (s) => cardsOf(s) / 6, collector: (s) => cardsOf(s) / 12,
    smooth_5: (s) => (R(s).mostSmooth || 0) / 5, smooth_10: (s) => (R(s).mostSmooth || 0) / 10, ev_trip_30: (s) => (R(s).longestEvKm || 0) / 30,
    score_90: (s) => (R(s).bestScore || 0) / 90, score_100: (s) => (R(s).bestScore || 0) / 100,
};
function achProgress(id, s) { const f = PROGRESS[id]; let x = 0; try { x = f ? f(s) : 0; } catch (e) { x = 0; } return isNum(x) ? Math.max(0, Math.min(1, x)) : 0; }

const C = (id, text, goal, metric) => ({ id, text, goal, metric });
const DAILY = [
    C('d_smooth3', '3 płynne zatrzymania', 3, (t) => t.smooth),
    C('d_ev5', '5 km na prądzie', 5, (t) => t.evKm),
    C('d_coast60', '60 s toczenia się łącznie', 60, (t) => t.coastSec),
    C('d_score70', 'Trasa z oceną 70+', 1, (t) => (t.score >= 70 ? 1 : 0)),
    C('d_clean5', '5 km+ bez mocnego zdarzenia', 1, (t) => (t.km >= 5 && t.hard + t.hardLaunch + t.kicks === 0 ? 1 : 0)),
    C('d_regen05', 'Odzyskaj 0,5 kWh', 0.5, (t) => t.regenKwh),
    C('d_gentle3', '3 łagodne ruszenia', 3, (t) => t.gentle),
];
const WEEKLY = [
    C('w_ev30', '30 km na prądzie', 30, (t) => t.evKm),
    C('w_smooth15', '15 płynnych zatrzymań', 15, (t) => t.smooth),
    C('w_regen3', 'Odzyskaj 3 kWh', 3, (t) => t.regenKwh),
    C('w_trips5', '5 tras z oceną 60+', 5, (t) => (t.score >= 60 ? 1 : 0)),
    C('w_coast600', '10 minut toczenia się łącznie', 600, (t) => t.coastSec),
];
const REWARD = { daily: 50, allDaily: 50, weekly: 200 };

function rng(seed) {
    let a = seed >>> 0;
    return function rand() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
/** A string's 32 bit hash (FNV-1a), for seeds. */
function hash(str) {
    let h = 0x811c9dc5;
    const s = String(str);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
}
function pickChallenges(pool, n, seed) {
    const r = rng(hash(seed)), ids = pool.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const x = ids[i]; ids[i] = ids[j]; ids[j] = x; }
    return ids.slice(0, n);
}
/**
 * The collection: 12 badges, one may come after a very good trip (cfg.reward); the whole set unlocks "Kolekcjoner".
 * rarity: rare (9) or epic (3, rarer).
 */
const CARDS = [
    { id: 'c_glide', name: 'Cichy lot', rarity: 'rare' }, { id: 'c_regen', name: 'Bohater odzysku', rarity: 'rare' },
    { id: 'c_feather', name: 'Piórko', rarity: 'rare' }, { id: 'c_volt', name: 'Jeździec woltów', rarity: 'rare' },
    { id: 'c_coast', name: 'Mistrz toczenia', rarity: 'rare' }, { id: 'c_city', name: 'Duch miasta', rarity: 'rare' },
    { id: 'c_frost', name: 'Mroźny kierowca', rarity: 'rare' }, { id: 'c_dawn', name: 'Świt', rarity: 'rare' },
    { id: 'c_night', name: 'Nocny kurs', rarity: 'rare' }, { id: 'c_zen', name: 'Pilot zen', rarity: 'epic' },
    { id: 'c_storm', name: 'Pogromca burz', rarity: 'epic' }, { id: 'c_crown', name: 'Korona eko', rarity: 'epic' },
];
/**
 * The items of the backpack, given straight away (no chests): a weekly challenge gives one at random (ITEM_ODDS), all
 * three dailies a swap or a double XP, a new tier a shield. Used on the screen when parked (the shield works by itself).
 */
const ITEMS = {
    shield: { name: 'Tarcza serii', desc: 'Ratuje serię przy jednym opuszczonym dniu' },
    reroll: { name: 'Zmiana wyzwania', desc: 'Wymienia jedno wyzwanie dzienne na inne' },
    double: { name: 'Podwójne XP', desc: '×2 XP za następną trasę' },
    boost: { name: 'Booster tygodniowy', desc: '+25% XP przez 7 dni' },
};
const ITEM_ODDS = [['reroll', 0.3], ['double', 0.3], ['shield', 0.2], ['boost', 0.2]];
/** An item picked by its odds (pool: [[kind, share]], shares add up to 1). rand() -> [0, 1). */
function pickItem(rand, pool) {
    const P = pool || ITEM_ODDS;
    let x = rand();
    for (let i = 0; i < P.length; i++) { if (x < P[i][1]) return P[i][0]; x -= P[i][1]; }
    return P[P.length - 1][0];
}
/** A collection badge at random (the epic ones a fifth as often). */
function pickCard(rand) {
    const epic = rand() < 0.2, pool = CARDS.filter((c) => (c.rarity === 'epic') === epic);
    return pool[Math.floor(rand() * pool.length)].id;
}

module.exports = { achProgress, CARDS, ITEMS, ITEM_ODDS, pickItem, pickCard, gateOf, starsOf, avgLast, xpForLevel, levelOf, TIERS, gateMet, ACHIEVEMENTS, DAILY, WEEKLY, REWARD, pickChallenges, rng, hash,
    dayKey, weekKey, monthKey, evLast7 };
