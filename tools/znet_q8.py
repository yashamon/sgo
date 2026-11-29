#!/usr/bin/env python3
"""A net file in 8 bits a weight: about half the download.

  python3 tools/znet_q8.py                 every web/nets/<name>.txt -> web/nets/<name>.q8.txt
  python3 tools/znet_q8.py in.txt out.txt  one file

The input is a packed net (tools/znet_pack.py; base64 of the .zn file: 8 int32, then 16-bit floats). In the output
every weight array has, per output channel, a lowest value and a step (two float32), then one byte per weight; the
bias arrays stay 16-bit floats; the header's last number is 1. The page reads either format (src/znet.js), and asks
for <name>.q8.txt first."""
import base64, glob, os, sys
import numpy as np

def layout(h):
    """The arrays in the file's order, (length, output channels); 0 output channels: a bias array."""
    cin, ch, nblk, gpe, gch, hc, vh = (int(x) for x in h[:7]); L = []
    def w(n, cout): L.append((n, cout)); L.append((cout, 0))
    w(9 * cin * ch, ch)
    for i in range(nblk):
        w(9 * ch * ch, ch)
        if gpe and (i + 1) % gpe == 0: w(9 * ch * gch, gch); w(3 * gch * ch, ch)
        w(9 * ch * ch, ch)
    w(ch * hc, hc); w(3 * hc * hc, hc); w(hc * 2, 2); w(3 * hc * 2, 2); w(ch * hc, hc); w(3 * hc * vh, vh); w(vh, 1)
    return L

def q8(zn, levels=255):
    hdr = np.frombuffer(zn[:32], np.int32).copy()
    assert hdr[7] == 0, 'the input is not a 16-bit net file'
    w = np.frombuffer(zn[32:], np.float16).astype(np.float32); p = 0
    hdr[7] = 1; out = [hdr.tobytes()]
    for n, cout in layout(hdr):
        a = w[p:p + n]; p += n
        if not cout: out.append(a.astype(np.float16).tobytes()); continue
        m = a.reshape(-1, cout)                      # the output channel is the last index
        lo = m.min(0); st = ((m.max(0) - lo) / levels).astype(np.float32)
        q = np.rint((m - lo) / np.where(st > 0, st, 1)).clip(0, levels).astype(np.uint8)
        out.append(np.stack([lo, st], 1).astype(np.float32).tobytes()); out.append(q.tobytes())
    assert p == w.size, 'the file does not match its header'
    return b''.join(out)

def convert(src, dst, levels=255):
    zn = base64.b64decode(open(src, 'rb').read())
    b = q8(zn, levels); open(dst, 'wb').write(base64.b64encode(b))
    print('%s: %d -> %d bytes' % (os.path.basename(dst), len(zn), len(b)))

if __name__ == '__main__':
    if len(sys.argv) >= 3: convert(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 255)
    else:
        nets = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'web', 'nets')
        for f in sorted(glob.glob(os.path.join(nets, '*.txt'))):
            if not f.endswith('.q8.txt'): convert(f, f[:-4] + '.q8.txt')
