//! The engine's checkmates against Lean's count (sgolean SgoCount: `mateB`, proved to certify a checkmate by
//! `mate_cert`). `mate_sheet` replays the sheet data/mate_sheet.txt: every position there is one where the engine's
//! count (without frozen zones and clusters, which SgoCount does not have yet) calls a checkmate by White; Lean
//! confirms each (TestMate.lean). `make_mate_sheet` (ignored; `cargo test --release --test mate_sheet -- --ignored`)
//! makes the sheet: games of the paper's Monte Carlo agent against itself under the site's rules on 5×5 to 7×7, every
//! position where the engine finds a checkmate, by either player (Black's taken with the colors exchanged).
use sgo_engine::fast::{Fast, SGame};
use sgo_engine::mt::Mt64;
use sgo_engine::rules::{cap_of, B, CLAUSE, DECO, NOC2, ORPHAN, PASS2, W};

/// The game's rules without the frozen zones and clusters of the count.
const PLACE: i32 = 4 | ORPHAN | CLAUSE | DECO | PASS2 | NOC2;

fn kinds_str(k: &[i8], nn: usize, swap: bool) -> String {
    k[..nn].iter().map(|&x| match (x, swap) { (1, false) | (2, true) => 'b', (2, false) | (1, true) => 'w', (3, _) => 'r', _ => '.' }).collect()
}

fn kinds_of(s: &str) -> Vec<i8> { s.chars().map(|c| match c { 'b' => 1, 'w' => 2, 'r' => 3, _ => 0 }).collect() }

/// The engine's count with White attacking, on the position of the kinds alone, every stamp 0 (the sheet keeps no
/// stamps: the count is checked on the position as Lean's test reads it, not with the stamps it had in its game).
fn white_mates(n: usize, kinds: &str) -> bool {
    let mut fa = Fast::new(n, PLACE, true);
    let k = kinds_of(kinds);
    let s = vec![0i16; n * n];
    let g = SGame { p: sgo_engine::fast::Pos::from_display(&fa.g, &k, &s), next: 1, prev_hash: !0u64, ended: false, ko_b: -1, ko_w: -1, passes: 0 };
    fa.mate_count(cap_of(n), &g, W, true, None).margin > 0
}

#[test]
fn mate_sheet() {
    let mut k = 0;
    for l in include_str!("data/mate_sheet.txt").lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = l.split('\t').collect();
        let n: usize = f[0].parse().unwrap();
        assert!(white_mates(n, f[1]), "the engine's count no longer calls this checkmate: {}", f[1]);
        k += 1;
    }
    assert!(k > 0);
}

#[test]
#[ignore]
fn make_mate_sheet() {
    let mut out = String::from("# Positions where the engine's count calls a checkmate by White (the side, the kinds . b w r). Made by the\n\
        # engine (tests/mate_sheet.rs make_mate_sheet): games of the paper's Monte Carlo agent (budget 16) against itself under the\n\
        # site's rules, without the count's frozen zones and clusters, on 5x5 to 7x7; a checkmate by Black is taken with the colors\n\
        # exchanged. Lean's count SgoCount.mateB confirms each (sgolean TestMate.lean, native_decide).\n");
    let mut seen = std::collections::HashSet::new();
    let mut rng = Mt64::new(20261204);
    for (n, games) in [(5usize, 60), (6, 40), (7, 30)] {
        let nn = n * n; let cap = cap_of(n);
        for _ in 0..games {
            let mut fa = Fast::new(n, PLACE, true);
            let mut g = SGame::new(nn);
            while !g.ended && g.next <= cap {
                let mb = fa.sgo_agent(cap, &g, B, 16, &mut rng); let mw = fa.sgo_agent(cap, &g, W, 16, &mut rng);
                fa.sgo_turn(cap, &mut g, mb, mw);
                if g.ended { break; }
                let mut mate = false;
                for c in [B, W] {
                    let r = fa.mate_count(cap, &g, c, true, None);
                    if r.margin > 0 {
                        mate = true;
                        let s = kinds_str(&g.p.k, nn, c == B);
                        if seen.insert((n, s.clone())) { assert!(white_mates(n, &s)); out.push_str(&format!("{}\t{}\n", n, s)); }
                    }
                }
                if mate { break; }
            }
        }
    }
    std::fs::write(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data/mate_sheet.txt"), out).unwrap();
}
