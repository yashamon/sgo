// The sgoz net's forward pass for the browser, compiled to WebAssembly with 128-bit SIMD.  The net is fully
// convolutional: one file serves every board side, given to init() (3 to 19; 9 when none is given).
// Weights: BatchNorm folded into the convolutions (tools/znet_pack.py); activations pixel-major [M][C], M = batch * NN.
// Build, in this folder (the output's name goes into the module, so the same command gives the same bytes):
//   clang --target=wasm32 -O3 -msimd128 -mbulk-memory -nostdlib -Wl,--no-entry -o net.wasm net.c
#include <wasm_simd128.h>
typedef unsigned long size_t;
extern unsigned char __heap_base;
static unsigned char* heap; static size_t heap_end;
static float* alloc(size_t n) { n = (n + 3) & ~(size_t)3; float* p = (float*)heap; heap += n * 4; return p; }

#define MAXSIDE 19
static int SIDE = 9, NN = 81; // the board side, and its points
static int cin, ch, nblk, gpe, gch, hc, vh, maxb;
static float *Wstem, *Bstem; static float *W1[32], *B1[32], *W2[32], *B2[32], *Wg[32], *Bg[32], *Wf[32], *Bf[32];
static float *Wp1, *Bp1, *Wpg, *Bpg, *Wp2, *Bp2, *Wpp, *Bpp, *Wv1, *Bv1, *Wvf1, *Bvf1, *Wvf2, *Bvf2;
static float *X, *A, *H0, *H1, *T, *G, *Pl, *Vl, *gv, *gv2, *OUTL, *OUTV;
static int TAPS[MAXSIDE * MAXSIDE * 9]; // the source pixel of every tap, -1 off the board

__attribute__((export_name("weights_ptr"))) float* weights_ptr(int floats) { heap = &__heap_base; return alloc(floats); }
// header: cin ch blocks gpool_every gch hc vh; then the arrays in the order below.  Returns the floats used (check).
__attribute__((export_name("init"))) int init(float* w, int maxbatch, int side) {
  SIDE = side >= 3 && side <= MAXSIDE ? side : 9; NN = SIDE * SIDE;
  int* hd = (int*)w; cin = hd[0]; ch = hd[1]; nblk = hd[2]; gpe = hd[3]; gch = hd[4]; hc = hd[5]; vh = hd[6]; maxb = maxbatch;
  if (cin <= 0 || ch <= 0 || nblk < 0 || nblk > 32 || gpe < 0 || gch < 0 || hc <= 0 || vh <= 0 || vh > 256 || maxb <= 0) return 0; // a net this code has no room for (32 blocks, a value head of 256): nothing is read
  float* o = w + 8;
#define TAKE(p, n) { p = o; o += (n); }
  TAKE(Wstem, 9 * cin * ch); TAKE(Bstem, ch);
  for (int i = 0; i < nblk; i++) {
    TAKE(W1[i], 9 * ch * ch); TAKE(B1[i], ch);
    if (gpe && (i + 1) % gpe == 0) { TAKE(Wg[i], 9 * ch * gch); TAKE(Bg[i], gch); TAKE(Wf[i], 3 * gch * ch); TAKE(Bf[i], ch); } else Wg[i] = 0;
    TAKE(W2[i], 9 * ch * ch); TAKE(B2[i], ch);
  }
  TAKE(Wp1, ch * hc); TAKE(Bp1, hc); TAKE(Wpg, 3 * hc * hc); TAKE(Bpg, hc); TAKE(Wp2, hc * 2); TAKE(Bp2, 2); TAKE(Wpp, 3 * hc * 2); TAKE(Bpp, 2);
  TAKE(Wv1, ch * hc); TAKE(Bv1, hc); TAKE(Wvf1, 3 * hc * vh); TAKE(Bvf1, vh); TAKE(Wvf2, vh); TAKE(Bvf2, 1);
  int used = (int)(o - w);
  heap = (unsigned char*)o;
  size_t M = (size_t)maxb * NN + 4; int cm = ch > cin ? ch : cin;
  X = alloc(M * cin); A = alloc(M * 9 * cm); H0 = alloc(M * ch); H1 = alloc(M * ch); T = alloc(M * ch); G = alloc(M * ch);
  Pl = alloc(M * hc); Vl = alloc(M * hc); gv = alloc(3 * cm); gv2 = alloc(cm); OUTL = alloc((size_t)maxb * 2 * (NN + 1)); OUTV = alloc(maxb);
  for (int p = 0; p < NN; p++) { int y = p / SIDE, x = p % SIDE;
    for (int t = 0; t < 9; t++) { int yy = y + t / 3 - 1, xx = x + t % 3 - 1; TAPS[p * 9 + t] = (yy < 0 || yy >= SIDE || xx < 0 || xx >= SIDE) ? -1 : yy * SIDE + xx; } }
  return used;
}
__attribute__((export_name("in_ptr"))) float* in_ptr(void) { return X; }
__attribute__((export_name("logits_ptr"))) float* logits_ptr(void) { return OUTL; }
__attribute__((export_name("value_ptr"))) float* value_ptr(void) { return OUTV; }
__attribute__((export_name("heap_top"))) int heap_top(void) { return (int)(size_t)heap; }

