'use strict';
/**
 * badge.js - the tile badges of Eco Quest, drawn on any kit surface (Recorder or Canvas). Pure drawing, Node 8.
 *
 *   rankBadge(cv, cx, cy, R, b, look)   a rank's badge: a hexagon of tiles, the higher the rank (b.tier 0..5) the more
 *                                       of them and the richer: the XP ring grows from 6 to 30 tiles, Silver adds an
 *                                       outer frame ring, Gold points on the corners, Platinum points between them too,
 *                                       Legend a second frame. The XP ring lights with the XP made inside the rank, the
 *                                       inner ring (one tile a gate condition) with each condition met, the frames and
 *                                       points when the badge is won. b = { tier, xp: 0..1, gate: [bool], metal, mark,
 *                                       done, small }
 *   SIZE[tier]                          a rank badge's size factor: higher ranks are bigger
 *   reach(tier)                         how far the badge reaches past R (its points and frames), to keep it inside a card
 *   miniBadge(cv, cx, cy, R, f, col, look, done)   an achievement's badge: one ring of 10 tiles filling with f (0..1)
 *   tilesOf(view, tier)                 the tile counts of a rank for a progress view: { lit, total, xp, gate }
 *
 * Tiles light in BMW M's colours along their ring (light blue to M red), as the progress bars do; a finished badge
 * glows with its rank's metal. look = { track, card, text, mAt(f) -> colour }.
 */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// a pointy-top hexagon: corner k at -90 + 60k degrees
