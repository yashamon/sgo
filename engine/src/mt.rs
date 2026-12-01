//! The trainer's random numbers, as the C++ trainer draws them: std::mt19937_64, and libstdc++'s
//! generate_canonical<float>, normal_distribution<float> (Marsaglia's polar method) and gamma_distribution<float>
//! (Marsaglia and Tsang), operation by operation, so that a seed gives the same numbers in both.

const NN: usize = 312;
const MM: usize = 156;
const MATRIX_A: u64 = 0xB502_6F5A_A966_19E9;
const UM: u64 = 0xFFFF_FFFF_8000_0000;
const LM: u64 = 0x7FFF_FFFF;

/// std::mt19937_64.
#[derive(Clone)]
pub struct Mt64 { mt: [u64; NN], i: usize }

impl Mt64 {
    pub fn new(seed: u64) -> Mt64 {
        let mut mt = [0u64; NN];
        mt[0] = seed;
        for i in 1..NN { mt[i] = 6364136223846793005u64.wrapping_mul(mt[i - 1] ^ (mt[i - 1] >> 62)).wrapping_add(i as u64); }
        Mt64 { mt, i: NN }
    }
    fn twist(&mut self) {
        for k in 0..NN {
            let y = (self.mt[k] & UM) | (self.mt[(k + 1) % NN] & LM);
            let mut v = self.mt[(k + MM) % NN] ^ (y >> 1);
            if y & 1 != 0 { v ^= MATRIX_A; }
            self.mt[k] = v;
        }
        self.i = 0;
    }
    #[inline]
    pub fn next_u64(&mut self) -> u64 {
        if self.i >= NN { self.twist(); }
        let mut y = self.mt[self.i];
        self.i += 1;
        y ^= (y >> 29) & 0x5555_5555_5555_5555;
        y ^= (y << 17) & 0x71D6_7FFF_EDA6_0000;
        y ^= (y << 37) & 0xFFF7_EEE0_0000_0000;
        y ^ (y >> 43)
    }
    /// A number below k (k > 0): the C++ Rng::below, g() % k.
    #[inline]
    pub fn below(&mut self, k: usize) -> usize { (self.next_u64() % k as u64) as usize }
}

/// generate_canonical<float, 24>(mt19937_64): one draw, divided by 2^64; never 1.
#[inline]
pub fn canonical(r: &mut Mt64) -> f32 {
    let ret = r.next_u64() as f32 / 18446744073709551616.0f32;
    if ret >= 1.0 { f32::from_bits(0x3f7f_ffff) } else { ret }
}

/// normal_distribution<float>(0, 1), with its saved second value.
#[derive(Clone, Default)]
pub struct Normal { saved: f32, avail: bool }

impl Normal {
    pub fn sample(&mut self, r: &mut Mt64) -> f32 {
        let ret;
        if self.avail { self.avail = false; ret = self.saved; }
        else {
            let (mut x, mut y, mut r2);
            loop {
                x = ((2.0f32 * canonical(r)) as f64 - 1.0) as f32;
                y = ((2.0f32 * canonical(r)) as f64 - 1.0) as f32;
                r2 = x * x + y * y;
                if !(r2 as f64 > 1.0 || r2 as f64 == 0.0) { break; }
            }
            let mult = (-2.0f32 * r2.ln() / r2).sqrt();
            self.saved = x * mult;
            self.avail = true;
            ret = y * mult;
        }
        ret * 1.0f32 + 0.0f32
    }
}

/// gamma_distribution<float>(alpha, 1).
#[derive(Clone)]
pub struct Gamma { alpha: f32, malpha: f32, a2: f32, nd: Normal }

impl Gamma {
    pub fn new(alpha: f32) -> Gamma {
        let malpha = if alpha < 1.0 { alpha + 1.0f32 } else { alpha };
        let a1 = malpha - 1.0f32 / 3.0f32;
        Gamma { alpha, malpha, a2: 1.0f32 / (9.0f32 * a1).sqrt(), nd: Normal::default() }
    }
    pub fn sample(&mut self, r: &mut Mt64) -> f32 {
        let a1 = self.malpha - 1.0f32 / 3.0f32;
        let (mut u, mut v, mut n);
        loop {
            loop {
                n = self.nd.sample(r);
                v = 1.0f32 + self.a2 * n;
                if !(v as f64 <= 0.0) { break; }
            }
            v = v * v * v;
            u = canonical(r);
            let (nd, ud, vd) = (n as f64, u as f64, v as f64);
            let first = ud > 1.0f32 as f64 - 0.0331 * nd * nd * nd * nd;
            if !(first && (u.ln() as f64) > (0.5 * nd * nd + a1 as f64 * (1.0 - vd + v.ln() as f64))) { break; }
        }
        if self.alpha == self.malpha { a1 * v * 1.0f32 }
        else {
            loop { u = canonical(r); if u as f64 != 0.0 { break; } }
            u.powf(1.0f32 / self.alpha) * a1 * v * 1.0f32
        }
    }
}
