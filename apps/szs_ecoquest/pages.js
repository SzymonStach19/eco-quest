'use strict';
/**
 * pages.js - Eco Quest's screens on the centre display (the kit's 1600 x 520 page: a record.js Recorder or a canvas.js
 * Canvas; the same calls) and its moments for the cluster. Graphite cards on black, Manrope, BMW M's colours woven into
 * the progress (bars and badge tiles run from M light blue to M red), Manhattan green for money, gold for rewards.
 * Pure drawing: no I/O, Node 8.
 *
 *   TABS                          the page tabs (the kit's tab bar: G.frame)
 *   draw(i, cv, t, m)             page i; m = { v: progress.view, trip: { live, last, events, ghost }, rank: rows, me, table, sort, act
 *                                 ('season' | 'earned' | 'league': Liga hybrydy's rows from league.table), league: cfg.league,
 *                                 ach: [{ name, desc, rarity, hidden, got, f }], achPage, parked, seasonName, toast,
 *                                 logo: mlogo's look + { steps, shown, hudWanted } }
 *   toast(cv, cx, y, e)           a moment on the centre screen (m.toast draws one over the page)
 *   kombiToast(cv, x, y, e, k)    a moment on the cluster, in the style of BMW's own cluster texts
 */
const G = require('./kit/gauges');
const Rl = require('./rules');
const B = require('./badge');

const TABS = ['Start', 'Trasa', 'Rangi', 'Wyzwania', 'Osiągnięcia', 'Ranking', 'Logo M'];
const W = 1600, TOP = 56, H = 448, M = 24, GAP = 16;
/**
 * Graphite: neutral dark grey cards and white text; Manhattan green (BMW's dark olive with a golden flake, lifted to read
 * on black) for money and what is done, gold for rewards and ranks. PALETTES keeps the other variants that were shown.
 */
const PALETTES = {
    graphite: { card: '#161617', raised: '#232325', line: '#2f2f32', text: '#f2f2f2', sub: '#9b9b9f', faint: '#5f5f63',
        accent: '#7f9a6e', track: '#28282a', gold: '#c7a25a' },
    metallic: { card: '#161a14', raised: '#22281f', line: '#2e3529', text: '#eef0ea', sub: '#9aa293', faint: '#5e6659',
        accent: '#93a882', track: '#262c22', gold: '#c9a862' },
    champagne: { card: '#17160f', raised: '#24221a', line: '#302d23', text: '#f3efe5', sub: '#a39d8c', faint: '#666052',
        accent: '#d2b87a', track: '#2a281f', gold: '#8fa47c' },
};
const C = Object.assign({ bg: '#000000', warn: '#e0a14b', bad: '#d9776a' }, PALETTES.graphite);
function setPalette(name) { Object.assign(C, PALETTES[name] || PALETTES.graphite); }
// BMW M's colours along a bar or a ring of tiles: M light blue, M blue (lifted to read on graphite), into M red
const M_RAMP = ['#81c4ff', '#3f7fc8', '#2c5fa8', '#b03a5a', '#e7222e'];
const M_LIGHT = M_RAMP[0];
// each rank's metal (its won badge's centre and frame)
const METAL = ['#8e9aa8', '#c58a5a', '#c8ced6', '#d8b25b', '#a9d0e0', '#e05a5a'];
const RARITY = () => ({ common: C.sub, rare: M_LIGHT, epic: C.gold });

const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (x) => (Math.round(x) === x ? String(x) : x.toFixed(1)).replace('.', ',');
const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const money = (x) => (isNum(x) ? x.toFixed(2) : '0.00').replace('.', ',');
const alpha = (hex, a) => hex + ('0' + Math.round(clamp(a, 0, 1) * 255).toString(16)).slice(-2);
function hexMix(a, b, k) {
    const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), A = p(a), Bc = p(b);
    return '#' + A.map((v, i) => ('0' + Math.round(v + (Bc[i] - v) * k).toString(16)).slice(-2)).join('');
}
function mAt(f) {
    const x = clamp(f, 0, 1) * (M_RAMP.length - 1), i = Math.min(M_RAMP.length - 2, Math.floor(x));
    return hexMix(M_RAMP[i], M_RAMP[i + 1], x - i);
}
const look = () => ({ track: C.track, card: C.card, text: C.text, mAt });

