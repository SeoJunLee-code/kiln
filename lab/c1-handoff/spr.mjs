// period of a spring against theory. node spr.mjs ROOT PHYSICS
const [root,PH]=process.argv.slice(2);const {parseScene}=await import(root+'/src/scene.ts'),{step}=await import(root+'/src/sim.ts'),{loadBackend}=await import(root+'/src/physics.ts');await loadBackend(PH);const F=65536,out=[];
const three=PH!=='box2d';
const go=(name,text,ids,T,at)=>{const w=parseScene(`world hz=60 gravity=0,0 physics=${PH}\n${three?'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n':''}${text}`).world;let last,cross=[];const base=at(w);let mean=null;const xs=[];for(let i=0;i<900;i++){step(w);xs.push(at(w))}mean=(Math.max(...xs)+Math.min(...xs))/2;for(let i=1;i<xs.length;i++)if(xs[i-1]<mean&&xs[i]>=mean)cross.push(i-1+(mean-xs[i-1])/(xs[i]-xs[i-1]));const P=(cross.at(-1)-cross[0])/(cross.length-1)/60;out.push(`${name} ${(P/T).toFixed(3)}`)};
const x=(w,n)=>w.get(w.ids.get(n),'pos').x/F;const z=three?' 0':'',b=three?' 1':'';const box=(n,X,hx,d,j)=>`entity ${n}\n  pos ${X-hx} -0.5${three?' -0.5':''}\n  box ${2*hx} 1${b}\n  rigid density=${d}\n${j||''}`;
const m=(hx,d)=>2*hx*d;const K=20;
{const a=m(.5,1);go('to the world',box('a',1.5,.5,1,`  joint spring world -1 0${three?' 0':''} length=1 stiff=${K}\n`),0,2*Math.PI*Math.sqrt(a/K),w=>x(w,'a'))}
for(const d of [1,4,.25]){const a=1,c=d,r=a*c/(a+c);go(`two bodies 1:${d}`,box('a',0,.5,1)+box('b',3,.5,d,`  joint spring a 0 0${three?' 0':''} length=2 stiff=${K}\n`),0,2*Math.PI*Math.sqrt(r/K),w=>x(w,'b')-x(w,'a'))}
console.log(root.split('/').pop(),PH,out.join(' | '));process.exit()
