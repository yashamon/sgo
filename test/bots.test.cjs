// Games against the bots: turns, the count, records, resignation, the clock, the page-thread fallback.
const L = require('./lib.cjs'), { ok, has, until, sleep, open, msg, rows, click, play, newBot, sandbox, record, clockOf } = L;
module.exports = {
  'a game, the count, the record and its reload': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    for (const i of [12, 7, 17, 11]) await play(p, [i]);
    ok((await rows(p)) >= 4, 'four turns in the list');
    await p.locator('#endbtn').click();
    await until(async () => /Click a group/.test(await p.locator('#sc-body').innerText()), 'the count with the bot\'s marking', 60000);
    has(await p.locator('#sc-body').innerText(), /marked as random playouts judge them/, 'on 5×5 random playouts judge the dead stones');
    await p.locator('#sc-agree').click(); await until(async () => /Game over/.test(await msg(p)), 'the agreed end');
    has(await msg(p), /agreed count|a draw/, 'the result');
    has((await p.locator('#glist').innerText()).split('\n')[0], /^(Won|Lost|Draw)/, 'the saved game');
    const rec = await record(p); has(rec, /Result: (draw|[BW]\+\d+), agreed count\.$/, 'the record');
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record loaded back');
  },
  'training, sandbox: the user chooses both moves of a turn; the game is not saved; it comes back after a reload': async (t) => {
    const p = await open(t);
    ok(!(await p.locator('#train-sub').isVisible()), 'the sub-buttons of Training are folded at first');
    await p.locator('#train-open').click(); ok((await p.locator('#train-sandbox').isVisible()) && (await p.locator('#train-puzzles').isVisible()), 'Training opens Sandbox and Puzzles');
    await p.locator('#new-open').click(); ok((await p.locator('#train-go').count()) === 0, 'no Training button in the New game dialog'); await p.locator('#newdlg-close').click();
    await sandbox(p, 5);
    has(await msg(p), /Turn 1 · choose Black’s move/, 'Black is chosen first');
    ok(!(await p.locator('#ai').isVisible()), 'no opponent is thinking'); ok(!(await p.locator('#resign').isVisible()), 'nothing to resign');
    ok(await p.locator('#assist').isVisible(), 'the AI assist button'); ok(await p.locator('#assist').isDisabled(), 'which is for 9×9');
    has(await p.locator('#pl-w').innerText(), /You/, 'the user is White too');
    await click(p, 12); has(await msg(p), /Black plays C3 · choose White’s move/, 'then White');
    ok((await rows(p)) === 0, 'no turn yet');
    await click(p, 7); await until(async () => (await rows(p)) === 1, 'the turn, played here');
    has(await p.locator('#turns .row').first().innerText(), /C3[\s\S]*C2/, 'both moves in the list');
    await click(p, 13); await click(p, 13); await until(async () => (await rows(p)) === 2, 'both on one point');
    await p.locator('#pass').click(); has(await msg(p), /Black passes · choose White’s move/, 'a pass for Black');
    await p.locator('#pass').click(); await until(async () => (await rows(p)) === 3, 'both pass');
    await p.locator('#pass').click(); await p.locator('#pass').click(); await until(async () => (await rows(p)) === 4, 'both pass again');
    await sleep(300); has(await msg(p), /choose Black’s move/, 'no count in training: play goes on (End game counts)');
    has(await p.locator('#glist').innerText(), /No saved games yet/, 'not among the saved games');
    await p.reload(); await until(async () => /choose Black’s move/.test(await msg(p)), 'the training game after a reload');
    ok((await rows(p)) === 4, 'with its turns'); await click(p, 6); has(await msg(p), /Black plays B2/, 'and it is still self play');
  },
  'a game in progress keeps the board, the turns, the banner and Options; the end of the game brings back the rest': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    const vis = (id) => p.locator(id).isVisible();
    ok((await vis('#new-open')) && (await vis('#glist')), 'before the first turn: the whole page');
    await play(p, [12]);
    ok(!(await vis('#new-open')) && !(await vis('#train-open')) && !(await vis('#glist')) && !(await vis('.foot')), 'a turn played: no New game, Training, games or footer');
    ok((await vis('#turns')) && (await vis('#opt-open')) && (await vis('#board')) && (await vis('#resign')), 'the board, the turns, Options, the game\'s buttons');
    const bx = (id) => p.locator(id).boundingBox(), b = await bx('#board'), fo = await bx('#fn-op'), fm = await bx('#fn-my'), tu = await bx('#turns');
    ok(fo.x > b.x + b.width && Math.abs(fo.y + fo.height / 2 - b.y) < 30 && Math.abs(fm.y + fm.height / 2 - (b.y + b.height)) < 30, 'the players beside the board, the opponent at its top, the user at its bottom');
    ok(tu.x > b.x + b.width && tu.y > fo.y + fo.height && tu.y + tu.height < fm.y, 'the turns between them');
    has(await p.locator('#fn-op').innerText(), /^mc26$/, 'named'); has(await p.locator('#fn-my').innerText(), /^You$/, 'both');
    await play(p, [7]); ok(!(await vis('#new-open')), 'while the game goes on');
    await p.locator('#resign').click(); await p.locator('#resign').click(); await until(async () => /you resigned/.test(await msg(p)), 'resigned');
    ok((await vis('#new-open')) && (await vis('#glist')), 'the game over: the whole page');
    await newBot(p, { size: 5 }); await play(p, [12]); ok(!(await vis('#new-open')), 'the next game in progress: the board and the turns again');
  },
  'a new game against another bot while the first bot still chooses its first reply: the new bot plays, the old one\'s move never lands': async (t) => {
    const p = await open(t); await newBot(p, { size: 9, bot: 'g60 PNash' });
    await click(p, 40); await sleep(150); has(await msg(p), /waiting for g60/, 'g60 choosing');
    await newBot(p, { size: 5, bot: 'mc26' }); has(await msg(p), /^Turn 1/, 'a new game (5×5: no Monte Carlo agent on 9×9)');
    await play(p, [12]); await play(p, [7]); await play(p, [17]); await sleep(4000);
    ok((await rows(p)) === 3, 'three turns, none from g60'); has(await p.locator('#fn-op').innerText(), /^mc26$/, 'against mc26');
  },
  'resign takes two clicks': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 }); await play(p, [12]);
    await p.locator('#resign').click(); has(await p.locator('#resign').innerText(), /sure/i, 'the armed button');
    ok(!/Game over/.test(await msg(p)), 'the game goes on after one click');
    await p.locator('#resign').click(); await until(async () => /you resigned/.test(await msg(p)), 'the resignation');
    has(await record(p), /Result: W\+resign\.$/, 'the record'); has((await p.locator('#glist').innerText()).split('\n')[0], /^Resigned/, 'the saved game');
  },
  'the clock: starts after the first turn, adds the increment, holds in a count, and flags; the bot has one too, shown still until the turn is revealed; each explains itself on a hover': async (t) => {
    const p = await open(t, { clock: true }); await newBot(p, { size: 5, clock: '3+5' });
    // the clocks are in the players' row until a turn is played, then beside the board (a game in progress)
    const clockOf = async (p, id) => { const f = { '#clk-b': '#fc-myt', '#clk-w': '#fc-opt' }[id]; return (await L.clockOf(p, f)) || L.clockOf(p, id); };
    let c = await clockOf(p, '#clk-b'); ok(c && c.text === '3:00' && !c.run, 'a full clock, not running, before the first turn');
    c = await clockOf(p, '#clk-w'); ok(c && c.text === '3:00' && !c.run, 'and the bot\'s');
    await play(p, [12]); c = await clockOf(p, '#clk-b'); ok(c.run, 'the clock runs after the first turn');
    c = await clockOf(p, '#clk-w'); ok(c.text === '3:00' && !c.run, 'the bot\'s clock: its time at the start of the turn, still');
    has(await p.locator('#ai-text').innerText(), /^mc26 is choosing$/, 'the bot is choosing'); ok(!(await p.locator('#ai .meter').isVisible()), 'and no meter of its progress');
    await sleep(1500); has(await p.locator('#ai-text').innerText(), /^mc26 is choosing$/, 'still, once it has chosen: nothing tells when, before my move is in');
    await sleep(2200); has((await clockOf(p, '#clk-b')).text, /^2:5[5-8]$/, 'two seconds gone'); c = await clockOf(p, '#clk-w'); ok(c.text === '3:00' && !c.run, 'the bot\'s clock still as it was');
    { const pop = p.locator('.pnpop'), hov = async (id, re, what) => { await p.mouse.move(5, 5); await p.locator(id).hover(); await until(async () => pop.isVisible(), 'a popup over ' + id, 5000); has(await pop.innerText(), re, what); };
      await hov('#fc-opt', /’s clock 3\+5[\s\S]*3 minutes for the game, plus 5 seconds after every turn[\s\S]*stays still while they choose[\s\S]*time they used[\s\S]*share of its time/, 'the bot\'s clock explains itself');
      await hov('#fc-myt', /^Your clock 3\+5[\s\S]*until you play your move[\s\S]*out of time loses/, 'and mine');
      await p.mouse.move(5, 5); await until(async () => !(await pop.isVisible()), 'gone when the pointer leaves', 5000); }
    await play(p, [7]); has((await clockOf(p, '#clk-b')).text, /^3:0[0-3]$/, 'the increment');
    c = await clockOf(p, '#clk-w'); has(c.text, /^3:0[2-5]$/, 'the bot\'s clock after the reveal: the little it used, and the increment'); ok(!c.run, 'and still again');
    await p.locator('#endbtn').click(); await until(async () => /Click a group/.test(await p.locator('#sc-body').innerText()), 'the count', 60000);
    const a = (await clockOf(p, '#clk-b')).text; await sleep(2000); ok((await clockOf(p, '#clk-b')).text === a, 'the clock holds during the count');
    await p.locator('#sc-resume').click(); await until(async () => /click a point/.test(await msg(p)), 'play resumed');
    await p.clock.fastForward(4 * 60000); await until(async () => /wins on time/.test(await msg(p)), 'the flag');
    has(await record(p), /Result: W\+time\.$/, 'the record');
  },
  'the options stored by an earlier version take the defaults that changed since (pv); a later version\'s are kept': async (t) => {
    for (const [prefs, want] of [[{ zen: true }, false], [{ zen: true, pv: 2 }, false], [{ zen: true, pv: 3 }, true], [{ zen: true, pv: 4 }, true]]) {
      const p = await open(t, { init: `try { localStorage.setItem('sgo-arena-v1', JSON.stringify({ prefs: ${JSON.stringify(prefs)} })); } catch (e) {}` });
      await p.locator('#opt-open').click(); ok((await p.locator('.tog[data-pref="zen"]').getAttribute('aria-pressed')) === String(want), 'zen mode for ' + JSON.stringify(prefs) + ': ' + want);
      await p.context().close(); t.pages.splice(t.pages.indexOf(p), 1);
    }
  },
  'without a worker the bots run on the page': async (t) => {
    const p = await open(t, { init: () => { const W = window.Worker; let made = 0; window.Worker = function () { made++; throw new Error('no worker'); }; window.__noWorker = () => made; } }); // (no worker at all: the bot server, the coach and the rest)
    await newBot(p, { size: 5, bot: 'mc205' }); await play(p, [12]); await play(p, [7]);
    ok((await rows(p)) >= 2, 'two turns');
  },
  'a count can be disputed once: after play resumes, End game is gone, and two pseudo passes end the game counted as it stands (6.3)': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    for (const i of [12, 7]) await play(p, [i]);
    await p.locator('#endbtn').click(); await until(async () => /Click a group/.test(await p.locator('#sc-body').innerText()), 'the count', 60000);
    has(await p.locator('#sc-body').innerText(), /If play resumes, End game is no longer offered/, 'the count says so before it is disputed');
    await p.locator('#sc-resume').click(); await until(async () => /End game is no longer offered/.test(await p.locator('#toast').innerText()), 'the warning');
    ok(!(await p.locator('#endbtn').isVisible()), 'End game is no longer offered');
    has(await record(p), /\nDisputed\n|\nDisputed$/, 'the record keeps the dispute');
    await p.reload(); await until(async () => (await rows(p)) === 2, 'the game back after a reload'); ok(!(await p.locator('#endbtn').isVisible()), 'still no End game after a reload');
    for (let n = 0; n < 40 && !/Game over/.test(await msg(p)); n++) { const r0 = await rows(p); await p.locator('#pass').click(); await until(async () => (await rows(p)) > r0 || /Game over/.test(await msg(p)), 'the turn'); }
    has(await msg(p), /Game over · .*two pseudo passes in a row: counted as it stands/, 'two pseudo passes in a row end the game, counted as it stands: ' + (await msg(p)));
    ok(!(await p.locator('#scorebox').isVisible()), 'no count opened');
    has(await record(p), /counted as it stands\.$/, 'the record\'s result');
  },
  'the count on 9×9 where the net cannot judge: random playouts alone, at once': async (t) => {
    const p = await open(t, { init: 'window.Worker = undefined;' });
    await newBot(p, { size: 9 }); for (const i of [40, 22, 58]) await play(p, [i]);
    await p.locator('#endbtn').click();
    await until(async () => /Click a group/.test(await p.locator('#sc-body').innerText()), 'the count', 8000);
    has(await p.locator('#sc-body').innerText(), /marked as random playouts judge them/, 'the playouts judged alone');
  },
  'options: one click by default, two when chosen, kept over a reload': async (t) => {
    const p = await open(t); await newBot(p, { size: 5 });
    has(await msg(p), /click a point to play it/, 'the one-click prompt'); await play(p, [12]);
    await p.locator('#opt-open').click(); await p.locator('#optdlg .tog[data-pref="oneclick"]').click(); await p.locator('#optdlg-close').click();
    const { click, free } = require('./lib.cjs'), i = await free(p, [6]), r0 = await rows(p);
    await click(p, i); has(await msg(p), /selected/, 'the first click selects'); ok((await rows(p)) === r0, 'no move yet');
    await click(p, i); await until(async () => (await rows(p)) > r0, 'the second click plays');
    await p.reload(); await until(async () => /Turn \d/.test(await msg(p)), 'the page back'); has(await msg(p), /choose a point/, 'the choice kept');
  },
  'Auto zen off (the default): a click on the board plays and stays on the page; the Zen mode button under Options enters zen mode, Esc brings the page back': async (t) => {
    const p = await open(t); await p.setViewportSize({ width: 1000, height: 900 }); await newBot(p, { size: 5 });
    const zen = () => p.evaluate(() => document.body.classList.contains('zen')), zb = p.locator('#zen-open');
    ok(!(await zb.isVisible()), 'no Zen mode button before the first move');
    await play(p, [12]); ok(!(await zen()) && (await rows(p)) === 1, 'the click played, and the page stays');
    await until(async () => zb.isVisible(), 'the Zen mode button in the game');
    has(await zb.innerText(), /^Zen mode$/, 'its name'); const o = await p.locator('#opt-open').boundingBox(), z = await zb.boundingBox();
    ok(z.y >= o.y + o.height && Math.abs(z.x - o.x) < 2, 'under Options, in line with it: ' + JSON.stringify([o, z]));
    await zb.click(); ok(await zen(), 'zen mode'); ok(!(await zb.isVisible()) && (await p.locator('#zen-exit').isVisible()), 'the zen buttons, not this one');
    await play(p, [6]); ok((await zen()) && (await rows(p)) === 2, 'a move in zen mode: zen mode stays, with Auto zen off');
    await p.keyboard.press('Escape'); ok(!(await zen()), 'Esc: the page'); ok(await zb.isVisible(), 'and the button again');
    await play(p, [18]); ok(!(await zen()), 'a click on the board: still the page');
    await p.locator('#opt-open').click(); has(await p.locator('#opt-zen').innerText(), /^Auto zen$/, 'the option is Auto zen'); ok((await p.locator('.tog[data-pref="zen"]').getAttribute('aria-pressed')) === 'false', 'off');
  },
  'a game in play has a Stamps button under Zen mode, and zen mode one under Exit zen mode: both show the stamps, as the option does': async (t) => {
    const p = await open(t); await p.setViewportSize({ width: 1400, height: 900 }); await newBot(p, { size: 5 });
    const sq = p.locator('#stamps-q'), zs = p.locator('#zen-stamps'), stamps = () => p.locator('#marks text.stamp').count();
    ok(!(await sq.isVisible()), 'no Stamps button before the first move');
    await play(p, [12]); await until(async () => sq.isVisible(), 'the Stamps button in the game');
    const z = await p.locator('#zen-open').boundingBox(), b = await sq.boundingBox();
    ok(b.y >= z.y + z.height && Math.abs(b.x - z.x) < 2, 'under Zen mode, in line with it: ' + JSON.stringify([z, b]));
    ok((await sq.getAttribute('aria-pressed')) === 'false' && (await stamps()) === 0, 'off: no stamps');
    await sq.click(); ok((await sq.getAttribute('aria-pressed')) === 'true' && (await stamps()) >= 1, 'on: the stamps');
    await p.locator('#opt-open').click(); ok((await p.locator('.tog[data-pref="stamps"]').getAttribute('aria-pressed')) === 'true', 'the option follows'); await p.locator('#optdlg-close').click();
    await p.locator('#zen-open').click(); ok(await p.evaluate(() => document.body.classList.contains('zen')), 'zen mode');
    const e = await p.locator('#zen-exit').boundingBox(), w = await zs.boundingBox();
    ok(w.y >= e.y + e.height - 1 && Math.abs(w.x - e.x) < 2, 'beside the board: zen mode\'s Stamps under Exit zen mode: ' + JSON.stringify([e, w]));
    ok((await zs.getAttribute('aria-pressed')) === 'true', 'on there too');
    await zs.click(); ok((await zs.getAttribute('aria-pressed')) === 'false' && (await stamps()) === 0, 'off in zen mode: no stamps');
    await p.keyboard.press('Escape'); ok((await sq.getAttribute('aria-pressed')) === 'false', 'and off on the page');
  },
  'zen mode has a Sandbox button: the sandbox is not zen mode, and Exit sandbox comes back to it': async (t) => {
    const p = await open(t, { zen: true }); await p.setViewportSize({ width: 1000, height: 900 }); await newBot(p, { size: 5 });
    const zen = () => p.evaluate(() => document.body.classList.contains('zen'));
    await play(p, [12]); ok(await zen(), 'zen mode');
    ok(await p.locator('#zen-sandbox').isVisible(), 'the Sandbox button, at the right with the others');
    { const z = await p.locator('#zenbar').boundingBox(), s0 = await p.locator('#zen-sandbox').boundingBox(); ok(s0.x >= z.x && s0.x + s0.width <= z.x + z.width + 1 && s0.y >= z.y && s0.y + s0.height <= z.y + z.height + 1, 'among the buttons of zen mode'); }
    await p.locator('#zen-sandbox').click(); await until(async () => p.locator('#sandbar').isVisible(), 'the sandbox');
    ok(!(await zen()) && (await p.locator('#turns').isVisible()), 'not zen mode: the whole page');
    await p.locator('#sb-back').click(); await until(async () => zen(), 'zen mode again');
    ok((await rows(p)) === 1 && !(await p.locator('#sandbar').isVisible()), 'the game as it was');
  },
  'zen mode: a click on the board plays and leaves the board alone, fitted to the window, with its buttons at the right; a key shows what the rules did, Esc brings the page back': async (t) => {
    const p = await open(t, { zen: true }); await p.setViewportSize({ width: 1000, height: 900 }); await newBot(p, { size: 5 });
    const side = async () => Math.round((await p.locator('#board').boundingBox()).width), zen = () => p.evaluate(() => document.body.classList.contains('zen'));
    const w0 = await side(); ok(!(await zen()) && (await p.locator('#new-open').isVisible()), 'the whole page at first');
    await play(p, [12]);
    ok(await zen(), 'zen mode after the click'); ok((await rows(p)) === 1, 'and the click played its move');
    for (const id of ['#new-open', '#opt-open', '#turns', '.foot', '#msg', '#pass', '#pl-b', '#replaybar', '#fired', '#zenclock']) ok(!(await p.locator(id).isVisible()), 'gone: ' + id);
    ok((await p.locator('#zen-rules').isVisible()) && (await p.locator('#zen-exit').isVisible()), 'the two buttons');
    has(await p.locator('#zen-rules').innerText(), /^What the rules did \(Alt\+W\)$/, 'the first button, with its key'); has(await p.locator('#zen-exit').innerText(), /^Exit zen mode \(Esc\)$/, 'the second button');
    const bx = async (id) => p.locator(id).boundingBox(), box = async () => bx('#board'), w1 = await side(), b1 = await box(), x1 = await bx('#zen-exit'), r1 = await bx('#zen-rules');
    ok(w1 > w0 + 200, 'the board grew: ' + w0 + ' -> ' + w1); ok(b1.y >= 0 && b1.y + b1.height <= 900 && b1.x >= 0 && b1.x + b1.width <= 1000, 'and fits the window');
    ok(x1.y >= b1.y + b1.height && x1.y + x1.height <= 900 && x1.x + x1.width <= 1000 && x1.x > 500 && r1.x + r1.width <= x1.x && Math.abs(r1.y - x1.y) < 2, 'no room beside the board: the buttons in a row under it, at the right');
    await p.keyboard.press('r'); ok((await zen()) && !(await p.locator('#fired').isVisible()), 'a bare R does nothing'); await p.keyboard.press('Alt+w'); ok(await p.locator('#fired').isVisible(), 'Alt+W: the banner'); has(await p.locator('#fired').innerText(), /TURN 1 · WHAT THE RULES DID/i, 'of the last turn');
    const tt = await bx('#zen-title'), s1 = await bx('#zen-stamps'); ok(Math.abs(s1.y - x1.y) < 2 && s1.x >= x1.x + x1.width, 'Stamps last in the row'); ok(tt.y + tt.height <= x1.y && tt.x + tt.width <= 1000 && Math.abs(tt.x + tt.width - (s1.x + s1.width)) < 2, 'the title above them, on a line of its own');
    const op = (id) => p.locator(id).evaluate((e) => +getComputedStyle(e).opacity); await until(async () => (await op('#zen-title')) < 0.6 && (await op('#zen-exit')) < 0.6, 'the title and Exit faded (What the rules did is on here, by the Alt+W above, and so not faded)', 3000);
    const f = await bx('#fired'); ok(Math.abs(f.x + f.width - (s1.x + s1.width)) < 2 && f.y >= 0 && f.y + f.height <= tt.y + 2, 'on the right, above the buttons');
    await sleep(300); ok((await op('#zen-rules')) === 1 && (await op('#zen-exit')) < 0.6, 'What the rules did, on: not faded');
    await p.keyboard.press('Alt+w'); ok(!(await p.locator('#fired').isVisible()), 'Alt+W again: gone'); const opt = () => p.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: '\u2211', code: 'KeyW', altKey: true, bubbles: true })); });
    await opt(); ok(await p.locator('#fired').isVisible(), 'Option+W on a Mac, where the letter arrives as another character'); await opt(); ok(!(await p.locator('#fired').isVisible()), 'and again'); await p.locator('#zen-rules').click(); ok(await p.locator('#fired').isVisible(), 'the button does the same');
    await play(p, [6]); ok((await zen()) && !(await p.locator('#fired').isVisible()) && (await rows(p)) === 2, 'the next click plays, and the banner goes');
    await p.setViewportSize({ width: 1500, height: 800 });
    await until(async () => { const b = await box(), x = await bx('#zen-exit'), r = await bx('#zen-rules'); const z = await bx('#zenbar'); return b.y >= 0 && b.y + b.height <= 800 && r.x >= b.x + b.width && x.x + x.width <= 1500 && Math.abs(r.x - x.x) < 2 && Math.abs(r.width - x.width) < 2 && r.y + r.height <= x.y && Math.abs(z.y + z.height / 2 - 400) < 12; },
      'a wide window: the buttons in a column beside the board, at mid height');
    await p.keyboard.press('Alt+w'); { const f2 = await bx('#fired'), x = await bx('#zen-exit'); ok(f2.y >= x.y + x.height && f2.y + f2.height <= 800 && f2.x + f2.width > 1400, 'the banner under them'); } await p.keyboard.press('Alt+w');
    await p.locator('#zen-title').click(); ok(await p.locator('#sheet').evaluate((d) => d.open), 'the title: the rules sheet'); await p.locator('#sheet-close').click(); ok((await zen()) && !(await p.locator('#sheet').evaluate((d) => d.open)), 'closed: zen mode still');
    await p.setViewportSize({ width: 1300, height: 1000 });
    await until(async () => { const b = await box(), x = await bx('#zen-exit'), r = await bx('#zen-rules'); const z = await bx('#zenbar'); return b.height > 960 && b.x >= 0 && b.x < (1300 - b.width) / 2 - 5 && r.x >= b.x + b.width && x.x + x.width <= 1300 && r.y + r.height <= x.y && Math.abs(z.y + z.height / 2 - 500) < 12; },
      'less room: the board at full height moves left, and the buttons stay at mid height on the right');
    await p.setViewportSize({ width: 500, height: 800 });
    await until(async () => { const b = await box(), x = await bx('#zen-exit'), r = await bx('#zen-rules'); return b.width <= 500 && b.y >= 0 && x.y >= b.y + b.height && x.y + x.height <= 800 && r.x >= 0 && x.x + x.width <= 500; }, 'a narrow window: the buttons under the board, within the window');
    await p.keyboard.press('Escape'); ok(!(await zen()) && (await p.locator('#turns').isVisible()) && (await p.locator('#pass').isVisible()) && !(await p.locator('#new-open').isVisible()), 'Esc: the page is back, as for a game in progress');
    await p.setViewportSize({ width: 1000, height: 900 }); await sleep(200); const wf = await side(); await play(p, [7]); ok(await zen(), 'zen mode again'); await p.locator('#zen-exit').click(); ok(!(await zen()) && (await side()) === wf, 'the Exit button; the board as it was (a game in progress)');
    await play(p, [8]); ok(await zen(), 'zen mode'); await p.keyboard.press('Escape'); await p.locator('#endbtn').click();
    await until(async () => /Click a group/.test(await p.locator('#sc-body').innerText()), 'the count'); await click(p, 12); await sleep(200);
    ok(!(await zen()) && (await p.locator('#scorebox').isVisible()), 'no zen mode during a count: its clicks mark stones');
    await p.locator('#opt-open').click(); await p.locator('#optdlg .tog[data-pref="zen"]').click(); await p.locator('#optdlg-close').click();
    await newBot(p, { size: 5 }); await play(p, [12]); ok(!(await zen()), 'the option off: no zen mode');
  },
  'the keys of zen mode are options: a click on a key, then the new key or combination': async (t) => {
    const p = await open(t, { zen: true }), kb = (k) => p.locator('#optdlg .keybtn[data-key="' + k + '"]'), note = () => p.locator('#keys-msg').innerText(), zen = () => p.evaluate(() => document.body.classList.contains('zen'));
    const pref = (k) => p.evaluate((k) => JSON.parse(localStorage.getItem('sgo-arena-v1')).prefs[k], k), dlg = () => p.evaluate(() => document.getElementById('optdlg').open);
    await p.locator('#opt-open').click(); has(await kb('kRules').innerText(), /^Alt\+W$/, 'the key of the rules at first'); has(await kb('kAsk').innerText(), /^Alt\+A$/, 'and the coach\'s');
    await kb('kRules').click(); has(await kb('kRules').innerText(), /Press a key/, 'waiting for a key');
    await p.keyboard.press('Escape'); await sleep(200); ok((await dlg()) && /^Alt\+W$/.test(await kb('kRules').innerText()), 'Esc gives the choice up, and the options stay open');
    await kb('kRules').click(); await p.keyboard.press('p'); has(await note(), /P already has a use on the board/, 'a key of the board is refused'); has(await kb('kRules').innerText(), /Press a key/, 'still waiting');
    await p.keyboard.press('Alt+a'); has(await note(), /Alt\+A is the key of .Ask coach/, 'the other key is refused');
    await p.keyboard.down('Control'); await p.keyboard.down('Shift'); has(await kb('kRules').innerText(), /Press a key/, 'modifiers alone are not a key'); await p.keyboard.press('F2'); await p.keyboard.up('Shift'); await p.keyboard.up('Control');
    has(await kb('kRules').innerText(), /^Ctrl\+Shift\+F2$/, 'a combination is taken'); ok((await pref('kRules')) === 'Ctrl+Shift+F2' && (await note()) === '', 'and kept');
    await kb('kRules').click(); await p.keyboard.press('Alt+q'); has(await kb('kRules').innerText(), /^Alt\+Q$/, 'changed again');
    await kb('kAsk').click(); await p.keyboard.press('c'); has(await kb('kAsk').innerText(), /^C$/, 'a bare letter is allowed');
    await p.locator('#optdlg-close').click(); await newBot(p, { size: 5 }); await play(p, [12]); ok(await zen(), 'zen mode');
    has(await p.locator('#zen-rules').innerText(), /^What the rules did \(Alt\+Q\)$/, 'the button names the new key');
    await p.keyboard.press('Alt+w'); ok(!(await p.locator('#fired').isVisible()), 'the old key does nothing'); await p.keyboard.press('Alt+q'); ok(await p.locator('#fired').isVisible(), 'the new key shows the banner');
    await p.reload(); await until(async () => /Turn \d/.test(await msg(p)), 'the page back'); await play(p, [6]); has(await p.locator('#zen-rules').innerText(), /\(Alt\+Q\)$/, 'the key is kept over a reload');
    await p.keyboard.press('Escape'); await p.locator('#opt-open').click(); await p.locator('#keys-reset').click();
    ok((await kb('kRules').innerText()) === 'Alt+W' && (await kb('kAsk').innerText()) === 'Alt+A' && (await pref('kRules')) === 'Alt+W', 'Defaults puts both back');
  },
  'zen mode with a clock: the time left stays, in larger figures than the buttons, next to the board: the opponent level with its top, the user level with its bottom, each named': async (t) => {
    const p = await open(t, { zen: true }); await p.setViewportSize({ width: 1600, height: 900 }); await newBot(p, { size: 5, clock: '3+5' });
    const bx = async (q, id) => q.locator(id).boundingBox(), zc = p.locator('#zenclock');
    ok(!(await zc.isVisible()), 'not on the whole page');
    await play(p, [12]); ok(await p.evaluate(() => document.body.classList.contains('zen')), 'zen mode');
    ok(await zc.isVisible(), 'the clock'); has(await p.locator('#zc-my').innerText(), /^[23]:\d\d$/, 'the time left');
    has(await p.locator('#zn-my').innerText(), /^You$/, 'named'); has(await p.locator('#zn-op').innerText(), /^mc26$/, 'and the bot named above it');
    has(await p.locator('#zc-op').innerText(), /^[23]:\d\d$/, 'with its clock');
    const spans = async (W, H) => { const b = await bx(p, '#board'), o = await bx(p, '#zc-op'), m = await bx(p, '#zc-my'), r = await bx(p, '#zen-rules'), x = await bx(p, '#zen-exit');
      return o.x >= b.x + b.width && o.x - (b.x + b.width) < 30 && Math.abs(o.y - b.y) < 12 && Math.abs(m.y + m.height - (b.y + b.height)) < 4 && m.x - (b.x + b.width) < 30 &&
        o.y + o.height <= r.y && m.y >= x.y + x.height && m.x + m.width <= W; };
    ok(await spans(1600, 900), 'right next to the board: the bot level with its top, the user level with its bottom, the buttons between');
    ok((await bx(p, '#zc-my')).height > (await bx(p, '#zen-exit')).height + 8, 'in larger figures than the buttons');
    await p.setViewportSize({ width: 1300, height: 1000 });
    await until(async () => spans(1300, 1000), 'less room at the right: the same');
    await p.setViewportSize({ width: 420, height: 800 });
    await until(async () => { const b = await bx(p, '#board'), c = await bx(p, '#zenclock'), x = await bx(p, '#zen-exit'), r = await bx(p, '#zen-rules'); return c.y >= b.y + b.height && Math.abs(c.x - b.x) < 2 && c.y + c.height <= 800 && r.y >= b.y + b.height && r.x >= 0 && x.x + x.width <= 420 && (r.x >= c.x + c.width || r.y >= c.y + c.height); },
      'a narrow window: under the board at its left end, clear of the buttons');
    await p.keyboard.press('Escape'); ok(!(await zc.isVisible()) && (await p.locator('#clk-b').isVisible()), 'Esc: the page is back, with its own clock');
    await p.setViewportSize({ width: 1600, height: 900 }); await play(p, [6, 18]); ok(await p.evaluate(() => document.body.classList.contains('zen') && !document.body.classList.contains('focus')), 'a click on the board: zen mode again');
    ok(await spans(1600, 900), 'back in zen mode from the layout of a game in progress: both clocks in place'); await p.keyboard.press('Escape');
    const { pair, click } = require('./lib.cjs'), H = await open(t, { zen: true }), G = await open(t, { zen: true }); await H.setViewportSize({ width: 1600, height: 900 }); await pair(H, G, { size: 5, clock: '3+5' });
    await click(H, 12); await until(async () => H.locator('#zenclock').isVisible(), 'online: zen mode with the clocks');
    await until(async () => /^\d:\d\d$/.test(await H.locator('#zc-op').innerText()) && /^\d:\d\d$/.test(await H.locator('#zc-my').innerText()), 'two clocks');
    const o = await bx(H, '#zc-op'), m = await bx(H, '#zc-my'), b = await bx(H, '#board'), on = await bx(H, '#zn-op');
    ok(Math.abs(o.y - b.y) < 4 && Math.abs(m.y + m.height - (b.y + b.height)) < 4 && Math.abs(m.height - o.height) < 1, 'the opponent\'s level with the top of the board, the user\'s, of the same size, with its bottom');
    ok(on.x > o.x + o.width && (await H.locator('#zn-op').innerText()) !== 'You' && (await H.locator('#zn-my').innerText()) === 'You', 'each named at its right');
  },
  'the fresh game the page puts up by itself keeps the whole page: zen mode begins only in a game started from New game or resumed': async (t) => {
    const p = await open(t, { zen: true, init: () => { try { if (!localStorage.getItem('sgo-arena-v1')) localStorage.setItem('sgo-arena-v1', JSON.stringify({ prefs: { opp: 'mc26', size: 5, zen: true, pv: 3 } })); } catch (e) {} } });
    const zen = () => p.evaluate(() => document.body.classList.contains('zen')), back = async () => { await p.reload(); await until(async () => /Turn \d/.test(await msg(p)), 'the page back'); };
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('sgo-arena-v1')).prefs.zen === true), 'the option is on');
    ok((await rows(p)) === 0, 'a fresh game on arrival');
    await back(); ok(!(await zen()) && (await rows(p)) === 0, 'a reload before any turn: still the page\'s own game'); await play(p, [12]); ok(!(await zen()) && (await rows(p)) === 1, 'still the whole page');
    await back(); ok((await rows(p)) === 1, 'the game is back after a reload'); await play(p, [6]); ok((await zen()) && (await rows(p)) === 2, 'a game resumed: zen mode');
    await p.keyboard.press('Escape'); await newBot(p, { size: 5 }); await play(p, [12]); ok((await zen()) && (await rows(p)) === 1, 'a game from New game: zen mode');
    await back(); ok(!(await zen()) && (await rows(p)) === 1, 'after a reload the page shows whole, with the game'); await play(p, [6]); ok(await zen(), 'and the next click brings zen mode back');
    await p.keyboard.press('Escape'); await newBot(p, { size: 5 }); await back(); ok((await rows(p)) === 0, 'New game, then a reload before any turn');
    await play(p, [12]); ok(await zen(), 'still a game the user started: zen mode');
    await p.keyboard.press('Escape'); await p.locator('#resign').click(); await p.locator('#resign').click(); await until(async () => /you resigned/.test(await msg(p)), 'the game given up');
    await p.reload(); await until(async () => /Turn 1/.test(await msg(p)), 'a fresh game after the reload'); ok((await rows(p)) === 0, 'no turns'); await play(p, [12]); ok(!(await zen()) && (await rows(p)) === 1, 'nothing to resume: the page puts a game up, without zen mode');
  },
  'the footer: the source link everywhere; the Donate button on the site, with a choice of currency, and not inside the Android app': async (t) => {
    const p = await open(t, { ctx: { timezoneId: 'Europe/Berlin', locale: 'en-US' } });
    has(await p.locator('.foot').innerText(), /free and open source/, 'the line'); has(await p.locator('.foot a').getAttribute('href'), /^https:\/\/github\.com\/\w+\/\w+$/, 'the repository');
    await p.locator('#donate-open').click();
    const go = (x) => x.locator('#don-go').getAttribute('href'), cur = (c) => p.locator('#don-cur [data-cur="' + c + '"]'), USD = /^https:\/\/www\.paypal\.com\/donate\/\?hosted_button_id=EWNX83CMA5RZU$/, MXN = /^https:\/\/www\.paypal\.com\/donate\/\?hosted_button_id=WDGQAJ5A8H4WG$/;
    has(await go(p), USD, 'PayPal\'s donation page, in US dollars at first'); ok(await p.locator('#don-go').isVisible(), 'the way there');
    ok((await cur('USD').getAttribute('aria-checked')) === 'true' && (await cur('MXN').getAttribute('aria-checked')) === 'false', 'US dollars chosen');
    has(await cur('MXN').innerText(), /^Mexican pesos \(recommended\)$/, 'pesos are recommended'); has(await p.locator('#donatedlg').innerText(), /Pesos are recommended: the account is in Mexico/, 'and why');
    await cur('MXN').click(); has(await go(p), MXN, 'Mexican pesos: the other button of PayPal'); ok((await cur('MXN').getAttribute('aria-checked')) === 'true' && (await cur('USD').getAttribute('aria-checked')) === 'false', 'pesos chosen');
    await cur('USD').click(); has(await go(p), USD, 'and back');
    has(await p.locator('#don-note').innerText(), /one time, monthly or yearly/, 'how often'); has(await p.locator('#don-note').innerText(), /cancelled at any time in your PayPal account/, 'and how a monthly donation is stopped');
    const btc = await p.locator('#don-btc-addr').innerText(), sum = (a) => { const CH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l', G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3], i = a.lastIndexOf('1'), hrp = a.slice(0, i); let c = 1; // the address's own checksum (BIP 173)
      for (const d of [...hrp].map((x) => x.charCodeAt(0) >> 5).concat([0], [...hrp].map((x) => x.charCodeAt(0) & 31), [...a.slice(i + 1)].map((x) => CH.indexOf(x)))) { const b = c >>> 25; c = ((c & 0x1ffffff) << 5) ^ d; for (let j = 0; j < 5; j++) if ((b >> j) & 1) c ^= G[j]; } return c; };
    const clabe = await p.locator('#don-clabe').innerText(), chk = (c) => (10 - [...c.slice(0, 17)].reduce((s, d, i) => s + (+d * [3, 7, 1][i % 3]) % 10, 0) % 10) % 10; // the CLABE's own check digit
    has(clabe, /^\d{18}$/, 'a CLABE'); ok(chk(clabe) === +clabe[17], 'whose check digit holds: no digit of it was mistyped'); ok(chk('012090015042432264') !== 4, 'and the check catches a wrong digit');
    has(await p.locator('#don-bank').innerText(), /To \S+ \S+, in Mexican pesos/, 'the holder\'s name'); ok(await p.locator('#don-clabe-copy').isVisible(), 'a button to copy it');
    has(btc, /^bc1q[02-9ac-hj-np-z]{38}$/, 'a Bitcoin address'); ok(sum(btc) === 1, 'whose checksum holds: no character of it was mistyped'); ok((await p.locator('#don-btc-qr svg path').count()) === 1, 'its QR code');
    const m = await open(t, { ctx: { timezoneId: 'America/Mexico_City', locale: 'en-US' } }); await m.locator('#donate-open').click(); has(await go(m), MXN, 'a visitor on Mexican time: pesos at first');
    const s = await open(t, { ctx: { timezoneId: 'Europe/Berlin', locale: 'es-MX' } }); await s.locator('#donate-open').click(); has(await go(s), MXN, 'a browser set to Mexican Spanish: pesos at first');
    const q = await open(t, { init: "Object.defineProperty(document, 'referrer', { get: function () { return 'android-app://io.github.yashamon.sgo/'; } });" });
    ok(await q.locator('.foot a').isVisible(), 'the source line in the app too'); ok(!(await q.locator('#donate-open').isVisible()), 'no Donate button in the app');
    ok(await q.evaluate(() => sessionStorage.getItem('sgo-app') === '1'), 'remembered for the tab');
  },
  'the paper\'s rules only: no choice of rule, no hidden flag; a record of another rule is refused, one without a rule loads': async (t) => {
    const p = await open(t, { clipboard: true });
    await p.locator('#new-open').click(); ok((await p.locator('#rule-field').count()) === 0, 'no choice of rule in New game'); await p.locator('#newdlg-close').click();
    await p.evaluate(() => { const t = document.getElementById('arena-title'); for (let i = 0; i < 6; i++) t.click(); }); await sleep(300); // (what once showed the other rules)
    await p.keyboard.press('Escape'); await sleep(200); await p.locator('#new-open').click();
    ok((await p.locator('#rule-field').count()) === 0 && (await p.locator('#newdlg').innerText()).search(/\brule [ABD]\b/i) < 0, 'quick clicks on the title bring no choice of rule'); await p.locator('#newdlg-close').click();
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill('SGo 5x5, rule A. Black: you. White: mc26.\n1 C3 B2'); await p.locator('#loadgo').click();
    has(await p.locator('#loaderr').innerText(), /rule A, a variant of the paper that the game does not play/, 'rule A refused');
    await p.locator('#loadtext').fill('SGo 5x5. Black: you. White: mc26.\n1 C3 B2\n2 B4 D2'); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'a record without a rule loads');
    const rec = await record(p);
    has(rec, /Turn, Black, White:[\s\S]*C3/, 'its copy holds the turns'); ok(!/rule/i.test(rec), 'and names no rule: ' + rec.slice(0, 80));
  },
  'saved games and the game in progress are read from storage as text: markup in them is shown, not run; a game that cannot be read is left out': async (t) => {
    // a saved game whose fields carry markup, and a game in progress whose fields are of the wrong kind
    const p = await open(t, { init: () => { try {
      if (localStorage.getItem('sgo-arena-games-v1')) return;
      const bad = '"><img src=x onerror="window.__xss=1">';
      localStorage.setItem('sgo-arena-games-v1', JSON.stringify([{ id: 'x1' + bad, v: 1, rule: 'D', size: 5, opp: 'mc26' + bad, userColor: 1, moves: [12, 7], turns: '<b>1</b>', ended: false, reason: '', margin: 0, created: 1, updated: 2, tc: '3+5' + bad, localOnly: true },
        { id: 'broken', rule: 'D', moves: 'none' }, null, 7]));
      localStorage.setItem('sgo-arena-v1', JSON.stringify({ prefs: { zen: false }, game: { rule: 'D', opp: 'mc26', userColor: 1, history: [[12, 7]], ended: true, live: false, rv: 1, sid: { a: 1 }, size: 5, resumes: 'x', agreed: { dead: 5 }, clock: 3, time: 'x' } }));
    } catch (e) {} } });
    has(await msg(p), /Loaded record|Replay/, 'the page starts, with the game on view');
    ok((await p.locator('#glist li').count()) === 1, 'one saved game is listed: the entries that are no games are left out');
    has(await p.locator('#glist').innerText(), /mc26"><img/, 'its fields show as text');
    ok((await p.locator('#glist img').count()) === 0 && !(await p.evaluate(() => window.__xss)), 'no markup of a saved game reaches the page');
    await p.locator('#glist button[data-act="review"]').click(); await until(async () => (await rows(p)) === 1, 'the saved game opens');
  },
  'the board\'s keys are bare keys: a combination is never a move': async (t) => {
    const p = await open(t); await newBot(p, { size: 5, bot: 'random' });
    await p.locator('#board').focus(); await p.keyboard.press('Alt+p'); await p.keyboard.press('Alt+Enter'); await sleep(500);
    ok((await rows(p)) === 0 && !/passed|waiting/i.test(await msg(p)), 'Alt+P does not pass, Alt+Enter does not play: ' + (await msg(p)));
    await p.keyboard.press('p'); await until(async () => (await rows(p)) === 1, 'P passes');
  },
  'the rules sheet opens with its diagrams, the citation closed': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await sleep(600);
    ok((await p.locator('#sheet-body svg').count()) >= 12, 'the diagrams'); ok((await p.locator('#sheet .cite.open').count()) === 0, 'the citation is closed');
  },
  'the rules sheet: clicks on a live example while its turn lands are ignored, and the turn plays out once': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await sleep(600);
    const ex = p.locator('.ex[data-ex="p_cascade"]'), b = ex.locator('.exboard'), mv = () => ex.locator('.exmove').innerText();
    await b.scrollIntoViewIfNeeded(); has(await mv(), /Click the board to play turn 1 \(of 4\)/, 'turn 1 waits');
    // how often a turn began to land: the board is marked busy each time
    await b.evaluate((el) => { window.__starts = 0; new MutationObserver((ms) => { for (const m of ms) if (el.getAttribute('aria-busy') === 'true' && m.oldValue !== 'true') window.__starts++; }).observe(el, { attributes: true, attributeFilter: ['aria-busy'], attributeOldValue: true }); });
    for (let i = 0; i < 4; i++) { await b.click(); await sleep(220); } // four clicks while the turn lands (about a second)
    await until(async () => /Click the board for turn 2/.test(await mv()), 'turn 1 has played', 4000);
    ok((await p.evaluate(() => window.__starts)) === 1, 'once, from the first click: the others did not start it again (' + (await p.evaluate(() => window.__starts)) + ' starts)');
    has(await b.getAttribute('aria-label'), /^Turn 2: .*Play the turn\.$/, 'the board\'s label says what a click does now');
    await sleep(1500); has(await mv(), /Click the board for turn 2/, 'and no click was kept for later');
    await b.click(); await until(async () => /Click the board for turn 3/.test(await mv()), 'the next click plays turn 2', 4000);
  },
};
