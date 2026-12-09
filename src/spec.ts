// What a written spec names that a game never mentions: a text it says the screen shows, a key
// it says to press, the mouse. `done` reads SPEC.md beside the game and lists these, because a
// game whose own expects pass can still lack them: an agent tests what it wrote, not what it
// left out. Words only, no meaning: a word that is there in another sense passes, and so does a
// comment (`# spec: Paused`) for something the game does another way.

/** Kiln names a spec's key may be read by (src/sim.ts INPUTS); arrows are also the movers. */
const KEYS: Record<string, string[]> = {
  space: ['space', 'a'], spacebar: ['space', 'a'], enter: ['enter'], return: ['enter'], escape: ['escape'], esc: ['escape'],
  tab: ['tab'], shift: ['shift'], backspace: ['backspace'], delete: ['delete'], del: ['delete'],
  '+': ['plus'], plus: ['plus'], '=': ['plus'], '-': ['minus'], minus: ['minus'],
  left: ['left'], right: ['right'], up: ['up'], down: ['down'],
}
const SHOWS = /\b(show|shows|shown|showing|display|displays|displayed|read|reads|say|says|text|label|labels|appear|appears|title|message|banner|word|words|written|print|prints|hud|screen|button|buttons)\b/i
const PRESS = /\b(press|presses|pressed|pressing|hold|holds|held|holding|tap|taps|key|keys|keyboard)\b/i
const MOUSE = /\b(mouse|click|clicks|clicked|clicking|drag|drags|dragging|hover|hovers|hovering|pointer|cursor)\b/i
const POINTED = /\b(drag|drags|dragging|hover|hovers|hovering|pointer|cursor|under the mouse|mouse (is )?over)\b/i

/** The keys a spec line names, as written: Space, Escape, a letter after press/hold/key, +, arrows. */
export function keysIn(line: string): string[] {
  if (!PRESS.test(line)) return []
  const out: string[] = []
  for (const m of line.matchAll(/`([^`]{1,12})`/g)) out.push(m[1].trim())
  for (const m of line.matchAll(/\b(Space(?:bar)?|Enter|Return|Escape|Esc|Tab|Shift|Backspace|Delete)\b/g)) out.push(m[1])
  for (const m of line.matchAll(/\b(left|right|up|down)[- ]arrow\b|\barrow[- ]keys?\b/gi)) out.push(m[1] ?? 'left')
  // A single capital or digit after press/hold/tap/key(s), or listed with or/and/commas/slashes after one, or before "key".
  for (const m of line.matchAll(/(?:\b(?:[Pp]ress(?:es|ing)?|[Hh]old(?:s|ing)?|[Tt]ap|[Kk]eys?)\s+|[,/:]\s*|\b(?:or|and)\s+)["'“]?([A-Z0-9+\-=])["'”]?(?![\w])/g)) out.push(m[1])
  for (const m of line.matchAll(/(?<![\w])["'“]?([A-Z0-9])["'”]?\s+key\b/g)) out.push(m[1])
  // A listed letter only counts where the line already names a key with press/hold/key: "A lap" is not one.
  return [...new Set(out.map((k) => k.replace(/^["'“]|["'”]$/g, '')))].filter((k) => k.length > 0)
}

/** Kiln names for a key as written in a spec, or null when it is not a key. */
export function namesOf(key: string): string[] | null {
  const k = key.toLowerCase()
  if (KEYS[k]) return KEYS[k]
  if (/^[c-z0-9]$/.test(k)) return [k]
  if (k === 'a' || k === 'b') return [k]
  return null
}

/** The texts a spec line says the screen shows, in quotes. */
export function textsIn(line: string): string[] {
  if (!SHOWS.test(line)) return []
  const out: string[] = []
  for (const m of line.matchAll(/"([^"\n]{2,60})"|“([^”\n]{2,60})”/g)) {
    const t = (m[1] ?? m[2]).trim()
    if (!/[a-z]{2}/i.test(t) || /\.(kiln|md|png|svg|ts|json|glb)$/i.test(t)) continue
    out.push(t)
  }
  return out
}

/** The words of a shown text a game must have somewhere: letters, two or more, not a placeholder. */
const wordsOf = (t: string): string[] => (t.toLowerCase().match(/[a-z]{2,}/g) ?? []).filter((w) => !['mm', 'ss', 'hh'].includes(w))

/**
 * What the spec names that the game text never mentions. `game` is every scene, script and input
 * file of the game, joined. Each line says what is missing and how the game would read it.
 */
export function specMisses(spec: string, game: string): string[] {
  const g = game.toLowerCase().replace(/_/g, ' ')
  const misses: string[] = []
  const seenKey = new Set<string>(), seenText = new Set<string>()
  const lines = spec.split(/\r?\n/)
  const reads = (n: string): boolean => new RegExp(`['"\`]${n.replace(/[+\-]/g, '\\$&')}['"\`]|\\bkey=${n}\\b|^\\d+ (\\d:)?${n} (down|up)\\b`, 'm').test(g)
    || (['left', 'right', 'up', 'down'].includes(n) && /^\s+(ctrl|drive)\b/m.test(g))
  for (const line of lines) {
    for (const k of keysIn(line)) {
      const names = namesOf(k)
      if (!names || seenKey.has(names.join())) continue
      seenKey.add(names.join())
      if (names.some(reads)) continue
      misses.push(k.toLowerCase() === 'a' || k.toLowerCase() === 'b'
        ? `key ${k}: the A and B keys are not read by name (a is Z/Space, b is X); bind the action a or b, or another key`
        : `key ${k}: nothing reads it (w.on('${names[0]}') in a script, button key=${names[0]}, or an input line '${names[0]} down')`)
    }
    for (const t of textsIn(line)) {
      const words = wordsOf(t)
      if (!words.length || seenText.has(words.join(' '))) continue
      seenText.add(words.join(' '))
      const lacking = words.filter((w) => !g.includes(w))
      if (lacking.length) misses.push(`text "${t}": no scene or script has ${lacking.map((w) => `'${w}'`).join(', ')} (a label it shows, set by a script or a when rule)`)
    }
  }
  const mouse = lines.some((l) => MOUSE.test(l)), pointed = lines.some((l) => POINTED.test(l))
  const readsPointer = /\.pointer\b/.test(g) || /['"`]mouse['"`]/.test(g) || /^\d+ pointer /m.test(g)
  if (pointed && !readsPointer) misses.push(`mouse: the spec follows the pointer (hover, drag, cursor) but no script reads w.pointer or w.on('mouse')`)
  else if (mouse && !readsPointer && !/^\s+button\b/m.test(g)) misses.push(`mouse: the spec uses the mouse but the game has no button and reads neither w.pointer nor w.on('mouse')`)
  return misses
}
