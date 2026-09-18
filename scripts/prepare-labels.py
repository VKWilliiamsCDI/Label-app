#!/usr/bin/env python3
"""
Prepare label files for `bun run import:labels` without needing an AI key.

    python3 scripts/prepare-labels.py            # every new file in labels-inbox/
    python3 scripts/prepare-labels.py --force    # redo everything

For each PDF / Word / Excel / PowerPoint file in labels-inbox/ this script:
  1. converts Office files to PDF with LibreOffice (labels-inbox/.converted/),
  2. renders page 1 to a JPG for the app (labels-inbox/.renders/<sha>.jpg),
  3. reads the text and parses the guaranteed analysis, weight per gallon,
     derived-from statement and slow-release units deterministically,
  4. works out the product name / brand / grade from the file name and text,
     and whether the file is a finished label, a plain tag, or a printer's proof,
  5. writes labels-inbox/.extracted/<sha>.json in the same shape the TS
     importer caches, so `bun run import:labels` picks it up with no API call.

Requires: pymupdf, python-docx (pip install pymupdf python-docx) and LibreOffice (soffice).
"""
import hashlib, json, os, re, subprocess, sys
from pathlib import Path

import pymupdf  # PyMuPDF

ROOT = Path(__file__).resolve().parent.parent
INBOX = ROOT / "labels-inbox"
CACHE = INBOX / ".extracted"
CONVERTED = INBOX / ".converted"
RENDERS = INBOX / ".renders"
FORCE = "--force" in sys.argv
RENDER_WIDTH = 1600

OFFICE = {".docx", ".doc", ".xls", ".xlsx", ".pptx", ".ppt"}
ACCEPT = OFFICE | {".pdf"}

TNO_BRANDS = ["CEIA", "Verdant", "Heron", "FLITE"]
BRAND_PATTERNS = [
    ("CEIA", r"^ceia\b"), ("Verdant", r"^verdant\b"), ("Heron", r"^heron\b"), ("FLITE", r"^flite\b"),
    ("Dyna-Flo", r"^dyna[\s_-]*flo(?=[\s_\-\d(]|$)"), ("DynaZone", r"^dyna[\s_-]*zone\b"), ("Dyna Gold", r"^dyna[\s_-]*gold\b"),
    ("Dyna-Gro", r"^dyna[\s_-]*gro\b"), ("Dyna Green", r"^dyna[\s_-]*green\b"), ("SOAR", r"^soar\b"),
]

# ---------------------------------------------------------------- filename → identity
NOISE = [
    r"\bspecimen\s*\d\b(?![-.\d])",                # "Specimen 2" (before the generic word list) — not "SPECIMEN 5-15-1"
    r"\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b",           # 10.10.25, 04.08.21, 6/14/2023 (before bare years)
    r"\b\d{1,2}-\d{1,2}-(?:19|20)\d{2}\b",           # 5-7-2021 — but never 0-0-15, which is a grade
    r"\(\s*(?:19|20)\d{2}\s*\)", r"\bwhite\s+b(?:a)?ckgr(?:ou)?nd\b",
    r"\b(0?[1-9]|1[0-2])[-/](19|20)\d{2}\b",       # 03-2021, 06-2023
    r"\b(0?[1-9]|1[0-2])\s+(19|20)\d{2}\b",        # 12 2020
    r"\b\d{2}\s\d{2}\s\d{2}\b",                     # 05 23 23
    r"\b(19|20)\d{2}[a-z]?\b",                     # years like 2015, 2023b
    r"\brev\s*[\d.]+\b", r"\(\d+\)", r"\bdc-\d+\b",
    r"\b(specimen|proof|preproof|print[- ]ready|for web|web|copy|shortcut|new label|label|labels|flat|generic|fat|case|jug|roll|tag|tags|final|version|lot\s*\S+)\b",
    r"\b\d{5,7}\b(?=\s*(\(|$|\s))",                 # 51526, 71125, 992025, 121625, 31726 (print dates)
    r"\bsds\b",
]
VERSION_LETTER = re.compile(r"\s[a-h]$|\s[a-h](?=\s*[(\-])", re.I)
KEEP_HASH_NUMBERS = re.compile(r"(nut(?:ritional)?|#)\s*#?\s*(\d{4,8})", re.I)

