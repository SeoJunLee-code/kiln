#include "box3d/box3d.h"
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <stdint.h>
static uint32_t s0=5; static double r(void){s0+=0x6d2b79f5u;uint32_t t=s0;t=(t^(t>>15))*(t|1);t^=t+(t^(t>>7))*(t|61);return ((t^(t>>14)))/4294967296.0;}
static int kind; static float bounce,fric;
static b3WorldId W; static b3BodyId A; static float M=1,Ih;
static void mk(int dir,float d,float v,float up,b3Vec3 e){
 b3WorldDef wd=b3DefaultWorldDef(); wd.gravity=(b3Vec3){0,-20,0}; W=b3CreateWorld(&wd);
 b3BodyDef bd=b3DefaultBodyDef(); bd.position=(b3Pos){0,-1,0}; b3BodyId g=b3CreateBody(W,&bd); b3ShapeDef sd=b3DefaultShapeDef(); sd.baseMaterial.friction=fric; b3BoxHull gb=b3MakeBoxHull(60,1,20); b3CreateHullShape(g,&sd,&gb.base);
 bd=b3DefaultBodyDef(); bd.type=b3_dynamicBody; bd.position=(b3Pos){0,d/2+up,0}; bd.linearVelocity=(b3Vec3){dir*v,0,0};
 // quaternion of small turns, mirrored in x: x stays, y and z turn round
 float n=1/sqrtf(1+e.x*e.x+e.y*e.y+e.z*e.z); bd.rotation=(b3Quat){{e.x*n,dir*e.y*n,dir*e.z*n},n}; bd.enableSleep=false; A=b3CreateBody(W,&bd); sd.density=1; sd.baseMaterial.restitution=bounce;
 if(kind==0){b3BoxHull p=b3MakeBoxHull(d/2,d/2,d/2);b3CreateHullShape(A,&sd,&p.base);} else if(kind==1){b3Sphere c={{0,0,0},d/2};b3CreateSphereShape(A,&sd,&c);} else {b3Capsule c={{-d/4,0,0},{d/4,0,0},d/4};b3CreateCapsuleShape(A,&sd,&c);}
}
int main(int c,char**a){ float bs[]={0,0.3f,0.5f,0.9f},fs[]={0,0.6f,1}; const char*K[]={"box","ball","capsule"}; int only=c>1?atoi(a[1]):-1;
 if(only==9){ for(kind=0;kind<3;kind+=2)for(int e10=3;e10<=10;e10+=e10==9?1:3){bounce=e10/10.f;fric=0.5;printf("%s bounce %.1f, first bounce / fall and energy kept, by lean:",K[kind],bounce);for(int l=0;l<7;l++){double hs=0,es=0;int n=20;for(int k=0;k<n;k++){float d=0.4f+k*0.03f,h=1.2f+0.07f*k;mk(1,d,0,h,(b3Vec3){l*0.008f,0,l*0.015f});double m=b3Body_GetMass(A),top=-9,E1=0,E0=m*20*h;b3Matrix3 I=b3Body_GetLocalRotationalInertia(A);int hit=0;for(int t=0;t<120;t++){b3World_Step(W,1/60.f,4);b3Vec3 v=b3Body_GetLinearVelocity(A),om=b3Body_GetAngularVelocity(A);double y=b3Body_GetPosition(A).y;if(!hit&&v.y>0){hit=1;E1=m*20*(y-d/2)+m*(v.x*v.x+v.y*v.y+v.z*v.z)/2+(I.cx.x*om.x*om.x+I.cy.y*om.y*om.y+I.cz.z*om.z*om.z)/2;}if(hit){if(v.y<0)break;if(y>top)top=y;}}hs+=(top-d/2)/h;es+=E1/E0;b3DestroyWorld(W);}printf(" %.3f/%.3f",hs/n,es/n);}printf("\n");}return 0;}
 for(kind=0;kind<3;kind++)for(int ib=0;ib<4;ib++)for(int iff=1;iff<2;iff++)if(only<0||only==kind*2+ib/2)for(int tilt=0;tilt<2;tilt++){bounce=bs[ib];fric=fs[iff];s0=5;double R=0,L=0,D=0,D2=0,Z=0;int same=0,n=200;static float x[1440],y[1440];
  for(int k=0;k<n;k++){float d=0.4+0.5*r(),v=1+4*r(),up=0.5+2*r();b3Vec3 e={0,0,0};if(tilt)e=(b3Vec3){(r()-0.5)*0.7,(r()-0.5)*0.7,(r()-0.5)*0.7};for(int s=0;s<2;s++){float*q=s?y:x;mk(s?-1:1,d,v,up,e);for(int t=0;t<480;t++){b3World_Step(W,1/60.f,4);b3Pos p=b3Body_GetPosition(A);q[3*t]=(s?-1:1)*p.x;q[3*t+1]=p.y;q[3*t+2]=p.z;}b3DestroyWorld(W);}
   int eq=1;for(int t=0;t<1440;t++)if(x[t]!=y[t]){eq=0;break;}same+=eq;double p=x[1437],q=y[1437];Z+=x[1439];R+=p;L+=q;D+=p-q;D2+=(p-q)*(p-q);}
  double m=D/n,se=sqrt((D2/n-m*m)/n); printf("%s bounce %.1f friction %.1f %s: right %.2f left %.2f  diff %.2f +- %.2f  z %.2f  bit mirror %d/%d\n",K[kind],bounce,fric,tilt?"tilted":"flat",R/n,L/n,m,se,Z/n,same,n);}
}
