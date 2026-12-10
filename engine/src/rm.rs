//! Regret matching at a node of a simultaneous-move search: each player's turn is a matrix game over the two players'
//! moves, so a player's best play is a mix of moves, not one move. Each player keeps a regret for each of his candidate
//! moves (the k with the highest prior, and the pass); his strategy at a visit is his positive regrets, normalized (the
//! prior while he has none); his move is drawn from it, mixed with the prior for exploration. After a simulation through
//! a joint move, each player's regrets grow by what each of his moves would have scored against the other's current
//! strategy, read off the mean values of the joint moves (regret matching+: a regret never falls below 0). The average of the
//! strategies played (later visits weigh more) is the node's mix: it converges to an equilibrium of the node's game
//! (Lisý, Kovařík, Lanctot, Bošanský, "Convergence of Monte Carlo Tree Search in Simultaneous Move Games", 2013; the
//! node game of "Simultaneous AlphaZero", 2025). Values are Black's: Black maximizes, White minimizes.

/// The regrets a player starts with: his prior times this. They keep his strategy near the prior until the values say
/// otherwise (without them the first simulation's noise would set it).
pub const INERTIA: f64 = 1.0;

/// The statistics of one node.
#[derive(Clone)]
pub struct RmNode {
    /// Per player: the candidate moves (indices into the node's legal moves) and their priors, renormalized.
    pub cand: [Vec<u16>; 2],
    pub prior: [Vec<f64>; 2],
    reg: [Vec<f64>; 2],
    sum: [Vec<f64>; 2],
    /// The joint moves, k0 x k1: visits and the sum of Black's values.
    jn: Vec<u32>,
    jw: Vec<f64>,
    /// Per player and candidate: visits and the sum of Black's values (a move's mean against the other's play so far).
    mn: [Vec<u32>; 2],
    mw: [Vec<f64>; 2],
    /// Visits of the node so far, and the sum of their values with the node's own value as a first one (the default of
    /// a joint move not yet tried).
    t: u64,
    vsum: f64,
    vn: u32,
    sig: [Vec<f64>; 2],
}

