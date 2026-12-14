//! The rules of SGo: the display calculus of the paper (kinds and time stamps), one turn with its end rules, and area
//! scoring. A port of the app's first engine (engine.js, since removed), itself a port of sgo.cpp, a transcription of
//! the Lean definitions. The tests (engine/test) run this crate natively and as the WebAssembly module, and hold both
//! to the stored hashes of that first engine's traces (golden.txt).
//!
//! `place` carries the placement rule in its low bits (4: rule A, the December 2025 wording; 3: the August wording;
//! 1: rule B, every conflict yields a q-stone), the extra capture route of rule D as the flag 16, and the site's
//! suicide clause as the flag 32 (not the paper's: a conflict at a point where a stone of one color would be a
//! classical suicide, and one of the other color would not, places the other color's stone; the trainer's sgo.cpp
//! has the same clause), and the site's decoherence as the flag 64 (not the paper's either: at the end of a turn, a
//! q-group without liberties next to stones of one color only, none of them in a component without liberties, takes
//! that color; rule 5.1 of the site's rules sheet).
//!
//! A turn can record what the rules did (`Ev`): the conflict and the rule that decided it, every capture with its
//! condition and stage, the q-stones that took a color, the components left trapped, and the end of the game.

pub const EMPTY: i8 = 0;
pub const B: i8 = 1;
pub const W: i8 = 2;
/// A q-stone.
pub const R: i8 = 3;
/// The flag of the extra capture route (rule D).
pub const ORPHAN: i32 = 16;
/// The flag of the site's suicide clause (the old rule 5.1 of the site's rules sheet, before the ban on suicide; not the paper's).
pub const CLAUSE: i32 = 32;
/// The flag of the site's decoherence (rule 5.1 of the site's rules sheet; not the paper's).
pub const DECO: i32 = 64;
/// The flag of the game's ending by turns that change nothing (rule 6.3 of the game's rules sheet; not the paper's): a
/// turn that is a double pass, or that leaves the display unchanged (stamps included), ends the game (the count opens,
/// in the app) only when the turn before was such a turn too. Without it a double pass ends the game at once, and so
/// does the display unchanged after each of two turns in a row. With it the game also ends after turn TURN_CAP.
pub const PASS2: i32 = 128;
/// The game's last turn (rule 6.3, with PASS2): after it the game ends, counted as it stands. (Below it a stamp, an i16,
/// never wraps.)
pub const TURN_CAP: i32 = 1000;
/// The flag of the checkmate count's frozen zones and clusters (rule 6.4 of the game's rules sheet, docs/checkmate.md;
/// part of the game's rules with PASS2, and of the trainer's with checkmate and the decoherence): a zone of the attacker's
/// alive set that holds no empty point, in which no chain is captured at any reading of the turn and no q-group
/// decoheres, counts as it stands, each stone for its owner and q-stones for neither (mate.rs; Lean
/// SgoFrozen.frozen_run, mate_safe_frz); so does a cluster in another zone that is not clean, held by one chain of the
/// defender (Lean SgoCluster.cluster_run, mate_safe_clu). Read by the count only.
pub const FROZEN: i32 = 256;
/// The flag of the game's capture rule (rule 4 of the game's rules sheet; not the paper's): Condition 2 is not read,
/// and a q-stone next to captured components of both colors stays a q-stone (4.4); next to captured white components only
/// it turns black, next to captured black components only white. Lean SgoSimp (the rule, its color symmetry, its
/// fixpoint), and every checkmate theorem of SgoLife … SgoCount, proved under it.
pub const NOC2: i32 = 512;
/// The flag of the ban on suicide (rule 1.5 of the game's rules sheet; not the paper's; Lean SgoBan): a move to an
/// empty point where the player's stone would be a classical suicide on the display as it stands (it would trap no
/// component of the other color, and its own component would have no liberty) is not legal. A turn takes such a move as
/// a pass. Under the ban the suicide clause (CLAUSE) never acts (Lean SgoBan.resolveTurnSite_ban), and the checkmate
/// count reads the attacker's alive set by Benson's condition and leaves empty no defender's stone (mate.rs; Lean
/// SgoCountB.mate_certB).
pub const BAN: i32 = 1024;
/// The flag of the game's single stage (from level 6; not the paper's): a turn's captures are read with the turn itself
/// as "this turn" only. The capture rounds of stage 1 (rule 4.5 of the sheet) end the resolution; the later stages, which
/// read an earlier turn as "this turn", are not run. The decoherence follows. Lean SgoSimp (the turn with stage fuel 1),
/// and the checkmate theorems, proved for every fuel.
pub const STAGE1: i32 = 2048;
/// (Rule numbers below are the sheet's of 12-14: 4.1a the plain capture, Condition 3; 4.1b the suicidal capture,
/// Condition 5; 4.2 the capture at a conflict; 4.3 Condition 4.)
/// The flag of the game's suicidal capture on groups of trappers (from level 7; not the paper's): in Condition 5 (the
/// suicidal capture) the stones next to a white group that block it are read in groups of trappers, the black stones
/// and the red stones joined by adjacency (for a black group, the white and the red stones). A group of trappers next
/// to it that is trapped on this turn must hold a stone placed this turn that is not red. Without it the black groups and
/// the q-groups are read apart. Lean SgoSimp.capCond5T.
pub const TRAPG: i32 = 4096;
/// The flag of the game's plain capture leaving out the capturer's stone of this turn (from level 8; not the paper's):
/// in Condition 3 (rule 4.1a) the stone of the other color placed this turn does not block, trapped on this turn or
/// not. Two stones of this turn that take each other's last liberty are then both captured, when no other stone blocks. Without red stones
/// and with one move it changes nothing. Lean SgoSimp.capCond3X.
pub const FRESH: i32 = 8192;
/// The flag of the game's red stones blocking the plain and the suicidal capture only by the Ko clause (from level 9; not
/// the paper's): a red
/// stone blocks the capture of a group trapped on this turn only when it was placed this turn, is next to the group and
/// is trapped by the group's color (read alone as a stone of the other color it has no liberty). A red stone placed
/// earlier blocks neither rule, and in Condition 5 (rule 4.1b) the stones next to the group are read in groups of the
/// other color alone: a red stone joins nothing (no groups of trappers). Condition 4 (rule 4.3) is unchanged. Then
/// the suicidal capture fires without the plain capture only where the capturer's stone of this turn lies in a group
/// without a liberty. Lean SgoSimp.capCond3K, capCond5K (koBlock), capCond5K_suicidal.
pub const REDKO: i32 = 16384;
/// Level 10, the capture at a conflict (Lean SgoSimp.capCondM): a black or white component trapped on this turn is
/// captured as well when a red stone placed this turn, next to it, is not trapped by the component's color, or is
/// trapped by the other color too (rule 4.2). Two groups that share their last liberty are both captured when both
/// players take it on the same turn and the red stone there is trapped by both colors, or by neither. The Ko clause protects the component only where the red stone is trapped by its color alone:
/// the capturer's stone there would have had no liberty, the defender's one.
pub const MUTUAL: i32 = 32768;
/// A pass, as a move of a turn. (The page's `PASS` is another thing: the pass's index, n * n, in a policy array.)
pub const PASS: i32 = -1;

