//! sgoz: the engine of the self-play trainer (Documents/SGo/sgoz, Python and PyTorch), on the app's engine.
//!
//! A pool runs many games at once. Each game's tree search stops whenever it needs the net, and the requests of all
//! games are handed to Python in one batch per net (sz_pending / sz_feed); the Monte Carlo agents and the random
//! playouts run here. The search is the decoupled PUCT of the trainer (simultaneous moves: per-player statistics at
//! each node, joint-action children), with KataGo's additions (Wu 2019): playout cap randomization, first-play
//! urgency reduction, root Dirichlet noise scaled to the number of legal moves, a decaying move temperature, and an
//! ownership target with every sample.
//!
//! A port of the C++ trainer (sgoz.cpp), step by step and draw by draw: a seed gives the same games and the same
//! samples (against the C++ built without contracting multiply-adds). The C interface is the same, so the Python
//! side (sgoz/lib.py) only builds this library instead. Not ported: the entanglement statistics
//! (sz_stat_branches; their columns of sz_gstats read -1), a paper experiment that stays with the C++ engine.
//!
//! Threads: sz_step, sz_pending_features and sz_feed run the games on threads, each game with its own scratch.
//! Values are Black's: +1 Black wins. Moves: 0..N-1 points, N = pass. One pool at a time per process.

// the code keeps the shape of the C++ it was ported from, line by line, so that the two can be compared; the C
// interface takes the pointers Python hands it
#![allow(clippy::needless_range_loop, clippy::suspicious_else_formatting, clippy::possible_missing_else, clippy::too_many_arguments, clippy::missing_safety_doc)]

use sgo_engine::fast::{mix64, Fast, Geo, GoGame, GoOpts, Pos, SGame, MAXC};
use sgo_engine::mt::{Gamma, Mt64};
use sgo_engine::rm::{RmNode, TableDo};
use sgo_engine::rules::{B, BAN, CLAUSE, DECO, EMPTY, FRESH, FROZEN, MUTUAL, NOC2, ORPHAN, PASS2, R, REDKO, STAGE1, TRAPG, W};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};

// ---------- the settings (sz_config and the setters) ----------
#[derive(Clone)]
struct Cfg {
    n: usize, nn: usize, na: usize, place: i32, orphan: bool, eyedef: bool, cap: i32,
    game: i32, komi: f64, ko: bool, clause: bool, deco: bool, pass2: bool, mate: bool, mate_every: i32, mate_tree: bool, open_sample: i32,
    /// The game's capture rule (rules::NOC2: no Condition 2), with the suicide clause or the ban: on unless set off (sz_set_noc2).
    noc2: bool,
    /// The ban on suicide (rules::BAN, the game's rules from level 5; sz_set_ban): a classical suicide is no move. The
    /// searches never visit one (their priors there are 0), and the policy targets and the moves drawn hold none.
    ban: bool,
    /// The single stage (rules::STAGE1, the game's rules from level 6; sz_set_stage1): a turn's captures are read with
    /// the turn itself as "this turn" only.
    stage1: bool,
    /// The suicidal capture on groups of trappers (rules::TRAPG, the game's rules from level 7; sz_set_trapg).
    trapg: bool,
    /// The plain capture leaving out the capturer's stone of this turn (rules::FRESH, the game's rules from level 8;
    /// sz_set_fresh).
    fresh: bool,
    /// Red stones blocking the plain and the suicidal capture only by the Ko clause, and the suicidal capture on the
    /// groups of the other color alone
    /// (rules::REDKO, the game's rules from level 9; sz_set_redko).
    redko: bool,
    /// The capture at a conflict (rules::MUTUAL, the game's rules from level 10; sz_set_mutual).
    mutual: bool,
    /// Mixed play (SGo): regret matching at each node among each player's rm_k moves of highest prior and the pass,
    /// exploring with the prior at the share rm_gamma; the policy targets are the players' mixes at the root, and the
    /// moves are drawn from them (sgo_engine::rm). 0: the decoupled PUCT with the visit shares. rm_mode: 0 regret matching
    /// at every node; 1 at the root only, the decoupled PUCT below; 2 the decoupled PUCT everywhere, the policy targets
    /// the visit shares, and the moves drawn from the solution of the root's matrix game (sgo_engine::rm::root_mix);
    /// 3 the double oracle at the root (DoRoot): the targets the visit shares, the moves drawn from its solved game;
    /// 4 the search as without mixed play, the moves drawn from the root's visit shares (temperature 1);
    /// 5 no search: the one-turn table of all the pairs of legal moves, each valued by the net at the position after it,
    /// solved by a double oracle (sgo_engine::rm::TableDo), the moves drawn from its mixes (matches only).
    rm_k: usize, rm_gamma: f32, rm_mode: u8,
    /// Mode 3: the first pass's share of the simulations in thousandths, and the number of rounds (the engine's
    /// DO_FIRST and DO_ROUNDS by default: sz_set_do).
    do_first: i32, do_rounds: i32,
    /// Mode 3, the other player's candidates (the engine's Search::do_cross): 0 not, 1 a round tries them first, 2 the
    /// static table (no rounds: both players' candidates in both lists, every pair visited do_fill times at least).
    do_cross: u8, do_fill: i32,
    /// Mode 2: the root's table also takes the replies it lacks (sgo_engine::rm::root_mix, by_reply; sz_set_cand).
    cand: bool,
    /// The solved backups (sgo_engine's Search::solve_min; sz_set_solve): a node below the root with at least this many
    /// visits reports to its parent its solved table's value in place of its mean. 0: off.
    solve_min: i32,
    /// Self-play: after each full search the one-turn table of the position (mode 5's) is solved on the net too, and its
    /// value is the sample's second value target (Out::zt; sz_set_tv): the value of Shapley's backward induction one
    /// turn deep on the net, which a net trained on it approaches at every position self-play keeps reaching.
    tv: bool,
}
impl Cfg {
    // (FROZEN: the checkmate count's frozen zones, with checkmate and the decoherence, as the game's rules; NOC2: the
    // game's capture rule, with the suicide clause)
    fn flags(&self) -> i32 { self.place | if self.orphan { ORPHAN } else { 0 } | if self.clause && !self.ban { CLAUSE } else { 0 } | if self.deco { DECO } else { 0 } | if self.pass2 { PASS2 } else { 0 } | if self.mate && self.deco { FROZEN } else { 0 } | if (self.clause || self.ban) && self.noc2 { NOC2 } else { 0 } | if self.ban { BAN } else { 0 } | if self.stage1 { STAGE1 } else { 0 } | if self.trapg { TRAPG } else { 0 } | if self.fresh { FRESH } else { 0 } | if self.redko { REDKO } else { 0 } | if self.mutual { MUTUAL } else { 0 } }
    fn fast(&self) -> Fast { Fast::new(self.n, self.flags(), self.eyedef) }
    fn go(&self) -> GoOpts { GoOpts { ko: self.ko, komi: self.komi, cap: self.cap } }
}
static CFG: Mutex<Option<Cfg>> = Mutex::new(None);
static THREADS: AtomicUsize = AtomicUsize::new(0);
static ENT: AtomicBool = AtomicBool::new(false);
fn cfg() -> Cfg { CFG.lock().unwrap().clone().expect("sz_config first") }
fn with_cfg(f: impl FnOnce(&mut Cfg)) { let mut c = CFG.lock().unwrap(); f(c.as_mut().expect("sz_config first")); }

// ---------- features ----------
const FS1_C: usize = 22;
const FS2_C: usize = 15;
fn nplanes(fs: i32) -> usize { match fs { 0 => 8, 1 => FS1_C, _ => FS2_C } }
/// The liberties of each chain (by its representative): the empty points next to it.
fn lib_counts(geo: &Geo, p: &Pos, lib: &mut Vec<i32>) {
    lib.clear(); lib.resize(geo.nn, 0);
    for e in 0..geo.nn {
        if p.k[e] != EMPTY { continue; }
        let mut seen = [0i16; 4]; let mut ns = 0;
        for &q in geo.nbrs(e) {
            let q = q as usize; if p.k[q] == EMPTY { continue; }
            let r = p.cid[q];
            if !seen[..ns].contains(&r) { seen[ns] = r; ns += 1; lib[r as usize] += 1; }
        }
    }
}
/// 0 black, 1 white, 2 q, 3 empty, 4-6 b/w/q placed last turn, 7-9 two turns ago, 10-12 three turns ago, 13/14 b/w
/// chains with no liberty, 15/16 with one, 17/18 with two, 19 q chains with at most one, 20 ones, 21 turn / cap.
/// Feature set 0: the 8 planes of the first nets (g1..g35). Set 1 is the app's (sgo_engine::search::features_of).
fn features(c: &Cfg, geo: &Geo, g: &SGame, fs: i32, x: &mut [f32]) {
    let n = geo.nn; let t = g.next; let (k, s) = (&g.p.k, &g.p.s);
    x[..nplanes(fs) * n].fill(0.0);
    if fs == 0 {
        for p in 0..n {
            let (kp, st) = (k[p], s[p] as i32);
            if kp == B { x[p] = 1.0; } if kp == W { x[n + p] = 1.0; } if kp == R { x[2 * n + p] = 1.0; }
            if kp == B && st == t - 1 { x[3 * n + p] = 1.0; } if kp == W && st == t - 1 { x[4 * n + p] = 1.0; } if kp == R && st == t - 1 { x[5 * n + p] = 1.0; }
            if kp == EMPTY { x[6 * n + p] = 1.0; } x[7 * n + p] = 1.0;
        }
        return;
    }
    // the planes of the app's search, the one definition (sgo_engine::search::features_of)
    sgo_engine::search::features_of(n, |p| geo.nbrs(p), &k[..n], &s[..n], t, c.cap, &mut x[..FS1_C * n]);
}
/// The final owner: +1 a black stone or an empty region touching black only, -1 likewise white, 0 otherwise.
fn ownership(geo: &Geo, k: &[i8], own: &mut [f32]) {
    let n = geo.nn; let mut reg = vec![-1i32; n]; let mut st: Vec<usize> = Vec::new();
    for p in 0..n { own[p] = if k[p] == B { 1.0 } else if k[p] == W { -1.0 } else { 0.0 }; }
    for p in 0..n {
        if k[p] != EMPTY || reg[p] >= 0 { continue; }
        let mut cells = Vec::new(); let (mut tb, mut tw) = (false, false); st.clear(); st.push(p); reg[p] = p as i32;
        while let Some(u) = st.pop() {
            cells.push(u);
            for &q in geo.nbrs(u) { let q = q as usize; let kq = k[q];
                if kq == EMPTY { if reg[q] < 0 { reg[q] = p as i32; st.push(q); } } else if kq == B { tb = true; } else if kq == W { tw = true; } }
        }
        let v = if tb && !tw { 1.0 } else if tw && !tb { -1.0 } else { 0.0 };
        for &u in &cells { own[u] = v; }
    }
}

// ---------- the search ----------
#[derive(Clone, Copy, Default)]
struct Params { cpuct: f32, fpu: f32, mix: f32 }
struct Node {
    g: SGame, terminal: bool, expanded: bool, value: f32,
    legal: Vec<i16>, p: [Vec<f32>; 2], w: [Vec<f32>; 2], nc: [Vec<i32>; 2], ntot: i32, child: HashMap<i32, usize>,
    /// With the ban (Cfg::ban): per legal move, 1 when Black may not play it, 2 when White may not; empty without.
    ban: Vec<u8>,
    rm: Option<Box<RmNode>>, // mixed play (Cfg::rm_k)
    /// The solved backups: the simulations through the node, the sum of the values it reported to its parent (Black's),
    /// its table's last value and the visits it was solved at.
    qn: i32, qs: f64, vs: f64, vs_at: i32,
}
/// Mixed play, mode 3: the double oracle at the root (the app's search.rs, mode 3). The first pass (Cfg::do_first of
/// the simulations) is the decoupled PUCT; its most visited moves are each player's candidates, and their matrix game
/// is solved (mode 2's). Then Cfg::do_rounds rounds, one player at a time: at the root the other's move is drawn from his current mix, and the
/// player chooses by PUCT among ALL his moves on this round's statistics (an untried move counts as the game's value
/// less the first-play reduction, noise or not: a round looks for an answer, it does not explore). A move outside his
/// candidates joins them when it passes the engine's test (sgo_engine::search::do_admit: enough visits, its mean less
/// two standard errors above the game's value), and the game is solved again. The root's visits then hold the PUCT's,
/// the mixes' and the best responses' (the policy targets).
#[derive(Clone)]
struct DoRoot {
    cand: [Vec<usize>; 2], mix: [Vec<f64>; 2], v: f64,
    /// The round under way: whose best response (-1: the first pass); his moves' visits and summed values in it.
    who: i32, on: Vec<i32>, ow: Vec<f64>, ow2: Vec<f64>, // (ow2: the summed squares of the values)
    next_at: i32, round: i32,
    /// The round's moves to try first, DO_MIN times each (the other player's candidates, with Cfg::do_cross 1).
    force: Vec<usize>,
    /// The static table (Cfg::do_cross 2; who == 2): each cell's visits (Black's candidate x * |White's| + White's y).
    fcnt: Vec<u32>,
}
use sgo_engine::search::{do_admit, do_plan, DO_FIRST, DO_MIN, DO_ROUNDS};
/// A double oracle's table, for its player's opponent's move (SGOZ_PROBE): the searching player (0 Black), the root's
/// moves, the opponent's candidates and their shares in his mix, each of the opponent's moves' value for Black against
/// the player's own mix (sgo_engine::rm::against_mix), and the game's value for Black.
struct Probe { me: usize, legal: Vec<i16>, cand: Vec<usize>, w: Vec<f64>, pay: Vec<f64>, v: f64 }
/// The file of the probes: the environment's SGOZ_PROBE when it names one, a line a turn of a player in mode 3
/// (Pool::probe_turn); opened again when the name changes.
static PROBE: Mutex<Option<(String, std::fs::File)>> = Mutex::new(None);
fn probing() -> bool { std::env::var_os("SGOZ_PROBE").map_or(false, |p| !p.is_empty()) }
fn probe_write(line: &str) {
    let Ok(path) = std::env::var("SGOZ_PROBE") else { return }; if path.is_empty() { return; }
    let Ok(mut g) = PROBE.lock() else { return };
    if g.as_ref().map_or(true, |(p, _)| *p != path) { *g = std::fs::OpenOptions::new().create(true).append(true).open(&path).ok().map(|f| (path.clone(), f)); }
    if let Some((_, f)) = g.as_mut() { use std::io::Write; let _ = f.write_all(line.as_bytes()); }
}
impl DoRoot { fn new() -> DoRoot { DoRoot { cand: [Vec::new(), Vec::new()], mix: [Vec::new(), Vec::new()], v: 0.0, who: -1, on: Vec::new(), ow: Vec::new(), ow2: Vec::new(), next_at: 0, round: 1, force: Vec::new(), fcnt: Vec::new() } } }

