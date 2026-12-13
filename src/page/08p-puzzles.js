  // ---------- training: the life and death puzzles (src/puzzles.js; life as src/life.js defines it under the ban on
  // suicide, by Benson's condition, after the Lean formalization). The user is Black. Beginner puzzles: White only passes, so a move is a whole turn, played here.
  // Intermediate puzzles (P.forced): White answers each move at the same moment with his best move (he defends his group or attacks Black's)
  // (src/puzsolve.js), under the site's rules (the ban on suicide of 1.5 and the decoherence of 5.1; no checkmate). A puzzle starts from stones set on the
  // board (the game's init). Three kinds: capture the marked groups, make the marked group alive, each within a number
  // of turns; judge which groups are safe (a click marks a group). The puzzles solved are kept with the options
  // (prefs.puz); a puzzle in progress is not kept: a reload leaves it ----------
  function puzPt(n, c) { return (+c.slice(1) - 1) * n + COLS.indexOf(c[0]); }
  function startPuzzle(i) {
    var P = SGOP[i]; if (!P) return;
    var n = P.rows.length, k = new Array(n * n).fill(0), at = {}, NB = SGO.make(n).NBR;
    P.rows.forEach(function (r, y) { for (var x = 0; x < n; x++) k[(n - 1 - y) * n + x] = Math.max(0, '.BWq'.indexOf(r[x])); });
    (P.mark || []).forEach(function (c) { SGOL.chain(k, NB, puzPt(n, c)).forEach(function (p) { at[p] = 1; }); });
    startGame('D', st.prefs.opp, S.B, [], null, n, { init: { k: k, s: new Array(n * n).fill(0) }, px: SGOPS.PLACE & ~placeOf('D'),
      puzzle: { P: P, i: i, used: 0, state: 'play', marks: [], wrong: 0, targets: Object.keys(at).map(Number) } });
  }
  function puzzleCommit(m) {
    var g = st.game, z = g.puzzle; if (z.L) { lessonCommit(m); return; } // (a lesson of the tutorial: 08t-tutorial.js)
    if (m < 0 || z.state !== 'play' || z.P.kind === 'judge') return;
    var r = -1, place = SGOPS.PLACE, P = z.P; // the site's rules, without checkmate
    if (P.forced) { z.zs = z.zs || SGOPS.setup(S, P, SGOL); r = SGOPS.reply(S, z.zs, g.h, m, P.moves - z.used); place = SGOPS.PLACE; } // White's best answer
    var rec = playTurn(S, g.h, m, r, place);
    g.h.ended = false; g.h.streak = 0; g.h.passes = 0; // a puzzle ends by its own count of moves: the engine's endings do not apply
    rec.reason = ''; rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: false };
    z.used++;
    applyTurn(g, rec);
    if (puzzleSolved(g)) puzzleEnd(g, 'solved');
    else if (z.used >= z.P.moves || (z.P.forced && !SGOPS.win(S, z.zs, g.h, z.P.moves - z.used))) puzzleEnd(g, 'failed'); // (White's answer now holds)
  }
  function puzzleSolved(g) {
    var z = g.puzzle, k = g.view.k;
    if (z.P.kind === 'capture') return z.targets.every(function (p) { return k[p] !== S.W; });
    var F = SGOL.alive(k, S.NBR, S.B, true).F;
    if (z.targets.length) return z.targets.every(function (p) { return k[p] === S.B && F[p]; });
    for (var i = 0; i < N; i++) if (k[i] === S.B && F[i]) return true; // no mark: any alive black group
    return false;
  }
  function puzzleEnd(g, how) {
    var z = g.puzzle; z.state = how; g.ended = true; g.reason = 'puzzle'; st.sel = -1;
    if (how === 'solved') st.prefs.puz[z.P.id] = 1;
    save(); if (st.animating) renderPanels(); else render();
  }
  function puzzleToggle(i) { // a judge puzzle: a click marks the group as safe, or takes the mark off
    var g = st.game, z = g.puzzle, k = g.view.k; if (z.state !== 'play' || st.rv !== null || i < 0 || (k[i] !== S.B && k[i] !== S.W)) return;
    var on = z.marks.indexOf(i) >= 0, set = {};
    z.marks.forEach(function (p) { set[p] = 1; }); chainOf(k, i).forEach(function (p) { if (on) delete set[p]; else set[p] = 1; });
    z.marks = Object.keys(set).map(Number); z.wrong = 0; render();
  }
  function puzzleCheck() { // the safe groups are the alive ones, of either color
    var g = st.game, z = g && g.puzzle; if (!z || z.P.kind !== 'judge' || z.state !== 'play') return;
    var k = g.view.k, F = [null, SGOL.alive(k, S.NBR, S.B, true).F, SGOL.alive(k, S.NBR, S.W, true).F], set = {}, seen = {}, bad = 0;
    z.marks.forEach(function (p) { set[p] = 1; });
    for (var i = 0; i < N; i++) {
      if ((k[i] !== S.B && k[i] !== S.W) || seen[i]) continue;
      chainOf(k, i).forEach(function (p) { seen[p] = 1; });
      if (!!set[i] !== !!F[k[i]][i]) bad++;
    }
    if (!bad) puzzleEnd(g, 'solved'); else { z.wrong = bad; render(); }
  }
  function puzzleMarks(k) { // a ring on the stones the puzzle is about, and on the groups the user marked safe
    if (st.game.puzzle.L) return lessonMarks(k);
    var z = st.game.puzzle, out = '', want = z.P.kind === 'capture' ? S.W : S.B;
    z.targets.forEach(function (p) { if (k[p] === want) out += '<circle class="puzmark" cx="' + fx(X(p)) + '" cy="' + fx(Y(p)) + '" r="' + fx(5.5 * SC) + '"/>'; });
    z.marks.forEach(function (p) { if (k[p]) out += '<circle class="safemark" cx="' + fx(X(p)) + '" cy="' + fx(Y(p)) + '" r="' + fx(8 * SC) + '"/>'; });
    return out;
  }
  function puzzleLine(g) {
    if (g.puzzle.L) return lessonLine(g);
    var z = g.puzzle, P = z.P, left = P.moves - z.used;
    var unit = P.forced ? (left === 1 ? ' turn' : ' turns') : (left === 1 ? ' move' : ' moves');
    return 'Puzzle ' + (z.i + 1) + ' · ' + (P.kind === 'judge' ? 'click each safe group, then Check'
      : st.sel >= 0 ? coord(st.sel) + ' selected · click it again or press Play' : left + unit + ' left');
  }
  function puzzleResult(g) { var z = g.puzzle; if (z.L) return lessonResult(g); return 'Puzzle ' + (z.i + 1) + ' · ' + (z.state === 'solved' ? 'solved' : 'not solved'); }
  function puzzleKind(P) {
    var unit = P.forced ? (P.moves === 1 ? ' turn' : ' turns') : (P.moves === 1 ? ' move' : ' moves');
    return P.kind === 'judge' ? 'Which groups are safe?' : P.kind === 'capture' ? 'Capture in ' + P.moves + unit
      : (P.mark.length ? 'Live in ' : 'Build life in ') + P.moves + unit;
  }
  function renderPuzzle() {
    var g = st.game, box = $('puzbox'), z = g && g.puzzle && !g.puzzle.L ? g.puzzle : null; box.hidden = !z; if (!z) return;
    var P = z.P, body = '<p>' + esc(P.text) + '</p>';
    $('puz-head').textContent = 'Puzzle ' + (z.i + 1) + ' of ' + SGOP.length + ' · ' + P.title;
    if (z.state === 'solved') body += '<p><b class="ok">Solved.</b> ' + esc(P.after) + '</p>';
    else if (z.state === 'failed') body += '<p><b class="no">Not solved.</b> ' + (P.forced ? (P.kind === 'capture' ? 'White’s defense holds now: the marked stones can no longer be captured in time.' : 'White’s attack holds now: the group can no longer be made alive in time.')
      : P.kind === 'capture' ? 'The marked stones still stand.' : 'No group is alive yet.') + '</p>';
    else if (z.wrong) body += '<p><b class="no">Not yet.</b> ' + (z.wrong === 1 ? 'One group is' : z.wrong + ' groups are') + ' judged wrongly.</p>';
    $('puz-body').innerHTML = body;
    $('puz-check').hidden = !(P.kind === 'judge' && z.state === 'play');
    $('puz-retry').hidden = !(z.used > 0 || z.state !== 'play');
    $('puz-kill').hidden = !(z.state === 'failed' && P.kind === 'live' && z.targets.length);
    $('puz-next').hidden = z.i + 1 >= SGOP.length; $('puz-next').classList.toggle('primary', z.state === 'solved');
  }
  function renderPuzList() {
    var html = '', cur = st.game && st.game.puzzle && !st.game.puzzle.L ? st.game.puzzle.i : -1, done = 0; // (a lesson is no puzzle of the list)
    SGOP.forEach(function (P, i) {
      var ok = !!st.prefs.puz[P.id]; if (ok) done++;
      if (i === 0 || !!SGOP[i - 1].forced !== !!P.forced) html += '<li class="puzsec">' + (P.forced ? 'Intermediate · White answers' : 'Beginner · White passes') + '</li>';
      html += '<li' + (i === cur ? ' aria-current="true"' : '') + '><div class="gm"><span class="res">' + (i + 1) + ' · ' + esc(P.title) + (ok ? '<span class="tick" title="Solved">✓</span>' : '') +
        '</span><span class="meta">' + puzzleKind(P) + ' · ' + P.rows.length + '×' + P.rows.length + '</span></div>' +
        '<div class="gacts"><button type="button" class="ghostbtn" data-puz="' + i + '">' + (ok ? 'Again' : 'Solve') + '</button></div></li>';
    });
    $('puz-list').innerHTML = html; $('puz-note').textContent = done + ' of ' + SGOP.length + ' solved.';
  }
  // A life puzzle not solved: White alone, the user passing, captures the marked group from where it stands. The
  // shortest such line of his moves, over the puzzle's points (breadth first; null when there is none within reach),
  // is played in a sandbox over the puzzle, turn by turn
  function killLine(g) {
    var z = g.puzzle, zs = z.zs || SGOPS.setup(S, z.P, SGOL), pts = zs.region, seen = {}, q = [{ h: S.copyGame(g.h), line: [] }], n = 0;
    function dead(k) { return z.targets.some(function (p) { return k[p] !== S.B; }); }
    if (!z.targets.length || dead(g.h.k)) return null;
    seen[g.h.k.join('')] = 1;
    for (var i = 0; i < q.length; i++) {
      var cur = q[i]; if (cur.line.length >= 12) continue;
      for (var u = 0; u < pts.length; u++) {
        var p = pts[u]; if (cur.h.k[p] || S.banned(cur.h.k, S.W, p)) continue;
        var nx = SGOPS.step(S, cur.h, -1, p), line = cur.line.concat([p]), key = nx.k.join('');
        if (dead(nx.k)) return line;
        if (seen[key]) continue; seen[key] = 1; q.push({ h: nx, line: line });
        if (++n > 30000) return null;
      }
    }
    return null;
  }
  var autoTok = 0;
  function showLine(k0) { // the turns after turn k0, on the board one by one; the user's own step stops it
    var tok = ++autoTok; goto(k0); var want = st.rv;
    (function step() { setTimeout(function () {
      if (tok !== autoTok || want === null || st.rv !== want) return;
      goto(st.rv + 1, true); want = st.rv; if (want !== null) step();
    }, 1200); })();
  }
  function puzzleKill() {
    var g = st.game, z = g && g.puzzle; if (!z || z.state !== 'failed') return;
    if (st.rv !== null) goto(g.records.length); // (the line starts from the last position, not from an earlier one on view)
    var line = killLine(g); if (!line) { toast('White, moving alone, finds no capture of the group from here.'); return; }
    var k0 = g.records.length;
    if (sandboxOver(line.map(function (p) { return [-1, p]; }), 'how White kills, you passing')) showLine(k0);
  }
  function puzOpen() { renderPuzList(); openDlg($('puzdlg')); }
