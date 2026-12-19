"""Checks what is inside Word documents the test suites export (tools/suites.ps1 runs it):

python tools/docx-inside.py picshape out/gap-picshape.docx
    a picture shown in an ellipse is a picture cut to an ellipse in Word
python tools/docx-inside.py wrap out/wrap-square.docx out/wrap-front.docx
    text keeps clear of an object set to "square", and not of one set "in front of text"

Each document must also be a sound .docx: a zip whose XML parts all parse. Prints OK / FAIL
lines and a SUMMARY line; exits 1 if anything failed. (How a document LOOKS in Word is
tools/docx-vs-openpub.py's job.)
"""
import re, sys, zipfile
import xml.etree.ElementTree as ET

okN = failN = 0


def check(name, cond, detail=''):
    global okN, failN
    okN, failN = okN + bool(cond), failN + (not cond)
    print(('OK   ' if cond else 'FAIL ') + name + ('' if cond or detail == '' else ' -- ' + str(detail)))


def body(path):
    """The document's main part, after checking the file is a sound .docx."""
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            bad = [n for n in names if n.endswith(('.xml', '.rels')) and not parses(z.read(n))]
            check(f'{path}: a .docx whose parts are all sound', 'word/document.xml' in names and '[Content_Types].xml' in names and not bad, bad or names[:5])
            return z.read('word/document.xml').decode('utf-8')
    except (OSError, zipfile.BadZipFile, KeyError) as e:
        check(f'{path}: a .docx whose parts are all sound', False, e)
        return ''


def parses(data):
    try:
        ET.fromstring(data)
        return True
    except ET.ParseError:
        return False


def left_indents(xml):
    return [int(v) for v in re.findall(r'<w:ind [^>]*w:left="(\d+)"', xml)]


what, files = sys.argv[1], sys.argv[2:]
if what == 'picshape':
    xml = body(files[0])
    pics = re.findall(r'<pic:pic\b.*?</pic:pic>', xml, re.S)
    check('the picture is in the document', len(pics) == 1, len(pics))
    check('...cut to an ellipse', bool(pics) and 'prst="ellipse"' in pics[0], re.findall(r'prst="(\w+)"', pics[0]) if pics else '')
elif what == 'wrap':
    square, front = body(files[0]), body(files[1])
    a, b = left_indents(square), left_indents(front)
    # (20 twips to the point: text beside the object starts well to the right of the rest)
    check('with "square", text beside the object is moved clear of it', bool(a) and bool(b) and max(a) > max(b) + 1000, [max(a, default=0), max(b, default=0)])
    check('with "in front of text", no text is moved', bool(b) and not (set(b) - set(a)) and len(a) == len(b), sorted(set(b) - set(a)))
else:
    sys.exit('unknown check ' + what)
print(f'SUMMARY {okN} OK, {failN} FAIL')
sys.exit(1 if failN else 0)