const corner = (cx, cy, r, k) => { const a = (-90 + 60 * k) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
/** The point at perimeter fraction u (0..1, from the top corner clockwise) of the hexagon of radius r. */
function onHex(cx, cy, r, u) {
    const x = ((u % 1) + 1) % 1 * 6, k = Math.floor(x), t = x - k, a = corner(cx, cy, r, k), b = corner(cx, cy, r, k + 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
/** One tile of a ring: perimeter u0..u1 between radii r0 < r1, cut at the hexagon's corners into convex quads. */
function tile(cv, cx, cy, r0, r1, u0, u1, col) {
    const cuts = [u0];
    for (let k = Math.ceil(u0 * 6 + 1e-9); k / 6 < u1 - 1e-9; k++) cuts.push(k / 6);
    cuts.push(u1);
    for (let i = 1; i < cuts.length; i++) {
        const a = cuts[i - 1], b = cuts[i];
        cv.quad([onHex(cx, cy, r1, a), onHex(cx, cy, r1, b), onHex(cx, cy, r0, b), onHex(cx, cy, r0, a)], col);
    }
}
/** A ring of n tiles (lit: how many, from the top clockwise), the gap between tiles g (perimeter fraction). */
function ring(cv, cx, cy, r0, r1, n, lit, look, g, colorOf) {
    for (let i = 0; i < n; i++) {
        const u0 = i / n + g / 2, u1 = (i + 1) / n - g / 2;
        tile(cv, cx, cy, r0, r1, u0, u1, i < lit ? colorOf(i, n) : look.track);
    }
}
function hexFill(cv, cx, cy, r, col) {
    const p = [0, 1, 2, 3, 4, 5].map((k) => corner(cx, cy, r, k));
    cv.quad([p[0], p[1], p[2], p[3]], col); cv.quad([p[3], p[4], p[5], p[0]], col);
}
function hexLine(cv, cx, cy, r, w, col) {
    for (let k = 0; k < 6; k++) { const a = corner(cx, cy, r, k), b = corner(cx, cy, r, k + 1); cv.line(a[0], a[1], b[0], b[1], w, col); }
}

/** Per rank (rules.TIERS order): XP ring tiles, frame rings, corner points (0, 6 or 12) and the size factor. */
const TIER_LOOK = [
    { xp: 6, frames: 0, points: 0 }, { xp: 12, frames: 0, points: 0 }, { xp: 18, frames: 1, points: 0 },
    { xp: 18, frames: 1, points: 6 }, { xp: 24, frames: 1, points: 12 }, { xp: 30, frames: 2, points: 12 },
];
const SIZE = [0.78, 0.86, 0.94, 1.02, 1.1, 1.2];
/** How far a rank's badge reaches past its hexagon's radius R: its points (1.32 R) or frames (1.1 / 1.2 R). */
const reach = (tier) => { const L = TIER_LOOK[Math.max(0, Math.min(TIER_LOOK.length - 1, tier | 0))]; return L.points ? 1.32 : L.frames ? 1 + 0.1 * (L.frames + 0) : 1; };
/** A point of the star outside the hexagon: a triangle from radius r0 out to r1 at angle a (degrees). */
function point(cv, cx, cy, r0, r1, a, wDeg, col) {
    const p = (r, d) => { const t = (d - 90) * Math.PI / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; };
    const tip = p(r1, a);
    cv.quad([p(r0, a - wDeg), p(r0, a + wDeg), tip, tip], col);
}
function rankBadge(cv, cx, cy, R, b, look) {
    const L = TIER_LOOK[Math.max(0, Math.min(TIER_LOOK.length - 1, b.tier | 0))] || TIER_LOOK[1];
    const nx = b.xpTiles || L.xp, gate = b.gate && b.gate.length ? b.gate : [true, true, true], done = !!b.done;
    const fr = done ? b.metal : look.track;
    // the richer ranks: points on the corners (and between them), frame rings around the hexagon
    if (L.points) for (let k = 0; k < L.points; k++) point(cv, cx, cy, R * (k % 2 && L.points === 12 ? 1.0 : 1.02), R * (k % 2 && L.points === 12 ? 1.2 : 1.32), k * 360 / L.points, L.points === 12 && k % 2 ? 6 : 8, done ? b.metal : look.track);
    for (let f = 0; f < L.frames; f++) ring(cv, cx, cy, R * (1.04 + f * 0.1), R * (1.1 + f * 0.1), 6 * (2 + f * 2), done ? 99 : 0, look, 0.01, () => fr);
    const litXp = done ? nx : Math.floor(clamp(b.xp, 0, 1) * nx + 1e-6), litGate = done ? gate.length : gate.filter(Boolean).length;
    const mColor = (i, n) => look.mAt(n > 1 ? i / (n - 1) : 0);
    if (done) hexFill(cv, cx, cy, R * 1.06, b.metal + '22');                 // a finished badge: a soft metal glow
    ring(cv, cx, cy, R * 0.66, R, nx, litXp, look, b.small ? 0.012 : 0.008, mColor);
    // the inner ring: the gate's conditions, lit in order of the ones met
    ring(cv, cx, cy, R * 0.42, R * 0.6, gate.length, litGate, look, b.small ? 0.02 : 0.014, mColor);
    hexFill(cv, cx, cy, R * 0.36, done ? b.metal : look.card);
    hexLine(cv, cx, cy, R * 0.36, b.small ? 1.5 : 2.5, done ? b.metal : look.track);
    if (b.mark) cv.text(b.mark, cx, cy + R * 0.13, R * 0.36, done ? look.card : look.text, { align: 'center', font: 'bold' });
    if (done) hexLine(cv, cx, cy, R * 1.03, b.small ? 2 : 3, b.metal);
}

function miniBadge(cv, cx, cy, R, f, col, look, done) {
    const n = 10, lit = done ? n : Math.floor(clamp(f, 0, 1) * n + 1e-6);
    ring(cv, cx, cy, R * 0.62, R, n, lit, look, 0.02, (i) => (done ? col : look.mAt(i / (n - 1))));
    hexFill(cv, cx, cy, R * 0.54, done ? col + '33' : look.card);
    if (done) {     // a check mark in the middle
        cv.line(cx - R * 0.24, cy + R * 0.02, cx - R * 0.06, cy + R * 0.2, Math.max(2, R * 0.09), col);
        cv.line(cx - R * 0.06, cy + R * 0.2, cx + R * 0.26, cy - R * 0.18, Math.max(2, R * 0.09), col);
    }
}

/** A rank's tiles for a progress view (progress.view) and its tier (rules.TIERS[i]). */
function tilesOf(v, tier) {
    const span = tier.to === Infinity ? 5 : tier.to - tier.from + 1;
    const inTier = tier.to === Infinity ? ((v.level - tier.from) % 5) + v.into / v.need : v.level - tier.from + (v.atTop ? 1 : v.into / v.need);
    const xp = clamp(inTier / span, 0, 1), gate = (v.gate || []).map((c) => c.done), n = (TIER_LOOK[v.tierIndex] || TIER_LOOK[1]).xp;
    const xpLit = Math.floor(xp * n + 1e-6), total = n + (gate.length || 3);
    return { xp, gate, lit: xpLit + gate.filter(Boolean).length, total };
}

module.exports = { rankBadge, miniBadge, tilesOf, onHex, SIZE, TIER_LOOK, reach };