impl RmNode {
    /// The node's candidates: per player the k moves of highest prior (`p[c][i]`, over the legal moves), the pass (the
    /// legal move `pass`), and `must[c]` when it is a legal index (a move the search is made to look at). `v0`: the node's
    /// own value (Black's).
    pub fn new(p: [&[f32]; 2], k: usize, pass: usize, must: [Option<usize>; 2], v0: f64) -> RmNode {
        let mut cand: [Vec<u16>; 2] = [Vec::new(), Vec::new()];
        let mut prior: [Vec<f64>; 2] = [Vec::new(), Vec::new()];
        for c in 0..2 {
            let l = p[c].len();
            let mut idx: Vec<usize> = (0..l).collect();
            idx.sort_by(|&a, &b| p[c][b].partial_cmp(&p[c][a]).unwrap_or(std::cmp::Ordering::Equal).then(a.cmp(&b)));
            let mut ch: Vec<usize> = idx.into_iter().filter(|&i| p[c][i] > 0.0).take(k.max(1)).collect(); // (a prior of 0: a move the ban forbids)
            if pass < l && !ch.contains(&pass) { ch.push(pass); }
            if let Some(m) = must[c] { if m < l && !ch.contains(&m) { ch.push(m); } }
            let tot: f64 = ch.iter().map(|&i| p[c][i] as f64).sum();
            for &i in &ch { cand[c].push(i as u16); prior[c].push(if tot > 0.0 { p[c][i] as f64 / tot } else { 1.0 / ch.len() as f64 }); }
        }
        let (k0, k1) = (cand[0].len(), cand[1].len());
        let r0 = |c: usize| prior[c].iter().map(|p| INERTIA * p).collect::<Vec<f64>>();
        RmNode { reg: [r0(0), r0(1)], sum: [vec![0.0; k0], vec![0.0; k1]], sig: [vec![0.0; k0], vec![0.0; k1]],
            jn: vec![0; k0 * k1], jw: vec![0.0; k0 * k1], mn: [vec![0; k0], vec![0; k1]], mw: [vec![0.0; k0], vec![0.0; k1]],
            t: 0, vsum: v0, vn: 1, cand, prior }
    }
    pub fn k(&self, c: usize) -> usize { self.cand[c].len() }
    /// Player c's strategy now: his positive regrets, normalized (they start at INERTIA times the prior); the prior
    /// while he has none.
    fn strategy(&mut self, c: usize) {
        let s: f64 = self.reg[c].iter().sum();
        for i in 0..self.reg[c].len() { self.sig[c][i] = if s > 0.0 { self.reg[c][i] / s } else { self.prior[c][i] }; }
    }
    /// A visit: both strategies are added to the average (weighted by the visit's number), and the joint move to try is
    /// drawn from them, each mixed with its prior at the share `gamma`; `u` holds two numbers uniform in [0, 1).
    /// `force[c]`: the candidate index player c must play. Returns candidate indices (i, j).
    pub fn choose(&mut self, gamma: f64, u: [f64; 2], force: [Option<usize>; 2]) -> (usize, usize) {
        self.t += 1;
        let w = self.t as f64;
        let mut out = [0usize; 2];
        for c in 0..2 {
            self.strategy(c);
            for i in 0..self.sig[c].len() { self.sum[c][i] += w * self.sig[c][i]; }
            if let Some(f) = force[c] { out[c] = f; continue; }
            let mut acc = 0.0; let k = self.sig[c].len(); out[c] = k - 1;
            for i in 0..k {
                acc += (1.0 - gamma) * self.sig[c][i] + gamma * self.prior[c][i];
                if u[c] < acc { out[c] = i; break; }
            }
        }
        (out[0], out[1])
    }
    /// The mean value of the joint move (i, j). While it is untried: the node's mean, shifted by how much better each
    /// of the two moves did than the node's mean against the other's play so far (an additive guess; few simulations
    /// leave most joint moves untried).
    pub fn q(&self, i: usize, j: usize) -> f64 {
        let x = i * self.cand[1].len() + j;
        if self.jn[x] > 0 { return self.jw[x] / self.jn[x] as f64; }
        let d = self.vsum / self.vn as f64;
        let m = |c: usize, a: usize| if self.mn[c][a] > 0 { self.mw[c][a] / self.mn[c][a] as f64 - d } else { 0.0 };
        (d + m(0, i) + m(1, j)).clamp(-1.0, 1.0)
    }
    /// A simulation through the joint move (i, j) came back with Black's value v. The regrets then grow against the
    /// whole matrix of mean values and the other's current strategy (not the sampled move only: the prior mixed in for
    /// exploration would bias them).
    pub fn update(&mut self, i: usize, j: usize, v: f64) {
        let (k0, k1) = (self.cand[0].len(), self.cand[1].len());
        self.jn[i * k1 + j] += 1; self.jw[i * k1 + j] += v; self.vsum += v; self.vn += 1;
        self.mn[0][i] += 1; self.mw[0][i] += v; self.mn[1][j] += 1; self.mw[1][j] += v;
        self.strategy(0); self.strategy(1);
        let mut ub = vec![0.0; k0]; let mut uw = vec![0.0; k1]; let mut val = 0.0;
        for a in 0..k0 { for b in 0..k1 { let q = self.q(a, b); ub[a] += self.sig[1][b] * q; uw[b] += self.sig[0][a] * q; } val += self.sig[0][a] * ub[a]; }
        for a in 0..k0 { let r = self.reg[0][a] + ub[a] - val; self.reg[0][a] = if r > 0.0 { r } else { 0.0 }; }
        for b in 0..k1 { let r = self.reg[1][b] + val - uw[b]; self.reg[1][b] = if r > 0.0 { r } else { 0.0 }; }
    }
    /// The index among player c's candidates of the legal move `li`.
    pub fn index_of(&self, c: usize, li: usize) -> Option<usize> { self.cand[c].iter().position(|&x| x as usize == li) }
    /// Player c's mix: (legal index, share) for each candidate, the average of the strategies played.
    pub fn mix(&self, c: usize) -> Vec<(usize, f64)> {
        let s: f64 = self.sum[c].iter().sum();
        self.cand[c].iter().enumerate().map(|(i, &li)| (li as usize, if s > 0.0 { self.sum[c][i] / s } else { self.prior[c][i] })).collect()
    }
}

