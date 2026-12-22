// Kiln for one operating system as one zip, Node inside: unzip it and `kiln new`, `kiln test`
// and the MCP server run with nothing else installed. The engine edition carries Electron's
// prebuilt runtime too (src/package.ts pins it), and `look`, `trial` and every other command
// that draws use it (src/chrome.ts) where no Chrome or Edge is installed.
//
// Node's official archive is fetched once (its SHA-256 written here), and only its program and
// licence are taken out. Electron's zip goes in unchanged, byte for byte, so the macOS app
// keeps Electron's own signature. Nothing is signed and nothing is uploaded.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { ELECTRON, electronZip, pinned } from './package.ts';
import { type Entry, entry, readZip, unpack, writeZip } from './zip.ts';

/** The Node every bundle carries, and the SHA-256 of each official archive (its SHASUMS256.txt). */
export const NODE = {
  version: '24.24.0',
  archive: {
    'linux-x64': { name: 'linux-x64.tar.gz', sha256: 'dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937' },
    'linux-arm64': { name: 'linux-arm64.tar.gz', sha256: 'b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8' },
    'darwin-x64': { name: 'darwin-x64.tar.gz', sha256: '584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272' },
    'darwin-arm64': { name: 'darwin-arm64.tar.gz', sha256: 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14' },
    'win32-x64': { name: 'win-x64.zip', sha256: '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc' },
    'win32-arm64': { name: 'win-arm64.zip', sha256: 'e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f' },
  } as Record<string, { name: string; sha256: string }>,
};

export const BUNDLE_PLATFORMS = Object.keys(NODE.archive).filter((p) => ELECTRON.sha256[p]);

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/**
 * What of Kiln goes in a bundle, relative to its root: what the commands read at run time
 * (the code, the player, the physics backends, the examples `guide` shows) and the licences.
 * Tests, docs, benchmarks and site stay out. npm's package takes the same list: package.json's
 * `files` is this, which tests/bundle.test.ts holds equal.
 */
export const KILN_FILES = ['package.json', 'README.md', 'LICENSE', 'LICENSE-MIT', 'LICENSE-APACHE', 'THIRD-PARTY.md', 'bin', 'src', 'web', 'backends', 'examples', 'templates'];

/** Every file under KILN_FILES, sorted, skipping node_modules and dot files. */
export function kilnFiles(root = ROOT): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    const at = join(root, rel);
    if (statSync(at).isDirectory()) {
      for (const n of readdirSync(at).sort()) if (n !== 'node_modules' && !n.startsWith('.')) walk(`${rel}/${n}`);
    } else out.push(rel);
  };
  for (const f of KILN_FILES) walk(f);
  return out.sort();
}

/** One file out of a tar archive (ustar: short names only, which is all that is asked of it). */
export function tarFile(tar: Buffer, want: string): Buffer | undefined {
  for (let p = 0; p + 512 <= tar.length;) {
    const head = tar.subarray(p, p + 512);
    if (head[0] === 0) return undefined;
    const field = (at: number, n: number): string => head.subarray(at, at + n).toString('utf8').replace(/\0.*$/s, '');
    const prefix = field(345, 155), name = prefix ? `${prefix}/${field(0, 100)}` : field(0, 100);
    const size = parseInt(field(124, 12).trim() || '0', 8);
    const type = String.fromCharCode(head[156] || 0x30);
    if (name === want && type === '0') return Buffer.from(tar.subarray(p + 512, p + 512 + size));
    p += 512 + Math.ceil(size / 512) * 512;
  }
  return undefined;
}

/** Node's program and licence for a platform, from its official archive. */
export async function nodeFiles(platform: string): Promise<{ program: Buffer; license: Buffer }> {
  const a = NODE.archive[platform];
  if (!a) throw new Error(`no Node for '${platform}' (one of: ${Object.keys(NODE.archive).join(' ')})`);
  const name = `node-v${NODE.version}-${a.name}`;
  const file = await pinned(name, `https://nodejs.org/dist/v${NODE.version}/${name}`, a.sha256);
  const top = name.replace(/\.(tar\.gz|zip)$/, '');
  if (a.name.endsWith('.zip')) {
    const all = readZip(file);
    const get = (n: string): Buffer => { const e = all.find((x) => x.name === `${top}/${n}`); if (!e) throw new Error(`${name} has no ${n}`); return unpack(e); };
    return { program: get('node.exe'), license: get('LICENSE') };
  }
  const tar = gunzipSync(readFileSync(file));
  const program = tarFile(tar, `${top}/bin/node`), license = tarFile(tar, `${top}/LICENSE`);
  if (!program || !license) throw new Error(`${name} has no bin/node or LICENSE`);
  return { program, license };
}

