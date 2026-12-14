//! The engine against the sheets that Lean checks (sgolean TestsD.lean and TestSerial.lean: Lean's resolveTurn and
//! sgoEv pass them): 1,722 display resolutions on 3x3 and 240 games on 3x3 and 5x5 under the paper's rules (rule D), through the
//! display rules (`rules`) and the fast position. And the sheet of the game's turn (rule D without Condition 2, the
//! suicide clause, the decoherence; sgolean TestSite.lean: SgoSite.resolveTurnSite replays it): 748 games, made by
//! `make_site_games`. And the alive sets of the checkmate count against Lean's largest alive set (sgolean
//! TestAlive.lean: SgoAliveG.aliveG): 222 positions.
use sgo_engine::rng::Rng;
use sgo_engine::rules::{ConflictWhy, Engine, Ev, Game, B, BAN, CLAUSE, DECO, FRESH, MUTUAL, NOC2, REDKO, STAGE1, TRAPG, W};

const PLACE: i32 = 4 | 16; // rule D: rule (2) of the placement rule, the extra route of def_captured
/// The game's turn with the suicide clause: rule D without Condition 2, the plain capture leaving out the capturer's
/// stone of this turn, red stones blocking the plain and the suicidal capture by the Ko clause alone, the capture at a conflict, the suicide
/// clause, the decoherence (the capture rule of level 10 under the clause of the levels before the ban).
const SITE: i32 = PLACE | CLAUSE | DECO | NOC2 | TRAPG | FRESH | REDKO | MUTUAL;

fn kind(c: char) -> i8 { match c { 'b' => 1, 'w' => 2, 'r' => 3, _ => 0 } }

fn disp_rows() -> Vec<(Vec<i8>, Vec<i16>, i32, i32, i32, Vec<i8>, Vec<i16>)> {
    include_str!("data/lean_disp.txt").lines().filter(|l| !l.starts_with('#')).map(|l| {
        let f: Vec<&str> = l.split(' ').collect();
        let ks = |s: &str| s.chars().map(kind).collect::<Vec<i8>>();
        let ss = |s: &str| s.chars().map(|c| c.to_digit(10).unwrap() as i16).collect::<Vec<i16>>();
        let mv = |s: &str| { let a: i32 = s.parse().unwrap(); if a >= 9 { -1 } else { a } };
        (ks(f[0]), ss(f[1]), f[2].parse().unwrap(), mv(f[3]), mv(f[4]), ks(f[5]), ss(f[6]))
    }).collect()
}

#[test]
fn display_vectors() {
    let mut e = Engine::new(3); let rows = disp_rows(); assert_eq!(rows.len(), 1722);
    for (j, (k0, s0, t, m0, m1, ek, es)) in rows.iter().enumerate() {
        let (mut k, mut s) = (k0.clone(), s0.clone());
        e.resolve_turn(&mut k, &mut s, *t, *m0, *m1, PLACE);
        for i in 0..9 { if k[i] == 0 { s[i] = 0; } }
        assert_eq!((&k, &s), (ek, es), "vector {} (the display rules)", j + 1);
                {
            use sgo_engine::fast::{Fast, Pos};
            let mut f = Fast::new(3, PLACE, true);
            let mut p = Pos::from_display(&f.g, k0, s0);
            f.resolve_turn(&mut p, *t, *m0, *m1);
            assert_eq!((&p.k[..9], &p.s[..9]), (&ek[..], &es[..]), "vector {} (the fast position)", j + 1);
        }
    }
}

fn replay(sheet: &str, place: i32, check_fin: bool) -> usize {
    let mut turns = 0;
    for l in sheet.lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = l.split('\t').collect();
        let mv = |s: &str| if s == "p" { -1 } else { s.parse::<i32>().unwrap() };
        let moves: Vec<(i32, i32)> = f[1].split(';').map(|p| { let (a, b) = p.split_once(':').unwrap(); (mv(a), mv(b)) }).collect();
        let disps: Vec<&str> = f[2].split('|').collect();
        let n: usize = f[0].parse().unwrap(); let nn = n * n;
        let mut e = Engine::new(n); let mut g: Game = e.new_game();
                let (mut fa, mut h) = (sgo_engine::fast::Fast::new(n, place, true), sgo_engine::fast::SGame::new(nn));
        for (u, &(m0, m1)) in moves.iter().enumerate() {
            e.turn(&mut g, m0, m1, place, false);
            let enc: Vec<String> = (0..nn).map(|i| if g.k[i] == 0 { ".".to_string() } else { format!("{}{}", ['.', 'b', 'w', 'r'][g.k[i] as usize], g.s[i]) }).collect();
            assert_eq!(enc.join(","), disps[u], "{} turn {}", f[1], u + 1);
            if check_fin { assert_eq!(f[3].as_bytes()[u] == b'1', m0 < 0 && m1 < 0, "the formal finality: a double pass"); }
                        { fa.sgo_turn(1000, &mut h, m0, m1); assert_eq!((&h.p.k[..nn], &h.p.s[..nn]), (&g.k[..], &g.s[..]), "the fast position, {} turn {}", f[1], u + 1); }
            turns += 1;
        }
    }
    turns
}

