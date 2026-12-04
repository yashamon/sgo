//! The trainer's draws against the C++ trainer (sgo.cpp / sgoz.cpp, built without contracting multiply-adds): the
//! numbers below were printed by the C++ for the same seeds (2026-12-01). mt19937_64, gamma<float>, random playouts,
//! the Monte Carlo agents (SGo and Go, superko), life and the checkmate count along random games. The C++ playout
//! policy lets a chain fill the eye that is its last liberty; the engine no longer does (fast.rs legal_policy), so
//! these tests turn the C++ rule on (`cpp_eye`).
use sgo_engine::fast::{mix64, Fast, GoGame, GoOpts, SGame};
use sgo_engine::mt::{Gamma, Mt64};
use sgo_engine::rules::{B, W};
use std::collections::HashSet;

#[test]
fn random_numbers() {
    let mut r = Mt64::new(42); let mut x = 0u64;
    for i in 0..1000u64 { x ^= r.next_u64().wrapping_mul(i + 1); }
    assert_eq!(x, 10506383138898969241);
    let mut r = Mt64::new(7);
    for &(l, want) in &[(82i32, 2320857757u32), (30, 3081623036), (5, 3059715943), (362, 3971816149)] {
        let mut gd = Gamma::new(10.83f32 / l as f32); let mut h = 0u32;
        for _ in 0..2000 { h = h.wrapping_mul(31).wrapping_add(gd.sample(&mut r).to_bits()); }
        assert_eq!(h, want, "gamma, {} legal moves", l);
    }
}

fn play(n: usize) -> (u64, i64, u64, i32, f64, u64, f64) {
    let cap = if n == 9 { 200 } else { 2 * (n * n) as i32 };
    let mut f = Fast::new(n, 4 | 16 | 32 | 64, true); f.cpp_eye = true;
    let mut rng = Mt64::new(12345); let (mut hh, mut tot) = (0u64, 0i64);
    for _ in 0..300 {
        let mut g = SGame::new(n * n);
        while !g.ended { let m0 = f.random_move(&g.p, B, g.ko_b, &mut rng); let m1 = f.random_move(&g.p, W, g.ko_w, &mut rng); f.sgo_turn(cap, &mut g, m0, m1); hh = mix64(hh ^ g.p.hash); }
        tot += f.margin(&g.p.k) as i64;
    }
    let mut g = SGame::new(n * n); let mut r2 = Mt64::new(99); let mut h2 = 0u64;
    while !g.ended && g.next < 40 { let a = f.sgo_agent(cap, &g, B, 3, &mut r2); let b = f.sgo_agent(cap, &g, W, 2, &mut r2); h2 = mix64(h2 ^ ((a + 7) as u64).wrapping_mul(1000).wrapping_add((b + 7) as u64)); f.sgo_turn(cap, &mut g, a, b); }
    let am = f.margin(&g.p.k);
    let o = GoOpts { ko: true, komi: 7.5, cap: if n == 9 { 300 } else { 4 * (n * n) as i32 } };
    let mut r3 = Mt64::new(5); let mut mt = 0f64;
    for _ in 0..200 { let g = GoGame::new(n * n); mt += f.go_playout(o, &g, &mut r3); }
    let mut g = GoGame::new(n * n); let mut hist = HashSet::new(); hist.insert(g.p.hash); let mut r4 = Mt64::new(11); let mut h3 = 0u64;
    while !g.ended && g.turns < 60 { let m = f.go_agent(o, &g, 2, &mut r4, Some(&hist)); h3 = mix64(h3 ^ ((m + 5) as u64)); f.go_turn(o, &mut g, m); hist.insert(g.p.hash); }
    (hh, tot, h2, am, mt, h3, f.go_margin_b(o, &g.p.k))
}

#[test]
fn playouts_and_agents() {
    assert_eq!(play(9), (5412510311390509763, 1035, 6318645529011836913, 2, -1366.0, 14306035596322622600, -9.5));
    assert_eq!(play(7), (8033347235507930399, 80, 16350358530553690574, 36, -1226.0, 15613351397980775533, 18.5));
}

fn mate(n: usize, games: usize, cd: usize) -> (i32, i32, [i64; 5], u64) {
    let cap = if n == 9 { 200 } else { 2 * (n * n) as i32 };
    let mut f = Fast::new(n, 4 | 16 | 32 | 64, true); f.cpp_eye = true; let mut rng = Mt64::new(2024);
    let (mut h, mut pos, mut wins, mut hw) = (0u64, 0, 0, [0i64; 5]);
    for _ in 0..games {
        let mut g = SGame::new(n * n);
        while !g.ended {
            let m0 = f.random_move(&g.p, B, -1, &mut rng); let m1 = if cd > 0 && rng.below(cd) == 0 { m0 } else { f.random_move(&g.p, W, -1, &mut rng) };
            f.sgo_turn(cap, &mut g, m0, m1);
            if g.next % 5 != 0 { continue; }
            pos += 1;
            for c in [B, W] {
                let mut fs = Vec::new(); f.alive_set(&g.p.k, c, &mut fs);
                for i in 0..n * n { if fs[i] != 0 { h = mix64(h ^ (i as u64 + 1000 * c as u64)); } }
                let mut hows = [0i32; 5];
                let r = f.mate_count(cap, &g, c, true, Some(&mut hows));
                h = mix64(h ^ (r.margin as i64 as u64)); for i in 0..n * n { h = mix64(h ^ ((r.k[i] as u64) << 9 | i as u64)); }
                for j in 0..5 { hw[j] += hows[j] as i64; }
                let r2 = f.mate_count(cap, &g, c, false, None); h = mix64(h ^ (r2.margin as i64 as u64));
                if r.margin > 0 { wins += 1; }
            }
            if let Some((by, r)) = f.mate_check(cap, &g) { h = mix64(h ^ (by as u64 * 7 + r.margin as i64 as u64)); }
        }
    }
    (pos, wins, hw, h)
}

#[test]
fn life_and_checkmate() {
    assert_eq!(mate(5, 400, 0), (1534, 511, [2482, 1993, 0, 0, 716], 1752445284480800262));
    assert_eq!(mate(7, 60, 6), (420, 95, [828, 215, 0, 0, 610], 15131638897092582198));
    assert_eq!(mate(9, 200, 40), (2188, 460, [7212, 2864, 0, 0, 1605], 11610881673291811414));
    assert_eq!(mate(11, 60, 0), (947, 161, [4095, 1519, 3, 0, 499], 10818218879213767673));
}
