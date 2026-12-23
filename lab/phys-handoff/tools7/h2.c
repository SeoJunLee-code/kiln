// how high the first bounce goes, of the fall, flat and by lean; and the energy after it
#include "box2d/box2d.h"
#include <stdio.h>
#include <math.h>
int main(){for(int e10=3;e10<=10;e10+=e10==9?1:3)for(int kind=0;kind<2;kind++){float e=e10/10.f;printf("%s bounce %.1f:",kind?"capsule":"box",e);
 for(int l=0;l<7;l++){double sum=0,up=0;int n=20;for(int k=0;k<n;k++){float d=0.4f+k*0.03f,h=1.2f+0.07f*k;b2WorldDef wd=b2DefaultWorldDef();wd.gravity=(b2Vec2){0,-20};b2WorldId w=b2CreateWorld(&wd);b2BodyDef bd=b2DefaultBodyDef();b2BodyId g=b2CreateBody(w,&bd);b2ShapeDef sd=b2DefaultShapeDef();b2Polygon gb=b2MakeOffsetBox(60,1,(b2Vec2){0,-1},b2Rot_identity);b2CreatePolygonShape(g,&sd,&gb);
 float an=l*0.03f;bd.type=b2_dynamicBody;bd.position=(b2Vec2){0,h+d/2};bd.rotation=b2MakeRot(an);b2BodyId a=b2CreateBody(w,&bd);sd.material.restitution=e;if(kind){b2Capsule c={{-d/4,0},{d/4,0},d/4};b2CreateCapsuleShape(a,&sd,&c);}else{b2Polygon p=b2MakeBox(d/2,d/2);b2CreatePolygonShape(a,&sd,&p);}
 double m=b2Body_GetMass(a),I=b2Body_GetRotationalInertia(a),top=-1e9,E0=m*20*h,E1=0;int hit=0;for(int t=0;t<120;t++){b2World_Step(w,1/60.f,4);b2Vec2 v=b2Body_GetLinearVelocity(a),q=b2Body_GetPosition(a);float om=b2Body_GetAngularVelocity(a);if(!hit&&v.y>0){hit=1;E1=m*20*(q.y-d/2)+m*(v.x*v.x+v.y*v.y)/2+I*om*om/2;}if(hit){if(v.y<0)break;if(q.y>top)top=q.y;}}
 sum+=(top-d/2)/h;up+=E1/E0;b2DestroyWorld(w);}printf(" %.3f/%.3f",sum/n,up/n);}printf("\n");}}
