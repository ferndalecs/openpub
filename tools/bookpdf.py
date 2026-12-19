"""Checks a PDF booklet against the plain PDF of the same publication (0.3.34).

python tools/bookpdf.py <booklet.pdf> <plain.pdf> [--save <folder>]

The booklet has the pages two to a side, in the order for folding (app.js bookletPlan: the pages
made up to a multiple of 4 with blanks at the end; sheet i has pages n-1-2i and 2i on its front,
2i+1 and n-2-2i on its back). For every half of every side it checks that:
  - a page of the publication is there, drawn as in the plain PDF (its ink, within a couple of
    pixels: nothing left out, nothing extra);
  - a padding page is blank.
Prints OK / FAIL lines and a SUMMARY line; exits 1 if anything failed. Needs pypdfium2 and Pillow (tools/pdfpages.py).
"""
import pathlib, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pdfpages  # noqa: E402
from PIL import Image, ImageChops, ImageFilter

args = sys.argv[1:]
save = None
if '--save' in args:
    i = args.index('--save')
    save = pathlib.Path(args[i + 1])
    save.mkdir(parents=True, exist_ok=True)
    del args[i:i + 2]
book, plain = pdfpages.open_pdf(args[0]), pdfpages.open_pdf(args[1])

DPI = 144          # the booklet's sides are drawn at this resolution
NEAR = 5           # ink within 2 px still counts as the same place
okN = failN = 0


def check(name, cond, detail=''):
    global okN, failN
    if cond:
        okN += 1
    else:
        failN += 1
    print(('OK   ' if cond else 'FAIL ') + name + ('' if cond or not detail else ' -- ' + str(detail)))


def picture(doc, i, dpi):
    return pdfpages.picture(doc, i, dpi)


def ink(im, level=160):
    return im.convert('L').point(lambda v: 255 if v < level else 0)


def count(mask):
    return mask.histogram()[255]


pages = len(plain)
n = (pages + 3) // 4 * 4
check(f'{pages} pages make {n // 2} sides of paper', len(book) == n // 2, len(book))
pw, ph = pdfpages.size(plain, 0)
for s in range(min(len(book), n // 2)):
    i = s // 2
    pair = [n - 1 - 2 * i, 2 * i] if s % 2 == 0 else [2 * i + 1, n - 2 - 2 * i]
    sw, sh = pdfpages.size(book, s)
    im = picture(book, s, DPI)
    if save:
        im.save(save / f'side-{s + 1:02d}.png')
    # each page is printed at scale k, centred in its half of the side
    k = min(sw / 2 / pw, sh / ph)
    px = DPI / 72
    for half, p in enumerate(pair):
        x0 = sw / 2 * half + (sw / 2 - pw * k) / 2
        y0 = (sh - ph * k) / 2
        box = tuple(round(v * px) for v in (x0, y0, x0 + pw * k, y0 + ph * k))
        slot = im.crop(box)
        where = f'side {s + 1} {"left" if half == 0 else "right"}'
        if p >= pages:
            dark = count(ink(slot))
            check(f'{where}: blank (page {p + 1} is padding)', dark == 0, f'{dark} pixels of ink')
            continue
        ref = picture(plain, p, DPI * k).resize(slot.size)
        # (ink that is clearly there in one must be at least faintly there in the other: thin grey
        # lines come out a shade lighter or darker when a page is drawn at another size)
        total = max(1, count(ink(ref)))
        lost = count(ImageChops.subtract(ink(ref, 144), ink(slot, 192).filter(ImageFilter.MaxFilter(NEAR))))
        extra = count(ImageChops.subtract(ink(slot, 144), ink(ref, 192).filter(ImageFilter.MaxFilter(NEAR))))
        # (a few pixels differ where lettering is drawn at a different size)
        bad = lost > max(150, total * 0.01) or extra > max(150, total * 0.01)
        check(f'{where}: page {p + 1} as in the plain PDF', not bad, f'{lost} pixels of ink missing, {extra} extra, of {total}')
print(f'SUMMARY {okN} OK, {failN} FAIL')
sys.exit(1 if failN else 0)
