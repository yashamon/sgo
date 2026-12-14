//! The engine's test traces: a fixed random procedure printing every state, record and number. The same procedure
//! runs on the built WebAssembly module through the page's binding (test/lock.cjs); the two outputs must be equal
//! byte for byte, and equal to the stored hashes (test/golden.txt), which were taken when the traces also equalled
//! those of the JavaScript engine the app first ran on. `sgo_lock rules|site|play|search|exp [scale] [hash]`.

use sgo_engine::play::{pick, Mc};
use sgo_engine::rng::Rng;
use sgo_engine::rules::{ConflictWhy, Engine, Ev, Game, WhyNot, B, W};
use sgo_engine::search::{Search, NF};
use std::fmt::Write as _;
use std::io::Write as _;

fn cells(v: &[i16]) -> String { v.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",") }
fn log_text(log: &[Ev]) -> String {
    let mut o = String::new();
    for ev in log {
        match ev {
            Ev::Conflict { i, k, why } => { let w = match why { ConflictWhy::RuleB => "B", ConflictWhy::Trap => "trap", ConflictWhy::One => "one", ConflictWhy::Q => "q", ConflictWhy::Both => "both", ConflictWhy::None => "none", ConflictWhy::Clause => "clause" }; write!(o, " C:{}:{}:{}", i, k, w).unwrap(); }
            Ev::Cap { st, t, c, cells: cs, how } => write!(o, " X:{}:{}:{}:{}:{}", st, t, c, how, cells(cs)).unwrap(),
            Ev::Q { st, i, k } => write!(o, " Q:{}:{}:{}", st, i, k).unwrap(),
            Ev::Stand { c, cells: cs, why } => match why {
                WhyNot::C2 { q, o: oc, oc: occ } => write!(o, " S:{}:{}:c2:{}:{}:{}", c, cells(cs), q, oc, cells(occ)).unwrap(),
                WhyNot::Block { by, f5 } => write!(o, " S:{}:{}:block:{}:{}", c, cells(cs), ["", "fresh", "nofresh"][*f5 as usize], cells(by)).unwrap(),
            },
            Ev::Left { c, cells: cs } => write!(o, " L:{}:{}", c, cells(cs)).unwrap(),
            Ev::End { why } => write!(o, " E:{}", ["pass", "still", "full", "cap"][*why as usize]).unwrap(),
            Ev::Round { .. } => {} // (where a round begins: not in the trace)
        }
    }
    o
}
fn kstr(k: &[i8]) -> String { k.iter().map(|x| (b'0' + *x as u8) as char).collect() }
fn sstr(s: &[i16]) -> String { s.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",") }
fn f32bits(v: &[f32]) -> String { v.iter().map(|x| format!("{:08x}", x.to_bits())).collect::<Vec<_>>().join("") }
fn f64bits(x: f64) -> String { format!("{:016x}", x.to_bits()) }

const RULES: [(usize, i32, u32); 12] = [(3, 20, 30), (4, 3, 20), (5, 20, 40), (5, 4, 30), (5, 1, 30), (7, 20, 20), (7, 1, 10), (9, 20, 20), (9, 4, 10), (9, 1, 10), (13, 20, 4), (19, 20, 1)];
/// The site's rules (116: the suicide clause and the decoherence too; not the paper's; 244: and the ending by two double
/// passes, with passes more often; 1012: level 4, with the frozen zones and the simplified captures; 2004: level 5, the
/// ban on suicide in place of the clause; 32724: level 9, with the single stage, the groups of trappers, the new stone
/// not blocking and the Ko clause; 65492: level 10, the game's rules now, the capture at a conflict), traced by this
/// engine alone. (Levels 6 to 8 lie between 2004 and 32724; their flags are traced on the way to 9 and 10 natively,
/// tests/fast.rs and tests/lean_sheets.rs.)
const SITE: [(usize, i32, u32); 14] = [(5, 116, 60), (7, 116, 30), (9, 116, 30), (13, 116, 6), (5, 244, 40), (9, 244, 12), (5, 1012, 40), (9, 1012, 12), (5, 2004, 40), (9, 2004, 12), (5, 32724, 40), (9, 32724, 12), (5, 65492, 40), (9, 65492, 12)];

