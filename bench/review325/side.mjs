// d: mover passes a crate's side at 5mm (and others)
import {val,ang,play,tag,phys} from './lib.mjs';
let o='';for(const gap of [.001,.003,.005,.007,.01,.019,.03])for(const how of ['over','under','left','right','diag']){let push=0,late=0,hx=0;for(const v of [1,3,6,12]){
 const free='gravity=0,0';let t=`world ${free} physics=${phys}\n`;const cr=(n,x,y)=>`entity ${n}\n  pos ${x} ${y}\n  box 1 1\n  rigid\n`;let vel;
 if(how==='over'){t+=cr('c',8,8);vel=[2,7-gap,v,0]}if(how==='under'){t+=cr('c',8,8);vel=[2,9+gap,v,0]}if(how==='left'){t+=cr('c',8,8);vel=[7-gap,2,0,v]}if(how==='right'){t+=cr('c',8,8);vel=[9+gap,14,0,-v]}
 if(how==='diag'){t+=cr('c',8,8);vel=[9+gap*1.42-7+0,9-7-0,v,v];vel[0]=9+gap*1.42-5;vel[1]=7-5;vel=[4+1+gap*1.42,2+0,v,v];}
 t+=`entity m\n  pos ${vel[0].toFixed(5)} ${vel[1].toFixed(5)}\n  box 1 1\n  vel x=${vel[2]} y=${vel[3]}\n`;const T=Math.round(11/v*60);
 play(t,T,'',w=>{push=Math.max(push,Math.hypot(val(w,'c','pos','x')-8,val(w,'c','pos','y')-8));if(w.tick===T)late=Math.max(late,Math.abs(val(w,'m','pos','x')-vel[0]-vel[2]*T/60)+Math.abs(val(w,'m','pos','y')-vel[1]-vel[3]*T/60))})}
 if(push>1e-3||late>.02)o+=`  ${how}@${gap}: crate moved ${push.toFixed(4)} mover late ${late.toFixed(3)};`}
console.log(tag,o||'  no push, no delay in 35 cases x 4 speeds');
