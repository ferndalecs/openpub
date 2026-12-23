"""Looks inside a PDF: `python tools/parkpdf.py file.pdf <pages> [words that must not be in it...]`"""
import sys
import pypdfium2 as pdfium

ok = fail = 0
def check(name, cond, detail=''):
    global ok, fail
    ok, fail = ok + bool(cond), fail + (not cond)
    if not cond: print('FAIL', name, detail)

try:
    d = pdfium.PdfDocument(sys.argv[1])
    text = ' '.join(p.get_textpage().get_text_range() for p in d)
    check('as many pages as the publication', len(d) == int(sys.argv[2]), f'{len(d)}, not {sys.argv[2]}')
    check('the words on the pages are there', 'On page one' in text, text[:80])
    for w in sys.argv[3:]: check(f'"{w}" is not printed', w not in text)
except Exception as e:
    check('the PDF can be read', False, e)
print(f'SUMMARY {ok} OK, {fail} failed')
