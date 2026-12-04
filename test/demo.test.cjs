// The demo of a first visit: a game played on the board until the visitor clicks it.
const { ok, has, until, sleep, open, msg, rows, board } = require('./lib.cjs');
const occ = async (p) => Object.keys((await board(p)).occ).length;
module.exports = {
  'a first visit on a phone: the fixed game of g40 Nash against itself plays on an 11×11 board; a click on the board ends it, nothing of it is kept': async (t) => {
    const p = await open(t, { demo: 'fixed' });
    has(await msg(p), /click the board to play/, 'the demo says how to play');
    ok(!(await p.locator('#sandbar').isVisible()), 'no sandbox bar'); ok(await p.locator('#pass').isDisabled(), 'no move of the visitor');
    has(await p.locator('#pl-b').innerText(), /g40 Nash/, 'the players are g40 Nash'); has(await p.locator('#pl-w').innerText(), /g40 Nash/, 'both');
    await until(async () => (await rows(p)) >= 2, 'two turns of the fixed game', 15000);
    has(await p.locator('#turns .row').last().innerText(), /C3[\s\S]*C9/, 'its first turn'); ok((await board(p)).n === 11, 'on 11×11');
    ok((await occ(p)) > 0, 'stones on the board');
    await p.locator('#board').click({ position: { x: 30, y: 30 } });
    await until(async () => (await rows(p)) === 0 && (await occ(p)) === 0, 'the visitor\'s own game: an empty board');
    has(await msg(p), /^Turn 1/, 'his turn'); ok(!/click the board to play/.test(await msg(p)), 'the demo has ended');
    has(await p.locator('#pl-b').innerText(), /You/, 'he plays Black'); ok((await board(p)).n === 11, 'on the board of New game (11×11 at first)');
    await sleep(2000); ok((await rows(p)) === 0, 'no more demo turns');
  },
  'the demo is not resumed: a reload shows it again, and a game begun is resumed instead': async (t) => {
    const p = await open(t, { demo: 'fixed' });
    await until(async () => (await rows(p)) >= 1, 'a turn of the demo', 15000);
    await p.reload(); await until(async () => /click the board to play/.test(await msg(p)), 'the demo again after a reload');
    await p.locator('#board').click({ position: { x: 30, y: 30 } }); await until(async () => !/click the board to play/.test(await msg(p)), 'the visitor\'s game');
    await p.locator('#board').click({ position: { x: 210, y: 210 } }); await until(async () => (await rows(p)) === 1, 'a turn against the bot', 60000);
    await p.reload(); await until(async () => (await rows(p)) === 1, 'that game resumed after a reload');
    ok(!/click the board to play/.test(await msg(p)), 'no demo over it');
  },
  'the fixed game ends by checkmate, and after a pause another demo game begins': async (t) => {
    const p = await open(t, { demo: 'fixed', init: () => { window.SGO_DEMO_STEP = 30; window.SGO_DEMO_REST = 1500; } });
    await until(async () => /Game over · Black wins by 17 \(checkmate\) · click the board to play/.test(await msg(p)), 'the checkmate at turn 54', 90000);
    ok((await rows(p)) === 54, '54 turns'); has(await p.locator('#pl-w').innerText(), /g40 Nash/, 'the players stay named');
    await until(async () => (await rows(p)) < 54, 'another game', 10000); has(await msg(p), /click the board to play/, 'the demo goes on');
  },
  'a first visit on a desktop: the latest Nash net plays itself (g40 Nash, mixed play) on 11×11 once its file is here': async (t) => {
    const p = await open(t, { demo: 'live' });
    await until(async () => (await rows(p)) >= 2, 'two turns of the demo', 120000); ok((await board(p)).n === 11, 'on 11×11');
    has(await msg(p), /g40 Nash against g40 Nash · click the board to play|click the board to play/, 'the demo line');
    await p.locator('#board').click({ position: { x: 30, y: 30 } });
    await until(async () => (await rows(p)) === 0, 'the visitor\'s own game');
  },
};
