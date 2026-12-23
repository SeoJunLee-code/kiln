#define _GNU_SOURCE
// quality and time of piles: q3 SCENE SEED
#include "box3d/box3d.h"
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <stdint.h>
#include <time.h>
static uint32_t s0; static double r(void){s0+=0x6d2b79f5u;uint32_t t=s0;t=(t^(t>>15))*(t|1);t^=t+(t^(t>>7))*(t|61);return ((t^(t>>14)))/4294967296.0;}
static double now(void){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec*1e3+t.tv_nsec/1e6;}
static b3WorldId W; static b3BodyId B[4000]; static int n;
static void wall(float x,float y,float z,float hx,float hy,float hz){b3BodyDef bd=b3DefaultBodyDef();bd.position=(b3Pos){x,y,z};b3BodyId g=b3CreateBody(W,&bd);b3ShapeDef sd=b3DefaultShapeDef();sd.baseMaterial.friction=0.5f;b3BoxHull h=b3MakeBoxHull(hx,hy,hz);b3CreateHullShape(g,&sd,&h.base);}
static void put(int kind,float x,float y,float z,float w,float h,float d,float turn,float bounce,float fric){b3BodyDef bd=b3DefaultBodyDef();bd.type=b3_dynamicBody;bd.position=(b3Pos){x,y,z};float a=turn*(r()-0.5),b=turn*(r()-0.5),c=turn*(r()-0.5),q=1/sqrtf(1+a*a+b*b+c*c);bd.rotation=(b3Quat){{a*q,b*q,c*q},q};bd.enableSleep=false;B[n]=b3CreateBody(W,&bd);b3ShapeDef sd=b3DefaultShapeDef();sd.density=1;sd.baseMaterial.friction=fric;sd.baseMaterial.restitution=bounce;if(kind==0){b3BoxHull p=b3MakeBoxHull(w/2,h/2,d/2);b3CreateHullShape(B[n],&sd,&p.base);}else if(kind==1){b3Sphere s={{0,0,0},w/2};b3CreateSphereShape(B[n],&sd,&s);}else{b3Capsule s={{0,-h/4,0},{0,h/4,0},h/4};b3CreateCapsuleShape(B[n],&sd,&s);}n++;}
#include <signal.h>
#include <ucontext.h>
#include <string.h>
static long hits[64];static int nh;static int cnt[64];static void H(int g,siginfo_t*i,void*u){ucontext_t*c=u;long ip=c->uc_mcontext.gregs[REG_RIP];int k;for(k=0;k<nh;k++)if(hits[k]==ip)break;if(k==nh&&nh<64)hits[nh++]=ip;if(k<64)cnt[k]++;c->uc_mcontext.fpregs->mxcsr|=0x100;c->uc_mcontext.gregs[REG_EFL]|=0x100;}
static void T2(int g,siginfo_t*i,void*u){ucontext_t*c=u;c->uc_mcontext.fpregs->mxcsr&=~0x13f;c->uc_mcontext.gregs[REG_EFL]&=~0x100;}
int main(int c,char**a){int scene=atoi(a[1]);s0=atoi(a[2]);b3WorldDef wd=b3DefaultWorldDef();wd.gravity=(b3Vec3){0,-20,0};W=b3CreateWorld(&wd);n=0;wall(0,-1,0,40,1,40);int T=300;float top0=0;
 if(scene==0){/*heap*/for(int s=-1;s<2;s+=2){wall(s*6,10,0,1,20,8);wall(0,10,s*6,8,20,1);}for(int i=0;i<1500;i++)put(i%4==3?2:i%4==2?1:0,(r()-0.5)*8,1+i*0.02,(r()-0.5)*8,0.4+0.5*r(),0.4+0.5*r(),0.4+0.5*r(),1.5,0,0.5);T=480;}
 if(scene==1){/*columns*/for(int k=0;k<40;k++)for(int i=0;i<12;i++)put(0,(k%8)*3-12,0.5+i*1.0,(k/8)*3-6,1+0.0*r(),1,1,0,0,0.5);T=900;}
 if(scene==2){/*crooked columns*/for(int k=0;k<40;k++)for(int i=0;i<10;i++)put(0,(k%8)*3-12+(r()-0.5)*0.12,0.52+i*1.02,(k/8)*3-6+(r()-0.5)*0.12,1,1,1,0.02,0,0.5);T=900;}
 if(scene==3){/*pyramids*/for(int k=0;k<4;k++)for(int row=0;row<14;row++)for(int i=0;i<14-row;i++)put(0,(i-(14-row)/2.f+0.5)*1.05,0.5+row,k*4-6,1,1,1,0,0,0.5);T=900;}
 if(scene==4){/*heavy on light*/for(int k=0;k<40;k++){for(int i=0;i<4;i++)put(0,(k%8)*4-14,0.25+i*0.5,(k/8)*4-8,0.5,0.5,0.5,0,0,0.5);put(0,(k%8)*4-14,3,(k/8)*4-8,2,2,2,0,0,0.5);}T=900;}
 if(scene==5){/*planks*/for(int k=0;k<40;k++)for(int i=0;i<12;i++)put(0,(k%8)*4-14,0.1+i*0.2,(k/8)*4-8,i%2?0.3:2,0.2,i%2?2:0.3,0,0,0.5);T=900;}
 b3Pos p0[4000];for(int i=0;i<n;i++)p0[i]=b3Body_GetPosition(B[i]);static double ms[2000];double all=0;for(int t=0;t<T;t++){if(t==600){struct sigaction sa={0};sa.sa_sigaction=H;sa.sa_flags=SA_SIGINFO;sigaction(SIGFPE,&sa,0);sa.sa_sigaction=T2;sigaction(SIGTRAP,&sa,0);__builtin_ia32_ldmxcsr(0x1f80&~0x100);}if(t==601){__builtin_ia32_ldmxcsr(0x1f80);for(int k=0;k<nh;k++)fprintf(stderr,"%d %lx\n",cnt[k],hits[k]);}double q=now();b3World_Step(W,1/60.f,4);ms[t]=now()-q;all+=ms[t];}
 double low=0,move=0,mv=0,ke=0,deep=0,dmax=0;int nd=0,fell=0;for(int i=0;i<n;i++){b3Pos p=b3Body_GetPosition(B[i]);double dx=p.x-p0[i].x,dy=p.y-p0[i].y,dz=p.z-p0[i].z,d=sqrt(dx*dx+dz*dz);move+=d;if(d>mv)mv=d;if(dy<-0.5||d>0.5)fell++;low+=p.y;b3Vec3 v=b3Body_GetLinearVelocity(B[i]);ke+=sqrt(v.x*v.x+v.y*v.y+v.z*v.z);static b3ContactData cd[64];int m=b3Body_GetContactData(B[i],cd,64);for(int k=0;k<m;k++)for(int j=0;j<cd[k].manifoldCount;j++)for(int q=0;q<cd[k].manifolds[j].pointCount;q++){double s=-cd[k].manifolds[j].points[q].separation;if(s>0){deep+=s;nd++;if(s>dmax)dmax=s;}}}
 for(int i=1;i<T;i++)for(int j=i;j&&ms[j]<ms[j-1];j--){double x=ms[j];ms[j]=ms[j-1];ms[j-1]=x;}
 printf("scene %d: deep mean %.5f max %.4f, height %.4f, moved mean %.5f max %.4f, fallen %d/%d, speed %.6f | ms p50 %.3f p95 %.3f mean %.3f\n",scene,nd?deep/nd:0,dmax,low/n,move/n,mv,fell,n,ke/n,ms[T/2],ms[T*95/100],all/T);}