def clean_name(stem: str):
    s = re.sub(r"(?<=\d)_(?=\d)", "-", stem)        # 5_15_1 → 5-15-1 before underscores become spaces
    s = s.replace("_", " ")
    # glued-together tokens: "DynaFloIronPlusLabel2021", "SpecimenTag", "label2015", "51526-Specimen"
    s = " ".join(re.sub(r"(?<=[a-z%])(?=[A-Z])", " ", tok) if len(tok) >= 11 else tok for tok in s.split(" "))
    s = re.sub(r"(?<=[A-Za-z])(?=rev\d)", " ", s)
    s = re.sub(r"(?<=[a-z])(?=\d{4}\b)", " ", s)
    s = re.sub(r"(?<=\d)-(?=[A-Za-z]{3,})", " ", s)
    s = re.sub(r"(?<=[a-z])(?=[A-Z]{3,})", " ", s)   # "MixCASE" → "Mix CASE"
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"^\d{4,6}\s*-?\s*(?:dc-\d+\s*)?", "", s, flags=re.I)  # print-shop job numbers "36708 - DC-753 …"
    s = re.sub(r"^chem\s*dyn\s+", "", s, flags=re.I)
    is_proof = bool(re.search(r"proof", s, re.I))
    is_tag = bool(re.search(r"\btag\b", s, re.I))
    brand = "Miscellaneous"
    for b, pat in BRAND_PATTERNS:
        if re.search(pat, s, re.I):
            brand = b
            s = re.sub(pat, "", s, count=1, flags=re.I).strip(" -_")
            break
    # keep "Nutritional #1914202" style ids readable
    m = KEEP_HASH_NUMBERS.search(s)
    nut_id = m.group(2) if m else None
    for pat in NOISE:
        s = re.sub(pat, " ", s, flags=re.I)
        s = re.sub(r"\s+", " ", s).strip()
    for _ in range(2):  # trailing version letters: "Zinc B", "Copper A", "TF B"
        s = VERSION_LETTER.sub("", s).strip()
    s = re.sub(r"\s*[-–]\s*$", "", s)
    s = re.sub(r"\s+[-–]\s+", " ", s)          # " - " separators, but keep 0-9-18 / 0.2-1.6-5.5 grades
    s = re.sub(r",\s*\)", ")", s)
    s = re.sub(r"\(\s*\)", " ", s)
    s = re.sub(r"\s+", " ", s).strip(" -–.,")
    s = re.sub(r"\bnut(?:ritional)?\s*#?\s*(\d{4,8})\b", r"Nutritional #\1", s, flags=re.I)
    s = re.sub(r"\bnut\b", "Nutritional", s, flags=re.I)
    if nut_id and nut_id not in s:
        s = f"{s} #{nut_id}".strip()
    s = re.sub(r"#\s*#", "#", s)
    s = re.sub(r"#\s+(?=\d)", "#", s)
    return brand, s.strip(), is_proof, is_tag

# ---------------------------------------------------------------- text parsing
PCT = re.compile(r"(\d*\.?\d+)\s*%")  # also ".50%"
LEADING_PCT = re.compile(r"^(\d*\.?\d+)\s*%?\s+(.*)$")
def nut(name, sym):
    return rf"^(?:total\s+)?{name}(?:\s+as)?\s*\(?\s*{sym}\s*\)?(?:\s|\.|:|$)"

