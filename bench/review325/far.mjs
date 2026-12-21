import {val,ang,play,tag,phys} from './lib.mjs';
let o='';for(const X of [5,100.3,200.3,255.3,256.3,256.5,300.3,500.7]){let mx=0,f=0,xs=0;const s=+(process.env.S||1);play(`world gravity=0,30 physics=${phys}\nentity lift\n  pos ${X} 6\n  box 2 1\n  vel\n  pace y 4 8 ${s}\nentity c\n  pos ${X+.5} 4.995\n  box 1 1\n  rigid\n`,900,'',w=>{const g=val(w,'lift','pos','y')-val(w,'c','pos','y')-1;mx=Math.max(mx,f?0:-g);if(!f&&g<-.6)f=w.tick});o+=`  x=${X}: deepest ${mx.toFixed(3)}${f?' FELL@'+f:''}`}
console.log(tag,o);
