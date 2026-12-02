import sys, json, glob, os
from svgelements import SVG, Shape, Path, Color, Matrix
src = sys.argv[1]
files = {
 "GHS01":"physical_hazards_pictograms/ghs01_explosive/GHS-pictogram-explos.svg",
 "GHS02":"physical_hazards_pictograms/ghs02_flammable/GHS-pictogram-flamme.svg",
 "GHS03":"physical_hazards_pictograms/ghs03_oxidizing/GHS-pictogram-rondflam.svg",
 "GHS04":"physical_hazards_pictograms/ghs04_compressedgas/GHS-pictogram-bottle.svg",
 "GHS05":"physical_hazards_pictograms/ghs05_corrosive/GHS-pictogram-acid.svg",
 "GHS06":"health_hazards_pictograms/ghs06_toxic/GHS-pictogram-skull.svg",
 "GHS07":"health_hazards_pictograms/ghs07_healthhazard_hazardoustoozonelayer/GHS-pictogram-exclam.svg",
 "GHS08":"health_hazards_pictograms/ghs08_serioushealthhazard/GHS-pictogram-silhouette.svg",
 "GHS09":"environmental_hazards_pictograms/ghs09_hazardoustotheenvironment/GHS-pictogram-pollu.svg",
}
out = {}
def hx(c):
    if c is None or c.value is None: return None
    if c.alpha == 0: return None
    return c.hexrgb.upper()
for code, rel in files.items():
    svg = SVG.parse(os.path.join(src, rel), reify=True)
    vb = svg.viewbox
    # map the viewBox to 0..100 (all are square)
    shapes=[]
    xs=[];ys=[]
    for e in svg.elements():
        if not isinstance(e, Shape): continue
        p = Path(e) * svg.viewbox_transform if False else Path(e)
        p.reify()
        bb = p.bbox()
        if bb: xs += [bb[0],bb[2]]; ys += [bb[1],bb[3]]
        shapes.append((p, hx(e.fill), hx(e.stroke), e.stroke_width if hx(e.stroke) else 0))
    # normalise on the overall bounds of the art (the diamond)
    x0,y0,x1,y1=min(xs),min(ys),max(xs),max(ys)
    side=max(x1-x0,y1-y0)
    k=100/side
    m=Matrix(f"translate({-x0},{-y0})")*Matrix(f"scale({k})")
    res=[]
    for p,f,s,sw in shapes:
        q=p*m; q.reify()
        from svgelements import Move, Line, CubicBezier, QuadraticBezier, Arc, Close
        f2=lambda v: ("%.2f"%v).rstrip("0").rstrip(".").replace("-0","0") if abs(v)<0.005 else ("%.2f"%v).rstrip("0").rstrip(".")
        pt=lambda P: f"{f2(P.x)} {f2(P.y)}"
        parts=[]
        for seg in q:
            if isinstance(seg, Move): parts.append("M"+pt(seg.end))
            elif isinstance(seg, Line): parts.append("L"+pt(seg.end))
            elif isinstance(seg, CubicBezier): parts.append("C"+pt(seg.control1)+" "+pt(seg.control2)+" "+pt(seg.end))
            elif isinstance(seg, QuadraticBezier): parts.append("Q"+pt(seg.control)+" "+pt(seg.end))
            elif isinstance(seg, Arc):
                for cb in seg.as_cubic_curves(): parts.append("C"+pt(cb.control1)+" "+pt(cb.control2)+" "+pt(cb.end))
            elif isinstance(seg, Close): parts.append("Z")
            else: raise Exception(type(seg))
        d=" ".join(parts)
        item={"d":d}
        if f: item["fill"]=f
        if s: item["stroke"]=s; item["sw"]=round(sw*k,2)
        if not f and not s: continue
        res.append(item)
    out[code]=res
    print(code, len(res), sum(len(r["d"]) for r in res), [ (r.get("fill"),r.get("stroke")) for r in res][:6], file=sys.stderr)
json.dump(out, open(sys.argv[2],"w"))
