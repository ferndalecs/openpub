"""Checks that every Rust crate built into OpenPub for Windows has a licence that lets OpenPub
stay MIT: one of the permissive licences below. A copyleft licence (GPL, LGPL, AGPL, MPL...)
or a crate with no stated licence fails the check.

python tools/licences.py            prints a count per licence and any crate that fails
python tools/licences.py --list     also lists every crate with its licence
python tools/licences.py --notices   also writes THIRD-PARTY-LICENSES.txt: the licence texts of
                                     every crate, which OpenPub shows under File > Options
                                     (the licences ask for this wherever the program is passed on)

Run it after adding or updating a dependency (it reads `cargo metadata`, so the crates must
have been downloaded once). Exits 1 if any crate fails.
"""
import collections, hashlib, json, pathlib, re, subprocess, sys

ALLOWED = {
    'MIT', 'MIT-0', 'Apache-2.0', 'Apache-2.0 WITH LLVM-exception', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC', 'Zlib',
    'Unlicense', 'CC0-1.0', 'BSL-1.0', 'Unicode-3.0', 'Unicode-DFS-2016',
}
TARGET = 'x86_64-pc-windows-msvc'


def allowed(expr):
    """An SPDX expression: `A OR B` needs one allowed licence, `A AND B` all of them."""
    expr = expr.replace('/', ' OR ')  # (the older way of writing "either")
    expr = re.sub(r'\s+', ' ', expr.replace('(', ' ( ').replace(')', ' ) ')).strip()
    tokens = expr.split(' ')
    pos = 0

    def term():
        nonlocal pos
        if tokens[pos] == '(':
            pos += 1
            v = either()
            pos += 1  # ')'
            return v
        name = tokens[pos]
        pos += 1
        if pos + 1 < len(tokens) and tokens[pos] == 'WITH':
            name += ' WITH ' + tokens[pos + 1]
            pos += 2
        return name in ALLOWED

    def both():
        nonlocal pos
        v = term()
        while pos < len(tokens) and tokens[pos] == 'AND':
            pos += 1
            v = term() and v
        return v

    def either():
        nonlocal pos
        v = both()
        while pos < len(tokens) and tokens[pos] == 'OR':
            pos += 1
            v = both() or v
        return v

    try:
        return either() and pos == len(tokens)
    except IndexError:
        return False


ROOT = pathlib.Path(__file__).resolve().parent.parent
NOTICE_NAMES = re.compile(r'^(licen[sc]e|copying|notice|unlicense|copyright)', re.I)


def notices(crates):
    """THIRD-PARTY-LICENSES.txt: each different licence text once, under the crates it comes with."""
    texts = collections.OrderedDict()  # hash -> [text, [crate lines]]
    bare = []
    for p in crates:
        if p.get('source') is None:
            continue  # OpenPub's own crates
        line = f"{p['name']} {p['version']} ({p.get('license') or 'no licence stated'})"
        folder = pathlib.Path(p['manifest_path']).parent
        files = sorted(f for f in folder.iterdir() if f.is_file() and NOTICE_NAMES.match(f.name) and f.stat().st_size < 200_000)
        if not files:
            bare.append(line)
        for f in files:
            text = f.read_text(encoding='utf-8', errors='replace').replace('\r\n', '\n').strip()
            key = hashlib.sha256(re.sub(r'\s+', ' ', text).encode('utf-8')).hexdigest()
            texts.setdefault(key, [text, []])[1].append(line)
    out = ['Licences of the parts of OpenPub', '=' * 32, '',
           'OpenPub itself is under the MIT licence (the first text below). It is built with the',
           'parts listed here, each under its own licence. This list is made by tools/licences.py.', '',
           '-' * 78, 'OpenPub', '', (ROOT / 'LICENSE').read_text(encoding='utf-8').strip(), '',
           '-' * 78, (ROOT / 'THIRD-PARTY-NOTICES.md').read_text(encoding='utf-8').strip(), '']
    hypher = ROOT / 'tools' / 'hyphen' / 'node_modules' / 'hypher' / 'BSD.txt'
    if not hypher.exists():
        sys.exit('tools/hyphen/node_modules is missing: run `npm install` in tools/hyphen first')
    out += ['-' * 78, 'Hypher 0.2.5 (BSD-3-Clause), in web/hyphen.js', '', hypher.read_text(encoding='utf-8').replace('\r\n', '\n').strip(), '']
    for text, names in texts.values():
        out += ['-' * 78] + sorted(set(names)) + ['', text, '']
    if bare:
        out += ['-' * 78, 'These come without a licence file of their own; the licence each states is in brackets:'] + sorted(bare) + ['']
    (ROOT / 'THIRD-PARTY-LICENSES.txt').write_text('\n'.join(out), encoding='utf-8', newline='\n')
    print(f'THIRD-PARTY-LICENSES.txt written: {len(texts)} different texts, {len(bare)} crates without a licence file')


def main():
    out = subprocess.run(['cargo', 'metadata', '--format-version', '1', '--filter-platform', TARGET, '--locked'], capture_output=True)
    if out.returncode:
        sys.exit('cargo metadata failed:\n' + out.stderr.decode('utf-8', 'replace')[-800:])
    meta = json.loads(out.stdout)
    used = {n['id'] for n in meta['resolve']['nodes']}
    crates = sorted((p for p in meta['packages'] if p['id'] in used), key=lambda p: p['name'])
    counts, bad = collections.Counter(), []
    for p in crates:
        lic = p.get('license') or ''
        counts[lic or '(none stated)'] += 1
        if '--list' in sys.argv:
            print(f"{p['name']:34} {p['version']:12} {lic or '(none stated)'}")
        if not lic or not allowed(lic):
            bad.append(f"{p['name']} {p['version']}: {lic or 'no licence stated'}")
    print(f'{len(crates)} crates in the Windows build')
    for lic, n in counts.most_common():
        print(f'{n:5}  {lic}')
    for b in bad:
        print('FAIL ' + b)
    if '--notices' in sys.argv:
        notices(crates)
    print(f'SUMMARY {len(crates) - len(bad)} OK, {len(bad)} FAIL')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    assert allowed('MIT OR Apache-2.0') and allowed('(MIT OR Apache-2.0) AND Unicode-3.0') and allowed('Apache-2.0 / MIT')
    assert allowed('GPL-3.0 OR MIT') and not allowed('GPL-3.0-only') and not allowed('MIT AND MPL-2.0') and not allowed('')
    assert allowed('Apache-2.0 WITH LLVM-exception OR MIT')
    main()
