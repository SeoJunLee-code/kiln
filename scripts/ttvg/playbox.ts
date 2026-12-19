// The play box of the TTVG protocol (proof/ttvg/PROTOCOL.ko.md): one way, the same for both
// engines, for a judge to play a game it did not build and see it. A plan in, pictures out.
//
//   node scripts/ttvg/playbox.ts --engine kiln|godot --game DIR --plan PLAN.json --out DIR
//        [--scene NAME.kiln] [--kiln ENGINE_DIR] [--godot PATH]
//
// PLAN.json: {"end": 6000, "shots": [0, 1500, 3000],
//             "events": [{"t": 500, "press": "Enter", "ms": 100}, {"t": 900, "down": "Space"},
//                        {"t": 2000, "up": "Space"}, {"t": 2500, "click": [320, 200]},
//                        {"t": 2600, "move": [100, 100]}, {"t": 3000, "mousedown": [100, 100]},
//                        {"t": 3100, "move": [200, 100]}, {"t": 3200, "mouseup": [200, 100]}]}
// Times are milliseconds from the moment the game is shown. Keys: Space, Enter, Escape, Tab,
// Shift, ArrowLeft/Right/Up/Down, Minus, Equal, Plus, A-Z, 0-9. Click, move, mousedown and mouseup points are pixels of
// the 960x540 view; a move between mousedown and mouseup is a drag with the left button held.
// Out: OUT/shot-<t>.png per shot and OUT/log.txt (errors and warnings the game printed), and on
// stdout the list of pictures and the error and warning lines. Lines that an empty project of the
// same engine also prints when run the same way are the machine's (no GPU, no sound card), not the
// game's, and are left out (v1.1, 2026-12-09).
//
// Each engine is started its ordinary way, so the judge sees what a player would:
// - kiln: `cli.ts build SCENE` (the player's page: no developer panel), served as a static web
//   host would, driven in headless Chrome with real key and mouse events (DevTools Input domain). Chrome is found as src/chrome.ts finds it
//   (KILN_CHROME). Play is in real time, like a person's.
// - godot: `godot --path GAME` in a window (under xvfb-run on Linux), with an autoload added to a
//   copy of the project that feeds the same plan through Input.parse_input_event at a fixed 60
//   frames a second and saves the view at each shot. The game's own files are not changed.
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from '../../src/chrome.ts'
import { firstScene } from '../judge.ts'
import { startScene } from '../../src/gamemap.ts'
import { writeSheets } from '../../src/sheet.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const WIDTH = 960, HEIGHT = 540

export type Event =
  | { t: number, press: string, ms?: number }
  | { t: number, down: string }
  | { t: number, up: string }
  | { t: number, click: [number, number] }
  | { t: number, move: [number, number] }
  | { t: number, mousedown: [number, number] }
  | { t: number, mouseup: [number, number] }
export interface Plan { end: number, shots: number[], events: Event[] }

/** A plain step: one key or mouse change at a time, in time order. A press is a down and an up. */
export type Step = { t: number, kind: 'down' | 'up', key: string } | { t: number, kind: 'click' | 'move' | 'mousedown' | 'mouseup', x: number, y: number }

// `godot`: the name OS.find_keycode_from_string knows when it differs from ours (v1.2: Godot
// reads ArrowUp as keycode 0, so in v1.1 no arrow key reached a Godot game). `mod`: CDP modifiers.
const KEYS: Record<string, { key: string, code: string, vk: number, text?: string, godot?: string, mod?: number }> = {
  Space: { key: ' ', code: 'Space', vk: 32, text: ' ' }, Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 }, Tab: { key: 'Tab', code: 'Tab', vk: 9 }, Shift: { key: 'Shift', code: 'ShiftLeft', vk: 16 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37, godot: 'Left' }, ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38, godot: 'Up' },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39, godot: 'Right' }, ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40, godot: 'Down' },
  Minus: { key: '-', code: 'Minus', vk: 189, text: '-' }, Equal: { key: '=', code: 'Equal', vk: 187, text: '=' },
  Plus: { key: '+', code: 'Equal', vk: 187, text: '+', mod: 8 },
}
for (let c = 65; c <= 90; c++) { const l = String.fromCharCode(c); KEYS[l] = { key: l.toLowerCase(), code: `Key${l}`, vk: c, text: l.toLowerCase() } }
for (let d = 0; d <= 9; d++) KEYS[String(d)] = { key: String(d), code: `Digit${d}`, vk: 48 + d, text: String(d) }
export const KEY_NAMES = Object.keys(KEYS)

