import { readFileSync } from 'node:fs';
const R=process.argv[2]+'/';
const { parseScene } = await import(R+'src/scene.ts'), { step } = await import(R+'src/sim.ts'), { loadBackend } = await import(R+'src/physics.ts');
await import(R+'src/round.ts'); await import(R+'src/worldparts.ts').catch(()=>0); await loadBackend('rapier');
const w=parseScene(readFileSync(R+'tests/fixtures/flat/room.kiln','utf8')).world, keys=new Map([[0,[['right',true]]],[180,[['right',false]]]]) as any;
const o=new Float64Array(13), n:any={}, prev:any={};
for(let t=1;t<=400;t++){ step(w,keys); if(t<300) {} for(const b of ['crate','under','over']){ const id=w.ids.get(b)!; w.link.world.read(id,o); const p=w.get(id,'pos'),q=w.get(id,'quat');
 const c:any={bx:o[0],by:o[1],bqz:o[5],cx:p.x,cy:p.y,cqz:q.z}; for(const k in c){ const K=b+'.'+k; if(prev[K]!==c[k]){ if(t>300) n[K]=(n[K]??0)+1; prev[K]=c[k]; } } if(t===400||t===300) console.log(t,b,JSON.stringify(c)); } }
console.log('changes in 301..400', JSON.stringify(n));
