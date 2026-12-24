"""Puts a poster's sheets together as they would be glued, and compares it with the page
(tools/suites.ps1 runs it after tools/postertest.js):

python tools/posterpdf.py <poster.pdf> <page.pdf> <across> <down> [--save picture.png]

Each A4 sheet has a white edge of 1 cm and shares 1 cm with its neighbours (web/app.js
posterPlan). Checks the sheets' size and number, that the edges hold nothing but the cut lines
and the sheet's name, that where two sheets overlap they show the same, and that the whole is
the page made bigger. Prints OK / FAIL lines and a SUMMARY line; exits 1 if anything failed.
"""
import pathlib, sys
import numpy as np
from PIL import Image, ImageFilter
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pdfpages  # noqa: E402

args = sys.argv[1:]
save = args[args.index('--save') + 1] if '--save' in args else None
cols, rows = int(args[2]), int(args[3])
okN = failN = 0
def check(name, cond, detail=''):
    global okN, failN
    okN, failN = okN + bool(cond), failN + (not cond)
    print(('OK   ' if cond else 'FAIL ') + name + ('' if cond or detail == '' else ' -- ' + str(detail)))

DPI = 100
mm = DPI / 25.4
try:
    poster, page = pdfpages.open_pdf(args[0]), pdfpages.open_pdf(args[1])
    w, h = pdfpages.size(poster, 0)
    check('the poster is one sheet of A4 for each part', len(poster) == cols * rows and abs(w - 595.3) < 1.5 and abs(h - 841.9) < 1.5, (len(poster), w, h))
    # (the publication's own size: the PDF's paper is a whole number of dots, up to 0.7 pt off)
    pw, ph = 595.2756, 841.8898
    check('the page is A4', all(abs(p - q) < 1 for p, q in zip(pdfpages.size(page, 0), (pw, ph))), pdfpages.size(page, 0))
    width = (cols * 180 + 10) * mm
    k = width / (pw / 72 * DPI)
    whole = np.full((round(ph / 72 * DPI * k), round(width)), 255, np.uint8)
    got = np.zeros(whole.shape, bool)
    worst = 0
    for i in range(cols * rows):
        a = np.asarray(pdfpages.picture(poster, i, DPI, grey=True))
        x, y = round((i % cols) * 180 * mm), round((i // cols) * 267 * mm)
        e = round(10 * mm)
        part = a[e:e + min(round(277 * mm), whole.shape[0] - y), e:e + min(round(190 * mm), whole.shape[1] - x)]
        spot, had = whole[y:y + part.shape[0], x:x + part.shape[1]], got[y:y + part.shape[0], x:x + part.shape[1]]
        if had.any():
            # (blurred: the sheets fall differently on the pixels)
            f = lambda z: np.asarray(Image.fromarray(z).filter(ImageFilter.GaussianBlur(3))).astype(int)
            worst = max(worst, float(np.abs(f(spot.copy()) - f(part.copy()))[had].mean()))
        spot[:] = part
        had[:] = True
        edge = a.copy()
        edge[e - 3:e + part.shape[0] + 3, e - 3:e + part.shape[1] + 3] = 255
        ink = (edge < 100).mean()
        check(f'sheet {i + 1}: nothing in its white edge but the cut lines and its name', ink < 0.002, round(ink, 5))
    check('where two sheets overlap they show the same', worst < 4, round(worst, 2))
    big = np.asarray(pdfpages.picture(page, 0, DPI * k, grey=True))[:whole.shape[0], :whole.shape[1]]
    want = np.full(whole.shape, 255, np.uint8)
    want[:big.shape[0], :big.shape[1]] = big
    b = lambda z: np.asarray(Image.fromarray(z).filter(ImageFilter.GaussianBlur(4))).astype(int)
    diff = np.abs(b(whole) - b(want))
    check('glued together they are the page, bigger', diff.mean() < 1.5 and (diff > 90).mean() < 0.002, (round(float(diff.mean()), 2), round(float((diff > 90).mean()), 5)))
    if save:
        Image.fromarray(whole).save(save)
except Exception as err:  # noqa: BLE001
    check('the PDFs can be read', False, repr(err))
print(f'SUMMARY {okN} OK, {failN} FAIL')
sys.exit(1 if failN else 0)
