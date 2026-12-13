  // ---------- the demo: a visitor with nothing to resume sees a game played on the board, not a still one, on 11×11
  // (DEMO_SIZE) whatever the board of New game. On a desktop the 11×11 PNash bot plays itself (DEMO_BOT: its move drawn
  // from its double oracle's mix, as in the sandbox, from the empty board), and a fixed game of it against itself is shown while its file
  // downloads; on a phone or a tablet the fixed game alone. A game over, another follows. The first click on the board
  // ends the demo: the visitor's own game, an empty board of New game's size. Nothing of it is saved. (window.SGO_DEMO:
  // false, no demo; 'fixed' or 'live' forces one: the tests) ----------
  var DEMO_SIZE = 11, DEMO_BOT = 'g40 PNash';
  var DEMO11 = 'J3 J3,H2 K4,K2 K2,H4 H4,C3 C9,F3 B6,D10 D4,C4 D3,C2 D5,D2 D2,C10 C5,B4 B4,B10 D9,B9 E9,E10 E10,B8 F9,K9 J8,K8 J9,K7 J7,K10 J10,K6 J6,F5 B7,K5 K5,C8 F4,G4 G4,E4 F2,G3 E3,F6 K11,L4 C1,L3 B5,B2 B1,G2 G9,A2 F1,A4 E1,C7 A5,F11 J5,L6 J4,E6 K3,L5 L2,L1 L10,L2 K1,D7 D6,E7 A7,G1 J11,E5 E2,C6 G6,A8 G5,G7 A3,F7 G8,H7 H6,L9 H8,A1 G11,B3 F10,D1 E11,A6 C1,B1 L8,J2 J2,J1 L7,H1 H1,D11 F2,E3 F1,E2 D3'; // g40 PNash against itself under the game's rules, as the site plays it (100 simulations, the double oracle's mix): Black checkmates by 3 on turn 62
  var DEMO_LEVEL = 5; // the level of the site's rules the fixed game replays at as it was played (recorded at level 3; the same game at levels 3 to 5, another one from level 6: test/demo.node.cjs)
  var DEMO_STEP = window.SGO_DEMO_STEP || 1500, DEMO_REST = window.SGO_DEMO_REST || 8000; // ms: a turn of the fixed game; the pause before the next game (shorter in the tests)
  function demoMode() { // 'live', 'fixed', or '' for none
    var w = window.SGO_DEMO; if (w === false) return ''; if (w === 'fixed' || w === 'live') return w;
    var desk = false; try { desk = window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) {}
    return desk ? 'live' : 'fixed';
  }
  function demoStart() {
    var mode = demoMode(); if (!mode) return false;
    var p = st.prefs, size = DEMO_SIZE, a = findAgent(p.rule, DEMO_BOT, size);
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
    var run = g.bots = { ids: [DEMO_BOT, DEMO_BOT], fixed: true }, turns = DEMO11.split(','), i = 0; g.demoIds = run.ids; g.cm = DEMO_LEVEL; render();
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
  function demoAgain(g) { // another game, if the visitor has done nothing; not in a hidden tab, nor while the visitor joins or looks for an online game
    setTimeout(function () { if (st.game !== g || !g.demo || g.bots) return; if (document.hidden || net.g || net.seek) return demoAgain(g); demoStart(); }, DEMO_REST);
  }
  function demoEnd() { // the visitor's own game: an empty board against the opponent of New game
    var g = st.game; if (!g || !g.demo) return;
    if (g.bots) { g.bots = null; send({ type: 'stop' }); }
    startFromPrefs(true);
  }
  function demoLine(g) {
    var b = g.bots, n = b ? b.ids[0] + ' against ' + b.ids[1] : '';
    return (b && b.loading ? 'Loading ' + b.ids[0] + '…' : g.ended ? resultText(g) : 'Turn ' + g.view.next + (n ? ' · ' + n : '')) + ' · click the board to play';
  }
