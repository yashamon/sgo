//! The fast position: the display with an incrementally kept chain table, ported from the C++ trainer (sgo.cpp, Pos
//! and resolveTurnF) step by step, so that a game, a playout and a Monte Carlo move come out the same in both,
//! random draws included. Chains (same-kind components, q-stones included) are circular lists through `nxt`, named by
//! a representative cell; liberties are pseudo-liberties (one per stone / empty-neighbour pair) with the sum and
//! sum-of-squares test for exactly one distinct liberty. The display (`k`, `s`) stays the source of truth: the
//! capture conditions are read on it, only for the chains without liberties that the table lists. Checked turn by
//! turn against the plain display rules (`rules`) by `tests/fast.rs`.

use crate::mt::Mt64;
use crate::rules::{opp, Engine, B, BAN, DECO, EMPTY, FRESH, MUTUAL, NOC2, ORPHAN, PASS2, R, REDKO, STAGE1, TRAPG, TURN_CAP, W};
use std::collections::HashSet;

pub const MAXC: usize = 361;

#[inline]
pub fn mix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^ (x >> 31)
}
#[inline]
fn cell_hash(cell: usize, kind: i8, stamp: i16) -> u64 { mix64(((cell as u64) << 20) | ((kind as u64) << 16) | (stamp as u16 as u64)) }

/// The board geometry: neighbours up, down, left, right (point = row * n + column).
#[derive(Clone)]
pub struct Geo { pub n: usize, pub nn: usize, nb: Vec<[i16; 4]>, nc: Vec<u8> }

impl Geo {
    pub fn new(n: usize) -> Geo {
        let nn = n * n;
        let mut nb = vec![[0i16; 4]; nn];
        let mut nc = vec![0u8; nn];
        for i in 0..nn {
            let (x, y) = (i / n, i % n);
            let mut c = 0usize;
            if x > 0 { nb[i][c] = (i - n) as i16; c += 1; }
            if x + 1 < n { nb[i][c] = (i + n) as i16; c += 1; }
            if y > 0 { nb[i][c] = (i - 1) as i16; c += 1; }
            if y + 1 < n { nb[i][c] = (i + 1) as i16; c += 1; }
            nc[i] = c as u8;
        }
        Geo { n, nn, nb, nc }
    }
    #[inline]
    pub fn nbrs(&self, i: usize) -> &[i16] { &self.nb[i][..self.nc[i] as usize] }
}

/// A display with its chain table.
#[derive(Clone)]
pub struct Pos {
    pub k: [i8; MAXC],
    pub s: [i16; MAXC],
    pub hash: u64,
    pub cid: [i16; MAXC],
    pub nxt: [i16; MAXC],
    pub nst: [i16; MAXC],
    pub plib: [i16; MAXC],
    mx: [i16; MAXC],
    lsum: [i32; MAXC],
    lsq: [i64; MAXC],
    pub emp: [i16; MAXC],
    epos: [i16; MAXC],
    pub nemp: usize,
    zlist: [i16; MAXC],
    zidx: [i16; MAXC],
    pub nz: usize,
    pub nn: usize,
}

