//! The WebAssembly interface, called natively: it must give what the Rust API gives.
use sgo_engine::abi::*;
use sgo_engine::play::Mc;
use sgo_engine::rng::Rng;
use sgo_engine::rules::{Engine, Game, B, W};
use sgo_engine::search::{Search, NF};

unsafe fn buf<T>(which: i32, len: usize) -> &'static mut [T] { std::slice::from_raw_parts_mut(sgo_buf(which) as *mut T, len) }
fn put(g: &Game) { unsafe { let n = g.k.len(); buf::<i8>(0, n).copy_from_slice(&g.k); buf::<i16>(1, n).copy_from_slice(&g.s); let h = buf::<i32>(2, 4); h[0] = g.next; h[1] = g.streak; h[2] = g.ended as i32; h[3] = g.passes; } }
fn get(n: usize) -> Game { unsafe { let h = buf::<i32>(2, 4); Game { k: buf::<i8>(0, n).to_vec(), s: buf::<i16>(1, n).to_vec(), next: h[0], streak: h[1], ended: h[2] != 0, passes: h[3] } } }
fn put_rng(r: &Rng) { unsafe { buf::<u32>(10, 4).copy_from_slice(&r.state()); } }
fn get_rng() -> Rng { unsafe { let s = buf::<u32>(10, 4); Rng::from_state([s[0], s[1], s[2], s[3]]) } }

#[test]
fn turns_and_records() {
    for (n, place) in [(5usize, 20), (9, 20), (9, 1), (7, 4), (13, 20), (9, 52), (5, 52), (9, 116), (5, 116), (5, 244), (9, 244)] { // (52: with the site's suicide clause; 116: and its decoherence; 244: and the ending by two double passes)
        let mut e = Engine::new(n);
        for game in 0..25u32 {
            let mut rng = Rng::new(5000 + game + n as u32);
            let mut g = e.new_game();
            while !g.ended {
                let emp: Vec<i32> = (0..n * n).filter(|&i| g.k[i] == 0).map(|i| i as i32).collect();
                let m0 = if emp.is_empty() || rng.below(25) == 0 { -1 } else { emp[rng.below(emp.len() as u32) as usize] };
                let m1 = if rng.below(4) == 0 { m0 } else if emp.is_empty() { -1 } else { emp[rng.below(emp.len() as u32) as usize] };
                put(&g);
                let len = sgo_turn(n as i32, m0, m1, place, 1);
                let log = e.turn(&mut g, m0, m1, place, true).unwrap();
                let mut want = Vec::new(); encode_log(&log, &mut want);
                assert_eq!(len as usize, want.len());
                assert_eq!(unsafe { buf::<i32>(3, want.len()) }, &want[..]);
                assert_eq!(get(n * n), g);
                assert_eq!(sgo_margin(n as i32), e.margin(&g.k));
                sgo_territory(n as i32);
                let mut terr = vec![0i8; n * n]; e.territory(&g.k, &mut terr);
                assert_eq!(unsafe { buf::<i8>(9, n * n) }, &terr[..]);
                for c in [B, W] { let pm = e.policy_moves(&g.k, c); assert_eq!(sgo_policy_moves(n as i32, c as i32) as usize, pm.len()); assert_eq!(unsafe { buf::<i32>(3, pm.len()) }, &pm[..]); }
            }
        }
    }
}

