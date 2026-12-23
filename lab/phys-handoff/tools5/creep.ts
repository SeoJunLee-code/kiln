import { readFileSync } from 'node:fs';
const R=process.argv[2]+'/';
const { parseScene } = await import(R+'src/scene.ts'), { step } = await import(R+'src/sim.ts'), { loadBackend } = await import(R+'src/physics.ts');
await import(R+'src/round.ts'); await import(R+'src/worldparts.ts').catch(()=>0); await loadBackend('rapier');
const w=parseScene(readFileSync(R+'tests/fixtures/flat/room.kiln','utf8')).world, keys=new Map([[0,[['right',true]]],[180,[['right',false]]]]) as any;
const out:any={crate:[],under:[],over:[]};
for(let t=1;t<=3000;t++){ step(w,process.argv[3]==='in'?keys:keys); for(const b of ['crate','under','over']){const v=w.get(w.ids.get(b)!,'vel')!.x as number; const l=out[b]; if(!l.length||l.at(-1)[1]!==v) l.push([t,v]);}}
for(const b in out) console.log(b, out[b].slice(-14).map((x:any)=>x.join(':')).join(' '));