/* ---------- the parts ---------- */
const card = (cv, x, y, w, h) => cv.roundRect(x, y, w, h, 26, C.card);
const text = (cv, s, x, y, size, c, align, font) => cv.text(String(s), x, y, size, c, { align: align || 'left', font: font || 'label' });
const title = (cv, s, x, y) => text(cv, s, x, y, 24, C.text, 'left', 'bold');
const hairline = (cv, x, y, w) => cv.fillRect(x, y, w, 1, C.line);
/** s cut to fit w px at size (font), with an ellipsis. */
function fit(cv, s, w, size, font) {
    let t = String(s);
    if (cv.textWidth(t, size, { font: font || 'label' }) <= w) return t;
    while (t.length > 1 && cv.textWidth(t + '…', size, { font: font || 'label' }) > w) t = t.slice(0, -1);
    return t.replace(/\s+$/, '') + '…';
}
/** A segmented bar (as a car's gauge); c 'M': each segment takes the M colour of its place along the bar. */
function segs(cv, x, y, w, h, n, f, c, gap) {
    const g = gap === undefined ? 5 : gap, sw = (w - g * (n - 1)) / n, sl = Math.min(8, h * 0.6), lit = clamp(f, 0, 1) * n;
    for (let i = 0; i < n; i++) {
        const x0 = x + i * (sw + g), k = clamp(lit - i, 0, 1), col = c === 'M' ? mAt(n > 1 ? i / (n - 1) : 0) : c;
        const q = [[x0 + sl, y], [x0 + sw, y], [x0 + sw - sl, y + h], [x0, y + h]];
        cv.quad(q, C.track);
        if (k > 0) cv.quad(q, k >= 1 ? col : alpha(col, 0.25 + 0.75 * k));
    }
}
function check(cv, cx, cy, r, done) {
    if (!done) { cv.arc(cx, cy, r - 2.5, r, 0, 360, C.faint); return; }
    cv.circle(cx, cy, r, C.accent);
    cv.line(cx - r * 0.42, cy + r * 0.02, cx - r * 0.1, cy + r * 0.34, 3, C.bg);
    cv.line(cx - r * 0.1, cy + r * 0.34, cx + r * 0.45, cy - r * 0.3, 3, C.bg);
}
function pill(cv, s, x, y, c, align) {
    const w = cv.textWidth(String(s).toUpperCase(), 16, { font: 'bold', spacing: 1.2 }) + 28, x0 = align === 'right' ? x - w : x;
    cv.roundRect(x0, y, w, 30, 15, alpha(c, 0.18));
    cv.text(String(s).toUpperCase(), x0 + w / 2, y + 21, 16, c, { align: 'center', font: 'bold', spacing: 1.2 });
    return w;
}
/** The badge of a rank as the view stands: won ranks full, the current one by its tiles, later ones dark. */
/** maxReach: the most the whole badge (points and frames too) may reach from its centre; R shrinks to keep inside. */
function badgeFor(cv, cx, cy, R0, v, i, small, maxReach) {
    const R = maxReach ? Math.min(R0, maxReach / B.reach(i)) : R0;
    const tr = Rl.TIERS[i], cur = i === v.tierIndex, done = i < v.tierIndex, tl = cur ? B.tilesOf(v, tr) : null;
    B.rankBadge(cv, cx, cy, R, { tier: i, xp: cur ? tl.xp : 0, gate: cur ? tl.gate : (tr.gate || [1, 1, 1]).map(() => done), metal: METAL[i],
        mark: tr.name[0], done, small }, look());
}
const daysPl = (n) => (n === 1 ? ' dzień' : ' dni');

/**
 * The rank's levels under its badge, so the level and the badge read as one thing: a step a level (its number on it),
 * the done ones lit in M colours, the current one filling with its XP, then the gate as a last step (a lock until its
 * conditions are met, then an arrow); the row is centred. Legend: the five levels to its next star.
 */
function levelSteps(cv, cx, y, v, band) {
    const legend = band.to === Infinity, from = legend ? v.level - ((v.level - band.from) % 5) : band.from, n = legend ? 5 : band.to - band.from + 1;
    // the levels and, with a next rank, the gate as one more step: the whole row centred under the badge
    const cells = n + (v.nextTier ? 1 : 0), sw = 46, sh = 34, gap = 6, x0 = cx - (cells * sw + (cells - 1) * gap) / 2;
    for (let i = 0; i < n; i++) {
        const lv = from + i, x = x0 + i * (sw + gap), done = lv < v.level || (lv === v.level && v.atTop), cur = lv === v.level && !v.atTop;
        cv.roundRect(x, y, sw, sh, 6, C.track || '#2a2d31');
        if (done) cv.roundRect(x, y, sw, sh, 6, mAt(i / Math.max(1, n - 1)));
        else if (cur) cv.roundRect(x, y, Math.max(8, sw * clamp(v.into / v.need, 0, 1)), sh, 6, alpha(mAt(i / Math.max(1, n - 1)), 0.55));
        text(cv, String(lv), x + sw / 2, y + sh / 2 + 7, 18, done ? '#0b0d10' : cur ? C.text : C.faint, 'center', 'bold');
        if (cur) cv.roundRect(x + sw / 2 - 3, y + sh + 5, 6, 6, 3, C.text);
    }
    if (!v.nextTier) return;
    // the gate: a lock while its conditions wait, an arrow once they are met
    const gx = x0 + n * (sw + gap), open = (v.gate || []).every((c) => c.done), mx = gx + sw / 2, my = y + sh / 2;
    cv.strokeRoundRect(gx, y, sw, sh, 6, 1.5, open ? C.text : C.faint);
    if (open) { cv.line(mx - 3, my - 7, mx + 4, my, 2.5, C.text); cv.line(mx + 4, my, mx - 3, my + 7, 2.5, C.text); }
    else { cv.arc(mx, my - 4, 4, 6.5, -90, 90, C.sub); cv.roundRect(mx - 8, my - 2, 16, 12, 3, C.sub); }
}

/** The rank and, after a small drawn arrow, the next one, each in its own metal; the whole line centred. */
function tierLine(cv, cx, y, v) {
    const fs = 26, opt = { font: 'bold' };
    if (!v.nextTier) { text(cv, v.tier, cx, y, fs, METAL[v.tierIndex], 'center', 'bold'); return; }
    const a = cv.textWidth(v.tier, fs, opt), b = cv.textWidth(v.nextTier, fs, opt), arrow = 34, x0 = cx - (a + arrow + b) / 2;
    text(cv, v.tier, x0, y, fs, METAL[v.tierIndex], 'left', 'bold');
    const mx = x0 + a + arrow / 2, my = y - 9;
    cv.line(mx - 3, my - 6, mx + 3, my, 2.2, C.sub); cv.line(mx + 3, my, mx - 3, my + 6, 2.2, C.sub);
    text(cv, v.nextTier, x0 + a + arrow, y, fs, METAL[v.tierIndex + 1] || C.sub, 'left', 'bold');
}

/**
 * At the top level of a rank the level waits for the gate: what is left to do (its conditions met so far) and, once
 * XP has gathered past the level, how much of it flows on when the gate opens. Never "0 XP czeka".
 */
