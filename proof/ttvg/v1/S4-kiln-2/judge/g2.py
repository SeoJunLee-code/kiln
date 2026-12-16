import json
ev=[]
ev+= [{"t":500,"move":[16,21]},{"t":900,"move":[662,502]},{"t":1300,"move":[744,65]},
{"t":1700,"click":[99,104]},{"t":2200,"click":[99,104]}]
t=2600; ev.append({"t":t,"mousedown":[49,187]})
for i in range(1,11): ev.append({"t":t+40*i,"move":[49+15*i,187]})
ev.append({"t":t+480,"mouseup":[198,187]})
t=3400; ev.append({"t":t,"mousedown":[198,187]})
for i in range(1,11): ev.append({"t":t+40*i,"move":[198-15*i,187]})
ev.append({"t":t+480,"mouseup":[49,187]})
ev+=[{"t":4200,"click":[744,256]},{"t":4400,"move":[347,353]},{"t":4600,"click":[347,353]},{"t":5000,"click":[347,270]},
{"t":5400,"click":[744,65]},{"t":5800,"click":[744,65]},
{"t":6200,"click":[744,224]},{"t":6500,"press":"Escape","ms":80},{"t":6800,"click":[99,436]}]
json.dump({"end":7300,"shots":[800,1200,1600,2000,2400,3200,4000,4300,4800,5200,5600,6000,6400,7200],"events":ev},open("p2.json","w"))
