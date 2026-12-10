import {execFileSync} from 'child_process';
import fs from 'fs';
const dir = process.argv[2];
const files = fs.readdirSync(dir).filter(f=>f.endsWith('.png')).sort();
const W=960,H=540;
for (const f of files) {
  const buf = execFileSync('convert', [dir+'/'+f, '-depth','8','rgb:-'], {maxBuffer: 1<<26});
  const px=(x,y)=>{const i=(y*W+x)*3;return [buf[i],buf[i+1],buf[i+2]];};
  const bg = px(950,480).join(',');
  // player: cyan at x=132
  let py=[];
  for(let y=40;y<500;y++){const [r,g,b]=px(132,y); if(r<140&&g>200&&b>230) py.push(y);}
  // red columns: scan x every 4px, find red runs
  const isRed=(r,g,b)=>r>170&&g<110&&b<110;
  const isY=(r,g,b)=>r>200&&g>180&&b<80;
  // sweepers may be other colours; report non-bg, non-player, non-red, non-yellow, non-white blocks
  let reds=[]; let cur=null;
  for(let x=0;x<W;x+=3){
    let segs=[];let s=-1;
    for(let y=40;y<500;y++){const p=px(x,y);const red=isRed(...p);
      if(red&&s<0)s=y; if(!red&&s>=0){segs.push([s,y-1]);s=-1;}}
    if(s>=0)segs.push([s,499]);
    const key=JSON.stringify(segs);
    if(segs.length){ if(cur&&cur.key===key&&cur.x1===x-3){cur.x1=x;} else {cur={x0:x,x1:x,key};reds.push(cur);} }
  }
  let coins=[];
  for(let x=0;x<W;x+=4)for(let y=40;y<500;y+=4){if(isY(...px(x,y))){if(!coins.some(c=>Math.abs(c[0]-x)<20&&Math.abs(c[1]-y)<20))coins.push([x,y]);}}
  let others=new Map();
  const bgc=px(950,480);
  for(let x=150;x<W;x+=6)for(let y=42;y<498;y+=6){const p=px(x,y);
    const d=Math.abs(p[0]-bgc[0])+Math.abs(p[1]-bgc[1])+Math.abs(p[2]-bgc[2]);
    if(d>60&&!isRed(...p)&&!isY(...p)&&!(p[0]>200&&p[1]>200&&p[2]>200)){const k=p.join(',');others.set(k,(others.get(k)||0)+1);}}
  const oth=[...others].filter(([k,v])=>v>5).map(([k,v])=>k+':'+v).join(' ');
  console.log(f.replace('shot-','').replace('.png',''), 'bg',bg,'P',py.length?py[0]+'-'+py[py.length-1]:'-',
    'R',reds.map(r=>r.x0+'-'+r.x1+r.key).join(' '),'C',coins.map(c=>c.join(',')).join(' '), oth?'O '+oth:'');
}
