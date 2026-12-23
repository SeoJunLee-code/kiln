import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const R = pathToFileURL(resolve(process.argv[2]!) + '/').href; const { run } = await import(R + 'src/run.ts'), { loadBackend } = await import(R + 'src/physics.ts');
for (const on of ['box2d', 'box3d']) { await loadBackend(on); const d3 = on === 'box3d', z = (v: number) => d3 ? ` ${v}` : '';
  // gravity to the right; a wall on the right; a push crate that a hero walks left against, a rigid crate lying on its left side
  const t = `world gravity=20,0 physics=${on}\n${d3 ? 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n' : ''}entity wall\n  pos 10 -10${z(-10)}\n  box 1 20${z(20)}\n  solid\nentity k\n  pos 6 0${z(0)}\n  box 1 1${z(1)}\n  solid\n  push\n  vel\nentity c\n  pos 4.98 0${z(0)}\n  box 1 1${z(1)}\n  rigid\nentity hero\n  pos 7.05 0${z(0)}\n  box 0.8 1${z(0.8)}\n  vel -3 0${z(0)}\n`;
  try { let o = ''; run(t, { ticks: 60, input: '', each: (w: any) => { if (w.tick % 15 === 0) o += ['k', 'c', 'hero'].map((n) => (w.get(w.ids.get(n), 'pos').x / 65536).toFixed(2)).join('/') + '  '; } }); console.log(on, o); } catch (e: any) { console.log(on, 'THROWS', String(e.stack).split('\n').slice(0, 3).join(' ')); }
}
