  // ---------- training: the tutorial (src/lessons.js, SGOT; test/lessons.node.cjs checks it on the engine). Guided turns
  // for players new to Go: the user is Black, White's move on each turn is the lesson's. A lesson runs as a puzzle does
  // (g.puzzle, with z.L the lesson: no saving, no count, no clock), under the same rules (the puzzles' place flags:
  // level 10 without checkmate and the ending by passes; a step marked mate is played with it). A step asks for a move; a wrong move is not played:
  // its hint shows, and the user tries again. After the turn the step's text says what happened, and Next goes on. A
  // step with rows starts from a position of its own. The lessons done are kept with the options (prefs.tut) ----------
  function tutPt(n, c) { return c === 'pass' ? -1 : (+c.slice(1) - 1) * n + COLS.indexOf(c[0]); }
  function tutRows(rows) { var n = rows.length, k = new Array(n * n).fill(0); rows.forEach(function (r, y) { for (var x = 0; x < n; x++) k[(n - 1 - y) * n + x] = Math.max(0, '.BWq'.indexOf(r[x])); }); return k; }
  // the lesson li from its step si (the first step, or one with rows): a game from the step's position
  function startLesson(li, si) {
    var L = SGOT[li]; if (!L) return; si = si || 0;
    var rows = L.steps[si].rows || L.rows, n = rows.length;
    startGame('D', st.prefs.opp, S.B, [], null, n, { init: { k: tutRows(rows), s: new Array(n * n).fill(0) }, px: SGOPS.PLACE & ~placeOf('D'),
      puzzle: { L: L, li: li, si: si, phase: 'move', P: { id: L.id, kind: 'lesson' }, i: li, used: 0, state: 'play', marks: [], wrong: 0, targets: [] } });
    tutEnter();
  }
  function tutStep(z) { return z.L.steps[z.si]; }
  // the step on view: one to read, or one that asks for something
  function tutEnter() { var z = st.game.puzzle, step = tutStep(z); z.phase = step.play || step.tryBan ? 'move' : 'read'; z.wrong = 0; st.sel = -1; st.rv = null; if (z.phase === 'read' && z.si === z.L.steps.length - 1) tutDone(z); save(); render(); }
  function tutAccepts(step, m) {
    if (!step.play) return false;
    if (step.play[0] === '*') return m >= 0 && (step.not || []).indexOf(coord(m)) < 0;
    return step.play.some(function (c) { return tutPt(NS, c) === m; });
  }
  function tutReply(step, m) { var w = step.white === undefined ? 'pass' : step.white; if (typeof w !== 'string') w = w[coord(m)] || w['*'] || 'pass'; return tutPt(NS, w); }
  function tutPlay(step, m) {
    var g = st.game, rec = playTurn(S, g.h, m, tutReply(step, m), SGOPS.PLACE, step.mate ? SITE_RULES : 0);
    if (!step.mate) { g.h.ended = false; g.h.streak = 0; g.h.passes = 0; rec.reason = ''; } // a lesson ends by its own steps: the engine's endings do not apply (a mate step's checkmate ends it)
    rec.after = { k: Array.from(g.h.k), s: Array.from(g.h.s), next: g.h.next, ended: g.h.ended };
    applyTurn(g, rec);
  }
  function lessonCommit(m) {
    var g = st.game, z = g.puzzle, step = tutStep(z); if (z.phase !== 'move' || step.tryBan) return;
    if (!tutAccepts(step, m)) { z.wrong++; st.sel = -1; render(); return; } // (not played: the hint shows)
    z.wrong = 0; z.phase = 'after';
    if (z.si === z.L.steps.length - 1) tutDone(z);
    tutPlay(step, m);
    save(); if (!st.animating) render();
  }
  // a click on the board in a lesson: the suicide a tryBan step asks for, or a hint; false: the click goes on as usual
  function lessonClick(i) {
    var g = st.game, z = g && g.puzzle; if (!z || !z.L) return false;
    var step = tutStep(z);
    if (z.phase !== 'move') return true;
    if (step.tryBan) { if (i === tutPt(NS, step.tryBan)) { z.phase = 'after'; z.wrong = 0; if (z.si === z.L.steps.length - 1) tutDone(z); } else z.wrong++; render(); return true; }
    if (i >= 0 && !g.view.k[i] && bannedAt(g, S.B, i)) { z.wrong++; render(); return false; } // (the ban's own message too)
    return false;
  }
  function tutDone(z) { st.prefs.tut[z.L.id] = 1; z.state = 'solved'; }
  function lessonNext() {
    var g = st.game, z = g && g.puzzle; if (!z || !z.L || (z.phase !== 'after' && z.phase !== 'read')) return;
    if (z.si + 1 >= z.L.steps.length) { if (z.li + 1 < SGOT.length) startLesson(z.li + 1, 0); else { save(); render(); } return; }
    var next = z.L.steps[z.si + 1];
    if (next.rows || g.ended) { startLesson(z.li, z.si + 1); return; }
    z.si++; tutEnter();
  }
  function lessonMarks(k) { // rings on the points the step is about; dots on the ones its text names after the turn
    var z = st.game.puzzle, step = tutStep(z), out = '';
    if (z.phase === 'after' && step.dots) step.dots.forEach(function (c) { var p = tutPt(NS, c); if (p >= 0 && !k[p]) out += '<circle class="tutdot" cx="' + fx(X(p)) + '" cy="' + fx(Y(p)) + '" r="' + fx(4.5 * SC) + '"/>'; });
    else (step.ring || []).forEach(function (c) { var p = tutPt(NS, c); if (p >= 0) out += '<circle class="puzmark" cx="' + fx(X(p)) + '" cy="' + fx(Y(p)) + '" r="' + fx((k[p] ? 5.5 : 9) * SC) + '"/>'; });
    return out;
  }
  function lessonLine(g) {
    var z = g.puzzle, step = tutStep(z);
    return 'Lesson ' + (z.li + 1) + ' · ' + (z.phase === 'move' ? (st.sel >= 0 ? coord(st.sel) + ' selected · click it again or press Play' : step.tryBan ? 'try ' + step.tryBan : 'your move') : 'press Next');
  }
  function lessonResult(g) { var z = g.puzzle; return 'Lesson ' + (z.li + 1) + ' · ' + (g.reason === 'mate' ? 'you win by checkmate' : 'done'); }
  function tutText(t) { return ruleRefs(glossHtml(esc(t))); }
  function renderLesson() {
    var g = st.game, box = $('tutbox'), z = g && g.puzzle && g.puzzle.L ? g.puzzle : null; box.hidden = !z; if (!z) return;
    // the box beside the board in a wide window (under Training); under the board in a narrow one, where the column of
    // buttons comes after the board
    var slot = window.matchMedia && window.matchMedia('(min-width: 920px)').matches ? $('tut-side') : $('tut-slot');
    if (box.previousElementSibling !== slot) slot.parentNode.insertBefore(box, slot.nextSibling);
    var L = z.L, step = tutStep(z), last = z.si === L.steps.length - 1, body = '<p>' + tutText(step.say) + '</p>';
    $('tut-head').textContent = 'Lesson ' + (z.li + 1) + ' of ' + SGOT.length + ' · ' + L.title + (L.steps.length > 1 ? ' · step ' + (z.si + 1) + ' of ' + L.steps.length : '');
    if (z.phase === 'after') body += '<p class="tutok">' + tutText(step.ok) + '</p>';
    else if (z.wrong && step.hint) body += '<p><b class="no">Not this one.</b> ' + tutText(step.hint) + '</p>';
    if (last && (z.phase === 'after' || z.phase === 'read')) body += '<p><b class="ok">Lesson done.</b>' + (z.li + 1 < SGOT.length ? ' Next: ' + esc(SGOT[z.li + 1].title) + '.' : ' That was the last lesson. The puzzles, under Training, practise life and death.') + '</p>';
    $('tut-body').innerHTML = body;
    var more = z.phase === 'after' || z.phase === 'read';
    $('tut-step').hidden = !more || (last && z.li + 1 >= SGOT.length); $('tut-step').textContent = last ? 'Next lesson' : 'Next';
    $('tut-retry').hidden = z.si === 0 && z.phase !== 'after';
  }
  function renderTutList() {
    var html = '', cur = st.game && st.game.puzzle && st.game.puzzle.L ? st.game.puzzle.li : -1, done = 0;
    SGOT.forEach(function (L, i) {
      var ok = !!st.prefs.tut[L.id]; if (ok) done++;
      if (i === 0 || SGOT[i - 1].part !== L.part) html += '<li class="puzsec">' + (L.part === 'rules' ? 'How to play' : 'Strategy') + '</li>';
      html += '<li' + (i === cur ? ' aria-current="true"' : '') + '><div class="gm"><span class="res">' + (i + 1) + ' · ' + esc(L.title) + (ok ? '<span class="tick" title="Done">✓</span>' : '') +
        '</span><span class="meta">' + L.steps.length + (L.steps.length === 1 ? ' step' : ' steps') + ' · ' + L.rows.length + '×' + L.rows.length + '</span></div>' +
        '<div class="gacts"><button type="button" class="ghostbtn" data-tut="' + i + '">' + (ok ? 'Again' : 'Start') + '</button></div></li>';
    });
    $('tut-list').innerHTML = html; $('tut-note').textContent = done + ' of ' + SGOT.length + ' done.';
  }
  function tutOpen() { renderTutList(); openDlg($('tutdlg')); }
