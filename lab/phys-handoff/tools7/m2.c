#include "box2d/box2d.h"
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <stdint.h>
static uint32_t s0=5; static double r(void){s0+=0x6d2b79f5u;uint32_t t=s0;t=(t^(t>>15))*(t|1);t^=t+(t^(t>>7))*(t|61);return ((t^(t>>14)))/4294967296.0;}
static int kind; static float bounce,fric; static int sub=4;
static double run(int dir,float d,float v,float up,float ang,float*tr){
 b2WorldDef wd=b2DefaultWorldDef(); wd.gravity=(b2Vec2){0,-20}; b2WorldId w=b2CreateWorld(&wd);
 b2BodyDef bd=b2DefaultBodyDef(); b2BodyId g=b2CreateBody(w,&bd); b2ShapeDef sd=b2DefaultShapeDef(); sd.material.friction=fric; b2Polygon gb=b2MakeOffsetBox(60,1,(b2Vec2){0,-1},b2Rot_identity); b2CreatePolygonShape(g,&sd,&gb);
 bd.type=b2_dynamicBody; bd.position=(b2Vec2){0,d/2+up}; bd.linearVelocity=(b2Vec2){dir*v,0}; bd.rotation=b2MakeRot(fabsf(ang));if(dir*ang<0)bd.rotation.s=-bd.rotation.s; bd.enableSleep=false; b2BodyId a=b2CreateBody(w,&bd); sd.density=1; sd.material.restitution=bounce;
 if(kind==0){b2Polygon p=b2MakeBox(d/2,d/2);b2CreatePolygonShape(a,&sd,&p);} else if(kind==1){b2Circle c={{0,0},d/2};b2CreateCircleShape(a,&sd,&c);} else {b2Capsule c={{-d/4,0},{d/4,0},d/4};b2CreateCapsuleShape(a,&sd,&c);}
 for(int t=0;t<480;t++){b2World_Step(w,1/60.f,sub);b2Vec2 p=b2Body_GetPosition(a);tr[2*t]=dir*p.x;tr[2*t+1]=p.y;}
 double x=dir*b2Body_GetPosition(a).x; b2DestroyWorld(w); return x;}
int main(int c,char**a){ float bs[]={0,0.3f,0.5f,0.9f},fs[]={0,0.6f,1}; const char*K[]={"box","ball","capsule"};
 int only=c>1?atoi(a[1]):-1,F0=c>2?atoi(a[2]):0;for(kind=0;kind<3;kind++)for(int ib=0;ib<4;ib++)for(int iff=F0;iff<3-F0;iff++)if(only<0||only==kind*2+ib/2)for(int tilt=0;tilt<2;tilt++){bounce=bs[ib];fric=fs[iff];s0=5;double R=0,L=0,D=0,D2=0;int same=0,n=300;static float x[960],y[960];
  for(int k=0;k<n;k++){float d=0.4+0.5*r(),v=1+4*r(),up=0.5+2*r(),an=tilt?(r()-0.5)*1.5:0;double p=run(1,d,v,up,an,x),q=run(-1,d,v,up,an,y);int e=1;for(int t=0;t<960;t++)if(x[t]!=y[t]){e=0;if(getenv("SAY"))fprintf(stderr,"kind %d b %.1f tilt %d k %d t %d %s: %.9g %.9g  prev %.9g %.9g d %.9g\n",kind,bounce,tilt,k,t/2,t%2?"y":"x",x[t],y[t],x[t-2],y[t-2],d);break;}same+=e;R+=p;L+=q;D+=p-q;D2+=(p-q)*(p-q);}
  double m=D/n,se=sqrt((D2/n-m*m)/n); printf("%s bounce %.1f friction %.1f %s: right %.2f left %.2f  diff %.2f +- %.2f  bit mirror %d/%d\n",K[kind],bounce,fric,tilt?"tilted":"flat",R/n,L/n,m,se,same,n);}
}
