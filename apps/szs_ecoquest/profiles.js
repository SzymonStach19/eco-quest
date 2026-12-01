'use strict';
/**
 * profiles.js - the BMW driver profile picks the Eco Quest driver. Pure (the store does the saving), Node 8, never
 * throws.
 *
 *   const pr = createProfiles({ store, drivers: () => [{ id, name }], log })
 *   pr.seen(profileId, busy) -> { id, name, linked } of the driver who drives now, or null when nothing changed.
 *                    busy: a trip is under way, the driver changes when it ends (pr.settle()).
 *   pr.settle()    -> the same for a profile that came during a trip, once the trip has ended
 *   pr.recheck()   -> the same for the profile signed in now (the setting was turned on again)
 *   pr.manual(id)  -> the driver picked with "Zmień kierowcę" belongs to the profile signed in now from then on
 *   pr.current()   -> the BMW profile signed in now, or null
 *   pr.guest(profileId) -> the profile is BMW's Guest: it gets no driver of its own (a link it got is undone and the
 *                    driver before it drives again) -> { id, name } when the driver changed, else null
 *   pr.named(profileId, v) -> the driver linked to that profile takes its name (UserAccount name / firstName as it
 *                    comes: a string or a record holding one); true when a name changed
 *
 * A profile seen for the first time goes to the active driver while he has no profile of his own, else to the first
 * driver in play with none; with every driver taken it stays on the active one, unlinked (more drivers: settings).
 */
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@+={}-]{0,127}$/;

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

function createProfiles(o) {
    const store = o.store;
    const info = (m) => { try { if (o.log) o.log.info(m); } catch (e) { /* no log */ } };
    let cur = null, pending = false;
    const guests = {}, auto = {};     // Guest profiles; a profile linked here by itself -> the driver before it

    function apply() {
        pending = false;
        if (!cur || guests[cur]) return null;
        const list = o.drivers(), inPlay = (id) => list.some((p) => p.id === id), links = store.links();
        let id = links[cur];
        let linked = true;
        if (!id || !inPlay(id)) {
            const owned = {};
            Object.keys(links).forEach((k) => { if (k !== cur) owned[links[k]] = true; });
            const free = owned[store.active()] ? list.filter((p) => !owned[p.id])[0] : list.filter((p) => p.id === store.active())[0];
            if (free) { auto[cur] = store.active(); id = free.id; store.link(cur, id); info('profiles: BMW profile ' + cur + ' is now ' + id); }
            else { id = store.active(); linked = false; info('profiles: BMW profile ' + cur + ' has no driver of its own (every driver is taken)'); }
        }
        if (id === store.active()) return null;
        store.setActive(id);
        const p = list.filter((x) => x.id === id)[0];
        info('profiles: driver ' + id + ' for BMW profile ' + cur);
        return { id, name: p ? p.name : id, linked };
    }
    return {
        seen(v, busy) {
            const id = profileOf(v);
            if (!id) return null;
            if (id === cur && !pending) return null;
            if (id !== cur) info('profiles: BMW profile ' + id + ' signed in');
            cur = id;
            if (busy) { pending = true; return null; }
            return apply();
        },
        settle: () => (pending ? apply() : null),
        recheck: () => apply(),
        manual(id) { if (cur && !guests[cur]) { store.link(cur, id); info('profiles: BMW profile ' + cur + ' is now ' + id + ' (picked)'); } },
        current: () => cur,
        guest(profile) {
            if (!profile || guests[profile]) return null;
            guests[profile] = true;
            info('profiles: BMW profile ' + profile + ' is a guest: no driver of its own');
            const was = auto[profile];
            if (was === undefined || store.links()[profile] === undefined) return null;
            store.link(profile, null);
            delete auto[profile];
            if (profile !== cur || was === store.active()) return null;
            store.setActive(was);
            const p = o.drivers().filter((x) => x.id === was)[0];
            return { id: was, name: p ? p.name : was, linked: true };
        },
        isGuest: (profile) => !!guests[profile],
        named(profile, v) {
            const n = nameOf(v), id = store.links()[profile];
            if (!n || !id || guests[profile]) return false;
            const ok = store.rename(id, n);
            if (ok) info('profiles: ' + id + ' is called after BMW profile ' + profile);
            return ok;
        },
    };
}

/** A Guest profile from UserAccount's type or name (BMW: GUEST / Gast; the name shown as Gość / Guest / Gast). */
function guestOf(type, name) {
    const t = typeof type === 'string' ? type : type && typeof type === 'object' ? JSON.stringify(type) : '';
    return /GUEST|GAST/i.test(t) || /^(gość|gosc|guest|gast)$/i.test(String(name || '').trim());
}

module.exports = { createProfiles, profileOf, nameOf, guestOf };
