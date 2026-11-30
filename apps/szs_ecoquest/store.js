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
 */
const path = require('path');
const Pg = require('./progress');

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
    };
}

module.exports = { createStore, NAMES };
