  // ---------- the demo: a visitor with nothing to resume sees a game played on the board, not a still one, on 11×11
  // (DEMO_SIZE) whatever the board of New game. On a desktop the latest Nash net plays itself (DEMO_BOT: mixed play,
  // as the bots of the sandbox, from the empty board), and a fixed game of it against itself is shown while its file
  // downloads; on a phone or a tablet the fixed game alone. A game over, another follows. The first click on the board
  // ends the demo: the visitor's own game, an empty board of New game's size. Nothing of it is saved. (window.SGO_DEMO:
  // false, no demo; 'fixed' or 'live' forces one: the tests) ----------
  var DEMO_SIZE = 11, DEMO_BOT = 'g40 Nash';
  var DEMO11 = 'C3 C9,J3 B3,C4 C2,J9 B2,D3 C6,B4 D2,E3 F3,E2 E2,F5 F4,E4 H2,G5 J2,G4 K3,J4 F10,D9 K2,D8 C8,D10 C7,C10 C10,E8 D11,F8 H9,J10 G3,J8 D5,G2 E5,H3 G1,F2 F2,F1 D4,H1 A4,K4 H8,H10 H10,J7 H7,F6 H6,J6 J6,K7 F7,E7 E6,C5 G9,D6 K5,L4 K10,K9 K9,L8 H5,J11 H4,G3 J5,G11 L3,E10 G10,K11 L10,L7 F11,E11 E11,L5 B11,L6 A5,F9 J1,E6 D7,G7 B5,G6 C11,G8 B10,H11 H11,K6 G1'; // g40 Nash against itself under the game's rules, as the site plays it (100 simulations, mixed play): Black checkmates by 17 on turn 54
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
    var run = g.bots = { ids: [DEMO_BOT, DEMO_BOT], fixed: true }, turns = DEMO11.split(','), i = 0; g.demoIds = run.ids; render();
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