function gateNote(v) {
    const g = v.gate || [], done = g.filter((c) => c.done).length;
    if (!v.nextTier) return 'najwyższy poziom rangi';
    const left = done + ' z ' + g.length + ' warunków';
    return v.waiting > 0 ? thousands(v.waiting) + ' XP czeka  ·  ' + left : 'do rangi ' + v.nextTier + ': ' + left;
}

/**
 * A button on the page: a raised pill with its label, pressed by a tap or by the iDrive controller (the kit goes through
 * the page's targets, shows the one it is on and flashes it when pressed). key: a name that stays the same between
 * frames. -> its width. Right-aligned at x.
 */
const SORTS = { ranking: [['season', 'XP sezonu'], ['earned', 'zarobione']], league: [['pts', 'punkty'], ['ev', 'km na prądzie'], ['cost', 'koszt']] };
function pageButton(cv, xr, y, label, key, run, on) {
    const fs = 17, h = 40, w = cv.textWidth(label, fs, { font: 'bold' }) + 40, x = xr - w;
    cv.roundRect(x, y, w, h, h / 2, on ? alpha(M_LIGHT, 0.18) : C.raised);
    text(cv, label, x + w / 2, y + h / 2 + 6, fs, on ? M_LIGHT : C.text, 'center', 'bold');
    if (cv.target && run) cv.target(x, y, w, h, run, key, h / 2);
    return w;
}
/** The ranking card's header: the table switch (Ranking / Liga hybrydy) and its sorting, right-aligned. */
function rankButtons(cv, y, m) {
    const a = m.act || {}, table = m.table === 'league' ? 'league' : 'ranking';
    const sorts = SORTS[table], cur = sorts.filter((x) => x[0] === m.sort)[0] || sorts[0];
    const w = pageButton(cv, W - M - 28, y, 'Sortuj: ' + cur[1], 'sort', a.sort);
    pageButton(cv, W - M - 28 - w - 12, y, table === 'league' ? 'Pokaż ranking' : 'Pokaż ligę hybrydy', 'table', a.table);
}

/* ---------- Start ---------- */
function home(cv, t, m) {
    const v = m.v, y0 = TOP, cw = (W - 2 * M - 2 * GAP) / 3;
    // the driver: level, XP, streak
    card(cv, M, y0, cw, H);
    title(cv, v.name, M + 28, y0 + 48);
    pill(cv, v.tier + (v.stars ? ' ' + new Array(v.stars + 1).join('★') : ''), M + cw - 28, y0 + 24, METAL[v.tierIndex], 'right');
    text(cv, 'Poziom', M + 28, y0 + 112, 19, C.sub);
    text(cv, v.level, M + 28, y0 + 214, 120, C.text, 'left', 'num');
    const r = M + cw - 28;
    text(cv, thousands(v.into) + ' / ' + thousands(v.need) + ' XP', r, y0 + 168, 22, C.text, 'right', 'bold');
    text(cv, fit(cv, v.atTop ? gateNote(v) : 'jeszcze ' + thousands(v.need - v.into) + ' XP do poziomu ' + (v.level + 1), cw - 56 - 150, 18), r, y0 + 200, 18, v.atTop ? C.gold : C.sub, 'right');
    segs(cv, M + 28, y0 + 240, cw - 56, 16, 20, v.atTop ? 1 : v.into / v.need, v.atTop ? C.gold : 'M');
    if (v.liveXp > 0) text(cv, 'w tym +' + thousands(v.liveXp) + ' XP z tej trasy', M + 28, y0 + 284, 16, M_LIGHT);
    hairline(cv, M + 28, y0 + 300, cw - 56);
    text(cv, 'Seria', M + 28, y0 + 346, 19, C.sub);
    text(cv, v.streak.days + daysPl(v.streak.days), M + 28, y0 + 400, 40, C.text, 'left', 'num');
    text(cv, 'Mnożnik XP', M + cw / 2 + 10, y0 + 346, 19, C.sub);
    text(cv, '×' + v.mult.toFixed(2).replace('.', ','), M + cw / 2 + 10, y0 + 400, 40, M_LIGHT, 'left', 'num');
    // the rank's badge
    const x1 = M + cw + GAP, tl = B.tilesOf(v, Rl.TIERS[v.tierIndex]);
    card(cv, x1, y0, cw, H);
    title(cv, 'Odznaka rangi', x1 + 28, y0 + 48);
    const band = Rl.TIERS[v.tierIndex], top = band.to === Infinity ? null : band.to;
    text(cv, top ? 'poziom ' + v.level + ' z ' + top : 'poziom ' + v.level, x1 + cw - 28, y0 + 48, 20, C.sub, 'right', 'bold');
    badgeFor(cv, x1 + cw / 2, y0 + 212, 120 * B.SIZE[v.tierIndex] / B.SIZE[2], v, v.tierIndex, false, 128);
    tierLine(cv, x1 + cw / 2, y0 + 372, v);
    levelSteps(cv, x1 + cw / 2, y0 + 392, v, band);
    // earned and today
    const x2 = x1 + cw + GAP, h1 = 196, h2 = H - h1 - GAP;
    card(cv, x2, y0, cw, h1);
    title(cv, 'Zarobione w tym miesiącu', x2 + 28, y0 + 48);
    const w = text(cv, money(v.earned.month), x2 + 28, y0 + 136, 72, C.text, 'left', 'num');
    text(cv, 'zł', x2 + 28 + w + 10, y0 + 136, 28, C.sub, 'left', 'bold');
    text(cv, 'Ostatnia trasa ' + money(v.earned.last) + ' zł   ·   łącznie ' + money(v.earned.total) + ' zł', x2 + 28, y0 + 174, 17, C.sub);
    const y2 = y0 + h1 + GAP, done = v.daily.filter((c) => c.done).length;
    card(cv, x2, y2, cw, h2);
    title(cv, 'Dzisiaj', x2 + 28, y2 + 48);
    text(cv, done + ' z 3', x2 + cw - 28, y2 + 48, 20, done === 3 ? M_LIGHT : C.sub, 'right', 'bold');
    v.daily.forEach((c, i) => {
        const y = y2 + 98 + i * 52;
        text(cv, c.text, x2 + 28, y, 19, C.text, 'left', 'bold');
        text(cv, c.done ? 'gotowe' : num(c.now) + ' / ' + num(c.goal), x2 + cw - 28, y, 17, c.done ? M_LIGHT : C.sub, 'right', 'bold');
        segs(cv, x2 + 28, y + 12, cw - 56, 10, 14, c.now / c.goal, 'M', 4);
    });
}

