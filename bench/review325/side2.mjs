import {val,ang,play,tag,phys,opt} from './lib.mjs';
const grav=opt('--g','0');for(const v of [1,2,3,4,6,8,12]){let o='';for(const gap of [.001,.005,.01]){let hooked=0,s='',first='',mk,was=0,start=2;const T=Math.round(11/v*60);let push=0,late=0;
 // gravity: crate on a floor, mover passes above
 play(`world gravity=0,${grav} physics=${phys}\nentity f\n  pos -5 9\n  box 40 1\n  solid\nentity c\n  pos 8 8\n  box 1 1\n  rigid\nentity m\n  pos 2 ${(7-gap).toFixed(5)}\n  box 1 1\n  vel x=${v}\n`,T,'',w=>{if(!hooked&&w.link){hooked=1;const W=w.link.world,id=w.ids.get('m');mk=W.moveKinematic;W.moveKinematic=function(k,a,p,r){if(k===id)s=p?'PUT':'go';return mk.call(this,k,a,p,r)}}
  const c=val(w,'c','pos','x');push=Math.max(push,Math.abs(c-8));if(!first&&Math.abs(c-8)>1e-4)first=`t${w.tick} ${s} mover front ${(val(w,'m','pos','x')+1).toFixed(3)} was ${was}`;was=(val(w,'m','pos','x')+1).toFixed(3)+s;late=val(w,'m','pos','x')-2-v*w.tick/60});o+=` gap${gap}: ${push.toFixed(3)} ${first}|`}
console.log(tag,'v',v,o)}
