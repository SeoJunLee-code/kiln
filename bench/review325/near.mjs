// b extras: ceiling, coming down, edge, beside, order
import {val,ang,rng,play,depth,tag,phys,seed,opt} from './lib.mjs';
const N=30;const L=(x,y,v,extra)=>`entity lift\n  pos ${x} ${y}\n  box 2 1\n  vel${v.startsWith('pace')?'':' '+v}\n${v.startsWith('pace')?'  '+v+'\n':''}${extra?'  '+extra+'\n':''}`;
const C=(n,x,y,h=1,e='')=>`entity ${n}\n  pos ${x.toFixed(4)} ${y.toFixed(4)}\n  box 1 ${h}\n  rigid ${e}\n`;const S=(n,x,y,w,h)=>`entity ${n}\n  pos ${x} ${y}\n  box ${w} ${h}\n  solid\n`;
const kinds={
 ceiling:(r)=>[S('roof',0,2,14,1)+L(5,7,`pace y 3.4 8 ${(0.5+r()*2.5).toFixed(2)}`)+C('c',5.5+r()*.0+(r()-.5)*.8,5.99),['c']],
 ceilStack:(r)=>[S('roof',0,2,14,1)+L(5,7,`pace y 3.4 8 ${(0.5+r()*2.5).toFixed(2)}`)+C('c',5.5+(r()-.5)*.8,5.99)+C('d',5.5+(r()-.5)*.5,4.98),['c','d']],
 down:(r)=>[S('fl',0,9,14,1)+L(5,3,`pace y 3 9 ${(0.5+r()*2.5).toFixed(2)}`)+C('c',4.2+r()*2.6,8),['c']],
 riseEdge:(r)=>[S('le',0,5,4.6,1)+S('re',7.4,5,6,1)+L(5,7,`pace y 3 7 ${(0.5+r()*2.5).toFixed(2)}`)+C('c',(r()<.5?3.6+r()*.95:6.45+r()*.9),4),['c']],
 beside:(r)=>[S('le',0,8,4.99,1)+S('re',7.01,8,6,1)+L(5,8,`pace y 3 8 ${(0.5+r()*2.5).toFixed(2)}`)+C('c',4-(r()*.02),7)+C('d',7+r()*.02,7),['c','d']],
 besideLoad:(r)=>[S('re',7.01,8,6,1)+L(5,8,`pace y 3 8 ${(0.5+r()*2.5).toFixed(2)}`)+C('d',7+r()*.02,7)+C('c',5.1+r()*.8,6.995),['c','d']],
 loadBeside:(r)=>[S('re',7.01,8,6,1)+L(5,8,`pace y 3 8 ${(0.5+r()*2.5).toFixed(2)}`)+C('c',5.1+r()*.8,6.995)+C('d',7+r()*.02,7),['c','d']],
 onLedgeRow:(r)=>[S('re',0,9,20,1)+[0,1,2,3,4,5,6,7,8,9].map(i=>C('k'+i,5+i,8)).join('')+L(2,6.99+0,`pace x 1 12 ${(0.5+r()*2.5).toFixed(2)}`)+C('c',2.2+r()*.6,5.985),['c']],
};
for(const k in kinds){const r=rng(seed*77+k.length);let mx=0,deep=0,out=0,fast=0,carried=0,fell=0;
 for(let i=0;i<N;i++){const [b,cs]=kinds[k](r);let m=0,sp=0,o=0,f=0,rel0,rl=0;
  play(`world gravity=0,30 physics=${phys}\n`+b,600,'',w=>{const lx=val(w,'lift','pos','x'),ly=val(w,'lift','pos','y');
   for(const c of cs){const x=val(w,c,'pos','x'),y=val(w,c,'pos','y');m=Math.max(m,depth(lx,ly,2,1,x+.5,y+.5,1,1,ang(w,c)));sp=Math.max(sp,Math.hypot(val(w,c,'vel','x'),val(w,c,'vel','y')));if((k.startsWith('ceil'))&&y<2.5)o=1;if(k==='down'&&y>8.5)o=1;if(c==='c'&&y>ly-.4)f=1;if(c==='c'){if(w.tick===20)rel0=x-lx;if(w.tick>20)rl=Math.max(rl,Math.abs(x-lx-rel0))}}});
  mx=Math.max(mx,m);if(m>.1)deep++;out+=o;if(sp>20)fast++;fell+=f;carried+=rl}
 console.log(tag,k.padEnd(10),`deep>0.1=${deep}/${N} deepest=${mx.toFixed(3)} through=${out} fast>20=${fast} cBelowTop=${fell} meanSlip=${(carried/N).toFixed(2)}`)}
