"""Checks the pictures of pages that tools/pictest.js exported (tools/suites.ps1 runs it):

python tools/pagepics.py out/pagepics Worksheet_8 3

Under the folder there must be "<name> pictures" with one PNG per page and "<name> pictures (2)"
with one JPG per page, named "<name> - page 01.png" and so on, each a real picture of a page
(A4 at 150 dots per inch is 1240 x 1754). Prints OK / FAIL lines and a SUMMARY line; exits 1
if anything failed.
"""
import pathlib, struct, sys

root, name, pages = pathlib.Path(sys.argv[1]), sys.argv[2], int(sys.argv[3])
okN = failN = 0


def check(what, cond, detail=''):
    global okN, failN
    okN, failN = okN + bool(cond), failN + (not cond)
    print(('OK   ' if cond else 'FAIL ') + what + ('' if cond or detail == '' else ' -- ' + str(detail)))


def png_size(data):
    if data[:8] != b'\x89PNG\r\n\x1a\n' or data[12:16] != b'IHDR':
        return None
    return struct.unpack('>II', data[16:24])


def jpg_size(data):
    if data[:3] != b'\xff\xd8\xff':
        return None
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xff:
            return None
        marker, size = data[i + 1], struct.unpack('>H', data[i + 2:i + 4])[0]
        if 0xc0 <= marker <= 0xcf and marker not in (0xc4, 0xc8, 0xcc):
            h, w = struct.unpack('>HH', data[i + 5:i + 9])
            return w, h
        i += 2 + size
    return None


for folder, ext, size_of in ((f'{name} pictures', 'png', png_size), (f'{name} pictures (2)', 'jpg', jpg_size)):
    d = root / folder
    files = sorted(p.name for p in d.iterdir()) if d.is_dir() else []
    want = [f'{name} - page {n:02d}.{ext}' for n in range(1, pages + 1)]
    check(f'"{folder}" holds one .{ext} for each of the {pages} pages, and nothing else', files == want, files)
    sizes = []
    for f in files:
        data = (d / f).read_bytes()
        sizes.append((size_of(data), len(data)))
    check(f'...each a picture of a page (over 1000 dots each way, more than 5 KB)', bool(sizes) and all(s and s[0] > 1000 and s[1] > 1000 and n > 5000 for s, n in sizes), sizes)
    check('...all the same size', len({s for s, _ in sizes}) == 1, sizes)
check('no third folder was made', sorted(p.name for p in root.iterdir()) == [f'{name} pictures', f'{name} pictures (2)'] if root.is_dir() else False, sorted(p.name for p in root.iterdir()) if root.is_dir() else 'missing')
print(f'SUMMARY {okN} OK, {failN} FAIL')
sys.exit(1 if failN else 0)