/// The equilibrium of a matrix game: `a[i * k1 + j]` is Black's value when Black plays i and White j; Black maximizes.
/// Regret matching+, the strategies averaged with linear weights, for `iters` rounds. Returns the two mixes.
pub fn solve(a: &[f64], k0: usize, k1: usize, iters: usize) -> (Vec<f64>, Vec<f64>) {
    let (mut x, mut y) = (vec![1.0 / k0 as f64; k0], vec![1.0 / k1 as f64; k1]);
    let (mut rx, mut ry) = (vec![0.0; k0], vec![0.0; k1]);
    let (mut ax, mut ay) = (vec![0.0; k0], vec![0.0; k1]);
    let (mut ux, mut uy) = (vec![0.0; k0], vec![0.0; k1]);
    for t in 1..=iters {
        let w = t as f64;
        for i in 0..k0 { ux[i] = (0..k1).map(|j| a[i * k1 + j] * y[j]).sum(); }
        let v: f64 = (0..k0).map(|i| ux[i] * x[i]).sum();
        for i in 0..k0 { rx[i] = (rx[i] + ux[i] - v).max(0.0); }
        let s: f64 = rx.iter().sum(); for i in 0..k0 { x[i] = if s > 0.0 { rx[i] / s } else { 1.0 / k0 as f64 }; ax[i] += w * x[i]; }
        for j in 0..k1 { uy[j] = (0..k0).map(|i| a[i * k1 + j] * x[i]).sum(); } // (White answers Black's new strategy: alternating)
        let v: f64 = (0..k1).map(|j| uy[j] * y[j]).sum();
        for j in 0..k1 { ry[j] = (ry[j] + v - uy[j]).max(0.0); }
        let s: f64 = ry.iter().sum(); for j in 0..k1 { y[j] = if s > 0.0 { ry[j] / s } else { 1.0 / k1 as f64 }; ay[j] += w * y[j]; }
    }
    let (sx, sy): (f64, f64) = (ax.iter().sum(), ay.iter().sum());
    (ax.iter().map(|v| v / sx).collect(), ay.iter().map(|v| v / sy).collect())
}

/// The mix after a search by the decoupled PUCT: the matrix game of the root's joint moves, solved. `n[c][i]`: the visits
/// of player c's legal move i; `m[c][i]`: the sum of Black's values over them; `joint(i, j)`: the visits of the pair
/// (Black's i, White's j) and the sum of Black's values over them. The candidates: each player's k most visited moves
/// among those with at least a quarter of his top move's visits (a move seldom tried has a value too noisy to weigh).
/// A pair's mean is drawn towards a guess by M visits of it: the root's mean d plus what each of the two moves adds
/// (their means drawn towards d the same way): few simulations leave many pairs untried. Returns per player
/// (legal index, share).
///
/// `by_reply`: the table also takes the replies it lacks. The visits follow the net's prior as much as the values, so a
/// move as good as the top one but less liked by the net can stay under a quarter of its visits: in a position that
/// needs two moves mixed the table then holds one, and the other player's best reply to it is missing too, so the
/// solved table is pure where it must not be. So once the table is solved, a move outside it that the search tried at
/// least CAND_MIN times joins it when, by the pairs' means, it does better against the other player's mix than the
/// table's value; each player's best such move joins, and the table is solved again, until no move does or a player
/// has k. (A double oracle on the search's own numbers: no further simulations.)
pub fn root_mix(k: usize, n: [&[i32]; 2], m: [&[f64]; 2], joint: impl Fn(usize, usize) -> (u32, f64), by_reply: bool) -> [Vec<(usize, f64)>; 2] {
    let mut c = [top_moves(n[0], k), top_moves(n[1], k)];
    if c[0].is_empty() || c[1].is_empty() { return [Vec::new(), Vec::new()]; }
    let d = root_mean(n, m);
    loop {
        let (x, y, v) = pair_game(&c[0], &c[1], n, m, &joint);
        let mut grew = false;
        if by_reply {
            let cell = |i: usize, j: usize| pair_mean(n, m, d, &joint, i, j);
            let best = |p: usize| -> Option<usize> {
                if c[p].len() >= k.max(1) { return None; }
                let mut b: Option<(usize, f64)> = None;
                for i in 0..n[p].len() {
                    if n[p][i] < CAND_MIN || c[p].contains(&i) { continue; }
                    // the move's value for its player against the other's mix, above the table's value
                    let gain = if p == 0 { c[1].iter().zip(&y).map(|(&j, s)| s * cell(i, j)).sum::<f64>() - v }
                               else { v - c[0].iter().zip(&x).map(|(&a, s)| s * cell(a, i)).sum::<f64>() };
                    if gain > 0.0 && b.map_or(true, |(_, g)| gain > g) { b = Some((i, gain)); }
                }
                b.map(|(i, _)| i)
            };
            let (ab, aw) = (best(0), best(1));
            if let Some(i) = ab { c[0].push(i); grew = true; }
            if let Some(j) = aw { c[1].push(j); grew = true; }
        }
        if !grew { return [c[0].iter().zip(x).map(|(&i, s)| (i, s)).collect(), c[1].iter().zip(y).map(|(&j, s)| (j, s)).collect()]; }
    }
}

