# Label copy, read from the product label images

`raw/<product-id>.json` holds what is printed on each product's label image
(src/assets/product-labels/…), transcribed as printed. It fills the builder's
directions, application rates, hazard and precaution sections in place of the
[bracketed] stand-ins. It is NOT approved compliance text: every label stays a
DRAFT PROOF until compliance approves label_content.

Fields (all optional; omitted when the label doesn't print it):

- `dir`   directions for use (as printed, incl. the product name)
- `rates` application rates: [{ "h": heading, "b": body }]
- `use`   other use notes (tank-mix, bench test, timing)
- `sig`   signal word: DANGER | WARNING | CAUTION
- `haz`   hazard statements: ["Causes serious eye damage", …]
- `ghs`   GHS pictogram codes shown: ["GHS05", "GHS07", …]
- `prev`  prevention / precautions
- `resp`  response (general line)
- `eyes`, `skin`, `swallow`, `inhale`  response by route
- `stor`  storage
- `disp`  disposal
- `keep`  keep-away / read-SDS line
- `nothaz` true when the label says it is not classified as hazardous (29 CFR 1910.1200)
- `note`  anything unreadable or odd about the image

`plan.json` lists the composite views (two labels each) the text was read from.
