  // ---------- games ----------
  // the records of a list of turns, each with the display after it; bad = the first turn that cannot be played (or -1)
  // init: the stones a game starts from (a puzzle), { k, s }; cm: the game has checkmate (6.4)
  // nm: the turns are a sandbox's (noMate): the rules of the level, and no checkmate count. Without nm, turns that go on
  // after a checkmate are read as resumed there (auto: those turn counts): a sandbox's turns played on as a game
  function noMate(g) { return !!g && ((!!g.self && !g.demo) || !!g.nm); } // a sandbox, or the record of one: no checkmate (6.4). The demo is a game shown: with it
  function turnOf(g, m0, m1) { // a turn of game g on its engine game: its record
    return noMate(g) ? playTurn(S, g.h, m0, m1, placeOf(g.rule, g.cm) | (g.px || 0), 0) : playTurn(S, g.h, m0, m1, placeOf(g.rule) | (g.px || 0), g.cm);
  }
  function replay(rule, history, resumes, init, cm, px, nm) { // px: place flags beyond the rule's (a puzzle's: the clause and decoherence, without checkmate)
    var place = placeOf(rule) | (px || 0), h = S.newGame(), recs = [], auto = [];
    if (init) { h.k.set(init.k); h.s.set(init.s); }
    for (var u = 0; u < history.length; u++) {
      var t = history[u];
      if (h.ended && !nm && recs.length && recs[recs.length - 1].reason === 'mate') { h.ended = false; h.streak = 0; h.passes = 0; auto.push(u); } // (play went on after a checkmate)
      if (h.ended) return { recs: recs, h: h, bad: u, why: 'the game had already ended after turn ' + u };
      if (!t || t.length !== 2) return { recs: recs, h: h, bad: u, why: 'the turn cannot be read' };
      for (var j = 0; j < 2; j++) { var m = t[j];
        if (m !== -1 && !(Number.isInteger(m) && m >= 0 && m < N)) return { recs: recs, h: h, bad: u, why: 'a move is not a point of the board' };
        if (m !== -1 && h.k[m] !== 0) return { recs: recs, h: h, bad: u, why: (j ? 'White' : 'Black') + '’s ' + coord(m) + ' is already occupied' }; }
      var rec = nm ? playTurn(S, h, t[0], t[1], placeOf(rule, cm) | (px || 0), 0) : playTurn(S, h, t[0], t[1], place, cm);
      rec.after = { k: Array.from(h.k), s: Array.from(h.s), next: h.next, ended: h.ended };
      recs.push(rec);
      if (resumes && resumes.indexOf(u + 1) >= 0) { h.ended = false; h.streak = 0; h.passes = 0; } // play resumed after this turn
    }
    return { recs: recs, h: h, bad: -1, auto: auto };
  }
  // ex: { resumes: the turn counts after which play resumed (a count that ended in disagreement), agreed: { dead, margin } of
  // a game ended by agreement, cm: false for a game played before checkmate (6.4) came (a puzzle has none either) }
  function makeGame(rule, oppId, userColor, history, live, size, ex) {
    var size0 = NS; setSize(size || 9); ex = ex || {};
    var cm = ex.cm === undefined ? (ex.puzzle ? 0 : SITE_RULES) : ex.cm === true ? 1 : +ex.cm || 0; // (true: a game of an older page, at level 1)
    if (!SWITCHES && !(oppId === 'online' && live) && !ex.puzzle && !ex.px && !ex.init) cm = SITE_RULES; // the website plays the game's current rules only (an online game in progress goes by the level its two pages agreed on: 13-online.js lets in no other than the current one; its record, kept, is read as the others are, and so are a sandbox over it and Play from here)
    var r = replay(rule, history, ex.resumes, ex.init, cm, ex.px, !!(ex.self || ex.nm)); if (r.bad >= 0) { if (size0) setSize(size0); return null; } // (the board of before; a sandbox, or the record of one: no checkmate)
    var g = { id: ++st.seq, rule: rule, size: NS, h: r.h, agent: findAgent(rule, oppId, NS), userColor: userColor, aiColor: S.opp(userColor), history: history.slice(),
      records: r.recs, view: { k: Array.from(r.h.k), s: Array.from(r.h.s), next: r.h.next, ended: r.h.ended }, ended: r.h.ended,
      reason: r.recs.length ? r.recs[r.recs.length - 1].reason : '', live: live, resumes: (ex.resumes || []).concat(r.auto).sort(function (a, b) { return a - b; }), scoring: null, agreed: null, cm: cm,
      mate: r.recs.length && r.recs[r.recs.length - 1].mate || null };
    if (ex.agreed && ex.agreed.dead) { g.ended = true; g.reason = 'agreed'; g.agreed = { dead: ex.agreed.dead.slice(), margin: marginWith(g.view.k, ex.agreed.dead) }; }
    if (ex.time === 1 || ex.time === 2) { g.ended = true; g.reason = 'time'; g.tloser = ex.time; } // lost on time by that color
    if (ex.resign === 1 || ex.resign === 2) { g.ended = true; g.reason = 'resign'; g.tloser = ex.resign; } // given up by that color
    if (ex.nm) g.nm = true; // (the record of a sandbox)
    if (oppId === 'online') g.onl = true; // (an online game's record: kept as such, snapGame)
    g.px = ex.px || 0; g.disp = Number.isInteger(ex.disp) ? ex.disp : null; g.clk = null; g.init = ex.init ? { k: Array.from(ex.init.k), s: Array.from(ex.init.s), next: 1, ended: false } : null;
    return g;
  }
  function resetTurn() { if (((st.fga && st.fga.state === 'busy') || (st.coach && st.coach.state === 'busy')) && coach.w) coach.w.postMessage({ type: 'stop' }); // (the coach's search for a game or turn left: dropped)
    st.sel = -1; st.committed = null; st.aiReady = false; st.aiFrac = 0; st.animating = false; st.hover = -1; st.anim++; st.askLeft = ASK_MAX; st.coach = null; st.fga = null; st.tip = -1; st.self0 = null; st.penHold = false; }
  function startGame(rule, oppId, userColor, history, sid, size, ex) { // a live game against the opponent, continuing the given turns
    sandboxDrop(); // (a sandbox over a game: that game is the one left)
    if (net.g && net.g.ref && !net.g.ref.result && st.game && st.game.online && !st.game.ended) { net.g.rs = true; netPublish(); } // leaving a rated game gives it up
    net.seek = null; netLeave();
    var kept = makeGame(rule, oppId, userColor, history || [], true, size, ex);
    if (!kept) { sid = null; ex = ex ? { auto: ex.auto, self: ex.self, clock: ex.clock ? { key: ex.clock.key } : null } : ex; } // the turns could not be played: an empty game, which is another game (the saved one is not written over), with nothing of the old one (its clocks, the game a sandbox came from)
    st.game = kept || makeGame(rule, oppId, userColor, [], true, size);
    st.game.sid = sid || newId(); st.game.created = (sid && savedById(sid) && savedById(sid).created) || Date.now();
    st.game.auto = !!(ex && (ex.auto || ex.self || ex.puzzle)); // put up by the page itself, not asked for: zen mode does not begin in it (zenEnter); nor in a training game or a puzzle
    if (ex && ex.puzzle) { st.game.puzzle = ex.puzzle; st.game.agent = { id: 'White', kind: 'self', elo: null }; } // a puzzle: the user moves alone (08p-puzzles.js)
    if (ex && ex.self) { st.game.self = true; st.game.agent = { id: 'self', kind: 'self', elo: null }; ana.side = 0; if (ex.from) st.game.from = ex.from; } // training: the user plays both colors (from: a game against a bot taken into the sandbox, 08s-sandbox.js)
    resetTurn(); st.rv = null; $('record').hidden = true;
    var ck = ex && ex.clock, c0 = ck ? newClock(ck.key, !(ex && ex.self)) : null; // the clocks: they start when the first turn here is played
    if (c0 && !st.game.ended) { if (typeof ck.my === 'number' && ck.my > 0) c0.my = ck.my; if (ck.op === null) c0.op = null; else if (typeof ck.op === 'number' && ck.op > 0) c0.op = ck.op; st.game.clk = c0; }
    sendNew();
    var g0 = st.game; if (g0.ended && g0.reason === 'pass' && !g0.agreed) { if (g0.self) sandboxPassOn(g0); else { g0.ended = false; enterScoring('pass'); } } // saved during a count (a sandbox: play goes on)
    if (kept && g0.ended) persist(g0); // a game over as it is put up (a checkmate on its last turn: Play from here in a sandbox, or a kept game read under the current rules): your games say so
    save(); render();
  }
  function openRecord(rule, oppId, userColor, history, k, sid, size, label, ex) { // a loaded record, to step through; not played until "Play from here"
    if (onlineBusy()) { toast('Finish your own game first.'); return false; } // (it would leave the online game in progress)
    var g = makeGame(rule, oppId, userColor, history, false, size, ex); if (!g) return false;
    sandboxDrop();
    g.sid = sid || null; if (label) g.label = label;
    send({ type: 'stop' }); netLeave();
    st.game = g; resetTurn(); st.rv = typeof k === 'number' ? Math.max(0, Math.min(g.records.length, k)) : g.records.length;
    $('record').hidden = true; save(); render(); return true;
  }
  function prefColor() { return S.B; } // you are Black in every new game: the rules treat the colors alike, so the choice carried nothing
  // auto: the page puts the game up by itself (nothing to resume when it loads; an online game, a search or a game
  // watched was left). Such a game keeps the whole page: zen mode begins only in a game the user started or resumed.
  function startFromPrefs(auto) {
    var p = st.prefs;
    startGame(p.rule, prefOpp(p), prefColor(), [], null, p.size, { clock: { key: p.clock }, auto: auto === true });
  }
  // the sandbox of Training: self play. The user chooses Black's move, then White's; the turn is played here, with no
  // opponent. The AI assist (the analysis of 04-coach.js) shows the coach's moves for the side being chosen.
  function startTraining() { var p = st.prefs; startGame(p.rule, p.opp, S.B, [], null, p.size, { self: true }); }
  function selfCommit(m) {
    var g = st.game;
    if (st.self0 === null) { st.self0 = m; st.sel = -1; ana.side = 1; render(); return; } // Black's move is held
    var rec = turnOf(g, st.self0, m);
    rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: g.h.ended };
    sandboxPlayed(g, [st.self0, m]); st.self0 = null; st.penHold = false; ana.side = 0;
    applyTurn(g, rec);
  }
  function playFromHere() { // continue the game on view after the turn on view, against the selected opponent
    var g = st.game, k = st.rv === null ? g.records.length : st.rv;
    if (g.self && g.live) { sandboxBack(k); return; } // in the sandbox: back to that turn, the later ones kept for redo
    if (onlineBusy()) return; // (an online game in progress is not left for a bot: the button is not offered there)
    var oppId = findAgent(g.rule, st.prefs.rule === g.rule && st.prefs.size === g.size ? prefOpp(st.prefs) : g.agent.id, g.size).id;
    setPrefsFor(g.rule, g.size, oppId);
    startGame(g.rule, oppId, g.userColor, g.history.slice(0, k), null, g.size, { resumes: (g.resumes || []).filter(function (r) { return r <= k; }), clock: { key: st.prefs.clock }, cm: g.cm, disp: g.disp != null && g.disp <= k ? g.disp : null });
  }
  function choose(ch) {
    var p = st.prefs, g = realGame();
    if (ch.rule && ch.rule !== p.rule) { p.rule = ch.rule; p.opp = findAgent(p.rule, p.opp, p.size).id; }
    if (ch.size && ch.size !== p.size) { var from = findAgent(p.rule, p.opp, p.size); p.size = ch.size; p.opp = from.pnash ? agentsFor(p.rule, p.size)[0].id : findAgent(p.rule, p.opp, p.size).id; } // (a PNash bot: the new board's top one)
    if (ch.opp) p.opp = ch.opp;
    if (ch.sims) p.sims = ch.sims;
    if (ch.clock) p.clock = ch.clock;
    if (g && (!g.live || (g.online && !g.ended))) { save(); renderSetup(); renderReplay(); renderOnline(); return; } // a loaded record or an online game stays on view
    if (!g || g.ended || (g.history.length === 0 && st.committed === null)) startFromPrefs();
    else { save(); renderSetup(); if (g.loadErr && !g.loading) { sendNew(); render(); } } // the game's net did not come: a choice asks for it again
  }
  function canAct() { var g = st.game; return !!g && g.live && !g.watch && !g.ended && !g.scoring && st.committed === null && !st.animating && st.rv === null && !botsOn(g); }
  function clickPoint(i) {
    var g = st.game;
    if (g && g.demo) { demoEnd(); return; } // the demo ends: the visitor's own game (08d-demo.js)
    if (g && g.scoring && st.rv === null) { toggleDead(i); return; }
    if (g && g.puzzle && g.puzzle.P.kind === 'judge') { puzzleToggle(i); return; }
    if (g && g.puzzle && g.puzzle.L && st.rv === null && lessonClick(i)) return; // (a lesson: the suicide its step asks for, or a click while there is nothing to play)
    if (!canAct() || i < 0 || g.view.k[i]) return;
    if (bannedAt(g, g.self ? (st.self0 === null ? S.B : S.W) : g.puzzle ? S.B : g.userColor, i)) { toast('Suicide is not allowed (1.5): a stone at ' + coord(i) + ' would trap nothing, and its group would have no liberty.'); return; }
    if (st.sel === i || (st.prefs.oneclick && !trainOK(g))) commit(i); // one-click moves; assisted mode keeps the selection, which Ask coach reads
    else { st.sel = i; drawCurrent(); drawHover(); renderMsg(); renderCoach(); }
  }
  // the ban on suicide (rule 1.5; the engine's flag 1024, from level 5): a stone of color c at the empty i would be a suicide
  function bannedAt(g, c, i) { return !!g && i >= 0 && !!((placeOf(g.rule, g.cm) | (g.px || 0)) & 1024) && S.banned(g.view.k, c, i); }
  function commit(m) {
    var g = st.game; if (!canAct()) return;
    if (g.puzzle) { puzzleCommit(m); return; }
    if (g.self) { selfCommit(m); return; }
    st.committed = m; st.sel = -1;
    if (g.clk) clockMove(g.clk);
    if (g.online) netCommit(m); else send({ type: 'move', id: g.id, move: m });
    drawCurrent(); drawHover(); renderMsg(); renderCoach(); renderAI(); // (my move is in: what the opponent is doing shows)
  }

  // ---------- replay ----------
  function displayAt(k) { return k === 0 ? st.game.init || EMPTY_VIEW : st.game.records[k - 1].after; }
  // whether the game is over after k turns: its display says ended, and play did not go on there (a count resumed, a
  // sandbox where both passed: the record keeps the turn's own display, ended)
  function overAt(k) { return !!displayAt(k).ended && (st.game.resumes || []).indexOf(k) < 0; }
  // whether turn k (k >= 1) was a pseudo pass (6.3): a double pass, or a turn after which the board, stamps included, is
  // as it was before (engine/src/rules.rs, PASS2)
  function pseudoPass(k) {
    var r = st.game.records[k - 1], a = displayAt(k - 1), b = displayAt(k); if (!r) return false; if (r.m0 < 0 && r.m1 < 0) return true;
    for (var i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i] || (b.k[i] !== 0 && a.s[i] !== b.s[i])) return false;
    return true;
  }
  function shown() { return st.rv === null ? st.game.view : displayAt(st.rv); }
  function goto(k, step) { // show the display after turn k; step: animate a single step forward
    var g = st.game, n = g.records.length, prev = st.rv === null ? n : st.rv;
    k = Math.max(0, Math.min(n, k));
    st.anim++; st.animating = false; st.sel = -1; st.hover = -1; st.tip = -1;
    st.rv = g.live && k === n ? null : k; // the end of a live game is the live view
    if (step && k === prev + 1 && !noMotion()) { playAnim(g.records[k - 1], render); renderPanels(); }
    else render();
    saveSoon();
  }

