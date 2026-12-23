import re,sys
f=sys.argv[1]+'/src/contact_solver_wide.inl'; s=open(f).read()
def one(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a); s=s.replace(a,b)
one("""	b2Vec2W anchorA1, anchorB1;
	b2Vec2W anchorA2, anchorB2;
""","""	// Kiln (kb/box2d.patch): the anchors, along the normal and the tangent: their crosses with the two, which every impulse and speed goes by.
	// An anchor's dot with the normal is minus its cross with the tangent, so how far apart the points are now needs no more than these.
	b2FloatW rnA1, rnB1, rtA1, rtB1;
	b2FloatW rnA2, rnB2, rtA2, rtB2;
""")
one("the tangent (k31 and k32 at the first point, k41 and k42 at the second). The anchors stay, so they do through a step.","the tangent (k31 and k32 at the first point, k41 and k42 at the second). The anchors stay, so they do through a step.") if 0 else None
i=s.index("( b2PrepareContacts_Wide )("); j=s.index("( b2WarmStartContacts_Wide )(")
p=s[i:j]; s0=s[:i]; s1=s[j:]
p=re.sub(r"cw->anchor([AB][12])",r"anchor\1",p)
a="			b2ContactSim* contactLanes[B2_SIMD_WIDTH];\n"; assert p.count(a)==1
p=p.replace(a,a+"			b2Vec2W anchorA1, anchorB1, anchorA2, anchorB2;\n")
for k in '12':
    a="				b2FloatW offset = b2DotW( b2SubVW( anchorB%s, anchorA%s ), cw->normal );\n"%(k,k); assert p.count(a)==1
    p=p.replace(a,"""				cw->rnA%s = b2CrossW( anchorA%s, cw->normal );
				cw->rnB%s = b2CrossW( anchorB%s, cw->normal );
				cw->rtA%s = b2CrossW( anchorA%s, tangent );
				cw->rtB%s = b2CrossW( anchorB%s, tangent );

				b2FloatW offset = b2SubW( cw->rtA%s, cw->rtB%s );
"""%((k,)*10))
    for t,n in (('n','cw->normal'),('t','tangent')):
        for b in 'AB':
            a="					b2FloatW r%s%s = b2CrossW( anchor%s%s, %s );\n"%(t,b,b,k,n); assert p.count(a)==1,a
            p=p.replace(a,"					b2FloatW r%s%s = cw->r%s%s%s;\n"%(t,b,t,b,k))
a=re.search(r"				b2FloatW rnA1 = b2CrossW\( anchorA1.*?\n				b2FloatW wnA1",p,re.S); 
p=p[:a.start()]+"""				b2FloatW rnA1 = cw->rnA1, rnB1 = cw->rnB1, rnA2 = cw->rnA2, rnB2 = cw->rnB2;
				b2FloatW rtA1 = cw->rtA1, rtB1 = cw->rtB1, rtA2 = cw->rtA2, rtB2 = cw->rtB2;
				b2FloatW wnA1"""+p[a.end():]
s=s0+p+s1
# warm start
a=s.index("		b2FloatW tangentX = c->normal.Y;\n"); b=s.index("		c->totalNormalImpulse1 = b2AddW( c->totalNormalImpulse1, c->normalImpulse1 );\n",a)
s=s[:a]+"""		b2FloatW n1 = c->normalImpulse1, n2 = c->normalImpulse2, t1 = c->tangentImpulse1, t2 = c->tangentImpulse2;
		b2FloatW n = b2AddW( n1, n2 ), t = b2AddW( t1, t2 );
		b2FloatW Px = b2AddW( b2MulW( n, c->normal.X ), b2MulW( t, c->normal.Y ) );
		b2FloatW Py = b2SubW( b2MulW( n, c->normal.Y ), b2MulW( t, c->normal.X ) );
		b2FloatW angularA = b2AddW( b2AddW( b2MulW( n1, c->rnA1 ), b2MulW( n2, c->rnA2 ) ), b2AddW( b2MulW( t1, c->rtA1 ), b2MulW( t2, c->rtA2 ) ) );
		b2FloatW angularB = b2AddW( b2AddW( b2MulW( n1, c->rnB1 ), b2MulW( n2, c->rnB2 ) ), b2AddW( b2MulW( t1, c->rtB1 ), b2MulW( t2, c->rtB2 ) ) );

		bA.w = b2MulSubW( bA.w, c->invIA, angularA );
		bA.v.X = b2MulSubW( bA.v.X, c->invMassA, Px );
		bA.v.Y = b2MulSubW( bA.v.Y, c->invMassA, Py );
		bB.w = b2MulAddW( bB.w, c->invIB, angularB );
		bB.v.X = b2MulAddW( bB.v.X, c->invMassB, Px );
		bB.v.Y = b2MulAddW( bB.v.Y, c->invMassB, Py );

"""+s[b:]
one("""// The impulse that brings `vn` to minus""","""// How far apart the two points of a contact are now, along the normal as it was: `moved` is what the centers did, and the anchors (their
// crosses with the normal and the tangent, see b2ContactConstraintWide) turned with their bodies.
static inline __attribute__( ( always_inline ) ) b2FloatW b2ApartW( b2FloatW base, b2FloatW moved, b2RotW qA, b2FloatW rnA, b2FloatW rtA,
																   b2RotW qB, b2FloatW rnB, b2FloatW rtB )
{
	b2FloatW a = b2SubW( b2MulW( qA.C, rtA ), b2MulW( qA.S, rnA ) );
	b2FloatW b = b2SubW( b2MulW( qB.C, rtB ), b2MulW( qB.S, rnB ) );
	return b2AddW( b2AddW( moved, b2SubW( a, b ) ), base );
}

// The impulse that brings `vn` to minus""")
# separations
n=0
for k in '12':
    pat=re.compile(r"(?:			// Moving anchors for current separation\n)?			b2Vec2W rsA = b2RotateVectorW\( bA\.dq, c->anchorA%s \);\n			b2Vec2W rsB = b2RotateVectorW\( bB\.dq, c->anchorB%s \);\n\n?(?:			// compute current.*?\n			// this is subject.*?\n)?			b2Vec2W ds = .*?\n			b2FloatW s = .*?\n"%(k,k))
    s,m=pat.subn("			b2FloatW s = b2ApartW( c->baseSeparation%s, moved, bA.dq, c->rnA%s, c->rtA%s, bB.dq, c->rnB%s, c->rtB%s );\n"%((k,)*5),s); assert m==3,m
s,m=re.subn(r"(		b2Vec2W dp = \{ b2SubW\( bB\.dp\.X, bA\.dp\.X \), b2SubW\( bB\.dp\.Y, bA\.dp\.Y \) \};\n)",r"		b2FloatW moved = b2DotW( b2SubVW( bB.dp, bA.dp ), c->normal );\n",s); assert m==3,m
for t in 'nt':
    s=re.sub(r"= b2CrossW\( c->anchor([AB][12]), %s \);"%('normal' if t=='n' else 'tangent'),r"= c->r%s\1;"%t,s)
print(s.count('c->anchor'), s.count('b2RotateVectorW'))
open(f,'w').write(s)