#[derive(Default)]
struct Tree { nodes: Vec<Node>, root: usize, sims: i32, target: i32, noise: bool, path: Vec<[usize; 3]>, pending: i32,
    /// Mixed play, mode 2: the root's joint moves (Black's legal index * |legal| + White's): visits, the sum of Black's values.
    joint: Option<HashMap<usize, (u32, f64)>>,
    /// Mixed play in this search (Cfg::rm_k > 0 and the searching player's own switch, Player::rm), and its mode (Cfg::rm_mode).
    rm: bool, mode: u8,
    /// Mode 3: the double oracle's state; the first pass's share (thousandths), the rounds of this search, the other's
    /// candidates (0 not, 1 first in a round, 2 the static table) and the static table's visits a pair.
    dor: Option<Box<DoRoot>>, dop: [i32; 4],
    /// Mode 2: the root's table also takes the replies it lacks (Cfg::cand, or the player's own: Player::cand).
    cand: bool,
    /// The solved backups' threshold in this search (Cfg::solve_min, or the player's own: Player::solve; 0 off), and the
    /// node the path of the simulation under way ends at; a table's moves a player (Cfg::rm_k, 8 without it).
    solve: i32, leaf: usize, solve_k: usize,
    /// Mode 5: the one-turn table's double oracle (once the root's priors are known).
    tab: Option<Box<TableDo>> }

impl Tree {
    /// rm: mixed play in this search, in that mode (None: not mixed).
    fn reset(&mut self, c: &Cfg, f: &mut Fast, g: &SGame, target: i32, noise: bool, rm: Option<u8>, dop: [i32; 4], cand: i32, solve: i32) {
        self.rm = rm.is_some() && (c.rm_k > 0 || rm == Some(5)); self.mode = rm.unwrap_or(0); self.tab = None; // (the table needs no candidates' setting)
        let table = self.rm && self.mode == 5; // (the table: as many net evaluations as its double oracle asks for, a node at a time)
        let target = if table { (c.na * c.na + 2) as i32 } else { target };
        self.nodes.clear(); self.nodes.reserve(if table { 2 } else { target as usize + 2 });
        self.root = self.new_node(c, f, g.clone()); self.sims = 0; self.target = target; self.noise = noise; self.path.clear(); self.pending = -1;
        self.joint = if self.rm && (self.mode == 2 || self.mode == 3) { Some(HashMap::new()) } else { None };
        self.dor = None; self.dop = [if dop[0] > 0 { dop[0] } else { c.do_first }, if dop[1] > 0 { dop[1] } else { c.do_rounds }, match dop[2] { 1 => 1, 2 => 0, 3 => 2, _ => c.do_cross as i32 }, if dop[3] > 0 { dop[3] } else { c.do_fill }];
        self.cand = match cand { 1 => false, 2 => true, _ => c.cand };
        self.solve = match solve { 0 => c.solve_min, 1 => 0, x => x.max(0) }; self.solve_k = if c.rm_k > 0 { c.rm_k } else { 8 };
    }
    fn new_node(&mut self, c: &Cfg, f: &mut Fast, g: SGame) -> usize {
        let mut terminal = g.ended || g.next > c.cap; let mut value = 0.0f32;
        if terminal { let m = f.margin(&g.p.k); value = if m > 0 { 1.0 } else if m < 0 { -1.0 } else { 0.0 }; }
        else if c.mate && c.mate_tree && (g.next - 1) % c.mate_every == 0 {
            if let Some((by, _)) = f.mate_check(c.cap, &g) { terminal = true; value = if by == B { 1.0 } else { -1.0 }; }
        }
        self.nodes.push(Node { g, terminal, expanded: false, value, legal: Vec::new(), p: [Vec::new(), Vec::new()], w: [Vec::new(), Vec::new()], nc: [Vec::new(), Vec::new()], ntot: 0, child: HashMap::new(), ban: Vec::new(), rm: None, qn: 0, qs: 0.0, vs: 0.0, vs_at: 0 });
        self.nodes.len() - 1
    }
    fn select(&self, nd: &Node, c: usize, pr: &Params, at_root: bool) -> usize {
        let l = nd.legal.len(); let sq = (nd.ntot as f32 + 1.0).sqrt(); let mut best = -1e30f32; let mut bi = 0;
        let (mut sw, mut pexp) = (0f32, 0f32);
        for i in 0..l { sw += nd.w[c][i]; if nd.nc[c][i] != 0 { pexp += nd.p[c][i]; } }
        let parent = if nd.ntot != 0 { sw / nd.ntot as f32 } else if c == 0 { nd.value } else { -nd.value };
        let fpu = parent - if at_root && self.noise { 0.0 } else { pr.fpu * pexp.sqrt() };
        for i in 0..l {
            if nd.ban.get(i).is_some_and(|&b| b & (1 << c) != 0) { continue; } // (a move the ban forbids him)
            let q = if nd.nc[c][i] != 0 { nd.w[c][i] / nd.nc[c][i] as f32 } else { fpu };
            let s = q + pr.cpuct * nd.p[c][i] * sq / (1 + nd.nc[c][i]) as f32;
            if s > best { best = s; bi = i; }
        }
        bi
    }
    /// Descends until the net is needed (true, `pending` set) or a simulation completed (false).
    fn descend(&mut self, c: &Cfg, f: &mut Fast, pr: &Params, rng: &mut Mt64) -> bool {
        if self.rm && self.mode == 5 { return self.descend_table(c, f); }
        self.path.clear(); let mut ni = self.root;
        if self.rm && self.mode == 3 && self.nodes[ni].expanded { self.do_step(c.rm_k); }
        loop {
            if self.nodes[ni].terminal { let v = self.nodes[ni].value; self.leaf = ni; self.backup(v); return false; }
            if !self.nodes[ni].expanded { self.pending = ni as i32; self.leaf = ni; return true; }
            let dsel = if ni != self.root { None } else { match self.dor.as_ref().map(|d| d.who) { // mode 3: the static table's next pair, or a round of the double oracle
                Some(2) => self.do_fill_next(),
                Some(w) if w >= 0 => { let u = (rng.next_u64() >> 11) as f64 / (1u64 << 53) as f64; Some(self.do_select(pr, u)) }
                _ => None } };
            let (ib, iw) = if let Some(p) = dsel { p } else if let Some(rm) = self.nodes[ni].rm.as_mut() { // mixed play: both players by regret matching
                let u = [(rng.next_u64() >> 11) as f64 / (1u64 << 53) as f64, (rng.next_u64() >> 11) as f64 / (1u64 << 53) as f64];
                let (i, j) = rm.choose(c.rm_gamma as f64, u, [None, None]);
                (rm.cand[0][i] as usize, rm.cand[1][j] as usize)
            } else { let nd = &self.nodes[ni]; (self.select(nd, 0, pr, ni == self.root), self.select(nd, 1, pr, ni == self.root)) };
            let nd = &self.nodes[ni];
            let key = (ib * nd.legal.len() + iw) as i32;
            self.path.push([ni, ib, iw]);
            match nd.child.get(&key) {
                Some(&ci) => ni = ci,
                None => {
                    let mut g2 = nd.g.clone(); let (mb, mw) = (nd.legal[ib] as i32, nd.legal[iw] as i32); let nn = c.nn as i32;
                    f.sgo_turn(c.cap, &mut g2, if mb == nn { -1 } else { mb }, if mw == nn { -1 } else { mw });
                    let ci = self.new_node(c, f, g2); self.nodes[ni].child.insert(key, ci); ni = ci;
                }
            }
        }
    }
    /// Mode 5: the root first (its priors give each player's first candidate), then the pairs the table's double oracle
    /// asks for, one at a time: an ended game by its result, another by the net (true: `pending` set). The table solved,
    /// the search is over (target = sims).
    fn descend_table(&mut self, c: &Cfg, f: &mut Fast) -> bool {
        self.path.clear(); let r = self.root;
        if self.nodes[r].terminal { self.sims += 1; self.target = self.sims; return false; }
        if !self.nodes[r].expanded { self.pending = r as i32; self.leaf = r; return true; }
        if self.tab.is_none() {
            let nd = &self.nodes[r]; let top = |p: &Vec<f32>| (0..p.len()).fold(0, |b, i| if p[i] > p[b] { i } else { b });
            self.tab = Some(Box::new(TableDo::new(nd.legal.len(), [&[top(&nd.p[0])], &[top(&nd.p[1])]])));
        }
        loop {
            let Some((i, j)) = self.tab.as_mut().unwrap().next() else { self.target = self.sims; return false; };
            let nd = &self.nodes[r]; let mut g2 = nd.g.clone(); let (mb, mw) = (nd.legal[i] as i32, nd.legal[j] as i32); let nn = c.nn as i32;
            f.sgo_turn(c.cap, &mut g2, if mb == nn { -1 } else { mb }, if mw == nn { -1 } else { mw });
            self.nodes.truncate(r + 1); // (the last pair's node is not kept)
            let ci = self.new_node(c, f, g2);
            if self.nodes[ci].terminal { let v = self.nodes[ci].value as f64; self.tab.as_mut().unwrap().put(i, j, v); self.sims += 1; if self.sims >= self.target { return false; } continue; }
            self.path.push([r, i, j]); self.pending = ci as i32; self.leaf = ci; return true;
        }
    }
    // (bottom up: with the solved backups a node passes up the value its table gives)
    fn backup(&mut self, v: f32) {
        if self.rm && self.mode == 5 { // the table: the pair's value
            if let (Some(s), Some(t)) = (self.path.first(), self.tab.as_mut()) { t.put(s[1], s[2], v as f64); }
            self.sims += 1; return;
        }
        let mut up = v as f64;
        if self.solve > 0 { let nd = &mut self.nodes[self.leaf]; nd.qn += 1; nd.qs += up; }
        for u in (0..self.path.len()).rev() {
            let s = self.path[u];
            if u == 0 { if let Some(j) = self.joint.as_mut() { // (the path starts at the root)
                let e = j.entry(s[1] * self.nodes[s[0]].legal.len() + s[2]).or_insert((0, 0.0)); e.0 += 1; e.1 += up;
                if let Some(d) = self.dor.as_mut() { if d.who == 0 || d.who == 1 { let c = d.who as usize; let x = if c == 0 { up } else { -up }; d.on[s[1 + c]] += 1; d.ow[s[1 + c]] += x; d.ow2[s[1 + c]] += x * x; } }
            } }
            let nd = &mut self.nodes[s[0]]; nd.nc[0][s[1]] += 1; nd.w[0][s[1]] += up as f32; nd.nc[1][s[2]] += 1; nd.w[1][s[2]] -= up as f32; nd.ntot += 1;
            if let Some(rm) = nd.rm.as_mut() { if let (Some(i), Some(j)) = (rm.index_of(0, s[1]), rm.index_of(1, s[2])) { rm.update(i, j, up); } }
            if self.solve > 0 && u > 0 { up = self.reported(s[0], up); let nd = &mut self.nodes[s[0]]; nd.qn += 1; nd.qs += up; }
        }
        self.sims += 1;
    }
    /// The solved backups: what node ni passes up for a simulation whose value reached it as `up` (the app's search.rs).
    fn reported(&mut self, ni: usize, up: f64) -> f64 {
        if self.nodes[ni].ntot < self.solve { return up; }
        if sgo_engine::rm::solve_due(self.nodes[ni].ntot, self.nodes[ni].vs_at) {
            let nd = &self.nodes[ni]; let l = nd.legal.len(); let k = self.solve_k;
            let m: [Vec<f64>; 2] = [nd.w[0].iter().map(|&x| x as f64).collect(), nd.w[1].iter().map(|&x| -x as f64).collect()]; // (w[1] holds White's values)
            let v = sgo_engine::rm::node_value(k, [&nd.nc[0], &nd.nc[1]], [&m[0], &m[1]], |i, j| nd.child.get(&((i * l + j) as i32)).map_or((0, 0.0), |&c| { let ch = &self.nodes[c]; (ch.qn as u32, ch.qs) }));
            let nd = &mut self.nodes[ni]; nd.vs = v; nd.vs_at = nd.ntot;
        }
        let nd = &self.nodes[ni]; (nd.qn + 1) as f64 * nd.vs - nd.qs
    }
    /// The net's answer for the pending node: logits (Black's, White's, NA each) and Black's value.
    fn expand(&mut self, c: &Cfg, f: &mut Fast, lb: &[f32], lw: &[f32], v0: f32, pr: &Params, rng: &mut Mt64) {
        let pi = self.pending as usize; let is_root = pi == self.root; let noise = self.noise;
        let nn = c.nn;
        let mut v = v0;
        let nd = &mut self.nodes[pi];
        nd.legal.clear(); for p in 0..nn { if nd.g.p.k[p] == EMPTY { nd.legal.push(p as i16); } } nd.legal.push(nn as i16);
        let l = nd.legal.len();
        if pr.mix > 0.0 { let m = f.sgo_playout(c.cap, &nd.g, rng); let z = if m > 0 { 1.0f32 } else if m < 0 { -1.0 } else { 0.0 }; v = (1.0 - pr.mix) * v + pr.mix * z; }
        nd.value = v;
        for cc in 0..2 {
            let lg = if cc == 0 { lb } else { lw };
            nd.p[cc].clear(); nd.p[cc].resize(l, 0.0); nd.w[cc].clear(); nd.w[cc].resize(l, 0.0); nd.nc[cc].clear(); nd.nc[cc].resize(l, 0);
            let mut mx = -1e30f32; for i in 0..l { let x = lg[nd.legal[i] as usize]; if mx < x { mx = x; } }
            let mut s = 0f32; for i in 0..l { nd.p[cc][i] = (lg[nd.legal[i] as usize] - mx).exp(); s += nd.p[cc][i]; }
            for i in 0..l { nd.p[cc][i] /= s; }
        }
        if is_root && noise { // Dirichlet noise, alpha = 0.03 * 361 / |legal| (AlphaZero's Go value scaled to the legal moves, as KataGo)
            let mut gd = Gamma::new(10.83f32 / l as f32); let mut r = Mt64::new(rng.next_u64());
            for cc in 0..2 {
                let mut d = vec![0f32; l]; let mut s = 0f32;
                for i in 0..l { d[i] = gd.sample(&mut r); s += d[i]; }
                if s > 0.0 { for i in 0..l { nd.p[cc][i] = 0.75f32 * nd.p[cc][i] + 0.25f32 * d[i] / s; } }
            }
        }
        nd.ban.clear();
        if c.ban { // the moves the ban forbids: no prior, no visit (rules::BAN)
            nd.ban.resize(l, 0);
            for i in 0..l - 1 { let a = nd.legal[i] as usize; if f.eng.suicide_at(&nd.g.p.k[..nn], a, B) { nd.ban[i] |= 1; } if f.eng.suicide_at(&nd.g.p.k[..nn], a, W) { nd.ban[i] |= 2; } }
            for cc in 0..2 {
                let mut s = 0f32; for i in 0..l { if nd.ban[i] & (1 << cc) != 0 { nd.p[cc][i] = 0.0; } s += nd.p[cc][i]; }
                if s > 0.0 { for i in 0..l { nd.p[cc][i] /= s; } }
            }
        }
        if self.rm && (self.mode == 0 || (self.mode == 1 && is_root)) { nd.rm = Some(Box::new(RmNode::new([&nd.p[0], &nd.p[1]], c.rm_k, l - 1, [None, None], v as f64))); } // (after the root's noise)
        nd.expanded = true; self.pending = -1;
        self.backup(v);
    }
    /// The visit shares at the root over all NA moves; with mixed play, the players' mixes.
    /// With the ban: a banned move's share of a root policy goes to the pass (the move would be one).
    fn unban(&self, na: usize, pb: &mut [f32], pw: &mut [f32]) {
        let nd = &self.nodes[self.root]; if nd.ban.is_empty() { return; }
        for i in 0..nd.ban.len() {
            let a = nd.legal[i] as usize; if a + 1 >= na { continue; }
            if nd.ban[i] & 1 != 0 { pb[na - 1] += pb[a]; pb[a] = 0.0; }
            if nd.ban[i] & 2 != 0 { pw[na - 1] += pw[a]; pw[a] = 0.0; }
        }
    }
    fn policy(&self, na: usize, pb: &mut [f32], pw: &mut [f32]) {
        self.policy0(na, pb, pw); self.unban(na, pb, pw);
    }
    fn policy0(&self, na: usize, pb: &mut [f32], pw: &mut [f32]) {
        let nd = &self.nodes[self.root]; pb[..na].fill(0.0); pw[..na].fill(0.0);
        if let Some(rm) = nd.rm.as_ref() {
            for (li, x) in rm.mix(0) { pb[nd.legal[li] as usize] = x as f32; }
            for (li, x) in rm.mix(1) { pw[nd.legal[li] as usize] = x as f32; }
            return;
        }
        let t = nd.ntot.max(1) as f32;
        for i in 0..nd.legal.len() { pb[nd.legal[i] as usize] = nd.nc[0][i] as f32 / t; pw[nd.legal[i] as usize] = nd.nc[1][i] as f32 / t; }
    }
    /// Mixed play, modes 2 and 3: the players' mixes from the root's matrix game, mode 3's after its last round (false:
    /// neither mode, or no visits).
    fn root_mix(&self, k: usize, na: usize, pb: &mut [f32], pw: &mut [f32]) -> bool {
        let r = self.root_mix0(k, na, pb, pw); if r { self.unban(na, pb, pw); } r
    }
    fn root_mix0(&self, k: usize, na: usize, pb: &mut [f32], pw: &mut [f32]) -> bool {
        if self.rm && self.mode == 5 { // the one-turn table's mixes
            let (Some(t), nd) = (self.tab.as_ref(), &self.nodes[self.root]) else { return false };
            pb[..na].fill(0.0); pw[..na].fill(0.0);
            for (li, x) in t.mix(0) { pb[nd.legal[li] as usize] = x as f32; }
            for (li, x) in t.mix(1) { pw[nd.legal[li] as usize] = x as f32; }
            return true;
        }
        let (Some(j), nd) = (self.joint.as_ref(), &self.nodes[self.root]) else { return false };
        if self.mode == 3 {
            if nd.ntot == 0 { return false; }
            let mut d = match self.dor.as_ref() { Some(d) => (**d).clone(), None => DoRoot::new() };
            self.do_close(k, &mut d);
            if d.cand[0].is_empty() || d.cand[1].is_empty() { return false; }
            pb[..na].fill(0.0); pw[..na].fill(0.0);
            for (&i, &x) in d.cand[0].iter().zip(&d.mix[0]) { pb[nd.legal[i] as usize] = x as f32; }
            for (&i, &y) in d.cand[1].iter().zip(&d.mix[1]) { pw[nd.legal[i] as usize] = y as f32; }
            return true;
        }
        let l = nd.legal.len();
        let m: [Vec<f64>; 2] = [nd.w[0].iter().map(|&x| x as f64).collect(), nd.w[1].iter().map(|&x| -x as f64).collect()]; // (w[1] holds White's values)
        let mx = sgo_engine::rm::root_mix(k, [&nd.nc[0], &nd.nc[1]], [&m[0], &m[1]], |a, b| j.get(&(a * l + b)).copied().unwrap_or((0, 0.0)), self.cand);
        if mx[0].is_empty() { return false; }
        pb[..na].fill(0.0); pw[..na].fill(0.0);
        for &(i, x) in &mx[0] { pb[nd.legal[i] as usize] = x as f32; }
        for &(i, y) in &mx[1] { pw[nd.legal[i] as usize] = y as f32; }
        true
    }
    /// Mode 3: the table after the last round, for the opponent's move (Probe); me: the searching player.
    fn probe(&self, k: usize, me: usize) -> Option<Probe> {
        if !(self.rm && self.mode == 3) { return None; }
        let (Some(j), nd) = (self.joint.as_ref(), &self.nodes[self.root]) else { return None };
        if nd.ntot == 0 { return None; }
        let mut d = match self.dor.as_ref() { Some(d) => (**d).clone(), None => DoRoot::new() };
        self.do_close(k, &mut d);
        if d.cand[0].is_empty() || d.cand[1].is_empty() { return None; }
        let l = nd.legal.len();
        let m: [Vec<f64>; 2] = [nd.w[0].iter().map(|&x| x as f64).collect(), nd.w[1].iter().map(|&x| -x as f64).collect()]; // (as root_mix)
        let (rows, cols) = sgo_engine::rm::against_mix(&d.cand[0], &d.cand[1], &d.mix[0], &d.mix[1], [&nd.nc[0], &nd.nc[1]], [&m[0], &m[1]], |a, b| j.get(&(a * l + b)).copied().unwrap_or((0, 0.0)));
        let o = 1 - me;
        Some(Probe { me, legal: nd.legal.clone(), cand: d.cand[o].clone(), w: d.mix[o].clone(), pay: if me == 0 { cols } else { rows }, v: d.v })
    }
    // ----- mode 3: the double oracle at the root -----
    /// The end of a stage: after the first pass the candidates are the most visited moves; after a round the best
    /// response found joins its player's candidates if it passes the test (do_admit); the game is solved.
    fn do_close(&self, k: usize, d: &mut DoRoot) {
        let r = &self.nodes[self.root];
        if d.who < 0 {
            d.cand = [sgo_engine::rm::top_moves(&r.nc[0], k), sgo_engine::rm::top_moves(&r.nc[1], k)];
            if self.dop[2] == 2 && !d.cand[0].is_empty() && !d.cand[1].is_empty() { // the static table: each player's candidates and the other's
                let (b, w) = (d.cand[0].clone(), d.cand[1].clone());
                let ban = &self.nodes[self.root].ban; let free = |i: usize, c: usize| !ban.get(i).is_some_and(|&x| x & (1 << c) != 0); // (never a move the ban forbids its new player, 1.5)
                for &j in &w { if !d.cand[0].contains(&j) && free(j, 0) { d.cand[0].push(j); } }
                for &i in &b { if !d.cand[1].contains(&i) && free(i, 1) { d.cand[1].push(i); } }
            }
        }
        else if d.who == 0 || d.who == 1 {
            let c = d.who as usize; let vc = if c == 0 { d.v } else { -d.v };
            let (mut best, mut bi) = (vc, None);
            for i in 0..d.on.len() {
                if d.cand[c].contains(&i) { continue; }
                if let Some(lcb) = do_admit(d.on[i], d.ow[i], d.ow2[i], vc) { if lcb > best { best = lcb; bi = Some(i); } }
            }
            if let Some(i) = bi { d.cand[c].push(i); }
        }
        if d.cand[0].is_empty() || d.cand[1].is_empty() { return; }
        let (Some(j), l) = (self.joint.as_ref(), r.legal.len()) else { return };
        let m: [Vec<f64>; 2] = [r.w[0].iter().map(|&x| x as f64).collect(), r.w[1].iter().map(|&x| -x as f64).collect()]; // (w[1] holds White's values)
        let (x, y, v) = sgo_engine::rm::pair_game(&d.cand[0], &d.cand[1], [&r.nc[0], &r.nc[1]], [&m[0], &m[1]], |a, b| j.get(&(a * l + b)).copied().unwrap_or((0, 0.0)));
        d.mix = [x, y]; d.v = v;
    }
    /// Before a descent: the stage ends when its simulations are done, and the next player's round begins.
    fn do_step(&mut self, k: usize) {
        let mut d = match self.dor.take() { Some(d) => d, None => {
            let (first, round) = do_plan(self.target, self.dop[0], self.dop[1]);
            let mut d = Box::new(DoRoot::new()); d.next_at = first; d.round = round; d
        } };
        if self.sims >= d.next_at && self.sims < self.target && d.who != 2 {
            self.do_close(k, &mut d);
            if self.dop[2] == 2 && !d.cand[0].is_empty() && !d.cand[1].is_empty() { // the static table: its cells' visits so far
                let (l, j) = (self.nodes[self.root].legal.len(), self.joint.as_ref());
                d.fcnt = d.cand[0].iter().flat_map(|&a| d.cand[1].iter().map(move |&b| (a, b))).map(|(a, b)| j.and_then(|j| j.get(&(a * l + b))).map_or(0, |e| e.0)).collect();
                d.who = 2; d.next_at = self.target;
            } else if !d.cand[0].is_empty() && !d.cand[1].is_empty() {
                let l = self.nodes[self.root].legal.len();
                d.who = if d.who < 0 { 0 } else { 1 - d.who }; d.on = vec![0; l]; d.ow = vec![0.0; l]; d.ow2 = vec![0.0; l];
                let (c, o) = (d.who as usize, 1 - d.who as usize);
                let ban = &self.nodes[self.root].ban; // (the other's candidates, but never one the ban forbids this player, 1.5)
                d.force = if self.dop[2] == 1 { d.cand[o].iter().copied().filter(|i| !d.cand[c].contains(i) && !ban.get(*i).is_some_and(|&x| x & (1 << c) != 0)).collect() } else { Vec::new() };
            }
            if d.who != 2 { d.next_at += d.round; }
        }
        self.dor = Some(d);
    }
    /// The static table: the pair to visit next, the cell with the fewest visits among those under the fill (None:
    /// every cell has them, and the search goes on as usual). Returns (Black's legal index, White's).
    fn do_fill_next(&mut self) -> Option<(usize, usize)> {
        let fill = self.dop[3].max(0) as u32; let d = self.dor.as_mut()?;
        let (k, &n) = d.fcnt.iter().enumerate().min_by_key(|&(_, &n)| n)?;
        if n >= fill { return None; }
        d.fcnt[k] += 1;
        let kw = d.cand[1].len(); Some((d.cand[0][k / kw], d.cand[1][k % kw]))
    }
    /// A descent of a round at the root: the other's move from his mix (u uniform in [0, 1)), the player's by PUCT among
    /// all his moves on the round's statistics. Returns (Black's legal index, White's).
    fn do_select(&self, pr: &Params, u: f64) -> (usize, usize) {
        let d = self.dor.as_ref().unwrap(); let nd = &self.nodes[self.root];
        let c = d.who as usize; let o = 1 - c;
        let mut jo = d.cand[o][d.cand[o].len() - 1]; let mut acc = 0.0;
        for (x, &li) in d.mix[o].iter().zip(&d.cand[o]) { acc += x; if u < acc { jo = li; break; } }
        let tot: i32 = d.on.iter().sum(); let sq = ((tot + 1) as f64).sqrt(); let vc = if c == 0 { d.v } else { -d.v };
        let mut pexp = 0.0; for i in 0..nd.legal.len() { if d.on[i] != 0 { pexp += nd.p[c][i] as f64; } }
        let fpu = vc - pr.fpu as f64 * pexp.sqrt();
        let (mut best, mut bi) = (-1e30f64, 0usize);
        if let Some(&i) = d.force.iter().find(|&&i| d.on[i] < DO_MIN) { best = 1e30; bi = i; } // (the other's candidates first)
        for i in 0..nd.legal.len() {
            if nd.ban.get(i).is_some_and(|&b| b & (1 << c) != 0) { continue; }
            let q = if d.on[i] != 0 { d.ow[i] / d.on[i] as f64 } else { fpu };
            let sc = q + pr.cpuct as f64 * nd.p[c][i] as f64 * sq / (1 + d.on[i]) as f64;
            if sc > best { best = sc; bi = i; }
        }
        if c == 0 { (bi, jo) } else { (jo, bi) }
    }
}

