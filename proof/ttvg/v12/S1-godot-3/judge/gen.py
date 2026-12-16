import json, sys
# usage: gen.py out.json end shots_csv segments
# segments: list of [t0, t1, hold, release] => repeated press pattern; or [t0,t1,"H"] hold continuously
def build(end, shots, segs, extra=()):
    ev = [{"t": 1000, "press": "Enter", "ms": 100}]
    for s in segs:
        t0, t1 = s[0], s[1]
        if s[2] == "H":
            ev.append({"t": t0, "down": "Space"}); ev.append({"t": t1, "up": "Space"})
        else:
            h, r = s[2], s[3]
            t = t0
            while t + h <= t1:
                ev.append({"t": t, "down": "Space"}); ev.append({"t": t + h, "up": "Space"})
                t += h + r
    ev += list(extra)
    ev.sort(key=lambda e: e["t"])
    return {"end": end, "shots": shots, "events": ev}
if __name__ == "__main__":
    cfg = json.load(open(sys.argv[1]))
    json.dump(build(cfg["end"], cfg["shots"], cfg["segs"], cfg.get("extra", [])), open(sys.argv[2], "w"))