/* ---------- Trasa ---------- */
function trip(cv, t, m) {
    const tr = m.trip || {}, s = tr.live || tr.last, y0 = TOP;
    card(cv, M, y0, 440, H);
    title(cv, tr.live ? 'Ta trasa' : 'Ostatnia trasa', M + 28, y0 + 48);
    if (!s) { text(cv, 'Jeszcze bez tras', M + 220, y0 + 240, 26, C.sub, 'center'); return; }
    const sc = isNum(s.score) ? s.score : 0;
    text(cv, 'Ocena', M + 28, y0 + 112, 19, C.sub);
    text(cv, sc, M + 28, y0 + 250, 140, C.text, 'left', 'num');
    text(cv, '/ 100', M + 28 + cv.textWidth(String(sc), 140, { font: 'num' }) + 12, y0 + 250, 26, C.sub);
    segs(cv, M + 28, y0 + 284, 384, 18, 10, sc / 100, 'M');
    hairline(cv, M + 28, y0 + 340, 384);
    text(cv, 'Punkty', M + 28, y0 + 386, 19, C.sub);
    text(cv, '+' + thousands(s.points || 0), M + 412, y0 + 392, 40, M_LIGHT, 'right', 'num');
    // the moments
    const x1 = M + 440 + GAP, w1 = 560;
    card(cv, x1, y0, w1, H);
    title(cv, 'Chwile', x1 + 28, y0 + 48);
    const ev = (tr.events || []).slice(-8).reverse();
    if (!ev.length) text(cv, tr.live ? 'Tu pojawią się Twoje dobre chwile' : 'Brak', x1 + 28, y0 + 104, 19, C.sub);
    ev.forEach((e, i) => {
        const y = y0 + 102 + i * 44, good = e.points > 0;
        if (i) hairline(cv, x1 + 28, y - 30, w1 - 56);
        text(cv, e.text, x1 + 28, y, 21, i === 0 ? C.text : C.sub);
        text(cv, (good ? '+' : '') + e.points, x1 + w1 - 28, y, 22, good ? M_LIGHT : C.bad, 'right', 'bold');
    });
    // the details
    const x2 = x1 + w1 + GAP, w2 = W - M - x2;
    card(cv, x2, y0, w2, H);
    title(cv, 'Szczegóły', x2 + 28, y0 + 48);
    // "a z b" only when the count it is out of is known (a trip saved before 0.1.5 kept only the first number)
    const of = (a, b) => (isNum(b) ? (a || 0) + ' z ' + b : String(a || 0));
    const km1 = (x) => num(Math.round((x || 0) * 10) / 10) + ' km';
    const rows = [['Dystans', km1(s.km)], ['Na prądzie', km1(s.evKm)],
        ['Odzyskana energia', (s.regenKwh || 0).toFixed(2).replace('.', ',') + ' kWh'],
        ['Żeglowanie', isNum(s.coastSec) ? Math.round(s.coastSec) + ' s' : '–'],
        ['Płynne hamowania', of(s.smooth, isNum(s.stops) ? s.stops + (s.slows || 0) : null)],
        ['Łagodne ruszenia', of(s.gentle, s.launches)],
        ['Ostre manewry', String((s.hard || 0) + (s.hardLaunch || 0) + (s.kicks || 0))]];
    rows.forEach((r, i) => {
        const y = y0 + 100 + i * 40;
        if (i) hairline(cv, x2 + 28, y - 27, w2 - 56);
        text(cv, r[0], x2 + 28, y, 19, C.sub);
        text(cv, r[1], x2 + w2 - 28, y, 20, C.text, 'right', 'bold');
    });
    hairline(cv, x2 + 28, y0 + 358, w2 - 56);
    text(cv, 'Zarobione', x2 + 28, y0 + 398, 19, C.sub);
    text(cv, money(s.pln) + ' zł', x2 + w2 - 28, y0 + 402, 30, C.text, 'right', 'num');
    if (isNum(tr.ghost)) text(cv, (tr.ghost >= 0 ? '+' : '') + tr.ghost + ' pkt względem Twojej najlepszej podobnej trasy', x2 + 28, y0 + 432, 15, C.sub);
}

