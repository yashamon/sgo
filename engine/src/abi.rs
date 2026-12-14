//! The interface the page calls through WebAssembly (src/engine_wasm.js is the other side). Plain C functions over a
//! few fixed buffers in the module's memory, so no binding generator is needed.
//!
//! Buffers (`sgo_buf(which)` gives the address; they never move):
//!   0 K     i8  [361]   the kinds of the game in and out
//!   1 S     i16 [361]   its stamps
//!   2 HDR   i32 [4]     next, streak, ended, passes
//!   3 INT   i32 [8192]  lists and the record of a turn, out
//!   4 X     f32 [16 * 22 * 361]  features, out
//!   5 LOGIT f32 [16 * 2 * 362]   the net's logits, in
//!   6 VAL   f32 [16]             the net's values, in
//!   7 F32   f32 [1024]  visit shares, ownership; a distribution in
//!   8 F64   f64 [1024]  the root's value and sums, out
//!   9 K2    i8  [361]   territory, out
//!  10 RNG   u32 [4]     the state of the caller's random stream, in and out
//!
//! Checkmate (`sgo_mate_check`): the winner's margin in INT[0], the board after the count in K2.
//!
//! The record of a turn in INT: a sequence of events, each starting with its tag:
//!   1 conflict: i, kind, why (0 rule B, 1 trap, 2 one, 3 q, 4 both, 5 none, 6 the suicide clause)
//!   2 capture: stage, turn, color, condition, count, cells
//!   3 q-stone takes a color: stage, i, kind (3, with NOC2: it stayed a q-stone)
//!   7 a round of the capture resolution begins (it captures): stage, round
//!   4 stands: color, count, cells, then 0 (Condition 2): q, color, count, cells; or 1 (blocked): f5, count, stones
//!   5 left over: color, count, cells
//!   6 end: 0 pass, 1 still, 2 full, 3 a game already over (the turn cap is gone)

use crate::play::{pick, Mc};
use crate::rng::Rng;
use crate::fast::{Fast, Pos, SGame};
use crate::rules::{ConflictWhy, Engine, Ev, Game, WhyNot};
use crate::search::{features, Search, NF};
use std::cell::RefCell;

const MAXP: usize = 361;
const MAXB: usize = 16;
const NINT: usize = 8192;

struct Ctx {
    engines: Vec<Option<Engine>>,
    k: Vec<i8>, s: Vec<i16>, hdr: Vec<i32>, int: Vec<i32>, x: Vec<f32>, logit: Vec<f32>, val: Vec<f32>, f32s: Vec<f32>, f64s: Vec<f64>, k2: Vec<i8>, rng: Vec<u32>,
    // the Monte Carlo agents and the searches under way, by handle, each with its board side
    mcs: Vec<Option<(usize, Mc)>>,
    searches: Vec<Option<(usize, Search)>>,
    // the fast position's scratch of each board side, for checkmate (made at its first use)
    fasts: Vec<Option<Fast>>,
}

impl Ctx {
    fn new() -> Ctx {
        Ctx { engines: (0..=19).map(|_| None).collect(), k: vec![0; MAXP], s: vec![0; MAXP], hdr: vec![0; 4], int: vec![0; NINT],
            x: vec![0.0; MAXB * NF * MAXP], logit: vec![0.0; MAXB * 2 * (MAXP + 1)], val: vec![0.0; MAXB], f32s: vec![0.0; 1024], f64s: vec![0.0; 1024],
            k2: vec![0; MAXP], rng: vec![0; 4], mcs: Vec::new(), searches: Vec::new(), fasts: (0..=19).map(|_| None).collect() }
    }
    fn engine(&mut self, n: usize) -> Engine { let n = n.clamp(1, 19); self.engines[n].take().unwrap_or_else(|| Engine::new(n)) }
    fn game(&self, nn: usize) -> Game { Game { k: self.k[..nn].to_vec(), s: self.s[..nn].to_vec(), next: self.hdr[0], streak: self.hdr[1], ended: self.hdr[2] != 0, passes: self.hdr[3] } }
    fn put_game(&mut self, g: &Game) { let nn = g.k.len(); self.k[..nn].copy_from_slice(&g.k); self.s[..nn].copy_from_slice(&g.s); self.hdr[0] = g.next; self.hdr[1] = g.streak; self.hdr[2] = g.ended as i32; self.hdr[3] = g.passes; }
    fn rng(&self) -> Rng { Rng::from_state([self.rng[0], self.rng[1], self.rng[2], self.rng[3]]) }
    fn put_rng(&mut self, r: &Rng) { self.rng.copy_from_slice(&r.state()); }
}