fn rules(out: &mut impl std::io::Write, scale: u32, configs: &[(usize, i32, u32)]) {
    for &(n, place, games) in configs {
        let mut e = Engine::new(n);
        let mut terr = vec![0i8; n * n];
        for game in 0..games * scale {
            let mut rng = Rng::new(1000 * n as u32 + place as u32 * 7 + game + 1);
            let mut g = e.new_game();
            while !g.ended {
                let emp: Vec<i32> = (0..n * n).filter(|&i| g.k[i] == 0).map(|i| i as i32).collect();
                let pr = if place & 128 != 0 { 6 } else { 30 };
                let pickmove = |rng: &mut Rng| -> i32 { if emp.is_empty() || rng.below(pr) == 0 { -1 } else { emp[rng.below(emp.len() as u32) as usize] } };
                let m0 = pickmove(&mut rng);
                let same = rng.below(5) == 0;
                let m1 = if same { m0 } else { pickmove(&mut rng) };
                let t = g.next;
                let log = e.turn(&mut g, m0, m1, place, true).unwrap();
                let margin = e.margin(&g.k);
                e.territory(&g.k, &mut terr);
                writeln!(out, "T {} {} {} {} {} {} K={} S={} {} {} {} m={} t={} LOG={}", n, place, game, t, m0, m1, kstr(&g.k), sstr(&g.s), g.next, g.streak, g.ended as u8, margin, kstr(&terr), log_text(&log)).unwrap();
            }
        }
    }
}

fn play(out: &mut impl std::io::Write, scale: u32) {
    let configs: [(usize, i32, u32); 8] = [(5, 20, 30), (5, 1, 10), (7, 20, 12), (9, 20, 12), (9, 4, 6), (9, 1, 6), (13, 20, 2), (4, 20, 10)];
    for (n, place, cases) in configs {
        let mut e = Engine::new(n);
        for case in 0..cases * scale {
            let mut rng = Rng::new(77000 + 100 * n as u32 + place as u32 + 13 * case);
            let mut g = e.new_game();
            let depth = rng.below(3 * n as u32);
            for _ in 0..depth { if g.ended { break; } let m0 = e.random_move(&g.k, B, &mut rng); let m1 = e.random_move(&g.k, W, &mut rng); e.turn(&mut g, m0, m1, place, false); }
            writeln!(out, "P {} {} {} d={} K={} next={} ended={}", n, place, case, depth, kstr(&g.k), g.next, g.ended as u8).unwrap();
            let (pb, pw) = (e.policy_moves(&g.k, B), e.policy_moves(&g.k, W));
            writeln!(out, " pol B={:?} W={:?}", pb, pw).unwrap();
            let mut draws = Vec::new();
            for _ in 0..4 { draws.push(e.random_move(&g.k, B, &mut rng)); draws.push(e.random_move(&g.k, W, &mut rng)); }
            writeln!(out, " rnd {:?}", draws).unwrap();
            if g.ended { continue; }
            let po: Vec<i32> = (0..3).map(|_| e.playout(&g, place, &mut rng)).collect();
            writeln!(out, " playout {:?}", po).unwrap();
            let mut r2 = Rng::new(900 + case);
            let own = e.ownership(&g, place, &mut r2, 12);
            writeln!(out, " own {}", f32bits(&own)).unwrap();
            for (c, budget, chunk) in [(B, 0, 1), (W, 0, 1), (B, 2, 3), (W, 3, 7), (B, 5, 1000)] {
                let mut mc = Mc::begin(&mut e, &g, c, budget, place, &mut rng);
                while !mc.finished { mc.step(&mut e, &mut rng, chunk); }
                writeln!(out, " mc c={} b={} -> {} ({} playouts)", c, budget, mc.result, mc.done).unwrap();
            }
            // pick: from the ownership values made into a distribution
            let mut pol: Vec<f32> = own.iter().map(|x| (x.abs() as f64 + 0.01) as f32).collect(); pol.push(0.05);
            let tot: f64 = pol.iter().map(|x| *x as f64).sum();
            for v in pol.iter_mut() { *v = (*v as f64 / tot) as f32; }
            let picks: Vec<usize> = vec![pick(&pol, false, &mut rng), pick(&pol, true, &mut rng), pick(&pol, true, &mut rng)];
            writeln!(out, " pick {:?} rng={}", picks, rng.next()).unwrap();
        }
    }
}

// a stand-in net: the same integer arithmetic on both sides
fn stub(xs: &[f32], k: usize, n: usize, logits: &mut [f32], values: &mut [f32]) {
    let (f, na) = (NF * n, n + 1);
    for j in 0..k {
        let mut h: u32 = 2166136261;
        for i in 0..f { let w = xs[j * f + i].to_bits(); if w != 0 { h = (h ^ (i as u32).wrapping_mul(40503).wrapping_add(w)).wrapping_mul(16777619); } }
        for c in 0..2u32 { for a in 0..na as u32 {
            let mut u = (h ^ (c * 131 + a + 1)).wrapping_mul(2246822519); u ^= u >> 15;
            logits[j * 2 * na + c as usize * na + a as usize] = (((u % 2001) as f64 - 1000.0) / 250.0) as f32;
        } }
        values[j] = (((h % 2001) as f64 - 1000.0) / 1000.0) as f32;
    }
}