/** The plan checked and flattened into steps. Throws with a message a judge can act on. */
export function steps(plan: Plan): Step[] {
  if (!plan || typeof plan.end !== 'number' || plan.end <= 0 || plan.end > 180000) throw new Error('plan.end: milliseconds, 1 to 180000')
  if (!Array.isArray(plan.shots) || plan.shots.length === 0 || plan.shots.length > 40) throw new Error('plan.shots: 1 to 40 times')
  for (const s of plan.shots) if (typeof s !== 'number' || s < 0 || s > plan.end) throw new Error(`shot ${s}: not within 0..end`)
  const key = (k: string): string => { if (!KEYS[k]) throw new Error(`key ${k}: one of ${KEY_NAMES.join(' ')}`); return k }
  const point = (p: unknown): [number, number] => {
    if (!Array.isArray(p) || p.length !== 2 || p.some((v) => typeof v !== 'number' || v < 0) || p[0] >= WIDTH || p[1] >= HEIGHT) throw new Error(`point ${JSON.stringify(p)}: [x, y] inside ${WIDTH}x${HEIGHT}`)
    return p as [number, number]
  }
  const out: Step[] = []
  for (const e of plan.events ?? []) {
    if (typeof e.t !== 'number' || e.t < 0 || e.t > plan.end) throw new Error(`event at ${(e as Event).t}: not within 0..end`)
    if ('press' in e) { out.push({ t: e.t, kind: 'down', key: key(e.press) }, { t: e.t + Math.max(16, e.ms ?? 100), kind: 'up', key: e.press }) }
    else if ('down' in e) out.push({ t: e.t, kind: 'down', key: key(e.down) })
    else if ('up' in e) out.push({ t: e.t, kind: 'up', key: key(e.up) })
    else if ('click' in e) { const [x, y] = point(e.click); out.push({ t: e.t, kind: 'click', x, y }) }
    else if ('move' in e) { const [x, y] = point(e.move); out.push({ t: e.t, kind: 'move', x, y }) }
    else if ('mousedown' in e) { const [x, y] = point(e.mousedown); out.push({ t: e.t, kind: 'mousedown', x, y }) }
    else if ('mouseup' in e) { const [x, y] = point(e.mouseup); out.push({ t: e.t, kind: 'mouseup', x, y }) }
    else throw new Error(`event ${JSON.stringify(e)}: press, down, up, click, move, mousedown or mouseup`)
  }
  return out.sort((a, b) => a.t - b.t)
}

/** Steps and shots merged into one timeline, in time order; a shot at the same time as a step comes after it. */
export function timeline(plan: Plan): ({ t: number, shot: true } | (Step & { shot?: false }))[] {
  const all: ({ t: number, shot: true } | (Step & { shot?: false }))[] = [...steps(plan), ...plan.shots.map((t) => ({ t, shot: true as const }))]
  return all.sort((a, b) => a.t - b.t || (a.shot ? 1 : 0) - (b.shot ? 1 : 0))
}

const shotName = (t: number): string => `shot-${String(t).padStart(6, '0')}.png`
const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms))

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.css': 'text/css', '.kiln': 'text/plain', '.ts': 'text/javascript' }

