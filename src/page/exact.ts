// Math that gives the same bits on every machine. What IEEE 754 fixes (+ - * / and the root) is the machine's; the rest is worked out here
// from those alone, because browsers and operating systems differ in the last bit of a sine. Good to about 1e-15 of the value.
const { floor, abs, sqrt, round, PI } = Math;
const P1 = 1.5707963267341256, P2 = 6.077100506506192e-11, LN2 = 0.6931471805599453, E1 = 0.693147180369123816490, E2 = 1.90821492927058770002e-10;

const near0 = (x: number): number => { const z = x * x; return x * (1 + z * (-1 / 6 + z * (1 / 120 + z * (-1 / 5040 + z * (1 / 362880 + z * (-1 / 39916800 + z * (1 / 6227020800 + z * (-1 / 1307674368000)))))))); };
const near1 = (x: number): number => { const z = x * x; return 1 + z * (-0.5 + z * (1 / 24 + z * (-1 / 720 + z * (1 / 40320 + z * (-1 / 3628800 + z * (1 / 479001600 + z * (-1 / 87178291200))))))); };
function turn(x: number, by: number): number {
  if (!Number.isFinite(x)) return NaN;
  const n = round(x / (PI / 2)), r = x - n * P1 - n * P2, q = (((n + by) % 4) + 4) % 4;
  return q === 0 ? near0(r) : q === 1 ? near1(r) : q === 2 ? -near0(r) : -near1(r);
}
const sin = (x: number): number => (x === 0 ? x : turn(x, 0)), cos = (x: number): number => turn(x, 1), tan = (x: number): number => sin(x) / cos(x);
function atan(x: number): number {
  if (x !== x) return NaN;
  if (x < 0) return -atan(-x);
  if (x > 1) return PI / 2 - atan(1 / x);
  // Twice halved, then the series.
  let y = x; for (let i = 0; i < 2; i++) y = y / (1 + sqrt(1 + y * y));
  const z = y * y; let s = 0; for (let k = 23; k >= 1; k -= 2) s = 1 / k - z * s;
  return 4 * y * s;
}
function atan2(y: number, x: number): number {
  if (x > 0) return atan(y / x);
  if (x < 0) return y < 0 || Object.is(y, -0) ? atan(y / x) - PI : atan(y / x) + PI;
  return y > 0 ? PI / 2 : y < 0 ? -PI / 2 : Object.is(x, -0) ? (Object.is(y, -0) ? -PI : PI) : y;
}
const two = (n: number): number => { let r = 1, b = n < 0 ? 0.5 : 2, k = abs(n); if (k > 1100) return n < 0 ? 0 : Infinity; while (k) { if (k & 1) r *= b; b *= b; k >>= 1; } return r; };
function exp(x: number): number {
  if (x !== x) return NaN; if (x > 709.8) return Infinity; if (x < -745.2) return 0;
  const n = round(x / LN2), r = x - n * E1 - n * E2; let s = 1; for (let k = 16; k >= 1; k--) s = 1 + (r * s) / k;
  return n < -1000 ? s * two(-1000) * two(n + 1000) : s * two(n);
}
function log(x: number): number {
  if (!(x >= 0)) return NaN; if (x === 0) return -Infinity; if (x === Infinity) return x;
  let n = 0; while (x >= 2 ** 32) { x /= 2 ** 32; n += 32; } while (x < 2 ** -32) { x *= 2 ** 32; n -= 32; } while (x > 1.4142135623730951) { x /= 2; n++; } while (x < 0.7071067811865476) { x *= 2; n--; }
  const f = (x - 1) / (x + 1), z = f * f; let s = 0; for (let k = 25; k >= 1; k -= 2) s = 1 / k + z * s;
  return n * E1 + (2 * f * s + n * E2);
}
function pow(x: number, y: number): number {
  if (y === 2) return x * x; if (y === 0) return 1; if (x !== x || y !== y) return NaN;
  if (floor(y) === y && abs(y) <= 1024) { let r = 1, b = x, k = abs(y); while (k) { if (k & 1) r *= b; b *= b; k = floor(k / 2); } return y < 0 ? 1 / r : r; }
  if (y === 0.5) return sqrt(x);
  return x < 0 ? (floor(y) === y ? (y % 2 ? -1 : 1) * exp(y * log(-x)) : NaN) : x === 0 ? (y > 0 ? 0 : Infinity) : exp(y * log(x));
}
const asin = (x: number): number => (abs(x) > 1 ? NaN : atan2(x, sqrt((1 - x) * (1 + x))));

/** What a game has as `Math`; `random` is the game's own row of numbers. */
export function mathOf(random: () => number): Math {
  const m: Record<string, unknown> = {};
  for (const k of Object.getOwnPropertyNames(Math)) m[k] = (Math as unknown as Record<string, unknown>)[k];
  return Object.assign(m, {
    random, sin, cos, tan, atan, atan2, asin, acos: (x: number) => (abs(x) > 1 ? NaN : PI / 2 - asin(x)), exp, log, pow,
    log2: (x: number) => log(x) / LN2, log10: (x: number) => log(x) / 2.302585092994046, log1p: (x: number) => log(1 + x), expm1: (x: number) => exp(x) - 1,
    hypot: (...a: number[]) => { let s = 0; for (const v of a) s += v * v; return sqrt(s); }, cbrt: (x: number) => (x < 0 ? -exp(log(-x) / 3) : x === 0 ? x : exp(log(x) / 3)),
    sinh: (x: number) => (exp(x) - exp(-x)) / 2, cosh: (x: number) => (exp(x) + exp(-x)) / 2, tanh: (x: number) => (abs(x) > 20 ? Math.sign(x) : (exp(2 * x) - 1) / (exp(2 * x) + 1)),
  }) as unknown as Math;
}
export { sin, cos, atan2, PI };
/** Numbers in [0, 1) from a seed (mulberry32). */
export function rows(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
