import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { sidecars } from './build.ts';
import { launch } from './chrome.ts';
import type { Browser, Page } from './chrome.ts';
import { decodePng, summarize } from './png.ts';
import type { Picture } from './png.ts';
import { serve } from './serve.ts';

// Switches that let a headless browser draw with a GPU or, without one, in software.
// Measured in spikes/RESULTS.md; the Vulkan switch breaks adapter lookup on Windows.
export const GPU_SWITCHES = ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', ...(process.platform === 'linux' ? ['--enable-features=Vulkan'] : [])];

export interface LookOptions {
  /** Tick to stop at before the picture is taken (default 0). */
  tick?: number;
  inputFile?: string;
  width?: number;
  height?: number;
  /** Extra query parameters for the player page, e.g. 'pad'. */
  query?: string;
  /** Let WebGPU present to the canvas as it does for a player, instead of drawing only for the picture. */
  onscreen?: boolean;
  /** A browser to reuse; without one, look starts its own and closes it. */
  browser?: Browser;
  /**
   * With a borrowed browser, close the page when done, so a caller taking many pictures
   * (scripts/images.ts, scripts/autojudge.ts) does not leave a live player tab per picture.
   * Off by default: on the Windows CI runner (software WebGPU), closing a WebGPU page and
   * opening the next one at once left the next page's WebGPU start waiting past the 15 s
   * limit, in a different test each run (PR #9). With pages left open it passed.
   */
  closePage?: boolean;
}

export interface Look {
  png: Buffer;
  picture: Picture;
  /** '2d', 'webgl2' or 'webgpu' */
  renderer: string;
  tick: number;
  hash: string;
  /** Console errors and exceptions from the page. */
  errors: string[];
  /** For a model looked at alone: what the reader left out of it. */
  notes?: string[];
}

const MODEL = /\.(gltf|glb)$/i;

/**
 * A model alone, as a scene: in a folder of its own with the files the model names, fitted
 * to a box whose largest side is 2, seen from the front, above and to the right, playing its
 * first animation if it has one (the tick says when).
 */
export async function modelScene(modelFile: string): Promise<{ scene: string; notes: string[]; drop: () => void }> {
  const { loadGltf } = await import('../web/gltf.ts');
  const name = basename(modelFile), from = dirname(modelFile), data = readFileSync(modelFile);
  const model = await loadGltf(new Uint8Array(data), async (uri) => new Uint8Array(readFileSync(join(from, uri))));
  const dir = mkdtempSync(join(tmpdir(), 'kiln-model-'));
  writeFileSync(join(dir, name), data);
  for (const f of sidecars(name, data).files) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    copyFileSync(join(from, f), join(dir, f));
  }
  const k = 2 / Math.max(...model.size, 1e-9), side = model.size.map((x) => Math.max(0.05, +(x * k).toFixed(3)));
  // A clip name with a space cannot be written in a scene line: such a model is shown still.
  const first = model.clips[0]?.name, clip = first && !/\s/.test(first) ? `\n  clip ${first}` : '';
  writeFileSync(join(dir, 'model.kiln'), `world hz=60\nentity model\n  pos 0 0 0\n  box ${side.join(' ')}\n  eye 2.6 -2 5 fov=40\n  sprite mesh=${name}${clip}\n`);
  return { scene: join(dir, 'model.kiln'), notes: model.warnings, drop: () => rmSync(dir, { recursive: true, force: true }) };
}

export interface Player {
  page: Page;
  close(): Promise<void>;
}

/**
 * Open the scene in the real player, in a headless browser, stopped at tick 0.
 * `window.kiln` is ready when this returns.
 */