// ---------- Go: positional superko in the games, simple ko inside the search and the playouts ----------
/// Go features: 0 black, 1 white, 2 empty, 3 the last move, 4 the move before, 5 the simple-ko point, 6/7 b/w chains
/// with one liberty, 8/9 with two, 10/11 with three, 12 black to move, 13 ones, 14 ply / cap.
#[derive(Clone)]
struct GState { g: GoGame, last1: i32, last2: i32 }
impl GState { fn new(nn: usize) -> GState { GState { g: GoGame::new(nn), last1: -1, last2: -1 } } }
fn go_apply(c: &Cfg, f: &mut Fast, s: &mut GState, m: i32) {
    s.last2 = s.last1; s.last1 = m;
    f.go_turn(c.go(), &mut s.g, if m < 0 || m == c.nn as i32 { -1 } else { m });
}
fn features_go(c: &Cfg, geo: &Geo, s: &GState, x: &mut [f32]) {
    let n = geo.nn; x[..FS2_C * n].fill(0.0);
    let mut lib = Vec::new(); lib_counts(geo, &s.g.p, &mut lib); let tf = s.g.turns as f32 / c.cap as f32;
    for p in 0..n {
        let k = s.g.p.k[p];
        if k == EMPTY { x[2 * n + p] = 1.0; }
        else { let ki = if k == B { 0 } else { 1 }; x[ki * n + p] = 1.0; let l = lib[s.g.p.cid[p] as usize]; if (1..=3).contains(&l) { x[(6 + 2 * (l as usize - 1) + ki) * n + p] = 1.0; } }
        if s.g.to_move == B { x[12 * n + p] = 1.0; } x[13 * n + p] = 1.0; x[14 * n + p] = tf;
    }
    if s.last1 >= 0 && (s.last1 as usize) < n { x[3 * n + s.last1 as usize] = 1.0; }
    if s.last2 >= 0 && (s.last2 as usize) < n { x[4 * n + s.last2 as usize] = 1.0; }
    if s.g.ko >= 0 { x[5 * n + s.g.ko as usize] = 1.0; }
}
fn go_z(c: &Cfg, f: &mut Fast, k: &[i8]) -> f32 { let m = f.go_margin_b(c.go(), k); if m > 0.0 { 1.0 } else if m < 0.0 { -1.0 } else { 0.0 } }
/// The moves a net may choose: the playout move set and the pass; at the root of a game also no position seen before.
fn go_legal(c: &Cfg, f: &mut Fast, s: &GState, out: &mut Vec<i16>, hist: Option<&HashSet<u64>>) {
    let mut mv = Vec::new(); f.policy_moves(&s.g.p, s.g.to_move, s.g.ko, &mut mv); out.clear();
    for &m in &mv {
        if let Some(h) = hist { let mut t = s.clone(); go_apply(c, f, &mut t, m); if h.contains(&t.g.p.hash) { continue; } }
        out.push(m as i16);
    }
    out.push(c.nn as i16);
}
struct GNode { s: GState, terminal: bool, expanded: bool, value: f32, legal: Vec<i16>, p: Vec<f32>, w: Vec<f32>, nc: Vec<i32>, ntot: i32, child: HashMap<i32, usize> }
#[derive(Default)]
struct GoTree { nodes: Vec<GNode>, root: usize, sims: i32, target: i32, noise: bool, path: Vec<[usize; 2]>, pending: i32 }
impl GoTree {
    fn reset(&mut self, c: &Cfg, f: &mut Fast, st: &GState, target: i32, noise: bool) {
        self.nodes.clear(); self.nodes.reserve(target as usize + 2);
        self.root = self.new_node(c, f, st.clone()); self.sims = 0; self.target = target; self.noise = noise; self.path.clear(); self.pending = -1;
    }
    fn new_node(&mut self, c: &Cfg, f: &mut Fast, s: GState) -> usize {
        let terminal = s.g.ended; let value = if terminal { go_z(c, f, &s.g.p.k) } else { 0.0 };
        self.nodes.push(GNode { s, terminal, expanded: false, value, legal: Vec::new(), p: Vec::new(), w: Vec::new(), nc: Vec::new(), ntot: 0, child: HashMap::new() });
        self.nodes.len() - 1
    }
    fn select(&self, nd: &GNode, pr: &Params, at_root: bool) -> usize {
        let sign = if nd.s.g.to_move == B { 1.0f32 } else { -1.0 }; let l = nd.legal.len(); let sq = (nd.ntot as f32 + 1.0).sqrt();
        let mut best = -1e30f32; let mut bi = 0; let (mut sw, mut pexp) = (0f32, 0f32);
        for i in 0..l { sw += nd.w[i]; if nd.nc[i] != 0 { pexp += nd.p[i]; } }
        let parent = sign * if nd.ntot != 0 { sw / nd.ntot as f32 } else { nd.value };
        let fpu = parent - if at_root && self.noise { 0.0 } else { pr.fpu * pexp.sqrt() };
        for i in 0..l {
            let q = if nd.nc[i] != 0 { sign * nd.w[i] / nd.nc[i] as f32 } else { fpu };
            let sc = q + pr.cpuct * nd.p[i] * sq / (1 + nd.nc[i]) as f32;
            if sc > best { best = sc; bi = i; }
        }
        bi
    }
    fn descend(&mut self, c: &Cfg, f: &mut Fast, pr: &Params) -> bool {
        self.path.clear(); let mut ni = self.root;
        loop {
            if self.nodes[ni].terminal { let v = self.nodes[ni].value; self.backup(v); return false; }
            if !self.nodes[ni].expanded { self.pending = ni as i32; return true; }
            let i = self.select(&self.nodes[ni], pr, ni == self.root); self.path.push([ni, i]);
            match self.nodes[ni].child.get(&(i as i32)) {
                Some(&ci) => ni = ci,
                None => { let mut t = self.nodes[ni].s.clone(); let m = self.nodes[ni].legal[i] as i32; go_apply(c, f, &mut t, m); let ci = self.new_node(c, f, t); self.nodes[ni].child.insert(i as i32, ci); ni = ci; }
            }
        }
    }
    fn backup(&mut self, v: f32) {
        for q in &self.path { let nd = &mut self.nodes[q[0]]; nd.w[q[1]] += v; nd.nc[q[1]] += 1; nd.ntot += 1; }
        self.sims += 1;
    }
    #[allow(clippy::too_many_arguments)]
    fn expand(&mut self, c: &Cfg, f: &mut Fast, lb: &[f32], lw: &[f32], v0: f32, pr: &Params, rng: &mut Mt64, hist: &HashSet<u64>) {
        let pi = self.pending as usize; let is_root = pi == self.root; let noise = self.noise; let mut v = v0;
        let st = self.nodes[pi].s.clone();
        let mut legal = Vec::new(); go_legal(c, f, &st, &mut legal, if is_root { Some(hist) } else { None });
        let l = legal.len();
        if pr.mix > 0.0 { let m = f.go_playout(c.go(), &st.g, rng); let z = if m > 0.0 { 1.0f32 } else if m < 0.0 { -1.0 } else { 0.0 }; v = (1.0 - pr.mix) * v + pr.mix * z; }
        let nd = &mut self.nodes[pi];
        nd.legal = legal; nd.value = v; let lg = if nd.s.g.to_move == B { lb } else { lw };
        nd.p = vec![0.0; l]; nd.w = vec![0.0; l]; nd.nc = vec![0; l];
        let mut mx = -1e30f32; for i in 0..l { let x = lg[nd.legal[i] as usize]; if mx < x { mx = x; } }
        let mut sm = 0f32; for i in 0..l { nd.p[i] = (lg[nd.legal[i] as usize] - mx).exp(); sm += nd.p[i]; } for i in 0..l { nd.p[i] /= sm; }
        if is_root && noise {
            let mut gd = Gamma::new(10.83f32 / l as f32); let mut r = Mt64::new(rng.next_u64()); let mut d = vec![0f32; l]; let mut t = 0f32;
            for i in 0..l { d[i] = gd.sample(&mut r); t += d[i]; }
            if t > 0.0 { for i in 0..l { nd.p[i] = 0.75f32 * nd.p[i] + 0.25f32 * d[i] / t; } }
        }
        nd.expanded = true; self.pending = -1; self.backup(v);
    }
    fn policy(&self, na: usize, pol: &mut [f32]) {
        let nd = &self.nodes[self.root]; pol[..na].fill(0.0); let t = nd.ntot.max(1) as f32;
        for i in 0..nd.legal.len() { pol[nd.legal[i] as usize] = nd.nc[i] as f32 / t; }
    }
}

