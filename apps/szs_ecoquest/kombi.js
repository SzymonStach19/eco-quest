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
 *   out.logo(look) / out.logo(null)          the M logo (mlogo.js) on the panel, its own image layer at the top of the
 *                                            cluster: a new size, shadow or brightness makes the layer again, a new
 *                                            place only moves it; null or look.on false hides it
 *
 *   out.setPlace('auto' | 'map')             where "the cluster" is. There are two places: the panel, over the whole cluster,
 *                                            always there, but the cluster then takes BMW's own widget off (seen on the
 *                                            car: 0.2 s after the logo came); and the map, the middle of the cluster, where
 *                                            the widget stays, only while another app (Waze) draws its map there, as a
 *                                            layer of ours alone would hold BMW's own map away. auto: on the map while that
 *                                            is so, else on the panel. map: on the map or nowhere.
 *                                            Never called: the panel
 *   out.poll()                               asks the service who draws on the map (main.js, every cfg.map.pollMs)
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

/** Whether another app's layer is on the middle of the cluster now, from the service's status text. */
function mapTaken(text, self) {
    return String(text || '').split('\n').some((l) => {
        const m = /^layer \d+ \S+ of (.+) on map, .*?z -?\d+[^:]*: (\w+)/.exec(l);
        return !!m && m[1] !== self && (m[2] === 'shown' || m[2] === 'suspended');
    });
}
/** A box of the panel as one of the map target's, kept inside it. */
function onMap(box, M) {
    return { x: Math.max(0, Math.min(M.w - box.w, box.x - M.x)), y: Math.max(0, Math.min(M.h - box.h, box.y - M.y)) };
}

const LG = require('./mlogo');

