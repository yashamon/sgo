//! Life and checkmate on the fast position, ported from the C++ trainer (sgoz.cpp), itself a port of the app's
//! life.js, stop.js and mate.js: the largest alive set of a color (SgoLife.Alive), the attack of a color moving
//! alone, and the count of a checkmate (rule 6.4, docs/checkmate.md; Lean SgoMateZ, SgoDeco, SgoScore).

use crate::fast::{Fast, SGame, MAXC};
use crate::rules::{opp, B, BAN, EMPTY, FROZEN, R};

/// The kinds of a display after a count (`k`) and the attacker's margin.
pub struct Count { pub k: [i8; MAXC], pub margin: i32 }

/// At most this many inner points are tried in a zone; past it the zone counts as open.
pub const MATE_BUDGET: usize = 12;

pub fn count_kind(k: &[i8], nn: usize, c: i8) -> i32 { k[..nn].iter().filter(|&&x| x == c).count() as i32 }

impl Fast {
    fn chain_of(&self, k: &[i8], i: usize, out: &mut Vec<usize>) {
        out.clear(); let c = k[i]; let mut seen = [false; MAXC]; out.push(i); seen[i] = true;
        let mut u = 0;
        while u < out.len() { let p = out[u]; for &q in self.g.nbrs(p) { let q = q as usize; if k[q] == c && !seen[q] { seen[q] = true; out.push(q); } } u += 1; }
    }
    /// The distinct empty neighbours of the chain, in order.
    fn libs_of(&self, k: &[i8], ch: &[usize], out: &mut Vec<usize>) {
        out.clear(); let mut seen = [false; MAXC];
        for &p in ch { for &q in self.g.nbrs(p) { let q = q as usize; if k[q] == EMPTY && !seen[q] { seen[q] = true; out.push(q); } } }
    }
    /// The largest alive set of color c: F[p] = 1 for its stones and q-stones.
    pub fn alive_set(&self, k: &[i8], c: i8, f: &mut Vec<u8>) { self.alive_set_b(k, c, f, false) }
    /// The alive set of color c, with `benson` by Benson's condition (the attacker's walls under BAN; Lean
    /// SgoAliveGB.aliveGB): only the empty points of a hole must touch the chain (or q-stone) it serves, and every
    /// chain of the other color in a hole has a liberty.
    pub fn alive_set_b(&self, k: &[i8], c: i8, f: &mut Vec<u8>, benson: bool) {
        let nn = self.g.nn; let o = opp(c);
        f.clear(); f.resize(nn, 0);
        let mut h = vec![0i32; nn]; let mut gid = vec![-1i32; nn]; let mut groups: Vec<Vec<usize>> = Vec::new(); let mut ch = Vec::new();
        for i in 0..nn { if k[i] == c || k[i] == R { f[i] = 1; } }
        for i in 0..nn {
            if k[i] == c && gid[i] < 0 { self.chain_of(k, i, &mut ch); for &p in &ch { gid[p] = groups.len() as i32; } groups.push(ch.clone()); }
        }
        let mut in_f = vec![1u8; groups.len()]; let mut changed = true;
        while changed {
            changed = false; h.fill(0); let mut nh = 0i32; let mut cnt = vec![0i32; groups.len()]; let mut qcnt = vec![0i32; nn];
            for i in 0..nn {
                if f[i] != 0 || h[i] != 0 { continue; }
                let mut reg = vec![i]; nh += 1; let lab = nh; let (mut ok, mut room) = (true, false); h[i] = lab;
                let mut u = 0;
                while u < reg.len() {
                    let p = reg[u];
                    if k[p] == EMPTY { room = true; } else if k[p] != o { ok = false; }
                    for &q in self.g.nbrs(p) { let q = q as usize; if f[q] == 0 && h[q] == 0 { h[q] = lab; reg.push(q); } }
                    u += 1;
                }
                if ok && benson { // the other color's chains in the hole keep a liberty
                    let (mut ch, mut lb) = (Vec::new(), Vec::new());
                    for &p in &reg { if k[p] == o { self.chain_of(k, p, &mut ch); self.libs_of(k, &ch, &mut lb); if lb.is_empty() { ok = false; break; } } }
                }
                if !ok || !room { for &p in &reg { h[p] = -1; } nh -= 1; continue; }
                let (mut gs, mut qs): (Vec<i32>, Vec<usize>) = (Vec::new(), Vec::new()); let mut first = true;
                let mut u = 0;
                while u < reg.len() && (first || !gs.is_empty() || !qs.is_empty()) {
                    let (mut g1, mut q1): (Vec<i32>, Vec<usize>) = (Vec::new(), Vec::new()); let p = reg[u];
                    if benson && k[p] != EMPTY { u += 1; continue; } // (Benson: the empty points only)
                    for &r in self.g.nbrs(p) {
                        let r = r as usize;
                        if f[r] == 0 { continue; }
                        if k[r] == c { if !g1.contains(&gid[r]) { g1.push(gid[r]); } } else { q1.push(r); }
                    }
                    if first { gs = g1; qs = q1; first = false; }
                    else {
                        let g2: Vec<i32> = gs.iter().copied().filter(|x| g1.contains(x)).collect();
                        let q2: Vec<usize> = qs.iter().copied().filter(|x| q1.contains(x)).collect();
                        gs = g2; qs = q2;
                    }
                    u += 1;
                }
                for &x in &gs { cnt[x as usize] += 1; }
                for &x in &qs { qcnt[x] += 1; }
            }
            for i in 0..nn { if h[i] < 0 { h[i] = 0; } }
            for j in 0..groups.len() { if in_f[j] != 0 && cnt[j] < 2 { in_f[j] = 0; changed = true; for &p in &groups[j] { f[p] = 0; } } }
            for i in 0..nn {
                if f[i] == 0 || k[i] != R { continue; }
                let (mut closed, mut held) = (true, false);
                for &t in self.g.nbrs(i) { let t = t as usize; if (k[t] == R || k[t] == c) && f[t] == 0 { closed = false; } if k[t] == c && f[t] != 0 { held = true; } }
                if !closed || !(held || qcnt[i] >= 2) { f[i] = 0; changed = true; }
            }
        }
    }
    /// Color c moves alone at p (the game's own endings do not apply).
    fn play_alone(&mut self, cap: i32, g: &mut SGame, c: i8, p: i32) {
        if c == B { self.sgo_turn(cap, g, p, -1); } else { self.sgo_turn(cap, g, -1, p); }
        g.ended = false;
    }
    /// One attack of color c on the chain of x0: the game after the first capture of a stone of the other color.
    fn attempt_on(&mut self, cap: i32, g0: &SGame, c: i8, x0: usize) -> Option<SGame> {
        let nn = self.g.nn; let o = opp(c); let mut guard = 4 * nn as i32; let mut g = g0.clone();
        let (mut x, mut gg, mut lb, mut cq) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        while guard > 0 {
            guard -= 1;
            let k = g.p.k;
            let no = count_kind(&k, nn, o); let nc = count_kind(&k, nn, c);
            self.chain_of(&k, x0, &mut x); self.libs_of(&k, &x, &mut lb);
            if lb.is_empty() { return None; } // it stands without a liberty: a standoff
            for &p in &lb { let mut h = g.clone(); self.play_alone(cap, &mut h, c, p as i32); if count_kind(&h.p.k, nn, o) < no { return Some(h); } }
            let mut done = false;
            for &l in &lb {
                if done { break; }
                let mut h = g.clone(); self.play_alone(cap, &mut h, c, l as i32);
                if h.p.k[l] == c && count_kind(&h.p.k, nn, c) == nc + 1 && count_kind(&h.p.k, nn, o) == no { g = h; done = true; }
            }
            if done { continue; }
            let mut in_x = [false; MAXC]; for &p in &x { in_x[p] = true; }
            let mut j = 0;
            while j < lb.len() && !done {
                let y = lb[j]; j += 1;
                gg.clear(); gg.push(y); let mut in_g = [false; MAXC]; in_g[y] = true;
                for &q in self.g.nbrs(y) {
                    let q = q as usize;
                    if k[q] == c && !in_g[q] { self.chain_of(&k, q, &mut cq); for &r in &cq { if !in_g[r] { in_g[r] = true; gg.push(r); } } }
                }
                let mut far = Vec::new();
                for &r in &gg { if r == y { continue; } let adj = self.g.nbrs(r).iter().any(|&a| in_x[a as usize]); if !adj { far.push(r); } }
                if far.is_empty() { continue; }
                let mut h = g.clone(); self.play_alone(cap, &mut h, c, y as i32);
                let emptied = gg.iter().all(|&r| h.p.k[r] == EMPTY);
                if !emptied || count_kind(&h.p.k, nn, o) != no { continue; }
                let xs = far[0]; let mut dist = vec![-1i32; nn]; let mut order = vec![xs]; dist[xs] = 0;
                let mut u = 0;
                while u < order.len() { let p = order[u]; for &q in self.g.nbrs(p) { let q = q as usize; if in_g[q] && dist[q] < 0 { dist[q] = dist[p] + 1; order.push(q); } } u += 1; }
                if order.len() != gg.len() { continue; }
                let (mut fine, mut capd) = (true, false);
                let mut u = order.len() as i32 - 1;
                while u >= 1 && fine {
                    let p = order[u as usize]; self.play_alone(cap, &mut h, c, p as i32);
                    if count_kind(&h.p.k, nn, o) < no { capd = true; break; }
                    if h.p.k[p] != c { fine = false; }
                    u -= 1;
                }
                if capd { return Some(h); }
                if !fine { continue; }
                g = h; done = true;
            }
            if !done { return None; }
        }
        None
    }
    /// Color c moves alone and captures what it can of the other color (only the chains with a point in `mask`,
    /// when given); g is played on.
    pub fn attack_alone(&mut self, cap: i32, g: &mut SGame, c: i8, mask: Option<&[u8]>) {
        let nn = self.g.nn; let o = opp(c); let mut guard = nn as i32 + 4;
        let (mut f, mut ch, mut lb) = (Vec::new(), Vec::new(), Vec::new());
        while guard > 0 {
            guard -= 1;
            let k = g.p.k;
            self.alive_set(&k, o, &mut f);
            let mut seen = [false; MAXC]; let mut targets: Vec<(usize, usize)> = Vec::new();
            for i in 0..nn {
                if k[i] != o || seen[i] { continue; }
                self.chain_of(&k, i, &mut ch); for &p in &ch { seen[p] = true; }
                if f[i] == 0 && mask.is_none_or(|m| m[i] != 0) { self.libs_of(&k, &ch, &mut lb); targets.push((lb.len(), i)); }
            }
            targets.sort_by_key(|t| t.0);
            let mut hit = None;
            for t in &targets { if let Some(h) = self.attempt_on(cap, g, c, t.1) { hit = Some(h); break; } }
            match hit { Some(h) => *g = h, None => break }
        }
    }
    /// The zone `rg` (in_r its points) is open for the defender d: some fill (inner points z empty, the rest of the zone
    /// d's) has a stone of d there in his largest alive set. 0 closed; 1 two eye points far apart; 2 a set of inner
    /// points; 3 past the budget.
    fn region_open(&self, k: &[i8], rg: &[usize], in_r: &[bool], d: i8) -> i32 {
        let nn = self.g.nn;
        let mut cand = Vec::new(); let ban = (self.place & BAN) != 0;
        for &x in rg { if self.g.nbrs(x).iter().all(|&a| in_r[a as usize]) && !(ban && k[x] == d) { cand.push(x); } } // (BAN: never a stone of d: Lean SgoMateB.OpenB)
        if cand.len() < 2 { return 0; }
        let mut kk = vec![0i8; nn]; let mut z = vec![false; nn]; let mut f = Vec::new();
        let lives = |z: &[bool], kk: &mut Vec<i8>, f: &mut Vec<u8>| -> bool {
            kk[..nn].copy_from_slice(&k[..nn]);
            for &x in rg { kk[x] = if z[x] { EMPTY } else { d }; }
            self.alive_set(kk, d, f);
            rg.iter().any(|&x| !z[x] && f[x] != 0)
        };
        let mut tries = 0; let mut dist = vec![0i32; nn]; let mut order: Vec<usize> = Vec::new(); let mut far: Vec<usize> = Vec::new();
        let mut u = 0;
        while u < cand.len() && tries < 64 {
            let a = cand[u]; u += 1;
            dist.fill(-1); order.clear(); order.push(a); dist[a] = 0;
            let mut j = 0;
            while j < order.len() { let p = order[j]; for &r in self.g.nbrs(p) { let r = r as usize; if in_r[r] && dist[r] < 0 { dist[r] = dist[p] + 1; order.push(r); } } j += 1; }
            far.clear(); for &b in &cand { if dist[b] > 1 { far.push(b); } }
            far.sort_by(|x1, x2| dist[*x2].cmp(&dist[*x1]));
            let mut j = 0;
            while j < far.len() && j < 4 && tries < 64 {
                tries += 1; z[a] = true; z[far[j]] = true; let ok = lives(&z, &mut kk, &mut f); z[a] = false; z[far[j]] = false;
                if ok { return 1; }
                j += 1;
            }
        }
        if cand.len() > MATE_BUDGET { return 3; }
        for mask in 0u32..(1u32 << cand.len()) {
            if mask.count_ones() < 2 { continue; }
            for (j, &x) in cand.iter().enumerate() { z[x] = (mask >> j) & 1 != 0; }
            let ok = lives(&z, &mut kk, &mut f); for &x in &cand { z[x] = false; }
            if ok { return 2; }
        }
        0
    }
    /// The zone `rg` is frozen: it holds no empty point (so no move reaches it: its neighbours outside it are stones of
    /// the attacker's alive set, which keep a liberty), no chain in it is captured at any reading of the turn, and no
    /// q-group in it decoheres. While the attacker passes, nothing in it changes: the rules read only the zone and its
    /// neighbours, and these stay as they are.
    fn zone_frozen(&mut self, g: &SGame, rg: &[usize]) -> bool {
        let p = &g.p;
        if rg.iter().any(|&x| p.k[x] == EMPTY) { return false; }
        for &x in rg {
            let r = p.cid[x] as usize; if r != x { continue; } // each chain once
            if p.k[x] == R { if self.q_would_decohere(p, r) { return false; } }
            else if !self.chain_stands(p, r) { return false; }
        }
        true
    }
    /// The clusters of the zone `rg` (neither clean nor frozen), pushed to `keep` (Lean SgoCluster.Cluster): sets of
    /// stones without liberty (each of their chains and q-groups has none), connected, such that every point next to the
    /// set is a stone of the attacker c in his alive set (`sx`) or a stone of one chain L of the defender, which has a
    /// liberty (L touches q-stones of the set and stones of c there); every q-stone of the set touches L; every q-group of
    /// it touches a stone of `sx`; every chain of c in it touches a q-stone of it; no chain of it is captured at any
    /// reading of the turn. (Should the defender capture L himself and surround a chain of c there again: by then the
    /// q-stones have turned c's and joined it to `sx`.)
    /// While the defender plays alone, c's stones there stay and its q-stones turn only to c (Lean
    /// SgoCluster.cluster_run): the count takes the set as it stands.
    fn zone_clusters(&mut self, g: &SGame, rg: &[usize], c: i8, sx: &[bool], keep: &mut Vec<usize>) {
        let p = &g.p; let nn = self.g.nn; let d = opp(c);
        let mut trapped = vec![false; nn];
        for &x in rg { if p.k[x] != EMPTY && p.plib[p.cid[x] as usize] == 0 { trapped[x] = true; } }
        let mut seen = vec![false; nn];
        for &x0 in rg {
            if !trapped[x0] || seen[x0] { continue; }
            let mut kk = vec![x0]; seen[x0] = true; let mut u = 0;
            while u < kk.len() { let q = kk[u]; for &r in self.g.nbrs(q) { let r = r as usize; if trapped[r] && !seen[r] { seen[r] = true; kk.push(r); } } u += 1; }
            let mut ink = vec![false; nn]; for &q in &kk { ink[q] = true; }
            // the points next to the set: c's alive stones, or one chain of d (next to q-stones and stones of c)
            let mut l: i32 = -1; let mut ok = true;
            'out: for &q in &kk {
                for &v in self.g.nbrs(q) {
                    let v = v as usize; if ink[v] || sx[v] { continue; }
                    if p.k[v] == d && (p.k[q] == R || p.k[q] == c) && (l < 0 || l == p.cid[v] as i32) { l = p.cid[v] as i32; continue; }
                    ok = false; break 'out;
                }
            }
            if !ok || l < 0 || p.plib[l as usize] == 0 { continue; }
            // every q-stone touches L; every q-group touches sx; every chain of c touches a q-stone of the set
            let (mut qgood, mut cgood) = (vec![false; nn], vec![false; nn]);
            for &q in &kk {
                let r = p.cid[q] as usize;
                if p.k[q] == R {
                    if !self.g.nbrs(q).iter().any(|&v| p.k[v as usize] == d && p.cid[v as usize] as i32 == l) { ok = false; break; }
                    if self.g.nbrs(q).iter().any(|&v| sx[v as usize]) { qgood[r] = true; }
                } else if p.k[q] == c && self.g.nbrs(q).iter().any(|&v| ink[v as usize] && p.k[v as usize] == R) { cgood[r] = true; }
            }
            if !ok { continue; }
            for &q in &kk {
                let r = p.cid[q] as usize;
                if (p.k[q] == R && !qgood[r]) || (p.k[q] == c && !cgood[r]) { ok = false; break; }
            }
            if !ok { continue; }
            // no chain of the set is captured at any reading
            for &q in &kk { if p.k[q] != R && p.cid[q] as usize == q && !self.chain_stands(p, q) { ok = false; break; } }
            if ok { keep.extend_from_slice(&kk); }
        }
    }
    /// The count of a checkmate by c (rule 6.4, docs/checkmate.md): the board after it and c's margin. exact = false: when the margin
    /// without the defender's kept chains (an upper bound for c) is no win, that bound is returned (no attack run).
    /// `hows` counts the zones: closed, pair, search, budget, unclean (a frozen zone is not counted; an unclean zone may hold
    /// clusters, counted as they stand).
    pub fn mate_count(&mut self, cap: i32, g: &SGame, c: i8, exact: bool, mut hows: Option<&mut [i32; 5]>) -> Count {
        let nn = self.g.nn; let d = opp(c); let k = g.p.k;
        let mut out = Count { k: g.p.k, margin: 0 };
        let mut f = Vec::new(); self.alive_set_b(&k, c, &mut f, (self.place & BAN) != 0);
        let sx: Vec<bool> = (0..nn).map(|i| f[i] != 0 && k[i] == c).collect();
        // no alive stone of the attacker: no checkmate (Lean's count asks for one, SgoCountB.mateWB). The whole board is
        // then one zone, and it is never closed: it goes to the defender
        let alive = sx.iter().any(|&b| b);
        let mut lab = vec![-1i32; nn]; let mut regs: Vec<Vec<usize>> = Vec::new();
        for i in 0..nn {
            if sx[i] || lab[i] >= 0 { continue; }
            let id = regs.len() as i32; let mut rg = vec![i]; lab[i] = id;
            let mut u = 0;
            while u < rg.len() { let p = rg[u]; for &q in self.g.nbrs(p) { let q = q as usize; if !sx[q] && lab[q] < 0 { lab[q] = id; rg.push(q); } } u += 1; }
            regs.push(rg);
        }
        // frozen zones (the flag FROZEN), when the attacker has an alive stone (Lean SgoFrozen assumes one; without it the
        // one zone is the whole board)
        let frozen = (self.place & FROZEN) != 0 && alive;
        let mut in_r = vec![false; nn]; let mut mask = vec![0u8; nn]; let mut any_closed = false;
        let (mut ch, mut lb) = (Vec::new(), Vec::new());
        for rg in &regs {
            for &p in rg { in_r[p] = true; }
            let mut clean = true;
            for &p in rg {
                if k[p] == R { clean = false; break; }
                if k[p] != EMPTY { self.chain_of(&k, p, &mut ch); self.libs_of(&k, &ch, &mut lb); if lb.is_empty() { clean = false; break; } }
            }
            let how = if clean { let h = self.region_open(&k, rg, &in_r, d); if h == 0 && !alive { 3 } else { h } } else if frozen && self.zone_frozen(g, rg) { 5 } else { 4 }; // (without an alive stone: open, counted with the zones past the budget)
            if let Some(hs) = hows.as_mut() { if how < 5 { hs[how as usize] += 1; } }
            if how == 5 { } // frozen: counted as it stands
            else if how != 0 {
                for &p in rg { out.k[p] = d; }
                if how == 4 && frozen { // the clusters of an unclean zone count as they stand
                    let mut keep = Vec::new(); self.zone_clusters(g, rg, c, &sx, &mut keep);
                    for &p in &keep { out.k[p] = k[p]; }
                }
            }
            else if rg.iter().any(|&p| k[p] == d) { any_closed = true; for &p in rg { mask[p] = 1; } }
            for &p in rg { in_r[p] = false; }
        }
        if any_closed {
            let mut off = vec![false; nn]; let mut keep = vec![false; nn]; let mut seen = vec![false; nn];
            for u in 0..nn { if mask[u] != 0 && k[u] == d { off[u] = true; } }
            let settle = |o: &mut [i8; MAXC], off: &[bool], keep: &[bool], g: &crate::fast::Geo| {
                for u in 0..nn { if off[u] && !keep[u] { o[u] = EMPTY; } }
                for u in 0..nn {
                    if mask[u] != 0 && k[u] == R {
                        for &q in g.nbrs(u) { let q = q as usize; if off[q] && !keep[q] { o[u] = c; break; } }
                    }
                }
            };
            if !exact {
                let mut ub = out.k; settle(&mut ub, &off, &keep, &self.g);
                let mut m = self.margin(&ub); if c != B { m = -m; }
                if m <= 0 { out.k = ub; out.margin = m; return out; }
            }
            let mut h = g.clone(); h.ended = false; self.attack_alone(cap, &mut h, c, Some(&mask));
            for u in 0..nn {
                if mask[u] == 0 || k[u] != d || seen[u] { continue; }
                self.chain_of(&k, u, &mut ch); let (mut seki, mut standoff) = (false, false);
                for &p in &ch { seen[p] = true; if h.p.k[p] == d { standoff = true; } }
                for &p in &ch {
                    for &l in self.g.nbrs(p) {
                        let l = l as usize; if k[l] != EMPTY { continue; }
                        for &q in self.g.nbrs(l) { let q = q as usize; if k[q] == c && f[q] == 0 { seki = true; } }
                    }
                }
                if seki || standoff { for &p in &ch { keep[p] = true; } }
            }
            let mut o = out.k; settle(&mut o, &off, &keep, &self.g); out.k = o;
        }
        let m = self.margin(&out.k); out.margin = if c == B { m } else { -m };
        out
    }
    /// Is the position a checkmate: the player whose count wins (Black first), his margin, and the board after it.
    pub fn mate_check(&mut self, cap: i32, g: &SGame) -> Option<(i8, Count)> {
        for c in [B, crate::rules::W] { let r = self.mate_count(cap, g, c, false, None); if r.margin > 0 { return Some((c, r)); } }
        None
    }
}

