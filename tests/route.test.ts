// The model-routing hook's guess at which files a shell command writes
// (.claude/hooks/model-route.cjs). Reading a routed file, naming one in a commit message
// or a heredoc, and sending errors to /dev/null must not count; writing one must.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const hook = require('../.claude/hooks/model-route.cjs')
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const bash = (command: string): string[] => hook.targets({ tool_name: 'Bash', tool_input: { command }, cwd: ROOT }).sort()

test('reading or naming a routed file is not a write', () => {
  for (const cmd of [
    `grep -n "defineComponent('" src/world.ts src/*.ts | awk -F"x" '{print $2}' | cut -d"'" -f1,3 | head -40; grep -n x web/*.ts 2>/dev/null | head`,
    `cat src/sim.ts | head -20`,
    `sed -n 1,60p src/world.ts`,
    `git diff src/sim.ts 2>&1 | head`,
    `git checkout -b claude/x && git add HANDOFF.md && git commit -q -F - <<'EOF'\nHandoff: a grep of src/world.ts was taken for an edit\nEOF\ngit push -u origin claude/x`,
    `git commit -m "fix the index in src/sim.ts"`,
    `git checkout main`,
    `node src/cli.ts test examples/maze.kiln > /dev/null`,
    `cp src/sim.ts /tmp/x.ts`,
    `echo "rm src/sim.ts"`,
  ]) assert.deepEqual(bash(cmd), [], cmd)
})

test('writing a routed file is a write', () => {
  const cases: [string, string[]][] = [
    ['echo x > src/sim.ts', ['src/sim.ts']],
    ['echo x >> src/world.ts 2>/dev/null', ['src/world.ts']],
    ["cat > src/nav.ts <<'EOF'\nexport {}\nEOF", ['src/nav.ts']],
    ["sed -i 's/a/b/' src/world.ts", ['src/world.ts']],
    ["sed -i.bak -e 's/a/b/' src/world.ts src/sim.ts", ['src/sim.ts', 'src/world.ts']],
    ['rm src/nav.ts', ['src/nav.ts']],
    ['mv /tmp/a.ts src/rules.ts', ['src/rules.ts']],
    ['cp /tmp/a.ts src/sim.ts', ['src/sim.ts']],
    ['cp /tmp/sim.ts src/', ['src/sim.ts']],
    ['git checkout -- src/sim.ts', ['src/sim.ts']],
    ['git checkout src/sim.ts', ['src/sim.ts']],
    ['git restore src/scene.ts', ['src/scene.ts']],
    ['echo x | tee src/fx.ts', ['src/fx.ts']],
    [`node -e "require('fs').writeFileSync('src/sim.ts', '')"`, ['src/sim.ts']],
    ["bash -c 'echo > src/sim.ts'", ['src/sim.ts']],
    ['cd src && rm sim.ts', ['src/sim.ts']],
    ['for f in src/sim.ts src/world.ts; do sed -i s/a/b/ "$f"; done', ['src/sim.ts', 'src/world.ts']],
    ['git ls-files | grep src/sim.ts | xargs sed -i s/a/b/', ['src/sim.ts']],
    ['echo $(rm src/sim.ts)', ['src/sim.ts']],
  ]
  for (const [cmd, want] of cases) assert.deepEqual(bash(cmd), want, cmd)
})

test('a folder or a glob stands for the routed files in it', () => {
  assert.ok(bash('rm -r backends').includes('backends/'))
  const glob = bash('rm src/*.ts')
  assert.ok(glob.includes('src/sim.ts') && glob.includes('src/mcp.ts'))
  // Every routed file is Opus's since 2026-12-03 (the Fable group is empty).
  assert.ok(bash('rm web/gpu.ts').every((p: string) => hook.owner(p) === 'opus'))
})

test('Edit and Write still go by the file they name', () => {
  assert.deepEqual(hook.targets({ tool_name: 'Edit', tool_input: { file_path: `${ROOT}src/sim.ts` }, cwd: ROOT }), ['src/sim.ts'])
  assert.deepEqual(hook.targets({ tool_name: 'Write', tool_input: { file_path: `${ROOT}docs/x.md` }, cwd: ROOT }), ['docs/x.md'])
})
