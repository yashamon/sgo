//! Random play: the playout policy (not the mover's own single point eye, unless the stone connects an own chain
//! that has its last liberty there to one that keeps another; not classical suicide), random playouts, the end-game
//! judgment, and the Monte Carlo agent of the paper.

use crate::rng::Rng;
use crate::rules::{opp, Engine, Game, B, CE, EMPTY, W};

impl Engine {
    /// Up to two distinct liberties of the component in scratch CE: their count (2: two or more) and the first one.
    fn distinct_libs(&self, k: &[i8]) -> (u8, usize) {
        let (mut cnt, mut first) = (0u8, 0usize);
        for &p in self.comp_cells(CE) {
            for &q in self.nbrs(p as usize) {
                let q = q as usize;
                if k[q] == EMPTY { if cnt == 0 { first = q; cnt = 1; } else if first != q { return (2, first); } }
            }
        }
        (cnt, first)
    }
    /// May color c play the empty point i under the playout policy?
    pub fn legal_policy(&mut self, k: &[i8], c: i8, i: usize) -> bool {
        let ca = self.nbc[i] as usize;
        let (mut eye, mut lib) = (true, false);
        for a in 0..ca { let kk = k[self.nb0[i * 4 + a] as usize]; if kk != c { eye = false; } if kk == EMPTY { lib = true; } }
        if eye { // filled only to save a chain: an own chain has its last liberty there, and another keeps one more
            let (mut last, mut free) = (false, false);
            for a in 0..ca {
                let q = self.nb0[i * 4 + a] as usize;
                self.component(k, q, CE);
                let (n, first) = self.distinct_libs(k);
                if n == 1 && first == i { last = true; } else { free = true; }
            }
            return last && free;
        }
        if lib { return true; }
        for a in 0..ca {
            let q = self.nb0[i * 4 + a] as usize;
            let kq = k[q];
            if kq == opp(c) { self.component(k, q, CE); let (n, first) = self.distinct_libs(k); if n == 0 || (n == 1 && first == i) { return true; } }
            else if kq == c { self.component(k, q, CE); if self.distinct_libs(k).0 == 2 { return true; } }
        }
        false
    }
    /// The moves of the playout policy for color c, in increasing order.
    pub fn policy_moves(&mut self, k: &[i8], c: i8) -> Vec<i32> {
        let mut out = Vec::new();
        for i in 0..self.nn { if k[i] == EMPTY && self.legal_policy(k, c, i) { out.push(i as i32); } }
        out
    }
    /// A random policy move for color c, or -1 (a pass) when there is none.
    pub fn random_move(&mut self, k: &[i8], c: i8, rng: &mut Rng) -> i32 {
        let mut ne = 0usize;
        for i in 0..self.nn { if k[i] == EMPTY { self.emp[ne] = i as i16; ne += 1; } }
        if ne == 0 { return -1; }
        for _ in 0..6 { let j = self.emp[rng.below(ne as u32) as usize] as usize; if self.legal_policy(k, c, j) { return j as i32; } }
        let mut left = ne;
        while left > 0 {
            let r = rng.below(left as u32) as usize;
            let m = self.emp[r] as usize;
            left -= 1; self.emp[r] = self.emp[left];
            if self.legal_policy(k, c, m) { return m as i32; }
        }
        -1
    }
    pub(crate) fn scratch(&mut self, g: &Game) -> Game { match self.pool.pop() { Some(mut h) => { h.set(g); h } None => g.clone() } }
    /// The game played to its end by random policy moves, from a copy of g: the final area margin.
    pub fn playout(&mut self, g: &Game, place: i32, rng: &mut Rng) -> i32 {
        let mut h = self.scratch(g);
        let lim = if g.next <= self.cap { self.cap } else { g.next + self.cap }; // (a playout's horizon: the cap, or as many turns again past it)
        while !h.ended && h.next <= lim {
            let m0 = self.random_move(&h.k, B, rng);
            let m1 = self.random_move(&h.k, W, rng);
            self.turn(&mut h, m0, m1, place, false);
        }
        let m = self.margin(&h.k);
        self.pool.push(h);
        m
    }
    /// The end-game judgment: the mean final owner of each point over `count` random playouts from g (Black +1,
    /// White -1), played on even after a double pass.
    pub fn ownership(&mut self, g: &Game, place: i32, rng: &mut Rng, count: i32) -> Vec<f32> {
        let mut own = vec![0f32; self.nn];
        let mut terr = vec![0i8; self.nn];
        for _ in 0..count {
            let mut h = self.scratch(g);
            let lim = if g.next <= self.cap { self.cap } else { g.next + self.cap }; // (a playout's horizon: the cap, or as many turns again past it)
            h.ended = h.next > lim; h.streak = 0; h.passes = 0;
            while !h.ended && h.next <= lim {
                let m0 = self.random_move(&h.k, B, rng);
                let m1 = self.random_move(&h.k, W, rng);
                self.turn(&mut h, m0, m1, place, false);
            }
            self.territory(&h.k, &mut terr);
            for p in 0..self.nn {
                let k = h.k[p];
                own[p] += if k == B || terr[p] == B { 1.0 } else if k == W || terr[p] == W { -1.0 } else { 0.0 };
            }
            self.pool.push(h);
        }
        for q in 0..self.nn { own[q] = (own[q] as f64 / count.max(1) as f64) as f32; }
        own
    }
}

