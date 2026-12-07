  // ---------- the opponents, by ladder Elo (mc26 = 0) ----------
  // the game is the paper's rules with the game's additions (the code's rule D; the paper's variants A and B are not
  // offered). On 9×9: g60, the net of the GPU line (sgoz: 10 residual blocks of 128 channels, trained from scratch under
  // the paper's rules to g56) trained on to g60 under the game's rules (the suicide clause, checkmate, decoherence, two
  // pseudo passes, 6.3), at 100 simulations a move, and the paper's Monte Carlo agents, rated on the ladder played under the
  // game's rules (sgoz9d runs/ladder_site_o4.txt, 12-02: Bradley-Terry, 96 games a neighbouring pair and 32 a second
  // neighbour, the first four turns sampled, mc26 = 0; random is not placed). The nets that learned the paper's rules
  // only (g1-g48) are gone; a 9×9 line from scratch under the game's rules is in training. The rule letter stays in
  // games, records and messages: a record or game of another rule is refused.
  var TOP9 = 'g60'; // the 9×9 net of the coach and of the count's estimate
  var AGENTS = {
    D: [
      { id: 'g60', kind: 'net', net: 'g60', gen: 60, elo: 3458, tune: 56 },
      { id: 'mc3277', kind: 'mc', budget: 3277, elo: 690 },
      { id: 'mc205', kind: 'mc', budget: 205, elo: 456 },
      { id: 'mc26', kind: 'mc', budget: 26, elo: 0 },
      { id: 'random', kind: 'mc', budget: 0, elo: null } // not placed: it won 1 of 96 games against mc26
    ]
  };
  function setPrefsFor(rule, size, opp) { // the setup follows the game on view (its bot, and a net's search)
    var p = st.prefs, a = findAgent('D', opp, size); p.size = size; p.rule = 'D'; p.opp = a.base || a.id; if (a.kind === 'net') p.sims = fitSims(a.sims || 100, size);
  }
  // ---------- the search: a net bot's simulations a move, the Search choice of New game (st.prefs.sims). 100 is the
  // ladder's; more is stronger by an amount not measured, slower, and unrated. A choice other than 100 is part of the
  // bot's name, "g60 (400 sims)", so that a saved game, the games list and "Play from here" keep it. The choices follow
  // the GPU: on the processor 1600 would take about half a minute a move, and 400 on 13×13 and 19×19 as long ----------
  var SEARCH = [100, 400, 1600], SIMS_RE = /^(.+) \((\d+) sims\)$/, searched = {};
  function searchOffered(size) { return GPU.ok || GPU.early ? SEARCH : (size || 9) <= 11 ? [100, 400] : [100]; }
  function fitSims(s, size) { var o = searchOffered(size), f = o[0]; o.forEach(function (x) { if (x <= s) f = x; }); return f; } // the most offered not above s
  function simsName(id, sims) { return sims && sims !== 100 ? id + ' (' + sims + ' sims)' : id; }
  function withSims(a, sims, size) { // net a searching sims simulations a move: one object per name and board side, as findAgent's are
    if (sims === (a.sims || 100)) return a;
    var key = a.id + '|' + sims + '|' + (size || 9);
    return searched[key] || (searched[key] = Object.assign({}, a, { id: simsName(a.id, sims), base: a.id, sims: sims, elo: null }));
  }
  function prefOpp(p) { var a = findAgent(p.rule, p.opp, p.size); return a.kind === 'net' ? withSims(a, fitSims(p.sims || 100, p.size), p.size).id : a.id; } // the bot of the choices
  function simsPlayed(a, size) { return GPU.ok ? a.sims || 100 : Math.min(a.sims || 100, searchOffered(size).slice(-1)[0]); } // (a game of 1600 resumed where there is no GPU: what the processor allows)
  // off 9×9 nothing is rated. A side with a line of nets of its own (NETS, below) has those; the others have the Monte
  // Carlo agents, up to a budget the side allows
  var MC_ALL = [{ id: 'mc3277', kind: 'mc', budget: 3277 }, { id: 'mc819', kind: 'mc', budget: 819 }, { id: 'mc205', kind: 'mc', budget: 205 },
    { id: 'mc26', kind: 'mc', budget: 26 }, { id: 'mc3', kind: 'mc', budget: 3 }, { id: 'random', kind: 'mc', budget: 0 }];
  var MAXBUDGET = { 5: 3277, 7: 3277, 11: 819, 13: 819, 19: 205 }, PLAYOUT_MS = { 5: 0.07, 7: 0.2, 9: 0.5, 11: 0.9, 13: 1.6, 19: 6.3 };
  // the sides with nets of their own lines (the same net, trained from scratch on that side by the 9×9 recipe), unrated:
  // there is no ladder of them yet. 11×11: g60 of the 11×11 line (the paper's rules to g54, then the game's), with the
  // Monte Carlo agents below it. 19×19: every fourth generation and the last (the paper's rules; the training stopped at
  // generation 31 and goes on under the game's rules), and no Monte Carlo agent: on 19×19 they take seconds a move and
  // play far weaker. The net files are named by generation and side (nets/g31-19.txt); the ids are the generations, as
  // on 9×9, within the side's list. RULES_FROM: the generation from which a line learned the game's rules
  function line(side, gens) { return gens.map(function (k) { return { id: 'g' + k, kind: 'net', net: 'g' + k + '-' + side, gen: k, elo: null, line: side }; }); }
  // Nash nets: a line trained from scratch under the game's rules (sgoz11n), with mixed play from generation NASH_FROM:
  // in self-play both players choose by regret matching at every node of the search, and the net learns their mixes.
  // They play as they trained: regret matching in their search, the move drawn from the root's mix (src/server.js,
  // engine/src/rm.rs). The net files: nets/g24-11n.txt
  var NASH_FROM = { 11: 10 }, NASH_DOC = 'https://github.com/yashamon/sgo/blob/main/docs/nash.md'; // (what they are, with the references)
  function nash(side, gens) { return gens.map(function (k) { return { id: 'g' + k + ' Nash', kind: 'net', net: 'g' + k + '-' + side + 'n', gen: k, elo: null, line: side, nash: true, rm: { k: 8, gamma: 0.2, mode: 0 } }; }); }
  var NETS = { 11: line(11, [60]).concat(nash(11, [40, 36, 32, 28, 24, 20, 16, 12])), 19: line(19, [31, 28, 24, 20, 16, 12, 8, 4]) }, RULES_FROM = { 11: 55 };
  function mcFor(size) { return MC_ALL.filter(function (a) { return a.budget <= (MAXBUDGET[size] || 205); }); }
  function agentsFor(rule, size) {
    if ((size || 9) === 9) return AGENTS.D;
    if (NETS[size]) return size === 19 ? NETS[size] : NETS[size].concat(mcFor(size));
    return mcFor(size);
  }
  function netSides() { var s = [9].concat(Object.keys(NETS).map(Number)).map(function (n) { return n + '×' + n; }); return s.slice(0, -1).join(', ') + ' and ' + s[s.length - 1]; } // '9×9, 11×11 and 19×19'
  function findAgent(rule, id, size) {
    var m = SIMS_RE.exec(id || ''), list, i;
    if (m) { var b = findAgent(rule, m[1], size); return b.id === m[1] && b.kind === 'net' ? withSims(b, +m[2], size) : b; } // a net with a search of its own
    if (id === TOP9 + '+' && (size || 9) === 9) return withSims(findAgent(rule, TOP9, 9), 800, 9); // (g60+, offered with a GPU before the Search choice: g60 at 800 simulations)
    list = agentsFor(rule, size);
    for (i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return list[0]; // an opponent no longer offered: the top one
  }
  function kindOf(a) { if (a.kind === 'net') return a.nash ? 'Nash net' : 'self-play net'; return a.budget ? 'Monte Carlo' : 'random mover'; }
  function timeOf(a, size) {
    var pts = (size || 9) * (size || 9) / 81; // the net's work grows with the points of the board (GPU.ms is a 9×9 batch)
    if (a.kind === 'net' && GPU.ok) { var gs = 1.3 * (a.sims || 100) / 8 * GPU.ms * pts / 1000 + 0.1 * (a.sims || 100) / 100; // rounds of 8 leaves, and the tree's own work
      return (gs < 1 ? 'under a second' : 'about ' + Math.round(gs) + ' s') + ' a move on this GPU'; }
    if (a.kind === 'net' && pts > 2) return 'about five seconds a move, less with more processor cores'; // 19×19: about 6 s on one core
    if (a.kind === 'net') return (a.sims || 100) > 200 ? 'several seconds a move' : 'a second or two a move';
    var sec = 5 * a.budget * (PLAYOUT_MS[size || 9] || 1) / 1000;
    return sec < 0.3 ? 'instant' : sec < 1 ? 'under a second a move' : 'about ' + Math.max(1, Math.round(sec)) + ' s a move';
  }
  function describeAgent(rule, a, size) {
    if (a.kind === 'net' && a.base)
      return describeAgent(rule, findAgent(rule, a.base, size), size).replace(/\b100-simulation search, [^.]*\./, a.sims + '-simulation search, ' + timeOf(a, size) + ': stronger than at 100, by an amount not measured, and unrated.');
    if (a.kind === 'net' && a.nash)
      return a.id + ': self-play net of a ' + a.line + '×' + a.line + ' line trained from scratch under the game’s rules, generation ' + a.gen + '. From generation ' + NASH_FROM[a.line] +
        ' it trained on mixed play: both players move at once, so the best play is often a mix of moves. In its search each player picks his moves by regret matching, and the net learns the mixes. ' +
        'It plays the same way: its move is drawn from its mix, so it does not always play the same move in the same position. Unrated. ' + (a.sims || 100) + '-simulation search, ' + timeOf(a, size) + '. Its first game downloads the net (' + (HOST ? 3 : 6) + ' MB).';
    if (a.kind === 'net' && a.line)
      return a.id + ': self-play net of the ' + a.line + '×' + a.line + ' line, generation ' + a.gen + '. The same residual net as the 9×9 net (10 blocks, 128 channels), trained from scratch on ' +
        a.line + '×' + a.line + ' on its own games' + (RULES_FROM[a.line] ? ': the paper’s rules to generation ' + (RULES_FROM[a.line] - 1) + ', then the game’s.' : ', under the paper’s rules; its training goes on under the game’s.') + ' Unrated: there is no ' + a.line + '×' + a.line + ' ladder yet. ' +
        (a.sims || 100) + '-simulation search, ' + timeOf(a, size) + '. Its first game downloads the net (' + (HOST ? 3 : 6) + ' MB).';
    if (a.kind === 'net')
      return a.id + ': self-play net, generation ' + a.gen + '. A residual net of 10 blocks and 128 channels, trained from scratch on its own games: the paper’s rules to generation ' + a.tune + ', then the game’s (the suicide clause, checkmate, decoherence, the end by two pseudo passes). ' +
        (a.sims || 100) + '-simulation search, ' + timeOf(a) + '. Its first game downloads the net (' + (HOST ? 3 : 6) + ' MB).';
    if (!a.budget) return 'random: a random move that is not suicide and does not fill its own eye.' + (rule === 'D' && (size || 9) === 9 ? ' Unrated: it won 1 of 96 ladder games against mc26.' : '');
    return a.id + ': the paper’s Monte Carlo agent. 5 candidate moves, ' + a.budget + ' random playouts each, ' + timeOf(a, size) + '.' +
      ((size || 9) !== 9 ? ' Unrated on ' + size + '×' + size + ': the Elo values come from 9×9 tournaments.' : '');
  }