/* ---------- Rangi ---------- */
function tiers(cv, t, m) {
    const v = m.v, y0 = TOP, top = 304;
    card(cv, M, y0, 440, top);
    const tl = B.tilesOf(v, Rl.TIERS[v.tierIndex]);
    // the badge left, the words right of it, kept inside the card's 28 px margin
    badgeFor(cv, M + 138, y0 + 152, 104 * B.SIZE[v.tierIndex] / B.SIZE[2], v, v.tierIndex, false, 118);
    const tx = M + 268, tw = 440 - 28 - 268, band = Rl.TIERS[v.tierIndex];
    text(cv, fit(cv, v.tier, tw, 28, 'bold'), tx, y0 + 132, 28, METAL[v.tierIndex], 'left', 'bold');
    text(cv, fit(cv, band.to === Infinity ? 'Poziom ' + v.level : 'Poziom ' + v.level + ' z ' + band.to, tw, 19), tx, y0 + 166, 19, C.text);
    text(cv, fit(cv, tl.lit + ' z ' + tl.total + ' kafelków', tw, 17), tx, y0 + 196, 17, C.sub);
    const x1 = M + 440 + GAP, w1 = W - M - x1;
    card(cv, x1, y0, w1, top);
    if (!v.gate) {
        title(cv, 'Najwyższa ranga', x1 + 28, y0 + 48);
        text(cv, 'Gwiazdka co 5 poziomów. Masz ich: ' + v.stars, x1 + 28, y0 + 110, 22, C.gold);
    } else {
        const done = v.gate.filter((c) => c.done).length;
        title(cv, 'Do rangi ' + v.nextTier, x1 + 28, y0 + 48);
        text(cv, done + ' z ' + v.gate.length + (v.atTop && v.waiting > 0 ? '   ·   ' + thousands(v.waiting) + ' XP czeka' : ''), x1 + w1 - 28, y0 + 48, 19, done === v.gate.length ? C.accent : C.sub, 'right', 'bold');
        v.gate.forEach((c, i) => {
            const y = y0 + 98 + i * 42;
            check(cv, x1 + 44, y - 7, 12, c.done);
            text(cv, c.text, x1 + 70, y, 19, c.done ? C.text : C.sub);
            segs(cv, x1 + w1 - 420, y - 14, 300, 10, 10, c.goal ? c.now / c.goal : 0, 'M', 4);
            text(cv, num(Math.min(c.now, c.goal)) + ' / ' + num(c.goal), x1 + w1 - 28, y, 17, C.sub, 'right');
        });
    }
    // the shelf of rank badges
    const y1 = y0 + top + GAP, h1 = H - top - GAP;
    card(cv, M, y1, W - 2 * M, h1);
    const step = (W - 2 * M - 60) / 6;
    Rl.TIERS.forEach((tr, i) => {
        const x = M + 74 + i * step;
        badgeFor(cv, x, y1 + h1 / 2 - 6, 30 * B.SIZE[i], v, i, true);
        text(cv, tr.name, x + 52, y1 + h1 / 2 + 2, 19, i < v.tierIndex ? METAL[i] : i === v.tierIndex ? C.text : C.faint, 'left', 'bold');
        text(cv, i < v.tierIndex ? 'zdobyta' : i === v.tierIndex ? 'w drodze' : tr.from + (tr.to === Infinity ? '+' : '–' + tr.to), x + 52, y1 + h1 / 2 + 26, 15, C.faint);
    });
}

/* ---------- Wyzwania ---------- */
function challenges(cv, t, m) {
    const v = m.v, y0 = TOP;
    const block = (x, w, head, list, reward, note, ends) => {
        card(cv, x, y0, w, H);
        title(cv, head, x + 28, y0 + 48);
        text(cv, ends, x + w - 28, y0 + 48, 17, C.faint, 'right');
        list.forEach((c, i) => {
            const y = y0 + 112 + i * 100;
            text(cv, c.text, x + 28, y, 23, C.text, 'left', 'bold');
            text(cv, c.done ? 'gotowe' : num(c.now) + ' / ' + num(c.goal), x + w - 28, y, 19, c.done ? M_LIGHT : C.sub, 'right', 'bold');
            segs(cv, x + 28, y + 18, w - 56, 14, 16, c.now / c.goal, 'M', 5);
            text(cv, reward, x + 28, y + 60, 16, C.faint);
        });
        text(cv, note, x + 28, y0 + H - 26, 17, C.sub);
    };
    block(M, 900, 'Dzienne', v.daily, '+50 XP', 'Wszystkie trzy dzisiaj: +50 XP', 'nowe o północy');
    block(M + 900 + GAP, W - 2 * M - 900 - GAP, 'Tygodniowe', v.weekly, '+200 XP', 'Dwa na tydzień', 'nowe w poniedziałek');
}

/* ---------- Osiągnięcia ---------- */
function achievements(cv, t, m) {
    const list = m.ach || [], got = list.filter((a) => a.got).length, per = 12, pages = Math.max(1, Math.ceil(list.length / per)), page = clamp(m.achPage || 0, 0, pages - 1);
    card(cv, M, TOP, W - 2 * M, H);
    title(cv, 'Osiągnięcia', M + 28, TOP + 48);
    const nw = pages > 1 ? pageButton(cv, W - M - 28, TOP + 20, 'Strona ' + (page + 1) + ' z ' + pages + '  ·  dalej', 'achNext', (m.act || {}).achNext) + 16 : 0;
    text(cv, got + ' z ' + list.length + ' zdobytych', W - M - 28 - nw, TOP + 48, 18, C.sub, 'right', 'bold');
    const cw = (W - 2 * M - 56 - 2 * 16) / 3, R = RARITY();
    list.slice(page * per, page * per + per).forEach((a, i) => {
        const x = M + 28 + (i % 3) * (cw + 16), y = TOP + 72 + Math.floor(i / 3) * 92, secret = a.hidden && !a.got;
        cv.roundRect(x, y, cw, 80, 18, C.raised);
        B.miniBadge(cv, x + 42, y + 40, 28, a.got ? 1 : (a.f || 0), a.got ? R[a.rarity] : C.sub, look(), a.got);
        text(cv, secret ? 'Ukryte' : a.name, x + 84, y + 36, 20, a.got ? C.text : C.sub, 'left', 'bold');
        text(cv, fit(cv, secret ? 'Jeździj dalej, żeby je odkryć' : a.desc, cw - 104, 15), x + 84, y + 62, 15, C.sub);
        if (!a.got && a.f > 0 && !secret) text(cv, Math.round(a.f * 100) + '%', x + cw - 18, y + 36, 16, M_LIGHT, 'right', 'bold');
    });
}