impl Pos {
    pub fn new(nn: usize) -> Pos {
        let mut p = Pos {
            k: [0; MAXC], s: [0; MAXC], hash: 0, cid: [-1; MAXC], nxt: [0; MAXC], nst: [0; MAXC], plib: [0; MAXC], mx: [0; MAXC],
            lsum: [0; MAXC], lsq: [0; MAXC], emp: [0; MAXC], epos: [0; MAXC], nemp: 0, zlist: [0; MAXC], zidx: [-1; MAXC], nz: 0, nn,
        };
        p.clear(nn);
        p
    }
    pub fn clear(&mut self, nn: usize) {
        self.nn = nn; self.k = [0; MAXC]; self.s = [0; MAXC]; self.hash = 0; self.nemp = nn; self.nz = 0;
        for i in 0..nn { self.cid[i] = -1; self.emp[i] = i as i16; self.epos[i] = i as i16; self.zidx[i] = -1; }
    }
    fn emp_remove(&mut self, i: usize) {
        let j = self.epos[i] as usize; self.nemp -= 1; let last = self.emp[self.nemp];
        self.emp[j] = last; self.epos[last as usize] = j as i16; self.epos[i] = -1;
    }
    fn emp_add(&mut self, i: usize) { self.epos[i] = self.nemp as i16; self.emp[self.nemp] = i as i16; self.nemp += 1; }
    fn z_add(&mut self, r: usize) { if self.zidx[r] < 0 { self.zidx[r] = self.nz as i16; self.zlist[self.nz] = r as i16; self.nz += 1; } }
    fn z_remove(&mut self, r: usize) {
        let j = self.zidx[r]; if j < 0 { return; }
        self.nz -= 1; let last = self.zlist[self.nz];
        self.zlist[j as usize] = last; self.zidx[last as usize] = j; self.zidx[r] = -1;
    }
    /// The chain r has exactly one distinct liberty.
    #[inline]
    pub fn atari(&self, r: usize) -> bool { self.plib[r] > 0 && (self.plib[r] as i64) * self.lsq[r] == (self.lsum[r] as i64) * (self.lsum[r] as i64) }
    #[inline]
    pub fn only_lib_is(&self, r: usize, i: usize) -> bool { self.atari(r) && self.lsum[r] == self.plib[r] as i32 * i as i32 }
    fn add_lib(&mut self, r: usize, q: usize) {
        if self.plib[r] == 0 { self.z_remove(r); }
        self.plib[r] += 1; self.lsum[r] += q as i32; self.lsq[r] += (q as i64) * (q as i64);
    }
    fn sub_lib(&mut self, r: usize, q: usize) {
        self.plib[r] -= 1; self.lsum[r] -= q as i32; self.lsq[r] -= (q as i64) * (q as i64);
        if self.plib[r] == 0 { self.z_add(r); }
    }
    fn merge(&mut self, a0: usize, b0: usize) -> usize {
        let (mut a, mut b) = (a0, b0);
        if self.nst[b] > self.nst[a] { std::mem::swap(&mut a, &mut b); }
        let mut s = b;
        loop { self.cid[s] = a as i16; s = self.nxt[s] as usize; if s == b { break; } }
        self.nxt.swap(a, b);
        self.nst[a] += self.nst[b]; self.plib[a] += self.plib[b]; self.lsum[a] += self.lsum[b]; self.lsq[a] += self.lsq[b];
        if self.mx[b] > self.mx[a] { self.mx[a] = self.mx[b]; }
        self.z_remove(b);
        if self.plib[a] == 0 { self.z_add(a); } else { self.z_remove(a); }
        a
    }
    /// A stone of kind k on the empty i at turn t; returns the representative of its chain.
    pub fn place(&mut self, g: &Geo, i: usize, k: i8, t: i32) -> usize {
        self.k[i] = k; self.s[i] = t as i16; self.cid[i] = i as i16; self.nxt[i] = i as i16; self.nst[i] = 1;
        self.plib[i] = 0; self.lsum[i] = 0; self.lsq[i] = 0; self.mx[i] = t as i16;
        self.emp_remove(i); self.hash ^= cell_hash(i, k, t as i16);
        for &q in g.nbrs(i) {
            let q = q as usize;
            if self.k[q] == EMPTY { self.add_lib(i, q); }
            else {
                let r = self.cid[q] as usize; self.sub_lib(r, i);
                if t as i16 > self.mx[r] { self.mx[r] = t as i16; }
                if self.s[q] > self.mx[i] { self.mx[i] = self.s[q]; }
            }
        }
        if self.plib[i] == 0 { self.z_add(i); }
        let mut rep = i;
        for &q in g.nbrs(i) {
            let q = q as usize;
            if self.k[q] == k && self.cid[q] as usize != rep { rep = self.merge(rep, self.cid[q] as usize); }
        }
        rep
    }
    /// Empties the chain r; the cells removed are appended to `removed`; returns its size.
    pub fn remove_chain(&mut self, g: &Geo, r: usize, mut removed: Option<&mut Vec<usize>>) -> usize {
        let mut cells = [0usize; MAXC]; let mut n = 0; let mut s = r;
        loop { cells[n] = s; n += 1; s = self.nxt[s] as usize; if s == r { break; } }
        self.z_remove(r);
        for &c in &cells[..n] {
            self.hash ^= cell_hash(c, self.k[c], self.s[c]);
            self.k[c] = EMPTY; self.s[c] = 0; self.cid[c] = -1; self.emp_add(c);
            if let Some(v) = removed.as_mut() { v.push(c); }
        }
        for &c in &cells[..n] {
            for &q in g.nbrs(c) { let q = q as usize; if self.cid[q] >= 0 { let r2 = self.cid[q] as usize; self.add_lib(r2, c); } }
        }
        n
    }
    fn recolor(&mut self, c: usize, k: i8) {
        self.hash ^= cell_hash(c, self.k[c], self.s[c]); self.k[c] = k; self.hash ^= cell_hash(c, k, self.s[c]);
    }
    fn full_hash(&self) -> u64 {
        let mut h = 0u64;
        for i in 0..self.nn { if self.k[i] != EMPTY { h ^= cell_hash(i, self.k[i], self.s[i]); } }
        h
    }
    /// The table from the display.
    pub fn rebuild(&mut self, g: &Geo) {
        self.nemp = 0; self.nz = 0; self.hash = self.full_hash();
        for i in 0..self.nn {
            self.cid[i] = -1; self.zidx[i] = -1;
            if self.k[i] == EMPTY { self.epos[i] = self.nemp as i16; self.emp[self.nemp] = i as i16; self.nemp += 1; } else { self.epos[i] = -1; }
        }
        let mut stack = [0usize; MAXC];
        for i in 0..self.nn {
            if self.k[i] == EMPTY || self.cid[i] >= 0 { continue; }
            let k = self.k[i]; let mut sp = 0; stack[sp] = i; sp += 1; self.cid[i] = i as i16; let mut prev = i;
            self.nst[i] = 0; self.plib[i] = 0; self.lsum[i] = 0; self.lsq[i] = 0; self.mx[i] = 0;
            while sp > 0 {
                sp -= 1; let p = stack[sp]; self.nst[i] += 1;
                if p != i { self.nxt[prev] = p as i16; prev = p; }
                if self.s[p] > self.mx[i] { self.mx[i] = self.s[p]; }
                for &q in g.nbrs(p) {
                    let q = q as usize;
                    if self.k[q] == EMPTY { self.add_lib(i, q); }
                    else {
                        if self.s[q] > self.mx[i] { self.mx[i] = self.s[q]; }
                        if self.k[q] == k && self.cid[q] < 0 { self.cid[q] = i as i16; stack[sp] = q; sp += 1; }
                    }
                }
            }
            self.nxt[prev] = i as i16;
            if self.plib[i] == 0 { self.z_add(i); }
        }
    }
    /// The table set up for the display (k, s) given.
    pub fn from_display(g: &Geo, k: &[i8], s: &[i16]) -> Pos {
        let mut p = Pos::new(g.nn);
        p.k[..g.nn].copy_from_slice(&k[..g.nn]); p.s[..g.nn].copy_from_slice(&s[..g.nn]);
        p.rebuild(g);
        p
    }
}

