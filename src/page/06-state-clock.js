  // ---------- state ----------
  // game: { id, rule, agent, userColor, aiColor, history, records (each with .after, the display after its turn), view,
  //         ended, reason, live }.  live = played against the opponent; a loaded record is not live until "Play from here".
  // rv: null = the live view; k = the replay view, the display after turn k (0 = the empty board).
  // the keys of zen mode's buttons, as the options hold them (comboOf): what the page starts with, and their names
  var KEYS = { kRules: 'Alt+W', kAsk: 'Alt+A', kSand: 'Alt+B' }, KEY_NAMES = { kRules: 'What the rules did', kAsk: 'Ask coach', kSand: 'Sandbox' };
  var st = { prefs: { rule: 'D', opp: '', sims: 100, color: 'black', size: 11, stamps: false, area: false, train: false, rated: false, cyan: false, oneclick: true, anim: false, sound: false, banner: true, zen: false, kRules: 'Alt+W', kAsk: 'Alt+A', kSand: 'Alt+B', clock: 'none', pv: 3, puz: {}, tut: {} }, game: null, zen: false, zenRules: false, firedOpen: false, firedKey: '', resol: null, resolNext: null, vs: 'bot', pm: 'find', seq: 0, askLeft: 2, coach: null, review: null,
    sel: -1, committed: null, aiReady: false, aiFrac: 0, animating: false, cursor: 40, kbd: false, hover: -1, rv: null, anim: 0, fga: null, fgav: null, tip: -1 }; // (fgav: the game whose analysis is on view, 04-coach.js; tip: the point whose top move a tap asked about)
  var EMPTY_VIEW = { k: new Array(N).fill(0), s: new Array(N).fill(0), next: 1, ended: false };
  function loadSaved() { try { var raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
  function snapGame() { var g = st.game; return g && !g.online && !g.puzzle && !g.over && !g.demo ? { rule: g.rule, opp: g.onl ? 'online' : g.agent.id, label: g.label || null, userColor: g.userColor, history: g.history.slice(), ended: g.ended, live: g.live, rv: st.rv, sid: g.sid || null, size: g.size, auto: g.auto ? 1 : 0, self: g.self ? 1 : 0, nm: g.nm ? 1 : 0, from: g.from || null,
    resumes: (g.resumes || []).slice(), agreed: g.agreed || null, clock: g.clk ? { key: g.clk.key, my: Math.round(g.clk.my), op: g.clk.op === null ? null : Math.round(g.clk.op) } : null, time: g.reason === 'time' ? g.tloser : 0, resign: g.reason === 'resign' ? g.tloser : 0, cm: +g.cm || 0, disp: g.disp == null ? null : g.disp } : null; }
  function save() { clearTimeout(saveT); try { localStorage.setItem(KEY, JSON.stringify({ prefs: st.prefs, game: snapGame() })); } catch (e) {} }
  var saveT = 0; function saveSoon() { clearTimeout(saveT); saveT = setTimeout(save, 250); } // while the replay slider is dragged: once, when it rests

  // ---------- the clock (a choice of a new game): each player has a bank of time and gains an increment with every
  // turn, as in online chess. Both clocks run from the start of a turn until that player's move is played (sealed,
  // online); a player out of time loses. Against a bot the bot's clock stops when it has chosen its move (the server's
  // 'ready'), and the bot keeps to a share of its time (the server's clock message). Online each browser measures its
  // own time and its opponent's (the online section). A clock: { key: 'minutes+seconds', base, inc (ms), my, op: the time
  // left at the start of the turn (op null: no opponent's clock, a game from before the bots had one), ts: when the turn
  // started (0: not running yet), mine, theirs:
  // the time left after this turn's move (null: not played yet), held: 0 while a count or the end of the game holds both clocks (null: running),
  // blind: this page slept or was off the network during the turn, so its measure of the opponent's time is not used,
  // vm: my time as shown once my move is played, until the turn is revealed (null: none yet) }
  var CLOCKS = ['none', '3+5', '5+5', '10+10', '20+15'], GRACE = 3000; // GRACE: what the network may add to an opponent's time
  function newClock(key, two) { // two: the opponent's clock too
    var m = /^(\d{1,3})\+(\d{1,3})$/.exec(key || ''); if (!m || !(+m[1] > 0)) return null;
    var base = +m[1] * 60000; return { key: key, base: base, inc: +m[2] * 1000, my: base, op: two ? base : null, ts: 0, mine: null, theirs: null, held: null };
  }
  function clockStart(c) { c.ts = Date.now(); c.mine = null; c.theirs = null; c.held = null; c.blind = false; c.vm = null; }
  function clockUsed(c) { return !c.ts ? 0 : c.held !== null ? c.held : Date.now() - c.ts; }
  function clockMine(c) { return c.mine !== null ? c.mine : c.my - clockUsed(c); }
  function clockTheirs(c) { return c.op === null ? null : c.theirs !== null ? c.theirs : c.op - clockUsed(c); }
  function clockMove(c) { if (c.ts && c.mine === null) c.mine = Math.max(0, c.my - clockUsed(c)); if (c.ts && c.vm == null && c.mine !== null) c.vm = c.mine; } // my move is played: my clock stops (vm: as this page measured it)
  function clockTurn(c) { // the turn is resolved: the increments, and the next turn starts
    if (!c.ts) return;
    c.my = Math.max(0, clockMine(c)) + c.inc; if (c.op !== null) c.op = Math.max(0, clockTheirs(c)) + c.inc;
    clockStart(c);
  }
  function clockHold(c) { // a count begins, or the game ends: both clocks are banked as they stand
    if (!c.ts || c.held !== null) return;
    c.hb = { my: c.my, op: c.op }; // the banks at the start of the turn (the server's stamps may correct the hold: netStamps)
    c.my = Math.max(0, clockMine(c)); if (c.op !== null) c.op = Math.max(0, clockTheirs(c)); c.mine = null; c.theirs = null; c.held = 0; c.vm = null;
  }
  function clockGo(c) { if (c.held !== null) { c.ts = Date.now(); c.held = null; c.hb = null; } } // play resumes: the turn is timed afresh
  function clockText(ms) {
    if (ms === null) return ''; ms = Math.max(0, ms);
    if (ms < 10000) return '0:0' + (Math.floor(ms / 100) / 10).toFixed(1);
    var sec = Math.ceil(ms / 1000); return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
  }
  function renderClocks() {
    var g = realGame(), c = g && g.clk, eb = $('clk-b'), ew = $('clk-w'); if (!eb || !ew) return;
    var mine = g.userColor === S.B ? eb : ew, theirs = g.userColor === S.B ? ew : eb;
    function put(el, ms, moved, base, kind) {
      var t = c && ms !== null ? clockText(ms) : ''; if (el.textContent !== t) el.textContent = t; if (el.getAttribute('data-clk') !== kind) el.setAttribute('data-clk', kind);
      el.hidden = !t; el.className = base + (t && ms < 20000 ? ' low' : '') + (t && c.ts && c.held === null && !moved && g.live && !g.ended ? ' run' : '');
    }
    // what the clocks show while a turn is played: mine stops at my move, at the figure this page measured; the
    // opponent's stays at its figure from the start of the turn, so it tells nothing of when its move is played. A
    // spectator's two clocks both stay so. When the turn is revealed (clockTurn), a count holds the clocks or the game
    // ends, they show the game's own figures (online: by the server's stamps). The flags go by the game's figures
    // (clockMine, clockTheirs)
    var turn = !!(c && c.ts && c.held === null && g.live && !g.ended), sw = turn && !!g.watch;
    var a = c ? (sw ? c.my : turn && c.vm != null ? c.vm : clockMine(c)) : null, am = c && (sw || c.mine !== null);
    var b = c ? (turn && c.op !== null ? c.op : clockTheirs(c)) : null, bm = c && (turn || c.theirs !== null);
    var km = g.watch ? 'x' : 'my', ko = g.watch ? 'x' : 'op'; // (the popup of each: clockPop)
    put(mine, a, am, 'clk', km); put(theirs, b, bm, 'clk', ko);
    // zen mode's own clocks, large, beside the board (fitZen places them): the opponent's above the user's, each with
    // its player's name and color at its right
    var zc = $('zenclock'), zm = $('zc-my'), zo = $('zc-op'), nm = $('zn-my'), no = $('zn-op'), kb = g.userColor === S.B, w = g.watch;
    var shape = function () { return zc.hidden + '|' + zc.className + '|' + zm.textContent.length + '|' + zo.textContent.length + '|' + nm.textContent + '|' + no.textContent; }, was = shape(); // (a longer figure is a wider clock)
    put(zm, a, am, 'zc', km); put(zo, b, bm, 'zc', ko); // (the two of the same size)
    var sn = w && w.short || ['Black', 'White'], my = w ? sn[kb ? 0 : 1] : 'You', op = w ? sn[kb ? 1 : 0] : g.self ? 'You' : oppName(g);
    if (nm.textContent !== my) nm.textContent = my; if (no.textContent !== op) no.textContent = op;
    nm.className = 'zn ' + (kb ? 'kb' : 'kw'); no.className = 'zn ' + (kb ? 'kw' : 'kb');
    // the same beside the board, a game in progress outside zen mode (body.focus, a wide window)
    put($('fc-myt'), a, am, 'zc', km); put($('fc-opt'), b, bm, 'zc', ko);
    var fm = $('fn-my'), fo = $('fn-op'); if (fm.textContent !== my) fm.textContent = my; if (fo.textContent !== op) fo.textContent = op;
    fm.className = nm.className; fo.className = no.className;
    zc.hidden = zm.hidden && zo.hidden; zc.className = 'zenclock' + (zc.className.indexOf(' span') >= 0 ? ' span' : '');
    if (st.zen && was !== shape()) fitZen();
  }
  // what a clock says on a mouse hover or a tap (14-input): [its name, lines..., a last line in small print]; kind: 'my',
  // 'op', or 'x' (a spectator's clock)
  function clockPop(kind) {
    var g = realGame(), c = g && g.clk; if (!c) return null;
    var m = c.base / 60000, s = c.inc / 1000, inc = m + (m === 1 ? ' minute' : ' minutes') + ' for the game, plus ' + s + (s === 1 ? ' second' : ' seconds') + ' after every turn.';
    var start = g.online || g.watch ? 'The clocks start when the opponent joins.' : 'The clocks start after the first turn.', out = 'A player out of time loses.';
    if (kind === 'x') return ['Clock ' + c.key, inc, 'Each clock shows its player’s time at the start of the turn. It stays still while the players choose.', 'When the moves are revealed, both show the time used.', out, start];
    if (kind === 'op') return [oppName(g) + '’s clock ' + c.key, inc, 'It shows their time at the start of the turn. It stays still while they choose.',
      'When the moves are revealed, it shows the time they used.'].concat(g.online ? [] : ['The bot keeps to a share of its time.']).concat([out, start]);
    return ['Your clock ' + c.key, inc, 'It runs from the start of a turn until you play your move. Then it stops.'].concat(g.online
      ? ['When the moves are revealed, it shows the game’s figure, by the server’s clock. Normally that is the same.'] : []).concat([out, start]);
  }
  // a game lost on time ('time') or given up ('resign'): g.tloser is the losing color. Online the loss or the claim
  // is published by the caller's fields (net.g.tl, net.g.tw, net.g.rs)
  function timeOver(loser) { lostBy('time', loser); }
  function lostBy(why, loser) {
    var g = st.game; if (!g || g.ended) return;
    var c = g.clk; if (c) { clockHold(c); if (why === 'time') { if (loser === g.userColor) c.my = 0; else if (c.op !== null) c.op = 0; } }
    g.scoring = null; g.ended = true; g.reason = why; g.tloser = loser; st.resignArm = 0;
    st.committed = null; st.sel = -1; st.aiReady = false; st.coach = null;
    if (g.online) { if (net.g) { net.g.finished = true; netPublish(); netSave(); } } else send({ type: 'stop' });
    save(); persist(g); render(); if (g.online) renderOnline();
  }
  function abortGame() { // a rated game given up before its first turn was complete: no result (the referee's call)
    var g = st.game; if (!g || g.ended) return;
    if (g.clk) clockHold(g.clk);
    g.scoring = null; g.ended = true; g.reason = 'abort'; st.resignArm = 0; st.committed = null; st.sel = -1; st.aiReady = false; st.coach = null;
    if (g.online && net.g) { net.g.finished = true; netPublish(); netSave(); }
    render(); if (g.online) renderOnline();
  }
  var tickAt = 0, wokeAt = 0, offAt = 0; // the last tick; when this page last woke (a hidden tab, a locked phone, a room rejoined); when it was last off the network
  function tickClock() { withReal(tickNow, true); } // (under a sandbox: the clock of the game underneath)
  function tickNow() { // five times a second: the clocks' text, and the flag
    var now = Date.now(), g = st.game, c = g && g.clk, off = navigator.onLine === false, woke = tickAt && now - tickAt > 1500;
    if (woke) wokeAt = now;
    if (off) offAt = now;
    if ((woke || off) && c && c.op !== null) c.blind = true;
    tickAt = now; if (!c) return;
    renderClocks();
    if (g.watch) return; // a game watched: its players and the server keep the time
    if (!g.live || g.ended || g.scoring || !c.ts || c.held !== null || now - wokeAt < 1000) return; // just back: what the opponent sent meanwhile is read first
    var used = clockUsed(c);
    if (c.mine === null && c.my - used <= 0) { if (g.online && net.g) net.g.tl = { k: g.records.length }; timeOver(g.userColor); }
    // the opponent's browser did not flag itself: the win is claimed here (not in a rated game: its referee keeps
    // the time and rules). Not while off the network, and not on a
    // blind turn against an absent opponent (its move may have been sealed in time, unseen)
    else if (g.online && net.g && !(net.g.ref && !net.g.ref.result) && net.here && !off && c.theirs === null && c.op - used < -GRACE && now - Math.max(wokeAt, offAt) > GRACE && (!c.blind || net.oppHere)) { net.g.tw = { k: g.records.length }; timeOver(g.aiColor); }
    else if (!g.online && !g.self && c.op !== null && c.theirs === null && c.op - used <= 0) timeOver(g.aiColor); // a bot out of time loses too
  }

