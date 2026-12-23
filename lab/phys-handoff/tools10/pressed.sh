. /tmp/claude-0/s/030897038898/scratchpad/env.sh; R=$W/rev/lab/review-losses
for s in 1 2 3 4; do node $R/pressed.ts --roots $W/$1 --n 50 --seed $s --dump > /dev/shm/p$s.txt 2>&1 & done; wait; python3 -I - <<'P'
import re
T={}
for s in range(1,5):
    for l in open(f'/dev/shm/p{s}.txt'):
        m=re.match(r'tiles (\w+)\s+(\S+) (\w+)\s*: \w+ left over 0.03 in (\d+) most ([\d.]+) thru (\d+)',l)
        if m: k=m[1]+' '+m[2]; a=T.setdefault(k,[0,0,0]); a[0]+=int(m[4]); a[1]=max(a[1],float(m[5])); a[2]+=int(m[6])
        elif l.startswith('   ') and ' in' in l and len(T)<99: T.setdefault('ex',[]).append(l.strip()) if len(T.get('ex',[]))<8 else 0
print(T, 'sum', sum(v[0] for k,v in T.items() if k!='ex'))
P