/* ---------- Ranking ---------- */
function ranking(cv, t, m) {
    if (m.table === 'league') { league(cv, t, m); return; }
    const rows = m.rank || [], by = m.sort === 'earned' ? 'earned' : 'season', y0 = TOP;
    card(cv, M, y0, W - 2 * M, H);
    title(cv, 'Ranking  ·  ' + (m.seasonName || 'ten miesiąc'), M + 28, y0 + 48);
    rankButtons(cv, y0 + 20, m);
    const X = { xp: 1040, earned: 1290, streak: 1420, best: W - M - 28 };
    [['XP sezonu', X.xp], ['Zarobione', X.earned], ['Seria', X.streak], ['Najlepsza', X.best]].forEach((h) => text(cv, h[0], h[1], y0 + 96, 16, C.faint, 'right', 'bold'));
    rows.forEach((r, i) => {
        const y = y0 + 116 + i * 66, me = r.id === m.me, ti = Math.max(0, Rl.TIERS.findIndex((x) => x.name === r.tier));
        if (me) cv.roundRect(M + 12, y, W - 2 * M - 24, 62, 16, C.raised);
        else if (i) hairline(cv, M + 28, y, W - 2 * M - 56);
        text(cv, r.place, M + 50, y + 44, 34, i === 0 ? C.gold : C.sub, 'center', 'num');
        B.rankBadge(cv, M + 112, y + 31, 24, { tier: ti, xp: 1, gate: [1, 1, 1], metal: METAL[ti], mark: r.tier[0], done: true, small: true }, look());
        text(cv, r.name + (me ? '  (Ty)' : ''), M + 150, y + 28, 22, C.text, 'left', 'bold');
        text(cv, r.tier + '  ·  poziom ' + r.level, M + 150, y + 52, 16, C.sub);
        text(cv, thousands(r.season), X.xp, y + 41, 24, by === 'season' ? C.text : C.sub, 'right', 'bold');
        text(cv, money(r.earned) + ' zł', X.earned, y + 41, 22, by === 'earned' ? C.text : C.sub, 'right', 'bold');
        text(cv, r.streak + ' d', X.streak, y + 41, 20, C.sub, 'right');
        text(cv, r.best, X.best, y + 41, 20, C.sub, 'right');
    });
    if (rows.length < 2) text(cv, 'Każdy profil BMW to osobny gracz: wsiądź na swoim profilu, żeby dołączyć', W / 2, y0 + H - 30, 18, C.faint, 'center');
}

/**
 * Liga hybrydy (the ranking's second table, its button "Pokaż ligę hybrydy"): league points, the month's share of electric km (a bar in M
 * colours), plug-ins of the chances, empty batteries left to others, the cost per 100 km.
 */
function league(cv, t, m) {
    const rows = m.rank || [], y0 = TOP;
    card(cv, M, y0, W - 2 * M, H);
    title(cv, 'Liga hybrydy  ·  ' + (m.seasonName || 'ten miesiąc'), M + 28, y0 + 48);
    rankButtons(cv, y0 + 20, m);
    const X = { pts: 700, ev: 760, evW: 300, plug: 1250, empty: 1380, cost: W - M - 28 };
    [['Punkty', X.pts, 'right'], ['Na prądzie', X.ev, 'left'], ['Podłączenia', X.plug, 'right'], ['Pusta bat.', X.empty, 'right'], ['zł / 100 km', X.cost, 'right']]
        .forEach((h) => text(cv, h[0], h[1], y0 + 96, 16, C.faint, h[2], 'bold'));
    rows.forEach((r, i) => {
        const y = y0 + 116 + i * 66, me = r.id === m.me, ti = Math.max(0, Rl.TIERS.findIndex((x) => x.name === r.tier));
        if (me) cv.roundRect(M + 12, y, W - 2 * M - 24, 62, 16, C.raised);
        else if (i) hairline(cv, M + 28, y, W - 2 * M - 56);
        text(cv, r.place, M + 50, y + 44, 34, i === 0 ? C.gold : C.sub, 'center', 'num');
        if (r.tier) B.rankBadge(cv, M + 112, y + 31, 24, { tier: ti, xp: 1, gate: [1, 1, 1], metal: METAL[ti], mark: r.tier[0], done: true, small: true }, look());
        text(cv, r.name + (me ? '  (Ty)' : ''), M + 150, y + 28, 22, C.text, 'left', 'bold');
        text(cv, (r.tier ? r.tier + '  ·  poziom ' + r.level + '  ·  ' : '') + num(Math.round(r.km || 0)) + ' km w miesiącu', M + 150, y + 52, 16, C.sub);
        text(cv, thousands(r.pts), X.pts, y + 41, 24, r.pts < 0 ? C.bad : C.text, 'right', 'bold');
        segs(cv, X.ev, y + 25, X.evW - 70, 14, 10, isNum(r.evShare) ? r.evShare : 0, 'M', 4);
        text(cv, isNum(r.evShare) ? Math.round(r.evShare * 100) + '%' : '-', X.ev + X.evW, y + 41, 20, C.sub, 'right', 'bold');
        text(cv, r.plugs + ' / ' + r.chances, X.plug, y + 41, 20, r.plugs ? C.accent : C.sub, 'right', 'bold');
        text(cv, String(r.empty), X.empty, y + 41, 20, r.empty ? C.bad : C.sub, 'right', r.empty ? 'bold' : 'label');
        text(cv, isNum(r.per100) ? money(r.per100) : '-', X.cost, y + 41, 20, C.sub, 'right');
    });
    if (rows.length < 2) text(cv, 'Każdy profil BMW to osobny gracz: wsiądź na swoim profilu, żeby dołączyć', W / 2, y0 + H - 30, 18, C.faint, 'center');
    else if (m.league) text(cv, '+' + m.league.evKmPts + ' za km na prądzie  ·  +' + m.league.plugPts + ' za podłączenie po postoju  ·  -' + m.league.emptyPts + ' za pustą baterię zostawioną innym', W / 2, y0 + H - 22, 16, C.faint, 'center');
}

