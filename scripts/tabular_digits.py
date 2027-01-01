"""Makes the ten digits equally wide by default: points each digit at the glyph its `tnum` feature gives. Usage: tab.py in out"""
import sys
from fontTools.ttLib import TTFont
src, out = sys.argv[1:3]
f = TTFont(src); g = f["GSUB"].table
look = {i for r in g.FeatureList.FeatureRecord if r.FeatureTag == "tnum" for i in r.Feature.LookupListIndex}
swap = {}
for i in look:
    for st in g.LookupList.Lookup[i].SubTable:
        st = getattr(st, "ExtSubTable", st); swap.update(getattr(st, "mapping", {}) or {})
for t in f["cmap"].tables:
    if t.isUnicode():
        for cp, name in list(t.cmap.items()):
            if name in swap: t.cmap[cp] = swap[name]
c = f.getBestCmap(); w = {f["hmtx"][c[ord(d)]][0] for d in "0123456789"}
print(out.split("/")[-1], "swapped", len(swap), "digit widths", w, "missing", [hex(ord(s)) for s in "\u20b9\u20ac\u00a3\u2212\u2013\u00b7\u25b2\u25bc\u2026\u2192\u00d7\u00b1\u2264" if ord(s) not in c], "axes", [a.axisTag for a in f["fvar"].axes])
f.flavor = "woff2"; f.save(out)
