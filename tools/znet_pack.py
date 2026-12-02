#!/usr/bin/env python3
"""An sgoz net (models/g<k>.pt of the training, or an npz of its state dict) -> the arena's net file.

  python3 tools/znet_pack.py in.pt out.txt     base64 of the .zn file (what web/nets/<name>.txt holds)
  python3 tools/znet_pack.py in.pt out.zn      the .zn file itself
  then  python3 tools/znet_q8.py out.txt out.q8.txt   for the 8-bit file the site asks for first

A .zn file: 8 int32 (cin ch blocks gpool_every gch hc vh 0), then float16 arrays with BatchNorm folded into the
convolutions, in the order of the forward pass's init() (engine/net/src/lib.rs).  The net is fully convolutional: the file is the same for every
board side, and the page gives the side when it loads it.  Needs numpy only: the .pt file (a zip with a pickle) is read
without torch.  --legacy rounds the weights to float16 before folding, as the first nets were made (pt -> npz -> pack);
it reproduces those files exactly."""
import base64, collections, io, pickle, sys, zipfile
import numpy as np

EPS = 1e-5  # torch.nn.BatchNorm2d's default


def load_pt(path):
    """The state dict of a torch.save'd {'cfg', 'state', ...} as numpy arrays, without torch."""
    z = zipfile.ZipFile(path); names = z.namelist(); root = names[0].split('/')[0]
    pk = [n for n in names if n.endswith('data.pkl')][0]
    dmap = {'FloatStorage': np.float32, 'HalfStorage': np.float16, 'LongStorage': np.int64, 'IntStorage': np.int32,
            'DoubleStorage': np.float64, 'ByteStorage': np.uint8, 'BoolStorage': np.bool_}

    class Storage:
        def __init__(self, key, dtype): self.key, self.dtype = key, dtype

    def rebuild(storage, offset, size, stride, *rest):
        raw = np.frombuffer(z.read(f'{root}/data/{storage.key}'), dtype=storage.dtype)
        if len(size) == 0: return raw[offset:offset + 1].reshape(()).copy()
        return np.lib.stride_tricks.as_strided(raw[offset:], shape=size, strides=[s * raw.itemsize for s in stride]).copy()

    class U(pickle.Unpickler):
        def find_class(self, mod, name):
            if name == '_rebuild_tensor_v2': return rebuild
            if name == '_rebuild_parameter': return lambda d, *a: d
            if mod == 'collections' and name == 'OrderedDict': return collections.OrderedDict
            if name in dmap: return name
            if mod.startswith('torch'): return lambda *a, **k: None
            return super().find_class(mod, name)

        def persistent_load(self, pid):
            _, stype, key, loc, numel = pid
            name = stype if isinstance(stype, str) else getattr(stype, '__name__', 'FloatStorage')
            if name not in dmap: raise ValueError('storage type ' + str(name))
            return Storage(key, dmap[name])

    d = U(io.BytesIO(z.read(pk))).load()
    st = d['state'] if isinstance(d, dict) and 'state' in d else d
    return {k: np.asarray(v) for k, v in st.items() if hasattr(v, 'dtype')}


def load(path, legacy=False):
    W = dict(np.load(path)) if path.endswith('.npz') else load_pt(path)
    W = {k: v for k, v in W.items() if v.dtype != np.int64}  # BatchNorm's num_batches_tracked
    if legacy: W = {k: v.astype(np.float16) if v.ndim > 1 else v.astype(np.float32) for k, v in W.items()}
    return {k: v.astype(np.float32) for k, v in W.items()}


def fold(W):
    """BatchNorm into the convolution before it: (weight [co, ci(, 3, 3)], bias [co]) for every layer the file holds."""
    def bn(conv, b):
        s = W[b + '.weight'] / np.sqrt(W[b + '.running_var'] + EPS)
        w = W[conv + '.weight'] * s.reshape((-1,) + (1,) * (W[conv + '.weight'].ndim - 1))
        return w, W[b + '.bias'] - W[b + '.running_mean'] * s
    def lin(k): return W[k + '.weight'], W[k + '.bias']
    def flat(t): return t[0].reshape(t[0].shape[0], -1), t[1]  # a 1x1 convolution as a matrix [co, ci]
    F = {'stem': bn('stem.0', 'stem.1')}
    nb = 0
    while f'tower.{nb}.c1.weight' in W: nb += 1
    F['nb'] = nb
    for i in range(nb):
        t = f'tower.{i}'
        F[f'{i}.c1'] = bn(t + '.c1', t + '.b1'); F[f'{i}.c2'] = bn(t + '.c2', t + '.b2')
        if t + '.cg.weight' in W: F[f'{i}.cg'] = bn(t + '.cg', t + '.bg'); F[f'{i}.fg'] = lin(t + '.fg')
    F['p1'] = flat(bn('p1', 'pb')); F['pg'] = lin('pg'); F['p2'] = flat(lin('p2')); F['ppass'] = lin('ppass')
    F['v1'] = flat(bn('v1', 'vb')); F['vf1'] = lin('vf1'); F['vf2'] = lin('vf2')
    return F


def pack(W):
    """The .zn bytes of a state dict (numpy arrays)."""
    F = fold(W)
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
    return np.array([cin, ch, nb, gpe, gch, hc, vh, 0], np.int32).tobytes() + body.tobytes()


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 2: sys.exit(__doc__)
    zn = pack(load(args[0], legacy='--legacy' in sys.argv))
    with open(args[1], 'wb') as f: f.write(base64.b64encode(zn) if args[1].endswith('.txt') else zn)
    print(args[1], len(zn), 'bytes')
