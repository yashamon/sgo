//! The agents of the self-play nets: the features of the trainer (22 planes), the eight symmetries of the board, and
//! the decoupled PUCT search of the trainer's arena (cpuct 1.5, first-play urgency reduced by 0.2 sqrt(explored
//! prior), leaf value = the net). The search runs in rounds: `collect` gathers a batch of leaves with a virtual loss
//! and writes their features; the caller evaluates them with the net (WebAssembly or GPU); `apply` expands the leaves
//! and backs the values up. The net itself is not part of this crate.

use crate::rm::RmNode;
use crate::rng::Rng;
use crate::rules::{Engine, Game, B, BAN, W};
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

/// The number of feature planes.
pub const NF: usize = 22;

/// The features of a position, into x (NF planes of n*n values): 0 B, 1 W, 2 q, 3 empty, 4-6 B/W/q placed on turn
/// t-1, 7-9 t-2, 10-12 t-3 (t = g.next), 13/14 B/W chains with no liberty, 15/16 with one, 17/18 with two, 19 q chains
/// with at most one, 20 ones, 21 t / cap.
pub fn features(e: &Engine, g: &Game, x: &mut [f32]) { features_of(e.nn, |p| e.nbrs(p), &g.k, &g.s, g.next, e.cap, x) }

/// The same on a bare display: n points whose neighbours `nbrs` gives, kinds k, stamps s, the next turn t, the turn cap.
/// The one definition of the planes: the search of the app and the self-play trainer (engine/trainer) both call it.
pub fn features_of<'a>(n: usize, nbrs: impl Fn(usize) -> &'a [i16], k: &[i8], s: &[i16], t: i32, cap: i32, x: &mut [f32]) {
    let mut cid = vec![-1i32; n];
    let mut lib = vec![0i32; n];
    let mut st: Vec<usize> = Vec::with_capacity(n);
    for p in 0..n {
        if k[p] == 0 || cid[p] >= 0 { continue; }
        st.clear(); st.push(p); cid[p] = p as i32;
        while let Some(u) = st.pop() {
            for &q in nbrs(u) { let q = q as usize; if k[q] == k[p] && cid[q] < 0 { cid[q] = p as i32; st.push(q); } }
        }
    }
    for pt in 0..n {
        if k[pt] != 0 { continue; }
        let mut seen = [-1i32; 4];
        let mut ns = 0;
        for &q in nbrs(pt) {
            let q = q as usize;
            if k[q] == 0 { continue; }
            let r = cid[q];
            if !seen[..ns].contains(&r) { seen[ns] = r; ns += 1; lib[r as usize] += 1; }
        }
    }
    for v in x[..NF * n].iter_mut() { *v = 0.0; }
    let tf = (t as f64 / cap as f64).min(1.0) as f32; // (the nets learned it up to the cap, where the trainer's games end)
    for p in 0..n {
        let kind = k[p];
        if kind == 0 { x[3 * n + p] = 1.0; }
        else {
            let ki = if kind == B { 0 } else if kind == W { 1 } else { 2 };
            x[ki * n + p] = 1.0;
            for ago in 1..=3usize { if s[p] as i32 == t - ago as i32 { x[(4 + 3 * (ago - 1) + ki) * n + p] = 1.0; } }
            let l = lib[cid[p] as usize];
            if ki < 2 { if l == 0 { x[(13 + ki) * n + p] = 1.0; } else if l == 1 { x[(15 + ki) * n + p] = 1.0; } else if l == 2 { x[(17 + ki) * n + p] = 1.0; } }
            else if l <= 1 { x[19 * n + p] = 1.0; }
        }
        x[20 * n + p] = 1.0;
        x[21 * n + p] = tf;
    }
}

/// Symmetry s of the square (transpose if s & 4, then flip columns if s & 1, rows if s & 2) as a map of points:
/// the point p goes to sym(n)[s][p].
pub fn sym_table(n: usize) -> Vec<Vec<u16>> {
    (0..8).map(|s| {
        let mut m = vec![0u16; n * n];
        for y in 0..n { for x in 0..n {
            let (mut yy, mut xx) = (y, x);
            if s & 4 != 0 { std::mem::swap(&mut yy, &mut xx); }
            if s & 1 != 0 { xx = n - 1 - xx; }
            if s & 2 != 0 { yy = n - 1 - yy; }
            m[y * n + x] = (yy * n + xx) as u16;
        } }
        m
    }).collect()
}

fn sym_planes(x: &mut [f32], mp: &[u16], tmp: &mut [f32]) {
    let n = mp.len();
    for c in 0..NF {
        let b = c * n;
        for p in 0..n { tmp[mp[p] as usize] = x[b + p]; }
        x[b..b + n].copy_from_slice(&tmp[..n]);
    }
}

#[derive(Default)]
struct IdHasher(u64);
impl Hasher for IdHasher {
    fn finish(&self) -> u64 { self.0 }
    fn write(&mut self, bytes: &[u8]) { for &b in bytes { self.0 = (self.0 << 8) | b as u64; } }
    fn write_u32(&mut self, v: u32) { self.0 = (v as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15); }
}
type ChildMap = HashMap<u32, u32, BuildHasherDefault<IdHasher>>;

