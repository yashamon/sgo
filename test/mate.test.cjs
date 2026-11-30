// Checkmate (rule 6.4): after every turn the site makes each player's count; one that wins ends the game.
const { ok, has, until, open, msg, rows, board, click, sandbox, record } = require('./lib.cjs');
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
    has(await p.locator('#score').innerText(), /15 : 10/, 'the area shown is the count\'s');
    ok(await p.locator('#fired').isVisible(), 'the banner');
    has(await p.locator('#fired-list').innerText(), /6\.4[\s\S]*Checkmate: by Black’s count, Black wins, 15 : 10/, 'its line for rule 6.4');
    const terr = await p.evaluate(() => document.querySelectorAll('#board rect.terr.k2').length);
    ok(terr === 10, 'the two rows above are marked White\'s: ' + terr);
    ok(!(await p.locator('#pass').isEnabled()) || /Game over/.test(await msg(p)), 'no more moves');
    const rec = await record(p);
    has(rec, /^SGo 5x5, with checkmate\./, 'the record names the rule'); has(rec, /\nResult: B\+5, checkmate by Black\.$/, 'and the result');
    // the record comes back, ended the same way; without the rule's name the same turns are a game that goes on
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record loaded');
    has(await msg(p), /after turn 11 of 11/, 'all its turns, on view at the end');
    has(await p.locator('#fired-list').innerText(), /Checkmate/, 'its last turn is the checkmate');
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec.replace(', with checkmate', '')); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record without the rule loaded');
    ok(!(await p.locator('#fired').isVisible()) || !/Checkmate/.test(await p.locator('#fired-list').innerText()), 'an old record: no checkmate in the banner');
    ok(!/checkmate/.test(await msg(p)) && !/15 : 10/.test(await p.locator('#score').innerText()), 'nor in the message or the area: ' + (await p.locator('#score').innerText()));
  },
  'the suicide clause (rule 2.2, the site\'s): both choose White\'s last eye; Black\'s stone is placed and captures': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    async function turn(b, w) { const r = await rows(p); await click(p, pt(5, b)); if (w === 'pass') await p.locator('#pass').click(); else await click(p, pt(5, w)); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' ' + w); }
    await turn('A3', 'A2'); await turn('B3', 'B2'); await turn('C2', 'B1'); await turn('C1', 'pass');
    await turn('A1', 'A1');
    const b = (await board(p)).occ;
    ok(b[pt(5, 'A1')] === '1' && !(pt(5, 'A2') in b) && !(pt(5, 'B2') in b) && !(pt(5, 'B1') in b), 'a black stone on A1, White\'s three stones captured: ' + JSON.stringify(b));
    has(await p.locator('#fired-list').innerText(), /2\.2[\s\S]*Both played A1\. A white stone there would be a suicide[\s\S]*suicide clause, a black stone is placed/, 'the banner names the clause');
    const rec = await record(p);
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec.replace(', with checkmate', '')); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record without the site\'s rules');
    ok((await board(p)).occ[pt(5, 'A1')] === '3', 'by the paper\'s rules the same turn gives a q-stone (2.2a)');
  },
  'the rules sheet has rule 6.4, and the banner\'s number opens it': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    for (const c of BUILD) await alone(p, c);
    await until(async () => /checkmate/.test(await msg(p)), 'the checkmate');
    await p.locator('#fired-list button.rn[data-rule="6.4"]').click();
    await until(async () => p.locator('#r-6\\.4').isVisible(), 'the rules sheet at 6.4');
    has(await p.locator('#r-6\\.4').innerText(), /6\.4 Checkmate\. This rule is the site’s/, 'the rule');
  }
};
