  // ---------- the demo: a visitor with nothing to resume sees a game played on the board, not a still one. On a
  // desktop the top bot of the board's side plays itself (g60 on 9×9; the bots of the sandbox, from the empty board),
  // and a fixed game of g60 against itself is shown while its file downloads; on a phone or a tablet the fixed game
  // alone. A game over, another follows. The first click on the board ends the demo: the visitor's own game, an empty
  // board. Nothing of it is saved. (window.SGO_DEMO: false, no demo; 'fixed' or 'live' forces one: the tests) ----------
  var DEMO9 = 'G7 C7,G3 G3,C3 C3,E2 E4,F2 F4,H4 D4,B2 D2,B4 B4,H2 H2,E8 E8,G6 C6,A3 G8,F8 H8,F7 H7,H6 H6,G5 J5,H5 F9,J7 C8,E3 G9,D3 J4,J8 J3,H3 F5,E6 G4,E7 F6,G1 D7,J2 E5,J6 D6,H1 J1,J2 J9,B9 H3,C9 J1,J2 J2,pass G2,D9 pass,pass F1,J8 pass,pass H9,E9 pass,pass F3,D8 pass,pass E7,A9 pass,pass G1,B8 pass,pass F8'; // g60 against itself on 9×9 under the game's rules, the first turns sampled: White checkmates by 11 on turn 45
  var DEMO_STEP = window.SGO_DEMO_STEP || 1500, DEMO_REST = window.SGO_DEMO_REST || 8000; // ms: a turn of the fixed game; the pause before the next game (shorter in the tests)
  function demoMode() { // 'live', 'fixed', or '' for none
    var w = window.SGO_DEMO; if (w === false) return ''; if (w === 'fixed' || w === 'live') return w;
    var desk = false; try { desk = window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) {}
    return desk ? 'live' : 'fixed';
  }
  function demoStart() {
    var mode = demoMode(); if (!mode) return false;
    var p = st.prefs, a = findAgent(p.rule, null, p.size), size = mode === 'live' ? p.size : 9; // (the top bot at the ladder's search: g60, not g60+)
    startGame(p.rule, p.opp, S.B, [], null, size, { self: true, auto: true });
    var g = st.game; g.demo = mode;
    if (mode === 'fixed') { demoFixed(g); return true; }
    if (a.kind !== 'net') { demoLive(g, a); return true; }
    var here = false, nb = netBytes(a.net); nb.then(function () { here = true; }, function () {});
    g.bots = { ids: [a.id, a.id], loading: true }; render();
    setTimeout(function () { // the file at hand (this browser has it): the bots play; else the fixed game meanwhile (9×9)
      if (st.game !== g) return;
      if (here || size !== 9) demoLive(g, a); else { g.demo = 'fixed'; demoFixed(g); }
    }, 400);
    return true;
  }
  function demoLive(g, a) {
    var run = g.bots = { ids: [a.id, a.id], loading: true }; g.demoIds = run.ids; render();
    botSpec(a).then(function (opp) {
      if (st.game !== g || g.bots !== run) return;
      run.loading = false;
      send({ type: 'new', id: g.id, rule: g.rule, size: g.size, aiColor: S.W, seed: seed32(), history: [], resumes: [], opp: opp, bots: [opp, opp], mate: +g.cm || 0 });
      render();
    }, function () { if (st.game === g && g.bots === run) { g.bots = null; if (g.size === 9) { g.demo = 'fixed'; demoFixed(g); } else render(); } });
  }
  function demoFixed(g) { // the fixed game, a turn every DEMO_STEP ms once the last is shown
    var run = g.bots = { ids: ['g60', 'g60'], fixed: true }, turns = DEMO9.split(','), i = 0; g.demoIds = run.ids; render();
    (function next() {
      if (st.game !== g || g.bots !== run) return;
      if (st.animating) { setTimeout(next, 100); return; }
      if (i >= turns.length || g.ended) { g.bots = null; render(); demoAgain(g); return; }
      setTimeout(function () {
        if (st.game !== g || g.bots !== run || st.animating) { next(); return; }
        var t = turns[i++].split(' '), rec = playTurn(S, g.h, ptN(9, t[0]), ptN(9, t[1]), placeOf(g.rule), g.cm);
        rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: g.h.ended };
        if (rec.after.ended) g.bots = null; // (the end: the board stays a while)
        applyTurn(g, rec);
        if (!g.bots) { demoAgain(g); return; }
        next();
      }, DEMO_STEP);
    })();
  }
  function demoAgain(g) { setTimeout(function () { if (st.game === g && g.demo && !g.bots) demoStart(); }, DEMO_REST); } // another game, if the visitor has done nothing
  function demoEnd() { // the visitor's own game: an empty board against the opponent of New game
    var g = st.game; if (!g || !g.demo) return;
    if (g.bots) { g.bots = null; send({ type: 'stop' }); }
    startFromPrefs(true);
  }
  function demoLine(g) {
    var b = g.bots, n = b ? b.ids[0] + ' against ' + b.ids[1] : '';
    return (b && b.loading ? 'Loading ' + b.ids[0] + '…' : g.ended ? resultText(g) : 'Turn ' + g.view.next + (n ? ' · ' + n : '')) + ' · click the board to play';
  }
