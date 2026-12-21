import {run,val,ang,play,tag,phys,opt} from './lib.mjs';
const v=+opt('--s','1'),vx=opt('--vx','1');
const t=`world gravity=0,30 physics=${phys}\nentity lift\n  pos 5 6\n  box 2 1\n  vel x=${vx}\n  pace y 4 8 ${v}\nentity c\n  pos 5.5 4.995\n  box 1 1\n  rigid\n`;
let hooked=false,log='',calls=[],s='';play(t,300,'',w=>{
 if(!hooked&&w.link){hooked=true;const W=w.link.world,id=w.ids.get('lift'),mk=W.moveKinematic,ca=W.cast;W.moveKinematic=function(k,at,put,rot){if(k===id)log=put?'PUT':'go';return mk.call(this,k,at,put,rot)};W.cast=function(h,a,d,m){const r=ca.call(this,h,a,d,m);calls.push(`[${d.map(x=>(+x).toFixed(2))} ${(+m).toFixed(3)}→${r?r.dist.toFixed(4):'-'}]`);return r}}
 const lx=val(w,'lift','pos','x'),ly=val(w,'lift','pos','y');
 s+=log==='PUT'?'P':'.';
 if(w.tick>=+opt('--from','110')&&w.tick<=+opt('--to','122'))console.log(w.tick,log,'gap',(ly-val(w,'c','pos','y')-1).toFixed(4),'rel',(val(w,'c','pos','x')-lx).toFixed(3),calls.join(' '));calls=[]});
console.log(tag,s);
