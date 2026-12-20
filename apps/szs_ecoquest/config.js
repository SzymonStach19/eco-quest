'use strict';
/* ===================== EDIT HERE =====================
 * Every tunable of Eco Quest. Node 8: plain ES2017 only. [U] = a guess to check on the car.
 */
module.exports = Object.freeze({
    trip: {
        engineOffRpm: 300,      // under this the engine counts as off: electric km
        regenKwAtFull: 60,      // kW at a 100 % recuperation needle, for the energy estimate [U] (Cluster+ learns ~0.6 kW per %)
        evPointEveryKm: 0.1,    // electric driving: points per this many km
        accWinMs: 800,          // how hard the car brakes / speeds up: from its speed over the last accWinMs (trip.js createAccel)
        brakeG: 0.06,           // a braking phase starts under -brakeG (g)...
        brakeFromKmh: 15,       // ...from over this speed
        brakeEndG: 0.02,        // ...and ends after brakeEndSec above -brakeEndG
        brakeEndSec: 1.5,
        brakeRollKmh: 20,       // ...but not under this speed: rolling up to the line belongs to the stop
        slowDropKmh: 20,        // a braking phase that does not stop counts only if it took off this much speed...
        brakeFeltG: 0.05,       // ...and the sensor felt over this much braking (g) for brakeFeltSec: not only a climb
        brakeFeltSec: 0.5,
        smoothG: 0.2,           // peak deceleration of a smooth stop / slow-down (g)
        hardG: 0.4,             // over this: hard braking
        regenBonusPct: 30,      // the recuperation needle's average over a braking phase for the "Full regen" bonus
        gentleG: 0.18,          // peak acceleration of a gentle launch, g
        hardLaunchG: 0.32,      // over this: a hard launch
        launchMinKmh: 25,       // a launch counts from this speed...
        launchEndG: 0.03,       // ...once the car sped up by less than this for launchEndSec, or at 50 km/h
        launchEndSec: 1,
        coastFromKmh: 20,       // coasting: over this speed, with the petrol engine off...
        coastMaxDrive: 1,       // ...the electric needle at zero (%): on the X5 45e it goes 0, 2, 3, 4... and read 2 at a steady 45-50 km/h
        coastMaxNm: 10,         // ...the drive torque at most this (Nm) [U]: gas too light for the needle (a car without it: the needle alone)
        coastMaxRecup: 8,       // ...recuperation at most (%)
        coastMaxG: 0.06,        // ...and |g| on the sensor under this
        coastMinSec: 3,         // a coast phase shorter than this earns nothing
        kickDrive: 95,          // a kick: drive needle at least (%), or the car's whole power at least kickKw (the X5 45e has
        kickKw: 170,            // 290 kW: brisk driving 30-130, a kick-down 180-200), or acceleration over kickG
        kickG: 0.4,
        kickCooldownMs: 10000,
        pts: { smoothStop: 20, stop: 6, smoothSlow: 10, slow: 3, hardStop: -10, regenBonus: 5, gentle: 15, launch: 5,
            hardLaunch: -8, coastPerSec: 1, evStep: 2, kick: -5 },
        // the trip score 0..100: weights of the shares (they add up to 100) and the penalty per hard event
        score: { smooth: 40, gentle: 20, ev: 25, coast: 15, coastFull: 4, penalty: 4 },
        // for the log only (trip.measured): the kW behind a percent of the needle, from the car's weight, its drag (rolling, and
        // air times the speed squared, in g) and the sensor, while it pulls or brakes gently
        measure: { massKg: 2500, rollG: 0.01, airG: 1.9e-6, maxG: 0.15, minPctSec: 60 },
        minKm: 0.3,             // a shorter trip is not counted
    },
    trips: {
        startKmh: 3,            // a trip starts over this speed
        endParkedMs: 90000,     // ...and ends after this long under startKmh (or at once in P)
        historyKeep: 60,        // trips kept per player
    },
    streak: { minKm: 3, minScore: 50, perDay: 0.05, maxDays: 20 },   // multiplier 1 + perDay x days (at most maxDays)
    wallet: { fuelPrice: 6.5, elecPrice: 1.0, baseL100: 9.5, evKwh100: 24 },   // defaults of the settings (PLN, l/100 km, kWh/100 km)
    players: { max: 5 },        // one player per BMW profile (profiles.js), at most this many
    profiles: {
        nameWaitMs: 10000,      // a new profile's player waits this long for its name, then gets "Kierowca N"
        lateMs: 180000,         // a trip begun before the driver was signed in is theirs when the sign-in comes within this
    },
    // Liga hybrydy (league.js; the rules in ZASADY.md): monthly, its own points, no XP
    league: {
        evKmPts: 1,             // points per electric km
        plugPts: 10,            // the car you parked was plugged in before the next drive
        plugMinPct: 3,          // ...seen as the HV charge up by this much between the two trips
        chanceBelowPct: 80,     // a park counts as a chance to plug in only under this charge...
        minParkMin: 60,         // ...and when the car stood at least this long
        emptyPts: 15,           // left an empty battery (at or under emptyPct, not charged) to someone else...
        emptyPct: 15,
        emptyParkH: 6,          // ...after a park this long (overnight)
        usableKwh: 21,          // X5 xDrive45e: ~24 kWh gross, ~21 kWh usable [U]
        chargeLoss: 1.1,        // energy from the wall per kWh in the battery (charging losses)
        per100MinKm: 20,        // the cost per 100 km shows from this many km in the month
        fuelOk: [1, 120],       // KombiIF fluidLevelFuelTank, litres: a value outside is no value
        sleepGapMs: 600000,     // no car sample this long: the car slept, the charge / tank known before are dropped
    },
    // the cluster's indicator (kombi.js): one image layer on cluster-render's `panel` target (1920 x 720), at the bottom
    // of the cluster, centred [U]: the setting "Pozycja na zegarach" moves it up or
    // down on the car
    kombi: {
        appName: 'szs_ecoquest', klass: 'content', z: 92,
        x: 642, y: 600, w: 660, h: 96, baseline: 58, scale: 1.0,
        coastMinSec: 3,         // coasting shows once it lasted this long (the trip counts it from the same time)
        coastFullSec: 30,       // ...and its six segments are full after this long
        regenMinPct: 15,        // recuperation shows from this needle %
        holdMs: 2000,           // ...and stays this long once it ended
        evShowMs: 4000,         // a whole electric km: shown this long
        staleMs: 2000,          // no sample for this long: nothing shown
        hz: 5,                  // redraws a second at most
    },
    // the middle of the cluster (cluster-render's `map` target): where it lies on the 1920 x 720 panel, and what of ours goes
    // on it: over Waze's map (content, z 0), under what others put on top of that. A status older than staleMs is none;
    // nobody on the map for backMs: the indicator's place is the panel again (kombi.js: only where there is no better one)
    map: { x: 416, y: 120, w: 1088, h: 480, kombiZ: 5, staleMs: 4000, pollMs: 1000, backMs: 4000 },
    // the indicator on the head-up display (cluster-render target hud, 800 x 480): centred, in the lower half [U] where
    // it sits on the X5's HUD, to be checked on the car
    hud: { klass: 'content', z: 92, x: 160, y: 300, w: 480, h: 96, baseline: 58, scale: 1.0 },
    // the car's raw values (BMW scalings): value = raw x factor + offset; invalid = no value
    scaling: {
        ambient: { factor: 0.5, offset: -40, invalid: 255 },
        batteryTemp: { factor: 1, offset: -50, invalid: 255 },
    },
    needle: { holdMs: 30000 },  // the needle's last value counts this long without a new one (it may come only when it changes)
    checkpointMs: 30000,        // a trip under way is saved this often (the car may cut the power before the trip ends)
    statsLogMs: 300000,         // a status line in the log this often
    seasonGoal: 1000,           // season points (the month's XP) for the season badge
    themes: ['m_tricolour', 'ice', 'm_red', 'amber'],   // the kit's themes; the first is unlocked from the start
});
