// Training, Puzzles: the life and death puzzles (src/puzzles.js), played through the page.
const { ok, has, until, sleep, open, msg, rows, board, click } = require('./lib.cjs');
const COLS = 'ABCDEFGHJKLMNOPQRST', pt = (n, c) => (+c.slice(1) - 1) * n + COLS.indexOf(c[0]);
async function puzzle(p, i) { // the list of puzzles, then puzzle i (from 0)
  if (!(await p.locator('#train-sub').isVisible())) await p.locator('#train-open').click();
  await p.locator('#train-puzzles').click(); await p.locator('#puz-list button[data-puz="' + i + '"]').click();
  await until(async () => new RegExp('^Puzzle ' + (i + 1) + ' of').test(await p.locator('#puz-head').textContent()), 'puzzle ' + (i + 1));
}
const box = (p) => p.locator('#puz-body').innerText();
module.exports = {
  'a capture puzzle: the set position, the move, solved; a failed try and Retry; the solved marks are kept': async (t) => {
    const p = await open(t); await puzzle(p, 1);
    const b = await board(p); ok(b.n === 5 && b.occ[16] === '2' && b.occ[10] === '1' && !(20 in b.occ), 'the stones of the puzzle on a 5×5 board');
    has(await msg(p), /Puzzle 2 · 1 move left/, 'the message'); has(await box(p), /Capture the marked group in one move/, 'the task');
    ok(!(await p.locator('#pass').isVisible()) && !(await p.locator('#endbtn').isVisible()) && !(await p.locator('#resign').isVisible()) && !(await p.locator('#ai').isVisible()), 'no pass, no count, no resignation, no opponent');
    ok((await p.locator('#marks .puzmark').count()) === 3, 'the three stones of the group are marked');
    has(await p.locator('#pl-w').innerText(), /White\s*passes/, 'White passes');
    await click(p, 20); await until(async () => /Solved/.test(await box(p)), 'solved');
    has(await msg(p), /Puzzle 2 · solved/, 'the message'); ok(!(16 in (await board(p)).occ), 'the group is gone');
    has(await p.locator('#turns .row').first().innerText(), /A5[\s\S]*pass/, 'the turn in the list: White passed');
    await p.locator('#puz-next').click(); await until(async () => /^Puzzle 3 of/.test(await p.locator('#puz-head').textContent()), 'the next puzzle');
    for (const i of [0, 1, 2]) await click(p, i);
    await until(async () => /Not solved/.test(await box(p)), 'three moves elsewhere do not solve it'); has(await msg(p), /not solved/, 'the message');
    await click(p, 22); ok((await rows(p)) === 3, 'no move after the puzzle has ended');
    await p.locator('#puz-retry').click(); await until(async () => /3 moves left/.test(await msg(p)), 'the puzzle again'); ok((await rows(p)) === 0, 'from its start');
    for (const i of [20, 21, 22]) await click(p, i);
    await until(async () => /Solved/.test(await box(p)), 'solved in three moves');
    await p.locator('#puz-all').click(); ok((await p.locator('#puz-list .tick').count()) === 2, 'two puzzles are marked solved');
    has(await p.locator('#puz-note').innerText(), /^2 of \d+ solved/, 'the count'); await p.locator('#puzdlg-close').click();
    has(await p.locator('#glist').innerText(), /No saved games yet/, 'a puzzle is not among the saved games');
    await p.reload(); has(await msg(p), /Turn 1/, 'a reload leaves the puzzle: an ordinary game is put up');
    ok(!(await p.locator('#puzbox').isVisible()), 'without the puzzle\'s box');
    await p.locator('#train-open').click(); await p.locator('#train-puzzles').click(); ok((await p.locator('#puz-list .tick').count()) === 2, 'the solved marks are kept');
  },
  'an intermediate puzzle: White defends at the same moment; a wrong first move fails at once; the key move and the main line solve it': async (t) => {
    const p = await open(t), i = 13; await puzzle(p, i);
    has(await p.locator('#puz-head').textContent(), /^Puzzle 14 of \d+ · A shared point/, 'the first intermediate puzzle');
    has(await p.locator('#pl-w').innerText(), /White\s*defends/, 'White defends'); has(await msg(p), /Puzzle 14 · 3 turns left/, 'turns, not moves');
    has(await box(p), /White defends[\s\S]*Capture the marked group in three turns/, 'the task');
    await click(p, pt(7, 'C7')); await until(async () => /Not solved/.test(await box(p)), 'a wrong first move fails at once');
    has(await box(p), /White’s defense holds now/, 'why'); ok((await rows(p)) === 1, 'after one turn');
    await p.locator('#puz-retry').click(); await until(async () => /3 turns left/.test(await msg(p)), 'again');
    await click(p, pt(7, 'A6')); await until(async () => (await rows(p)) === 1, 'turn 1');
    has(await p.locator('#turns .row').first().innerText(), /A6[\s\S]*A6/, 'White played A6 too: a conflict');
    ok((await board(p)).occ[pt(7, 'A6')] === '3', 'a q-stone at A6');
    await click(p, pt(7, 'C7')); await until(async () => (await rows(p)) === 2, 'turn 2');
    await click(p, pt(7, 'A7')); await until(async () => /Solved/.test(await box(p)), 'solved in three turns');
    ok(!(pt(7, 'D5') in (await board(p)).occ), 'the group is gone'); has(await box(p), /Main line: A6\/A6, C7\/B7, A7\/A7/, 'the explanation');
    await p.locator('#puz-all').click();
    has(await p.locator('#puz-list').innerText(), /BEGINNER · WHITE PASSES[\s\S]*INTERMEDIATE · WHITE ANSWERS/i, 'the two levels in the list');
  },
  'an intermediate life puzzle: White attacks; a wrong first move fails at once and says so': async (t) => {
    const p = await open(t), i = 17; await puzzle(p, i);
    has(await p.locator('#puz-head').textContent(), /^Puzzle 18 of \d+ · Dividing the corner/, 'puzzle 18');
    has(await p.locator('#pl-w').innerText(), /White\s*attacks/, 'White attacks'); has(await box(p), /^White attacks[\s\S]*Make the marked group alive in two turns/, 'the task');
    has(await p.locator('#last').innerText(), /^White attacks: he answers at the same moment/, 'the line under the board');
    await click(p, pt(7, 'C5')); await until(async () => /Not solved/.test(await box(p)), 'a wrong first move fails at once');
    has(await box(p), /White’s attack holds now: the group can no longer be made alive in time/, 'why');
  },
  'a puzzle opens a sandbox, and Back returns to it; a life puzzle not solved shows how White kills': async (t) => {
    const p = await open(t); await puzzle(p, 17);
    ok(await p.locator('#rp-sandbox').isVisible(), 'Sandbox at the start of a puzzle');
    await p.locator('#rp-sandbox').click(); await until(async () => p.locator('#sandbar').isVisible(), 'the sandbox');
    has(await p.locator('#sb-label').innerText(), /^Sandbox · from puzzle 18/, 'its label'); has(await p.locator('#sb-back').innerText(), /Exit sandbox/, 'Exit sandbox');
    ok(!(await p.locator('#puzbox').isVisible()), 'the puzzle box steps aside');
    await click(p, pt(7, 'B6')); await click(p, pt(7, 'A6')); await until(async () => (await rows(p)) === 1, 'a turn of the sandbox');
    await p.locator('#sb-back').click(); await until(async () => p.locator('#puzbox').isVisible(), 'back to the puzzle');
    ok((await rows(p)) === 0 && !(pt(7, 'B6') in (await board(p)).occ), 'the puzzle as it was'); has(await msg(p), /Puzzle 18 · 2 turns left/, 'its message');
    await click(p, pt(7, 'C5')); await until(async () => /Not solved/.test(await box(p)), 'a wrong first move');
    ok(await p.locator('#puz-kill').isVisible(), 'Show how White kills');
    await p.locator('#puz-kill').click(); await until(async () => /how White kills, you passing/.test(await p.locator('#sb-label').innerText()), 'the sandbox, with White\'s line');
    await until(async () => !(pt(7, 'D7') in (await board(p)).occ), 'turn by turn, the group is captured', 40000);
    ok((await rows(p)) > 2, 'White\'s moves are turns of the sandbox: ' + (await rows(p)));
    await p.locator('#sb-back').click(); await until(async () => p.locator('#puzbox').isVisible(), 'back to the puzzle');
    ok((await rows(p)) === 1 && pt(7, 'D7') in (await board(p)).occ, 'the puzzle as it stood'); has(await box(p), /Not solved/, 'still not solved');
  },
  'a judge puzzle: a click marks a group; a wrong answer says how many; the right one solves it': async (t) => {
    const p = await open(t); await puzzle(p, 0);
    ok(await p.locator('#puz-check').isVisible(), 'the Check button'); ok(!(await p.locator('#play').isVisible()), 'no moves in a judge puzzle');
    await click(p, 5); ok((await p.locator('#marks .safemark').count()) === 9, 'the white group is marked');
    await click(p, 12); ok((await rows(p)) === 0 && !(12 in (await board(p)).occ), 'a click on an empty point does nothing');
    await p.locator('#puz-check').click(); has(await box(p), /Not yet\. 2 groups are judged wrongly/, 'both groups are wrong');
    await click(p, 6); ok((await p.locator('#marks .safemark').count()) === 0, 'a second click takes the mark off');
    await click(p, 16); await p.locator('#puz-check').click(); await until(async () => /Solved/.test(await box(p)), 'the black group is the safe one');
    await click(p, 5); ok((await p.locator('#marks .safemark').count()) === 7, 'no marking once it is solved');
  },
  'every puzzle is solved by its own solution, through the page': async (t) => {
    const p = await open(t), list = await p.evaluate(() => SGOP.map((P) => ({ kind: P.kind, n: P.rows.length, sol: P.sol || [], safe: P.safe || [], title: P.title })));
    ok(list.length >= 13, 'the puzzles are in the page');
    for (let i = 0; i < list.length; i++) {
      const P = list[i]; await puzzle(p, i);
      ok((await board(p)).n === P.n, 'puzzle ' + (i + 1) + ': a board of side ' + P.n);
      if (P.kind === 'judge') { for (const c of P.safe) await click(p, pt(P.n, c)); await p.locator('#puz-check').click(); }
      else for (const c of P.sol) { const r = await rows(p); await click(p, pt(P.n, c)); await until(async () => (await rows(p)) === r + 1, 'puzzle ' + (i + 1) + ': the move ' + c); }
      await until(async () => /Solved/.test(await box(p)), 'puzzle ' + (i + 1) + ' (' + P.title + ') solved');
    }
    await p.locator('#puz-all').click(); has(await p.locator('#puz-note').innerText(), new RegExp('^' + list.length + ' of ' + list.length + ' solved'), 'all solved');
    await p.locator('#puzdlg-close').click();
    // the q-stone of the two halves turned black when the first half was captured
    const k = list.findIndex((P) => P.title === 'Two halves'); await puzzle(p, k); await click(p, 20); await until(async () => (await rows(p)) === 1, 'the first half');
    ok((await board(p)).occ[10] === '1', 'the q-stone next to the captured half is black now');
    // the replay of a puzzle starts from its set position, not from the empty board
    await p.locator('#rp-first').click(); const b0 = await board(p); ok(b0.occ[10] === '3' && b0.occ[16] === '2', 'the start of the replay is the puzzle\'s position');
    ok(!(await p.locator('#rp-play').isVisible()), 'no Play from here in a puzzle');
  }
};
