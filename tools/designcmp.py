"""Compares OpenPub with Publisher on Publisher's own designs (tools/makedesigns.vbs), page by page.

python tools/designcmp.py <file.pub> [...]     (wildcards allowed; each needs its .pdf beside it)

For each file: a difference score per page (0 = identical, as tools/check.py), the letters in
Publisher's PDF that OpenPub didn't read (not for cards and labels: several to a sheet), and what OpenPub says it lost. Pictures of the pages
(ours | Publisher's) go to out/designs-cmp/<name>-N.png and the scores to out/designs-cmp.json,
with the change since the last run.
"""
import collections, concurrent.futures, glob, json, os, pathlib, re, subprocess, sys, tempfile, threading
import pypdfium2 as pdfium
from PIL import Image, ImageChops, ImageStat
ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
import quiet  # noqa: E402,F401  (programs it starts open no console windows)
sys.stdout.reconfigure(encoding='utf-8')
EDGE = next(p for p in (r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe') if os.path.exists(p))
EXE = str(ROOT / 'target' / 'debug' / 'pubdump.exe')
OUT = ROOT / 'out' / 'designs-cmp'
OUT.mkdir(parents=True, exist_ok=True)
K = 1.5 * 96 / 72  # pixels to a point, 144 dpi
lock = threading.Lock()  # pdfium isn't safe in several threads


def words(doc):
    out = []

    def walk(s):
        boxes = ([s['text']] if s.get('text') else []) + ((s.get('table') or {}).get('cells') or [])
        for b in boxes:
            out.extend(r['text'] for q in b['paras'] for r in q['runs'])
        if s.get('wordart'):
            out.append(s['wordart'].get('text', ''))
        for c in s.get('children') or []:
            walk(c)
    for page in doc['pages']:
        for s in page['shapes']:
            walk(s)
    return collections.Counter(re.sub(r'\W', '', ''.join(out)).lower())


def page_picture(html, n, w, h, path):
    url = (html / 'index.html').resolve().as_uri() + f'?page={n}&scale=1.5'
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        subprocess.run([EDGE, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', f'--user-data-dir={profile}',
                        f'--window-size={w},{h}', f'--screenshot={path}', '--virtual-time-budget=5000', url],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)


def one(f):
    f = pathlib.Path(f)
    name = f.stem
    r = subprocess.run([EXE, 'json', str(f)], capture_output=True)
    if r.returncode:
        return name, {}, [], 'NOT READ: ' + r.stderr.decode('utf-8', 'replace')[-200:]
    doc = json.loads(r.stdout)
    html = ROOT / 'out' / 'designs-html' / name
    subprocess.run([EXE, 'html', str(f), str(html)], check=True, stdout=subprocess.DEVNULL)
    with lock:
        pdf = pdfium.PdfDocument(str(f.with_suffix('.pdf')))
        text = ''.join(p.get_textpage().get_text_range() for p in pdf)
        truth = [p.render(scale=K).to_pil().convert('RGB') for p in pdf] if max(pdf[0].get_size()) < 2000 else []
    shots = sorted(f.parent.glob(name + '-p*.png'))  # the pages themselves, where the PDF has them several to a sheet
    if shots:
        truth = [Image.open(q).convert('RGB').resize((round(doc['width'] * K), round(doc['height'] * K)), Image.LANCZOS) for q in shots]
    gone = collections.Counter(re.sub(r'\W', '', text).lower()) - words(doc) if not shots else {}
    notes = [] if len(truth) == len(doc['pages']) else [f'{len(doc["pages"])} pages, {len(truth)} in the PDF']
    if doc.get('losses'):
        notes.append(str(doc['losses']))
    if sum(gone.values()):
        notes.append('letters missing: ' + ''.join(f'{c}{n} ' for c, n in gone.most_common(8)))
    scores = {}
    for i, t in enumerate(truth[:len(doc['pages'])]):
        w, h = t.size
        if abs(w - doc['width'] * K) > 4 or abs(h - doc['height'] * K) > 4:
            notes.append(f'p{i + 1}: another size in the PDF ({w / K:.0f} x {h / K:.0f}, here {doc["width"]:.0f} x {doc["height"]:.0f})')
            continue
        ours = OUT / f'{name}-{i + 1}-ours.png'
        page_picture(html, i + 1, w, h, ours)
        o = Image.new('RGB', (w, h), 'white')
        o.paste(Image.open(ours).convert('RGB'), (0, 0))
        ours.unlink()
        side = Image.new('RGB', (w * 2 + 10, h), (255, 0, 255))
        side.paste(o, (0, 0))
        side.paste(t, (w + 10, 0))
        side.save(OUT / f'{name}-{i + 1}.png')
        a, b = (x.convert('L').resize((w // 4, h // 4), Image.BOX) for x in (o, t))
        scores[str(i + 1)] = round(ImageStat.Stat(ImageChops.difference(a, b)).mean[0], 2)
    return name, scores, notes, None


if __name__ == '__main__':
    files = sorted({f for a in sys.argv[1:] for f in glob.glob(a) if os.path.exists(f[:-4] + '.pdf')})
    keep = ROOT / 'out' / 'designs-cmp.json'
    old = json.loads(keep.read_text()) if keep.exists() else {}
    new = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for name, scores, notes, bad in pool.map(one, files):
            new[name] = scores
            was = old.get(name, {})
            cells = ' '.join(f'p{n} {v:.1f}' + (f' (was {was[n]:.1f})' if n in was and abs(was[n] - v) > 0.05 else '') for n, v in scores.items())
            print(f'{name:9} {bad or cells}   {"; ".join(notes)}', flush=True)
    vals = [v for s in new.values() for v in s.values()]
    both = [(old[k][n], v) for k, s in new.items() for n, v in s.items() if n in old.get(k, {})]
    print(f'SUMMARY {len(files)} files, {len(vals)} pages, mean {sum(vals) / max(1, len(vals)):.2f}' + (f' (the same pages last time {sum(a for a, _ in both) / len(both):.2f}, now {sum(b for _, b in both) / len(both):.2f})' if both else ''))
    keep.write_text(json.dumps({**old, **new}, indent=1))
