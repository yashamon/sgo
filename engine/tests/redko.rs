//! Red stones blocking 4.1 and 4.3 by the Ko clause alone (rules::REDKO, the game's level 9): a red stone blocks the
//! capture of a group trapped on this turn only when it was placed this turn, is next to the group and is trapped by
//! the group's color. In 4.3 the stones next to the group are read in groups of the other color alone.
//! 1. The Ko defense stands: White meets the recapture on its point; the red stone of this turn blocks (levels 8, 9).
//! 2. A red stone placed earlier no longer blocks: the record of "The last eye" at turn 33 (Black C7, White A6). At
//!    level 8 the red A5, trapped by White on this turn, blocks the capture of the ten white stones; at level 9 they
//!    are captured and A5 turns black.
//! 3. A red stone no longer joins: Black's K9 and White's K10 each lose the last liberty on the same turn (11x11 cut
//!    to 5x5). At level 8 the red stone next to White's stone joins it to white stones with liberties, and White
//!    captures; at level 9 both stay, trapped. One more move takes them: the stones standing are captured by 4.2.
//! 4. Where 4.3 fires and 4.1 does not, the capturer's stone of this turn lies in a chain without a liberty (the
//!    engine's record of random games; Lean SgoSimp.capCond5K_suicidal).
use sgo_engine::fast::{Fast, Pos, SGame};
use sgo_engine::rng::Rng;
use sgo_engine::rules::{Engine, Ev, Game, BAN, DECO, FRESH, NOC2, REDKO, STAGE1, TRAPG};

const LEVEL8: i32 = 4 | 16 | DECO | 128 | 256 | NOC2 | BAN | STAGE1 | TRAPG | FRESH;
const LEVEL9: i32 = LEVEL8 | REDKO;

