// 1: distributions of sink/slide/fell
import {run,P,val,ang,rng,depth,tag,phys,seed,opt} from './lib.mjs';
const N=+opt('--n','150');
const J={near:r=>[5,6,'pace y 4 8 V',''],far:r=>[[255.3,300.3,700.7,3000.3][Math.floor(r()*4)],6,'pace y 4 8 V',''],farY:r=>[5.37,300.3,'pace y 298.3 302.3 V',''],two:r=>[5,6,'pace y 4 8 V',` x=${(.2+r()*1.8).toFixed(2)}`],twoFar:r=>[300.3,6,'pace y 4 8 V',` x=${(.2+r()*1.8).toFixed(2)}`],circ:r=>[5,6,'',''],ledge:r=>[5,8,'pace y 3 8 V','']};
for(const k in J)for(const n of [1,3]){const r=rng(seed*7919+k.length*17+n),sink=[],slide=[];let fell=0,M=k==='circ'?40:N;
 for(let i=0;i<M;i++){const [x,y,p,vx]=J[k](r),v=(.4+r()*2.8).toFixed(3),at=.05+r()*.9,R=1+r()*2;
 let t=`world gravity=0,30 physics=${phys}\n${k==='ledge'?`entity re\n  pos 7.03 8\n  box 6 1\n  solid\nentity d\n  pos ${(7+r()*.025).toFixed(4)} 7\n  box 1 1\n  rigid\n`:''}entity lift\n  pos ${x} ${y}\n  box 2 1\n  vel${vx}\n${p?'  '+p.replace('V',v)+'\n':''}`;
 for(let j=0;j<n;j++)t+=`entity c${j}\n  pos ${(x+at).toFixed(4)} ${(y-1.005*(j+1)).toFixed(4)}\n  box 1 1\n  rigid\n`;
 const pre=k==='circ'?[w=>{const q=w.get(w.ids.get('lift'),'vel'),th=w.tick/60*v/R;q.x=Math.round(Math.cos(th)*v*65536);q.y=Math.round(Math.sin(th)*v*65536)}]:[];
 let f=0,m=0,s=0;const q=run(t,{ticks:600,input:'',mods:{pre,post:[]},each:w=>{const lx=val(w,'lift','pos','x'),ly=val(w,'lift','pos','y');for(let j=0;j<n;j++){const cx=val(w,'c'+j,'pos','x'),cy=val(w,'c'+j,'pos','y');if(cy>ly-.4-.9*j)f=1;if(!f){m=Math.max(m,depth(lx,ly,2,1,cx+.5,cy+.5,1,1,ang(w,'c'+j)));s=Math.max(s,Math.abs(cx-lx-at))}}}});P.freeLink(q.world);
 fell+=f;sink.push(m);slide.push(s)}
 sink.sort((a,b)=>a-b);slide.sort((a,b)=>a-b);const pc=(a,q)=>a[Math.min(a.length-1,Math.floor(a.length*q))].toFixed(3);
 console.log(`${k} x${n}`.padEnd(10),tag,`fell ${fell}/${M} sink med ${pc(sink,.5)} p90 ${pc(sink,.9)} max ${pc(sink,1)} >.1:${sink.filter(z=>z>.1).length} | slide med ${pc(slide,.5)} p90 ${pc(slide,.9)} max ${pc(slide,1)}`)}
