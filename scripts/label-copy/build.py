"""Compile raw/<id>.json into src/lib/label-studio/label-copy.json (one object keyed by product id).
Run after editing any raw file:  python3 scripts/label-copy/build.py"""
import json, os
here = os.path.dirname(os.path.abspath(__file__))
out = {}
for f in sorted(os.listdir(os.path.join(here, "raw"))):
    r = json.load(open(os.path.join(here, "raw", f)))
    # drop empty values so the builder can tell "not printed" from "printed blank"
    out[f[:-5]] = {k: v for k, v in r.items() if v not in ("", [], None)}
dest = os.path.join(here, "..", "..", "src", "lib", "label-studio", "label-copy.json")
with open(dest, "w") as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
print(len(out), "products ->", os.path.relpath(dest), os.path.getsize(dest) // 1024, "KB")
