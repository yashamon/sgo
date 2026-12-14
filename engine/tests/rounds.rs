//! The rounds of the capture resolution (rule 4.5 of the sheet) in the turn's record: each round that captures is
//! marked (Ev::Round) before its captures. The sheet's example of 4.5 up to level 6 (5x5, played here at level 5): after B5/C5, pass/B4, pass/A3, the turn
//! A4/A5 captures B5 in round 1 (4.3) and A4 in round 2 (4.1): with B5 gone, A5 has a liberty again.
use sgo_engine::rules::{Engine, Ev, Game, B};

fn pt(c: &str) -> i32 { if c == "pass" { return -1; } let b = c.as_bytes(); ((b[1] - b'1') as i32) * 5 + (b[0] - b'A') as i32 }

#[test]
fn a_second_round() {
    let place = 4 | 16 | 64 | 128 | 256 | 512 | 1024; // the game's level 5
    let mut e = Engine::new(5); let mut g = Game::new(25); let mut last = None;
    for (a, b) in [("B5", "C5"), ("pass", "B4"), ("pass", "A3"), ("A4", "A5")] { last = e.turn(&mut g, pt(a), pt(b), place, true); }
    let log = last.unwrap();
    let marks: Vec<String> = log.iter().filter_map(|ev| match ev {
        Ev::Round { st, r } => Some(format!("R{}.{}", st, r)),
        Ev::Cap { c, cells, how, .. } => Some(format!("{}{}:{}", if *c == B { "B" } else { "W" }, cells[0], how)),
        _ => None }).collect();
    assert_eq!(marks, vec!["R1.1", "B21:5", "R1.2", "B15:3"], "{:?}", marks);
    assert_eq!(g.k[20], 2, "White keeps A5");
}

/// The example under the sheet's 4.5 (4x4; here at the game's level 8): after B4/C4, D2/D4, pass/B3, pass/C2, pass/D1,
/// the turn C3/D3 captures D2 in round 1 and C3 in round 2, both by the plain capture (4.1a): with D2 gone, C4 has a liberty again.
#[test]
fn a_second_round_at_level_8() {
    let pt4 = |c: &str| -> i32 { if c == "pass" { return -1; } let b = c.as_bytes(); ((b[1] - b'1') as i32) * 4 + (b[0] - b'A') as i32 };
    let place = 4 | 16 | 64 | 128 | 256 | 512 | 1024 | 2048 | 4096 | 8192;
    let mut e = Engine::new(4); let mut g = Game::new(16); let mut last = None;
    for (a, b) in [("B4", "C4"), ("D2", "D4"), ("pass", "B3"), ("pass", "C2"), ("pass", "D1"), ("C3", "D3")] { last = e.turn(&mut g, pt4(a), pt4(b), place, true); }
    let marks: Vec<String> = last.unwrap().iter().filter_map(|ev| match ev {
        Ev::Round { st, r } => Some(format!("R{}.{}", st, r)),
        Ev::Cap { c, cells, how, .. } => Some(format!("{}{}:{}", if *c == B { "B" } else { "W" }, cells[0], how)),
        _ => None }).collect();
    assert_eq!(marks, vec!["R1.1", "B7:3", "R1.2", "B10:3"], "{:?}", marks);
    assert_eq!((g.k[pt4("D3") as usize], g.k[pt4("C4") as usize]), (2, 2), "White keeps D3 and C4");
}

#[test]
fn one_round_one_mark() {
    // a plain capture: one round, one mark
    let place = 4 | 16 | 64 | 128 | 256 | 512 | 1024;
    let mut e = Engine::new(5); let mut g = Game::new(25); let mut last = None;
    for (a, b) in [("B3", "C3"), ("C4", "pass"), ("D3", "pass"), ("C2", "pass")] { last = e.turn(&mut g, pt(a), pt(b), place, true); }
    let log = last.unwrap();
    assert_eq!(log.iter().filter(|ev| matches!(ev, Ev::Round { .. })).count(), 1);
    assert!(matches!(log.iter().find(|ev| matches!(ev, Ev::Round { .. })), Some(Ev::Round { st: 1, r: 1 })));
}