KEYS = [
    ("N", r"^total\s+nitrogen"), ("P", r"^(?:total\s+)?available\s+phosph|^phosphate\s*\(p2o5\)|^phosphorus"), ("K", r"^(?:total\s+)?soluble\s+potas(?:h|sium)|^potash\s*\(k2o\)"),
    ("Ca", nut("calcium", "ca")), ("Mg", nut("magnesium", "mg")), ("S", nut("sulfur", "s")),
    ("Fe", nut("iron", "fe")), ("Mn", nut("manganese", "mn")), ("Zn", nut("zinc", "zn")),
    ("Cu", nut("copper", "cu")), ("B", nut("boron", "b")), ("Mo", nut("molybdenum", "mo")),
    ("Si", r"^(?:total\s+)?silic(?:on|a)"), ("Ni", nut("nickel", "ni")), ("Cl", r"^chlorine"),
    ("n_nitrate", r"^nitrate\s+nitrogen"), ("n_amm", r"^ammoniacal\s+nitrogen"),
    ("n_urea", r"^urea\s+nitrogen"), ("n_other", r"^other\s*/?\s*water\s+soluble\s+nitrogen|^water\s+soluble\s+nitrogen"),
    ("n_wins", r"^water\s+insoluble\s+nitrogen"),
    ("humic", r"humic\s+acids?"), ("fulvic", r"fulvic\s+acids?"), ("molasses", r"molasses"),
    ("seaweed", r"seaweed|kelp|ascophyll"), ("amino", r"amino\s+acids?"),
]
QUALIFIER = re.compile(r"^(water\s+soluble|chelated|free\s+sulfur|combined\s+sulfur|elemental|slowly\s+available|available\s+(?!phosph))", re.I)
VALUE_LINE = re.compile(r"^(\d*\.?\d+)\s*%?\s*$")  # some tags print the value without a % sign, some as ".50%"

def parse_analysis(text: str):
    # "(P\n2O5)" / "(K\n2O)" are split across lines by the PDF text layer
    text = re.sub(r"\(\s*P\s*\n\s*2\s*O\s*5\s*\)", "(P2O5)", text, flags=re.I)
    text = re.sub(r"\(\s*K\s*\n\s*2\s*O\s*\)", "(K2O)", text, flags=re.I)
    # dot leaders are ". . . ." (dot + space) or "....."; a dot glued to a digit (".50%") is a decimal point and stays
    lines = [re.sub(r"(?:\.\s+){2,}|\.{3,}", " ", l).strip() for l in text.splitlines()]
    lines = [l for l in lines if l]
    vals: dict[str, float] = {}
    for i, line in enumerate(lines):
        low = line.lower()
        lead = LEADING_PCT.match(line)
        if lead:  # "12.00 % Urea Nitrogen" style breakdown lines
            rest = lead.group(2).lower()
            for key, pat in KEYS:
                if key.startswith("n_") and key not in vals and re.search(pat, rest):
                    vals[key] = float(lead.group(1))
            continue
        if QUALIFIER.match(low):
            continue
        for key, pat in KEYS:
            if key in vals or not re.search(pat, low):
                continue
            m = PCT.search(line)
            v = None
            if m and not re.search(r"\(\s*\d+(?:\.\d+)?\s*%\s*\)", line):  # ignore "(30%)" style parentheticals
                v = float(m.group(1))
            else:
                for j in range(i + 1, min(i + 3, len(lines))):
                    nxt = lines[j]
                    vm = VALUE_LINE.match(nxt)
                    if vm:
                        v = float(vm.group(1)); break
                    if any(re.search(p, nxt.lower()) for _, p in KEYS) or QUALIFIER.match(nxt.lower()):
                        break
            if v is not None:
                vals[key] = v
            break
    return vals