fn search(out: &mut impl std::io::Write, scale: u32) {
    let (n, place) = (9usize, 20);
    let mut e = Engine::new(n);
    let na = n * n + 1;
    for case in 0..10 * scale {
        let mut rng = Rng::new(31000 + 17 * case);
        let mut g: Game = e.new_game();
        let depth = rng.below(60);
        for _ in 0..depth { if g.ended { break; } let m0 = e.random_move(&g.k, B, &mut rng); let m1 = e.random_move(&g.k, W, &mut rng); e.turn(&mut g, m0, m1, place, false); }
        let sims = [40, 96, 200][(case % 3) as usize];
        let batch = [8usize, 12, 16, 5][(case % 4) as usize];
        let mut s = Search::new(&mut e, &g, place, sims, batch);
        if case % 5 == 3 { let pm = e.policy_moves(&g.k, B); s.force_c = (case % 2) as i32; s.force_a = if pm.is_empty() { (n * n) as i32 } else { pm[pm.len() / 2] }; }
        let mut xs = vec![0f32; batch * NF * n * n];
        let (mut lg, mut vl) = (vec![0f32; batch * 2 * na], vec![0f32; batch]);
        let mut rounds = 0;
        while !s.finished() {
            let k = s.collect(&mut e, &mut rng, &mut xs);
            if k > 0 { stub(&xs, k, n * n, &mut lg, &mut vl); s.apply(&e, &lg, &vl); rounds += 1; }
        }
        let r = s.result(&e);
        let w0: String = r.w0.iter().map(|x| f64bits(*x)).collect();
        let w1: String = r.w1.iter().map(|x| f64bits(*x)).collect();
        writeln!(out, "S {} d={} sims={} batch={} force={},{} K={} rounds={} value={} polB={} polW={} legal={:?} N0={:?} N1={:?} W0={} W1={} rng={}",
            case, depth, sims, batch, s.force_c, s.force_a, kstr(&g.k), rounds, f64bits(r.value), f32bits(&r.pol_b), f32bits(&r.pol_w), r.legal, r.n0, r.n1, w0, w1, rng.next()).unwrap();
    }
}

// the exponential: a hash of the bits of its results on fixed inputs (equal to the V8 engine's Math.exp on all of them)
fn exps(out: &mut impl std::io::Write, scale: u32) {
    let mut rng = Rng::new(20261129);
    let mut h: u64 = 0xcbf29ce484222325;
    let count = 2_000_000 * scale as usize;
    for i in 0..count {
        let u = rng.unit();
        let x = match i % 4 { 0 => -50.0 * u, 1 => (u - 0.5) * 1500.0, 2 => (u - 0.5) * 4.0, _ => (u - 0.5) * 1e-6 };
        let b = sgo_engine::search::exp(x).to_bits();
        h = (h ^ (b >> 32)).wrapping_mul(0x100000001b3); h = (h ^ (b & 0xffff_ffff)).wrapping_mul(0x100000001b3);
    }
    writeln!(out, "exp {} values {:016x}", count, h).unwrap();
}

// with `hash`, the trace's line count and a hash of its bytes are printed instead of the trace
struct Hashing<W: std::io::Write> { inner: W, on: bool, h1: u32, h2: u32, lines: u64 }
impl<W: std::io::Write> std::io::Write for Hashing<W> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if !self.on { return self.inner.write(buf); }
        for &b in buf { self.h1 = (self.h1 ^ b as u32).wrapping_mul(16777619); self.h2 = (self.h2 ^ b as u32).wrapping_mul(16777619); if b == b'\n' { self.lines += 1; } }
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> { self.inner.flush() }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let part = args.get(1).map(|s| s.as_str()).unwrap_or("rules");
    let scale: u32 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(1);
    let stdout = std::io::stdout();
    let mut out = Hashing { inner: std::io::BufWriter::new(stdout.lock()), on: args.iter().any(|a| a == "hash"), h1: 2166136261, h2: 0x9747b28c, lines: 0 };
    match part { "rules" => rules(&mut out, scale, &RULES), "site" => rules(&mut out, scale, &SITE), "play" => play(&mut out, scale), "search" => search(&mut out, scale), "exp" => exps(&mut out, scale), _ => eprintln!("sgo_lock rules|site|play|search|exp [scale] [hash]") }
    if out.on { let line = format!("{} {} {} {:08x}{:08x}\n", part, scale, out.lines, out.h1, out.h2); out.on = false; out.write_all(line.as_bytes()).unwrap(); }
    out.flush().unwrap();
}