/** A static server for a built folder: what any web host does with `kiln build`'s output. */
function serveStatic(dir: string): Promise<{ url: string, close: () => void }> {
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0])
    const file = normalize(join(dir, path.endsWith('/') ? `${path}index.html` : path))
    if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
    res.end(readFileSync(file))
  })
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}/`, close: () => server.close() })))
}

async function playKiln(game: string, scene: string, plan: Plan, out: string, engine: string): Promise<string[]> {
  const log: string[] = []
  // The player's version: `kiln build` (no developer panel, no engine-side pause key), served as a web host would.
  const built = mkdtempSync(join(tmpdir(), 'ttvg-kiln-'))
  const b = spawnSync(process.execPath, [join(engine, 'src', 'cli.ts'), 'build', join(game, scene), '--out', built], { encoding: 'utf8', timeout: 120000 })
  if (b.status !== 0) { rmSync(built, { recursive: true, force: true }); return [`error: kiln build failed: ${(b.stdout + b.stderr).trim().slice(-800)}`] }
  const server = await serveStatic(built)
  try {
    const url = server.url
    const browser = await launch({ timeout: 30000, args: process.platform === 'linux' ? ['--no-sandbox'] : [] })
    try {
      const page = await browser.open(url, { width: WIDTH, height: HEIGHT })
      await sleep(1500) // the page loads its scene; time 0 is when it is shown
      const start = Date.now()
      let held = false
      for (const s of timeline(plan)) {
        const wait = s.t - (Date.now() - start)
        if (wait > 0) await sleep(wait)
        if (s.shot) { writeFileSync(join(out, shotName(s.t)), await page.screenshot()); continue }
        if (s.kind === 'down' || s.kind === 'up') {
          const k = KEYS[s.key]
          await page.send('Input.dispatchKeyEvent', { type: s.kind === 'down' ? (k.text ? 'keyDown' : 'rawKeyDown') : 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, ...(k.mod ? { modifiers: k.mod } : {}), ...(s.kind === 'down' && k.text ? { text: k.text } : {}) })
        } else if (s.kind === 'move') {
          await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: s.x, y: s.y, ...(held ? { button: 'left', buttons: 1 } : {}) })
        } else if (s.kind === 'mousedown' || s.kind === 'mouseup') {
          await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: s.x, y: s.y, ...(held ? { button: 'left', buttons: 1 } : {}) })
          await page.send('Input.dispatchMouseEvent', { type: s.kind === 'mousedown' ? 'mousePressed' : 'mouseReleased', x: s.x, y: s.y, button: 'left', buttons: s.kind === 'mousedown' ? 1 : 0, clickCount: 1 })
          held = s.kind === 'mousedown'
        } else {
          await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: s.x, y: s.y })
          await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: s.x, y: s.y, button: 'left', clickCount: 1 })
          await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: s.x, y: s.y, button: 'left', clickCount: 1 })
        }
      }
      const rest = plan.end - (Date.now() - start)
      if (rest > 0) await sleep(rest)
      log.push(...page.errors().map((e) => `error: ${e}`))
    } finally { await browser.close() }
  } finally { server.close(); rmSync(built, { recursive: true, force: true }) }
  return log
}

/** The autoload the Godot side adds to a copy of the project: the plan, fed at 60 frames a second. */
export function godotAutoload(plan: Plan, out: string): string {
  const items = timeline(plan).map((s) => {
    const frame = Math.round(s.t * 60 / 1000)
    if (s.shot) return `[${frame}, "shot", "${join(out, shotName(s.t)).replace(/\\/g, '/')}"]`
    if (s.kind === 'down' || s.kind === 'up') return `[${frame}, "${s.kind}", "${KEYS[s.key]?.godot ?? s.key}"]`
    return `[${frame}, "${s.kind}", Vector2(${s.x}, ${s.y})]`
  })
  return `# Added by scripts/ttvg/playbox.ts to a copy of the project; not part of the game.
