// The life and death puzzles of Training (src/page/08p-puzzles.js plays them; test/life.node.cjs checks every one).
// Two levels. Beginner (no `forced`): the user is Black and moves alone: White only passes. Intermediate (`forced`):
// White answers every move at the same moment with his best move (src/puzsolve.js, a search over the points of
// `region`), under the site's rules (no suicide, rule 1.4, for either side): he defends his group in a capture puzzle and attacks Black's in a life puzzle.
// Life is as src/life.js defines it under the ban, by Benson's condition: two holes, every empty point of each next to the group.
//   rows: the position, from the top row down ('.' empty, B, W, q a red stone)
//   kind 'judge':   mark every safe group; safe: one point of each safe group (the answer)
//   kind 'capture': capture the groups of the points in mark within `moves` moves (turns)
//   kind 'live':    make the groups of the points in mark alive within `moves` moves (turns); no mark: any black group
//   sol: a solution of `moves` moves, the least number there is; line (forced): the main line, Black/White per turn
var SGOP = [
  { id: 'two-eyes', kind: 'judge', title: 'Two eyes', rows: ['.B.B.', 'BBBBB', '.....', 'WWWWW', '.WWWW'], safe: ['B4'],
    text: 'Which groups are safe? A group is safe when the other side, moving alone, can never capture it. Click each safe group, then Check.',
    after: 'The black group has two eyes. A white stone placed in either is captured at once. The white group has one eye: Black fills the outside, then the eye.' },
  { id: 'one-eye', kind: 'capture', title: 'One eye', rows: ['.WB..', 'WWB..', 'BBB..', '.....', '.....'], mark: ['B4'], moves: 1, sol: ['A5'],
    text: 'White only passes. Capture the marked group in one move.',
    after: 'A stone placed on the last liberty captures, though it has no liberty itself (rule 4.3).' },
  { id: 'three-in-a-row', kind: 'capture', title: 'One hole', rows: ['...WB', 'WWWWB', 'BBBBB', '.....', '.....'], mark: ['A4'], moves: 3, sol: ['A5', 'B5', 'C5'],
    text: 'White only passes. Capture the marked group in three moves.',
    after: 'One hole is not enough, however large. Three stones fill it, and the last one captures.' },
  { id: 'vital-point', kind: 'live', title: 'The vital point', rows: ['...BW', 'BBBBW', 'WWWWW', '.....', '.....'], mark: ['A4'], moves: 1, sol: ['B5'],
    text: 'White only passes. Make the marked group alive in one move. Alive: the group has two holes, and every empty point of each hole is next to it.',
    after: 'The middle point cuts the hole into two eyes. A white stone placed in either is captured at once.' },
  { id: 'bulky-five', kind: 'live', title: 'Five points', rows: ['BBBBBW.', 'B..BBW.', 'B...BW.', 'BBBBBW.', 'WWWWWW.', '.......', '.......'], mark: ['A7'], moves: 1, sol: ['C5'],
    text: 'Make the marked group alive in one move.',
    after: 'C5 is next to three points of the hole. It leaves a hole of three points and a hole of one, and every point of both is next to the group.' },
  { id: 'square-four', kind: 'live', title: 'A square', rows: ['..BW.', '..BW.', 'BBBW.', 'WWWW.', '.....'], mark: ['C5'], moves: 2, sol: ['A5', 'B4'],
    text: 'Make the marked group alive in two moves.',
    after: 'Two stones on a diagonal leave two eyes. One move is not enough: a square hole has no vital point.' },
  { id: 'wide-hole', kind: 'judge', title: 'A hole too wide', rows: ['..BWB..', '.BBWBBB', 'BBWWB..', '.BWWBBB', 'BBWWWWW', 'WWWWWWW', '.W.WWWW'], safe: ['E7', 'D7'],
    text: 'Which groups are safe? Click each safe group, then Check.',
    after: 'The black group on the right has two holes of two points, and every point of them is next to it. The black group on the left has a hole of three points in the corner, but the corner A7 is not next to the group: that hole does not count, and one eye is left. White has two eyes.' },
  { id: 'bent-corner', kind: 'capture', title: 'The corner point', rows: ['..WB.', '.WWB.', 'WWBB.', '.WB..', 'WWB..'], mark: ['B4'], moves: 3, sol: ['B5', 'A4', 'A2'],
    text: 'White only passes. Capture the marked group in three moves.',
    after: 'The corner is not next to the white group. Black fills the other two points of the hole and leaves the corner empty: his stones keep it as their liberty. Then the eye.' },
  { id: 'cross', kind: 'capture', title: 'A cross', rows: ['WWWWWWW', 'WW.WWWW', 'W...W.W', 'WW.WWWW', 'WWWWWWW', 'BBBBBBB', '.......'], mark: ['A7'], moves: 5, sol: ['C6', 'B5', 'D5', 'C4', 'F5'],
    text: 'Capture the marked group in five moves.',
    after: 'The center of the cross is not next to the white group. The four arms keep it as their liberty. A stone in the center would be lost with them.' },
  { id: 'red-wall', kind: 'judge', title: 'A red stone in the wall', rows: ['.BW..', 'qBW..', '.BW..', 'BBW..', 'WWW..'], safe: ['B5'],
    text: 'Which groups are safe? A red stone is a stone: its point is a liberty for no group, and it is never captured.',
    after: 'The red stone closes both eyes of the black group. So the group has two holes. The white wall has none.' },
  { id: 'red-link', kind: 'judge', title: 'A red link', rows: ['.BW..', 'BBW..', 'qW...', 'BBW..', '.BW..'], safe: [],
    text: 'Which groups are safe? Click each safe group, then Check.',
    after: 'None. The red stone joins nothing: each black half is a group of its own, with one eye. The next puzzle captures such halves.' },
  { id: 'two-halves', kind: 'capture', title: 'Two halves', rows: ['.WB..', 'WWB..', 'qB...', 'WWB..', '.WB..'], mark: ['B4', 'B2'], moves: 2, sol: ['A5', 'A1'],
    text: 'White only passes. Capture both marked groups in two moves.',
    after: 'When the first half is removed, the red stone next to it turns black (rule 4.4).' },
  { id: 'corner-life', kind: 'live', title: 'Life in the corner', rows: ['.....', '.....', '.....', '.....', '.....'], mark: [], moves: 6, sol: ['B1', 'B2', 'A2', 'B3', 'B4', 'A4'],
    text: 'The board is empty and White only passes. Build an alive group with six stones.',
    after: 'Six stones and two eyes: eight points. No alive group is smaller, and only a corner allows it.' },
  { id: 'shared-point', kind: 'capture', forced: true, title: 'A shared point', rows: ['...WBBB', '.BBWBBB', 'WWWWBBB', 'WWWWBBB', 'BBBBBBB', '.BB.B.B', 'BBBBBBB'], mark: ['D5'], region: ['A6', 'A7', 'B7', 'C7'], moves: 2, sol: ['A6', 'C7'], line: [['A6', 'A7'], ['C7', 'C7']], text: 'White defends: he answers each move at the same moment, with his best move. Capture the marked group in two turns.', after: 'A6 first. Main line: A6/A7, C7/C7. At C7 a black stone would take the last liberty of the white group, so a red stone is placed there (2.2a). The group is trapped, and the red stone, read as a black stone, joins A6 B6 C6, which still have B7: nothing blocks the capture (4.1). If White plays A6 too, the point is next to both colors, and a red stone is placed there (2.2c). Then C7 captures the group on the next turn, whatever White plays.' },
  { id: 'last-eye', kind: 'capture', forced: true, title: 'The last eye', rows: ['...WBBB', '.BWWBBB', 'qWWWBBB', 'WWWWBBB', 'BBBBBBB', '.BB.B.B', 'BBBBBBB'], mark: ['D5'], region: ['A6', 'A7', 'B7', 'C7'], moves: 3, sol: ['C7', 'A7', 'C7'], line: [['C7', 'A6'], ['A7', 'B7'], ['C7', 'pass']], text: 'White defends: he answers each move at the same moment, with his best move. Capture the marked group in three turns.', after: 'C7 is the eye White needs. Main line: C7/A6, A7/B7, C7/pass. White’s B7 captures Black’s C7 (4.3), but C7 is then White’s last eye: a white stone there would be a suicide, which is not allowed (1.4). So White cannot fill it, and Black’s C7 captures the group.' },
  { id: 'red-point', kind: 'capture', forced: true, title: 'A red point', rows: ['..qWBBB', '.BWWBBB', '.WWWBBB', 'WWWWBBB', 'BBBBBBB', '.BB.B.B', 'BBBBBBB'], mark: ['D5'], region: ['A5', 'A6', 'A7', 'B7'], moves: 3, sol: ['A5', 'A7', 'A5'], line: [['A5', 'B7'], ['A7', 'A6'], ['A5', 'pass']], text: 'White defends: he answers each move at the same moment, with his best move. Capture the marked group in three turns.', after: 'A5 first. Main line: A5/B7, A7/A6, A5/pass. White’s A6 captures Black’s A5 (4.3), but A5 is then White’s last eye: a white stone there would be a suicide, which is not allowed (1.4). So Black plays A5 again, and the group is captured.' },
  { id: 'split-space', kind: 'capture', forced: true, title: 'Splitting the space', rows: ['...WBBB', '..BWBBB', '.BWWBBB', '.WWWBBB', 'BBBBBBB', '.BB.B.B', 'BBBBBBB'], mark: ['D5'], region: ['A4', 'A5', 'A6', 'A7', 'B6', 'B7', 'C7'], moves: 3, sol: ['B6', 'A5', 'C7'], line: [['B6', 'A4'], ['A5', 'A6'], ['C7', 'A7']], text: 'White defends: he answers each move at the same moment, with his best move. Capture the marked group in three turns.', after: 'B6 splits White’s space. Main line: B6/A4, A5/A6, C7/A7. The last move takes the last liberty of the group, and it is captured (4.1).' },
  { id: 'divide', kind: 'live', forced: true, title: 'Dividing the corner', rows: ['...BWWW', '...BWWW', '.B.BWWW', 'BBBBWWW', 'WWWWWWW', '.WW.W.W', 'WWWWWWW'], mark: ['D7'], region: ['A7', 'B7', 'C7', 'A6', 'B6', 'C6', 'A5', 'C5'], moves: 2, sol: ['B6', 'B7'], line: [['B6', 'A7'], ['B7', 'C7']], text: 'White attacks: he answers each move at the same moment, with his best move. Make the marked group alive in two turns.', after: 'B6 divides the corner. Main line: B6/A7, B7/C7. The group now has two holes, every empty point of each next to it, so it is alive. The white stones inside the holes change nothing: White cannot fill either hole, as his last stone there would be a suicide (1.4).' },
  { id: 'red-ally', kind: 'live', forced: true, title: 'A red ally', rows: ['q.BBWWW', '...BWWW', '.BBBWWW', 'BBBBWWW', 'WWWWWWW', '.WW.W.W', 'WWWWWWW'], mark: ['D7'], region: ['B7', 'A6', 'B6', 'C6', 'A5'], moves: 2, sol: ['B6', 'B7'], line: [['B6', 'A6'], ['B7', 'pass']], text: 'White attacks: he answers each move at the same moment, with his best move. Make the marked group alive in two turns.', after: 'B6 first. Main line: B6/A6, B7/pass. Next to the red stone A7, a white stone at B7 would be a suicide, which is not allowed (1.4). So White cannot stop B7, and the group is alive.' },
  { id: 'two-conflicts', kind: 'live', forced: true, title: 'Two red stones', rows: ['..qBWWW', '..BBWWW', '.B.BWWW', 'WBBBWWW', 'WWWWWWW', '.WW.W.W', 'WWWWWWW'], mark: ['D7'], region: ['A7', 'B7', 'A6', 'B6', 'A5', 'C5'], moves: 3, sol: ['A6', 'B6', 'A7'], line: [['A6', 'B7'], ['B6', 'B6'], ['A7', 'A5']], text: 'White attacks: he answers each move at the same moment, with his best move. Make the marked group alive in three turns.', after: 'A6 first. Main line: A6/B7, B6/B6, A7/A5. When both play B6, the point is next to both colors, and a red stone is placed (2.2c). Black’s A7 then captures White’s B7 (4.3), and the red stones B6 and C7 next to it turn black (4.4).' },
  { id: 'three-steps', kind: 'live', forced: true, title: 'Three steps', rows: ['..BBWWW', '..BBWWW', '.BB.WWW', '.BBBWWW', 'WWWWWWW', '.WW.W.W', 'WWWWWWW'], mark: ['D7'], region: ['A7', 'B7', 'A6', 'B6', 'A5', 'D5', 'A4'], moves: 3, sol: ['A6', 'A4', 'A7'], line: [['A6', 'B7'], ['A4', 'B6'], ['A7', 'D5']], text: 'White attacks: he answers each move at the same moment, with his best move. Make the marked group alive in three turns.', after: 'A6, then A4 and A7. Main line: A6/B7, A4/B6, A7/D5. Black’s A7 captures the two white stones inside (4.1), and two holes remain.' }
];
if (typeof module !== 'undefined' && module.exports) module.exports = SGOP;