thread_local! { static CTX: RefCell<Ctx> = RefCell::new(Ctx::new()); }

/// What a call may name. A panic aborts the module, and it answers nothing after that (the context stays borrowed),
/// so an index off the board is refused here instead of reaching the rules: the call then does nothing.
fn is_move(m: i32, nn: usize) -> bool { m < 0 || (m as usize) < nn } // a point, or a pass (-1)
fn is_point(i: i32, nn: usize) -> bool { i >= 0 && (i as usize) < nn }

/// The engine of side n is taken out of the context for the call and put back after it.
fn with<T>(n: i32, f: impl FnOnce(&mut Ctx, &mut Engine) -> T) -> T {
    CTX.with(|c| { let mut c = c.borrow_mut(); let mut e = c.engine(n as usize); let r = f(&mut c, &mut e); let side = e.n; c.engines[side] = Some(e); r })
}

/// The record of a turn as numbers (the module's doc lists the layout).
pub fn encode_log(log: &[Ev], out: &mut Vec<i32>) {
    fn cells(out: &mut Vec<i32>, v: &[i16]) { out.push(v.len() as i32); out.extend(v.iter().map(|&x| x as i32)); }
    for ev in log {
        match ev {
            Ev::Conflict { i, k, why } => out.extend([1, *i, *k as i32, match why { ConflictWhy::RuleB => 0, ConflictWhy::Trap => 1, ConflictWhy::One => 2, ConflictWhy::Q => 3, ConflictWhy::Both => 4, ConflictWhy::None => 5, ConflictWhy::Clause => 6 }]),
            Ev::Cap { st, t, c, cells: cs, how } => { out.extend([2, *st, *t, *c as i32, *how]); cells(out, cs); }
            Ev::Q { st, i, k } => out.extend([3, *st, *i, *k as i32]),
            Ev::Stand { c, cells: cs, why } => {
                out.extend([4, *c as i32]); cells(out, cs);
                match why {
                    WhyNot::C2 { q, o, oc } => { out.extend([0, *q as i32, *o as i32]); cells(out, oc); }
                    WhyNot::Block { by, f5 } => { out.extend([1, *f5 as i32]); cells(out, by); }
                }
            }
            Ev::Left { c, cells: cs } => { out.extend([5, *c as i32]); cells(out, cs); }
            Ev::End { why } => out.extend([6, *why as i32]),
            Ev::Round { st, r } => out.extend([7, *st, *r]),
        }
    }
}

#[no_mangle]
pub extern "C" fn sgo_version() -> i32 { 1 }

#[no_mangle]
pub extern "C" fn sgo_buf(which: i32) -> *mut u8 {
    CTX.with(|c| { let mut c = c.borrow_mut(); match which {
        0 => c.k.as_mut_ptr() as *mut u8, 1 => c.s.as_mut_ptr() as *mut u8, 2 => c.hdr.as_mut_ptr() as *mut u8, 3 => c.int.as_mut_ptr() as *mut u8,
        4 => c.x.as_mut_ptr() as *mut u8, 5 => c.logit.as_mut_ptr() as *mut u8, 6 => c.val.as_mut_ptr() as *mut u8, 7 => c.f32s.as_mut_ptr() as *mut u8,
        8 => c.f64s.as_mut_ptr() as *mut u8, 9 => c.k2.as_mut_ptr() as *mut u8, 10 => c.rng.as_mut_ptr() as *mut u8, _ => std::ptr::null_mut() } })
}

#[no_mangle]
pub extern "C" fn sgo_cap(n: i32) -> i32 { crate::rules::cap_of(n.clamp(1, 19) as usize) }

