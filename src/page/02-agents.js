  // ---------- the opponents, by ladder Elo (random = 0) ----------
  // rule D: the nets of the GPU line (sgoz: 10 residual blocks of 128 channels, trained from scratch under rule D) at
  // 100 simulations a move and the paper's Monte Carlo agents, rated on that line's depth ladder as the paper prints it
  // (section 7.1: Bradley-Terry, 96 games a neighbouring pair and 32 a second neighbour, mc26 = 0; random is not placed).  Rules A and B: the Monte Carlo
  // agents only, with their ratings from the tournaments of those rules.
  var AGENTS = {
    A: [
      { id: 'mc3277', kind: 'mc', budget: 3277, elo: 841 }, { id: 'mc205', kind: 'mc', budget: 205, elo: 691 },
      { id: 'mc26', kind: 'mc', budget: 26, elo: 478 }, { id: 'random', kind: 'mc', budget: 0, elo: 0 }
    ],
    B: [
      { id: 'mc3277', kind: 'mc', budget: 3277, elo: 1022 }, { id: 'mc205', kind: 'mc', budget: 205, elo: 867 },
      { id: 'mc26', kind: 'mc', budget: 26, elo: 599 }, { id: 'random', kind: 'mc', budget: 0, elo: 0 }
    ],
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
  // rules A and B stay behind a hidden flag: five quick clicks on the title, or #allrules in the address, toggle it
  var FLAG_KEY = 'sgo-arena-allrules', allRules = false;
  try { allRules = localStorage.getItem(FLAG_KEY) === '1'; } catch (e) {}
  try { if (/(^#|[#&])allrules\b/.test(location.hash)) { allRules = true; localStorage.setItem(FLAG_KEY, '1'); } } catch (e) {}
  function setPrefsFor(rule, size, opp) { // the setup follows the game on view; with the flag off it stays on rule D
    var p = st.prefs; p.size = size;
    if (allRules || rule === 'D') { p.rule = rule; p.opp = findAgent(rule, opp, size).id; } else { p.rule = 'D'; p.opp = findAgent('D', opp, size).id; }
  }
  // off 9x9 the nets do not play and nothing is rated: the Monte Carlo agents, up to a budget the side allows
  var MC_ALL = [{ id: 'mc3277', kind: 'mc', budget: 3277 }, { id: 'mc819', kind: 'mc', budget: 819 }, { id: 'mc205', kind: 'mc', budget: 205 },
    { id: 'mc26', kind: 'mc', budget: 26 }, { id: 'mc3', kind: 'mc', budget: 3 }, { id: 'random', kind: 'mc', budget: 0 }];
  var MAXBUDGET = { 5: 3277, 7: 3277, 11: 819, 13: 819, 19: 205 }, PLAYOUT_MS = { 5: 0.07, 7: 0.2, 9: 0.5, 11: 0.9, 13: 1.6, 19: 6.3 };
  // 19×19 under rule D: three nets of the 19×19 line (the same net, trained from scratch on 19×19 by the 9×9 recipe;
  // its training stopped at generation 31 and goes on later), unrated: there is no 19×19 ladder yet. The net files are
  // named by generation and side (nets/g31-19.txt); the ids are the generations, as on 9×9, within the side's list
  var NETS = { 19: [{ id: 'g31', kind: 'net', net: 'g31-19', gen: 31, elo: null, line: 19 }, { id: 'g16', kind: 'net', net: 'g16-19', gen: 16, elo: null, line: 19 },
    { id: 'g4', kind: 'net', net: 'g4-19', gen: 4, elo: null, line: 19 }] };
  function agentsFor(rule, size) {
    if ((size || 9) === 9) return AGENTS[rule];
    var mc = MC_ALL.filter(function (a) { return a.budget <= (MAXBUDGET[size] || 205); });
    return rule === 'D' && NETS[size] ? NETS[size].concat(mc) : mc;
  }
  var RULE_HINT = {
    A: 'Same point: the stone takes the color of the stones next to it when they are all one color, and becomes a <span class="nw">q-stone</span> when it touches both colors, no stone or a <span class="nw">q-stone</span>, or would take a group’s last liberty.',
    B: 'Same point: the stone is always a <span class="nw">q-stone</span>.',
    D: 'The paper’s rules: rule A plus one more way to capture (4.4 in the rules sheet). A group without liberties is also captured on a later turn when none of the opposing stones next to it is trapped. It removes the stones a standoff leaves behind. The nets learned these rules from scratch, by self play.'
  };
  function findAgent(rule, id, size) {
    var list = agentsFor(rule, size), i;
    for (i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    var m = /^[gb](\d+)$/.exec(id || '');
    if (m) { var alt = (rule === 'B' && +m[1] >= 17 ? 'b' : 'g') + m[1]; for (i = 0; i < list.length; i++) if (list[i].id === alt) return list[i]; }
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

