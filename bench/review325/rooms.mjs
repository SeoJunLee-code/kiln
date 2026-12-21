// random rooms: crates + movers. counts
import {val,ang,rng,play,depth,tag,phys,seed,opt} from './lib.mjs';
const N=+opt('--n','200');let d02=0,d1=0,nan=0,out=0,mover=0,mmax=0,cc=0;const bad=[];
for(let i=0;i<N;i++){const r=rng(seed*100003+i),W=18,f=(a,b)=>a+(b-a)*r();
 let t=`world gravity=0,30 physics=${phys}\nentity map\n  pos 0 0\n  tiles\n    ${'#'.repeat(20)}\n${`    #${'.'.repeat(18)}#\n`.repeat(10)}    ${'#'.repeat(20)}\n`;
 const mv=[];t+=`entity hero\n  pos ${f(1.1,17).toFixed(3)} 9.9\n  box 0.8 1\n  vel\n  body\n  ctrl ${f(3,7).toFixed(1)} 12\n`;mv.push(['hero',.8,1]);
 const nm=1+Math.floor(r()*3);for(let k=0;k<nm;k++){const w=f(1,3),h=f(.4,1),x=f(2,14),y=f(3,9),ax=r()<.5;t+=`entity m${k}\n  pos ${x.toFixed(3)} ${y.toFixed(3)}\n  box ${w.toFixed(3)} ${h.toFixed(3)}\n  vel\n  pace ${ax?'x':'y'} ${ax?'1.5 '+(18-w).toFixed(2):'2 '+(10.5-h).toFixed(2)} ${f(.5,3).toFixed(2)}\n`;mv.push(['m'+k,+w.toFixed(3),+h.toFixed(3)])}
 const nc=3+Math.floor(r()*8),cs=[];for(let k=0;k<nc;k++){const w=f(.4,1.4),h=f(.4,1.4);t+=`entity c${k}\n  pos ${f(1.2,17).toFixed(3)} ${f(1.2,9).toFixed(3)}\n  box ${w.toFixed(3)} ${h.toFixed(3)}\n  rigid density=${r()<.5?1:4}\n`;cs.push(['c'+k,+w.toFixed(3),+h.toFixed(3)])}
 let inp='';for(let q=0,tk=5;q<14;q++,tk+=20+Math.floor(r()*30)){const a=['left','right','up'][Math.floor(r()*3)];inp+=`${tk} ${a} down\n${tk+10+Math.floor(r()*20)} ${a} up\n`}
 inp=inp.split('\n').filter(Boolean).sort((a,b)=>parseInt(a)-parseInt(b)).join('\n')+'\n';
 let mh=0,mm=0,o=0,na=0;
 play(t,450,inp,w=>{if(w.tick<40)return;for(const [m,mw,mhh] of mv){const x=val(w,m,'pos','x'),y=val(w,m,'pos','y');for(const [c,cw,ch] of cs){const cx=val(w,c,'pos','x')+cw/2,cy=val(w,c,'pos','y')+ch/2;if(!Number.isFinite(cx+cy))na=1;if(cx<.9||cx>19.1||cy<.9||cy>11.1)o=1;const D=depth(x,y,mw,mhh,cx,cy,cw,ch,ang(w,c));if(m==='hero')mh=Math.max(mh,D);else mm=Math.max(mm,D)}if(!Number.isFinite(x+y))na=1;if(x<.9||x+mw>19.1||y<.9||y+mhh>11.1)o=1}});
 if(mh>.02)d02++;if(mh>.1)d1++;if(mm>.1)mover++;mmax=Math.max(mmax,mm);nan+=na;out+=o;if(o)bad.push(i)}
console.log(tag,`rooms=${N} hero>.02=${d02} hero>.1=${d1} platform>.1=${mover} (max ${mmax.toFixed(2)}) nan=${nan} outside=${out} ${bad.slice(0,8)}`);
