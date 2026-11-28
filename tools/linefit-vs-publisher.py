"""Which rule for "this line fits the frame" agrees with Publisher (tools/linefit.js).

python tools/linefit-vs-publisher.py <fit.jsonl> [--list]

Each box is matched to Publisher's (truth/<slug>/truth.json); how many of its lines Publisher
shows is read from how many letters its frame shows (TextFrame.TextRange: only the text the frame
shows). Boxes where OpenPub's lines hold a different number of letters than Publisher's can't be
told apart and are left out. Then each candidate rule is applied to OpenPub's line positions and
scored: the share of boxes where it shows as many lines as Publisher. The first line always shows.
"""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from samples import samples  # noqa: E402

sys.stdout.reconfigure(encoding='utf-8')
show = '--list' in sys.argv
by_name = {pathlib.Path(p).name: slug for slug, p in samples()}


def norm(s):
    return re.sub(r'[\s­⁠\u000b]+', '', s or '')


RULES = {
    'A 95% of letters in frame (0.3.35)': lambda l, b: l['gt'] + 0.95 * (l['gb'] - l['gt']) <= b['outer'],
    'B line top + single line in text area': lambda l, b: l['top'] + l['single'] <= b['inner'] + 0.375,
    'C line top + line height in text area': lambda l, b: l['top'] + l['lh'] <= b['inner'] + 0.375,
    'D baseline in text area': lambda l, b: l['base'] <= b['inner'],
    'E line top + single line in frame': lambda l, b: l['top'] + l['single'] <= b['outer'],
    'F letters in text area': lambda l, b: l['gb'] <= b['inner'] + 0.375,
    'G letters in frame': lambda l, b: l['gb'] <= b['outer'],
}

cases = []
for line in open(sys.argv[1], encoding='utf-8-sig'):
    d = json.loads(line)
    slug = by_name.get(d['name'])
    tp = ROOT / 'truth' / (slug or '') / 'truth.json'
    if not slug or not tp.exists():
        continue
    truth = json.load(open(tp, encoding='utf-8-sig'))
    for b in d['boxes']:
        shapes = []

        def walk(lst):
            for s in lst:
                shapes.append(s)
                walk(s.get('children') or [])
        walk(truth['pages'][b['page'] - 1]['shapes'])
        c = [s for s in shapes if s.get('text') and abs(s['left'] - b['x']) + abs(s['top'] - b['y']) + abs(s['width'] - b['w']) + abs(s['height'] - b['h']) < 2]
        lines = [l for l in b['lines'] if l['n'] > 0]
        if not c or not lines:
            continue
        pub = len(norm(c[0]['text'].get('text')))
        cum, k = 0, None
        for j, l in enumerate(lines):
            if abs(cum - pub) <= 1:
                k = j
                break
            cum += l['n']
        else:
            if abs(cum - pub) <= 1:
                k = len(lines)
        if k is None or k == 0:
            continue
        cases.append((d['name'], b, lines, k))

print(f'{len(cases)} boxes ({sum(1 for c in cases if c[3] < len(c[2]))} where Publisher leaves lines out)')
for name, rule in RULES.items():
    ok = 0
    bad = []
    for nm, b, lines, k in cases:
        shown = 1
        while shown < len(lines) and rule(lines[shown], b):
            shown += 1
        if shown == k:
            ok += 1
        else:
            bad.append((nm, b['page'], k, shown, len(lines), b, lines))
    print(f'{ok:4}/{len(cases)}  {name}')
    if show:
        for nm, pg, k, shown, n, b, lines in bad[:12]:
            l = lines[min(k, n - 1)]
            print(f'        {nm[:24]:24} p{pg:<3} Publisher {k} of {n} lines, rule {shown}; inner {b["inner"]} outer {b["outer"]}; line {min(k, n - 1)}: top {l["top"]} single {l["single"]} lh {l["lh"]} base {l["base"]} letters {l["gt"]}-{l["gb"]}')
