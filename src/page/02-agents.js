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
    D: line(9, [60, 56, 52, 48, 44, 40, 36, 32, 28, 24, 20, 16, 12, 8, 4], 'n') // (every fourth generation and the last; no Monte Carlo agent where there are PNash bots)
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
  // there is no ladder of them yet. Their nets play as PNash (line), every fourth generation and the last, and no Monte
  // Carlo agent plays where they do. 11×11: the line trained from scratch under the game's rules (sgoz11p), to g40.
  // 13×13: the same (sgoz13d), to g40. 19×19: the paper's rules, to g31 (a 19×19 line under the game's rules is in
  // training). Only the 8-bit files of the nets are needed (nets/g36-11p.q8.txt; tools/build.py). The net files are named by generation and side, with the letter of the line where the side had an older
  // one (nets/g31-19.txt; nets/g60-9n.txt, sgoz9n; nets/g40-11p.txt, sgoz11p); the ids are the generations, within the
  // side's list. (The Nash
  // nets of 11×11, sgoz11n, trained with regret matching in self-play, are gone: docs/nash.md)
  function line(side, gens, suf) { return gens.map(function (k) { return { id: 'g' + k + ' PNash', kind: 'net', net: 'g' + k + '-' + side + (suf || ''), gen: k, elo: null, line: side, pnash: true, rm: PNASH_RM }; }); }
  var NETS = { 11: line(11, [40, 36, 32, 28, 24, 20, 16, 12, 8, 4], 'p'), 13: line(13, [40, 36, 32, 28, 24, 20, 16, 12, 8, 4]), 19: line(19, [31, 28, 24, 20, 16, 12, 8, 4]) };
  function mcFor(size) { return MC_ALL.filter(function (a) { return a.budget <= (MAXBUDGET[size] || 205); }); }
  function agentsFor(rule, size) {
    if ((size || 9) === 9) return AGENTS.D;
    if (NETS[size]) return NETS[size];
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
  function kindOf(a) { if (a.kind === 'net') return a.pnash ? 'PNash net' : 'self-play net'; return a.budget ? 'Monte Carlo' : 'random mover'; }
  function timeOf(a, size) {
    var pts = (size || 9) * (size || 9) / 81; // the net's work grows with the points of the board (GPU.ms is a 9×9 batch)
    if (a.kind === 'net' && GPU.ok) { var gs = 1.3 * (a.sims || 100) / 8 * GPU.ms * pts / 1000 + 0.1 * (a.sims || 100) / 100; // rounds of 8 leaves, and the tree's own work
      return (gs < 1 ? 'under a second' : 'about ' + Math.round(gs) + ' s') + ' a move on this GPU'; }
    if (a.kind === 'net') { var cs = 1.5 * (a.sims || 100) / 100 * pts; // the processor: about 1.5 s for 100 simulations on 9×9, 6 s on 19×19, on one core
      return cs < 2.5 ? 'a second or two a move' : 'about ' + (cs < 60 ? Math.round(cs) + ' s' : Math.round(cs / 60) + ' min') + ' a move on the processor, less with more cores'; }
    var sec = 5 * a.budget * (PLAYOUT_MS[size || 9] || 1) / 1000;
    return sec < 0.3 ? 'instant' : sec < 1 ? 'under a second a move' : 'about ' + Math.max(1, Math.round(sec)) + ' s a move';
  }
  // what PNash means: the popup over the word (14-input.js), wherever the page writes it as <span class="pn">
  var PNASH_POP = ['PNash: pseudo-Nash', 'A self-play net with a mixing search on top.',
    'The net has 10 residual blocks of 128 channels. Each board has its own, trained from scratch by playing itself: on 9×9, 11×11 and 13×13 under the game’s rules, on 19×19 under the paper’s.',
    'Each turn the bot searches, then takes each player’s most promising moves. It values every pair of them and solves that small game for a mix of moves. It draws its move from the mix, so its play varies.',
    'Against the same net always playing its most visited move, it scores about 60 to 70%.'];
  function pnWord(html) { return html.replace(/\bPNash\b/, '<span class="pn" tabindex="0">PNash</span>'); } // (the first PNash of escaped words)
  function describeAgent(rule, a, size) {
    if (a.kind === 'net' && a.base)
      return describeAgent(rule, findAgent(rule, a.base, size), size).replace(/\b100-simulation search, [^.]*\./, a.sims + '-simulation search, ' + timeOf(a, size) + ': stronger than at 100, by an amount not measured, and unrated.');
    if (a.kind === 'net' && a.pnash) // (what PNash is: the popup over the word, PNASH_POP; the README's "PNash bots")
      return a.id + ': the ' + a.line + '×' + a.line + ' net, generation ' + a.gen + '. Its move is drawn from a mix, so its play varies. Unrated: there is no ladder of these bots yet. ' +
        (a.sims || 100) + '-simulation search, ' + timeOf(a, size) + '. Its first game downloads the net (3 MB).';
    if (!a.budget) return 'random: a random move that is not suicide and does not fill its own eye.' + (rule === 'D' && (size || 9) === 9 ? ' Unrated: it won 1 of 96 ladder games against mc26.' : '');
    return a.id + ': the paper’s Monte Carlo agent. 5 candidate moves, ' + a.budget + ' random playouts each, ' + timeOf(a, size) + '.' +
      ((size || 9) !== 9 ? ' Unrated on ' + size + '×' + size + ': the Elo values come from 9×9 tournaments.' : '');
  }