fn at(n: usize, c: &str) -> i32 { if c == "pass" { return -1; } let x = "ABCDEFGHJKL".find(&c[..1]).unwrap(); let y: usize = c[1..].parse().unwrap(); ((y - 1) * n + x) as i32 }
fn setup(n: usize, b: &[&str], w: &[&str], r: &[&str]) -> Game {
    let mut g = Game::new(n * n);
    for (cs, k) in [(b, 1i8), (w, 2), (r, 3)] { for c in cs.iter() { let i = at(n, c) as usize; g.k[i] = k; g.s[i] = 1; } }
    g.next = 2; g
}
fn kinds(g: &Game, n: usize, cs: &[&str]) -> Vec<i8> { cs.iter().map(|c| g.k[at(n, c) as usize]).collect() }
/// The same turn on the fast position (the searches' and the trainer's): its kinds after it.
fn fast_turn(n: usize, g0: &Game, place: i32, m0: i32, m1: i32) -> Vec<i8> {
    let mut f = Fast::new(n, place, false);
    let mut sg = SGame { p: Pos::from_display(&f.g, &g0.k, &g0.s), next: g0.next, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
    f.sgo_turn(1000, &mut sg, m0, m1);
    sg.p.k[..n * n].to_vec()
}

#[test]
fn the_ko_defense_stands() {
    // the sheet's Ko (8x8): White has taken D7 with D6; both play D7
    for place in [LEVEL8, LEVEL9] {
        let mut e = Engine::new(8);
        let mut g = setup(8, &["C6", "D5", "E6", "F6", "D7", "A7"], &["B3", "B6", "C7", "C8", "D8", "E7"], &[]);
        e.turn(&mut g, at(8, "F7"), at(8, "D6"), place, false);
        assert_eq!(kinds(&g, 8, &["D7", "D6"]), vec![0, 2], "White took D7");
        let g0 = g.clone();
        e.turn(&mut g, at(8, "D7"), at(8, "D7"), place, false);
        assert_eq!(kinds(&g, 8, &["D7", "D6"]), vec![3, 2], "the red stone of this turn blocks the recapture");
        assert_eq!(fast_turn(8, &g0, place, at(8, "D7"), at(8, "D7")), g.k);
        // and it keeps blocking on later turns (4.2 reads every red stone trapped by the capturer)
        e.turn(&mut g, at(8, "A1"), at(8, "H8"), place, false);
        assert_eq!(kinds(&g, 8, &["D7", "D6"]), vec![3, 2]);
    }
}

const LAST_EYE: &str = "A5 A5;B2 B4;F7 B5;E7 A4;E6 D6;F3 D5;G7 C4;E2 C6;G1 C5;G3 D4;C2 D7;F1 pass;B6 pass;F5 pass;A3 pass;G2 pass;E1 pass;C3 pass;F4 pass;E5 pass;E4 pass;D1 pass;A1 pass;G4 pass;G6 pass;F6 pass;G5 pass;B1 pass;E3 pass;C1 pass;D3 pass;B3 pass";

#[test]
fn a_red_stone_placed_earlier_does_not_block() {
    for place in [LEVEL8, LEVEL9] {
        let mut e = Engine::new(7); let mut g = Game::new(49);
        for t in LAST_EYE.split(';') { let (a, b) = t.split_once(' ').unwrap(); e.turn(&mut g, at(7, a), at(7, b), place, false); g.ended = false; g.streak = 0; g.passes = 0; }
        let g0 = g.clone();
        e.turn(&mut g, at(7, "C7"), at(7, "A6"), place, false);
        let big = kinds(&g, 7, &["A4", "B4", "C4", "D4", "B5", "C5", "D5", "C6", "D6", "D7"]);
        if place == LEVEL9 { assert_eq!(big, vec![0; 10], "level 9: the ten white stones are captured"); assert_eq!(kinds(&g, 7, &["A5", "A6", "C7"]), vec![1, 2, 1], "and A5 turns black"); }
        else { assert_eq!(big, vec![2; 10], "level 8: the red A5 blocks"); assert_eq!(kinds(&g, 7, &["A5"]), vec![3]); }
        assert_eq!(fast_turn(7, &g0, place, at(7, "C7"), at(7, "A6")), g.k);
    }
}

#[test]
fn a_red_stone_does_not_join() {
    // rows 5 to 1:  . . . B .  /  . B r W .  /  . B W B .  /  . B W W .  /  . . . . .   then Black E4, White E3
    for place in [LEVEL8, LEVEL9] {
        let mut e = Engine::new(5);
        let mut g = setup(5, &["D5", "B4", "B3", "D3", "B2"], &["D4", "C3", "C2", "D2"], &["C4"]);
        let g0 = g.clone();
        e.turn(&mut g, at(5, "E4"), at(5, "E3"), place, false);
        if place == LEVEL9 { assert_eq!(kinds(&g, 5, &["D3", "D4", "E4", "E3"]), vec![1, 2, 1, 2], "level 9: D3 and D4 both stay, trapped"); }
        else { assert_eq!(kinds(&g, 5, &["D3", "D4"]), vec![0, 2], "level 8: White captures D3, the red C4 joining D4 to white stones with liberties"); }
        assert_eq!(fast_turn(5, &g0, place, at(5, "E4"), at(5, "E3")), g.k);
        if place == LEVEL9 { // one more move: White takes E4's last liberty; E4 goes by 4.1, D4 has a liberty again, D3 goes by 4.2
            let log = e.turn(&mut g, -1, at(5, "E5"), place, true).unwrap();
            let caps: Vec<(i16, i32)> = log.iter().filter_map(|ev| match ev { Ev::Cap { cells, how, .. } => Some((cells[0], *how)), _ => None }).collect();
            assert_eq!(kinds(&g, 5, &["E4", "D3", "D4"]), vec![0, 0, 2], "{:?}", caps);
            assert!(caps.contains(&(at(5, "E4") as i16, 3)) && caps.contains(&(at(5, "D3") as i16, 4)), "E4 by 4.1, then D3 by 4.2: {:?}", caps);
        }
    }
}

#[test]
fn the_suicidal_capture_is_one() {
    // every capture by Condition 5 (4.3) in random games of level 9: next to the captured chain a chain of the other
    // color, without a liberty on the board before the round, holds a stone placed this turn
    let mut rng = Rng::new(99); let (mut by5, mut turns) = (0, 0);
    for n in [4usize, 5, 6, 7, 9] {
        let nn = n * n; let mut e = Engine::new(n);
        for _ in 0..300 {
            let mut g = Game::new(nn);
            for _ in 0..4 * nn {
                let em: Vec<i32> = (0..nn).filter(|&i| g.k[i] == 0).map(|i| i as i32).collect(); if em.is_empty() { break; }
                let pick = |rng: &mut Rng| if rng.below(20) == 0 { -1 } else { em[rng.below(em.len() as u32) as usize] };
                let m0 = pick(&mut rng); let m1 = if rng.below(3) == 0 { m0 } else { pick(&mut rng) };
                let t = g.next; let mut before = g.clone();
                let log = e.turn(&mut g, m0, m1, LEVEL9, true).unwrap(); turns += 1; g.ended = false; g.streak = 0; g.passes = 0;
                // the board the first round read: the stones placed, nothing captured yet
                let (b0, b1) = (m0 >= 0 && e.banned(&before.k, m0 as usize, 1), m1 >= 0 && e.banned(&before.k, m1 as usize, 2));
                e.place_joint(&mut before.k, &mut before.s, t, if b0 { -1 } else { m0 }, if b1 { -1 } else { m1 }, LEVEL9);
                let mut round = 0;
                for ev in &log {
                    if let Ev::Round { r, .. } = ev { round = *r; }
                    if let Ev::Cap { c, cells, how: 5, .. } = ev {
                        by5 += 1;
                        if round != 1 { continue; } // (a later round reads a board this test does not rebuild)
                        let o = 3 - *c; let mut found = false;
                        for &p in cells.iter() { for q in nbrs(n, p as usize) {
                            if before.k[q] != o { continue; }
                            let ch = chain(n, &before.k, q);
                            if ch.iter().all(|&x| nbrs(n, x).iter().all(|&y| before.k[y] != 0)) && ch.iter().any(|&x| before.s[x] as i32 == t) { found = true; }
                        } }
                        assert!(found, "a capture by 4.3 with no chain of the capturer, without a liberty, holding its stone of this turn (side {}, turn {})", n, t);
                    }
                }
            }
        }
    }
    assert!(by5 > 200, "captures by 4.3 seen: {} in {} turns", by5, turns);
}
fn nbrs(n: usize, i: usize) -> Vec<usize> { let (x, y) = (i % n, i / n); let mut v = Vec::new(); if x > 0 { v.push(i - 1); } if x + 1 < n { v.push(i + 1); } if y > 0 { v.push(i - n); } if y + 1 < n { v.push(i + n); } v }
fn chain(n: usize, k: &[i8], i: usize) -> Vec<usize> { let mut out = vec![i]; let mut u = 0; while u < out.len() { for q in nbrs(n, out[u]) { if k[q] == k[i] && !out.contains(&q) { out.push(q); } } u += 1; } out }
