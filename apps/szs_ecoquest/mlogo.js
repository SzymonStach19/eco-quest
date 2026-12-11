'use strict';
/**
 * mlogo.js - the M logo on the cluster (BMW's M badge, which a plug-in hybrid cannot code on its cluster), drawn by Eco
 * Quest itself: one image layer at the top of the cluster, the indicator below it or on the HUD (kombi.js). Its look comes from M Logo Overlay (the same logo and
 * shadow masks: mlogo_px.js). Node 8, never throws out.
 *
 *   lookOf(get, cfg) -> { on, lift, shift, size, shadow, bright }: the look from Eco Quest's settings (Ustawienia:
 *               the "Logo M" rows), every value checked
 *   boxOf(look, cfg) -> { x, y, w, h } of the logo's layer on the panel (its shadow's room included), kept on the panel
 *   render(look) -> { w, h, px }: the layer's RGBA pixels (straight alpha), the logo scaled to look.size px high with
 *               its shadow (Light: a soft drop shadow down and right; Strong: a dark halo all round, as BMW's eDrive
 *               badge) and the brightness
 */
const zlib = require('zlib');
const LOGO = require('./mlogo_px');

const HALO = { w: LOGO.w + 2 * LOGO.haloPad, h: LOGO.h + 2 * LOGO.haloPad };
// [dx, dy] as shares of the logo's drawn height, the mask, the opacity (M Logo Overlay's logic.js SHADOW)
const SHADOW = { off: null, light: [0.045, 0.065, 'light', 0.55], strong: [0.0, 0.02, 'strong', 0.92] };
const SHADOWS = ['off', 'light', 'strong'];
const isNum = (x) => typeof x === 'number' && isFinite(x);

let px0 = null;
const masks = {};
function logoPx() {
    if (!px0) px0 = zlib.inflateSync(Buffer.from(LOGO.deflated, 'base64'));
    return px0;
}
function maskPx(kind) {
    if (!masks[kind]) masks[kind] = zlib.inflateSync(Buffer.from(LOGO[kind], 'base64'));
    return masks[kind];
}

/**
 * The look from the settings (app.json: logoOn, logoLift, logoShift, logoSize, logoShadow, logoBright; get(key) ->
 * the value), every value checked: a missing or bad one is cfg.logo's default, a number kept within cfg.logo's range.
 */
function lookOf(get, cfg) {
    const L = cfg.logo, v = (k) => { try { return get(k); } catch (e) { return undefined; } };
    const num = (k, r) => { const x = v(k); return isNum(x) ? Math.max(r.min, Math.min(r.max, Math.round(x))) : r.def; };
    const on = v('logoOn'), sh = v('logoShadow');
    return {
        on: typeof on === 'boolean' ? on : L.on,
        lift: num('logoLift', L.lift), shift: num('logoShift', L.shift), size: num('logoSize', L.size),
        bright: num('logoBright', L.bright), shadow: SHADOWS.indexOf(sh) >= 0 ? sh : L.shadow,
    };
}

/** The scale from the logo asset to the cluster: look.size px high (the drawn logo, its transparent border not counted). */
const scaleOf = (look) => Math.max(8, look.size) / (LOGO.h - 2 * LOGO.pad);

/** The layer's rect on the 1920 x 720 panel: the logo's centre shift px right of the middle and lift px up from the bottom. */
function boxOf(look, cfg) {
    const k = scaleOf(look), w = Math.ceil(HALO.w * k), h = Math.ceil(HALO.h * k), P = cfg.logo.panel;
    const cx = P.w / 2 + look.shift, cy = P.h - look.lift;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    return { x: Math.round(clamp(cx - w / 2, 0, P.w - w)), y: Math.round(clamp(cy - h / 2, 0, P.h - h)), w, h };
}

/** Bilinear sample of an image (ch channels, w x h) at (u, v) in its pixels; outside: 0. */
function sample(src, w, h, ch, u, v, c) {
    const x = u - 0.5, y = v - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const at = (xx, yy) => (xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[(yy * w + xx) * ch + c]);
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

function render(look) {
    const k = scaleOf(look), W = Math.ceil(HALO.w * k), H = Math.ceil(HALO.h * k), out = Buffer.alloc(W * H * 4);
    const lp = logoPx(), sh = SHADOW[look.shadow] || null, mk = sh ? maskPx(sh[2]) : null;
    const drawnH = Math.max(8, look.size), dx = sh ? drawnH * sh[0] : 0, dy = sh ? drawnH * sh[1] : 0, op = sh ? sh[3] : 0;
    const br = Math.max(0.05, Math.min(1, (look.bright || 100) / 100)), pad = LOGO.haloPad;
    // each output pixel averages n x n samples (a box filter: the logo is only ever scaled down, often a lot)
    const n = Math.max(1, Math.min(4, Math.ceil(1 / k)));
    for (let Y = 0; Y < H; Y++) {
        for (let X = 0; X < W; X++) {
            let a = 0, r = 0, g = 0, b = 0, s = 0;
            for (let j = 0; j < n; j++) {
                for (let i = 0; i < n; i++) {
                    const ox = X + (i + 0.5) / n, oy = Y + (j + 0.5) / n;
                    // the logo, straight alpha: its colour weighted by its alpha
                    const u = ox / k - pad, v = oy / k - pad;
                    const la = sample(lp, LOGO.w, LOGO.h, 4, u, v, 3) / 255;
                    if (la > 0) { a += la; r += sample(lp, LOGO.w, LOGO.h, 4, u, v, 0) / 255 * la; g += sample(lp, LOGO.w, LOGO.h, 4, u, v, 1) / 255 * la; b += sample(lp, LOGO.w, LOGO.h, 4, u, v, 2) / 255 * la; }
                    if (mk) s += sample(mk, HALO.w, HALO.h, 1, (ox - dx) / k, (oy - dy) / k, 0) / 255 * op;
                }
            }
            const nn = n * n, la = a / nn, sa = Math.min(1, s / nn), A = la + sa * (1 - la), o = (Y * W + X) * 4;
            if (A <= 0) continue;
            // the logo over its black shadow: the colour is the logo's share of the alpha
            out[o] = Math.round(Math.min(1, r / nn / A) * br * 255);
            out[o + 1] = Math.round(Math.min(1, g / nn / A) * br * 255);
            out[o + 2] = Math.round(Math.min(1, b / nn / A) * br * 255);
            out[o + 3] = Math.round(A * 255);
        }
    }
    return { w: W, h: H, px: out };
}

module.exports = { lookOf, boxOf, render, SHADOWS, LOGO, HALO };
