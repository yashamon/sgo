// The tutorial of Training (src/page/08t-tutorial.js plays it; test/lessons.node.cjs checks every step on the engine).
// For players new to Go. The user is Black; White's move on each turn is scripted. A lesson is a list of steps:
//   rows:  the position the step starts from, from the top row down ('.' empty, B, W, q a q-stone); else the
//          position the step before left
//   say:   what to do; ok: what happened, shown after the turn; hint: shown on a wrong move (it is not played)
//   play:  the moves that do it ('pass' for a pass; '*' any legal move but those in `not`); no `play`: a step to read
//   white: White's move on that turn: a point, 'pass', or one per Black move ({ C3: 'D3', '*': 'pass' })
//   tryBan: the step asks for a suicide (rule 1.5): the click at that point is refused, and `ok` explains
//   ring:  points ringed while the step is on; dots: points dotted once the turn is played (liberties, eyes)
//   mate:  the turn is played with checkmate (6.4)
//   expect: for the test: rules: the rules the banner names for the turn; k: points and what is there after it;
//           claim: a statement the test checks over every White move of that turn ('captured X', 'connected X Y',
//           'alive X', 'libs X 2': the group of X has at least 2 liberties)
var SGOT = [
  { id: 'liberties', part: 'rules', title: 'Stones and liberties', rows: ['.....', '.....', '.....', '.....', '.....'], steps: [
    { say: 'You are Black. Click C3 to place a stone there. In this lesson White passes.', play: ['C3'], white: 'pass', ring: ['C3'],
      ok: 'The empty points next to a stone, along the lines, are its liberties. C3 has four, marked with dots.', dots: ['C2', 'B3', 'D3', 'C4'],
      hint: 'Click the point C3: column C, row 3.', expect: { k: { C3: 'B' } } },
    { say: 'Stones next to each other along a line form a group. Play D3.', play: ['D3'], white: 'pass', ring: ['D3'],
      ok: 'C3 and D3 are one group. Its liberties are the empty points next to any of its stones: six.', dots: ['B3', 'C2', 'D2', 'E3', 'D4', 'C4'],
      hint: 'Play D3, to the right of C3.', expect: { k: { D3: 'B' } } },
    { say: 'Points that touch only at a corner are not next to each other. Play E4.', play: ['E4'], white: 'pass', ring: ['E4'],
      ok: 'E4 touches D3 only at a corner. So it is a group of its own. It stands on the edge, so it has three liberties.', dots: ['E5', 'D4', 'E3'],
      hint: 'Play E4, up and to the right of D3.', expect: { k: { E4: 'B' } } }
  ] },
  { id: 'capture', part: 'rules', title: 'Capturing', rows: ['.....', '..B..', '.BW..', '..B..', '.....'], steps: [
    { say: 'The white stone C3 has one liberty left: D3. A group with one liberty is in atari. Take its last liberty. White passes.', play: ['D3'], white: 'pass', ring: ['C3'],
      ok: 'C3 has no liberty now. It is captured and removed (4.1).', hint: 'The last liberty of C3 is D3.', expect: { rules: ['4.1'], k: { C3: '.', D3: 'B' } } },
    { rows: ['.....', '.BB..', 'BWWB.', '.B...', '.....'], say: 'These two white stones form a group. It has one liberty. Find it and capture the group.', play: ['C2'], white: 'pass', ring: ['B3', 'C3'],
      ok: 'A group is captured whole: both stones are removed.', hint: 'Look at the empty points next to B3 and C3: only one is left.', expect: { rules: ['4.1'], k: { B3: '.', C3: '.' } } }
  ] },
  { id: 'at-once', part: 'rules', title: 'Both move at once', rows: ['.....', '.....', '.....', '.....', '.....'], steps: [
    { say: 'From now on White moves too. Each turn, both players choose a point without seeing the other’s choice. Then both moves take effect at once (1.2). Play C3.', play: ['C3'], white: 'C4',
      ok: 'White chose C4 at the same moment. Both stones are placed (2.1).', hint: 'Play C3.', expect: { k: { C3: 'B', C4: 'W' } } },
    { say: 'Each stone keeps the number of the turn it was placed on: its stamp (1.3). The capture rules read the stamps. Options can show them. Now play D4, next to White’s stone.', play: ['D4'], white: 'B4',
      ok: 'You see White’s choice only after you made yours. So you cannot answer a move on the same turn: you answer it on the next one.', hint: 'Play D4.', expect: { k: { D4: 'B', B4: 'W' } } },
    { say: 'You may also pass: you place nothing on that turn. Press Pass.', play: ['pass'], white: 'C5',
      ok: 'You passed and White played C5. If both players pass on two turns in a row, the game ends (6.3).', hint: 'Press the Pass button under the board.', expect: { k: { C5: 'W' } } }
  ] },
  { id: 'conflict', part: 'rules', title: 'The same point', rows: ['.....', '.....', '..W..', '.B...', '.....'], steps: [
    { say: 'Sometimes both players choose the same point: a conflict (2.2). One stone is placed there. Play E5. White chooses E5 too.', play: ['E5'], white: 'E5', ring: ['E5'],
      ok: 'E5 is next to no stone, so a red stone is placed: a q-stone (2.2c). Think of it as black and white at once. It belongs to neither player.', hint: 'Play E5, the top right corner.', expect: { rules: ['2.2c'], k: { E5: 'q' } } },
    { say: 'Play B1, next to your stone B2. White chooses B1 too.', play: ['B1'], white: 'B1', ring: ['B1'],
      ok: 'B1 is next to a black stone, and to no white stone and no q-stone. So a black stone is placed (2.2b).', hint: 'Play B1, below B2.', expect: { rules: ['2.2b'], k: { B1: 'B' } } },
    { say: 'Play C2, between your B2 and White’s C3. White chooses C2 too.', play: ['C2'], white: 'C2', ring: ['C2'],
      ok: 'C2 is next to stones of both colors, so a q-stone is placed (2.2c).', hint: 'Play C2.', expect: { rules: ['2.2c'], k: { C2: 'q' } } },
    { say: 'A q-stone is a stone: its point is a liberty for no group (2.3). It is never captured itself. But it can turn black or white, as the next lesson shows.' }
  ] },
  { id: 'red-turns', part: 'rules', title: 'Red stones change color', rows: ['.....', '.B...', 'BWq..', '.....', '.....'], steps: [
    { say: 'The white stone B3 is in atari: its last liberty is B2. The q-stone C3 is next to it. Capture B3.', play: ['B2'], white: 'E5', ring: ['B3', 'C3'],
      ok: 'B3 is captured. A q-stone next to a captured white group, and to no captured black group, turns black (5.2).', hint: 'The last liberty of B3 is B2.', expect: { rules: ['4.1', '5.2'], k: { B3: '.', C3: 'B' } } },
    { rows: ['.....', '.....', 'B....', 'qB...', '.....'], say: 'The q-stone A2 has one liberty, A1. Play A1.', play: ['A1'], white: 'E5', ring: ['A2'],
      ok: 'A2 has no liberty now. Every stone next to it is black and has liberties. So it turns black (5.5). Nothing is captured.', hint: 'Play A1, the corner.', expect: { rules: ['5.5'], k: { A2: 'B', A1: 'B' } } }
  ] },
  { id: 'suicide', part: 'rules', title: 'No suicide', rows: ['.....', '.....', '.....', 'WW...', '.W...'], steps: [
    { say: 'Try to play A1, in the corner.', tryBan: 'A1', ring: ['A1'],
      ok: 'A1 is refused. A black stone there would take the last liberty of no white group, and its own group would have no liberty. That is a suicide, which is not allowed (1.5).', hint: 'Click A1, the corner.' },
    { rows: ['.....', '.....', 'BB...', 'WWB..', '.WB..'], say: 'Now Black surrounds the white group from outside. Its last liberty is A1. Play A1.', play: ['A1'], white: 'A1', ring: ['A2', 'B2', 'B1'],
      ok: 'Your stone has no liberty at A1, but it takes the last liberty of the white group. That is a capture, not a suicide: the white stones are removed (4.3). White tried A1 too. For him it would be a suicide, so his move counts as a pass (1.5).', hint: 'Play A1.', expect: { rules: ['1.5', '4.3'], k: { A2: '.', B2: '.', B1: '.', A1: 'B' } } }
  ] },
  { id: 'two-eyes', part: 'rules', title: 'Two eyes', rows: ['.....', '.....', 'WWWWW', 'BBBBB', '.B.BB'], steps: [
    { say: 'The black group has two eyes: the empty points A1 and C1. Play anywhere else. White tries C1.', play: ['*'], not: ['A1', 'C1'], white: 'C1', ring: ['A1', 'C1'],
      ok: 'A white stone at C1 would take the last liberty of no black group, and it would have no liberty itself: a suicide (1.5). His move counts as a pass. White can never play in either eye, so the group can never be captured. It is alive.', hint: 'Keep both eyes empty: play on the top two rows.', expect: { rules: ['1.5'], k: { C1: '.' } } },
    { rows: ['.....', '.....', 'WWWWW', 'BBBBW', '...BW'], say: 'This group has one hole of three points. One more stone, at the middle point B1, makes two eyes. White plays B1 too.', play: ['B1'], white: 'B1', ring: ['A1', 'B1', 'C1'],
      ok: 'B1 is next to your stones and to no white stone, so your stone is placed (2.2b). The group now has two eyes, A1 and C1: it is alive. In a hole, the point that makes two eyes is the vital point.', hint: 'The middle point of the hole is B1.', expect: { rules: ['2.2b'], claim: 'alive A2' } }
  ] },
  { id: 'the-end', part: 'rules', title: 'The end of the game', rows: ['..BW.', '..BW.', '..BW.', '..BW.', '..BW.'], steps: [
    { say: 'At the end the areas are counted. Your area is your stones plus the empty points that only you surround (6.2). Here Black has 5 stones and 10 empty points: 15. White has 10. The larger area wins. The game ends when both players agree: End game opens the count (6.3). It also ends when both pass on two turns in a row.' },
    { rows: ['.B...', 'BBB..', 'B....', 'BB...', '.BB..'], say: 'There is one more way to end the game: checkmate (6.4). After every turn the game asks: if one player passed from now on, could the other still win? Your group on the left is alive. Play C3: it makes a third eye at B3.', play: ['C3'], white: 'D3', mate: true, ring: ['C3'],
      ok: 'Your area is now 13: ten stones and the eyes A5, B3 and A1. The rest of the board holds 12 points. Even if White got all of it, your area would be larger. White is checkmated: the game ends at once, and you win (6.4).', hint: 'Play C3, between C4 and C2.', expect: { rules: ['6.4'], claim: 'mate' } }
  ] },
  { id: 'atari', part: 'strategy', title: 'Atari', rows: ['.......', '.......', '...B...', '..BW...', '.......', '.......', '.......'], steps: [
    { say: 'The white stone D4 has two liberties, D3 and E4. Put it in atari: play E4.', play: ['E4'], white: 'D3', ring: ['D4'],
      ok: 'White ran at the same moment, to D3. His group has three liberties again. In SGo you run while you still have two liberties.', hint: 'Play E4.', expect: { k: { D3: 'W', E4: 'B' } } },
    { rows: ['.......', '.......', '...B...', '..BWB..', '.......', '.......', '.......'], say: 'Now D4 is in atari: its last liberty is D3. Play D3. White runs to D3 too.', play: ['D3'], white: 'D3', ring: ['D4'],
      ok: 'A black stone at D3 would take the last liberty of D4, so a q-stone is placed (2.2a). D4 is captured all the same (4.1), and the q-stone turns black (5.2). A stone in atari cannot escape by extending: here D3 captures it whatever White plays.', hint: 'Play the last liberty, D3.', expect: { rules: ['2.2a', '4.1', '5.2'], claim: 'captured D4' } },
    { rows: ['.......', '.......', '.......', '...W...', '..WB...', '.......', '.......'], say: 'Your stone D3 has two liberties: D2 and E3. To keep it, run now: play one of them.', play: ['D2', 'E3'], white: { D2: 'E3', E3: 'D2' }, ring: ['D3'],
      ok: 'White took the other liberty at the same moment, too late: your group has three liberties. Had you waited, his atari would have come first, and the stone would be lost.', hint: 'Play D2 or E3, the liberties of D3.', expect: { claim: 'libs D3 2' } },
    { rows: ['.......', '.......', '..WqW..', '.WB....', '.......', '.......', '.......'], say: 'Your stone C4 has two liberties, C3 and D4. But D4 touches the red stone D5. Run to the safe one.', play: ['C3'], white: 'D4', ring: ['C4'],
      ok: 'White chose D4. Had you run there too, a q-stone would be placed: the point touches a q-stone (2.2c). Your stone would be left in atari. A liberty that touches a red stone, or a stone of the other color, is only half yours. Two liberties with one of them only half yours is a semi atari. So keep your stones off the points next to an open red stone. C3 touches no such stone, so it is yours even if he chooses it too (2.2b).', hint: 'Which liberty touches only empty points and your own stone?',
      expect: { claim: 'libs C4 3', also: [['D4', 'D4', 'D4', 'q']] } }
  ] },
  { id: 'diagonal', part: 'strategy', title: 'The diagonal step', rows: ['.......', '.......', '.......', '.......', '..B....', '.......', '.......'], steps: [
    { say: 'Play D4, a diagonal step from C3. Two points join the two stones: C4 and D3.', play: ['D4'], white: 'C4', ring: ['C4', 'D3'],
      ok: 'White took C4, one of the two points, at the same moment.', hint: 'Play D4, up and to the right of C3.', expect: { k: { D4: 'B', C4: 'W' } } },
    { say: 'To keep your stones joined, take the other point, D3. White chooses D3 too.', play: ['D3'], white: 'D3', ring: ['D3'],
      ok: 'D3 is next to your stones and to no white stone, so your stone is placed (2.2b). Your stones are joined. White needs both points to cut a diagonal step, and gets one at a time: you take the other on the next turn. (This holds while the other point is next to no white stone.)', hint: 'Play D3.', expect: { rules: ['2.2b'], claim: 'connected C3 D4' } },
    { rows: ['.......', '.......', '.......', '.......', '..B.B..', '.......', '.......'], say: 'A one-point jump is joined through one point only: D3. Here you play elsewhere, F6. White takes D3.', play: ['F6'], white: 'D3', ring: ['D3'],
      ok: 'One move cut your stones apart. On a turn of his choosing, White can take the one point, and you cannot answer on that turn. The diagonal step is safer. It also keeps your stone off points that touch his stones or a red stone, where a conflict would not go your way.', hint: 'Play F6 for this example.', expect: { k: { D3: 'W' } } }
  ] },
  { id: 'invasion', part: 'strategy', title: 'Invading', rows: ['.......', '.......', '..W.W..', '.......', '..W.W..', '.......', '.......'], steps: [
    { say: 'A stone played inside the other player’s area is an invasion. White’s four stones frame the middle, but nothing closes it yet. Invade at D4, the middle.', play: ['D4'], white: 'D3', ring: ['D4'],
      ok: 'White chose D3, to close his area. He could not answer your stone on this turn, so it is placed. Had he chosen D4 too, a q-stone would be placed (2.2c): D4 touches no stone. At C4, next to his stones only, the same conflict would have placed his stone (2.2b). So a point that touches none of his stones is the safer invasion.', hint: 'Play D4, the middle of the four white stones.',
      expect: { k: { D4: 'B' }, claim: 'notwhite D4', also: [['C4', 'C4', 'C4', 'W']] } },
    { say: 'An invading group needs room for two eyes. Look for the vital point, the point that makes two eyes. If it touches only your stones, it is yours even if he chooses it too (2.2b), as in the lesson on two eyes. Invade early, while the area is still open: then your stones can also run out to join your others.' }
  ] },
  { id: 'defend', part: 'strategy', title: 'Defend before the invasion', rows: ['.BBW.B...', 'W.BW.BWW.', 'WBBWWBBq.', 'W.qW.B...', 'Bq.WBBBB.', 'BBW.WBWB.', '.BBWWW.W.', '...B.W.W.', '....B.W..'], steps: [
    { say: 'A position from a game. Your corner group on the lower left has three liberties: A3, B2 and C2. White has no stone in your corner yet. Play B2 now, before he invades.', play: ['B2'], white: 'J8', ring: ['B2', 'C2'],
      ok: 'White played J8, elsewhere. Now you can make the corner alive whatever White does: the next steps show how. Had you played elsewhere, White could have invaded at C2. Then neither of you could force the corner in the next four turns: it would come down to guessing. In SGo the answer to an invasion comes a turn late. So defend before it comes.',
      hint: 'Play B2, inside your corner.', expect: { forced: 'A4 3', guess: ['J9', 'C2', 'A4', 4], region: ['A1', 'B1', 'C1', 'D1', 'A2', 'B2', 'C2', 'E2', 'A3'] } },
    { say: 'Make the corner alive. Start with B1.', play: ['B1'], white: 'A2', ring: ['B1'],
      ok: 'White went inside, to A2.', hint: 'Play B1, below B2.', expect: { forced: 'A4 2', region: ['A1', 'B1', 'C1', 'D1', 'A2', 'B2', 'C2', 'E2', 'A3'] } },
    { say: 'Play C1.', play: ['C1'], white: 'A1', ring: ['C1'],
      ok: 'White added A1.', hint: 'Play C1, next to B1.', expect: { forced: 'A4 1', region: ['A1', 'B1', 'C1', 'D1', 'A2', 'B2', 'C2', 'E2', 'A3'] } },
    { say: 'Play D1.', play: ['D1'], white: 'E2', ring: ['D1'],
      ok: 'Your group is alive. It has two holes: C2, and A3 with White’s A1 and A2. Every empty point of each hole is next to your group. A white stone at A3 would be a suicide, so White’s two stones can never get out.',
      hint: 'Play D1, next to C1.', expect: { claim: 'alive A4' } }
  ] }
];
if (typeof module !== 'undefined' && module.exports) module.exports = SGOT;