extends Node
var plan := [${items.join(', ')}]
var frame := 0
var next := 0
var held := false
var last := Vector2.ZERO
var end_frame := ${Math.round(plan.end * 60 / 1000)}
func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = -1000
	get_window().size = Vector2i(${WIDTH}, ${HEIGHT})
func _key(name: String, down: bool) -> void:
	var e := InputEventKey.new()
	e.keycode = OS.find_keycode_from_string(name)
	e.physical_keycode = KEY_EQUAL if name == "Plus" else e.keycode
	e.shift_pressed = name == "Plus"
	e.pressed = down
	Input.parse_input_event(e)
func _mouse(p: Vector2, kind: String) -> void:
	var m := InputEventMouseMotion.new()
	m.position = p
	m.global_position = p
	m.relative = p - last
	if held:
		m.button_mask = MOUSE_BUTTON_MASK_LEFT
	last = p
	Input.parse_input_event(m)
	if kind == "mousedown" or kind == "mouseup":
		var d := InputEventMouseButton.new()
		d.button_index = MOUSE_BUTTON_LEFT
		d.position = p
		d.global_position = p
		d.pressed = kind == "mousedown"
		if d.pressed:
			d.button_mask = MOUSE_BUTTON_MASK_LEFT
		held = d.pressed
		Input.parse_input_event(d)
	elif kind == "click":
		for down in [true, false]:
			var b := InputEventMouseButton.new()
			b.button_index = MOUSE_BUTTON_LEFT
			b.position = p
			b.global_position = p
			b.pressed = down
			Input.parse_input_event(b)
func _process(_delta: float) -> void:
	while next < plan.size() and plan[next][0] <= frame:
		var s = plan[next]
		next += 1
		if s[1] == "shot":
			get_viewport().get_texture().get_image().save_png(s[2])
		elif s[1] == "down" or s[1] == "up":
			_key(s[2], s[1] == "down")
		else:
			_mouse(s[2], s[1])
	frame += 1
	if frame > end_frame:
		get_tree().quit()