#[cfg(test)]
mod frozen_tests {
    use crate::fast::{Fast, Pos, SGame};
    use crate::mt::Mt64;
    use crate::rules::{cap_of, opp, B, CLAUSE, DECO, EMPTY, FROZEN, NOC2, ORPHAN, PASS2, W};
    const SITE: i32 = 4 | ORPHAN | CLAUSE | DECO | PASS2 | NOC2;

    fn game(f: &Fast, kinds: &str, stamps: &str, next: i32) -> SGame {
        let k: Vec<i8> = kinds.chars().map(|c| match c { 'X' => 1, 'O' => 2, 'q' => 3, _ => 0 }).collect();
        let s: Vec<i16> = stamps.split(' ').map(|x| x.parse().unwrap()).collect();
        SGame { p: Pos::from_display(&f.g, &k, &s), next, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 }
    }

    /// White's group in the lower left and Black's stone in its corner have no liberty. Both were trapped on turn 58,
    /// when both played there: each blocks the other's plain capture, each holds a stone of that turn (the suicidal
    /// capture), and each is next to the other, trapped (Condition 4); so neither is captured at any reading of the turn. Black cannot play there.
    /// Without the frozen zones the count finds nothing; with them, Black's checkmate by 1.
    #[test]
    fn a_filled_area_counts_as_it_stands() {
        let mut f = Fast::new(9, SITE, false);
        let g = game(&f, ".......X.XX..X....XXX.X...OXXXXXXX..OOXXX....OOOX.X.X.OOOXXXXXXOOOXXXXX.XOXXXX.XX",
            "0 0 0 0 0 0 0 59 0 8 60 0 0 11 0 0 0 0 42 16 50 0 48 0 0 0 59 33 29 38 14 36 20 27 0 0 12 32 19 46 15 0 0 0 0 58 39 14 40 0 10 0 30 0 31 1 49 3 28 23 6 12 31 36 48 29 2 7 47 4 57 0 58 35 39 54 41 37 0 55 51", 61);
        assert!(f.mate_check(cap_of(9), &g).is_none());
        f.place = SITE | FROZEN;
        let (by, r) = f.mate_check(cap_of(9), &g).expect("a checkmate with frozen zones");
        assert_eq!((by, r.margin), (B, 1));
    }

