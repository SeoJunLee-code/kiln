const R=process.argv[2]+'/'; const { parseScene } = await import(R+'src/scene.ts'), { step, parseInput } = await import(R+'src/sim.ts'), { loadBackend, freeLink } = await import(R+'src/physics.ts'); await import(R+'src/round.ts');
for (const phys of ['box2d','box3d','rapier']) { await loadBackend(phys); const z = phys==='box2d'?['','','','']:[' -2',' 4',' -0.4',' 0.8']; let out='';
 for (const speed of [1,2.5,4]) for (const off of [-0.55,-0.2,0,0.2,0.55]) { const dz=phys==='box2d'?['','']:[' -0.3',' 0.6'];
  const w=parseScene(`world gravity=0,30 physics=${phys}\nentity lift\n  pos -2 0${z[0]}\n  box 4 0.5${z[1]}\n  solid\n  vel\n  pace y -6 0 ${speed}\nentity roof\n  pos -8 -7${z[0]===''?'':' -8'}\n  box 16 1${z[1]===''?'':' 16'}\n  solid\nentity hero\n  pos -0.4 -1${z[2]}\n  box 0.8 1${z[3]}\n  vel\n  body\n  ctrl 4 12\nentity c\n  pos ${-0.3+off} -3${dz[0]}\n  box 0.6 0.6${dz[1]}\n  rigid\n`).world;
  const g=(n:string,k:string)=>w.get(w.ids.get(n)!,'pos')![k] as number/65536; let leap=0,deep=-9,top=9,x=g('hero','x'),x0=x; const keys=parseInput('');
  for(let t=0;t<900;t++){ step(w,keys); leap=Math.max(leap,Math.abs(g('hero','x')-x)); x=g('hero','x'); top=Math.min(top,g('lift','y')); }
  out+=` ${speed}/${off}: leap ${leap.toFixed(2)} moved ${(x-x0).toFixed(2)} top ${top.toFixed(2)};`; freeLink(w); }
 console.log(phys,out); }
