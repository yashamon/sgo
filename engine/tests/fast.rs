//! The fast position against the plain display rules: random games in lockstep, every turn the same display and the
//! same end, for each rule set; and the table rebuilt from the display agrees with the one kept.
use sgo_engine::fast::{Fast, SGame};
use sgo_engine::mt::Mt64;
use sgo_engine::rng::Rng;
use sgo_engine::rules::{Engine, Ev, B, BAN, FRESH, MUTUAL, NOC2, PASS2, REDKO, STAGE1, TRAPG, W};

fn lockstep(n: usize, place: i32, games: usize, seed: u32) -> (usize, usize) {
    let mut e = Engine::new(n);
    let mut f = Fast::new(n, place, true);
    let mut rng = Rng::new(seed);
    let mut mt = Mt64::new(seed as u64);
    let (mut turns, mut qs) = (0usize, 0usize);
    for gi in 0..games {
        let mut g = e.new_game();
        let mut h = SGame::new(n * n);
        let cap = e.cap;
        while !g.ended {
            // moves: mostly the playout policy, sometimes any empty point (conflicts and suicides too)
            let (m0, m1) = if gi % 3 == 0 {
                let a = f.random_move(&h.p, B, -1, &mut mt); let b = if mt.below(4) == 0 { a } else { f.random_move(&h.p, W, -1, &mut mt) }; (a, b)
            } else {
                let em: Vec<i32> = (0..n * n).filter(|&i| g.k[i] == 0).map(|i| i as i32).collect();
                let pick = |r: &mut Rng| if em.is_empty() || r.below(12) == 0 { -1 } else { em[r.below(em.len() as u32) as usize] };
                let a = pick(&mut rng); let b = if rng.below(5) == 0 { a } else { pick(&mut rng) }; (a, b)
            };
            e.turn(&mut g, m0, m1, place, false);
            if g.next > cap { g.ended = true; } // (the trainer's games end at the cap; the game itself has none)
            f.sgo_turn(cap, &mut h, m0, m1);
            turns += 1;
            for i in 0..n * n {
                assert_eq!(g.k[i], h.p.k[i], "kind at {} game {} turn {} place {}", i, gi, g.next - 1, place);
                if g.k[i] != 0 { assert_eq!(g.s[i], h.p.s[i], "stamp at {} game {} turn {}", i, gi, g.next - 1); }
                if g.k[i] == 3 { qs += 1; }
            }
            assert_eq!(g.ended, h.ended, "end, game {} turn {}", gi, g.next - 1);
            let r = sgo_engine::fast::Pos::from_display(&f.g, &h.p.k, &h.p.s);
            assert_eq!(r.hash, h.p.hash); assert_eq!(r.nemp, h.p.nemp); assert_eq!(r.nz, h.p.nz);
            for i in 0..n * n { if h.p.k[i] != 0 { assert_eq!(r.plib[r.cid[i] as usize] == 0, h.p.plib[h.p.cid[i] as usize] == 0, "liberties at {}", i); assert_eq!(r.atari(r.cid[i] as usize), h.p.atari(h.p.cid[i] as usize)); } }
        }
    }
    (turns, qs)
}

#[test]
fn fast_equals_display() {
    for &place in &[4, 4 | 16, 4 | 16 | 32, 4 | 16 | 32 | 64, 4 | 16 | 32 | 64 | PASS2, 4 | 16 | 32 | 64 | PASS2 | NOC2, 4 | 16 | NOC2, 1,
        4 | 16 | 64 | PASS2 | NOC2 | BAN, 4 | 16 | BAN, 4 | 16 | 64 | PASS2 | NOC2 | BAN | STAGE1, 4 | 16 | STAGE1,
        4 | 16 | 64 | PASS2 | NOC2 | BAN | STAGE1 | TRAPG, 4 | 16 | 32 | 64 | NOC2 | TRAPG, 4 | 16 | TRAPG,
        4 | 16 | 64 | PASS2 | NOC2 | BAN | STAGE1 | TRAPG | FRESH, 4 | 16 | 32 | 64 | NOC2 | TRAPG | FRESH, 4 | 16 | FRESH,
        4 | 16 | 64 | PASS2 | NOC2 | BAN | STAGE1 | TRAPG | FRESH | REDKO, 4 | 16 | 32 | 64 | NOC2 | TRAPG | FRESH | REDKO, 4 | 16 | FRESH | REDKO,
        4 | 16 | 64 | PASS2 | NOC2 | BAN | STAGE1 | TRAPG | FRESH | REDKO | MUTUAL, 4 | 16 | NOC2 | FRESH | REDKO | MUTUAL] {
        for &n in &[5usize, 7, 9, 13, 19] { // (the larger boards: the widest marks and stamps, a few games each)
            let (t, q) = lockstep(n, place, match n { 9 => 150, 13 => 20, 19 => 6, _ => 300 }, 7 + n as u32 + place as u32);
            eprintln!("place {} n {}: {} turns, {} q-stone sightings", place, n, t, q);
        }
    }
}

