// Same key presses in every saved scene, by the page's model of root R: one line per scene.
import { execSync } from 'node:child_process';import { dirname, basename, join } from 'node:path';import { createHash } from 'node:crypto';
const R=process.argv[2], L=process.argv[3];
const { Game, Player } = await import(R+'/src/prove.ts');
const files=execSync("git ls-files -- '*.kiln' ':!proof/compare/sealed'",{cwd:L,maxBuffer:1e8}).toString().trim().split('\n');
const KEYS=['Enter','w','a','s','d','Space','z','x','c','ArrowRight','ArrowUp','W','1',',','p','Escape'];
for(const f of files){let out;try{const g=await Game.open(join(L,dirname(f)),basename(f));const p=Player.open(g);
 for(const k of KEYS){p.keyDown(k);for(let i=0;i<8;i++)p.frame();p.keyUp(k);for(let i=0;i<3;i++)p.frame();}
 p.keyDown('w');p.keyDown('d');for(let i=0;i<20;i++)p.frame();p.keyUp('w');p.keyUp('d');for(let i=0;i<5;i++)p.frame();
 const e=p.evidence();out=e.end.hash+' '+createHash('sha1').update(JSON.stringify(e.segments)).digest('hex').slice(0,12)+' n='+e.segments.length;p.dispose?.();}catch(x){out='ERR '+String(x.message).split('\n')[0].slice(0,80);}
 console.log(f,out);}
process.exit(0);