/// Checkmate (rule 6.4; `mate.rs`, the count the trainer plays by): is the game in the buffers, under the rules' flags
/// `place`, a checkmate? 0: no; else the color whose count wins (1 Black, checked first; 2 White), with its margin in
/// INT[0] and the board after its count in K2. The game is not changed.
#[no_mangle]
pub extern "C" fn sgo_mate_check(n: i32, place: i32) -> i32 {
    with(n, |c, e| {
        let (nn, side) = (e.nn, e.n);
        let mut f = c.fasts[side].take().unwrap_or_else(|| Fast::new(side, place, false)); f.place = place;
        let g = SGame { p: Pos::from_display(&f.g, &c.k[..nn], &c.s[..nn]), next: c.hdr[0], prev_hash: !0u64, ended: c.hdr[2] != 0, ko_b: -1, ko_w: -1, passes: c.hdr[3] };
        let by = match f.mate_check(i32::MAX / 4, &g) { // (the game has no turn cap: the count plays on as far as it needs)
            Some((by, r)) => { c.int[0] = r.margin; c.k2[..nn].copy_from_slice(&r.k[..nn]); by as i32 }
            None => 0,
        };
        c.fasts[side] = Some(f);
        by
    })
}

/// One turn of the game in the buffers (-1: a pass). Returns the length of the record in INT (0 without `want_log`),
/// or -2, with nothing played, if a move is no point of the board. A record too long for INT (only a board full of
/// standing groups could make one) is cut at its last whole event: the turn itself is always played and returned.
#[no_mangle]
pub extern "C" fn sgo_turn(n: i32, m0: i32, m1: i32, place: i32, want_log: i32) -> i32 {
    with(n, |c, e| {
        if !is_move(m0, e.nn) || !is_move(m1, e.nn) { return -2; }
        let mut g = c.game(e.nn);
        let log = e.turn(&mut g, m0, m1, place, want_log != 0);
        c.put_game(&g);
        let mut out = Vec::new();
        if let Some(l) = log { for ev in l.iter() { let at = out.len(); encode_log(std::slice::from_ref(ev), &mut out); if out.len() > NINT { out.truncate(at); break; } } }
        c.int[..out.len()].copy_from_slice(&out);
        out.len() as i32
    })
}

/// The stones of turn t go down on K and S; nothing is captured.
#[no_mangle]
pub extern "C" fn sgo_place_joint(n: i32, t: i32, m0: i32, m1: i32, place: i32) {
    with(n, |c, e| { let nn = e.nn; if !is_move(m0, nn) || !is_move(m1, nn) { return; } let Ctx { k, s, .. } = c; e.place_joint(&mut k[..nn], &mut s[..nn], t, m0, m1, place); })
}

/// The stone a conflict at the empty point i would give on K: kind + 256 * why.
#[no_mangle]
pub extern "C" fn sgo_conflict_why(n: i32, i: i32, place: i32) -> i32 {
    with(n, |c, e| { let nn = e.nn; if !is_point(i, nn) { return 256 * 5; } let (k, w) = e.conflict_why(&mut c.k[..nn], i as usize, place);
        k as i32 + 256 * match w { ConflictWhy::RuleB => 0, ConflictWhy::Trap => 1, ConflictWhy::One => 2, ConflictWhy::Q => 3, ConflictWhy::Both => 4, ConflictWhy::None => 5, ConflictWhy::Clause => 6 } })
}

#[no_mangle]
pub extern "C" fn sgo_stone_trapped_any(n: i32, z: i32, attacker: i32) -> i32 {
    with(n, |c, e| { let nn = e.nn; if !is_point(z, nn) { return 0; } e.stone_trapped_any(&mut c.k[..nn], z as usize, attacker as i8) as i32 })
}

#[no_mangle]
pub extern "C" fn sgo_margin(n: i32) -> i32 { with(n, |c, e| e.margin(&c.k[..e.nn])) }

/// The owner of each empty point of K, into K2.
#[no_mangle]
pub extern "C" fn sgo_territory(n: i32) { with(n, |c, e| { let nn = e.nn; let Ctx { k, k2, .. } = c; e.territory(&k[..nn], &mut k2[..nn]); }) }

