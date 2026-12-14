//! The capture at a conflict (rules::MUTUAL, the game's level 10; Lean SgoSimp.capCondM): a group trapped on this turn
//! is captured as well when the red stone placed this turn, next to it, is not trapped by the group's color, or is
//! trapped by the other color too.
//! 1. A shared last liberty: both play it; the red stone is trapped by both; both groups are captured. At level 9
//!    this was a standoff ("fishing": a group dead in Go lived by guessing the turn of the attack).
//! 2. One player alone on that point captures as before (the suicidal capture, 4.1b).
//! 3. The Ko defense stands: the red stone is trapped by the defender's color alone, and nothing is captured.
//! 4. The game of 12-14 (11x11): F1 by both removes White's ten stones and Black's D1, E1.
//! 5. Level 10 captures what level 9 captures, and more only on a turn that places a red stone; the fast position
//!    agrees with the engine (random games); Lean's three cases hold on every round the engine reads first
//!    (SgoKoPrint.isCapturedS_conflict: at a conflict the red stone alone decides).
use sgo_engine::fast::{Fast, Pos, SGame};
use sgo_engine::rng::Rng;
use sgo_engine::rules::{Engine, Ev, Game, BAN, DECO, FRESH, MUTUAL, NOC2, REDKO, STAGE1, TRAPG};

const LEVEL9: i32 = 4 | 16 | DECO | 128 | 256 | NOC2 | BAN | STAGE1 | TRAPG | FRESH | REDKO;
const LEVEL10: i32 = LEVEL9 | MUTUAL;