function createKombiOut(o) {
    const K = o.cfg.kombi, HUD = o.cfg.hud, M = o.cfg.map;
    let mode = 'panel', place = 'panel', taken = false, takenAt = 0, freeSince = null;     // place: where our layers are made now
    // one image layer per target, on one connection: panel (the cluster, over the gauges) and hud (the head-up display)
    const L = {
        panel: { g: K, ref: 0, cv: null, shown: false, key: null, dy: 0 },
        hud: { g: HUD, ref: 0, cv: null, shown: false, key: null, dy: 0 },
    };
    let cr = null;
    const logo = { ref: 0, shown: false, key: null, box: null };
    const warn = (m) => { try { o.log.warn(m); } catch (e) { /* no log */ } };
    function conn() {
        if (cr) return true;
        try {
            cr = new o.ClusterRender(K.appName, o.socketPath);
            cr.on('refused', o.guard('kombi refused', (op, r, reason) => warn('kombi: cluster-render refused ' + op + ': ' + reason)));
            cr.on('layer', o.guard('kombi layer', (r, state, reason) => { if (state === 'error' || state === 'stalled') warn('kombi: layer ' + state + ' ' + (reason || '')); }));
            cr.on('status', o.guard('kombi status', (text) => { takenAt = Date.now(); setTaken(mapTaken(text, K.appName)); }));
            cr.connect();
            return true;
        } catch (e) { warn('kombi: ' + e); cr = null; return false; }
    }
    /** Is the cluster free for a layer of ours: always on the panel, on the map only over another app's. */
    const open = () => place !== 'map' || (taken && Date.now() - takenAt <= M.staleMs);
    function setTaken(v) {
        if (v === taken) return;
        taken = v;
        freeSince = v ? null : Date.now();
        if (v) move('map');
        if (place !== 'map') return;
        try { o.log.info('cluster: ' + (v ? 'another app draws on the map, ours goes over it' : 'nobody else on the map, ours goes')); } catch (e) { /* no log */ }
        if (!v) { off('panel'); hideLogo(); }
    }
    /** The layers are made again on the other target when they are next wanted. */
    function move(p) {
        if (place === p) return;
        place = p;
        if (cr && L.panel.ref) cr.drop(L.panel.ref);
        if (cr && logo.ref) cr.drop(logo.ref);
        Object.assign(L.panel, { ref: 0, cv: null, shown: false, key: null });
        Object.assign(logo, { ref: 0, shown: false, key: null, box: null });
    }
    function hideLogo() {
        if (cr && logo.ref && logo.shown) cr.set(logo.ref, { visible: false });
        logo.shown = false;
    }
    /** Where the cluster's indicator goes: on the panel as set, or the same place on the map. */
    function kombiAt() {
        const b = { x: K.x, y: K.y + L.panel.dy, w: K.w, h: K.h };
        return place === 'map' ? onMap(b, M) : b;
    }
    function layer(t) {
        const l = L[t];
        if (l.ref) return l;
        if (!conn()) return null;
        try {
            const g = l.g, map = t === 'panel' && place === 'map', at = t === 'panel' ? kombiAt() : { x: g.x, y: g.y + l.dy };
            l.ref = cr.image({ target: map ? 'map' : t, klass: g.klass, z: map ? M.kombiZ : g.z, x: at.x, y: at.y, w: g.w, h: g.h, visible: false, exclusive: false, contend: false });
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
            // kept on the panel: an old saved "lower 40/80" (from when it sat higher) must not push it off the bottom
            L.panel.dy = isNum(px) ? Math.max(-K.y, Math.min(px, (K.panelH || 720) - K.y - K.h)) : 0;
            if (cr && L.panel.ref) cr.set(L.panel.ref, { y: kombiAt().y });
        },
        /** px moves the HUD's indicator up (-) or down (+) */
        setHudOffset(px) {
            L.hud.dy = isNum(px) ? px : 0;
            if (cr && L.hud.ref) cr.set(L.hud.ref, { y: HUD.y + L.hud.dy });
        },
        setPlace(p) {
            // nothing yet until the service said who is on the map, so the logo does not come on the panel and leave again
            if (p === 'map' || mode === 'panel') move('map');
            mode = p === 'map' ? 'map' : 'auto';
        },
        poll() {
            const now = Date.now();
            if (taken && now - takenAt > M.staleMs) setTaken(false);           // the service went quiet: not known any more
            if (freeSince === null || now < freeSince) freeSince = taken ? null : now;
            if (mode === 'auto' && !taken && now - freeSince >= M.backMs) move('panel');
            if (conn()) cr.status();
        },
        /** e on the places (placesOf); null hides it everywhere */
        show(e, places) {
            const p = places || { panel: true, hud: false };
            let ok = true;
            Object.keys(L).forEach((t) => { if (e && p[t] && (t !== 'panel' || open())) ok = put(t, e) && ok; else off(t); });
            return ok;
        },
        hide() { Object.keys(L).forEach(off); return true; },
        logo(look) {
            if (!look || !look.on || !open()) { hideLogo(); return true; }
            if (!conn()) return false;
            const key = look.size + '|' + look.shadow + '|' + look.bright, map = place === 'map', LC = o.cfg.logo;
            const box = map ? onMap(LG.boxOf(look, o.cfg), M) : LG.boxOf(look, o.cfg);
            try {
                if (logo.ref && key !== logo.key) { cr.drop(logo.ref); logo.ref = 0; logo.shown = false; }
                if (!logo.ref) {
                    const img = LG.render(look);
                    logo.ref = cr.image({ target: map ? 'map' : 'panel', klass: LC.klass, z: map ? M.logoZ : LC.z, x: box.x, y: box.y, w: img.w, h: img.h, visible: false, exclusive: false, contend: false });
                    if (!logo.ref) { warn('kombi: the logo layer refused'); return false; }
                    cr.pixels(logo.ref, null, img.px);
                    logo.key = key; logo.box = box;
                } else if (box.x !== logo.box.x || box.y !== logo.box.y) {
                    cr.set(logo.ref, { x: box.x, y: box.y });
                    logo.box = box;
                }
                if (!logo.shown) { cr.set(logo.ref, { visible: true }); logo.shown = true; }
                return true;
            } catch (e) { warn('kombi: logo: ' + e); return false; }
        },
        logoShown: () => logo.shown,
        shown: (t) => (t ? L[t].shown : L.panel.shown || L.hud.shown),
        close() {
            try { if (cr) cr.close(); } catch (e) { /* closing */ }
            cr = null; taken = false;
            Object.keys(L).forEach((t) => Object.assign(L[t], { ref: 0, cv: null, shown: false, key: null }));
            Object.assign(logo, { ref: 0, shown: false, key: null, box: null });
        },
    };
}

module.exports = { createIndicator, createKombiOut, keyOf, placesOf, mapTaken, onMap };
