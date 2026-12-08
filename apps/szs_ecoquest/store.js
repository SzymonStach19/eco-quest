'use strict';
/**
 * store.js - the players and their progress in the app's data folder, Node 8. A file a player (player_<id>.json) and
 * players.json (the list and who drives now). Every write goes to a temporary file first and is then renamed over the
 * old one, so a power cut while the car turns off leaves the last good file. A damaged file is kept aside
 * (<name>.bad) and that player starts over: never a crash.
 *
 *   const st = createStore(fs, dir, cfg, log)
 *   st.players() -> [{ id, name }], st.active() -> id, st.setActive(id), st.add(name) -> id (null at cfg.players.max)
 *   st.load(id) -> state (repaired), st.save(state), st.all() -> [state] (the ranking)
 *   st.links() -> { <BMW profile id>: player id }, st.link(profileId, playerId) (null unlinks): the driver profiles
 *                (profiles.js), kept in players.json
 *   st.rename(id, name) -> true when the name changed (a BMW profile's name; 1..24 characters)
 *   st.guest() -> the player every BMW Guest profile shares (or null), st.setGuest(id)
 *   st.removeEmpty(id) -> true when that player had no trip and is gone (a Guest's player made by mistake); never the
 *                last player
 *   st.park() -> the last park { driver, at, soc } or null, st.setPark(p) (null clears): Liga hybrydy's "was the car
 *                plugged in after you parked it" (league.js), kept in players.json
 *   st.where(id) -> where that player wants the indicator ('hud' | 'panel' | 'both' | 'off') or null (never chose),
 *                st.setWhere(id, v): each driver's own "Gdzie pokazywać wskaźnik", kept in players.json
 *   st.reset(id, nowMs) -> that player starts over (name and profile kept); the old file is kept as
 *                player_<id>.json.reset-<time>, so nothing is lost for good
 */
const path = require('path');
const Pg = require('./progress');

/** "Gdzie pokazywać wskaźnik" (app.json kombiWhere): the HUD, the cluster, both, nowhere. */
const WHERE = ['hud', 'panel', 'both', 'off'];
const NAMES = ['Kierowca 1', 'Kierowca 2', 'Kierowca 3', 'Kierowca 4', 'Kierowca 5'];

