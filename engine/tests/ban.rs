//! The ban on suicide (rules.rs BAN; Lean SgoBan, SgoAliveGB, SgoCountB): the banned moves, a banned move played as a
//! pass, the search that never visits one, and the checkmate count's walls by Benson's condition.
use sgo_engine::fast::{Fast, Pos, SGame};
use sgo_engine::rng::Rng;
use sgo_engine::rules::{Engine, B, BAN, DECO, EMPTY, NOC2, ORPHAN, PASS2, R, W};
use sgo_engine::search::{Search, NF};

/// The game's rules at level 5: the paper's placement and capture route, the decoherence, two pseudo passes, the
/// simplified captures, the ban (no suicide clause: under the ban it never acts).
const LEVEL5: i32 = 4 | ORPHAN | DECO | PASS2 | NOC2 | BAN;

fn kinds(s: &str) -> Vec<i8> {
    s.chars().filter(|c| !c.is_whitespace()).map(|c| match c { 'X' => B, 'O' => W, 'q' => R, _ => EMPTY }).collect()
}

/// The immutable test of the search agrees with the scratch one of the turn, on random displays with q-stones.
#[test]
fn suicide_at_agrees_with_banned() {
    let mut rng = Rng::new(20261210);
    let mut seen = 0;
    for &n in &[3usize, 5, 7] {
        let mut e = Engine::new(n);
        for _ in 0..400 {
            let k: Vec<i8> = (0..n * n).map(|_| match rng.below(10) { 0..=3 => B, 4..=7 => W, 8 => R, _ => EMPTY }).collect();
            for i in 0..n * n {
                if k[i] != EMPTY { continue; }
                for c in [B, W] {
                    let a = e.suicide_at(&k, i, c);
                    assert_eq!(a, e.banned(&k, i, c), "n {} point {} color {}", n, i, c);
                    if a { seen += 1; }
                }
            }
        }
    }
    assert!(seen > 100, "few banned moves seen: {}", seen);
}

/// Black's move to the corner is a suicide (White's two stones keep their liberties): banned, the turn takes it as a
/// pass, so with White passing too it is a double pass. Without the ban the stone goes down and is captured.
#[test]
fn a_banned_move_is_a_pass() {
    let mut e = Engine::new(5);
    let k = kinds(".O... O.... ..... ..... .....");
    assert!(e.banned(&k, 0, B) && !e.banned(&k, 0, W));
    let mut g = e.new_game(); g.k.copy_from_slice(&k); g.s[1] = 1; g.s[5] = 1; g.next = 3;
    let mut h = g.clone();
    e.turn(&mut g, 0, -1, LEVEL5, false);
    assert_eq!(g.k, k); assert_eq!(g.passes, 1);
    e.turn(&mut h, 0, -1, LEVEL5 & !BAN & !PASS2, false);
    assert_eq!(h.k, k); assert_eq!(h.passes, 0); // (placed, then captured: no pass)
    // the fast position plays it the same
    let mut f = Fast::new(5, LEVEL5, false);
    let mut sg = SGame { p: Pos::from_display(&f.g, &k, &g.s), next: 3, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
    f.sgo_turn(60, &mut sg, 0, -1);
    assert_eq!(&sg.p.k[..25], &k[..]); assert_eq!(sg.passes, 1);
}

/// A capture is no suicide: Black's corner stone takes White's last liberty. For White the corner is a suicide.
#[test]
fn a_capture_is_no_suicide() {
    let mut e = Engine::new(5);
    let k = kinds(".OX.. OX... X.... ..... .....");
    assert!(!e.banned(&k, 0, B)); assert!(e.banned(&k, 0, W)); // (for White: his group there would have no liberty, and trap nothing)
    let mut g = e.new_game(); g.k.copy_from_slice(&k); for i in 0..25 { if k[i] != EMPTY { g.s[i] = 1; } } g.next = 3;
    e.turn(&mut g, 0, -1, LEVEL5, false);
    assert_eq!(g.k[0], B); assert_eq!(g.k[1], EMPTY); assert_eq!(g.k[5], EMPTY);
}

/// The search under the ban never visits a banned move: the corner is banned for Black, and the "net" wants it most.
#[test]
fn the_search_never_plays_a_banned_move() {
    let n = 5; let na = n * n + 1;
    let mut e = Engine::new(n);
    let k = kinds(".O... O.... ..... ..... .....");
    let mut g = e.new_game(); g.k.copy_from_slice(&k); g.s[1] = 1; g.s[5] = 1; g.next = 3;
    for &(rm_k, mode) in &[(0usize, 0u8), (4, 2), (4, 3)] {
        let (sims, batch) = (200, 8usize);
        let mut s = Search::new(&mut e, &g, LEVEL5, sims, batch);
        s.rm_k = rm_k; s.rm_mode = mode;
        let mut r = Rng::new(7);
        let mut xs = vec![0f32; batch * NF * n * n];
        while !s.finished() {
            let kk = s.collect(&mut e, &mut r, &mut xs);
            if kk > 0 {
                let (mut lg, vl) = (vec![0f32; kk * 2 * na], vec![0f32; kk]);
                for j in 0..kk { for a in 0..2 * na { lg[j * 2 * na + a] = if a == 0 || a == na { 8.0 } else { 0.0 }; } } // (the corner, for both)
                s.apply(&e, &lg, &vl);
            }
        }
        let res = s.result(&e);
        assert_eq!(res.pol_b[0], 0.0, "rm_k {} mode {}: Black's banned corner visited", rm_k, mode);
        assert!(res.pol_w[0] > 0.0, "rm_k {} mode {}: White may play the corner", rm_k, mode);
    }
}

/// White's group on 9x9 has two holes: the point at the upper right, and a 3x3 area with a black stone at its centre.
/// The black stone is next to no white stone, so the thin condition (SgoLife.Alive) sees one hole; Benson's condition
/// sees two: every empty point of the area is next to the group, and the black stone has a liberty.
#[test]
fn benson_walls() {
    let f = Fast::new(9, LEVEL5, false);
    let k = kinds("OOOOOOO.. O...O.O.. O.X.OOO.. O...O.... OOOOO.... ......... ......... ......... .........");
    let (mut thin, mut benson) = (Vec::new(), Vec::new());
    f.alive_set_b(&k, W, &mut thin, false);
    f.alive_set_b(&k, W, &mut benson, true);
    for i in 0..81 {
        if k[i] == W { assert_eq!(thin[i], 0, "thin at {}", i); assert_eq!(benson[i], 1, "Benson at {}", i); }
    }
}

/// The count under the ban: White's group of `benson_walls` is a wall; Black's area inside it is closed (its one inner
/// point is his stone, which he may not empty), so White's area takes it.
#[test]
fn the_count_reads_benson_walls() {
    let mut f = Fast::new(9, LEVEL5 | sgo_engine::rules::FROZEN, false);
    let k = kinds("OOOOOOO.. O...O.O.. O.X.OOO.. O...O.... OOOOO.... ......... ......... ......... .........");
    let mut s = vec![0i16; 81]; for i in 0..81 { if k[i] != EMPTY { s[i] = 1; } }
    let g = SGame { p: Pos::from_display(&f.g, &k, &s), next: 3, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
    let r = f.mate_count(200, &g, W, true, None);
    for i in [10usize, 11, 12, 19, 20, 21, 28, 29, 30] { assert_ne!(r.k[i], B, "point {} given to Black", i); }
    for i in [60usize, 70, 80] { assert_eq!(r.k[i], B, "point {}: the open outside goes to Black", i); }
}
