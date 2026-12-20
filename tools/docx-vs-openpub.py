"""How close is an exported Word document to the page OpenPub shows?

For each publication: OpenPub exports it as a PDF and as a Word document (as File > Export
does), Word turns the document into a PDF, and the two PDFs are compared page by page:

  words   every word of OpenPub's page is looked for in Word's page (the same word, nearest
          first). "in place": within 1.5 pt of where OpenPub has it; "near": within 6 pt, half
          a line; the rest moved - a line that broke somewhere else, or text pushed down -
          or are not there at all ("lost": hidden, or hyphenated differently).
  picture the mean difference of the two pages as grey pictures at 36 dpi (0 = the same).

python tools/docx-vs-openpub.py [slug ...] [--same] [--pictures] [--probes] [--reuse] [--save NAME] [--against NAME]

  --same          the Word document that looks the same (File > Export) instead of the one to
                  edit. Its files go in out/dvo/same/<slug>/.
  --pictures      the Word document of pages as pictures (File > Export) instead of the one to
                  edit: only the "picture" column means anything then (a picture has no words
                  to find). Its files go in out/dvo/pictures/<slug>/.

  slug ...        only these publications (see tools/samples.py; "designs" is OpenPub's own
                  designs, app/fixtures/0.3.47.opub). Default: every sample that isn't a probe.
  --probes        the probe publications too
  --reuse         compare the files of the last run again (out/dvo/<slug>/) without exporting
  --save NAME     keep the results as out/dvo/NAME.json
  --against NAME  list what changed since the results saved under NAME

Needs Microsoft Word, a debug build (`cargo build -p openpub`), pypdfium2, Pillow and NumPy.
Word and the test window are run out of sight; nothing is typed or clicked for you.
"""
import json, pathlib, shutil, subprocess, sys, time
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pdfpages  # noqa: E402
import quiet  # noqa: E402,F401
from samples import samples  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'out' / 'dvo'
IN_PLACE, NEAR = 1.5, 6.0
SKIP = ''.join(['\u00ad', '\u200b', '\u2060', '\ufffe', '\ufeff'])  # optional hyphens and the like
BULLETS = '\u00b7\u2022\u25cf\u2219\uf0b7\uf0a7\u25aa'  # (the same bullet comes out of the two PDFs as different characters)


def run_ps(script, *args, timeout=600):
    cmd = ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', str(ROOT / 'tools' / script), *map(str, args)]
    try:
        return subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace', cwd=ROOT, timeout=timeout).stdout
    except subprocess.TimeoutExpired:
        return 'TIMEOUT'


def export(pub, folder, script='dvo-export.js'):
    """OpenPub's PDF and Word document of a publication, then Word's PDF of the document."""
    folder.mkdir(parents=True, exist_ok=True)
    for name in ('dvo-export.pdf', 'dvo-export.docx'):
        (ROOT / 'out' / name).unlink(missing_ok=True)
    log = run_ps('runtest.ps1', '-File', pub, '-Script', 'tools\\' + script, '-Log', 'out\\log-dvo-export.txt', '-Timeout', 900, timeout=1000)
    said = next((line for line in log.splitlines() if 'SUMMARY' in line), log[-200:])
    for name, to in (('dvo-export.pdf', 'openpub.pdf'), ('dvo-export.docx', 'word.docx')):
        src = ROOT / 'out' / name
        if not src.exists():
            return f'OpenPub made no {to}: {said}'
        shutil.move(src, folder / to)
    (folder / 'word.pdf').unlink(missing_ok=True)
    started = time.time()
    said = run_ps('docx-check.ps1', '-Docx', folder / 'word.docx', '-Pdf', folder / 'word.pdf', timeout=900)
    if 'opened OK' not in said or not (folder / 'word.pdf').exists():
        if said == 'TIMEOUT':
            # the Word this started is still waiting (for a message nobody can see): stop that one only
            subprocess.run(['powershell', '-NoProfile', '-Command', f"Get-CimInstance Win32_Process -Filter \"Name='WINWORD.EXE'\" | Where-Object {{ $_.CommandLine -match 'Embedding|Automation' -and $_.CreationDate -gt (Get-Date).AddSeconds(-{int(time.time() - started) + 5}) }} | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force }}"], capture_output=True)
        return 'Word could not open the document: ' + said.strip()[-200:]
    return None