fn at(n: usize, c: &str) -> i32 { if c == "pass" { return -1; } let x = "ABCDEFGHJKL".find(&c[..1]).unwrap(); let y: usize = c[1..].parse().unwrap(); ((y - 1) * n + x) as i32 }
fn setup(n: usize, b: &[&str], w: &[&str], r: &[&str]) -> Game {
    let mut g = Game::new(n * n);
    for (cs, k) in [(b, 1i8), (w, 2), (r, 3)] { for c in cs.iter() { let i = at(n, c) as usize; g.k[i] = k; g.s[i] = 1; } }
    g.next = 2; g
}
fn kinds(g: &Game, n: usize, cs: &[&str]) -> Vec<i8> { cs.iter().map(|c| g.k[at(n, c) as usize]).collect() }
fn fast_turn(n: usize, g0: &Game, place: i32, m0: i32, m1: i32) -> Vec<i8> {
    let mut f = Fast::new(n, place, false);
    let mut sg = SGame { p: Pos::from_display(&f.g, &g0.k, &g0.s), next: g0.next, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
    f.sgo_turn(1000, &mut sg, m0, m1);
    sg.p.k[..n * n].to_vec()
}
fn caps(log: &[Ev]) -> Vec<(i8, usize, i32)> { log.iter().filter_map(|ev| match ev { Ev::Cap { c, cells, how, .. } => Some((*c, cells.len(), *how)), _ => None }).collect() }

/// rows 3 to 1:  B B B . .  /  W W W B .  /  B . W B .   B1 is the last liberty of White's four stones and of A1.
fn shared() -> Game { setup(5, &["A1", "A3", "B3", "C3", "D2", "D1"], &["A2", "B2", "C2", "C1"], &[]) }

#[test]
fn a_shared_last_liberty_taken_by_both_captures_both() {
    let b1 = at(5, "B1");
    // level 9: a standoff
    let mut e = Engine::new(5); let mut g = shared();
    e.turn(&mut g, b1, b1, LEVEL9, false);
    assert_eq!(kinds(&g, 5, &["B1", "A1", "A2", "B2", "C2", "C1"]), vec![3, 1, 2, 2, 2, 2], "level 9: the standoff");
    // level 10: both groups go; the red stone, next to captured stones of both colors, stays red
    let mut g = shared(); let g0 = g.clone();
    let log = e.turn(&mut g, b1, b1, LEVEL10, true).unwrap();
    assert_eq!(kinds(&g, 5, &["B1", "A1", "A2", "B2", "C2", "C1"]), vec![3, 0, 0, 0, 0, 0], "level 10: both are captured");
    let mut c = caps(&log); c.sort();
    assert_eq!(c, vec![(1, 1, 6), (2, 4, 6)], "both by the capture at a conflict (how 6)");
    assert_eq!(fast_turn(5, &g0, LEVEL10, b1, b1), g.k);
}

#[test]
fn one_player_alone_captures_as_before() {
    let b1 = at(5, "B1");
    for place in [LEVEL9, LEVEL10] {
        let mut e = Engine::new(5);
        let mut g = shared(); let g0 = g.clone();
        e.turn(&mut g, b1, -1, place, false); // Black alone: the suicidal capture of the four white stones
        assert_eq!(kinds(&g, 5, &["B1", "A1", "A2", "B2", "C2", "C1"]), vec![1, 1, 0, 0, 0, 0]);
        assert_eq!(fast_turn(5, &g0, place, b1, -1), g.k);
        let mut g = shared(); let g0 = g.clone();
        e.turn(&mut g, -1, b1, place, false); // White alone: he captures A1
        assert_eq!(kinds(&g, 5, &["B1", "A1", "A2", "B2", "C2", "C1"]), vec![2, 0, 2, 2, 2, 2]);
        assert_eq!(fast_turn(5, &g0, place, -1, b1), g.k);
    }
}

#[test]
fn the_ko_defense_stands() {
    // the sheet's Ko (8x8): White has taken D7 with D6; both play D7. The red stone is trapped by White alone.
    for place in [LEVEL9, LEVEL10] {
        let mut e = Engine::new(8);
        let mut g = setup(8, &["C6", "D5", "E6", "F6", "D7", "A7"], &["B3", "B6", "C7", "C8", "D8", "E7"], &[]);
        e.turn(&mut g, at(8, "F7"), at(8, "D6"), place, false);
        assert_eq!(kinds(&g, 8, &["D7", "D6"]), vec![0, 2], "White took D7");
        let g0 = g.clone();
        let log = e.turn(&mut g, at(8, "D7"), at(8, "D7"), place, true).unwrap();
        assert_eq!(kinds(&g, 8, &["D7", "D6"]), vec![3, 2], "the red stone of this turn blocks the recapture");
        assert!(caps(&log).is_empty(), "nothing is captured: {:?}", caps(&log));
        assert_eq!(fast_turn(8, &g0, place, at(8, "D7"), at(8, "D7")), g.k);
    }
}

const GAME: &str = "H4 J9;C3 C9;J6 E9;F3 J3;H3 J4;J5 J2;H2 H2;C6 K4;B8 G8;F6 B9;B7 C8;D7 K5;K6 G5;H5 H5;G6 G6;B6 B5;B3 B3;G3 G4;E6 E7;F7 D8;G7 F8;H7 E8;H6 H8;K8 K9;J8 J1;G1 G1;L8 D5;C5 D6;C4 D4;C7 D3;H9 D2;H10 C2;B2 F2;F5 F4;E4 J10;H11 J11;L10 G10;E1 E2;G2 G2;D1 C1;E3 B1;A2 G11;E5 A9;A8 L5;L6 G9;A1 L9";

#[test]
fn the_game_of_the_fishing_point() {
    let n = 11; let ten = ["B1", "C1", "C2", "D2", "E2", "F2", "D3", "D4", "D5", "D6"];
    for place in [LEVEL9, LEVEL10] {
        let mut e = Engine::new(n); let mut g = Game::new(n * n);
        for t in GAME.split(';') { let (a, b) = t.split_once(' ').unwrap(); e.turn(&mut g, at(n, a), at(n, b), place, false); g.ended = false; g.streak = 0; g.passes = 0; }
        assert_eq!(kinds(&g, n, &ten), vec![2; 10], "the ten white stones stand before the turn");
        assert_eq!(kinds(&g, n, &["D1", "E1", "F1"]), vec![1, 1, 0]);
        let g0 = g.clone(); let f1 = at(n, "F1");
        e.turn(&mut g, f1, f1, place, false);
        if place == LEVEL10 { assert_eq!(kinds(&g, n, &ten), vec![0; 10], "level 10: the ten white stones are captured"); assert_eq!(kinds(&g, n, &["D1", "E1", "F1", "G2"]), vec![0, 0, 3, 1], "and D1, E1; F1 stays red, G2 turns black"); }
        else { assert_eq!(kinds(&g, n, &ten), vec![2; 10], "level 9: the standoff"); assert_eq!(kinds(&g, n, &["D1", "E1", "F1"]), vec![1, 1, 3]); }
        assert_eq!(fast_turn(n, &g0, place, f1, f1), g.k);
    }
}

fn nbrs(n: usize, i: usize) -> Vec<usize> { let (x, y) = (i % n, i / n); let mut v = Vec::new(); if x > 0 { v.push(i - 1); } if x + 1 < n { v.push(i + 1); } if y > 0 { v.push(i - n); } if y + 1 < n { v.push(i + n); } v }
fn chain(n: usize, k: &[i8], i: usize) -> Vec<usize> { let mut out = vec![i]; let mut u = 0; while u < out.len() { for q in nbrs(n, out[u]) { if k[q] == k[i] && !out.contains(&q) { out.push(q); } } u += 1; } out }
fn no_lib(n: usize, k: &[i8], ch: &[usize]) -> bool { ch.iter().all(|&x| nbrs(n, x).iter().all(|&y| k[y] != 0)) }
/// The red stone q read alone as a stone of color d has no liberty ("trapped by the other color", the sheet's 3.3).
fn red_trapped_as(n: usize, k: &[i8], q: usize, d: i8) -> bool { let mut k2 = k.to_vec(); k2[q] = d; let ch = chain(n, &k2, q); no_lib(n, &k2, &ch) }

#[test]
fn level_10_adds_captures_only_at_a_conflict() {
    let mut rng = Rng::new(2026); let (mut turns, mut reds, mut more, mut by6) = (0, 0, 0, 0);
    for n in [4usize, 5, 6, 7, 9] {
        let nn = n * n; let mut e = Engine::new(n);
        for _ in 0..300 {
            let mut g = Game::new(nn);
            for _ in 0..4 * nn {
                let em: Vec<i32> = (0..nn).filter(|&i| g.k[i] == 0).map(|i| i as i32).collect(); if em.is_empty() { break; }
                let pick = |rng: &mut Rng| if rng.below(20) == 0 { -1 } else { em[rng.below(em.len() as u32) as usize] };
                let m0 = pick(&mut rng); let m1 = if rng.below(3) == 0 { m0 } else { pick(&mut rng) };
                let t = g.next; let g0 = g.clone();
                let mut g9 = g.clone(); e.turn(&mut g9, m0, m1, LEVEL9, false);
                let log = e.turn(&mut g, m0, m1, LEVEL10, true).unwrap(); turns += 1; g.ended = false; g.streak = 0; g.passes = 0;
                assert_eq!(fast_turn(n, &g0, LEVEL10, m0, m1), g.k, "the fast position, side {} turn {}", n, t);
                // the board the first round read: the stones placed, nothing captured yet
                let mut before = g0.clone();
                let (b0, b1) = (m0 >= 0 && e.banned(&before.k, m0 as usize, 1), m1 >= 0 && e.banned(&before.k, m1 as usize, 2));
                e.place_joint(&mut before.k, &mut before.s, t, if b0 { -1 } else { m0 }, if b1 { -1 } else { m1 }, LEVEL10);
                let red: Option<usize> = (0..nn).find(|&i| before.k[i] == 3 && before.s[i] as i32 == t);
                if red.is_some() { reds += 1; }
                if red.is_none() { assert_eq!(g.k, g9.k, "no red stone placed: the turn of level 9 (side {}, turn {})", n, t); }
                // (seen in these games, not a theorem: level 10 never leaves more stones than level 9)
                let stones = |k: &[i8]| k.iter().filter(|&&x| x != 0).count();
                assert!(stones(&g.k) <= stones(&g9.k), "level 10 left more stones than level 9 (side {}, turn {})", n, t);
                if g.k != g9.k { more += 1; }
                for ev in &log { if let Ev::Cap { how: 6, .. } = ev { by6 += 1; assert!(red.is_some(), "a capture at a conflict without a red stone of the turn"); } }
                // Lean's third case, on the board of the first round: with the red stone q of the turn, a black or white
                // chain trapped on this turn (no liberty, q next to it) is captured exactly when q is not trapped by its
                // color, or is trapped by the other color too
                if let Some(q) = red {
                    let mut seen = vec![false; nn];
                    let capd: Vec<usize> = log.iter().scan(0, |r, ev| { if let Ev::Round { r: x, .. } = ev { *r = *x; } Some((*r, ev)) })
                        .filter_map(|(r, ev)| match ev { Ev::Cap { cells, .. } if r == 1 => Some(cells.iter().map(|&c| c as usize).collect::<Vec<_>>()), _ => None }).flatten().collect();
                    for z in nbrs(n, q) {
                        let c = before.k[z]; if (c != 1 && c != 2) || seen[z] { continue; }
                        let ch = chain(n, &before.k, z); for &x in &ch { seen[x] = true; }
                        if !no_lib(n, &before.k, &ch) { continue; }
                        // (q, the only stone of the turn, is next to the chain: it is trapped on this turn)
                        let tw = red_trapped_as(n, &before.k, q, 3 - c); // trapped by c: read as the other color
                        let tb = red_trapped_as(n, &before.k, q, c);     // trapped by the other color: read as c
                        let want = !tw || tb;
                        assert_eq!(capd.contains(&z), want, "the red stone decides (side {}, turn {}, chain of {}, trapped by its color {}, by the other {})", n, t, z, tw, tb);
                    }
                }
            }
        }
    }
    assert!(reds > 2000 && more > 20 && by6 > 20, "red stones placed {}, turns that differ {}, captures at a conflict {} in {} turns", reds, more, by6, turns);
}
