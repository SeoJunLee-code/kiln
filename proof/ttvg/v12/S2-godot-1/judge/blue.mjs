import fs from 'fs'; import zlib from 'zlib';
const dir = process.argv[2];
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.png')).sort()) {
  const b = fs.readFileSync(dir + '/' + f); let p = 8, w, h, ct, idat = [];
  while (p < b.length) { const len = b.readUInt32BE(p); const t = b.toString('ascii', p + 4, p + 8); const d = b.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } if (t === 'IDAT') idat.push(d); p += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat)); const bpp = ct === 6 ? 4 : 3; const stride = w * bpp;
  const out = Buffer.alloc(h * stride); let cnt = 0;
  for (let y = 0; y < h; y++) { const ft = raw[y * (stride + 1)]; for (let x = 0; x < stride; x++) {
    const rv = raw[y * (stride + 1) + 1 + x]; const a = x >= bpp ? out[y * stride + x - bpp] : 0; const up = y ? out[(y - 1) * stride + x] : 0; const c = (x >= bpp && y) ? out[(y - 1) * stride + x - bpp] : 0;
    let v; if (ft === 0) v = rv; else if (ft === 1) v = rv + a; else if (ft === 2) v = rv + up; else if (ft === 3) v = rv + ((a + up) >> 1); else { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); v = rv + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c); }
    out[y * stride + x] = v & 255; } }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * stride + x * bpp; const r = out[i], g = out[i + 1], bl = out[i + 2]; if (bl > 120 && r < 90 && g < 120 && bl - g > 60) cnt++; }
  console.log(f, cnt);
}
