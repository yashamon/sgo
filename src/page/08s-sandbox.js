  // ---------- the sandbox: undo and redo; a game against a bot taken into the sandbox, and resumed from it. Undo first
  // drops Black's held move, then takes back the last turn; the turns taken back wait on g.redo (the last one taken
  // back last) until a different turn is played. In a sandbox the replay bar's Play from here goes back to the turn on
  // view, the turns after it waiting on g.redo too. A game against a bot enters the sandbox at the position on view
  // (Sandbox, in the replay bar); g.from keeps what Resume needs: the bot, the saved game to continue (a game in
  // progress continues as itself; an ended game or a record as a new game) and the clock as it stood. A plain sandbox
  // offers the same against the opponent chosen in New game ----------
  function sandboxOK(g) { // a game against a bot, live or a record: Sandbox takes its position on view
    return !!g && !g.self && !g.puzzle && !g.online && !g.watch && !g.label && !g.scoring && !g.init && g.agent && g.agent.kind !== 'self';
  }
  function sandboxFrom() {
    var g = st.game; if (!sandboxOK(g)) return;
    var k = st.rv === null ? g.records.length : st.rv;
    if (g.clk) clockHold(g.clk);
    var from = { opp: g.agent.id, sid: g.live && !g.ended ? g.sid : null, clock: g.clk ? { key: g.clk.key, my: Math.round(g.clk.my) } : null, t: k };
    startGame(g.rule, g.agent.id, S.B, g.history.slice(0, k), null, g.size, { self: true, from: from, resumes: (g.resumes || []).filter(function (r) { return r <= k; }), cm: g.cm });
    toast('Sandbox: you play both sides. Resume continues the game against ' + from.opp + '.');
  }
  function resumeOpp(g) { return g.from ? g.from.opp : findAgent(g.rule, st.prefs.size === g.size ? st.prefs.opp : null, g.size).id; }
  function resumeOK(g) { return !!g && g.self && g.live && !g.init && !g.ended && !g.scoring && st.rv === null && !st.animating; }
  function sandboxResume() {
    var g = st.game; if (!resumeOK(g)) return;
    var f = g.from || { opp: resumeOpp(g), sid: null, clock: null };
    setPrefsFor(g.rule, g.size, f.opp);
    startGame(g.rule, f.opp, S.B, g.history.slice(), f.sid, g.size, { resumes: (g.resumes || []).slice(), clock: f.clock, cm: g.cm });
  }
  function undoOK(g) { return !!g && g.self && g.live && st.rv === null && !st.animating && (st.self0 !== null || g.records.length > 0); }
  function redoOK(g) { return !!g && g.self && g.live && st.rv === null && !st.animating && st.self0 === null && !g.ended && !g.scoring && !!(g.redo && g.redo.length); }
  // the sandbox game cut back to its first k turns (a count, an agreed end, the analysis beyond k go with them)
  function sandboxTo(g, k) {
    var res = (g.resumes || []).filter(function (r) { return r <= k; }), r = replay(g.rule, g.history.slice(0, k), res, g.init, g.cm);
    if (r.bad >= 0) return;
    g.history = g.history.slice(0, k); g.records = r.recs; g.h = r.h; g.resumes = res;
    g.view = { k: Array.from(r.h.k), s: Array.from(r.h.s), next: r.h.next, ended: r.h.ended };
    g.ended = r.h.ended; g.reason = r.recs.length ? r.recs[r.recs.length - 1].reason : ''; g.scoring = null; g.agreed = null; g.mate = r.recs.length && r.recs[r.recs.length - 1].mate || null;
    if (g.ana) Object.keys(g.ana).forEach(function (j) { if (+j > k) delete g.ana[j]; });
    resetTurn(); ana.side = 0; st.rv = null;
    if (g.ended && g.reason === 'pass') { g.ended = false; enterScoring('pass'); } // (back to a double pass that was not resumed: its count)
    save(); render();
  }
  function sandboxUndo() {
    var g = st.game; if (!undoOK(g)) return;
    if (st.self0 !== null) { st.self0 = null; st.sel = -1; ana.side = 0; render(); return; } // Black's held move first
    g.redo = g.redo || []; g.redo.push(g.history[g.history.length - 1].slice());
    sandboxTo(g, g.history.length - 1);
  }
  function sandboxRedo() {
    var g = st.game; if (!redoOK(g)) return;
    var t = g.redo.pop(), rec = playTurn(S, g.h, t[0], t[1], placeOf(g.rule), g.cm);
    rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: g.h.ended };
    st.sel = -1; ana.side = 0;
    applyTurn(g, rec);
  }
  // a turn played in the sandbox: the turn taken back next is followed when it is the same, else the turns taken back are dropped
  function sandboxPlayed(g, t) {
    var r = g.redo; if (!r || !r.length) return;
    var top = r[r.length - 1]; if (top[0] === t[0] && top[1] === t[1]) r.pop(); else g.redo = [];
  }
  function sandboxBack(k) { // Play from here, in a sandbox: back to the turn on view, the later turns waiting on redo
    var g = st.game; if (!g || !g.self || !g.live) return;
    g.redo = g.redo || []; for (var j = g.history.length - 1; j >= k; j--) g.redo.push(g.history[j].slice());
    sandboxTo(g, k);
  }
  function renderSandbox() {
    var g = st.game, bar = $('sandbar'), on = !!g && g.self && g.live; bar.hidden = !on;
    var sb = $('rp-sandbox'); sb.hidden = !sandboxOK(g); if (!sb.hidden) sb.title = 'Explore the position on view: you play both sides, with undo. Resume then continues the game against ' + g.agent.id + ' from there.';
    if (!on) return;
    $('sb-label').textContent = g.from ? 'Sandbox · from your game against ' + g.from.opp + (g.from.t ? ', after turn ' + g.from.t : '') : g.init ? 'Sandbox · from a set position' : 'Sandbox';
    $('sb-undo').disabled = !undoOK(g); $('sb-redo').disabled = !redoOK(g);
    var rs = $('sb-resume'); rs.hidden = !!g.init; rs.disabled = !resumeOK(g);
    rs.textContent = (g.from ? 'Resume against ' : 'Play against ') + resumeOpp(g);
    rs.title = g.from ? 'Continue your game against ' + g.from.opp + ' from this position' + (g.from.sid ? '' : ', as a new game') : 'A game against ' + resumeOpp(g) + ' (the opponent chosen in New game) from this position';
  }
