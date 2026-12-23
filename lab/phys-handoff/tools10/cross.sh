. /tmp/claude-0/s/030897038898/scratchpad/env.sh; for s in 1 2 3; do node $W/rev/lab/review-losses/cross.ts --roots $1 --only "${2:-mesh>tiles,solid>tiles,tiles>tiles}" --seed $s > /dev/shm/x$s 2>&1 & done; wait; cat /dev/shm/x[123] | python3 -I -c "
import sys,re
T={}
for l in sys.stdin:
    m=re.match(r'box3d (\S+)\s+(\w+)',l)
    if m: 
        a=T.setdefault((m[1],m[2]),{})
        for d,x,h in re.findall(r'(\w+) late (\d+) hop (\d+)',l): b=a.setdefault(d,[0,0]); b[0]+=int(x); b[1]+=int(h)
for k,v in T.items(): print(k,v)"
