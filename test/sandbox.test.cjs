// The sandbox: undo and redo; a game against a bot taken into the sandbox, and resumed from it.
const { ok, has, until, sleep, open, msg, rows, board, click, play, newBot, sandbox } = require('./lib.cjs');
const COLS = 'ABCDEFGHJKLMNOPQRST', pt = (n, c) => (+c.slice(1) - 1) * n + COLS.indexOf(c[0]);
async function turn(p, b, w) { const r = await rows(p); await click(p, pt(5, b)); await click(p, pt(5, w)); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' ' + w); }
const occ = async (p) => JSON.stringify((await board(p)).occ);
const dis = (p, id) => p.locator('#' + id).isDisabled();
module.exports = {
  'the rules banner keeps one line: nothing moves when a rule acts; the line names the rules and opens the banner over the page; Esc closes it': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    const bx = async (sel) => JSON.stringify(await p.locator(sel).boundingBox());
    await turn(p, 'B2', 'D4'); // nothing but the placement: the line is there, empty
    ok(await p.locator('#fired').isVisible() && !(await p.locator('#fired-open').isVisible()) && (await p.locator('#fired-open').evaluate((e) => getComputedStyle(e).visibility)) === 'hidden', 'the line kept, empty');
    const b0 = await bx('#board'), f0 = await bx('#fired'), t0 = await bx('#turns');
    await turn(p, 'C3', 'C3'); // both on C3: a conflict
    await until(async () => /^Turn 2 · what the rules did: 2\.2/.test(await p.locator('#fired-open').innerText()), 'the line names the turn and the rule');
    const near = (a, b) => { a = JSON.parse(a); b = JSON.parse(b); return Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1; };
    ok((await bx('#board')) === b0 && near(await bx('#fired'), f0) && near(await bx('#turns'), t0), 'nothing moved: the board, the line, the turns (' + [b0, await bx('#board'), f0, await bx('#fired')].join(' ') + ')');
    ok(!(await p.locator('#fired-list').isVisible()), 'the banner itself closed');
    await p.locator('#fired-open').click(); ok(await p.locator('#fired-list').isVisible(), 'a click opens it'); has(await p.locator('#fired-list').innerText(), /2\.2[\s\S]*C3/, 'with its lines');
    ok((await bx('#board')) === b0 && near(await bx('#fired'), f0), 'over the page: nothing moved');
    await p.keyboard.press('Escape'); ok(!(await p.locator('#fired-list').isVisible()), 'Esc closes it');
    await p.locator('#fired-open').click(); await p.mouse.click(5, 5); ok(!(await p.locator('#fired-list').isVisible()), 'and a click elsewhere');
  },
  'a pseudo pass (a double pass, or a turn that changes nothing) counts as a pass: after one, play goes on; two in a row would end a game (in the sandbox: play goes on). A suicide is no move (1.5)': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    await turn(p, 'C3', 'B1'); await turn(p, 'D3', 'A2'); // White's B1 and A2 around the corner A1
    const before = await occ(p), r0 = await rows(p);
    await click(p, pt(5, 'A1')); await until(async () => p.locator('#toast').isVisible(), 'Black A1: a suicide, refused');
    has(await p.locator('#toast').innerText(), /Suicide is not allowed \(1\.5\)/, 'the toast says why'); ok((await rows(p)) === r0 && /choose Black/.test(await msg(p)), 'no move is held');
    await p.locator('#pass').click(); await p.locator('#pass').click(); await until(async () => (await rows(p)) === r0 + 1, 'both pass');
    ok((await occ(p)) === before, 'the board as it was');
    await until(async () => /Both passed\. Play goes on: if the next turn is a pseudo pass too, a game would end \(in the sandbox play goes on\)/.test(await p.locator('#fired-list').innerText()), 'the banner says it was a pseudo pass');
    await p.locator('#pass').click(); await p.locator('#pass').click(); await until(async () => (await rows(p)) === r0 + 2, 'both pass');
    await until(async () => /Both passed, after a pseudo pass\. In the sandbox play goes on/.test(await p.locator('#fired-list').innerText()), 'two pseudo passes in a row: a game would end (in the sandbox play goes on)');
    ok(/choose Black/.test(await msg(p)), 'and play goes on');
  },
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
    // both passing opens no count in the sandbox, even twice in a row: play goes on; End game counts; a count, undone
    await p.locator('#pass').click(); await p.locator('#pass').click(); await until(async () => (await rows(p)) === 3, 'both pass');
    await p.locator('#pass').click(); await p.locator('#pass').click(); await until(async () => (await rows(p)) === 4, 'both pass again');
    await sleep(300); has(await msg(p), /Turn 5 · choose Black’s move/, 'no count: play goes on'); ok(!(await p.locator('#scorebox').isVisible()), 'no count');
    await p.locator('#endbtn').click(); await until(async () => /Counting/.test(await msg(p)), 'End game: the count');
    await p.locator('#sb-undo').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'undo drops the count and the last turn');
    await p.locator('#sb-undo').click(); await until(async () => (await rows(p)) === 2, 'and the passes before it');
    ok(!(await p.locator('#scorebox').isVisible()), 'back before the passes');
    // Play from here in the sandbox: back to that turn, the rest kept for redo
    await turn(p, 'A1', 'E1'); await p.locator('#turns .row').nth(2).click(); has(await msg(p), /after turn 1 of 3/, 'the replay at turn 1');
    has(await p.locator('#rp-play').innerText(), /^Back to this turn$/, 'the replay bar\'s button, in the sandbox'); has(await p.locator('#rp-play').getAttribute('title'), /Go back to this turn/, 'and what it does');
    await p.locator('#rp-play').click(); ok((await rows(p)) === 1 && (await occ(p)) === b1, 'the sandbox goes back to turn 1');
    await p.locator('#sb-redo').click(); await until(async () => (await rows(p)) === 2, 'redo'); await p.locator('#sb-redo').click(); await until(async () => (await rows(p)) === 3, 'redo again');
    has(await p.locator('#turns .row').first().innerText(), /A1[\s\S]*E1/, 'the turns come back in order');
  },
  'bots play from here: the top bot of the side for both by default; the turns come one at a time, Stop bots stops them, Undo takes them back; they stop at the end of the game': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    const sel = (c) => p.locator('#sb-bot-' + c), opts = await sel('b').locator('option').allInnerTexts();
    ok(opts.length > 2, 'the bots of the side are offered'); ok((await sel('b').inputValue()) === (await sel('b').locator('option').first().getAttribute('value')) && (await sel('w').inputValue()) === (await sel('b').inputValue()), 'the top one for both by default');
    await turn(p, 'C3', 'C2');
    await sel('b').selectOption('mc26'); await sel('w').selectOption('mc26');
    await p.locator('#sb-bots').click();
    await until(async () => /mc26 \(Black\) and mc26 \(White\) are choosing|revealed/.test(await msg(p)), 'the bots play');
    ok(await sel('b').isDisabled(), 'the choice is fixed while they play'); has(await p.locator('#sb-bots').innerText(), /^Stop bots$/, 'the button stops them');
    ok(await p.locator('#pass').isDisabled(), 'no move of the user meanwhile');
    has(await p.locator('#pl-b').innerText(), /mc26/, 'the players are the bots');
    await until(async () => (await rows(p)) >= 3, 'two turns of the bots', 30000);
    await p.locator('#sb-bots').click(); await sleep(150); const r = await rows(p); await sleep(1500);
    ok((await rows(p)) === r, 'stopped: no turn after Stop bots'); has(await p.locator('#sb-bots').innerText(), /^Bots play from here$/, 'and they may play again');
    has(await msg(p), /choose Black’s move/, 'the user plays again');
    await until(async () => !(await p.locator('#sb-undo').isDisabled()), 'undo offered'); await p.locator('#sb-undo').click(); ok((await rows(p)) === r - 1, 'undo takes back the bots\' last turn');
    // to the end: the weakest searchers, quick; they stop by the game's rules, and the sandbox goes on
    await sel('b').selectOption('mc3'); await sel('w').selectOption('mc3'); await p.locator('#sb-bots').click();
    await until(async () => /^Bots play from here$/.test(await p.locator('#sb-bots').innerText()), 'the bots stop at the end of the game', 120000);
    has(await p.locator('#toast').innerText(), /The bots stopped: (checkmate|two pseudo passes in a row|the board is full|the turn limit)\./, 'and say why');
  },
  'a plain sandbox chooses its board: another size starts an empty sandbox on it; a sandbox from a game keeps its board': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    ok(await p.locator('#sb-size').isVisible(), 'the board choice'); ok((await p.locator('#sb-size').inputValue()) === '5', 'the board of the sandbox');
    await turn(p, 'C3', 'C2');
    await p.locator('#sb-size').selectOption('7'); await until(async () => (await board(p)).n === 7, 'a 7×7 board');
    ok((await rows(p)) === 0, 'an empty sandbox'); has(await msg(p), /Turn 1 · choose Black’s move/, 'play goes on there');
    ok(await p.locator('#sandbar').isVisible(), 'still the sandbox');
    await p.locator('#new-open').click(); ok((await p.locator('#size-7').getAttribute('aria-checked')) === 'true', 'New game\'s board follows'); await p.locator('#newdlg-close').click();
    await newBot(p, { size: 5 }); await play(p, [12]); await p.keyboard.press('Alt+b'); await until(async () => await p.locator('#sandbar').isVisible(), 'a sandbox from the game');
    ok(!(await p.locator('#sb-size').isVisible()), 'it keeps its board: no choice');
  },
  'the sandbox key, Alt+B at first and an option: into a sandbox at the position on view, and out of it again': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    for (const i of [12, 7]) await play(p, [i]);
    const before = await occ(p), bar = () => p.locator('#sandbar').isVisible();
    has(await p.locator('#rp-sandbox').getAttribute('title'), /\(Alt\+B\)$/, 'the Sandbox button names its key');
    await p.keyboard.press('Alt+b'); await until(async () => (await bar()) && /choose Black’s move/.test(await msg(p)), 'Alt+B: the sandbox');
    ok((await rows(p)) === 2 && (await occ(p)) === before, 'at the position on view');
    has(await p.locator('#sb-back').getAttribute('title'), /\(Alt\+B\)$/, 'Exit sandbox names the key');
    { const o = (await board(p)).occ, fr = [...Array(25).keys()].filter((i) => !(i in o)), nm = (i) => COLS[i % 5] + (Math.floor(i / 5) + 1); await turn(p, nm(fr[0]), nm(fr[fr.length - 1])); } // (A1 and E5, unless a stone is there)
    await p.keyboard.press('Alt+b'); await until(async () => !(await bar()), 'Alt+B again: back to the game');
    ok((await rows(p)) === 2 && (await occ(p)) === before, 'the game as it was');
    await p.locator('#opt-open').click(); const kb = p.locator('#optdlg .keybtn[data-key="kSand"]'); has(await kb.innerText(), /^Alt\+B$/, 'the option');
    await kb.click(); await p.keyboard.press('Alt+w'); has(await p.locator('#keys-msg').innerText(), /Alt\+W is the key of .What the rules did/, 'the key of another action is refused');
    await p.keyboard.press('Alt+x'); has(await kb.innerText(), /^Alt\+X$/, 'a new key');
    await p.locator('#optdlg-close').click();
    await p.keyboard.press('Alt+b'); await sleep(300); ok(!(await bar()), 'the old key does nothing');
    await p.keyboard.press('Alt+x'); await until(bar, 'the new key opens the sandbox');
  },
  'a game against a bot enters the sandbox at the position on view, and is resumed from the sandbox\'s position': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    for (const i of [12, 7]) await play(p, [i]);
    const sid = await p.evaluate(() => JSON.parse(localStorage.getItem('sgo-arena-v1')).game.sid);
    ok(await p.locator('#rp-sandbox').isVisible(), 'the Sandbox button in a bot game'); const before = await occ(p);
    await p.locator('#rp-sandbox').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox');
    has(await p.locator('#sb-label').innerText(), /from your game against mc26, after turn 2/, 'it says where it comes from');
    ok((await rows(p)) === 2 && (await occ(p)) === before, 'with the game\'s turns'); has(await p.locator('#sb-resume').innerText(), /^Play from here$/, 'the button to play on'); has(await p.locator('#sb-resume').getAttribute('title'), /against mc26/, 'against mc26');
    ok(!(await p.locator('#rp-sandbox').isVisible()), 'no Sandbox button in the sandbox');
    await p.locator('#sb-undo').click(); ok((await rows(p)) === 1, 'undo reaches into the game\'s own turns');
    const o = (await board(p)).occ, corners = [0, 24, 4, 20], fr = corners.filter((i) => !(i in o)).concat([...Array(25).keys()].filter((i) => !(i in o) && !corners.includes(i))), nm = (i) => COLS[i % 5] + (Math.floor(i / 5) + 1); // (A1 E5 E1 A5, unless a stone is there)
    const t2 = [nm(fr[2]), nm(fr[3])]; await turn(p, nm(fr[0]), nm(fr[1])); await turn(p, t2[0], t2[1]);
    await p.reload(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox after a reload');
    has(await p.locator('#sb-label').innerText(), /from your game against mc26/, 'it still knows the game');
    await p.locator('#sb-resume').click(); await until(async () => /Turn 4 /.test(await msg(p)), 'the game against mc26, resumed');
    ok(!(await p.locator('#sandbar').isVisible()), 'no sandbox bar'); has(await p.locator('#pl-w').innerText(), /mc26/, 'against mc26');
    has(await p.locator('#turns .row').first().innerText(), new RegExp(t2[0] + '[\\s\\S]*' + t2[1]), 'from the sandbox\'s line');
    await play(p, [pt(5, 'C5')]);
    const g = await p.evaluate(() => JSON.parse(localStorage.getItem('sgo-arena-v1')).game); ok(g.sid === sid && g.history.length === 4 && !g.self, 'it is the same game, now with the sandbox\'s line');
    has((await p.locator('#glist').innerText()).split('\n')[0], /In progress · turn 5/, 'the saved game follows');
    // from the replay view: the turn on view
    await p.locator('#turns .row').nth(3).click(); has(await msg(p), /after turn 1 of 4/, 'the replay at turn 1');
    await p.locator('#rp-sandbox').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox from turn 1'); ok((await rows(p)) === 1, 'with one turn');
    has(await p.locator('#sb-label').innerText(), /after turn 1/, 'the label');
  },
  'drawing in the sandbox: a drag lays a line of stones of one color, the other passing; Shift+click one, and the color stays': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    const at = async (i) => { const b = await board(p), bb = await p.locator('#board').boundingBox(), s = bb.width / 420; return [bb.x + (b.m0 + b.d * (i % b.n)) * s, bb.y + (b.m0 + b.d * (b.n - 1 - Math.floor(i / b.n))) * s]; };
    has(await p.locator('#sb-hint').innerText(), /Shift\+click/, 'the hint');
    const [x0, y0] = await at(pt(5, 'A1')), [x1, y1] = await at(pt(5, 'D1'));
    await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x1, y1, { steps: 3 }); await p.mouse.up();
    await until(async () => (await rows(p)) === 4, 'four turns, one stone each');
    let b = (await board(p)).occ; ok(['A1', 'B1', 'C1', 'D1'].every((c) => b[pt(5, c)] === '1') && !(pt(5, 'E1') in b), 'a black line A1-D1: ' + JSON.stringify(b));
    has(await p.locator('#turns .row').first().innerText(), /D1[\s\S]*pass/, 'White passed');
    await p.keyboard.down('Shift'); await click(p, pt(5, 'C3')); await p.keyboard.up('Shift');
    await until(async () => (await rows(p)) === 5, 'Shift+click: one turn'); ok((await board(p)).occ[pt(5, 'C3')] === '1', 'a black stone');
    await p.locator('#pass').click(); // Black's pass is held: White's move is being chosen
    await p.keyboard.down('Shift'); await click(p, pt(5, 'E5')); await click(p, pt(5, 'E4')); await p.keyboard.up('Shift');
    await until(async () => (await rows(p)) === 7, 'two more turns'); b = (await board(p)).occ; ok(b[pt(5, 'E5')] === '2' && b[pt(5, 'E4')] === '2', 'two white stones: the color stayed');
    await p.locator('#sb-undo').click(); ok((await rows(p)) === 6 && !(pt(5, 'E4') in (await board(p)).occ), 'undo takes a stone back');
    await p.keyboard.down('Shift'); await click(p, pt(5, 'D5')); await p.keyboard.up('Shift');
    await until(async () => (await rows(p)) === 7, 'and the color is still White'); ok((await board(p)).occ[pt(5, 'D5')] === '2', 'a white stone');
    await click(p, pt(5, 'B5')); await until(async () => (await rows(p)) === 8, 'a plain click: White\'s move, Black passing'); ok((await board(p)).occ[pt(5, 'B5')] === '2', 'white');
    await click(p, pt(5, 'A2')); await click(p, pt(5, 'E2')); await until(async () => (await rows(p)) === 9, 'then turns as before: Black, then White');
    b = (await board(p)).occ; ok(b[pt(5, 'A2')] === '1' && b[pt(5, 'E2')] === '2', 'Black A2, White E2');
  },
  'Back leaves the sandbox of a game against a bot: the game as it was': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    for (const i of [12, 7]) await play(p, [i]);
    const before = await occ(p);
    await p.locator('#rp-sandbox').click(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the sandbox');
    const o = (await board(p)).occ, fr = [...Array(25).keys()].filter((i) => !(i in o)), nm = (i) => COLS[i % 5] + (Math.floor(i / 5) + 1), fb = fr[0], fw = fr[fr.length - 1]; // (A1 and E5, unless a stone is there)
    ok(await p.locator('#sb-back').isVisible(), 'Back'); await turn(p, nm(fb), nm(fw));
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