function createStore(fs, dir, cfg, log) {
    const file = (n) => path.join(dir, n);
    const warn = (m) => { try { if (log) log.warn(m); } catch (e) { /* no log */ } };
    function readJson(n) {
        let txt;
        try { txt = fs.readFileSync(file(n), 'utf8'); } catch (e) { return null; }
        try { return JSON.parse(txt); } catch (e) {
            warn('store: ' + n + ' is damaged, kept as ' + n + '.bad');
            try { fs.renameSync(file(n), file(n + '.bad')); } catch (e2) { /* read-only */ }
            return null;
        }
    }
    function writeJson(n, obj) {
        const tmp = file(n + '.tmp');
        try { fs.writeFileSync(tmp, JSON.stringify(obj)); fs.renameSync(tmp, file(n)); return true; } catch (e) { warn('store: ' + n + ' not saved: ' + e); return false; }
    }
    let reg = readJson('players.json');
    if (!reg || !Array.isArray(reg.players) || !reg.players.length) reg = { players: [{ id: 'p1', name: NAMES[0] }], active: 'p1' };
    reg.players = reg.players.filter((p) => p && /^p\d+$/.test(p.id)).slice(0, cfg.players.max);
    if (!reg.players.length) reg.players = [{ id: 'p1', name: NAMES[0] }];
    if (!reg.players.some((p) => p.id === reg.active)) reg.active = reg.players[0].id;
    if (!reg.links || typeof reg.links !== 'object' || Array.isArray(reg.links)) reg.links = {};
    if (!reg.where || typeof reg.where !== 'object' || Array.isArray(reg.where)) reg.where = {};
    const cache = {};

    function load(id) {
        if (cache[id]) return cache[id];
        const p = reg.players.filter((x) => x.id === id)[0];
        const s = readJson('player_' + id + '.json');
        const st = s ? Pg.repair(s, cfg) : Pg.newPlayer(id, p ? p.name : id, Date.now());
        st.id = id; st.name = p ? p.name : st.name;
        cache[id] = st;
        return st;
    }
    return {
        players: () => reg.players.slice(),
        active: () => reg.active,
        setActive(id) { if (reg.players.some((p) => p.id === id)) { reg.active = id; writeJson('players.json', reg); } return reg.active; },
        add() {
            if (reg.players.length >= cfg.players.max) return null;
            let n = 1;
            while (reg.players.some((p) => p.id === 'p' + n)) n++;
            const used = reg.players.map((p) => p.name), name = NAMES.filter((x) => used.indexOf(x) < 0)[0] || ('Kierowca ' + n);
            reg.players.push({ id: 'p' + n, name });
            writeJson('players.json', reg);
            return 'p' + n;
        },
        load,
        save: (st) => writeJson('player_' + st.id + '.json', st),
        all: () => reg.players.map((p) => load(p.id)),
        saveRegistry: () => writeJson('players.json', reg),
        links: () => Object.assign({}, reg.links),
        guest: () => (typeof reg.guest === 'string' && reg.players.some((p) => p.id === reg.guest) ? reg.guest : null),
        setGuest(id) { if (reg.players.some((p) => p.id === id)) { reg.guest = id; writeJson('players.json', reg); } },
        removeEmpty(id) {
            if (reg.players.length < 2 || !reg.players.some((p) => p.id === id)) return false;
            const st = load(id);
            if (st.history.length || st.totals.trips) return false;
            reg.players = reg.players.filter((p) => p.id !== id);
            Object.keys(reg.links).forEach((k) => { if (reg.links[k] === id) delete reg.links[k]; });
            if (reg.active === id) reg.active = reg.players[0].id;
            if (reg.guest === id) delete reg.guest;
            delete cache[id];
            try { fs.unlinkSync(file('player_' + id + '.json')); } catch (e) { /* never saved */ }
            writeJson('players.json', reg);
            return true;
        },
        where: (id) => (WHERE.indexOf(reg.where[id]) >= 0 ? reg.where[id] : null),
        setWhere(id, v) {
            if (!reg.players.some((p) => p.id === id) || WHERE.indexOf(v) < 0 || reg.where[id] === v) return false;
            reg.where[id] = v;
            return writeJson('players.json', reg);
        },
        park: () => (reg.park && typeof reg.park === 'object' && typeof reg.park.driver === 'string' ? Object.assign({}, reg.park) : null),
        setPark(p) { if (p) reg.park = { driver: p.driver, at: p.at, soc: p.soc }; else delete reg.park; writeJson('players.json', reg); },
        reset(id, now) {
            const p = reg.players.filter((x) => x.id === id)[0];
            if (!p) return false;
            const n = 'player_' + id + '.json';
            try { fs.renameSync(file(n), file(n + '.reset-' + new Date(now || Date.now()).toISOString().replace(/[:.]/g, '-'))); } catch (e) { /* no file yet */ }
            delete cache[id];
            const st = Pg.newPlayer(id, p.name, now || Date.now());
            cache[id] = st;
            return writeJson(n, st);
        },
        rename(id, name) {
            const p = reg.players.filter((x) => x.id === id)[0], n = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 24) : '';
            if (!p || !n || p.name === n) return false;
            p.name = n;
            if (cache[id]) cache[id].name = n;
            writeJson('players.json', reg);
            return true;
        },
        link(profile, id) {
            if (typeof profile !== 'string' || !profile) return;
            if (id === null) delete reg.links[profile]; else if (reg.players.some((p) => p.id === id)) reg.links[profile] = id; else return;
            writeJson('players.json', reg);
        },
    };
}

module.exports = { createStore, NAMES, WHERE };