def words(doc, i):
    """The words of a page: (text, left, bottom) of each word's first letter - the letter's own
    outline, in points from the top left. (Not the box a PDF gives the letter's font: the PDFs
    of OpenPub and of Word describe the same font with different heights, which put every word
    of Word's 3 to 6 pt "lower" than OpenPub's when the two were in the same place - how the
    first results, of 0.3.48, were measured.)"""
    page = doc[i]
    height = page.get_height()
    text = page.get_textpage()
    n = text.count_chars()
    chars = text.get_text_range(0, n) if n else ''
    if len(chars) != n:  # (letters outside the usual range: ask one at a time)
        chars = ''.join((text.get_text_range(k, 1) or ' ')[:1] for k in range(n))
    out, word, box = [], '', None
    for k, c in enumerate(chars + ' '):
        if c == '\x02':
            # a word broken at the end of a line: its two parts are two words, the first ending in
            # a hyphen (a PDF that holds the hyphen as a letter of its own already reads that way)
            if word:
                out.append((word + '\u2010', box[0], height - box[1]))
            word, box = '', None
            continue
        if c in BULLETS:
            c = '\u2022'
        elif c == '-':
            c = '\u2010'
        if c.isspace() or k >= n:
            if word:
                out.append((word, box[0], height - box[1]))
            word, box = '', None
            continue
        if c in SKIP:
            continue
        if box is None:
            left, bottom, right, top = text.get_charbox(k)
            box = (left, bottom)
        word += c
    return out


def join_broken(ws):
    """A word broken at the end of a line ("mes-" / "sage") as one word where its first part is:
    the two PDFs keep such a word differently (Word's as one word, OpenPub's as two)."""
    out, k = [], 0
    while k < len(ws):
        t, x, y = ws[k]
        if t.endswith('\u2010') and len(t) > 1 and k + 1 < len(ws) and ws[k + 1][2] - y > 2 and ws[k + 1][0][:1].islower():
            out.append((t[:-1] + ws[k + 1][0], x, y))
            k += 2
        else:
            out.append(ws[k])
            k += 1
    return out


def compare_words(a, b):
    a, b = join_broken(a), join_broken(b)
    by = {}
    for k, w in enumerate(b):
        by.setdefault(w[0], []).append(k)
    used, dist = set(), []
    lost = 0
    # nearest pairs first, word by word
    pairs = []
    for w in a:
        cands = by.get(w[0])
        if not cands:
            lost += 1
            continue
        pairs.append((w, cands))
    todo = []
    for w, cands in pairs:
        for k in cands:
            todo.append((((w[1] - b[k][1]) ** 2 + (w[2] - b[k][2]) ** 2) ** 0.5, id(w), k))
    todo.sort()
    done = set()
    for d, wid, k in todo:
        if wid in done or k in used:
            continue
        done.add(wid)
        used.add(k)
        dist.append(d)
    lost += len(pairs) - len(done)
    return {'words': len(a), 'in_place': sum(d <= IN_PLACE for d in dist), 'near': sum(IN_PLACE < d <= NEAR for d in dist),
            'moved': sum(d > NEAR for d in dist), 'lost': lost, 'extra': len(b) - len(used)}


def picture_score(a, i, b, j):
    x = pdfpages.picture(a, i, 36, grey=True)
    y = pdfpages.picture(b, j, 36, grey=True).resize(x.size)
    return float(np.abs(np.asarray(x, float) - np.asarray(y, float)).mean())