/// The other color; a q-stone stays a q-stone.
#[inline]
pub fn opp(k: i8) -> i8 { if k == B { W } else if k == W { B } else { R } }

/// The turn cap by board side: the trainer's games end there, and the engine's own playouts look this far ahead. The
/// game itself has none.
pub fn cap_of(n: usize) -> i32 {
    match n { 5 => 60, 7 => 120, 9 => 200, 11 => 250, 13 => 300, 19 => 500, _ => (2 * n * n) as i32 }
}

/// The display: the kind and the time stamp of every point, the number of the next turn, the count of turns in a row that
/// left the display unchanged, whether the game has ended, and the count of double passes in a row (with PASS2: of pseudo
/// passes).
#[derive(Clone, Debug, PartialEq)]
pub struct Game { pub k: Vec<i8>, pub s: Vec<i16>, pub next: i32, pub streak: i32, pub ended: bool, pub passes: i32 }

impl Game {
    pub fn new(points: usize) -> Game { Game { k: vec![0; points], s: vec![0; points], next: 1, streak: 0, ended: false, passes: 0 } }
    pub fn set(&mut self, o: &Game) { self.k.copy_from_slice(&o.k); self.s.copy_from_slice(&o.s); self.next = o.next; self.streak = o.streak; self.ended = o.ended; self.passes = o.passes; }
}

/// Why a conflict gave the stone it gave.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ConflictWhy { RuleB, Trap, One, Q, Both, None, Clause }

/// Why a component trapped on this turn stands.
#[derive(Clone, Debug, PartialEq)]
pub enum WhyNot {
    /// Condition 2 fails: the q-stone `q` next to it touches a trapped component `oc` of the other color `o`.
    C2 { q: i16, o: i8, oc: Vec<i16> },
    /// Conditions 3 and 5 fail: `by` are the stones next to it trapped on this turn; `f5` says why 5 fails
    /// (0: it does not, 1: the component holds a stone of this turn, 2: a neighbour trapped on this turn holds none).
    Block { by: Vec<i16>, f5: u8 },
}

/// One thing the rules did on a turn.
#[derive(Clone, Debug, PartialEq)]
pub enum Ev {
    Conflict { i: i32, k: i8, why: ConflictWhy },
    Cap { st: i32, t: i32, c: i8, cells: Vec<i16>, how: i32 },
    /// A q-stone took the color `k` at stage `st` (0: the decoherence); `k` is R when it stayed a q-stone, next to
    /// captured components of both colors (NOC2).
    Q { st: i32, i: i32, k: i8 },
    /// A round of the capture resolution that captures (rule 4.5 of the sheet): stage `st`, round `r` (from 1), logged
    /// before its captures. Not part of the engine's test traces (src/bin/sgo_lock.rs): it only marks where a round begins.
    Round { st: i32, r: i32 },
    Stand { c: i8, cells: Vec<i16>, why: WhyNot },
    Left { c: i8, cells: Vec<i16> },
    /// 0 both passed (with PASS2: two pseudo passes in a row), 1 the display stood still, 2 the board is full, 3 the turn
    /// cap (TURN_CAP), or a game already over when the turn came.
    End { why: u8 },
}

struct Comp { cells: Vec<i16>, mark: Vec<u8>, sz: usize }
impl Comp { fn new(n: usize) -> Comp { Comp { cells: vec![0; n], mark: vec![0; n], sz: 0 } } }