/// The Monte Carlo agent of the paper, run in steps so that the caller can pause between them: a random menu of five
/// policy moves, `budget` playouts each with a random opponent move this turn, the best mean area margin.
pub struct Mc {
    g: Game, c: i8, budget: i32, place: i32, mv: Vec<i32>, menu: usize, m: usize, r: i32, tot: f64, best: f64, best_mv: i32,
    pub done: i32,
    pub total: i32,
    pub finished: bool,
    /// The move chosen (-1: a pass), once finished.
    pub result: i32,
}

impl Mc {
    pub fn begin(e: &mut Engine, g: &Game, c: i8, budget: i32, place: i32, rng: &mut Rng) -> Mc {
        let mut mv = e.policy_moves(&g.k, c);
        let k = mv.len();
        let mut mc = Mc { g: g.clone(), c, budget: budget.max(0), place, mv: Vec::new(), menu: 0, m: 0, r: 0, tot: 0.0, best: -1e9, best_mv: -1, done: 0, total: 0, finished: true, result: -1 };
        if k == 0 { return mc; }
        for i in 0..k { let j = i + rng.below((k - i) as u32) as usize; mv.swap(i, j); }
        let menu = if k < 5 { k } else { 5 };
        if budget == 0 { mc.result = mv[rng.below(menu as u32) as usize]; return mc; }
        mc.best_mv = mv[0]; mc.menu = menu; mc.total = menu as i32 * budget; mc.finished = false; mc.mv = mv;
        mc
    }
    /// Up to `max` more playouts; the count done so far.
    pub fn step(&mut self, e: &mut Engine, rng: &mut Rng, max: i32) -> i32 {
        let sign = if self.c == B { 1.0 } else { -1.0 };
        let mut n = 0;
        while !self.finished && n < max {
            let mut h = e.scratch(&self.g);
            let om = e.random_move(&h.k, opp(self.c), rng);
            let mine = self.mv[self.m];
            if self.c == B { e.turn(&mut h, mine, om, self.place, false); } else { e.turn(&mut h, om, mine, self.place, false); }
            self.tot += sign * e.playout(&h, self.place, rng) as f64;
            e.pool.push(h);
            self.r += 1; self.done += 1; n += 1;
            if self.r == self.budget {
                let mean = self.tot / self.budget as f64;
                if mean > self.best + 1e-9 || ((mean - self.best).abs() <= 1e-9 && rng.below(2) != 0) { self.best = mean; self.best_mv = mine; }
                self.m += 1; self.r = 0; self.tot = 0.0;
                if self.m == self.menu { self.finished = true; self.result = self.best_mv; }
            }
        }
        self.done
    }
    /// Stops early (a clock): the best of the candidates tried so far, the one under way by its playouts so far; with
    /// none tried, the first of the menu.
    pub fn stop(&mut self) {
        if self.finished { return; }
        if self.r > 0 { let mean = self.tot / self.r as f64; if mean > self.best + 1e-9 { self.best = mean; self.best_mv = self.mv[self.m]; } }
        self.finished = true; self.result = self.best_mv;
    }
}

/// The move from a visit distribution over the points and the pass (the last entry): the most visited (random
/// tie-break), or sampled when `sample`. Returns the index; the pass is `pol.len() - 1`.
pub fn pick(pol: &[f32], sample: bool, rng: &mut Rng) -> usize {
    let pass = pol.len() - 1;
    if sample {
        let u = rng.unit();
        let mut acc = 0f64;
        for (a, &p) in pol.iter().enumerate() { acc += p as f64; if u < acc { return a; } }
        return pass;
    }
    let (mut best, mut best_a) = (-1f64, pass);
    for (a, &p) in pol.iter().enumerate() {
        let p = p as f64;
        if p > best + 1e-9 || ((p - best).abs() <= 1e-9 && rng.below(2) != 0) { best = p; best_a = a; }
    }
    best_a
}
