"""Compares where paragraphs start in OpenPub with Publisher (tools/paratops.js).

python tools/paratops-vs-publisher.py <tops.jsonl> [--list] [--min 1.5]

Each text box is matched to Publisher's by position (truth/<slug>/truth.json: BoundTop of each of
its first 60 paragraphs). Publisher's BoundTop lies a little above the top of the line, by an
amount that depends on the font, so each paragraph is judged against the box's first paragraph:
how much further down (+) or up (-) it is in OpenPub than in Publisher, in points. Prints, per
sample, how many paragraphs are within the limit (1.5pt unless --min says otherwise); with --list
the first paragraph of each run that is out.
"""
import json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from samples import samples  # noqa: E402

sys.stdout.reconfigure(encoding='utf-8')
show = '--list' in sys.argv
lim = float(sys.argv[sys.argv.index('--min') + 1]) if '--min' in sys.argv else 1.5
by_name = {pathlib.Path(p).name: slug for slug, p in samples()}
tot = ok_all = 0
for line in open(sys.argv[1], encoding='utf-8-sig'):
    d = json.loads(line)
    slug = by_name.get(d['name'])
    tp = ROOT / 'truth' / (slug or '') / 'truth.json'
    if not slug or not tp.exists():
        continue
    truth = json.load(open(tp, encoding='utf-8-sig'))
    n = ok = 0
    out = []
    for b in d['boxes']:
        shapes = []

        def walk(lst):
            for s in lst:
                shapes.append(s)
                walk(s.get('children') or [])
        walk(truth['pages'][b['page'] - 1]['shapes'])
        c = [s for s in shapes if s.get('text') and abs(s['left'] - b['x']) + abs(s['top'] - b['y']) + abs(s['width'] - b['w']) + abs(s['height'] - b['h']) < 2]
        if not c:
            continue
        pub = c[0]['text'].get('paras') or []
        base = None
        was = 0.0
        for i, (o, p) in enumerate(zip(b['paras'], pub)):
            if o['top'] is None or p.get('top') is None or not p.get('lines'):
                continue
            diff = o['top'] - p['top']
            if base is None:
                base = diff
            off = diff - base
            n += 1
            if abs(off) <= lim:
                ok += 1
            elif abs(off - was) > 0.75:
                out.append(f"    p{b['page']:<3} seq {b['seq']:<6} para {i:<3} {off:+6.1f}pt  (OpenPub {o['top']:.1f}, Publisher {p['top']:.1f})  {o['text']!r}")
            was = off
    tot += n
    ok_all += ok
    print(f"{d['name'][:40]:40} {ok:5}/{n:<5} paragraphs within {lim}pt of Publisher's place in their box")
    if show:
        print('\n'.join(out[:80]))
print(f'all: {ok_all}/{tot} ({100 * ok_all / max(1, tot):.1f}%)')