// the scratch components; nested uses keep to different ones, as in engine.js
pub(crate) const CA: usize = 0;
const CB: usize = 1;
const CC: usize = 2;
const CD: usize = 3;
pub(crate) const CE: usize = 4;
const CF: usize = 5;

/// The rules on one board side, with their scratch space.
pub struct Engine {
    pub n: usize,
    /// The number of points.
    pub nn: usize,
    pub cap: i32,
    pub(crate) nb0: Vec<i16>,
    pub(crate) nbc: Vec<u8>,
    comp: Vec<Comp>,
    stack: Vec<i16>,
    adj: Vec<i16>,
    seenadj: Vec<u8>,
    capb: Vec<u8>,
    capw: Vec<u8>,
    seen: Vec<u8>,
    seen2: Vec<u8>,
    bk: Vec<i8>,
    bs: Vec<i16>,
    bt: Vec<i8>,
    mseen: Vec<u8>,
    mst: Vec<i16>,
    pub(crate) emp: Vec<i16>,
    pub(crate) pool: Vec<Game>,
    extra_route: bool,
    noc2: bool,
    trapg: bool,
    fresh: bool,
    redko: bool,
    mutual: bool,
    why: i32,
    logstage: i32,
    log: Option<Vec<Ev>>,
}

impl Engine {
    pub fn new(n: usize) -> Engine {
        let nn = n * n;
        // neighbours in the engine's order: up, down, left, right (point = row * n + column)
        let mut nb0 = vec![0i16; nn * 4];
        let mut nbc = vec![0u8; nn];
        for i in 0..nn {
            let (x, y) = (i / n, i % n);
            let mut a: Vec<usize> = Vec::new();
            if x > 0 { a.push(i - n); }
            if x + 1 < n { a.push(i + n); }
            if y > 0 { a.push(i - 1); }
            if y + 1 < n { a.push(i + 1); }
            nbc[i] = a.len() as u8;
            for (j, v) in a.iter().enumerate() { nb0[i * 4 + j] = *v as i16; }
        }
        Engine {
            n, nn, cap: cap_of(n), nb0, nbc,
            comp: (0..6).map(|_| Comp::new(nn)).collect(),
            stack: vec![0; nn], adj: vec![0; nn], seenadj: vec![0; nn], capb: vec![0; nn], capw: vec![0; nn],
            seen: vec![0; nn], seen2: vec![0; nn], bk: vec![0; nn], bs: vec![0; nn], bt: vec![0; nn], mseen: vec![0; nn], mst: vec![0; nn],
            emp: vec![0; nn], pool: Vec::new(), extra_route: false, noc2: false, trapg: false, fresh: false, redko: false, mutual: false, why: 0, logstage: 0, log: None,
        }
    }
    pub fn new_game(&self) -> Game { Game::new(self.nn) }
    /// The neighbours of point p.
    #[inline]
    pub fn nbrs(&self, p: usize) -> &[i16] { &self.nb0[p * 4..p * 4 + self.nbc[p] as usize] }