/// A node's value for Black by its solved table (the search's solved backups, Search::solve_min): the matrix game of
/// the pairs of each player's k most visited moves (top_moves), a pair's mean from its child (`joint`: the simulations
/// through the pair and the sum of the values the child reported), drawn towards its guess as in root_mix. Inside the
/// tree a node's mean over its visits is not the value of a position that needs a mix: there the players' visits chase
/// each other, and the mean follows the chase.
pub fn node_value(k: usize, n: [&[i32]; 2], m: [&[f64]; 2], joint: impl Fn(usize, usize) -> (u32, f64)) -> f64 {
    let (cb, cw) = (top_moves(n[0], k), top_moves(n[1], k));
    if cb.is_empty() || cw.is_empty() { return root_mean(n, m); }
    pair_game(&cb, &cw, n, m, joint).2
}
/// The solved backups: a node's table is solved again when its visits have grown by a quarter since the last time.
pub fn solve_due(ntot: i32, last: i32) -> bool { last == 0 || 4 * ntot as i64 >= 5 * last as i64 }

/// The one-turn table, solved exactly by a double oracle (McMahan, Gordon, Blum 2003). The table: every pair of legal
/// moves (Black's i, White's j), valued by an oracle (the net's value of the position after the pair; an ended game by
/// its result). Each player's candidates start as given (his move of highest prior). The candidates' game is solved;
/// then each player's best reply to the other's mix is looked for among ALL his moves, which asks for the value of
/// every pair (move, a move of the other's mix); a reply that beats the game's value by more than TABLE_TOL joins the
/// candidates, and the game is solved again. When neither player has such a reply the mixes are an equilibrium of the
/// whole table (to the tolerance), though only the rows and columns of the mixes' moves were valued. This is one turn
/// of Shapley's backward induction on the oracle: if the oracle is within e of the game's true values at every
/// position, a player who plays this mix at every turn loses at most 2e a turn against any opponent.
pub struct TableDo {
    l: usize, cand: [Vec<usize>; 2], cell: Vec<f64>, queue: Vec<(usize, usize)>,
    mix: [Vec<f64>; 2], v: f64, done: bool,
    /// The pairs valued so far.
    pub evals: u32,
}
/// A reply joins the candidates when it beats the game's value by more than this; a move of a mix counts when its
/// share is above TABLE_EPS; at most TABLE_K candidates a player.
pub const TABLE_TOL: f64 = 0.01;
pub const TABLE_EPS: f64 = 0.002;
pub const TABLE_K: usize = 16;
impl TableDo {
    /// `l` legal moves a player; `first`: each player's first candidates (legal indices, at least one each).
    pub fn new(l: usize, first: [&[usize]; 2]) -> TableDo {
        TableDo { l, cand: [first[0].to_vec(), first[1].to_vec()], cell: vec![f64::NAN; l * l], queue: Vec::new(), mix: [Vec::new(), Vec::new()], v: 0.0, done: l == 0 || first[0].is_empty() || first[1].is_empty(), evals: 0 }
    }
    /// The pair's value for Black.
    pub fn put(&mut self, i: usize, j: usize, v: f64) { if self.cell[i * self.l + j].is_nan() { self.evals += 1; } self.cell[i * self.l + j] = v; }
    fn need(&mut self, i: usize, j: usize) -> bool { if self.cell[i * self.l + j].is_nan() { self.queue.push((i, j)); true } else { false } }
    /// The next pair to value (None: the table is solved).
    pub fn next(&mut self) -> Option<(usize, usize)> {
        loop {
            while let Some((i, j)) = self.queue.pop() { if self.cell[i * self.l + j].is_nan() { return Some((i, j)); } }
            if self.done { return None; }
            // the candidates' game
            let (k0, k1) = (self.cand[0].len(), self.cand[1].len()); let mut miss = false;
            for x in 0..k0 { for y in 0..k1 { let (i, j) = (self.cand[0][x], self.cand[1][y]); miss |= self.need(i, j); } }
            if miss { continue; }
            let a: Vec<f64> = self.cand[0].iter().flat_map(|&i| self.cand[1].iter().map(move |&j| (i, j))).map(|(i, j)| self.cell[i * self.l + j]).collect();
            let (x, y) = solve(&a, k0, k1, 2000);
            let mut v = 0.0; for i in 0..k0 { for j in 0..k1 { v += x[i] * a[i * k1 + j] * y[j]; } }
            self.mix = [x, y]; self.v = v;
            // the best replies among all the moves: the rows of White's mix, the columns of Black's
            for y in 0..k1 { if self.mix[1][y] > TABLE_EPS { let j = self.cand[1][y]; for i in 0..self.l { miss |= self.need(i, j); } } }
            for x in 0..k0 { if self.mix[0][x] > TABLE_EPS { let i = self.cand[0][x]; for j in 0..self.l { miss |= self.need(i, j); } } }
            if miss { continue; }
            let (mut gb, mut ib, mut gw, mut jw) = (TABLE_TOL, None, TABLE_TOL, None);
            if k0 < TABLE_K { for i in 0..self.l { if self.cand[0].contains(&i) { continue; }
                let u: f64 = (0..k1).filter(|&y| self.mix[1][y] > TABLE_EPS).map(|y| self.mix[1][y] * self.cell[i * self.l + self.cand[1][y]]).sum::<f64>() / (0..k1).filter(|&y| self.mix[1][y] > TABLE_EPS).map(|y| self.mix[1][y]).sum::<f64>();
                if u - v > gb { gb = u - v; ib = Some(i); } } }
            if k1 < TABLE_K { for j in 0..self.l { if self.cand[1].contains(&j) { continue; }
                let u: f64 = (0..k0).filter(|&x| self.mix[0][x] > TABLE_EPS).map(|x| self.mix[0][x] * self.cell[self.cand[0][x] * self.l + j]).sum::<f64>() / (0..k0).filter(|&x| self.mix[0][x] > TABLE_EPS).map(|x| self.mix[0][x]).sum::<f64>();
                if v - u > gw { gw = v - u; jw = Some(j); } } }
            if let Some(i) = ib { self.cand[0].push(i); }
            if let Some(j) = jw { self.cand[1].push(j); }
            if ib.is_none() && jw.is_none() { self.done = true; }
        }
    }
    /// Player c's mix: (legal index, share), once solved (next() returned None).
    pub fn mix(&self, c: usize) -> Vec<(usize, f64)> { self.cand[c].iter().zip(&self.mix[c]).map(|(&i, &s)| (i, s)).collect() }
    /// The table's value for Black.
    pub fn value(&self) -> f64 { self.v }
}

