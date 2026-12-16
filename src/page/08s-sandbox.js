  // ---------- the sandbox: undo and redo; a game against a bot taken into the sandbox, and resumed from it. Undo first
  // drops Black's held move, then takes back the last turn; the turns taken back wait on g.redo (the last one taken
  // back last) until a different turn is played. In a sandbox the replay bar's Play from here goes back to the turn on
  // view, the turns after it waiting on g.redo too. A game against a bot enters the sandbox at the position on view
  // (Sandbox, in the replay bar); g.from keeps what Play from here (sb-resume) needs: the bot, the saved game to continue (a game in
  // progress continues as itself; an ended game or a record as a new game) and the clock as it stood. A plain sandbox
  // offers the same against the opponent chosen in New game ----------
  function sandboxOK(g) { // a game against a bot, live or a record: Sandbox takes its position on view
    return !!g && !g.self && !g.puzzle && !g.online && !g.watch && !g.label && !g.scoring && !g.init && g.agent && g.agent.kind !== 'self';
  }
  function sandboxFrom() {
    var g = st.game; if (overOK(g)) { sandboxOver(); return; }
    if (!sandboxOK(g)) return;
    var k = st.rv === null ? g.records.length : st.rv;
    if (g.clk) clockHold(g.clk);
    var from = { opp: g.agent.id, uc: g.userColor, disp: g.disp != null && g.disp <= k ? g.disp : null, sid: g.live && !g.ended ? g.sid : null, clock: g.clk ? { key: g.clk.key, my: Math.round(g.clk.my), op: g.clk.op === null ? null : Math.round(g.clk.op) } : null, t: k, zen: st.zen,
      back: g.sid && savedById(g.sid) ? { sid: g.sid, live: !!(g.live && !g.ended) } : null }; // Back: the game as it was, from the saved games
    startGame(g.rule, g.agent.id, S.B, g.history.slice(0, k), null, g.size, { self: true, from: from, resumes: (g.resumes || []).filter(function (r) { return r <= k; }), cm: g.cm });
    toast('Sandbox: you play both sides. Play from here continues the game against ' + from.opp + '.');
  }
  function resumeOpp(g) { return g.from ? g.from.opp : findAgent(g.rule, st.prefs.size === g.size ? prefOpp(st.prefs) : null, g.size).id; }
  function resumeOK(g) { return !!g && g.self && g.live && !g.init && !g.ended && !g.scoring && st.rv === null && !st.animating && !botsOn(g); }
  function sandboxResume() {
    var g = st.game; if (!resumeOK(g)) return;
    var f = g.from || { opp: resumeOpp(g), sid: null, clock: null };
    setPrefsFor(g.rule, g.size, f.opp);
    var disp = g.disp != null ? g.disp : f.disp != null ? f.disp : null; // (the game's disputed count, carried through the sandbox)
    startGame(g.rule, f.opp, f.uc === S.W ? S.W : S.B, g.history.slice(), f.sid, g.size, { resumes: (g.resumes || []).slice(), clock: f.clock, cm: g.cm, disp: disp != null && disp <= g.history.length ? disp : null });
    if (f.zen && zenOk()) setZen(true); // (entered from zen mode)
  }
  function sandboxSize() { // a plain sandbox on another board: an empty one (the board becomes the one chosen in New game too)
    var g = st.game, n = +$('sb-size').value; if (!g || !g.self || g.from || st.real || g.init || n === g.size || botsOn(g)) return;
    var p = st.prefs, from = findAgent(p.rule, p.opp, p.size); p.size = n; p.opp = from.pnash ? agentsFor(p.rule, n)[0].id : findAgent(p.rule, p.opp, n).id; // (a PNash bot: the new board's top one)
    startGame(p.rule, p.opp, S.B, [], null, n, { self: true });
  }
  // (st.penHold: Black's pass held by the drawing of white stones)
  function undoOK(g) { return !!g && g.self && g.live && !g.demo && st.rv === null && !st.animating && (st.self0 !== null || g.records.length > 0); }
  function redoOK(g) { return !!g && g.self && g.live && !g.demo && st.rv === null && !st.animating && st.self0 === null && !g.ended && !g.scoring && !!(g.redo && g.redo.length); }
  // the sandbox game cut back to its first k turns (a count, an agreed end, the analysis beyond k go with them)
  function sandboxTo(g, k) {
    botsOff(g, null, true); // (the bots stop: their turns after k wait on redo, as any)
    var res = (g.resumes || []).filter(function (r) { return r <= k; }), r = replay(g.rule, g.history.slice(0, k), res, g.init, g.cm, g.px, noMate(g));
    if (r.bad >= 0) return;
    g.history = g.history.slice(0, k); g.records = r.recs; g.h = r.h; g.resumes = res;
    g.view = { k: Array.from(r.h.k), s: Array.from(r.h.s), next: r.h.next, ended: r.h.ended };
    g.ended = r.h.ended; g.reason = r.recs.length ? r.recs[r.recs.length - 1].reason : ''; g.scoring = null; g.agreed = null; g.mate = r.recs.length && r.recs[r.recs.length - 1].mate || null;
    if (g.ana) Object.keys(g.ana).forEach(function (j) { if (+j > k) delete g.ana[j]; }); fgaCut(g, k);
    resetTurn(); ana.side = 0; st.rv = null;
    if (g.ended && g.reason === 'pass') sandboxPassOn(g); // (back to a double pass that was not resumed: play goes on after it)
    save(); render();
  }
  function sandboxUndo() {
    var g = st.game; if (!undoOK(g)) return;
    if (st.self0 !== null && !st.penHold) { st.self0 = null; st.sel = -1; ana.side = 0; render(); return; } // Black's held move first
    if (!g.history.length) { st.self0 = null; st.penHold = false; st.sel = -1; ana.side = 0; render(); return; } // (a held pass and no turn to take back)
    var pen = st.penHold; // (drawing white stones: Black's pass is held by the drawing itself, and stays)
    g.redo = g.redo || []; g.redo.push(g.history[g.history.length - 1].slice());
    sandboxTo(g, g.history.length - 1);
    if (pen && drawOK()) { st.self0 = -1; st.penHold = true; ana.side = 1; render(); }
  }
  function sandboxRedo() {
    var g = st.game; if (!redoOK(g)) return;
    botsOff(g, null, true);
    var t = g.redo.pop(), rec = turnOf(g, t[0], t[1]);
    rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: g.h.ended };
    st.sel = -1; ana.side = 0;
    applyTurn(g, rec);
  }
  // in a sandbox both passing opens no count (End game does): play goes on after the turn, as after a count resumed
  function sandboxPassOn(g) {
    var k = g.history.length; g.resumes = g.resumes || []; if (g.resumes.indexOf(k) < 0) g.resumes.push(k);
    g.ended = false; g.view = { k: g.view.k, s: g.view.s, next: g.view.next, ended: false };
    if (g.h) { g.h.ended = false; g.h.streak = 0; g.h.passes = 0; }
  }
  // a turn played in the sandbox: the turn taken back next is followed when it is the same, else the turns taken back are dropped
  function sandboxPlayed(g, t) {
    var r = g.redo; if (!r || !r.length) return;
    var top = r[r.length - 1]; if (top[0] === t[0] && top[1] === t[1]) r.pop(); else g.redo = [];
  }
  function sandboxBack(k) { // Play from here, in a sandbox: back to the turn on view, the later turns waiting on redo
    var g = st.game; if (!g || !g.self || !g.live) return;
    if (g.demo) { demoEnd(); return; } // (the demo: the visitor's own game)
    g.redo = g.redo || []; for (var j = g.history.length - 1; j >= k; j--) g.redo.push(g.history[j].slice());
    sandboxTo(g, k);
  }
  function renderSandbox() {
    var g = st.game, bar = $('sandbar'), on = !!(g && g.self && g.live && !g.demo); bar.hidden = !on; document.body.classList.toggle('drawing', on); // (a drag on a touch screen draws, it does not scroll)
    var sb = $('rp-sandbox'), over = overOK(g); sb.hidden = !(sandboxOK(g) || over); $('zen-sandbox').hidden = sb.hidden;
    var kb = ' (' + st.prefs.kSand + ')';
    if (!sb.hidden) sb.title = (over ? 'Explore the position on view: you play both sides, with undo. ' + (g.online && !g.watch && g.live && !g.ended ? 'The game goes on meanwhile: exit the sandbox to make your move.' : 'Exit sandbox then returns to ' + (g.puzzle ? (g.puzzle.L ? 'the lesson.' : 'the puzzle.') : 'the game.'))
      : 'Explore the position on view: you play both sides, with undo. Play from here then continues the game against ' + g.agent.id + '.') + kb;
    if (!on) return;
    var r = st.real, bk = $('sb-back');
    $('sb-label').textContent = r ? overLabel(r) : g.from ? 'Sandbox · from your game against ' + g.from.opp + (g.from.t ? ', after turn ' + g.from.t : '') : g.init ? 'Sandbox · from a set position' : 'Sandbox';
    bk.hidden = !(r || (g.from && g.from.back));
    bk.title = (r ? 'Back to ' + (r.kind === 'puzzle' ? (r.ctx.game.puzzle.L ? 'the lesson' : 'the puzzle') : 'the game') + ', as it stands now' : 'Back to your game against ' + (g.from ? g.from.opp : '') + ', as it was') + kb;
    $('sb-undo').disabled = !undoOK(g); $('sb-redo').disabled = !redoOK(g);
    renderBots(g);
    var szl = $('sb-size-l'), sz = $('sb-size'); szl.hidden = !!(g.from || r || g.init); // (a plain sandbox: a sandbox from a game keeps its board)
    if (!sz.options.length) sz.innerHTML = SIZES.map(function (n) { return '<option value="' + n + '">' + n + '×' + n + '</option>'; }).join('');
    if (!szl.hidden) { sz.value = String(g.size); sz.disabled = botsOn(g); }
    var rs = $('sb-resume'); rs.hidden = !!g.init || !!r; rs.disabled = !resumeOK(g);
    rs.textContent = g.from ? 'Play from here' : 'Play against ' + resumeOpp(g); // (from a game against a bot: that bot, named in the title)
    rs.title = g.from ? 'Continue your game against ' + g.from.opp + ' from this position' + (g.from.sid ? '' : ', as a new game') : 'A game against ' + resumeOpp(g) + ' (the opponent chosen in New game) from this position';
  }

  // ---------- a sandbox over a game that goes on: an online game, a game watched, a puzzle, a record. The game stays
  // as it is underneath (st.real: its context, the fields of st that belong to the game on view): its opponent's moves,
  // its clock and its count are handled there (withReal), and Back returns to it as it stands now. Nothing of the
  // sandbox is kept (Exit sandbox). A game against a bot takes the sandbox above instead, which Play from here continues. ----------
  var CTX = ['game', 'committed', 'aiReady', 'aiFrac', 'animating', 'sel', 'hover', 'rv', 'self0', 'coach', 'fga', 'fgav', 'askLeft']; // (fgav: the game analysis on view stays the game's: Exit sandbox comes back to it)
  function ctxSave() { var c = {}; CTX.forEach(function (f) { c[f] = st[f]; }); return c; }
  function ctxLoad(c) { CTX.forEach(function (f) { st[f] = c[f]; }); }
  function realGame() { return st.real ? st.real.ctx.game : st.game; } // the game underneath a sandbox, else the game on view
  function overOK(g) { return !!g && !st.real && !g.self && !g.scoring && !sandboxOK(g) && !!g.records; }
  // f works on the game underneath: the sandbox steps aside meanwhile, and comes back after it (drawn again, unless
  // quiet and nothing happened to the game). What happened is said in the sandbox's bar.
  function withReal(f, quiet) {
    var r = st.real; if (!r) return f();
    var sb = ctxSave(); ctxLoad(r.ctx);
    var g = st.game, k = g.records.length, ended = g.ended, sc = !!g.scoring, anim0 = st.anim;
    try { return f(); } finally {
      if (st.real === r) { // (f may have left the sandbox itself: a new game, a puzzle, a record)
        // an animation f started for the game underneath stops (it is not on view), and so does the sandbox's own,
        // which it cut off; when f animated nothing, the sandbox's animation goes on (f runs five times a second)
        var cut = st.anim !== anim0; r.ctx = ctxSave(); r.ctx.animating = false; ctxLoad(sb); if (cut) { st.anim++; st.animating = false; }
        var g2 = r.ctx.game, moved = g2 !== g || g2.records.length !== k || g2.ended !== ended || !!g2.scoring !== sc;
        if (moved) r.news = g2.ended ? 'The game has ended.' : g2.scoring ? 'A count has begun: exit the sandbox.' : 'Turn ' + g2.records.length + ' has been played: exit the sandbox to make your move.';
        if (moved || !quiet) render();
      }
    }
  }
  function overLabel(r) {
    var g = r.ctx.game, at = r.t ? ', after turn ' + r.t : '';
    if (r.kind === 'puzzle') return 'Sandbox · from ' + (g.puzzle.L ? 'lesson ' : 'puzzle ') + (g.puzzle.i + 1) + at + (r.note ? ': ' + r.note : '');
    if (r.kind === 'watch') return 'Sandbox · from the game you watch' + at + '. It goes on meanwhile.';
    if (r.kind === 'online') return 'Sandbox · from your online game' + at + '. ' + (r.news || (g.ended ? 'It has ended.' : 'It goes on meanwhile: exit the sandbox to make your move.'));
    return 'Sandbox · from the game on view' + at;
  }
  function sandboxOver(extra, note) { // the position on view, and the turns `extra` after it
    var g = st.game; if (!overOK(g)) return null;
    var k = st.rv === null ? g.records.length : st.rv, res = (g.resumes || []).filter(function (r) { return r <= k; });
    if (k > 0 && displayAt(k).ended) res.push(k); // the sandbox goes on after the end of a game
    var sb = makeGame(g.rule, 'self', S.B, g.history.slice(0, k).concat(extra || []), true, g.size, { init: g.init, px: g.px, resumes: res, cm: g.cm, nm: true, disp: g.disp != null && g.disp <= k ? g.disp : null });
    if (!sb) return null;
    sb.self = true; sb.over = true; sb.auto = true; sb.agent = { id: 'self', kind: 'self', elo: null };
    if (sb.ended && !extra) { sb.ended = false; sb.h.ended = false; sb.h.streak = 0; sb.h.passes = 0; sb.view = { k: sb.view.k, s: sb.view.s, next: sb.view.next, ended: false }; }
    fgaStop(); // (an analysis under way stops: the coach is the sandbox's now; what it found stays, and Continue goes on)
    st.real = { ctx: ctxSave(), sb: sb, t: k, note: note || '', news: '', zen: st.zen, kind: g.puzzle ? 'puzzle' : g.watch ? 'watch' : g.online && g.live ? 'online' : 'record' };
    st.game = sb; resetTurn(); st.rv = null; ana.side = 0; $('record').hidden = true;
    render(); return sb;
  }
  function sandboxDrop() { // the sandbox goes, the game underneath is on view again (not drawn: the caller goes on)
    var r = st.real; if (!r) return;
    botsOff(r.sb, null, true);
    if (st.game === r.sb) { fgaStop(); ctxLoad(r.ctx); } // (inside withReal the game underneath is on view already; an analysis of the sandbox under way stops with it)
    st.real = null; st.anim++; st.animating = false;
  }
  function sandboxKey() { // the options' key of the sandbox: out of the sandbox when Exit sandbox is offered, else into one
    var g = st.game; if (!g || st.animating) return;
    if (st.real || (g.self && g.live && g.from && g.from.back)) sandboxLeave();
    else if (sandboxOK(g) || overOK(g)) sandboxFrom();
  }
  function sandboxLeave() { // Back: the game as it stands now
    var g = st.game;
    if (st.real) { var z = st.real.zen; sandboxDrop(); st.rv = null; st.sel = -1; render(); if (z && zenOk()) setZen(true); return; } // (entered from zen mode: back to it)
    var b = g && g.from && g.from.back; if (!b) return;
    if (savedById(b.sid)) { openSaved(b.sid, b.live ? 'resume' : null); if (g.from.zen && zenOk()) setZen(true); }
  }

  // ---------- drawing in the sandbox: stones of one color, the other passing. Shift+click places one, of the color
  // being chosen (Black; White once Black's move or pass is held), and that color stays for the next click: after a
  // white stone Black's pass is held. A drag with the button down lays such a stone on every point the pointer crosses
  // (the points between two readings filled in along the grid). Each stone is a turn of the sandbox: undo takes it back ----------
  function drawOK() { var g = st.game; return !!g && g.self && g.live && !g.demo && !g.ended && !g.scoring && st.rv === null && !botsOn(g); }
  function penColor() { return st.self0 === null ? S.B : S.W; }
  function drawStone(i, c) {
    var g = st.game; if (!drawOK() || i < 0 || g.view.k[i] || bannedAt(g, c, i)) return false; // (a suicide under the ban: not laid)
    var m0 = c === S.B ? i : -1, m1 = c === S.B ? -1 : i;
    var rec = turnOf(g, m0, m1);
    rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: g.h.ended };
    sandboxPlayed(g, [m0, m1]); st.sel = -1;
    applyTurn(g, rec);
    st.anim++; st.animating = false; // (no animation: the stones follow the pointer)
    st.self0 = c === S.B ? null : -1; st.penHold = c !== S.B; ana.side = c === S.B ? 0 : 1; // the color stays
    render(); return true;
  }
  function gridLine(a, b) { // the points from a (not included) to b, a step at a time
    var n = NS, x = a % n, y = (a / n) | 0, x1 = b % n, y1 = (b / n) | 0, dx = Math.abs(x1 - x), dy = Math.abs(y1 - y), sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1, err = dx - dy, out = [];
    while (x !== x1 || y !== y1) { var e2 = 2 * err; if (e2 > -dy) { err -= dy; x += sx; } if (e2 < dx) { err += dx; y += sy; } out.push(y * n + x); }
    return out;
  }

  // ---------- bots play from here: in a sandbox one bot plays both colors on from the position, a turn at a time (the
  // game server plays both: 'new' with bots, then 'next' for each turn once the last one is shown; one bot, so one net
  // is loaded, not two swapped every move). By default the top bot of the board side (the first of its list).
  // Their turns are turns of the sandbox (undo takes them back). They stop at the end of the game by its rules
  // (checkmate, two pseudo passes in a row, a full board), or with Stop bots, Undo, Redo, Back to this turn. The
  // checkmate is their game's (the game server counts it on the turns they play, not on the turns before): the sandbox
  // itself counts none (noMate) and goes on after it ----------
  var BOT_PAUSE = 400, botPick = {}; // BOT_PAUSE: ms between a turn shown and the next asked for; botPick: the bot chosen, by board side (this visit)
  function botsOn(g) { return !!(g && g.bots); }
  function botIds(g) { // the bot chosen for this board side, else the top one: it plays both colors (one net loaded, not two)
    var list = agentsFor(g.rule, g.size), p = botPick[g.size], id = list[0].id;
    for (var i = 0; i < list.length; i++) if (list[i].id === p) id = p;
    return [id, id];
  }
  function botsStartOK(g) { return !!g && g.self && g.live && !overLive() && !g.ended && !g.scoring && st.rv === null && !st.animating && !botsOn(g); }
  function botSpec(a) { // what the game server needs to play agent a
    if (a.kind !== 'net') return Promise.resolve({ kind: 'mc', budget: a.budget });
    return netBytes(a.net).then(function (bytes) { return { kind: 'net', name: a.net, bytes: bytes, sims: a.sims || 100, gpu: GPU.ok, rm: a.rm || false }; }); // (rm: a PNash bot's mixed play)
  }
  var botsSeq = 0;
  function botsStart() {
    var g = st.game; if (!botsStartOK(g)) return;
    var ids = botIds(g), a = ids.map(function (id) { return findAgent(g.rule, id, g.size); }), run = g.bots = { ids: [a[0].id, a[1].id], loading: true, id: g.id + '#' + (++botsSeq) }; // (id: the server's game for this run alone: a turn of a run stopped since is not taken)
    st.self0 = null; st.penHold = false; st.sel = -1; ana.side = 0;
    render();
    var nets = a.some(function (x) { return x.kind === 'net'; });
    var probe = nets ? Promise.race([gpuProbe(), new Promise(function (r) { setTimeout(function () { r(false); }, 6000); })]) : Promise.resolve(false);
    probe.then(function () { return Promise.all(a.map(botSpec)); }).then(function (opps) {
      if (st.game !== g || g.bots !== run) return;
      run.loading = false;
      send({ type: 'new', id: run.id, rule: g.rule, size: g.size, aiColor: S.W, seed: seed32(), history: g.history, resumes: g.resumes || [], opp: opps[1], bots: opps, mate: +g.cm || 0, nmh: noMate(g) ? 1 : 0, init: g.init ? { k: g.init.k, s: g.init.s } : null, px: g.px || 0 });
      render();
    }, function (e) { if (g.bots === run) botsOff(g, 'A bot could not be downloaded (' + (e && e.message || 'network') + ').'); });
  }
  function botsOff(g, why, quiet) { // the bots stop (why: said in a toast); their turns stay
    if (!g || !g.bots) return;
    g.bots = null; send({ type: 'stop' });
    if (why) toast(why);
    if (!quiet && st.game === g) render();
  }
  var BOTS_END = { mate: 'checkmate', pass: 'two pseudo passes in a row', still: 'two pseudo passes in a row', full: 'the board is full', cap: 'the turn limit' };
  function botsMsg(g, m) { // a message of the game server while the bots play
    var run = g.bots;
    if (m.type === 'error') { botsOff(g, 'A bot stopped: ' + m.message); return; }
    if (m.type !== 'turn') return;
    var t = [m.rec.m0, m.rec.m1], rec = turnOf(g, t[0], t[1]); // (the same turn on the page's game: its engine is the server's)
    rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: g.h.ended };
    sandboxPlayed(g, t);
    var end = rec.after.ended ? BOTS_END[rec.reason] || 'the end of the game' : null;
    // the bots' own game has checkmate (6.4): they stop at it. The sandbox counts none, and goes on
    if (!end && m.rec.reason === 'mate') end = 'checkmate. ' + (m.rec.mate && m.rec.mate.by === S.W ? 'White' : 'Black') + ' wins by his count. The sandbox goes on';
    if (end) g.bots = null; // (the server's game has ended: nothing to stop)
    applyTurn(g, rec);
    if (end) { if (g.demo) demoAgain(g); else toast('The bots stopped: ' + end + '.'); return; } // (the demo: another game after a while, 08d-demo.js)
    (function next() { // the next turn, once this one is shown (the demo waits in a hidden tab: its searches cost the visitor's device)
      if (st.game !== g || g.bots !== run) return;
      if (g.demo && document.hidden) { setTimeout(next, 1000); return; }
      if (st.animating) { setTimeout(next, 100); return; }
      setTimeout(function () { if (st.game === g && g.bots === run) send({ type: 'next', id: run.id || g.id }); }, BOT_PAUSE);
    })();
  }
  function botsLine(g) {
    var b = g.bots;
    return 'Turn ' + g.view.next + ' · ' + (b.loading ? 'loading the bot…' : b.ids[0] + ' is choosing for both colors');
  }
  function renderBots(g) {
    var on = botsOn(g), list = agentsFor(g.rule, g.size), ids = on ? g.bots.ids : botIds(g), opts = list.map(function (a) { return a.id; }).join(',');
    var sel = $('sb-bot');
    if (sel.getAttribute('data-opts') !== opts) {
      sel.innerHTML = list.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.id) + (a.elo ? ' · ' + a.elo : '') + '</option>'; }).join('');
      sel.setAttribute('data-opts', opts);
    }
    sel.value = ids[0]; sel.disabled = on;
    var bb = $('sb-bots');
    bb.textContent = on ? 'Stop bots' : 'Bots play from here'; bb.disabled = !on && !botsStartOK(g);
    bb.title = on ? 'Stop the bot: the turns it played stay, and Undo takes them back' : 'The bot chosen plays both colors on from this position, a turn at a time, until the game ends or you stop it';
  }
  function botsPick() { var g = st.game; if (!g || botsOn(g)) return; botPick[g.size] = $('sb-bot').value; }
  function botsToggle() { var g = st.game; if (botsOn(g)) botsOff(g); else botsStart(); }
