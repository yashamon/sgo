//! The fast position against the plain display rules: random games in lockstep, every turn the same display and the
//! same end, for each rule set; and the table rebuilt from the display agrees with the one kept.
use sgo_engine::fast::{Fast, SGame};
use sgo_engine::mt::Mt64;
use sgo_engine::rng::Rng;
use sgo_engine::rules::{Engine, B, W};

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
    for &place in &[4, 4 | 16, 4 | 16 | 32, 4 | 16 | 32 | 64, 1] {
        for &n in &[5usize, 7, 9] {
            let (t, q) = lockstep(n, place, if n == 9 { 150 } else { 300 }, 7 + n as u32 + place as u32);
            eprintln!("place {} n {}: {} turns, {} q-stone sightings", place, n, t, q);
        }
    }
}
