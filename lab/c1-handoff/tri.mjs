// what the steps cost that try another number of threads: two worlds, the same scene, one tick each in turn, one of them trying
import {pathToFileURL} from 'node:url';const S='/tmp/claude-0/s/137160407198/scratchpad/';const B=await import(S+'js/bench/bodies.ts');const n=+process.argv[2],text=B.scene(n,'box3d');
process.env.KILN_PHYS_THREADS='4';
const mk=async(root,t)=>{process.env.KILN_BOX3D_TRY=t;const at=p=>pathToFileURL(S+root+'/'+p).href;const {parseScene}=await import(at('src/scene.ts')),{step}=await import(at('src/sim.ts')),{loadBackend}=await import(at('src/physics.ts'));await loadBackend('box3d');const w=parseScene(text).world;return()=>{const a=performance.now();step(w);return performance.now()-a}};
const a=await mk('mn','0'),b=await mk('wt','1');const x=[],y=[];const N=500;for(let i=0;i<N;i++){if(i%2){x.push(a());y.push(b())}else{y.push(b());x.push(a())}}
// tries on `other` threads: waits 4,16,64,256; each try 16 steps, its 5th..12th on the other number
let at=0;const T=new Set();for(let g=4;at<N;g*=4){at+=g;for(let k=4;k<8;k++)T.add(at+k);at+=8}
const r=(f)=>{const u=[...Array(N).keys()].filter(i=>i>40&&f(i)).map(i=>y[i]/x[i]).sort((p,q)=>p-q);return `n=${u.length} middle ${u[u.length>>1].toFixed(2)} 90% ${u[u.length*.9|0].toFixed(2)}`};
const ms=f=>{const u=[...Array(N).keys()].filter(i=>i>40&&f(i)).map(i=>y[i]).sort((p,q)=>p-q);return `ms middle ${u[u.length>>1].toFixed(1)} worst ${u.at(-1).toFixed(1)}`};
console.log('steps on 3 instead of 4:',r(i=>T.has(i)),ms(i=>T.has(i)),'| others:',r(i=>!T.has(i)),ms(i=>!T.has(i)));process.exit()
