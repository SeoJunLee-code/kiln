import {run,val,ang,play,tag,phys,opt} from './lib.mjs';
const v=+opt('--s','1'),vx=opt('--vx','1'),from=+opt('--from','0'),to=+opt('--to','400');
const t=`world gravity=0,30 physics=${phys}\nentity lift\n  pos 5 6\n  box 2 1\n  vel x=${vx}\n  pace y 4 8 ${v}\nentity c\n  pos 5.5 4.995\n  box 1 1\n  rigid\n`;
let l='';play(t,600,'',w=>{const lx=val(w,'lift','pos','x'),ly=val(w,'lift','pos','y'),x=val(w,'c','pos','x'),y=val(w,'c','pos','y');
 if(opt('--trace','')&&w.tick>=from&&w.tick<=to)console.log(w.tick,'lift',lx.toFixed(4),ly.toFixed(4),'vy',val(w,'lift','vel','y').toFixed(2),'rel',(x-lx).toFixed(4),'gap',(ly-y-1).toFixed(4),'a',ang(w,'c').toFixed(3));
 if(!l&&y>ly-.4)l=`fell at ${w.tick} (lift y ${ly.toFixed(2)})`});console.log(tag,'pace',v,'vx',vx,l||'carried 600 ticks');
