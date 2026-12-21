'use strict';
// The hub's dispatch rules, shared by the hook (hub-dispatch.cjs) and scripts/hub.ts.
// Effort by kind of work (docs/HUB.ko.md "effort"):
const EFFORT = {
  core: 'high',        // engine core, structure change, determinism, performance, hard debugging
  verify: 'high',      // independent verification of a large PR
  feature: 'medium',   // a feature with a clear spec and its tests, measurements
  research: 'medium',  // research, docs, promo, video
  mechanical: 'low',   // reruns, ledger, moving files, renames
  hub: 'medium',       // a successor hub (2026-12-19 user: the hub is Opus too; Fable is the advisor only)
};
const MODEL = 'opus';
const MODEL_OF = {};
const MAX = 8; // workers at once when workers.json does not say (2026-12-21 user)

/** The workers that take a slot, and how many slots there are. Hubs do not take one. */
const slots = (reg) => ({ active: (reg.workers || []).filter((x) => x.state === 'active' && x.kind !== 'hub'), max: reg.max || MAX });

/** Can a worker be opened for this create_session input? Returns the registry with it active. */
function decide(reg, input) {
  const title = input.title || '';
  const ws = reg.workers || [];
  const w = ws.find((x) => x.title === title && x.state === 'queued');
  if (!w) return { ok: false, why: `"${title}" is not queued. First: node scripts/hub.ts queue "${title}" --kind KIND (kinds: ${Object.keys(EFFORT).join(', ')})` };
  const { active, max } = slots(reg);
  if (w.kind !== 'hub' && active.length >= max) return { ok: false, why: `${active.length} workers active (max ${max}): ${active.map((x) => x.title).join('; ')}. Finish or pause one (node scripts/hub.ts done|pause TITLE), or the user raises max.` };
  const want = EFFORT[w.kind];
  if (!want) return { ok: false, why: `unknown kind ${w.kind}` };
  if (input.effort !== want) return { ok: false, why: `kind ${w.kind} runs at effort ${want}, the call says ${input.effort ?? 'nothing'}` };
  const model = MODEL_OF[w.kind] || MODEL;
  if (input.model && input.model !== model) return { ok: false, why: `kind ${w.kind} runs on ${model}, the call says ${input.model}` };
  const next = { ...reg, workers: ws.map((x) => (x === w ? { ...x, state: 'active' } : x)) };
  return { ok: true, reg: next };
}

module.exports = { EFFORT, MODEL, MAX, slots, decide };
