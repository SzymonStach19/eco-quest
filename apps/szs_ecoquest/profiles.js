'use strict';
/**
 * profiles.js - every BMW driver profile is an Eco Quest player of its own, named after it. Nobody picks a driver by
 * hand: the profile signed in on the head unit drives. Pure (the store does the saving), Node 8, never throws.
 *
 *   const pr = createProfiles({ store, cfg, log })
 *   pr.seen(profileId, busy, nowMs) -> { id, name } of the player who drives now, or null when nothing changed.
 *                    A profile seen before switches to its player at once; a new one waits for its name (pr.named) so
 *                    its player is created with it (or after cfg.profiles.nameWaitMs without one: pr.settle).
 *                    busy: a trip is under way, the switch happens when it ends (pr.settle()).
 *   pr.named(profileId, name, guest, nowMs) -> the same: the profile's name (UserAccount name / firstName, a string or
 *                    a record holding one) and whether it is BMW's Guest; a known player takes the name
 *   pr.settle(nowMs) -> a switch that waited (a trip that ended, a name that never came)
 *   pr.current()   -> the BMW profile signed in now, or null
 *
 * A new profile's player: a player from before profiles were used (one with no profile linked: the first profile takes
 * over the active one, keeping its progress), else a new one; at cfg.players.max players a new profile drives as the
 * active player, unlinked (logged). Every Guest profile shares one player, "Gość", always a new or empty one (never a
 * player with someone's progress); a profile found out to be a Guest late gives back the player it took, old name too. Without any profile signal the app plays with
 * its one player, as it always did.
 */
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@+={}-]{0,127}$/;
const GUEST_NAME = 'Gość';

/** The profile id a SessionManager value carries (the string itself or its currentUserAccountReference), or null. */
function profileOf(v) {
    const id = v && typeof v === 'object' ? v.currentUserAccountReference : v;
    return typeof id === 'string' && ID.test(id) ? id : null;
}

/** A profile's name from a UserAccount value: the string, or the record's name / firstName / first string. */
function nameOf(v) {
    if (typeof v === 'string') return v.trim() || null;
    if (!v || typeof v !== 'object') return null;
    const keys = ['name', 'firstName', 'value'].concat(Object.keys(v));
    for (let i = 0; i < keys.length; i++) { const x = v[keys[i]]; if (typeof x === 'string' && x.trim()) return x.trim(); }
    return null;
}

/** A Guest profile from UserAccount's type or name (BMW: GUEST / Gast; the name shown as Gość / Guest / Gast). */
function guestOf(type, name) {
    const t = typeof type === 'string' ? type : type && typeof type === 'object' ? JSON.stringify(type) : '';
    return /GUEST|GAST/i.test(t) || /^(gość|gosc|guest|gast)$/i.test(String(name || '').trim());
}