/// The scratch of the fast rules on one board side: the geometry, the marks, the per-turn counters, and the plain
/// rules for the conflict at a point and the score.
pub struct Fast {
    pub g: Geo,
    pub eng: Engine,
    seen: [i16; MAXC],
    mark: i32,
    /// The placement rule and the site's flags (rules::ORPHAN, CLAUSE, DECO, PASS2, NOC2), as `rules` reads them.
    pub place: i32,
    /// The playouts may fill an own single point eye to save a chain in atari there (the trainer's eyedef; see
    /// legal_policy).
    pub eyedef: bool,
    /// The C++ trainer's eye rule: a chain also fills the eye that is its last liberty (a suicide under the game's
    /// rules). Off; tests/cpp_ref.rs turns it on to compare with the numbers the C++ printed.
    pub cpp_eye: bool,
    /// Per turn: stages that removed a stone, the most removing basic reductions in one stage; q-stones created
    /// (counted on, never reset here).
    pub depth: i32,
    pub inner: i32,
    pub qcreated: i32,
}

impl Fast {
    pub fn new(n: usize, place: i32, eyedef: bool) -> Fast {
        Fast { g: Geo::new(n), eng: Engine::new(n), seen: [0; MAXC], mark: 0, place, eyedef, cpp_eye: false, depth: 0, inner: 0, qcreated: 0 }
    }
    #[inline]
    fn orphan(&self) -> bool { (self.place & ORPHAN) != 0 }
    fn noc2(&self) -> bool { (self.place & NOC2) != 0 }
    fn trapg(&self) -> bool { (self.place & TRAPG) != 0 }
    /// FRESH: Condition 3 leaves out the stone of the other color placed this turn.
    fn fresh_x(&self) -> bool { (self.place & FRESH) != 0 }
    /// REDKO (level 9): a red stone blocks the plain and the suicidal capture only as the Ko clause (placed this turn,
    /// next to the group, trapped by its color), and in the suicidal capture the chains of the other color are read alone
    /// (no groups of trappers).
    fn redko(&self) -> bool { (self.place & REDKO) != 0 }
    /// MUTUAL (level 10): the capture at a conflict (rules::MUTUAL).
    fn mutual(&self) -> bool { (self.place & MUTUAL) != 0 }
    /// TRAPG: the group of trappers of z (the stones of the other color than c and the red stones, joined by adjacency)
    /// is trapped on turn t and holds no stone of turn t that is not red: it blocks the suicidal capture (4.1b).
    fn trapper_blocks(&mut self, p: &Pos, z: usize, c: i8, t: i32) -> bool {
        let a = opp(c);
        let m = self.fresh();
        let mut st = [0usize; MAXC]; let mut sp = 0;
        let mut cells = [0usize; MAXC]; let mut nc = 0;
        st[sp] = z; sp += 1; self.seen[z] = m;
        let mut mx = 0i16; let mut fr = false;
        while sp > 0 {
            sp -= 1; let x = st[sp];
            cells[nc] = x; nc += 1;
            if p.s[x] > mx { mx = p.s[x]; }
            if p.s[x] as i32 == t && p.k[x] != R { fr = true; }
            for &q in self.g.nbrs(x) {
                let q = q as usize;
                if p.k[q] == EMPTY { return false; }
                if (p.k[q] == a || p.k[q] == R) && self.seen[q] != m { self.seen[q] = m; st[sp] = q; sp += 1; }
            }
        }
        for &x in &cells[..nc] {
            for &q in self.g.nbrs(x) { let q = q as usize; if p.k[q] != EMPTY && self.seen[q] != m && p.s[q] > mx { mx = p.s[q]; } }
        }
        mx as i32 == t && !fr
    }
    #[inline]
    fn fresh(&mut self) -> i16 { self.mark += 1; self.mark as i16 }

