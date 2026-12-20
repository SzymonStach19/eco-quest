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
const FES = 'de.bmw.infotainment.drivingexcitement.FES', KOMBI_IF = 'de.bmw.infotainment.KombiIF';
const L = require('./league');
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
            /** The players: one per BMW profile seen so far (profiles.js), or the one player without profiles. */
            const drivers = () => store.players();

            /* ---------- the screen's state ---------- */
            // the ranking's table (ranking / league) and each table's sorting, picked with the page's two buttons
            const ui0 = { page: 0, achPage: 0, table: 'ranking', sort: { ranking: 'season', league: 'pts' }, toast: null, toastUntil: 0 };
            let drawQueued = false;
            function changed() { if (!drawQueued) { drawQueued = true; setTimeout(draw, 0); } }
            function say(e, ms) { ui0.toast = e; ui0.toastUntil = Date.now() + (ms || 4000); changed(); }

            /* ---------- the drive ---------- */
            const ss = createSession({
                cfg, store, fs, dir: ctx.dataDir, log, prices,
                // Liga hybrydy: the HV charge and the tank's litres now (league.js)
                energy: () => ({ soc: vals.soc, fuel: vals.fuel }),
                onEvent: guard('event', (e) => { if (ui.isVisible('MAIN')) say({ text: e.text, points: e.points }, 3000); }),
                onEnd: guard('trip end', (rep, sum) => {
                    const extra = rep.tierUps.length ? 'Nowa ranga: ' + rep.tierUps[rep.tierUps.length - 1] : rep.ach.length ? 'Osiągnięcie: ' + rep.ach[0].name : null;
                    say({ text: 'Trasa ' + sum.score + '/100' + (extra ? '  ·  ' + extra : ''), points: rep.xp }, 8000);
                    ui0.page = PAGE.trip;
                }),
            });
            ss.recover(Date.now());

            const vals = { recup: null, drive: null, needleAt: null, soc: null, fuel: null, ambient: null, mode: null };
            let fuelLogged = 0, oddMode = null;
            /** The needle's last value counts for a while, and at rest (0 / 0) for as long as the car sends anything at all. */
            const needleKnown = (now) => isNum(vals.needleAt) && (now - vals.needleAt <= cfg.needle.holdMs || (vals.drive === 0 && vals.recup === 0));
            const scAmbient = (raw) => { const c = cfg.scaling.ambient; return isNum(raw) && raw !== c.invalid ? raw * c.factor + c.offset : null; };
            const extra = {
                // (the drive torque comes from the same interface as the driving mode: the kit's group 'torque')
                [EFF2]: {
                    statusPowerRelativHybrid: guard('needle', (x) => { const n = H.decodeNeedle(x); if (n) { vals.drive = n.drive; vals.recup = n.recup; vals.needleAt = Date.now(); } }),
                    statusChargeOfBatteryHybrid: guard('hv charge', (x) => { const s = H.decodeSoc(x); if (s !== null) vals.soc = s; }),
                },
                [FES]: {
                    // (while the car starts up or falls asleep it names no mode: the last one stays)
                    statusFESVehicleDynamicSwitchHMI: guard('driving mode', (x) => {
                        const m = H.decodeDriveMode(x), odd = !m && x ? JSON.stringify(x).slice(0, 200) : null;
                        if (m && (!vals.mode || vals.mode.name !== m.name)) log.info('driving mode: ' + m.name + (m.eco ? '' : ' (no coasting)'));
                        if (odd && odd !== oddMode) { oddMode = odd; log.info('driving mode not read: ' + odd); }
                        if (m) vals.mode = m;
                    }),
                },
                [KOMBI_IF]: {
                    statusRangeTankStatus: guard('fuel level', (x) => {
                        const l = x && Number(x.fluidLevelFuelTank);
                        if (fuelLogged < 5) { fuelLogged++; log.info('fuel level: ' + JSON.stringify(x).slice(0, 160)); }
                        if (isNum(l) && l >= cfg.league.fuelOk[0] && l <= cfg.league.fuelOk[1]) vals.fuel = l;
                    }),
                },
                [ENV]: { ExteriorTemperature: guard('outside temperature', (x) => { const a = scAmbient(x && x.temperatureExterior); if (a !== null) vals.ambient = a; }) },
            };
            const car = new Car(ctx, ['rpm', 'speed', 'accel', 'gear', 'torque'], extra);
            let stage, speed = null, sampleAt = 0;
            // Who drives may turn out late: the head unit signs the driver in a little after the app (or the car) starts, as
            // Guest before that. The trip under way: when it began, and whether its driver was signed in by then
            let tripAt = 0, sure = true;
            const tripBusy = (now) => !!ss.trip() && (sure || now - tripAt > cfg.profiles.lateMs);      // a switch waits for its end
            /** The signed-in profile is a driver with a player of their own (not a Guest), and that player is the active one. */
            const ownDriver = () => { const p = pr.current(); return !!p && store.links()[p] === store.active() && store.active() !== store.guest(); };
            car.onSample(guard('sample', (d) => {
                if (d.demo) return;                         // the kit's demo drive never scores
                const now = Date.now(), known = needleKnown(now);
                // the car slept since the last sample (the app lived through it): the HV charge and the tank as they were
                // before the park would hide a charge, so they wait for fresh values
                if (sampleAt && now - sampleAt > cfg.league.sleepGapMs) { vals.soc = null; vals.fuel = null; log.info('league: the car slept, waiting for a fresh charge'); }
                stage = d.stage; speed = isNum(d.speed) ? d.speed : speed; sampleAt = now;
                const wasTrip = !!ss.trip();
                ss.sample({ speed: d.speed, rpm: d.rpm, gLong: d.gLong, recup: known ? vals.recup : null, drive: known ? vals.drive : null, nm: d.torque,
                    ambient: vals.ambient, stage: d.stage, eco: vals.mode ? vals.mode.eco : undefined }, now);
                if (!wasTrip && ss.trip()) { tripAt = now; sure = ownDriver(); }
                if (!!ss.trip() !== wasTrip) changed();
            }));

            /* ---------- "Gdzie pokazywać wskaźnik" is each driver's own ---------- */
            // The menu's setting always shows the driver who drives now: a change is saved for that driver
            // (store.setWhere), and when another driver takes over, the setting is set to that driver's choice. A driver
            // who never chose keeps whatever the setting says then (and it becomes theirs at their first change).
            let whereFor = null;
            function useWhere(id) {
                whereFor = id;
                const w = store.where(id);
                if (w && w !== get('kombiWhere')) { log.info('indicator: ' + id + ' wants it on ' + w); settings.set('kombiWhere', w); }
            }
            useWhere(store.active());

            /* ---------- every BMW driver profile is a player, the signed-in one drives ---------- */
            const pr = createProfiles({ store, cfg, log });
            // a switch while a trip is under way (only such a late sign-in, or a Guest found out) takes the trip along
            const told = (r) => { if (r) { ss.handTo(r.id, Date.now()); say({ text: 'Jedzie: ' + r.name }, 5000); useWhere(r.id); changed(); } };
            let profileShape = false;
            const asked = {};
            /** The profile's name and type, read once per profile: its player is created with the name (or as Gość). */
            function readName(profile) {
                if (!profile || asked[profile]) return;
                asked[profile] = true;
                // UserAccount sends the surname (name) and the first name (firstName) apart: the player is called by
                // the first name, the surname only while no first name came
                let type = null, first = null, last = null;
                const name = () => first || last;
                const tell = () => told(pr.named(profile, name(), guestOf(type, nameOf(name())), Date.now()));
                const onName = (which) => guard('profile ' + which, (v) => {
                    log.info('profiles: ' + which + ' of ' + profile + ' ' + JSON.stringify(v).slice(0, 120));
                    if (!nameOf(v)) return;
                    const was = name();
                    if (which === 'firstName') first = v; else last = v;
                    if (name() !== was) tell();
                });
                const onType = guard('profile type', (v) => { log.info('profiles: type of ' + profile + ' ' + JSON.stringify(v).slice(0, 80)); type = v; if (guestOf(type, null)) tell(); });
                ctx.signals.watch(ACCOUNT, profile, { name: onName('name'), firstName: onName('firstName'), type: onType }, log).then(guard('profile name watch', (s) => {
                    if (s.error) log.warn('profiles: UserAccount ' + profile + ': ' + s.error);
                }), (e) => log.warn('profiles: UserAccount: ' + e));
            }
            const onProfile = guard('profile', (v) => {
                if (!profileShape) { profileShape = true; log.info('profiles: first value ' + JSON.stringify(v).slice(0, 200)); }
                told(pr.seen(v, tripBusy(Date.now()), Date.now()));
                if (ownDriver()) sure = true;               // from now on a change waits for the trip's end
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
            // the indicator goes where "Gdzie pokazywać wskaźnik" says
            const placesNow = () => placesOf(get('kombiWhere'));
            // its place on the cluster, kept up to date only while it may go there
            const pollMap = guard('cluster poll', () => { if (placesNow().panel) kombi.poll(); });
            pollMap();
            setInterval(pollMap, cfg.map.pollMs);
            let kombiWas = '';
            setInterval(guard('kombi', () => {
                const now = Date.now();
                const where = placesNow(), e = where.panel || where.hud ? ss.indicator(now) : null;
                if (e) kombi.show(e, where); else kombi.hide();
                const k = e ? e.kind : '';
                if (k !== kombiWas) { kombiWas = k; if (k) log.info('cluster: ' + k); }
            }), Math.round(1000 / cfg.kombi.hz));

            /* ---------- the centre screen ---------- */
            const standing = () => !ss.moving() && !(isNum(speed) && speed >= cfg.trips.startKmh);
            /** The ranking's rows: by season XP / earnings, or Liga hybrydy's table with each driver's rank and level. */
            function rankRows(list, now) {
                const pr = Pg.ranking(list, cfg, now, ui0.table === 'league' ? 'season' : ui0.sort.ranking);
                if (ui0.table !== 'league') return pr;
                const rows = L.table(list, cfg, now).map((r) => { const p = pr.filter((x) => x.id === r.id)[0] || {}; return Object.assign({ tier: p.tier, level: p.level }, r); });
                return sortLeague(rows, ui0.sort.league);
            }
            /** Liga hybrydy's rows by points (its own order), the share of electric km, or the cost per 100 km (cheapest first; none last). */
            function sortLeague(rows, by) {
                if (by === 'pts') return rows;
                const val = (r) => (by === 'ev' ? (isNum(r.evShare) ? -r.evShare : Infinity) : isNum(r.per100) ? r.per100 : Infinity);
                return rows.slice().sort((a, b) => val(a) - val(b) || b.pts - a.pts).map((r, i) => Object.assign({}, r, { place: i + 1 }));
            }
            /** What the page's buttons do (only standing still, as the bar's buttons did). */
            const act = (name, fn) => guard(name, () => {
                log.info('button ' + name + ' on page ' + ui0.page + (standing() ? '' : ' (moving: waits)'));
                if (!standing()) { say({ text: 'Na postoju' }, 2500); return; }
                fn(); changed();
            });
            const acts = {
                table: act('table', () => { ui0.table = ui0.table === 'league' ? 'ranking' : 'league'; }),
                sort: act('sort', () => {
                    const opts = ui0.table === 'league' ? ['pts', 'ev', 'cost'] : ['season', 'earned'], cur = ui0.sort[ui0.table];
                    ui0.sort[ui0.table] = opts[(opts.indexOf(cur) + 1) % opts.length];
                }),
                achNext: act('achNext', () => { ui0.achPage = (ui0.achPage + 1) % Math.max(1, Math.ceil(require('./rules').ACHIEVEMENTS.length / 12)); }),
            };
            function model() {
                const now = Date.now(), me = ss.trip() ? ss.driver() : store.active(), st = store.load(me), live = ss.live(now);
                const v = live ? Pg.liveView(st, live, cfg, now) : Pg.view(st, cfg, now);   // the bar moves while driving
                // the ranking: players with a profile or a trip (an empty player left from the old "Liczba kierowców" stays out)
                const links = store.links(), owned = {};
                Object.keys(links).forEach((k) => { owned[links[k]] = true; });
                const list = drivers().map((p) => store.load(p.id)).filter((st) => owned[st.id] || st.id === store.guest() || st.totals.trips > 0 || st.id === store.active());
                const d = new Date(now), last = lastTrip(st.history[0]);
                if (ui0.toast && now >= ui0.toastUntil) ui0.toast = null;
                return {
                    v, me, parked: standing(), achPage: ui0.achPage, table: ui0.table, sort: ui0.sort[ui0.table], act: acts, toast: ui0.toast,
                    trip: { live, last, events: ss.events(me), ghost: !live && last ? last.ghost : null },
                    rank: rankRows(list, now), league: cfg.league, seasonName: MONTHS[d.getMonth()] + ' ' + d.getFullYear(),
                    ach: v.ach.slice().sort((a, b) => (b.got - a.got) || (b.f - a.f)),
                };
            }
            /** The last trip as the Trasa page reads a live one: its own points (XP before 0.1.5), hard moments apart. */
            function lastTrip(h) {
                if (!h) return null;
                const apart = isNum(h.hardStops);
                return Object.assign({}, h, { points: isNum(h.points) ? h.points : h.xp, hard: apart ? h.hardStops : h.hard,
                    hardLaunch: apart ? h.hardLaunch : 0, kicks: apart ? h.kicks : 0 });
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

            ui.onVisible(guard('visible', (name, on) => { if (name === 'MAIN' && on) changed(); }));
            if (ctx.onTab) ctx.onTab(guard('tab', (i) => { log.info('tab ' + i); ui0.page = i | 0; changed(); }));
            if (ui.onFocus) ui.onFocus(guard('focus log', (name, on) => log.info('focus ' + name + ' ' + on)));
            if (ctx.onLayout) ctx.onLayout(guard('layout', changed));
            if (ui.onFocus) ui.onFocus(guard('focus', (name, on) => { if (name === 'MAIN' && on) changed(); }));
            settings.onChange(guard('settings', (key) => {
                if (key === 'kombiWhere' && whereFor === store.active() && store.setWhere(whereFor, get('kombiWhere'))) log.info('indicator: ' + whereFor + ' chose ' + get('kombiWhere'));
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
                if (!ss.trip()) told(pr.settle(now));
                if (now - statsAt >= cfg.statsLogMs || now < statsAt) {
                    statsAt = now;
                    const live = ss.live(now);
                    log.info('status: ' + (live ? 'trip ' + live.km.toFixed(1) + ' km, ' + live.points + ' pts' : 'no trip') + ', speed ' + (isNum(speed) ? speed.toFixed(0) : '-') +
                        ', last sample ' + (sampleAt ? Math.round((now - sampleAt) / 1000) + ' s ago' : 'never') + ', needle ' +
                        (isNum(vals.needleAt) ? 'drive ' + vals.drive + ' recup ' + vals.recup + ' (' + Math.round((now - vals.needleAt) / 1000) + ' s old)' : 'none') +
                        ', torque ' + (isNum(d.torque) ? Math.round(d.torque) + ' Nm' : '-') + ', engine ' + (isNum(d.rpm) ? Math.round(d.rpm) + ' rpm' : '-') +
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
