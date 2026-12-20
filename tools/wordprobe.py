"""Measures where Word puts lines of text, for the Word export that has to look like the page.

python tools/wordprobe.py [--reuse]

Writes out/wordprobe/probe.docx: one page for each font, size and line-spacing rule, holding
three lines "Hxg" at the top of the page (top margin 72 pt). Word turns it into a PDF
(tools/docx-check.ps1) and the baselines of the three lines are read back. Printed for each
case, in units of the font size ("em"):

  first   the first line's baseline below the top margin
  pitch   the distance from one baseline to the next

"auto 1.0" is Word's single spacing; "auto k" a multiple of it; "exact k" lines exactly k x the
font size apart; "least k" at least that. What these numbers say about Word's rules is written
up in core/src/docx.rs where the export uses them.

Needs Microsoft Word, pypdfium2. Word is run out of sight.
"""
import pathlib, subprocess, sys, zipfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pdfpages  # noqa: E402
import quiet  # noqa: E402,F401

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'out' / 'wordprobe'
FONTS = ['Calibri', 'Arial', 'Times New Roman', 'Comic Sans MS', 'Georgia', 'Verdana', 'Arial Black', 'Cambria', 'Century Gothic', 'Segoe UI', 'Tahoma', 'Courier New', 'Impact', 'Trebuchet MS']
SIZES = [12, 30]
RULES = [('auto', 1.0), ('auto', 0.8), ('auto', 1.5), ('exact', 0.9), ('exact', 1.2), ('exact', 1.6), ('least', 0.9), ('least', 1.6)]
TOP = 72
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'


def cases():
    return [(f, s, r, k) for f in FONTS for s in SIZES for r, k in RULES]


def spacing(size, rule, k):
    if rule == 'auto':
        return f'<w:spacing w:before="0" w:after="0" w:line="{round(240 * k)}" w:lineRule="auto"/>'
    return f'<w:spacing w:before="0" w:after="0" w:line="{round(size * k * 20)}" w:lineRule="{"exact" if rule == "exact" else "atLeast"}"/>'


def build(path):
    body = []
    for n, (font, size, rule, k) in enumerate(cases()):
        rpr = f'<w:rPr><w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}"/><w:sz w:val="{size * 2}"/><w:szCs w:val="{size * 2}"/></w:rPr>'
        brk = '<w:r><w:br w:type="page"/></w:r>' if n else ''
        runs = ''.join(f'<w:r>{rpr}<w:t>Hxg</w:t></w:r>' + ('<w:r>' + rpr + '<w:br/></w:r>' if i < 2 else '') for i in range(3))
        body.append(f'<w:p><w:pPr>{spacing(size, rule, k)}{rpr.replace("<w:rPr>", "<w:rPr>").replace("</w:rPr>", "</w:rPr>")}</w:pPr>{brk}{runs}</w:p>')
    doc = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="{W}"><w:body>{"".join(body)}'
           f'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="{TOP * 20}" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>')
    types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
             '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
             '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
             '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/></Types>')
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    doc_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/></Relationships>')
    # (the compatibility mode OpenPub's own documents ask for: read from one of them)
    settings = None
    for cand in sorted((ROOT / 'out').glob('*.docx')):
        try:
            with zipfile.ZipFile(cand) as z:
                s = z.read('word/settings.xml').decode('utf-8')
            if 'compatibilityMode' in s:
                settings = s
                break
        except (KeyError, zipfile.BadZipFile, OSError):
            continue
    if settings is None:
        settings = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings xmlns:w="{W}"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>'
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', types)
        z.writestr('_rels/.rels', rels)
        z.writestr('word/document.xml', doc)
        z.writestr('word/_rels/document.xml.rels', doc_rels)
        z.writestr('word/settings.xml', settings)


def baselines(doc, i):
    """The baselines of the H's on a page, in points from the top."""
    page = doc[i]
    height = page.get_height()
    text = page.get_textpage()
    n = text.count_chars()
    out = []
    for k in range(n):
        if text.get_text_range(k, 1) == 'H':
            left, bottom, right, top = text.get_charbox(k)
            out.append(height - bottom)
    return sorted(out)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    docx, pdf = OUT / 'probe.docx', OUT / 'probe.pdf'
    if '--reuse' not in sys.argv or not pdf.exists():
        build(docx)
        pdf.unlink(missing_ok=True)
        said = subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', str(ROOT / 'tools' / 'docx-check.ps1'), '-Docx', str(docx), '-Pdf', str(pdf)],
                              capture_output=True, text=True, encoding='utf-8', errors='replace', cwd=ROOT, timeout=900).stdout
        if 'opened OK' not in said:
            sys.exit('Word could not open the probe: ' + said[-300:])
    doc = pdfpages.open_pdf(pdf)
    all_cases = cases()
    if len(doc) != len(all_cases):
        sys.exit(f'{len(all_cases)} cases but {len(doc)} pages: a case ran over its page')
    print(f"{'font':18} {'size':>4}  {'rule':10} {'first':>7} {'pitch':>7}")
    rows = []
    for i, (font, size, rule, k) in enumerate(all_cases):
        b = baselines(doc, i)
        if len(b) != 3:
            print(f'{font:18} {size:4}  {rule} {k}: {len(b)} lines found')
            continue
        first, pitch = (b[0] - TOP) / size, (b[2] - b[0]) / 2 / size
        rows.append((font, size, rule, k, first, pitch))
        print(f'{font:18} {size:4}  {rule + " " + str(k):10} {first:7.3f} {pitch:7.3f}')
    import json
    (OUT / 'probe.json').write_text(json.dumps(rows), encoding='utf-8')



