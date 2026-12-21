import {run,val,ang,rng,play,tag,seed,phys,opt} from './lib.mjs';
// for every joint kind and scene, how far partner is from mover vs before; prints one line per case
const J={fixed:['fixed @',0.6],ball:['ball @',0.6],hinge:['hinge @',0.6],slider:['slider @ axis=x min=-3 max=3',3.6],rope:['rope @ length=3',3.4],ropeLoose:['rope @ length=4',4.4],spring:['spring @ length=2 stiff=40 damp=2',2],springSoft:['spring @ length=2 stiff=10 damp=1',99],brk:['ball @ break=5000',0.6],brkLow:['hinge @ break=12',99]};
const floor='entity floor\n  pos -30 9\n  box 200 1\n  solid\n';
const hero=(x)=>`entity m\n  pos ${x} 8\n  box 0.8 1\n  vel\n  body\n  ctrl 4 12\n`;
const c=(n,x,y,j)=>`entity ${n}\n  pos ${x} ${y}\n  box 0.6 0.6\n  rigid\n${j?'  joint '+j+'\n':''}`;
const S={
 left:(j)=>[floor+hero(10)+c('p',8,8.4,j.replace('@','m')),'right',['p']],
 right:(j)=>[floor+hero(10)+c('p',12.2,8.4,j.replace('@','m')),'right',['p']],
 declFirst:(j)=>[floor+c('p',8,8.4,j.replace('@','m'))+hero(10),'right',['p']],
 pullAway:(j)=>[floor+hero(10)+c('p',12.2,8.4,j.replace('@','m')),'left',['p']],
 chain2:(j)=>[floor+hero(10)+c('p',8,8.4,j.replace('@','m'))+c('q',6.5,8.4,j.replace('@','p')),'right',['p','q']],
 viaCrate:(j)=>[floor+hero(10)+c('p',11.2,8.4,'')+c('q',13,8.4,j.replace('@','p')),'right',['p','q']],
 viaCrate2:(j)=>[floor+hero(10)+c('q',13,8.4,'')+c('p',11.2,8.4,j.replace('@','q')),'right',['p','q']],
 onTop:(j)=>[floor+hero(10)+`entity p\n  pos 9.9 7.39\n  box 0.6 0.6\n  rigid\n`+c('q',12.5,8.4,j.replace('@','p')),'right',['p','q']],
 lift:(j)=>[floor+`entity m\n  pos 10 7\n  box 2 0.5\n  vel\n  pace y 3 8.4 2\n`+c('p',8,8.4,j.replace('@','m')),'',['p']],
 liftX:(j)=>[floor+`entity m\n  pos 10 6\n  box 2 0.5\n  vel\n  pace x 6 16 2\n`+c('p',9,8.4,j.replace('@','m')),'',['p']],
 overCrates:(j)=>[floor+`entity m\n  pos 10 6.99\n  box 0.8 1\n  vel\n  ctrl 4\n`.replace('ctrl 4','pace x 9.9 16 2').replace('  vel\n','  vel\n')+[11,12,13,14].map(x=>`entity k${x}\n  pos ${x} 8\n  box 1 1\n  rigid\n`).join('')+c('p',8,8.4,j.replace('@','m')),'',['p']],
 stat:(j)=>[floor+`entity post\n  pos 14 8\n  box 0.5 1\n  solid\n`+hero(10)+c('p',12,8.4,j.replace('@','post')),'right',['p']],
 world:(j)=>[floor+hero(10)+c('p',12,8.4,j.replace('@','world')),'right',['p']],
};
let n=0;for(const s in S)for(const k in J){const res=[];for(const go of [2,45,150,400]){try{const [body,key,ps]=S[s](J[k][0]);
 let first={},mx={},lost='',asl=0;
 play(`world gravity=0,30 physics=${phys}\n`+body,go+200,key?`${go} ${key} down\n`:'',w=>{const mxx=val(w,'m','pos','x'),my=val(w,'m','pos','y');for(const p of ps){const d=Math.hypot(val(w,p,'pos','x')-mxx,val(w,p,'pos','y')-my);if(w.tick<=go-1)first[p]=d;mx[p]=d;}
  if(w.tick===go-1)asl=ps.filter(p=>w.link.world.asleep(w.ids.get(p))).length;
  if(w.tick===go+200)lost=ps.map(p=>{const q=[val(w,p,'pos','x').toFixed(1),val(w,p,'pos','y').toFixed(1)];return q.join(',')}).join('|')+`~${mxx.toFixed(1)},${my.toFixed(1)}`;});
 res.push(`${lost}${asl?'z':''}`)}catch(e){res.push(String(e.diags?.[0]?.msg||e).slice(0,60));break}}
 console.log(s.padEnd(10),k.padEnd(10),res.join('  '));}
