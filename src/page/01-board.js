// The page code. It runs once the engine is ready (the last lines of this file).
var ENGINE_BYTES = null; // engine.wasm, for the workers
function sgoMain() {
  'use strict';
  // the board side in view: S its engine, N its points, DS the spacing of the lines (viewBox 420, lines 50..370), SC the
  // drawing scale against 9x9
  var S = SGO, N = 81, NS = 9, DS = 40, M0 = 50, SC = 1, COLS = 'ABCDEFGHJKLMNOPQRST', KEY = 'sgo-arena-v1';
  var SIZES = [5, 7, 9, 11, 13, 19];
  var HOST = window.SGO_STANDALONE || null; // the standalone site (standalone.js): its own game server instead of claude.ai
  // The rules of a record or a kept game. The claude.ai artifact plays it under the rules it was played with (the
  // engine's switches by level, placeOf). The website plays the game's current rules only: every record and every game
  // kept in the browser or with the account is read under them. (window.SGO_SWITCHES: the tests choose.)
  var SWITCHES = window.SGO_SWITCHES != null ? !!window.SGO_SWITCHES : !HOST;
  function $(id) { return document.getElementById(id); }
  function coord(i) { return i < 0 ? 'pass' : COLS[i % NS] + (((i / NS) | 0) + 1); }
  function X(i) { return M0 + DS * (i % NS); }
  function Y(i) { return M0 + DS * (NS - 1 - ((i / NS) | 0)); }
  function fx(v) { return Math.round(v * 100) / 100; }
  function seed32() { return (Math.random() * 4294967296) >>> 0; }
  var HOSHI = { 5: [[2, 2]], 7: [[2, 2], [4, 2], [2, 4], [4, 4]], 9: [[2, 2], [6, 2], [2, 6], [6, 6], [4, 4]],
    11: [[3, 3], [7, 3], [3, 7], [7, 7], [5, 5]], 13: [[3, 3], [9, 3], [3, 9], [9, 9], [6, 6]],
    19: [[3, 3], [9, 3], [15, 3], [3, 9], [9, 9], [15, 9], [3, 15], [9, 15], [15, 15]] };
  var gridN = 0;
  function setSize(n) {
    if (SIZES.indexOf(n) < 0) n = 9;
    if (n !== NS || S.size !== n) {
      S = SGO.make(n); NS = n; N = n * n; DS = Math.min(320 / (n - 1), 64); M0 = (420 - DS * (n - 1)) / 2; SC = DS / 40;
      EMPTY_VIEW = { k: new Array(N).fill(0), s: new Array(N).fill(0), next: 1, ended: false };
      st.cursor = ((n / 2) | 0) * n + ((n / 2) | 0);
    }
    if (gridN !== n) drawGrid();
  }
  function drawGrid() {
    gridN = NS;
    var g = '', h = '', c = '', i, p, fs = NS >= 19 ? 9.5 : NS >= 13 ? 11 : 12, a = fx(M0), z = fx(M0 + DS * (NS - 1)), off = 18.4 * SC + 11;
    for (i = 1; i < NS - 1; i++) { p = fx(M0 + DS * i); g += '<line x1="' + a + '" y1="' + p + '" x2="' + z + '" y2="' + p + '"/><line x1="' + p + '" y1="' + a + '" x2="' + p + '" y2="' + z + '"/>'; }
    g += '<rect x="' + a + '" y="' + a + '" width="' + fx(z - a) + '" height="' + fx(z - a) + '"/>';
    HOSHI[NS].forEach(function (q) { h += '<circle cx="' + fx(M0 + DS * q[0]) + '" cy="' + fx(M0 + DS * (NS - 1 - q[1])) + '" r="' + (NS > 13 ? 2.6 : 3.4) + '"/>'; });
    for (i = 0; i < NS; i++) c += '<text x="' + fx(M0 + DS * i) + '" y="' + fx(z + off) + '" style="font-size:' + fs + 'px">' + COLS[i] + '</text><text x="' + fx(a - off) + '" y="' + fx(M0 + DS * (NS - 1 - i)) + '" style="font-size:' + fs + 'px">' + (i + 1) + '</text>';
    $('grid').innerHTML = g; $('hoshi').innerHTML = h; $('coords').innerHTML = c;
    $('board').setAttribute('aria-label', 'The ' + NS + ' by ' + NS + ' board. Arrow keys move the cursor, Enter plays the point (or selects it first, by the option), P passes.');
  }
  var reduceMotion = false;
  try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  function noMotion() { return reduceMotion || !st.prefs.anim; } // the game board does not animate: the system asks for less motion, or the Animation option is off (the default)

