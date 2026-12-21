import {readFileSync as r} from 'node:fs';const F=['main-box2d','new-box2d','new-rapier'];const D=F.map(f=>r('out/joints.'+f,'utf8').trim().split('\n'));
const pos=s=>s.replace('z','').split('~');
D[0].forEach((l,i)=>{const T=D.map(d=>d[i].slice(22).split('  '));const gap=c=>{const[a,m]=pos(c);if(!m)return[NaN];const[mx,my]=m.split(',').map(Number);return a.split('|').map(p=>{const[x,y]=p.split(',').map(Number);return Math.hypot(x-mx,y-my)})};
let f='';T[0].forEach((c,k)=>{const g=T.map(t=>gap(t[k]));if(g[1].some((v,q)=>v>g[0][q]+0.4||v>g[2][q]+0.4&&v>g[0][q]+.15))f+=` [${k}] main ${T[0][k]} new ${T[1][k]} rap ${T[2][k]}`});if(f)console.log(l.slice(0,22),f)});
