import {run,P,val,ang,rng,depth,tag,phys,seed,opt} from './lib.mjs';
const N=+opt('--n','40'),only=opt('--k','');
const C=(n,x,y,h=1,e='')=>`entity ${n}\n  pos ${x.toFixed(4)} ${y.toFixed(4)}\n  box 1 ${h}\n  rigid\n${e}`;const S=(n,x,y,w,h)=>`entity ${n}\n  pos ${x} ${y}\n  box ${w} ${h}\n  solid\n`;
const row=(x0,n,y)=>Array.from({length:n},(_,i)=>C('k'+i,x0+i,y)).join('');const rk=n=>Array.from({length:n},(_,i)=>'k'+i);
// each: text, mover [name,w,h], load names, row names, input, ticks, walker?
const K={
 liftOverRow:r=>{const g=r()*.02,v=(.5+r()*3).toFixed(2);return{t:S('fl',-9,9,60,1)+row(6,8,8)+`entity m\n  pos 1 ${(7-g).toFixed(4)}\n  box 2 1\n  vel x=${v}\n`+C('c',1.1+r()*.8,5.99-g),m:['m',2,1],load:['c'],row:rk(8),T:Math.round(15/v*60),reach:15}},
 heroHeadRow:r=>{const h=.5;return{t:S('fl',-9,9,60,1)+S('st',-9,8,14.99,1)+row(6,8,8)+`entity m\n  pos ${(3+r()).toFixed(3)} 7\n  box ${r()<.5?1:.8} 1\n  vel\n  body\n  ctrl ${(1.5+r()*3).toFixed(2)} 12\n`+`entity c\n  pos ${(3.1+r()*.6).toFixed(3)} ${(6.99-h).toFixed(3)}\n  box 1 ${h}\n  rigid\n`,m:['m',.8,1],load:[],row:rk(8),inp:`${r()<.5?20:90} right down\n`,T:700,reach:14}},
 heroHeadOnRow:r=>({t:S('fl',-9,9,60,1)+row(3,10,8)+`entity m\n  pos ${(3.2+r()*2).toFixed(4)} 7\n  box 0.8 1\n  vel\n  body\n  ctrl ${(1.5+r()*3).toFixed(2)} 12\n`+C('c',3.1+r()*2,5.99),m:['m',.8,1],load:[],row:rk(10),inp:`${r()<.5?2:60} right down\n`,T:700,reach:13}),
 heroHeadInto:r=>({t:S('fl',-9,9,60,1)+C('k0',8,8)+S('w',12,5,1,4)+`entity m\n  pos 3 8\n  box 0.8 1\n  vel\n  body\n  ctrl ${(1.5+r()*3).toFixed(2)} 12\n`+C('c',2.6+r()*.7,6.99),m:['m',.8,1],load:[],row:['k0'],inp:`${r()<.5?2:60} right down\n`,T:500,reach:0}),
 lowRoofRow:r=>({t:S('fl',-9,9,60,1)+S('sh',-9,6.99-r()*.0,.5,.5)+row(5,8,8)+Array.from({length:3},(_,i)=>S('pl'+i,20+i,1,1,1)).join('')+S('p1',5.0,5.98,.2,.01)+`entity up\n  pos 5.5 4.98\n  box 7 1\n  rigid\n`.replace('entity up',S('hold',12.6,5.98,.3,.01)+S('hold0',4.9,5.98,.65,.01)+'entity up')+`entity m\n  pos 4 ${(7-.0078).toFixed(4)}\n  box 0.8 1\n  vel x=${(1+r()*3).toFixed(2)}\n`,m:['m',.8,1],load:[],row:rk(8),T:700,reach:13}),
 edge:r=>{const o=.02+r()*.45;return{t:`entity m\n  pos 5 6\n  box 2 1\n  vel x=${r()<.5?0:(r()).toFixed(2)}\n  pace y 4 8 ${(.5+r()*2.5).toFixed(2)}\n`+C('c',r()<.5?5-o:6+o,4.995),m:['m',2,1],load:['c'],row:[],T:600}},
 asleep:r=>{const v=(.5+r()*2.5),go=250,a=Math.floor(r()*3);return{t:`entity m\n  pos ${r()<.5?5:300.3} 6\n  box 2 1\n  vel\n`,at:r()*.9+.05,go,v,a,m:['m',2,1],load:['c'],row:[],T:600}},
 jointed:r=>{const j=['joint rope m 0 0 length=1.5','joint hinge m 0 0.5','joint fixed m','joint slider m axis=x min=-0.4 max=0.4','joint spring m 0 0 length=1 stiff=40 damp=2','joint rope world 0 -4 length=6'][Math.floor(r()*6)];return{t:`entity m\n  pos ${r()<.5?5:300.3} 6\n  box 2 1\n  vel x=${r()<.5?0:.4}\n  pace y 4 8 ${(.5+r()*2).toFixed(2)}\n`,at:.5,j,m:['m',2,1],load:['c'],row:[],T:600}},
 moverLoad:r=>({t:`entity m\n  pos 5 6\n  box 2 1\n  solid\n  vel x=${r()<.5?0:.4}\n  pace y 4 8 ${(.5+r()*2).toFixed(2)}\n`+`entity h\n  pos 5.5 4.99\n  box 1 1\n  vel\n  body\n`+C('c',5.3+r()*.4,3.985),m:['h',1,1],load:['c'],row:[],T:600}),
 wall:r=>({t:S('wl',2,0,2.98,14)+`entity m\n  pos 5 6\n  box 2 1\n  vel\n  pace y 4 8 ${(.5+r()*2.5).toFixed(2)}\n`+C('c',4.985+r()*.03,4.995)+C('d',5.05+r()*.3,3.99),m:['m',2,1],load:['c','d'],row:[],T:600}),
 sideTouch:r=>({t:S('fl',-9,9,60,1)+C('k0',7.0+r()*.02,8)+C('k1',7.0+r()*.02,7)+C('k2',7+r()*.02,6)+`entity m\n  pos 5 8\n  box 2 0.99\n  vel\n  pace y 4 8 ${(.5+r()*2.5).toFixed(2)}\n`,m:['m',2,.99],load:[],row:['k0','k1','k2'],T:600}),
};
for(const k in K){if(only&&!only.split(',').includes(k))continue;const r=rng(seed*613+k.length*31);let fell=0,stuck=0,deep=0,mx=0,sl=[],moved=0,rdeep=0,err=0,nn=0;
 for(let i=0;i<N;i++){const s=K[k](r);let t=`world gravity=0,30 physics=${phys}\n`+s.t;if(s.at!==undefined){const x=+t.match(/entity m\n {2}pos (\S+)/)[1];t+=C('c',x+s.at,4.995,1,s.j?'  '+s.j+'\n':'')}
 const mw=+t.match(/entity (?:m|h)\n {2}pos \S+ \S+\n {2}box (\S+)/)[1],W=s.m[0]==='h'?1:mw;
 const pre=s.go?[w=>{if(w.tick===s.go||(w.tick>s.go&&(w.tick-s.go)%80===0)){const q=w.get(w.ids.get('m'),'vel'),d=((w.tick-s.go)/80)%2?1:-1;if(s.a!==1)q.y=Math.round(d*s.v*65536);if(s.a!==0)q.x=Math.round(-d*s.v*.5*65536)}}]:[];
 let f=0,m=0,rm=0,z=0,was=0,rel0,first={},x=0;try{const q=run(t,{ticks:s.T,input:s.inp||'',mods:{pre,post:[]},each:w=>{x=val(w,s.m[0],'pos','x');const y=val(w,s.m[0],'pos','y');if(w.tick===s.T-100)was=x;
  for(const c of s.load){const cx=val(w,c,'pos','x'),cy=val(w,c,'pos','y');if(cy>y-.4)f=1;if(!f){m=Math.max(m,depth(x,y,W,s.m[2],cx+.5,cy+.5,1,1,ang(w,c)))}if(c==='c'){if(w.tick===10)rel0=cx-x;if(w.tick>10&&!f)z=Math.max(z,Math.abs(cx-x-rel0))}}
  for(const c of s.row){const cx=val(w,c,'pos','x'),cy=val(w,c,'pos','y');first[c]??=cx;rm=Math.max(rm,depth(x,y,W,s.m[2],cx+.5,cy+.5,1,1,ang(w,c)));if(!Number.isFinite(cx))nn++}}});
  if(s.row.some(c=>Math.abs(val(q.world,c,'pos','x')-first[c])>.3))moved++;P.freeLink(q.world)}catch(e){err++;if(err===1)console.log(tag,k,String(e.diags?.[0]?.msg||e).slice(0,150))}
 fell+=f;if(s.reach&&x<s.reach-1&&Math.abs(x-was)<.01)stuck++;if(m>.1)deep++;if(rm>.1)rdeep++;mx=Math.max(mx,m,rm);sl.push(z)}
 sl.sort((a,b)=>a-b);console.log(k.padEnd(14),tag,`fell ${fell}/${N} loadSunk>.1 ${deep} rowDeep>.1 ${rdeep} deepest ${mx.toFixed(3)} stuck ${stuck} rowMoved ${moved} slide med ${sl[N>>1].toFixed(2)} max ${sl[N-1].toFixed(2)}${err?' ERR '+err:''}`)}