    /// The component of the stone at i (of any kind), into scratch component c.
    pub(crate) fn component(&mut self, k: &[i8], i: usize, c: usize) {
        let Engine { comp, stack, nb0, nbc, .. } = self;
        let cc = &mut comp[c];
        for u in 0..cc.sz { cc.mark[cc.cells[u] as usize] = 0; } // the marks of the last use
        cc.sz = 0;
        let kk = k[i];
        if kk == EMPTY { return; }
        let mut sp = 0;
        stack[sp] = i as i16; sp += 1; cc.mark[i] = 1;
        while sp > 0 {
            sp -= 1; let p = stack[sp] as usize;
            cc.cells[cc.sz] = p as i16; cc.sz += 1;
            for a in 0..nbc[p] as usize {
                let q = nb0[p * 4 + a] as usize;
                if cc.mark[q] == 0 && k[q] == kk { cc.mark[q] = 1; stack[sp] = q as i16; sp += 1; }
            }
        }
    }
    pub(crate) fn comp_cells(&self, c: usize) -> &[i16] { &self.comp[c].cells[..self.comp[c].sz] }
    fn cells_of(&self, c: usize) -> Vec<i16> { let mut v = self.comp_cells(c).to_vec(); v.sort(); v }
    /// The group of trappers of z into scratch c: the stones of kind a and the red stones joined to z by adjacency
    /// (z of kind a or red).
    pub(crate) fn component_tr(&mut self, k: &[i8], i: usize, c: usize, a: i8) {
        let Engine { comp, stack, nb0, nbc, .. } = self;
        let cc = &mut comp[c];
        for u in 0..cc.sz { cc.mark[cc.cells[u] as usize] = 0; }
        cc.sz = 0;
        if k[i] != a && k[i] != R { return; }
        let mut sp = 0;
        stack[sp] = i as i16; sp += 1; cc.mark[i] = 1;
        while sp > 0 {
            sp -= 1; let p = stack[sp] as usize;
            cc.cells[cc.sz] = p as i16; cc.sz += 1;
            for b in 0..nbc[p] as usize {
                let q = nb0[p * 4 + b] as usize;
                if cc.mark[q] == 0 && (k[q] == a || k[q] == R) { cc.mark[q] = 1; stack[sp] = q as i16; sp += 1; }
            }
        }
    }
    fn no_lib(&self, k: &[i8], c: usize) -> bool {
        let cc = &self.comp[c];
        for u in 0..cc.sz { let p = cc.cells[u] as usize; for &q in self.nbrs(p) { if k[q as usize] == EMPTY { return false; } } }
        true
    }
    /// def_trapped: no liberties, and t is the largest stamp among the component's stones and the stones next to it.
    fn trapped_on_turn(&self, k: &[i8], s: &[i16], c: usize, t: i32) -> bool {
        if !self.no_lib(k, c) { return false; }
        let cc = &self.comp[c];
        let mut mx = 0i32;
        for u in 0..cc.sz {
            let p = cc.cells[u] as usize;
            if s[p] as i32 > mx { mx = s[p] as i32; }
            for &q in self.nbrs(p) { let q = q as usize; if k[q] != EMPTY && cc.mark[q] == 0 && s[q] as i32 > mx { mx = s[q] as i32; } }
        }
        mx == t
    }
    /// "Trapped by attacker on turn t" for the stone at z (a q-stone read as the defender's color).
    fn stone_trapped_by(&mut self, k: &mut [i8], s: &[i16], z: usize, attacker: i8, t: i32) -> bool {
        let defender = opp(attacker);
        if k[z] == R { k[z] = defender; self.component(k, z, CC); let r = self.trapped_on_turn(k, s, CC, t); k[z] = R; return r; }
        if k[z] == defender { self.component(k, z, CC); return self.trapped_on_turn(k, s, CC, t); }
        false
    }
    fn same_set(&self, a: usize, b: usize) -> bool {
        let (ca, cb) = (&self.comp[a], &self.comp[b]);
        if ca.sz != cb.sz { return false; }
        for u in 0..ca.sz { if cb.mark[ca.cells[u] as usize] == 0 { return false; } }
        true
    }
    /// "Trapped by attacker" on any turn: the defender's component has no liberties (a q-stone read as the defender).
    pub fn stone_trapped_any(&mut self, k: &mut [i8], z: usize, attacker: i8) -> bool {
        let defender = opp(attacker);
        if k[z] == R { k[z] = defender; self.component(k, z, CC); let r = self.no_lib(k, CC); k[z] = R; return r; }
        if k[z] == defender { self.component(k, z, CC); return self.no_lib(k, CC); }
        false
    }
    /// def_captured for the component in scratch CA, of color c, at turn t. Sets `why` to the condition that fired
    /// (6: the capture at a conflict, MUTUAL, where no condition of level 9 fires).
    fn is_captured(&mut self, k: &mut [i8], s: &[i16], c: i8, t: i32) -> bool {
        if self.is_captured9(k, s, c, t) { return true; }
        if !self.mutual || !self.trapped_on_turn(k, s, CA, t) { return false; }
        // a red stone of this turn next to C that is not trapped by c, or is trapped by the other color too
        let sz = self.comp[CA].sz;
        for u in 0..sz {
            let p = self.comp[CA].cells[u] as usize;
            for a in 0..self.nbc[p] as usize {
                let z = self.nb0[p * 4 + a] as usize;
                if k[z] == R && s[z] as i32 == t && (!self.stone_trapped_any(k, z, c) || self.stone_trapped_any(k, z, opp(c))) { self.why = 6; return true; }
            }
        }
        false
    }
    /// The conditions of level 9 (and below, by the flags).
    fn is_captured9(&mut self, k: &mut [i8], s: &[i16], c: i8, t: i32) -> bool {
        let on_turn = self.trapped_on_turn(k, s, CA, t);
        if !on_turn && !(self.extra_route && self.no_lib(k, CA)) { return false; }
        let sz = self.comp[CA].sz;
        // (2) a q-stone next to C next to another component without liberties: that component has C's color (not read
        // under NOC2)
        for u in 0..(if self.noc2 { 0 } else { sz }) {
            let p = self.comp[CA].cells[u] as usize;
            for a in 0..self.nbc[p] as usize {
                let r = self.nb0[p * 4 + a] as usize;
                if k[r] != R { continue; }
                for b in 0..self.nbc[r] as usize {
                    let z = self.nb0[r * 4 + b] as usize;
                    if k[z] != B && k[z] != W { continue; }
                    self.component(k, z, CB);
                    if !self.same_set(CB, CA) && self.no_lib(k, CB) && k[z] != c { return false; }
                }
            }
        }
        // the stones next to C
        let mut nadj = 0;
        self.seenadj.fill(0);
        for u in 0..sz {
            let p = self.comp[CA].cells[u] as usize;
            for a in 0..self.nbc[p] as usize {
                let z = self.nb0[p * 4 + a] as usize;
                if k[z] != EMPTY && self.comp[CA].mark[z] == 0 && self.seenadj[z] == 0 { self.seenadj[z] = 1; self.adj[nadj] = z as i16; nadj += 1; }
            }
        }
        if !on_turn { // the extra route (rule D): no stone of the other color or q-stone next to C is trapped by c, on any turn
            for v in 0..nadj { let z = self.adj[v] as usize; if (k[z] == opp(c) || k[z] == R) && self.stone_trapped_any(k, z, c) { return false; } }
            self.why = 4; return true;
        }
        // the Ko clause (REDKO, level 9): the red stone placed this turn, next to C, trapped by c. It blocks (3) and (5),
        // and no other red stone does
        let mut ko = false;
        if self.redko { for v in 0..nadj { let z = self.adj[v] as usize; if k[z] == R && s[z] as i32 == t && self.stone_trapped_any(k, z, c) { ko = true; break; } } }
        // (3)
        let mut a3 = !ko;
        if a3 { for v in 0..nadj { let z = self.adj[v] as usize; if self.fresh && k[z] == opp(c) && s[z] as i32 == t { continue; } if self.redko && k[z] == R { continue; } if (k[z] == opp(c) || k[z] == R) && self.stone_trapped_by(k, s, z, c, t) { a3 = false; break; } } }
        if a3 { self.why = 3; return true; }
        // (5) suicidal capture: no stone of C created this turn; every stone next to it trapped on this turn lies in a
        // component holding a stone created this turn that is not a q-stone
        for u in 0..sz { if s[self.comp[CA].cells[u] as usize] as i32 == t { return false; } }
        if ko { return false; }
        for v in 0..nadj {
            let z = self.adj[v] as usize;
            if self.redko && k[z] != opp(c) { continue; } // (level 9: the groups of the other color alone)
            if self.trapg && !self.redko { self.component_tr(k, z, CB, opp(c)); } else { self.component(k, z, CB); }
            if self.trapped_on_turn(k, s, CB, t) {
                let mut fresh = false;
                for e in 0..self.comp[CB].sz { let q = self.comp[CB].cells[e] as usize; if s[q] as i32 == t && k[q] != R { fresh = true; break; } }
                if !fresh { return false; }
            }
        }
        self.why = 5; true
    }
    /// One simultaneous round of the basic capture reduction at turn t, in place; whether anything changed.
    fn basic_cap(&mut self, k: &mut [i8], s: &mut [i16], t: i32, round: i32) -> bool {
        self.capb.fill(0); self.capw.fill(0);
        let mut any = false;
        for kind in [B, W] {
            self.seen.fill(0);
            for p in 0..self.nn {
                if k[p] != kind || self.seen[p] != 0 { continue; }
                self.component(k, p, CA);
                for u in 0..self.comp[CA].sz { let q = self.comp[CA].cells[u] as usize; self.seen[q] = 1; }
                if self.is_captured(k, s, kind, t) {
                    if !any && self.log.is_some() { let ev = Ev::Round { st: self.logstage, r: round }; self.log.as_mut().unwrap().push(ev); }
                    any = true;
                    for u in 0..self.comp[CA].sz { let q = self.comp[CA].cells[u] as usize; if kind == B { self.capb[q] = 1; } else { self.capw[q] = 1; } }
                    if self.log.is_some() { let ev = Ev::Cap { st: self.logstage, t, c: kind, cells: self.cells_of(CA), how: self.why }; self.log.as_mut().unwrap().push(ev); }
                }
            }
        }
        if !any { return false; }
        for q in 0..self.nn {
            if self.capb[q] != 0 || self.capw[q] != 0 { k[q] = EMPTY; s[q] = 0; continue; }
            if k[q] == R {
                let (mut aw, mut ab) = (false, false);
                for a in 0..self.nbc[q] as usize { let r = self.nb0[q * 4 + a] as usize; if self.capw[r] != 0 { aw = true; } if self.capb[r] != 0 { ab = true; } }
                // (under NOC2 a q-stone next to captured components of both colors stays a q-stone)
                if aw && !(self.noc2 && ab) { k[q] = B; } else if ab && !(self.noc2 && aw) { k[q] = W; }
                if (aw || ab) && self.log.is_some() { let ev = Ev::Q { st: self.logstage, i: q as i32, k: k[q] }; self.log.as_mut().unwrap().push(ev); } // (k: R, it stayed a q-stone)
            }
        }
        true
    }
    fn cap_fix(&mut self, k: &mut [i8], s: &mut [i16], t: i32) -> bool {
        let mut any = false;
        for r in 1..=self.nn as i32 + 1 { if !self.basic_cap(k, s, t, r) { break; } any = true; }
        any
    }
    /// Would a stone of color c at the empty i leave a component of the other color next to it without liberties?
    fn would_trap(&mut self, k: &mut [i8], i: usize, c: i8) -> bool {
        k[i] = c;
        let mut r = false;
        for a in 0..self.nbc[i] as usize {
            let q = self.nb0[i * 4 + a] as usize;
            if k[q] == opp(c) { self.component(k, q, CD); if self.no_lib(k, CD) { r = true; break; } }
        }
        k[i] = EMPTY;
        r
    }
    /// Would a stone of color c at the empty i be a classical suicide: no empty point next to it, no component of the
    /// other color next to it left without liberties, and its own component (of color c, through i) without liberties?
    fn classical_suicide(&mut self, k: &mut [i8], i: usize, c: i8) -> bool {
        for a in 0..self.nbc[i] as usize { if k[self.nb0[i * 4 + a] as usize] == EMPTY { return false; } }
        if self.would_trap(k, i, c) { return false; }
        k[i] = c; self.component(k, i, CD); let r = self.no_lib(k, CD); k[i] = EMPTY;
        r
    }
    /// Is a stone of color c at i banned (BAN): i empty, and the stone a classical suicide there.
    pub fn banned(&mut self, k: &[i8], i: usize, c: i8) -> bool {
        if i >= self.nn || k[i] != EMPTY { return false; }
        let mut t = std::mem::take(&mut self.bt);
        t.copy_from_slice(&k[..self.nn]);
        let r = self.classical_suicide(&mut t, i, c);
        self.bt = t;
        r
    }
    /// Would a stone of color c at the empty i be a classical suicide (`classical_suicide`, read without the scratch
    /// space: for the search's expansions).
    pub fn suicide_at(&self, k: &[i8], i: usize, c: i8) -> bool {
        if self.nbrs(i).iter().any(|&q| k[q as usize] == EMPTY) { return false; }
        let kind = |p: usize| if p == i { c } else { k[p] };
        // the chain of kind kc through `start` (i read as c's stone): has it an empty neighbour?
        let has_lib = |start: usize, kc: i8| -> bool {
            let mut seen = vec![false; self.nn]; let mut st = vec![start]; seen[start] = true;
            while let Some(p) = st.pop() {
                for &q in self.nbrs(p) {
                    let q = q as usize; let kq = kind(q);
                    if kq == EMPTY { return true; }
                    if kq == kc && !seen[q] { seen[q] = true; st.push(q); }
                }
            }
            false
        };
        let o = opp(c);
        for &q in self.nbrs(i) { let q = q as usize; if k[q] == o && !has_lib(q, o) { return false; } }
        !has_lib(i, c)
    }
    /// The move m of color c as the turn takes it: with BAN, a banned move is a pass.
    pub fn ban_move(&mut self, k: &[i8], m: i32, c: i8, place: i32) -> i32 {
        if m >= 0 && (place & BAN) != 0 && self.banned(k, m as usize, c) { PASS } else { m }
    }
    /// The stone placed at a conflict at the empty point i, with the reason.
    pub fn conflict_why(&mut self, k: &mut [i8], i: usize, place: i32) -> (i8, ConflictWhy) {
        let p = place & 15;
        if p != 3 && p != 4 { return (R, ConflictWhy::RuleB); }
        if (place & CLAUSE) != 0 { // the suicide clause first: the stone that would not be a suicide is placed
            let (sb, sw) = (self.classical_suicide(k, i, B), self.classical_suicide(k, i, W));
            if sb != sw { return (if sb { W } else { B }, ConflictWhy::Clause); }
        }
        if self.would_trap(k, i, B) || self.would_trap(k, i, W) { return (R, ConflictWhy::Trap); }
        let (mut adj_b, mut adj_w, mut adj_r) = (false, false, false);
        for a in 0..self.nbc[i] as usize { let q = self.nb0[i * 4 + a] as usize; if k[q] == B { adj_b = true; } if k[q] == W { adj_w = true; } if k[q] == R { adj_r = true; } }
        if p == 4 && adj_r { return (R, ConflictWhy::Q); }
        if adj_b && !adj_w { return (B, ConflictWhy::One); }
        if adj_w && !adj_b { return (W, ConflictWhy::One); }
        (R, if adj_b { ConflictWhy::Both } else { ConflictWhy::None })
    }
    /// The stones of a turn go down (-1: a pass; m0 Black, m1 White).
    pub fn place_joint(&mut self, k: &mut [i8], s: &mut [i16], t: i32, m0: i32, m1: i32, place: i32) {
        if m0 >= 0 && m1 >= 0 {
            if m0 == m1 {
                let i = m0 as usize;
                let (kind, why) = self.conflict_why(k, i, place);
                k[i] = kind; s[i] = t as i16;
                if let Some(l) = self.log.as_mut() { l.push(Ev::Conflict { i: m0, k: kind, why }); }
            } else { k[m0 as usize] = B; s[m0 as usize] = t as i16; k[m1 as usize] = W; s[m1 as usize] = t as i16; }
        } else if m0 >= 0 { k[m0 as usize] = B; s[m0 as usize] = t as i16; }
        else if m1 >= 0 { k[m1 as usize] = W; s[m1 as usize] = t as i16; }
    }
    /// The stage recursion: the capture fixpoint at descending turns, stopping when a stage changes nothing (with STAGE1,
    /// after the first).
    pub fn resolve_turn(&mut self, k: &mut [i8], s: &mut [i16], t: i32, m0: i32, m1: i32, place: i32) {
        self.extra_route = (place & ORPHAN) != 0;
        self.noc2 = (place & NOC2) != 0;
        self.trapg = (place & TRAPG) != 0;
        self.fresh = (place & FRESH) != 0;
        self.redko = (place & REDKO) != 0;
        self.mutual = (place & MUTUAL) != 0;
        self.place_joint(k, s, t, m0, m1, place);
        let mut st = t;
        while st >= 1 { self.logstage = t - st + 1; if !self.cap_fix(k, s, st) || (place & STAGE1) != 0 { break; } st -= 1; }
        if (place & DECO) != 0 { self.decohere(k); }
    }
    /// The site's decoherence, after the stages: a q-group without liberties whose neighbours are stones of one color
    /// only, none of them in a component without liberties, takes that color; the stamps stay. A white stone there
    /// would be a classical suicide, so the q-group resolves to the bounding color, as a conflict does under the
    /// placement rules. Two q-groups are never next to each other and the step fills no empty point, so the q-groups
    /// can be taken in any order. Recorded as q-stones taking a color at stage 0.
    fn decohere(&mut self, k: &mut [i8]) {
        if !k.iter().any(|&x| x == R) { return; }
        self.seen.fill(0);
        let mut flips: Vec<(usize, i8)> = Vec::new();
        for p in 0..self.nn {
            if k[p] != R || self.seen[p] != 0 { continue; }
            self.component(k, p, CA);
            for u in 0..self.comp[CA].sz { let q = self.comp[CA].cells[u] as usize; self.seen[q] = 1; }
            if !self.no_lib(k, CA) { continue; }
            // the stones next to the q-group: of one color (none is empty, none is a q-stone)
            let mut nadj = 0;
            let mut col = EMPTY;
            let mut one = true;
            self.seenadj.fill(0);
            for u in 0..self.comp[CA].sz {
                let q = self.comp[CA].cells[u] as usize;
                for a in 0..self.nbc[q] as usize {
                    let z = self.nb0[q * 4 + a] as usize;
                    if self.comp[CA].mark[z] != 0 || self.seenadj[z] != 0 { continue; }
                    self.seenadj[z] = 1; self.adj[nadj] = z as i16; nadj += 1;
                    if col == EMPTY { col = k[z]; } else if k[z] != col { one = false; }
                }
            }
            if !one || (col != B && col != W) { continue; }
            // none of them in a component without liberties
            let mut free = true;
            for v in 0..nadj { let z = self.adj[v] as usize; self.component(k, z, CB); if self.no_lib(k, CB) { free = false; break; } }
            if !free { continue; }
            for u in 0..self.comp[CA].sz { flips.push((self.comp[CA].cells[u] as usize, col)); }
        }
        flips.sort();
        for &(q, c) in &flips {
            k[q] = c;
            if let Some(l) = self.log.as_mut() { l.push(Ev::Q { st: 0, i: q as i32, k: c }); }
        }
    }
    /// Why the component in scratch CF, trapped on turn t, stands.
    fn why_not(&mut self, k: &mut [i8], s: &[i16], c: i8, t: i32) -> WhyNot {
        let sz = self.comp[CF].sz;
        for u in 0..(if self.noc2 { 0 } else { sz }) {
            let p = self.comp[CF].cells[u] as usize;
            for a in 0..self.nbc[p] as usize {
                let r = self.nb0[p * 4 + a] as usize;
                if k[r] != R { continue; }
                for b in 0..self.nbc[r] as usize {
                    let z = self.nb0[r * 4 + b] as usize;
                    if k[z] != B && k[z] != W { continue; }
                    self.component(k, z, CB);
                    if !self.same_set(CB, CF) && self.no_lib(k, CB) && k[z] != c { return WhyNot::C2 { q: r as i16, o: k[z], oc: self.cells_of(CB) }; }
                }
            }
        }
        let mut by: Vec<i16> = Vec::new();
        let mut seen = vec![false; self.nn];
        let mut f5 = 0u8;
        for u in 0..sz { if s[self.comp[CF].cells[u] as usize] as i32 == t { f5 = 1; } }
        for u in 0..sz {
            let p = self.comp[CF].cells[u] as usize;
            for a in 0..self.nbc[p] as usize {
                let z = self.nb0[p * 4 + a] as usize;
                if seen[z] || self.comp[CF].mark[z] != 0 || k[z] == EMPTY { continue; }
                seen[z] = true;
                if self.redko { // level 9: the stones of the other color trapped on this turn (but the one placed this turn), and the red stone of the Ko clause
                    if k[z] == opp(c) && s[z] as i32 != t && self.stone_trapped_by(k, s, z, c, t) { by.push(z as i16); }
                    if k[z] == R && s[z] as i32 == t && self.stone_trapped_any(k, z, c) { by.push(z as i16); }
                } else if (k[z] == opp(c) || k[z] == R) && !(self.fresh && k[z] == opp(c) && s[z] as i32 == t) && self.stone_trapped_by(k, s, z, c, t) { by.push(z as i16); }
                if f5 == 0 && !(self.redko && k[z] != opp(c)) {
                    if self.trapg && !self.redko { self.component_tr(k, z, CD, opp(c)); } else { self.component(k, z, CD); }
                    if self.trapped_on_turn(k, s, CD, t) {
                        let mut fr = false;
                        for e in 0..self.comp[CD].sz { let q = self.comp[CD].cells[e] as usize; if s[q] as i32 == t && k[q] != R { fr = true; break; } }
                        if !fr { f5 = 2; }
                    }
                }
            }
        }
        by.sort();
        WhyNot::Block { by, f5 }
    }
    /// A stone of the other color or q-stone next to the component in CF trapped by its opponent, on any turn.
    fn has_partner(&mut self, k: &mut [i8], c: i8) -> bool {
        for u in 0..self.comp[CF].sz {
            let p = self.comp[CF].cells[u] as usize;
            for a in 0..self.nbc[p] as usize {
                let z = self.nb0[p * 4 + a] as usize;
                if (k[z] == opp(c) || k[z] == R) && self.stone_trapped_any(k, z, c) { return true; }
            }
        }
        false
    }
    /// After the resolution: the components left without liberties that are trapped on this turn ('stand'), and under
    /// rules A and B those trapped since an earlier turn whose last partner went this turn ('left').
    fn explain_rest(&mut self, k: &mut [i8], s: &[i16], t: i32) {
        self.seen2.fill(0);
        let mut kb = std::mem::take(&mut self.bk);
        for p in 0..self.nn {
            let kind = k[p];
            if (kind != B && kind != W) || self.seen2[p] != 0 { continue; }
            self.component(k, p, CF);
            for u in 0..self.comp[CF].sz { let q = self.comp[CF].cells[u] as usize; self.seen2[q] = 1; }
            if !self.no_lib(k, CF) { continue; }
            if self.trapped_on_turn(k, s, CF, t) {
                let cells = self.cells_of(CF);
                let why = self.why_not(k, s, kind, t);
                self.log.as_mut().unwrap().push(Ev::Stand { c: kind, cells, why });
                continue;
            }
            if !self.extra_route && !self.has_partner(k, kind) && self.has_partner(&mut kb, kind) {
                let cells = self.cells_of(CF);
                self.log.as_mut().unwrap().push(Ev::Left { c: kind, cells });
            }
        }
        self.bk = kb;
    }
    /// One turn with the printed end rules: a double pass (with PASS2: the second turn in a row that is a double pass or
    /// changes nothing); the display unchanged after two consecutive turns; a full board; with PASS2, turn TURN_CAP
    /// (rule 6.3; the paper's rules have no turn cap). The cap of cap_of is another: the trainer's, whose games end
    /// there (fast.rs), and a horizon of the engine's own playouts. With `want_log` the record of what the rules did
    /// is returned.
    pub fn turn(&mut self, g: &mut Game, m0: i32, m1: i32, place: i32, want_log: bool) -> Option<Vec<Ev>> {
        let (m0, m1) = (self.ban_move(&g.k, m0, B, place), self.ban_move(&g.k, m1, W, place));
        self.bk.copy_from_slice(&g.k); self.bs.copy_from_slice(&g.s);
        self.log = if want_log { Some(Vec::new()) } else { None };
        let t = g.next;
        self.resolve_turn(&mut g.k, &mut g.s, t, m0, m1, place);
        if want_log { self.explain_rest(&mut g.k, &g.s, t); }
        g.next += 1;
        let (mut same, mut full) = (true, true);
        for i in 0..self.nn {
            if g.k[i] != self.bk[i] || (g.k[i] != EMPTY && g.s[i] != self.bs[i]) { same = false; }
            if g.k[i] == EMPTY { full = false; }
        }
        g.streak = if same { g.streak + 1 } else { 0 };
        let both_pass = m0 < 0 && m1 < 0; let pass2 = (place & PASS2) != 0;
        // passes: the turns in a row that were double passes (with PASS2: or changed nothing, a pseudo pass)
        g.passes = if both_pass || (pass2 && same) { g.passes + 1 } else { 0 };
        let pass_end = if pass2 { g.passes >= 2 } else { both_pass };
        let capped = pass2 && t >= TURN_CAP;
        if pass_end || g.streak >= 2 || full || capped { g.ended = true; }
        if g.ended { if let Some(l) = self.log.as_mut() { l.push(Ev::End { why: if pass_end { 0 } else if g.streak >= 2 { 1 } else if full { 2 } else { 3 } }); } }
        self.log.take()
    }
    /// Area scoring, Black minus White: stones plus empty regions reached by one color only; q-stones count for nobody.
    pub fn margin(&mut self, k: &[i8]) -> i32 {
        let (mut nb, mut nw) = (0i32, 0i32);
        self.mseen.fill(0);
        for p in 0..self.nn { if k[p] == B { nb += 1; } else if k[p] == W { nw += 1; } }
        for p in 0..self.nn {
            if k[p] != EMPTY || self.mseen[p] != 0 { continue; }
            let (mut sp, mut nc, mut rb, mut rw) = (0usize, 0i32, false, false);
            self.mst[sp] = p as i16; sp += 1; self.mseen[p] = 1;
            while sp > 0 {
                sp -= 1; let u = self.mst[sp] as usize; nc += 1;
                for a in 0..self.nbc[u] as usize {
                    let q = self.nb0[u * 4 + a] as usize;
                    if k[q] == EMPTY { if self.mseen[q] == 0 { self.mseen[q] = 1; self.mst[sp] = q as i16; sp += 1; } } else if k[q] == B { rb = true; } else if k[q] == W { rw = true; }
                }
            }
            if rb && !rw { nb += nc; } else if rw && !rb { nw += nc; }
        }
        nb - nw
    }
    /// The owner of each empty point: 1 Black, 2 White, 0 none (also 0 at stones).
    pub fn territory(&mut self, k: &[i8], own: &mut [i8]) {
        own.fill(0); self.mseen.fill(0);
        let mut reg: Vec<usize> = Vec::new();
        for p in 0..self.nn {
            if k[p] != EMPTY || self.mseen[p] != 0 { continue; }
            let (mut sp, mut rb, mut rw) = (0usize, false, false);
            reg.clear();
            self.mst[sp] = p as i16; sp += 1; self.mseen[p] = 1;
            while sp > 0 {
                sp -= 1; let u = self.mst[sp] as usize; reg.push(u);
                for a in 0..self.nbc[u] as usize {
                    let q = self.nb0[u * 4 + a] as usize;
                    if k[q] == EMPTY { if self.mseen[q] == 0 { self.mseen[q] = 1; self.mst[sp] = q as i16; sp += 1; } } else if k[q] == B { rb = true; } else if k[q] == W { rw = true; }
                }
            }
            let o = if rb && !rw { B } else if rw && !rb { W } else { 0 };
            for &v in &reg { own[v] = o; }
        }
    }
}