`
}

const noise = new Map<string, Set<string>>()
/** What an empty Godot project prints when run as playGodot runs a game: the machine's lines, not a game's. */
export function godotNoise(godot: string): Set<string> {
  const known = noise.get(godot)
  if (known) return known
  const empty = mkdtempSync(join(tmpdir(), 'ttvg-empty-'))
  writeFileSync(join(empty, 'project.godot'), 'config_version=5\n\n[application]\n\nrun/main_scene="res://main.tscn"\n')
  writeFileSync(join(empty, 'main.tscn'), '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n')
  let lines: string[] = []
  try { lines = runGodot(empty, { end: 1000, shots: [500], events: [] }, empty, godot) } finally { rmSync(empty, { recursive: true, force: true }) }
  const set = new Set(lines)
  noise.set(godot, set)
  return set
}

function playGodot(game: string, plan: Plan, out: string, godot: string): string[] {
  const env = godotNoise(godot)
  return runGodot(game, plan, out, godot).filter((l) => !env.has(l))
}

function runGodot(game: string, plan: Plan, out: string, godot: string): string[] {
  const copy = mkdtempSync(join(tmpdir(), 'ttvg-godot-'))
  try {
    cpSync(game, copy, { recursive: true })
    writeFileSync(join(copy, 'ttvg_playbox.gd'), godotAutoload(plan, resolve(out)))
    const project = join(copy, 'project.godot')
    if (!existsSync(project)) throw new Error('no project.godot in the game folder')
    let text = readFileSync(project, 'utf8')
    text = /^\[autoload\]/m.test(text) ? text.replace(/^\[autoload\]\s*$/m, '[autoload]\n\nTtvgPlaybox="*res://ttvg_playbox.gd"') : `${text}\n[autoload]\n\nTtvgPlaybox="*res://ttvg_playbox.gd"\n`
    writeFileSync(project, text)
    spawnSync(godot, ['--headless', '--path', copy, '--import'], { stdio: 'ignore', timeout: 180000 })
    const args = ['--path', copy, '--fixed-fps', '60', '--resolution', `${WIDTH}x${HEIGHT}`]
    const linux = process.platform === 'linux'
    const run = spawnSync(linux ? 'xvfb-run' : godot, linux ? ['-a', '-s', `-screen 0 ${WIDTH}x${HEIGHT}x24`, godot, ...args] : args,
      { encoding: 'utf8', timeout: plan.end * 4 + 60000 })
    const lines = `${run.stdout ?? ''}\n${run.stderr ?? ''}`.split('\n')
    return lines.filter((l) => /ERROR|WARNING|SCRIPT ERROR|error/i.test(l)).map((l) => l.trim())
  } finally { rmSync(copy, { recursive: true, force: true }) }
}

export async function play(opts: { engine: 'kiln' | 'godot', game: string, plan: Plan, out: string, scene?: string, kiln?: string, godot?: string }): Promise<{ shots: string[], log: string[] }> {
  steps(opts.plan)
  mkdirSync(opts.out, { recursive: true })
  let log: string[]
  if (opts.engine === 'kiln') {
    const scene = opts.scene ?? firstScene(opts.game)
    if (!scene) throw new Error(`which scene starts the game? ${startScene(opts.game).error ?? 'no .kiln scene'} (or give --scene NAME.kiln)`)
    log = await playKiln(opts.game, scene, opts.plan, opts.out, opts.kiln ?? ROOT)
  } else log = playGodot(opts.game, opts.plan, opts.out, opts.godot ?? process.env.GODOT ?? 'godot')
  writeFileSync(join(opts.out, 'log.txt'), `${log.join('\n')}\n`)
  return { shots: opts.plan.shots.map((t) => join(opts.out, shotName(t))).filter(existsSync), log }
}

async function main(argv: string[]): Promise<number> {
  const o: Record<string, string> = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) { console.log(`bad argument ${argv[i]}`); return 2 }
    o[argv[i].slice(2)] = argv[i + 1]
  }
  if (!o.engine || !o.game || !o.plan || !o.out || !['kiln', 'godot'].includes(o.engine)) {
    console.log('node scripts/ttvg/playbox.ts --engine kiln|godot --game DIR --plan PLAN.json --out DIR [--scene NAME.kiln] [--kiln DIR] [--godot PATH] [--sheets 1]')
    return 2
  }
  try {
    // A plan file may hold a list of plans: they play one after another into OUT/1, OUT/2, ... (v1.4).
    const read = JSON.parse(readFileSync(o.plan, 'utf8')) as Plan | Plan[], plans = Array.isArray(read) ? read : [read]
    if (!plans.length) { console.log('E the plan file holds an empty list'); return 2 }
    plans.forEach((p, i) => { try { steps(p) } catch (e) { throw new Error(`plan ${Array.isArray(read) ? `${i + 1} ` : ''}${(e as Error).message}`) } })
    for (let i = 0; i < plans.length; i++) {
      const plan = plans[i], out = resolve(plans.length > 1 ? join(o.out, String(i + 1)) : o.out)
      if (plans.length > 1) console.log(`== play ${i + 1} -> ${out}`)
      const r = await play({ engine: o.engine as 'kiln' | 'godot', game: resolve(o.game), plan, out, scene: o.scene, kiln: o.kiln, godot: o.godot })
      console.log(`pictures (${r.shots.length} of ${plan.shots.length}):\n${r.shots.join('\n')}`)
      // --sheets 1 (v1.4): the pictures also as contact sheets, for both engines alike (src/sheet.ts).
      if (o.sheets === '1' && r.shots.length > 1) console.log(writeSheets(out, r.shots.map((f) => basename(f)), (f) => `t=${Number(/(\d+)/.exec(f)![1])}`).join('\n'))
      console.log(r.log.length ? `errors and warnings:\n${r.log.join('\n')}` : 'errors and warnings: none')
    }
    return 0
  } catch (e) { console.log(`E ${(e as Error).message}`); return 2 }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
