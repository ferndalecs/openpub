"""Guards the importer: the model read from each sample .pub is compared with a copy stored
earlier, so a change to core/ that alters what a Publisher file opens as is seen at once (and
is either intended or a mistake).

python tools/modelsnap.py            compare every sample with its stored copy
python tools/modelsnap.py --bless    store the copies as they are read now
python tools/modelsnap.py <slug>     one sample, listing every difference

The copies live in out/modelsnap/ (not in the repository: the samples are other people's
publications). Run `cargo build -p openpub-core` first. Fonts' measurements are left out: they
depend on the computer.
"""
import json, pathlib, subprocess, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import quiet  # noqa: E402,F401  (pubdump starts without a console window)
from samples import samples  # noqa: E402

sys.stdout.reconfigure(encoding='utf-8', errors='replace')  # (names and words in Welsh)

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXE = ROOT / 'target' / 'debug' / 'pubdump.exe'
STORE = ROOT / 'out' / 'modelsnap'


def model(pub):
    out = subprocess.run([str(EXE), 'json', str(pub)], capture_output=True)
    doc = json.loads(out.stdout.decode('utf-8'))
    doc.pop('fonts', None)
    return doc


def differences(a, b, path='', out=None):
    """Paths at which two JSON values differ."""
    out = [] if out is None else out
    if type(a) is not type(b):
        out.append(f'{path}: {json.dumps(a)[:60]} -> {json.dumps(b)[:60]}')
    elif isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a:
                out.append(f'{path}.{k}: (new) {json.dumps(b[k])[:60]}')
            elif k not in b:
                out.append(f'{path}.{k}: (gone) {json.dumps(a[k])[:60]}')
            else:
                differences(a[k], b[k], f'{path}.{k}', out)
    elif isinstance(a, list):
        if len(a) != len(b):
            out.append(f'{path}: {len(a)} -> {len(b)} items')
        for i, (x, y) in enumerate(zip(a, b)):
            differences(x, y, f'{path}[{i}]', out)
    elif a != b:
        out.append(f'{path}: {json.dumps(a)[:60]} -> {json.dumps(b)[:60]}')
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    bless = '--bless' in sys.argv
    STORE.mkdir(parents=True, exist_ok=True)
    changed = 0
    for slug, pub in samples():
        if args and slug not in args:
            continue
        now = model(pub)
        file = STORE / (slug + '.json')
        if bless or not file.exists():
            file.write_text(json.dumps(now), encoding='utf-8')
            print(f'{slug:42} stored')
            continue
        diffs = differences(json.loads(file.read_text(encoding='utf-8')), now)
        if diffs:
            changed += 1
            print(f'{slug:42} {len(diffs)} differences')
            for d in diffs[:None if args else 5]:
                print('    ' + d)
        else:
            print(f'{slug:42} same')
    print(f'SUMMARY {changed} changed')
    sys.exit(1 if changed else 0)


if __name__ == '__main__':
    main()