/// Root solve's candidates by reply (root_mix): a move needs this many visits.
pub const CAND_MIN: i32 = 4;

/// A player's k most visited moves among those with at least a quarter of his top move's visits.
pub fn top_moves(n: &[i32], k: usize) -> Vec<usize> {
    let mx = n.iter().copied().max().unwrap_or(0);
    let mut v: Vec<usize> = (0..n.len()).filter(|&i| n[i] > 0 && 4 * n[i] >= mx).collect();
    v.sort_by(|&a, &b| n[b].cmp(&n[a]).then(a.cmp(&b))); v.truncate(k.max(1)); v
}

/// How many visits of a guess a pair's mean, or a move's, is drawn towards (root_mix).
const PAIR_M: f64 = 4.0;
/// The root's mean value for Black.
fn root_mean(n: [&[i32]; 2], m: [&[f64]; 2]) -> f64 {
    let tot: i64 = n[0].iter().map(|&x| x as i64).sum();
    m[0].iter().sum::<f64>() / tot.max(1) as f64
}
/// The mean value for Black of the pair (Black's i, White's j), drawn towards its guess (root_mix); d: root_mean.
fn pair_mean(n: [&[i32]; 2], m: [&[f64]; 2], d: f64, joint: &impl Fn(usize, usize) -> (u32, f64), i: usize, j: usize) -> f64 {
    let mean = |c: usize, i: usize| (m[c][i] + PAIR_M * d) / (n[c][i] as f64 + PAIR_M);
    let g = (mean(0, i) + mean(1, j) - d).clamp(-1.0, 1.0);
    let (nn, s) = joint(i, j);
    (s + PAIR_M * g) / (nn as f64 + PAIR_M)
}