def parse_extras(text: str):
    t = text
    wt = None
    m = re.search(r"weight\s+per\s+gal(?:lon)?\s*:?\s*(\d+(?:\.\d+)?)", t, re.I) or \
        re.search(r"(?:lbs?|pounds?)\s*(?:/|per)\s*gal(?:lon)?\s*:?\s*\n?\s*(\d+(?:\.\d+)?)", t, re.I) or \
        re.search(r"(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\s*(?:/|per)\s*gal", t, re.I) or \
        re.search(r"weighs?\s+(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)", t, re.I)
    if m:
        try:
            wt = float(m.group(1))
            if not (6 <= wt <= 16): wt = None
        except ValueError:
            wt = None
    srn = 0.0
    m = re.search(r"contains?\s+(\d+(?:\.\d+)?)\s*units?\s*(?:\(\s*\d+(?:\.\d+)?\s*%\s*\))?\s*(?:of\s+)?slow[\s-]*release", t, re.I) or \
        re.search(r"(\d+(?:\.\d+)?)\s*%\s*slow[\s-]*release\s*nitrogen", t, re.I)
    if m:
        srn = float(m.group(1))
    derived = ""
    m = re.search(r"derived\s+from\s*:?\s*(.+?)(?:\n\s*\n|\n(?=\s*(?:\*\*|\*|contains|warning|caution|danger|keep|product is|prevention|note|directions|precaution|net|guaranteed|f\d{3,4}|read sds|storage|disposal|first aid)))", t, re.I | re.S)
    if m:
        derived = re.sub(r"^\s*from\s*:?\s*", "", re.sub(r"\s+", " ", m.group(1)), flags=re.I).strip(" .;:") + "."
        derived = derived[:400]
    low = derived.lower()
    chelate = "none"
    fam = []
    if "glucoheptonate" in low: fam.append("glucoheptonate")
    if "edta" in low or "hedta" in low or "dtpa" in low: fam.append("EDTA")
    if "citric" in low or "citrate" in low: fam.append("citrate")
    if "amino" in low or "protein hydrolysate" in low: fam.append("amino acid")
    if "lignosulfonate" in low: fam.append("lignosulfonate")
    if fam: chelate = " / ".join(fam)
    k_source = "none"
    for word, src in [("potassium acetate", "acetate"), ("potassium thiosulfate", "thiosulfate"), ("potassium hydroxide", "hydroxide"), ("potassium chloride", "chloride"), ("potassium sulfate", "sulfate"), ("potassium phosphate", "phosphate"), ("potassium carbonate", "carbonate"), ("potassium nitrate", "nitrate"), ("potassium silicate", "silicate")]:
        if word in low: k_source = src; break
    s_source = "none"
    if "thiosulfate" in low: s_source = "thiosulfate"
    elif "sulfate" in low or "sulfuric" in low: s_source = "sulfate"
    elif "sulfur" in low: s_source = "elemental"
    return wt, srn, derived, chelate, k_source, s_source

def classify(v: dict) -> str:
    N, P, K = v.get("N", 0), v.get("P", 0), v.get("K", 0)
    Ca, Mg, S, Si = v.get("Ca", 0), v.get("Mg", 0), v.get("S", 0), v.get("Si", 0)
    Fe, Mn, Zn, Cu, B, Mo = (v.get(k, 0) for k in ("Fe", "Mn", "Zn", "Cu", "B", "Mo"))
    humic, fulvic, molasses, seaweed = (v.get(k, 0) for k in ("humic", "fulvic", "molasses", "seaweed"))
    macro = N + P + K; micro = Fe + Mn + Zn + Cu + B + Mo; bio = humic + fulvic + molasses + seaweed
    tot = macro + micro + Ca + Mg + S + Si
    if tot == 0:
        if molasses >= 20: return "carbon-biostim"
        if humic > 0 or seaweed > 0 or fulvic > 0: return "humic"
        return "biostim"
    if macro <= 6 and micro < 1 and bio >= 3: return "biostim"
    if Si >= 1: return "silica"
    if Ca >= 3 and Ca >= max(N, P, K) * 0.8: return "calcium"
    if macro == 0 and Fe >= 4 and Mn + Zn + Cu < 1: return "iron"
    if macro == 0: return "micro"
    if N >= 20 and P + K <= 3 and Fe < 2: return "nitrogen"
    if N >= 8 and Fe >= 3 and P + K <= 3: return "n-iron"
    if P >= 10 and N <= 6 and K <= 8: return "starter"
    if P >= 10 and K >= 10: return "pk"
    if K >= 8 and N <= 5 and P < K / 3: return "potassium"
    if N >= 8 and K >= 5 and P <= 1 and Fe < 1: return "n-k"
    if N > 0 and Fe + Mn + Zn > 0.2 and N <= 12: return "npk-micro"
    if N >= 8 and P <= 2 and K <= 8 and Fe < 2: return "n-k"
    return "npk"

def fmt_num(x: float) -> str:
    return str(int(x)) if float(x).is_integer() else str(x)

