  // ---------- the opponents, by ladder Elo (mc26 = 0) ----------
  // the game is the paper's rules with the game's additions (the code's rule D; the paper's variants A and B are not
  // offered). The nets play as PNash (pseudo-Nash) bots: a net of plain self-play (each player plays his most visited
  // move; no mixed play in training) with a double oracle at the root of its search in play (Search::rm_mode 3,
  // engine/src/search.rs DoRoot): each player's most visited moves make a table of pairs, valued by the search, solved
  // for each player's mix, with short rounds that look for an answer the table lacks; the move is drawn from the mix
  // (src/server.js). On 9×9: g60 PNash, generation 60 of the 9×9 line trained from scratch under the game's rules
  // (sgoz9n: 10 residual blocks of 128 channels; the suicide clause, checkmate, decoherence, two pseudo passes, 6.3),
  // unrated, and the paper's Monte Carlo agents, rated on the ladder played under the game's rules (sgoz9d
  // runs/ladder_site_o4.txt, 12-02: Bradley-Terry, 96 games a neighbouring pair and 32 a second neighbour, the first
  // four turns sampled, mc26 = 0; random is not placed). The rule letter stays in games, records and messages: a
  // record or game of another rule is refused.
  var TOP9 = 'g60-9n', TOP9_NAME = 'g60'; // the 9×9 net of the coach and of the count's estimate (g60 PNash's), and its name in the count's text
  var PNASH_RM = { k: 8, gamma: 0.2, mode: 3 }; // (k: each player's candidates, the most visited moves; gamma: not used by mode 3)
  var AGENTS = {
    D: line(9, [60], 'n').concat([
      { id: 'mc3277', kind: 'mc', budget: 3277, elo: 690 },
      { id: 'mc205', kind: 'mc', budget: 205, elo: 456 },
      { id: 'mc26', kind: 'mc', budget: 26, elo: 0 },
      { id: 'random', kind: 'mc', budget: 0, elo: null } // not placed: it won 1 of 96 games against mc26
    ])
  };
  function setPrefsFor(rule, size, opp) { // the setup follows the game on view (its bot, and a net's search)
    var p = st.prefs, a = findAgent('D', opp, size); p.size = size; p.rule = 'D'; p.opp = a.base || a.id; if (a.kind === 'net') p.sims = fitSims(a.sims || 100);
  }
  // ---------- the search: a net bot's simulations a move, the Search choice of New game (st.prefs.sims). 100 is the
  // ladder's; more is stronger by an amount not measured, slower, and unrated. A choice other than 100 is part of the
  // bot's name, "g60 (400 sims)", so that a saved game, the games list and "Play from here" keep it. Every choice is
  // offered everywhere; without a GPU the hint says that the larger ones may be very slow (timeOf gives the time) ----------
  var SEARCH = [100, 400, 1600], SIMS_RE = /^(.+) \((\d+) sims\)$/, searched = {};
  function fitSims(s) { var f = SEARCH[0]; SEARCH.forEach(function (x) { if (x <= s) f = x; }); return f; } // the largest choice not above s
  function simsName(id, sims) { return sims && sims !== 100 ? id + ' (' + sims + ' sims)' : id; }
  function withSims(a, sims, size) { // net a searching sims simulations a move: one object per name and board side, as findAgent's are
    if (sims === (a.sims || 100)) return a;
    var key = a.id + '|' + sims + '|' + (size || 9);
    return searched[key] || (searched[key] = Object.assign({}, a, { id: simsName(a.id, sims), base: a.id, sims: sims, elo: null }));
  }
  function prefOpp(p) { var a = findAgent(p.rule, p.opp, p.size); return a.kind === 'net' ? withSims(a, fitSims(p.sims || 100), p.size).id : a.id; } // the bot of the choices
  // off 9×9 nothing is rated. A side with a line of nets of its own (NETS, below) has those; the others have the Monte
  // Carlo agents, up to a budget the side allows
  var MC_ALL = [{ id: 'mc3277', kind: 'mc', budget: 3277 }, { id: 'mc819', kind: 'mc', budget: 819 }, { id: 'mc205', kind: 'mc', budget: 205 },
    { id: 'mc26', kind: 'mc', budget: 26 }, { id: 'mc3', kind: 'mc', budget: 3 }, { id: 'random', kind: 'mc', budget: 0 }];
  var MAXBUDGET = { 5: 3277, 7: 3277, 11: 819, 13: 819, 19: 205 }, PLAYOUT_MS = { 5: 0.07, 7: 0.2, 9: 0.5, 11: 0.9, 13: 1.6, 19: 6.3 };
  // the sides with nets of their own lines (the same net, trained from scratch on that side by the 9×9 recipe), unrated:
  // there is no ladder of them yet. Their nets play as PNash (line). 11×11: g60 of the 11×11 line (the paper's rules to
  // g54, then the game's), the Nash nets, and the Monte Carlo agents. 13×13: g40 of the 13×13 line (the game's rules
  // from scratch) and the Monte Carlo agents. 19×19: every fourth generation and the last (the paper's rules; a 19×19
  // line under the game's rules is in training), and no Monte Carlo agent: on 19×19 they take seconds a move and play
  // far weaker. The net files are named by generation and side, and n for a line trained from scratch under the game's
  // rules where the side has an older line (nets/g31-19.txt, nets/g60-9n.txt); the ids are the generations, within the
  // side's list. RULES_FROM: the generation from which a line learned the game's rules (0: from scratch)
  function line(side, gens, suf) { return gens.map(function (k) { return { id: 'g' + k + ' PNash', kind: 'net', net: 'g' + k + '-' + side + (suf || ''), gen: k, elo: null, line: side, pnash: true, rm: PNASH_RM }; }); }
  // Nash nets: a line trained from scratch under the game's rules (sgoz11n), with mixed play from generation NASH_FROM:
  // in self-play both players choose by regret matching at every node of the search, and the net learns their mixes.
  // They play as they trained: regret matching in their search, the move drawn from the root's mix (src/server.js,
  // engine/src/rm.rs). The net files: nets/g24-11n.txt
  var NASH_FROM = { 11: 10 }, NASH_DOC = 'https://github.com/yashamon/sgo/blob/main/docs/nash.md'; // (what they are, with the references)
  function nash(side, gens) { return gens.map(function (k) { return { id: 'g' + k + ' Nash', kind: 'net', net: 'g' + k + '-' + side + 'n', gen: k, elo: null, line: side, nash: true, rm: { k: 8, gamma: 0.2, mode: 0 } }; }); }
  var NETS = { 11: line(11, [60]).concat(nash(11, [40, 36, 32, 28, 24, 20, 16, 12])), 13: line(13, [40]), 19: line(19, [31, 28, 24, 20, 16, 12, 8, 4]) }, RULES_FROM = { 9: 0, 11: 55, 13: 0 };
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
    if (id === 'g60+' && (size || 9) === 9) return withSims(findAgent(rule, 'g60', 9), 800, 9); // (g60+, offered with a GPU before the Search choice: g60 at 800 simulations)
    list = agentsFor(rule, size);
    for (i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    for (i = 0; i < list.length; i++) if (list[i].id === id + ' PNash') return list[i]; // a net's name before PNash (g60: g60 PNash)
    return list[0]; // an opponent no longer offered: the top one
  }
  // the agent a record names: records keep letters and digits only, in lower case (g60PNash, g60PNashs400: recordText)
  function idKey(id) { return String(id || '').replace(/[^A-Za-z0-9]+/g, '').toLowerCase(); }
  function agentByKey(rule, key, size) {
    var list = agentsFor(rule, size), i;
    for (i = 0; i < list.length; i++) if (idKey(list[i].id) === key) return list[i];
    for (i = 0; i < list.length; i++) if (idKey(list[i].id) === key + 'pnash') return list[i]; // (a record of before PNash: g60)
    return null;
  }
  function kindOf(a) { if (a.kind === 'net') return a.pnash ? 'PNash net' : a.nash ? 'Nash net' : 'self-play net'; return a.budget ? 'Monte Carlo' : 'random mover'; }
  function timeOf(a, size) {
    var pts = (size || 9) * (size || 9) / 81; // the net's work grows with the points of the board (GPU.ms is a 9×9 batch)
    if (a.kind === 'net' && GPU.ok) { var gs = 1.3 * (a.sims || 100) / 8 * GPU.ms * pts / 1000 + 0.1 * (a.sims || 100) / 100; // rounds of 8 leaves, and the tree's own work
      return (gs < 1 ? 'under a second' : 'about ' + Math.round(gs) + ' s') + ' a move on this GPU'; }
    if (a.kind === 'net') { var cs = 1.5 * (a.sims || 100) / 100 * pts; // the processor: about 1.5 s for 100 simulations on 9×9, 6 s on 19×19, on one core
      return cs < 2.5 ? 'a second or two a move' : 'about ' + (cs < 60 ? Math.round(cs) + ' s' : Math.round(cs / 60) + ' min') + ' a move on the processor, less with more cores'; }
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
    if (a.kind === 'net' && a.pnash) {
      var side = a.line + '×' + a.line, from = RULES_FROM[a.line];
      return a.id + ': pseudo-Nash bot (PNash). Its net is generation ' + a.gen + ' of the ' + side + ' line: a residual net of 10 blocks and 128 channels, trained from scratch on ' + side + ' on its own games' +
        (from === 0 ? ' under the game’s rules' : from ? ', under the paper’s rules to generation ' + (from - 1) + ', then the game’s' : ', under the paper’s rules') + ', each player playing his most visited move. ' +
        'In play its search ends in a double oracle: each player’s most visited moves make a table of pairs, valued by the search; the table’s game is solved for each player’s mix, short rounds look for an answer to the other’s mix that the table lacks, and the move is drawn from the mix. So it does not always play the same move in the same position. ' +
        'Unrated: there is no ladder of the PNash bots yet. ' + (a.sims || 100) + '-simulation search, ' + timeOf(a, size) + '. Its first game downloads the net (' + (HOST ? 3 : 6) + ' MB).';
    }
    if (!a.budget) return 'random: a random move that is not suicide and does not fill its own eye.' + (rule === 'D' && (size || 9) === 9 ? ' Unrated: it won 1 of 96 ladder games against mc26.' : '');
    return a.id + ': the paper’s Monte Carlo agent. 5 candidate moves, ' + a.budget + ' random playouts each, ' + timeOf(a, size) + '.' +
      ((size || 9) !== 9 ? ' Unrated on ' + size + '×' + size + ': the Elo values come from 9×9 tournaments.' : '');
  }

