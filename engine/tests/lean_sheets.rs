//! The engine against the sheets that Lean checks (sgolean TestsD.lean and TestSerial.lean: Lean's resolveTurn and
//! sgoEv pass them): 1,722 display resolutions on 3x3 and 240 games on 3x3 and 5x5 under the paper's rules (rule D), through the
//! display rules (`rules`) and, with the feature `trainer`, the fast position. And the sheet of the site's rules (the
//! suicide clause, the decoherence; sgolean TestSite.lean: SgoSite.resolveTurnSite replays it): 748 games. And, with the
//! feature `trainer`, the alive sets of the checkmate count against Lean's largest alive set (sgolean TestAlive.lean:
//! SgoAliveG.aliveG): 222 positions.
use sgo_engine::rules::{Engine, Game};

const PLACE: i32 = 4 | 16; // rule D: rule (2) of the placement rule, the extra route of def_captured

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
        #[cfg(feature = "trainer")]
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
        #[cfg(feature = "trainer")]
        let (mut fa, mut h) = (sgo_engine::fast::Fast::new(n, place, true), sgo_engine::fast::SGame::new(nn));
        for (u, &(m0, m1)) in moves.iter().enumerate() {
            e.turn(&mut g, m0, m1, place, false);
            let enc: Vec<String> = (0..nn).map(|i| if g.k[i] == 0 { ".".to_string() } else { format!("{}{}", ['.', 'b', 'w', 'r'][g.k[i] as usize], g.s[i]) }).collect();
            assert_eq!(enc.join(","), disps[u], "{} turn {}", f[1], u + 1);
            if check_fin { assert_eq!(f[3].as_bytes()[u] == b'1', m0 < 0 && m1 < 0, "the formal finality: a double pass"); }
            #[cfg(feature = "trainer")]
            { fa.sgo_turn(1000, &mut h, m0, m1); assert_eq!((&h.p.k[..nn], &h.p.s[..nn]), (&g.k[..], &g.s[..]), "the fast position, {} turn {}", f[1], u + 1); }
            turns += 1;
        }
    }
    turns
}

#[test]
fn site_games() { assert_eq!(replay(include_str!("data/site_games.txt"), PLACE | 32 | 64, false), 12969); }

#[test]
fn games() { assert_eq!(replay(include_str!("data/lean_serial.txt"), PLACE, true), 1917); }

#[cfg(feature = "trainer")]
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