/* ---------- moments as they happen ---------- */
/** A moment on the centre screen: { text, points } when done, { text, live: 0..1 } while it goes on, { text } a note. */
function toast(cv, cx, y, e, scale) {
    const k = scale || 1, h = 64 * k, fs = 24 * k, pad = 26 * k, note = e.live === undefined && !isNum(e.points);
    const tw = cv.textWidth(e.text, fs, { font: 'bold' }), right = note ? -24 * k : e.live !== undefined ? 150 * k : cv.textWidth('+' + Math.abs(e.points || 0), 28 * k, { font: 'num' }) + 20 * k;
    const w = pad + 18 * k + tw + 24 * k + right + pad, x = cx - w / 2;
    cv.roundRect(x, y, w, h, h / 2, C.raised);
    cv.circle(x + pad + 7 * k, y + h / 2, 7 * k, M_LIGHT);
    text(cv, e.text, x + pad + 26 * k, y + h / 2 + fs * 0.36, fs, C.text, 'left', 'bold');
    if (e.live !== undefined) segs(cv, x + w - pad - 130 * k, y + h / 2 - 9 * k, 130 * k, 18 * k, 5, e.live, 'M', 5 * k);
    else if (!note) text(cv, (e.points >= 0 ? '+' : '') + e.points, x + w - pad, y + h / 2 + 10 * k, 28 * k, M_LIGHT, 'right', 'num');
    return w;
}
/**
 * A moment on the cluster, in the style of BMW's own cluster texts (its "73.6 km / HYBRID ECO PRO"): an icon, the value in
 * light grey with a smaller unit, the points in the cluster's eBOOST blue, a thin line broken near its left end, the
 * name in grey capitals. A soft dark shade under it keeps it apart from whatever the cluster shows there (the map).
 * cx: the centre, y: the value's baseline; e = { kind: coast | regen | stop | ev | launch, label, value, unit, points } or
 * { kind, label, live: 0..1 }.
 */
const KOMBI = { text: '#e2e6ea', sub: '#a7aeb5', blue: '#4fb3ff', line: '#c7ccd1' };
function kombiIcon(cv, kind, x, y, s, col) {
    if (kind === 'regen') {
        cv.quad([[x + s * 0.62, y], [x + s * 0.12, y + s * 0.58], [x + s * 0.48, y + s * 0.58], [x + s * 0.48, y + s * 0.58]], col);
        cv.quad([[x + s * 0.52, y + s * 0.42], [x + s * 0.88, y + s * 0.42], [x + s * 0.38, y + s], [x + s * 0.38, y + s]], col);
    } else if (kind === 'coast') {
        cv.line(x, y + s * 0.62, x + s * 0.7, y + s * 0.62, s * 0.1, col); cv.line(x, y + s * 0.88, x + s * 0.5, y + s * 0.88, s * 0.1, col);
        cv.line(x + s * 0.2, y + s * 0.3, x + s * 0.95, y + s * 0.3, s * 0.1, col);
        cv.line(x + s * 0.95, y + s * 0.3, x + s * 0.72, y + s * 0.1, s * 0.1, col); cv.line(x + s * 0.95, y + s * 0.3, x + s * 0.72, y + s * 0.5, s * 0.1, col);
    } else if (kind === 'ev') {
        cv.roundRect(x + s * 0.2, y + s * 0.3, s * 0.6, s * 0.45, s * 0.1, col);
        cv.line(x + s * 0.38, y + s * 0.05, x + s * 0.38, y + s * 0.3, s * 0.1, col); cv.line(x + s * 0.62, y + s * 0.05, x + s * 0.62, y + s * 0.3, s * 0.1, col);
        cv.line(x + s * 0.5, y + s * 0.75, x + s * 0.5, y + s, s * 0.1, col);
    } else {
        cv.arc(x + s / 2, y + s / 2, s * 0.38, s * 0.48, 0, 360, col);
        cv.line(x + s * 0.3, y + s * 0.52, x + s * 0.45, y + s * 0.67, s * 0.1, col); cv.line(x + s * 0.45, y + s * 0.67, x + s * 0.72, y + s * 0.36, s * 0.1, col);
    }
}
/**
 * The cluster's indicator: what goes on now and for how long, not the game's points (those stay in the app). Every kind
 * has the same shape and size: an icon, the name in grey capitals and the value on the right (light grey, a smaller
 * unit), and under them six segments in BMW M's colours (light blue to M red), as the progress bars in the app:
 * coasting fills them with its time (full at 30 s), recuperation with the needle (all six: full recuperation).
 * Centred on cx, y the line's baseline; a soft shade under it. e = { kind, label, value, unit, f: 0..1 } (the old
 * { live } and { sec } forms still read).
 */