struct Node {
    g: Game, terminal: bool, expanded: bool, pending: bool, value: f64,
    legal: Vec<u16>, p0: Vec<f32>, p1: Vec<f32>, w0: Vec<f64>, w1: Vec<f64>, n0: Vec<i32>, n1: Vec<i32>, ntot: i32, child: ChildMap,
    /// With BAN: per legal move, 1 when Black may not play it, 2 when White may not (a classical suicide); empty without.
    ban: Vec<u8>,
    /// Mixed play (`Search::rm_k` > 0): the node's regret matching.
    rm: Option<Box<RmNode>>,
    /// The solved backups (Search::solve_min): the simulations through the node, the sum of the values it reported to
    /// its parent (Black's), its table's last value and the visits it was solved at.
    qn: i32, qs: f64, vs: f64, vs_at: i32,
}

/// What a search found: the visit shares of both players over the points and the pass, the root's mean value for
/// Black, and the root's statistics per legal move (`legal[i]` = the point, or n*n for the pass).
pub struct SearchResult {
    pub pol_b: Vec<f32>, pub pol_w: Vec<f32>, pub value: f64,
    pub legal: Vec<u16>, pub n0: Vec<i32>, pub n1: Vec<i32>, pub w0: Vec<f64>, pub w1: Vec<f64>,
}

/// Mode 3, the double oracle at the root: the root solve of mode 2, then short rounds that look for a move the search
/// visited too little. The first pass is the decoupled PUCT; its most visited moves are each
/// player's candidates, and their matrix game is solved (as in mode 2). Then, in rounds, one player at a time looks for
/// a best response: at the root the other's move is drawn from his current mix, and the player chooses by PUCT among
/// ALL his moves, with statistics of this round alone (an untried move counts as the game's value less the first-play
/// reduction of the search, so that the round's visits gather on the moves that answer the mix well). A move outside
/// his candidates joins them when the round shows that it beats the game's value: on at least DO_MIN visits, its mean
/// less DO_Z standard errors is above the value (a bar of a few hundredths on two visits admitted about one move a
/// search by chance, and each cost a little against an opponent who plays one move). The game is then solved again.
#[derive(Clone)]
struct DoRoot {
    cand: [Vec<usize>; 2], mix: [Vec<f64>; 2], v: f64,
    /// The round under way: whose best response (-1: the first pass); his moves' visits and summed values in it.
    who: i32, on: Vec<i32>, ow: Vec<f64>, ow2: Vec<f64>, // (ow2: the summed squares of the values)
    next_at: i32, round: i32, added: [u32; 2],
    /// The round's moves to try first, DO_MIN times each (Search::do_cross 1: the other player's candidates).
    force: Vec<usize>,
    /// The static table (Search::do_cross 2; who == 2): each cell's visits, those on their way included (Black's
    /// candidate x * |White's candidates| + White's y).
    fcnt: Vec<u32>,
}
/// Mode 3: the first pass takes DO_FIRST thousandths of the simulations, and DO_ROUNDS rounds share the rest, Black's
/// first (Search::do_first, do_rounds; half of the simulations for the rounds cost as much strength as half of the
/// search). A response joins the candidates on at least DO_MIN visits in its round, when its mean value less DO_Z
/// standard errors (the values' deviation taken as DO_SD at least) is above the game's value.
pub const DO_FIRST: i32 = 875;
pub const DO_ROUNDS: i32 = 2;
/// The simulations of the first pass and of each round, for `sims` simulations in all.
pub fn do_plan(sims: i32, first_pm: i32, rounds: i32) -> (i32, i32) {
    let first = ((sims as i64 * first_pm.clamp(1, 1000) as i64 / 1000) as i32).clamp(1, sims.max(1));
    (first, ((sims - first) / rounds.max(1)).max(1))
}
pub const DO_MIN: i32 = 4;
pub const DO_Z: f64 = 2.0;
pub const DO_SD: f64 = 0.1;
/// The test of a response: its visits n, the sum and the sum of squares of its values, the game's value (the player's).
pub fn do_admit(n: i32, sum: f64, sum2: f64, vc: f64) -> Option<f64> {
    if n < DO_MIN { return None; }
    let nf = n as f64; let q = sum / nf; let sd = (sum2 / nf - q * q).max(0.0).sqrt().max(DO_SD);
    let lcb = q - DO_Z * sd / nf.sqrt();
    if lcb > vc { Some(lcb) } else { None }
}

