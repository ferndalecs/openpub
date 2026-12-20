"""Checks that a PDF has links to the given addresses (tools/suites.ps1 runs it after
tools/pastetest.js and tools/gaptest.js):

python tools/pdflinks.py out/paste-look.pdf https://www.example.org/words https://example.org/object

A link in a PDF is an annotation with the address as its /URI. Prints OK / FAIL lines and a
SUMMARY line; exits 1 if anything failed.
"""
import re, sys, zlib

path, want = sys.argv[1], sys.argv[2:]
okN = failN = 0


def check(name, cond, detail=''):
    global okN, failN
    okN, failN = okN + bool(cond), failN + (not cond)
    print(('OK   ' if cond else 'FAIL ') + name + ('' if cond or detail == '' else ' -- ' + str(detail)))


try:
    data = open(path, 'rb').read()
except OSError as e:
    data = b''
    check(f'{path} can be read', False, e)
# the addresses may be in plain objects or inside compressed object streams
parts = [data]
for m in re.finditer(rb'stream\r?\n(.*?)\r?\nendstream', data, re.S):
    try:
        parts.append(zlib.decompress(m.group(1)))
    except zlib.error:
        pass
found = set()
for part in parts:
    for u in re.findall(rb'/URI\s*\(((?:[^()\\]|\\.)*)\)', part):
        found.add(re.sub(rb'\\(.)', rb'\1', u).decode('latin-1'))
if data:
    check(f'{path} is a PDF', data[:5] == b'%PDF-')
    for u in want:
        check(f'the PDF has a link to {u}', u in found, sorted(found))
print(f'SUMMARY {okN} OK, {failN} FAIL')
sys.exit(1 if failN else 0)
