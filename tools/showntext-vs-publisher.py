"""Compares the text each box shows in OpenPub with the text it shows in Publisher.

python tools/showntext-vs-publisher.py <shown.jsonl> [--all]

<shown.jsonl> holds the SHOWN lines printed by tools/showntext.js (one per publication, the
"SHOWN " prefix removed). Each box is matched to Publisher's by position (truth/<slug>/
truth.json); Publisher's text for a frame (TextFrame.TextRange) is the text the frame shows,
without what doesn't fit. Letters are counted without spaces. A box is
  LESS   when OpenPub shows fewer letters than Publisher: text lost in OpenPub (must not happen),
  MORE   when it shows more (Publisher leaves out text that doesn't fit; OpenPub doesn't),
  CUT    when some letters are drawn sliced through by the edge of the frame,
  FIRST  when its first letter isn't drawn at all (a heading pushed out of its box).
Linked boxes are counted per story, so text moving from one box to the next isn't a loss.
Prints the boxes that differ and a summary; exits 1 if any box shows less than Publisher.
"""
import collections, json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from samples import samples  # noqa: E402

sys.stdout.reconfigure(encoding='utf-8')
show_all = '--all' in sys.argv
by_name = {pathlib.Path(p).name: slug for slug, p in samples()}


def norm(s):
    s = re.sub(r'[\s­⁠\u000b​]+', '', s or '')
    return ''.join(chr(ord(c) - 0xf000) if 0xf020 <= ord(c) <= 0xf0ff else c for c in s)


tot = collections.Counter()
for line in open(sys.argv[1], encoding='utf-8-sig'):
    d = json.loads(line)
    slug = by_name.get(d['name'])
    tp = ROOT / 'truth' / (slug or '') / 'truth.json'
    if not slug or not tp.exists():
        print(f"{d['name']}: no truth")
        continue
    truth = json.load(open(tp, encoding='utf-8-sig'))
    found = collections.Counter()
    stories = collections.defaultdict(lambda: [0, 0, []])
    rows = []
    for b in d['boxes']:
        shapes = []

        def walk(lst):
            for s in lst:
                shapes.append(s)
                walk(s.get('children') or [])
        walk(truth['pages'][b['page'] - 1]['shapes'])
        c = [s for s in shapes if s.get('text') and abs(s['left'] - b['x']) + abs(s['top'] - b['y']) + abs(s['width'] - b['w']) + abs(s['height'] - b['h']) < 2]
        if not c:
            found['unmatched'] += 1
            continue
        pub = norm(c[0]['text'].get('text'))
        ours, cut = norm(b['shown']), norm(b['cut'])
        found['boxes'] += 1
        kinds = []
        if b['chain'] or any(o is not b and o['story'] == b['story'] and o['chain'] for o in d['boxes']):
            st = stories[b['story']]
            st[0] += len(ours)
            st[1] += len(pub)
            st[2].append(b['page'])
        elif len(ours) < len(pub) - 1:
            kinds.append('LESS')
        elif len(ours) + len(cut) > len(pub) + 1:
            kinds.append('MORE')
        if cut:
            kinds.append('CUT')
        if b['first'] is False and pub:
            kinds.append('FIRST')
        for k in kinds:
            found[k] += 1
        if kinds or show_all:
            lost = pub[len(ours):][:40] if 'LESS' in kinds else ''
            rows.append(f"    p{b['page']:<3} seq {b['seq']:<6} {'/'.join(kinds) or 'ok':12} OpenPub {len(ours):5} (+{len(cut)} cut), Publisher {len(pub):5}  {pub[:30]!r}" + (f"  not shown: {lost!r}" if lost else ''))
    for story, (a, p, pages) in stories.items():
        found['stories'] += 1
        if a < p - 1:
            found['LESS'] += 1
            rows.append(f"    linked boxes on pages {sorted(set(pages))}: LESS  OpenPub {a}, Publisher {p}")
        elif a > p + 1:
            found['MORE'] += 1
            rows.append(f"    linked boxes on pages {sorted(set(pages))}: MORE  OpenPub {a}, Publisher {p}")
    tot.update(found)
    print(f"{d['name'][:40]:40} {found['boxes']:4} boxes: {found['LESS']} less, {found['MORE']} more, {found['CUT']} cut, {found['FIRST']} first line not shown")
    for r in rows:
        print(r)
print(f"all: {tot['boxes']} boxes ({tot['unmatched']} not matched to Publisher's): {tot['LESS']} LESS, {tot['MORE']} MORE, {tot['CUT']} CUT, {tot['FIRST']} FIRST")
sys.exit(1 if tot['LESS'] else 0)