pub struct Search {
    place: i32, cpuct: f64, fpu: f64, nodes: Vec<Node>,
    pub sims: i32,
    pub batch: usize,
    pub done: i32,
    /// The coach: this player's (0 Black, 1 White) root move is fixed to `force_a` (a point, or n*n); -1: nobody's.
    pub force_c: i32,
    pub force_a: i32,
    /// Mixed play: at each node both players choose by regret matching among their `rm_k` moves of highest prior (and
    /// the pass), exploring with the prior at the share `rm_gamma`; the result is each player's mix at the root, not the
    /// visit shares (crate::rm). 0: the decoupled PUCT. `rm_mode`: 0 regret matching at every node; 1 at the root only,
    /// the decoupled PUCT below it; 2 the decoupled PUCT everywhere, and at the end the matrix game of the root's joint
    /// moves (each player's `rm_k` most visited moves, the mean value of each pair) is solved (crate::rm::solve): the
    /// search as sharp as without mixed play, the mix from its values. 3: the double oracle at the root (DoRoot).
    pub rm_k: usize,
    pub rm_gamma: f64,
    pub rm_mode: u8,
    /// Mode 2: the root's table also takes the replies it lacks (crate::rm::root_mix, by_reply).
    pub rm_cand: bool,
    /// The solved backups: a node below the root with at least this many visits reports to its parent the value of its
    /// solved table (crate::rm::node_value) in place of its mean: the value it passes up makes the sum it has reported
    /// so far its visits times the table's value. 0: off (the mean, as the PUCT has it).
    pub solve_min: i32,
    /// Mode 3: the first pass's share of the simulations, in thousandths, and the number of rounds (DO_FIRST, DO_ROUNDS).
    pub do_first: i32,
    pub do_rounds: i32,
    /// Mode 3, the other player's candidates. In SGo a mix is needed where both players care about one point (a
    /// conflict there changes what is placed), so the points the other wants are the first answers to look at,
    /// whatever the player's own prior says of them. 1: a round first tries those that are not the player's own, DO_MIN
    /// times each, and the test of a response decides. 2, the static table: no rounds; after the first pass each
    /// player's candidates are his own and the other's, every pair of the table is visited `do_fill` times at least
    /// (a visit of a pair plays both moves and evaluates what follows), and the table is solved; the simulations left
    /// go on with the search.
    pub do_cross: u8,
    pub do_fill: i32,
    /// Mode 2: the root's joint moves (Black's legal index * |legal| + White's): visits and the sum of Black's values.
    joint: HashMap<u32, (u32, f64), BuildHasherDefault<IdHasher>>,
    dor: Option<Box<DoRoot>>,
    leaves: Vec<(usize, Vec<u32>)>,
    syms: Vec<usize>,
    sym: Vec<Vec<u16>>,
    tmp: Vec<f32>,
}

