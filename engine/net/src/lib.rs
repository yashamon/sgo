//! The sgoz net's forward pass for the browser: WebAssembly with 128-bit SIMD (src/wasm/net.wasm; the page's side is
//! src/znet.js). The net is fully convolutional: one file serves every board side, given to `init` (3 to 19; 9 when
//! none is given). Weights: BatchNorm folded into the convolutions (tools/znet_pack.py); activations pixel-major
//! [M][C], M = batch * NN.
//!
//! A port of the C version (src/wasm/net.c, until 12-02) line by line, with every sum taken in the same order: the two
//! give the same numbers bit for bit, and as fast (test/net.node.cjs holds the hash the C version gave). The module has no standard library and
//! no allocator: its buffers lie above `__heap_base`, laid out by `weights_ptr` and `init`, and the page grows the
//! memory to `heap_top` before it writes there.
#![no_std]
#![allow(clippy::missing_safety_doc, clippy::too_many_arguments)]

use core::arch::wasm32::*;
use core::ptr::{addr_of_mut, null_mut};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! { unreachable() }

extern "C" {
    static __heap_base: u8;
}

const MAXSIDE: usize = 19;

struct State {
    heap: usize,
    side: usize, nn: usize, // the board side, and its points
    cin: usize, ch: usize, nblk: usize, gpe: usize, gch: usize, hc: usize, vh: usize, maxb: usize,
    wstem: *mut f32, bstem: *mut f32,
    w1: [*mut f32; 32], b1: [*mut f32; 32], w2: [*mut f32; 32], b2: [*mut f32; 32],
    wg: [*mut f32; 32], bg: [*mut f32; 32], wf: [*mut f32; 32], bf: [*mut f32; 32],
    wp1: *mut f32, bp1: *mut f32, wpg: *mut f32, bpg: *mut f32, wp2: *mut f32, bp2: *mut f32, wpp: *mut f32, bpp: *mut f32,
    wv1: *mut f32, bv1: *mut f32, wvf1: *mut f32, bvf1: *mut f32, wvf2: *mut f32, bvf2: *mut f32,
    x: *mut f32, a: *mut f32, h0: *mut f32, h1: *mut f32, t: *mut f32, g: *mut f32, pl: *mut f32, vl: *mut f32,
    gv: *mut f32, gv2: *mut f32, outl: *mut f32, outv: *mut f32,
    taps: [i32; MAXSIDE * MAXSIDE * 9], // the source pixel of every tap, -1 off the board
}

const NUL: *mut f32 = null_mut();
static mut S: State = State {
    heap: 0, side: 9, nn: 81, cin: 0, ch: 0, nblk: 0, gpe: 0, gch: 0, hc: 0, vh: 0, maxb: 0,
    wstem: NUL, bstem: NUL, w1: [NUL; 32], b1: [NUL; 32], w2: [NUL; 32], b2: [NUL; 32], wg: [NUL; 32], bg: [NUL; 32], wf: [NUL; 32], bf: [NUL; 32],
    wp1: NUL, bp1: NUL, wpg: NUL, bpg: NUL, wp2: NUL, bp2: NUL, wpp: NUL, bpp: NUL, wv1: NUL, bv1: NUL, wvf1: NUL, bvf1: NUL, wvf2: NUL, bvf2: NUL,
    x: NUL, a: NUL, h0: NUL, h1: NUL, t: NUL, g: NUL, pl: NUL, vl: NUL, gv: NUL, gv2: NUL, outl: NUL, outv: NUL,
    taps: [0; MAXSIDE * MAXSIDE * 9],
};
#[inline(always)]
fn st() -> &'static mut State { unsafe { &mut *addr_of_mut!(S) } }

/// n floats from the heap, rounded up to a multiple of 4 (the buffers stay 16-byte aligned).
fn alloc(s: &mut State, n: usize) -> *mut f32 { let n = (n + 3) & !3; let p = s.heap as *mut f32; s.heap += n * 4; p }

#[no_mangle]
pub extern "C" fn weights_ptr(floats: i32) -> *mut f32 {
    let s = st(); s.heap = unsafe { &__heap_base as *const u8 as usize }; alloc(s, floats.max(0) as usize)
}

