  // ---------- start: a game in progress or a loaded record comes back (after an update of the page, or from this
  // browser's storage) ----------
  function boot(hot) {
    var saved = loadSaved();
    if (saved && saved.prefs) Object.keys(st.prefs).forEach(function (k) {
      var pv = saved.prefs.pv; if (k === 'pv') return; // (the version of the defaults the prefs were stored under: stored before a default changed, the new default applies)
      if (!(pv >= 2) && (k === 'oneclick' || k === 'anim')) return; if (!(pv >= 3) && k === 'zen') return; // (2: one-click moves on, animation off; 3: zen mode off; a later version keeps them)
      if (saved.prefs[k] !== undefined) st.prefs[k] = saved.prefs[k]; });
    st.prefs.rule = 'D'; // the paper's rules: the only rules played (A and B are gone)
    try { localStorage.removeItem('sgo-arena-allrules'); } catch (e) {} // the old flag of rules A and B
    if (SIZES.indexOf(st.prefs.size) < 0) st.prefs.size = 9;
    Object.keys(KEYS).forEach(function (k) { var v = st.prefs[k]; if (typeof v !== 'string' || !v || v.length > 40) st.prefs[k] = KEYS[k]; });
    var kv = Object.keys(KEYS).map(function (k) { return st.prefs[k]; }); if (kv.some(function (v, i) { return kv.indexOf(v) !== i; })) Object.keys(KEYS).forEach(function (k) { st.prefs[k] = KEYS[k]; }); // (two actions on one key: the defaults)
    st.prefs.color = 'black';
    if (CLOCKS.indexOf(st.prefs.clock) < 0) st.prefs.clock = 'none';
    if (!st.prefs.puz || typeof st.prefs.puz !== 'object' || Array.isArray(st.prefs.puz)) st.prefs.puz = {}; // the puzzles solved, by their names
    if (!st.prefs.tut || typeof st.prefs.tut !== 'object' || Array.isArray(st.prefs.tut)) st.prefs.tut = {}; // the lessons done, by their names
    gpuEarly();
    { var a0 = findAgent(st.prefs.rule, st.prefs.opp, st.prefs.size); st.prefs.opp = a0.base || a0.id; // (g60+, the old choice: g60 at 800 simulations, here 400)
      st.prefs.sims = fitSims(a0.base ? a0.sims : typeof st.prefs.sims === 'number' ? st.prefs.sims : 100); }
    wire(); connect();
    var c = (hot && hot.game) || (saved && saved.game), ok = false;
    // (what storage holds is read as text someone else may have written: each field is checked, and a game that
    // still cannot be put up is left out, so the page starts whatever is there)
    try { if (c && c.rule === 'D' && Array.isArray(c.history) && c.history.length && (c.userColor === 1 || c.userColor === 2) && !(c.cm > SITE_RULES)) { // (not a game of rules newer than this page's)
      var cs = SIZES.indexOf(c.size) >= 0 ? c.size : 9, csid = typeof c.sid === 'string' ? c.sid : null, isPt = function (x) { return Number.isInteger(x) && x >= 0 && x < cs * cs; };
      var cex = { resumes: Array.isArray(c.resumes) ? c.resumes.filter(Number.isInteger) : [], agreed: c.agreed && Array.isArray(c.agreed.dead) && c.agreed.dead.every(isPt) ? { dead: c.agreed.dead } : null,
        clock: c.clock && typeof c.clock.key === 'string' ? c.clock : null, time: c.time === 1 || c.time === 2 ? c.time : 0, resign: c.resign === 1 || c.resign === 2 ? c.resign : 0, self: c.self === 1, nm: c.nm === 1, cm: c.cm >= 1 && c.cm <= SITE_RULES ? c.cm : 0, disp: Number.isInteger(c.disp) && c.disp >= 0 ? c.disp : null, // (a game from before checkmate came keeps the old rules)
        from: c.from && typeof c.from.opp === 'string' ? { opp: c.from.opp, uc: c.from.uc === 2 ? 2 : 1, disp: Number.isInteger(c.from.disp) && c.from.disp >= 0 ? c.from.disp : null, sid: typeof c.from.sid === 'string' ? c.from.sid : null, t: Number.isInteger(c.from.t) ? c.from.t : 0, zen: c.from.zen === true,
          back: c.from.back && typeof c.from.back.sid === 'string' ? { sid: c.from.back.sid, live: !!c.from.back.live } : null, // (Exit sandbox and its key: back to the game, from the saved games)
          clock: c.from.clock && typeof c.from.clock.key === 'string' ? { key: c.from.clock.key, my: +c.from.clock.my || 0, op: c.from.clock.op === null ? null : typeof c.from.clock.op === 'number' ? c.from.clock.op : undefined } : null } : null };
      var older = null; // (the website: a game of older rules, read under the current ones, or not opened)
      if (c.live === false) { ok = openRecord(c.rule, c.opp === 'online' ? 'online' : c.opp, c.userColor, c.history, c.rv, csid, cs, typeof c.label === 'string' ? c.label.slice(0, 60) : null, cex); if (!SWITCHES) older = olderNote(c.cm, ok, false); }
      else if (!c.ended) { startGame(c.rule, c.opp, c.userColor, c.history, csid, cs, cex); ok = true; if (typeof c.rv === 'number') goto(c.rv); if (!SWITCHES) older = olderNote(c.cm, !!st.game && st.game.history.length === c.history.length, true); }
      if (older) toast(older);
    } } catch (e) { ok = false; }
    // a game in progress came back: zen mode is open to it. Nothing to resume: the page puts a game up by itself (no
    // zen mode in it), unless a game the user had just started, with no turn played yet, was on view
    var left = null; try { left = localStorage.getItem(NKEY); } catch (e) {}
    var inv = HOST ? /[?&]join=([0-9a-z]{6})(&|$)/i.exec(location.search) : null;
    // nothing to resume: a demo game on the board (08d-demo.js), unless an online game calls
    if (!ok) { var auto = !(c && c.auto === 0 && c.live !== false && !c.ended && Array.isArray(c.history) && !c.history.length);
      if (!(auto && !inv && !left && demoStart())) startFromPrefs(auto); }
    initAccount(); gpuProbe();
    if (inv) { // an invite link: straight into that game; the address is cleaned so that a reload does not join again
      net.wantJoin = inv[1].toLowerCase(); st.vs = 'person'; st.pm = 'join';
      try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
      net.msg = 'Joining ' + net.wantJoin.toUpperCase() + '…'; netNeed();
    } else if (left) netNeed(); // an online game was in progress here
    (window.requestAnimationFrame || setTimeout)(function () { setTimeout(grain, 0); }); // the board first, then its grain
    try { if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(function () { return { game: snapGame() }; }); } catch (e) {}
  }
  var hot = window.claude && window.claude.hot;
  if (hot && hot.ready) hot.ready(boot); else boot((hot && hot.data) || {});
}
// ---------- start: the engine first (engine.wasm, compiled off the page's thread by the browser), then the page ----------
(function () {
  function fail() { var m = document.getElementById('msg'); if (m) m.textContent = 'This browser cannot run the game engine (WebAssembly).'; }
  try {
    var bin = atob(document.getElementById('engine-wasm').textContent.replace(/\s+/g, '')), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    ENGINE_BYTES = a;
    SGOW.create(a).then(function (r) {
      window.SGO = r.SGO; window.ZS = r.ZS;
      try { sgoMain(); } catch (e) { setTimeout(function () { throw e; }, 0); } // an error of the page is the page's, not the engine's
    }, fail);
  } catch (e) { fail(); }
})();
