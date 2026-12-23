import json,sys,glob,collections
for f in sys.argv[1:]:
    p=json.load(open(f)); N={n['id']:n for n in p['nodes']}; t=collections.Counter()
    for s,d in zip(p['samples'],p['timeDeltas']):
        c=N[s]['callFrame']; t[(c['functionName'] or '?')+' '+c['url'].split('/')[-1][:22]+':'+str(c['lineNumber'])]+=d
    print(f, ' | '.join(f'{k} {v/1000:.0f}' for k,v in t.most_common(26)))
