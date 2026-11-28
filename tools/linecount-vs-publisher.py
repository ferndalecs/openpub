"""Compares how many lines each paragraph takes in OpenPub with Publisher.

python tools/linecount-vs-publisher.py <lines.jsonl> [--list]

<lines.jsonl> holds the LINES lines printed by tools/linecount.js (one per publication, the
"LINES " prefix removed). Each text box is matched to Publisher's by position (truth/<slug>/
truth.json); paragraph by paragraph, OpenPub's line count is compared with Publisher's LinesCount
(only paragraphs with text that both show). Prints the share that agree per sample and, with
--list, the paragraphs that don't.
"""
import json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from samples import samples  # noqa: E402

by_name = {pathlib.Path(p).name: slug for slug, p in samples()}
show = '--list' in sys.argv
total = agree = 0
for line in open(sys.argv[1], encoding='utf-8-sig'):
    d = json.loads(line)
    slug = by_name.get(d['name'])
    if not slug or not (ROOT / 'truth' / slug / 'truth.json').exists():
        print(f"{d['name']}: no truth"); continue
    truth = json.load(open(ROOT / 'truth' / slug / 'truth.json', encoding='utf-8-sig'))
    n = ok = 0
    misses = []
    for b in d['boxes']:
        shapes = []
        def walk(lst):
            for s in lst:
                shapes.append(s)
                walk(s.get('children') or [])
        walk(truth['pages'][b['page'] - 1]['shapes'])
        cands = [s for s in shapes if s.get('text') and abs(s['left'] - b['x']) + abs(s['top'] - b['y']) + abs(s['width'] - b['w']) + abs(s['height'] - b['h']) < 2]
        if not cands:
            continue
        paras = cands[0]['text'].get('paras') or []
        for i, (o, p) in enumerate(zip(b['paras'], paras)):
            if o['n'] <= 0 or not (p.get('text') or '').strip() or not p.get('lines'):
                continue
            n += 1
            if o['n'] == p['lines']:
                ok += 1
            else:
                misses.append((b['page'], i, o['n'], p['lines'], o['text']))
    total += n
    agree += ok
    print(f"{d['name'][:40]:40} {ok:5}/{n:<5} paragraphs agree ({100 * ok / max(1, n):.1f}%)")
    if show:
        for pg, i, a, bb, t in misses:
            print(f"    p{pg:<3} para {i:<3} OpenPub {a} lines, Publisher {bb}  {t!r}")
print(f"all: {agree}/{total} ({100 * agree / max(1, total):.1f}%)")
