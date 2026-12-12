//! The suicidal capture on groups of trappers (rules::TRAPG, the game's level 7): in 4.3 the black stones and the red
//! stones next to a white group are read joined by adjacency, a group of trappers.
//! 1. On 5x5: White A1 B1 (and A3 B3 C2), a red stone at A2, Black C1. Black plays B2, taking the last liberty of A1 B1;
//!    B2 itself has none. At level 6 the red group A2 is trapped on this turn and blocks 4.3: nothing is captured. At
//!    level 7 A2 and B2 are one group of trappers, which holds B2, a black stone of this turn: 4.3 captures A1 B1, and
//!    A2 turns black.
//! 2. The Ko defense stays: the conflict at the recapture point gives a red stone that touches only white stones, a
//!    group of trappers on its own; it blocks 4.3 (the paper's Ko example, D7/D7).
use sgo_engine::rules::{Engine, Game, BAN, DECO, NOC2, STAGE1, TRAPG};

const LEVEL6: i32 = 4 | 16 | DECO | 128 | 256 | NOC2 | BAN | STAGE1;
const LEVEL7: i32 = LEVEL6 | TRAPG;

fn at(n: usize, c: &str) -> usize { let x = "ABCDEFGHJ".find(&c[..1]).unwrap(); let y: usize = c[1..].parse().unwrap(); (y - 1) * n + x }

fn setup(n: usize, b: &[&str], w: &[&str], r: &[&str]) -> Game {
    let mut g = Game::new(n * n);
    for (cs, k) in [(b, 1i8), (w, 2), (r, 3)] { for c in cs.iter() { let i = at(n, c); g.k[i] = k; g.s[i] = 1; } }
    g.next = 2; g
}

#[test]
fn a_group_of_trappers_captures() {
    for (place, captured) in [(LEVEL6, false), (LEVEL7, true)] {
        let mut e = Engine::new(5);
        let mut g = setup(5, &["C1"], &["A1", "B1", "A3", "B3", "C2"], &["A2"]);
        e.turn(&mut g, at(5, "B2") as i32, -1, place, false);
        let gone = g.k[at(5, "A1")] == 0 && g.k[at(5, "B1")] == 0;
        assert_eq!(gone, captured, "level {}: A1 B1 captured {}", if place == LEVEL7 { 7 } else { 6 }, captured);
        assert_eq!(g.k[at(5, "A2")], if captured { 1 } else { 3 }, "A2 black at level 7, red at level 6");
        assert_eq!(g.k[at(5, "B2")], 1, "B2 stands");
    }
}

#[test]
fn the_ko_defense_stays() {
    let mut e = Engine::new(8);
    let mut g = setup(8, &["C6", "D5", "E6", "F6", "D7", "A7"], &["B3", "B6", "C7", "C8", "D8", "E7"], &[]);
    e.turn(&mut g, at(8, "F7") as i32, at(8, "D6") as i32, LEVEL7, false);
    assert_eq!(g.k[at(8, "D7")], 0, "White's D6 captures D7");
    e.turn(&mut g, at(8, "D7") as i32, at(8, "D7") as i32, LEVEL7, false);
    assert_eq!(g.k[at(8, "D7")], 3, "the conflict at the recapture point gives a red stone");
    assert_eq!(g.k[at(8, "D6")], 2, "D6 stands: the red stone, a group of trappers on its own, blocks 4.3");
}
