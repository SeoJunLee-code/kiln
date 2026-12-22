import json,re
from collections import Counter
S='/tmp/claude-0/s/753827494183/scratchpad/'
r=[json.loads(l) for l in open(S+'reach.log')]
told={}
skip=lambda s: re.search(r'such lines and conditions|found no time|^seen, not judged|^ *$',s)
rule=re.compile(r'played on, it stops|does nothing|nothing moves|goes otherwise|paused with|more than there are')
for k in 'AB':
    for x in re.split(r'\n(?=#)','\n'+open(S+f'd5{k}.log').read()):
        x=x.strip()
        if not x.startswith('#'): continue
        i=x[1:].split()[0]; m=re.search(r'after \d+:(.*)',x)
        told[i]=([s.strip() for s in m[1].split(' ;; ') if not skip(s.strip())],x.split('\n')[0])
print(len(r),len(told))
for k in 'AB':
    q=[x for x in r if x['id'][0]==k]; n=len(q); first=Counter()
    for x in q:
        x['first']=next((f for f in('own','longer','on','random6','random12') if x[f]),'never'); first[x['first']]+=1
    print(k,n,dict(first))
    for f in ('own','longer','on','random6','random12','never'):
        y=[x for x in q if x['first']==f]
        if y: print('  ',f,len(y),'told',sum(bool(told[x['id']][0]) for x in y),'rule',sum(any(rule.search(s) for s in told[x['id']][0]) for x in y),'rule with 10x',sum(bool(x['rings']) for x in y))
    print('  shows:',Counter('+'.join(sorted(x['seen'])) for x in q).most_common())
    for x in q:
        if x['rings'] or any(rule.search(s) for s in told[x['id']][0]): print('   ring',x['id'],x['first'],x['rings'],told[x['id']][1][:160])
        if x['first']=='never': print('   never',x['id'],told[x['id']][1][:170])
print('--- reached, untold')
for x in r:
    if x['id'][0]=='A' and not told[x['id']][0] and x['first'] not in('never','random12'): print(x['id'],x['first'],'+'.join(sorted(x['seen'])),told[x['id']][1].split('/')[-1][:0]+re.sub(r'^#\w+ \S*?([^/]*/[^/]*/game|practice\S*/[^/ ]*) ',r'\1 ',told[x['id']][1])[:230])
