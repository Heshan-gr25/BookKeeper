# Voucher font

`BookkeeperVoucher.ttf` combines the glyph coverage of the two bundled Noto
fonts under their included SIL Open Font Licenses. The derivative is renamed
Bookkeeper Voucher. Original fonts and license notices are retained.

It is a static regular font containing Latin, Sinhala, and Tamil glyphs.
The renderer uses identity Unicode mappings. Complex-script shaping and
language-specific typography still require visual acceptance testing; glyph
coverage alone does not prove correct ligature placement.

Regenerate with Python and fonttools 4.63.0 using `generate.py` from this folder.
Fonttools is a development tool, not a backend runtime dependency.