fn enc(g: &Game) -> String {
    (0..g.k.len()).map(|i| if g.k[i] == 0 { ".".to_string() } else { format!("{}{}", ['.', 'b', 'w', 'r'][g.k[i] as usize], g.s[i]) })
        .collect::<Vec<String>>().join(",")
}

#[test]
fn site_games() { assert_eq!(replay(include_str!("data/site_games.txt"), SITE, false), SITE_TURNS); }
const SITE_TURNS: usize = 32399;

/// Makes data/site_games.txt (ignored; `cargo test --release --test lean_sheets -- --ignored make_site_games`): games
/// on 3x3, 4x4 and 5x5, each player on a random empty point (one time in ten a pass), White on Black's point two times
/// in five; to the end of the game, or 4 n² turns.
#[test]
#[ignore]
fn make_site_games() {
    let mut rng = Rng::new(20261209);
    let (mut out, mut turns, mut confl, mut clause, mut deco, mut c2) = (String::new(), 0, 0, 0, 0, 0);
    for (n, count) in [(3usize, 187), (4, 249), (5, 312)] {
        let nn = n * n;
        let mut e = Engine::new(n);
        for _ in 0..count {
            let mut g = e.new_game();
            let (mut mv, mut ds) = (Vec::new(), Vec::new());
            loop {
                let emp: Vec<i32> = (0..nn).filter(|&i| g.k[i] == 0).map(|i| i as i32).collect();
                let pick = |rng: &mut Rng| if emp.is_empty() || rng.below(10) == 0 { -1 } else { emp[rng.below(emp.len() as u32) as usize] };
                let m0 = pick(&mut rng);
                let m1 = if m0 >= 0 && rng.below(5) < 2 { m0 } else { pick(&mut rng) };
                // the turn under the paper's Condition 2, for the count of turns the game's rule changes
                let mut h = g.clone();
                e.turn(&mut h, m0, m1, SITE & !NOC2, false);
                let log = e.turn(&mut g, m0, m1, SITE, true).unwrap();
                if h.k != g.k || h.s != g.s { c2 += 1; }
                for ev in &log {
                    match ev {
                        Ev::Conflict { why, .. } => { confl += 1; if *why == ConflictWhy::Clause { clause += 1; } }
                        Ev::Q { st: 0, .. } => deco += 1,
                        _ => {}
                    }
                }
                let f = |m: i32| if m < 0 { "p".to_string() } else { m.to_string() };
                mv.push(format!("{}:{}", f(m0), f(m1)));
                ds.push(enc(&g));
                turns += 1;
                if g.ended || mv.len() >= 4 * nn { break; }
            }
            out += &format!("{}\t{}\t{}\n", n, mv.join(";"), ds.join("|"));
        }
    }
    let th = |x: usize| { let s = x.to_string(); let b = s.as_bytes(); let mut o = String::new();
        for (i, c) in b.iter().enumerate() { if i > 0 && (b.len() - i) % 3 == 0 { o.push(','); } o.push(*c as char); } o };
    let head = format!("# Games under the game's turn (rule D without Condition 2, the plain capture leaving out the capturer's stone of\n\
        # this turn, red stones blocking the plain and the suicidal capture by the Ko clause alone, the capture at a conflict, the suicide clause, the decoherence): the side; moves Black:White, p = pass; the display after each turn, kinds with stamps. Made by this engine (make_site_games);\n\
        # Lean's resolveTurnSite replays all 748 (sgolean TestSite.lean, theorem site_sheet, native_decide). {} turns, {}\n\
        # conflicts; the clause acts {} times, the decoherence turns {} q-stones; on {} turns the paper's Condition 2 would\n\
        # resolve otherwise.\n", th(turns), th(confl), th(clause), th(deco), th(c2));
    std::fs::write("tests/data/site_games.txt", head + &out).unwrap();
    eprintln!("{} turns, {} conflicts, clause {}, decoherence {}, Condition 2 differs on {}", turns, confl, clause, deco, c2);
}

/// The game's turn of level 10: rule D without Condition 2, the ban on suicide, the single stage, the plain capture
/// leaving out the capturer's stone of this turn, red stones blocking the plain and the suicidal capture by the Ko clause alone (and the suicidal capture on
/// the groups of the other color, no groups of trappers), the capture at a conflict, the decoherence.
const SITE1: i32 = PLACE | DECO | NOC2 | BAN | STAGE1 | TRAPG | FRESH | REDKO | MUTUAL;

