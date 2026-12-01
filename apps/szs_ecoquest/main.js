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
const { createKombiOut, placesOf } = require('./kombi');
const { createProfiles, guestOf, nameOf } = require('./profiles');
const { ClusterRender } = require('./cluster_render_client');

const EFF2 = 'de.bmw.infotainment.drivingexcitement.Efficiencytainment2', ENV = 'de.bmw.infrastructure.EnvironmentalInformation';
const FES = 'de.bmw.infotainment.drivingexcitement.FES';
// the head unit's signed-in driver profile (read only), the interface and its instance as the Waze cluster app reads it
const SESSION = 'de.bmw.infotainment.personalization.SessionManager';
// a profile's own record (its instance: the account reference SessionManager names): the driver takes its name
const ACCOUNT = 'de.bmw.infotainment.personalization.UserAccount';
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const PAGE = { start: 0, trip: 1, ach: 4, ranking: 5 };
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
            const ui0 = { page: 0, achPage: 0, sortBy: 'season', toast: null, toastUntil: 0 };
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

            const vals = { recup: null, drive: null, needleAt: null, soc: null, ambient: null, mode: null };
            const scAmbient = (raw) => { const c = cfg.scaling.ambient; return isNum(raw) && raw !== c.invalid ? raw * c.factor + c.offset : null; };
            const extra = {
                [EFF2]: {
                    statusPowerRelativHybrid: guard('needle', (x) => { const n = H.decodeNeedle(x); if (n) { vals.drive = n.drive; vals.recup = n.recup; vals.needleAt = Date.now(); } }),
                    statusChargeOfBatteryHybrid: guard('hv charge', (x) => { const s = H.decodeSoc(x); if (s !== null) vals.soc = s; }),
                },
                [FES]: {
                    statusFESVehicleDynamicSwitchHMI: guard('driving mode', (x) => {
                        const m = H.decodeDriveMode(x);
                        if (m && (!vals.mode || vals.mode.name !== m.name)) log.info('driving mode: ' + m.name + (m.eco ? '' : ' (no coasting)'));
                        else if (!m && x) log.info('driving mode not read: ' + JSON.stringify(x).slice(0, 200));
                        vals.mode = m;
                    }),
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
                    ambient: vals.ambient, stage: d.stage, eco: vals.mode ? vals.mode.eco : undefined }, now);
                if (!!ss.trip() !== wasTrip) changed();
            }));

            /* ---------- the BMW driver profile picks the driver ---------- */
            const pr = createProfiles({ store, drivers, log });
            const syncOn = () => get('profileSync') !== false;
            const told = (r) => { if (r) { say({ text: 'Jedzie: ' + r.name + (r.linked ? '' : ' (dodaj kierowcę w ustawieniach)') }, 5000); changed(); } };
            let profileShape = false;
            const named = {};
            /** The profile's name, read once per profile (the driver linked to it takes it). */
            function readName(profile) {
                if (!profile || named[profile]) return;
                named[profile] = true;
                let type = null, name = null;
                const check = () => { if (guestOf(type, name)) told(pr.guest(profile)); };
                const onName = guard('profile name', (v) => {
                    log.info('profiles: name of ' + profile + ' ' + JSON.stringify(v).slice(0, 120));
                    name = nameOf(v); check();
                    if (syncOn() && pr.named(profile, v)) changed();
                });
                const onType = guard('profile type', (v) => { log.info('profiles: type of ' + profile + ' ' + JSON.stringify(v).slice(0, 80)); type = v; check(); });
                ctx.signals.watch(ACCOUNT, profile, { name: onName, firstName: onName, type: onType }, log).then(guard('profile name watch', (s) => {
                    if (s.error) log.warn('profiles: UserAccount ' + profile + ': ' + s.error);
                }), (e) => log.warn('profiles: UserAccount: ' + e));
            }
            const onProfile = guard('profile', (v) => {
                if (!profileShape) { profileShape = true; log.info('profiles: first value ' + JSON.stringify(v).slice(0, 200)); }
                if (!syncOn()) return;
                told(pr.seen(v, !!ss.trip()));
                readName(pr.current());
            });
            ctx.signals.watch(SESSION, SESSION, { currentUserAccountReference: onProfile }, log, { pollMs: 30000 }).then(guard('profile watch', (s) => {
                log.info('profiles: SessionManager ' + (s.error ? 'error: ' + s.error : 'subscribed'));
                if (s.proxy) ctx.signals.on(s.proxy, 'currentUserOnChange', onProfile, log).catch((e) => log.warn('profiles: currentUserOnChange: ' + e));
            }), (e) => log.warn('profiles: ' + e));

            /* ---------- the cluster ---------- */
            const kombi = createKombiOut({ ClusterRender, Canvas, draw: P.kombiToast, socketPath: process.env.ECOQUEST_CR_SOCKET || undefined, cfg, log, guard });
            kombi.setOffset(get('kombiDy'));
            kombi.setHudOffset(get('hudDy'));
            let kombiWas = '';
            setInterval(guard('kombi', () => {
                const now = Date.now();
                const where = placesOf(get('kombiWhere')), e = where.panel || where.hud ? ss.indicator(now) : null;
                if (e) kombi.show(e, where); else kombi.hide();
                const k = e ? e.kind : '';
                if (k !== kombiWas) { kombiWas = k; if (k) log.info('cluster: ' + k); }
            }), Math.round(1000 / cfg.kombi.hz));

            /* ---------- the centre screen ---------- */
            const standing = () => !ss.moving() && !(isNum(speed) && speed >= cfg.trips.startKmh);
            function model() {
                const now = Date.now(), me = ss.trip() ? ss.driver() : store.active(), st = store.load(me), live = ss.live(now);
                const v = live ? Pg.liveView(st, live, cfg, now) : Pg.view(st, cfg, now);   // the bar moves while driving
                const list = drivers().map((p) => store.load(p.id));
                const d = new Date(now);
                if (ui0.toast && now >= ui0.toastUntil) ui0.toast = null;
                return {
                    v, me, parked: standing(), achPage: ui0.achPage, sortBy: ui0.sortBy, toast: ui0.toast,
                    trip: { live, last: st.history[0] ? Object.assign({ score: st.history[0].score, points: st.history[0].xp }, st.history[0]) : null, events: ss.events() },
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
            button('BTN_NEXT', () => {
                if (ui0.page === PAGE.ach) ui0.achPage = (ui0.achPage + 1) % Math.max(1, Math.ceil(require('./rules').ACHIEVEMENTS.length / 12));
                else ui0.page = (ui0.page + 1) % P.TABS.length;
            });
            button('BTN_DRIVER', () => {
                if (ss.trip()) { say({ text: 'Zmienisz kierowcę po trasie' }); return; }
                const list = drivers();
                if (list.length < 2) { say({ text: 'Ustaw liczbę kierowców w ustawieniach' }); return; }
                const i = list.findIndex((p) => p.id === store.active()), next = list[(i + 1) % list.length];
                store.setActive(next.id);
                if (syncOn()) { pr.manual(next.id); if (pr.current()) { named[pr.current()] = false; readName(pr.current()); } }
                say({ text: 'Jedzie: ' + next.name + (syncOn() && pr.current() ? ' (zapamiętane dla profilu BMW)' : '') });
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
                if (key === 'profileSync' && syncOn() && !ss.trip() && pr.current()) told(pr.recheck());
                if (key === 'kombiDy') kombi.setOffset(get('kombiDy'));
                if (key === 'hudDy') kombi.setHudOffset(get('hudDy'));
                if (key === 'reset' && get('reset') === 'yes') {
                    settings.set('reset', 'no');
                    if (ss.trip()) say({ text: 'Wyzerujesz po trasie' });
                    else { const me = store.active(), nm = store.load(me).name; store.reset(me, Date.now()); log.info('reset: ' + me); say({ text: 'Wyzerowano: ' + nm }, 5000); }
                }
                changed();
            }));

            /* ---------- the clock ---------- */
            let statsAt = Date.now();
            setInterval(guard('tick', () => {
                const now = Date.now(), had = !!ss.trip(), d = car.data();
                if (!d.demo) { stage = d.stage; ss.stage(d.stage); }
                ss.tick(now);
                if (had && !ss.trip()) changed();
                if (!ss.trip() && syncOn()) told(pr.settle());
                if (now - statsAt >= cfg.statsLogMs || now < statsAt) {
                    statsAt = now;
                    const live = ss.live(now);
                    log.info('status: ' + (live ? 'trip ' + live.km.toFixed(1) + ' km, ' + live.points + ' pts' : 'no trip') + ', speed ' + (isNum(speed) ? speed.toFixed(0) : '-') +
                        ', last sample ' + (sampleAt ? Math.round((now - sampleAt) / 1000) + ' s ago' : 'never') + ', needle ' + (isNum(vals.needleAt) ? 'drive ' + vals.drive + ' recup ' + vals.recup : 'none') +
                        ', stage ' + (stage || '-') + ', driver ' + store.active() + ', mode ' + (vals.mode ? vals.mode.name : '-') + ', profile ' + (pr.current() || '-'));
                }
            }), 1000);
            process.on('exit', () => {
                try { ss.checkpoint(Date.now()); } catch (e) { /* exiting */ }
                try { kombi.close(); } catch (e) { /* exiting */ }
            });
            changed();
            log.info('started: Eco Quest ' + ((ctx.spec && ctx.spec.version) || '?') + ', drivers ' + drivers().length + ', active ' + store.active() + ', indicator on ' + (get('kombiWhere') || 'hud'));
        } catch (e) {
            log.error('start: ' + (e && e.stack || e));
        }
    },
});
