"""Rasterize the report-pack sample PDFs to per-page PNGs + a grayscale
check of the CBC page (pack verification: "Done = rendered and looked at").

Run from repo root with the host venv:
    .venv/Scripts/python.exe -X utf8 scripts/report_pack_rasterize.py
"""

from __future__ import annotations

import pathlib

import pypdfium2 as pdfium
from PIL import Image

SRC = pathlib.Path("artifacts/report-pack")
DST = SRC / "pages"
DST.mkdir(parents=True, exist_ok=True)


def main() -> None:
    pdfs = sorted(SRC.glob("*.pdf"))
    if not pdfs:
        raise SystemExit(f"no PDFs in {SRC} — run report_pack_demo first")
    total = 0
    for pdf_path in pdfs:
        doc = pdfium.PdfDocument(pdf_path)
        for i, page in enumerate(doc, start=1):
            pil = page.render(scale=2.0).to_pil()
            out = DST / f"{pdf_path.stem}_p{i}.png"
            pil.save(out)
            total += 1
            # Grayscale copy of every page (B/W photocopy gate); the CBC
            # page's abnormal/critical meaning must survive.
            grey = pil.convert("L")
            grey.save(DST / f"{pdf_path.stem}_p{i}_grey.png")
        doc.close()
    print(f"rasterized {len(pdfs)} PDFs -> {total} pages (+grey) in {DST}")


if __name__ == "__main__":
    main()