// ---------- players, games, the pool ----------
#[derive(Clone, Copy, Default)]
struct Player { kind: i32, net: i32, fs: i32, sims: i32, budget: i32, pr: Params, rm: i32, dop: [i32; 4], cand: i32, solve: i32 } // solve: the solved backups (0 the rules', 1 off, more: the threshold) // kind 0 net, 1 Monte Carlo; rm: mixed play (when Cfg::rm_k > 0): 0 not, 1 in Cfg::rm_mode, 10 + m in mode m, 20 + m in mode m with the mix's top move played (pure)
impl Player {
    fn rm_mode(&self, c: &Cfg) -> Option<u8> { match self.rm { 0 => None, x if x >= 20 => Some((x - 20).clamp(0, 5) as u8), x if x >= 10 => Some((x - 10).clamp(0, 5) as u8), _ => Some(c.rm_mode) } }
    /// The mix's top move, not one drawn from it (rm 20 + m).
    fn pure(&self) -> bool { self.rm >= 20 }
}
struct Sample { x: Vec<u8>, tf: f32, pb: Vec<f32>, pw: Vec<f32>, vt: f32 } // vt: the table's value (Cfg::tv; NaN: none)
struct Slot {
    active: bool, game: i32, g: SGame, tree: Tree, phase: i32, // self-play: 0 search; arena: 0 Black's search, 1 White's
    mb: i32, mw: i32, full: bool, recs: Vec<Sample>, seen: HashSet<u64>,
    tv: bool, // self-play with Cfg::tv: the table of the position under way (the turn's moves chosen, mb and mw)
    mate: i8, mate_k: [i8; MAXC], // checkmate: the player whose count won (0: none), the board after the count
    rng: Mt64,
    qc: i32, peak: i32, peak_inner: i32, // q-stones created in the game's turns, the largest recursion depth of a turn, the most removing reductions in a stage
    gs: GState, gt: GoTree, hist: HashSet<u64>, // Go: the game, its tree, the positions so far (superko)
    f: Fast,
    turns: Vec<i32>, // arena, SGo: the game's turns, Black's move and White's (-1 the pass)
    probe: [Option<Probe>; 2], // arena with SGOZ_PROBE: each player's double oracle table of the turn under way (Tree::probe)
}
#[derive(Default)]
struct Out {
    x: Vec<u8>, tf: Vec<f32>, pb: Vec<f32>, pw: Vec<f32>, z: Vec<f32>, own: Vec<f32>, margin: Vec<f32>, n: i32,
    zt: Vec<f32>, // the samples' table values (Cfg::tv; NaN: none)
    res: Vec<i32>, mates: [i64; 2], mate_nets: [i64; 2], gst: Vec<i32>, finished: i32,
    /// Arena, SGo: each finished game's turns, as game, checkmate (0 none, 1 by Black, 2 by White), the number of turns
    /// t, then t pairs (Black's move, White's; -1 the pass).
    moves: Vec<i32>,
}
pub struct Pool {
    mode: i32, games: i32, seed: u64, c: Cfg, geo: Geo,
    slf: Player, sims_full: i32, sims_fast: i32, p_full: f32, temp_hi: f32, temp_lo: f32, temp_half: f32,
    pl: [Player; 2], // pl[0] = A, pl[1] = B; each game's colors are drawn from the seed (a_black_of)
    slots: Vec<Mutex<Slot>>, started: AtomicI32, out: Mutex<Out>, pend: Vec<Vec<usize>>,
}

const GST: usize = 10;
/// A display repeats when its kinds repeat (the stamps differ on every turn).
fn kinds_hash(k: &[i8], n: usize) -> u64 { let mut h = 1469598103934665603u64; for i in 0..n { h = mix64(h ^ ((k[i] as u64) << 16 | i as u64)); } h } // (the kind above the point: a point is under 2^16)
/// Arena: does A play Black in this game.
fn a_black_of(p: &Pool, game: i32) -> bool { (mix64(p.seed.wrapping_mul(0x9E37_79B9_7F4A_7C15).wrapping_add(game as u64).wrapping_add(1)) >> 41) & 1 != 0 }
fn player_of(p: &Pool, game: i32, color: i32) -> Player { // color 0 Black, 1 White
    if p.mode == 0 { return p.slf; }
    let ab = a_black_of(p, game); p.pl[if (color == 0) == ab { 0 } else { 1 }]
}
fn temperature(p: &Pool, turn: i32) -> f32 { p.temp_lo + (p.temp_hi - p.temp_lo) * 0.5f32.powf((turn - 1) as f32 / p.temp_half) }
fn sample_t(pol: &[f32], na: usize, t: f32, rng: &mut Mt64) -> i32 {
    let nn = na as i32 - 1;
    let mut w = [0f64; MAXC + 1]; let mut s = 0f64;
    for a in 0..na { w[a] = if pol[a] > 0.0 { (pol[a] as f64).powf(1.0 / t as f64) } else { 0.0 }; s += w[a]; }
    if s <= 0.0 { return nn; }
    let u = (rng.next_u64() % 1000000007u64) as f64 / 1000000007.0 * s; let mut acc = 0f64;
    for a in 0..na { acc += w[a]; if u < acc { return a as i32; } }
    nn
}
fn argmax_pol(pol: &[f32], na: usize, rng: &mut Mt64) -> i32 {
    let mut best = -1f32; let mut bi = na as i32 - 1;
    for a in 0..na { if pol[a] > best + 1e-9f32 || ((pol[a] - best).abs() <= 1e-9f32 && rng.below(2) != 0) { best = pol[a]; bi = a as i32; } }
    bi
}