#[test]
fn random_play_and_agents() {
    let (n, place) = (9usize, 20);
    let mut e = Engine::new(n);
    for case in 0..12u32 {
        let mut rng = Rng::new(800 + case);
        let mut g = e.new_game();
        for _ in 0..rng.below(30) { if g.ended { break; } let m0 = e.random_move(&g.k, B, &mut rng); let m1 = e.random_move(&g.k, W, &mut rng); e.turn(&mut g, m0, m1, place, false); }
        if g.ended { continue; }
        put(&g);
        sgo_rng_seed(4242 + case); let mut r = Rng::new(4242 + case);
        assert_eq!(sgo_rng_next(), r.next());
        assert_eq!(sgo_random_move(n as i32, B as i32), e.random_move(&g.k, B, &mut r));
        assert_eq!(sgo_playout(n as i32, place), e.playout(&g, place, &mut r));
        sgo_ownership(n as i32, place, 8);
        let own = e.ownership(&g, place, &mut r, 8);
        assert_eq!(unsafe { buf::<f32>(7, n * n) }, &own[..]);
        // the Monte Carlo agent in small steps against one go
        let hm = sgo_mc_begin(n as i32, W as i32, 3, place);
        let mut mc = Mc::begin(&mut e, &g, W, 3, place, &mut r);
        assert_eq!(sgo_mc_total(hm), mc.total);
        while sgo_mc_result(hm) == -2 { sgo_mc_step(hm, 4); }
        while !mc.finished { mc.step(&mut e, &mut r, 1000); }
        assert_eq!(sgo_mc_result(hm), mc.result);
        sgo_mc_free(hm);
        assert_eq!(get_rng().state(), r.state());
        // stopped early (a clock): the best so far, as the Rust agent stopped at the same point gives it
        put(&g); put_rng(&r);
        let hm = sgo_mc_begin(n as i32, B as i32, 6, place);
        let mut mc = Mc::begin(&mut e, &g, B, 6, place, &mut r);
        sgo_mc_step(hm, 8); mc.step(&mut e, &mut r, 8);
        sgo_mc_stop(hm); mc.stop();
        assert!(mc.finished && sgo_mc_result(hm) == mc.result && mc.result >= -1);
        sgo_mc_free(hm);
        assert_eq!(get_rng().state(), r.state());
        // a search against a fixed answer of the "net"
        let (sims, batch, na) = (60, 8usize, n * n + 1);
        put(&g); put_rng(&r);
        let idle = sgo_search_begin(5, place, 10, 4, -1, -1); // another search under way must not disturb this one
        let hs = sgo_search_begin(n as i32, place, sims, batch as i32, -1, -1);
        assert_ne!(idle, hs);
        let mut s = Search::new(&mut e, &g, place, sims, batch);
        let mut xs = vec![0f32; batch * NF * n * n];
        let answer = |x: &[f32], j: usize, lg: &mut [f32], vl: &mut [f32]| { let sum: f32 = x.iter().sum(); for a in 0..2 * na { lg[j * 2 * na + a] = ((a * 7 + j) % 13) as f32 * 0.25 - sum * 0.001; } vl[j] = (sum * 0.01).sin(); };
        while !s.finished() {
            let k = s.collect(&mut e, &mut r, &mut xs);
            assert_eq!(sgo_search_collect(hs) as usize, k);
            assert_eq!(unsafe { buf::<f32>(4, k * NF * n * n) }, &xs[..k * NF * n * n]);
            if k > 0 {
                let (mut lg, mut vl) = (vec![0f32; k * 2 * na], vec![0f32; k]);
                for j in 0..k { answer(&xs[j * NF * n * n..(j + 1) * NF * n * n], j, &mut lg, &mut vl); }
                unsafe { buf::<f32>(5, lg.len()).copy_from_slice(&lg); buf::<f32>(6, k).copy_from_slice(&vl); }
                s.apply(&e, &lg, &vl); sgo_search_apply(hs, k as i32);
            }
            assert_eq!(sgo_search_done(hs), s.done);
        }
        let res = s.result(&e);
        let l = sgo_search_result(hs) as usize;
        assert_eq!(l, res.legal.len());
        unsafe {
            assert_eq!(&buf::<f32>(7, 2 * na)[..na], &res.pol_b[..]); assert_eq!(&buf::<f32>(7, 2 * na)[na..], &res.pol_w[..]);
            let d = buf::<f64>(8, 1 + 2 * l); assert_eq!(d[0].to_bits(), res.value.to_bits()); assert_eq!(&d[1..1 + l], &res.w0[..]); assert_eq!(&d[1 + l..], &res.w1[..]);
            let it = buf::<i32>(3, 3 * l); for i in 0..l { assert_eq!(it[i], res.legal[i] as i32); assert_eq!(it[l + i], res.n0[i]); assert_eq!(it[2 * l + i], res.n1[i]); }
        }
        assert_eq!(get_rng().state(), r.state());
        sgo_search_free(hs); sgo_search_free(idle);
    }
}

