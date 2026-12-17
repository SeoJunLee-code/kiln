// Reads the artifacts of .github/workflows/playerstart.yml (downloaded with `gh run download`,
// one folder per shard) and says per shard how often the player did not start, how long starts
// took, and for each failure where its time went. A shard is the first folder under the root.
//
//   node bench/playerstart-report.ts DIR
//
// Files read in each shard: *.jsonl (src/look.ts startLine per openPlayer call, and the
// bench/playerstart.ts info/error/summary lines), loops.txt (one `iter=I exit=E seconds=S` per
// test-file loop), the bench:"tcp" lines (bench/tcpstate.ts: the TCP table every 200 opens and
// after each failure) and *.log (consoles: the player-start: lines of failures the jsonl lacks).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = process.argv[2];
if (!root) { console.error('usage: node bench/playerstart-report.ts DIR'); process.exit(2); }

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });
const shards = new Map<string, string[]>();
for (const f of files(root)) {
  const r = relative(root, f), name = r.includes(sep) ? r.split(sep)[0] : '.';
  shards.set(name, [...(shards.get(name) ?? []), f]);
}

const q = (xs: number[], p: number): number | string => { const s = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : '-'; };
const dist = (xs: number[]): string => `n=${xs.length} p50=${q(xs, 0.5)} p90=${q(xs, 0.9)} p99=${q(xs, 0.99)} max=${q(xs, 1)}`;
const pct = (a: number, b: number): string => b ? `${(100 * a / b).toFixed(3)}%` : '-';

/** player-start: blocks from a failure message or a console log, by `seq|total` of their stages line. */
function blocks(text: string, into: Map<string, string[]>): void {
  let cur: string[] | undefined;
  // A reporter may print the message as one string with its newlines escaped.
  for (const line of text.replace(/\\n/g, '\n').split('\n')) {
    const m = /player-start: (.*)$/.exec(line);
    if (!m) { cur = undefined; continue; }
    const body = m[1];
    const s = /^stages ms: .*total=(\d+) seq=(\d+)/.exec(body);
    if (s) { const k = `${s[2]}|${s[1]}`; if (into.has(k)) { cur = undefined; continue; } into.set(k, cur = []); }
    cur?.push(body);
  }
}

const tcpLine = (t: any): string => `TimeWait ${t.timeWait} (loopback ${t.timeWaitLoop}), total ${t.total} (loopback ${t.loop}), dynamic ports in use ${t.dynPorts}/${t.dynSize}`;

