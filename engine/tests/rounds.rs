//! The rounds of the capture resolution (rule 4.6 of the sheet) in the turn's record: each round that captures is
//! marked (Ev::Round) before its captures. The example of the sheet's 4.6 (5x5): after B5/C5, pass/B4, pass/A3, the turn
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