/// The site's suicide clause (the flag 32): both play White's last eye, a classical suicide for White and a capture for
/// Black. With the clause Black's stone is placed and captures; without it the conflict is a trapping one (a q-stone).
#[test]
fn suicide_clause() {
    use sgo_engine::rules::{ConflictWhy, Ev, R};
    let n = 5; let mut e = Engine::new(n); let pt = |x: usize, y: usize| (y * n + x) as i32;
    for (place, want, why) in [(20, R, ConflictWhy::Trap), (52, B, ConflictWhy::Clause)] {
        let mut g = e.new_game();
        for (b, w) in [(pt(0, 2), pt(0, 1)), (pt(1, 2), pt(1, 1)), (pt(2, 1), pt(1, 0)), (pt(2, 0), -1)] { e.turn(&mut g, b, w, place, false); }
        let log = e.turn(&mut g, pt(0, 0), pt(0, 0), place, true).unwrap();
        assert_eq!(g.k[pt(0, 0) as usize], want);
        assert!(log.iter().any(|ev| matches!(ev, Ev::Conflict { why: w, .. } if *w == why)));
        let white = g.k.iter().filter(|&&k| k == W).count();
        assert_eq!(white, if want == B { 0 } else { 3 });
    }
}

/// The site's decoherence (the flag 64): a q-stone made in the open, then walled in by black stones that have
/// liberties, turns black at the end of the turn that walls it in; without the flag it stays a q-stone. Walled in by
/// both colors it stays a q-stone.
#[test]
fn decoherence() {
    use sgo_engine::rules::{Ev, R};
    let n = 5; let mut e = Engine::new(n); let pt = |x: usize, y: usize| (y * n + x) as i32;
    for (place, want) in [(52, R), (116, B)] {
        let mut g = e.new_game();
        e.turn(&mut g, pt(2, 2), pt(2, 2), place, false); // a conflict next to no stone: a q-stone
        assert_eq!(g.k[pt(2, 2) as usize], R);
        for (b, w) in [(pt(1, 2), pt(4, 4)), (pt(3, 2), pt(0, 4)), (pt(2, 1), pt(4, 0))] { e.turn(&mut g, b, w, place, false); assert_eq!(g.k[pt(2, 2) as usize], R); }
        let log = e.turn(&mut g, pt(2, 3), -1, place, true).unwrap();
        assert_eq!(g.k[pt(2, 2) as usize], want);
        assert_eq!(g.s[pt(2, 2) as usize], 1); // the stamp stays
        assert_eq!(log.iter().any(|ev| matches!(ev, Ev::Q { st: 0, .. })), want == B);
    }
    // next to both colors: it stays a q-stone
    let mut g = e.new_game();
    e.turn(&mut g, pt(2, 2), pt(2, 2), 116, false);
    for (b, w) in [(pt(1, 2), pt(3, 2)), (pt(2, 1), pt(2, 3))] { e.turn(&mut g, b, w, 116, false); }
    assert_eq!(g.k[pt(2, 2) as usize], R);
}