impl Pool {
    fn start_game(&self, s: &mut Slot) -> bool {
        let gi = match self.started.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |v| if v < self.games { Some(v + 1) } else { None }) { Ok(v) => v, Err(_) => return false };
        s.active = true; s.game = gi; s.tv = false; s.mate = 0; s.qc = 0; s.peak = 0; s.peak_inner = 0; s.g = SGame::new(self.c.nn); s.phase = 0; s.recs.clear(); s.seen.clear(); s.turns.clear();
        s.rng = Mt64::new(mix64(self.seed.wrapping_mul(1000003).wrapping_add(17).wrapping_add(7919u64.wrapping_mul(s.game as u64))));
        if self.c.game == 1 { s.gs = GState::new(self.c.nn); s.hist.clear(); s.hist.insert(s.gs.g.p.hash); }
        true
    }
    fn mover_of(s: &Slot) -> i32 { if s.gs.g.to_move == B { 0 } else { 1 } }
    fn begin_search(&self, s: &mut Slot) {
        let c = &self.c;
        if c.game == 1 {
            if self.mode == 0 { s.full = s.rng.next_u64() % 10000 < (self.p_full * 10000.0) as u64; let st = s.gs.clone(); let t = if s.full { self.sims_full } else { self.sims_fast }; s.gt.reset(c, &mut s.f, &st, t, s.full); }
            else { let pp = player_of(self, s.game, Pool::mover_of(s)); let st = s.gs.clone(); s.gt.reset(c, &mut s.f, &st, pp.sims, false); }
            return;
        }
        if self.mode == 0 { s.full = s.rng.next_u64() % 10000 < (self.p_full * 10000.0) as u64; let t = if s.full { self.sims_full } else { self.sims_fast }; let full = s.full; s.tree.reset(c, &mut s.f, &s.g, t, full, Some(c.rm_mode), [0, 0, 0, 0], 0, 0); }
        else if self.mode == 2 && self.learner(s) { // the best response's learner: self-play's searches (full or fast, the root's noise when full), no mixed play
            s.full = s.rng.next_u64() % 10000 < (self.p_full * 10000.0) as u64; let t = if s.full { self.sims_full } else { self.sims_fast }; let full = s.full;
            s.tree.reset(c, &mut s.f, &s.g, t, full, None, [0, 0, 0, 0], 0, 1);
        }
        else { let pp = player_of(self, s.game, s.phase); s.tree.reset(c, &mut s.f, &s.g, pp.sims, false, pp.rm_mode(c), pp.dop, pp.cand, pp.solve); }
    }
    /// Mode 2 (the best response): is the player of the current phase the learner (A, net 0)?
    fn learner(&self, s: &Slot) -> bool { (s.phase == 0) == a_black_of(self, s.game) }
    fn finish_game_go(&self, s: &mut Slot) {
        let c = &self.c; let md = s.f.go_margin_b(c.go(), &s.gs.g.p.k); let z = if md > 0.0 { 1.0f32 } else if md < 0.0 { -1.0 } else { 0.0 }; let n = c.nn;
        let ab = a_black_of(self, s.game);
        let mut o = self.out.lock().unwrap();
        if self.mode == 0 {
            let mut own = vec![0f32; n]; ownership(&self.geo, &s.gs.g.p.k, &mut own);
            for r in s.recs.drain(..) {
                o.x.extend_from_slice(&r.x); o.tf.push(r.tf); o.pb.extend_from_slice(&r.pb); o.pw.extend_from_slice(&r.pw);
                o.z.push(z); o.margin.push(md as f32); o.own.extend_from_slice(&own); o.zt.push(r.vt); o.n += 1;
            }
        } else { o.res.extend_from_slice(&[s.game, (2.0 * md).round() as i32, ab as i32, s.gs.g.turns]); }
        o.gst.extend_from_slice(&[s.game, (2.0 * md).round() as i32, if self.mode == 0 { -1 } else { ab as i32 }, s.gs.g.turns, 0, 0, 0, 0, -1, -1]);
        o.finished += 1;
        drop(o);
        s.active = false;
    }
    fn finish_game(&self, s: &mut Slot) {
        if self.c.game == 1 { self.finish_game_go(s); return; }
        let n = self.c.nn;
        let fin: [i8; MAXC] = if s.mate != 0 { s.mate_k } else { s.g.p.k };
        let m = s.f.margin(&fin); let z = if m > 0 { 1.0f32 } else if m < 0 { -1.0 } else { 0.0 };
        let ab = a_black_of(self, s.game);
        let mut o = self.out.lock().unwrap();
        if s.mate != 0 { o.mates[if s.mate == B { 0 } else { 1 }] += 1; if self.mode >= 1 { o.mate_nets[if (s.mate == B) == ab { 0 } else { 1 }] += 1; } }
        if self.mode == 0 || self.mode == 2 { // (mode 2: the learner's samples, and the result below)
            let mut own = vec![0f32; n]; ownership(&self.geo, &fin, &mut own);
            for r in s.recs.drain(..) {
                o.x.extend_from_slice(&r.x); o.tf.push(r.tf); o.pb.extend_from_slice(&r.pb); o.pw.extend_from_slice(&r.pw);
                o.z.push(z); o.margin.push(m as f32); o.own.extend_from_slice(&own); o.zt.push(r.vt); o.n += 1;
            }
            if self.mode == 2 { o.res.extend_from_slice(&[s.game, m, ab as i32, s.g.next - 1]); }
        } else {
            o.res.extend_from_slice(&[s.game, m, ab as i32, s.g.next - 1]);
            o.moves.extend_from_slice(&[s.game, if s.mate == B { 1 } else if s.mate == W { 2 } else { 0 }, (s.turns.len() / 2) as i32]); o.moves.extend_from_slice(&s.turns);
        }
        let qf = s.g.p.k[..n].iter().filter(|&&k| k == R).count() as i32;
        o.gst.extend_from_slice(&[s.game, m, if self.mode == 0 { -1 } else { ab as i32 }, s.g.next - 1, s.qc, qf, s.peak, s.peak_inner, -1, -1]);
        o.finished += 1;
        drop(o);
        s.active = false;
    }
    /// The moves are known: play the turn.
    fn play_turn(&self, s: &mut Slot) {
        let c = &self.c; let nn = c.nn as i32;
        s.seen.insert(kinds_hash(&s.g.p.k, c.nn));
        let q0 = s.f.qcreated;
        let (m0, m1) = (if s.mb == nn { -1 } else { s.mb }, if s.mw == nn { -1 } else { s.mw });
        if self.mode == 1 { s.turns.push(m0); s.turns.push(m1); }
        s.f.sgo_turn(c.cap, &mut s.g, m0, m1);
        s.qc += s.f.qcreated - q0; if s.f.depth > s.peak { s.peak = s.f.depth; } if s.f.inner > s.peak_inner { s.peak_inner = s.f.inner; }
        if !s.g.ended && s.g.next <= c.cap && c.mate && (s.g.next - 1) % c.mate_every == 0 {
            if let Some((by, r)) = s.f.mate_check(c.cap, &s.g) { s.mate = by; s.mate_k = r.k; }
        }
        if s.mate != 0 || s.g.ended || s.g.next > c.cap { self.finish_game(s); }
        else { s.phase = 0; if self.mode == 0 { self.begin_search(s); } else { self.arena_move(s); } }
    }
    /// A finished search: choose the move(s).
    fn search_done(&self, s: &mut Slot) {
        let c = &self.c; let na = c.na;
        if self.mode == 0 && s.tv { // the table after a full search: its value to the sample, then the turn as chosen
            s.tv = false;
            if let (Some(t), Some(r)) = (s.tree.tab.as_ref(), s.recs.last_mut()) { r.vt = t.value() as f32; }
            self.play_turn(s); return;
        }
        let mut pb = [0f32; MAXC + 1]; let mut pw = [0f32; MAXC + 1]; s.tree.policy(na, &mut pb, &mut pw);
        if self.mode == 0 {
            if s.full {
                let (cc, n) = (nplanes(1), c.nn); let mut x = vec![0f32; cc * n]; features(c, &self.geo, &s.g, 1, &mut x);
                for q in 0..n { x[21 * n + q] = 0.0; } // the turn plane is rebuilt from tf
                let r = Sample { x: x.iter().map(|&v| if v > 0.5 { 1u8 } else { 0 }).collect(), tf: s.g.next as f32 / c.cap as f32, pb: pb[..na].to_vec(), pw: pw[..na].to_vec(), vt: f32::NAN };
                s.recs.push(r);
            }
            // mixed play: the move drawn from the mix; modes 2 and 3 (the targets above are the visit shares): once the
            // temperature of the visits is down to half (the opening varied as without it); mode 4: the visit shares
            let tv = temperature(self, s.g.next);
            let t = if s.tree.rm && (s.tree.mode < 2 || s.tree.mode == 4 || (tv <= 0.5 && s.tree.root_mix(c.rm_k, na, &mut pb, &mut pw))) { 1.0 } else { tv };
            s.mb = sample_t(&pb, na, t, &mut s.rng); s.mw = sample_t(&pw, na, t, &mut s.rng);
            if s.full && c.tv { s.tv = true; let g = s.g.clone(); s.tree.reset(c, &mut s.f, &g, 0, false, Some(5), [0, 0, 0, 0], 0, 1); return; } // (the table next; the turn after it)
            self.play_turn(s);
        } else if self.mode == 2 && self.learner(s) { // the learner: its sample (both players' visit shares from its search), its move from its visits at self-play's temperature
            if s.full {
                let (cc, n) = (nplanes(1), c.nn); let mut x = vec![0f32; cc * n]; features(c, &self.geo, &s.g, 1, &mut x);
                for q in 0..n { x[21 * n + q] = 0.0; }
                s.recs.push(Sample { x: x.iter().map(|&v| if v > 0.5 { 1u8 } else { 0 }).collect(), tf: s.g.next as f32 / c.cap as f32, pb: pb[..na].to_vec(), pw: pw[..na].to_vec(), vt: f32::NAN });
            }
            let pol = if s.phase == 0 { &pb } else { &pw }; let m = sample_t(pol, na, temperature(self, s.g.next), &mut s.rng);
            if s.phase == 0 { s.mb = m; s.phase = 1; self.arena_move(s); } else { s.mw = m; self.play_turn(s); }
        } else {
            let repeat = s.seen.contains(&kinds_hash(&s.g.p.k, c.nn)); // a display seen before in this game: sample from the visits (breaks loops)
            let open = s.g.next <= c.open_sample; // the opening of a varied ladder game
            s.tree.root_mix(c.rm_k, na, &mut pb, &mut pw);
            if probing() { if s.phase == 0 { s.probe = [None, None]; } s.probe[s.phase as usize] = s.tree.probe(c.rm_k, s.phase as usize); }
            let pol = if s.phase == 0 { &pb } else { &pw };
            let pure = player_of(self, s.game, s.phase).pure(); // (mixed play: from the mix, or its top move)
            let m = if repeat || open || (s.tree.rm && !pure) { sample_t(pol, na, 1.0, &mut s.rng) } else { argmax_pol(pol, na, &mut s.rng) };
            if s.phase == 0 { s.mb = m; s.phase = 1; self.arena_move(s); } else { s.mw = m; self.probe_turn(s, open); self.play_turn(s); }
        }
    }
    /// SGOZ_PROBE: for each player whose search was a double oracle, his opponent's move this turn against his table,
    /// a line: the game, the turn, the player (0 Black), the case (1 the move is in the support of the opponent's mix in
    /// the table, 2 in the table but outside the support, 3 not in the table), its share, the player's gain (the move's
    /// value against his mix less the game's value, his side's; values in -1..1), the game's value for Black, the
    /// opening (its moves drawn from the visits), and the player's net in the match (0 A, the ladder's first rung; 1 B).
    fn probe_turn(&self, s: &mut Slot, open: bool) {
        for ph in 0..2 {
            let Some(p) = s.probe[ph].take() else { continue };
            let m = if ph == 0 { s.mw } else { s.mb };
            let Some(j) = p.legal.iter().position(|&a| a as i32 == m) else { continue };
            let (case, w) = match p.cand.iter().position(|&i| i == j) { Some(x) if p.w[x] > 0.01 => (1, p.w[x]), Some(x) => (2, p.w[x]), None => (3, 0.0) };
            let gain = if p.me == 0 { p.pay[j] - p.v } else { p.v - p.pay[j] };
            let who = if (p.me == 0) == a_black_of(self, s.game) { 0 } else { 1 };
            let line = format!("{} {} {} {} {:.3} {:.4} {:.4} {} {}\n", s.game, s.g.next, p.me, case, w, gain, p.v, open as u8, who);
            probe_write(&line);
        }
    }
    /// Arena: the player of the current phase moves: a net starts its search, a Monte Carlo agent moves at once.
    fn arena_move(&self, s: &mut Slot) {
        let c = &self.c;
        while s.active {
            let pp = player_of(self, s.game, s.phase);
            if pp.kind == 0 { self.begin_search(s); return; }
            let col = if s.phase == 0 { B } else { W };
            let mut m = s.f.sgo_agent(c.cap, &s.g, col, pp.budget, &mut s.rng); if m < 0 { m = c.nn as i32; }
            if s.phase == 0 { s.mb = m; s.phase = 1; continue; }
            s.mw = m; self.play_turn(s); return;
        }
    }
    fn go_play(&self, s: &mut Slot, m: i32) {
        go_apply(&self.c, &mut s.f, &mut s.gs, m); s.hist.insert(s.gs.g.p.hash);
        if s.gs.g.ended { self.finish_game(s); } else if self.mode == 0 { self.begin_search(s); } else { self.go_arena_move(s); }
    }
    fn go_arena_move(&self, s: &mut Slot) {
        if !s.active { return; }
        let pp = player_of(self, s.game, Pool::mover_of(s));
        if pp.kind == 0 { self.begin_search(s); return; }
        let m = s.f.go_agent(self.c.go(), &s.gs.g, pp.budget, &mut s.rng, Some(&s.hist));
        self.go_play(s, if m < 0 { self.c.nn as i32 } else { m });
    }
    fn search_done_go(&self, s: &mut Slot) {
        let c = &self.c; let na = c.na; let mut pol = [0f32; MAXC + 1]; s.gt.policy(na, &mut pol); let col = Pool::mover_of(s);
        if self.mode == 0 {
            if s.full {
                let n = c.nn; let mut x = vec![0f32; FS2_C * n]; features_go(c, &self.geo, &s.gs, &mut x); for q in 0..n { x[14 * n + q] = 0.0; }
                let mut r = Sample { x: x.iter().map(|&v| if v > 0.5 { 1u8 } else { 0 }).collect(), tf: s.gs.g.turns as f32 / c.cap as f32, pb: vec![0.0; na], pw: vec![0.0; na], vt: f32::NAN };
                if col == 0 { r.pb.copy_from_slice(&pol[..na]); } else { r.pw.copy_from_slice(&pol[..na]); }
                s.recs.push(r);
            }
            let m = sample_t(&pol, na, temperature(self, s.gs.g.turns + 1), &mut s.rng); self.go_play(s, m);
        } else {
            let m = if s.gs.g.turns < 2 * c.open_sample { sample_t(&pol, na, 1.0, &mut s.rng) } else { argmax_pol(&pol, na, &mut s.rng) };
            self.go_play(s, m);
        }
    }
    /// One slot: advance its games to the next request for a net.
    fn advance(&self, s: &mut Slot) {
        if self.c.game == 1 {
            loop {
                if !s.active { if !self.start_game(s) { break; } if self.mode == 0 { self.begin_search(s); } else { self.go_arena_move(s); } continue; }
                if s.gt.pending >= 0 { break; }
                if s.gt.sims >= s.gt.target { self.search_done_go(s); continue; }
                let pr = player_of(self, s.game, if self.mode == 0 { 0 } else { Pool::mover_of(s) }).pr;
                if s.gt.descend(&self.c, &mut s.f, &pr) { break; }
            }
            return;
        }
        loop {
            if !s.active { if !self.start_game(s) { break; } if self.mode == 0 { self.begin_search(s); } else { self.arena_move(s); } continue; }
            if s.tree.pending >= 0 { break; }
            if s.tree.sims >= s.tree.target { self.search_done(s); continue; }
            let pr = player_of(self, s.game, if self.mode == 0 { 0 } else { s.phase }).pr;
            if s.tree.descend(&self.c, &mut s.f, &pr, &mut s.rng) { break; } // waits for the net
        }
    }
    fn waiting_net(&self, s: &Slot) -> Option<usize> {
        if !s.active { return None; }
        if self.c.game == 1 { if s.gt.pending >= 0 { return Some(player_of(self, s.game, if self.mode == 0 { 0 } else { Pool::mover_of(s) }).net as usize); } }
        else if s.tree.pending >= 0 { return Some(player_of(self, s.game, if self.mode == 0 { 0 } else { s.phase }).net as usize); }
        None
    }
}

// ---------- the threads: a persistent set of workers (large stacks), the caller working too ----------
struct Workers { st: Mutex<WState>, start: Condvar, done: Condvar, next: AtomicUsize }
struct WState { epoch: u64, job: Option<(usize, usize)>, k: usize, want: usize, active: usize, spawned: usize }
static WORKERS: OnceLock<Workers> = OnceLock::new();
type Job<'a> = &'a (dyn Fn(usize) + Sync);
fn workers() -> &'static Workers {
    WORKERS.get_or_init(|| Workers { st: Mutex::new(WState { epoch: 0, job: None, k: 0, want: 0, active: 0, spawned: 0 }), start: Condvar::new(), done: Condvar::new(), next: AtomicUsize::new(0) })
}
fn worker_loop(id: usize) {
    let w = workers(); let mut seen = 0u64;
    loop {
        let (job, k) = {
            let mut st = w.st.lock().unwrap();
            while st.epoch == seen || id >= st.want { if st.epoch != seen { seen = st.epoch; } st = w.start.wait(st).unwrap(); }
            seen = st.epoch; (st.job.unwrap(), st.k)
        };
        // the job is the caller's closure; it outlives this use (par_for waits for every worker)
        let f: Job = unsafe { std::mem::transmute::<(usize, usize), Job>(job) };
        loop { let i = w.next.fetch_add(1, Ordering::SeqCst); if i >= k { break; } f(i); }
        let mut st = w.st.lock().unwrap(); st.active -= 1; if st.active == 0 { w.done.notify_all(); }
    }
}
/// Runs f(i) for i in 0..k on the pool's threads (dynamic scheduling, one index at a time).
fn par_for(k: usize, f: impl Fn(usize) + Sync) {
    let th = THREADS.load(Ordering::SeqCst);
    let th = if th > 0 { th } else { std::thread::available_parallelism().map(|x| x.get()).unwrap_or(1) };
    let th = th.min(k);
    if th <= 1 { for i in 0..k { f(i); } return; }
    let w = workers(); let fr: Job = &f;
    {
        let mut st = w.st.lock().unwrap();
        while st.spawned < th - 1 { let id = st.spawned; std::thread::Builder::new().stack_size(64 << 20).spawn(move || worker_loop(id)).expect("a thread"); st.spawned += 1; }
        w.next.store(0, Ordering::SeqCst);
        st.job = Some(unsafe { std::mem::transmute::<Job, (usize, usize)>(fr) }); st.k = k; st.want = th - 1; st.active = th - 1; st.epoch += 1;
        w.start.notify_all();
    }
    loop { let i = w.next.fetch_add(1, Ordering::SeqCst); if i >= k { break; } f(i); }
    let mut st = w.st.lock().unwrap();
    while st.active > 0 { st = w.done.wait(st).unwrap(); }
    st.job = None;
}

fn new_slot(c: &Cfg) -> Slot {
    Slot {
        active: false, game: -1, g: SGame::new(c.nn), tree: Tree::default(), phase: 0, mb: -1, mw: -1, full: false, recs: Vec::new(), seen: HashSet::new(), tv: false,
        mate: 0, mate_k: [0; MAXC], rng: Mt64::new(1), qc: 0, peak: 0, peak_inner: 0,
        gs: GState::new(c.nn), gt: GoTree::default(), hist: HashSet::new(), f: c.fast(), turns: Vec::new(), probe: [None, None],
    }
}
fn new_pool(mode: i32, games: i32, slots: i32, seed: u64) -> Pool {
    let c = cfg(); let geo = Geo::new(c.n);
    let ns = slots.min(games).max(0) as usize;
    Pool {
        mode, games, seed, geo, slf: Player::default(), sims_full: 600, sims_fast: 100, p_full: 0.25, temp_hi: 0.8, temp_lo: 0.2, temp_half: 9.0,
        pl: [Player::default(); 2], slots: (0..ns).map(|_| Mutex::new(new_slot(&c))).collect(), started: AtomicI32::new(0), out: Mutex::new(Out::default()), pend: vec![Vec::new(), Vec::new()], c,
    }
}

