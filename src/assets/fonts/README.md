# Label fonts

Arimo Regular, Bold, Italic and Bold Italic (v36, from Google Fonts), embedded in
Label Studio PDF proofs by `src/lib/label-studio/export-pdf.ts`. Arimo has Helvetica's
widths, which the line breaker measures with. License: SIL OFL 1.1 (`OFL.txt`).

The files were re-saved with fontTools so each glyph is padded to 4 bytes
(`font["glyf"].padding = 4`). Google's served files pack glyphs unpadded, and
pdf-lib's fontkit then drops glyphs when it subsets. Re-save any replacement the same way.
