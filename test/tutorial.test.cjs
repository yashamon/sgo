// Training, Tutorial: the lessons (src/lessons.js, src/page/08t-tutorial.js), played through the page.
const fs = require('fs'), path = require('path');
const { ok, has, until, sleep, open, msg, rows, board, click } = require('./lib.cjs');
const SGOT = new Function(fs.readFileSync(path.join(__dirname, '..', 'src', 'lessons.js'), 'utf8') + '\nreturn SGOT;')();
const COLS = 'ABCDEFGHJKLMNOPQRST', pt = (n, c) => (+c.slice(1) - 1) * n + COLS.indexOf(c[0]);
async function lesson(p, i) { // the list of lessons, then lesson i (from 0)
  if (!(await p.locator('#train-sub').isVisible())) await p.locator('#train-open').click();
  await p.locator('#train-tutorial').click(); await p.locator('#tut-list button[data-tut="' + i + '"]').click();
  await until(async () => new RegExp('^Lesson ' + (i + 1) + ' of').test(await p.locator('#tut-head').textContent()), 'lesson ' + (i + 1));
}
const box = (p) => p.locator('#tut-body').innerText();
const plain = (t) => t.replace(/[’]/g, '\'');
module.exports = {
  'the first lesson: the task, a wrong move not played and its hint, the move, the text after it, Next; the lessons done are kept': async (t) => {
    const p = await open(t); await lesson(p, 0);
    ok((await board(p)).n === 5, 'a 5×5 board'); has(await box(p), /You are Black\. Click C3/, 'the task');
    has(await p.locator('#tut-head').textContent(), /^Lesson 1 of \d+ · Stones and liberties · step 1 of 3$/, 'the head');
    ok(!(await p.locator('#puzbox').isVisible()) && !(await p.locator('#pass').isVisible()) && !(await p.locator('#endbtn').isVisible()) && !(await p.locator('#resign').isVisible()), 'no puzzle box, no pass, no count, no resignation');
    has(await p.locator('#pl-w').innerText(), /White\s*lesson/, 'White plays the lesson');
    ok((await p.locator('#marks .puzmark').count()) === 1, 'C3 ringed'); ok(!(await p.locator('#tut-step').isVisible()), 'no Next before the move');
    await click(p, pt(5, 'A1')); await until(async () => /Not this one/.test(await box(p)), 'a wrong move: the hint');
    has(await box(p), /column C, row 3/, 'the hint'); ok((await rows(p)) === 0 && !(0 in (await board(p)).occ), 'it is not played');
    await click(p, pt(5, 'C3')); await until(async () => /are its liberties/.test(await box(p)), 'the text after the move');
    ok((await rows(p)) === 1 && (await board(p)).occ[pt(5, 'C3')] === '1', 'the stone'); ok((await p.locator('#marks .tutdot').count()) === 4, 'four liberties dotted');
    has(await msg(p), /Lesson 1 · press Next/, 'the message'); ok(await p.locator('#tut-step').isVisible(), 'Next');
    await p.locator('#tut-step').click(); await until(async () => /step 2 of 3/.test(await p.locator('#tut-head').textContent()), 'step 2');
    ok((await board(p)).occ[pt(5, 'C3')] === '1', 'the board goes on');
    await click(p, pt(5, 'D3')); await until(async () => /six/.test(await box(p)), 'step 2 played'); await p.locator('#tut-step').click();
    await click(p, pt(5, 'E4')); await until(async () => /Lesson done/.test(await box(p)), 'the lesson done');
    has(await box(p), /Next: Capturing/, 'the next lesson named'); has(await p.locator('#tut-step').innerText(), /Next lesson/, 'Next lesson');
    await p.locator('#tut-all').click(); ok((await p.locator('#tut-list .tick').count()) === 1, 'one lesson done');
    has(await p.locator('#tut-list').innerText(), /HOW TO PLAY[\s\S]*STRATEGY/i, 'the two parts'); has(await p.locator('#tut-note').innerText(), /^1 of \d+ done/, 'the count');
    await p.locator('#tutdlg-close').click();
    await p.locator('#tut-step').click(); await until(async () => /^Lesson 2 of/.test(await p.locator('#tut-head').textContent()), 'Next lesson: lesson 2');
    has(await p.locator('#glist').innerText(), /No saved games yet/, 'a lesson is not among the saved games');
    await p.reload(); ok(!(await p.locator('#tutbox').isVisible()), 'a reload leaves the lesson');
    await p.locator('#train-open').click(); await p.locator('#train-tutorial').click(); ok((await p.locator('#tut-list .tick').count()) === 1, 'the done marks are kept');
    ok(!p.errs.length, 'no page errors: ' + p.errs.join(' | '));
  },
  'every lesson through the page: each step\'s move, White\'s answer, the rules the banner names, Next to the end': async (t) => {
    const p = await open(t);
    for (let li = 0; li < SGOT.length; li++) {
      const L = SGOT[li]; await lesson(p, li);
      for (let si = 0; si < L.steps.length; si++) {
        const st = L.steps[si], n = (await board(p)).n, tag = L.id + ' step ' + (si + 1);
        await until(async () => new RegExp('step ' + (si + 1) + ' of|^Lesson ' + (li + 1) + ' of \\d+ · [^·]+$').test(await p.locator('#tut-head').textContent()), tag);
        has(plain(await box(p)), new RegExp('^' + plain(st.say).slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), tag + ': the task');
        if (st.tryBan) { await click(p, pt(n, st.tryBan)); }
        else if (st.play) {
          const r0 = await rows(p);
          if (st.play[0] === 'pass') await p.locator('#pass').click();
          else if (st.play[0] === '*') { const b = await board(p); let i = 0; while (i in b.occ || (st.not || []).includes(COLS[i % n] + (Math.floor(i / n) + 1))) i++; await click(p, i); }
          else await click(p, pt(n, st.play[0]));
          await until(async () => (await rows(p)) === r0 + 1, tag + ': the turn played');
          if (st.expect && st.expect.rules) {
            await until(async () => /what the rules did/.test(await p.locator('#fired-sum').innerText()), tag + ': the banner');
            const got = (await p.locator('#fired-sum').innerText()).replace(/^.*what the rules did: /, '').split(' · ').sort();
            ok(JSON.stringify(got) === JSON.stringify(st.expect.rules.slice().sort()), tag + ': the banner names ' + st.expect.rules.join(' ') + ', not ' + got.join(' '));
          }
        }
        if (st.play || st.tryBan) await until(async () => plain(await box(p)).includes(plain(st.ok).slice(0, 40)), tag + ': the text after it');
        if (st.mate) has(await msg(p), /you win by checkmate/, tag + ': checkmate');
        if (si === L.steps.length - 1) has(await box(p), /Lesson done/, L.id + ': done');
        if (si < L.steps.length - 1) await p.locator('#tut-step').click();
      }
    }
    await p.locator('#tut-all').click(); ok((await p.locator('#tut-list .tick').count()) === SGOT.length, 'every lesson done');
    ok(!p.errs.length, 'no page errors: ' + p.errs.join(' | '));
  },
  'a lesson asks for a suicide: the click is refused and explained; Start over': async (t) => {
    const p = await open(t), li = SGOT.findIndex((L) => L.id === 'suicide'); await lesson(p, li);
    await click(p, pt(5, 'A1')); await until(async () => /A1 is refused/.test(await box(p)), 'the suicide refused, explained');
    ok(!(0 in (await board(p)).occ) && (await rows(p)) === 0, 'nothing played');
    await p.locator('#tut-step').click(); await until(async () => /step 2 of 2/.test(await p.locator('#tut-head').textContent()), 'step 2, its own position');
    ok((await board(p)).occ[pt(5, 'A3')] === '1', 'the position of step 2');
    await p.locator('#tut-retry').click(); await until(async () => /step 1 of 2/.test(await p.locator('#tut-head').textContent()), 'Start over');
    ok(!((pt(5, 'A3')) in (await board(p)).occ), 'the first position again');
  }
};
