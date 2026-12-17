// Make a devlog video from an episode file: narration (TTS) -> engine footage -> frames ->
// ffmpeg -> MP4, subtitle files and a description with chapters. See scripts/video/README.md.
//
//   node scripts/video/make.ts EPISODE.json [--out DIR] [--still SECONDS] [--to SECONDS]
//
//   --out DIR       where everything goes (default out/video/<episode id>, which git ignores)
//   --still S       draw only the frame at S seconds, to DIR/still-S.png, and stop
//   --to S          render only the first S seconds (a quick look at the start)
//   --burn LANG     draw captions in LANG (or 'none') instead of the episode's choice; the files
//                   are named <id>-LANG
//   --size SIZE     wide, tall, square or card instead of the episode's size (files <id>-SIZE)
//   --lang LANG     speak the episode in LANG with its voices.LANG (files <id>-LANGvoice)
//
// An episode of size 'card' is one picture: its last frame, saved as <id>.png (no video).
//
// Needs: python3 with sherpa-onnx==1.12.40 and the models (`python3 scripts/video/tts.py fetch`),
// ffmpeg, and Chrome (the same one `kiln look` uses).

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from '../../src/chrome.ts';
import { GPU_SWITCHES, openPlayer } from '../../src/look.ts';
import { SIZES, chapters, narration, place, postLength, srt } from './timeline.ts';
import type { Episode, Lang, Size, Timeline } from './timeline.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const say = (s: string): void => { process.stdout.write(`${s}\n`); };

/** Speak every sentence (skipped when the same lines and voice were spoken before). */
function speak(ep: Episode, out: string): Record<string, number> {
  const dir = join(out, 'tts'), lines = narration(ep);
  if (lines.length === 0) return {};
  const job = { engine: ep.voice.engine, voice: ep.voice.voice, speed: ep.voice.speed ?? 1, lang: ep.lang, lines };
  // tts.py is part of the key: a change in how lines are spoken or trimmed speaks them again.
  const sum = createHash('sha1').update(JSON.stringify(job)).update(readFileSync(join(HERE, 'tts.py'))).digest('hex');
  mkdirSync(dir, { recursive: true });
  const stamp = join(dir, 'job.sha1');
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === sum && existsSync(join(dir, 'durations.json'))) {
    say(`tts: ${lines.length} lines, unchanged`);
  } else {
    writeFileSync(join(dir, 'job.json'), JSON.stringify(job, null, 1));
    say(`tts: ${lines.length} lines with ${job.engine} ${job.voice ?? ''}`);
    const r = spawnSync('python3', [join(HERE, 'tts.py'), 'say', join(dir, 'job.json'), dir], { stdio: ['ignore', 'ignore', 'inherit'] });
    if (r.status !== 0) throw new Error('tts.py failed');
    writeFileSync(stamp, sum);
  }
  return JSON.parse(readFileSync(join(dir, 'durations.json'), 'utf8'));
}

/** Mono 16-bit PCM out of a WAV file. */
function readWav(file: string): { rate: number; pcm: Int16Array } {
  const b = readFileSync(file);
  let p = 12, rate = 0;
  while (p < b.length) {
    const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') {
      if (b.readUInt16LE(p + 10) !== 1 || b.readUInt16LE(p + 22) !== 16) throw new Error(`${file}: not mono 16-bit`);
      rate = b.readUInt32LE(p + 12);
    }
    if (id === 'data') return { rate, pcm: new Int16Array(b.buffer.slice(b.byteOffset + p + 8, b.byteOffset + p + 8 + size)) };
    p += 8 + size + (size & 1);
  }
  throw new Error(`${file}: no data`);
}