def find_revision(stem: str, text: str):
    for src in (stem, text[:600]):
        m = re.search(r"\b(\d{1,2})[./](\d{1,2})[./](\d{2,4})\b", src) or re.search(r"\b(\d{1,2})-(\d{1,2})-((?:19|20)\d{2})\b", src)
        if m: return m.group(0)  # 10.10.25 or 5-7-2021 — never a grade like 10-10-10
        m = re.search(r"\b(0[1-9]|1[0-2])-(20\d{2})\b", src)
        if m: return m.group(0)
        m = re.search(r"\b(20[0-3]\d)[a-z]?\b", src)
        if m: return m.group(1)
        m = re.search(r"\b(\d{2})(\d{2})(\d{2})\b", src)  # 51526 → 5/15/26 style print dates (5 or 6 digits)
        if m and src is stem:
            mm, dd, yy = m.groups()
            if 1 <= int(mm) <= 12 and 1 <= int(dd) <= 31: return f"{int(mm)}/{int(dd)}/{yy}"
        m = re.search(r"\b(\d)(\d{2})(\d{2})\b", src)
        if m and src is stem:
            mm, dd, yy = m.groups()
            if 1 <= int(dd) <= 31 and 20 <= int(yy) <= 39: return f"{mm}/{int(dd)}/{yy}"
    return None

# ---------------------------------------------------------------- main
def sha16(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]