def offset(a, i, b, j):
    """How far Word's page is shifted against OpenPub's, in points: the largest of the shifts
    that line up the ink of the top, bottom, left and right parts of the two pages (drawn at
    144 dpi, so to the nearest half point; 6 means "6 or more")."""
    from PIL import Image
    x = pdfpages.picture(a, i, 144, grey=True)
    y = pdfpages.picture(b, j, 144, grey=True).resize(x.size, Image.LANCZOS)
    X, Y = 255 - np.asarray(x, float), 255 - np.asarray(y, float)
    h, w = X.shape
    worst = 0.0
    for axis, n in ((1, h), (0, w)):
        px, py = X.sum(axis), Y.sum(axis)
        for lo, hi in ((n // 20, n // 3), (2 * n // 3, n - n // 20)):
            if px[lo:hi].sum() < 1000:
                continue  # (nothing drawn in that part of the page)
            d = min(range(-12, 13), key=lambda s: np.abs(px[lo:hi] - py[lo + s:hi + s]).sum())
            worst = max(worst, abs(d) / 2)
    return worst


def compare(folder):
    a, b = pdfpages.open_pdf(folder / 'openpub.pdf'), pdfpages.open_pdf(folder / 'word.pdf')
    pages = []
    for i in range(len(a)):
        if i >= len(b):
            pages.append({'words': len(words(a, i)), 'in_place': 0, 'near': 0, 'moved': 0, 'lost': len(words(a, i)), 'extra': 0, 'picture': 255.0})
            continue
        r = compare_words(words(a, i), words(b, i))
        r['picture'] = round(picture_score(a, i, b, i), 2)
        r['offset'] = offset(a, i, b, i)
        pages.append(r)
    return {'pages': pages, 'openpub_pages': len(a), 'word_pages': len(b)}


def total(pages):
    t = {k: sum(p[k] for p in pages) for k in ('words', 'in_place', 'near', 'moved', 'lost', 'extra')}
    t['picture'] = round(sum(p['picture'] for p in pages) / max(1, len(pages)), 2)
    return t


def line(name, t, extra=''):
    w = max(1, t['words'])
    return f"{name:40.40} {t['words']:7d} {100 * t['in_place'] / w:8.1f}% {100 * t['near'] / w:6.1f}% {100 * t['moved'] / w:6.1f}% {100 * t['lost'] / w:6.1f}% {t['picture']:8.2f}{extra}"


def main():
    args = sys.argv[1:]
    save, against = None, None
    if '--save' in args:
        i = args.index('--save')
        save = args[i + 1]
        del args[i:i + 2]
    if '--against' in args:
        i = args.index('--against')
        against = args[i + 1]
        del args[i:i + 2]
    probes, reuse, pictures, same = '--probes' in args, '--reuse' in args, '--pictures' in args, '--same' in args
    want = [a for a in args if not a.startswith('--')]
    docs = [(s, p) for s, p in samples() if probes or s in want or p.parent.name != 'probe']
    docs.append(('designs', ROOT / 'app' / 'fixtures' / '0.3.47.opub'))
    if want:
        docs = [d for d in docs if d[0] in want]
    results = {}
    print(f"{'publication':40} {'words':>7} {'in place':>9} {'near':>7} {'moved':>7} {'lost':>7} {'picture':>8}")
    for slug, pub in docs:
        folder = OUT / 'pictures' / slug if pictures else OUT / 'same' / slug if same else OUT / slug
        problem = None if reuse and (folder / 'word.pdf').exists() else export(pub, folder, 'dvo-export-pictures.js' if pictures else 'dvo-export-same.js' if same else 'dvo-export.js')
        if problem:
            print(f'{slug:40.40} FAILED: {problem}')
            results[slug] = {'problem': problem}
            continue
        r = compare(folder)
        results[slug] = r
        note = '' if r['openpub_pages'] == r['word_pages'] else f"   pages: OpenPub {r['openpub_pages']}, Word {r['word_pages']}"
        if pictures:
            note += f"   largest shift of a page: {max((p.get('offset', 6.0) for p in r['pages']), default=0):.1f} pt"
        print(line(slug, total(r['pages']), note), flush=True)
    good = [p for r in results.values() if 'pages' in r for p in r['pages']]
    print(line('ALL', total(good)))
    worst = sorted(((p['moved'] + p['lost'], slug, i + 1, p) for slug, r in results.items() if 'pages' in r for i, p in enumerate(r['pages'])), key=lambda x: -x[0])[:12]
    print('\nPages with the most words moved or lost:')
    for n, slug, page, p in worst:
        if n:
            print(f"  {slug} p{page}: {p['moved']} moved, {p['lost']} lost of {p['words']} (picture {p['picture']})")
    if save:
        (OUT / f'{save}.json').write_text(json.dumps(results), encoding='utf-8')
        print(f'\nsaved as out/dvo/{save}.json')
    if against:
        old = json.loads((OUT / f'{against}.json').read_text(encoding='utf-8'))
        print(f'\nSince "{against}" (in place, picture):')
        for slug, r in results.items():
            o = old.get(slug)
            if not o or 'pages' not in o or 'pages' not in r:
                continue
            a, b = total(o['pages']), total(r['pages'])
            pa, pb = 100 * a['in_place'] / max(1, a['words']), 100 * b['in_place'] / max(1, b['words'])
            worse = [i + 1 for i, (x, y) in enumerate(zip(o['pages'], r['pages'])) if y['in_place'] < x['in_place'] - max(3, 0.02 * x['words'])]
            print(f"  {slug:40.40} {pa:6.1f}% -> {pb:6.1f}%   {a['picture']:6.2f} -> {b['picture']:6.2f}" + (f'   WORSE on pages {worse[:15]}' if worse else ''))
    failed = [s for s, r in results.items() if 'problem' in r]
    print(f'\nSUMMARY {len(results) - len(failed)} compared, {len(failed)} FAILED')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
