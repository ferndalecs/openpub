"""How far the text in each table row sits from where Publisher has it, measured from the row's
own top edge, on the page pictures made by check.py (out/shots-<slug>/page-NNN-ours/-truth.png).

python tools/celltext.py <rows.jsonl>

<rows.jsonl>: the ROWS lines of tools/rowheights.js (OpenPub's row heights); Publisher's row
heights come from truth/<slug>/truth.json. For every row with text, the band of the row between
its borders is compared in both pictures (ink per pixel row, best shift by correlation): the
result is OpenPub's text position minus Publisher's, in points (+ = OpenPub's text is lower in its
row). Prints every row and the mean per (font, size, alignment, borders, first/inner/last row,
row kept at its saved height or made taller).
"""
import collections, json, pathlib, sys
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from samples import samples  # noqa: E402

sys.stdout.reconfigure(encoding='utf-8')
by_name = {pathlib.Path(p).name: slug for slug, p in samples()}
K = 2.0  # pixels per point in the pictures


def profile(im, x0, x1, y0, y1):
    px = im.load()
    out = []
    for y in range(int(round(y0 * K)), int(round(y1 * K))):
        if y < 0 or y >= im.size[1]:
            out.append(0)
            continue
        out.append(sum(1 for x in range(int(x0 * K), min(im.size[0], int(x1 * K))) if px[x, y] < 110))
    m = sorted(out)[len(out) // 4] if out else 0   # (the vertical borders are in every row)
    return [max(0, v - m) for v in out]


def best_shift(a, b, span=10):
    """Shift s (pixels) of b against a with the highest correlation: b[i + s] ~ a[i]."""
    best, at = -1, 0
    for s in range(-span, span + 1):
        num = da = db = 0
        for i, v in enumerate(a):
            j = i + s
            w = b[j] if 0 <= j < len(b) else 0
            num += v * w
            da += v * v
            db += w * w
        c = num / ((da * db) ** 0.5) if da and db else 0
        if c > best:
            best, at = c, s
    return at, best


groups = collections.defaultdict(list)
for line in open(sys.argv[1], encoding='utf-8-sig'):
    d = json.loads(line)
    slug = by_name.get(d['name'])
    tp = ROOT / 'truth' / (slug or '') / 'truth.json'
    if not slug or not tp.exists():
        continue
    truth = json.load(open(tp, encoding='utf-8-sig'))
    for tb in d['tables']:
        shapes = []

        def walk(lst):
            for s in lst:
                shapes.append(s)
                walk(s.get('children') or [])
        walk(truth['pages'][tb['page'] - 1]['shapes'])
        c = [s for s in shapes if s.get('table') and abs(s['left'] - tb['x']) + abs(s['top'] - tb['y']) < 2]
        shots = ROOT / 'out' / f'shots-{slug}'
        po, pt_ = shots / f"page-{tb['page']:03d}-ours.png", shots / f"page-{tb['page']:03d}-truth.png"
        if not c or len(c[0]['table']['rows']) != len(tb['rows']) or not po.exists() or not pt_.exists():
            continue
        ours, pub = Image.open(po).convert('L'), Image.open(pt_).convert('L')
        if pub.size != ours.size:
            pub = pub.resize(ours.size)
        yo = yp = tb['y']
        n = len(tb['rows'])
        for r, (o, ph) in enumerate(zip(tb['rows'], c[0]['table']['rows'])):
            if o['font'] and min(o['h'], ph) > 10:
                edge = max(o['bt'], o['bb'], 1) / 2 + 1.5
                h = min(o['h'], ph) - 2 * edge
                a = profile(pub, tb['x'] + 3, tb['x'] + tb['w'] - 3, yp + edge, yp + edge + h)
                b = profile(ours, tb['x'] + 3, tb['x'] + tb['w'] - 3, yo + edge, yo + edge + h)
                if sum(a) > 40 and sum(b) > 40:
                    s, q = best_shift(a, b)
                    if q > 0.6:
                        grown = 'grown' if ph > o['saved'] + 0.3 else 'kept'
                        key = (o['font'], o['size'], o.get('va'), o['bt'], o['bb'], 'first' if r == 0 else 'last' if r == n - 1 else 'inner', grown)
                        groups[key].append(s / K)
                        print(f"{slug[:22]:22} p{tb['page']:<3} row {r + 1:2}/{n:<2} {o['font']} {o['size']} {o.get('va')} {grown} borders {o['bt']}/{o['bb']} margins {o.get('mt')}/{o.get('mb')} top-of-text {o['top']}  OpenPub - Publisher {s / K:+.1f}pt (match {q:.2f})")
            yo += o['h']
            yp += ph
print()
for key, v in sorted(groups.items(), key=lambda kv: str(kv[0])):
    print(f"{str(key):60} {len(v):3} rows  mean {sum(v) / len(v):+.2f}pt  min {min(v):+.1f} max {max(v):+.1f}")
