#!/usr/bin/env node
// Stands in for `claude -p` in the dry runs: no network, no money. It puts down the right game of refs/ in two steps, as an agent would (first a
// folder that does not start, then the game), or answers a covered look, and writes the lines of a log that the price and the times are read from.
import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { refDir } from './broken.ts';
import type { Way } from './player.ts';

const say = (o: object): void => { process.stdout.write(`${JSON.stringify({ ...o, timestamp: new Date().toISOString() })}\n`); }, wait = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
const [first, second, third] = (process.env.VERSUS3_FAKE ?? '').split(' '), model = process.argv[process.argv.indexOf('--model') + 1];
const usage = { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 5000, output_tokens: 500 };
say({ type: 'system', subtype: 'init', model, claude_code_version: '0.0.0-fake' });
let result = 'Done.';
if (first === 'pair') {
  if (!existsSync('A.png') || !existsSync('B.png')) throw new Error('no pictures to look at');
  // Likes Godot best and the page least, and cannot be moved by the order.
  const rank = ['web', 'kiln', 'godot', 'kiln-first'], better = rank.indexOf(second) > rank.indexOf(third) ? 'A' : 'B';
  result = JSON.stringify({ looks: better, clear: 'same', stuck: 'same', better, why: 'made up', guess: { A: second, B: 'web' } });
} else {
  writeFileSync('game/notes.txt', 'not a game yet\n'); await wait(3500); rmSync('game/notes.txt');
  // One of the dry games is handed in broken, so that the checkers have something to find: the score of Snake in Godot stays at nothing.
  cpSync(refDir(first, second as Way), 'game', { recursive: true });
  if (first === 'snake' && second === 'godot') { const { readFileSync } = await import('node:fs'); writeFileSync('game/main.gd', readFileSync('game/main.gd', 'utf8').replace('\t\tscore += 1\n', '')); }
  await wait(2500);
}
say({ type: 'assistant', message: { id: 'msg_1', model, content: [{ type: 'text', text: result }], usage } });
say({ type: 'result', subtype: 'success', result, num_turns: 1, duration_ms: 1000, duration_api_ms: 1000, total_cost_usd: 0.01, usage });
