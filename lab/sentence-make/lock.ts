// Takes from a thread every global that reaches outside the world a part is given: files, network,
// clocks, chance, other threads, code made from text. Called before given code is loaded, by the
// threads that prove it (givenwork.ts, and givenplay.ts in the page) and nowhere else.

/** All that is left: values, containers and arithmetic. */
const KEEP = new Set(['Object', 'Array', 'Number', 'String', 'Boolean', 'Symbol', 'BigInt', 'Math', 'JSON', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError', 'SuppressedError', 'RegExp', 'Promise', 'Reflect', 'Proxy', 'Iterator', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'NaN', 'Infinity', 'undefined', 'ArrayBuffer', 'DataView', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float16Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'TextEncoder', 'TextDecoder', 'globalThis', 'constructor', 'toString', 'toLocaleString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__', '__proto__']);

export function lock(): void {
  const G = globalThis as Record<string, unknown>;
  const no = (): never => { throw new Error('a part may not make code from text'); };
  for (const f of [function () { /* */ }, async function () { /* */ }, function* () { /* */ }, async function* () { /* */ }]) Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: no, writable: false, configurable: false });
  Object.defineProperty(Math, 'random', { value: () => { throw new Error('Math.random differs from run to run: w.rand()'); } });
  // In a page a thread's functions stand on the prototypes of its global, not on itself.
  for (let o: object | null = globalThis; o && o !== Object.prototype; o = Object.getPrototypeOf(o) as object | null) for (const k of Reflect.ownKeys(o)) {
    if (KEEP.has(k as string)) continue;
    try { if (!Reflect.deleteProperty(o, k)) Object.defineProperty(o, k, { value: undefined }); } catch { /* what cannot go is looked at below */ }
  }
  const left: string[] = [];
  for (let o: object | null = globalThis; o && o !== Object.prototype; o = Object.getPrototypeOf(o) as object | null) for (const k of Reflect.ownKeys(o)) if (typeof k === 'string' && !KEEP.has(k) && (typeof G[k] === 'function' || (typeof G[k] === 'object' && G[k]))) left.push(k); // (a number that cannot go reaches nothing)
  if (left.length) throw new Error(`this thread still reaches ${[...new Set(left)].join(' ')}`);
}
