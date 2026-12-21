import {run,P,val,ang,rng,tag,phys,opt,seed} from './lib.mjs';
const rnd=rng(seed);let fell=0,mx=0,N=20;const L=[];
for(let i=0;i<N;i++){const r=1+rnd()*2,sp=0.5+rnd()*2.5,at=5.2+rnd()*.6;
 const pre=[(w)=>{const id=w.ids.get('lift'),v=w.get(id,'vel'),th=w.tick/60*sp/r;v.x=Math.round(Math.cos(th)*sp*65536);v.y=Math.round(Math.sin(th)*sp*65536)}];
 let f=0;const q=run(`world gravity=0,30 physics=${phys}\nentity lift\n  pos 5 6\n  box 2 1\n  vel\nentity c\n  pos ${at.toFixed(3)} 4.995\n  box 1 1\n  rigid\n`,{ticks:900,input:'',mods:{pre,post:[]},each:w=>{const g=val(w,'lift','pos','y')-val(w,'c','pos','y')-1;if(!f)mx=Math.max(mx,-g);if(!f&&g<-.6)f=w.tick}});P.freeLink(q.world);if(f){fell++;L.push(`r${r.toFixed(1)}s${sp.toFixed(1)}@${f}`)}}
console.log(tag,`circular platform (script sets vel) fell=${fell}/${N}`,L.join(' '));
