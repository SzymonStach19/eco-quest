'use strict';
// The Store icon (140 x 140): the Gold rank badge, finished, on a transparent background (the HMI's focus highlight
// shows around it, as on the kit's other icons). node tools/make_icon.js apps/szs_ecoquest/icon.png
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
const Module = require('module'), real = Module._resolveFilename;
Module._resolveFilename = function (req, parent) {
    if (/^\.\/kit\//.test(req)) return real.call(this, path.join(R, 'kit', 'runtime', req.slice(6)), parent);
    return real.apply(this, arguments);
};
const { Canvas } = require(path.join(R, 'kit', 'runtime', 'canvas'));
const B = require(path.join(R, 'apps', 'szs_ecoquest', 'badge'));
const P = require(path.join(R, 'apps', 'szs_ecoquest', 'pages'));
const cv = new Canvas(140, 140);
B.rankBadge(cv, 70, 72, 46, { tier: 3, xp: 1, gate: [1, 1, 1, 1], metal: P.METAL[3], mark: 'E', done: true }, P.look());
fs.writeFileSync(process.argv[2], cv.png());
