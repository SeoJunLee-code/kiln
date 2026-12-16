import json
ev=[{"t":1000,"press":"Enter","ms":100},{"t":23000,"press":"Enter","ms":100},{"t":46000,"press":"Enter","ms":100}]
shots=[21500,44000,45500]
t=46300
while t<66000:
    ev.append({"t":t,"down":"Space"}); ev.append({"t":t+150,"up":"Space"}); t+=400
shots+=list(range(47000,66000,1000))
ev.append({"t":67000,"press":"Enter","ms":100})
t=67300
while t<85000:
    ev.append({"t":t,"down":"Space"}); ev.append({"t":t+200,"up":"Space"}); t+=400
shots+=list(range(68000,86000,1500))
json.dump({"end":86000,"shots":shots[:40],"events":ev},open("p3.json","w"))
print(len(shots))
