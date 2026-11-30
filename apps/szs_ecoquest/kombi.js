'use strict';
/**
 * kombi.js - the indicator on the instrument cluster: what goes on now and for how long (coasting, recuperation, a
 * stretch on electricity), never the game's points. Node 8, never throws out.
 *
 *   const ind = createIndicator(cfg)
 *   ind.step(now, tMs) -> the indicator to show ({ kind, label, value, unit, f: 0..1 the M segments }) or null
 *                         now: trip.now() (null when there is no trip or no fresh data)
 *   ind.evKm(km, tMs)  -> a whole electric km reached: shown for cfg.kombi.evShowMs
 *   keyOf(e)           -> a short text that changes only when the drawing would (redraw only then)
 *
 *   const out = createKombiOut({ ClusterRender, Canvas, draw, socketPath, cfg, log, guard })
 *   out.show(e) / out.hide() / out.close()   one image layer on cluster-render's `panel` target; draw(cv, cx, y, e, k)
 *                                            is pages.kombiToast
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

function createKombiOut(o) {
    const K = o.cfg.kombi, w = K.w, h = K.h;
    let cr = null, ref = 0, cv = null, shown = false, lastKey = null, dy = 0;
    const warn = (m) => { try { o.log.warn(m); } catch (e) { /* no log */ } };
    function ensure() {
        if (cr) return true;
        try {
            cr = new o.ClusterRender(K.appName, o.socketPath);
            cr.on('refused', o.guard('kombi refused', (op, r, reason) => warn('kombi: cluster-render refused ' + op + ': ' + reason)));
            cr.on('layer', o.guard('kombi layer', (r, state, reason) => { if (state === 'error' || state === 'stalled') warn('kombi: layer ' + state + ' ' + (reason || '')); }));
            ref = cr.image({ target: 'panel', klass: K.klass, z: K.z, x: K.x, y: K.y + dy, w, h, visible: false, exclusive: false, contend: false });
            if (!ref) { warn('kombi: layer refused'); return false; }
            cr.connect();
            cv = new o.Canvas(w, h);
            return true;
        } catch (e) { warn('kombi: ' + e); cr = null; return false; }
    }
    return {
        setOffset(px) {
            dy = isNum(px) ? px : 0;
            if (cr && ref) cr.set(ref, { y: K.y + dy });
        },
        show(e) {
            if (!e) return this.hide();
            if (!ensure()) return false;
            const key = keyOf(e);
            if (key !== lastKey) {
                cv.d.fill(0);
                o.draw(cv, w / 2, K.baseline, e, K.scale);
                cr.pixels(ref, null, Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length));
                lastKey = key;
            }
            if (!shown) { cr.set(ref, { visible: true }); shown = true; }
            return true;
        },
        hide() {
            if (cr && ref && shown) cr.set(ref, { visible: false });
            shown = false;
            return true;
        },
        shown: () => shown,
        close() { try { if (cr) cr.close(); } catch (e) { /* closing */ } cr = null; ref = 0; shown = false; lastKey = null; },
    };
}

module.exports = { createIndicator, createKombiOut, keyOf };