// ---------- the C interface (the same as sgoz.cpp's) ----------
/// Rules and board: side n, placement rule (4 = the paper's), orphan route (1 = rule D), eye defense in playouts, turn cap.
#[no_mangle]
pub extern "C" fn sz_config(n: i32, place: i32, orphan: i32, eyedef: i32, cap: i32) {
    let n = n as usize; let mut g = CFG.lock().unwrap();
    // as the C++: the game, the rules of clause, deco, pass2, mate and noc2, and the opening samples stay; the komi and the ko go back to SGo's,
    // and ban, stage1, trapg, fresh, redko and mutual go off (Rules sets them after this call)
    let (game, clause, deco, pass2, mate, me, mt, os, rk, rg, rr, df, dr, dc, dl, cd, sm, tv, nc) = match g.as_ref() { Some(c) => (c.game, c.clause, c.deco, c.pass2, c.mate, c.mate_every, c.mate_tree, c.open_sample, c.rm_k, c.rm_gamma, c.rm_mode, c.do_first, c.do_rounds, c.do_cross, c.do_fill, c.cand, c.solve_min, c.tv, c.noc2), None => (0, false, false, false, false, 1, false, 0, 0, 0.2, 0, DO_FIRST, DO_ROUNDS, 0, 2, false, 0, false, true) };
    *g = Some(Cfg { n, nn: n * n, na: n * n + 1, place, orphan: orphan != 0, eyedef: eyedef != 0, cap, game, komi: 0.0, ko: false, clause, deco, pass2, mate, mate_every: me, mate_tree: mt, open_sample: os, noc2: nc, ban: false, stage1: false, trapg: false, fresh: false, redko: false, mutual: false, rm_k: rk, rm_gamma: rg, rm_mode: rr, do_first: df, do_rounds: dr, do_cross: dc, do_fill: dl, cand: cd, solve_min: sm, tv });
}
#[no_mangle]
pub extern "C" fn sz_nplanes(fs: i32) -> i32 { nplanes(fs) as i32 }
/// The game: 0 SGo (default), 1 Go with komi.
#[no_mangle]
pub extern "C" fn sz_set_game(game: i32, komi: f64) { with_cfg(|c| { c.game = game; c.ko = game == 1; c.komi = if game == 1 { komi } else { 0.0 }; }); }
#[no_mangle]
pub extern "C" fn sz_game_fs() -> i32 { if cfg().game == 1 { 2 } else { 1 } }
/// The planes the color swap inverts (Go: black to move); returns how many. (Go with a komi is not symmetric under
/// the swap: the trainer swaps the samples of SGo only, sgoz/train.py.)
#[no_mangle]
pub unsafe extern "C" fn sz_swap_invert(inv: *mut i32) -> i32 { if cfg().game == 1 { *inv = 12; 1 } else { 0 } }
/// The color swap of the features: perm[i] = the plane that plane i becomes.
#[no_mangle]
pub unsafe extern "C" fn sz_swap_perm(perm: *mut i32) {
    let (k, pairs): (usize, &[(usize, usize)]) = if cfg().game == 1 { (FS2_C, &[(0, 1), (6, 7), (8, 9), (10, 11)]) } else { (FS1_C, &[(0, 1), (4, 5), (7, 8), (10, 11), (13, 14), (15, 16), (17, 18)]) };
    let p = std::slice::from_raw_parts_mut(perm, k);
    for (i, v) in p.iter_mut().enumerate() { *v = i as i32; }
    for &(a, b) in pairs { p[a] = b as i32; p[b] = a as i32; }
}
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn sz_selfplay(games: i32, slots: i32, seed: u64, sims_full: i32, sims_fast: i32, p_full: f32, cpuct: f32, fpu: f32, mix: f32) -> *mut Pool {
    let mut p = new_pool(0, games, slots, seed);
    p.sims_full = sims_full; p.sims_fast = sims_fast; p.p_full = p_full;
    p.slf = Player { kind: 0, net: 0, fs: if p.c.game == 1 { 2 } else { 1 }, sims: 100, budget: 0, pr: Params { cpuct, fpu, mix }, rm: 1, dop: [0, 0, 0, 0], cand: 0, solve: 0 };
    if p.c.game == 1 { p.temp_half = 18.0; } // Go: the half-life in plies (9 moves a side, as in SGo)
    Box::into_raw(Box::new(p))
}
/// Arena: player = net (kind 0: net id, feature set, sims, mix) or Monte Carlo (kind 1: budget).
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn sz_arena(games: i32, slots: i32, seed: u64, ka: i32, net_a: i32, fs_a: i32, sims_a: i32, mix_a: f32, budget_a: i32,
                           kb: i32, net_b: i32, fs_b: i32, sims_b: i32, mix_b: f32, budget_b: i32, cpuct: f32, fpu: f32) -> *mut Pool {
    let mut p = new_pool(1, games, slots, seed);
    p.pl[0] = Player { kind: ka, net: net_a, fs: fs_a, sims: sims_a, budget: budget_a, pr: Params { cpuct, fpu, mix: mix_a }, rm: 1, dop: [0, 0, 0, 0], cand: 0, solve: 0 };
    p.pl[1] = Player { kind: kb, net: net_b, fs: fs_b, sims: sims_b, budget: budget_b, pr: Params { cpuct, fpu, mix: mix_b }, rm: 1, dop: [0, 0, 0, 0], cand: 0, solve: 0 };
    Box::into_raw(Box::new(p))
}
/// A match where one net plays mixed and the other not, or the two in different modes (a ladder of several lines): each
/// player's own mixed play, 0 not, 1 in the rules' mode (Cfg::rm_mode), 10 + m in mode m (Cfg::rm_k > 0 still needed;
/// 14: the visit shares);
/// both 1 by default.
#[no_mangle]
pub unsafe extern "C" fn sz_arena_rm(p: *mut Pool, rm_a: i32, rm_b: i32) { let p = &mut *p; p.pl[0].rm = rm_a.max(0); p.pl[1].rm = rm_b.max(0); }
/// A match: each player's own double oracle (mode 3), four numbers a player: the first pass's share of the
/// simulations in thousandths, the number of rounds (0: the rules', sz_set_do), the other's candidates (1 tried first
/// in a round, 2 not, 3 the static table; 0: the rules'), the static table's visits a pair (0: the rules').
#[no_mangle]
pub unsafe extern "C" fn sz_arena_do(p: *mut Pool, a: *const i32, b: *const i32) {
    let p = &mut *p;
    for (pl, q) in [(0, a), (1, b)] { let q = std::slice::from_raw_parts(q, 4); p.pl[pl].dop = [q[0].clamp(0, 1000), q[1].max(0), q[2].clamp(0, 3), q[3].max(0)]; }
}
/// A match: each player's root table in mode 2, 1 by visits only, 2 also the replies it lacks (0: the rules', sz_set_cand).
#[no_mangle]
pub unsafe extern "C" fn sz_arena_cand(p: *mut Pool, a: i32, b: i32) { let p = &mut *p; p.pl[0].cand = a.clamp(0, 2); p.pl[1].cand = b.clamp(0, 2); }
/// A match: each player's solved backups, 1 off, 2 or more the threshold (0: the rules', sz_set_solve).
#[no_mangle]
pub unsafe extern "C" fn sz_arena_solve(p: *mut Pool, a: i32, b: i32) { let p = &mut *p; p.pl[0].solve = a.max(0); p.pl[1].solve = b.max(0); }
#[no_mangle]
pub unsafe extern "C" fn sz_free(p: *mut Pool) { if !p.is_null() { drop(Box::from_raw(p)); } }
#[no_mangle]
pub extern "C" fn sz_threads(n: i32) { if n > 0 { THREADS.store(n as usize, Ordering::SeqCst); } }
/// Advances every game to its next request for a net; returns the number of games still running.
#[no_mangle]
pub unsafe extern "C" fn sz_step(p: *mut Pool) -> i32 {
    let p = &mut *p;
    for q in p.pend.iter_mut() { q.clear(); }
    let s = p.slots.len();
    { let pr: &Pool = p; par_for(s, |i| { let mut sl = pr.slots[i].lock().unwrap(); pr.advance(&mut sl); }); }
    let mut running = 0;
    for i in 0..s {
        let sl = p.slots[i].lock().unwrap();
        if !sl.active { continue; }
        running += 1;
        if let Some(net) = p.waiting_net(&sl) { drop(sl); p.pend[net].push(i); }
    }
    running
}
#[no_mangle]
pub unsafe extern "C" fn sz_pending(p: *mut Pool, net: i32) -> i32 { let p = &*p; p.pend[net as usize].len() as i32 }
#[no_mangle]
pub unsafe extern "C" fn sz_pending_fs(p: *mut Pool, net: i32) -> i32 {
    let p = &*p;
    if p.c.game == 1 { return 2; }
    if p.mode == 0 { p.slf.fs } else if p.pl[0].net == net && p.pl[0].kind == 0 { p.pl[0].fs } else { p.pl[1].fs }
}
/// The features of the requests for one net, in order: [count][planes][N].
#[no_mangle]
pub unsafe extern "C" fn sz_pending_features(p: *mut Pool, net: i32, out: *mut f32) {
    let fs = sz_pending_fs(p, net); let p = &*p; let (cc, n) = (nplanes(fs), p.c.nn);
    let list = &p.pend[net as usize]; let k = list.len();
    let o = std::slice::from_raw_parts_mut(out, k * cc * n); let optr = o.as_mut_ptr() as usize;
    par_for(k, |j| {
        let sl = p.slots[list[j]].lock().unwrap();
        let x = std::slice::from_raw_parts_mut((optr as *mut f32).add(j * cc * n), cc * n);
        if p.c.game == 1 { features_go(&p.c, &p.geo, &sl.gt.nodes[sl.gt.pending as usize].s, x); }
        else { features(&p.c, &p.geo, &sl.tree.nodes[sl.tree.pending as usize].g, fs, x); }
    });
}
/// The net's answers, same order: logits [count][2][NA] (Black, White), values [count] (Black's, in [-1, 1]).
#[no_mangle]
pub unsafe extern "C" fn sz_feed(p: *mut Pool, net: i32, logits: *const f32, values: *const f32) {
    let pm = &mut *p; let na = pm.c.na; let k = pm.pend[net as usize].len();
    let lg = std::slice::from_raw_parts(logits, k * 2 * na); let vs = std::slice::from_raw_parts(values, k);
    { let p: &Pool = pm; let list = &p.pend[net as usize];
      par_for(k, |j| {
          let mut guard = p.slots[list[j]].lock().unwrap(); let sl = &mut *guard;
          let (lb, lw) = (&lg[j * 2 * na..j * 2 * na + na], &lg[j * 2 * na + na..(j + 1) * 2 * na]);
          if p.c.game == 1 {
              let pr = player_of(p, sl.game, if p.mode == 0 { 0 } else { Pool::mover_of(sl) }).pr;
              sl.gt.expand(&p.c, &mut sl.f, lb, lw, vs[j], &pr, &mut sl.rng, &sl.hist);
          } else {
              let pr = player_of(p, sl.game, if p.mode == 0 { 0 } else { sl.phase }).pr;
              sl.tree.expand(&p.c, &mut sl.f, lb, lw, vs[j], &pr, &mut sl.rng);
          }
      }); }
    pm.pend[net as usize].clear();
}
#[no_mangle]
pub unsafe extern "C" fn sz_finished(p: *mut Pool) -> i32 { let p = &*p; p.out.lock().unwrap().finished }
#[no_mangle]
pub unsafe extern "C" fn sz_samples(p: *mut Pool) -> i32 { let p = &*p; p.out.lock().unwrap().n }
/// The self-play samples since the last call: x [n][planes][N] (0/1, the turn plane left 0), tf [n], pB/pW [n][NA],
/// z [n], margin [n], own [n][N].
#[no_mangle]
pub unsafe extern "C" fn sz_take_samples(p: *mut Pool, x: *mut u8, tf: *mut f32, pb: *mut f32, pw: *mut f32, z: *mut f32, margin: *mut f32, own: *mut f32) {
    let p = &*p; let mut o = p.out.lock().unwrap();
    std::ptr::copy_nonoverlapping(o.tf.as_ptr(), tf, o.tf.len()); std::ptr::copy_nonoverlapping(o.x.as_ptr(), x, o.x.len());
    std::ptr::copy_nonoverlapping(o.pb.as_ptr(), pb, o.pb.len()); std::ptr::copy_nonoverlapping(o.pw.as_ptr(), pw, o.pw.len());
    std::ptr::copy_nonoverlapping(o.z.as_ptr(), z, o.z.len()); std::ptr::copy_nonoverlapping(o.margin.as_ptr(), margin, o.margin.len());
    std::ptr::copy_nonoverlapping(o.own.as_ptr(), own, o.own.len());
    o.x.clear(); o.tf.clear(); o.pb.clear(); o.pw.clear(); o.z.clear(); o.margin.clear(); o.own.clear(); o.zt.clear(); o.n = 0;
}
/// Every finished game, GST ints each.
#[no_mangle]
pub unsafe extern "C" fn sz_gstats(p: *mut Pool, out: *mut i32) -> i32 { let p = &*p; let o = p.out.lock().unwrap(); std::ptr::copy_nonoverlapping(o.gst.as_ptr(), out, o.gst.len()); (o.gst.len() / GST) as i32 }
#[no_mangle]
pub extern "C" fn sz_gst_width() -> i32 { GST as i32 }
/// The entanglement statistics are not kept here (the C++ engine keeps them): their columns read -1.
#[no_mangle]
pub extern "C" fn sz_stat_branches(on: i32) { ENT.store(on != 0, Ordering::SeqCst); }
#[no_mangle]
pub extern "C" fn sz_open_sample(k: i32) { with_cfg(|c| c.open_sample = k.max(0)); }
/// The app's rules, off unless set: the suicide clause; the decoherence; the ending by two double passes in a row;
/// checkmate (SGo only).
#[no_mangle]
pub extern "C" fn sz_set_clause(on: i32) { with_cfg(|c| c.clause = on != 0); }
#[no_mangle]
pub extern "C" fn sz_set_deco(on: i32) { with_cfg(|c| c.deco = on != 0); }
#[no_mangle]
pub extern "C" fn sz_set_pass2(on: i32) { with_cfg(|c| c.pass2 = on != 0); }
/// The game's capture rule (no Condition 2; a q-stone next to captured chains of both colors stays a q-stone), with the
/// suicide clause: on unless set off.
#[no_mangle]
pub extern "C" fn sz_set_noc2(on: i32) { with_cfg(|c| c.noc2 = on != 0); }
/// The ban on suicide (the game's rules from level 5: rules::BAN in place of the suicide clause): off unless set on.
#[no_mangle]
pub extern "C" fn sz_set_ban(on: i32) { with_cfg(|c| c.ban = on != 0); }
/// The single stage (the game's rules from level 6: rules::STAGE1): off unless set on.
#[no_mangle]
pub extern "C" fn sz_set_stage1(on: i32) { with_cfg(|c| c.stage1 = on != 0); }
/// The suicidal capture on groups of trappers (the game's rules from level 7: rules::TRAPG): off unless set on.
#[no_mangle]
pub extern "C" fn sz_set_trapg(on: i32) { with_cfg(|c| c.trapg = on != 0); }
/// The plain capture leaving out the capturer's stone of this turn (the game's rules from level 8: rules::FRESH): off
/// unless set on.
#[no_mangle]
pub extern "C" fn sz_set_fresh(on: i32) { with_cfg(|c| c.fresh = on != 0); }
/// Red stones blocking the plain and the suicidal capture only by the Ko clause (the game's rules from level 9:
/// rules::REDKO): off unless set
/// on.
#[no_mangle]
pub extern "C" fn sz_set_redko(on: i32) { with_cfg(|c| c.redko = on != 0); }
/// The capture at a conflict (the game's rules from level 10: rules::MUTUAL): off unless set on.
#[no_mangle]
pub extern "C" fn sz_set_mutual(on: i32) { with_cfg(|c| c.mutual = on != 0); }
/// Mixed play in SGo's searches: k candidate moves a player (and the pass), exploration gamma, mode (Cfg::rm_mode); k = 0
/// turns it off.
#[no_mangle]
pub extern "C" fn sz_set_rm(k: i32, gamma: f32, mode: i32) { with_cfg(|c| { c.rm_k = k.max(0) as usize; c.rm_gamma = gamma.clamp(0.0, 1.0); c.rm_mode = mode.clamp(0, 4) as u8; }); } // (mode 5, the one-turn table, is for matches alone: sz_arena_rm 15 or 25; self-play by it would have no visits to learn from)
/// Mode 3 (the double oracle): the first pass's share of the simulations in thousandths, and the number of rounds (0
/// leaves the engine's, DO_FIRST and DO_ROUNDS); cross: the other player's candidates (0 not, 1 tried first in a
/// round, 2 the static table); fill: the static table's visits a pair (0: two).
#[no_mangle]
pub extern "C" fn sz_set_do(first_permille: i32, rounds: i32, cross: i32, fill: i32) { with_cfg(|c| { c.do_first = if first_permille > 0 { first_permille.min(1000) } else { DO_FIRST }; c.do_rounds = if rounds > 0 { rounds } else { DO_ROUNDS }; c.do_cross = cross.clamp(0, 2) as u8; c.do_fill = if fill > 0 { fill } else { 2 }; }); }
/// Mode 2: the root's table also takes the replies it lacks (1), or holds the moves by visits only (0).
#[no_mangle]
pub extern "C" fn sz_set_cand(by_value: i32) { with_cfg(|c| c.cand = by_value != 0); }
/// The solved backups: a node below the root with at least `min` visits reports its solved table's value (0: off).
#[no_mangle]
pub extern "C" fn sz_set_solve(min: i32) { with_cfg(|c| c.solve_min = min.max(0)); }
/// Self-play: each full search's position also gets the one-turn table's value as a second value target (Cfg::tv).
#[no_mangle]
pub extern "C" fn sz_set_tv(on: i32) { with_cfg(|c| c.tv = on != 0); }
/// The samples' table values (Cfg::tv; NaN where none), sz_samples of them: call before sz_take_samples, which clears them.
#[no_mangle]
pub unsafe extern "C" fn sz_take_zt(p: *mut Pool, zt: *mut f32) { let p = &*p; let o = p.out.lock().unwrap(); std::ptr::copy_nonoverlapping(o.zt.as_ptr(), zt, o.zt.len()); }
/// A match made a best response's self-play (mode 2): A (net 0) is the learner, B the fixed opponent as set (sz_arena_rm
/// and the others). The learner searches as self-play does (sims_full on a share p_full of its moves, with the root's
/// noise, sims_fast on the others; no mixed play), keeps a sample of each full search (its visit shares of both
/// players; the game's result) and draws its move from its visits at self-play's temperature; the results are kept too.
#[no_mangle]
pub unsafe extern "C" fn sz_set_br(p: *mut Pool, sims_full: i32, sims_fast: i32, p_full: f32) { let p = &mut *p; p.mode = 2; p.sims_full = sims_full; p.sims_fast = sims_fast; p.p_full = p_full; p.c.open_sample = 0; } // (open_sample: the opening of a ladder game, which an evaluation before may have set: B plays as it was set, from turn 1)
#[no_mangle]
pub extern "C" fn sz_set_mate(on: i32) { with_cfg(|c| c.mate = on != 0 && c.game != 1); }
#[no_mangle]
pub extern "C" fn sz_mate_where(every: i32, tree: i32) { with_cfg(|c| { c.mate_every = every.max(1); c.mate_tree = tree != 0; }); }
#[no_mangle]
pub unsafe extern "C" fn sz_matestats(p: *mut Pool, out: *mut i64) { let p = &*p; let o = p.out.lock().unwrap(); *out = o.mates[0]; *out.add(1) = o.mates[1]; }
#[no_mangle]
pub unsafe extern "C" fn sz_matenets(p: *mut Pool, out: *mut i64) { let p = &*p; let o = p.out.lock().unwrap(); *out = o.mate_nets[0]; *out.add(1) = o.mate_nets[1]; }
/// Arena, SGo: how many numbers sz_moves gives.
#[no_mangle]
pub unsafe extern "C" fn sz_moves_len(p: *mut Pool) -> i32 { let p = &*p; p.out.lock().unwrap().moves.len() as i32 }
/// Arena, SGo: the turns of the finished games (Out::moves), sz_moves_len numbers.
#[no_mangle]
pub unsafe extern "C" fn sz_moves(p: *mut Pool, out: *mut i32) { let p = &*p; let o = p.out.lock().unwrap(); std::ptr::copy_nonoverlapping(o.moves.as_ptr(), out, o.moves.len()); }
#[no_mangle]
pub unsafe extern "C" fn sz_results(p: *mut Pool, out: *mut i32) -> i32 { let p = &*p; let o = p.out.lock().unwrap(); std::ptr::copy_nonoverlapping(o.res.as_ptr(), out, o.res.len()); (o.res.len() / 4) as i32 }

