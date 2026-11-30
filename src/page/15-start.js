  // ---------- start: a game in progress or a loaded record comes back (after an update of the page, or from this
  // browser's storage) ----------
  function boot(hot) {
    var saved = loadSaved();
    if (saved && saved.prefs) Object.keys(st.prefs).forEach(function (k) {
      if (saved.prefs.pv !== 2 && (k === 'oneclick' || k === 'anim' || k === 'pv')) return; // stored before these two changed their defaults: the new defaults apply
      if (saved.prefs[k] !== undefined) st.prefs[k] = saved.prefs[k]; });
    if (!AGENTS[st.prefs.rule] || (!allRules && st.prefs.rule !== 'D')) st.prefs.rule = 'D';
    applyRulesFlag(); $('arena-title').addEventListener('click', titleClick);
    window.addEventListener('hashchange', function () { if (/(^#|[#&])allrules\b/.test(location.hash) && !allRules) setAllRules(true); });
    if (SIZES.indexOf(st.prefs.size) < 0) st.prefs.size = 9;
    Object.keys(KEYS).forEach(function (k) { var v = st.prefs[k]; if (typeof v !== 'string' || !v || v.length > 40) st.prefs[k] = KEYS[k]; });
    if (st.prefs.kRules === st.prefs.kAsk) { st.prefs.kRules = KEYS.kRules; st.prefs.kAsk = KEYS.kAsk; }
    st.prefs.color = 'black';
    if (CLOCKS.indexOf(st.prefs.clock) < 0) st.prefs.clock = 'none';
    st.prefs.opp = findAgent(st.prefs.rule, st.prefs.opp, st.prefs.size).id;
    wire(); connect();
    var c = (hot && hot.game) || (saved && saved.game), ok = false;
    if (c && AGENTS[c.rule] && Array.isArray(c.history) && c.history.length && (c.userColor === 1 || c.userColor === 2)) {
      var cs = SIZES.indexOf(c.size) >= 0 ? c.size : 9;
      var cex = { resumes: Array.isArray(c.resumes) ? c.resumes : [], agreed: c.agreed || null, clock: c.clock && typeof c.clock.key === 'string' ? c.clock : null, time: c.time || 0, resign: c.resign || 0 };
      if (c.live === false) ok = openRecord(c.rule, c.opp, c.userColor, c.history, c.rv, c.sid, cs, null, cex);
      else if (!c.ended) { startGame(c.rule, c.opp, c.userColor, c.history, c.sid, cs, cex); ok = true; if (typeof c.rv === 'number') goto(c.rv); }
    }
    // a game in progress came back: zen mode is open to it. Nothing to resume: the page puts a game up by itself (no
    // zen mode in it), unless a game the user had just started, with no turn played yet, was on view
    if (!ok) startFromPrefs(!(c && c.auto === 0 && c.live !== false && !c.ended && Array.isArray(c.history) && !c.history.length));
    initAccount(); gpuProbe();
    var left = null; try { left = localStorage.getItem(NKEY); } catch (e) {}
    var inv = HOST ? /[?&]join=([0-9a-z]{6})(&|$)/i.exec(location.search) : null;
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
