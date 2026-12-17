// The machine's TCP table for bench/playerstart.ts: whether the Windows runner's rare
// net::ERR_NO_BUFFER_SPACE (WSAENOBUFS on connect) comes with ephemeral ports used up, e.g. by
// TIME_WAIT left from the ~6 connections Chrome opens to each start's new server. Windows reads
// Get-NetTCPConnection (one PowerShell call per sample) and, once, netsh's dynamic port range,
// its excluded ranges and the Tcpip registry values; Linux reads /proc/net/tcp{,6} (no process).
// Other platforms, and any call that fails or takes over 10 s, give a sample with `error` set:
// a sample never throws. The parsers are pure, for tests/playerstart.test.ts.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export interface Conn { state: string; local: string; lport: number; remote: string; rport: number }
export interface PortRange { start: number; count: number }
export interface Excluded { ranges: number; ports: number; inDynamic: number; administered: number }
export interface TcpCounts {
  total: number; states: Record<string, number>; timeWait: number; timeWaitLoop: number; loop: number;
  /** Distinct local ports in the dynamic range held by any entry (any state), and that range's size. */
  dynPorts: number; dynSize: number;
}
export interface TcpSample extends Partial<TcpCounts> { ms: number; error?: string }
export interface TcpEnv { dynamic?: PortRange; excluded?: Excluded; registry?: Record<string, number>; ms: number; errors?: string[] }

const LOOP = /^(127\.|::1$|::ffff:127\.)/;
const short = (s: string): string => s.trim().split('\n').slice(0, 3).join(' | ').slice(0, 300);

/** Lines of `State LocalAddress LocalPort RemoteAddress RemotePort` (the PowerShell below writes them). */
export function parseConns(text: string): Conn[] {
  const out: Conn[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\w+) (\S+) (\d+) (\S+) (\d+)\s*$/.exec(line.trim());
    if (m) out.push({ state: m[1], local: m[2], lport: +m[3], remote: m[4], rport: +m[5] });
  }
  return out;
}

export function countConns(conns: Conn[], dyn?: PortRange): TcpCounts {
  const states: Record<string, number> = {}, ports = new Set<number>();
  let timeWait = 0, timeWaitLoop = 0, loop = 0;
  for (const c of conns) {
    states[c.state] = (states[c.state] ?? 0) + 1;
    const isLoop = LOOP.test(c.local) || LOOP.test(c.remote);
    if (isLoop) loop++;
    if (c.state === 'TimeWait') { timeWait++; if (isLoop) timeWaitLoop++; }
    if (dyn && c.lport >= dyn.start && c.lport < dyn.start + dyn.count) ports.add(c.lport);
  }
  return { total: conns.length, states, timeWait, timeWaitLoop, loop, dynPorts: ports.size, dynSize: dyn?.count ?? 0 };
}

/** `netsh int ipv4 show dynamicport tcp`. */
export function parseDynamicPort(text: string): PortRange | undefined {
  const s = /Start Port\s*:\s*(\d+)/i.exec(text), n = /Number of Ports\s*:\s*(\d+)/i.exec(text);
  return s && n ? { start: +s[1], count: +n[1] } : undefined;
}

/** `netsh int ipv4 show excludedportrange protocol=tcp`: rows `start end [*]` (* administered). */
export function parseExcluded(text: string, dyn?: PortRange): Excluded {
  const r: Excluded = { ranges: 0, ports: 0, inDynamic: 0, administered: 0 };
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s*(\*)?\s*$/.exec(line);
    if (!m) continue;
    const a = +m[1], b = +m[2];
    r.ranges++; r.ports += b - a + 1; if (m[3]) r.administered++;
    if (dyn) r.inDynamic += Math.max(0, Math.min(b, dyn.start + dyn.count - 1) - Math.max(a, dyn.start) + 1);
  }
  return r;
}

/** `reg query KEY`: the REG_DWORD values among `names` that the key has. */
export function parseReg(text: string, names = ['TcpTimedWaitDelay', 'MaxUserPort', 'TcpNumConnections', 'StrictTimeWaitSeqCheck']): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s+(\w+)\s+REG_DWORD\s+0x([0-9a-f]+)\s*$/i.exec(line);
    if (m && names.includes(m[1])) out[m[1]] = parseInt(m[2], 16);
  }
  return out;
}

