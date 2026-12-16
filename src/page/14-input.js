  // ---------- input ----------
  function pointAt(e) {
    var r = $('board').getBoundingClientRect(), px = (e.clientX - r.left) / r.width * 420, py = (e.clientY - r.top) / r.height * 420;
    var col = Math.round((px - M0) / DS), row = NS - 1 - Math.round((py - M0) / DS);
    if (col < 0 || col > NS - 1 || row < 0 || row > NS - 1) return -1;
    if (Math.abs(px - (M0 + DS * col)) > DS / 2 || Math.abs(py - (M0 + DS * (NS - 1 - row))) > DS / 2) return -1;
    return row * NS + col;
  }
  function showLoad(open) {
    $('loadpanel').hidden = !open; $('loaderr').textContent = '';
    $('loadbtn').setAttribute('aria-expanded', String(open));
    if (open) $('loadtext').focus();
  }
  function tryLoad(text) {
    var err = loadRecord(text);
    if (err) { $('loaderr').textContent = err; return; }
    showLoad(false);
  }
  // ---------- zen mode (an option, off by default): a click on the board of a game in play leaves the board alone,
  // as large as the window allows, with the faded title (the rules) and small faded buttons at the right: "Sandbox" (its
  // key), "What the rules did" (its key) shows the banner of the last turn, next to the buttons; "Exit zen mode" (Esc)
  // brings the page back. In assisted mode "Ask coach" (its key) asks about the point selected. The keys are options
  // (Alt+B, Alt+W and Alt+A at first). The clocks of a timed game stay too, large, next to the board. A count and the end of the game
  // bring it back too (renderPanels). It begins only in a game the user started or resumed (New game, a game in
  // progress that came back, Play from here (a record, or a sandbox), a game online): a fresh game the page puts up by itself
  // (g.auto) keeps the whole page. ----------
  var ZEN_VARS = ['--bw', '--zen-pad', '--zb-top', '--zb-right', '--zc-top', '--zc-left', '--zc-h', '--zx-top', '--zx-bottom', '--zx-max', '--zx-w'];
  function fitZen() {
    if (!st.zen) return;
    var t = document.querySelector('.table'), bar = $('zenbar'), zc = $('zenclock'), cs = getComputedStyle(document.body), iw = window.innerWidth, ih = window.innerHeight;
    var W = iw - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), H = ih - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 2;
    zc.classList.remove('span'); t.style.removeProperty('--zc-h'); // (measured stacked: the opponent's above the user's)
    var cw = zc.hidden ? 0 : zc.offsetWidth, ch = zc.hidden ? 0 : zc.offsetHeight, span = false; // the clocks of a timed game (0: no clock)
    // the buttons: a column at mid height beside the board where the window is wide enough for both, else a row
    // under the board (the corners of a window are where other programs draw their own overlays). Beside it the
    // board stays in the middle when the buttons fit at its right, else it moves left by what they need (--zen-pad).
    bar.classList.add('side'); var bs = Math.max(bar.offsetWidth, cw) + 20, b0 = Math.max(240, Math.floor(Math.min(W, H))), pl = parseFloat(cs.paddingLeft);
    var side = iw - pl - b0 >= bs; bar.classList.toggle('side', side);
    var bh = bar.offsetHeight, bv = bar.offsetWidth;
    // under the board the clocks stand at the left end of the row and the buttons at its right end; the buttons go
    // under the clocks when one row cannot hold both
    var one = !cw || cw + 12 + bv <= Math.max(240, Math.floor(Math.min(W, H - Math.max(bh, ch) - 10)));
    var bw = side ? b0 : Math.max(240, Math.floor(Math.min(W, H - (one ? Math.max(bh, ch) : ch + 6 + bh) - 10)));
    t.style.setProperty('--bw', bw + 'px'); t.style.setProperty('--zen-pad', (side ? Math.max(0, Math.ceil(W - 2 * (iw - bs - bw / 2 - pl))) : 0) + 'px');
    var br = $('board').getBoundingClientRect(), top, ctop, cleft;
    if (!side) { ctop = br.bottom + 6; cleft = br.left; top = one ? ctop + Math.max(0, (ch - bh) / 2) : ctop + ch + 6; }
    // beside the board the clocks stand right next to it: the opponent's level with the top of the board, the user's
    // with its bottom, the buttons between them at mid height. Where the board is too short for that, both at mid
    // height between the board and the buttons; where there is no room there either, above the buttons, in their column
    else if (!cw || (br.right + 12 + cw + 10 <= iw && br.top + zc.querySelector('.zrow.op').offsetHeight + 8 <= (ih - bh) / 2 &&
        br.bottom - zc.querySelector('.zrow.my').offsetHeight - 8 >= (ih + bh) / 2)) { top = (ih - bh) / 2; ctop = br.top; cleft = br.right + 12; span = !!cw; }
    else if (br.right + 12 + cw + 12 <= iw - 10 - bv) { top = (ih - bh) / 2; ctop = (ih - ch) / 2; cleft = br.right + 12; }
    else { ctop = (ih - ch - 10 - bh) / 2; top = ctop + ch + 10; cleft = iw - 10 - Math.max(bv, cw); }
    top = Math.round(top);
    t.style.setProperty('--zb-top', top + 'px'); t.style.setProperty('--zb-right', (side ? 10 : Math.max(10, Math.round(iw - br.right))) + 'px');
    t.style.setProperty('--zc-top', Math.round(ctop) + 'px'); t.style.setProperty('--zc-left', Math.round(cleft) + 'px');
    if (span) { t.style.setProperty('--zc-h', Math.round(br.height) + 'px'); zc.classList.add('span'); }
    // the banner and the coach's answer: under the buttons where there is room, else above them; clear of the clocks
    // that stand level with the top and the bottom of the board
    var lo = span ? br.bottom - zc.querySelector('.zrow.my').offsetHeight - 8 : ih, hi = span ? br.top + zc.querySelector('.zrow.op').offsetHeight + 8 : 0;
    var below = lo - top - bh - 18, above = top - 18 - hi, under = below >= 160 || below >= above;
    t.style.setProperty('--zx-top', under ? (top + bh + 8) + 'px' : 'auto'); t.style.setProperty('--zx-bottom', under ? 'auto' : (ih - top + 8) + 'px');
    t.style.setProperty('--zx-max', Math.max(80, under ? below : above) + 'px');
    // beside the board they keep off it where the room at its right is enough to read in (else they lie over its edge)
    var gap = Math.floor(iw - br.right - 20); t.style.setProperty('--zx-w', (side && gap >= 200 ? Math.min(340, gap) : 340) + 'px');
  }
  function setZen(on) {
    on = !!on; if (st.zen === on) return;
    if (!on && $('zenbar').contains(document.activeElement)) { try { $('board').focus({ preventScroll: true }); } catch (e) {} } // the button in use goes: the keyboard stays on the board
    st.zen = on; st.zenRules = false; document.body.classList.toggle('zen', on); $('zenbar').hidden = !on; $('zen-rules').setAttribute('aria-pressed', 'false');
    renderFocus(); // (out of zen mode a game in progress keeps its own layout; it goes before fitZen measures the board)
    var t = document.querySelector('.table');
    if (on) { fitZen(); window.scrollTo(0, 0); } else ZEN_VARS.forEach(function (v) { t.style.removeProperty(v); });
    renderFired();
  }
  function zenRules(on) { if (!st.zen) return; st.zenRules = on === undefined ? !st.zenRules : !!on; $('zen-rules').setAttribute('aria-pressed', String(st.zenRules)); renderFired(); renderCoach(); }
  // a key or a combination as text, as the options hold it: 'Alt+W', 'Ctrl+Shift+F2', 'R'; '' for a modifier alone.
  // A letter is read from the character where that is a Latin letter, else from the key's place on the keyboard
  // (with Option on a Mac, or on another alphabet's layout, the character is not the letter); a digit from its place.
  function comboOf(e) {
    var k = e.key || '', c = e.code || '';
    if (/^(Control|Alt|Shift|Meta|AltGraph|OS|Hyper|Super|Fn|FnLock|CapsLock|NumLock|ScrollLock|Process|Unidentified)$/.test(k)) return '';
    if (/^[a-z]$/i.test(k)) k = k.toUpperCase(); else if (/^Key[A-Z]$/.test(c)) k = c.charAt(3); else if (/^Digit\d$/.test(c)) k = c.charAt(5);
    else if (k === ' ') k = 'Space'; else if (k === 'Dead') return ''; else if (k.length === 1) k = k.toUpperCase();
    return (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.metaKey ? 'Meta+' : '') + k;
  }
  var KEY_TAKEN = /^(Shift\+)?(Escape|Tab|Enter|Space|P|Arrow(Left|Right|Up|Down)|Home|End)$/; // the board's own keys, and Esc (the board reads them with Shift too)
  function zenKeys() { // the buttons name their keys
    var r = $('zen-rules'), a = $('zen-ask');
    r.innerHTML = 'What the rules did<span class="zk"> (' + esc(st.prefs.kRules) + ')</span>'; r.title = 'What the rules did on the last turn (' + st.prefs.kRules + ')';
    a.title = 'Ask the coach about the point you selected (' + st.prefs.kAsk + ')';
    $('zen-sandbox').title = 'Explore the position in a sandbox (' + st.prefs.kSand + '; the sandbox is not zen mode: Exit sandbox comes back here)';
    if (st.game) { renderCoach(); renderSandbox(); } fitZen();
  }
  function zenOk() { var g = st.game; return !st.zen && !!g && g.live && !g.auto && !g.ended && !g.scoring && st.rv === null; } // (a game in play, on view: zen mode can begin)
  function zenEnter() { if (st.prefs.zen && zenOk()) setZen(true); } // (Auto zen: a click on the board)
  function wire() {
    glossSheet(); // the terms of the rules sheet, linked to their definitions (its rules also pop up under a banner's numbers)
    var board = $('board');
    $('zen-open').addEventListener('click', function () { if (zenOk()) { setZen(true); try { $('board').focus({ preventScroll: true }); } catch (e) {} } }); // (the Zen mode button, whatever Auto zen says)
    var drag = null, resolClick = null; // drag: a line of stones being drawn in the sandbox: { c: the color, start, last, moved }; resolClick: the click that closed a banner whose replay was on view
    board.addEventListener('click', function (e) {
      if (st.resol || resolClick === e) { resolClick = null; if (st.resol) { endResol(); renderFired(); } return; } // a click during the replay of a turn's resolution only ends the replay: the board on view was not the position
      st.kbd = false; var i = pointAt(e);
      if (drag && drag.moved) { drag = null; return; } // the drag drew its line
      drag = null;
      if (e.shiftKey && drawOK()) { drawStone(i, penColor()); drawHover(); return; } // one stone of the color being chosen, the other passing
      if (fgaView(st.game) && e.pointerType && e.pointerType !== 'mouse' && !canAct()) st.tip = st.tip === i ? -1 : i; // the game analysis, by touch: a tap on a numbered stone shows its winning chance (a mouse points at it)
      if (st.zen) zenRules(false); else zenEnter(); clickPoint(i); drawHover(); }); // (the point is read before the board moves)
    board.addEventListener('pointerdown', function (e) {
      drag = null; if (e.button !== 0 || !drawOK()) return;
      var i = pointAt(e); if (i < 0) return;
      drag = { c: penColor(), start: i, last: i, moved: false };
      try { board.setPointerCapture(e.pointerId); } catch (er) {}
    });
    board.addEventListener('pointermove', function (e) {
      if (!drag || !(e.buttons & 1)) return;
      var i = pointAt(e); if (i < 0 || i === drag.last) return;
      if (!drag.moved) { drag.moved = true; drawStone(drag.start, drag.c); }
      gridLine(drag.last, i).forEach(function (p) { drawStone(p, drag.c); }); drag.last = i;
    });
    board.addEventListener('pointercancel', function () { drag = null; });
    document.addEventListener('keydown', function (e) {
      if (!st.zen || document.querySelector('dialog[open]')) return;
      // Esc, and the two keys of the options. They start as Alt with a letter: a bare letter is taken by keyboard
      // extensions of browsers (r reloads the page there), and other programs hold some combinations for themselves.
      var c = comboOf(e);
      if (c === 'Escape') setZen(false);
      else if (c && c === st.prefs.kRules) { e.preventDefault(); zenRules(); }
      else if (c && c === st.prefs.kAsk && !$('zen-ask').hidden && !$('zen-ask').disabled) { e.preventDefault(); zenRules(false); askCoach(); } // assisted mode: ask the coach
    });
    // the key of the sandbox (the options' Sandbox, Alt+B at first), in zen mode or not: into a sandbox at the position on
    // view, as its buttons do, and out of it again (Exit sandbox). Not while a dialog is open or a field is being typed in.
    document.addEventListener('keydown', function (e) {
      var c = comboOf(e), t = e.target; if (!c || c !== st.prefs.kSand || document.querySelector('dialog[open]')) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault(); sandboxKey();
    });
    $('zen-exit').addEventListener('click', function () { setZen(false); });
    $('zen-sandbox').addEventListener('click', sandboxFrom); // (the sandbox leaves zen mode; Exit sandbox returns to it)
    $('zen-rules').addEventListener('click', function () { zenRules(); });
    $('zen-ask').addEventListener('click', function () { zenRules(false); askCoach(); }); // (the answer takes the banner's place)
    window.addEventListener('resize', fitZen);
    window.addEventListener('resize', function () { if (st.game && st.game.puzzle && st.game.puzzle.L) renderLesson(); }); // (the lesson's box: beside the board or under it)
    board.addEventListener('pointermove', function (e) { if (e.pointerType !== 'mouse') return; var i = pointAt(e); if (i !== st.hover) { st.hover = i; drawHover(); } });
    board.addEventListener('pointerleave', function () { st.hover = -1; drawHover(); });
    board.addEventListener('blur', function () { st.kbd = false; drawHover(); });
    board.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return; // a combination is the browser's, or a key of zen mode: never a move (Ctrl+P prints, it does not pass)
      var g = st.game, n = g.records.length;
      if (st.rv !== null) { // the replay view: the arrows step through the turns
        var k = st.rv, used = true;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') goto(k - 1);
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') goto(k + 1, true);
        else if (e.key === 'Home') goto(0);
        else if (e.key === 'End' || (e.key === 'Escape' && g.live)) goto(n);
        else used = false;
        if (used) e.preventDefault();
        return;
      }
      var c = st.cursor, row = (c / NS) | 0, col = c % NS; used = true;
      if (e.key === 'ArrowLeft') col = Math.max(0, col - 1);
      else if (e.key === 'ArrowRight') col = Math.min(NS - 1, col + 1);
      else if (e.key === 'ArrowUp') row = Math.min(NS - 1, row + 1);
      else if (e.key === 'ArrowDown') row = Math.max(0, row - 1);
      else if (st.resol && (e.key === 'Enter' || e.key === ' ' || e.key === 'p' || e.key === 'P')) { endResol(); renderFired(); } // (as a click: the replay ends, no move)
      else if (e.key === 'Enter' || e.key === ' ') clickPoint(st.cursor);
      else if (e.key === 'p' || e.key === 'P') commit(-1);
      else if (e.key === 'Escape') { st.sel = -1; drawCurrent(); renderMsg(); }
      else used = false;
      if (used) { e.preventDefault(); st.kbd = true; st.cursor = row * NS + col; drawHover(); }
    });
    $('play').addEventListener('click', function () { if (st.sel >= 0) commit(st.sel); });
    $('endbtn').addEventListener('click', offerEnd);
    $('sc-agree').addEventListener('click', scAgree);
    $('sc-resume').addEventListener('click', function () { resumePlay(); });
    $('ask').addEventListener('click', askCoach);
    $('reviewbtn').addEventListener('click', fgaToggle);
    $('fga-exit').addEventListener('click', fgaExit); $('fga-more').addEventListener('click', fgaMore);
    $('fga-stop').addEventListener('click', function () { fgaStop(); render(); });
    var fgaGo = function (e) { // the game analysis: a click on the graph, or on a swing, goes to that turn
      var g = st.game, gr = e.target.closest && e.target.closest('svg.fgagraph'), sw = e.target.closest && e.target.closest('.fgago'), A = g && fgaCalc(g);
      if (sw) { goto(+sw.getAttribute('data-t')); return; }
      if (!gr) return;
      var r = gr.getBoundingClientRect(), t = Math.round((e.clientX - r.left) / Math.max(1, r.width) * fgaSpan(g, A));
      goto(Math.max(0, Math.min(g.records.length, t)));
    };
    $('fga-body').addEventListener('click', fgaGo); $('fgasum-body').addEventListener('click', fgaGo);
    $('ana-body').addEventListener('click', function (e) { var t = e.target.closest('[data-side]'); if (!t) return; ana.side = +t.getAttribute('data-side'); renderAna(); drawCurrent(); });
    $('t-rated').addEventListener('click', function () { st.prefs.rated = !st.prefs.rated; save(); renderSetup(); renderOnline(); });
    $('t-train').addEventListener('click', function () { st.prefs.train = !st.prefs.train; save(); if (st.prefs.train) coachReady(); renderSetup(); renderCoach(); });
    $('pass').addEventListener('click', function () { commit(-1); });
    $('resign').addEventListener('click', resign);
    document.addEventListener('visibilitychange', attended); window.addEventListener('focus', attended);
    $('new').addEventListener('click', function () { closeNew(); startFromPrefs(); });
    // Training, under New game: its sub-buttons. Tutorial: the lessons. Sandbox: self play. Puzzles: the list of the life and death puzzles
    $('train-open').addEventListener('click', function () { var sub = $('train-sub'); sub.hidden = !sub.hidden; this.setAttribute('aria-expanded', String(!sub.hidden)); });
    $('train-sandbox').addEventListener('click', startTraining);
    $('train-puzzles').addEventListener('click', puzOpen);
    // the tutorial (08t-tutorial.js): its list of lessons, and the buttons of the lesson box
    $('train-tutorial').addEventListener('click', tutOpen);
    $('tutdlg-close').addEventListener('click', function () { closeDlg($('tutdlg')); });
    $('tutdlg').addEventListener('click', function (e) { if (e.target === this) closeDlg($('tutdlg')); });
    $('tut-list').addEventListener('click', function (e) { var b = e.target.closest('button[data-tut]'); if (b) { closeDlg($('tutdlg')); startLesson(+b.getAttribute('data-tut'), 0); } });
    $('tut-step').addEventListener('click', lessonNext);
    $('tut-retry').addEventListener('click', function () { var z = st.game && st.game.puzzle; if (z && z.L) startLesson(z.li, 0); });
    $('tut-all').addEventListener('click', tutOpen);
    $('puzdlg-close').addEventListener('click', function () { closeDlg($('puzdlg')); });
    $('puzdlg').addEventListener('click', function (e) { if (e.target === this) closeDlg($('puzdlg')); });
    $('puz-list').addEventListener('click', function (e) { var b = e.target.closest('button[data-puz]'); if (b) { closeDlg($('puzdlg')); startPuzzle(+b.getAttribute('data-puz')); } });
    $('puz-check').addEventListener('click', puzzleCheck);
    $('puz-retry').addEventListener('click', function () { var z = st.game && st.game.puzzle; if (z) startPuzzle(z.i); });
    $('puz-kill').addEventListener('click', puzzleKill);
    $('puz-next').addEventListener('click', function () { var z = st.game && st.game.puzzle; if (z) startPuzzle(z.i + 1); });
    $('puz-all').addEventListener('click', puzOpen);
    $('assist').addEventListener('click', function () { ana.on = !ana.on; renderAna(); drawCurrent(); });
    $('vsseg').addEventListener('click', function (e) { var b = e.target.closest('[data-vs]'); if (b) { st.vs = b.getAttribute('data-vs'); if (st.vs === 'person') netNeed(); renderSetup(); renderOnline(); } });
    $('pmseg').addEventListener('click', function (e) { var b = e.target.closest('[data-pm]'); if (b) { st.pm = b.getAttribute('data-pm'); renderSetup(); renderOnline(); if (st.pm === 'join' && !$('on-code').disabled) $('on-code').focus(); } });
    $('new-open').addEventListener('click', openNew);
    $('newdlg-close').addEventListener('click', closeNew);
    SIZES.forEach(function (n) { $('size-' + n).addEventListener('click', function () { choose({ size: n }); }); });
    // the rules sheet: the header button, the link in the summary, and the rule numbers of the banner
    $('rules-open').addEventListener('click', function () { openSheet(); }); $('zen-title').addEventListener('click', function () { openSheet(); });
    // the theme: dark by default; the choice is kept in this browser
    function setTheme(t) {
      document.documentElement.setAttribute('data-theme', t);
      try { localStorage.setItem('sgo-theme', t); } catch (e) {}
      var tc = document.querySelector('meta[name="theme-color"]'); if (tc) tc.setAttribute('content', t === 'light' ? '#E2E7E3' : '#101513');
      $('th-dark').setAttribute('aria-checked', String(t === 'dark')); $('th-light').setAttribute('aria-checked', String(t === 'light'));
    }
    setTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
    $('th-dark').addEventListener('click', function () { setTheme('dark'); });
    $('th-light').addEventListener('click', function () { setTheme('light'); });
    // the options: the theme (kept apart, read before the first paint) and the on/off choices of st.prefs
    var OPTS = Array.prototype.slice.call($('optdlg').querySelectorAll('.tog[data-pref]'));
    function renderOpts() { OPTS.forEach(function (b) { var on = !!st.prefs[b.getAttribute('data-pref')]; b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'On' : 'Off'; });
      ['stamps-q', 'zen-stamps'].forEach(function (id) { $(id).setAttribute('aria-pressed', String(!!st.prefs.stamps)); }); } // (the Stamps buttons of a game in play and of zen mode)
    renderOpts();
    function toggleStamps() { st.prefs.stamps = !st.prefs.stamps; save(); renderOpts(); if (st.game && !st.animating) drawCurrent(); }
    $('stamps-q').addEventListener('click', toggleStamps); $('zen-stamps').addEventListener('click', toggleStamps);
    function closeOpts() { closeDlg($('optdlg')); }
    $('opt-open').addEventListener('click', function () { renderOpts(); openDlg($('optdlg')); });
    $('optdlg-close').addEventListener('click', closeOpts);
    $('optdlg').addEventListener('click', function (e) { if (e.target === this) closeOpts(); });
    // the keys of zen mode: a click on a key's button, then the next key or combination pressed becomes that key.
    // Esc gives the choice up. A combination another program holds never reaches the page: nothing happens then.
    var KB = Array.prototype.slice.call($('optdlg').querySelectorAll('.keybtn')), keycap = null, capEsc = 0; // keycap: the option awaiting its key
    function renderKeys(msg) {
      KB.forEach(function (b) { var k = b.getAttribute('data-key'), on = keycap === k; b.textContent = on ? 'Press a key…' : st.prefs[k]; b.classList.toggle('cap', on);
        b.setAttribute('aria-label', KEY_NAMES[k] + ': ' + (on ? 'press the new key' : st.prefs[k] + '. Change')); });
      $('keys-msg').textContent = msg || '';
    }
    KB.forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-key'); keycap = keycap === k ? null : k; renderKeys(); }); });
    window.addEventListener('keydown', function (e) {
      if (!keycap) return;
      e.preventDefault(); e.stopPropagation();
      var c = comboOf(e), other = Object.keys(KEYS).filter(function (k) { return k !== keycap && st.prefs[k] === c; })[0]; if (!c) return; // a modifier alone: the combination is still being pressed
      if (c === 'Escape') { keycap = null; capEsc = Date.now(); renderKeys(); return; }
      if (KEY_TAKEN.test(c)) { renderKeys(c + ' already has a use on the board. Press another.'); return; }
      if (other) { renderKeys(c + ' is the key of “' + KEY_NAMES[other] + '”. Press another.'); return; }
      st.prefs[keycap] = c; keycap = null; save(); renderKeys(); zenKeys();
    }, true);
    $('optdlg').addEventListener('cancel', function (e) { if (keycap || Date.now() - capEsc < 400) { e.preventDefault(); keycap = null; renderKeys(); } }); // (Esc ends the choice, not the dialog)
    $('optdlg').addEventListener('close', function () { keycap = null; renderKeys(); });
    $('keys-reset').addEventListener('click', function () { Object.keys(KEYS).forEach(function (k) { st.prefs[k] = KEYS[k]; }); keycap = null; save(); renderKeys(); zenKeys(); });
    renderKeys(); zenKeys();
    // ---------- donations: a button under the footer's line, on the website only, and never inside the Android app.
    // Google Play's payments policy forbids an app to lead its users to another way of paying, links in its web view
    // included. The page is in the app when the visit came from it (the referrer of a Trusted Web Activity is
    // android-app://<package>; kept for the tab, since a reload loses the referrer), or, to be safe, on Android in a
    // window of its own. The dialog leads to PayPal's donation page (its address is in page.html), where the donor
    // chooses the amount and one time, monthly or yearly. ----------
    (function () {
      if (!HOST) return;
      var fromApp = /^android-app:\/\//.test(document.referrer || ''), inApp = fromApp;
      try { if (fromApp) sessionStorage.setItem('sgo-app', '1'); inApp = sessionStorage.getItem('sgo-app') === '1'; } catch (e) {}
      if (!inApp && /Android/.test(navigator.userAgent) && window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)').matches) inApp = true;
      if (inApp) return;
      $('donate-open').hidden = false;
      // the currency: a donation button of PayPal holds one currency, so there is a button for each (page.html), and the
      // choice here picks the link. The peso comes first for a visitor who seems to be in Mexico (the browser's time
      // zone or its languages); everyone else starts with the dollar.
      var MX_TZ = /^(America\/(Mexico_City|Cancun|Merida|Monterrey|Matamoros|Chihuahua|Ciudad_Juarez|Ojinaga|Mazatlan|Bahia_Banderas|Hermosillo|Tijuana|Ensenada|Santa_Isabel)|Mexico\/)/;
      function likelyCur() {
        try { if (MX_TZ.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '')) return 'MXN'; } catch (e) {}
        var ls = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
        for (var i = 0; i < ls.length; i++) if (/-MX$/i.test(ls[i])) return 'MXN';
        return 'USD';
      }
      function setCur(c) {
        var bs = $('don-cur').querySelectorAll('[data-cur]');
        for (var i = 0; i < bs.length; i++) { var on = bs[i].getAttribute('data-cur') === c; bs[i].setAttribute('aria-checked', String(on)); if (on) $('don-go').href = bs[i].getAttribute('data-href'); }
      }
      setCur(likelyCur());
      $('don-cur').addEventListener('click', function (e) { var b = e.target.closest('[data-cur]'); if (b) setCur(b.getAttribute('data-cur')); });
      var btc = $('don-btc-addr').textContent; // the Bitcoin address (page.html): as text to copy, and as a QR code of its payment link
      $('don-btc-qr').innerHTML = HOST.qr('bitcoin:' + btc);
      $('don-btc-copy').addEventListener('click', function () { copyText(btc, 'Address copied'); });
      $('don-clabe-copy').addEventListener('click', function () { copyText($('don-clabe').textContent, 'CLABE copied'); }); // the bank account's number, for a transfer in pesos
      $('donate-open').addEventListener('click', function () { openDlg($('donatedlg')); });
      $('donatedlg-close').addEventListener('click', function () { closeDlg($('donatedlg')); });
      $('donatedlg').addEventListener('click', function (e) { if (e.target === this) closeDlg($('donatedlg')); });
    })();
    OPTS.forEach(function (b) { b.addEventListener('click', function () {
      var k = b.getAttribute('data-pref'); st.prefs[k] = !st.prefs[k]; save(); renderOpts();
      if (k === 'sound') { if (st.prefs.sound && audioCtx()) knock(0, 1150, 0.25); return; }
      if (!st.game) return;
      if (k === 'banner') renderFired();
      else if (k === 'oneclick') renderMsg();
      else if (k !== 'anim' && !st.animating) drawCurrent(); // stamps, area, cyan: the board
      if (k === 'cyan' && sheetDrawn) Array.prototype.forEach.call($('sheet').querySelectorAll('.ex[data-ex]'), renderExample);
    }); });
    document.addEventListener('pointerdown', function () { if (st.prefs.sound) audioCtx(); }, { passive: true }); // wakes the sound on phones
    $('sheet-close').addEventListener('click', closeSheet);
    $('sheet').addEventListener('click', function (e) { if (e.target === this) closeSheet(); });
    $('sheet').addEventListener('keydown', function (e) { if (e.key === 'Escape' && unzoomExample()) { e.preventDefault(); e.stopPropagation(); } }, true); // (Esc closes an enlarged example first)
    $('sheet').addEventListener('cancel', function (e) { if (unzoomExample()) e.preventDefault(); });
    $('sheet').addEventListener('close', function () { unzoomExample(); });
    $('fired-list').addEventListener('click', function (e) { var b = e.target.closest('.rn, .rref'); if (b) openSheet(b.getAttribute('data-rule')); });
    // the banner's line: a click opens the banner over the page, or closes it; so do Esc and a click elsewhere
    $('fired-open').addEventListener('click', function () { st.firedOpen = !st.firedOpen; renderFired(); });
    // the replay of the turn's resolution, in the open banner: Back and Next (or the arrow keys) step, Done ends it
    $('fired-replay').addEventListener('click', startResol);
    $('fired-prev').addEventListener('click', function () { stepResol(-1); });
    $('fired-next').addEventListener('click', function () { stepResol(1); });
    $('fired-done').addEventListener('click', function () { endResol(); renderFired(); try { $('fired-replay').focus({ preventScroll: true }); } catch (e) {} });
    document.addEventListener('keydown', function (e) { if (st.resol && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey && !document.querySelector('dialog[open]') && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); e.stopImmediatePropagation(); stepResol(e.key === 'ArrowRight' ? 1 : -1); } }, true);
    document.addEventListener('click', function (e) { if (st.firedOpen && !$('fired').contains(e.target) && !e.target.closest('.rulepop, dialog')) { if (st.resol) resolClick = e; st.firedOpen = false; renderFired(); } }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && st.firedOpen && !document.querySelector('dialog[open]')) { e.preventDefault(); e.stopImmediatePropagation(); st.firedOpen = false; renderFired(); $('fired-open').focus(); } }, true);
    (function () { // a rule number in a banner (under the board, or under an example of the sheet): the rule itself pops
      // up on a mouse hover, after a short wait, or on keyboard focus; a click or a tap goes to the rule in the sheet
      var pop = null, tm = 0, at = null;
      function shut() { clearTimeout(tm); tm = 0; at = null; if (pop) pop.hidden = true; }
      function show(el) {
        var r = document.getElementById('r-' + el.getAttribute('data-rule')); if (!r) return;
        if (!pop) { pop = document.createElement('div'); pop.className = 'rulepop'; pop.setAttribute('role', 'tooltip'); }
        var h = r.previousElementSibling; while (h && h.tagName !== 'H3') h = h.previousElementSibling;
        var lead = h && h.nextElementSibling ? h.nextElementSibling.querySelector('.rlead') : null; // the sentence that says how the section's rules combine
        var up = /[a-z]$/.test(r.id) ? document.getElementById(r.id.replace(/[a-z]$/, '')) : null; // a rule like 4.1a: the rule it is a case of (4.1) comes first
        if (up && (up === r || (lead && up.contains(lead)))) up = null;
        pop.innerHTML = (h ? '<p class="sec">' + esc(h.textContent) + '</p>' : '') + (lead && !r.contains(lead) ? '<p class="lead">' + lead.innerHTML + '</p>' : '') + (up ? '<p>' + up.innerHTML + '</p>' : '') + '<p>' + r.innerHTML + '</p><p class="popfoot">Click the number for the rules sheet.</p>';
        (el.closest('dialog') || document.body).appendChild(pop); pop.hidden = false; // inside an open dialog, or it would lie under it
        var b = el.getBoundingClientRect(), w = pop.offsetWidth, hh = pop.offsetHeight, x = Math.max(12, Math.min(b.left, window.innerWidth - w - 12));
        var y = b.bottom + 6; if (y + hh > window.innerHeight - 8 && b.top - hh - 6 > 8) y = b.top - hh - 6;
        pop.style.left = x + 'px'; pop.style.top = y + 'px';
      }
      var ref = function (e) { var el = e.target && e.target.closest ? e.target.closest('.fired .rn[data-rule], .fired .rref[data-rule]') : null; return el; };
      document.addEventListener('pointerover', function (e) { var el = ref(e); if (!el || e.pointerType !== 'mouse' || el === at) return; shut(); at = el; tm = setTimeout(function () { tm = 0; var on = false; try { on = el.matches(':hover'); } catch (x) {} if (at === el && on) show(el); }, 220); });
      document.addEventListener('pointerout', function (e) { var el = ref(e); if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) shut(); });
      document.addEventListener('focusin', function (e) { var el = ref(e), v = false; if (!el) return; try { v = el.matches(':focus-visible'); } catch (x) {} if (v) { shut(); at = el; show(el); } });
      document.addEventListener('focusout', function (e) { if (ref(e)) shut(); });
      var hide = function () { if (pop) pop.hidden = true; }; // the page moved under the popup: away with it (a wait that has begun goes on, and shows it if the pointer is still on the number)
      document.addEventListener('click', shut, true); window.addEventListener('scroll', hide, true); window.addEventListener('resize', hide);
    })();
    (function () { // a term of the rules sheet (12-rules.js, GLOSS), in the sheet or in a banner: its definition pops up on a
      // mouse hover, after a short wait, or on keyboard focus; a click (or Enter) goes to the rule that defines it
      var pop = null, tm = 0, at = null;
      function shut() { clearTimeout(tm); tm = 0; at = null; if (pop) pop.hidden = true; }
      function show(el) {
        var k = el.getAttribute('data-gl'), g = GLOSS_BY[k]; if (!g) return;
        if (!pop) { pop = document.createElement('div'); pop.className = 'rulepop'; pop.setAttribute('role', 'tooltip'); }
        pop.innerHTML = '<p class="term">' + esc(el.textContent) + '</p><p>' + ruleRefs(esc(g.d)) + '</p><p class="popfoot">Defined in ' + glossName(k) + '. Click for the rules sheet.</p>';
        (el.closest('dialog') || document.body).appendChild(pop); pop.hidden = false;
        var b = el.getBoundingClientRect(), w = pop.offsetWidth, hh = pop.offsetHeight, x = Math.max(12, Math.min(b.left, window.innerWidth - w - 12));
        var y = b.bottom + 6; if (y + hh > window.innerHeight - 8 && b.top - hh - 6 > 8) y = b.top - hh - 6;
        pop.style.left = x + 'px'; pop.style.top = y + 'px';
      }
      var term = function (e) { return e.target && e.target.closest ? e.target.closest('.gl[data-gl]') : null; };
      document.addEventListener('pointerover', function (e) { var el = term(e); if (!el || e.pointerType !== 'mouse' || el === at) return; shut(); at = el; tm = setTimeout(function () { tm = 0; var on = false; try { on = el.matches(':hover'); } catch (x) {} if (at === el && on) show(el); }, 220); });
      document.addEventListener('pointerout', function (e) { var el = term(e); if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) shut(); });
      document.addEventListener('focusin', function (e) { var el = term(e), v = false; if (!el) return; try { v = el.matches(':focus-visible'); } catch (x) {} if (v) { shut(); at = el; show(el); } });
      document.addEventListener('focusout', function (e) { if (term(e)) shut(); });
      document.addEventListener('click', function (e) { var el = term(e); shut(); if (el) { e.preventDefault(); openSheet(glossRule(el.getAttribute('data-gl'))); } }, true);
      document.addEventListener('keydown', function (e) { var el = term(e); if (el && e.key === 'Enter') { e.preventDefault(); shut(); openSheet(glossRule(el.getAttribute('data-gl'))); } });
      var hide = function () { if (pop) pop.hidden = true; };
      window.addEventListener('scroll', hide, true); window.addEventListener('resize', hide);
    })();
    (function () { // the word PNash (in the list of bots; PNASH_POP) and the clocks (clockPop): what they mean pops up on a mouse
      // hover, after a short wait, on keyboard focus, or on a tap; a tap elsewhere closes it
      var pop = null, tm = 0, at = null;
      function shut() { clearTimeout(tm); tm = 0; at = null; if (pop) pop.hidden = true; }
      function show(el) {
        if (!pop) { pop = document.createElement('div'); pop.className = 'rulepop pnpop'; pop.setAttribute('role', 'tooltip'); }
        var L = el.matches('.pn') ? PNASH_POP : clockPop(el.getAttribute('data-clk')); if (!L) return;
        pop.innerHTML = '<p class="term">' + esc(L[0]) + '</p>' + L.slice(1, -1).map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') + '<p class="popfoot">' + esc(L[L.length - 1]) + '</p>';
        (el.closest('dialog') || document.body).appendChild(pop); pop.hidden = false; at = el;
        var b = el.getBoundingClientRect(), w = pop.offsetWidth, hh = pop.offsetHeight, x = Math.max(12, Math.min(b.left, window.innerWidth - w - 12));
        var y = b.bottom + 6; if (y + hh > window.innerHeight - 8 && b.top - hh - 6 > 8) y = b.top - hh - 6;
        pop.style.left = x + 'px'; pop.style.top = y + 'px';
      }
      var word = function (e) { return e.target && e.target.closest ? e.target.closest('.pn, [data-clk]') : null; };
      document.addEventListener('pointerover', function (e) { var el = word(e); if (!el || e.pointerType !== 'mouse' || el === at) return; shut(); at = el; tm = setTimeout(function () { tm = 0; var on = false; try { on = el.matches(':hover'); } catch (x) {} if (at === el && on) show(el); }, 220); });
      document.addEventListener('pointerout', function (e) { var el = word(e); if (el && e.pointerType === 'mouse' && !(e.relatedTarget && el.contains(e.relatedTarget))) shut(); });
      document.addEventListener('focusin', function (e) { var el = word(e), v = false; if (!el) return; try { v = el.matches(':focus-visible'); } catch (x) {} if (v) { shut(); show(el); } });
      document.addEventListener('focusout', function (e) { if (word(e)) shut(); });
      document.addEventListener('pointerup', function (e) { if (e.pointerType === 'mouse') return; var el = word(e); if (el && !(pop && !pop.hidden && at === el)) { shut(); show(el); } else shut(); }, true); // (a tap: the touch has no hover)
      var hide = function () { if (pop) pop.hidden = true; };
      window.addEventListener('scroll', hide, true); window.addEventListener('resize', hide);
    })();
    $('sheet-body').addEventListener('click', function (e) {
      var b = e.target.closest('.exboard'); if (b) { exClick(b.closest('.ex')); return; }
      if (e.target.id === 'exzoom' || e.target.closest('.exzoom-close')) { unzoomExample(); return; } // (beside the enlarged example, or its Close)
      var r = e.target.closest('.rn[data-rule], .rref[data-rule]'); if (r) { openSheet(r.getAttribute('data-rule')); return; }
      refJump(e);
    });
    function refJump(e) { // a citation mark: to its entry in the reference list
      var c = e.target.closest('a[data-ref]'); if (!c) return; e.preventDefault();
      var t = document.getElementById(c.getAttribute('data-ref')); if (t) t.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    (function () { // the citation's popup opens on a mouse hover (after the pointer has moved over it, and a short wait) or on
      // keyboard focus; never because the sheet opened under a resting pointer or a tap, and never by the focus of opening
      var c = document.querySelector('#sheet-title .cite'), a = c && c.querySelector('a[data-ref]'); if (!a) return;
      var x0 = 0, y0 = 0, moved = false, tm = 0;
      function shut() { clearTimeout(tm); tm = 0; c.classList.remove('open'); }
      c.addEventListener('pointerenter', function (e) { moved = false; x0 = e.clientX; y0 = e.clientY; });
      c.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse' || c.classList.contains('open') || tm) return;
        if (!moved && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) < 3) return;
        moved = true; tm = setTimeout(function () { tm = 0; c.classList.add('open'); }, 220);
      });
      c.addEventListener('pointerleave', shut);
      a.addEventListener('focus', function () { var v = false; try { v = a.matches(':focus-visible'); } catch (e) {} if (v) c.classList.add('open'); });
      a.addEventListener('blur', shut);
      $('sheet').addEventListener('close', shut);
    })();
    $('sheet-title').addEventListener('click', refJump);
    // online
    if (HOST) { // the account (rated games) and the leaderboard
      var A = HOST.account, amsg = function (t) { $('acct-msg').textContent = t || ''; }, busy = false;
      var act = function (f, done) { if (busy) return; busy = true; amsg('Waiting for the passkey…'); f().then(function () { busy = false; amsg(done || ''); }, function (e) { busy = false; amsg((e && e.message) || 'That did not work.'); }); };
      A.onChange(function () { renderAccount(); renderSetup(); renderOnline(); renderGames(); $('on-name').value = HOST.name(); });
      $('acct-create').addEventListener('click', function () { var n = $('acct-name').value.trim(); if (!n) { amsg('Choose a name first.'); return; } act(function () { return A.signUp(n); }, 'Account created. This passkey signs you in from now on. Create a recovery key in case it is lost.'); });
      $('acct-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('acct-create').click(); } });
      $('acct-in').addEventListener('click', function () { act(function () { return A.signIn(); }); });
      $('acct-add').addEventListener('click', function () { act(function () { return A.addPasskey(); }, 'Passkey added.'); });
      $('acct-out').addEventListener('click', function () { act(function () { return A.signOut(); }, 'Signed out.'); });
      // the recovery key: shown once, when it is made (by the passkey's owner, or by a recovery)
      var showKey = function (key, note, done, scan) { // scan: also as a QR code
        $('acct-keytext').textContent = key; $('acct-keynote').textContent = note; $('acct-keydone').textContent = done || 'I have written it down';
        var svg = scan ? HOST.qr(key) : ''; $('acct-qr').innerHTML = svg; $('acct-qr').hidden = !svg; $('acct-keybox').hidden = false; };
      $('acct-phone').addEventListener('click', function () { act(function () { return A.addPasskey(true); }, 'Passkey added.'); });
      // a passkey for another browser or device: a one-time link is shown here, and opened there
      $('acct-link').addEventListener('click', function () { act(function () { return A.linkCode().then(function (code) {
        showKey(location.origin + '/?link=' + code.replace(/-/g, ''), 'Scan this with the phone\'s camera, or open the link in the other browser, within ten minutes. It works once, and gives that browser or phone its own passkey for this account. For a Google passkey, open it in Chrome. The code can also be typed there (Sign in, Have a code?): ' + code, 'Done', true); }); }, 'The link is ready.'); });
      $('acct-code').addEventListener('click', function () { $('acct-linkrow').hidden = !$('acct-linkrow').hidden; if (!$('acct-linkrow').hidden) $('acct-linkcode').focus(); });
      $('acct-linkuse').addEventListener('click', function () { var c = $('acct-linkcode').value.trim(); if (!c) { amsg('Type the code first.'); return; }
        act(function () { return A.linkUse(c).then(function () { $('acct-linkcode').value = ''; $('acct-linkrow').hidden = true; }); }, 'This browser now has its own passkey for the account.'); });
      $('acct-linkcode').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('acct-linkuse').click(); } });
      var linked = /[?&]link=([0-9A-Za-z-]{16,30})(&|$)/.exec(location.search); // opened by such a link: the account dialog, with the code in place
      if (linked) { try { history.replaceState(null, '', location.pathname); } catch (e) {}
        setTimeout(function () { renderAccount(); openDlg($('acctdlg')); if (A.signedIn()) { amsg('This browser is signed in already. Sign out first to add it to another account.'); return; }
          $('acct-linkrow').hidden = false; $('acct-linkcode').value = linked[1]; amsg('This link adds a passkey for an account to this browser. Click “Add this browser”.'); }, 0); }
      $('acct-reckey').addEventListener('click', function () { act(function () { return A.recoveryKey().then(function (k) {
        showKey(k, 'Your recovery key. Write it down and keep it safe: it is shown only now. It opens the account when every passkey is lost. Anyone who has it can do the same.'); }); }, 'Recovery key created. An older one no longer works.'); });
      $('acct-keycopy').addEventListener('click', function () { var k = $('acct-keytext').textContent; try { navigator.clipboard.writeText(k).then(function () { amsg('Copied.'); }, function () { amsg('Select the key and copy it.'); }); } catch (e) { amsg('Select the key and copy it.'); } });
      $('acct-keydone').addEventListener('click', function () { $('acct-keybox').hidden = true; $('acct-keytext').textContent = ''; $('acct-qr').innerHTML = ''; amsg(''); });
      $('acct-lost').addEventListener('click', function () { $('acct-rec').hidden = !$('acct-rec').hidden; if (!$('acct-rec').hidden) $('acct-key').focus(); });
      $('acct-recover').addEventListener('click', function () {
        var k = $('acct-key').value.trim(); if (!k) { amsg('Type the recovery key first.'); return; }
        act(function () { return A.recover(k).then(function (nk) { $('acct-key').value = ''; $('acct-rec').hidden = true;
          showKey(nk, 'The account is yours again, with a new passkey on this device. The old passkeys and the old recovery key no longer work. Your new recovery key, shown only now:'); }); }, 'Recovered.');
      });
      $('acct-key').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('acct-recover').click(); } });
      var keyArm = '';
      $('acct-keys').addEventListener('click', function (e) { // remove a passkey: two clicks
        var b = e.target.closest('button[data-key]'); if (!b) return; var id = b.getAttribute('data-key');
        if (keyArm !== id) { keyArm = id; renderAccount(); var nb = $('acct-keys').querySelector('button[data-key="' + id + '"]'); if (nb) { nb.classList.add('armed'); nb.textContent = 'Remove for good?'; }
          amsg('The device or password manager that holds this passkey can then no longer open the account.'); setTimeout(function () { if (keyArm === id) { keyArm = ''; renderAccount(); } }, 5000); return; }
        keyArm = ''; act(function () { return A.removePasskey(id); }, 'Passkey removed.');
      });
      var delArm = 0;
      $('acct-del').addEventListener('click', function () { // two clicks
        if (Date.now() - delArm > 5000) { delArm = Date.now(); $('acct-del').classList.add('armed'); $('acct-del').textContent = 'Delete for good?'; amsg('This removes the account, its passkeys and its ratings. It cannot be undone.');
          setTimeout(function () { if (Date.now() - delArm >= 5000) { $('acct-del').classList.remove('armed'); $('acct-del').textContent = 'Delete account'; } }, 5100); return; }
        delArm = 0; $('acct-del').classList.remove('armed'); $('acct-del').textContent = 'Delete account';
        act(function () { return A.remove(); }, 'The account is deleted.');
      });
      var bsize = 9, showRanks = function () { // the leaderboard of a board size
        $('boardseg').innerHTML = SIZES.map(function (n) { return '<button type="button" role="radio" data-b="' + n + '" aria-checked="' + (n === bsize) + '">' + n + '×' + n + '</button>'; }).join('');
        $('board-list').innerHTML = '<li class="empty">Loading…</li>'; $('board-note').textContent = '';
        var want = bsize;
        A.leaderboard(bsize).then(function (j) {
          if (want !== bsize) return;
          $('board-list').innerHTML = j.list.map(function (x, i) { return '<li><span class="rk">' + (i + 1) + '</span><span class="nm">' + esc(x.name) + '</span><span class="rt">' + (Math.round(+x.r) || 0) + '</span><span class="gm">' + (Math.round(+x.n) || 0) + ' games</span></li>'; }).join('') || '<li class="empty">Nobody yet.</li>';
          $('board-note').textContent = 'Glicko-2 ratings, as on Lichess. Listed: ' + j.rules.minGames + ' rated games or more on this board, a settled rating (no “?”), and a rated game in the last ' + j.rules.days + ' days.';
        }, function (e) { $('board-list').innerHTML = '<li class="empty">' + esc((e && e.message) || 'Not available.') + '</li>'; });
      };
      $('board-open').addEventListener('click', function () { bsize = st.prefs.size; showRanks(); openDlg($('boarddlg')); });
      $('boardseg').addEventListener('click', function (e) { var b = e.target.closest('button[data-b]'); if (b) { bsize = +b.getAttribute('data-b'); showRanks(); } });
      $('boarddlg-close').addEventListener('click', function () { closeDlg($('boarddlg')); });
      $('boarddlg').addEventListener('click', function (e) { if (e.target === this) closeDlg($('boarddlg')); });
      $('watch-open').hidden = false; // games in progress, to watch
      $('watch-open').addEventListener('click', watchOpen);
      $('watchdlg-close').addEventListener('click', function () { closeDlg($('watchdlg')); });
      $('watchdlg').addEventListener('click', function (e) { if (e.target === this) closeDlg($('watchdlg')); });
      $('watch-list').addEventListener('click', function (e) { var b = e.target.closest('button[data-watch]'); if (b) { closeDlg($('watchdlg')); watchStart(b.getAttribute('data-watch')); } });
      $('acct-open').hidden = false;
      $('acct-open').addEventListener('click', function () { renderAccount(); openDlg($('acctdlg')); A.refresh(); }); // (another device may have changed the account)
      $('acctdlg-close').addEventListener('click', function () { closeDlg($('acctdlg')); });
      $('acctdlg').addEventListener('click', function (e) { if (e.target === this) closeDlg($('acctdlg')); });
      $('on-name').value = HOST.name(); renderAccount();
      $('on-name').addEventListener('change', function () { $('on-name').value = HOST.setName($('on-name').value); net.names = {}; renderOnline(); if (st.game && st.game.online) { syncOppName(); render(); } });
    }
    var inGame = function () { if (!onlineBusy()) return false; toast('Finish your own game first.'); return true; }; // (an online game in progress is not left by starting another)
    $('on-create').addEventListener('click', function () { if (inGame()) return; closeNew(); net.seek = null; netHost(); });
    $('on-seek').addEventListener('click', function () { if (inGame()) return; closeNew(); netSeek(); });
    $('on-join').addEventListener('click', function () { if (inGame()) return; netJoin($('on-code').value); });
    $('on-code').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); if (!inGame()) netJoin(this.value); } });
    $('on-list').addEventListener('click', function (e) { var b = e.target.closest('button[data-join]'); if (b && !inGame()) netJoin(b.getAttribute('data-join')); });
    ['on-status', 'on-status2'].forEach(function (id) { $(id).addEventListener('click', function (e) {
      if (e.target.closest('.on-cancel')) { seekStop(); return; }
      if (e.target.closest('.on-unwatch')) { watchStop(); return; }
      if (e.target.closest('.on-link') && net.g) { copyText(inviteLink(net.g.code), 'Invite link copied'); return; }
      if (e.target.closest('.on-here')) { net.away = null; if (!netResume()) net.msg = 'That game is over or no longer saved in this browser.'; renderOnline(); } }); });
    $('clockseg').addEventListener('click', function (e) { var b = e.target.closest('[data-clock]'); if (b) choose({ clock: b.getAttribute('data-clock') }); });
    $('searchseg').addEventListener('click', function (e) { var b = e.target.closest('[data-sims]'); if (b) choose({ sims: +b.getAttribute('data-sims') }); });
    setInterval(tickClock, 200);
    $('ladder').addEventListener('click', function (e) { var b = e.target.closest('.rung'); if (b) choose({ opp: b.getAttribute('data-id') }); });
    // replay
    $('rp-first').addEventListener('click', function () { goto(0); });
    $('rp-prev').addEventListener('click', function () { goto((st.rv === null ? st.game.records.length : st.rv) - 1); });
    $('rp-next').addEventListener('click', function () { if (st.rv !== null) goto(st.rv + 1, true); });
    $('rp-last').addEventListener('click', function () { goto(st.game.records.length); });
    $('rp-slider').addEventListener('input', function () { goto(+this.value); });
    $('rp-play').addEventListener('click', playFromHere);
    $('rp-sandbox').addEventListener('click', sandboxFrom);
    $('sb-size').addEventListener('change', sandboxSize); $('sb-bots').addEventListener('click', botsToggle); $('sb-bot').addEventListener('change', botsPick);
    $('sb-undo').addEventListener('click', sandboxUndo); $('sb-redo').addEventListener('click', sandboxRedo); $('sb-resume').addEventListener('click', sandboxResume); $('sb-back').addEventListener('click', sandboxLeave);
    document.addEventListener('keydown', function (e) { // the sandbox: Ctrl+Z takes back, Ctrl+Y (or Ctrl+Shift+Z) plays again; not while typing or in a dialog
      var g = st.game; if (!g || !g.self || !(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]')) return;
      var t = e.target, tag = t && t.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      var key = (e.key || '').toLowerCase();
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); sandboxUndo(); } else if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); sandboxRedo(); }
    });
    $('rp-live').addEventListener('click', function () { goto(st.game.records.length); });
    $('turns').addEventListener('click', function (e) { var b = e.target.closest('.row'); if (b) goto(+b.getAttribute('data-t')); });
    // records
    $('copy').addEventListener('click', function () {
      if (st.game && (st.game.init || st.game.px)) { toast('A game from set stones has no record to copy: a record starts from the empty board.'); return; }
      var text = recordText(), btn = this;
      function done(msg) { btn.textContent = msg; setTimeout(function () { btn.textContent = 'Copy record'; }, 1800); }
      function fallback() { var ta = $('record'); ta.hidden = false; ta.value = text; ta.focus(); ta.select(); done('Select and copy the text'); }
      try { navigator.clipboard.writeText(text).then(function () { done('Copied'); }, fallback); } catch (e) { fallback(); }
    });
    $('glist').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-act]'); if (!b) return;
      var id = b.getAttribute('data-id'), act = b.getAttribute('data-act');
      if (act === 'del') {
        if (confirmDel === id) { confirmDel = null; deleteSaved(id); return; }
        confirmDel = id; renderGames();
        setTimeout(function () { if (confirmDel === id) { confirmDel = null; renderGames(); } }, 3000);
        return;
      }
      confirmDel = null; openSaved(id, act);
    });
    window.addEventListener('storage', function (e) { if (e.key === LKEY || e.key === null) { localList = null; renderGames(); } });
    $('loadbtn').addEventListener('click', function () { showLoad($('loadpanel').hidden); });
    $('loadcancel').addEventListener('click', function () { showLoad(false); });
    $('loadgo').addEventListener('click', function () { tryLoad($('loadtext').value); });
    $('loadfile').addEventListener('change', function () {
      var f = this.files && this.files[0], input = this; if (!f) return;
      if (f.size > 200000) { $('loaderr').textContent = 'That file is too large for a game record.'; input.value = ''; return; }
      var rd = new FileReader();
      rd.onload = function () { $('loadtext').value = String(rd.result); tryLoad($('loadtext').value); input.value = ''; };
      rd.onerror = function () { $('loaderr').textContent = 'The file could not be read.'; input.value = ''; };
      rd.readAsText(f);
    });
  }

  var toastTimer = 0;
  function inviteLink(code) { return location.origin + '/?join=' + code; }
  function copyText(text, msg) { // to the clipboard; where the browser refuses, the text is shown selected instead
    function fallback() {
      if (document.querySelector('dialog[open]')) { toast('This browser did not allow the copy. Select the text and copy it.'); return; } // (the record box is behind the dialog; the text is in the dialog itself)
      var ta = $('record'); ta.hidden = false; ta.value = text; ta.focus(); ta.select(); toast('Select and copy the text');
    }
    try { navigator.clipboard.writeText(text).then(function () { toast(msg); }, fallback); } catch (e) { fallback(); }
  }
  function toast(msg) { var el = $('toast'); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.hidden = true; }, Math.min(15000, Math.max(2600, 55 * String(msg).length))); } // (a long message stays long enough to be read)

