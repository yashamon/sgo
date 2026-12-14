// The referee of a rated game, independent of the platform (the Durable Object of the game's room and the local test
// server both drive it). The pages of a casual game judge it themselves and the server only relays. A rated game is
// judged here as well, from the same presence objects the two pages publish (src/page/13-online.js), and what the
// referee finds is what is rated:
//   - a seal (ck) of the current turn is noted with the server's time; a reveal (rv) must match its seal;
//   - when both reveals are in, the turn is played on the referee's own board by the engine;
//   - the clock is the pages' clock by the server's stamps, computed here: a turn's clock starts at the second reveal
//     of the turn before (at the pairing, for the first turn; at the resumption, after a count); a player's time on a
//     turn runs from there to its seal, and again from the second seal of the turn to its own reveal, less
//     REVEAL_GRACE (a page reveals at once: holding a reveal back, a player who has seen the other's move would think
//     for free); the increment is added after every turn; a count holds the clocks; a seal or a reveal more than LATE
//     after its player's time ran out, or none by then, loses;
//   - two pseudo passes in a row end the game, counted as it stands (rule 6.3; before level 3, a double pass opened the
//     count, until a count ended in play resuming); after a count that ended in play resuming (ep > 0) no count is offered;
//   - the game ends by the rules (the board unchanged twice, full, or the turn cap: counted as it stands), by checkmate
//     (rule 6.4: after a turn, a player whose checkmate count wins wins, by that count; ref.cm: a game with the site's
//     rules, every rated game since: up to level 4 with the suicide clause (the old rule 5.1), from level 5 with the ban
//     on suicide of rule 1.5 in its place, from level 6 a single stage), by a count
//     both players agree to (the same dead stones, both ok), by resignation, on time, or by a move that breaks the
//     protocol (a reveal that does not match its seal, a changed seal, an occupied point, from level 5 a suicide);
//   - before the first turn is complete nothing is rated: a resignation, a time-out or a player away for ABORT_MS
//     aborts the game;
//   - a count holds the clocks, so a player who stays away from a count for AWAY_MS loses on time. A count a player
//     offered (End game) and then ended itself, by resuming play, is charged to that player's clock: from the offer to
//     the resumption (the pages charge the same, by the server's stamps of the two), so an offer is no free pause.
//     When the other player resumes, nobody is charged: the offerer could not end the wait, and a player who sat on
//     the offer would run the offerer's clock out;
//   - the referee reads each player from one connection, its seat (ref.peer, set by the room: room.js seats), and
//     only presence objects the pages take from each other (validP, the pages' own test): the view names the seats,
//     and the pages read the opponent from its seat alone, so the referee and the opponent's page hear the same;
//   - the pages reveal a move only once the referee holds both seals of the turn (view: sealed), so a seal the referee
//     does not hold (from a connection not signed in as that player) never draws the other's move out;
//   - a sealed turn cannot be taken back: a player whose move is sealed cannot open a count (it may have seen the
//     other move), and once both moves are sealed each player has REVEAL_MS to reveal its own (a page does so at
//     once): the one who holds its move back, or left, loses on time; when neither revealed, the one who was there
//     and the other not; with both there, or both away, nothing is rated.
// The referee's board has the host as Black. A side is 0 (the host) or 1 (the guest).
export const LATE = 1000, REVEAL_GRACE = 2000, ABORT_MS = 20000, AWAY_MS = 120000, REVEAL_MS = 120000, KEEP_MS = 3600000, PLACE = 20; // KEEP_MS: how long the room keeps a finished game; PLACE: the engine's number of the paper's rules
const HEX32 = /^[0-9a-f]{32}$/, MV = /^([0-9a-z]{2}|--)$/, SALT = /^[0-9a-f]{16}$/, TC = /^(\d{1,3})\+(\d{1,3})$/, MS = /^([0-9a-z]{2}|--)*$/;
// a presence object as the pages take it from each other: src/page/13-online.js validP, the same test (keep the two alike)
export function validP(p) {
  const int = (x) => Number.isInteger(x) && x >= 0;
  if (!p || typeof p !== 'object' || p.v !== 1 || (p.role !== 'host' && p.role !== 'guest') || typeof p.code !== 'string') return false;
  if (typeof p.ms !== 'string' || !MS.test(p.ms) || p.ms.length > 1200) return false;
  if (p.ck && !(int(p.ck.k) && HEX32.test(p.ck.h))) return false;
  if (p.rv && !(int(p.rv.k) && MV.test(p.rv.m) && SALT.test(p.rv.s))) return false;
  if (p.t0 !== undefined && typeof p.t0 !== 'number') return false;
  if (p.ep !== undefined && !(int(p.ep) && p.ep < 10000)) return false;
  if (p.tc !== undefined && p.tc !== null && !(typeof p.tc === 'string' && TC.test(p.tc))) return false;
  if (p.cl && !(int(p.cl.k) && typeof p.cl.l === 'number' && p.cl.l >= 0 && p.cl.l < 1e9)) return false;
  if (p.tl && !int(p.tl.k)) return false;
  if (p.tw && !int(p.tw.k)) return false;
  if (p.rs !== undefined && p.rs !== null && p.rs !== true) return false;
  if (p.sc && !(int(p.sc.k) && int(p.sc.v) && typeof p.sc.d === 'string' && MS.test(p.sc.d) && p.sc.d.length <= 800 && typeof p.sc.ok === 'boolean')) return false;
  return true;
}
const dec = (s) => (s === '--' ? -1 : parseInt(s, 36));
export const CM = 10; // the level of the site's rules a rated game is played with (a page of older rules plays unrated)
const placeOf = (ref) => (ref.cm ? PLACE | (ref.cm >= 5 ? 1024 : 32) : PLACE) | (ref.cm >= 2 ? 64 : 0) | (ref.cm >= 3 ? 128 | 256 : 0) | (ref.cm >= 4 ? 512 : 0) | (ref.cm >= 6 ? 2048 : 0) | (ref.cm >= 7 ? 4096 : 0) | (ref.cm >= 8 ? 8192 : 0) | (ref.cm >= 9 ? 16384 : 0) | (ref.cm >= 10 ? 32768 : 0); // the site's rules (ref.cm, a level): 1 the suicide clause (32) too, 2 the decoherence (64) as well, 3 the ending by two pseudo passes in a row (128) and the checkmate count's frozen zones and clusters (256), 4 the simplified captures (512: no Condition 2 of the paper's rule 4), 5 the ban on suicide (1024, rule 1.5) in place of the clause, 6 the single stage (2048), 7 the suicidal capture on groups of trappers (4096), 8 the capturer's stone of this turn left out of 4.1 (8192), 9 red stones blocking a capture only by the Ko clause of 4.1 and 4.3 (16384)
async function digest(str) { // as the pages seal: SHA-256, the first 128 bits in hex
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(d).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
const commitText = (code, k, role, mv, salt, ep) => 'sgo|' + code + '|' + k + '|' + role + '|' + mv + '|' + salt + (ep ? '|e' + ep : '');

export function validClock(tc) { const m = TC.exec(tc || ''); return !!m && +m[1] > 0; }
export function newRef(o) { // { code, size, tc, uid: [host, guest], name: [..], rt: [[rating, deviation], ..], peer: [..] (the seats), now }
  const m = TC.exec(o.tc), base = +m[1] * 60000;
  return { v: 1, cm: CM, code: o.code, size: o.size, tc: o.tc, inc: +m[2] * 1000, uid: o.uid, name: o.name, rt: o.rt, start: o.now, k: 0, ep: 0, ms: ['', ''], resumes: [], peer: o.peer || [null, null],
    seal: [null, null], rev: [null, null], t0: o.now, bank: [base, base], count: null, passed: false, here: [true, true], gone: [0, 0], result: null, change: null };
}
function board(ref, E) { // the position after the turns played
  const g = E.newGame();
  for (let u = 0; u < ref.k; u++) { E.turn(g, dec(ref.ms[0].substr(2 * u, 2)), dec(ref.ms[1].substr(2 * u, 2)), placeOf(ref)); if (ref.resumes.indexOf(u + 1) >= 0) { g.ended = false; g.streak = 0; g.passes = 0; } }
  return g;
}
// w: the winner's side, -1 a draw, null nothing rated (an abort)
function finish(ref, w, why, margin, now) { if (!ref.result) ref.result = { w, why, margin: margin || 0, at: now }; return true; }
function lose(ref, i, why, now) { return ref.k === 0 && why !== 'illegal' ? finish(ref, null, 'abort', 0, now) : finish(ref, 1 - i, why, 0, now); }

// the clock and the absences: true when the game ended by them
export function tick(ref, now) {
  if (ref.result) return false;
  if (ref.k === 0) for (let i = 0; i < 2; i++) if (!ref.here[i] && ref.gone[i] && now - ref.gone[i] >= ABORT_MS) return finish(ref, null, 'abort', 0, now);
  if (ref.count) { // no clock runs: whoever left the count first, and stayed away, loses
    const away = [0, 1].filter((i) => !ref.here[i] && ref.gone[i] && now - ref.gone[i] >= AWAY_MS).sort((a, b) => ref.gone[a] - ref.gone[b]);
    return away.length ? lose(ref, away[0], 'time', now) : false;
  }
  const over = [0, 1].map((i) => used(ref, i, now) > ref.bank[i] + LATE);
  if (!over[0] && !over[1]) {
    if (!ref.seal[0] || !ref.seal[1] || now - Math.max(ref.seal[0].t, ref.seal[1].t) < REVEAL_MS) return false;
    const held = [0, 1].filter((i) => !ref.rev[i]); // both moves were sealed long ago: who has not revealed its own
    if (held.length === 2 && ref.here[0] !== ref.here[1]) return lose(ref, ref.here[0] ? 0 : 1, 'time', now); // neither, and one of them was there to reveal: he held his move back (the other could not: he had left)
    return held.length === 2 ? finish(ref, null, 'abort', 0, now) : held.length ? lose(ref, held[0], 'time', now) : false; // neither, both there or both away: nothing is rated
  }
  return lose(ref, over[0] && over[1] ? (outAt(ref, 0) <= outAt(ref, 1) ? 0 : 1) : over[0] ? 0 : 1, 'time', now); // both: the one whose time ended first
}
// when player i's time ended on the turn in hand: before its seal, or while it held its reveal back after both seals
function outAt(ref, i) {
  const a = ref.seal[i] ? ref.seal[i].t - ref.t0 : Infinity;
  if (a > ref.bank[i] || !ref.seal[0] || !ref.seal[1]) return ref.t0 + ref.bank[i];
  return Math.max(ref.seal[0].t, ref.seal[1].t) + REVEAL_GRACE + ref.bank[i] - a;
}
// player i's time on the turn in hand at time now: from the turn's start to its seal (or now), and, once both moves
// are sealed, from the second seal to its reveal (or now), less REVEAL_GRACE
function used(ref, i, now) {
  const a = (ref.seal[i] ? ref.seal[i].t : now) - ref.t0;
  if (!ref.seal[0] || !ref.seal[1]) return a;
  const S = Math.max(ref.seal[0].t, ref.seal[1].t);
  return a + Math.max(0, (ref.rev[i] ? ref.rev[i].t : now) - S - REVEAL_GRACE);
}
// when tick should next be asked (null: never)
export function deadline(ref) {
  if (ref.result) return ref.result.at + KEEP_MS; // then the room forgets the game
  let t = Infinity;
  if (ref.k === 0) for (let i = 0; i < 2; i++) if (!ref.here[i] && ref.gone[i]) t = Math.min(t, ref.gone[i] + ABORT_MS);
  if (!ref.count) for (let i = 0; i < 2; i++) { if (!ref.seal[i]) t = Math.min(t, ref.t0 + ref.bank[i] + LATE + 20); }
  if (!ref.count && ref.seal[0] && ref.seal[1]) for (let i = 0; i < 2; i++) { // a reveal held back runs the clock
    if (!ref.rev[i]) t = Math.min(t, Math.max(ref.seal[0].t, ref.seal[1].t) + REVEAL_GRACE + ref.bank[i] + LATE - (ref.seal[i].t - ref.t0) + 20); }
  if (!ref.count && ref.seal[0] && ref.seal[1]) t = Math.min(t, Math.max(ref.seal[0].t, ref.seal[1].t) + REVEAL_MS);
  else if (ref.count) for (let i = 0; i < 2; i++) if (!ref.here[i] && ref.gone[i]) t = Math.min(t, ref.gone[i] + AWAY_MS); // (an absence counts only in a count: tick)
  return t === Infinity ? null : t;
}
export function present(ref, i, here, now) { if (ref.here[i] === here) return false; ref.here[i] = here; ref.gone[i] = here ? 0 : now; return true; }

// a presence object p published by side i at time now; E: the engine of the board (SGO.make(size)). Returns true when
// the referee's state changed
export async function step(ref, i, p, now, E) {
  if (ref.result || !validP(p) || p.code !== ref.code || p.role !== (i ? 'guest' : 'host')) return false; // (what the other page would not take is not taken here)
  if (tick(ref, now)) return true;
  if (p.rs === true) return lose(ref, i, 'resign', now);
  if (p.tl && p.tl.k === ref.k) return lose(ref, i, 'time', now); // "I ran out of time" is believed (in a count too: the other page believes it)
  let changed = false;
  if (ref.count && p.ep === ref.ep + 1) { // play resumes from the same turn; the seals are made again
    if (ref.count.by === i) ref.bank[i] = Math.max(0, ref.bank[i] - Math.max(0, now - ref.count.t)); // a count its own offerer ends: its time is the offerer's (the other player resuming charges nobody)
    ref.ep++; ref.count = null; if (ref.passed) { ref.resumes.push(ref.k); ref.passed = false; }
    ref.t0 = now; ref.seal = [null, null]; ref.rev = [null, null]; changed = true;
  }
  if ((p.ep || 0) !== ref.ep) return changed; // a page that has not heard of the resumption yet
  if (p.sc && p.sc.k === ref.k && Number.isInteger(p.sc.v) && typeof p.sc.d === 'string' && typeof p.sc.ok === 'boolean' && (ref.count || ref.ep === 0)) { // (after a resumption no count is offered: it is automatic)
    if (!ref.count) { // the count begins: the clocks stop here
      if (ref.seal[i]) return changed; // not by a player whose move is sealed: that turn is played first
      for (let j = 0; j < 2; j++) ref.bank[j] = Math.max(0, ref.bank[j] - Math.max(0, (ref.seal[j] ? Math.min(ref.seal[j].t, now) : now) - ref.t0));
      ref.seal = [null, null]; ref.rev = [null, null]; ref.count = { t: now, sc: [null, null], by: i }; // offered by i
    }
    ref.count.sc[i] = { v: p.sc.v, d: p.sc.d, ok: p.sc.ok }; changed = true;
    const a = ref.count.sc[0], b = ref.count.sc[1];
    if (a && b && a.ok && b.ok && a.v === b.v && a.d === b.d) { // agreed: the dead stones come off, the area is counted
      const g = board(ref, E), K = g.k;
      for (let u = 0; u + 1 < a.d.length; u += 2) { const q = dec(a.d.substr(u, 2)); if (q >= 0 && q < E.N && (K[q] === 1 || K[q] === 2)) K[q] = 0; }
      const mg = E.margin(K); return finish(ref, mg > 0 ? 0 : mg < 0 ? 1 : -1, 'count', mg, now);
    }
    return changed;
  }
  if (ref.count) return changed;
  if (p.ck && p.ck.k === ref.k && HEX32.test(p.ck.h || '')) {
    if (!ref.seal[i]) { ref.seal[i] = { h: p.ck.h, t: now }; changed = true; if (tick(ref, now)) return true; }
    else if (ref.seal[i].h !== p.ck.h) return lose(ref, i, 'illegal', now); // a sealed move was changed
  }
  if (p.rv && p.rv.k === ref.k && ref.seal[0] && ref.seal[1] && !ref.rev[i] && MV.test(p.rv.m || '') && SALT.test(p.rv.s || '')) {
    const h = await digest(commitText(ref.code, ref.k, p.role, p.rv.m, p.rv.s, ref.ep));
    if (ref.result || ref.rev[i] || !ref.seal[i]) return changed; // (the state moved on while the hash was computed)
    if (h !== ref.seal[i].h) return lose(ref, i, 'illegal', now); // the move does not match its seal
    ref.rev[i] = { m: p.rv.m, t: now }; changed = true;
    if (ref.rev[0] && ref.rev[1]) {
      const g = board(ref, E), mv = [dec(ref.rev[0].m), dec(ref.rev[1].m)], ban = (placeOf(ref) & 1024) !== 0;
      const bad = mv.map((m, j) => !(m === -1 || (m >= 0 && m < E.N && g.k[m] === 0 && !(ban && E.banned(g.k, j + 1, m)))));
      if (bad[0] || bad[1]) return bad[0] && bad[1] ? finish(ref, null, 'abort', 0, now) : lose(ref, bad[0] ? 0 : 1, 'illegal', now); // an occupied point; a suicide under the ban (1.5)
      const ev = []; E.turn(g, mv[0], mv[1], placeOf(ref), ev);
      ref.ms[0] += ref.rev[0].m; ref.ms[1] += ref.rev[1].m; ref.k++;
      for (let j = 0; j < 2; j++) ref.bank[j] = Math.max(0, ref.bank[j] - used(ref, j, now)) + ref.inc;
      ref.t0 = now; ref.seal = [null, null]; ref.rev = [null, null];
      if (g.ended) {
        if (ev.some((e) => e.e === 'end' && e.why === 'pass') && ref.ep === 0 && !(ref.cm >= 3)) { ref.passed = true; ref.count = { t: now, sc: [null, null] }; } // before level 3 a double pass opens the count, until a resumption; from level 3 two pseudo passes in a row end the game, counted as it stands (below; rule 6.3)
        else { const mg = E.margin(g.k); return finish(ref, mg > 0 ? 0 : mg < 0 ? 1 : -1, 'rules', mg, now); }
      } else if (ref.cm) {
        const r = E.mateCheck(g, placeOf(ref)); // checkmate (the engine's count, engine/src/mate.rs): the board of the host is Black's
        if (r) { const mg = r.by === 1 ? r.m : -r.m; return finish(ref, r.by === 1 ? 0 : 1, 'mate', mg, now); }
      }
    }
  }
  return changed;
}
// what the pages are told
export function view(ref) {
  return { uid: ref.uid, name: ref.name, rt: ref.rt, size: ref.size, tc: ref.tc, k: ref.k, ep: ref.ep, count: !!ref.count, sealed: [!!ref.seal[0], !!ref.seal[1]], bank: ref.bank.map(Math.round), t0: ref.t0, peer: ref.peer || [null, null], result: ref.result, change: ref.change };
}