/// Header: cin ch blocks gpool_every gch hc vh; then the arrays in the order below. Returns the floats used (the
/// page checks it); 0 for a net this code has no room for (32 blocks, a value head of 256; ch, gch and hc multiples of
/// 8 for gemm, gch and hc no larger than the wider of ch and cin for the pooling's buffers) or a side off 3 to 19:
/// nothing is read.
#[no_mangle]
pub unsafe extern "C" fn init(w: *mut f32, maxbatch: i32, side: i32) -> i32 {
    let s = st();
    if !(3..=MAXSIDE as i32).contains(&side) { return 0; }
    s.side = side as usize; s.nn = s.side * s.side;
    let hd = w as *const i32;
    let (cin, ch, nblk, gpe, gch, hc, vh) = (*hd, *hd.add(1), *hd.add(2), *hd.add(3), *hd.add(4), *hd.add(5), *hd.add(6));
    if cin <= 0 || ch <= 0 || nblk < 0 || nblk > 32 || gpe < 0 || gch < 0 || hc <= 0 || vh <= 0 || vh > 256 || maxbatch <= 0 { return 0; }
    let cm = ch.max(cin);
    if ch % 8 != 0 || gch % 8 != 0 || hc % 8 != 0 || (gpe > 0 && (gch == 0 || gch > ch)) || hc > cm { return 0; }
    s.cin = cin as usize; s.ch = ch as usize; s.nblk = nblk as usize; s.gpe = gpe as usize; s.gch = gch as usize; s.hc = hc as usize; s.vh = vh as usize; s.maxb = maxbatch as usize;
    let (cin, ch, gch, hc, vh) = (s.cin, s.ch, s.gch, s.hc, s.vh);
    let mut o = w.add(8);
    let mut take = |n: usize| -> *mut f32 { let p = o; o = o.add(n); p };
    s.wstem = take(9 * cin * ch); s.bstem = take(ch);
    for i in 0..s.nblk {
        s.w1[i] = take(9 * ch * ch); s.b1[i] = take(ch);
        if s.gpe != 0 && (i + 1) % s.gpe == 0 { s.wg[i] = take(9 * ch * gch); s.bg[i] = take(gch); s.wf[i] = take(3 * gch * ch); s.bf[i] = take(ch); } else { s.wg[i] = NUL; }
        s.w2[i] = take(9 * ch * ch); s.b2[i] = take(ch);
    }
    s.wp1 = take(ch * hc); s.bp1 = take(hc); s.wpg = take(3 * hc * hc); s.bpg = take(hc); s.wp2 = take(hc * 2); s.bp2 = take(2); s.wpp = take(3 * hc * 2); s.bpp = take(2);
    s.wv1 = take(ch * hc); s.bv1 = take(hc); s.wvf1 = take(3 * hc * vh); s.bvf1 = take(vh); s.wvf2 = take(vh); s.bvf2 = take(1);
    let used = o.offset_from(w) as i32;
    s.heap = (o as usize + 15) & !15; // (the buffers 16-byte aligned)
    let m = s.maxb * s.nn + 4; let cm = if ch > cin { ch } else { cin };
    s.x = alloc(s, m * cin); s.a = alloc(s, m * 9 * cm); s.h0 = alloc(s, m * ch); s.h1 = alloc(s, m * ch); s.t = alloc(s, m * ch); s.g = alloc(s, m * ch);
    s.pl = alloc(s, m * hc); s.vl = alloc(s, m * hc); s.gv = alloc(s, 3 * cm); s.gv2 = alloc(s, cm); s.outl = alloc(s, s.maxb * 2 * (s.nn + 1)); s.outv = alloc(s, s.maxb);
    let side = s.side as i32;
    for p in 0..s.nn {
        let (y, x) = (p as i32 / side, p as i32 % side);
        for t in 0..9 { let (yy, xx) = (y + t / 3 - 1, x + t % 3 - 1); s.taps[p * 9 + t as usize] = if yy < 0 || yy >= side || xx < 0 || xx >= side { -1 } else { yy * side + xx }; }
    }
    used
}
#[no_mangle]
pub extern "C" fn in_ptr() -> *mut f32 { st().x }
#[no_mangle]
pub extern "C" fn logits_ptr() -> *mut f32 { st().outl }
#[no_mangle]
pub extern "C" fn value_ptr() -> *mut f32 { st().outv }
#[no_mangle]
pub extern "C" fn heap_top() -> i32 { st().heap as i32 }

