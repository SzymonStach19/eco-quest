'use strict';
/**
 * Eco Quest - a game of economical driving for plug-in hybrids. The trip is scored in the background from the car's
 * signals (session.js, trip.js); a finished trip goes into the active driver's progress (progress.js) and is saved
 * (store.js). The centre screen shows the pages (pages.js); its buttons work only standing still. The cluster shows
 * a small indicator of what goes on now (kombi.js: coasting, recuperation, a whole electric km), never the points.
 * Every callback goes through guard(): nothing may throw out (three app crashes in ~33 s wipe every app).
 * Tunables: config.js. Node 8 only.
 */
const fs = require('fs');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const { Canvas } = require('./kit/canvas');
const P = require('./pages');
const H = require('./hybrid');
const Pg = require('./progress');
const { createStore } = require('./store');
const { createSession } = require('./session');
const { createKombiOut } = require('./kombi');
const { ClusterRender } = require('./cluster_render_client');

const EFF2 = 'de.bmw.infotainment.drivingexcitement.Efficiencytainment2', ENV = 'de.bmw.infrastructure.EnvironmentalInformation';
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const ITEMS = ['shield', 'reroll', 'double', 'boost'];
const PAGE = { start: 0, trip: 1, backpack: 4, ach: 5, ranking: 6 };
const isNum = (x) => typeof x === 'number' && isFinite(x);

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        const guard = (name, fn) => function () {
            try { return fn.apply(this, arguments); } catch (e) { log.error('error in ' + name + ': ' + (e && e.stack || e)); return undefined; }
        };
        try {
            const cfg = require('./config');
            const get = (k) => settings.get(k);
            const prices = () => {
                const p = {};
                ['fuelPrice', 'elecPrice', 'baseL100', 'evKwh100'].forEach((k) => { const v = get(k); if (isNum(v) && v > 0) p[k] = v; });
                return p;
            };
            const store = createStore(fs, ctx.dataDir, cfg, log);
            /** The drivers in play: the first "Liczba kierowców" of the saved ones (fewer never deletes anyone's data). */
            function drivers() {
                const n = Math.max(1, Math.min(cfg.players.max, Math.round(get('drivers') || 1)));
                while (store.players().length < n && store.add()) { /* a new driver */ }
                const list = store.players().slice(0, n);
                if (!list.some((p) => p.id === store.active())) store.setActive(list[0].id);
                return list;
            }
            drivers();

            /* ---------- the screen's state ---------- */
            const ui0 = { page: 0, item: 0, achPage: 0, sortBy: 'season', toast: null, toastUntil: 0 };
            let drawQueued = false;
            function changed() { if (!drawQueued) { drawQueued = true; setTimeout(draw, 0); } }
            function say(e, ms) { ui0.toast = e; ui0.toastUntil = Date.now() + (ms || 4000); changed(); }

            /* ---------- the drive ---------- */
            const ss = createSession({
                cfg, store, fs, dir: ctx.dataDir, log, prices,
                onEvent: guard('event', (e) => { if (ui.isVisible('MAIN')) say({ text: e.text, points: e.points }, 3000); }),
                onEnd: guard('trip end', (rep, sum) => {
                    const extra = rep.tierUps.length ? 'Nowa ranga: ' + rep.tierUps[rep.tierUps.length - 1] : rep.ach.length ? 'Osiągnięcie: ' + rep.ach[0].name : null;
                    say({ text: 'Trasa ' + sum.score + '/100' + (extra ? '  ·  ' + extra : ''), points: rep.xp }, 8000);
                    ui0.page = PAGE.trip;
                }),
            });
            ss.recover(Date.now());

            const vals = { recup: null, drive: null, needleAt: null, soc: null, ambient: null };
            const scAmbient = (raw) => { const c = cfg.scaling.ambient; return isNum(raw) && raw !== c.invalid ? raw * c.factor + c.offset : null; };
            const extra = {
                [EFF2]: {
                    statusPowerRelativHybrid: guard('needle', (x) => { const n = H.decodeNeedle(x); if (n) { vals.drive = n.drive; vals.recup = n.recup; vals.needleAt = Date.now(); } }),
                    statusChargeOfBatteryHybrid: guard('hv charge', (x) => { const s = H.decodeSoc(x); if (s !== null) vals.soc = s; }),
                },
                [ENV]: { ExteriorTemperature: guard('outside temperature', (x) => { const a = scAmbient(x && x.temperatureExterior); if (a !== null) vals.ambient = a; }) },
            };
            const car = new Car(ctx, ['rpm', 'speed', 'accel', 'gear'], extra);
            let stage, speed = null, sampleAt = 0;
            car.onSample(guard('sample', (d) => {
                if (d.demo) return;                         // the kit's demo drive never scores
                const now = Date.now(), fresh = isNum(vals.needleAt) && now - vals.needleAt <= 3000;
                stage = d.stage; speed = isNum(d.speed) ? d.speed : speed; sampleAt = now;
                const wasTrip = !!ss.trip();
                ss.sample({ speed: d.speed, rpm: d.rpm, gLong: d.gLong, recup: fresh ? vals.recup : null, drive: fresh ? vals.drive : null,
                    ambient: vals.ambient, stage: d.stage }, now);
                if (!!ss.trip() !== wasTrip) changed();
            }));

            /* ---------- the cluster ---------- */
            const kombi = createKombiOut({ ClusterRender, Canvas, draw: P.kombiToast, socketPath: process.env.ECOQUEST_CR_SOCKET || undefined, cfg, log, guard });
            kombi.setOffset(get('kombiDy'));
            let kombiWas = '';
            setInterval(guard('kombi', () => {
                const now = Date.now();
                const e = get('kombiOn') === false ? null : ss.indicator(now);
                if (e) kombi.show(e); else kombi.hide();
                const k = e ? e.kind : '';
                if (k !== kombiWas) { kombiWas = k; if (k) log.info('cluster: ' + k); }
            }), Math.round(1000 / cfg.kombi.hz));

            /* ---------- the centre screen ---------- */
            const standing = () => !ss.moving() && !(isNum(speed) && speed >= cfg.trips.startKmh);
            function model() {
                const now = Date.now(), me = ss.trip() ? ss.driver() : store.active(), st = store.load(me), v = Pg.view(st, cfg, now);
                const list = drivers().map((p) => store.load(p.id));
                const d = new Date(now);
                if (ui0.toast && now >= ui0.toastUntil) ui0.toast = null;
                return {
                    v, me, parked: standing(), item: ui0.item, achPage: ui0.achPage, sortBy: ui0.sortBy, toast: ui0.toast,
                    trip: { live: ss.live(now), last: st.history[0] ? Object.assign({ score: st.history[0].score, points: st.history[0].xp }, st.history[0]) : null, events: ss.events() },
                    rank: Pg.ranking(list, cfg, now, ui0.sortBy), seasonName: MONTHS[d.getMonth()] + ' ' + d.getFullYear(),
                    ach: v.ach.slice().sort((a, b) => (b.got - a.got) || (b.f - a.f)),
                };
            }
            const draw = guard('draw', () => {
                drawQueued = false;
                if (!ui.isVisible('MAIN')) return undefined;
                const t = ctx.theme(), cv = ctx.canvas(1600, 520).clear(t.bg);
                P.draw(ui0.page, cv, t, model());
                return ui.image('MAIN_GFX', cv);
            });
            // while driving the trip's figures move: the pages again every second (only while the screen is open)
            setInterval(guard('redraw', () => { if (ui.isVisible('MAIN') && (ss.trip() || ui0.toast)) changed(); }), 1000);

            /** A button: only standing still (the driver's eyes stay on the road while moving). */
            const button = (name, fn) => ui.onClick(name, guard(name, () => {
                log.info('button ' + name + ' on page ' + ui0.page + (standing() ? '' : ' (moving: waits)'));
                if (!standing()) { say({ text: 'Na postoju' }, 2500); return; }
                fn(); changed();
            }));
            button('BTN_USE', () => {
                if (ui0.page !== PAGE.backpack) { ui0.page = PAGE.backpack; return; }
                const k = ITEMS[ui0.item], st = store.load(store.active());
                if (k === 'shield') { say({ text: 'Tarcza działa sama, gdy opuścisz dzień' }); return; }
                if (Pg.useItem(st, k, Date.now(), { cfg })) { store.save(st); say({ text: 'Użyto: ' + require('./rules').ITEMS[k].name }); }
                else say({ text: (st.backpack[k] || 0) > 0 ? 'Teraz nie można użyć' : 'Brak w plecaku' });
            });
            button('BTN_NEXT', () => {
                if (ui0.page === PAGE.backpack) ui0.item = (ui0.item + 1) % ITEMS.length;
                else if (ui0.page === PAGE.ach) ui0.achPage = (ui0.achPage + 1) % Math.max(1, Math.ceil(require('./rules').ACHIEVEMENTS.length / 12));
                else ui0.page = (ui0.page + 1) % P.TABS.length;
            });
            button('BTN_DRIVER', () => {
                if (ss.trip()) { say({ text: 'Zmienisz kierowcę po trasie' }); return; }
                const list = drivers();
                if (list.length < 2) { say({ text: 'Ustaw liczbę kierowców w ustawieniach' }); return; }
                const i = list.findIndex((p) => p.id === store.active()), next = list[(i + 1) % list.length];
                store.setActive(next.id);
                say({ text: 'Jedzie: ' + next.name });
                log.info('driver: ' + next.id);
            });
            button('BTN_SORT', () => {
                if (ui0.page === PAGE.ranking) ui0.sortBy = ui0.sortBy === 'earned' ? 'season' : 'earned';
                ui0.page = PAGE.ranking;
            });
            ui.onVisible(guard('visible', (name, on) => { if (name === 'MAIN' && on) changed(); }));
            if (ctx.onTab) ctx.onTab(guard('tab', (i) => { log.info('tab ' + i); ui0.page = i | 0; changed(); }));
            if (ui.onFocus) ui.onFocus(guard('focus log', (name, on) => log.info('focus ' + name + ' ' + on)));
            if (ctx.onLayout) ctx.onLayout(guard('layout', changed));
            if (ui.onFocus) ui.onFocus(guard('focus', (name, on) => { if (name === 'MAIN' && on) changed(); }));
            settings.onChange(guard('settings', (key) => {
                if (key === 'drivers') drivers();
                if (key === 'kombiDy') kombi.setOffset(get('kombiDy'));
                changed();
            }));

            /* ---------- the clock ---------- */
            let statsAt = Date.now();
            setInterval(guard('tick', () => {
                const now = Date.now(), had = !!ss.trip(), d = car.data();
                if (!d.demo) { stage = d.stage; ss.stage(d.stage); }
                ss.tick(now);
                if (had && !ss.trip()) changed();
                if (now - statsAt >= cfg.statsLogMs || now < statsAt) {
                    statsAt = now;
                    const live = ss.live(now);
                    log.info('status: ' + (live ? 'trip ' + live.km.toFixed(1) + ' km, ' + live.points + ' pts' : 'no trip') + ', speed ' + (isNum(speed) ? speed.toFixed(0) : '-') +
                        ', last sample ' + (sampleAt ? Math.round((now - sampleAt) / 1000) + ' s ago' : 'never') + ', needle ' + (isNum(vals.needleAt) ? 'drive ' + vals.drive + ' recup ' + vals.recup : 'none') +
                        ', stage ' + (stage || '-') + ', driver ' + store.active());
                }
            }), 1000);
            process.on('exit', () => {
                try { ss.checkpoint(Date.now()); } catch (e) { /* exiting */ }
                try { kombi.close(); } catch (e) { /* exiting */ }
            });
            changed();
            log.info('started: Eco Quest ' + ((ctx.spec && ctx.spec.version) || '?') + ', drivers ' + drivers().length + ', active ' + store.active() + ', cluster indicator ' + (get('kombiOn') === false ? 'off' : 'on'));
        } catch (e) {
            log.error('start: ' + (e && e.stack || e));
        }
    },
});
