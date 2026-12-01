// The sandbox: undo and redo; a game against a bot taken into the sandbox, and resumed from it.
const { ok, has, until, sleep, open, msg, rows, board, click, play, newBot, sandbox } = require('./lib.cjs');
const COLS = 'ABCDEFGHJKLMNOPQRST', pt = (n, c) => (+c.slice(1) - 1) * n + COLS.indexOf(c[0]);
async function turn(p, b, w) { const r = await rows(p); await click(p, pt(5, b)); await click(p, pt(5, w)); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' ' + w); }
const occ = async (p) => JSON.stringify((await board(p)).occ);
const dis = (p, id) => p.locator('#' + id).isDisabled();
module.exports = {
  'the sandbox: undo drops the held move, then takes back turns; redo plays them again; a different turn drops them; Ctrl+Z; a count is undone': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    ok(await p.locator('#sandbar').isVisible(), 'the sandbox bar'); has(await p.locator('#sb-label').innerText(), /^Sandbox$/, 'its label');
    ok((await dis(p, 'sb-undo')) && (await dis(p, 'sb-redo')), 'nothing to undo or redo at the start');
    has(await p.locator('#sb-resume').innerText(), /^Play against \S+/, 'a plain sandbox may be played against the opponent of New game');
    await turn(p, 'C3', 'C2'); const b1 = await occ(p); await turn(p, 'D3', 'D2'); const b2 = await occ(p); await turn(p, 'B3', 'B2');
    await click(p, pt(5, 'A1')); has(await msg(p), /Black plays A1/, 'Black\'s move held');
    await p.locator('#sb-undo').click(); has(await msg(p), /Turn 4 · choose Black’s move/, 'undo drops the held move first'); ok((await rows(p)) === 3, 'the turns stay');
    await p.locator('#sb-undo').click(); ok((await rows(p)) === 2 && (await occ(p)) === b2, 'undo takes back the last turn');
    await p.keyboard.press('Control+z'); ok((await rows(p)) === 1 && (await occ(p)) === b1, 'Ctrl+Z too');
    ok(!(await dis(p, 'sb-redo')), 'redo is offered');
    await p.locator('#sb-redo').click(); await until(async () => (await rows(p)) === 2, 'redo'); ok((await occ(p)) === b2, 'the same board as before');
    has(await p.locator('#turns .row').first().innerText(), /D3[\s\S]*D2/, 'the turn played again');
    await turn(p, 'B3', 'B2'); ok(await dis(p, 'sb-redo'), 'playing the turn taken back follows it: nothing left to redo');
    await p.locator('#sb-undo').click(); await p.locator('#sb-undo').click(); ok((await rows(p)) === 1, 'two turns back');
    await turn(p, 'E5', 'A5'); ok(await dis(p, 'sb-redo'), 'a different turn drops the turns taken back');
    // a count, undone
    await p.locator('#pass').click(); await p.locator('#pass').click(); await until(async () => /Counting/.test(await msg(p)), 'both pass: the count');
    await p.locator('#sb-undo').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'undo drops the count and the passes');
    ok((await rows(p)) === 2 && !(await p.locator('#scorebox').isVisible()), 'back before the passes');
    // Play from here in the sandbox: back to that turn, the rest kept for redo
    await turn(p, 'A1', 'E1'); await p.locator('#turns .row').nth(2).click(); has(await msg(p), /after turn 1 of 3/, 'the replay at turn 1');
    has(await p.locator('#rp-play').getAttribute('title'), /Go back to this turn/, 'Play from here says what it does in the sandbox');
    await p.locator('#rp-play').click(); ok((await rows(p)) === 1 && (await occ(p)) === b1, 'the sandbox goes back to turn 1');
    await p.locator('#sb-redo').click(); await until(async () => (await rows(p)) === 2, 'redo'); await p.locator('#sb-redo').click(); await until(async () => (await rows(p)) === 3, 'redo again');
    has(await p.locator('#turns .row').first().innerText(), /A1[\s\S]*E1/, 'the turns come back in order');
  },
  'a game against a bot enters the sandbox at the position on view, and is resumed from the sandbox\'s position': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    for (const i of [12, 7]) await play(p, [i]);
    const sid = await p.evaluate(() => JSON.parse(localStorage.getItem('sgo-arena-v1')).game.sid);
    ok(await p.locator('#rp-sandbox').isVisible(), 'the Sandbox button in a bot game'); const before = await occ(p);
    await p.locator('#rp-sandbox').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox');
    has(await p.locator('#sb-label').innerText(), /from your game against mc26, after turn 2/, 'it says where it comes from');
    ok((await rows(p)) === 2 && (await occ(p)) === before, 'with the game\'s turns'); has(await p.locator('#sb-resume').innerText(), /Resume against mc26/, 'the Resume button');
    ok(!(await p.locator('#rp-sandbox').isVisible()), 'no Sandbox button in the sandbox');
    await p.locator('#sb-undo').click(); ok((await rows(p)) === 1, 'undo reaches into the game\'s own turns');
    await turn(p, 'A1', 'E5'); await turn(p, 'E1', 'A5');
    await p.reload(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox after a reload');
    has(await p.locator('#sb-label').innerText(), /from your game against mc26/, 'it still knows the game');
    await p.locator('#sb-resume').click(); await until(async () => /Turn 4 /.test(await msg(p)), 'the game against mc26, resumed');
    ok(!(await p.locator('#sandbar').isVisible()), 'no sandbox bar'); has(await p.locator('#pl-w').innerText(), /mc26/, 'against mc26');
    has(await p.locator('#turns .row').first().innerText(), /E1[\s\S]*A5/, 'from the sandbox\'s line');
    await play(p, [pt(5, 'C5')]);
    const g = await p.evaluate(() => JSON.parse(localStorage.getItem('sgo-arena-v1')).game); ok(g.sid === sid && g.history.length === 4 && !g.self, 'it is the same game, now with the sandbox\'s line');
    has((await p.locator('#glist').innerText()).split('\n')[0], /In progress · turn 5/, 'the saved game follows');
    // from the replay view: the turn on view
    await p.locator('#turns .row').nth(3).click(); has(await msg(p), /after turn 1 of 4/, 'the replay at turn 1');
    await p.locator('#rp-sandbox').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox from turn 1'); ok((await rows(p)) === 1, 'with one turn');
    has(await p.locator('#sb-label').innerText(), /after turn 1/, 'the label');
  },
  'Back leaves the sandbox of a game against a bot: the game as it was': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    for (const i of [12, 7]) await play(p, [i]);
    const before = await occ(p);
    await p.locator('#rp-sandbox').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox');
    ok(await p.locator('#sb-back').isVisible(), 'Back'); await turn(p, 'A1', 'E5');
    await p.locator('#sb-back').click(); await until(async () => !(await p.locator('#sandbar').isVisible()), 'back');
    ok((await rows(p)) === 2 && (await occ(p)) === before, 'the game as it was'); has(await p.locator('#pl-w').innerText(), /mc26/, 'against mc26');
    await play(p, [pt(5, 'C5')]); ok((await rows(p)) === 3, 'and it goes on');
  },
  'a finished game against a bot resumes from the sandbox as a new game': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 }); await play(p, [12]);
    await p.locator('#resign').click(); await p.locator('#resign').click(); await until(async () => /Game over/.test(await msg(p)), 'resigned');
    const sid = await p.evaluate(() => JSON.parse(localStorage.getItem('sgo-arena-v1')).game.sid);
    await p.locator('#rp-sandbox').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox');
    has(await p.locator('#sb-resume').getAttribute('title'), /as a new game/, 'the Resume button says so');
    await p.locator('#sb-resume').click(); await until(async () => /Turn 2 /.test(await msg(p)), 'a game against mc26 from turn 1');
    await play(p, [pt(5, 'A1')]);
    const g = await p.evaluate(() => JSON.parse(localStorage.getItem('sgo-arena-v1')).game); ok(g.sid !== sid, 'another game');
    has(await p.locator('#glist').innerText(), /Resigned/, 'the finished game stays as it was');
  }
};
