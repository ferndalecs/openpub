"""Compares the links between pages in OpenPub's PDF with those in Publisher's own PDF of the same
publication (tools/suites.ps1 runs it after tools/objlinktest.js):

python tools/pdfpagelinks.py out/objlink.pdf samples/probe/probe-links.pdf

Every link of Publisher's has to be in OpenPub's, in the same place and to the same page or address
(but the ones to a file on a disk, which OpenPub doesn't keep). Prints OK / FAIL lines and a SUMMARY
line; exits 1 if anything failed.
"""
import ctypes, sys
import pypdfium2 as pdfium, pypdfium2.raw as raw


def links(path):
    d, out = pdfium.PdfDocument(path), []
    for i, page in enumerate(d):
        h, pos, link = page.get_height(), ctypes.c_int(0), raw.FPDF_LINK()
        while raw.FPDFLink_Enumerate(page.raw, ctypes.byref(pos), ctypes.byref(link)):
            r = raw.FS_RECTF()
            raw.FPDFLink_GetAnnotRect(link, ctypes.byref(r))
            action = raw.FPDFLink_GetAction(link)
            dest = raw.FPDFLink_GetDest(d.raw, link) or (action and raw.FPDFAction_GetDest(d.raw, action))
            if dest:
                to = raw.FPDFDest_GetDestPageIndex(d.raw, dest) + 1
            else:
                b = ctypes.create_string_buffer(3000)
                raw.FPDFAction_GetURIPath(d.raw, action, b, 3000)
                to = b.value.decode('latin-1')
            out.append((i + 1, r.left, h - r.top, to))
    return out


failed = 0
ours, theirs = links(sys.argv[1]), [x for x in links(sys.argv[2]) if not str(x[3]).startswith('file:')]
for p, x, y, to in theirs:
    near = [o for o in ours if o[0] == p and abs(o[1] - x) < 6 and abs(o[2] - y) < 6]
    ok = any(o[3] == to for o in near)
    failed += not ok
    print(('OK   ' if ok else 'FAIL ') + f'page {p}, link at {x:.0f},{y:.0f} goes to {to}' + ('' if ok else f' -- {near}'))
ok = len(ours) == len(theirs) and len(theirs) > 10
failed += not ok
print(('OK   ' if ok else 'FAIL ') + f'as many links as Publisher has ({len(ours)} and {len(theirs)})')
print(f'SUMMARY {len(theirs) + 1 - failed} OK, {failed} FAIL')
sys.exit(1 if failed else 0)