/// Is the move of the color to the empty point i of K banned (rules.rs BAN: a classical suicide there)?
#[no_mangle]
pub extern "C" fn sgo_banned(n: i32, color: i32, i: i32) -> i32 { with(n, |c, e| if is_point(i, e.nn) && (color == 1 || color == 2) { e.suicide_at(&c.k[..e.nn], i as usize, color as i8) as i32 } else { 0 }) }

#[no_mangle]
pub extern "C" fn sgo_legal_policy(n: i32, color: i32, i: i32) -> i32 { with(n, |c, e| if is_point(i, e.nn) { e.legal_policy(&c.k[..e.nn], color as i8, i as usize) as i32 } else { 0 }) }

/// The policy moves of a color on K, into INT; their count.
#[no_mangle]
pub extern "C" fn sgo_policy_moves(n: i32, color: i32) -> i32 {
    with(n, |c, e| { let mv = e.policy_moves(&c.k[..e.nn], color as i8); c.int[..mv.len()].copy_from_slice(&mv); mv.len() as i32 })
}

/// The state of a fresh random stream for a seed, into RNG.
#[no_mangle]
pub extern "C" fn sgo_rng_seed(seed: u32) { CTX.with(|c| { let mut c = c.borrow_mut(); let r = Rng::new(seed); c.put_rng(&r); }) }

/// The next number of the stream in RNG.
#[no_mangle]
pub extern "C" fn sgo_rng_next() -> u32 { CTX.with(|c| { let mut c = c.borrow_mut(); let mut r = c.rng(); let v = r.next(); c.put_rng(&r); v }) }

#[no_mangle]
pub extern "C" fn sgo_random_move(n: i32, color: i32) -> i32 {
    with(n, |c, e| { let mut r = c.rng(); let m = e.random_move(&c.k[..e.nn], color as i8, &mut r); c.put_rng(&r); m })
}

/// A random playout from the game in the buffers: the final area margin.
#[no_mangle]
pub extern "C" fn sgo_playout(n: i32, place: i32) -> i32 {
    with(n, |c, e| { let g = c.game(e.nn); let mut r = c.rng(); let m = e.playout(&g, place, &mut r); c.put_rng(&r); m })
}

/// The mean final owner of each point over `count` playouts, into F32.
#[no_mangle]
pub extern "C" fn sgo_ownership(n: i32, place: i32, count: i32) {
    with(n, |c, e| { let g = c.game(e.nn); let mut r = c.rng(); let own = e.ownership(&g, place, &mut r, count); c.put_rng(&r); c.f32s[..own.len()].copy_from_slice(&own); })
}

fn slot<T>(v: &mut Vec<Option<T>>, x: T) -> i32 {
    match v.iter().position(|o| o.is_none()) { Some(i) => { v[i] = Some(x); i as i32 } None => { v.push(Some(x)); v.len() as i32 - 1 } }
}

/// The Monte Carlo agent starts on the game in the buffers. Returns a handle; `sgo_mc_free` gives it back.
#[no_mangle]
pub extern "C" fn sgo_mc_begin(n: i32, color: i32, budget: i32, place: i32) -> i32 {
    with(n, |c, e| { let g = c.game(e.nn); let mut r = c.rng(); let mc = Mc::begin(e, &g, color as i8, budget, place, &mut r); c.put_rng(&r); slot(&mut c.mcs, (e.n, mc)) })
}

/// The total of playouts the agent will run (0: its move is ready).
#[no_mangle]
pub extern "C" fn sgo_mc_total(h: i32) -> i32 { CTX.with(|c| c.borrow().mcs.get(h as usize).and_then(|m| m.as_ref()).map(|m| m.1.total).unwrap_or(0)) }

/// Up to `max` more playouts; the count done so far.
#[no_mangle]
pub extern "C" fn sgo_mc_step(h: i32, max: i32) -> i32 {
    let side = CTX.with(|c| c.borrow().mcs.get(h as usize).and_then(|m| m.as_ref()).map(|m| m.0));
    let Some(side) = side else { return 0 };
    with(side as i32, |c, e| { let mut r = c.rng(); let mut mc = c.mcs[h as usize].take().unwrap(); let d = mc.1.step(e, &mut r, max); c.mcs[h as usize] = Some(mc); c.put_rng(&r); d })
}

