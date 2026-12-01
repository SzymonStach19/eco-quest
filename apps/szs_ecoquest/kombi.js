'use strict';
/**
 * kombi.js - the indicator on the instrument cluster or the head-up display: what goes on now and for how long (coasting, recuperation, a
 * stretch on electricity), never the game's points. Node 8, never throws out.
 *
 *   const ind = createIndicator(cfg)
 *   ind.step(now, tMs) -> the indicator to show ({ kind, label, value, unit, f: 0..1 the M segments }) or null
 *                         now: trip.now() (null when there is no trip or no fresh data)
 *   ind.evKm(km, tMs)  -> a whole electric km reached: shown for cfg.kombi.evShowMs
 *   keyOf(e)           -> a short text that changes only when the drawing would (redraw only then)
 *
 *   const out = createKombiOut({ ClusterRender, Canvas, draw, socketPath, cfg, log, guard })
 *   out.show(e, places) / out.hide() / out.close()   places = placesOf(setting "kombiWhere": hud | panel | both | off):
 *                                            an image layer on cluster-render's `panel` (the cluster, cfg.kombi) and/or
 *                                            `hud` (the head-up display, cfg.hud) target, both on one connection;
 *                                            draw(cv, cx, y, e, k) is pages.kombiToast (its dark shadow is see-through
 *                                            on the HUD, which shows no black)
 *
 * The rules (cfg.kombi): coasting shows once it lasted coastMinSec, counting the seconds; recuperation shows while the
 * needle is at regenMinPct or more, its % and the segments following the needle; each lasts holdMs more once it ends (with its final value). Coasting
 * wins over a whole electric km, recuperation over both.
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);

function createIndicator(cfg) {
    const K = cfg.kombi;
    let held = null, heldUntil = 0, ev = null;
    return {
        evKm(km, t) { ev = { e: { kind: 'ev', label: 'Na prądzie', value: String(Math.round(km)), unit: 'km', f: 1 }, until: t + K.evShowMs }; },
        step(now, t) {
            let e = null;
            if (now && isNum(now.recup) && now.recup >= K.regenMinPct) {
                const p = Math.min(100, Math.round(now.recup));
                e = { kind: 'regen', label: 'Odzysk energii', value: String(p), unit: '%', f: p / 100 };
            }
            else if (now && isNum(now.coastSec) && now.coastSec >= K.coastMinSec) {
                const sec = Math.round(now.coastSec);
                e = { kind: 'coast', label: 'Żeglowanie', value: String(sec), unit: 's', sec, f: Math.min(1, sec / K.coastFullSec) };
            }
            if (e) { held = e; heldUntil = t + K.holdMs; return e; }
            if (held && t < heldUntil) return held.kind === 'regen' ? Object.assign({}, held, { value: '0', f: 0 }) : held;
            held = null;
            if (ev && t < ev.until) return ev.e;
            ev = null;
            return null;
        },
    };
}

function keyOf(e) {
    if (!e) return '';
    return e.kind + '|' + e.value + (e.unit || '') + '|' + Math.round((e.f || 0) * 6);
}

/** Where the indicator shows, from the setting "kombiWhere": { panel, hud }. */
function placesOf(where) {
    const w = where === undefined || where === null ? 'hud' : String(where);
    return { panel: w === 'panel' || w === 'both', hud: w === 'hud' || w === 'both' };
}

function createKombiOut(o) {
    const K = o.cfg.kombi, HUD = o.cfg.hud;
    // one image layer per target, on one connection: panel (the cluster, over the gauges) and hud (the head-up display)
    const L = {
        panel: { g: K, ref: 0, cv: null, shown: false, key: null, dy: 0 },
        hud: { g: HUD, ref: 0, cv: null, shown: false, key: null, dy: 0 },
    };
    let cr = null;
    const warn = (m) => { try { o.log.warn(m); } catch (e) { /* no log */ } };
    function conn() {
        if (cr) return true;
        try {
            cr = new o.ClusterRender(K.appName, o.socketPath);
            cr.on('refused', o.guard('kombi refused', (op, r, reason) => warn('kombi: cluster-render refused ' + op + ': ' + reason)));
            cr.on('layer', o.guard('kombi layer', (r, state, reason) => { if (state === 'error' || state === 'stalled') warn('kombi: layer ' + state + ' ' + (reason || '')); }));
            cr.connect();
            return true;
        } catch (e) { warn('kombi: ' + e); cr = null; return false; }
    }
    function layer(t) {
        const l = L[t];
        if (l.ref) return l;
        if (!conn()) return null;
        try {
            const g = l.g;
            l.ref = cr.image({ target: t, klass: g.klass, z: g.z, x: g.x, y: g.y + l.dy, w: g.w, h: g.h, visible: false, exclusive: false, contend: false });
            if (!l.ref) { warn('kombi: ' + t + ' layer refused'); return null; }
            l.cv = new o.Canvas(g.w, g.h);
            return l;
        } catch (e) { warn('kombi: ' + t + ': ' + e); return null; }
    }
    function put(t, e) {
        const l = layer(t);
        if (!l) return false;
        const key = keyOf(e);
        if (key !== l.key) {
            l.cv.d.fill(0);
            o.draw(l.cv, l.g.w / 2, l.g.baseline, e, l.g.scale);
            cr.pixels(l.ref, null, Buffer.from(l.cv.d.buffer, l.cv.d.byteOffset, l.cv.d.length));
            l.key = key;
        }
        if (!l.shown) { cr.set(l.ref, { visible: true }); l.shown = true; }
        return true;
    }
    function off(t) {
        const l = L[t];
        if (cr && l.ref && l.shown) cr.set(l.ref, { visible: false });
        l.shown = false;
    }
    return {
        /** px moves the cluster's indicator up (-) or down (+) */
        setOffset(px) {
            L.panel.dy = isNum(px) ? px : 0;
            if (cr && L.panel.ref) cr.set(L.panel.ref, { y: K.y + L.panel.dy });
        },
        /** px moves the HUD's indicator up (-) or down (+) */
        setHudOffset(px) {
            L.hud.dy = isNum(px) ? px : 0;
            if (cr && L.hud.ref) cr.set(L.hud.ref, { y: HUD.y + L.hud.dy });
        },
        /** e on the places (placesOf); null hides it everywhere */
        show(e, places) {
            const p = places || { panel: true, hud: false };
            let ok = true;
            Object.keys(L).forEach((t) => { if (e && p[t]) ok = put(t, e) && ok; else off(t); });
            return ok;
        },
        hide() { Object.keys(L).forEach(off); return true; },
        shown: (t) => (t ? L[t].shown : L.panel.shown || L.hud.shown),
        close() {
            try { if (cr) cr.close(); } catch (e) { /* closing */ }
            cr = null;
            Object.keys(L).forEach((t) => Object.assign(L[t], { ref: 0, cv: null, shown: false, key: null }));
        },
    };
}

module.exports = { createIndicator, createKombiOut, keyOf, placesOf };