/// Checkmate through the interface (sgo_mate_check: the winner, its margin in INT[0], the board in K2) is the trainer's
/// count on the same display (Fast::mate_check), and the game in the buffers is left as it was.
#[test]
fn checkmate_as_the_trainer_counts() {
    use sgo_engine::fast::{Fast, Pos, SGame};
    let (mut checks, mut mates) = (0, 0);
    for (n, place) in [(5usize, 244), (7, 244), (9, 244), (9, 116), (5, 52)] {
        let mut e = Engine::new(n); let mut f = Fast::new(n, place, false); let cap = sgo_cap(n as i32);
        for game in 0..30u32 {
            let mut rng = Rng::new(9100 + game + n as u32);
            let mut g = e.new_game();
            while !g.ended {
                let emp: Vec<i32> = (0..n * n).filter(|&i| g.k[i] == 0).map(|i| i as i32).collect();
                let m0 = if emp.is_empty() || rng.below(12) == 0 { -1 } else { emp[rng.below(emp.len() as u32) as usize] };
                let m1 = if rng.below(10) == 0 { m0 } else if emp.is_empty() { -1 } else { emp[rng.below(emp.len() as u32) as usize] };
                let _ = e.turn(&mut g, m0, m1, place, false);
                if g.ended { break; }
                put(&g); let by = sgo_mate_check(n as i32, place); checks += 1;
                assert_eq!(get(n * n), g, "the game in the buffers is not changed");
                let sg = SGame { p: Pos::from_display(&f.g, &g.k, &g.s), next: g.next, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: g.passes };
                match f.mate_check(cap, &sg) {
                    None => assert_eq!(by, 0),
                    Some((c, r)) => { mates += 1; assert_eq!(by, c as i32); assert_eq!(unsafe { buf::<i32>(3, 1)[0] }, r.margin); assert_eq!(unsafe { buf::<i8>(9, n * n) }, &r.k[..n * n]); break; }
                }
            }
        }
    }
    assert!(checks > 1000 && mates > 20, "{} positions, {} checkmates", checks, mates);
}

/// The game's ending (PASS2, rule 6.3): two pseudo passes in a row, turns that are double passes or leave the display
/// as it was (stamps included), open the count (End: pass); with PASS2 the display unchanged never ends the game by
/// itself (End: still), and one pseudo pass is not enough.
#[test]
fn two_pseudo_passes_open_the_count() {
    use sgo_engine::rules::Ev;
    let (mut pseudo_ends, mut games) = (0, 0);
    for n in [5usize, 7] {
        let mut e = Engine::new(n);
        for game in 0..400u32 {
            let mut rng = Rng::new(7300 + game + 1000 * n as u32); let mut g = e.new_game(); let mut quiet_before = false; games += 1;
            while !g.ended {
                let emp: Vec<i32> = (0..n * n).filter(|&i| g.k[i] == 0).map(|i| i as i32).collect();
                let pick = |r: &mut Rng| if emp.is_empty() || r.below(5) == 0 { -1 } else { emp[r.below(emp.len() as u32) as usize] };
                let (m0, m1) = (pick(&mut rng), pick(&mut rng));
                let (k0, s0) = (g.k.clone(), g.s.clone());
                let log = e.turn(&mut g, m0, m1, 244, true).unwrap();
                let same = (0..n * n).all(|i| g.k[i] == k0[i] && (g.k[i] == 0 || g.s[i] == s0[i]));
                let quiet = (m0 < 0 && m1 < 0) || same;
                let end = log.iter().find_map(|ev| if let Ev::End { why } = ev { Some(*why) } else { None });
                assert_ne!(end, Some(1), "with PASS2 an unchanged display alone never ends the game");
                if quiet && quiet_before { assert_eq!(end, Some(0), "two pseudo passes in a row: the count opens"); if !(m0 < 0 && m1 < 0) { pseudo_ends += 1; } }
                else if end == Some(0) { panic!("the count opened without two pseudo passes in a row"); }
                quiet_before = quiet;
            }
        }
    }
    assert!(pseudo_ends > 0, "{} games, {} counts opened by a turn that was no double pass", games, pseudo_ends);
}
