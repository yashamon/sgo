// Checkmate (rule 6.4): after every turn the site makes each player's count; one that wins ends the game.
const { ok, has, until, sleep, open, msg, rows, board, click, sandbox, record } = require('./lib.cjs');
const COLS = 'ABCDEFGHJKLMNOPQRST', pt = (n, c) => (+c.slice(1) - 1) * n + COLS.indexOf(c[0]);
// Black's move, White passing
async function alone(p, b) { const r = await rows(p); await click(p, pt(5, b)); await p.locator('#pass').click(); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' / pass'); }
// Black builds two rows and B1 on 5x5: alive with the eyes A1 and C1-E1; the two rows above are White's to live in
const BUILD = ['A3', 'B3', 'C3', 'D3', 'E3', 'A2', 'B2', 'C2', 'D2', 'E2', 'B1'];
// the same turns as a game's record (a sandbox counts no checkmate): Black alone, checkmate after B1
const MATED = 'SGo 5x5, with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, new stones not blocking, the Ko clause and mutual capture.\n' + BUILD.map((c, i) => (i + 1) + ' ' + c + ' pass').join('\n');
async function loadMated(p) { await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(MATED); await p.locator('#loadgo').click(); await until(async () => /Loaded record/.test(await msg(p)) && /after turn 11 of 11/.test(await msg(p)), 'the record of the checkmate loaded'); }
module.exports = {
  'checkmate (6.4; a page that keeps the rules of older records, as the artifact does): a game ends by the count, the banner says why, the record says so and loads back. A sandbox counts none: the same turns go on, and its record says so': async (t) => {
    const p = await open(t, { init: 'window.SGO_SWITCHES = true;' }); await sandbox(p, 5);
    for (const c of BUILD) { await alone(p, c); ok(!/Game over/.test(await msg(p)), 'the sandbox: no checkmate after ' + c); }
    ok(await p.locator('#pass').isEnabled(), 'play goes on: Pass is on');
    ok(!/Checkmate/.test(await p.locator('#fired-list').innerText()), 'no checkmate in the banner');
    const srec = await record(p);
    has(srec, /^SGo 5x5, without checkmate; with decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, new stones not blocking, the Ko clause and mutual capture\./, 'the sandbox\'s record names the rules, without checkmate'); ok(!/Result:/.test(srec), 'and no result');
    // the same turns as a game: checkmate after B1
    await loadMated(p);
    has(await msg(p), /after turn 11 of 11/, 'all its turns, on view at the end');
    ok(await p.locator('#fired').isVisible(), 'the banner');
    has(await p.locator('#fired-list').innerText(), /6\.4[\s\S]*Checkmate: White could not win even if Black passed from now on, with White’s stones that Black alone could capture taken off\. By Black’s count, Black wins, 15 : 10/, 'its line for rule 6.4');
    const terr = await p.evaluate(() => document.querySelectorAll('#board rect.terr.k2').length);
    ok(terr === 10, 'the two rows above are marked White\'s: ' + terr);
    const rec = await record(p);
    has(rec, /^SGo 5x5, with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, new stones not blocking, the Ko clause and mutual capture\./, 'the record names the rules'); has(rec, /\nResult: B\+5, checkmate by Black\.$/, 'and the result');
    // the record comes back, ended the same way; the sandbox's record comes back without a checkmate; without the rule's name the same turns are a game that goes on
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record loaded');
    has(await p.locator('#fired-list').innerText(), /Checkmate/, 'its last turn is the checkmate');
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(srec + '\n12 A1 pass'); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)) && /after turn 12 of 12/.test(await msg(p)), 'the sandbox\'s record loaded, with a turn after the position of the checkmate');
    ok(!/Checkmate/.test(await p.locator('#fired-list').innerText()) && !/checkmate/.test(await msg(p)), 'no checkmate in it');
    has(await record(p), /^SGo 5x5, without checkmate; with /, 'and it stays a sandbox\'s record');
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec.replace(', with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, new stones not blocking, the Ko clause and mutual capture', '')); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record without the rule loaded');
    ok(!(await p.locator('#fired').isVisible()) || !/Checkmate/.test(await p.locator('#fired-list').innerText()), 'an old record: no checkmate in the banner');
    ok(!/checkmate/.test(await msg(p)), 'nor in the message');
    // turns that go on after a checkmate, in a game's record: read as resumed there
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec.replace(/\nResult:.*$/, '') + '\n12 A1 pass'); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)) && /after turn 12 of 12/.test(await msg(p)), 'a record that goes on after its checkmate loads');
    has(await record(p), /\n11 B1 pass\nResume\n12 A1 pass/, 'with play resumed after turn 11');
  },
  'bots in a sandbox: their own game has checkmate; they stop at it, and the sandbox goes on': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    for (const c of BUILD) await alone(p, c); // (a position where Black's count wins: the sandbox says nothing)
    ok(!/Game over/.test(await msg(p)), 'no checkmate in the sandbox');
    await p.locator('#sb-bot-b').selectOption('mc3'); await p.locator('#sb-bot-w').selectOption('mc3'); await p.locator('#sb-bots').click();
    await until(async () => /The bots stopped: /.test(await p.locator('#toast').innerText()), 'the bots stop', 60000);
    has(await p.locator('#toast').innerText(), /The bots stopped: checkmate\. Black wins by his count\. The sandbox goes on\./, 'at the checkmate of their game, after the turns before it played without the count');
    ok(!/Game over/.test(await msg(p)) && await p.locator('#pass').isEnabled(), 'the sandbox is not over');
    const r = await rows(p); await p.locator('#pass').click(); await p.locator('#pass').click(); await until(async () => (await rows(p)) === r + 1, 'and a turn is played in it');
  },
  'the banner names the rules that fired: a group trapped on the turn and free at its end gets no line; one still trapped says what blocked it': async (t) => {
    const p = await open(t); await sandbox(p, 5);
    async function turn(b, w) { const r = await rows(p); await click(p, pt(5, b)); if (w === 'pass') await p.locator('#pass').click(); else await click(p, pt(5, w)); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' ' + w); }
    await turn('A5', 'A5'); await turn('E5', 'E5'); await turn('B4', 'B5'); await turn('D5', 'D4'); await turn('C4', 'C5');
    const b = (await board(p)).occ;
    ok(b[pt(5, 'B5')] === '2' && b[pt(5, 'C5')] === '2' && !(pt(5, 'D5') in b), 'White C5 B5 stay, Black D5 is captured: ' + JSON.stringify(b));
    has(await p.locator('#fired-sum').innerText(), /what the rules did: 4\.1a · 4\.4$/, 'the line: the capture (4.1a: White\'s new C5 does not block it) and the red stone it recolors');
    { const li = await p.locator('#fired-list li').allInnerTexts(); ok(li.length === 2 && /^4\.1a\s*Black D5 captured/.test(li[0]) && /^4\.4\s*The red stone/.test(li[1]), 'two lines: White C5 B5, trapped by C4 and free again, gets none: ' + JSON.stringify(li)); }
    // mutual annihilation, in section 7: each new stone takes the other's last liberty, and neither blocks the other's capture
    await p.locator('#rules-open').click(); await until(async () => p.locator('#r-7').isVisible(), 'the rules sheet');
    const ex = p.locator('.ex[data-ex="emutual"]'); await ex.locator('.exboard').scrollIntoViewIfNeeded(); await ex.locator('.exboard').click();
    await until(async () => /play it again/.test(await ex.locator('.exmove').innerText()), 'the example has played', 5000);
    const t2 = await ex.locator('.fired-list').innerText();
    has(t2, /4\.1a\s*Black A1 captured[\s\S]*4\.1a\s*White B1 captured|4\.1a\s*White B1 captured[\s\S]*4\.1a\s*Black A1 captured/, 'both captured by 4.1a: ' + t2);
  },

  'the ban on suicide (rule 1.5): White\'s last eye is no move for White; Black\'s stone there captures. A record of level 4 keeps the suicide clause': async (t) => {
    const p = await open(t, { init: 'window.SGO_SWITCHES = true;' }); await sandbox(p, 5);
    async function turn(b, w) { const r = await rows(p); await click(p, pt(5, b)); if (w === 'pass') await p.locator('#pass').click(); else await click(p, pt(5, w)); await until(async () => (await rows(p)) === r + 1, 'the turn ' + b + ' ' + w); }
    await turn('A3', 'A2'); await turn('B3', 'B2'); await turn('C2', 'B1'); await turn('C1', 'pass');
    const r0 = await rows(p); await click(p, pt(5, 'A1')); await click(p, pt(5, 'A1'));
    await until(async () => p.locator('#toast').isVisible(), 'a toast');
    has(await p.locator('#toast').innerText(), /Suicide is not allowed \(1\.5\): a stone at A1 would trap nothing, and its group would have no liberty\./, 'it says why');
    await sleep(300); ok((await rows(p)) === r0, 'no turn is played');
    await p.locator('#pass').click(); await until(async () => (await rows(p)) === r0 + 1, 'White passes');
    const b = (await board(p)).occ;
    ok(b[pt(5, 'A1')] === '1' && !(pt(5, 'A2') in b) && !(pt(5, 'B2') in b) && !(pt(5, 'B1') in b), 'Black\'s A1 captures White\'s three stones: ' + JSON.stringify(b));
    const rec = await record(p);
    has(rec, /\n5 A1 pass(\n|$)/, 'the record holds the turn A1/pass');
    await p.locator('#loadbtn').click();
    await p.locator('#loadtext').fill(rec.replace(', simplified captures, no suicide, one stage, new stones not blocking, the Ko clause and mutual capture', ' and simplified captures').replace(/\n5 A1 pass(\n|$)/, '\n5 A1 A1$1')); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'a record of level 4 with the turn A1/A1');
    ok((await board(p)).occ[pt(5, 'A1')] === '1', 'the clause gives Black the point');
    has(await p.locator('#fired-list').innerText(), /2\.2[\s\S]*Both played A1\. A white stone there would be a suicide, and a black stone would not, so the stone there is black \(the suicide clause of the rules before the ban on suicide\)/, 'the banner names the old clause');
  },
  'the rules sheet: its terms show their definitions on hover, link to the rule, and not where they are defined; the banner too': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-4\\.3').isVisible(), 'the rules sheet');
    const n = await p.locator('#sheet-body .gl').count(); ok(n > 100, 'many terms are linked: ' + n);
    ok((await p.locator('#r-4\\.1b .gl[data-gl="bgroup"]').count()) === 1 && (await p.locator('#r-4\\.2 .gl[data-gl="trappedby"]').count()) >= 1, '4.1b reads a black group (1.2), and 4.2 a red stone trapped by White (3.3)');
    ok(await p.locator('#r-7 ~ p .gl[data-gl="suicide"]').count() >= 1 && (await p.locator('#r-1\\.5 .gl[data-gl="suicide"]').count()) === 0, 'suicide: linked in section 7, defined in 1.5');
    ok((await p.locator('#r-1\\.2 .gl[data-gl="group"], #r-3\\.1 .gl[data-gl="liberty"]').count()) === 0, 'no link where 1.2 defines group, nor where 3.1 defines liberty');
    ok((await p.locator('#r-6\\.2 .gl[data-gl="region"]').count()) === 0 && (await p.locator('#r-6\\.4 .gl[data-gl="region"]').count()) === 0, 'region: not in 6.2, which defines it, nor in 6.4, which speaks of zones');
    const q = p.locator('#r-7 ~ p .gl[data-gl="suicide"]').first(); await q.hover();
    await until(async () => p.locator('.rulepop').isVisible(), 'the popup');
    has(await p.locator('.rulepop').innerText(), /A move to a point where the player’s stone would trap no group of the other color[\s\S]*Defined in rule 1\.5/, 'its definition, and where');
    await q.click(); await until(async () => (await p.locator('#r-1\\.5').getAttribute('class')).includes('hit'), 'the click goes to 1.5');
    await p.locator('#sheet-close').click(); await loadMated(p);
    await until(async () => /Checkmate/.test(await p.locator('#fired-list').innerText()), 'the checkmate');
    ok(await p.locator('#fired-list .gl[data-gl="zone"]').count() >= 1 && await p.locator('#fired-list .gl[data-gl="alive"]').count() >= 1, 'the banner\'s line links zone and alive');
  },
  'the rules sheet: 2.2a\'s example is an atari: both play C4, the last liberty of C3; the red stone takes C3 and turns black. The red stone that keeps a group has its own example under the note in 4.2': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-2\\.2a').isVisible(), 'the rules sheet');
    has(await p.locator('#r-2\\.2a').innerText(), /^2\.2a A trapping conflict gives a red stone\. A conflict is trapping when/, 'the rule');
    has(await p.locator('#r-2\\.2').innerText(), /in decreasing priority: 2\.2a, 2\.2b and 2\.2c\.$/, '2.2 names the order'); has(await p.locator('#r-1\\.5').innerText(), /^1\.5 There is no Ko rule and no komi\. Suicide is not allowed: a player may not choose a point where his stone would trap no group of the other color, while the group of his color holding it would have no liberty \(3\.1\)\. Any other empty point may be chosen\.$/, '1.4 bans suicide');
    has(await p.locator('#r-4\\.4').innerText(), /^4\.4 All captured groups are removed at the same moment\. Then each red stone next to a removed white group[\s\S]* The above is called a capture round\.$/, '4.4: the capture round, no clause');
    for (const [key, re] of [['e22a', /2\.2a[\s\S]*Both played C4\.[\s\S]*red stone is placed[\s\S]*White C3 captured[\s\S]*C4 turns black/], ['eqblock', /2\.2a[\s\S]*Both played E1\.[\s\S]*red stone is placed/]]) {
      const ex = p.locator('.ex[data-ex="' + key + '"]'), b = ex.locator('.exboard'); await b.scrollIntoViewIfNeeded(); await b.click();
      await until(async () => /Click the board to play it again/.test(await ex.locator('.exmove').innerText()), 'the turn of ' + key + ' has played', 5000);
      has(await ex.locator('.fired-list').innerText(), re, 'what ' + key + ' shows'); await p.keyboard.press('Escape'); await sleep(200);
    }
  },
  'the rules sheet: 2.2c\'s example plays enlarged; Esc, Close or a click beside it puts it back; 4.1b captures a white group': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-2\\.2').isVisible(), 'the rules sheet');
    const ex = p.locator('.ex[data-ex="e22c"]'), b = ex.locator('.exboard');
    await b.scrollIntoViewIfNeeded(); const w0 = (await b.boundingBox()).width;
    await b.click(); await until(async () => p.locator('#exzoom').isVisible(), 'the example enlarged');
    has(await p.locator('#exzoom-title').innerText(), /^Rule 2\.2c, example$/, 'its title names the rule');
    const w1 = (await ex.locator('.mini').boundingBox()).width; ok(w1 > 1.8 * w0, 'the board is larger: ' + w0 + ' -> ' + w1);
    await until(async () => /Click the board to play it again/.test(await ex.locator('.exmove').innerText()), 'the turn has played', 5000);
    has(await ex.locator('.fired-list').innerText(), /2\.2c[\s\S]*Both played C3\./, 'a red stone between the two colors');
    await p.keyboard.press('Escape'); await until(async () => !(await p.locator('#exzoom').isVisible()), 'Esc closes the enlarged example');
    ok(await p.locator('#sheet').evaluate((d) => d.open), 'and not the sheet');
    ok(await p.locator('#sheet-body .ex[data-ex="e22c"]:not(.zoomed)').count() === 1 && (await p.locator('.ex-ph').count()) === 0, 'the example is back in its place');
    await b.click(); await until(async () => p.locator('#exzoom').isVisible(), 'enlarged again');
    await p.mouse.click(5, 5); await until(async () => !(await p.locator('#exzoom').isVisible()), 'a click beside it closes it');
    ok(await p.locator('#sheet').evaluate((d) => d.open), 'the sheet stays open');
    const e45 = p.locator('.ex[data-ex="e45"]'); await e45.locator('.exboard').scrollIntoViewIfNeeded(); await e45.locator('.exboard').click();
    await until(async () => /play it again/.test(await e45.locator('.exmove').innerText()), 'the 4.1b example has played', 5000);
    has(await e45.locator('.fired-list').innerText(), /4\.1b[\s\S]*White B1 B2 captured by a suicidal capture/, 'the 4.1b example captures a white group, as the rule says');
    await e45.locator('.fired-list button.rn[data-rule="4.1b"]').click();
    await until(async () => !(await p.locator('#exzoom').isVisible()) && (await p.locator('#r-4\\.1b').getAttribute('class')).includes('hit'), 'its rule number goes to 4.1b, the example put back');
    await p.locator('.exzoom-close').count().then((c) => ok(c === 1, 'one popup'));
  },
  'the rules sheet: the example of life and death: White\'s move into an eye is a suicide, not allowed; it counts as a pass': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-1\\.5').isVisible(), 'the rules sheet');
    const ex = p.locator('.ex[data-ex="p_life"]'); await ex.locator('.exboard').scrollIntoViewIfNeeded();
    has(await ex.locator('.exmove').innerText(), /Turn 1: Black pass, White A4/, 'the move');
    await ex.locator('.exboard').click(); await until(async () => p.locator('#exzoom').isVisible(), 'enlarged');
    await until(async () => /play it again/.test(await ex.locator('.exmove').innerText()), 'the turn has played', 5000);
    has(await ex.locator('.fired-list').innerText(), /^1\.5\s+White’s A4 would be a suicide, which is not allowed: the move counts as a pass\./, 'the banner says the move is not allowed');
    await p.keyboard.press('Escape');
    ok(await p.locator('.ex[data-ex="e45a"], .ex[data-ex="e22s"]').count() === 0, 'no example of a suicide played, nor of the old clause');
  },
  'the rules sheet: 5.1\'s example: the red stone walled in by black stones that have liberties turns black (decoherence)': async (t) => {
    const p = await open(t); await p.locator('#rules-open').click(); await until(async () => p.locator('#r-5\\.1').isVisible(), 'the rules sheet');
    has(await p.locator('#r-5\\.1').innerText(), /^5\.1\s*At the end of the turn, take a trapped red group\./, 'the rule opens with what it does');
    const ex = p.locator('.ex[data-ex="e55"]'); await ex.locator('.exboard').scrollIntoViewIfNeeded();
    has(await ex.locator('.exmove').innerText(), /Turn 5: Black C4, White pass/, 'the move');
    await ex.locator('.exboard').click(); await until(async () => p.locator('#exzoom').isVisible(), 'enlarged');
    await until(async () => /play it again/.test(await ex.locator('.exmove').innerText()), 'the turn has played', 5000);
    has(await ex.locator('.fired-list').innerText(), /^5\.1\s+The red stone C3 turns black: trapped, next to black stones only, none of them trapped\./, 'the red stone turns black by 5.1');
  },
  'the capture resolution in rounds (4.5): the banner names each round; the replay steps through the resolution on the board; the sheet\'s example plays the rounds': async (t) => {
    const p = await open(t, { init: 'window.SGO_SWITCHES = true;' }), N = 9; // (a record of level 6, read as the artifact reads it: under its own rules)
    const rec = 'SGo 9x9, with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide and one stage.\n1 B9 C9\n2 pass B8\n3 pass A7\n4 A8 A9';
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec); await p.locator('#loadgo').click();
    await until(async () => /Loaded record/.test(await msg(p)), 'the record loaded');
    has(await p.locator('#fired-sum').innerText(), /Turn 4 · what the rules did: round 1: 4\.1b · round 2: 4\.1a$/, 'the banner\'s line names the two rounds');
    await p.locator('#fired-open').click(); await until(async () => p.locator('#fired-pop').isVisible(), 'the banner open');
    has(await p.locator('#fired-list').innerText(), /^4\.5\s+Capture round 1\s+4\.1b\s+Black B9 captured by a suicidal capture[\s\S]*4\.5\s+Capture round 2\s+4\.1a\s+Black A8 captured: trapped on this turn/, 'each round has its heading, and its captures under it');
    ok(await p.locator('#fired-list .gl[data-gl="round"]').count() >= 1, 'round is a term of the sheet');
    const occ = async () => (await board(p)).occ, at = (c) => pt(N, c);
    { const b = await occ(); ok(!(at('B9') in b) && !(at('A8') in b) && b[at('A9')] === '2', 'after the turn: B9 and A8 gone, A9 White: ' + JSON.stringify(b)); }
    ok(await p.locator('#fired-replay').isVisible(), 'the banner offers the replay'); await p.locator('#fired-replay').click();
    const head = () => p.locator('#fired-head').innerText();
    has(await head(), /Turn 4 · step 1 of 4: The stones are placed/i, 'step 1: the stones placed');
    { const b = await occ(); ok(b[at('B9')] === '1' && b[at('A8')] === '1' && b[at('A9')] === '2', 'the board shows them placed, nothing removed: ' + JSON.stringify(b)); }
    ok(await p.locator('#fired-prev').isDisabled(), 'no step before the first');
    await p.locator('#fired-next').click(); has(await head(), /step 2 of 4: Capture round 1$/i, 'step 2: round 1');
    has(await p.locator('#fired-list').innerText(), /^4\.1b\s+Black B9 captured by a suicidal capture/, 'its capture');
    { const b = await occ(); ok(b[at('A8')] === '1' && await p.locator('#stones .body.rmv').count() === 1, 'A8 still on the board; B9 drawn faint, removed: ' + JSON.stringify(b)); }
    await p.keyboard.press('ArrowRight'); has(await head(), /step 3 of 4: Capture round 2$/i, 'the arrow key steps: round 2');
    has(await p.locator('#fired-list').innerText(), /^4\.1a\s+Black A8 captured/, 'its capture');
    await p.locator('#fired-next').click(); has(await head(), /step 4 of 4: After the turn/i, 'the last step');
    has(await p.locator('#fired-list').innerText(), /^4\.5\s+The next capture round removes no stone: the capture resolution ends\.$/, 'the end of the resolution');
    ok(await p.locator('#fired-next').isDisabled(), 'no step after the last');
    await p.keyboard.press('ArrowLeft'); has(await head(), /step 3 of 4/i, 'back one step');
    await p.locator('#fired-done').click(); has(await head(), /^Turn 4 · what the rules did$/i, 'Done: the banner as before');
    { const b = await occ(); ok(!(at('B9') in b) && !(at('A8') in b) && await p.locator('#stones .body.rmv').count() === 0, 'the board after the turn again'); }
    await p.locator('#fired-replay').click(); await p.locator('#fired-next').click();
    await p.keyboard.press('Escape'); await until(async () => !(await p.locator('#fired-pop').isVisible()), 'Esc closes the banner');
    { const b = await occ(); ok(!(at('B9') in b) && await p.locator('#stones .body.rmv').count() === 0, 'and ends the replay: ' + JSON.stringify(b)); }
    // a turn of one round: no headings; the replay has three steps
    await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(rec.replace(/\n4 A8 A9$/, '\n4 pass A9')); await p.locator('#loadgo').click();
    await until(async () => /after turn 4 of 4/.test(await msg(p)), 'the record without the second round');
    has(await p.locator('#fired-sum').innerText(), /what the rules did: 4\.1a$/, 'one round: the rule alone');
    await p.locator('#fired-open').click(); ok(!/Capture round 1/.test(await p.locator('#fired-list').innerText()), 'no heading');
    await p.locator('#fired-replay').click(); has(await head(), /step 1 of 3/i, 'three steps');
    await p.locator('#fired-done').click();
    // the sheet: 4.5 coins the round, and its example plays the two rounds
    await p.locator('#rules-open').click(); await until(async () => p.locator('#r-4\\.5').isVisible(), 'the rules sheet');
    has(await p.locator('#r-4\\.5').innerText(), /^4\.5 Capture rounds are applied again and again, each on the board the last one left, until a round removes no stone\. Usually one round is enough\./, '4.5');
    has(await p.locator('#sheet-body h3').filter({ hasText: /^4 · / }).innerText(), /^4 · Capture and capture resolution$/, 'section 4\'s title');
    has(await p.locator('#sheet-body h3').filter({ hasText: /^5 · / }).innerText(), /^5 · Decoherence$/, 'section 5: the decoherence alone');
    has(await p.locator('#r-8\\.2').innerText(), /^8\.2 A turn\. Each player writes down a point, or “pass”, and keeps it hidden\. Both reveal at once/, 'section 8: playing on a real board');
    ok(/8 · Playing on a real board\s*$/.test((await p.locator('#sheet-body h3').allInnerTexts()).slice(-3, -2)[0] + ''), 'after section 7, the last section of the rules'); ok((await p.locator('#r-5\\.2').count()) === 0 && !/\bstages?\b/i.test(await p.locator('#sheet-body').innerText()), 'no stages any more');
    const ex = p.locator('.ex[data-ex="e46"]'); await ex.locator('.exboard').scrollIntoViewIfNeeded(); await ex.locator('.exboard').click();
    await until(async () => /play it again/.test(await ex.locator('.exmove').innerText()), 'the example has played', 6000);
    has(await ex.locator('.fired-list').innerText(), /^4\.5\s+Capture round 1\s+4\.1a\s+Black D2 captured[\s\S]*4\.5\s+Capture round 2\s+4\.1a\s+Black C3 captured/, 'the example\'s banner: two rounds');
  },
  'the single stage (level 6): a record of level 5 keeps its later stages; the same turns at level 6 do not capture across turns': async (t) => {
    const p = await open(t, { init: 'window.SGO_SWITCHES = true;' }), N = 9, nm = (i) => i < 0 ? 'pass' : 'ABCDEFGHJ'[i % 9] + (((i / 9) | 0) + 1);
    const H = [[4, 44], [34, 40], [54, 1], [75, 11], [58, 22], [26, 70], [53, 66], [17, 55], [72, 69], [57, 51], [38, 65], [74, 16], [23, 12], [76, 37], [43, 32], [41, 8], [14, 0], [80, 29], [45, 10], [19, 5], [13, 25], [6, 31], [64, 60], [39, 56], [68, 21], [50, 47], [79, 18], [78, 20], [49, 71], [42, 28], [27, 27], [24, 46], [3, 48], [67, 36], [7, 30], [59, 63], [33, 54], [2, 39], [77, 77], [73, 61], [62, 52], [35, -1]];
    const body = H.map(([b, w], j) => (j + 1) + ' ' + nm(b) + ' ' + nm(w)).join('\n'), head = 'SGo 9x9, with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide';
    const load = async (text) => { await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(text); await p.locator('#loadgo').click(); await until(async () => /after turn 42 of 42/.test(await msg(p)), 'the record loaded'); };
    const WG = ['G6', 'H6', 'G7', 'H7', 'G8', 'H8', 'J8'].map((c) => pt(N, c));
    await load(head + '.\n' + body);
    { const b = (await board(p)).occ; ok(WG.every((i) => !(i in b)), 'level 5: White\'s group G6 … J8 is captured'); }
    has(await p.locator('#fired-sum').innerText(), /round 1: 4\.1a · stage 2, round 1: 4\.1a/, 'by stage 2: the banner names it');
    await load(head + ' and one stage.\n' + body);
    { const b = (await board(p)).occ; ok(WG.every((i) => b[i] === '2') && !(pt(N, 'J5') in b), 'level 6: White\'s group stays; J5 is captured all the same'); }
    has(await p.locator('#fired-sum').innerText(), /what the rules did: 4\.1a$/, 'the banner: J5 alone');
    const rec = await record(p); has(rec, /^SGo 9x9, with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide and one stage\./, 'the record keeps its level');
  },
  'the Ko clause (level 9): a record of level 8 keeps its groups of trappers; the same turns at level 9 end in a standoff, and at level 10 in the capture of both groups (4.2)': async (t) => {
    const p = await open(t, { init: 'window.SGO_SWITCHES = true;' }), N = 5;
    const body = '1 C4 C2\n2 A4 pass\n3 E2 E3\n4 C3 C5\n5 A2 B4\n6 B5 D3\n7 C1 D4\n8 A3 B1\n9 B3 B3', head = 'SGo 5x5, with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, ';
    const load = async (text) => { await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(text); await p.locator('#loadgo').click(); await until(async () => /after turn 9 of 9/.test(await msg(p)), 'the record loaded'); };
    await load(head + 'groups of trappers and new stones not blocking.\n' + body);
    { const b = (await board(p)).occ; ok(!(pt(N, 'C3') in b) && !(pt(N, 'C4') in b) && !(pt(N, 'B4') in b) && b[pt(N, 'B3')] === '3', 'level 8: Black\'s C3, C4 and White\'s B4 are captured; the red stone B3 stays'); }
    has(await p.locator('#fired-list').innerText(), /4\.1b[\s\S]*Black C3 C4 captured by a suicidal capture: it holds no stone placed this turn, and each group of white and red stones next to it that is trapped on this turn holds a stone placed this turn that is not red \(the rule of a game before level 9\)/, 'the banner words the rule of level 8');
    { const rec = await record(p); has(rec, /^SGo 5x5, with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, groups of trappers and new stones not blocking\./, 'the record keeps its level'); }
    await load(head + 'new stones not blocking and the Ko clause.\n' + body);
    { const b = (await board(p)).occ; ok(b[pt(N, 'C3')] === '1' && b[pt(N, 'C4')] === '1' && b[pt(N, 'B4')] === '2' && b[pt(N, 'B3')] === '3', 'level 9: a standoff, nothing is captured'); }
    has(await p.locator('#fired-list').innerText(), /Capture of Black C3 C4 was blocked by White B4\.[\s\S]*Capture of White B4 was blocked by Black C4\./, 'the banner says what blocked each capture');
    await load(head + 'new stones not blocking, the Ko clause and mutual capture.\n' + body);
    { const b = (await board(p)).occ; ok(!(pt(N, 'C3') in b) && !(pt(N, 'C4') in b) && !(pt(N, 'B4') in b) && b[pt(N, 'B3')] === '3', 'level 10: both groups are captured at the conflict; the red stone B3 stays'); }
    has(await p.locator('#fired-list').innerText(), /4\.2[\s\S]*Black C3 C4 captured: trapped, and the stone placed next to it this turn is red\. It is not trapped by Black, or it is trapped by White too\.[\s\S]*4\.2[\s\S]*White B4 captured: trapped, and the stone placed next to it/, 'the banner names 4.2 for each');
  },
  'a record on the website is played under the game\'s current rules; the artifact keeps the rules its header names; moves without a header play the current rules; a notice says which': async (t) => {
    const N = 5, body = '1 C4 C2\n2 A4 pass\n3 E2 E3\n4 C3 C5\n5 A2 B4\n6 B5 D3\n7 C1 D4\n8 A3 B1\n9 B3 B3', head = 'SGo 5x5, with checkmate, decoherence, two pseudo passes to end, simplified captures, no suicide, one stage, ';
    const L9 = head + 'new stones not blocking and the Ko clause. Black: you. White: self. Turn, Black, White:', L10 = /^SGo 5x5, with checkmate, [^\n]*the Ko clause and mutual capture\./;
    const load = async (p, text) => { await p.locator('#loadbtn').click(); await p.locator('#loadtext').fill(text); await p.locator('#loadgo').click(); await until(async () => /after turn 9 of 9/.test(await msg(p)), 'the record loaded: ' + (await p.locator('#loaderr').innerText().catch(() => ''))); };
    const both = async (p) => { const b = (await board(p)).occ; return !(pt(N, 'C3') in b) && !(pt(N, 'C4') in b) && !(pt(N, 'B4') in b) && b[pt(N, 'B3')] === '3'; };
    const stand = async (p) => { const b = (await board(p)).occ; return b[pt(N, 'C3')] === '1' && b[pt(N, 'C4')] === '1' && b[pt(N, 'B4')] === '2' && b[pt(N, 'B3')] === '3'; };
    const toast = (p) => p.locator('#toast').innerText();
    // the website
    const p = await open(t);
    await load(p, L9 + '\n' + body);
    ok(await both(p), 'a record that names the rules of level 9: played at level 10, both groups are captured'); has(await toast(p), /^This record names older rules\. The site plays it under the game’s current rules\.$/, 'and the page says so');
    has(await record(p), L10, 'its record names the current rules');
    await load(p, 'SGo 5x5. Black: you. White: self.\n' + body);
    ok(await both(p), 'a header that names no rules: the current rules'); has(await toast(p), /^The header names no rules: the record is played under the game’s current rules\.$/, 'said');
    await load(p, body);
    ok(await both(p), 'moves alone: the current rules'); has(await toast(p), /^No header line: the record is played under the game’s current rules\.$/, 'said');
    // the parser: text before the header on its line does not hide the rules; turns on one line are read
    await load(p, 'here is my game, ' + L9 + ' ' + body.replace(/\n/g, ' '));
    ok(await both(p), 'text before the header, and the turns on the header\'s line'); has(await record(p), L10, 'the header was read');
    // the artifact (its reading, asked of this page): the rules the header names; none named: the paper's; no header: the current ones
    const a = await open(t, { init: 'window.SGO_SWITCHES = true;' });
    await load(a, 'here is my game, ' + L9 + ' ' + body.replace(/\n/g, ' '));
    ok(await stand(a), 'the artifact: level 9 named, the standoff of level 9'); has(await toast(a), /^This record is played under the older rules its header names\.$/, 'said');
    has(await record(a), /^SGo 5x5, with checkmate, [^\n]*new stones not blocking and the Ko clause\./, 'the record keeps its level');
    await load(a, body);
    ok(await both(a), 'the artifact: moves alone, the current rules'); has(await toast(a), /^No header line: the record is played under the game’s current rules\.$/, 'said'); has(await record(a), L10, 'the record names them');
    await load(a, 'SGo 5x5. Black: you. White: self.\n' + body);
    has(await toast(a), /^The header names none of the game’s rules: the record is played under the paper’s rules\.$/, 'the artifact: a header that names no rules is the paper\'s game');
    has(await record(a), /^SGo 5x5\. Black:/, 'and the record names none');
    await load(a, head + 'new stones not blocking, the Ko clause and mutual capture.\n' + body);
    ok(await both(a), 'the current rules named: played under them');
  },
  'the website: a game kept in the browser at older rules is put up under the current rules, and the page says so': async (t) => {
    const N = 5, P = (c) => (c === 'pass' ? -1 : pt(N, c));
    const h = '1 C4 C2\n2 A4 pass\n3 E2 E3\n4 C3 C5\n5 A2 B4\n6 B5 D3\n7 C1 D4\n8 A3 B1\n9 B3 B3'.split('\n').map((l) => l.split(' ').slice(1).map(P));
    const G = { rule: 'D', opp: 'random', userColor: 1, history: h, ended: false, live: true, rv: null, sid: 'kept9', size: N, auto: 0, self: 0, nm: 0, from: null, resumes: [], agreed: null, clock: null, time: 0, resign: 0, cm: 9, disp: null };
    const p = await open(t, { init: 'if (!sessionStorage.getItem("x")) { sessionStorage.setItem("x", "1"); localStorage.setItem("sgo-arena-v1", ' + JSON.stringify(JSON.stringify({ prefs: { pv: 3 }, game: G })) + '); }' });
    await until(async () => /after turn 9|Turn 10/.test(await msg(p)), 'the kept game put up: ' + (await msg(p)));
    const b = (await board(p)).occ;
    ok(!(pt(N, 'C3') in b) && !(pt(N, 'C4') in b) && !(pt(N, 'B4') in b) && b[pt(N, 'B3')] === '3', 'its turns read at level 10: both groups captured at the conflict');
    has(await p.locator('#toast').innerText(), /^This game was played under older rules\. It is shown under the game’s current rules\.$/, 'the notice');
  },
  'the rules sheet has rule 6.4, and the banner\'s number opens it': async (t) => {
    const p = await open(t); await loadMated(p);
    await until(async () => /Checkmate/.test(await p.locator('#fired-list').innerText()), 'the checkmate');
    await p.locator('#fired-open').click(); await p.locator('#fired-list button.rn[data-rule="6.4"]').click(); // (the line opens the banner)
    await until(async () => p.locator('#r-6\\.4').isVisible(), 'the rules sheet at 6.4');
    has(await p.locator('#r-6\\.4').innerText(), /^6\.4\s*Checkmate\. Call one player the attacker and the other the defender\. Suppose the attacker passes on every turn from now on, and the defender plays on alone, in any way\. When the defender stops, his stones that the attacker, playing alone, could capture come off, and the areas are counted as in 6\.2\. The defender is checkmated when the attacker’s area is then the larger, however the defender played\./, 'the rule says what Lean proves');
    ok((await p.locator('#r-6\\.4 a[href="https://github.com/yashamon/sgo/blob/main/docs/checkmate.md"]').count()) === 1, 'the count and its proof: a link to docs/checkmate.md');
    ok((await p.locator('#r-6\\.4a, #r-6\\.4b, #r-6\\.4c, #r-6\\.4d').count()) === 0, 'not in the sheet');
    ok((await p.locator('#fired-list .gl[data-gl="openzone"]').count()) >= 1 && (await p.locator('#fired-list .gl[data-gl="alive"]').count()) >= 1, 'the banner\'s terms of the count keep their definitions');
  }
};
