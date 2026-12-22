import { pathToFileURL } from 'node:url';
const a=process.argv.slice(2);export const opt=(n,d)=>{const i=a.indexOf(n);return i>=0?a[i+1]:d};
export const ver=opt('--v','new');export const phys=opt('--p','box2d');export const seed=+opt('--seed','7');
const root=pathToFileURL((process.env.REV||'/tmp/rev5')+'/'+ver+'/').href;
export const {run}=await import(root+'src/run.ts');export const P=await import(root+'src/physics.ts');export const R=root;
await P.loadBackend(phys);
export const val=(w,n,c,f)=>{const id=w.ids.get(n);return id===undefined?NaN:((w.get(id,c)?.[f])??0)/65536};
export const ang=(w,n)=>2*Math.atan2(val(w,n,'quat','z'),val(w,n,'quat','w')||1);
export const rng=(s)=>{s=s>>>0;return()=>{s=(s+0x6D2B79F5)|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
export const play=(t,ticks,input,each)=>{const r=run(t,{ticks,input:input||'',each});P.freeLink(r.world);return r.hash};
// SAT overlap: axis box (x,y,w,h corner) vs rotated box centre
export function depth(x,y,bw,bh,cx,cy,w,h,a){const c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a)),dx=cx-x-bw/2,dy=cy-y-bh/2;
return Math.min(bw/2+(c*w+s*h)/2-Math.abs(dx),bh/2+(s*w+c*h)/2-Math.abs(dy),(c*bw+s*bh)/2+w/2-Math.abs(dx*Math.cos(a)+dy*Math.sin(a)),(s*bw+c*bh)/2+h/2-Math.abs(dy*Math.cos(a)-dx*Math.sin(a)))}
export const tag=(ver+'/'+phys).padEnd(11);
