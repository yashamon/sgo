//! The single stage (rules::STAGE1, the game's level 6): a turn's captures read the turn itself as "this turn" only.
//! A 9x9 game of random play where a later stage acts: after turn 41 White's group G6 H6 G7 H7 G8 H8 J8 and Black's J6 J7
//! stand off, and Black's G9 H9 J9 (trapped since turn 39, next to the q-stone F9) blocks White's group as well. On turn
//! 42 Black's J4 captures J5; J6 J7 have a liberty again. Stage 2 (turn 41 read as "this turn") then captures White's
//! group: its last blocker, G9 H9 J9, is not trapped on turn 41. With a single stage it stays, as does G9 H9 J9.
use sgo_engine::rules::{Engine, Ev, Game, STAGE1};

const HIST: [(i32, i32); 42] = [(4, 44), (34, 40), (54, 1), (75, 11), (58, 22), (26, 70), (53, 66), (17, 55), (72, 69), (57, 51), (38, 65), (74, 16), (23, 12), (76, 37), (43, 32), (41, 8), (14, 0), (80, 29), (45, 10), (19, 5), (13, 25), (6, 31), (64, 60), (39, 56), (68, 21), (50, 47), (79, 18), (78, 20), (49, 71), (42, 28), (27, 27), (24, 46), (3, 48), (67, 36), (7, 30), (59, 63), (33, 54), (2, 39), (77, 77), (73, 61), (62, 52), (35, -1)];
const LEVEL5: i32 = 4 | 16 | 64 | 128 | 256 | 512 | 1024;
const WHITE: [usize; 7] = [51, 52, 60, 61, 69, 70, 71];

fn play(place: i32) -> (Game, Vec<Ev>) {
    let mut e = Engine::new(9); let mut g = Game::new(81); let mut last = Vec::new();
    for (j, &(a, b)) in HIST.iter().enumerate() { let l = e.turn(&mut g, a, b, if j + 1 == HIST.len() { place } else { LEVEL5 }, true).unwrap(); last = l; }
    (g, last)
}

#[test]
fn a_later_stage_acts_at_level_5_only() {
    let (g5, log5) = play(LEVEL5);
    assert!(WHITE.iter().all(|&i| g5.k[i] == 0), "level 5: stage 2 captures White's group");
    assert!(log5.iter().any(|ev| matches!(ev, Ev::Cap { st: 2, .. })), "a capture at stage 2: {:?}", log5);
    let (g6, log6) = play(LEVEL5 | STAGE1);
    assert!(WHITE.iter().all(|&i| g6.k[i] == 2), "one stage: White's group stays");
    assert!(log6.iter().all(|ev| !matches!(ev, Ev::Cap { st, .. } | Ev::Round { st, .. } if *st > 1)), "nothing after stage 1: {:?}", log6);
    assert_eq!(g6.k[44], 0, "J5 is captured all the same (stage 1)");
    assert!([78usize, 79, 80].iter().all(|&i| g6.k[i] == 1), "G9 H9 J9 stay");
}
