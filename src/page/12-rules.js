  // ---------- what the rules did on a turn: the banner under the board, and the captions of the rules sheet ----------
  var CN = ['', 'Black', 'White', 'q'], CL = ['', 'black', 'white', 'q'];
  function coordN(i, n) { return i < 0 ? 'pass' : COLS[i % n] + (((i / n) | 0) + 1); }
  function pts(cells, n) { var a = cells.map(function (i) { return coordN(i, n); }); return a.length > 6 ? a.slice(0, 6).join(' ') + ' and ' + (a.length - 6) + ' more' : a.join(' '); }
  // a move that took the last liberty of a group of the other color, and that group not captured and free again at the end
  // of the turn (one still without liberties has its own line, 'stand'): why 4.1 and 4.3 did not take it when it was trapped,
  // read on the board right after placement. Under the simplified captures only (Condition 2 is not read).
  function heldLines(rec, n, stands) {
    var P = rec.placed, A = rec.after, t = rec.t, out = [], seen = {};
    if (!P || !A) return out;
    function nb(i) { var o = [], r = (i / n) | 0, c = i % n; if (r) o.push(i - n); if (r < n - 1) o.push(i + n); if (c) o.push(i - 1); if (c < n - 1) o.push(i + 1); return o; }
    function chain(k, i) { var kk = k[i], seen = {}, st = [i], cells = []; seen[i] = 1; while (st.length) { var p = st.pop(); cells.push(p); nb(p).forEach(function (q) { if (!seen[q] && k[q] === kk) { seen[q] = 1; st.push(q); } }); } return cells; }
    function noLib(k, cells) { return !cells.some(function (p) { return nb(p).some(function (q) { return !k[q]; }); }); }
    function onTurn(k, s, cells) { // trapped on this turn: no liberty, and t the largest stamp of the group and the stones next to it
      if (!noLib(k, cells)) return false;
      var inC = {}, mx = 0; cells.forEach(function (p) { inC[p] = 1; });
      cells.forEach(function (p) { mx = Math.max(mx, s[p]); nb(p).forEach(function (q) { if (k[q] && !inC[q]) mx = Math.max(mx, s[q]); }); });
      return mx === t;
    }
    var inStand = {}; stands.forEach(function (e) { e.cells.forEach(function (c) { inStand[c] = 1; }); });
    [[rec.m0, 1], [rec.m1, 2]].forEach(function (mv) {
      var p = mv[0], m = mv[1]; if (p < 0 || P.k[p] === 0) return;
      var who = P.k[p] === 3 ? 'The q-stone ' + coordN(p, n) + ' (both played it)' : rec.m0 === rec.m1 ? 'The ' + CL[P.k[p]] + ' stone ' + coordN(p, n) + ' (both played it)' : CN[m] + '’s ' + coordN(p, n);
      var mover = P.k[p] === 3 ? 0 : P.k[p];
      nb(p).forEach(function (q) {
        var c = P.k[q]; if ((c !== 1 && c !== 2) || c === mover || seen[q]) return;
        var W = chain(P.k, q); W.forEach(function (x) { seen[x] = 1; });
        if (!noLib(P.k, W)) return; // not its last liberty
        if (W.some(function (x) { return A.k[x] !== c; }) || W.some(function (x) { return inStand[x]; }) || noLib(A.k, chain(A.k, q))) return; // captured, or explained as standing
        var a = 3 - c, inW = {}; W.forEach(function (x) { inW[x] = 1; });
        var adj = []; W.forEach(function (x) { nb(x).forEach(function (z) { if (P.k[z] && !inW[z] && adj.indexOf(z) < 0) adj.push(z); }); });
        var by = adj.filter(function (z) { // 4.1: a stone of the other color, or a q-stone read as one, trapped on this turn
          if (P.k[z] === a) return onTurn(P.k, P.s, chain(P.k, z));
          if (P.k[z] !== 3) return false;
          var k2 = P.k.slice(); k2[z] = a; return onTurn(k2, P.s, chain(k2, z));
        });
        var fresh = W.some(function (x) { return P.s[x] === t; }), stale = -1; adj.some(function (z) { // 4.3: a stone next to it trapped on this turn whose group or q-group holds no stone of this turn but q-stones
          var C = chain(P.k, z); if (onTurn(P.k, P.s, C) && !C.some(function (x) { return P.s[x] === t && P.k[x] !== 3; })) { stale = z; return true; } return false; });
        if (!by.length || !(fresh || stale >= 0)) return; // (no reason found on the placed board: say nothing rather than something wrong)
        var what = by.every(function (z) { return P.k[z] === 3; }) ? 'q-stone' : by.every(function (z) { return P.k[z] === a; }) ? CL[a] + ' stone' : 'stone', libs = [];
        chain(A.k, q).forEach(function (x) { nb(x).forEach(function (z) { if (!A.k[z] && libs.indexOf(z) < 0) libs.push(z); }); });
        out.push({ r: '4.1', t: who + ' took the last liberty of ' + CN[c] + ' ' + pts(W, n) + ', which is not captured: ' + 'the ' + what + (by.length > 1 ? 's ' : ' ') + pts(by, n) +
          ' next to it ' + (by.length > 1 ? 'are' : 'is') + ' trapped by ' + CN[c] + ' on this turn (4.1 does not apply), and ' + (fresh ? 'it holds ' + pts(W.filter(function (x) { return P.s[x] === t; }), n) + ', placed this turn' : 'the ' + (P.k[stale] === 3 ? 'q-group ' : 'group ') + pts(chain(P.k, stale), n) + ' next to it is trapped on this turn and holds no stone placed this turn other than q-stones') +
          ' (4.3 does not apply). After the captures of this turn it has ' + (libs.length > 1 ? 'the liberties ' : 'the liberty ') + pts(libs, n) + '.' });
      });
    });
    return out;
  }
  // the lines of a turn's log: { r: the rule number of the sheet, t: plain text }; a turn whose captures took two rounds or
  // more (4.6) has a heading line for each round (head), and the lines of a round carry its name (rd)
  function roundName(e) { return (e.st > 1 ? 'stage ' + e.st + ', ' : '') + 'round ' + e.r; }
  function firedLines(ev, n, after, rec, simp) { // rec, simp: the turn's record, and whether it was played under the simplified captures (heldLines)
    var out = [], stands = [], deco = {}, k = after && after.k, rd = '';
    var heads = (ev || []).filter(function (e) { return e.e === 'round'; }).length > 1;
    if (rec && rec.banned) rec.banned.forEach(function (m, c) { if (m >= 0) out.push({ r: '1.5', t: (c ? 'White' : 'Black') + '’s ' + coordN(m, n) + ' would be a suicide, which is not allowed: the move counts as a pass.' }); }); // (an example, or an opponent's page that sent one)
    (ev || []).forEach(function (e) {
      if (e.e === 'round') { if (heads) { rd = roundName(e); out.push({ r: '4.6', head: true, rd: rd, t: (e.st > 1 ? 'Stage ' + e.st + ' (5.1), round ' : 'Round ') + e.r + ' of the capture resolution' }); } return; }
      var n0 = out.length;
      if (e.e === 'conflict') {
        var at = coordN(e.i, n);
        if (e.why === 'trap') out.push({ r: '2.2a', t: 'Both played ' + at + '. A black or a white stone there would take the last liberty of a group of the other color, so a q-stone is placed.' });
        else if (e.why === 'clause') out.push({ r: '2.2', t: 'Both played ' + at + '. A ' + CL[3 - e.k] + ' stone there would be a suicide, and a ' + CL[e.k] + ' stone would not, so the stone there is ' + CL[e.k] + ' (the suicide clause of the rules before the ban on suicide).' });
        else if (e.why === 'one') out.push({ r: '2.2b', t: 'Both played ' + at + '. It is next to ' + CL[e.k] + ' stones, and to no ' + CL[3 - e.k] + ' stone or q-stone, so a ' + CL[e.k] + ' stone is placed.' });
        else out.push({ r: '2.2c', t: 'Both played ' + at + '. It is next to ' + (e.why === 'q' ? 'a q-stone' : e.why === 'both' ? 'stones of both colors' : 'no stone') + ', so a q-stone is placed.' });
      } else if (e.e === 'cap') {
        var who = CN[e.c] + ' ' + pts(e.cells, n), stg = e.st > 1 ? ' This is stage ' + e.st + ': the conditions read with turn ' + e.t + ' as this turn (5.1).' : '';
        if (e.how === 3) out.push({ r: '4.1', t: who + ' captured: trapped on this turn, and no ' + CL[3 - e.c] + ' stone or q-stone next to it trapped by ' + CN[e.c] + ' on this turn.' + stg });
        else if (e.how === 5) out.push({ r: '4.3', t: who + ' captured by a suicidal capture: it holds no stone placed this turn, and each stone next to it that is trapped on this turn is in a group or q-group that holds a stone placed this turn that is not a q-stone.' + stg });
        else out.push({ r: '4.2', t: who + ' captured: it has no liberties, and none of the ' + CL[3 - e.c] + ' stones or q-stones next to it is trapped by ' + CN[e.c] + '.' + stg });
      } else if (e.e === 'q' && e.st === 0) deco[e.k] = (deco[e.k] || []).concat([e.i]);
      else if (e.e === 'q') out.push({ r: '4.5', t: 'The q-stone ' + coordN(e.i, n) + (e.k === 3 ? ' stays a q-stone: it was next to captured stones of both colors.' : ' turns ' + CL[e.k] + ': it was next to captured ' + CL[3 - e.k] + ' stones only.') });
      else if (e.e === 'stand') {
        if (e.why.r === 'c2') out.push({ r: '4', t: CN[e.c] + ' ' + pts(e.cells, n) + ' has no liberties but stays: the q-stone ' + coordN(e.why.q, n) + ' next to it is also next to the trapped ' + CN[e.why.o] + ' ' + pts(e.why.oc, n) + ' (a rule of the games before the simplified captures).' });
        else stands.push(e);
      } else if (e.e === 'left') out.push({ r: '4.2', t: CN[e.c] + ' ' + pts(e.cells, n) + ' stays without liberties for good: nothing next to it is trapped any more. Rule 4.2 would capture it.' });
      else if (e.e === 'end') out.push({ r: e.why === 'full' ? '6.1' : '6.3', t: 'Game over: ' + ({ pass: 'both passed', still: 'the board stayed the same for two turns', full: 'the board is full' }[e.why] || 'the end') + '.' });
      if (rd && (e.e === 'cap' || (e.e === 'q' && e.st > 0))) for (var j = n0; j < out.length; j++) out[j].rd = rd;
    });
    // the site's decoherence (5.2), after the stages: one line per color
    [1, 2].forEach(function (c) { var d = deco[c]; if (!d) return;
      out.push({ r: '5.2', t: (d.length > 1 ? 'The q-stones ' : 'The q-stone ') + pts(d, n) + ' turn' + (d.length > 1 ? '' : 's') + ' ' + CL[c] + ': trapped, next to ' + CL[c] + ' stones only, none of them trapped. A ' + CL[3 - c] + ' stone there would be a suicide.' }); });
    // components trapped on this turn that block each other: one standoff line; the others one line each
    var inStand = {}; stands.forEach(function (e) { e.cells.forEach(function (c) { inStand[c] = 1; }); });
    var mutual = stands.filter(function (e) { return e.why.by.length && e.why.by.every(function (c) { return inStand[c]; }); });
    if (mutual.length > 1) out.push({ r: '4.1', t: 'Standoff: ' + mutual.map(function (e) { return CN[e.c] + ' ' + pts(e.cells, n); }).join(' and ') + ' have no liberties, each next to the other, all trapped on this turn. None is captured (4.1 and 4.3 do not apply).' });
    stands.forEach(function (e) {
      if (mutual.length > 1 && mutual.indexOf(e) >= 0) return;
      var qs = k ? e.why.by.filter(function (c) { return k[c] === 3; }) : [];
      var by = e.why.by.length ? (qs.length === e.why.by.length ? 'the q-stone ' : 'the stones ') + pts(e.why.by, n) : 'nothing';
      out.push({ r: '4.1', t: CN[e.c] + ' ' + pts(e.cells, n) + ' has no liberties but stays: ' + by + ' next to it ' + (e.why.by.length > 1 ? 'are' : 'is') + ' trapped by ' + CN[e.c] + ' on this turn (4.1 does not apply), and ' +
        (e.why.f5 === 'fresh' ? 'it holds a stone placed this turn' : 'a stone next to it that is trapped on this turn is in a group or q-group with no stone placed this turn other than q-stones') + ' (4.3 does not apply).' });
    });
    return rec && simp ? out.concat(heldLines(rec, n, stands)) : out;
  }
  // ---------- the resolution of a turn, step by step: the stones placed, each round of the capture resolution (4.6) with
  // what it removed and recolored, the decoherence (5.2), and the board after the turn. A step: { title, disp: { k, s },
  // gone: [point, kind] of the stones it removed, flip: [point, color] of the q-stones it recolored, lines }. Read from the
  // record's placed board and its events; null when the record has no placed board, or when the steps do not end on
  // the board after the turn. extra: lines for the last step (the checkmate, a pass that ends the game).
  function resolSteps(rec, n, simp, extra) {
    if (!rec || !rec.placed || !rec.after) return null;
    var ev = rec.fired || [], k = rec.placed.k.slice(), s = rec.placed.s, steps = [], rounds = [], deco = [], cur = null;
    var first = firedLines(ev.filter(function (e) { return e.e === 'conflict'; }), n, null, { banned: rec.banned });
    steps.push({ title: 'The stones are placed', disp: { k: k.slice(), s: s }, gone: [], flip: [], placed: true,
      lines: first.length ? first : [{ r: '2.1', t: (rec.m0 < 0 && rec.m1 < 0 ? 'Both passed.' : rec.m0 < 0 ? 'Black passed. White’s ' + coordN(rec.m1, n) + ' is placed.' : rec.m1 < 0 ? 'White passed. Black’s ' + coordN(rec.m0, n) + ' is placed.' : 'Black’s ' + coordN(rec.m0, n) + ' and White’s ' + coordN(rec.m1, n) + ' are placed.') }] });
    ev.forEach(function (e) {
      if (e.e === 'round') { cur = { st: e.st, r: e.r, ev: [e], q: false }; rounds.push(cur); }
      else if (e.e === 'cap' || (e.e === 'q' && e.st > 0)) {
        // (a record of a server without the round markers: a new step for a new stage, or for a capture after a recolor)
        if (!cur || (e.e === 'cap' && (cur.st !== e.st || cur.q) && cur.r === 0)) { cur = { st: e.st, r: 0, ev: [], q: false }; rounds.push(cur); }
        cur.ev.push(e); if (e.e === 'q') cur.q = true;
      } else if (e.e === 'q') deco.push(e);
    });
    var many = rounds.length > 1 || rounds.some(function (x) { return x.st > 1; });
    rounds.forEach(function (x, j) {
      var gone = [], flip = [];
      x.ev.forEach(function (e) { if (e.e === 'cap') e.cells.forEach(function (c) { if (k[c]) gone.push([c, k[c]]); }); });
      gone.forEach(function (gi) { k[gi[0]] = 0; });
      x.ev.forEach(function (e) { if (e.e === 'q' && e.k !== 3) { k[e.i] = e.k; flip.push([e.i, e.k]); } });
      var name = x.r ? roundName(x) : (many ? 'stage ' + x.st + ', step ' + (j + 1) : 'round 1');
      steps.push({ title: name.charAt(0).toUpperCase() + name.slice(1) + ' of the capture resolution', disp: { k: k.slice(), s: s }, gone: gone, flip: flip,
        lines: firedLines(x.ev.filter(function (e) { return e.e !== 'round'; }), n, null) });
    });
    if (deco.length) {
      var flip = []; deco.forEach(function (e) { if (e.k !== 3) { k[e.i] = e.k; flip.push([e.i, e.k]); } });
      steps.push({ title: 'Decoherence', disp: { k: k.slice(), s: s }, gone: [], flip: flip, lines: firedLines(deco, n, null) });
    }
    for (var i = 0; i < k.length; i++) if (k[i] !== rec.after.k[i]) return null;
    var rest = firedLines(ev.filter(function (e) { return e.e === 'stand' || e.e === 'left' || e.e === 'end'; }), n, rec.after, { placed: rec.placed, after: rec.after, t: rec.t, m0: rec.m0, m1: rec.m1 }, simp);
    if (rounds.length) rest.unshift({ r: '4.6', t: 'No further round captures anything: the capture resolution ends.' });
    steps.push({ title: 'After the turn', disp: { k: rec.after.k, s: rec.after.s }, gone: [], flip: [], lines: rest.concat(extra || []) });
    steps.rounds = rounds.length; steps.deco = deco.length;
    return steps;
  }
  // the rules of a turn's lines in one line: each rule once, in order; a turn of two rounds or more names them
  // ("round 1: 4.3 · round 2: 4.1")
  function firedSum(lines) {
    var out = [], seg = null;
    lines.forEach(function (l) {
      if (l.head) return;
      if (l.rd) { if (!seg || seg.rd !== l.rd) { seg = { rd: l.rd, rs: [] }; out.push(seg); } if (seg.rs.indexOf(l.r) < 0) seg.rs.push(l.r); return; }
      seg = null; if (out.indexOf(l.r) < 0) out.push(l.r);
    });
    return out.map(function (x) { return typeof x === 'string' ? x : x.rd + ': ' + x.rs.join(', '); }).join(' · ');
  }
  function firedHtml(lines) {
    // the rule's number leads the line; the rule numbers named inside the sentence are references too (ruleRefs), and
    // so are the terms the rules sheet defines (glossHtml)
    return lines.map(function (l) { return '<li' + (l.head ? ' class="rhead"' : l.rd ? ' class="inround"' : '') + '><button type="button" class="rn" data-rule="' + l.r + '" aria-label="Rule ' + l.r + '">' + l.r + '</button><span>' + ruleRefs(glossHtml(esc(l.t))) + '</span></li>'; }).join('');
  }
  // ---------- the terms of the rules sheet: each one shows its definition when the pointer rests on it, and a click
  // goes to the rule that defines it. at: the element that defines it (no link there). The longest forms come first. ----------
  var GLOSS = [
    { k: 'trappedby', f: 'trapped by (?:White|Black)(?: on (?:this turn|turn t))?', at: 'r-3.3', d: 'A black stone is trapped by White when it is trapped. A q-stone is trapped by White when it would be trapped if it alone were a black stone, with the same stamp. Swap the colors for trapped by Black; add “on turn t” throughout for trapped by White on turn t.' },
    { k: 'trappedon', f: 'trapped on (?:this turn|turn t|the same turn)', at: 'r-3.2', d: 'Trapped, where t is the largest stamp among the stones of the group or q-group and the stones of any kind next to it.' },
    { k: 'trapped', f: 'trapped', at: 'r-3.1', d: 'A group or q-group with no liberty is trapped, and so is each of its stones.' },
    { k: 'trapconf', f: 'trapping conflicts?', at: 'r-2.2a', d: 'A conflict at a point where a black stone would take the last liberty of a white group, or a white stone the last liberty of a black group. It gives a q-stone.' },
    { k: 'pseudo', f: 'pseudo pass(?:es)?', at: 'r-6.3', d: 'A turn after which the board, stamps included, is as it was; a double pass is one too. Two in a row end the game, counted as it stands.' },
    { k: 'conflict', f: 'conflicts?', at: 'r-2.2', d: 'Both players choose the same point. One stone is placed there, by 2.2a, 2.2b and 2.2c in decreasing priority.' },
    { k: 'suicap', f: 'suicidal capture', at: 'r-4.3', d: 'A capture by 4.3. As in Go, a stone placed where it has no liberty captures this way: it is trapped on this turn too, and its group holds a stone of this turn.' },
    { k: 'suicide', f: 'suicides?', at: 'r-1.5', d: 'A move to a point where the player’s stone would trap no group of the other color, while its own group would have no liberty. It is not allowed (1.5).' },
    { k: 'qgroup', f: 'q-groups?', at: 'r-3.1', d: 'q-stones joined by a path of neighboring q-stones.' },
    { k: 'qstone', f: 'q-stones?', at: 'r-2.3', d: 'A kind of quantum stone, thought of as simultaneously black and white. It appears only when both players choose the same point (2.2). It is drawn red.' },
    { k: 'group', f: 'groups?', at: 'r-3.1', d: 'Stones of one color joined by a path of neighboring stones of that color.' },
    { k: 'liberty', f: 'liberty|liberties', at: 'r-3.1', d: 'An empty point next to a group.' },
    { k: 'stamp', f: 'stamps?', at: 'r-1.3', d: 'The number of the turn a stone was placed on. The stone keeps it.' },
    { k: 'standoff', f: 'standoffs?', at: 'r-4.1s', d: 'Groups of different colors next to each other, all trapped on the same turn: each blocks the capture of the other. Only 4.3 can capture one of them.' },
    { k: 'capres', f: 'capture resolution', at: 'r-4', d: 'Rules 4.1 to 4.5 applied in rounds, until a round captures nothing (4.6).' },
    { k: 'round', f: 'rounds?', at: 'r-4.6', d: 'One round of the capture resolution: 4.1–4.3 read on the board as it stands, then the captured groups removed (4.4) and the q-stones next to them recolored (4.5). The rounds are repeated until a round captures nothing.' },
    { k: 'stage', f: 'stages?', at: 'r-5.1', d: 'The rounds of the capture resolution (4.6), with “this turn” read as one turn. Stage 1 reads it as the turn played, stage 2 as the turn before, and so on. The first stage that removes nothing ends the turn.' },
    { k: 'thisturn', f: 'this turn', at: 'r-4', d: 'The turn being resolved. Later stages read it as earlier turns (5.1).' },
    { k: 'region', f: 'regions?', at: 'r-6.2', d: 'Empty points joined by a path of neighboring empty points. A region counts for Black when it is next to a black stone and to no white stone.' },
    { k: 'area', f: 'areas?', at: 'r-6.2', d: 'A player’s stones plus the points of the regions that count for him. The larger area wins.' },
    { k: 'alone', f: 'moves alone|moving alone|plays? alone|playing alone', at: 'r-6.4', d: 'Playing every turn while the other player passes.' },
    { k: 'hole', f: 'holes?', at: 'r-6.4', d: 'A set of points outside a set of a player’s stones, holding empty points and the other player’s stones only, at least one point empty, all of whose neighbors lie in the hole or in the set.' },
    { k: 'alive', f: 'alive', at: 'r-6.4', d: 'A set of a player’s groups is alive when each of its groups has two holes, every empty point of which is next to that group, and each group of the other player in a hole has a liberty (q-stones may belong to the set: see checkmate in detail, linked from 6.4). The other player, moving alone, can never capture it.' },
    { k: 'openzone', f: 'open zones?', at: 'r-6.4', d: 'In a checkmate count: a zone the defender could fill with his stones, leaving empty at least two points all of whose neighbors are in the zone and that are not his stones now, so that a stone of his there is alive. It goes to the defender, whole.' },
    { k: 'zone', f: 'zones?', at: 'r-6.4', d: 'In a checkmate count: the points outside the stones of the attacker’s largest alive set, joined by paths of such points.' },
    { k: 'seki', f: 'seki', at: 'r-6.4', d: 'As in Go: groups of both colors that share liberties neither player can fill, so both stay. In a checkmate count: the defender’s stones in a zone of the attacker, sharing a liberty with stones of the attacker there that are not in his alive set. They stay.' },
    { k: 'attacker', f: 'attackers?', at: 'r-6.4', d: 'In a checkmate: the player who wins it. The test of 6.4 lets him pass on every turn from now on; the checkmate count is made for him.' },
    { k: 'defender', f: 'defenders?', at: 'r-6.4', d: 'In a checkmate: the other player, who is checkmated when the attacker’s count wins.' },
    { k: 'checkmate', f: 'checkmated|checkmates|checkmate', at: 'r-6.4', d: 'A player is checkmated when the other player would win even by passing on every turn from now on, the checkmated player’s stones that the other player alone could capture taken off at the end. It is tested after every turn by a fixed count; the game ends at once.' }
  ];
  var GLOSS_BY = {}, GLOSS_RE = null;
  GLOSS.forEach(function (g) { GLOSS_BY[g.k] = g; g.re = new RegExp('^(?:' + g.f + ')$', 'i'); });
  function glossRe() { return GLOSS_RE || (GLOSS_RE = new RegExp('(^|[^\\w\\-])(' + GLOSS.map(function (g) { return g.f; }).join('|') + ')(?![\\w\\-])', 'gi')); }
  function glossOf(text) { for (var i = 0; i < GLOSS.length; i++) if (GLOSS[i].re.test(text)) return GLOSS[i]; return null; }
  function glossSpan(g, text) { return '<span class="gl" tabindex="0" data-gl="' + g.k + '">' + text + '</span>'; }
  // the terms in a piece of escaped text (no tags in it)
  function glossHtml(html) { return html.replace(glossRe(), function (m, pre, t) { var g = glossOf(t); return g ? pre + glossSpan(g, t) : m; }); }
  // the terms in the rules sheet, once: in the text of its paragraphs, but not where a term is defined, nor in rule
  // numbers, headings, links, buttons or the examples
  function glossSheet() {
    var body = $('sheet-body'); if (!body || body.getAttribute('data-gl')) return; body.setAttribute('data-gl', '1');
    var tw = document.createTreeWalker(body, NodeFilter.SHOW_TEXT), nodes = [], n;
    while ((n = tw.nextNode())) { var p = n.parentNode; if (p.closest('b, a, button, h2, h3, h4, .ex, .gl, .citepop, .refs, svg')) continue; if (p.closest('p')) nodes.push(n); }
    nodes.forEach(function (node) {
      var text = node.nodeValue, re = glossRe(), last = 0, m, frag = null, def = node.parentNode.closest('[id]'), defId = def ? def.id : '';
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        var g = glossOf(m[2]), at = m.index + m[1].length; if (!g || g.at === defId) continue;
        frag = frag || document.createDocumentFragment();
        frag.appendChild(document.createTextNode(text.slice(last, at)));
        var sp = document.createElement('span'); sp.className = 'gl'; sp.tabIndex = 0; sp.setAttribute('data-gl', g.k); sp.textContent = m[2]; frag.appendChild(sp);
        last = at + m[2].length;
      }
      if (frag) { frag.appendChild(document.createTextNode(text.slice(last))); node.parentNode.replaceChild(frag, node); }
    });
  }
  function glossRule(k) { var g = GLOSS_BY[k]; return g ? g.at.replace(/^r-/, '') : null; } // (the sheet's element of the definition: r-<this>)
  function glossName(k) { var r = glossRule(k); return r === '4' ? 'the lead of section 4' : r === '4.1s' ? 'the note under 4.1' : 'rule ' + r; }
  function ruleRefs(html) { // "4.1", "2.2a": a reference where the sheet has that rule
    return html.replace(/(^|[^\d.])(\d\.\d[a-d]?)(?![\d])/g, function (m, pre, r) { return document.getElementById('r-' + r) ? pre + '<button type="button" class="rref" data-rule="' + r + '">' + r + '</button>' : m; });
  }
  function mateLine(m) {
    var a = areaOf(m.k), by = m.by === S.B ? 'Black' : 'White', other = m.by === S.B ? 'White' : 'Black';
    return 'Checkmate: ' + other + ' could not win even if ' + by + ' passed from now on, with ' + other + '’s stones that ' + by + ' alone could capture taken off. By ' + by + '’s count, ' + by + ' wins, ' + a.b + ' : ' + a.w + '. ' + by +
      ' keeps his largest alive set. ' + other + ' gets every open zone, where he could still make a group alive; a zone that can no longer change, or a group ' +
      'held in place, counts as it stands; ' + by + ' gets the other zones. ' + (m.dead.length ? 'The stones marked × count for the other player.' : 'No stone changes hands.');
  }
  function renderFired() {
    var g = st.game, el = $('fired'); if (!g || !el) return;
    var rec = st.rv === null ? g.records[g.records.length - 1] : (st.rv ? g.records[st.rv - 1] : null);
    if (st.zen && st.animating) { el.hidden = !st.zenRules; st.resol = null; return; } // (in zen mode the banner is shown when asked for: it keeps what it says while a turn lands)
    var simp = !!((placeOf(g.rule, g.cm) | (g.px || 0)) & 512), more = [];
    var lines = rec && !st.animating ? firedLines(rec.fired, g.size, rec.after, rec, simp) : [];
    if (rec && rec.mate && !st.animating) more.push({ r: '6.4', t: mateLine(rec.mate) });
    var kq = st.rv === null ? g.records.length : st.rv, bn = (rec && rec.banned) || [-1, -1], dbl = !!rec && (rec.m0 < 0 || bn[0] >= 0) && (rec.m1 < 0 || bn[1] >= 0); // (a banned move counts as a pass)
    var ends = rec && !st.animating && (dbl || (g.cm >= 3 && pseudoPass(kq)));
    function noEnd(ls) { return ends ? ls.filter(function (l) { return !/^Game over: (both passed|the board stayed)/.test(l.t); }) : ls; }
    if (ends) { // a double pass, or a turn that changed nothing: what follows in the game (6.3)
      lines = noEnd(lines);
      var what = dbl ? 'Both passed' : 'This turn changed nothing, a pseudo pass';
      if (g.self && rec.reason === 'pass') more.push({ r: '6.3', t: what + (g.cm >= 3 ? ', after a pseudo pass' : '') + '. In the sandbox play goes on: End game opens the count.' });
      else if (rec.reason === 'pass') more.push({ r: '6.3', t: what + (g.cm >= 3 ? ', after a pseudo pass on the turn before' : '') + (passAuto(g) ? ': the game ends, counted as it stands.' : ': the count opens.') });
      else if (!rec.reason && g.cm >= 3) more.push({ r: '6.3', t: what + '. Play goes on: if the next turn is a pseudo pass too, ' + (g.self ? 'a game would end (in the sandbox play goes on).' : passAuto(g) ? 'the game ends, counted as it stands.' : 'the count opens.') });
    }
    lines = lines.concat(more);
    // outside zen mode the line is kept while a game is on view (the banner on): empty when no rule acted, so that nothing
    // moves; it names the turn and the rules, and opens the banner (firedOpen). Another turn on view closes it
    el.hidden = st.zen ? !st.zenRules : !st.prefs.banner;
    var key = rec ? g.id + ':' + rec.t : '';
    if (key !== st.firedKey) { st.firedKey = key; st.firedOpen = false; }
    el.classList.toggle('empty', !lines.length);
    if (!lines.length) st.firedOpen = false;
    var shown = st.zen ? !!st.zenRules : !!st.firedOpen;
    $('fired-pop').hidden = !st.zen && !st.firedOpen; $('fired-open').setAttribute('aria-expanded', String(!!st.firedOpen)); // (zen mode: the banner whole)
    // the replay of the turn's resolution (resolSteps): offered in the open banner for a turn that captured or recolored;
    // it lasts while the banner stays open on that turn
    var steps = shown && lines.length && rec && !st.animating ? (st.resol && st.resol.key === key ? st.resol.steps : resolSteps(rec, g.size, simp, more)) : null;
    if (steps && !steps.rounds && !steps.deco) steps = null;
    if (st.resol && (!steps || st.resol.key !== key)) endResol();
    var R = st.resol;
    if (R) steps.forEach(function (sp) { sp.lines = noEnd(sp.lines); });
    $('fired-ctl').hidden = !steps;
    $('fired-replay').hidden = !!R; $('fired-prev').hidden = $('fired-next').hidden = $('fired-done').hidden = !R;
    if (R) { $('fired-prev').disabled = R.i === 0; $('fired-next').disabled = R.i === R.steps.length - 1; }
    if (steps && !R) st.resolNext = { key: key, steps: steps }; else if (!R) st.resolNext = null;
    if (lines.length) $('fired-sum').textContent = 'Turn ' + rec.t + ' · what the rules did: ' + firedSum(lines);
    $('fired-open').title = st.firedOpen ? 'Close (Esc)' : 'What the rules did on this turn';
    // the open banner lies over the board: in the replay it moves to the board's top when the step acts on its lower half
    var pop = $('fired-pop'), up = R && !st.zen && resolLow(R.steps[R.i], g.size, rec);
    if (up) { var bd = $('board').getBoundingClientRect(), fr = el.getBoundingClientRect(); pop.style.top = Math.round(bd.top - fr.top + 6) + 'px'; pop.style.bottom = 'auto'; }
    else { pop.style.top = ''; pop.style.bottom = ''; }
    if (R) { var sp = R.steps[R.i];
      $('fired-head').textContent = 'Turn ' + rec.t + ' · step ' + (R.i + 1) + ' of ' + R.steps.length + ': ' + sp.title;
      $('fired-list').innerHTML = sp.lines.length ? firedHtml(sp.lines) : '<li><span>Nothing else happens.</span></li>'; }
    else if (lines.length) { $('fired-head').textContent = 'Turn ' + rec.t + ' · what the rules did'; $('fired-list').innerHTML = firedHtml(lines); }
    else if (st.zen) { $('fired-head').textContent = rec ? 'Turn ' + rec.t + ' · what the rules did' : 'What the rules did'; $('fired-list').innerHTML = '<li>' + (rec ? 'The stones were placed. No other rule acted.' : 'No turn has been played yet.') + '</li>'; }
    else { $('fired-sum').textContent = ''; $('fired-head').textContent = ''; $('fired-list').innerHTML = ''; } // (an empty line: nothing of another turn left in it)
  }
  // the replay: the board shows the step on view (drawCurrent); Back and Next move through the steps, Done (or the
  // banner closing, or another turn on view) ends it
  function resolLow(sp, n, rec) { // the points a step acts on lie in the lower half of the board, on the whole
    var pts = sp.gone.concat(sp.flip).map(function (x) { return x[0]; });
    if (!pts.length) pts = [rec.m0, rec.m1].filter(function (m) { return m >= 0; });
    if (!pts.length) return false;
    var r = 0; pts.forEach(function (i) { r += (i / n) | 0; }); return r / pts.length < (n - 1) / 2;
  }
  function resolShown() { return st.resol && st.game && !st.animating ? st.resol : null; }
  function startResol() { var x = st.resolNext; if (!x) return; st.resol = { key: x.key, steps: x.steps, i: 0 }; drawCurrent(); renderFired(); try { $('fired-next').focus({ preventScroll: true }); } catch (e) {} }
  function stepResol(d) {
    var R = st.resol; if (!R) return;
    var i = Math.max(0, Math.min(R.steps.length - 1, R.i + d)); if (i === R.i) return;
    R.i = i; drawCurrent(); renderFired();
    var b = $(d > 0 ? 'fired-next' : 'fired-prev'); if (b.disabled) { try { $(d > 0 ? 'fired-done' : 'fired-next').focus({ preventScroll: true }); } catch (e) {} }
  }
  function endResol() { if (!st.resol) return; st.resol = null; if (st.game && !st.animating) drawCurrent(); }

  // ---------- the rules sheet: its examples are played on the page's engine, and their captions are the banner's lines ----------
  var EXAMPLES = {
    e21: { n: 5, setup: [], turn: ['C3', 'D3'] },
    e22a: { n: 5, setup: [['B3', 'C3'], ['D3', 'pass'], ['C2', 'pass']], turn: ['C4', 'C4'] }, // (an atari: both play the last liberty of C3)
    eqblock: { n: 5, setup: [['B1', 'C1'], ['C2', 'D1'], ['D2', 'E2']], turn: ['E1', 'E1'] }, // (a trapping conflict whose q-stone blocks the capture)
    e22b: { n: 5, setup: [['B2', 'D4'], ['C3', 'E5']], turn: ['C2', 'C2'] },
    e22c: { n: 5, setup: [['B3', 'D3']], turn: ['C3', 'C3'] },
    e43: { n: 5, setup: [['B3', 'C3'], ['C4', 'E5'], ['D3', 'E4']], turn: ['C2', 'A5'] },
    estand: { n: 3, setup: [['pass', 'C3'], ['C2', 'C1']], turn: ['B3', 'B2'] },
    e44: { n: 3, setup: [['pass', 'C3'], ['C2', 'C1'], ['B3', 'B2']], turn: ['B1', 'pass'] },
    e45: { n: 5, setup: [['A3', 'A1'], ['C1', 'A2'], ['E5', 'B1'], ['E4', 'C2'], ['D5', 'B3']], turn: ['B2', 'E1'] },
    e46: { n: 5, setup: [['B5', 'C5'], ['pass', 'B4'], ['pass', 'A3']], turn: ['A4', 'A5'] }, // (a capture in a second round)
    e52: { n: 5, setup: [['B1', 'A1']], turn: ['A2', 'A2'] },
    e52b: { n: 5, setup: [['A2', 'A1'], ['C1', 'D1'], ['E5', 'C2']], turn: ['B1', 'B1'] }, // (a q-stone next to removed groups of both colors)
    e55: { n: 5, setup: [['C3', 'C3'], ['B3', 'E5'], ['D3', 'A5'], ['C2', 'E1']], turn: ['C4', 'pass'] }, // (the site's decoherence)
    // the paper's examples (section 3 of the paper): stones = the position before turn 1 (stamp 0, drawn without a
    // number), tri = the stones the paper marks, count = an agreed end with dead stones, counted on click
    p_cascade: { n: 6, stones: { B: 'B3 D4 D2 F4 D6 F3 F5 C5 E6 B4 A5', W: 'D5 D3 E4 E3 E5 B5', Q: 'E2' }, turns: [['C3', 'C4'], ['B6', 'C6'], ['F6', 'F6'], ['F2', 'F2']] },
    p_ko: { n: 8, stones: { B: 'C6 D5 E6 F6 D7 A7', W: 'B3 B6 C7 C8 D8 E7' }, tri: ['D7'], turns: [['F7', 'D6'], ['D7', 'D7'], ['C5', 'C5']] },
    p_comp: { n: 4, setup: [['A2', 'A4'], ['A3', 'B4'], ['C4', 'A1'], ['C2', 'C3']], turns: [['B3', 'B2']] },
    p_quantum: { n: 3, setup: [['pass', 'C3'], ['C2', 'C1'], ['B3', 'B2']], turns: [['B1', 'A3']] },
    p_life: { n: 7, stones: { B: 'B3 B4 B5 B7 B6 A7', W: 'C3 C4 C5 C7 C6 A2 B2', Q: 'A3 A5' }, turns: [['pass', 'A4']] },
    p_count: { n: 7, stones: { B: 'B5 C5 C7 D1 D2 D3 D4 D5 D6 E5 F5 B3 B4 B7 A7 A3 A6', W: 'E6 E1 G2 E2 E3 E4 F4 F2', Q: 'G3 G4 G5 C6 A5' }, tri: ['E6'], count: ['E6'] }
  };
  function ptN(n, s) { return s === 'pass' ? -1 : (+s.slice(1) - 1) * n + COLS.indexOf(s[0]); }
  // fxo (the live examples): pop = the stamp of the stones just placed, burst = a conflict point, gone = [point, kind] of
  // stones leaving, flip = { point: 1 } of q-stones taking a color
  // the q-stones a capture is blocked through, drawn cyan when the option is on (st.prefs.cyan): a q-stone next
  // to a black or white group without liberties, when as a stone of the other color it would be trapped too (it fails
  // 4.1 and 4.2 for the group); in a game before the simplified captures (c2), also when it is next to a group of the
  // other color without liberties as well
  function blockedQ(n, k, c2) {
    var out = {};
    function nb(i) { var o = [], r = (i / n) | 0, c = i % n; if (r) o.push(i - n); if (r < n - 1) o.push(i + n); if (c) o.push(i - 1); if (c < n - 1) o.push(i + 1); return o; }
    function trapped(i, col, as) { // the group of color col at i has no liberty; the point `as` is read as a stone of that color
      var seen = {}, st = [i]; seen[i] = 1;
      while (st.length) { var a = nb(st.pop());
        for (var j = 0; j < a.length; j++) { var b = a[j], kb = b === as ? col : k[b]; if (!kb) return false; if (kb === col && !seen[b]) { seen[b] = 1; st.push(b); } } }
      return true;
    }
    for (var q = 0; q < n * n; q++) { if (k[q] !== 3) continue;
      var a = nb(q);
      for (var j = 0; j < a.length && !out[q]; j++) { var c = k[a[j]]; if ((c !== 1 && c !== 2) || !trapped(a[j], c, -1)) continue;
        if (trapped(q, 3 - c, q)) { out[q] = 1; break; }
        if (c2) for (var m = 0; m < a.length; m++) if (k[a[m]] === 3 - c && trapped(a[m], 3 - c, -1)) { out[q] = 1; break; } } }
    return out;
  }
  function miniBoard(n, k, s, marks, label, fxo) {
    fxo = fxo || {}; var hi = st.prefs.cyan ? blockedQ(n, k) : {}; // an option: off, every q-stone is red
    var d = 26, m = 22, w = 2 * m + d * (n - 1), html = '<svg class="mini" viewBox="0 0 ' + (w + 14) + ' ' + (w + 12) + '" role="img" aria-label="' + esc(label) + '"><g transform="translate(14 0)">';
    function px(i) { return m + d * (i % n); } function py(i) { return m + d * (n - 1 - ((i / n) | 0)); }
    html += '<rect width="' + w + '" height="' + w + '" rx="5" fill="url(#gWood)"/>';
    for (var r = 0; r < n; r++) { var p = m + d * r; html += '<line class="mg" x1="' + m + '" y1="' + p + '" x2="' + (w - m) + '" y2="' + p + '"/><line class="mg" x1="' + p + '" y1="' + m + '" x2="' + p + '" y2="' + (w - m) + '"/>'; }
    for (var c = 0; c < n; c++) html += '<text class="mc" x="' + (m + d * c) + '" y="' + (w + 9) + '">' + COLS[c] + '</text><text class="mc" x="-7" y="' + (m + d * (n - 1 - c) + 3.5) + '">' + (c + 1) + '</text>';
    function ms(i, kk, cls) {
      var h = '<g class="ms' + cls + '"><circle cx="' + px(i) + '" cy="' + py(i) + '" r="11.6" fill="url(#' + (kk === 3 && hi[i] ? 'gCy' : GRAD[kk]) + ')" class="mface k' + kk + '"/>';
      if (s && s[i]) h += '<text class="mst on' + kk + '" x="' + px(i) + '" y="' + (py(i) + 3.5) + '">' + s[i] + '</text>';
      return h + '</g>';
    }
    if (fxo.terr) for (var t = 0; t < n * n; t++) if (fxo.terr[t]) html += '<rect class="mterr k' + fxo.terr[t] + '" x="' + (px(t) - 4.5) + '" y="' + (py(t) - 4.5) + '" width="9" height="9" rx="1.5"/>';
    for (var i = 0; i < n * n; i++) { if (!k[i]) continue;
      html += ms(i, k[i], (fxo.pop && s && s[i] === fxo.pop ? ' mpop' : '') + (fxo.flip && fxo.flip[i] ? ' mflip' : '')); }
    (fxo.gone || []).forEach(function (gi) { html += ms(gi[0], gi[1], ' mgone'); });
    if (fxo.burst >= 0) html += '<circle class="mburst" cx="' + px(fxo.burst) + '" cy="' + py(fxo.burst) + '" r="12"/>';
    (fxo.tri || []).forEach(function (p) { if (k[p]) html += '<path class="mtri on' + k[p] + '" d="M' + px(p) + ' ' + (py(p) - 6) + 'L' + (px(p) + 5.6) + ' ' + (py(p) + 4) + 'L' + (px(p) - 5.6) + ' ' + (py(p) + 4) + 'Z"/>'; });
    (marks || []).forEach(function (mk) {
      var x = px(mk.i), y = py(mk.i);
      if (mk.c === 0) html += '<path d="M' + x + ' ' + (y - 11.6) + 'A11.6 11.6 0 0 0 ' + x + ' ' + (y + 11.6) + 'Z" fill="url(#gB)" opacity=".75"/><path d="M' + x + ' ' + (y - 11.6) + 'A11.6 11.6 0 0 1 ' + x + ' ' + (y + 11.6) + 'Z" fill="url(#gW)" opacity=".85"/>';
      else html += '<circle cx="' + x + '" cy="' + y + '" r="11.6" fill="url(#' + GRAD[mk.c] + ')" opacity=".6"/>';
      html += '<circle class="mring" cx="' + x + '" cy="' + y + '" r="14"/>';
    });
    return html + '</g></svg>';
  }
  // an example's turns as the live game plays them (server.js playTurn), by the site's rules (the ban on suicide of 1.5; no
  // checkmate): the display before each, and its record
  function playExample(ex, rule) {
    var E = SGO.make(ex.n), g = E.newGame(), place = placeOf(rule, SITE_RULES), n = ex.n, kinds = { B: 1, W: 2, Q: 3 };
    Object.keys(ex.stones || {}).forEach(function (c) { ex.stones[c].split(/\s+/).filter(Boolean).forEach(function (p) { g.k[ptN(n, p)] = kinds[c]; }); });
    (ex.setup || []).forEach(function (t) { E.turn(g, ptN(n, t[0]), ptN(n, t[1]), place); });
    var out = { n: n, start: { k: Array.from(g.k), s: Array.from(g.s) }, recs: [] };
    (ex.turns || (ex.turn ? [ex.turn] : [])).forEach(function (t) {
      var before = { k: Array.from(g.k), s: Array.from(g.s) }, rec = playTurn(E, g, ptN(n, t[0]), ptN(n, t[1]), place);
      rec.before = before; rec.after = { k: Array.from(g.k), s: Array.from(g.s) }; out.recs.push(rec);
    });
    return out;
  }
  function ptsN(n, list) { return (list || []).map(function (p) { return ptN(n, p); }); }
  // an example is a board that plays its turns when clicked, one at a time: the two moves land, the rules resolve them,
  // and the banner under it says what fired, as under the game's board. A count example removes the dead stones and counts.
  function renderExample(el) {
    var key = el.getAttribute('data-ex'), ex = EXAMPLES[key]; if (!ex) return;
    var rule = el.getAttribute('data-rule') || 'D', r = playExample(ex, rule), n = ex.n;
    el._ex = { r: r, n: n, ex: ex, rule: rule, at: 0, tok: 0, tri: ptsN(n, ex.tri) };
    el.innerHTML = '<button type="button" class="exboard"></button><p class="exmove"></p>' +
      '<div class="fired exfired" hidden><p class="fired-head"></p><ul class="fired-list"></ul></div>';
    exIdle(el);
  }
  function moveMarks(rec) { // a turn's two moves as marks: c 0 = both on one point, 1 Black, 2 White
    if (rec.m0 >= 0 && rec.m0 === rec.m1) return [{ i: rec.m0, c: 0 }];
    var marks = []; if (rec.m0 >= 0) marks.push({ i: rec.m0, c: 1 }); if (rec.m1 >= 0) marks.push({ i: rec.m1, c: 2 }); return marks;
  }
  function exMoveText(x, i) { var r = x.r.recs[i]; return 'Turn ' + r.t + ': Black ' + coordN(r.m0, x.n) + ', White ' + coordN(r.m1, x.n); }
  function exIdle(el) { // the board before the next turn, with its two moves marked
    var x = el._ex, n = x.n, btn = el.querySelector('.exboard'), mv = el.querySelector('.exmove');
    if (x.ex.count) {
      btn.innerHTML = miniBoard(n, x.r.start.k, x.r.start.s, [], 'The final position', { tri: x.tri });
      btn.setAttribute('aria-label', 'The final position. Count it.');
      mv.innerHTML = 'Marked: the dead stones. <span class="exhint">Click the board to count.</span>'; return;
    }
    var i = x.at, rec = x.r.recs[i], d = i === 0 ? x.r.start : x.r.recs[i - 1].after, marks = moveMarks(rec);
    btn.innerHTML = miniBoard(n, d.k, d.s, marks, 'Before turn ' + rec.t, { tri: i === 0 ? x.tri : [] });
    var many = x.r.recs.length > 1, text = esc(exMoveText(x, i)) + (x.rule !== 'D' ? ' · without 4.2' : '') + '. Numbers are stamps.';
    btn.setAttribute('aria-label', exMoveText(x, i) + '. Play the turn.');
    mv.innerHTML = text + ' <span class="exhint">' + (many ? 'Click the board to play turn ' + rec.t + (i ? '' : ' (of ' + x.r.recs.length + ')') : 'Click the board to play the turn') + '.</span>';
  }
  function runExample(el) {
    // a click while a turn lands is ignored: the turn plays out first (busy: when it began; a turn takes under two
    // seconds, so a stale mark from a failed animation lapses after four)
    var x = el._ex; if (!x || (x.busy && Date.now() - x.busy < 4000)) return;
    if (x.ex.count) return runCount(el);
    var tok = ++x.tok, n = x.n, btn = el.querySelector('.exboard'), box = el.querySelector('.exfired'), mv = el.querySelector('.exmove');
    if (x.at >= x.r.recs.length) { x.at = 0; box.hidden = true; exIdle(el); return; } // played through: back to the start
    var i = x.at, r = x.r.recs[i], lines = firedLines(r.fired, n, r.after, r, true);
    function show(d, label, fxo) { btn.innerHTML = miniBoard(n, d.k, d.s, [], label, fxo); }
    function done() {
      if (tok !== x.tok) return;
      x.busy = 0; btn.removeAttribute('aria-busy');
      box.querySelector('.fired-head').textContent = 'Turn ' + r.t + ' · what the rules did';
      box.querySelector('.fired-list').innerHTML = lines.length ? firedHtml(lines) : '<li><span>Both stones are placed; nothing else happens.</span></li>';
      box.hidden = false; x.at = i + 1;
      var last = x.at >= x.r.recs.length;
      btn.setAttribute('aria-label', last ? 'Turn ' + r.t + ' is played. Play ' + (x.r.recs.length > 1 ? 'the turns' : 'it') + ' again.' : exMoveText(x, x.at) + '. Play the turn.'); // what a click does now
      mv.innerHTML = esc(exMoveText(x, i)) + '. <span class="exhint">' + (last ? 'Click the board to play ' + (x.r.recs.length > 1 ? 'the turns' : 'it') + ' again.' : 'Click the board for turn ' + x.r.recs[x.at].t + ': Black ' + coordN(x.r.recs[x.at].m0, n) + ', White ' + coordN(x.r.recs[x.at].m1, n) + '.') + '</span>';
      if (!last) { var nx = x.r.recs[x.at], marks = moveMarks(nx); // the next turn's moves, marked on the board
        btn.innerHTML = miniBoard(n, r.after.k, r.after.s, marks, 'Before turn ' + nx.t); }
    }
    box.hidden = true;
    if (reduceMotion) { show(r.after, 'After turn ' + r.t); done(); return; }
    x.busy = Date.now(); el.querySelector('.exboard').setAttribute('aria-busy', 'true');
    // the stones placed, then each round of the capture resolution and the decoherence, one after the other (resolSteps)
    var steps = resolSteps(r, n, true), mid = steps ? steps.slice(1, -1) : [];
    function flipOf(list) { var f = {}; list.forEach(function (x) { f[x[0]] = 1; }); return f; }
    function stepAt(j) {
      if (tok !== x.tok) return;
      if (j < mid.length) { var sp = mid[j]; show(sp.disp, 'Turn ' + r.t + ': ' + sp.title, { gone: sp.gone, flip: flipOf(sp.flip) }); setTimeout(function () { stepAt(j + 1); }, j + 1 < mid.length ? 900 : 520); return; }
      if (mid.length) { done(); return; }
      var gone = [];
      for (var p = 0; p < n * n; p++) if (r.placed.k[p] && !r.after.k[p]) gone.push([p, r.placed.k[p]]);
      show(r.after, 'After turn ' + r.t, { gone: gone, flip: flipOf(r.recolored) });
      setTimeout(done, gone.length || r.recolored.length ? 520 : 120);
    }
    show(r.before, 'Before turn ' + r.t);
    setTimeout(function () {
      if (tok !== x.tok) return;
      show(r.placed, 'Turn ' + r.t + ', both stones placed', { pop: r.t, burst: r.conflict ? r.m0 : -1 });
      setTimeout(function () { stepAt(0); }, 750);
    }, 200);
  }
  function runCount(el) { // the agreed end: the dead stones come off, the area is counted (6.2)
    var x = el._ex, n = x.n, btn = el.querySelector('.exboard'), box = el.querySelector('.exfired'), mv = el.querySelector('.exmove');
    if (x.at) { x.at = 0; box.hidden = true; exIdle(el); return; }
    var E = SGO.make(n), k = x.r.start.k.slice(), dead = ptsN(n, x.ex.count), gone = [];
    dead.forEach(function (p) { gone.push([p, k[p]]); k[p] = 0; });
    var own = E.territory(k), cnt = [0, 0, 0, 0], terr = [0, 0, 0], q = 0;
    for (var p = 0; p < n * n; p++) { cnt[k[p]]++; if (!k[p] && own[p]) terr[own[p]]++; }
    q = cnt[3];
    btn.innerHTML = miniBoard(n, k, x.r.start.s, [], 'The count', { gone: reduceMotion ? [] : gone, terr: own });
    box.querySelector('.fired-head').textContent = 'The count';
    box.querySelector('.fired-list').innerHTML = '<li><span class="rn static">6.2</span><span>' + esc(dead.map(function (p) { return coordN(p, n); }).join(' ')) + ' ' + (dead.length > 1 ? 'are' : 'is') + ' dead and ' + (dead.length > 1 ? 'come' : 'comes') + ' off. ' +
      'Black ' + (cnt[1] + terr[1]) + ': ' + cnt[1] + ' stones and ' + terr[1] + ' points. White ' + (cnt[2] + terr[2]) + ': ' + cnt[2] + ' stones and ' + terr[2] + ' points. The ' + q + ' q-stones count for nobody.</span></li>';
    box.hidden = false; x.at = 1; btn.setAttribute('aria-label', 'The count. Show the final position again.');
    mv.innerHTML = '<span class="exhint">Click the board to show the position again.</span>';
  }
  // ---------- an example, enlarged: a click on its board lifts it into a popup over the sheet, where it plays on; a
  // placeholder keeps its place. Close (the button, Esc, a click beside it) puts it back as it stands. ----------
  var zoomed = null;
  function exTitle(el) { // the rule an example belongs to: the nearest rule before it, or the heading of its section 7 entry
    for (var p = el.previousElementSibling; p; p = p.previousElementSibling) {
      if (p.tagName === 'H4') return p.textContent;
      if (p.id && /^r-\d/.test(p.id) && p.id !== 'r-4.1s') return 'Rule ' + p.id.slice(2) + ', example';
      if (p.tagName === 'H3') break;
    }
    return 'Example';
  }
  function zoomExample(el) {
    if (zoomed || !el || !el._ex) return false;
    var body = $('sheet-body'), ov = $('exzoom');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'exzoom'; ov.className = 'exzoom'; ov.hidden = true;
      ov.innerHTML = '<div class="exzoom-card" role="group" aria-labelledby="exzoom-title"><div class="exzoom-head"><p id="exzoom-title"></p>' +
        '<button type="button" class="btn exzoom-close">Close</button></div><div class="exzoom-slot"></div></div>';
      body.appendChild(ov);
    }
    var ph = document.createElement('div'); ph.className = 'ex-ph'; ph.style.height = el.offsetHeight + 'px';
    $('exzoom-title').textContent = exTitle(el);
    el.parentNode.replaceChild(ph, el); ov.querySelector('.exzoom-slot').appendChild(el); el.classList.add('zoomed');
    ov.hidden = false; zoomed = { el: el, ph: ph };
    try { el.querySelector('.exboard').focus({ preventScroll: true }); } catch (e) {}
    return true;
  }
  function unzoomExample() {
    if (!zoomed) return false; var z = zoomed; zoomed = null;
    z.el.classList.remove('zoomed'); if (z.ph.parentNode) z.ph.parentNode.replaceChild(z.el, z.ph); $('exzoom').hidden = true;
    try { z.el.querySelector('.exboard').focus({ preventScroll: true }); } catch (e) {}
    return true;
  }
  // a click on an example's board: in the sheet it enlarges the example and plays the next turn there, after a moment
  // to see the board before it; enlarged, it plays the next turn
  function exClick(el) {
    if (el.classList.contains('zoomed')) { runExample(el); return; }
    if (!zoomExample(el)) return;
    setTimeout(function () { if (zoomed && zoomed.el === el) runExample(el); }, reduceMotion ? 0 : 450);
  }
  var sheetDrawn = false;
  function openSheet(rule) {
    var dlg = $('sheet'); glossSheet(); unzoomExample(); // (a rule's number in an enlarged example's banner: to the rule)
    if (!sheetDrawn) { sheetDrawn = true; Array.prototype.forEach.call(dlg.querySelectorAll('.ex[data-ex]'), renderExample); }
    openDlg(dlg);
    var target = rule ? document.getElementById('r-' + rule) : null;
    Array.prototype.forEach.call(dlg.querySelectorAll('.hit'), function (x) { x.classList.remove('hit'); });
    if (target) { target.classList.add('hit'); try { target.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' }); } catch (e) { target.scrollIntoView(); } }
    else $('sheet-body').scrollTop = 0;
    try { $('sheet-body').focus({ preventScroll: true }); } catch (e) {} // not the citation link: its popup would open
  }
  function openDlg(d) { if (!d.open) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } } }
  function closeDlg(d) { try { d.close(); } catch (e) { d.removeAttribute('open'); } }
  function openNew() { if (st.vs === 'person') netNeed(); renderSetup(); openDlg($('newdlg')); }
  function closeNew() { closeDlg($('newdlg')); }
  function closeSheet() { closeDlg($('sheet')); }

