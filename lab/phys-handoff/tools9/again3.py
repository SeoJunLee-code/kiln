import re,sys
D=sys.argv[1]+'/src/'
def sub(f,pairs):
    s=open(D+f).read()
    for a,b,n in pairs:
        assert s.count(a)==n,(f,s.count(a),a); s=s.replace(a,b)
    open(D+f,'w').write(s)
h=open(D+'contact_solver.h').read(); h,n=re.subn(r"(void b3PushContacts_(?:Convex|MeshWide)(?:W4|W8)?\( b3SolverBlock block, b3StepContext\* context) \);",r"\1, bool again );",h); assert n==6; open(D+'contact_solver.h','w').write(h)
s=open(D+'contact_solver.c').read()
s,n=re.subn(r"(void b3PushContacts_(?:Convex|MeshWide)\( b3SolverBlock block, b3StepContext\* context) \)",r"\1, bool again )",s); assert n==2
s,n=re.subn(r"(b3PushContacts_(?:Convex|MeshWide)W[48]\( block, context) \);",r"\1, again );",s); assert n==4
open(D+'contact_solver.c','w').write(s)
s=open(D+'solver.c').read(); i=s.index('		case b3_stagePushAgain:')
s=s[:i].replace('b3PushContacts_Convex( block, context );','b3PushContacts_Convex( block, context, false );').replace('b3PushContacts_MeshWide( block, context );','b3PushContacts_MeshWide( block, context, false );')+s[i:].replace('b3PushContacts_Convex( block, context );','b3PushContacts_Convex( block, context, true );').replace('b3PushContacts_MeshWide( block, context );','b3PushContacts_MeshWide( block, context, true );')
open(D+'solver.c','w').write(s)
sub('contact_solver_wide.inl',[
("void B3_WIDE( b3PushContacts_Convex )( b3SolverBlock block, b3StepContext* context )","void B3_WIDE( b3PushContacts_Convex )( b3SolverBlock block, b3StepContext* context, bool again )",1),
("void B3_WIDE( b3PushContacts_MeshWide )( b3SolverBlock block, b3StepContext* context )","void B3_WIDE( b3PushContacts_MeshWide )( b3SolverBlock block, b3StepContext* context, bool again )",1),
("	b3PushContactsW( block, context, context->graph->colors[block.colorIndex].wideConstraints, NULL, 1 );","	b3PushContactsW( block, context, context->graph->colors[block.colorIndex].wideConstraints, NULL, 1, again );",1),
("	b3PushContactsW( block, context, color->wideMeshConstraints, color->wideMeshManifoldStarts, 0 );","	b3PushContactsW( block, context, color->wideMeshConstraints, color->wideMeshManifoldStarts, 0, again );",1),
("// Solve the non-penetration constraints with the soft bias. No friction and no restitution.\nB3_FORCE_INLINE void b3PushContactsW( b3SolverBlock block, b3StepContext* context, void* base, const int* manifoldStarts,\n									  int fixedManifoldCount )",
"""// Solve the non-penetration constraints with the soft bias. No friction and no restitution.
// Kiln (k3/box3d.patch): `again` is the second push in one sub-step. Bodies do not move between the two, so its bias is the first one's, kept
// in the restitution's impulses, which nothing uses until the restitution.
B3_FORCE_INLINE void b3PushContactsW( b3SolverBlock block, b3StepContext* context, void* base, const int* manifoldStarts,
									  int fixedManifoldCount, bool again )""",1),
])
s=open(D+'contact_solver_wide.inl').read()
i=s.index('B3_FORCE_INLINE void b3PushContactsW('); j=s.index('// Solve the normal constraint, friction, and rolling resistance.')
p=s[i:j]
a="""			// Convert to normals to local space to reduce transform math.
			// Read the normal rather than put on stack to avoid register spills.
			b3FloatW normalSeparation = b3DotW( cm->normal, dp );
			b3Vec3W normalA = b3InvRotateVectorW( bA.dq, cm->normal );
			b3Vec3W normalB = b3InvRotateVectorW( bB.dq, cm->normal );
"""; assert p.count(a)==1
b="""			if ( again == false )
			{
				// Convert to normals to local space to reduce transform math.
				// Read the normal rather than put on stack to avoid register spills.
				b3FloatW normalSeparation = b3DotW( cm->normal, dp );
				b3Vec3W normalA = b3InvRotateVectorW( bA.dq, cm->normal );
				b3Vec3W normalB = b3InvRotateVectorW( bB.dq, cm->normal );
				for ( int pointIndex = 0; pointIndex < cm->pointCount; ++pointIndex )
				{
					b3ContactConstraintPointWide* cp = cm->points + pointIndex;
					b3FloatW s = b3AddW( b3AddW( normalSeparation, b3SubW( b3DotW( normalB, cp->anchorBs ), b3DotW( normalA, cp->anchorAs ) ) ),
										 cp->baseSeparations );

					// Speculative bias (positive) if separation is greater than zero, otherwise soft constraint bias (negative)
					b3FloatW specBias = b3MulW( s, inv_h );
					b3FloatW overlapBias = b3MaxW( b3MulW( biasRate, s ), b3MaxW( fastest, b3MinW( shallow, b3MulW( contactSpeed, s ) ) ) );
					cp->restitutionImpulses = b3BlendW( overlapBias, specBias, b3GreaterThanW( s, zeroW ) );
				}
			}
"""
p=p.replace(a,b)
i1=p.index("					b3FloatW s = b3AddW( b3AddW( normalSeparation, b3SubW( b3DotW( normalB, rB )"); j1=p.index("					b3FloatW pointMassScale")
p=p[:i1]+"""					// The bias is positive just where the points are apart.
					b3FloatW velocityBias = cp->restitutionImpulses;
					b3FloatW separated = b3GreaterThanW( velocityBias, zeroW );

"""+p[j1:]
q=s[j:]; k=q.index('B3_FORCE_INLINE void b3ApplyRestitutionW('); r=q[:k]
a="				cp->totalNormalImpulses = b3AddW( cp->totalNormalImpulses, cp->normalImpulses );\n"; assert r.count(a)==1
r=r.replace(a,a+"				cp->restitutionImpulses = zeroW;\n")
open(D+'contact_solver_wide.inl','w').write(s[:i]+p+r+q[k:])