const LINUX_STATES: Record<string, string> = { '01': 'Established', '02': 'SynSent', '03': 'SynReceived', '04': 'FinWait1', '05': 'FinWait2', '06': 'TimeWait', '07': 'Closed', '08': 'CloseWait', '09': 'LastAck', '0A': 'Listen', '0B': 'Closing' };
const procAddr = (hex: string): string => {
  if (hex.length === 8) return [6, 4, 2, 0].map((i) => parseInt(hex.slice(i, i + 2), 16)).join('.');
  if (hex === '00000000000000000000000001000000') return '::1';
  if (hex.startsWith('0000000000000000FFFF0000')) return `::ffff:${procAddr(hex.slice(24))}`;
  return hex;
};
/** /proc/net/tcp or tcp6, as the same entries. */
export function parseProcNet(text: string): Conn[] {
  const out: Conn[] = [];
  for (const line of text.split('\n').slice(1)) {
    const m = /^\s*\d+:\s+([0-9A-F]+):([0-9A-F]{4})\s+([0-9A-F]+):([0-9A-F]{4})\s+([0-9A-F]{2})/i.exec(line);
    if (m) out.push({ state: LINUX_STATES[m[5].toUpperCase()] ?? m[5], local: procAddr(m[1]), lport: parseInt(m[2], 16), remote: procAddr(m[3]), rport: parseInt(m[4], 16) });
  }
  return out;
}

const run = (cmd: string, args: string[]): string => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 10000, maxBuffer: 64 << 20, windowsHide: true });
  if (r.error) throw new Error(`${cmd}: ${(r.error as NodeJS.ErrnoException).code ?? r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} exit ${r.status ?? r.signal}: ${short(r.stderr || r.stdout)}`);
  return r.stdout;
};
const PS = 'foreach ($c in Get-NetTCPConnection -ErrorAction Stop) { "{0} {1} {2} {3} {4}" -f $c.State, $c.LocalAddress, $c.LocalPort, $c.RemoteAddress, $c.RemotePort }';
const TCPIP = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters';

/** Once per run: the dynamic port range, the excluded ranges and the registry values that bound TIME_WAIT. */
export function tcpEnv(): TcpEnv {
  const t = performance.now(), env: TcpEnv = { ms: 0 }, errors: string[] = [];
  const tryIt = (f: () => void): void => { try { f(); } catch (e) { errors.push(short((e as Error).message)); } };
  if (process.platform === 'win32') {
    tryIt(() => { env.dynamic = parseDynamicPort(run('netsh', ['int', 'ipv4', 'show', 'dynamicport', 'tcp'])); });
    tryIt(() => { env.excluded = parseExcluded(run('netsh', ['int', 'ipv4', 'show', 'excludedportrange', 'protocol=tcp']), env.dynamic); });
    tryIt(() => { env.registry = parseReg(run('reg', ['query', TCPIP])); });
  } else if (process.platform === 'linux') {
    tryIt(() => { const [a, b] = readFileSync('/proc/sys/net/ipv4/ip_local_port_range', 'utf8').trim().split(/\s+/).map(Number); env.dynamic = { start: a, count: b - a + 1 }; });
  } else errors.push(`no TCP table on ${process.platform}`);
  env.ms = Math.round(performance.now() - t);
  if (errors.length) env.errors = errors;
  return env;
}

/** The TCP table now, counted. Never throws: a failed sample has `error`. */
export function tcpSample(dyn?: PortRange): TcpSample {
  const t = performance.now();
  try {
    let conns: Conn[];
    if (process.platform === 'win32') conns = parseConns(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS]));
    else if (process.platform === 'linux') conns = ['/proc/net/tcp', '/proc/net/tcp6'].flatMap((f) => { try { return parseProcNet(readFileSync(f, 'utf8')); } catch { return []; } });
    else throw new Error(`no TCP table on ${process.platform}`);
    return { ...countConns(conns, dyn), ms: Math.round(performance.now() - t) };
  } catch (e) {
    return { ms: Math.round(performance.now() - t), error: short((e as Error).message) };
  }
}
