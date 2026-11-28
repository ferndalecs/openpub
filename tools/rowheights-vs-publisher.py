"""Compares the height OpenPub gives table rows with Publisher's (tools/rowheights.js).

python tools/rowheights-vs-publisher.py <rows.jsonl> [--list]

Each table is matched to Publisher's by position (truth/<slug>/truth.json: Row.Height of every
row). Prints, per sample, how many rows are within 0.3pt of Publisher's height and the mean
difference; with --list every row that differs, with its borders and font. Rows Publisher kept at
their saved height and rows it made taller for their text are counted apart.
"""
import json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from samples import samples  # noqa: E402

sys.stdout.reconfigure(encoding='utf-8')
show = '--list' in sys.argv
by_name = {pathlib.Path(p).name: slug for slug, p in samples()}
tot = {'kept': [0, 0], 'grown': [0, 0]}
diffs = []
for line in open(sys.argv[1], encoding='utf-8-sig'):
    d = json.loads(line)
    slug = by_name.get(d['name'])
    tp = ROOT / 'truth' / (slug or '') / 'truth.json'
    if not slug or not tp.exists():
        continue
    truth = json.load(open(tp, encoding='utf-8-sig'))
    n = ok = 0
    out = []
    for tb in d['tables']:
        shapes = []

        def walk(lst):
            for s in lst:
                shapes.append(s)
                walk(s.get('children') or [])
        walk(truth['pages'][tb['page'] - 1]['shapes'])
        c = [s for s in shapes if s.get('table') and abs(s['left'] - tb['x']) + abs(s['top'] - tb['y']) < 2]
        if not c or len(c[0]['table']['rows']) != len(tb['rows']):
            continue
        for r, (o, p) in enumerate(zip(tb['rows'], c[0]['table']['rows'])):
            kind = 'grown' if p > o['saved'] + 0.3 else 'kept'
            n += 1
            tot[kind][1] += 1
            if abs(o['h'] - p) <= 0.3:
                ok += 1
                tot[kind][0] += 1
            else:
                diffs.append((kind, p - o['h'], o))
                out.append(f"    p{tb['page']:<3} row {r + 1:2}/{len(tb['rows']):<2} {kind:5} saved {o['saved']:6.2f} OpenPub {o['h']:6.2f} Publisher {p:6.2f} ({p - o['h']:+.2f})  borders top {o['bt']} bottom {o['bb']}  {o['font']} {o['size']}")
    print(f"{d['name'][:40]:40} {ok:4}/{n:<4} rows as tall as Publisher's")
    if show:
        print('\n'.join(out[:60]))
for kind, (ok, n) in tot.items():
    print(f'{kind}: {ok}/{n} within 0.3pt')
g = [x for x in diffs if x[0] == 'grown']
if g:
    print(f"rows Publisher made taller that differ: {len(g)}; mean Publisher - OpenPub {sum(x[1] for x in g) / len(g):+.2f}pt; mean minus half the top and bottom borders {sum(x[1] - (x[2]['bt'] + x[2]['bb']) / 2 for x in g) / len(g):+.2f}pt")