function createProfiles(o) {
    const store = o.store, waitMs = (o.cfg && o.cfg.profiles && o.cfg.profiles.nameWaitMs) || 10000;
    const info = (m) => { try { if (o.log) o.log.info(m); } catch (e) { /* no log */ } };
    let cur = null, busyWait = false, newSince = null;
    const names = {};                 // profile -> { name, guest } as last heard
    const took = {};                  // profile -> { id, name }: a player from before it took over (and its old name)
    const noRoom = {};                // profiles that found every player taken: they drive as the active one, unlinked

    const exists = (id) => store.players().some((p) => p.id === id);
    const nameOfPlayer = (id) => { const p = store.players().filter((x) => x.id === id)[0]; return p ? p.name : id; };

    /** The player of a profile seen for the first time (created / taken over / the guests' one), or null (no room). */
    function playerFor(profile) {
        const nm = names[profile] || {}, links = store.links();
        if (nm.guest) {
            // the guests' player is a new one, never a player from before with someone's progress (unless it is empty)
            let g = store.guest();
            if (!g || !exists(g)) { g = store.add() || freePlayer(links, true); if (!g) return null; store.setGuest(g); }
            store.rename(g, GUEST_NAME);
            return g;
        }
        let id = freePlayer(links, false);
        if (id) took[profile] = { id, name: nameOfPlayer(id) };
        else id = store.add();
        if (!id) return null;
        if (nm.name) store.rename(id, nm.name);
        return id;
    }
    /** A player no profile owns yet (from before profiles, or a new empty one): the active one first. */
    function freePlayer(links, emptyOnly) {
        const owned = {};
        Object.keys(links).forEach((k) => { owned[links[k]] = true; });
        const g = store.guest();
        if (g) owned[g] = true;
        const ok = (id) => exists(id) && !owned[id] && (!emptyOnly || !(store.load(id).totals.trips > 0));
        if (ok(store.active())) return store.active();
        const p = store.players().filter((x) => ok(x.id))[0];
        return p ? p.id : null;
    }

    /** Switch to the signed-in profile's player when it can: -> { id, name } or null. */
    function apply(now) {
        if (!cur || busyWait) return null;
        let id = store.links()[cur];
        if (noRoom[cur]) return null;
        if (!id || !exists(id)) {
            const known = names[cur] && (names[cur].name || names[cur].guest);
            if (!known && newSince !== null && now - newSince < waitMs) return null;          // its name may still come
            id = playerFor(cur);
            if (!id) {
                // never linked: its name must not rename someone else's player; asked again only after a restart
                if (!noRoom[cur]) info('profiles: BMW profile ' + cur + ': no room for another player (' + store.players().length + '), drives as ' + store.active());
                noRoom[cur] = true; newSince = null;
                return null;
            }
            store.link(cur, id);
            info('profiles: BMW profile ' + cur + ' is player ' + id + ' (' + nameOfPlayer(id) + ')');
        }
        newSince = null;
        if (id === store.active()) return null;
        store.setActive(id);
        info('profiles: player ' + id + ' for BMW profile ' + cur);
        return { id, name: nameOfPlayer(id) };
    }

    return {
        seen(v, busy, now) {
            const id = profileOf(v);
            if (!id) return null;
            if (id === cur && !busyWait) return null;
            if (id !== cur) { info('profiles: BMW profile ' + id + ' signed in'); newSince = store.links()[id] ? null : (now || 0); }
            cur = id;
            busyWait = !!busy;
            return apply(now || 0);
        },
        named(profile, v, guest, now) {
            const n = nameOf(v), nm = names[profile] || (names[profile] = {});
            if (n) nm.name = n;
            if (guest) nm.guest = true;
            const id = store.links()[profile];
            if (id && exists(id)) {
                if (nm.guest && store.guest() !== id) {
                    // turned out to be a Guest after its player was made: it joins the guests' player
                    const g = store.guest(), t = took[profile];
                    if (g && exists(g)) {
                        store.link(profile, g);
                        if (store.removeEmpty(id)) info('profiles: empty player ' + id + ' removed (a Guest)');
                        else if (t && t.id === id) store.rename(id, t.name);          // a player from before: its old name back
                    } else if (t && t.id === id && store.load(id).totals.trips > 0) {
                        // the player it took over has someone's progress: the guests get a new one instead
                        store.link(profile, null); store.rename(id, t.name);
                        const ng = store.add();
                        if (ng) { store.setGuest(ng); store.rename(ng, GUEST_NAME); store.link(profile, ng); }
                    } else { store.setGuest(id); store.rename(id, GUEST_NAME); }
                    delete took[profile];
                    return profile === cur ? apply(now || 0) : null;
                }
                if (!nm.guest && n && store.rename(id, n)) info('profiles: ' + id + ' is called ' + n);
                return null;
            }
            return profile === cur ? apply(now || 0) : null;
        },
        settle(now) {
            if (busyWait) { busyWait = false; return apply(now || 0); }
            return cur && !noRoom[cur] && !store.links()[cur] ? apply(now || 0) : null;
        },
        current: () => cur,
    };
}

module.exports = { createProfiles, profileOf, nameOf, guestOf, GUEST_NAME };
