import {pathToFileURL} from 'node:url';import {spawnSync} from 'node:child_process';
const S=new URL('.',import.meta.url).pathname;const [,,be,scene,n,runs='3',T='4']=process.argv;
if(process.env.PARX){const {textOf}=await import(S+'js/bench/physversus/kiln.ts');const {sceneOf}=await import(S+'js/bench/physversus/scenes.ts');const B=await import(S+'js/bench/bodies.ts');
const text=scene==='pile'?(be==='box3d'?B.scene(+n,'box3d'):B.scene2(+n)):textOf(sceneOf(scene+(n==='-'?'':n)),be);
const P=be==='box3d'?'KILN_BOX3D_PAR_MIN':'KILN_BOX2D_PAR_MIN';
const mk=async(root,t,pm)=>{process.env.KILN_PHYS_THREADS=t;if(pm)process.env[P]=pm;else delete process.env[P];const at=p=>pathToFileURL(S+root+'/'+p).href;const {parseScene}=await import(at('src/scene.ts')),{step}=await import(at('src/sim.ts')),{loadBackend}=await import(at('src/physics.ts'));await loadBackend(be);const w=parseScene(text).world;return()=>{const a=performance.now();step(w);return performance.now()-a}};
const a=await mk('mn','1','99999999'),b=await mk('wt',T,'');const m=[[],[]];for(let i=0;i<300;i++){if(i%2){m[0].push(a());m[1].push(b())}else{m[1].push(b());m[0].push(a())}if(i%10==0)await new Promise(r=>setTimeout(r))}
process.stdout.write(JSON.stringify(m),()=>process.exit(0))}else{const q=(x,p)=>x.slice(1).sort((a,b)=>a-b)[(p*299)|0];const o=[];for(let i=0;i<+runs;i++){const r=spawnSync(process.execPath,process.argv.slice(1),{encoding:'utf8',maxBuffer:1<<28,env:{...process.env,PARX:'1'}});if(r.status)throw r.stderr;const [x,y]=JSON.parse(r.stdout);o.push([q(x,.5),q(y,.5),q(x,.95),q(y,.95),q(x,.99),q(y,.99)])}
const med=k=>o.map(r=>r[k]).sort((a,b)=>a-b)[o.length>>1].toFixed(2);console.log(`${be} ${scene}${n}: 1T/${T}T p50 ${med(0)}/${med(1)} p95 ${med(2)}/${med(3)} p99 ${med(4)}/${med(5)}`)}
