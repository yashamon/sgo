  // ---------- the demo: a visitor with nothing to resume sees a game played on the board, not a still one, on 11×11
  // (DEMO_SIZE) whatever the board of New game. On a desktop the top bot of 11×11 plays itself (g60 of the 11×11 line;
  // the bots of the sandbox, from the empty board), and a fixed game of g60 against itself is shown while its file
  // downloads; on a phone or a tablet the fixed game alone. A game over, another follows. The first click on the board
  // ends the demo: the visitor's own game, an empty board of New game's size. Nothing of it is saved. (window.SGO_DEMO:
  // false, no demo; 'fixed' or 'live' forces one: the tests) ----------
  var DEMO_SIZE = 11;
  var DEMO11 = 'J3 C3,C5 C9,B8 D6,D5 C8,B7 B9,B3 C7,B2 C2,J9 J9,H10 H10,E5 K8,G9 F2,H8 H8,J6 J6,K5 K5,H5 K7,J2 C4,B4 B4,B1 A3,E2 C1,E3 F3,E4 F4,F5 F5,E6 E6,C6 D7,B6 G7,E10 E10,F9 F7,K10 A5,H4 J11,E1 G11,H6 F11,H7 H7,G6 G6,L6 E8,D11 A2,K9 A1,K11 K11,L10 G2,H2 H2,F1 G1,G4 G4,J1 H3,H1 A8,G3 A9,L4 L4,G10 G10,F10 F8,E11 E9,H11 G8,F11 G11,J10 H9,H11 J8,J11 C11,G11 D10,B5 L9,A6 L11,K3 K3,A4 C10,A5 A5,A7 A7,L7 L7,K2 K6,D2 L5,L6 L6,D1 D4,D3 B2,L2 A10,pass L8,pass F6,pass A11,pass B11,pass J4,J5 K4,pass K4,L3 L3,J4 J4,pass B10,pass H3,F4 H3,pass D9,pass D8,pass K4,K1 K4,pass K4,G5 L1,pass G2,F2 F2,G1 G1,pass G2,K4 J7,pass H3,pass E7'; // g60 of the 11×11 line against itself under the game's rules, 100 simulations, the first 4 turns sampled: Black checkmates by 10 on turn 92
  var DEMO_STEP = window.SGO_DEMO_STEP || 1500, DEMO_REST = window.SGO_DEMO_REST || 8000; // ms: a turn of the fixed game; the pause before the next game (shorter in the tests)
  function demoMode() { // 'live', 'fixed', or '' for none
    var w = window.SGO_DEMO; if (w === false) return ''; if (w === 'fixed' || w === 'live') return w;
    var desk = false; try { desk = window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) {}
    return desk ? 'live' : 'fixed';
  }
  function demoStart() {
    var mode = demoMode(); if (!mode) return false;
    var p = st.prefs, size = DEMO_SIZE, a = findAgent(p.rule, null, size); // (the top bot of the side at the ladder's search: g60, not g60+)
    startGame(p.rule, p.opp, S.B, [], null, size, { self: true, auto: true });
    var g = st.game; g.demo = mode;
    if (mode === 'fixed') { demoFixed(g); return true; }
    if (a.kind !== 'net') { demoLive(g, a); return true; }
    var here = false, nb = netBytes(a.net); nb.then(function () { here = true; }, function () {});
    g.bots = { ids: [a.id, a.id], loading: true }; render();
    setTimeout(function () { // the file at hand (this browser has it): the bots play; else the fixed game meanwhile
      if (st.game !== g) return;
      if (here) demoLive(g, a); else { g.demo = 'fixed'; demoFixed(g); }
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
    }, function () { if (st.game === g && g.bots === run) { g.bots = null; g.demo = 'fixed'; demoFixed(g); } });
  }
  function demoFixed(g) { // the fixed game, a turn every DEMO_STEP ms once the last is shown
    var run = g.bots = { ids: ['g60', 'g60'], fixed: true }, turns = DEMO11.split(','), i = 0; g.demoIds = run.ids; render();
    (function next() {
      if (st.game !== g || g.bots !== run) return;
      if (st.animating) { setTimeout(next, 100); return; }
      if (i >= turns.length || g.ended) { g.bots = null; render(); demoAgain(g); return; }
      setTimeout(function () {
        if (st.game !== g || g.bots !== run || st.animating) { next(); return; }
        var t = turns[i++].split(' '), rec = playTurn(S, g.h, ptN(DEMO_SIZE, t[0]), ptN(DEMO_SIZE, t[1]), placeOf(g.rule), g.cm);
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
