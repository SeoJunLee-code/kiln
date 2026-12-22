// Packages for players who have no Kiln and maybe no browser:
// - `html5`: the build as one zip with index.html at its root, the form itch.io and other
//   game sites take for a web game.
// - `electron`: the game inside Electron's prebuilt runtime for Windows, macOS or Linux, so
//   it runs with the browser engine in the package (no Chrome or Edge needed). The prebuilt
//   zip is fetched once from Electron's GitHub releases, checked against the SHA-256 written
//   here, kept in a cache, and its entries are copied into the package byte for byte.
// Neither signs anything nor uploads anything.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.ts';
import { stage } from './desktop.ts';
import { type Entry, entry, readZip, writeZip } from './zip.ts';

/** The Electron every package is made with, and the SHA-256 of each prebuilt zip (its SHASUMS256.txt). */
export const ELECTRON = {
  version: '45.6.1',
  sha256: {
    'linux-x64': 'c0970f342bf3d1483195437015f1bb0d319478f6c3d210d538ed21e4222f6a3c',
    'linux-arm64': '1943c907c218ad10579a0cab7b2a0e19c4ad3c3c0206f571de58b1cdba536213',
    'win32-x64': 'e7677a96d51a3c6f4eb6b3d9fc68600f50720e31b9d9ce2f5afab1bbe091348d',
    'win32-arm64': 'f359c6cd94b73532a42a4d2837994ccf52c45afb59b592dac12279f24476edc9',
    'darwin-x64': '038b5d278513e9044f99d6848cb6fbe1fdf86665fc6ac620e4f08e8956130352',
    'darwin-arm64': 'dc75a922132e76691ab5fbbbd35c57faf0f584752ceb047cdb1cd207b3711eec',
  } as Record<string, string>,
};

export const PLATFORMS = Object.keys(ELECTRON.sha256);
export const hostPlatform = (): string => `${process.platform}-${process.arch}`;

const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const here = (f: string): string => fileURLToPath(new URL(f, import.meta.url));