impl Search {
    pub fn new(e: &mut Engine, g: &Game, place: i32, sims: i32, batch: usize) -> Search {
        let mut s = Search { place, cpuct: 1.5, fpu: 0.2, nodes: Vec::new(), sims, batch, done: 0, force_c: -1, force_a: -1, rm_k: 0, rm_gamma: 0.2, rm_mode: 0, rm_cand: false, solve_min: 0, do_first: DO_FIRST, do_rounds: DO_ROUNDS, do_cross: 0, do_fill: 2, joint: HashMap::default(), dor: None,
            leaves: Vec::new(), syms: Vec::new(), sym: sym_table(e.n), tmp: vec![0.0; e.nn] };
        s.new_node(e, g.clone());
        s
    }
    fn new_node(&mut self, e: &mut Engine, g: Game) -> usize {
        let terminal = g.ended; // (no turn cap in the game: only the trainer's games end there)
        let mut value = 0.0;
        if terminal { let m = e.margin(&g.k); value = if m > 0 { 1.0 } else if m < 0 { -1.0 } else { 0.0 }; }
        self.nodes.push(Node { g, terminal, expanded: false, pending: false, value, legal: Vec::new(), p0: Vec::new(), p1: Vec::new(),
            w0: Vec::new(), w1: Vec::new(), n0: Vec::new(), n1: Vec::new(), ntot: 0, child: ChildMap::default(), ban: Vec::new(), rm: None, qn: 0, qs: 0.0, vs: 0.0, vs_at: 0 });
        self.nodes.len() - 1
    }
    /// The trainer's selection for player c at node ni: the index of a legal move.
    fn select(&self, ni: usize, c: usize) -> usize {
        let nd = &self.nodes[ni];
        if self.force_c == c as i32 && ni == 0 { if let Some(j) = nd.legal.iter().position(|&a| a as i32 == self.force_a) { return j; } }
        let (p, w, nc) = if c == 1 { (&nd.p1, &nd.w1, &nd.n1) } else { (&nd.p0, &nd.w0, &nd.n0) };
        let l = nd.legal.len();
        let (mut sw, mut pexp) = (0f64, 0f64);
        for i in 0..l { sw += w[i]; if nc[i] != 0 { pexp += p[i] as f64; } }
        let parent = if nd.ntot != 0 { sw / nd.ntot as f64 } else if c == 1 { -nd.value } else { nd.value };
        let fpu = parent - self.fpu * pexp.sqrt();
        let sq = ((nd.ntot + 1) as f64).sqrt();
        let (mut best, mut bi) = (-1e30f64, 0usize);
        for i in 0..l {
            if nd.ban.get(i).is_some_and(|&b| b & (1 << c) != 0) { continue; } // (a move the ban forbids him)
            let q = if nc[i] != 0 { w[i] / nc[i] as f64 } else { fpu };
            let sc = q + self.cpuct * p[i] as f64 * sq / (1 + nc[i]) as f64;
            if sc > best { best = sc; bi = i; }
        }
        bi
    }
    // the path's statistics: a visit with a virtual loss on the way down; the value replaces the loss on the way up
    // (bottom up: with the solved backups a node passes up the value its table gives; `leaf`: the path's last node)
    fn backup(&mut self, path: &[u32], leaf: usize, v: f64) {
        let mut up = v;
        if self.solve_min > 0 { let nd = &mut self.nodes[leaf]; nd.qn += 1; nd.qs += up; }
        for u in (0..path.len()).step_by(3).rev() {
            let (ni, a, b) = (path[u] as usize, path[u + 1] as usize, path[u + 2] as usize);
            if u == 0 && self.rm_k > 0 && self.rm_mode >= 2 { // (every path starts at the root)
                let l = self.nodes[0].legal.len(); let e = self.joint.entry((a * l + b) as u32).or_insert((0, 0.0)); e.0 += 1; e.1 += up;
                if let Some(d) = self.dor.as_mut() { if d.who == 0 || d.who == 1 { let c = d.who as usize; let x = if c == 0 { up } else { -up }; let i = path[1 + c] as usize; d.ow[i] += 1.0 + x; d.ow2[i] += x * x; } }
            }
            let nd = &mut self.nodes[ni]; nd.w0[a] += 1.0 + up; nd.w1[b] += 1.0 - up;
            if let Some(rm) = nd.rm.as_mut() { if let (Some(i), Some(j)) = (rm.index_of(0, a), rm.index_of(1, b)) { rm.update(i, j, up); } }
            if self.solve_min > 0 && u > 0 { up = self.reported(ni, up); let nd = &mut self.nodes[ni]; nd.qn += 1; nd.qs += up; }
        }
    }
    /// The solved backups: what node ni passes up for a simulation whose value reached it as `up`.
    fn reported(&mut self, ni: usize, up: f64) -> f64 {
        if self.nodes[ni].ntot < self.solve_min { return up; }
        if crate::rm::solve_due(self.nodes[ni].ntot, self.nodes[ni].vs_at) {
            let nd = &self.nodes[ni]; let l = nd.legal.len(); let k = if self.rm_k > 0 { self.rm_k } else { 8 };
            let mw: Vec<f64> = nd.w1.iter().map(|w| -w).collect(); // (Black's values; w1 holds White's)
            let v = crate::rm::node_value(k, [&nd.n0, &nd.n1], [&nd.w0, &mw], |i, j| nd.child.get(&((i * l + j) as u32)).map_or((0, 0.0), |&c| { let ch = &self.nodes[c as usize]; (ch.qn as u32, ch.qs) }));
            let nd = &mut self.nodes[ni]; nd.vs = v; nd.vs_at = nd.ntot;
        }
        let nd = &self.nodes[ni]; (nd.qn + 1) as f64 * nd.vs - nd.qs
    }
    fn undo(&mut self, path: &[u32]) {
        if path.len() >= 3 { if let Some(d) = self.dor.as_mut() {
            if d.who == 0 || d.who == 1 { let i = path[1 + d.who as usize] as usize; d.on[i] -= 1; d.ow[i] += 1.0; }
            else if d.who == 2 { // (the static table: the cell's visit did not happen)
                if let (Some(x), Some(y)) = (d.cand[0].iter().position(|&i| i == path[1] as usize), d.cand[1].iter().position(|&j| j == path[2] as usize)) { let k = x * d.cand[1].len() + y; if d.fcnt[k] > 0 { d.fcnt[k] -= 1; } }
            }
        } }
        for u in (0..path.len()).step_by(3) {
            let nd = &mut self.nodes[path[u] as usize];
            let (a, b) = (path[u + 1] as usize, path[u + 2] as usize);
            nd.n0[a] -= 1; nd.w0[a] += 1.0; nd.n1[b] -= 1; nd.w1[b] += 1.0; nd.ntot -= 1;
        }
    }
    // ----- mode 3: the double oracle at the root -----
    /// The end of a stage: after the first pass the candidates are the most visited moves; after a round the best
    /// response found joins its player's candidates if it passes the test (do_admit); the game is solved.
    fn do_close(&self, d: &mut DoRoot) {
        let r = &self.nodes[0];
        if d.who < 0 {
            d.cand = [crate::rm::top_moves(&r.n0, self.rm_k), crate::rm::top_moves(&r.n1, self.rm_k)];
            if self.do_cross == 2 && !d.cand[0].is_empty() && !d.cand[1].is_empty() { // the static table: each player's candidates and the other's
                let (b, w) = (d.cand[0].clone(), d.cand[1].clone());
                let ban = &self.nodes[0].ban; let free = |i: usize, c: usize| !ban.get(i).is_some_and(|&x| x & (1 << c) != 0); // (never a move the ban forbids its new player, 1.5)
                for &j in &w { if !d.cand[0].contains(&j) && free(j, 0) { d.cand[0].push(j); d.added[0] += 1; } }
                for &i in &b { if !d.cand[1].contains(&i) && free(i, 1) { d.cand[1].push(i); d.added[1] += 1; } }
            }
        }
        else if d.who == 0 || d.who == 1 {
            let c = d.who as usize; let vc = if c == 0 { d.v } else { -d.v };
            let (mut best, mut bi) = (vc, None);
            for i in 0..d.on.len() {
                if d.cand[c].contains(&i) { continue; }
                if let Some(lcb) = do_admit(d.on[i], d.ow[i], d.ow2[i], vc) { if lcb > best { best = lcb; bi = Some(i); } }
            }
            if let Some(i) = bi { d.cand[c].push(i); d.added[c] += 1; }
        }
        if d.cand[0].is_empty() || d.cand[1].is_empty() { return; }
        let l = r.legal.len();
        let mw: Vec<f64> = r.w1.iter().map(|w| -w).collect();
        let (x, y, v) = crate::rm::pair_game(&d.cand[0], &d.cand[1], [&r.n0, &r.n1], [&r.w0, &mw], |i, j| self.joint.get(&((i * l + j) as u32)).copied().unwrap_or((0, 0.0)));
        d.mix = [x, y]; d.v = v;
    }
    /// Before a round of leaves: the stage ends when its simulations are done, and the next player's round begins.
    fn do_step(&mut self) {
        if self.rm_k == 0 || self.rm_mode != 3 || !self.nodes[0].expanded { return; }
        let mut d = match self.dor.take() { Some(d) => d, None => {
            let (first, round) = do_plan(self.sims, self.do_first, self.do_rounds);
            Box::new(DoRoot { cand: [Vec::new(), Vec::new()], mix: [Vec::new(), Vec::new()], v: 0.0, who: -1, on: Vec::new(), ow: Vec::new(), ow2: Vec::new(), next_at: first, round, added: [0, 0], force: Vec::new(), fcnt: Vec::new() })
        } };
        if self.done >= d.next_at && self.done < self.sims && d.who != 2 {
            self.do_close(&mut d);
            if self.do_cross == 2 && !d.cand[0].is_empty() && !d.cand[1].is_empty() { // the static table: its cells' visits so far
                let l = self.nodes[0].legal.len();
                d.fcnt = d.cand[0].iter().flat_map(|&i| d.cand[1].iter().map(move |&j| (i, j))).map(|(i, j)| self.joint.get(&((i * l + j) as u32)).map_or(0, |e| e.0)).collect();
                d.who = 2; d.next_at = self.sims;
            } else if !d.cand[0].is_empty() && !d.cand[1].is_empty() {
                let l = self.nodes[0].legal.len();
                d.who = if d.who < 0 { 0 } else { 1 - d.who }; d.on = vec![0; l]; d.ow = vec![0.0; l]; d.ow2 = vec![0.0; l]; d.next_at += d.round;
                let (c, o) = (d.who as usize, 1 - d.who as usize);
                let ban = &self.nodes[0].ban; // (the other's candidates, but never one the ban forbids this player, 1.5)
                d.force = if self.do_cross == 1 { d.cand[o].iter().copied().filter(|i| !d.cand[c].contains(i) && !ban.get(*i).is_some_and(|&x| x & (1 << c) != 0)).collect() } else { Vec::new() };
            }
        }
        self.dor = Some(d);
    }
    /// A descent of a round at the root: the other's move from his mix (u uniform in [0, 1)), the player's by PUCT
    /// among all his moves on the round's statistics. Returns (Black's legal index, White's).
    fn do_select(&mut self, u: f64) -> (usize, usize) {
        let mut d = self.dor.take().unwrap();
        let (c, nd) = (d.who as usize, &self.nodes[0]); let o = 1 - c;
        let mut jo = d.cand[o][d.cand[o].len() - 1]; let mut acc = 0.0;
        for (x, &li) in d.mix[o].iter().zip(&d.cand[o]) { acc += x; if u < acc { jo = li; break; } }
        let p = if c == 1 { &nd.p1 } else { &nd.p0 };
        let tot: i32 = d.on.iter().sum(); let sq = ((tot + 1) as f64).sqrt(); let vc = if c == 0 { d.v } else { -d.v };
        let mut pexp = 0.0; for i in 0..nd.legal.len() { if d.on[i] != 0 { pexp += p[i] as f64; } }
        let fpu = vc - self.fpu * pexp.sqrt();
        let (mut best, mut bi) = (-1e30f64, 0usize);
        if let Some(&i) = d.force.iter().find(|&&i| d.on[i] < DO_MIN) { best = 1e30; bi = i; } // (the other's candidates first)
        for i in 0..nd.legal.len() {
            if nd.ban.get(i).is_some_and(|&b| b & (1 << c) != 0) { continue; }
            let q = if d.on[i] != 0 { d.ow[i] / d.on[i] as f64 } else { fpu };
            let sc = q + self.cpuct * p[i] as f64 * sq / (1 + d.on[i]) as f64;
            if sc > best { best = sc; bi = i; }
        }
        d.on[bi] += 1; d.ow[bi] -= 1.0;
        self.dor = Some(d);
        if c == 0 { (bi, jo) } else { (jo, bi) }
    }
    /// The static table: the pair to visit next, the cell with the fewest visits among those under `do_fill` (None:
    /// every cell has them, and the search goes on as usual). Returns (Black's legal index, White's).
    fn do_fill_next(&mut self) -> Option<(usize, usize)> {
        let fill = self.do_fill.max(0) as u32; let d = self.dor.as_mut()?;
        let (k, &n) = d.fcnt.iter().enumerate().min_by_key(|&(_, &n)| n)?;
        if n >= fill { return None; }
        d.fcnt[k] += 1;
        let kw = d.cand[1].len(); Some((d.cand[0][k / kw], d.cand[1][k % kw]))
    }
    /// Mode 3: how many moves the rounds added to Black's and White's candidates.
    pub fn do_added(&self) -> (u32, u32) {
        match self.dor.as_ref() { Some(d0) => { let mut d = (**d0).clone(); if self.nodes[0].ntot > 0 { self.do_close(&mut d); } (d.added[0], d.added[1]) } None => (0, 0) }
    }
    pub fn finished(&self) -> bool { self.done >= self.sims }
    /// The leaves of the last round that wait for the net's answer.
    pub fn pending(&self) -> usize { self.leaves.len() }
    /// One round: up to `batch` leaves are gathered and their features written to xs (NF*n*n values each, in a random
    /// symmetry). Returns their count; 0 can happen (every path of the round ended in a finished game).
    pub fn collect(&mut self, e: &mut Engine, rng: &mut Rng, xs: &mut [f32]) -> usize {
        let pass = e.nn as u16;
        self.leaves.clear(); self.syms.clear();
        self.do_step();
        let mut want = std::cmp::min(self.batch as i32, self.sims - self.done).max(0);
        if let Some(d) = self.dor.as_ref() { // mode 3: each stage ends at its planned size, and a round takes one leaf at a time
            if d.who == 0 || d.who == 1 { want = want.min(1); } // (its picks read the values of its earlier visits, not virtual losses: the visits gather on the replies that answer the mix)
            else if d.who < 0 { want = want.min((d.next_at - self.done).max(1)); }
        }
        let want = want as usize;
        let mut tries = 0;
        while self.leaves.len() < want && tries < 2 * want && self.done < self.sims {
            tries += 1;
            let mut path: Vec<u32> = Vec::new();
            let mut ni = 0usize;
            loop {
                if self.nodes[ni].terminal { let v = self.nodes[ni].value; self.backup(&path, ni, v); self.done += 1; break; }
                if !self.nodes[ni].expanded {
                    if self.nodes[ni].pending { self.undo(&path); } else { self.nodes[ni].pending = true; self.leaves.push((ni, path)); }
                    break;
                }
                let dsel = if ni != 0 { None } else { match self.dor.as_ref().map(|d| d.who) { Some(2) => self.do_fill_next(), Some(w) if w >= 0 => { let u = rng.unit(); Some(self.do_select(u)) }, _ => None } };
                let (ib, iw) = if let Some(p) = dsel { p } else if self.nodes[ni].rm.is_some() {
                    let force = if ni == 0 && self.force_c >= 0 { self.nodes[ni].legal.iter().position(|&a| a as i32 == self.force_a) } else { None };
                    let gamma = self.rm_gamma; let u = [rng.unit(), rng.unit()];
                    let rm = self.nodes[ni].rm.as_mut().unwrap();
                    let fc = [if self.force_c == 0 { force.and_then(|f| rm.index_of(0, f)) } else { None }, if self.force_c == 1 { force.and_then(|f| rm.index_of(1, f)) } else { None }];
                    let (i, j) = rm.choose(gamma, u, fc);
                    (rm.cand[0][i] as usize, rm.cand[1][j] as usize)
                } else { (self.select(ni, 0), self.select(ni, 1)) };
                let l;
                {
                    let nd = &mut self.nodes[ni];
                    nd.n0[ib] += 1; nd.w0[ib] -= 1.0; nd.n1[iw] += 1; nd.w1[iw] -= 1.0; nd.ntot += 1;
                    l = nd.legal.len();
                }
                path.push(ni as u32); path.push(ib as u32); path.push(iw as u32);
                let key = (ib * l + iw) as u32;
                let ci = match self.nodes[ni].child.get(&key) {
                    Some(&c) => c as usize,
                    None => {
                        let mut g2 = self.nodes[ni].g.clone();
                        let (mb, mw) = (self.nodes[ni].legal[ib], self.nodes[ni].legal[iw]);
                        e.turn(&mut g2, if mb == pass { -1 } else { mb as i32 }, if mw == pass { -1 } else { mw as i32 }, self.place, false);
                        let c = self.new_node(e, g2);
                        self.nodes[ni].child.insert(key, c as u32);
                        c
                    }
                };
                ni = ci;
            }
        }
        let f = NF * e.nn;
        for j in 0..self.leaves.len() {
            let s = rng.below(8) as usize;
            self.syms.push(s);
            let x = &mut xs[j * f..(j + 1) * f];
            features(e, &self.nodes[self.leaves[j].0].g, x);
            if s != 0 { sym_planes(x, &self.sym[s], &mut self.tmp); }
        }
        self.leaves.len()
    }
    /// The net's answer for the leaves of the last round: logits (two heads of n*n + 1 per leaf, in the frame of the
    /// leaf's symmetry) and values (Black's side).
    pub fn apply(&mut self, e: &Engine, logits: &[f32], values: &[f32]) {
        let na = e.nn + 1;
        let leaves = std::mem::take(&mut self.leaves);
        for (j, (ni, path)) in leaves.iter().enumerate() {
            let (v, sy) = (values[j] as f64, self.syms[j]);
            self.expand(e, *ni, &logits[j * 2 * na..(j + 1) * 2 * na], v, sy);
            self.backup(path, *ni, v);
            self.done += 1;
        }
    }
    fn expand(&mut self, e: &Engine, ni: usize, logits: &[f32], v: f64, s: usize) {
        let n = e.nn;
        let na = n + 1;
        let mp = &self.sym[s];
        let nd = &mut self.nodes[ni];
        let mut legal: Vec<u16> = Vec::with_capacity(na);
        for p in 0..n { if nd.g.k[p] == 0 { legal.push(p as u16); } }
        legal.push(n as u16);
        let l = legal.len();
        let mut ban = Vec::new();
        if (self.place & BAN) != 0 { // the moves the ban forbids, per player (rules.rs BAN)
            ban = vec![0u8; l];
            for i in 0..l - 1 { let a = legal[i] as usize; if e.suicide_at(&nd.g.k, a, B) { ban[i] |= 1; } if e.suicide_at(&nd.g.k, a, W) { ban[i] |= 2; } }
        }
        nd.value = v;
        nd.w0 = vec![0.0; l]; nd.w1 = vec![0.0; l]; nd.n0 = vec![0; l]; nd.n1 = vec![0; l];
        for c in 0..2 {
            let base = c * na;
            let mut p = vec![0f32; l];
            let mut mx = -1e30f64;
            let banned = |i: usize| ban.get(i).is_some_and(|&b| b & (1 << c) != 0);
            // (the largest logit among the moves allowed: a banned move far above them would send every prior to 0)
            for i in 0..l { let a = legal[i] as usize; p[i] = logits[base + if a == n { n } else { mp[a] as usize }]; if !banned(i) && p[i] as f64 > mx { mx = p[i] as f64; } }
            let mut tot = 0f64;
            for i in 0..l { p[i] = if banned(i) { 0.0 } else { exp(p[i] as f64 - mx) as f32 }; tot += p[i] as f64; }
            if tot > 0.0 && tot.is_finite() { for i in 0..l { p[i] = (p[i] as f64 / tot) as f32; } } else { p.fill(0.0); p[l - 1] = 1.0; } // (logits that are no numbers: the pass, never banned)
            if c == 0 { nd.p0 = p; } else { nd.p1 = p; }
        }
        if self.rm_k > 0 && (self.rm_mode == 0 || (self.rm_mode == 1 && ni == 0)) {
            let mut must = [None, None];
            if ni == 0 && self.force_c >= 0 { must[self.force_c as usize] = legal.iter().position(|&a| a as i32 == self.force_a); }
            nd.rm = Some(Box::new(RmNode::new([&nd.p0, &nd.p1], self.rm_k, l - 1, must, v)));
        }
        nd.legal = legal; nd.ban = ban; nd.expanded = true; nd.pending = false;
    }
    pub fn result(&self, e: &Engine) -> SearchResult {
        let r = &self.nodes[0];
        let na = e.nn + 1;
        let (mut pol_b, mut pol_w) = (vec![0f32; na], vec![0f32; na]);
        let t = std::cmp::max(1, r.ntot) as f64;
        let mut sw = 0f64;
        for i in 0..r.legal.len() { let a = r.legal[i] as usize; pol_b[a] = (r.n0[i] as f64 / t) as f32; pol_w[a] = (r.n1[i] as f64 / t) as f32; sw += r.w0[i]; }
        if let Some(rm) = r.rm.as_ref() { // mixed play: each player's mix
            pol_b.fill(0.0); pol_w.fill(0.0);
            for (li, x) in rm.mix(0) { pol_b[r.legal[li] as usize] = x as f32; }
            for (li, x) in rm.mix(1) { pol_w[r.legal[li] as usize] = x as f32; }
        }
        if self.rm_k > 0 && self.rm_mode == 2 && r.ntot > 0 { // mixed play: the root's matrix game, solved
            let l = r.legal.len();
            let mw: Vec<f64> = r.w1.iter().map(|w| -w).collect(); // (w0 holds the sum of Black's values over the visits, w1 of White's)
            let mx = crate::rm::root_mix(self.rm_k, [&r.n0, &r.n1], [&r.w0, &mw], |i, j| self.joint.get(&((i * l + j) as u32)).copied().unwrap_or((0, 0.0)), self.rm_cand);
            if !mx[0].is_empty() {
                pol_b.fill(0.0); pol_w.fill(0.0);
                for &(i, x) in &mx[0] { pol_b[r.legal[i] as usize] = x as f32; }
                for &(j, y) in &mx[1] { pol_w[r.legal[j] as usize] = y as f32; }
            }
        }
        if self.rm_k > 0 && self.rm_mode == 3 && r.ntot > 0 { // mixed play: the double oracle's game, solved
            let mut d = match self.dor.as_ref() { Some(d0) => (**d0).clone(), None => DoRoot { cand: [Vec::new(), Vec::new()], mix: [Vec::new(), Vec::new()], v: 0.0, who: -1, on: Vec::new(), ow: Vec::new(), ow2: Vec::new(), next_at: 0, round: 1, added: [0, 0], force: Vec::new(), fcnt: Vec::new() } };
            self.do_close(&mut d);
            if !d.cand[0].is_empty() && !d.cand[1].is_empty() {
                pol_b.fill(0.0); pol_w.fill(0.0);
                for (&i, &x) in d.cand[0].iter().zip(&d.mix[0]) { pol_b[r.legal[i] as usize] = x as f32; }
                for (&j, &y) in d.cand[1].iter().zip(&d.mix[1]) { pol_w[r.legal[j] as usize] = y as f32; }
            }
        }
        SearchResult { pol_b, pol_w, value: if r.ntot != 0 { sw / r.ntot as f64 } else { r.value },
            legal: r.legal.clone(), n0: r.n0.clone(), n1: r.n1.clone(), w0: r.w0.clone(), w1: r.w1.clone() }
    }
}

