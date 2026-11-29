// A QR code of a short text, as an SVG picture (the standalone site: the one-time link that gives another device a
// passkey is shown as a code to scan). Byte mode, error correction level M, versions 1 to 6 (up to 106 bytes), the
// mask with the lowest penalty. After the layout of ISO/IEC 18004 as in Nayuki's reference generator.
//   SGOQR.matrix(text) -> { n, at(row, col) -> true for a dark module }, or null when the text is too long
//   SGOQR.svg(text, quiet) -> an <svg> string with a white ground and `quiet` light modules around (4 by default)
// Parts of this file follow that library. Its notice:
/*
 * QR Code generator library (TypeScript)
 *
 * Copyright (c) Project Nayuki. (MIT License)
 * https://www.nayuki.io/page/qr-code-generator-library
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 * - The Software is provided "as is", without warranty of any kind, express or
 *   implied, including but not limited to the warranties of merchantability,
 *   fitness for a particular purpose and noninfringement. In no event shall the
 *   authors or copyright holders be liable for any claim, damages or other
 *   liability, whether in contract, tort or otherwise, arising from, out of or
 *   in connection with the Software or the use or other dealings in the
 *   Software.
 */
var SGOQR = (function () {
  'use strict';
  // per version (level M): the error correction codewords of a block, the number of blocks, the data codewords in all
  var SPEC = [null, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 64], [24, 2, 86], [16, 4, 108]];
  function mul(x, y) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z; } // in GF(256)
  function divisor(degree) { // the Reed-Solomon generator polynomial
    var r = [], i, j, root = 1; for (i = 0; i < degree - 1; i++) r.push(0); r.push(1);
    for (i = 0; i < degree; i++) { for (j = 0; j < r.length; j++) { r[j] = mul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; } root = mul(root, 2); }
    return r;
  }
  function remainder(data, div) {
    var r = div.map(function () { return 0; });
    data.forEach(function (b) { var f = b ^ r.shift(); r.push(0); div.forEach(function (c, i) { r[i] ^= mul(c, f); }); });
    return r;
  }
  function utf8(text) { var s = unescape(encodeURIComponent(text)), a = []; for (var i = 0; i < s.length; i++) a.push(s.charCodeAt(i)); return a; }
  function codewords(bytes, ver) { // the data with its header and padding, then the error correction, interleaved by blocks
    var ec = SPEC[ver][0], nb = SPEC[ver][1], nd = SPEC[ver][2], bits = [], i, j;
    function put(v, n) { for (var k = n - 1; k >= 0; k--) bits.push((v >>> k) & 1); }
    put(4, 4); put(bytes.length, 8); bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, nd * 8 - bits.length)); while (bits.length % 8) bits.push(0);
    var data = []; for (i = 0; i < bits.length; i += 8) { var v = 0; for (j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; data.push(v); }
    for (i = 0; data.length < nd; i++) data.push(i % 2 ? 0x11 : 0xEC);
    var len = nd / nb, div = divisor(ec), blocks = [], ecs = [], out = [];
    for (i = 0; i < nb; i++) { blocks.push(data.slice(i * len, (i + 1) * len)); ecs.push(remainder(blocks[i], div)); }
    for (j = 0; j < len; j++) for (i = 0; i < nb; i++) out.push(blocks[i][j]);
    for (j = 0; j < ec; j++) for (i = 0; i < nb; i++) out.push(ecs[i][j]);
    return out;
  }
  function build(bytes, ver) {
    var n = 17 + 4 * ver, m = [], fn = [], r, c, i;
    for (r = 0; r < n; r++) { m.push(new Uint8Array(n)); fn.push(new Uint8Array(n)); }
    function set(row, col, dark) { if (row < 0 || col < 0 || row >= n || col >= n) return; m[row][col] = dark ? 1 : 0; fn[row][col] = 1; }
    function finder(row, col) { for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) { var d = Math.max(Math.abs(dx), Math.abs(dy)); set(row + dy, col + dx, d !== 2 && d !== 4); } }
    for (i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); } // the timing patterns
    finder(3, 3); finder(3, n - 4); finder(n - 4, 3);
    if (ver >= 2) for (r = -2; r <= 2; r++) for (c = -2; c <= 2; c++) set(n - 7 + r, n - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1); // the alignment pattern
    function format(mask) { // level M (00) and the mask, with its BCH code, twice
      var data = mask, rem = data, b;
      for (b = 0; b < 10; b++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bits = ((data << 10) | rem) ^ 0x5412, bit = function (k) { return ((bits >>> k) & 1) === 1; };
      for (b = 0; b <= 5; b++) set(b, 8, bit(b));
      set(7, 8, bit(6)); set(8, 8, bit(7)); set(8, 7, bit(8));
      for (b = 9; b < 15; b++) set(8, 14 - b, bit(b));
      for (b = 0; b < 8; b++) set(8, n - 1 - b, bit(b));
      for (b = 8; b < 15; b++) set(n - 15 + b, 8, bit(b));
      set(n - 8, 8, true);
    }
    format(0); // reserves the places
    var cw = codewords(bytes, ver), k = 0;
    for (var right = n - 1; right >= 1; right -= 2) { // the codewords, in two-column strips from the right, up and down
      if (right === 6) right = 5;
      for (var vert = 0; vert < n; vert++) for (var j = 0; j < 2; j++) {
        var x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - vert : vert;
        if (!fn[y][x] && k < cw.length * 8) { m[y][x] = (cw[k >>> 3] >>> (7 - (k & 7))) & 1; k++; }
      }
    }
    var MASK = [function (x, y) { return (x + y) % 2 === 0; }, function (x, y) { return y % 2 === 0; }, function (x) { return x % 3 === 0; }, function (x, y) { return (x + y) % 3 === 0; },
      function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; }, function (x, y) { return x * y % 2 + x * y % 3 === 0; },
      function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; }, function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }];
    function apply(mask) { for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (!fn[y][x] && MASK[mask](x, y)) m[y][x] ^= 1; }
    function penalty() {
      var p = 0, x, y, dark = 0;
      function line(get) { // runs of five or more, and the finder-like pattern 1:1:3:1:1 with four light modules beside it
        var run = 1, s = '';
        for (var q = 0; q < n; q++) { s += get(q); if (q && get(q) === get(q - 1)) run++; else { if (run >= 5) p += run - 2; run = 1; } }
        if (run >= 5) p += run - 2;
        for (var at = s.indexOf('10111010000'); at >= 0; at = s.indexOf('10111010000', at + 1)) p += 40;
        for (at = s.indexOf('00001011101'); at >= 0; at = s.indexOf('00001011101', at + 1)) p += 40;
      }
      for (y = 0; y < n; y++) (function (yy) { line(function (q) { return m[yy][q]; }); })(y);
      for (x = 0; x < n; x++) (function (xx) { line(function (q) { return m[q][xx]; }); })(x);
      for (y = 0; y < n - 1; y++) for (x = 0; x < n - 1; x++) { var v = m[y][x]; if (v === m[y][x + 1] && v === m[y + 1][x] && v === m[y + 1][x + 1]) p += 3; }
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) dark += m[y][x];
      return p + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
    }
    var best = 0, low = Infinity;
    for (i = 0; i < 8; i++) { apply(i); format(i); var pen = penalty(); if (pen < low) { low = pen; best = i; } apply(i); }
    apply(best); format(best);
    return { n: n, at: function (row, col) { return m[row][col] === 1; } };
  }
  function matrix(text) {
    var bytes = utf8(String(text));
    for (var ver = 1; ver <= 6; ver++) if (bytes.length <= SPEC[ver][2] - 2) return build(bytes, ver);
    return null;
  }
  function svg(text, quiet) {
    var q = matrix(text); if (!q) return '';
    var z = quiet === undefined ? 4 : quiet, s = q.n + 2 * z, d = '';
    for (var r = 0; r < q.n; r++) for (var c = 0; c < q.n; c++) if (q.at(r, c)) d += 'M' + (c + z) + ' ' + (r + z) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + s + ' ' + s + '" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="' + s + '" height="' + s + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  return { matrix: matrix, svg: svg };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SGOQR;
