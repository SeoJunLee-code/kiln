import {run,P,val,ang,rng,depth,tag,phys,seed} from './lib.mjs';
// frame: gravity down in local; mapped by quarter turns q (0 down,1: gravity +x... )
const map=(q,x,y,w,h)=>q===0?[x,y,w,h]:q===1?[y,-x-w,h,w]:q===2?[-x-w,-y-h,w,h]:[-y-h,x,h,w];
const G=['0,30','30,0','0,-30','-30,0'];const V=(q,x,y)=>q===0?[x,y]:q===1?[y,-x]:q===2?[-x,-y]:[-y,x];
const inv=(q,x,y)=>q===0?[x,y]:q===1?[-y,x]:q===2?[-x,-y]:[y,-x];
for(const q of [0,1,2,3,'zero'])for(const k of ['liftY','liftXY','far','skimRow','carryRow']){const r=rng(seed*17+k.length),N=40,Q=q==='zero'?0:q;let fell=0,sunk=0,mx=0,moved=0,stuck=0;
 for(let i=0;i<N;i++){const v=.5+r()*2.2,at=.1+r()*.8,X=k==='far'?300.3:5,row=k.endsWith('Row'),gap=.001+r()*.018,x0=3.4;
  const E=(n,x,y,w,h,rest)=>{const [a,b,c,d]=map(Q,x,y,w,h);return `entity ${n}\n  pos ${a.toFixed(4)} ${b.toFixed(4)}\n  box ${c} ${d}\n${rest}`};let t=`world gravity=${q==='zero'?'0,0':G[q]} physics=${phys}\n`;
  const lx=row?x0:X,ly=row?7-gap:6;t+=E('m',lx,ly,2,1,'  vel\n');if(k!=='skimRow')t+=E('c',lx+at,ly-1.004,1,1,'  rigid\n');if(row){t+=E('fl',-9,9,60,1,'  solid\n');for(let j=0;j<6;j++)t+=E('k'+j,6+j,8,1,1,'  rigid\n')}
  let y=ly,dir=1,f=0,m=0,last=[],xx=0,far=0;const T=row?Math.round(11/v*60):500;
  const pre=[w=>{const id=w.ids.get('m'),z=w.get(id,'vel'),cy=inv(Q,val(w,'m','pos','x')+val(w,'m','box','w')/2,val(w,'m','pos','y')+val(w,'m','box','h')/2)[1]-.5;if(!row){if(cy>8)dir=-1;if(cy<4)dir=1}const l=V(Q,row?v:k==='liftXY'?.4:0,row?0:dir*v);z.x=Math.round(l[0]*65536);z.y=Math.round(l[1]*65536)}];
  const res=run(t,{ticks:T,input:'',mods:{pre,post:[]},each:w=>{const g=n=>{const p=inv(Q,val(w,n,'pos','x')+val(w,n,'box','w')/2,val(w,n,'pos','y')+val(w,n,'box','h')/2);return p};const M=g('m');xx=M[0];
   if(k!=='skimRow'){const c=g('c');if(c[1]>M[1]-.4)f=1;if(!f)m=Math.max(m,depth(M[0]-1,M[1]-.5,2,1,c[0],c[1],1,1,ang(w,'c')))}
   if(row)for(let j=0;j<6;j++){const c=g('k'+j);m=Math.max(m,depth(M[0]-1,M[1]-.5,2,1,c[0],c[1],1,1,ang(w,'k'+j)));if(Math.abs(c[0]-6.5-j)>.3)far=1}}});P.freeLink(res.world);
  fell+=f;if(m>.1)sunk++;mx=Math.max(mx,m);moved+=far;if(row&&xx<13)stuck++}
 console.log(`g=${q} ${k}`.padEnd(16),tag,`fell ${fell}/${N} deep>.1 ${sunk} max ${mx.toFixed(3)}${k.endsWith('Row')?` rowMoved ${moved} notAcross ${stuck}`:''}`)}