/// The exponential, computed here (the algorithm of fdlibm's e_exp.c, as in the V8 engine of the browsers the app
/// was first tested in), so that the engine gives the same numbers natively, in WebAssembly and on every platform:
/// the stored hashes of the test traces (engine/test) rely on it.
pub fn exp(x: f64) -> f64 {
    const HALF: [f64; 2] = [0.5, -0.5];
    const O_THRESHOLD: f64 = 7.09782712893383973096e+02;
    const U_THRESHOLD: f64 = -7.45133219101941108420e+02;
    const LN2HI: [f64; 2] = [6.93147180369123816490e-01, -6.93147180369123816490e-01];
    const LN2LO: [f64; 2] = [1.90821492927058770002e-10, -1.90821492927058770002e-10];
    const INVLN2: f64 = 1.44269504088896338700e+00;
    const P1: f64 = 1.66666666666666019037e-01;
    const P2: f64 = -2.77777777770155933842e-03;
    const P3: f64 = 6.61375632143793436117e-05;
    const P4: f64 = -1.65339022054652515390e-06;
    const P5: f64 = 4.13813679705723846039e-08;
    const HUGE: f64 = 1.0e+300;
    const TWOM1000: f64 = 9.33263618503218878990e-302;
    let bits = x.to_bits();
    let mut hx = (bits >> 32) as u32;
    let xsb = ((hx >> 31) & 1) as usize;
    hx &= 0x7fff_ffff;
    if hx >= 0x4086_2E42 { // |x| >= 709.78...
        if hx >= 0x7ff0_0000 {
            if ((hx & 0xf_ffff) | bits as u32) != 0 { return x + x; } // NaN
            return if xsb == 0 { x } else { 0.0 };
        }
        if x > O_THRESHOLD { return HUGE * HUGE; }
        if x < U_THRESHOLD { return TWOM1000 * TWOM1000; }
    }
    let (mut x, mut hi, mut lo, mut k) = (x, 0.0f64, 0.0f64, 0i32);
    if hx > 0x3fd6_2e42 { // |x| > 0.5 ln2
        if hx < 0x3FF0_A2B2 { // and |x| < 1.5 ln2
            if x == 1.0 { return std::f64::consts::E; }
            hi = x - LN2HI[xsb]; lo = LN2LO[xsb]; k = 1 - xsb as i32 - xsb as i32;
        } else {
            k = (INVLN2 * x + HALF[xsb]) as i32;
            let t = k as f64;
            hi = x - t * LN2HI[0];
            lo = t * LN2LO[0];
        }
        x = hi - lo;
    } else if hx < 0x3e30_0000 { // |x| < 2**-28
        if HUGE + x > 1.0 { return 1.0 + x; }
    }
    let t = x * x;
    let c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
    if k == 0 { return 1.0 - ((x * c) / (c - 2.0) - x); }
    let y = 1.0 - ((lo - (x * c) / (2.0 - c)) - hi);
    let add = |y: f64, e: i32| f64::from_bits((((y.to_bits() >> 32) as u32).wrapping_add((e as u32) << 20) as u64) << 32 | (y.to_bits() & 0xffff_ffff));
    if k >= -1021 { if k == 1024 { return y * 2.0 * 8.98846567431158e307; } add(y, k) } else { add(y, k + 1000) * TWOM1000 }
}