# ---- tables: where Word puts the text of a cell that has no margins --------------------------
# python tools/wordprobe.py --tables
# One page for each border width: a line of text (the reference), then a table of two rows and
# two columns (100 pt wide each, rows exactly 30 pt), every cell holding "H" in a paragraph with
# no indent, "exactly" 12 pt lines. Printed: how far right of the column's own start the H is
# (against the reference line's H, which starts at the margin), and how far its baseline is
# below the row's top (the table starts where the reference line ends).
def tables():
    widths = [0, 4, 8, 12, 18, 24, 36]  # eighths of a point
    rpr = '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>'
    para = lambda extra='': f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="exact"/><w:ind w:left="0" w:right="0" w:firstLine="0"/>{rpr}</w:pPr>{extra}<w:r>{rpr}<w:t>H</w:t></w:r></w:p>'
    body = []
    for n, sz in enumerate(widths):
        b = ''.join(f'<w:{side} w:val="single" w:sz="{sz}" w:space="0" w:color="000000"/>' for side in ('top', 'left', 'bottom', 'right')) if sz else ''
        tc = f'<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>{"<w:tcBorders>" + b + "</w:tcBorders>" if b else ""}<w:noWrap/><w:tcMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar></w:tcPr>{para()}</w:tc>'
        tr = f'<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="600" w:hRule="exact"/></w:trPr>{tc}{tc}</w:tr>'
        tbl = ('<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>'
               f'<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>{tr}{tr}</w:tbl>')
        brk = '<w:r><w:br w:type="page"/></w:r>' if n else ''
        body.append(para(brk) + tbl)
    doc = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="{W}"><w:body>{"".join(body)}{para()}'
           f'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="{TOP * 20}" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>')
    OUT.mkdir(parents=True, exist_ok=True)
    docx, pdf = OUT / 'tables.docx', OUT / 'tables.pdf'
    build(docx)
    with zipfile.ZipFile(docx) as z:
        parts = {n: z.read(n) for n in z.namelist()}
    parts['word/document.xml'] = doc.encode('utf-8')
    with zipfile.ZipFile(docx, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, data in parts.items():
            z.writestr(n, data)
    pdf.unlink(missing_ok=True)
    said = subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', str(ROOT / 'tools' / 'docx-check.ps1'), '-Docx', str(docx), '-Pdf', str(pdf)],
                          capture_output=True, text=True, encoding='utf-8', errors='replace', cwd=ROOT, timeout=900).stdout
    if 'opened OK' not in said:
        sys.exit('Word could not open the probe: ' + said[-300:])
    d = pdfpages.open_pdf(pdf)
    print(f"{'border pt':>9}  {'cell':8} {'right of its column':>20} {'baseline below row top':>24}")
    for i, sz in enumerate(widths):
        page = d[i]
        height = page.get_height()
        text = page.get_textpage()
        hs = []
        for k in range(text.count_chars()):
            if text.get_text_range(k, 1) == 'H':
                left, bottom, right, top = text.get_charbox(k)
                hs.append((height - bottom, left))
        hs.sort()
        if len(hs) < 5:
            print(f'{sz / 8:9.2f}  {len(hs)} letters found')
            continue
        (ref_y, ref_x), cells = hs[0], hs[1:5]
        table_top = ref_y - 0.8 * 12 + 12  # (the reference line: baseline 0.8 of its 12 pt below its top)
        cells.sort(key=lambda c: (round(c[0]), c[1]))
        for n, (y, x) in enumerate(cells):
            row, col = divmod(n, 2)
            print(f'{sz / 8:9.2f}  r{row + 1} c{col + 1}   {x - ref_x - 100 * col:20.2f} {y - table_top - 30 * row:24.2f}')


if '--tables' in sys.argv:
    tables()
    sys.exit(0)

if __name__ == '__main__':
    main()