/// The agent's move once all playouts are done (-1: a pass); -2 while it is still running.
#[no_mangle]
pub extern "C" fn sgo_mc_result(h: i32) -> i32 { CTX.with(|c| match c.borrow().mcs.get(h as usize).and_then(|m| m.as_ref()) { Some((_, m)) if m.finished => m.result, _ => -2 }) }

/// Stops the agent early: its move is then the best so far (`Mc::stop`).
#[no_mangle]
pub extern "C" fn sgo_mc_stop(h: i32) { CTX.with(|c| { if let Some(Some((_, m))) = c.borrow_mut().mcs.get_mut(h as usize) { m.stop(); } }) }
#[no_mangle]
pub extern "C" fn sgo_mc_free(h: i32) { CTX.with(|c| { if let Some(m) = c.borrow_mut().mcs.get_mut(h as usize) { *m = None; } }) }

/// The features of the game in the buffers, into X at leaf `slot`.
#[no_mangle]
pub extern "C" fn sgo_features(n: i32, slot: i32) {
    with(n, |c, e| { if slot < 0 || slot as usize >= MAXB { return; } let g = c.game(e.nn); let f = NF * e.nn; let o = slot as usize * f; features(e, &g, &mut c.x[o..o + f]); })
}

/// The move from the distribution in F32 (n*n + 1 values, the pass last): its index.
#[no_mangle]
pub extern "C" fn sgo_pick(n: i32, sample: i32) -> i32 {
    with(n, |c, e| { let mut r = c.rng(); let a = pick(&c.f32s[..e.nn + 1], sample != 0, &mut r); c.put_rng(&r); a as i32 })
}

/// A search starts on the game in the buffers (force_c -1: no fixed root move). Returns a handle; several searches
/// can be under way at once; `sgo_search_free` gives the handle back.
#[no_mangle]
pub extern "C" fn sgo_search_begin(n: i32, place: i32, sims: i32, batch: i32, force_c: i32, force_a: i32) -> i32 {
    with(n, |c, e| { let g = c.game(e.nn); let mut s = Search::new(e, &g, place, sims, (batch.clamp(1, MAXB as i32)) as usize); s.force_c = if (0..=1).contains(&force_c) { force_c } else { -1 }; s.force_a = force_a; /* (a side out of range forces nothing: search.rs indexes by it) */ slot(&mut c.searches, (e.n, s)) })
}

/// Mixed play for search h (before its first round): regret matching among each player's k moves of highest prior and the
/// pass, exploring with the prior at the share gamma_milli / 1000; the result is then each player's mix (crate::rm).
/// mode: Search::rm_mode (0 every node, 1 the root only, 2 the decoupled PUCT and the root's matrix game solved at the end).
#[no_mangle]
pub extern "C" fn sgo_search_rm(h: i32, k: i32, gamma_milli: i32, mode: i32) {
    CTX.with(|c| { if let Some(Some(s)) = c.borrow_mut().searches.get_mut(h as usize) { s.1.rm_k = k.max(0) as usize; s.1.rm_gamma = gamma_milli.clamp(0, 1000) as f64 / 1000.0; s.1.rm_mode = mode.clamp(0, 3) as u8; } })
}
/// Mode 3: the first pass's share of the simulations in thousandths, the number of rounds, the other player's
/// candidates (0 not, 1 tried first in a round, 2 the static table) and the static table's visits a pair
/// (Search::do_first, do_rounds, do_cross, do_fill).
/// The solved backups (Search::solve_min): a node with at least `min` visits reports its solved table's value; 0 off.
#[no_mangle]
pub extern "C" fn sgo_search_solve(h: i32, min: i32) {
    CTX.with(|c| { if let Some(Some(s)) = c.borrow_mut().searches.get_mut(h as usize) { s.1.solve_min = min.max(0); } })
}
/// Mode 2: the root's table also takes the replies it lacks (Search::rm_cand), 0 or 1.
#[no_mangle]
pub extern "C" fn sgo_search_cand(h: i32, by_value: i32) {
    CTX.with(|c| { if let Some(Some(s)) = c.borrow_mut().searches.get_mut(h as usize) { s.1.rm_cand = by_value != 0; } })
}
#[no_mangle]
pub extern "C" fn sgo_search_do(h: i32, first_permille: i32, rounds: i32, cross: i32, fill: i32) {
    CTX.with(|c| { if let Some(Some(s)) = c.borrow_mut().searches.get_mut(h as usize) { s.1.do_first = first_permille.clamp(1, 1000); s.1.do_rounds = rounds.max(1); s.1.do_cross = cross.clamp(0, 2) as u8; if fill > 0 { s.1.do_fill = fill; } } })
}
/// Mode 3: the moves the double oracle added to the candidates, Black's + 100 * White's.
#[no_mangle]
pub extern "C" fn sgo_search_do_added(h: i32) -> i32 {
    CTX.with(|c| c.borrow().searches.get(h as usize).and_then(|m| m.as_ref()).map(|m| { let (a, b) = m.1.do_added(); (a + 100 * b) as i32 }).unwrap_or(0))
}