static void im2col(const float* in, int C, int nb, float* a) {
  int K = 9 * C;
  for (int b = 0; b < nb; b++) for (int p = 0; p < NN; p++) {
    float* row = a + ((size_t)b * NN + p) * K;
    for (int t = 0; t < 9; t++) { int s = TAPS[p * 9 + t]; float* d = row + t * C;
      if (s < 0) { for (int c = 0; c < C; c += 4) wasm_v128_store(d + c, wasm_f32x4_splat(0)); }
      else { const float* src = in + ((size_t)b * NN + s) * C; for (int c = 0; c < C; c += 4) wasm_v128_store(d + c, wasm_v128_load(src + c)); } }
  }
}
// out[M][N] = act(A[M][K] W[K][N] + bias (+ res)); M a multiple of 4, N a multiple of 8.  mode: 0 none, 1 relu, 2 relu(x + res)
static void gemm(const float* a, const float* w, const float* bias, float* out, const float* res, int M, int K, int N, int mode) {
  for (int m = 0; m < M; m += 4) {
    const float *a0 = a + (size_t)m * K, *a1 = a0 + K, *a2 = a1 + K, *a3 = a2 + K;
    for (int n = 0; n < N; n += 8) {
      v128_t b0 = wasm_v128_load(bias + n), b1 = wasm_v128_load(bias + n + 4);
      v128_t c00 = b0, c01 = b1, c10 = b0, c11 = b1, c20 = b0, c21 = b1, c30 = b0, c31 = b1;
      const float* wp = w + n;
      for (int k = 0; k < K; k++, wp += N) {
        v128_t w0 = wasm_v128_load(wp), w1 = wasm_v128_load(wp + 4), x;
        x = wasm_f32x4_splat(a0[k]); c00 = wasm_f32x4_add(c00, wasm_f32x4_mul(x, w0)); c01 = wasm_f32x4_add(c01, wasm_f32x4_mul(x, w1));
        x = wasm_f32x4_splat(a1[k]); c10 = wasm_f32x4_add(c10, wasm_f32x4_mul(x, w0)); c11 = wasm_f32x4_add(c11, wasm_f32x4_mul(x, w1));
        x = wasm_f32x4_splat(a2[k]); c20 = wasm_f32x4_add(c20, wasm_f32x4_mul(x, w0)); c21 = wasm_f32x4_add(c21, wasm_f32x4_mul(x, w1));
        x = wasm_f32x4_splat(a3[k]); c30 = wasm_f32x4_add(c30, wasm_f32x4_mul(x, w0)); c31 = wasm_f32x4_add(c31, wasm_f32x4_mul(x, w1));
      }
      v128_t cs[8] = {c00, c01, c10, c11, c20, c21, c30, c31}; v128_t z = wasm_f32x4_splat(0);
      for (int r = 0; r < 4; r++) for (int h = 0; h < 2; h++) {
        size_t off = (size_t)(m + r) * N + n + 4 * h; v128_t v = cs[r * 2 + h];
        if (mode == 2) v = wasm_f32x4_add(v, wasm_v128_load(res + off));
        if (mode) v = wasm_f32x4_max(v, z);
        wasm_v128_store(out + off, v);
      }
    }
  }
}
// small dense layer: y[N] = b + x[K] W[K][N]
static void dense(const float* x, const float* w, const float* b, float* y, int K, int N, int relu) {
  for (int n = 0; n < N; n++) y[n] = b[n];
  for (int k = 0; k < K; k++) { float xv = x[k]; if (xv == 0) continue; const float* wr = w + (size_t)k * N; for (int n = 0; n < N; n++) y[n] += xv * wr[n]; }
  if (relu) for (int n = 0; n < N; n++) if (y[n] < 0) y[n] = 0;
}
// global pooling of one position's [NN][C]: mean, mean * (side - 14) / 10, max (KataGo's)
static void gpool(const float* h, int C, float* g) {
  for (int c = 0; c < C; c++) { g[c] = 0; g[2 * C + c] = -1e30f; }
  for (int p = 0; p < NN; p++) { const float* r = h + p * C; for (int c = 0; c < C; c++) { g[c] += r[c]; if (r[c] > g[2 * C + c]) g[2 * C + c] = r[c]; } }
  for (int c = 0; c < C; c++) { g[c] *= 1.0f / NN; g[C + c] = g[c] * (SIDE - 14) / 10.0f; }
}
// X: [nb][NN][cin] (pixel-major) -> OUTL [nb][2][NN + 1] logits, OUTV [nb] value before tanh
__attribute__((export_name("forward"))) void forward(int nb) {
  int M = nb * NN, Mp = (M + 3) & ~3;
  for (int i = M * 9 * (ch > cin ? ch : cin); i < Mp * 9 * (ch > cin ? ch : cin); i++) A[i] = 0;
  im2col(X, cin, nb, A);
  for (int i = M * 9 * cin; i < Mp * 9 * cin; i++) A[i] = 0; // the stem's rows are narrower: its padding rows lie elsewhere
  gemm(A, Wstem, Bstem, H0, 0, Mp, 9 * cin, ch, 1);
  float *h = H0, *h2 = H1;
  for (int i = 0; i < nblk; i++) {
    im2col(h, ch, nb, A);
    gemm(A, W1[i], B1[i], T, 0, Mp, 9 * ch, ch, 1);
    if (Wg[i]) {
      gemm(A, Wg[i], Bg[i], G, 0, Mp, 9 * ch, gch, 1);
      for (int b = 0; b < nb; b++) { gpool(G + (size_t)b * NN * gch, gch, gv); dense(gv, Wf[i], Bf[i], gv2, 3 * gch, ch, 0);
        float* t = T + (size_t)b * NN * ch; for (int p = 0; p < NN; p++) for (int c = 0; c < ch; c++) t[p * ch + c] += gv2[c]; }
    }
    im2col(T, ch, nb, A);
    gemm(A, W2[i], B2[i], h2, h, Mp, 9 * ch, ch, 2);
    float* s = h; h = h2; h2 = s;
  }
  gemm(h, Wp1, Bp1, Pl, 0, Mp, ch, hc, 1);
  gemm(h, Wv1, Bv1, Vl, 0, Mp, ch, hc, 1);
  for (int b = 0; b < nb; b++) {
    float* p = Pl + (size_t)b * NN * hc; float* L = OUTL + (size_t)b * 2 * (NN + 1);
    gpool(p, hc, gv); dense(gv, Wpg, Bpg, gv2, 3 * hc, hc, 0);
    float pass[2]; dense(gv, Wpp, Bpp, pass, 3 * hc, 2, 0); L[NN] = pass[0]; L[2 * NN + 1] = pass[1];
    for (int q = 0; q < NN; q++) { float s0 = Bp2[0], s1 = Bp2[1]; const float* r = p + q * hc;
      for (int c = 0; c < hc; c++) { float u = r[c] + gv2[c]; if (u < 0) u = 0; s0 += u * Wp2[c * 2]; s1 += u * Wp2[c * 2 + 1]; }
      L[q] = s0; L[NN + 1 + q] = s1; }
    float* v = Vl + (size_t)b * NN * hc; float hid[256];
    gpool(v, hc, gv); dense(gv, Wvf1, Bvf1, hid, 3 * hc, vh, 1); float s = Bvf2[0]; for (int k = 0; k < vh; k++) s += hid[k] * Wvf2[k]; OUTV[b] = s;
  }
}