#[cfg(test)]
mod tests {
    use super::{do_admit, do_plan};
    /// The double oracle's plan: most of the simulations for the first pass, the rest shared by the rounds.
    #[test]
    fn the_rounds_take_an_eighth() {
        assert_eq!(do_plan(400, 875, 2), (350, 25));
        assert_eq!(do_plan(100, 875, 2), (87, 6));
        assert_eq!(do_plan(100, 500, 4), (50, 12));
        assert_eq!(do_plan(1, 875, 2), (1, 1));
    }
    /// The double oracle's test of a response: enough visits, and the mean above the game's value by two standard errors.
    #[test]
    fn a_response_joins_only_on_evidence() {
        let f = |xs: &[f64], vc: f64| do_admit(xs.len() as i32, xs.iter().sum(), xs.iter().map(|x| x * x).sum(), vc);
        assert!(f(&[0.9, 0.9, 0.9], 0.0).is_none(), "three visits are too few, whatever they say");
        assert!(f(&[0.2, 0.2, 0.2, 0.2], 0.0).is_some(), "four visits, 0.2 above: in (the deviation counts as 0.1 at least)");
        assert!(f(&[0.05, 0.05, 0.05, 0.05], 0.0).is_none(), "0.05 above on four visits: not enough");
        assert!(f(&[1.0, -0.6, 1.0, -0.6], 0.0).is_none(), "a mean of 0.2 above with values far apart: noise");
        assert!(f(&[0.05; 64], 0.0).is_some(), "0.05 above on 64 steady visits: in");
        assert!(f(&[-0.3, -0.3, -0.3, -0.3], -0.6).is_some(), "the value is the player's own: -0.3 beats -0.6");
    }
}
