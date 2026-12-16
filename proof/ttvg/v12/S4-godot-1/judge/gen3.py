import json
ev=[];sh=[]
ev.append({"t":500,"mousedown":[130,130]})
t=500
for x in range(150,311,20): t+=50; ev.append({"t":t,"move":[x,130]})
ev.append({"t":1000,"mouseup":[310,130]}); sh.append(1200)
ev.append({"t":1400,"mousedown":[310,130]}); t=1400
for x in range(290,129,-20): t+=50; ev.append({"t":t,"move":[x,130]})
ev.append({"t":1900,"mouseup":[130,130]}); sh.append(2100)
ev.append({"t":2300,"press":"C","ms":80})
for i,x in enumerate([430,450,470]): ev.append({"t":2500+150*i,"click":[x,230]})
sh+= [3000,3400,3800]
ev+= [{"t":3200,"press":"N","ms":80},{"t":3600,"press":"N","ms":80},{"t":4000,"press":"C","ms":80}]
for i,p in enumerate([[130,430],[150,430],[130,450],[150,450]]): ev.append({"t":4200+150*i,"click":p})
sh+=[4800,5200,5600,6200]
ev.append({"t":5000,"press":"Space","ms":80})
for t in [6500,6700,6900,7100]: ev.append({"t":t,"press":"Minus","ms":60}); sh.append(t+100)
for t in [7400,7600,7800,8000,8200]: ev.append({"t":t,"press":"Plus","ms":60}); sh.append(t+100)
ev.append({"t":8600,"press":"R","ms":80}); sh.append(8800)
ev.append({"t":9000,"press":"Z","ms":80}); sh.append(9200)
json.dump({"end":9500,"shots":sh,"events":ev},open("p3.json","w"))