// tests. A position: kinds (0 empty, 1 black, 2 white, 3 q), every stamp 1, the next turn 2.
fn test_game(c: &Cfg, f: &Fast, kinds: &[i8]) -> SGame {
    let mut g = SGame::new(c.nn);
    for i in 0..c.nn { if kinds[i] != 0 { g.p.place(&f.g, i, kinds[i], 1); } }
    g.next = 2; g
}
/// The checkmate count by `attacker`, exact: out = the kinds after it, hows[5] = the zones closed / pair / search /
/// budget / unclean; returns the attacker's margin.
#[no_mangle]
pub unsafe extern "C" fn sz_test_mate(kinds: *const i8, attacker: i32, out: *mut i8, hows: *mut i32) -> i32 {
    let c = cfg(); let mut f = c.fast(); let g = test_game(&c, &f, std::slice::from_raw_parts(kinds, c.nn));
    let mut hs = [0i32; 5]; let r = f.mate_count(c.cap, &g, attacker as i8, true, Some(&mut hs));
    std::ptr::copy_nonoverlapping(r.k.as_ptr(), out, c.nn); std::ptr::copy_nonoverlapping(hs.as_ptr(), hows, 5);
    r.margin
}
/// The largest alive set of `color`: out the points; returns their number.
#[no_mangle]
pub unsafe extern "C" fn sz_test_alive(kinds: *const i8, color: i32, out: *mut i32) -> i32 {
    let c = cfg(); let f = c.fast(); let mut fs = Vec::new(); f.alive_set(std::slice::from_raw_parts(kinds, c.nn), color as i8, &mut fs);
    let mut n = 0; for i in 0..c.nn { if fs[i] != 0 { *out.add(n) = i as i32; n += 1; } }
    n as i32
}
/// One turn: out = the kinds after it.
#[no_mangle]
pub unsafe extern "C" fn sz_test_turn(kinds: *const i8, m0: i32, m1: i32, out: *mut i8) {
    let c = cfg(); let mut f = c.fast(); let mut g = test_game(&c, &f, std::slice::from_raw_parts(kinds, c.nn));
    f.sgo_turn(c.cap, &mut g, m0, m1); std::ptr::copy_nonoverlapping(g.p.k.as_ptr(), out, c.nn);
}
/// Turns from the empty board on the chain table and on the plain display, t = 1, 2, ...: out[(t - 1) * N + i] = the
/// kinds after turn t (the chain table); returns 0, or the first turn at which the two differ.
#[no_mangle]
pub unsafe extern "C" fn sz_test_game(moves: *const i32, nturns: i32, out: *mut i8) -> i32 {
    let c = cfg(); let mut f = c.fast(); let nn = c.nn; let mv = std::slice::from_raw_parts(moves, 2 * nturns as usize);
    let mut p = Pos::new(nn); let mut e = sgo_engine::rules::Engine::new(c.n); let (mut k, mut s) = (vec![0i8; nn], vec![0i16; nn]);
    for t in 1..=nturns {
        let (m0, m1) = (mv[2 * (t as usize - 1)], mv[2 * (t as usize - 1) + 1]);
        f.resolve_turn(&mut p, t, m0, m1); e.resolve_turn(&mut k, &mut s, t, m0, m1, c.flags());
        for i in 0..nn { *out.add((t as usize - 1) * nn + i) = p.k[i]; }
        for i in 0..nn { if p.k[i] != k[i] || (k[i] != 0 && p.s[i] != s[i]) { return t; } }
    }
    0
}


