// The model hook (.claude/hooks/model-route.cjs): a model other than Opus may not change src/, backends/ or web/.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const { writes } = createRequire(import.meta.url)('../.claude/hooks/model-route.cjs')
const ROOT = fileURLToPath(new URL('..', import.meta.url)), HOOK = join(ROOT, '.claude/hooks/model-route.cjs')
const bash = (command: string): boolean => writes({ tool_name: 'Bash', tool_input: { command }, cwd: ROOT })
const edit = (file: string): boolean => writes({ tool_name: 'Edit', tool_input: { file_path: join(ROOT, file) }, cwd: ROOT })

test('which calls change the engine', () => {
  for (const f of ['src/sim.ts', 'src/a-new-file.ts', 'backends/box2d/x.c', 'web/gl.ts']) assert.ok(edit(f), f)
  for (const f of ['docs/src/x.md', 'tests/route.test.ts', 'scripts/hub.ts', 'website/x.ts', 'examples/web/x.kiln']) assert.ok(!edit(f), f)
  for (const c of ['echo x > src/sim.ts', "sed -i 's/a/b/' src/sim.ts", 'rm -r backends', 'cd src && rm sim.ts', 'git checkout -- web/gl.ts', "cat > src/n.ts <<'EOF'\nx\nEOF", `node -e "require('fs').writeFileSync('src/sim.ts','')"`]) assert.ok(bash(c), c)
  for (const c of ['cat src/sim.ts | head', 'grep -n x src/*.ts 2>/dev/null', 'git diff src/sim.ts 2>&1 | head', 'npm test > /tmp/log', 'rm -r /tmp/x', 'node src/cli.ts guide']) assert.ok(!bash(c), c)
})

test('as a hook: Opus passes, another model or an unknown one is refused, reading never is', () => {
  const dir = mkdtempSync(join(tmpdir(), 'route-')), main = join(dir, 's.jsonl')
  const said = (model: string): string => `${JSON.stringify({ type: 'assistant', message: { model } })}\n`
  mkdirSync(join(dir, 's', 'subagents'), { recursive: true })
  writeFileSync(join(dir, 's', 'subagents', 'agent-a1.jsonl'), said('claude-sonnet-5-6'))
  const run = (over: object): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: join(ROOT, 'src/sim.ts') }, cwd: ROOT, transcript_path: main, ...over }), encoding: 'utf8' })
  writeFileSync(main, said('claude-sonnet-5-6') + said('claude-opus-5-6') + said('<synthetic>'))
  assert.equal(run({}).status, 0, 'the last real model is Opus')
  const sub = run({ agent_id: 'a1' })
  assert.equal(sub.status, 2, "a subagent's own model counts")
  assert.match(String(sub.stderr), /claude-sonnet-5-6 may not change/)
  assert.equal(run({ transcript_path: join(dir, 'none.jsonl') }).status, 2)
  assert.equal(run({ agent_id: 'a1', tool_input: { file_path: join(ROOT, 'docs/x.md') } }).status, 0)
})
