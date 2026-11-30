  // ---------- the opponents, by ladder Elo (mc26 = 0) ----------
  // the game is the paper's rules (the code's rule D; the paper's variants A and B are not offered). The nets of the GPU
  // line (sgoz: 10 residual blocks of 128 channels, trained from scratch under these rules) at 100 simulations a move
  // and the paper's Monte Carlo agents, rated on that line's depth ladder as the paper prints it (section 7.1:
  // Bradley-Terry, 96 games a neighbouring pair and 32 a second neighbour, mc26 = 0; random is not placed). The rule
  // letter stays in games, records and messages: a record or game of another rule is refused.
  var AGENTS = {
    D: [
      { id: 'g48', kind: 'net', net: 'g48', gen: 48, elo: 2809 },
      { id: 'g16', kind: 'net', net: 'g16', gen: 16, elo: 2336 },
      { id: 'g8', kind: 'net', net: 'g8', gen: 8, elo: 1999 },
      { id: 'g4', kind: 'net', net: 'g4', gen: 4, elo: 1702 },
      { id: 'g2', kind: 'net', net: 'g2', gen: 2, elo: 1451 },
      { id: 'g1', kind: 'net', net: 'g1', gen: 1, elo: 1077 },
      { id: 'mc3277', kind: 'mc', budget: 3277, elo: 675 },
      { id: 'mc205', kind: 'mc', budget: 205, elo: 417 },
      { id: 'mc26', kind: 'mc', budget: 26, elo: 0 },
      { id: 'random', kind: 'mc', budget: 0, elo: null } // not placed: it won 1 of 96 games against mc26
    ]
  };
  function setPrefsFor(rule, size, opp) { // the setup follows the game on view
    var p = st.prefs; p.size = size; p.rule = 'D'; p.opp = findAgent('D', opp, size).id;
  }
  // off 9×9 nothing is rated. A side with a line of nets of its own (NETS, below) has those; the others have the Monte
  // Carlo agents, up to a budget the side allows
  var MC_ALL = [{ id: 'mc3277', kind: 'mc', budget: 3277 }, { id: 'mc819', kind: 'mc', budget: 819 }, { id: 'mc205', kind: 'mc', budget: 205 },
    { id: 'mc26', kind: 'mc', budget: 26 }, { id: 'mc3', kind: 'mc', budget: 3 }, { id: 'random', kind: 'mc', budget: 0 }];
  var MAXBUDGET = { 5: 3277, 7: 3277, 11: 819, 13: 819, 19: 205 }, PLAYOUT_MS = { 5: 0.07, 7: 0.2, 9: 0.5, 11: 0.9, 13: 1.6, 19: 6.3 };
  // 19×19 under rule D: the nets of the 19×19 line, every fourth generation and the last (the same net, trained from
  // scratch on 19×19 by the 9×9 recipe; its training stopped at generation 31 and goes on later), unrated: there is no
  // 19×19 ladder yet. No Monte Carlo agent there: on 19×19 they take seconds a move and play far weaker. The net files
  // are named by generation and side (nets/g31-19.txt); the ids are the generations, as on 9×9, within the side's list
  function line(side, gens) { return gens.map(function (k) { return { id: 'g' + k, kind: 'net', net: 'g' + k + '-' + side, gen: k, elo: null, line: side }; }); }
  var NETS = { 19: line(19, [31, 28, 24, 20, 16, 12, 8, 4]) };
  function agentsFor(rule, size) {
    if ((size || 9) === 9) return AGENTS.D;
    if (NETS[size]) return NETS[size];
    return MC_ALL.filter(function (a) { return a.budget <= (MAXBUDGET[size] || 205); });
  }
  function findAgent(rule, id, size) {
    var list = agentsFor(rule, size), i;
    for (i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return list[0];
  }
  function kindOf(a) { if (a.kind === 'net') return 'self-play net'; return a.budget ? 'Monte Carlo' : 'random mover'; }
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
    if (a.kind === 'net' && a.deep)
      return a.id + ': g48 with ' + a.sims + ' simulations a move instead of 100. Unrated: more search makes it stronger than g48, by an amount not measured. ' +
        'Offered because this browser runs the net on the GPU (' + timeOf(a) + ').';
    if (a.kind === 'net' && a.line)
      return a.id + ': self-play net of the ' + a.line + '×' + a.line + ' line, generation ' + a.gen + '. The same residual net as the 9×9 nets (10 blocks, 128 channels), trained from scratch on ' +
        a.line + '×' + a.line + ' under these rules on its own games; its training goes on. Unrated: there is no ' + a.line + '×' + a.line + ' ladder yet. ' +
        (a.sims || 100) + '-simulation search, ' + timeOf(a, size) + '. Its first game downloads the net (' + (HOST ? 3 : 6) + ' MB).';
    if (a.kind === 'net')
      return a.id + ': self-play net, generation ' + a.gen + ' of 56. A residual net of 10 blocks and 128 channels, trained from scratch under these rules on its own games. ' +
        (a.sims || 100) + '-simulation search, ' + timeOf(a) + '. Its first game downloads the net (' + (HOST ? 3 : 6) + ' MB).';
    if (!a.budget) return 'random: a random move that is not suicide and does not fill its own eye.' + (rule === 'D' && (size || 9) === 9 ? ' Unrated: it won 1 of 96 ladder games against mc26.' : '');
    return a.id + ': the paper’s Monte Carlo agent. 5 candidate moves, ' + a.budget + ' random playouts each, ' + timeOf(a, size) + '.' +
      ((size || 9) !== 9 ? ' Unrated on ' + size + '×' + size + ': the Elo values come from 9×9 tournaments.' : '');
  }

