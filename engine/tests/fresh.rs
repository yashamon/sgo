//! The plain capture leaving out the capturer's stone of this turn (rules::FRESH, the game's level 8): in 4.1 the black
//! stone placed this turn does not block the capture of a white group (likewise with the colors swapped).
//! 1. Mutual annihilation, 5x5: White A2, Black B2 C1. Black plays A1, White plays B1: each new stone takes the other's
//!    last liberty. At level 7 both stand (a standoff); at level 8 both are captured. In Go, Black first keeps B1, White
//!    first keeps A1.
//! 2. The puzzle "The last eye" at turn 34 (Black A7, White B7): at level 7 nothing is captured; at level 8 4.1 captures
//!    C7, and in the second round 4.3 captures A7 and B6; A5 turns white (decoherence): Go's order White first.
//! 3. The Ko defense stays: the red stone at the recapture point is no black stone; it still blocks.
//! 4. One move: a black stone placed with no liberty captures as before (by 4.1 now, by 4.3 at level 7).
use sgo_engine::rules::{Engine, Game, BAN, DECO, FRESH, NOC2, STAGE1, TRAPG};
use sgo_engine::fast::{Fast, Pos, SGame};

const LEVEL7: i32 = 4 | 16 | DECO | 128 | 256 | NOC2 | BAN | STAGE1 | TRAPG;
const LEVEL8: i32 = LEVEL7 | FRESH;

fn at(n: usize, c: &str) -> i32 { if c == "pass" { return -1; } let x = "ABCDEFGHJ".find(&c[..1]).unwrap(); let y: usize = c[1..].parse().unwrap(); ((y - 1) * n + x) as i32 }

fn setup(n: usize, b: &[&str], w: &[&str], r: &[&str]) -> Game {
    let mut g = Game::new(n * n);
    for (cs, k) in [(b, 1i8), (w, 2), (r, 3)] { for c in cs.iter() { let i = at(n, c) as usize; g.k[i] = k; g.s[i] = 1; } }
    g.next = 2; g
}

#[test]
fn mutual_annihilation() {
    for (place, gone) in [(LEVEL7, false), (LEVEL8, true)] {
        let mut e = Engine::new(5);
        let mut g = setup(5, &["B2", "C1"], &["A2"], &[]);
        e.turn(&mut g, at(5, "A1"), at(5, "B1"), place, false);
        let (a1, b1) = (g.k[at(5, "A1") as usize], g.k[at(5, "B1") as usize]);
        if gone { assert_eq!((a1, b1), (0, 0), "level 8: both captured"); } else { assert_eq!((a1, b1), (1, 2), "level 7: a standoff"); }
        assert_eq!((g.k[at(5, "A2") as usize], g.k[at(5, "B2") as usize], g.k[at(5, "C1") as usize]), (2, 1, 1), "the old stones stand");
        // the fast position (the searches' and the trainer's) plays it the same
        let g0 = setup(5, &["B2", "C1"], &["A2"], &[]);
        let mut f = Fast::new(5, place, false);
        let mut sg = SGame { p: Pos::from_display(&f.g, &g0.k, &g0.s), next: 2, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
        f.sgo_turn(60, &mut sg, at(5, "A1"), at(5, "B1"));
        assert_eq!(&sg.p.k[..25], &g.k[..25], "the fast position agrees");
    }
}

const LAST_EYE: &str = "A5 A5;B2 B4;F7 B5;E7 A4;E6 D6;F3 D5;G7 C4;E2 C6;G1 C5;G3 D4;C2 D7;F1 pass;B6 pass;F5 pass;A3 pass;G2 pass;E1 pass;C3 pass;F4 pass;E5 pass;E4 pass;D1 pass;A1 pass;G4 pass;G6 pass;F6 pass;G5 pass;B1 pass;E3 pass;C1 pass;D3 pass;B3 pass;C7 A6;A7 B7";

#[test]
fn the_last_eye() {
    for place in [LEVEL7, LEVEL8] {
        let mut e = Engine::new(7);
        let mut g = e.new_game();
        for mv in LAST_EYE.split(';') { let (a, b) = mv.split_once(' ').unwrap(); e.turn(&mut g, at(7, a), at(7, b), place, false); }
        let k = |c: &str| g.k[at(7, c) as usize];
        if place == LEVEL7 {
            assert_eq!((k("A7"), k("B7"), k("C7"), k("B6"), k("A5")), (1, 2, 1, 1, 3), "level 7: nothing captured");
        } else {
            assert_eq!((k("A7"), k("B7"), k("C7"), k("B6"), k("A6"), k("A5")), (0, 2, 0, 0, 2, 2),
                "level 8: C7 by 4.1, then A7 and B6 by 4.3; A5 turns white");
        }
    }
}

#[test]
fn the_ko_defense_stays() {
    let mut e = Engine::new(8);
    let mut g = setup(8, &["C6", "D5", "E6", "F6", "D7", "A7"], &["B3", "B6", "C7", "C8", "D8", "E7"], &[]);
    e.turn(&mut g, at(8, "F7"), at(8, "D6"), LEVEL8, false);
    assert_eq!(g.k[at(8, "D7") as usize], 0, "White's D6 captures D7");
    e.turn(&mut g, at(8, "D7"), at(8, "D7"), LEVEL8, false);
    assert_eq!(g.k[at(8, "D7") as usize], 3, "the conflict at the recapture point gives a red stone");
    assert_eq!(g.k[at(8, "D6") as usize], 2, "D6 stands: the red stone is no black stone of this turn, and it blocks");
}

#[test]
fn one_move_unchanged() {
    // the Ko capture alone: Black D7 into the Ko, no liberty, captures D6
    for place in [LEVEL7, LEVEL8] {
        let mut e = Engine::new(8);
        let mut g = setup(8, &["C6", "D5", "E6", "F6", "D7", "A7"], &["B3", "B6", "C7", "C8", "D8", "E7"], &[]);
        e.turn(&mut g, at(8, "F7"), at(8, "D6"), place, false);
        e.turn(&mut g, at(8, "D7"), -1, place, false);
        assert_eq!((g.k[at(8, "D7") as usize], g.k[at(8, "D6") as usize]), (1, 0), "Black's D7 captures D6");
    }
}