/** The `kiln` a player runs on Linux and macOS: Node beside it runs Kiln beside it (a link to it works too). */
export const unixStart = `#!/bin/sh
p=$0
while [ -L "$p" ]; do l=$(readlink "$p"); case $l in /*) p=$l ;; *) p=$(dirname "$p")/$l ;; esac; done
here=$(cd "$(dirname "$p")" && pwd -P)
exec "$here/node/node" "$here/lib/src/cli.ts" "$@"
`;

/** The same on Windows. */
export const windowsStart = '@echo off\r\n"%~dp0node\\node.exe" "%~dp0lib\\src\\cli.ts" %*\r\n';

/** Where Electron's program is inside the engine folder. */
export const engineProgram = (platform: string): string =>
  platform.startsWith('darwin') ? 'Electron.app/Contents/MacOS/Electron' : platform.startsWith('win32') ? 'electron.exe' : 'electron';

/** README.txt at the top of a bundle: the first commands, in an order that works, and the first-start warning. */
export const readme = (platform: string, engine: boolean): string => {
  const win = platform.startsWith('win32');
  const kiln = win ? 'kiln.cmd' : './kiln';
  return [
    `Kiln ${JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version} for ${platform}, with Node ${NODE.version}${engine ? ` and Electron ${ELECTRON.version} (its Chromium draws the pictures)` : ''}.`,
    '',
    'Nothing to install: unzip and run, from this folder:',
    `  ${kiln} new mygame`,
    `  ${kiln} solve mygame/game.kiln --out mygame/game.input   (finds the keys that win it)`,
    `  ${kiln} test mygame                                      (plays them and checks the game)`,
    `  ${kiln} guide`,
    '',
    `The MCP server: ${kiln} mcp. \`kiln new\` writes a .mcp.json that starts it with this folder's Node.`,
    engine ? 'Pictures (look, trial) use the engine in engine/ when no KILN_CHROME is set.' : 'Pictures (look, trial) need Chrome or Edge installed, or KILN_CHROME set to one.',
    '',
    'Nothing here is signed: the first start may be stopped by the system.',
    win ? 'Windows: SmartScreen may say "Windows protected your PC"; More info, then Run anyway.'
      : platform.startsWith('darwin') ? 'macOS: if a downloaded zip was unpacked by Finder, run once: xattr -dr com.apple.quarantine <this folder>'
        : 'Linux: the zip keeps the programs executable when unpacked with unzip.',
    '',
    `Licences: Kiln is MIT OR Apache-2.0 (lib/LICENSE); what else is inside is listed in lib/THIRD-PARTY.md, Node's in node/LICENSE${engine ? ", Electron's and Chromium's in engine/LICENSE and engine/LICENSES.chromium.html" : ''}.`,
    '',
  ].join(win ? '\r\n' : '\n');
};

/** Kiln for `platform` as one zip; with `engine`, Electron's runtime in engine/. */
export async function bundle(platform: string, outZip: string, opts: { engine?: boolean } = {}): Promise<{ platform: string; engine: boolean; top: string; files: number; bytes: number; unpacked: number }> {
  if (!BUNDLE_PLATFORMS.includes(platform)) throw new Error(`no bundle for '${platform}' (one of: ${BUNDLE_PLATFORMS.join(' ')})`);
  const engine = !!opts.engine, win = platform.startsWith('win32');
  const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version as string;
  const top = `kiln-${version}-${platform}${engine ? '-engine' : ''}/`;
  const node = await nodeFiles(platform);
  const entries: Entry[] = [];
  let unpacked = 0;
  const add = (name: string, bytes: Buffer, mode?: number): void => { entries.push(entry(top + name, bytes, mode)); unpacked += bytes.length; };
  add(win ? 'kiln.cmd' : 'kiln', Buffer.from(win ? windowsStart : unixStart), 0o100755);
  add('README.txt', Buffer.from(readme(platform, engine)));
  add(win ? 'node/node.exe' : 'node/node', node.program, 0o100755);
  add('node/LICENSE', node.license);
  for (const f of kilnFiles()) add(`lib/${f}`, readFileSync(join(ROOT, f)));
  // What src/bundled.ts reads: that this Kiln is a bundle, and where its engine is.
  add('lib/bundle.json', Buffer.from(JSON.stringify({ platform, node: NODE.version, ...(engine ? { electron: ELECTRON.version, engine: `../engine/${engineProgram(platform)}` } : {}) }) + '\n'));
  if (engine) {
    for (const e of readZip(await electronZip(platform))) {
      entries.push({ ...e, name: `${top}engine/${e.name}` });
      unpacked += e.size;
    }
  }
  const bytes = writeZip(outZip, entries);
  return { platform, engine, top: top.slice(0, -1), files: entries.length, bytes, unpacked };
}
