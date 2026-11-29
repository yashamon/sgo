#!/usr/bin/env python3
"""sgoz net (npz state dict) -> the arena's weight file: 8 int32 (cin ch blocks gpool_every gch hc vh 0), then float16
arrays with BatchNorm folded into the convolutions, in the order of wasm/net.c's init().  Usage: znet_pack.py in.npz out.zn"""
import sys, numpy as np
sys.path.insert(0, '/home/claude/znet'); import znp
def pack(src, dst):
    W = dict(np.load(src)); F = znp.fold(W)
    cin = W['stem.0.weight'].shape[1]; ch = W['stem.0.weight'].shape[0]; nb = F['nb']
    gb = [i for i in range(nb) if f'{i}.cg' in F]; gpe = gb[0] + 1 if gb else 0
    gch = F[f'{gb[0]}.cg'][0].shape[0] if gb else 0; hc = F['p1'][0].shape[0]; vh = F['vf1'][0].shape[0]
    assert all(((i + 1) % gpe == 0) == (i in gb) for i in range(nb))
    c3 = lambda w: w.transpose(2, 3, 1, 0).reshape(-1, w.shape[0])  # [tap][ci][co]
    out = [c3(F['stem'][0]), F['stem'][1]]
    for i in range(nb):
        out += [c3(F[f'{i}.c1'][0]), F[f'{i}.c1'][1]]
        if i in gb: out += [c3(F[f'{i}.cg'][0]), F[f'{i}.cg'][1], F[f'{i}.fg'][0].T, F[f'{i}.fg'][1]]
        out += [c3(F[f'{i}.c2'][0]), F[f'{i}.c2'][1]]
    for k in ('p1', 'pg', 'p2', 'ppass', 'v1', 'vf1', 'vf2'): out += [F[k][0].T, F[k][1]]
    body = np.concatenate([np.ascontiguousarray(a, np.float32).ravel() for a in out]).astype(np.float16)
    assert np.isfinite(body).all()
    with open(dst, 'wb') as f: f.write(np.array([cin, ch, nb, gpe, gch, hc, vh, 0], np.int32).tobytes()); f.write(body.tobytes())
    return body.size
if __name__ == '__main__': print(pack(sys.argv[1], sys.argv[2]))
