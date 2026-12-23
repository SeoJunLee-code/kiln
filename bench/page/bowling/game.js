// Bowling
const BLUE='#3050FF', YELLOW='#FFE020', GREEN='#20D040', CYAN='#20D0FF', MAGENTA='#FF30D0'
const PIN=[[.05,-.3],[.095,-.13],[.045,.11],[.055,.22],[.015,.3]]
let score=0, frame=1, shot=1, rolling=0, pins=[], ball
const solid=(x,y,z,w,h,d,color)=>body({x,y,z,w,h,d,color,still:true,friction:.2})
solid(0,-.1,-5,2.1,.2,14,'#a08c70')
for(const s of [-1,1]){ solid(s*1.25,-.35,-5,.4,.2,14,'#3a3a40'); solid(s*1.55,-.1,-5,.2,.7,14,'#55555c') }
solid(0,.5,-12.2,4,2.4,.2,'#2c2c33')
function rack(){ pins=[]; for(let r=0;r<4;r++) for(let i=0;i<=r;i++) pins.push(body({x:(i-r/2)*.46,y:.3,z:-9-r*.4,profile:PIN,color:YELLOW,density:.3})) }
function place(){ ball=body({x:0,y:.16,z:0,r:.16,color:BLUE,still:true,density:3}) }
rack(); place()
function step(){
  if(!rolling){
    ball.x=clamp(ball.x+(on('right')-on('left'))*.02,-1.2,1.2); ball.y=Math.abs(ball.x)>1.05?-.08:.16
    if(hit('space')){ const x=ball.x,y=ball.y; ball.remove(); ball=body({x,y,z:0,r:.16,color:BLUE,vz:-11,density:3}); rolling=1; beep(120,.3) }
  } else if(++rolling>300){
    const down=pins.filter(p=>p.up<.8||p.y<.1); score+=down.length; for(const p of down) p.remove(); pins=pins.filter(p=>!down.includes(p))
    for(const p of pins){ p.vx=p.vy=p.vz=0; p.spin=[0,0,0] }
    ball.remove(); rolling=0; place()
    if(++shot>2||!pins.length){ shot=1; for(const p of pins) p.remove(); rack(); if(++frame>3) go('over') }
  }
}
const marks=()=>{ for(let i=0;i<score;i++) rect(24+i*30,20,22,22,GREEN) }
function draw(){
  camera(0,2.6,4, 0,.1,-5, 38); sky('#15161a')
  for(const b of bodies) show(b)
  marks(); text(`Frame ${Math.min(frame,3)} of 3 - ball ${shot}`,480,515,20,'#ccc')
}
const bar=(c,a,b)=>{ rect(0,0,W,H,'#15161a'); text(a,480,170,64); rect(330,240,300,50,c); text(b,480,350,24,'#ccc') }
function title(){ bar(CYAN,'BOWLING','Enter to start - arrows move, Space throws') }
function over(){ bar(MAGENTA,`${score} PINS`,'Enter to play again'); marks() }
check('title: cyan bar', p=>{ const b=p.see(CYAN)[0]; p.ok(b.w>=200&&b.h>=40) })
check('ten yellow pins far off, a blue ball near', p=>{ p.wait(60); p.eq(pins.filter(p=>p.up>.95).length,10); p.ok(p.see(YELLOW).length>0); p.ok(p.see(BLUE)[0].y>300) })
check('a straight throw knocks pins over, each a green square', p=>{ p.press('space'); p.wait(310); p.ok(score>=4,`only ${score} fell`); p.eq(p.see(GREEN).length,score); p.eq(pins.length,10-score) })
check('from the edge it goes in the gutter', p=>{ p.hold('left',120); p.press('space'); p.wait(310); p.eq(score,0) })
check('three frames, then the end, then a new game', p=>{ for(let i=0;i<6&&p.page==='play';i++){ p.press('space'); p.wait(310) } p.eq(p.page,'over'); p.eq(p.see(GREEN).length,score); p.press('enter'); p.eq(p.page,'play'); p.eq(score,0) })