def convert_office(files):
    todo = [f for f in files if f.suffix.lower() in OFFICE and not (CONVERTED / (f.stem + ".pdf")).exists()]
    if not todo: return
    CONVERTED.mkdir(exist_ok=True)
    print(f"Converting {len(todo)} Office file(s) to PDF with LibreOffice …")
    for chunk in (todo[i:i + 40] for i in range(0, len(todo), 40)):
        subprocess.run(["soffice", "--headless", "-env:UserInstallation=file:///tmp/lo-profile", "--convert-to", "pdf", "--outdir", str(CONVERTED), *map(str, chunk)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=900)

def main():
    files = sorted(p for p in INBOX.rglob("*") if p.is_file() and p.suffix.lower() in ACCEPT and not any(part.startswith(".") for part in p.relative_to(INBOX).parts))
    print(f"{len(files)} file(s) in labels-inbox/")
    CACHE.mkdir(exist_ok=True); RENDERS.mkdir(exist_ok=True)
    convert_office(files)
    done = skipped = failed = 0
    for f in files:
        rel = f.relative_to(INBOX).as_posix()
        sha = sha16(f)
        out = CACHE / f"{sha}.json"
        if out.exists() and not FORCE:
            try:
                prev = json.loads(out.read_text())
            except ValueError:
                prev = {"error": "unreadable cache"}
            if "error" not in prev:
                skipped += 1; continue  # already prepared; failed ones are retried
        pdf = f if f.suffix.lower() == ".pdf" else CONVERTED / (f.stem + ".pdf")
        if not pdf.exists():
            out.write_text(json.dumps({"error": "could not convert to PDF"}, indent=1)); failed += 1
            print(f"  ! {rel}: no PDF"); continue
        try:
            doc = pymupdf.open(pdf)
            text = "\n".join(pg.get_text() for pg in doc)
            render = RENDERS / f"{sha}.jpg"
            if not render.exists() or "--rerender" in sys.argv:
                page = doc[0]
                zoom = RENDER_WIDTH / max(page.rect.width, 1)
                pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
                pix.save(str(render), jpg_quality=85)
            pages = doc.page_count
            doc.close()
        except Exception as e:  # noqa: BLE001
            out.write_text(json.dumps({"error": f"could not read PDF: {e}"}, indent=1)); failed += 1
            print(f"  ! {rel}: {e}"); continue

        brand, name, is_proof, is_tag = clean_name(f.stem)
        if f.suffix.lower() in OFFICE: is_tag = True
        if re.search(r"guaranteed\s+by\s*:", text, re.I) and re.search(r"lot\s*#", text, re.I): is_tag = True  # CDI tag template
        is_blank = bool(re.search(r"\bblank\b", f.stem, re.I))
        # printer's proofs: the file name says so, or the artwork carries an approval block (not "splash proof goggles")
        if re.search(r"\bPROOF\b", text) and re.search(r"\b(approved by|approval|signature|dieline|colou?r bars?)\b", text, re.I): is_proof = True
        vals = parse_analysis(text)
        wt, srn, derived, chelate, k_source, s_source = parse_extras(text)
        n_other = vals.get("n_other", 0.0)
        if srn == 0 and n_other and re.search(r"slow[\s-]*release|triazone|methylene", text, re.I):
            srn = n_other
        warnings = []
        gm = re.search(r"\b(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\b", name) or re.search(r"guaranteed\s+analysis:?\s*(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)", text, re.I)
        printed = [float(g) for g in gm.groups()] if gm else None
        parsed_npk = [vals.get(k) for k in ("N", "P", "K")]
        if printed and all(v is None for v in parsed_npk):
            for k, g in zip(("N", "P", "K"), printed):
                vals[k] = g
        elif printed:
            for k, g in zip(("N", "P", "K"), printed):
                vals.setdefault(k, 0.0)
            if any(abs((vals.get(k) or 0) - g) > 0.05 for k, g in zip(("N", "P", "K"), printed)):
                warnings.append(f"grade printed as {'-'.join(fmt_num(g) for g in printed)} but the analysis reads {fmt_num(vals.get('N', 0))}-{fmt_num(vals.get('P', 0))}-{fmt_num(vals.get('K', 0))}")
        grade = f"{fmt_num(vals.get('N', 0))}-{fmt_num(vals.get('P', 0))}-{fmt_num(vals.get('K', 0))}"
        extras = [f"{fmt_num(vals[k])}{k}" for k in ("Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo", "Si", "Ni") if vals.get(k)]
        if extras and not re.search(r"[A-Za-z]", grade):
            grade = f"{grade} {' '.join(extras)}"
        segment = "tno" if brand in TNO_BRANDS else "ag"
        dlow = (derived + " " + name).lower()
        ptype = classify(vals)
        if not any(vals.get(k) for k in ("N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo", "Si")):
            if re.search(r"molasses", dlow): ptype = "carbon-biostim"
            elif re.search(r"ascophyll|kelp|seaweed", dlow): ptype = "biostim"; vals.setdefault("seaweed", 1.0)
            elif re.search(r"humic|fulvic|leonardite", dlow): ptype = "humic"
            elif re.search(r"citric|acidif|phylo", dlow): ptype = "adjuvant"
            elif re.search(r"surfactant|wetting|penetrant|alkoxylat|polyol|siloxane", dlow + " " + text[:4000].lower()): ptype = "wetting-agent"
        elif re.search(r"ascophyll|kelp|seaweed", dlow):
            vals.setdefault("seaweed", 1.0)
        kind = "other" if is_blank else "proof" if is_proof else "tag" if is_tag else "label"
        rec = {
            "kind": kind, "proof_signs": "file name / proof markings" if is_proof else "",
            "revision": find_revision(f.stem, text),
            "name": name or f.stem, "brand": brand, "grade": grade, "type": ptype, "segment": segment,
            "wt": wt, "form": "dry" if re.search(r"\b(water\s+soluble\s+powder|granular|dry\s+flowable|soluble\s+powder)\b", text, re.I) else "liquid",
            **{k: vals.get(k, 0.0) for k in ("N", "P", "K", "Ca", "Mg", "S", "Fe", "Mn", "Zn", "Cu", "B", "Mo", "Si")},
            "n_urea": vals.get("n_urea", 0.0), "n_amm": vals.get("n_amm", 0.0), "n_nitrate": vals.get("n_nitrate", 0.0), "n_srn": srn,
            "humic": vals.get("humic", 0.0), "fulvic": vals.get("fulvic", 0.0), "molasses": vals.get("molasses", 0.0),
            "seaweed": vals.get("seaweed", 0.0), "amino": vals.get("amino", 0.0), "polyol": 0.0, "bacillus": 0.0,
            "chelate": chelate, "k_source": k_source, "s_source": s_source,
            "derived": derived, "desc": "", "rates": "Per label.",
            "render": render.relative_to(INBOX).as_posix(), "pages": pages, "text_chars": len(text),
            "source": rel, "parsed_keys": sorted(vals.keys()), "warnings": warnings,
        }
        out.write_text(json.dumps(rec, indent=1))
        done += 1
    print(f"Prepared {done}, already prepared {skipped}, failed {failed}. Now run: bun run import:labels")

if __name__ == "__main__":
    main()