export async function openPlayer(sceneFile: string, options: LookOptions = {}): Promise<Player> {
  const server = await serve(sceneFile, options.inputFile, 0);
  const browser = options.browser ?? await launch({ args: GPU_SWITCHES });
  let opened: { close(): Promise<void> } | undefined;
  // A borrowed browser stays open; its page goes only when the caller asks (closePage).
  const close = async (): Promise<void> => {
    if (!options.browser) await browser.close();
    else if (options.closePage) await opened?.close();
    server.close();
  };
  try {
    // Pictures come from a texture, so WebGPU is not asked to show anything unless the caller wants that.
    const url = `http://127.0.0.1:${server.port}/?paused${options.onscreen ? '' : '&offscreen'}${options.query ? `&${options.query}` : ''}`;
    const page = await browser.open(url, { width: options.width ?? 960, height: options.height ?? 600 });
    opened = page;
    const state = await page.eval<{ error: string; ready: boolean }>(`new Promise((done) => {
      const started = Date.now();
      const poll = () => {
        const error = document.getElementById('error')?.textContent ?? '';
        if (window.kiln || error || Date.now() - started > 15000) done({ error, ready: !!window.kiln });
        else setTimeout(poll, 20);
      };
      poll();
    })`);
    if (!state.ready) throw new Error(state.error || page.errors()[0] || 'the player did not start');
    return { page, close };
  } catch (e) {
    await close();
    throw e;
  }
}

/**
 * Step the scene to a tick in the real player and take a picture of the game view.
 * This is how an agent sees what a person would see.
 */
export async function look(sceneFile: string, options: LookOptions = {}): Promise<Look> {
  if (MODEL.test(sceneFile)) {
    const m = await modelScene(sceneFile);
    try { return { ...await look(m.scene, options), notes: m.notes }; } finally { m.drop(); }
  }
  const player = await openPlayer(sceneFile, options);
  try {
    const shot = await player.page.eval<{ renderer: string; png: string; tick: number; hash: string }>(
      `(async () => { const hash = kiln.runTo(${options.tick ?? 0}); const s = await kiln.shot(); return { ...s, tick: kiln.world.tick, hash }; })()`);
    const png = Buffer.from(shot.png.slice(shot.png.indexOf(',') + 1), 'base64');
    return { png, picture: decodePng(png), renderer: shot.renderer, tick: shot.tick, hash: shot.hash, errors: player.page.errors() };
  } finally {
    await player.close();
  }
}

/** A few lines saying what a picture shows, for a reader who has not opened it. */
export function describe(sceneFile: string, seen: Look): string {
  const s = summarize(seen.picture);
  const lines = [`ok look ${basename(sceneFile)} tick=${seen.tick} hash=${seen.hash} renderer=${seen.renderer} size=${seen.picture.width}x${seen.picture.height}`];
  lines.push(s.box
    ? `drawn ${(s.drawn * 100).toFixed(1)}% of the frame, ${s.colors} colors, inside x=${s.box.x0}..${s.box.x1} y=${s.box.y0}..${s.box.y1}`
    : 'W K401 the frame is one flat color: nothing was drawn (hint: check the camera or eye, and that entities have pos and box)');
  for (const note of seen.notes ?? []) lines.push(`W K315 ${basename(sceneFile)}: ${note}`);
  for (const error of seen.errors.slice(0, 5)) lines.push(`W K402 page error: ${error.split('\n')[0]}`);
  return lines.join('\n') + '\n';
}

/** The `look` command: save the picture and say in a few lines what is in it. */
export async function lookCommand(sceneFile: string, out: string | undefined, options: LookOptions): Promise<{ text: string; code: number }> {
  let seen: Look;
  try {
    seen = await look(sceneFile, options);
  } catch (e) {
    return { text: `E K400 look failed: ${(e as Error).message.split('\n')[0]}\n`, code: 2 };
  }
  const file = resolve(out ?? `${basename(sceneFile).replace(/\.(kiln|gltf|glb)$/i, '')}.png`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, seen.png);
  return { text: `${describe(sceneFile, seen)}image ${out ?? basename(file)} bytes=${seen.png.length}\n`, code: 0 };
}