/** The game's build as a zip whose root holds index.html. Returns its files and size. */
export function html5(sceneFile: string, outZip: string, opts: { panel?: boolean } = {}): { files: number; bytes: number; skipped: string[]; remote: string[]; warnings: string[] } {
  const temp = mkdtempSync(join(tmpdir(), 'kiln-html5-'));
  try {
    const b = build(sceneFile, temp, opts);
    const names = [...new Set(b.written)].sort();
    const bytes = writeZip(outZip, names.map((n) => entry(n, readFileSync(join(temp, n)))));
    return { files: names.length, bytes, skipped: b.skipped, remote: b.remote, warnings: b.warnings };
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

/** Where fetched Electron zips are kept: KILN_CACHE, or the user's cache folder. */
export function cacheDir(): string {
  const base = process.env.KILN_CACHE ?? (process.platform === 'win32' ? process.env.LOCALAPPDATA ?? homedir()
    : process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'));
  return join(base, 'kiln');
}

/** A file fetched once from `url`, checked against its SHA-256, and kept in the cache. */
export async function pinned(name: string, url: string, want: string, waits = [1000, 3000, 9000]): Promise<string> {
  const file = join(cacheDir(), name);
  if (existsSync(file) && sha256(readFileSync(file)) === want) return file;
  const bytes = await download(url, file, waits);
  const got = sha256(bytes);
  if (got !== want) throw new Error(`${name}: SHA-256 ${got}, expected ${want}`);
  mkdirSync(cacheDir(), { recursive: true });
  writeFileSync(`${file}.part`, bytes);
  renameSync(`${file}.part`, file);
  return file;
}

/**
 * The bytes at `url`. A server's own failure (5xx) and a connection that does not open or is cut off are
 * tried again after each of `waits` (ms); any other answer (404, 403) is the answer. `file` is where the
 * bytes are to be kept, named when it fails for good so that a person can put them there.
 */
async function download(url: string, file: string, waits: number[]): Promise<Buffer> {
  for (let i = 0; ; i++) {
    let why: string;
    try {
      const res = await fetch(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      await res.body?.cancel();
      why = String(res.status);
      if (res.status < 500) throw new Error(`fetching ${url}: ${why}`, { cause: 'answer' });
    } catch (e) {
      if ((e as Error).cause === 'answer') throw e;
      // fetch says only "fetch failed" or "terminated"; its cause says what happened.
      const c = (e as Error).cause as { code?: string; message?: string } | undefined;
      why = c?.code ?? c?.message ?? (e as Error).message;
    }
    if (i >= waits.length) throw new Error(`fetching ${url}: ${why}, after ${i + 1} tries (hint: run it again later, or download that file yourself and save it as ${file})`);
    await new Promise((ok) => setTimeout(ok, waits[i]));
  }
}

/** The prebuilt Electron zip for a platform: from the cache, else fetched and checked. */
export async function electronZip(platform: string): Promise<string> {
  const want = ELECTRON.sha256[platform];
  if (!want) throw new Error(`no Electron for '${platform}' (one of: ${PLATFORMS.join(' ')})`);
  const name = `electron-v${ELECTRON.version}-${platform}.zip`;
  return pinned(name, `https://github.com/electron/electron/releases/download/v${ELECTRON.version}/${name}`, want);
}

/** Where things go in the package: the program's name, and the folder Electron runs the app from. */
export function layout(platform: string, title: string): { rename: (name: string) => string | undefined; app: string; program: string } {
  if (platform.startsWith('darwin')) {
    return {
      rename: (n) => (n.startsWith('Electron.app/') ? `${title}.app/${n.slice('Electron.app/'.length)}` : undefined),
      app: `${title}.app/Contents/Resources/app/`,
      program: `${title}.app/Contents/MacOS/Electron`,
    };
  }
  const exe = platform.startsWith('win32') ? '.exe' : '';
  // On Linux the program is a script (linuxStart) that starts Electron, renamed TITLE.bin.
  const program = platform.startsWith('linux') ? `${title}.bin` : `${title}${exe}`;
  return {
    // Electron's own sample app is left out: resources/app takes its place.
    rename: (n) => (n === 'resources/default_app.asar' ? undefined : `${title}/${n === `electron${exe}` ? program : n}`),
    app: `${title}/resources/app/`,
    program: `${title}/${title}${exe}`,
  };
}

/**
 * The program a Linux player starts. A zip cannot keep chrome-sandbox setuid root, and where
 * the namespace sandbox is refused too (Ubuntu 24.04's AppArmor) Chromium stops before any of
 * the app runs. So without a setuid helper Electron is started with --no-sandbox, here, on its
 * command line; the window shows only this game's own server.
 */
export const linuxStart = (title: string): string => `#!/bin/sh
here=$(dirname "$(readlink -f "$0")")
if [ -u "$here/chrome-sandbox" ] && [ "$(stat -c %u "$here/chrome-sandbox")" = 0 ]; then
  exec "$here/${title}.bin" "$@"
fi
exec "$here/${title}.bin" --no-sandbox "$@"
`;

/** The game in Electron for `platform`, as one zip. */
export async function electron(sceneFile: string, outZip: string, opts: { platform?: string; panel?: boolean } = {}): Promise<{ out: string; platform: string; program: string; files: number; bytes: number; skipped: string[]; remote: string[]; warnings: string[] }> {
  const platform = opts.platform ?? hostPlatform();
  const runtime = await electronZip(platform);
  const temp = mkdtempSync(join(tmpdir(), 'kiln-electron-'));
  try {
    const { files, skipped, remote, warnings, title } = stage(sceneFile, temp, opts);
    const at = layout(platform, title);
    const entries: Entry[] = [];
    for (const e of readZip(runtime)) {
      const name = at.rename(e.name);
      if (name !== undefined) entries.push({ ...e, name });
    }
    if (platform.startsWith('linux')) entries.push(entry(at.program, Buffer.from(linuxStart(title)), 0o100755));
    entries.push(entry(`${at.app}package.json`, Buffer.from(JSON.stringify({ name: title, productName: title, version: '1.0.0', main: 'launcher.cjs', private: true }))));
    for (const f of ['launcher.cjs', 'window.cjs']) entries.push(entry(at.app + f, readFileSync(here(f))));
    for (const f of [...files, 'kiln-desktop.json']) entries.push(entry(`${at.app}game/${f}`, readFileSync(join(temp, f))));
    const out = resolve(outZip);
    const bytes = writeZip(out, entries);
    return { out, platform, program: at.program, files: files.length, bytes, skipped, remote, warnings };
  } finally { rmSync(temp, { recursive: true, force: true }); }
}
