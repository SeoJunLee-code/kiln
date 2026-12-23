import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const R = pathToFileURL(resolve(process.argv[2]!) + '/').href; const { run } = await import(R + 'src/run.ts'), { loadBackend, freeLink } = await import(R + 'src/physics.ts'); const ONE = 65536;
for (const on of ['box2d', 'box3d']) { await loadBackend(on); const d3 = on === 'box3d', z = (v: number) => d3 ? ` ${v}` : '';
  for (const fr of [0.5]) for (const what of ['crate on plank', 'crate before plank', 'heavy crate on plank']) {
    const t = `world gravity=0,30 physics=${on}\n${d3 ? 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n' : ''}entity g\n  pos -300 10${z(-10)}\n  box 600 1${z(20)}\n  solid\n  surface friction=0\nentity plank\n  pos 0 9.5${z(0)}\n  box 6 0.5${z(2)}\n  rigid friction=${fr}\nentity hero\n  pos 1 8.5${z(0.6)}\n  box 0.8 1${z(0.8)}\n  vel\n  body\n  ctrl 4 12\nentity c\n  pos ${what.includes('before') ? 6.05 : 3} ${what.includes('before') ? 9 : 8.5}${z(0.5)}\n  box 1 1${z(1)}\n  rigid friction=0.6${what.startsWith('heavy') ? ' density=6' : ''}\n`;
    const v: string[] = []; const r = run(t, { ticks: 360, input: '10 right down\n', each: (w: any) => { if (w.tick % 60 === 0) v.push(['hero', 'plank', 'c'].map((n) => { const i = w.ids.get(n); return `${(w.get(i, 'pos').x / ONE).toFixed(1)}`; }).join('/')); } });
    freeLink(r.world); console.log(on, 'floor friction', fr, what.padEnd(20), v.join('  '));
  } }
