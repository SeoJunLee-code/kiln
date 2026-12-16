import json
def cx(c): return round(24+16.56*c)
def cy(r): return round(29+16.56*r)
B={'Play':(757,51),'Step':(873,51),'Clear':(757,87),'Random':(873,87),'Slower':(757,123),'Faster':(873,123),'Undo':(757,160),'Glider':(757,206),'Blinker':(873,206),'Block':(757,242)}
ev=[];sh=[]
ev+= [{"t":300,"move":[cx(0),cy(0)]},{"t":700,"move":[cx(39),cy(29)]},{"t":1100,"move":list(B['Play'])}]
sh+=[500,900,1300]
ev+=[{"t":1500,"click":[cx(5),cy(5)]},{"t":1900,"click":[cx(5),cy(5)]}];sh+=[1700,2100]
t=2300; ev.append({"t":t,"mousedown":[cx(2),cy(8)]})
for c in range(2,12): t+=40; ev.append({"t":t,"move":[cx(c),cy(8)]})
t+=40; ev.append({"t":t,"mouseup":[cx(11),cy(8)]}); sh.append(t+200)
t=3300; ev.append({"t":t,"mousedown":[cx(11),cy(8)]})
for c in range(11,1,-1): t+=40; ev.append({"t":t,"move":[cx(c),cy(8)]})
t+=40; ev.append({"t":t,"mouseup":[cx(2),cy(8)]}); sh.append(t+200)
ev+=[{"t":4200,"click":list(B['Blinker'])},{"t":4300,"move":[cx(30),cy(25)]}];sh.append(4400)
ev+=[{"t":4600,"click":[cx(10),cy(15)]}];sh.append(4800)
ev+=[{"t":5000,"click":[cx(20),cy(20)]}];sh.append(5200)
ev+=[{"t":5400,"click":list(B['Step'])}];sh.append(5600)
ev+=[{"t":5800,"click":list(B['Step'])}];sh.append(6000)
ev+=[{"t":6200,"click":list(B['Glider'])}];sh.append(6300)
ev+=[{"t":6400,"press":"Escape","ms":80}];sh.append(6500)
ev+=[{"t":6600,"click":[cx(30),cy(5)]}];sh.append(6800)
print(json.dumps({"end":7000,"shots":sh,"events":ev}))
