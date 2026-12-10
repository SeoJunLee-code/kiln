import fs from 'fs'; import zlib from 'zlib';
// usage: node px.mjs file x,y x,y ...
function load(f){const b=fs.readFileSync(f);let p=8,w,h,ct,idat=[];
while(p<b.length){const len=b.readUInt32BE(p),t=b.toString('ascii',p+4,p+8),d=b.subarray(p+8,p+8+len);
if(t==='IHDR'){w=d.readUInt32BE(0);h=d.readUInt32BE(4);ct=d[9];}if(t==='IDAT')idat.push(d);p+=12+len;}
const bpp=ct===6?4:3;const raw=zlib.inflateSync(Buffer.concat(idat));const s=w*bpp;const out=Buffer.alloc(s*h);
for(let y=0;y<h;y++){const f=raw[y*(s+1)];for(let x=0;x<s;x++){const r=raw[y*(s+1)+1+x];const a=x>=bpp?out[y*s+x-bpp]:0;const u=y?out[(y-1)*s+x]:0;const c=(x>=bpp&&y)?out[(y-1)*s+x-bpp]:0;let v;
if(f===0)v=r;else if(f===1)v=r+a;else if(f===2)v=r+u;else if(f===3)v=r+((a+u)>>1);else{const pp=a+u-c,pa=Math.abs(pp-a),pb=Math.abs(pp-u),pc=Math.abs(pp-c);v=r+(pa<=pb&&pa<=pc?a:pb<=pc?u:c);}out[y*s+x]=v&255;}}
return {w,h,bpp,out};}
const [f,...pts]=process.argv.slice(2);const im=load(f);
if(pts[0]==='grid'){ // print alive grid using cell centres, threshold on green
 const rows=[];for(let r=0;r<26;r++){let line='';for(let c=0;c<40;c++){const x=30+20*c,y=30+20*r,i=(y*im.w+x)*im.bpp;line+=im.out[i+1]>150?'#':'.';}rows.push(line);}console.log(rows.join('\n'));}
else console.log(f.split('/').pop(),pts.map(q=>{const [x,y]=q.split(',').map(Number);const i=(y*im.w+x)*im.bpp;return q+'='+[...im.out.subarray(i,i+3)].join('/');}).join(' '));
