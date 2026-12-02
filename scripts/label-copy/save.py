"""Usage: python3 save.py < records.json
A JSON list of {"id": ..., "base": ["ceia", ...]?, ...fields}. "base" names entries in
templates.json whose fields are copied in first (the record's own fields win)."""
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
templates = json.load(open(os.path.join(here, "templates.json")))
for r in json.load(sys.stdin):
    rid = r.pop("id")
    out = {}
    for b in r.pop("base", []):
        out.update(templates[b])
    out.update(r)
    with open(os.path.join(here, "raw", rid + ".json"), "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("saved", rid, sorted(out))
