// The fixed demo game (src/page/08d-demo.js, DEMO11) on the engine, at the level it is replayed with (DEMO_LEVEL):
//   node test/demo.node.cjs
// The record is a game that was played: every move goes to an empty point and none is a suicide the ban refuses, and
// the game ends on its last turn, by checkmate. (A record replayed at another level than it was played at goes on as
// another game: a move lands on a stone, and the board shown was never the game's.)
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..');
const load = (f, name) => new Function(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8') + '\nreturn ' + name + ';')();
const SGOW = load('engine_wasm.js', 'SGOW'), W = SGOW.createSync(fs.readFileSync(path.join(ROOT, 'src', 'wasm', 'engine.wasm')));
const SRV = new Function(fs.readFileSync(path.join(ROOT, 'src', 'server.js'), 'utf8') + '\nreturn { playTurn: playTurn, placeOf: placeOf };')();
const src = fs.readFileSync(path.join(ROOT, 'src', 'page', '08d-demo.js'), 'utf8');
const turns = /var DEMO11 = '([^']+)'/.exec(src)[1].split(','), level = +/var DEMO_LEVEL = (\d+)/.exec(src)[1], n = +/var DEMO_SIZE = (\d+)/.exec(src)[1];
const COLS = 'ABCDEFGHJKLMNOPQRST', pt = (c) => (c === 'pass' ? -1 : (+c.slice(1) - 1) * n + COLS.indexOf(c[0]));
const E = W.SGO.make(n), g = E.newGame(), bad = []; let end = null;
turns.forEach((t, i) => {
  if (g.ended) { bad.push('turn ' + (i + 1) + ' comes after the end of the game'); return; }
  const [a, b] = t.split(' ').map(pt);
  if ((a >= 0 && g.k[a]) || (b >= 0 && g.k[b])) bad.push('turn ' + (i + 1) + ' (' + t + ') plays a point that holds a stone');
  const rec = SRV.playTurn(E, g, a, b, SRV.placeOf('D', level), level);
  if (rec.banned) bad.push('turn ' + (i + 1) + ' (' + t + ') is a suicide the ban refuses');
  if (g.ended) end = { turn: i + 1, reason: rec.reason, margin: rec.mate ? rec.mate.margin : null };
});
if (!end || end.turn !== turns.length || end.reason !== 'mate') bad.push('the game does not end by checkmate on its last turn: ' + JSON.stringify(end));
if (bad.length) { console.log('FAIL  the fixed demo game at level ' + level + ':\n      ' + bad.join('\n      ')); process.exit(1); }
console.log('the fixed demo game replays at level ' + level + ': ' + turns.length + ' turns, checkmate by ' + Math.abs(end.margin));
