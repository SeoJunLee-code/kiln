import sys
p=sys.argv[1]+'/backends/box3d/index.ts'; s=open(p).read()
def r(a,b):
    global s
    assert a in s,a[:60]; s=s.replace(a,b,1)
r("    addBody(key: number, b: BodyDesc): void {\n","    addBody(key: number, b: BodyDesc): void {\n      if (b.kind === 'dynamic') SIZES.set(key, [b.half[0], b.half[1], b.half[2]]);\n")
r("    cast(half: number[], at: number[], dir: number[], max: number): { dist: number; key: number } | null {\n","""    cast(half: number[], at: number[], dir: number[], max: number): { dist: number; key: number } | null {
      let best: { dist: number; key: number } | null = null;
      for (const [key, z] of SIZES) {
        this.read(key, RD);
        const D = [RD[0] - at[0], RD[1] - at[1], RD[2] - at[2]], rr = Math.hypot(z[0], z[1], z[2]) + max;
        if (Math.abs(D[0]) > half[0] + rr || Math.abs(D[1]) > half[1] + rr || Math.abs(D[2]) > half[2] + rr) continue;
        const x = RD[3], y = RD[4], q = RD[5], w = RD[6];
        const B = [[1 - 2 * (y * y + q * q), 2 * (x * y + q * w), 2 * (x * q - y * w)], [2 * (x * y - q * w), 1 - 2 * (x * x + q * q), 2 * (y * q + x * w)], [2 * (x * q + y * w), 2 * (y * q - x * w), 1 - 2 * (x * x + y * y)]];
        const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], axes = [...E, ...B];
        for (const a of E) for (const c of B) { const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]], l = Math.hypot(n[0], n[1], n[2]); if (l > 1e-3) axes.push(n.map((v) => v / l)); }
        let enter = -Infinity, leave = Infinity, least = Infinity, into = 0;
        for (const n of axes) {
          let R = 0; for (let k = 0; k < 3; k++) R += half[k] * Math.abs(n[k]) + z[k] * Math.abs(B[k][0] * n[0] + B[k][1] * n[1] + B[k][2] * n[2]);
          const d = D[0] * n[0] + D[1] * n[1] + D[2] * n[2], v = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2], o = R - Math.abs(d);
          if (o < least - 1e-7) { least = o; into = v * (d >= 0 ? 1 : -1); }
          if (Math.abs(v) < 1e-9) { if (o <= 0) { enter = Infinity; break; } continue; }
          const a = (d - R) / v, b = (d + R) / v; enter = Math.max(enter, Math.min(a, b)); leave = Math.min(leave, Math.max(a, b));
        }
        if (enter >= leave || leave <= 0 || enter > max) continue;
        if (enter < 0 && into <= 1e-9) continue;
        const dist = Math.max(0, enter);
        if (!best || dist < best.dist || (dist === best.dist && key < best.key)) best = { dist, key };
      }
      return best;
""")
r("function wrap(","const SIZES = new Map<number, number[]>(), RD = new Float64Array(13);\nfunction wrap(")
r("    removeBody(key: number): void {","    removeBody(key: number): void { SIZES.delete(key);")
r("    free(): void {","    free(): void { SIZES.clear();")
open(p,'w').write(s)