/// The matrix game of the root's joint moves among the candidates `cb` (Black's) and `cw` (White's), solved: the two
/// mixes and the game's value for Black. A pair's mean is drawn towards a guess by M visits of it (root_mix).
pub fn pair_game(cb: &[usize], cw: &[usize], n: [&[i32]; 2], m: [&[f64]; 2], joint: impl Fn(usize, usize) -> (u32, f64)) -> (Vec<f64>, Vec<f64>, f64) {
    let d = root_mean(n, m);
    let mut a = vec![0.0; cb.len() * cw.len()];
    for (x, &i) in cb.iter().enumerate() { for (y, &j) in cw.iter().enumerate() { a[x * cw.len() + y] = pair_mean(n, m, d, &joint, i, j); } }
    let (x, y) = solve(&a, cb.len(), cw.len(), 1000);
    let mut v = 0.0; for i in 0..cb.len() { for j in 0..cw.len() { v += x[i] * a[i * cw.len() + j] * y[j]; } }
    (x, y, v)
}

/// Each move's value for Black against the other player's mix, in pair_game's matrix game (the pairs' means as there;
/// x: Black's mix over `cb`, y: White's over `cw`): for every Black move i (all of n[0]'s), the sum of y_b M(i, cw[b]);
/// for every White move j, the sum of x_a M(cb[a], j). Returns (Black's moves', White's moves'). A move inside the
/// support of an exact solution's mix scores the game's value; one outside it scores no better for its player.
pub fn against_mix(cb: &[usize], cw: &[usize], x: &[f64], y: &[f64], n: [&[i32]; 2], m: [&[f64]; 2], joint: impl Fn(usize, usize) -> (u32, f64)) -> (Vec<f64>, Vec<f64>) {
    let d = root_mean(n, m);
    let rows = (0..n[0].len()).map(|i| cw.iter().zip(y).map(|(&j, &yj)| yj * pair_mean(n, m, d, &joint, i, j)).sum()).collect();
    let cols = (0..n[1].len()).map(|j| cb.iter().zip(x).map(|(&i, &xi)| xi * pair_mean(n, m, d, &joint, i, j)).sum()).collect();
    (rows, cols)
}

