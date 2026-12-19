"""Side-by-side comparison sheets: Publisher's truth image (left) and the Word PDF page (right).
Usage: python docx-pages.py <word.pdf> <truth-dir> <out-dir> [pages...]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pdfpages  # noqa: E402
from PIL import Image

pdf, truth, out = sys.argv[1:4]
pages = [int(p) for p in sys.argv[4:]]
os.makedirs(out, exist_ok=True)
doc = pdfpages.open_pdf(pdf)
print("pdf pages:", len(doc))
for n in pages or range(1, len(doc) + 1):
    w = pdfpages.picture(doc, n - 1, 110)
    t = Image.open(os.path.join(truth, "page-%03d.png" % n)).convert("RGB")
    if t.width > t.height:  # a spread: even pages on the left
        half = t.width // 2
        t = t.crop((0, 0, half, t.height)) if n % 2 == 0 else t.crop((half, 0, t.width, t.height))
    t = t.resize(w.size, Image.LANCZOS)
    sheet = Image.new("RGB", (w.width * 2 + 10, w.height), (255, 0, 0))
    sheet.paste(t, (0, 0))
    sheet.paste(w, (w.width + 10, 0))
    sheet.save(os.path.join(out, "cmp-%03d.png" % n))