/** All the narration on one track, each sentence at its cue. */
function mixNarration(tl: Timeline, out: string): string {
  const cues = tl.scenes.flatMap((s, i) => s.cues.map((c, j) => ({ c, id: `s${String(i).padStart(2, '0')}-${j}` })));
  const first = cues.length ? readWav(join(out, 'tts', `${cues[0].id}.wav`)) : { rate: 24000 };
  const rate = first.rate, track = new Int16Array(Math.ceil(tl.length * rate) + rate);
  for (const { c, id } of cues) {
    const w = readWav(join(out, 'tts', `${id}.wav`));
    if (w.rate !== rate) throw new Error(`${id}: ${w.rate} Hz, the rest are ${rate} Hz`);
    track.set(w.pcm.subarray(0, Math.max(0, track.length - Math.round(c.start * rate))), Math.round(c.start * rate));
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + track.byteLength, 4); head.write('WAVE', 8);
  head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(track.byteLength, 40);
  const file = join(out, 'narration.wav');
  writeFileSync(file, Buffer.concat([head, Buffer.from(track.buffer)]));
  return file;
}

/** Frames of the real engine: the scene stepped tick by tick in the player, as `kiln look` does. */
async function shoot(ep: Episode, out: string): Promise<Record<string, string[]>> {
  const urls: Record<string, string[]> = {};
  for (const [name, f] of Object.entries(ep.footage ?? {})) {
    const dir = join(out, 'footage', name), every = f.every ?? 2, count = Math.floor(f.ticks / every);
    mkdirSync(dir, { recursive: true });
    const files = Array.from({ length: count }, (_, i) => join(dir, `${String(i).padStart(5, '0')}.png`));
    if (!files.every((x) => existsSync(x))) {
      say(`footage ${name}: ${count} frames of ${f.scene}`);
      const player = await openPlayer(resolve(ROOT, f.scene), {
        inputFile: f.input ? resolve(ROOT, f.input) : undefined, width: f.width ?? 960, height: f.height ?? 600,
      });
      try {
        for (let i = 0; i < count; i++) {
          const png = await player.page.eval<string>(`(async () => { kiln.runTo(${(f.from ?? 0) + i * every}); return (await kiln.shot()).png; })()`);
          writeFileSync(files[i], Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'));
        }
      } finally {
        await player.close();
      }
    }
    urls[name] = files.map((x) => pathToFileURL(x).href);
  }
  return urls;
}

/** Left empty on purpose: the account is filled in by the channel owner before upload. */
const SUPPORT_SLOT = { en: '[ACCOUNT — to be filled in by the channel owner]', ko: '[계좌 정보 — 채널 운영자가 넣을 자리]' };

function description(ep: Episode, tl: Timeline, lang: Lang): string {
  const ko = lang === 'ko';
  return [
    ep.title[lang] ?? ep.title.en ?? ep.id,
    '',
    ko
      ? '이 영상은 AI(Claude)가 대본·화면·합성을 만들고, 목소리는 오픈소스 TTS로 합성했습니다. 화면의 숫자는 모두 저장소의 측정 기록에서 왔습니다.'
      : 'This video was written, drawn and edited by an AI (Claude); the voice is open-source TTS. Every number on screen comes from a measurement file in the repository.',
    '',
    chapters(ep, tl),
    '',
    'https://github.com/SeoJunLee-code/kiln',
    '',
    // Support is by bank transfer (user decision 2026-12-17); the channel owner fills in the account.
    ko ? `후원(계좌 이체): ${SUPPORT_SLOT.ko}` : `Support Kiln (bank transfer): ${SUPPORT_SLOT.en}`,
    '',
    ko ? 'Kiln Devlog: AI가 만드는 게임 엔진의 개발 일지' : 'Kiln Devlog: the build log of a game engine made by AI',
    '',
  ].join('\n');
}

async function render(ep: Episode, tl: Timeline, out: string, footage: Record<string, string[]>, audio: string): Promise<void> {
  const [width, height] = SIZES[ep.size];
  const fps = ep.fps ?? 30, upTo = arg('--to');
  const still = ep.size === 'card' ? String(Math.max(0, tl.length - 0.01)) : arg('--still');
  const browser = await launch({ args: GPU_SWITCHES, timeout: 120000 });
  try {
    const page = await browser.open(pathToFileURL(join(HERE, 'stage.html')).href, { width, height });
    await page.eval(`stage.setup(${JSON.stringify({ episode: ep, timeline: tl, footage, width, height, fps })})`);
    const grab = async (): Promise<Buffer> => {
      const { data } = await page.send('Page.captureScreenshot', { format: still ? 'png' : 'jpeg', quality: still ? undefined : 92, optimizeForSpeed: true });
      return Buffer.from(data, 'base64');
    };
    if (still !== undefined) {
      await page.eval(`stage.frame(${+still})`);
      const file = join(out, ep.size === 'card' ? `${ep.id}.png` : `still-${still}.png`);
      writeFileSync(file, await grab());
      say(`still ${file}`);
      return;
    }
    const length = upTo ? Math.min(+upTo, tl.length) : tl.length, frames = Math.ceil(length * fps);
    const file = join(out, `${ep.id}.mp4`);
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-r', String(fps), '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,apad', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k',
      '-t', String(frames / fps), '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise<number>((ok) => ff.on('close', (code) => ok(code ?? 1)));
    let lastKey: string | null = null, last = Buffer.alloc(0), drawn = 0;
    const started = Date.now();
    for (let i = 0; i < frames; i++) {
      const { key } = await page.eval<{ key: string | null }>(`stage.frame(${i / fps})`);
      if (!(key && key === lastKey)) { last = await grab(); drawn++; }
      lastKey = key;
      if (!ff.stdin.write(last)) await new Promise((ok) => ff.stdin.once('drain', ok));
      if (i % (fps * 10) === 0) say(`frame ${i}/${frames} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
    }
    ff.stdin.end();
    if (await done !== 0) throw new Error('ffmpeg failed');
    say(`video ${file} ${length.toFixed(1)} s, ${frames} frames (${drawn} drawn), ${((Date.now() - started) / 1000).toFixed(0)} s to render`);
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) { process.stderr.write('usage: node scripts/video/make.ts EPISODE.json [--out DIR] [--still S] [--to S] [--burn LANG|none] [--size wide|tall|square|card] [--lang LANG]\n'); process.exit(2); }
  const ep = JSON.parse(readFileSync(file, 'utf8')) as Episode;
  // The same episode with captions in another language drawn in (or none): a file of its own.
  const burn = arg('--burn');
  if (burn) { ep.burn = burn === 'none' ? null : burn as Lang; ep.id = `${ep.id}-${burn}`; }
  const lang = arg('--lang') as Lang | undefined;
  if (lang && lang !== ep.lang) {
    const voice = ep.voices?.[lang];
    if (!voice) throw new Error(`the episode has no voices.${lang}`);
    ep.lang = lang;
    ep.voice = voice;
    ep.id = `${ep.id}-${lang}voice`;
  }
  const size = arg('--size');
  if (size) {
    if (!(size in SIZES)) throw new Error(`--size must be one of ${Object.keys(SIZES).join(', ')}`);
    ep.size = size as Size;
    ep.id = `${ep.id}-${size}`;
  }
  const out = resolve(arg('--out') ?? join(ROOT, 'out', 'video', ep.id));
  mkdirSync(out, { recursive: true });
  const tl = place(ep, speak(ep, out));
  const langs = [...new Set(ep.scenes.flatMap((s) => Object.keys(s.say)))] as Lang[];
  for (const lang of langs) writeFileSync(join(out, `${ep.id}.${lang}.srt`), srt(tl, lang));
  for (const lang of langs) writeFileSync(join(out, `description.${lang}.txt`), description(ep, tl, lang));
  for (const [lang, text] of Object.entries(ep.post ?? {})) {
    writeFileSync(join(out, `post.${lang}.txt`), `${text}\n`);
    const n = postLength(text);
    say(`post ${lang}: ${n} of 280 characters${n > 280 ? ' -- TOO LONG for X' : ''}`);
  }
  writeFileSync(join(out, 'timeline.json'), JSON.stringify(tl, null, 1));
  say(`timeline: ${tl.scenes.length} scenes, ${tl.length.toFixed(1)} s; subtitles ${langs.join(', ')}`);
  const audio = mixNarration(tl, out);
  const footage = await shoot(ep, out);
  await render(ep, tl, out, footage, audio);
  say(`files: ${readdirSync(out).filter((f) => !f.includes('.') || /\.(mp4|srt|txt|png)$/.test(f)).join(' ')}`);
}

await main();
