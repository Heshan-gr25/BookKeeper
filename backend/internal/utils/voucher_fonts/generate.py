"""Regenerate the renamed static voucher font. Requires fonttools==4.63.0."""
from pathlib import Path
from tempfile import TemporaryDirectory
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.merge import Merger

root = Path(__file__).resolve().parent
with TemporaryDirectory() as temporary:
    inputs = []
    for name in ("NotoSansSinhala", "NotoSansTamil"):
        font = instantiateVariableFont(TTFont(root / (name + ".ttf")), {"wght": 400, "wdth": 100}, inplace=True)
        # gofpdf does not apply OpenType layout tables.
        for tag in ("GSUB", "GPOS", "GDEF", "STAT"):
            if tag in font:
                del font[tag]
        output = Path(temporary) / (name + ".ttf")
        font.save(output)
        inputs.append(str(output))
    font = Merger().merge(inputs)
    for name_id, value in ((1, "Bookkeeper Voucher"), (2, "Regular"), (4, "Bookkeeper Voucher Regular"), (6, "BookkeeperVoucher-Regular")):
        font["name"].setName(value, name_id, 3, 1, 0x409)
    font.save(root / "BookkeeperVoucher.ttf")