function kombiToast(cv, cx, y, e, k0) {
    const k = k0 || 1, ic = 22 * k, ls = 18 * k, vs = 24 * k, us = 16 * k, gap = 10 * k, w = 284 * k;
    const f = clamp(isNum(e.f) ? e.f : isNum(e.live) ? e.live : e.kind === 'coast' ? (isNum(e.sec) ? e.sec : Number(e.value) || 0) / 30 : 1, 0, 1);
    const value = e.value !== undefined ? String(e.value) : isNum(e.live) ? String(Math.round(e.live * 100)) : '', unit = e.value !== undefined ? e.unit : isNum(e.live) ? '%' : '';
    const name = String(e.label).toUpperCase(), x0 = cx - w / 2, by = y + 12 * k, bh = 7 * k;
    for (let i = 0; i < 3; i++) {          // the shade: soft layers, no hard box
        const g = (3 - i) * 8 * k;
        cv.roundRect(x0 - 18 * k - g, y - 28 * k - g, w + 36 * k + 2 * g, 56 * k + 2 * g, 20 * k + g, alpha('#000000', 0.18));
    }
    kombiIcon(cv, e.kind, x0, y - ic + 2 * k, ic, KOMBI.sub);
    text(cv, fit(cv, name, w - ic - gap - 90 * k, ls, 'bold'), x0 + ic + gap, y, ls, KOMBI.sub, 'left', 'bold');
    const uw = unit ? cv.textWidth(unit, us, { font: 'label' }) + 4 * k : 0;
    if (unit) text(cv, unit, x0 + w, y, us, KOMBI.sub, 'right', 'label');
    if (value) text(cv, value, x0 + w - uw, y, vs, KOMBI.text, 'right', 'label');
    segs(cv, x0, by, w, bh, 6, f, 'M', 5 * k);
    return w;
}

/* ---------- Logo M ---------- */
const SHADOW_NAMES = [['off', 'Brak'], ['light', 'Lekki'], ['strong', 'Mocny']];
/**
 * The M logo on the cluster (mlogo.js): on or off, where it sits (up / down, left / right, 10 px a press), its size, its
 * shadow and brightness. Each row: the name, what it is now, the buttons on the right (they work while driving too:
 * they only move the logo). m.act.logo(key, value) -> the button's action ('-' / '+' a step, '!' the switch).
 */
function logoPage(cv, t, m) {
    const lg = m.logo || {}, a = m.act || {}, y0 = TOP, x0 = M + 28, xr = W - M - 28, run = (k, v) => (a.logo ? a.logo(k, v) : null);
    card(cv, M, y0, W - 2 * M, H);
    title(cv, 'Logo M na zegarach', x0, y0 + 48);
    const st = !lg.on ? ['Wyłączone: zegary BMW bez logo', C.sub] : lg.shown ? ['Widoczne u góry zegarów', C.accent] : ['Czeka na zegary', C.warn];
    text(cv, st[0], xr, y0 + 46, 17, st[1], 'right', 'label');
    const side = (v) => (v === 0 ? 'na środku' : Math.abs(v) + ' px w ' + (v > 0 ? 'prawo' : 'lewo'));
    const rows = [
        ['Logo', lg.on ? 'Włączone' : 'Wyłączone', [[lg.on ? 'Wyłącz' : 'Włącz', 'on', '!']]],
        ['Wysokość', lg.lift + ' px od dołu zegarów', [['W dół', 'lift', '-'], ['W górę', 'lift', '+']]],
        ['Lewo / prawo', side(lg.shift), [['W lewo', 'shift', '-'], ['W prawo', 'shift', '+']]],
        ['Rozmiar', lg.size + ' px wysokości', [['Mniejsze', 'size', '-'], ['Większe', 'size', '+']]],
        ['Cień', (SHADOW_NAMES.filter((x) => x[0] === lg.shadow)[0] || SHADOW_NAMES[1])[1], SHADOW_NAMES.map((x) => [x[1], 'shadow', x[0], x[0] === lg.shadow])],
        ['Jasność', lg.bright + ' %', [['Ciemniej', 'bright', '-'], ['Jaśniej', 'bright', '+']]],
    ];
    const rh = 56, ry = y0 + 78;
    rows.forEach((r, i) => {
        const y = ry + i * rh;
        hairline(cv, x0, y, xr - x0);
        text(cv, r[0], x0, y + 36, 20, C.text, 'left', 'bold');
        text(cv, r[1], x0 + 220, y + 36, 18, C.sub, 'left', 'label');
        let x = xr;
        r[2].slice().reverse().forEach((b) => {
            const off = i > 0 && !lg.on;
            x -= pageButton(cv, x, y + 8, b[0], 'logo:' + b[1] + ':' + b[2], off ? null : run(b[1], b[2]), b[3]) + 10;
        });
    });
    const note = lg.on && lg.hudWanted ? 'Wskaźnik eco jest teraz na dole zegarów: HUD i zegary to u BMW jedna scena, więc z logo HUD jest wyłączony'
        : 'Wskaźnik eco (żeglowanie, odzysk, km na prądzie) pokazuje się na dole zegarów';
    text(cv, fit(cv, note, xr - x0, 16, 'label'), x0, y0 + H - 18, 16, lg.on && lg.hudWanted ? C.warn : C.faint, 'left', 'label');
}

const PAGES = [home, trip, tiers, challenges, achievements, ranking, logoPage];
function draw(i, cv, t, m) {
    cv.fillRect(0, 0, W, 520, C.bg);
    (PAGES[clamp(i | 0, 0, PAGES.length - 1)])(cv, t, m);
    G.frame(cv, Object.assign({}, t, { bg: C.bg, sel: M_LIGHT, selText: C.text, dim: C.sub }), TABS, i, [m.parked === false && { text: 'W TRASIE', color: C.warn }]);
    if (m.toast) toast(cv, W / 2, 520 - 96, m.toast);
}

module.exports = { TABS, draw, PAGES, COLORS: C, PALETTES, setPalette, toast, kombiToast, mAt, M_RAMP, METAL, look, segs, card, text };