    fn max_stamp_around(&mut self, p: &Pos, r: usize, mark: i16) -> i16 {
        let mut mxv = 0i16; let mut s = r;
        loop { self.seen[s] = mark; s = p.nxt[s] as usize; if s == r { break; } }
        s = r;
        loop {
            if p.s[s] > mxv { mxv = p.s[s]; }
            for &q in self.g.nbrs(s) { let q = q as usize; if p.k[q] != EMPTY && self.seen[q] != mark && p.s[q] > mxv { mxv = p.s[q]; } }
            s = p.nxt[s] as usize; if s == r { break; }
        }
        mxv
    }
    fn trapped_on_turn(&mut self, p: &Pos, r: usize, t: i32, mark: i16) -> bool {
        if p.plib[r] != 0 { return false; }
        self.max_stamp_around(p, r, mark) as i32 == t
    }
    fn stone_trapped_by(&mut self, p: &Pos, z: usize, attacker: i8, t: i32, mark: i16) -> bool {
        let defender = opp(attacker);
        if p.k[z] == defender { return self.trapped_on_turn(p, p.cid[z] as usize, t, mark); }
        if p.k[z] != R { return false; }
        for &q in self.g.nbrs(z) { let q = q as usize; if p.k[q] == EMPTY { return false; } if p.k[q] == defender && p.plib[p.cid[q] as usize] != 0 { return false; } }
        self.seen[z] = mark; let mut mxv = p.s[z];
        for &q in self.g.nbrs(z) {
            let q = q as usize;
            if p.k[q] == defender && self.seen[q] != mark { let r = p.cid[q] as usize; let mut s = r; loop { self.seen[s] = mark; s = p.nxt[s] as usize; if s == r { break; } } }
        }
        for &q in self.g.nbrs(z) { let q = q as usize; if p.k[q] != EMPTY && self.seen[q] != mark && p.s[q] > mxv { mxv = p.s[q]; } }
        for &q in self.g.nbrs(z) {
            let q = q as usize;
            if p.k[q] != defender { continue; }
            let r = p.cid[q] as usize; let mut s = r;
            loop {
                if p.s[s] > mxv { mxv = p.s[s]; }
                for &u in self.g.nbrs(s) { let u = u as usize; if p.k[u] != EMPTY && self.seen[u] != mark && p.s[u] > mxv { mxv = p.s[u]; } }
                s = p.nxt[s] as usize; if s == r { break; }
            }
        }
        mxv as i32 == t
    }
    fn stone_trapped_by_any(&self, p: &Pos, z: usize, attacker: i8) -> bool {
        let defender = opp(attacker);
        if p.k[z] == defender { return p.plib[p.cid[z] as usize] == 0; }
        if p.k[z] != R { return false; }
        for &q in self.g.nbrs(z) { let q = q as usize; if p.k[q] == EMPTY { return false; } if p.k[q] == defender && p.plib[p.cid[q] as usize] != 0 { return false; } }
        true
    }
    fn is_captured(&mut self, p: &Pos, rep: usize, c: i8, t: i32) -> bool {
        if self.is_captured9(p, rep, c, t) { return true; }
        if !self.mutual() || p.plib[rep] != 0 { return false; }
        // the capture at a conflict (MUTUAL): the chain is trapped on this turn, and a red stone of this turn next to
        // it is not trapped by c, or is trapped by the other color too. (The red stone is looked for first: most chains
        // have none, and the walk of trapped on this turn is then saved.)
        let mut s = rep; let mut red = false;
        'chain: loop {
            for &z in self.g.nbrs(s) { let z = z as usize; if p.k[z] == R && p.s[z] as i32 == t && (!self.stone_trapped_by_any(p, z, c) || self.stone_trapped_by_any(p, z, opp(c))) { red = true; break 'chain; } }
            s = p.nxt[s] as usize; if s == rep { break; }
        }
        if !red { return false; }
        if self.mark > 30000 - 2 * MAXC as i32 - 8 { self.seen = [0; MAXC]; self.mark = 0; }
        let m = self.fresh(); self.max_stamp_around(p, rep, m) as i32 == t
    }
    /// The conditions of level 9 (and below, by the flags).
    fn is_captured9(&mut self, p: &Pos, rep: usize, c: i8, t: i32) -> bool {
        if self.mark > 30000 - 2 * MAXC as i32 - 8 { self.seen = [0; MAXC]; self.mark = 0; }
        let m0 = self.fresh();
        if p.plib[rep] != 0 { return false; }
        let on_turn = self.max_stamp_around(p, rep, m0) as i32 == t;
        if !on_turn && !self.orphan() { return false; }
        let mut adj = [0usize; MAXC]; let mut nadj = 0; let m1 = self.fresh();
        { let mut s = rep;
          loop {
              for &q in self.g.nbrs(s) { let q = q as usize; if p.k[q] != EMPTY && self.seen[q] != m0 && self.seen[q] != m1 { self.seen[q] = m1; adj[nadj] = q; nadj += 1; } }
              s = p.nxt[s] as usize; if s == rep { break; }
          } }
        // (2) a q-stone next to C next to another chain without liberties of the other color: not captured (not read
        // under NOC2)
        for &r in &adj[..if self.noc2() { 0 } else { nadj }] {
            if p.k[r] != R { continue; }
            for &z in self.g.nbrs(r) {
                let z = z as usize; let k = p.k[z];
                if k != B && k != W { continue; }
                if p.cid[z] as usize != rep && p.plib[p.cid[z] as usize] == 0 && k != c { return false; }
            }
        }
        if !on_turn { // the extra route
            for &z in &adj[..nadj] { let k = p.k[z]; if (k == opp(c) || k == R) && self.stone_trapped_by_any(p, z, c) { return false; } }
            return true;
        }
        // the Ko clause (REDKO): the red stone placed this turn, next to C, trapped by c. It blocks (3a) and (3b)
        let redko = self.redko();
        let mut ko = false;
        if redko { for &z in &adj[..nadj] { if p.k[z] == R && p.s[z] as i32 == t && self.stone_trapped_by_any(p, z, c) { ko = true; break; } } }
        // (3a)
        let mut a3 = !ko;
        if a3 { for &z in &adj[..nadj] {
            let k = p.k[z];
            if self.fresh_x() && k == opp(c) && p.s[z] as i32 == t { continue; }
            if redko && k == R { continue; }
            if k == opp(c) || k == R { let m = self.fresh(); if self.stone_trapped_by(p, z, c, t, m) { a3 = false; break; } }
        } }
        if a3 { return true; }
        // (3b) the suicidal capture
        { let mut s = rep; loop { if p.s[s] as i32 == t { return false; } s = p.nxt[s] as usize; if s == rep { break; } } }
        if ko { return false; }
        for &z in &adj[..nadj] {
            if redko { if p.k[z] != opp(c) { continue; } } // (the chains of the other color alone)
            else if self.trapg() { if self.trapper_blocks(p, z, c, t) { return false; } continue; }
            let r = p.cid[z] as usize;
            let m = self.fresh();
            if self.trapped_on_turn(p, r, t, m) {
                let mut fr = false; let mut s = r;
                loop { if p.s[s] as i32 == t && p.k[s] != R { fr = true; break; } s = p.nxt[s] as usize; if s == r { break; } }
                if !fr { return false; }
            }
        }
        true
    }
    /// The black or white chain of `rep`, without liberties, stands at every reading of the turn: rule 4 takes it
    /// neither at the turn it is trapped on (4.1, 4.2) nor at any other (4.3, the extra route). Read on p as it is.
    pub(crate) fn chain_stands(&mut self, p: &Pos, rep: usize) -> bool {
        if self.mark > 30000 - 2 * MAXC as i32 - 8 { self.seen = [0; MAXC]; self.mark = 0; }
        let m = self.fresh(); let t = self.max_stamp_around(p, rep, m) as i32; let c = p.k[rep];
        !self.is_captured(p, rep, c, t) && !self.is_captured(p, rep, c, t + 1)
    }
    /// The q-group of `r`, without liberties, would take a color at the decoherence (5.1): the stones next to it are of
    /// one color, none in a chain without liberties.
    pub(crate) fn q_would_decohere(&self, p: &Pos, r: usize) -> bool {
        let mut col = 0i8; let mut s = r;
        loop {
            for &y in self.g.nbrs(s) {
                let y = y as usize; let k = p.k[y];
                if k == R { continue; }
                if k == EMPTY { return false; }
                if col == 0 { col = k; } else if k != col { return false; }
                if p.plib[p.cid[y] as usize] == 0 { return false; }
            }
            s = p.nxt[s] as usize; if s == r { break; }
        }
        col == B || col == W
    }
    fn basic_cap(&mut self, p: &mut Pos, t: i32) -> bool {
        if p.nz == 0 { return false; }
        let mut cand = [0usize; MAXC]; let mut ncand = 0;
        for u in 0..p.nz {
            let q = p.zlist[u] as usize;
            if (p.mx[q] as i32) < t && !self.orphan() { continue; }
            let k = p.k[q]; if k == B || k == W { cand[ncand] = q; ncand += 1; }
        }
        if ncand == 0 { return false; }
        let mut reps = [0usize; MAXC]; let mut nr = 0;
        for &q in &cand[..ncand] { if self.is_captured(p, q, p.k[q], t) { reps[nr] = q; nr += 1; } }
        if nr == 0 { return false; }
        let nn = p.nn;
        let mut cap_b = [false; MAXC]; let mut cap_w = [false; MAXC];
        for &q in &reps[..nr] { let k = p.k[q]; let mut s = q; loop { if k == B { cap_b[s] = true; } else { cap_w[s] = true; } s = p.nxt[s] as usize; if s == q { break; } } }
        let mut rec = [(0usize, 0i8); MAXC]; let mut nrec = 0;
        for q in 0..nn {
            if p.k[q] != R { continue; }
            let (mut aw, mut ab) = (false, false);
            for &a in self.g.nbrs(q) { let a = a as usize; if cap_w[a] { aw = true; } if cap_b[a] { ab = true; } }
            if self.noc2() && aw && ab { continue; } // (NOC2: next to captured chains of both colors it stays a q-stone)
            if aw { rec[nrec] = (q, B); nrec += 1; } else if ab { rec[nrec] = (q, W); nrec += 1; }
        }
        for &q in &reps[..nr] { p.remove_chain(&self.g, q, None); }
        if nrec > 0 { for &(q, k) in &rec[..nrec] { p.recolor(q, k); } p.rebuild(&self.g); }
        true
    }
    fn decohere(&mut self, p: &mut Pos) {
        let mut rec = [(0usize, 0i8); MAXC]; let mut nrec = 0;
        for u in 0..p.nz {
            let r = p.zlist[u] as usize;
            if p.k[r] != R { continue; }
            let mut col = 0i8; let mut ok = true; let mut s = r;
            loop {
                for &y in self.g.nbrs(s) {
                    if !ok { break; }
                    let y = y as usize; let k = p.k[y];
                    if k == R { continue; }
                    if col == 0 { col = k; } else if k != col { ok = false; }
                    if p.plib[p.cid[y] as usize] == 0 { ok = false; }
                }
                s = p.nxt[s] as usize;
                if s == r || !ok { break; }
            }
            if ok && (col == B || col == W) { s = r; loop { rec[nrec] = (s, col); nrec += 1; s = p.nxt[s] as usize; if s == r { break; } } }
        }
        if nrec > 0 { for &(q, k) in &rec[..nrec] { p.recolor(q, k); } p.rebuild(&self.g); }
    }
    fn cap_fix(&mut self, p: &mut Pos, t: i32) -> bool {
        let (mut any, mut k) = (false, 0);
        for _ in 0..=p.nn { if !self.basic_cap(p, t) { break; } any = true; k += 1; }
        if k > self.inner { self.inner = k; }
        any
    }
    /// The kind placed at a conflict at the empty i (the plain rules).
    pub fn conflict_kind(&mut self, p: &mut Pos, i: usize) -> i8 { let nn = p.nn; self.eng.conflict_why(&mut p.k[..nn], i, self.place).0 }
    /// One turn's resolution (-1: a pass; m0 Black, m1 White).
    pub fn resolve_turn(&mut self, p: &mut Pos, t: i32, m0: i32, m1: i32) {
        self.depth = 0; self.inner = 0;
        if m0 >= 0 && m1 >= 0 {
            if m0 == m1 { let k = self.conflict_kind(p, m0 as usize); if k == R { self.qcreated += 1; } p.place(&self.g, m0 as usize, k, t); }
            else { p.place(&self.g, m0 as usize, B, t); p.place(&self.g, m1 as usize, W, t); }
        } else if m0 >= 0 { p.place(&self.g, m0 as usize, B, t); }
        else if m1 >= 0 { p.place(&self.g, m1 as usize, W, t); }
        let mut s = t;
        while s >= 1 { if !self.cap_fix(p, s) { break; } self.depth += 1; if (self.place & STAGE1) != 0 { break; } s -= 1; }
        if (self.place & DECO) != 0 { self.decohere(p); }
    }
    /// One classical move (captures, then suicide); false if i is occupied. Returns (stones captured, the point
    /// captured when it is one stone, else -1).
    pub fn go_move(&mut self, p: &mut Pos, color: i8, i: usize) -> Option<(usize, i32)> {
        if p.k[i] != EMPTY { return None; }
        let rep = p.place(&self.g, i, color, 0);
        let mut removed: Vec<usize> = Vec::new(); let mut cp = -1i32;
        for a in 0..self.g.nc[i] as usize {
            let q = self.g.nb[i][a] as usize;
            if p.k[q] == opp(color) && p.plib[p.cid[q] as usize] == 0 { let before = removed.len(); p.remove_chain(&self.g, p.cid[q] as usize, Some(&mut removed)); cp = removed[before] as i32; }
        }
        if p.plib[rep] == 0 { p.remove_chain(&self.g, rep, None); }
        let n = removed.len();
        Some((n, if n == 1 { cp } else { -1 }))
    }
    /// Area scoring, Black minus White.
    pub fn margin(&mut self, k: &[i8]) -> i32 { let nn = self.g.nn; self.eng.margin(&k[..nn]) }

    // ---------- the playout policy ----------
    /// May color c play the empty i: not its own single point eye (unless, with `eyedef`, the stone connects an own
    /// chain that has its last liberty there to an own chain that keeps another one: it saves the first), not a
    /// classical suicide. A chain whose last liberty is its eye does not fill it: that is a suicide.
    pub fn legal_policy(&self, p: &Pos, c: i8, i: usize) -> bool {
        let (mut eye, mut lib) = (true, false);
        for &q in self.g.nbrs(i) { let k = p.k[q as usize]; if k != c { eye = false; } if k == EMPTY { lib = true; } }
        if eye {
            if !self.eyedef { return false; }
            let (mut last, mut free) = (false, false); // an own chain in atari there; an own chain with another liberty
            for &q in self.g.nbrs(i) { if p.only_lib_is(p.cid[q as usize] as usize, i) { last = true; } else { free = true; } }
            return last && (free || self.cpp_eye);
        }
        if lib { return true; }
        for &q in self.g.nbrs(i) {
            let q = q as usize; let k = p.k[q];
            if k == opp(c) { let r = p.cid[q] as usize; if p.plib[r] == 0 || p.only_lib_is(r, i) { return true; } }
            else if k == c { let r = p.cid[q] as usize; if p.plib[r] > 0 && !p.atari(r) { return true; } }
        }
        false
    }
    pub fn policy_moves(&self, p: &Pos, c: i8, ko: i32, out: &mut Vec<i32>) {
        out.clear();
        for i in 0..p.nn { if p.k[i] == EMPTY && i as i32 != ko && self.legal_policy(p, c, i) { out.push(i as i32); } }
    }
    /// A uniformly random policy move, -1 (a pass) when there is none.
    pub fn random_move(&self, p: &Pos, c: i8, ko: i32, rng: &mut Mt64) -> i32 {
        if p.nemp == 0 { return -1; }
        for _ in 0..6 { let i = p.emp[rng.below(p.nemp)] as usize; if i as i32 != ko && self.legal_policy(p, c, i) { return i as i32; } }
        let mut cand = [0usize; MAXC]; let mut k = 0;
        for u in 0..p.nemp { if p.emp[u] as i32 != ko { cand[k] = p.emp[u] as usize; k += 1; } }
        while k > 0 { let j = rng.below(k); let i = cand[j]; k -= 1; cand[j] = cand[k]; if self.legal_policy(p, c, i) { return i as i32; } }
        -1
    }
    fn single_liberty(&self, p: &Pos, i: usize) -> i32 {
        let (mut libs, mut lib) = (0, -1i32);
        for &q in self.g.nbrs(i) { if p.k[q as usize] == EMPTY { libs += 1; lib = q as i32; } }
        if libs == 1 { lib } else { -1 }
    }
}

// ---------- SGo games ----------
/// An SGo game on the fast position.
#[derive(Clone)]
pub struct SGame { pub p: Pos, pub next: i32, pub prev_hash: u64, pub ended: bool, pub ko_b: i32, pub ko_w: i32, pub passes: i32 }

impl SGame {
    pub fn new(nn: usize) -> SGame { SGame { p: Pos::new(nn), next: 1, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 } }
}

impl Fast {
    /// One SGo turn with the printed end rules: a double pass (with PASS2, the second turn in a row that is a double pass
    /// or changes nothing), the display unchanged
    /// after each of two turns in a row, a full board, the cap.
    pub fn sgo_turn(&mut self, cap: i32, g: &mut SGame, m0: i32, m1: i32) {
        let (m0, m1) = if (self.place & BAN) != 0 { // (a banned move is a pass: rules.rs)
            let nn = self.g.nn;
            (self.eng.ban_move(&g.p.k[..nn], m0, B, self.place), self.eng.ban_move(&g.p.k[..nn], m1, W, self.place))
        } else { (m0, m1) };
        let h0 = g.p.hash; let turn = g.next; let pass2 = (self.place & PASS2) != 0;
        self.resolve_turn(&mut g.p, turn, m0, m1);
        g.ko_b = -1; g.ko_w = -1;
        g.next += 1;
        let same = g.p.hash == h0; let unchanged2 = same && h0 == g.prev_hash;
        g.prev_hash = h0;
        let full = g.p.nemp == 0;
        let double_pass = m0 < 0 && m1 < 0;
        g.passes = if double_pass || (pass2 && same) { g.passes + 1 } else { 0 }; // (with PASS2 a turn that changed nothing counts as a pass: rules.rs)
        let pass_end = if pass2 { g.passes >= 2 } else { double_pass };
        if pass_end || unchanged2 || full || g.next > cap || (pass2 && turn >= TURN_CAP) { g.ended = true; } // (TURN_CAP: rules.rs)
    }
    /// A random continuation; Black's area margin.
    pub fn sgo_playout(&mut self, cap: i32, g0: &SGame, rng: &mut Mt64) -> i32 {
        let mut g = g0.clone();
        while !g.ended {
            let m0 = self.random_move(&g.p, B, g.ko_b, rng);
            let m1 = self.random_move(&g.p, W, g.ko_w, rng);
            self.sgo_turn(cap, &mut g, m0, m1);
        }
        self.margin(&g.p.k)
    }
    /// The Monte Carlo agent of the paper: a random menu of five policy moves, `budget` playouts each with a random
    /// opponent move, the best mean margin (-1: a pass).
    pub fn sgo_agent(&mut self, cap: i32, g: &SGame, c: i8, budget: i32, rng: &mut Mt64) -> i32 {
        let mut mv = Vec::new();
        self.policy_moves(&g.p, c, if c == B { g.ko_b } else { g.ko_w }, &mut mv);
        let k = mv.len();
        if k == 0 { return -1; }
        for i in 0..k { let j = i + rng.below(k - i); mv.swap(i, j); }
        let menu = if k < 5 { k } else { 5 };
        if budget == 0 { return mv[rng.below(menu)]; }
        let (mut best, mut best_mv) = (-1e9f64, mv[0]); let sign = if c == B { 1.0 } else { -1.0 };
        for m in 0..menu {
            let mut tot = 0f64;
            for _ in 0..budget {
                let mut g2 = g.clone();
                let om = self.random_move(&g2.p, opp(c), if c == B { g2.ko_w } else { g2.ko_b }, rng);
                if c == B { self.sgo_turn(cap, &mut g2, mv[m], om); } else { self.sgo_turn(cap, &mut g2, om, mv[m]); }
                tot += sign * self.sgo_playout(cap, &g2, rng) as f64;
            }
            let mean = tot / budget as f64;
            if mean > best + 1e-9 || ((mean - best).abs() <= 1e-9 && rng.below(2) != 0) { best = mean; best_mv = mv[m]; }
        }
        best_mv
    }
}

// ---------- classical Go ----------
/// A Go game: simple ko in searches and playouts (`ko` the point), positional superko kept by the caller.
#[derive(Clone)]
pub struct GoGame { pub p: Pos, pub to_move: i8, pub passes: i32, pub ended: bool, pub ko: i32, pub turns: i32 }

impl GoGame {
    pub fn new(nn: usize) -> GoGame { GoGame { p: Pos::new(nn), to_move: B, passes: 0, ended: false, ko: -1, turns: 0 } }
}

/// The Go options: the simple ko on, the komi, the cap in plies.
#[derive(Clone, Copy)]
pub struct GoOpts { pub ko: bool, pub komi: f64, pub cap: i32 }

impl Fast {
    pub fn go_turn(&mut self, o: GoOpts, g: &mut GoGame, m: i32) {
        g.turns += 1;
        if m < 0 { g.passes += 1; g.ko = -1; if g.passes >= 2 { g.ended = true; } }
        else {
            let (nc, cp) = self.go_move(&mut g.p, g.to_move, m as usize).unwrap_or((0, -1));
            g.passes = 0; g.ko = -1;
            let mu = m as usize;
            if o.ko && nc == 1 && g.p.k[mu] != EMPTY && g.p.nst[g.p.cid[mu] as usize] == 1 && self.single_liberty(&g.p, mu) == cp { g.ko = cp; }
        }
        g.to_move = opp(g.to_move);
        if g.turns >= o.cap { g.ended = true; }
    }
    pub fn go_margin_b(&mut self, o: GoOpts, k: &[i8]) -> f64 { self.margin(k) as f64 - o.komi }
    pub fn go_playout(&mut self, o: GoOpts, g0: &GoGame, rng: &mut Mt64) -> f64 {
        let mut g = g0.clone();
        while !g.ended { let m = self.random_move(&g.p, g.to_move, g.ko, rng); self.go_turn(o, &mut g, m); }
        self.go_margin_b(o, &g.p.k)
    }
    /// The Monte Carlo agent for Go; with `hist`, the menu is drawn from the moves legal under positional superko.
    pub fn go_agent(&mut self, o: GoOpts, g: &GoGame, budget: i32, rng: &mut Mt64, hist: Option<&HashSet<u64>>) -> i32 {
        let c = g.to_move; let mut mv = Vec::new();
        self.policy_moves(&g.p, c, g.ko, &mut mv);
        let mut k = mv.len();
        for i in 0..k { let j = i + rng.below(k - i); mv.swap(i, j); }
        if let Some(h) = hist {
            let mut kept = 0;
            for i in 0..k {
                if kept >= 5 { break; }
                let mut g2 = g.clone(); self.go_turn(o, &mut g2, mv[i]);
                if h.contains(&g2.p.hash) { continue; }
                mv[kept] = mv[i]; kept += 1;
            }
            k = kept;
        }
        if k == 0 { return -1; }
        let menu = if k < 5 { k } else { 5 };
        if budget == 0 { return mv[rng.below(menu)]; }
        let (mut best, mut best_mv) = (-1e9f64, mv[0]); let sign = if c == B { 1.0 } else { -1.0 };
        for m in 0..menu {
            let mut tot = 0f64;
            for _ in 0..budget { let mut g2 = g.clone(); self.go_turn(o, &mut g2, mv[m]); tot += sign * self.go_playout(o, &g2, rng); }
            let mean = tot / budget as f64;
            if mean > best + 1e-9 || ((mean - best).abs() <= 1e-9 && rng.below(2) != 0) { best = mean; best_mv = mv[m]; }
        }
        best_mv
    }
}
