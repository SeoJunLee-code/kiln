// scripts/video/timeline.ts: scene and sentence timing from narration lengths, and the
// subtitle and chapter files made from it. No TTS, browser or ffmpeg needed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { GAP, LEAD, at, chapters, narration, place, postLength, respell, srt } from '../scripts/video/timeline.ts';
import type { Episode } from '../scripts/video/timeline.ts';

const ep: Episode = {
  id: 't', title: { en: 'T' }, size: 'wide', lang: 'en', voice: { engine: 'kokoro' }, respell: { en: { TTVG: 'T T V G' } },
  scenes: [
    { chapter: 'Start', visual: { kind: 'title' }, say: { en: ['One.', 'TTVG two.'], ko: ['하나.', '둘.'] }, pad: 0.5 },
    { visual: { kind: 'stat' }, say: { en: [], ko: [] }, min: 3 },
    { chapter: 'End', visual: { kind: 'end' }, say: { en: ['Three.'], ko: ['셋.'] } },
  ],
};
const durations = { 's00-0': 1, 's00-1': 2, 's02-0': 1.5 };

test('sentences are placed one after another, scenes end after their last sentence', () => {
  const tl = place(ep, durations);
  const [a, b, c] = tl.scenes;
  assert.equal(a.start, 0);
  assert.deepEqual(a.cues.map((q) => [q.start, q.end]), [[LEAD, LEAD + 1], [LEAD + 1 + GAP, LEAD + 3 + GAP]]);
  assert.equal(a.end, LEAD + 3 + GAP + 0.5);
  assert.equal(b.end - b.start, 3, 'a silent scene lasts its min');
  assert.equal(c.cues[0].start, c.start + LEAD);
  assert.equal(tl.length, c.end);
  assert.deepEqual(at(tl, b.start + 1).scene, b);
});

test('the TTS gets respelled text, subtitles keep the written text', () => {
  assert.equal(narration(ep)[1].text, 'T T V G two.');
  assert.equal(respell('Godot, not Godots', { Godot: 'Guh-doh' }), 'Guh-doh, not Godots');
  const tl = place(ep, durations);
  const en = srt(tl, 'en');
  assert.match(en, /^1\n00:00:00,300 --> 00:00:01,300\nOne\.\n/);
  assert.match(en, /TTVG two\./);
  assert.match(srt(tl, 'ko'), /3\n00:00:0\d,\d{3} --> 00:00:0\d,\d{3}\n셋\./);
});

test('chapters start at 0:00 and follow the scenes that name one', () => {
  const tl = place(ep, durations);
  assert.equal(chapters(ep, tl), `0:00 Start\n0:${String(Math.floor(tl.scenes[2].start)).padStart(2, '0')} End`);
});

test('a missing translation or audio line is an error, not a silent gap', () => {
  const bad: Episode = { ...ep, scenes: [{ visual: { kind: 'title' }, say: { en: ['a', 'b'], ko: ['가'] } }] };
  assert.throws(() => narration(bad), /ko has 1 sentences, en has 2/);
  assert.throws(() => place(ep, { 's00-0': 1 }), /no audio for s00-1/);
});

test('the episode files in the repository have matching sentence lists and known visuals', () => {
  const kinds = /^\s{2}(\w+)\(v, t/gm, stage = readFileSync(new URL('../scripts/video/stage.js', import.meta.url), 'utf8');
  const known = new Set([...stage.matchAll(kinds)].map((m) => m[1]));
  const names = readdirSync(new URL('../scripts/video/episodes/', import.meta.url)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  for (const name of ['ep01', 'ep01-ko', 'short01', 'week01-card']) assert.ok(names.includes(name), name);
  for (const name of names) {
    const e = JSON.parse(readFileSync(new URL(`../scripts/video/episodes/${name}.json`, import.meta.url), 'utf8')) as Episode;
    assert.ok(narration(e).length > 0 || e.size === 'card', name);
    for (const s of e.scenes) assert.ok(known.has(s.visual.kind), `${name}: visual ${s.visual.kind}`);
    // Every scene is narrated in the language the episode is spoken in (a missing list would be silent).
    if (e.size !== 'card') for (const [i, s] of e.scenes.entries()) assert.ok((s.say[e.lang] ?? []).length > 0, `${name}: scene ${i} has no ${e.lang} narration`);
  }
});

test('respelling is per spoken language and finds words next to Korean particles', () => {
  const ko: Episode = { ...ep, lang: 'ko', respell: { en: { Kiln: 'Kiln' }, ko: { Kiln: '킬른', Godot: '고도' } }, scenes: [{ visual: { kind: 'title' }, say: { en: ['x'], ko: ['Kiln은 Godot보다'] } }] };
  assert.equal(narration(ko)[0].text, '킬른은 고도보다');
  assert.equal(respell('중앙값 5분 18초, 끝', { '5분 18초': '오 분 십팔 초' }), '중앙값 오 분 십팔 초, 끝');
  assert.equal(respell('Kilns 3D3', { Kiln: '킬른', '3D': '쓰리디' }), 'Kilns 3D3');
});

test('X post length: a link is 23, Hangul counts double', () => {
  assert.equal(postLength('abc https://github.com/SeoJunLee-code/kiln/a/very/long/path'), 4 + 23);
  assert.equal(postLength('가나 a'), 6);
  for (const name of ['short01', 'week01-card']) {
    const e = JSON.parse(readFileSync(new URL(`../scripts/video/episodes/${name}.json`, import.meta.url), 'utf8')) as Episode;
    for (const [lang, text] of Object.entries(e.post ?? {})) assert.ok(postLength(text) <= 280, `${name} post ${lang}: ${postLength(text)}`);
  }
});
