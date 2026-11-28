"""Compares the text boxes OpenPub finds overflowing with Publisher's own layout.

python tools/overflow-vs-publisher.py <overflow.jsonl>

<overflow.jsonl> holds the OVER lines printed by tools/overflowlist.js (one per publication, the
"OVER " prefix removed). For each box, Publisher's text for that frame (truth/<slug>/truth.json,
from TextFrame.TextRange: only the text the frame shows) is compared with the box's whole text in
OpenPub's model: shorter means Publisher doesn't show it all either - the warning is right.
(Comparing where Publisher's last paragraph ends doesn't work: the frame's text stops where the
frame does.) Needs truth/ (tools/truth-all.ps1) and target/debug/pubdump.exe.
"""
import json, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from samples import samples  # noqa: E402
import quiet  # noqa: E402,F401  (programs it starts open no console windows)

norm = lambda s: re.sub(r'[\s­⁠\u000b]+', '', s or '')
by_name = {pathlib.Path(p).name: (slug, p) for slug, p in samples()}
right = wrong = unknown = 0
for line in open(sys.argv[1], encoding='utf-8-sig'):
    d = json.loads(line)
    if not d['list']:
        continue
    # (a sample saved twice under other names is listed once by samples(): match on the content)
    slug, path = by_name.get(d['name'], (None, None))
    if not slug:
        size = next((f.stat().st_size for f in (ROOT / 'samples').rglob(d['name'])), None)
        slug, path = next(((s, p) for s, p in by_name.values() if size and pathlib.Path(p).stat().st_size == size), (None, None))
    if not slug:
        print(f"{d['name']}: no truth"); continue
    truth = json.load(open(ROOT / 'truth' / slug / 'truth.json', encoding='utf-8-sig'))
    model = json.loads(subprocess.run([str(ROOT / 'target' / 'debug' / 'pubdump.exe'), 'json', path], capture_output=True).stdout.decode('utf-8-sig'))
    for o in d['list']:
        def find(lst):
            for s in lst:
                if s.get('seq') == o['seq']:
                    return s
                r = find(s.get('children') or [])
                if r:
                    return r
        ours = find(model['pages'][o['page'] - 1]['shapes']) or {}
        otext = ''.join(r.get('text', '') for p in (ours.get('text') or {}).get('paras', []) for r in p['runs'] if not r.get('object'))
        shapes = []
        def walk(lst):
            for s in lst:
                shapes.append(s)
                walk(s.get('children') or [])
        walk(truth['pages'][o['page'] - 1]['shapes'])
        for mp in truth.get('masters', []):
            walk(mp.get('shapes', []))
        best = min(shapes, key=lambda s: abs(s['left'] - o['x']) + abs(s['top'] - o['y']) + abs(s['width'] - o['w']) + abs(s['height'] - o['h']))
        a, b = len(norm(otext)), len(norm((best.get('text') or {}).get('text', '')))
        if a == 0:
            verdict = '?  (a later linked box, or only an inline object)'; unknown += 1
        elif b < a - 1:
            verdict = 'right: Publisher overflows too'; right += 1
        else:
            verdict = 'WRONG: Publisher shows it all'; wrong += 1
        print(f"{d['name'][:24]:24} p{o['page']:<3} OpenPub {a:5} chars, Publisher's frame {b:5}  {verdict}  {o['text'][:36]!r}")
print(f'{right} right, {wrong} wrong, {unknown} unknown')