unsafe fn im2col(s: &State, inp: *const f32, c: usize, nb: usize, a: *mut f32) {
    let (nn, k) = (s.nn, 9 * c);
    for b in 0..nb { for p in 0..nn {
        let row = a.add((b * nn + p) * k);
        for t in 0..9 {
            let src = s.taps[p * 9 + t]; let d = row.add(t * c);
            if src < 0 { let mut i = 0; while i < c { v128_store(d.add(i) as *mut v128, f32x4_splat(0.0)); i += 4; } }
            else { let sp = inp.add((b * nn + src as usize) * c); let mut i = 0; while i < c { v128_store(d.add(i) as *mut v128, v128_load(sp.add(i) as *const v128)); i += 4; } }
        }
    } }
}
/// out[M][N] = act(A[M][K] W[K][N] + bias (+ res)); M a multiple of 4, N a multiple of 8. mode: 0 none, 1 relu, 2 relu(x + res)
unsafe fn gemm(a: *const f32, w: *const f32, bias: *const f32, out: *mut f32, res: *const f32, mm: usize, kk: usize, n_: usize, mode: i32) {
    let mut m = 0;
    while m < mm {
        let a0 = a.add(m * kk); let (a1, a2, a3) = (a0.add(kk), a0.add(2 * kk), a0.add(3 * kk));
        let mut n = 0;
        while n < n_ {
            let b0 = v128_load(bias.add(n) as *const v128); let b1 = v128_load(bias.add(n + 4) as *const v128);
            let (mut c00, mut c01, mut c10, mut c11, mut c20, mut c21, mut c30, mut c31) = (b0, b1, b0, b1, b0, b1, b0, b1);
            let mut wp = w.add(n);
            for k in 0..kk {
                let w0 = v128_load(wp as *const v128); let w1 = v128_load(wp.add(4) as *const v128);
                let x = f32x4_splat(*a0.add(k)); c00 = f32x4_add(c00, f32x4_mul(x, w0)); c01 = f32x4_add(c01, f32x4_mul(x, w1));
                let x = f32x4_splat(*a1.add(k)); c10 = f32x4_add(c10, f32x4_mul(x, w0)); c11 = f32x4_add(c11, f32x4_mul(x, w1));
                let x = f32x4_splat(*a2.add(k)); c20 = f32x4_add(c20, f32x4_mul(x, w0)); c21 = f32x4_add(c21, f32x4_mul(x, w1));
                let x = f32x4_splat(*a3.add(k)); c30 = f32x4_add(c30, f32x4_mul(x, w0)); c31 = f32x4_add(c31, f32x4_mul(x, w1));
                wp = wp.add(n_);
            }
            let cs = [c00, c01, c10, c11, c20, c21, c30, c31]; let z = f32x4_splat(0.0);
            for r in 0..4 { for h in 0..2 {
                let off = (m + r) * n_ + n + 4 * h; let mut v = cs[r * 2 + h];
                if mode == 2 { v = f32x4_add(v, v128_load(res.add(off) as *const v128)); }
                if mode != 0 { v = f32x4_max(v, z); }
                v128_store(out.add(off) as *mut v128, v);
            } }
            n += 8;
        }
        m += 4;
    }
}
/// A small dense layer: y[N] = b + x[K] W[K][N].
unsafe fn dense(x: *const f32, w: *const f32, b: *const f32, y: *mut f32, kk: usize, n_: usize, relu: bool) {
    for n in 0..n_ { *y.add(n) = *b.add(n); }
    for k in 0..kk { let xv = *x.add(k); if xv == 0.0 { continue; } let wr = w.add(k * n_); for n in 0..n_ { *y.add(n) += xv * *wr.add(n); } }
    if relu { for n in 0..n_ { if *y.add(n) < 0.0 { *y.add(n) = 0.0; } } }
}
/// The global pooling of one position's [NN][C]: mean, mean * (side - 14) / 10, max (KataGo's).
unsafe fn gpool(s: &State, h: *const f32, c_: usize, g: *mut f32) {
    for c in 0..c_ { *g.add(c) = 0.0; *g.add(2 * c_ + c) = -1e30; }
    for p in 0..s.nn { let r = h.add(p * c_); for c in 0..c_ { let v = *r.add(c); *g.add(c) += v; if v > *g.add(2 * c_ + c) { *g.add(2 * c_ + c) = v; } } }
    for c in 0..c_ { *g.add(c) *= 1.0f32 / s.nn as f32; *g.add(c_ + c) = *g.add(c) * (s.side as i32 - 14) as f32 / 10.0f32; }
}
/// X: [nb][NN][cin] (pixel-major) -> OUTL [nb][2][NN + 1] logits, OUTV [nb] the value before tanh.
#[no_mangle]
pub unsafe extern "C" fn forward(nb: i32) {
    let s = st(); let nb = nb.max(0) as usize; let nn = s.nn;
    let (cin, ch, gch, hc, vh) = (s.cin, s.ch, s.gch, s.hc, s.vh);
    let m = nb * nn; let mp = (m + 3) & !3; let cm = if ch > cin { ch } else { cin };
    for i in m * 9 * cm..mp * 9 * cm { *s.a.add(i) = 0.0; }
    im2col(s, s.x, cin, nb, s.a);
    for i in m * 9 * cin..mp * 9 * cin { *s.a.add(i) = 0.0; } // the stem's rows are narrower: its padding rows lie elsewhere
    gemm(s.a, s.wstem, s.bstem, s.h0, null_mut(), mp, 9 * cin, ch, 1);
    let (mut h, mut h2) = (s.h0, s.h1);
    for i in 0..s.nblk {
        im2col(s, h, ch, nb, s.a);
        gemm(s.a, s.w1[i], s.b1[i], s.t, null_mut(), mp, 9 * ch, ch, 1);
        if !s.wg[i].is_null() {
            gemm(s.a, s.wg[i], s.bg[i], s.g, null_mut(), mp, 9 * ch, gch, 1);
            for b in 0..nb {
                gpool(s, s.g.add(b * nn * gch), gch, s.gv); dense(s.gv, s.wf[i], s.bf[i], s.gv2, 3 * gch, ch, false);
                let t = s.t.add(b * nn * ch); for p in 0..nn { for c in 0..ch { *t.add(p * ch + c) += *s.gv2.add(c); } }
            }
        }
        im2col(s, s.t, ch, nb, s.a);
        gemm(s.a, s.w2[i], s.b2[i], h2, h, mp, 9 * ch, ch, 2);
        core::mem::swap(&mut h, &mut h2);
    }
    gemm(h, s.wp1, s.bp1, s.pl, null_mut(), mp, ch, hc, 1);
    gemm(h, s.wv1, s.bv1, s.vl, null_mut(), mp, ch, hc, 1);
    for b in 0..nb {
        let p = s.pl.add(b * nn * hc); let l = s.outl.add(b * 2 * (nn + 1));
        gpool(s, p, hc, s.gv); dense(s.gv, s.wpg, s.bpg, s.gv2, 3 * hc, hc, false);
        let mut pass = [0.0f32; 2]; dense(s.gv, s.wpp, s.bpp, pass.as_mut_ptr(), 3 * hc, 2, false); *l.add(nn) = pass[0]; *l.add(2 * nn + 1) = pass[1];
        for q in 0..nn {
            let (mut s0, mut s1) = (*s.bp2, *s.bp2.add(1)); let r = p.add(q * hc);
            for c in 0..hc { let mut u = *r.add(c) + *s.gv2.add(c); if u < 0.0 { u = 0.0; } s0 += u * *s.wp2.add(c * 2); s1 += u * *s.wp2.add(c * 2 + 1); }
            *l.add(q) = s0; *l.add(nn + 1 + q) = s1;
        }
        let v = s.vl.add(b * nn * hc); let mut hid = [0.0f32; 256];
        gpool(s, v, hc, s.gv); dense(s.gv, s.wvf1, s.bvf1, hid.as_mut_ptr(), 3 * hc, vh, true);
        let mut sv = *s.bvf2; for k in 0..vh { sv += hid[k] * *s.wvf2.add(k); } *s.outv.add(b) = sv;
    }
}
