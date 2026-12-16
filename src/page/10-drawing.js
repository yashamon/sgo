  // ---------- drawing ----------
  var GRAD = ['', 'gB', 'gW', 'gQ'];
  function stone(i, k, cls, cyan) { // cyan: a red stone that blocks a capture, when the option asks for the color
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
  // the owner of each empty or dead point by a checkmate's count: the color of the count's stone there, or its region's
  function mateOwn(mt, k, deadAt) {
    var terr = S.territory(mt.k), own = new Array(N).fill(0);
    for (var i = 0; i < N; i++) if (!k[i] || deadAt[i]) own[i] = mt.k[i] === 1 || mt.k[i] === 2 ? mt.k[i] : terr[i];
    return own;
  }
  function drawBoard(disp, fxo) {
    var fx_ = fxo || {};
    var g = st.game, k = disp.k, s = disp.s, html = '', marks = '', area = '', i;
    var lastT = fx_.lastT !== undefined ? fx_.lastT : disp.next - 1, still = !fx_.fresh && !fx_.gone && !fx_.step; // step: a step of the replay of a turn's resolution (12-rules.js)
    var dead = still ? deadShown() : null, deadAt = {}; if (dead) dead.forEach(function (p) { deadAt[p] = 1; });
    var mt = still ? mateShown() : null;
    if (still && (st.prefs.area || disp.ended || dead)) {
      var own = mt ? mateOwn(mt, k, deadAt) : S.territory(dead ? k.map(function (v, p) { return deadAt[p] ? 0 : v; }) : k);
      var tw = fx(10 * Math.min(1, SC * 1.15));
      for (i = 0; i < N; i++) if (own[i]) area += '<rect class="terr k' + own[i] + '" x="' + fx(X(i) - tw / 2) + '" y="' + fx(Y(i) - tw / 2) + '" width="' + tw + '" height="' + tw + '" rx="1.5"/>';
    }
    var flip = {}; (fx_.flip || []).forEach(function (f) { flip[f[0]] = 1; });
    var cy = st.prefs.cyan ? blockedQ(NS, k, !(st.game && ((placeOf(st.game.rule, st.game.cm) | (st.game.px || 0)) & 512))) : {}, nCy = 0; // (Condition 2 of the paper, in a game before the simplified captures)
    for (i = 0; i < N; i++) {
      var kk = k[i]; if (!kk) continue;
      html += stone(i, kk, (fx_.fresh && s[i] === fx_.fresh ? 'pop' : (flip[i] ? 'flip' : '')) + (deadAt[i] ? ' dead' : ''), cy[i]); if (cy[i]) nCy++;
      if (mt && !deadAt[i] && (mt.k[i] === 1 || mt.k[i] === 2) && mt.k[i] !== kk) { var gw = fx(10 * Math.min(1, SC * 1.15)); // a stone a checkmate's count gives to the other player: it stands, with a square of his color on it
        marks += '<rect class="terr k' + mt.k[i] + ' given" x="' + fx(X(i) - gw / 2) + '" y="' + fx(Y(i) - gw / 2) + '" width="' + gw + '" height="' + gw + '" rx="1.5"/>'; }
      if (deadAt[i]) { var dx = 6.5 * SC; marks += '<path class="deadx" style="stroke-width:' + fx(2.6 * SC) + '" d="M' + fx(X(i) - dx) + ' ' + fx(Y(i) - dx) + 'L' + fx(X(i) + dx) + ' ' + fx(Y(i) + dx) + 'M' + fx(X(i) + dx) + ' ' + fx(Y(i) - dx) + 'L' + fx(X(i) - dx) + ' ' + fx(Y(i) + dx) + '"/>'; }
      if (st.prefs.stamps) marks += '<text class="stamp on' + kk + (s[i] === lastT && !fx_.fresh ? ' last' : '') + '" x="' + fx(X(i)) + '" y="' + fx(Y(i) + 4.5 * SC) + '" style="font-size:' + fx(13 * Math.max(SC, 0.55)) + 'px">' + s[i] + '</text>';
      else if (still && lastT > 0 && s[i] === lastT) marks += '<circle class="lastm on' + kk + '" cx="' + fx(X(i)) + '" cy="' + fx(Y(i)) + '" r="' + fx(5.5 * SC) + '"/>';
    }
    (fx_.gone || []).forEach(function (gi) { html += stone(gi[0], gi[1], 'gone'); });
    (fx_.rmv || []).forEach(function (gi) { html += stone(gi[0], gi[1], 'rmv'); }); // (the replay: the stones a step removed, left faint)
    (fx_.ring || []).forEach(function (f) { marks += '<circle class="rring" cx="' + fx(X(f[0])) + '" cy="' + fx(Y(f[0])) + '" r="' + fx(22 * SC) + '"/>'; }); // (the red stones it recolored)
    if (fx_.burst >= 0) marks += '<circle class="burst" cx="' + fx(X(fx_.burst)) + '" cy="' + fx(Y(fx_.burst)) + '" r="' + fx(20 * SC) + '"/>';
    if (still && st.rv === null && g.live && !g.ended && !g.scoring) {
      if (g.self) { // training: Black's held move, and the point selected for the side being chosen
        if (st.self0 !== null && st.self0 >= 0) marks += ghost(st.self0, S.B, 'sealed');
        if (st.sel >= 0) marks += ghost(st.sel, st.self0 === null ? S.B : S.W, 'chosen');
      } else if (st.committed !== null && st.committed >= 0) marks += ghost(st.committed, g.userColor, 'sealed');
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
    if (still && fgaView(g)) marks += fgaMarks(g, st.rv === null ? g.records.length : st.rv, k); // the game analysis on view
    if (still && g.puzzle) marks += puzzleMarks(k);
    $('area').innerHTML = area; $('stones').innerHTML = html; $('marks').innerHTML = marks;
    if (still) { $('lg-cy').hidden = !nCy; $('legend').hidden = !nCy; }
  }
  // ---------- the game analysis on the board (04-coach.js; the position after kk turns is on view, k its points) ----------
  // each side's top moves there, by point: [Black's number or 0, White's]. The first choice always, the others from
  // FGA.show of the visits; a pass has no point
  function fgaSpots(g, kk, k) {
    var tp = fgaTops(g, kk), out = {}; if (!tp) return out;
    tp.forEach(function (e, c) { e.top.forEach(function (x, j) { if (x.a < 0 || k[x.a] || (j && x.share < FGA.show)) return; (out[x.a] = out[x.a] || [0, 0])[c] = j + 1; }); });
    return out;
  }
  function fgaMarks(g, kk, k) {
    var out = '', sp = fgaSpots(g, kk, k), R = 17.8 * SC, r = fx(R), f1 = fx(Math.max(14 * SC, 8.5)), f2 = fx(Math.max(12 * SC, 7)); // (the numbers stay readable on 19×19)
    Object.keys(sp).forEach(function (p) {
      var v = sp[p], h = '<g class="fgag" data-p="' + p + '" transform="translate(' + fx(X(+p)) + ' ' + fx(Y(+p)) + ')">';
      if (v[0] && v[1]) h += '<path class="gs b" fill="url(#gB)" d="M0 -' + r + 'A' + r + ' ' + r + ' 0 0 0 0 ' + r + 'Z"/><path class="gs w" fill="url(#gW)" d="M0 -' + r + 'A' + r + ' ' + r + ' 0 0 1 0 ' + r + 'Z"/>' +
        '<text class="b" x="' + fx(-R * 0.48) + '" y="' + fx(f2 * 0.35) + '" style="font-size:' + f2 + 'px">' + v[0] + '</text><text class="w" x="' + fx(R * 0.48) + '" y="' + fx(f2 * 0.35) + '" style="font-size:' + f2 + 'px">' + v[1] + '</text>';
      else h += '<circle class="gs ' + (v[0] ? 'b' : 'w') + '" r="' + r + '" fill="url(#' + GRAD[v[0] ? 1 : 2] + ')"/><text class="' + (v[0] ? 'b' : 'w') + '" y="' + fx(f1 * 0.35) + '" style="font-size:' + f1 + 'px">' + (v[0] || v[1]) + '</text>';
      out += h + '</g>';
    });
    var A = fgaCalc(g), m = kk >= 1 && A ? A.mv[kk - 1] : null; // the marks of the turn on view
    if (m) { var same = m[0].played === m[1].played, br = 8.8 * Math.max(SC, 0.62), d = 12.6 * SC;
      m.forEach(function (e, c) {
        if (!e.mark || e.played < 0) return;
        out += '<g class="fgab ' + fgaCls(e.mark) + '" transform="translate(' + fx(X(e.played) + (same && !c ? -d : d)) + ' ' + fx(Y(e.played) - d) + ')"><circle r="' + fx(br) + '"/><text y="' + fx(br * 0.4) + '" style="font-size:' + fx(br * (e.mark.length > 1 ? 1.12 : 1.4)) + 'px">' + e.mark + '</text><title>' + (c ? 'White' : 'Black') + '’s ' + coord(e.played) + ': ' + FGA_WORDS[e.mark] + '</title></g>';
      }); }
    return out;
  }
  // the top move under the pointer (st.hover), or the one tapped (st.tip): its winning chance when the other side
  // plays its own first choice, in a small box next to the stone (no banner: the panel stays as it is)
  function fgaTipLines(g, kk, p) {
    var tp = fgaTops(g, kk), out = []; if (!tp) return out;
    tp.forEach(function (e, c) { e.top.forEach(function (x, j) {
      if (x.a !== p || (j && x.share < FGA.show)) return;
      var who = c ? 'White' : 'Black', opp = c ? 'Black' : 'White', cond = x.qt !== null && x.qt !== undefined;
      out.push('<div class="tl">' + stoneIcon(c + 1) + '<b>' + who + ' ' + (j + 1) + ' · ' + coord(p) + '</b>: wins <span class="pc">' + pct(cond ? x.qt : x.q) + '</span><span class="sub">' +
        (cond ? 'if ' + opp + (e.vs < 0 ? ' passes' : ' plays ' + coord(e.vs)) + ', ' + opp + '’s 1' : 'against ' + opp + '’s likely moves') + '</span></div>'); }); });
    return out;
  }
  function fgaTip() {
    var g = st.game, tip = $('fgatip'), on = !!g && fgaView(g) && !st.animating && !resolShown();
    var kk = on ? (st.rv === null ? g.records.length : st.rv) : 0, k = on ? (st.rv === null ? g.view.k : displayAt(st.rv).k) : null, sp = on ? fgaSpots(g, kk, k) : {};
    var p = sp[st.hover] ? st.hover : sp[st.tip] ? st.tip : -1, lines = p >= 0 ? fgaTipLines(g, kk, p) : [];
    if (!lines.length) { tip.hidden = true; return; }
    var html = lines.join(''); if (tip.dataset.h !== html) { tip.innerHTML = html; tip.dataset.h = html; }
    tip.hidden = false;
    var w = tip.parentNode, W = w.clientWidth, H = w.clientHeight, px = X(p) / 420 * W, py = Y(p) / 420 * H, rr = 19 * SC / 420 * H + 5, tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = Math.round(Math.max(2, Math.min(W - tw - 2, px - tw / 2))) + 'px';
    tip.style.top = Math.round(py - rr - th >= 2 ? py - rr - th : py + rr) + 'px'; // (above the stone; under it at the top of the board)
  }
  function drawCurrent() {
    var R = resolShown(); if (R) { var sp = R.steps[R.i], t = st.rv === null ? st.game.records.length : st.rv; // the replay of a turn's resolution
      drawBoard(sp.disp, sp.placed ? { step: true, fresh: t, lastT: t } : { step: true, lastT: t, rmv: sp.gone, flip: sp.flip, ring: sp.flip }); return; }
    if (st.rv === null) drawBoard(st.game.view); else drawBoard(displayAt(st.rv), { lastT: st.rv });
  }
  function drawHover() {
    var g = st.game, out = '';
    if (g && canAct()) {
      if (st.hover >= 0 && st.hover !== st.sel && !g.view.k[st.hover]) out += ghost(st.hover, g.self && st.self0 !== null ? S.W : g.userColor, 'hover');
      if (st.kbd) out += '<rect class="cursor" x="' + fx(X(st.cursor) - 19 * SC) + '" y="' + fx(Y(st.cursor) - 19 * SC) + '" width="' + fx(38 * SC) + '" height="' + fx(38 * SC) + '" rx="' + fx(5 * SC) + '"/>';
    }
    $('hover').innerHTML = out;
    fgaTip();
  }
  function playAnim(rec, done) { // the placement, then the captures fading and the red stones turning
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

