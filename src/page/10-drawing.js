  // ---------- drawing ----------
  var GRAD = ['', 'gB', 'gW', 'gQ'];
  function stone(i, k, cls, cyan) { // cyan: a q-stone that blocks a capture, when the option asks for the color
    var grad = cyan && k === 3 ? 'gCy' : GRAD[k], r = fx(18.4 * SC);
    return '<g transform="translate(' + fx(X(i)) + ' ' + fx(Y(i)) + ')"><g class="body ' + (cls || '') + '"><circle class="shade" cx="' + fx(1.2 * SC) + '" cy="' + fx(1.8 * SC) + '" r="' + r + '"/>' +
      '<circle class="face k' + k + '" r="' + r + '" fill="url(#' + grad + ')"/></g></g>';
  }
  function ghost(i, c, cls) {
    return '<g class="ghost ' + cls + '" transform="translate(' + fx(X(i)) + ' ' + fx(Y(i)) + ')"><circle r="' + fx(18.4 * SC) + '" fill="url(#' + GRAD[c] + ')"/>' +
      (cls === 'hover' ? '' : '<circle class="ring" r="' + fx(22 * SC) + '"/>') + '</g>';
  }
  function areaOf(k) {
    var own = S.territory(k), b = 0, w = 0;
    for (var i = 0; i < N; i++) { if (k[i] === 1 || own[i] === 1) b++; else if (k[i] === 2 || own[i] === 2) w++; }
    return { b: b, w: w, own: own };
  }
  // the stones without liberties: 1 = in a standoff (next to opponent stones, or a q-stone, without liberties either; or
  // held by a q-stone as in condition (2)), 2 = left over (no such neighbour: rules A and B keep them, rule D captures them)
  function libertyMarks(k) {
    var mark = new Int8Array(N), cid = new Int16Array(N).fill(-1), comps = [], K = Int8Array.from(k), i;
    for (i = 0; i < N; i++) { if (!k[i] || cid[i] >= 0) continue;
      var c = { kind: k[i], cells: [], libs: false }, st = [i]; cid[i] = comps.length;
      while (st.length) { var u = st.pop(); c.cells.push(u);
        S.NBR[u].forEach(function (q) { if (!k[q]) c.libs = true; else if (k[q] === c.kind && cid[q] < 0) { cid[q] = comps.length; st.push(q); } }); }
      comps.push(c); }
    comps.forEach(function (c, ci) {
      if (c.libs || c.kind === 3) return;
      var o = 3 - c.kind, partner = false;
      c.cells.forEach(function (p) { S.NBR[p].forEach(function (q) {
        if (partner || !k[q] || cid[q] === ci) return;
        if (k[q] === o && !comps[cid[q]].libs) partner = true;
        else if (k[q] === 3) {
          if (S.stoneTrappedAny(K, q, c.kind)) partner = true;
          else S.NBR[q].forEach(function (z) { if (k[z] === o && !comps[cid[z]].libs) partner = true; }); } }); });
      c.cells.forEach(function (p) { mark[p] = partner ? 1 : 2; }); });
    return mark;
  }
  function drawBoard(disp, fxo) {
    var fx_ = fxo || {};
    var g = st.game, k = disp.k, s = disp.s, html = '', marks = '', area = '', i;
    var lastT = fx_.lastT !== undefined ? fx_.lastT : disp.next - 1, still = !fx_.fresh && !fx_.gone;
    var dead = still ? deadShown() : null, deadAt = {}; if (dead) dead.forEach(function (p) { deadAt[p] = 1; });
    if (still && (st.prefs.area || disp.ended || dead)) {
      var own = S.territory(dead ? k.map(function (v, p) { return deadAt[p] ? 0 : v; }) : k);
      var tw = fx(10 * Math.min(1, SC * 1.15));
      for (i = 0; i < N; i++) if (own[i]) area += '<rect class="terr k' + own[i] + '" x="' + fx(X(i) - tw / 2) + '" y="' + fx(Y(i) - tw / 2) + '" width="' + tw + '" height="' + tw + '" rx="1.5"/>';
    }
    var flip = {}; (fx_.flip || []).forEach(function (f) { flip[f[0]] = 1; });
    var lm = still && g.rule !== 'D' ? libertyMarks(k) : null, nLeft = 0, cy = st.prefs.cyan ? blockedQ(NS, k) : {}, nCy = 0; // rule D leaves no leftover stones
    for (i = 0; i < N; i++) {
      var kk = k[i]; if (!kk) continue;
      var m = lm ? lm[i] : 0; if (m === 2) nLeft++;
      html += stone(i, kk, (fx_.fresh && s[i] === fx_.fresh ? 'pop' : (flip[i] ? 'flip' : '')) + (m === 2 ? ' left' : '') + (deadAt[i] ? ' dead' : ''), cy[i]); if (cy[i]) nCy++;
      if (deadAt[i]) { var dx = 6.5 * SC; marks += '<path class="deadx" style="stroke-width:' + fx(2.6 * SC) + '" d="M' + fx(X(i) - dx) + ' ' + fx(Y(i) - dx) + 'L' + fx(X(i) + dx) + ' ' + fx(Y(i) + dx) + 'M' + fx(X(i) + dx) + ' ' + fx(Y(i) - dx) + 'L' + fx(X(i) - dx) + ' ' + fx(Y(i) + dx) + '"/>'; }
      if (st.prefs.stamps) marks += '<text class="stamp on' + kk + (s[i] === lastT && !fx_.fresh ? ' last' : '') + '" x="' + fx(X(i)) + '" y="' + fx(Y(i) + 4.5 * SC) + '" style="font-size:' + fx(13 * Math.max(SC, 0.55)) + 'px">' + s[i] + '</text>';
      else if (still && lastT > 0 && s[i] === lastT) marks += '<circle class="lastm on' + kk + '" cx="' + fx(X(i)) + '" cy="' + fx(Y(i)) + '" r="' + fx(5.5 * SC) + '"/>';
    }
    (fx_.gone || []).forEach(function (gi) { html += stone(gi[0], gi[1], 'gone'); });
    if (fx_.burst >= 0) marks += '<circle class="burst" cx="' + fx(X(fx_.burst)) + '" cy="' + fx(Y(fx_.burst)) + '" r="' + fx(20 * SC) + '"/>';
    if (still && st.rv === null && g.live && !g.ended && !g.scoring) {
      if (st.committed !== null && st.committed >= 0) marks += ghost(st.committed, g.userColor, 'sealed');
      else if (st.sel >= 0) marks += ghost(st.sel, g.userColor, 'chosen');
      var cc = st.coach;
      if (cc && cc.state === 'done' && cc.gid === g.id && cc.t === g.view.next && st.committed === null)
        cc.res.opp.forEach(function (o, j) { if (o.a >= 0 && !k[o.a]) marks += '<g class="coachmark" transform="translate(' + fx(X(o.a)) + ' ' + fx(Y(o.a)) + ')"><circle r="' + fx(9 * SC) + '"/><text y="' + fx(4 * SC) + '" style="font-size:' + fx(12 * SC) + 'px">' + (j + 1) + '</text></g>'; });
    }
    var ar = still && anaRes();
    if (ar && ar.B) (ana.side ? ar.W : ar.B).forEach(function (x, j) {
      if (x.a < 0 || k[x.a] || x.share < 0.01) return;
      marks += '<g class="anaspot ' + (ana.side ? 'aw' : 'ab') + '" transform="translate(' + fx(X(x.a)) + ' ' + fx(Y(x.a)) + ')"><circle r="' + fx((6 + 16 * Math.sqrt(x.share)) * SC) + '" style="opacity:' + (0.25 + 0.6 * Math.sqrt(x.share)).toFixed(2) + '"/>' +
        (j < 3 ? '<text y="' + fx(4 * SC) + '" style="font-size:' + fx(11 * SC) + 'px">' + Math.round(100 * x.share) + '</text>' : '') + '</g>';
    });
    if (still && st.rv && g.review && g.review[st.rv - 1] && fx_.lastT === st.rv) {
      var rb = g.review[st.rv - 1], mine = g.history[st.rv - 1][g.userColor === S.B ? 0 : 1];
      if (rb.best >= 0 && rb.best !== mine && !k[rb.best]) marks += '<circle class="bestring" cx="' + fx(X(rb.best)) + '" cy="' + fx(Y(rb.best)) + '" r="' + fx(21 * SC) + '"/>';
    }
    $('area').innerHTML = area; $('stones').innerHTML = html; $('marks').innerHTML = marks;
    if (still) { $('lg-left').hidden = !nLeft; $('lg-cy').hidden = !nCy; $('legend').hidden = !nLeft && !nCy; }
  }
  function drawCurrent() { if (st.rv === null) drawBoard(st.game.view); else drawBoard(displayAt(st.rv), { lastT: st.rv }); }
  function drawHover() {
    var g = st.game, out = '';
    if (g && canAct()) {
      if (st.hover >= 0 && st.hover !== st.sel && !g.view.k[st.hover]) out += ghost(st.hover, g.userColor, 'hover');
      if (st.kbd) out += '<rect class="cursor" x="' + fx(X(st.cursor) - 19 * SC) + '" y="' + fx(Y(st.cursor) - 19 * SC) + '" width="' + fx(38 * SC) + '" height="' + fx(38 * SC) + '" rx="' + fx(5 * SC) + '"/>';
    }
    $('hover').innerHTML = out;
  }
  function playAnim(rec, done) { // the placement, then the captures fading and the q-stones turning
    var tok = ++st.anim; st.animating = true; st.hover = -1; drawHover();
    drawBoard(rec.placed, { fresh: rec.t, burst: rec.conflict ? rec.m0 : -1, lastT: rec.t });
    setTimeout(function () {
      if (tok !== st.anim) return;
      var after = rec.after, gone = [];
      for (var i = 0; i < N; i++) if (rec.placed.k[i] && !after.k[i]) gone.push([i, rec.placed.k[i]]);
      drawBoard(after, { gone: gone, flip: rec.recolored, lastT: rec.t });
      setTimeout(function () { if (tok !== st.anim) return; st.animating = false; done(); }, gone.length || rec.recolored.length ? 500 : 0);
    }, 560);
  }
  function animate(rec) {
    if (noMotion()) { render(); return; }
    playAnim(rec, render); renderPanels();
  }

