import {run,val,ang,rng,play,depth,tag,seed,phys,opt} from './lib.mjs';
const N=+opt('--n','30'),list=opt('--list','');
const kinds={
 paceY:(v,s)=>({m:`pace y 4 8 ${v}`,x:5,y:6}), paceX:(v,s)=>({m:`pace x 3 12 ${v}`,x:5,y:6}),
 vel:(v,s)=>({m:'',vel:`vel x=${v}`,x:5,y:6}), velUp:(v,s)=>({m:'',vel:`vel y=-${v}`,x:5,y:300/60*3+0}), diag:(v)=>({m:'',vel:`vel x=${v} y=-${(v*.6).toFixed(2)}`,x:5,y:16}), diagDn:(v)=>({m:'',vel:`vel x=${v} y=${(v*.6).toFixed(2)}`,x:5,y:6}),
 diagPace:(v)=>({m:`pace y 4 8 ${v}`,vel:`vel x=${v}`,x:5,y:6})};
for(const off of (opt('--off','0,0').split(';').map(s=>s.split(',').map(Number)))) for(const extra of ['','solid','body','body solid']) for(const k in kinds) for(const load of ['one','stack']){
 if(extra.includes('body')&&k!=='paceX'&&k!=='vel')continue;
 if(opt('--k','')&&!opt('--k','').split(',').includes(k))continue;
 if(opt('--x','*')!=='*'&&opt('--x','*')!==extra)continue;
 const rnd=rng(seed*31+k.length);let fell=0,slip=0,mx=0;
 for(let i=0;i<N;i++){const v=+(0.5+rnd()*2.5).toFixed(2),K=kinds[k](v),at=5+rnd(),X=off[0],Y=off[1];
  let t=`world gravity=0,30 physics=${phys}\n`;const ny=Y+K.y;
  if(extra.includes('body'))t+=`entity floor\n  pos ${X-60} ${ny+1}\n  box 200 1\n  solid\n`;
  t+=`entity lift\n  pos ${X+K.x} ${ny}\n  box 2 1\n  ${K.vel||'vel'}\n${K.m?'  '+K.m.replace(/pace (.) (\S+) (\S+)/,(q,a,l,h)=>`pace ${a} ${+l+(a=='x'?X:Y)} ${+h+(a=='x'?X:Y)}`)+'\n':''}${extra.split(' ').filter(Boolean).map(e=>'  '+e+'\n').join('')}`;
  const n=load==='one'?1:3;for(let j=0;j<n;j++)t+=`entity c${j}\n  pos ${(X+at).toFixed(3)} ${(ny-1.005-j*1.002).toFixed(3)}\n  box 1 1\n  rigid\n`;
  let f=0,d0=0,sl=0;
  play(t,400,'',w=>{const lx=val(w,'lift','pos','x'),ly=val(w,'lift','pos','y');for(let j=0;j<n;j++){if(!f&&val(w,`c${j}`,'pos','y')>ly-0.4)f=w.tick;mx=Math.max(mx,depth(lx,ly,2,1,val(w,`c${j}`,'pos','x')+.5,val(w,`c${j}`,'pos','y')+.5,1,1,ang(w,`c${j}`)))}
   const r=val(w,'c0','pos','x')-lx;if(w.tick===10)d0=r;if(w.tick>10&&!f)sl=Math.max(sl,Math.abs(r-d0))});
  if(f)fell++;slip+=sl;if(list&&f)console.log('  ',k,extra,load,'v',v,'at',at.toFixed(3),'fell',f)}
 console.log(tag,`off=${off}`,k.padEnd(8),(extra||'-').padEnd(10),load.padEnd(5),`fell=${fell}/${N} slip=${(slip/N).toFixed(3)} deepest=${mx.toFixed(3)}`)}