/// The ending by passes: one double pass ends the game; with PASS2 it takes two in a row, a turn played between them
/// starting the count again. The same in the display rules and the fast position.
#[test]
fn two_double_passes() {
    let n = 5usize;
    for place in [4 | 16 | 32 | 64, 4 | 16 | 32 | 64 | PASS2, 4 | 16 | 32 | 64 | PASS2 | NOC2] {
        let mut e = Engine::new(n);
        let mut f = Fast::new(n, place, true);
        let (mut g, mut h) = (e.new_game(), SGame::new(n * n));
        let cap = e.cap;
        let mut step = |g: &mut sgo_engine::rules::Game, h: &mut SGame, m0: i32, m1: i32| -> bool {
            let log = e.turn(g, m0, m1, place, true).unwrap();
            f.sgo_turn(cap, h, m0, m1);
            assert_eq!(g.ended, h.ended); assert_eq!(g.passes, h.passes);
            let end = log.iter().any(|ev| matches!(ev, Ev::End { why: 0 }));
            assert_eq!(end, g.ended);
            g.ended
        };
        assert!(!step(&mut g, &mut h, 6, 18));
        if place & PASS2 == 0 { assert!(step(&mut g, &mut h, -1, -1)); continue; }
        assert!(!step(&mut g, &mut h, -1, -1)); assert_eq!(g.passes, 1);
        assert!(!step(&mut g, &mut h, 7, -1)); assert_eq!(g.passes, 0); // a stone between: the count starts again
        assert!(!step(&mut g, &mut h, -1, -1));
        assert!(step(&mut g, &mut h, -1, -1)); assert_eq!(g.passes, 2);
    }
}

/// The playout policy at an own single point eye: a chain whose last liberty is the eye does not fill it (a suicide
/// under the game's rules); a stone that connects a chain in atari there to a chain with another liberty is offered.
/// The fast policy and the plain one agree on every point of random games.
#[test]
fn eye_fill() {
    let n = 5; let nn = n * n;
    let at = |s: &str| { let b = s.as_bytes(); (b[1] - b'1') as usize * n + (b[0] - b'A') as usize };
    let set = |bl: &[&str], wh: &[&str]| { let mut k = vec![0i8; nn]; for s in bl { k[at(s)] = B; } for s in wh { k[at(s)] = W; } k };
    let mut e = Engine::new(n);
    let f = Fast::new(n, 4 | 16 | 32 | 64, true);
    let st = vec![0i16; nn];
    let k = set(&["A2", "B2", "B1"], &["A3", "B3", "C3", "C2", "C1"]); // the eye A1 is the chain's last liberty
    let p = sgo_engine::fast::Pos::from_display(&f.g, &k, &st);
    assert!(!f.legal_policy(&p, B, at("A1"))); assert!(!e.legal_policy(&k, B, at("A1")));
    let k = set(&["A1", "B1", "D1", "C2", "D2"], &["A2", "B2"]); // C1 connects A1-B1 (in atari) to a chain with liberties
    let p = sgo_engine::fast::Pos::from_display(&f.g, &k, &st);
    assert!(f.legal_policy(&p, B, at("C1"))); assert!(e.legal_policy(&k, B, at("C1")));
    let mut mt = Mt64::new(77); let mut seen = 0usize;
    for n in [5usize, 7, 9] {
        let mut e = Engine::new(n); let f = Fast::new(n, 4 | 16 | 32 | 64, true); let mut f2 = Fast::new(n, 4 | 16 | 32 | 64, true); let cap = e.cap;
        for _ in 0..40 {
            let mut h = SGame::new(n * n);
            while !h.ended {
                let a = f2.random_move(&h.p, B, -1, &mut mt); let b = f2.random_move(&h.p, W, -1, &mut mt);
                f2.sgo_turn(cap, &mut h, a, b);
                for i in 0..n * n { if h.p.k[i] != 0 { continue; } for c in [B, W] {
                    let x = f.legal_policy(&h.p, c, i); assert_eq!(x, e.legal_policy(&h.p.k[..n * n], c, i), "point {} color {}", i, c);
                    if x && f.g.nbrs(i).iter().all(|&q| h.p.k[q as usize] == c) { seen += 1; }
                } }
            }
        }
    }
    assert!(seen > 0, "no saving eye fill arose");
}