#[cfg(test)]
mod tests {
    use super::*;
    /// The settings are one global (CFG): the tests take turns.
    static SERIAL: Mutex<()> = Mutex::new(());
    /// The ban (sz_set_ban): Black's move to the corner is a suicide (White's two stones next to it keep their
    /// liberties). A net that wants the corner most for both: in every mode the search never visits it for Black, the
    /// root's policy gives it nothing (its share would go to the pass), and White may play it.
    #[test]
    fn the_ban_keeps_suicides_out_of_the_search() {
        let _one = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
        for mode in [-1i32, 0, 2, 3] {
            sz_config(5, 4, 1, 1, 60); sz_set_mate(0); sz_set_ban(1); sz_set_tv(0);
            if mode >= 0 { sz_set_rm(4, 0.2, mode); } else { sz_set_rm(0, 0.2, 0); }
            let c = cfg(); assert!(c.flags() & BAN != 0 && c.flags() & CLAUSE == 0, "the ban in place of the clause");
            let mut f = c.fast();
            let mut k = vec![0i8; 25]; k[1] = W; k[5] = W; let s = vec![1i16; 25];
            let g = SGame { p: Pos::from_display(&f.g, &k, &s), next: 3, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
            let pr = Params { cpuct: 1.5, fpu: 0.2, mix: 0.0 }; let mut rng = Mt64::new(5);
            let mut t = Tree::default(); t.reset(&c, &mut f, &g, 300, false, if mode >= 0 { Some(mode as u8) } else { None }, [500, 2, 0, 0], 0, 0);
            let mut lg = vec![0f32; 26]; lg[0] = 6.0;
            while t.sims < t.target { if t.descend(&c, &mut f, &pr, &mut rng) { t.expand(&c, &mut f, &lg, &lg, 0.0, &pr, &mut rng); } }
            let r = &t.nodes[t.root]; let i0 = r.legal.iter().position(|&a| a == 0).unwrap();
            assert_eq!(r.ban[i0], 1, "mode {mode}: the corner is banned for Black only");
            assert_eq!(r.nc[0][i0], 0, "mode {mode}: Black's corner never visited");
            let (mut pb, mut pw) = ([0f32; 26], [0f32; 26]);
            if !t.root_mix(4, 26, &mut pb, &mut pw) { t.policy(26, &mut pb, &mut pw); }
            assert_eq!(pb[0], 0.0, "mode {mode}: Black's policy holds no suicide");
            assert!(pw[0] > 0.0, "mode {mode}: White may play the corner: {}", pw[0]);
        }
        sz_set_ban(0); sz_set_rm(0, 0.2, 0);
    }
    /// Self-play with mixed play on 5×5, a net that knows nothing (equal logits, value 0): the games finish, and every
    /// sample's policy targets are mixes (each sums to 1) over at most k + 1 moves a player (mode 0; modes 2 and 3: visit
    /// shares). Mode 3 on one tree, a game of parities. Matches between players of different modes.
    #[test]
    fn mixed_selfplay_runs_and_its_targets_are_mixes() {
      let _one = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
      for mode in [0, 2, 3, 4] { // (modes 2 to 4: the targets are the visit shares; the moves from the root's matrix game, or the visits)
        sz_config(5, 4, 1, 1, 60); sz_set_rm(4, 0.2, mode); sz_set_mate(0); sz_set_tv(if mode == 2 { 1 } else { 0 }); // (mode 2: with the table's values)
        let p = sz_selfplay(6, 3, 12345, 40, 20, 1.0, 1.5, 0.2, 0.0);
        let na = 26; let mut rounds = 0;
        unsafe {
            while sz_step(p) > 0 && rounds < 20000 {
                rounds += 1;
                let k = sz_pending(p, 0) as usize; if k == 0 { continue; }
                let lg = vec![0f32; k * 2 * na]; let v = vec![0f32; k];
                sz_feed(p, 0, lg.as_ptr(), v.as_ptr());
            }
            assert_eq!(sz_finished(p), 6, "the games finish");
            let n = sz_samples(p) as usize; assert!(n > 20, "samples: {n}");
            let mut zt = vec![0f32; n]; sz_take_zt(p, zt.as_mut_ptr());
            let with = zt.iter().filter(|v| !v.is_nan()).count();
            if mode == 2 { assert!(with == n && zt.iter().all(|v| v.abs() <= 1.0), "every sample has its table's value: {with} of {n}"); } else { assert_eq!(with, 0, "no table without tv"); }
            let o = (*p).out.lock().unwrap();
            for s in 0..n {
                for pol in [&o.pb[s * na..(s + 1) * na], &o.pw[s * na..(s + 1) * na]] {
                    let tot: f32 = pol.iter().sum(); let nz = pol.iter().filter(|&&x| x > 0.0).count();
                    assert!((tot - 1.0).abs() < 1e-3 && (mode >= 2 || nz <= 5), "a target: sum {tot}, {nz} moves");
                }
            }
            drop(o); sz_free(p);
        }
      }
        sz_set_tv(0);
        // mode 3 on one tree, a net that knows nothing but a value from the root's joint move: Black wins (+0.5) when the
        // two points' parities agree, White when they differ (the pass counts as point 25). The stages run in order,
        // and the solved game mixes both parities for both players
        sz_config(5, 4, 1, 1, 60); sz_set_rm(4, 0.2, 3); sz_set_mate(0);
        let c = cfg(); let mut f = c.fast(); let g = SGame::new(c.nn);
        let pr = Params { cpuct: 1.5, fpu: 0.2, mix: 0.0 }; let mut rng = Mt64::new(9);
        let mut t = Tree::default(); t.reset(&c, &mut f, &g, 400, false, Some(3), [500, 4, 2, 0], 0, 0); // (half of the simulations for four rounds)
        let lg = vec![0f32; 26]; let mut whos = Vec::new();
        while t.sims < t.target {
            if t.descend(&c, &mut f, &pr, &mut rng) {
                let v = if t.pending as usize == t.root { 0.0 } else {
                    let s = t.path[0]; let r = &t.nodes[t.root];
                    if (r.legal[s[1]] + r.legal[s[2]]) % 2 == 0 { 0.5 } else { -0.5 }
                };
                t.expand(&c, &mut f, &lg, &lg, v, &pr, &mut rng);
            }
            if let Some(d) = t.dor.as_ref() { if whos.last() != Some(&d.who) { whos.push(d.who); } }
        }
        assert_eq!(whos, vec![-1, 0, 1, 0, 1], "the first pass, then the rounds by turns");
        let (mut pb, mut pw) = ([0f32; 26], [0f32; 26]);
        assert!(t.root_mix(4, 26, &mut pb, &mut pw), "mode 3 has a mix");
        for pol in [&pb, &pw] {
            let even: f32 = (0..26).filter(|m| m % 2 == 0).map(|m| pol[m]).sum(); let tot: f32 = pol.iter().sum();
            assert!((tot - 1.0).abs() < 1e-3 && even > 0.2 && even < 0.8, "a mix of both parities: even {even}, sum {tot}");
        }
        // the same with the rules' plan (seven eighths for the first pass, a round a player): three stages, and both parities
        let mut t = Tree::default(); t.reset(&c, &mut f, &g, 400, false, Some(3), [0, 0, 1, 0], 0, 0); // (and the other's candidates tried first)
        let mut whos = Vec::new();
        while t.sims < t.target {
            if t.descend(&c, &mut f, &pr, &mut rng) {
                let v = if t.pending as usize == t.root { 0.0 } else { let s = t.path[0]; let r = &t.nodes[t.root]; if (r.legal[s[1]] + r.legal[s[2]]) % 2 == 0 { 0.5 } else { -0.5 } };
                t.expand(&c, &mut f, &lg, &lg, v, &pr, &mut rng);
            }
            if let Some(d) = t.dor.as_ref() { if whos.last() != Some(&d.who) { whos.push(d.who); } }
        }
        assert_eq!(whos, vec![-1, 0, 1], "the first pass, then a round a player");
        assert!(t.root_mix(4, 26, &mut pb, &mut pw));
        for pol in [&pb, &pw] { let even: f32 = (0..26).filter(|m| m % 2 == 0).map(|m| pol[m]).sum(); assert!(even > 0.2 && even < 0.8, "a mix of both parities: even {even}"); }
        // the static table: no rounds; both players' candidates in both lists, every pair visited twice at least
        let mut t = Tree::default(); t.reset(&c, &mut f, &g, 400, false, Some(3), [0, 0, 3, 2], 0, 0);
        let mut whos = Vec::new();
        while t.sims < t.target {
            if t.descend(&c, &mut f, &pr, &mut rng) {
                let v = if t.pending as usize == t.root { 0.0 } else { let s = t.path[0]; let r = &t.nodes[t.root]; if (r.legal[s[1]] + r.legal[s[2]]) % 2 == 0 { 0.5 } else { -0.5 } };
                t.expand(&c, &mut f, &lg, &lg, v, &pr, &mut rng);
            }
            if let Some(d) = t.dor.as_ref() { if whos.last() != Some(&d.who) { whos.push(d.who); } }
        }
        assert_eq!(whos, vec![-1, 2], "the first pass, then the table");
        { let d = t.dor.as_ref().unwrap(); let (l, j) = (t.nodes[t.root].legal.len(), t.joint.as_ref().unwrap());
          assert!(d.cand[0].iter().all(|i| d.cand[1].contains(i)) && d.cand[1].iter().all(|i| d.cand[0].contains(i)), "the two lists hold the same moves");
          for &a in &d.cand[0] { for &b in &d.cand[1] { assert!(j.get(&(a * l + b)).map_or(0, |e| e.0) >= 2, "the pair ({a}, {b}) has its two visits"); } } }
        assert!(t.root_mix(4, 26, &mut pb, &mut pw));
        for pol in [&pb, &pw] { let even: f32 = (0..26).filter(|m| m % 2 == 0).map(|m| pol[m]).sum(); assert!(even > 0.2 && even < 0.8, "a mix of both parities: even {even}"); }
        // mode 2 with the table taking the replies it lacks (Tree::cand): both parities
        let mut t = Tree::default(); t.reset(&c, &mut f, &g, 400, false, Some(2), [0, 0, 0, 0], 2, 0);
        assert!(t.cand, "the player's own setting");
        while t.sims < t.target {
            if t.descend(&c, &mut f, &pr, &mut rng) {
                let v = if t.pending as usize == t.root { 0.0 } else { let s = t.path[0]; let r = &t.nodes[t.root]; if (r.legal[s[1]] + r.legal[s[2]]) % 2 == 0 { 0.5 } else { -0.5 } };
                t.expand(&c, &mut f, &lg, &lg, v, &pr, &mut rng);
            }
        }
        assert!(t.root_mix(4, 26, &mut pb, &mut pw));
        for pol in [&pb, &pw] { let even: f32 = (0..26).filter(|m| m % 2 == 0).map(|m| pol[m]).sum(); assert!(even > 0.2 && even < 0.8, "a mix of both parities: even {even}"); }
        // the solved backups: at the root each player's first move is the good one (a pair other than the two first moves
        // is worth -0.5 to Black if his move is not his first, else +0.5); after the two first moves Black has one good
        // move (his first, +0.5; the others -0.5). There the mean over the visits counts the tries of the others; the
        // solved table counts the good move. The root's mean of Black's first move
        let mut mean = |solve: i32| {
            let mut t = Tree::default(); t.reset(&c, &mut f, &g, 400, false, None, [0, 0, 0, 0], 0, solve); let mut rng = Mt64::new(5);
            while t.sims < t.target {
                if t.descend(&c, &mut f, &pr, &mut rng) {
                    let s = t.path.first().copied();
                    let v = match s { None => 0.0, Some(s) if s[1] != 0 => -0.5, Some(s) if s[2] != 0 => 0.5,
                                      _ => if t.path.len() < 2 { 0.0 } else if t.path[1][1] == 0 { 0.5 } else { -0.5 } };
                    t.expand(&c, &mut f, &lg, &lg, v, &pr, &mut rng);
                }
            }
            let r = &t.nodes[t.root]; r.w[0][0] / r.nc[0][0] as f32
        };
        let plain = mean(1); let solved = mean(8);
        assert!(solved > 0.48 && solved > plain + 0.03, "the root's mean: {plain} by the means, {solved} by the solved tables");
        // mode 5, the one-turn table: the same game of parities, a pair valued by "the net" at the position after it. The
        // double oracle values a part of the pairs, and its mixes hold both parities for both players
        let mut t = Tree::default(); t.reset(&c, &mut f, &g, 400, false, Some(5), [0, 0, 0, 0], 0, 0);
        while t.sims < t.target {
            if t.descend(&c, &mut f, &pr, &mut rng) {
                let v = if t.pending as usize == t.root { 0.0 } else { let s = t.path[0]; let r = &t.nodes[t.root]; if (r.legal[s[1]] + r.legal[s[2]]) % 2 == 0 { 0.5 } else { -0.5 } };
                t.expand(&c, &mut f, &lg, &lg, v, &pr, &mut rng);
            }
        }
        let asked = t.tab.as_ref().unwrap().evals;
        assert!(asked > 26 && asked < 26 * 26 / 2, "the pairs valued: {asked}");
        assert!(t.root_mix(4, 26, &mut pb, &mut pw));
        for pol in [&pb, &pw] { let even: f32 = (0..26).filter(|m| m % 2 == 0).map(|m| pol[m]).sum(); let tot: f32 = pol.iter().sum(); assert!((tot - 1.0).abs() < 1e-3 && even > 0.4 && even < 0.6, "a mix of both parities: even {even}, sum {tot}"); }
        sz_set_rm(0, 0.2, 0);
        // a match where A plays mixed and B does not (sz_arena_rm): the games finish
        sz_set_rm(4, 0.2, 0);
        let p = sz_arena(4, 4, 777, 0, 0, 1, 20, 0.0, 0, 0, 1, 1, 20, 0.0, 0, 1.5, 0.2);
        unsafe {
            sz_arena_rm(p, 1, 0); sz_arena_cand(p, 2, 1);
            assert!((*p).pl[0].rm == 1 && (*p).pl[1].rm == 0 && (*p).pl[0].cand == 2 && (*p).pl[1].cand == 1);
            let na = 26; let mut rounds = 0;
            while sz_step(p) > 0 && rounds < 20000 {
                rounds += 1;
                for net in 0..2 { let k = sz_pending(p, net) as usize; if k == 0 { continue; }
                    let lg = vec![0f32; k * 2 * na]; let v = vec![0f32; k]; sz_feed(p, net, lg.as_ptr(), v.as_ptr()); }
            }
            assert_eq!(sz_finished(p), 4, "the match's games finish");
            sz_free(p);
        }
        // the double oracle (mode 3) against the visit shares (mode 4)
        let p = sz_arena(4, 4, 778, 0, 0, 1, 40, 0.0, 0, 0, 1, 1, 40, 0.0, 0, 1.5, 0.2);
        unsafe {
            sz_arena_rm(p, 13, 14); sz_arena_do(p, [875, 2, 3, 2].as_ptr(), [0, 0, 0, 0].as_ptr()); // (A: the static table)
            assert_eq!((*p).pl[0].dop, [875, 2, 3, 2]);
            assert!((*p).pl[0].rm_mode(&cfg()) == Some(3) && (*p).pl[1].rm_mode(&cfg()) == Some(4));
            let na = 26; let mut rounds = 0;
            while sz_step(p) > 0 && rounds < 20000 {
                rounds += 1;
                for net in 0..2 { let k = sz_pending(p, net) as usize; if k == 0 { continue; }
                    let lg = vec![0f32; k * 2 * na]; let v = vec![0f32; k]; sz_feed(p, net, lg.as_ptr(), v.as_ptr()); }
            }
            assert_eq!(sz_finished(p), 4, "the match's games finish");
            // the games' turns (sz_moves): played again, each game ends as the match says (its turns; its margin when no checkmate ended it)
            let mut mv = vec![0i32; sz_moves_len(p) as usize]; sz_moves(p, mv.as_mut_ptr());
            let mut res = vec![0i32; 16]; assert_eq!(sz_results(p, res.as_mut_ptr()), 4);
            let (c, mut i, mut seen) = (cfg(), 0usize, 0);
            while i < mv.len() {
                let (gi, mate, t) = (mv[i], mv[i + 1], mv[i + 2] as usize); i += 3;
                let mut f = c.fast(); let mut g = SGame::new(c.nn);
                for k in 0..t { f.sgo_turn(c.cap, &mut g, mv[i + 2 * k], mv[i + 2 * k + 1]); } i += 2 * t;
                let r = (0..4).find(|&j| res[4 * j] == gi).expect("the game's result");
                assert_eq!(t as i32, res[4 * r + 3], "game {gi}: its turns");
                if mate == 0 { assert_eq!(f.margin(&g.p.k), res[4 * r + 1], "game {gi}: its margin"); }
                seen += 1;
            }
            assert_eq!(seen, 4, "the turns of every game");
            sz_free(p);
        }
        // the one-turn table (mode 5) against the root solve (mode 2): the games finish
        let p = sz_arena(2, 2, 779, 0, 0, 1, 40, 0.0, 0, 0, 1, 1, 40, 0.0, 0, 1.5, 0.2);
        unsafe {
            sz_arena_rm(p, 15, 12);
            assert!((*p).pl[0].rm_mode(&cfg()) == Some(5) && (*p).pl[1].rm_mode(&cfg()) == Some(2));
            let na = 26; let mut rounds = 0;
            while sz_step(p) > 0 && rounds < 200000 {
                rounds += 1;
                for net in 0..2 { let k = sz_pending(p, net) as usize; if k == 0 { continue; }
                    let lg = vec![0f32; k * 2 * na]; let v = vec![0f32; k]; sz_feed(p, net, lg.as_ptr(), v.as_ptr()); }
            }
            assert_eq!(sz_finished(p), 2, "the table's games finish");
            sz_free(p);
        }
        // a best response's self-play (mode 2): A learns against B (the root solve); every full search of A's is a sample
        // (p_full 1: all of them, about half of the turns' searches), and the results are kept
        let p = sz_arena(6, 3, 780, 0, 0, 1, 20, 0.0, 0, 0, 1, 1, 20, 0.0, 0, 1.5, 0.2);
        unsafe {
            sz_arena_rm(p, 0, 12); sz_set_br(p, 30, 10, 1.0);
            let na = 26; let mut rounds = 0; let mut asked = [0usize; 2];
            while sz_step(p) > 0 && rounds < 200000 {
                rounds += 1;
                for net in 0..2 { let k = sz_pending(p, net) as usize; if k == 0 { continue; } asked[net as usize] += k;
                    let lg = vec![0f32; k * 2 * na]; let v = vec![0f32; k]; sz_feed(p, net, lg.as_ptr(), v.as_ptr()); }
            }
            assert_eq!(sz_finished(p), 6, "the games finish");
            let mut res = vec![0i32; 24]; assert_eq!(sz_results(p, res.as_mut_ptr()), 6, "the results");
            let n = sz_samples(p) as usize; let turns: i32 = (0..6).map(|i| res[4 * i + 3]).sum();
            assert!(n as i32 == turns, "one sample a turn, A's search: {n} samples, {turns} turns");
            assert!(asked[0] > 0 && asked[1] > 0, "both nets asked: {asked:?}");
            sz_free(p);
        }
        // the probe (SGOZ_PROBE): the double oracle (mode 3) against the top of the same table (rm 23) and against the most
        // visited move; a line for each turn of each double oracle player: its opponent's move against its table
        for (ra, rb, both) in [(13, 23, true), (13, 0, false)] {
            let path = std::env::temp_dir().join(format!("sgoz_probe_{}_{rb}.txt", std::process::id()));
            let _ = std::fs::remove_file(&path); std::env::set_var("SGOZ_PROBE", &path);
            let p = sz_arena(3, 3, 781, 0, 0, 1, 40, 0.0, 0, 0, 1, 1, 40, 0.0, 0, 1.5, 0.2);
            unsafe {
                sz_arena_rm(p, ra, rb);
                assert!((*p).pl[1].pure() == both && (*p).pl[1].rm_mode(&cfg()) == if both { Some(3) } else { None });
                let na = 26; let mut rounds = 0;
                while sz_step(p) > 0 && rounds < 200000 {
                    rounds += 1;
                    for net in 0..2 { let k = sz_pending(p, net) as usize; if k == 0 { continue; }
                        let lg = vec![0f32; k * 2 * na]; let v = vec![0f32; k]; sz_feed(p, net, lg.as_ptr(), v.as_ptr()); }
                }
                assert_eq!(sz_finished(p), 3, "the games finish");
                let mut res = vec![0i32; 12]; sz_results(p, res.as_mut_ptr()); let turns: i32 = (0..3).map(|i| res[4 * i + 3]).sum();
                let text = std::fs::read_to_string(&path).unwrap_or_default();
                let lines: Vec<Vec<f64>> = text.lines().map(|l| l.split(' ').map(|x| x.parse::<f64>().unwrap()).collect()).collect();
                // (net A plays Black in some games and White in others: a player's index is its color)
                assert_eq!(lines.len() as i32, if both { 2 * turns } else { turns }, "a line a turn and a double oracle player ({} lines, {turns} turns)", lines.len());
                assert!(lines.iter().all(|l| l.len() == 9 && (1.0..=3.0).contains(&l[3]) && l[5].abs() <= 2.0 && l[6].abs() <= 1.0), "the lines: {text}");
                assert!(lines.iter().all(|l| l[3] != 1.0 || l[4] > 0.01), "a move in the support has its share");
                assert!(lines.iter().all(|l| l[8] == 0.0 || both), "only A, the double oracle, against the most visited move");
                sz_free(p);
            }
            let _ = std::fs::remove_file(&path);
        }
        std::env::remove_var("SGOZ_PROBE");
        sz_set_rm(0, 0.2, 0);
    }
}
