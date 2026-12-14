//! The turn cap (rule 6.3, with PASS2: rules::TURN_CAP): the game ends after turn 1000, counted as it stands; the
//! engine and the fast position alike. The paper's rules (without PASS2) have none.
use sgo_engine::fast::{Fast, SGame};
use sgo_engine::rules::{Engine, Ev, BAN, DECO, FRESH, MUTUAL, NOC2, PASS2, REDKO, STAGE1, TRAPG, TURN_CAP};

const LEVEL10: i32 = 4 | 16 | DECO | PASS2 | 256 | NOC2 | BAN | STAGE1 | TRAPG | FRESH | REDKO | MUTUAL; // (placeOf('D', 10) = 65492)

#[test]
fn the_game_ends_after_turn_1000() {
    assert_eq!(TURN_CAP, 1000); assert_eq!(LEVEL10, 65492);
    let mut e = Engine::new(5);
    let mut g = e.new_game();
    g.next = TURN_CAP - 1;
    e.turn(&mut g, 0, -1, LEVEL10, false);
    assert!(!g.ended, "turn 999 played: the game goes on");
    let log = e.turn(&mut g, 1, -1, LEVEL10, true).unwrap();
    assert!(g.ended, "turn 1000 played: the game is over");
    assert!(log.iter().any(|ev| matches!(ev, Ev::End { why: 3 })), "the end is the turn cap: {:?}", log);
    // the paper's rules: no cap
    let mut h = e.new_game();
    h.next = TURN_CAP;
    e.turn(&mut h, 0, -1, 4 | 16, false);
    assert!(!h.ended, "without PASS2 the game goes on");
    // the fast position (the trainer, the count's runs) ends there too, whatever its own cap
    let mut f = Fast::new(5, LEVEL10, true);
    let mut s = SGame::new(25);
    s.next = TURN_CAP - 1;
    f.sgo_turn(i32::MAX, &mut s, 0, -1);
    assert!(!s.ended);
    f.sgo_turn(i32::MAX, &mut s, 1, -1);
    assert!(s.ended, "the fast position: over after turn 1000");
}