fn search_side(h: i32) -> Option<usize> { CTX.with(|c| c.borrow().searches.get(h as usize).and_then(|m| m.as_ref()).map(|m| m.0)) }

/// One round: the leaves' features go to X; their count (0: nothing to evaluate this round).
#[no_mangle]
pub extern "C" fn sgo_search_collect(h: i32) -> i32 {
    let Some(side) = search_side(h) else { return 0 };
    with(side as i32, |c, e| { let mut r = c.rng(); let mut s = c.searches[h as usize].take().unwrap(); let k = s.1.collect(e, &mut r, &mut c.x); c.searches[h as usize] = Some(s); c.put_rng(&r); k as i32 })
}

/// The net's answer for the k leaves of the last round, from LOGIT and VAL. k is the count `sgo_search_collect` gave:
/// a call with another count is ignored.
#[no_mangle]
pub extern "C" fn sgo_search_apply(h: i32, k: i32) {
    let Some(side) = search_side(h) else { return };
    with(side as i32, |c, e| { let mut s = c.searches[h as usize].take().unwrap(); let na = e.nn + 1;
        if k >= 0 && k as usize == s.1.pending() && k as usize <= MAXB { let k = k as usize; s.1.apply(e, &c.logit[..k * 2 * na], &c.val[..k]); }
        c.searches[h as usize] = Some(s); })
}

/// The simulations done so far.
#[no_mangle]
pub extern "C" fn sgo_search_done(h: i32) -> i32 { CTX.with(|c| c.borrow().searches.get(h as usize).and_then(|m| m.as_ref()).map(|s| s.1.done).unwrap_or(0)) }

/// The result: F32 = Black's visit shares, then White's (n*n + 1 each); F64 = the root's value, then the sums of
/// Black's and of White's root moves; INT = the root's moves, Black's visits, White's visits. Returns the number of
/// root moves.
#[no_mangle]
pub extern "C" fn sgo_search_result(h: i32) -> i32 {
    let Some(side) = search_side(h) else { return 0 };
    with(side as i32, |c, e| {
        let r = c.searches[h as usize].as_ref().unwrap().1.result(e);
        let (na, l) = (e.nn + 1, r.legal.len());
        c.f32s[..na].copy_from_slice(&r.pol_b); c.f32s[na..2 * na].copy_from_slice(&r.pol_w);
        c.f64s[0] = r.value; c.f64s[1..1 + l].copy_from_slice(&r.w0); c.f64s[1 + l..1 + 2 * l].copy_from_slice(&r.w1);
        for i in 0..l { c.int[i] = r.legal[i] as i32; c.int[l + i] = r.n0[i]; c.int[2 * l + i] = r.n1[i]; }
        l as i32
    })
}

#[no_mangle]
pub extern "C" fn sgo_search_free(h: i32) { CTX.with(|c| { if let Some(m) = c.borrow_mut().searches.get_mut(h as usize) { *m = None; } }) }
