import {pathToFileURL} from 'node:url';
const S='/tmp/claude-0/s/137160407198/scratchpad'; const root=process.argv[2], physics=process.argv[3]??'box3d', sp=process.argv[4]??'5', N=+(process.argv[5]??40);
const {run}=await import(root+'/src/run.ts'); const {freeLink,loadBackend}=await import(root+'/src/physics.ts'); await loadBackend(physics);
let at=777; const r=()=>(at=(Math.imul(at,1103515245)+12345)>>>0)/4294967296; const g=(w,n,c,k)=>((w.get(w.ids.get(n),c)?.[k])??0)/65536;
const ONE=65536,v3=(w,n,comp,f)=>{const c=w.get(w.ids.get(n),comp);return f.map(k=>((c?.[k])??0)/ONE)},pos=(w,n)=>v3(w,n,"pos",["x","y","z"]),box=(w,n)=>v3(w,n,"box",["w","h","d"]);
function depth(w: World, m: string, b: string): number {
  const p = pos(w, m), s = box(w, m).map((x) => x / 2), q = pos(w, b), h = box(w, b).map((x) => x / 2), [x, y, z, k] = v3(w, b, 'quat', ['x', 'y', 'z', 'w']) as [number, number, number, number];
  const d = [0, 1, 2].map((i) => q[i]! + h[i]! - p[i]! - s[i]!);
  if (Math.hypot(...d) > Math.hypot(...s) + Math.hypot(...h)) return -1;
  const R = k || x || y || z ? [[1 - 2 * (y * y + z * z), 2 * (x * y + z * k), 2 * (x * z - y * k)], [2 * (x * y - z * k), 1 - 2 * (x * x + z * z), 2 * (y * z + x * k)], [2 * (x * z + y * k), 2 * (y * z - x * k), 1 - 2 * (x * x + y * y)]] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], dot = (a: number[], c: number[]): number => a[0]! * c[0]! + a[1]! * c[1]! + a[2]! * c[2]!;
  let least = Infinity;
  const ask = (a: number[]): void => {
    const l = Math.hypot(...a); if (l < 1e-3) return;
    const o = (s.reduce((t, e, i) => t + e * Math.abs(dot(a, E[i]!)), 0) + h.reduce((t, e, i) => t + e * Math.abs(dot(a, R[i]!)), 0) - Math.abs(dot(a, d))) / l;
    if (o < least) least = o;
  };
  for (const a of E) ask(a); for (const a of R) ask(a);
  for (const a of E) for (const c of R) ask([a[1]! * c[2]! - a[2]! * c[1]!, a[2]! * c[0]! - a[0]! * c[2]!, a[0]! * c[1]! - a[1]! * c[0]!]);
  return least;
}

const rows=[]; let sumDeep=0; const hist={};
for(let k=0;k<N;k++){ const DROP=0.005+0.3*k/N; const x=[5.1,5+r()*.3,5+r()*.3], z=[5.1,5+r()*.3,5+r()*.3];
 let t=`world hz=60 gravity=0,30 physics=${physics}\nentity view\n  pos 0 -8 0\n  eye 0 -8 20\nentity lift\n  pos 4 2 4\n  box 3 1 3\n  vel 0 5 0\n`;
 for(let i=0;i<3;i++) t+=`entity c${i}\n  pos ${x[i].toFixed(4)} ${(2-1.005*(i+1)-DROP).toFixed(4)} ${z[i].toFixed(4)}\n  box 1 1 1\n  rigid\n  vel 0 -5 0\n`;
 let fell=0, first=0, peaks=[];
 const {world}=run(t,{ticks:90,input:'',each:w=>{ const ly=g(w,'lift','pos','y'); for(let i=0;i<3;i++){ const y=g(w,'c'+i,'pos','y'); if(y>ly+3&&!fell) fell=w.tick; if(!fell){ const q=["x","y","z","w"].map(c=>g(w,"c"+i,"quat",c)); const d=depth(w,"lift","c"+i); if(d>.1){ first||=w.tick; peaks.push(`${w.tick}:c${i} ${d.toFixed(2)} up=${(Math.abs(1-2*(q[0]**2+q[2]**2))).toFixed(2)} v=${g(w,'lift','vel','y').toFixed(0)}`);} } } }}); freeLink(world);
 if(first) sumDeep++; rows.push(`${k}\tfell ${fell}\tdeep ${first}\t${peaks.slice(0,3).join(' | ')}`); }
console.log(root.slice(-3),physics,sp,'deep',sumDeep,'/',N); console.log(rows.filter(x=>process.argv[6]||!/deep 0/.test(x)).join('\n'));
