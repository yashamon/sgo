//! Random numbers: sfc32, the generator of the app since its first version. A game keeps one stream.

#[derive(Clone)]
pub struct Rng { a: u32, b: u32, c: u32, d: u32 }

impl Rng {
    pub fn new(seed: u32) -> Rng {
        let mut r = Rng { a: 0x9e37_79b9, b: 0x243f_6a88, c: 0xb7e1_5162, d: if seed == 0 { 1 } else { seed } };
        for _ in 0..12 { r.next(); }
        r
    }
    /// The stream's state, to keep it outside (the page holds its streams) and resume it later.
    pub fn state(&self) -> [u32; 4] { [self.a, self.b, self.c, self.d] }
    pub fn from_state(s: [u32; 4]) -> Rng { Rng { a: s[0], b: s[1], c: s[2], d: s[3] } }
    #[inline]
    pub fn next(&mut self) -> u32 {
        let mut t = self.a.wrapping_add(self.b);
        self.a = self.b ^ (self.b >> 9);
        self.b = self.c.wrapping_add(self.c << 3);
        self.c = (self.c << 21) | (self.c >> 11);
        self.d = self.d.wrapping_add(1);
        t = t.wrapping_add(self.d);
        self.c = self.c.wrapping_add(t);
        t
    }
    /// A number below k (k > 0).
    #[inline]
    pub fn below(&mut self, k: u32) -> u32 { self.next() % k }
    /// A number in [0, 1).
    #[inline]
    pub fn unit(&mut self) -> f64 { self.next() as f64 / 4294967296.0 }
}