#[test]
fn site1_games() { assert_eq!(replay(include_str!("data/site1_games.txt"), SITE1, false), SITE1_TURNS); }
const SITE1_TURNS: usize = 22395;

/// Makes data/site1_games.txt (ignored; `cargo test --release --test lean_sheets -- --ignored make_site1_games`): games
/// under the game's level 10 on 3x3, 4x4 and 5x5, as make_site_games, each move a legal one (no suicide, rule 1.5: Lean
/// SgoBan.resolveTurnSite1_ban); counted, the turns where level 9 (no capture at a conflict) would resolve otherwise.
#[test]
#[ignore]
fn make_site1_games() {
    let mut rng = Rng::new(20261211);
    let (mut out, mut turns, mut confl, mut deco, mut st2) = (String::new(), 0, 0, 0, 0);
    for (n, count) in [(3usize, 187), (4, 249), (5, 312)] {
        let nn = n * n;
        let mut e = Engine::new(n);
        for _ in 0..count {
            let mut g = e.new_game();
            let (mut mv, mut ds) = (Vec::new(), Vec::new());
            loop {
                let legal = |e: &mut Engine, k: &[i8], c: i8| -> Vec<i32> { (0..nn).filter(|&i| k[i] == 0 && !e.banned(k, i, c)).map(|i| i as i32).collect() };
                let (lb, lw) = (legal(&mut e, &g.k, B), legal(&mut e, &g.k, W));
                let pick = |rng: &mut Rng, l: &Vec<i32>| if l.is_empty() || rng.below(10) == 0 { -1 } else { l[rng.below(l.len() as u32) as usize] };
                let m0 = pick(&mut rng, &lb);
                let m1 = if m0 >= 0 && lw.contains(&m0) && rng.below(5) < 2 { m0 } else { pick(&mut rng, &lw) };
                // the turn of level 9, for the count of turns the capture at a conflict changes
                let mut h = g.clone();
                e.turn(&mut h, m0, m1, SITE1 & !MUTUAL, false);
                let log = e.turn(&mut g, m0, m1, SITE1, true).unwrap();
                if h.k != g.k || h.s != g.s { st2 += 1; }
                for ev in &log {
                    match ev {
                        Ev::Conflict { .. } => confl += 1,
                        Ev::Q { st: 0, .. } => deco += 1,
                        _ => {}
                    }
                }
                let f = |m: i32| if m < 0 { "p".to_string() } else { m.to_string() };
                mv.push(format!("{}:{}", f(m0), f(m1)));
                ds.push(enc(&g));
                turns += 1;
                if g.ended || mv.len() >= 4 * nn { break; }
            }
            out += &format!("{}\t{}\t{}\n", n, mv.join(";"), ds.join("|"));
        }
    }
    let th = |x: usize| { let s = x.to_string(); let b = s.as_bytes(); let mut o = String::new();
        for (i, c) in b.iter().enumerate() { if i > 0 && (b.len() - i) % 3 == 0 { o.push(','); } o.push(*c as char); } o };
    let head = format!("# Games under the game's turn of level 10 (rule D without Condition 2, the ban on suicide, the single stage, the\n\
        # plain capture leaving out the capturer's stone of this turn, red stones blocking the plain and the suicidal capture by the Ko clause\n\
        # alone, the capture at a conflict, the decoherence): the side; moves Black:White, p = pass, every move legal; the display after each turn, kinds with\n\
        # stamps. Made by this engine (make_site1_games); Lean's resolveTurnSite1 replays all 748 (sgolean TestSite1.lean,\n\
        # theorem site1_sheet, native_decide). {} turns, {} conflicts; the decoherence turns {} q-stones; on {} turns\n\
        # level 9 would resolve otherwise.\n", th(turns), th(confl), th(deco), th(st2));
    std::fs::write("tests/data/site1_games.txt", head + &out).unwrap();
    eprintln!("{} turns, {} conflicts, decoherence {}, level 9 differs on {}", turns, confl, deco, st2);
}

#[test]
fn games() { assert_eq!(replay(include_str!("data/lean_serial.txt"), PLACE, true), 1917); }

#[test]
fn alive_sets() {
    let mut k = 0;
    for l in include_str!("data/alive_sheet.txt").lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = l.split('\t').collect();
        let n: usize = f[0].parse().unwrap();
        let kinds: Vec<i8> = f[1].chars().map(kind).collect();
        let fa = sgo_engine::fast::Fast::new(n, PLACE | 32 | 64, true);
        for (c, want) in [(1i8, f[2]), (2i8, f[3])] {
            let mut s = Vec::new(); fa.alive_set(&kinds, c, &mut s);
            let got: String = s.iter().map(|&x| if x != 0 { '1' } else { '0' }).collect();
            assert_eq!(got, want, "{} color {}", f[1], c);
        }
        k += 1;
    }
    assert_eq!(k, 222);
}