#[cfg(test)]
mod tests {
    use super::{solve, RmNode};
    use crate::mt::Mt64;
    fn u(r: &mut Mt64) -> f64 { (r.next_u64() >> 11) as f64 / (1u64 << 53) as f64 }
    /// Runs the node against a fixed matrix of values (Black's), noise added: the mix of each player.
    fn run(a: &[&[f64]], prior: [&[f32]; 2], n: usize, noise: f64, seed: u64) -> (Vec<f64>, Vec<f64>) {
        let mut r = Mt64::new(seed);
        let mut nd = RmNode::new(prior, 99, usize::MAX, [None, None], 0.0);
        for _ in 0..n {
            let (i, j) = nd.choose(0.1, [u(&mut r), u(&mut r)], [None, None]);
            let (li, lj) = (nd.cand[0][i] as usize, nd.cand[1][j] as usize);
            nd.update(i, j, a[li][lj] + noise * (2.0 * u(&mut r) - 1.0));
        }
        let mut x = vec![0.0; a.len()]; for (li, s) in nd.mix(0) { x[li] = s; }
        let mut y = vec![0.0; a[0].len()]; for (li, s) in nd.mix(1) { y[li] = s; }
        (x, y)
    }
    /// Against the other's mix: a White move in the support of his mix scores the game's value, one outside it more for
    /// Black (matching pennies with a third White move that loses to Black's half and half).
    #[test]
    fn a_move_off_the_support_scores_worse_against_the_mix() {
        let a = [[0.2, -0.2, 0.4], [-0.2, 0.2, 0.1]];
        let joint = |i: usize, j: usize| (100000u32, a[i][j] * 100000.0);
        let n0 = [300000i32, 300000]; let n1 = [200000i32, 200000, 200000];
        let m0: Vec<f64> = (0..2).map(|i| (0..3).map(|j| a[i][j] * 100000.0).sum()).collect();
        let m1: Vec<f64> = (0..3).map(|j| (0..2).map(|i| a[i][j] * 100000.0).sum()).collect();
        let (x, y, v) = super::pair_game(&[0, 1], &[0, 1, 2], [&n0, &n1], [&m0, &m1], joint);
        let (rows, cols) = super::against_mix(&[0, 1], &[0, 1, 2], &x, &y, [&n0, &n1], [&m0, &m1], joint);
        assert!(v.abs() < 0.01 && y[2] < 0.01, "{x:?} {y:?} {v}");
        assert!((cols[0] - v).abs() < 0.01 && (cols[1] - v).abs() < 0.01 && (cols[2] - 0.25).abs() < 0.01, "{cols:?}");
        assert!((rows[0] - v).abs() < 0.01 && (rows[1] - v).abs() < 0.01, "{rows:?}");
    }
    /// Matching pennies: the only equilibrium is half and half for both, whatever the priors say.
    #[test]
    fn matching_pennies_mixes_half_and_half() {
        let a: [&[f64]; 2] = [&[1.0, -1.0], &[-1.0, 1.0]];
        let (x, y) = run(&a, [&[0.9, 0.1], &[0.2, 0.8]], 20000, 0.3, 7);
        assert!((x[0] - 0.5).abs() < 0.05 && (y[0] - 0.5).abs() < 0.05, "{x:?} {y:?}");
    }
    /// Rock, paper, scissors with a biased payoff: the equilibrium is (1/4, 1/2, 1/4) for both.
    #[test]
    fn a_biased_rock_paper_scissors() {
        // Black's value: rock beats scissors by 2, paper beats rock by 1, scissors beat paper by 1
        let a: [&[f64]; 3] = [&[0.0, -1.0, 2.0], &[1.0, 0.0, -1.0], &[-2.0, 1.0, 0.0]];
        let (x, y) = run(&a, [&[0.6, 0.2, 0.2], &[0.2, 0.2, 0.6]], 40000, 0.2, 11);
        let want = [0.25, 0.5, 0.25];
        for i in 0..3 { assert!((x[i] - want[i]).abs() < 0.05 && (y[i] - want[i]).abs() < 0.05, "{x:?} {y:?}"); }
    }
    /// The matrix solver: matching pennies, the biased rock, paper, scissors, a saddle point.
    #[test]
    fn the_solver_finds_the_equilibria() {
        let (x, y) = solve(&[1.0, -1.0, -1.0, 1.0], 2, 2, 2000);
        assert!((x[0] - 0.5).abs() < 0.01 && (y[0] - 0.5).abs() < 0.01, "{x:?} {y:?}");
        let (x, y) = solve(&[0.0, -1.0, 2.0, 1.0, 0.0, -1.0, -2.0, 1.0, 0.0], 3, 3, 2000);
        for (i, w) in [0.25, 0.5, 0.25].iter().enumerate() { assert!((x[i] - w).abs() < 0.01 && (y[i] - w).abs() < 0.01, "{x:?} {y:?}"); }
        let (x, y) = solve(&[0.2, 0.3, 0.5, 0.6, -0.1, 0.0], 3, 2, 2000); // Black's row 1 dominates; White's column 0 then
        assert!(x[1] > 0.99 && y[0] > 0.99, "{x:?} {y:?}");
    }
    /// A dominant move is played alone.
    #[test]
    fn a_reply_the_table_lacks_joins() {
        // Matching pennies at the root, Black's values: the pair (0, 0) and (1, 1) at -0.9, the pairs (0, 1) and (1, 0)
        // at -0.1. Black's moves: 0 with 60 visits, 1 with 40; White's: 0 with 90, 1 with 10 (under a quarter: by visits
        // White plays 0 only, and then Black plays 1 only).
        let n0 = [60, 40]; let n1 = [90, 10];
        let jn = [[54u32, 6], [36, 4]]; let jv = [[-0.9, -0.1], [-0.1, -0.9]];
        let joint = |i: usize, j: usize| (jn[i][j], jn[i][j] as f64 * jv[i][j]);
        let w0: Vec<f64> = (0..2).map(|i| (0..2).map(|j| joint(i, j).1).sum()).collect();
        let w1: Vec<f64> = (0..2).map(|j| (0..2).map(|i| joint(i, j).1).sum()).collect();
        let [b, w] = super::root_mix(8, [&n0, &n1], [&w0, &w1], joint, false);
        assert_eq!(w.len(), 1, "{w:?}"); assert!(b.iter().any(|&(i, s)| i == 1 && s > 0.95), "{b:?}");
        let [b, w] = super::root_mix(8, [&n0, &n1], [&w0, &w1], joint, true);
        assert_eq!(w.len(), 2, "{w:?}");
        for (i, s) in b.iter().chain(&w) { assert!(*s > 0.1 && *s < 0.9, "{i} {s}: {b:?} {w:?}"); } // (both mix: the few visits of White's 1 leave its pairs drawn towards their guesses)
        let [_, w] = super::root_mix(1, [&n0, &n1], [&w0, &w1], joint, true);
        assert_eq!(w.len(), 1);
    }

