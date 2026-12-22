// By the independent reviewer of #325 (branch claude/box2d-review-scripts); --apart was added.
// loaded pace-x platform starting right over a row; does it get to both ends?
//   REV=DIR node paceRow.mjs --v NAME --p box2d --seed 41 [--apart]   the checkout DIR/NAME; --apart: crates 0.01-0.6 apart
import {val,rng,play,depth,ang,tag,phys,seed} from './lib.mjs';
const apart=process.argv.includes('--apart');
for(const load of [0,1,2]){const r=rng(seed+load);let st=0,row=0,lost=0,N=60,mx=0;for(let i=0;i<N;i++){const g=(.001+r()*.018),v=(.5+r()*2.5).toFixed(2);const sp=apart?[.01,.1,.3,.6][i%4]:0;let t=`world gravity=0,30 physics=${phys}\nentity fl\n  pos -9 9\n  box 60 1\n  solid\nentity m\n  pos ${(4+r()*2).toFixed(3)} ${(7-g).toFixed(4)}\n  box 2 1\n  vel\n  pace x 3 11 ${v}\n`;for(let k=0;k<10;k++)t+=`entity k${k}\n  pos ${(3+k*(1+sp)).toFixed(3)} 8\n  box 1 1\n  rigid\n`;for(let k=0;k<load;k++)t+=`entity c${k}\n  pos ${(+t.match(/entity m\n {2}pos (\S+)/)[1]+.5).toFixed(3)} ${(6-g-1.004*(k+1)).toFixed(3)}\n  box 1 1\n  rigid\n`;
 let last=[],f=0,far=0;play(t,1200,'',w=>{const x=val(w,'m','pos','x');if(w.tick>1100)last.push(x);for(let k=0;k<10;k++){const q=val(w,'k'+k,'pos','x');if(Math.abs(q-3-k*(1+sp))>.3)far=1;mx=Math.max(mx,depth(x,val(w,'m','pos','y'),2,1,q+.5,val(w,'k'+k,'pos','y')+.5,1,1,ang(w,'k'+k)))}if(load&&val(w,'c0','pos','y')>val(w,'m','pos','y')-.4)f=1});if(Math.max(...last)-Math.min(...last)<.05)st++;row+=far;lost+=f}
 console.log(tag,`pace x over a row, load ${load}: stopped ${st}/${N} rowMoved ${row} lost ${lost} deepest ${mx.toFixed(3)}`)}
