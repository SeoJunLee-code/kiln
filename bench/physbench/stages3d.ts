// The stages of one tick of a 3D scene on box3d (dummy1000, dummy2000, large_pyramid3, many_pyramids3), as JSON:
//   KILN_PHYS_THREADS=4 node bench/physbench/stages3d.ts large_pyramid3
// Median and p95 in ms of every stage whose p95 is over 0.05 ms (docs/EXP-PHYSLIMITS-2026-12-22.ko.md).
const { probe, step, hash } = await import('../../src/sim.ts'); const { parseScene } = await import('../../src/scene.ts'); const { loadBackend } = await import('../../src/physics.ts'); await import('../../src/round.ts');
const { SCENES } = await import('./kiln-scenes.ts');
const id = process.argv[2], spec = SCENES[id], text = spec.build(spec.base ?? 0).text.replace(/physics=rapier/, 'physics=box3d');
await loadBackend('box3d', 's', text);
const w = parseScene(text).world; step(w);
const pct=(x:number[],p:number)=>{const a=x.slice().sort((a,b)=>a-b);return a[Math.max(0,Math.ceil(p*a.length)-1)];};
const seen: Record<string, number[]> = {}, tick: number[] = []; let last=0;
probe.at=(s:string)=>{const t=performance.now();(seen[s]??=[]).push(t-last);last=performance.now();};
for(let i=1;i<spec.steps;i++){const t=last=performance.now();step(w);tick.push(performance.now()-t);}
const st: any={}; for(const k in seen) if(pct(seen[k],.95)>.05) st[k]=[+pct(seen[k],.5).toFixed(2),+pct(seen[k],.95).toFixed(2)];
console.log(JSON.stringify({id,threads:process.env.KILN_PHYS_THREADS,steps:spec.steps,p50:pct(tick,.5),p95:pct(tick,.95),max:pct(tick,1),st,hash:hash(w)}));