    #[test]
    fn the_table_s_double_oracle_finds_the_whole_table_s_value() {
        // random tables of 20 moves a side: the double oracle's value is the whole table's, on a part of its pairs; and
        // no move of either player beats the mixes by more than the tolerance
        let mut r = Mt64::new(11); let l = 20; let mut asked = 0;
        for t in 0..30 {
            // (some with a saddle: a row of high values crossed by a column of low ones)
            let mut a: Vec<f64> = (0..l * l).map(|_| 2.0 * u(&mut r) - 1.0).collect();
            if t % 3 == 0 { for j in 0..l { a[3 * l + j] = 0.5 + 0.4 * u(&mut r); } for i in 0..l { a[i * l + 7] = -0.5 - 0.4 * u(&mut r); } a[3 * l + 7] = 0.0; }
            let mut d = super::TableDo::new(l, [&[0], &[0]]);
            while let Some((i, j)) = d.next() { d.put(i, j, a[i * l + j]); }
            let (x, y) = solve(&a, l, l, 20000);
            let mut v = 0.0; for i in 0..l { for j in 0..l { v += x[i] * a[i * l + j] * y[j]; } }
            assert!((d.value() - v).abs() < 0.02, "table {t}: {} by the double oracle, {v} whole", d.value());
            let (mb, mw) = (d.mix(0), d.mix(1));
            let tol = if mb.len() < super::TABLE_K && mw.len() < super::TABLE_K { 0.02 } else { 0.08 }; // (a player at his limit of candidates may lack a reply)
            for i in 0..l { let g: f64 = mw.iter().map(|&(j, s)| s * a[i * l + j]).sum(); assert!(g < d.value() + tol, "table {t}: Black's {i} beats the mix: {g} v {}", d.value()); }
            for j in 0..l { let g: f64 = mb.iter().map(|&(i, s)| s * a[i * l + j]).sum(); assert!(g > d.value() - tol, "table {t}: White's {j} beats the mix: {g} v {}", d.value()); }
            asked += d.evals;
        }
        assert!(asked < 30 * 400, "the pairs valued: {asked} of {}", 30 * 400);
    }

    #[test]
    fn a_dominant_move_is_pure() {
        let a: [&[f64]; 3] = [&[0.2, 0.3, 0.4], &[0.5, 0.6, 0.7], &[-0.1, 0.0, 0.1]];
        let (x, y) = run(&a, [&[0.4, 0.2, 0.4], &[0.3, 0.3, 0.4]], 20000, 0.1, 3);
        assert!(x[1] > 0.9 && y[0] > 0.9, "{x:?} {y:?}");
    }
}
