# What a tagged PDF tells a screen reader: python tools/pdftags.py file.pdf [page]
# (or: python tools/pdftags.py --check out/tags.pdf, for tools/tagtest.js)
# Prints language and title, then each page's structure: kind of element, its words or description.
import ctypes, sys
import pypdfium2 as p, pypdfium2.raw as r
def text(fn, *a):
    n = fn(*a, None, 0)
    if n <= 2: return ''
    b = ctypes.create_string_buffer(n); fn(*a, b, n); return b.raw[:n - 2].decode('utf-16-le')
def marked(page):
    # the words of each marked piece of the page
    tp, got = page.get_textpage(), {}
    def walk(count, get):
        for i in range(count):
            o = get(i)
            if r.FPDFPageObj_GetType(o) == r.FPDF_PAGEOBJ_FORM: walk(r.FPDFFormObj_CountObjects(o), lambda k, o=o: r.FPDFFormObj_GetObject(o, k)); continue
            m = r.FPDFPageObj_GetMarkedContentID(o)
            if m >= 0: got[m] = got.get(m, '') + (text(lambda *x: r.FPDFTextObj_GetText(o, tp, ctypes.cast(x[0], ctypes.POINTER(ctypes.c_ushort)) if x[0] else None, x[1])) if r.FPDFPageObj_GetType(o) == r.FPDF_PAGEOBJ_TEXT else '')
    walk(r.FPDFPage_CountObjects(page), lambda k: r.FPDFPage_GetObject(page, k))
    return got
def tree(page):
    words, out, t = marked(page), [], r.FPDF_StructTree_GetForPage(page)
    if not t: return out
    def go(e, deep):
        ids = [r.FPDF_StructElement_GetMarkedContentIdAtIndex(e, i) for i in range(max(0, r.FPDF_StructElement_GetMarkedContentIdCount(e)))]
        out.append((deep, text(r.FPDF_StructElement_GetType, e), text(r.FPDF_StructElement_GetAltText, e), ''.join(words.get(i, '') for i in ids), text(r.FPDF_StructElement_GetLang, e)))
        for i in range(max(0, r.FPDF_StructElement_CountChildren(e))):
            c = r.FPDF_StructElement_GetChildAtIndex(e, i)
            if c: go(c, deep + 1)
    for i in range(r.FPDF_StructTree_CountChildren(t)):
        c = r.FPDF_StructTree_GetChildAtIndex(t, i)
        if c: go(c, 0)
    r.FPDF_StructTree_Close(t); return out
def told(page):
    """What is read out, in order: [(kind, description, words)], pieces without a kind joined to what they are in."""
    out, stack = [], []
    for deep, kind, alt, w, lang in tree(page):
        while stack and stack[-1][0] >= deep: stack.pop()
        if kind in ('NonStruct', 'Div', 'Span', 'Document', 'Sect', 'Art') and not alt:
            if w: (stack[-1][1] if stack else out.append(['(loose)', '', '']) or out[-1])[2] += w
            continue
        out.append([kind, alt, w]); stack.append((deep, out[-1]))
    return out
def check_tags(name):
    ok = bad = 0
    def check(what, cond, detail=''):
        nonlocal ok, bad
        ok, bad = ok + bool(cond), bad + (not cond)
        print(('OK   ' if cond else 'FAIL ') + what + ('' if cond else f' -- {detail}'))
    d = p.PdfDocument(name); every = [told(g) for g in d]
    check('the PDF is tagged, with the name of the publication', r.FPDFCatalog_IsTagged(d) and d.get_metadata_value('Title') == 'Worksheet_8', d.get_metadata_value('Title'))
    got = next((t for t in every if any('A title first' in w for _, _, w in t)), [])
    flat = [(k, a or w.strip()) for k, a, w in got]
    at = lambda k, w: flat.index((k, w)) if (k, w) in flat else -1
    figs = [a for k, a, w in got if k == 'Figure']
    check('a title is a heading', at('H1', 'A title first') >= 0, flat)
    check('pictures and drawings with their descriptions', 'Hills, \u0175 & "sun"' in figs and 'A described box' in figs, figs)
    check('WordArt with its words', 'Big words' in figs, figs)
    check('a picture nobody described is told; decoration and plain shapes are not', figs.count('') == 1 and len(figs) == 4, figs)
    check('a table with its headings', [k for k, _, _ in got].count('TH') == 2 and [k for k, _, _ in got].count('TD') == 2, flat)
    seq = [at('H1', 'A title first'), at('Figure', 'A described box'), at('P', 'Cell 0'), at('P', 'Third in order'), at('Figure', 'Big words')]
    check('in the order of the page, not the order things were made', -1 not in seq and seq == sorted(seq), (seq, flat))
    langs = {l for g in d for _, _, _, _, l in tree(g) if l}
    check('the words keep their language', any(l.startswith('cy') for l in langs) and any(l.startswith('en') for l in langs), langs)
    check('empty lines say nothing', not any(k == 'P' and not w for k, w in flat), flat)
    print(f'SUMMARY {ok} OK, {bad} FAIL'); return bad
if __name__ == '__main__' and sys.argv[1] == '--check': sys.exit(1 if check_tags(sys.argv[2]) else 0)
if __name__ == '__main__':
    d = p.PdfDocument(sys.argv[1]); t = tree(d[0])
    print('title', repr(d.get_metadata_value('Title')), 'language', t[0][4] if t else '', 'tagged', bool(r.FPDFCatalog_IsTagged(d)))
    for i in ([int(sys.argv[2]) - 1] if len(sys.argv) > 2 else range(len(d))):
        print('page', i + 1)
        for kind, alt, w in told(d[i]): print(' ', kind, ('[' + alt + ']') if alt else '', w.strip()[:110])