    /// An attacker with no alive stone checkmates nobody (Lean's count asks for an alive stone, SgoCountB.mateWB): the
    /// whole board is one zone, and it is never read as closed. Here Black holds B1 alone, among White's stones, with
    /// the one empty point A1: under the ban the zone's inner points are those two, few enough to search.
    #[test]
    fn no_alive_stone_no_checkmate() {
        use crate::rules::{BAN, STAGE1, TRAPG, FRESH};
        for place in [SITE, SITE | FROZEN, (SITE & !CLAUSE) | FROZEN | BAN | STAGE1 | TRAPG | FRESH] {
            let mut f = Fast::new(5, place, false);
            let g = game(&f, ".XOOOOOOOOOOOOOOOOOOOOOOO", &vec!["1"; 25].join(" ").replacen("1", "0", 1), 9);
            let r = f.mate_count(cap_of(5), &g, B, true, None);
            assert!(r.margin <= 0 && (0..25).all(|p| r.k[p] == crate::rules::W), "the board goes to the defender: {}", r.margin);
            assert!(f.mate_check(cap_of(5), &g).map_or(true, |(by, _)| by != B));
        }
    }

    /// Random games, the defender filling his own points too. At every position, every zone the count reads as frozen
    /// stays as it is, point by point, stamps included, through random runs of the defender alone.
    #[test]
    fn frozen_zones_hold_while_the_defender_plays_alone() {
        let n = 7; let nn = n * n;
        let mut f = Fast::new(n, SITE | FROZEN, false);
        let mut rng = Mt64::new(20261203);
        let (mut seen, mut runs) = (0, 0);
        for _ in 0..400 {
            let mut p = Pos::from_display(&f.g, &vec![0i8; nn], &vec![0i16; nn]);
            for t in 1..90 {
                let pick = |p: &Pos, rng: &mut Mt64| -> i32 {
                    let e: Vec<usize> = (0..nn).filter(|&i| p.k[i] == EMPTY).collect();
                    if e.is_empty() || rng.below(10) == 0 { -1 } else { e[rng.below(e.len())] as i32 }
                };
                let (m0, m1) = (pick(&p, &mut rng), pick(&p, &mut rng));
                f.resolve_turn(&mut p, t, m0, m1);
                if t < 30 { continue; }
                let k = p.k;
                for c in [B, W] {
                    let mut fs = Vec::new(); f.alive_set(&k, c, &mut fs);
                    let sx: Vec<bool> = (0..nn).map(|i| fs[i] != 0 && k[i] == c).collect();
                    if !sx.iter().any(|&b| b) { continue; }
                    let mut lab = vec![-1i32; nn];
                    for i in 0..nn {
                        if sx[i] || lab[i] >= 0 { continue; }
                        let mut rg = vec![i]; lab[i] = 1; let mut u = 0;
                        while u < rg.len() { let q = rg[u]; for &r in f.g.nbrs(q) { let r = r as usize; if !sx[r] && lab[r] < 0 { lab[r] = 1; rg.push(r); } } u += 1; }
                        let g = SGame { p: p.clone(), next: t + 1, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
                        if !f.zone_frozen(&g, &rg) { continue; }
                        seen += 1;
                        let d = opp(c);
                        for _ in 0..4 {
                            let mut q = p.clone(); runs += 1;
                            for t2 in (t + 1)..(t + 80) {
                                let e: Vec<usize> = (0..nn).filter(|&i| q.k[i] == EMPTY).collect();
                                let m = if e.is_empty() || rng.below(8) == 0 { -1 } else { e[rng.below(e.len())] as i32 };
                                if d == B { f.resolve_turn(&mut q, t2, m, -1) } else { f.resolve_turn(&mut q, t2, -1, m) }
                                for &x in &rg { assert!(q.k[x] == p.k[x] && q.s[x] == p.s[x], "a frozen zone changed"); }
                            }
                        }
                    }
                }
            }
        }
        assert!(seen > 20 && runs > 80, "too few frozen zones met: {seen}");
    }

    /// The game of docs/checkmate.md after Black's H1 (turn 41): Black's A1 B1 C1 B2 are trapped by White's A2 C2 D1,
    /// which are trapped too, and the q-stones A3 B3 sit between them and White's group above. White cannot take the
    /// corner while Black passes: the cluster counts as it stands, Black's four stones for Black.
    #[test]
    fn a_cluster_counts_as_it_stands() {
        let mut f = Fast::new(9, SITE, false);
        let g = game(&f, "XXXOXXXX.OXOXX.XOOqqXXXXX.XOOOOOOXXXO.O.O.OOX...O.O.OO...OO.OO.O....O.O..O..O.O..",
            "37 23 21 37 39 36 29 41 0 20 18 39 20 33 0 28 28 40 38 14 3 12 5 11 1 0 24 16 12 7 11 24 10 15 8 32 26 0 17 0 2 0 22 25 25 0 0 0 13 0 4 0 1 36 0 0 0 9 5 0 21 3 0 34 0 0 0 0 8 0 29 0 0 35 0 0 31 0 30 0 0", 42);
        let corner = [0usize, 1, 2, 10];
        let a = f.mate_count(cap_of(9), &g, B, true, None);
        for &x in &corner { assert_eq!(a.k[x], W); }
        f.place = SITE | FROZEN;
        let b = f.mate_count(cap_of(9), &g, B, true, None);
        for &x in &corner { assert_eq!(b.k[x], B); }
        for x in [9usize, 11, 3] { assert_eq!(b.k[x], W); }
        for x in [18usize, 19] { assert_eq!(b.k[x], crate::rules::R); }
        assert_eq!(b.margin, a.margin + 10, "4 points to Black, 2 to neither instead of 9 to White, by {} then {}", a.margin, b.margin);
    }

    /// Random games, the defender filling his own points too. At every position, in every zone, the stones of every
    /// cluster the count finds: through random runs of the defender alone, and through his attack (he captures L
    /// himself, then surrounds the attacker's chains of the cluster again), the attacker's stones stay his and the
    /// q-stones stay or turn to the attacker (the defender's stones there count for him anyway).
    #[test]
    fn clusters_hold_while_the_defender_plays_alone() {
        let n = 7; let nn = n * n;
        let mut f = Fast::new(n, SITE | FROZEN, false);
        let mut rng = Mt64::new(20261204);
        let (mut seen, mut runs, mut touching) = (0, 0, 0);
        let games: usize = std::env::var("CLUSTER_GAMES").ok().and_then(|v| v.parse().ok()).unwrap_or(1500); // (more for a longer search)
        for _ in 0..games {
            let mut p = Pos::from_display(&f.g, &vec![0i8; nn], &vec![0i16; nn]);
            for t in 1..90 {
                let pick = |p: &Pos, rng: &mut Mt64| -> i32 {
                    let e: Vec<usize> = (0..nn).filter(|&i| p.k[i] == EMPTY).collect();
                    if e.is_empty() || rng.below(10) == 0 { -1 } else { e[rng.below(e.len())] as i32 }
                };
                let (m0, m1) = (pick(&p, &mut rng), pick(&p, &mut rng));
                f.resolve_turn(&mut p, t, m0, m1);
                if t < 20 { continue; }
                let k = p.k;
                for c in [B, W] {
                    let mut fs = Vec::new(); f.alive_set(&k, c, &mut fs);
                    let sx: Vec<bool> = (0..nn).map(|i| fs[i] != 0 && k[i] == c).collect();
                    if !sx.iter().any(|&b| b) { continue; }
                    let mut lab = vec![-1i32; nn];
                    for i in 0..nn {
                        if sx[i] || lab[i] >= 0 { continue; }
                        let mut rg = vec![i]; lab[i] = 1; let mut u = 0;
                        while u < rg.len() { let q = rg[u]; for &r in f.g.nbrs(q) { let r = r as usize; if !sx[r] && lab[r] < 0 { lab[r] = 1; rg.push(r); } } u += 1; }
                        let g = SGame { p: p.clone(), next: t + 1, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
                        let mut keep = Vec::new(); f.zone_clusters(&g, &rg, c, &sx, &mut keep);
                        if keep.is_empty() { continue; }
                        seen += 1;
                        let d = opp(c);
                        let held = |q: &Pos| keep.iter().all(|&x| p.k[x] == d || q.k[x] == p.k[x] || q.k[x] == c);
                        for _ in 0..4 {
                            let mut q = p.clone(); runs += 1;
                            for t2 in (t + 1)..(t + 80) {
                                let e: Vec<usize> = (0..nn).filter(|&i| q.k[i] == EMPTY).collect();
                                let m = if e.is_empty() || rng.below(8) == 0 { -1 } else { e[rng.below(e.len())] as i32 };
                                if d == B { f.resolve_turn(&mut q, t2, m, -1) } else { f.resolve_turn(&mut q, t2, -1, m) }
                                assert!(held(&q), "a cluster stone turned (attacker {c})");
                            }
                        }
                        // the defender's attack: he fills the liberties of L until it is captured, then surrounds the
                        // attacker's chains of the cluster again, then fills L's old points, then plays at random
                        let lpts: Vec<usize> = (0..nn).filter(|&v| p.k[v] == d && !keep.contains(&v) && f.g.nbrs(v).iter().any(|&x| keep.contains(&(x as usize)))).collect();
                        if lpts.is_empty() { continue; }
                        if keep.iter().any(|&x| p.k[x] == c && f.g.nbrs(x).iter().any(|&v| lpts.contains(&(v as usize)))) { touching += 1; }
                        let lchain: Vec<usize> = (0..nn).filter(|&v| p.k[v] == d && p.cid[v] == p.cid[lpts[0]]).collect();
                        let nb: Vec<Vec<usize>> = (0..nn).map(|i| f.g.nbrs(i).iter().map(|&x| x as usize).collect()).collect();
                        let libs = |q: &Pos, x: usize| -> Vec<usize> { let mut out = Vec::new(); let mut s = q.cid[x] as usize; let r = s;
                            loop { for &v in &nb[s] { if q.k[v] == EMPTY && !out.contains(&v) { out.push(v); } } s = q.nxt[s] as usize; if s == r { break; } } out };
                        for _ in 0..3 {
                            let mut q = p.clone(); let mut t2 = t + 1; runs += 1;
                            let mut mv = |q: &mut Pos, m: i32, t2: &mut i32| { if d == B { f.resolve_turn(q, *t2, m, -1) } else { f.resolve_turn(q, *t2, -1, m) } *t2 += 1; };
                            for _ in 0..60 { if q.k[lpts[0]] != d { break; } let ls = libs(&q, lpts[0]); if ls.is_empty() { break; } let m = ls[rng.below(ls.len())]; mv(&mut q, m as i32, &mut t2); assert!(held(&q), "the sacrifice of L turned a cluster stone (attacker {c})"); }
                            for _ in 0..3 { for &x in &keep { if p.k[x] == c && q.k[x] == c { for m in libs(&q, x) { if q.k[m] == EMPTY { mv(&mut q, m as i32, &mut t2); assert!(held(&q), "surrounding again turned a cluster stone (attacker {c})"); } } } } }
                            for &m in &lchain { if q.k[m] == EMPTY { mv(&mut q, m as i32, &mut t2); assert!(held(&q), "refilling L turned a cluster stone (attacker {c})"); } }
                            for _ in 0..30 { let e: Vec<usize> = (0..nn).filter(|&i| q.k[i] == EMPTY).collect(); let m = if e.is_empty() { -1 } else { e[rng.below(e.len())] as i32 }; mv(&mut q, m, &mut t2); assert!(held(&q), "a cluster stone turned after the attack (attacker {c})"); }
                        }
                    }
                }
            }
        }
        assert!(seen > 10 && runs > 40, "too few clusters met: {seen}");
        eprintln!("clusters met: {seen} ({touching} where L touches the attacker's stones), runs: {runs}");
    }
}
