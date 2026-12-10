// Checkmate (rule 6.4): after every turn the site makes each player's count; one that wins ends the game.
const { ok, has, until, sleep, open, msg, rows, board, click, sandbox, record } = require('./lib.cjs');
const COLS = 'ABCDEFGHJKLMNOPQRST', pt = (n, c) => (+c.slice(1) - 1) * n + COLS.indexOf(c[0]);
// Black's move, White passing
async function alone(p, b) { const r = await rows(p); await click(p, pt(5, b)); await p.locator('#pass').click(); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' / pass'); }
// Black builds two rows and B1 on 5x5: alive with the eyes A1 and C1-E1; the two rows above are White's to live in
const BUILD = ['A3', 'B3', 'C3', 'D3', 'E3', 'A2', 'B2', 'C2', 'D2', 'E2', 'B1'];
module.exports = {
  'the sandbox: a checkmate ends the game, by its count; the banner says why; the record says so and loads back': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    for (const c of BUILD.slice(0, -1)) { await alone(p, c); ok(!/Game over/.test(await msg(p)), 'no checkmate after ' + c); }
    await alone(p, 'B1');
    await until(async () => /Game over/.test(await msg(p)), 'the game is over');
    has(await msg(p), /Game over · Black wins by 5 \(checkmate\)/, 'Black wins by his count: 15 against White\'s 10');
    ok(await p.locator('#fired').isVisible(), 'the banner');
    has(await p.locator('#fired-list').innerText(), /6\.4[\s\S]*Checkmate: White could not win even if Black passed from now on, with White’s stones that Black alone could capture taken off\. By Black’s count, Black wins, 15 : 10/, 'its line for rule 6.4');
    const terr = await p.evaluate(() => document.querySelectorAll('#board rect.terr.k2').length);
    ok(terr === 10, 'the two rows above are marked White\'s: ' + terr);
    ok(!(await p.locator('#pass').isEnabled()) && /Game over/.test(await msg(p)), 'no more moves: Pass is off');
    { const r0 = await rows(p); await click(p, 24); await sleep(300); ok((await rows(p)) === r0, 'and a click on the board plays nothing'); }
    const rec = await record(p);
    has(rec, /^SGo 5x5, with checkmate, decoherence, two pseudo passes to end and simplified captures\./, 'the record names the rules'); has(rec, /\nResult: B\+5, checkmate by Black\.$/, 'and the result');
    // the record comes back, ended the same way; without the rule's name the same turns are a game that goes on
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record loaded');
    has(await msg(p), /after turn 11 of 11/, 'all its turns, on view at the end');
    has(await p.locator('#fired-list').innerText(), /Checkmate/, 'its last turn is the checkmate');
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec.replace(', with checkmate, decoherence, two pseudo passes to end and simplified captures', '')); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record without the rule loaded');
    ok(!(await p.locator('#fired').isVisible()) || !/Checkmate/.test(await p.locator('#fired-list').innerText()), 'an old record: no checkmate in the banner');
    ok(!/checkmate/.test(await msg(p)), 'nor in the message');
  },
  'the banner: a move that took the last liberty of a group that is not captured says why': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    async function turn(b, w) { const r = await rows(p); await click(p, pt(5, b)); if (w === 'pass') await p.locator('#pass').click(); else await click(p, pt(5, w)); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' ' + w); }
    await turn('A5', 'A5'); await turn('E5', 'E5'); await turn('B4', 'B5'); await turn('D5', 'D4'); await turn('C4', 'C5');
    const b = (await board(p)).occ;
    ok(b[pt(5, 'B5')] === '2' && b[pt(5, 'C5')] === '2' && !(pt(5, 'D5') in b), 'White C5 B5 stay, Black D5 is captured: ' + JSON.stringify(b));
    has(await p.locator('#fired-list').innerText(), /4\.3[\s\S]*Black D5 captured by a suicidal capture[\s\S]*4\.1\s*Black’s C4 took the last liberty of White C5 B5, which is not captured: the black stone D5 next to it is trapped by White on this turn \(4\.1 does not apply\), and it holds C5, placed this turn \(4\.3 does not apply\)\. After the captures of this turn it has the liberty D5\./, 'the banner says why C4 captured nothing');
  },
  'the suicide clause (rule 5.1): both choose White\'s last eye; Black\'s stone is placed and captures': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    async function turn(b, w) { const r = await rows(p); await click(p, pt(5, b)); if (w === 'pass') await p.locator('#pass').click(); else await click(p, pt(5, w)); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' ' + w); }
    await turn('A3', 'A2'); await turn('B3', 'B2'); await turn('C2', 'B1'); await turn('C1', 'pass');
    await turn('A1', 'A1');
    const b = (await board(p)).occ;
    ok(b[pt(5, 'A1')] === '1' && !(pt(5, 'A2') in b) && !(pt(5, 'B2') in b) && !(pt(5, 'B1') in b), 'a black stone on A1, White\'s three stones captured: ' + JSON.stringify(b));
    has(await p.locator('#fired-list').innerText(), /5\.1[\s\S]*Both played A1\. A white stone there would be a suicide, and a black stone would not, so the stone there is black/, 'the banner names the clause');
    const rec = await record(p);
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec.replace(', with checkmate, decoherence, two pseudo passes to end and simplified captures', '')); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record without the site\'s rules');
    ok((await board(p)).occ[pt(5, 'A1')] === '3', 'by the paper\'s rules the same turn gives a q-stone (2.2a)');
  },
  'the rules sheet: its terms show their definitions on hover, link to the rule, and not where they are defined; the banner too': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-4\\.3').isVisible(), 'the rules sheet');
    const n = await p.locator('#sheet-body .gl').count(); ok(n > 100, 'many terms are linked: ' + n);
    ok(await p.locator('#r-4\\.3 .gl[data-gl="qgroup"]').count() >= 1, 'q-group in 4.3');
    ok(await p.locator('#r-2\\.2 .gl[data-gl="suicide"]').count() >= 1 && (await p.locator('#r-5\\.1 .gl[data-gl="suicide"]').count()) === 0, 'suicide: linked in 2.2, defined in 5.1');
    ok((await p.locator('#r-3\\.1 .gl[data-gl="group"], #r-3\\.1 .gl[data-gl="qgroup"], #r-3\\.1 .gl[data-gl="liberty"]').count()) === 0, 'no link where 3.1 defines group, q-group, liberty');
    ok((await p.locator('#r-6\\.2 .gl[data-gl="region"]').count()) === 0 && (await p.locator('#r-6\\.4 .gl[data-gl="region"]').count()) === 0, 'region: not in 6.2, which defines it, nor in 6.4, which speaks of zones');
    const q = p.locator('#r-4\\.3 .gl[data-gl="qgroup"]').first(); await q.hover();
    await until(async () => p.locator('.rulepop').isVisible(), 'the popup');
    has(await p.locator('.rulepop').innerText(), /q-stones joined by a path of neighboring q-stones[\s\S]*Defined in rule 3\.1/, 'its definition, and where');
    await q.click(); await until(async () => (await p.locator('#r-3\\.1').getAttribute('class')).includes('hit'), 'the click goes to 3.1');
    await p.locator('#sheet-close').click(); await sandbox(p, 5);
    for (const c of BUILD) await alone(p, c);
    await until(async () => /checkmate/.test(await msg(p)), 'the checkmate');
    ok(await p.locator('#fired-list .gl[data-gl="zone"]').count() >= 1 && await p.locator('#fired-list .gl[data-gl="alive"]').count() >= 1, 'the banner\'s line links zone and alive');
  },
  'the rules sheet: 2.2a\'s example is an atari: both play C4, the last liberty of C3; the q-stone takes C3 and turns black. The blocking q-stone has its own example under the note after 4.3': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-2\\.2a').isVisible(), 'the rules sheet');
    has(await p.locator('#r-2\\.2a').innerText(), /^2\.2a A trapping conflict gives a q-stone\. A conflict is trapping when/, 'the rule');
    has(await p.locator('#r-2\\.2').innerText(), /in decreasing priority: 2\.2a, 2\.2b and 2\.2c\. A suicide can change this \(5\.1\)\.$/, '2.2 names the order, and that 5.1 can change it'); has(await p.locator('#r-5\\.1').innerText(), /^5\.1 Suicide\. White’s move to a point p is a suicide when a white stone at p would trap no black group, and its group would have no liberty\. If the move is not a conflict, that group is trapped on this turn, and 4\.1 decides it\. If both players move to p, White’s move is a suicide, and Black’s move there is no suicide, the turn is resolved as if White had passed\. Likewise with the colors swapped\.$/, '5.1 carries the clause');
    for (const [key, re] of [['e22a', /2\.2a[\s\S]*Both played C4\.[\s\S]*q-stone is placed[\s\S]*White C3 captured[\s\S]*C4 turns black/], ['eqblock', /2\.2a[\s\S]*Both played E1\.[\s\S]*q-stone is placed/]]) {
      const ex = p.locator('.ex[data-ex="' + key + '"]'), b = ex.locator('.exboard'); await b.scrollIntoViewIfNeeded(); await b.click();
      await until(async () => /Click the board to play it again/.test(await ex.locator('.exmove').innerText()), 'the turn of ' + key + ' has played', 5000);
      has(await ex.locator('.fired-list').innerText(), re, 'what ' + key + ' shows'); await p.keyboard.press('Escape'); await sleep(200);
    }
  },
  'the rules sheet: the clause\'s example (2.2) plays enlarged; Esc, Close or a click beside it puts it back; 4.3 captures a white group': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-2\\.2').isVisible(), 'the rules sheet');
    const ex = p.locator('.ex[data-ex="e22s"]'), b = ex.locator('.exboard');
    await b.scrollIntoViewIfNeeded(); const w0 = (await b.boundingBox()).width;
    await b.click(); await until(async () => p.locator('#exzoom').isVisible(), 'the example enlarged');
    has(await p.locator('#exzoom-title').innerText(), /^Rule 5\.1, example$/, 'its title names the rule');
    const w1 = (await ex.locator('.mini').boundingBox()).width; ok(w1 > 1.8 * w0, 'the board is larger: ' + w0 + ' -> ' + w1);
    await until(async () => /Click the board to play it again/.test(await ex.locator('.exmove').innerText()), 'the turn has played', 5000);
    has(await ex.locator('.fired-list').innerText(), /5\.1[\s\S]*Both played A1\. A white stone there would be a suicide, and a black stone would not, so the stone there is black[\s\S]*4\.3[\s\S]*White (A2|B1) captured by a suicidal capture[\s\S]*White (B1|A2) captured/, 'the clause places a black stone; both white stones come off');
    await p.keyboard.press('Escape'); await until(async () => !(await p.locator('#exzoom').isVisible()), 'Esc closes the enlarged example');
    ok(await p.locator('#sheet').evaluate((d) => d.open), 'and not the sheet');
    ok(await p.locator('#sheet-body > .ex[data-ex="e22s"], #sheet-body .ex[data-ex="e22s"]:not(.zoomed)').count() === 1 && (await p.locator('.ex-ph').count()) === 0, 'the example is back in its place');
    await b.click(); await until(async () => p.locator('#exzoom').isVisible(), 'enlarged again');
    await p.mouse.click(5, 5); await until(async () => !(await p.locator('#exzoom').isVisible()), 'a click beside it closes it');
    ok(await p.locator('#sheet').evaluate((d) => d.open), 'the sheet stays open');
    const e45 = p.locator('.ex[data-ex="e45"]'); await e45.locator('.exboard').scrollIntoViewIfNeeded(); await e45.locator('.exboard').click();
    await until(async () => /play it again/.test(await e45.locator('.exmove').innerText()), 'the 4.3 example has played', 5000);
    has(await e45.locator('.fired-list').innerText(), /4\.3[\s\S]*White A1 B1 A2 captured by a suicidal capture/, 'the 4.3 example captures a white group, as the rule says');
    await e45.locator('.fired-list button.rn[data-rule="4.3"]').click();
    await until(async () => !(await p.locator('#exzoom').isVisible()) && (await p.locator('#r-4\\.3').getAttribute('class')).includes('hit'), 'its rule number goes to 4.3, the example put back');
    await p.locator('.exzoom-close').count().then((c) => ok(c === 1, 'one popup'));
  },
  'the rules sheet: 5.1\'s example: White plays the last liberty his two stones share, a suicide; 4.1 captures them': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-5\\.1').isVisible(), 'the rules sheet');
    const ex = p.locator('.ex[data-ex="e45a"]'); await ex.locator('.exboard').scrollIntoViewIfNeeded();
    has(await ex.locator('.exmove').innerText(), /Turn 4: Black pass, White A1/, 'the move');
    await ex.locator('.exboard').click(); await until(async () => p.locator('#exzoom').isVisible(), 'enlarged');
    has(await p.locator('#exzoom-title').innerText(), /^Rule 5\.1, example$/, 'its title');
    await until(async () => /play it again/.test(await ex.locator('.exmove').innerText()), 'the turn has played', 5000);
    has(await ex.locator('.fired-list').innerText(), /^4\.1\s+White (A1|A2|B1) (A1|A2|B1) (A1|A2|B1) captured: trapped on this turn/, 'one group of three, captured by 4.1');
  },
  'the rules sheet: 5.6\'s example: the q-stone walled in by black stones that have liberties turns black (decoherence)': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-5\\.6').isVisible(), 'the rules sheet');
    has(await p.locator('#r-5\\.6').innerText(), /^5\.6\s*Decoherence\. At the end of the turn, take a trapped q-group\./, 'the rule opens with what it does');
    const ex = p.locator('.ex[data-ex="e55"]'); await ex.locator('.exboard').scrollIntoViewIfNeeded();
    has(await ex.locator('.exmove').innerText(), /Turn 5: Black C4, White pass/, 'the move');
    await ex.locator('.exboard').click(); await until(async () => p.locator('#exzoom').isVisible(), 'enlarged');
    await until(async () => /play it again/.test(await ex.locator('.exmove').innerText()), 'the turn has played', 5000);
    has(await ex.locator('.fired-list').innerText(), /^5\.6\s+The q-stone C3 turns black: trapped, next to black stones only, none of them trapped\./, 'the q-stone turns black by 5.6');
  },
  'the rules sheet has rule 6.4, and the banner\'s number opens it': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    for (const c of BUILD) await alone(p, c);
    await until(async () => /checkmate/.test(await msg(p)), 'the checkmate');
    await p.locator('#fired-open').click(); await p.locator('#fired-list button.rn[data-rule="6.4"]').click(); // (the line opens the banner)
    await until(async () => p.locator('#r-6\\.4').isVisible(), 'the rules sheet at 6.4');
    has(await p.locator('#r-6\\.4').innerText(), /^6\.4\s*Checkmate\. Call one player the attacker and the other the defender\. Suppose the attacker passes on every turn from now on, and the defender plays on alone, in any way\. When the defender stops, his stones that the attacker, playing alone, could capture come off, and the areas are counted as in 6\.2\. The defender is checkmated when the attacker’s area is then the larger, however the defender played\./, 'the rule says what Lean proves');
    ok((await p.locator('#r-6\\.4 a[href="https://github.com/yashamon/sgo/blob/main/docs/checkmate.md"]').count()) === 1, 'the count and its proof: a link to docs/checkmate.md');
    ok((await p.locator('#r-6\\.4a, #r-6\\.4b, #r-6\\.4c, #r-6\\.4d').count()) === 0, 'not in the sheet');
    ok((await p.locator('#fired-list .gl[data-gl="openzone"]').count()) >= 1 && (await p.locator('#fired-list .gl[data-gl="alive"]').count()) >= 1, 'the banner\'s terms of the count keep their definitions');
  }
};