const all = { ready: [] as number[], raf: [] as number[], canvas: [] as number[], adapter: [] as number[], sockets: [] as number[], portReused: 0, portReusedFailed: 0 };
for (const [name, fs] of [...shards].sort()) {
  const starts: any[] = [], errors: any[] = [], tcp: any[] = [], loops: string[] = [], said = new Map<string, string[]>();
  let info: any;
  for (const f of fs) {
    const text = readFileSync(f, 'utf8');
    if (f.endsWith('.jsonl')) {
      for (const l of text.split('\n')) {
        if (!l.trim()) continue;
        let r: any; try { r = JSON.parse(l); } catch { continue; }
        if (r.bench === 'tcp') tcp.push(r);
        else if (r.bench) { if (r.info) info = r.info; if (r.error) { errors.push(r.error); blocks(r.error.message, said); } } else starts.push(r);
      }
    } else if (/loops\.txt$/.test(f)) loops.push(...text.split('\n').filter((l) => l.startsWith('iter=')));
    else if (/\.(log|txt)$/.test(f)) blocks(text, said);
  }
  const failed = starts.filter((r) => !r.ok), ok = starts.filter((r) => r.ok);
  console.log(`\n== ${name}${info ? ` (${info.mode} burn=${info.burn}; ${info.cpus} cpus ${info.cpu}; ${info.memGB} GB; ${info.agent?.match(/Chrome\/\S+/)?.[0] ?? info.agent})` : ''}`);
  console.log(`opens ${starts.length}, start failures ${failed.length} (${pct(failed.length, starts.length)}), other errors ${errors.length - errors.filter((e) => /player-start:/.test(e.message)).length}`);
  if (loops.length) console.log(`test loops: ${loops.length}, failed ${loops.filter((l) => !/exit=0\b/.test(l)).length}: ${loops.join('; ')}`);
  console.log(`total ms: ${dist(starts.map((r) => r.total))}`);
  const ready = ok.map((r) => r.kilnReadyAt), raf = ok.map((r) => r.firstRaf).filter((x) => x != null);
  const canvas = ok.map((r) => Math.max(0, ...(r.canvas ?? []).map((c: any[]) => c[2]))), adapter = ok.flatMap((r) => (r.gpu ?? []).filter((g: any[]) => g[0] === 'requestAdapter' && g[2] != null).map((g: any[]) => g[2]));
  console.log(`successes: kilnReadyAt ${dist(ready)}\n           firstRaf ${dist(raf)}\n           max getContext ms ${dist(canvas)}\n           requestAdapter ms ${dist(adapter)}`);
  all.ready.push(...ready); all.raf.push(...raf); all.canvas.push(...canvas); all.adapter.push(...adapter);
  // Connections: TCP sockets the server accepted per start, Chrome's distinct connection ids and responses on a reused one; ports an earlier start had.
  const traced = starts.filter((r) => r.net);
  if (traced.length) {
    const reusedPort = starts.filter((r) => r.portReused);
    console.log(`connections: sockets/start ${dist(traced.map((r) => r.sockets))}\n             chrome conns/start ok ${dist(ok.filter((r) => r.net).map((r) => r.net.conns))}; failed ${failed.filter((r) => r.net).map((r) => r.net.conns).join(' ') || '-'}\n             reused responses/start ok ${dist(ok.filter((r) => r.net).map((r) => r.net.reused))}; failed ${failed.filter((r) => r.net).map((r) => r.net.reused).join(' ') || '-'}`);
    console.log(`port reused: ${reusedPort.length} starts, ${reusedPort.filter((r) => !r.ok).length} failed (of ${failed.length} failures)`);
    all.sockets.push(...traced.map((r) => r.sockets)); all.portReused += reusedPort.length; all.portReusedFailed += reusedPort.filter((r) => !r.ok).length;
  }
  tcp.sort((x, y) => x.seq - y.seq || x.s - y.s);
  const counted = tcp.filter((t) => !t.error);
  /** The first sample at or after a failure's seq: the one taken right after it. */
  const tcpAt = (seq: number): string => {
    const t = tcp.find((x) => x.seq >= seq);
    if (!t) return 'tcp after: none';
    if (t.error) return `tcp after (seq ${t.seq}, ${t.why}): error ${t.error}`;
    return `tcp after (seq ${t.seq}, ${t.why}, ${t.ms} ms): ${tcpLine(t)}; states ${Object.entries(t.states).map(([k, v]) => `${k}=${v}`).join(' ')}`;
  };
  if (tcp.length) {
    const env = tcp.find((t) => t.env)?.env;
    if (env) console.log(`tcp env: dynamic ${env.dynamic ? `${env.dynamic.start}+${env.dynamic.count}` : '-'}; excluded ${env.excluded ? `${env.excluded.ranges} ranges ${env.excluded.ports} ports (${env.excluded.inDynamic} in dynamic, ${env.excluded.administered} administered)` : '-'}; registry ${Object.entries(env.registry ?? {}).map(([k, v]) => `${k}=${v}`).join(' ') || 'none set'}${env.errors ? `; errors: ${env.errors.join('; ')}` : ''}`);
    const mm = (xs: number[]): string => `min=${q(xs, 0)} med=${q(xs, 0.5)} max=${q(xs, 1)}`;
    console.log(`tcp samples ${tcp.length} (${tcp.length - counted.length} failed; sample ms ${mm(tcp.map((t) => t.ms))}): total ${mm(counted.map((t) => t.total))}; TimeWait ${mm(counted.map((t) => t.timeWait))}; loopback TimeWait ${mm(counted.map((t) => t.timeWaitLoop))}; dynamic ports in use ${mm(counted.map((t) => t.dynPorts))} of ${counted[0]?.dynSize ?? '-'}`);
    console.log(`  TimeWait/total by seq: ${tcp.map((t) => `${t.seq}${t.why === 'fail' ? '!' : ''}:${t.error ? 'err' : `${t.timeWait}/${t.total}`}`).join(' ')}`);
  }
  for (const r of failed) {
    const s = r.stages ?? {}, p = r.page ?? {};
    const held = `served ${s.served ?? '-'}, open ${s.opened != null ? s.opened - (s.launched ?? s.served) : '-'}, poll ${s.polled != null && s.opened != null ? s.polled - s.opened : '-'}`;
    console.log(`  FAIL ${r.scene}${r.query ? `?${r.query}` : ''} seq=${r.seq} ${r.borrowed ? 'borrowed' : 'own'} total=${r.total}: ${held}`);
    console.log(`    page open ms: ${Object.entries(p).map(([k, v]) => `${k}=${v}`).join(' ') || '-'}; poll ticks=${r.ticks ?? '-'} maxGap=${r.maxGap ?? '-'}; firstRaf=${r.firstRaf ?? '-'} longtaskMax=${r.longtaskMax ?? '-'} loopMax=${r.loopMax ?? '-'}`);
    console.log(`    canvas: ${(r.canvas ?? []).map((c: any[]) => `${c[0]}@${c[1]}+${c[2]}`).join(' ') || 'none'}; gpu: ${(r.gpu ?? []).map((g: any[]) => `${g[0]}@${g[1]}+${g[2] ?? 'pending'}${g[3] === false ? ' fail' : ''}`).join(' ') || 'none'}`);
    console.log(`    lastClose: ${r.lastClose ? `${r.lastClose.how} ${r.lastClose.ms}ms answered=${r.lastClose.answered}` : 'none'}; open reached=${r.reached ?? '-'}; error: ${r.error ?? '-'}`);
    if (r.net) console.log(`    net: ${Object.entries(r.net).map(([k, v]) => `${k}=${v}`).join(' ')}; never sent: ${r.neverSent?.join(' ') || 'none'}; sockets=${r.sockets ?? '-'} port=${r.port ?? '-'} reused=${r.portReused ? 'yes' : 'no'}`);
    const lines = said.get(`${r.seq}|${r.total}`) ?? [];
    for (const l of lines.filter((x) => /^(poll:|resources|server|page:|chrome stderr|net|sockets|port:)/.test(x))) console.log(`    ${l.slice(0, 600)}`);
    if (!lines.length) console.log('    (no player-start: lines found for it in the shard\'s jsonl or logs)');
    if (tcp.length) console.log(`    ${tcpAt(r.seq)}`);
  }
  for (const e of errors.filter((x) => !/player-start:/.test(x.message))) {
    console.log(`  ERROR #${e.n} ${e.item} after ${e.ms} ms: ${e.message.split('\n')[0].slice(0, 300)}`);
    if (tcp.length) console.log(`    ${tcpAt(e.n)}`);
  }
}
console.log(`\n== all successes: kilnReadyAt ${dist(all.ready)}; firstRaf ${dist(all.raf)}; max getContext ms ${dist(all.canvas)}; requestAdapter ms ${dist(all.adapter)}`);
if (all.sockets.length) console.log(`== all starts: sockets/start ${dist(all.sockets)}; port reused ${all.portReused} starts, ${all.portReusedFailed} of them failed`);
