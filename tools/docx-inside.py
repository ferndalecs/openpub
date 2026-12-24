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
elif what == 'frames':
    # (tools/framestest.js) pictures in frames and captions: the words go, the offer to add a picture doesn't
    xml = body(files[0])
    words = ''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', xml)).replace('\u00ad', '')
    check('a caption is in the document', 'Year 7 at the beach' in words, words[-300:])
    check('the offer to add a picture is not', 'Click to add' not in xml)
    pics = re.findall(r'<pic:pic\b.*?</pic:pic>', xml, re.S)
    check('the pictures are cut to their frames', len(pics) >= 5 and any('<a:srcRect' in p for p in pics), len(pics))
elif what == 'wrap':
    square, front = body(files[0]), body(files[1])
    a, b = left_indents(square), left_indents(front)
    # (20 twips to the point: text beside the object starts well to the right of the rest)
    check('with "square", text beside the object is moved clear of it', bool(a) and bool(b) and max(a) > max(b) + 1000, [max(a, default=0), max(b, default=0)])
    check('with "in front of text", no text is moved', bool(b) and not (set(b) - set(a)) and len(a) == len(b), sorted(set(b) - set(a)))
elif what == 'textlook':
    # (tools/pastetest.js) linked words are a hyperlink, highlighting is shading
    xml = body(files[0])
    with zipfile.ZipFile(files[0]) as z:
        rels = z.read('word/_rels/document.xml.rels').decode('utf-8')
    links = re.findall(r'<w:hyperlink [^>]*r:id="(\w+)"[^>]*>(.*?)</w:hyperlink>', xml, re.S)
    words = [(i, ''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', inner))) for i, inner in links]
    check('the linked words are a hyperlink in the document', any(t == 'two' for _, t in words), words)
    ids = [i for i, t in words if t == 'two']
    target = re.search(r'<Relationship Id="%s"[^>]*Target="([^"]*)"[^>]*TargetMode="External"' % ids[0], rels) if ids else None
    check('...to their address', bool(target) and target.group(1) == 'https://www.example.org/words', target.group(1) if target else rels[-300:])
    check('the linked object keeps its link too', 'https://example.org/object' in rels)
    check('highlighting is in the document as shading', '<w:shd w:val="clear" w:color="auto" w:fill="00FFFF"/>' in xml, re.findall(r'<w:shd [^>]*>', xml)[:5])
    check('no address other than the two links is in the document\'s links', sorted(set(re.findall(r'Target="(https?:[^"]*)"', rels))) == ['https://example.org/object', 'https://www.example.org/words'], re.findall(r'Target="(https?:[^"]*)"', rels))
elif what == 'piclook':
    # (tools/pictest.js) a see-through picture keeps its see-through in Word
    xml = body(files[0])
    blips = re.findall(r'<a:blip\b[^>]*>.*?</a:blip>', xml, re.S)
    check('the watermark picture is in the document, 80% see-through', any('<a:alphaModFix amt="20000"/>' in b for b in blips), [b[:160] for b in blips][-3:])
elif what == 'pagepics':
    # (tools/pictest.js) a Word document whose pages are pictures: python docx-inside.py pagepics file.docx <pages>
    xml = body(files[0])
    pages = int(files[1])
    with zipfile.ZipFile(files[0]) as z:
        media = sorted(n for n in z.namelist() if n.startswith('word/media/'))
        sizes = [z.getinfo(n).file_size for n in media]
        heads = [z.read(n)[:3] for n in media]
    paras = re.findall(r'<w:p>.*?</w:p>', xml, re.S)
    check(f'one paragraph for each of the {pages} pages, each holding one picture in the line of text', len(paras) == pages and all(p.count('<wp:inline') == 1 and '<wp:anchor' not in p for p in paras), [len(paras), pages])
    check('one picture file for each page, each a PNG or a JPG of some size', len(media) == pages and all(h in (b'\x89PN', b'\xff\xd8\xff') for h in heads) and all(s > 5000 for s in sizes), list(zip(media, sizes)))
    size = re.search(r'<w:pgSz w:w="(\d+)" w:h="(\d+)"', xml)
    check('the pages are A4 with no margins', bool(size) and size.groups() == ('11906', '16838') and 'w:top="0" w:right="0" w:bottom="0" w:left="0"' in xml, size.groups() if size else xml[-300:])
    ext = re.search(r'<wp:extent cx="(\d+)" cy="(\d+)"', xml)
    cx, cy = (int(v) for v in ext.groups()) if ext else (0, 0)
    check('each picture is a hair smaller than the page (so no empty pages come between them)', 0 < 16838 * 635 - cy <= 13000 and 0 < 11906 * 635 - cx <= 13000, [cx, cy])
    descrs = re.findall(r'<wp:docPr [^>]*descr="([^"]*)"', xml)
    check('each picture is described by its page\'s words (for screen readers)', len(descrs) == pages and descrs[0].startswith(f'Page 1 of {pages}') and any('Programming Challenge' in d for d in descrs), [d[:60] for d in descrs])
elif what == 'same':
    # (tools/sametest.js) the Word document that looks the same: every line a paragraph of its own
    xml = body(files[0])
    paras = re.findall(r'<w:p>.*?</w:p>', xml, re.S)
    words = lambda p: ''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', p))
    exact = [p for p in paras if 'w:lineRule="exact"' in p and words(p).strip()]
    lines = [words(p) for p in exact]
    fox = [l for l in lines if l.startswith('The quick')]
    check('the text box\'s lines are paragraphs of one line each, with "exactly" line spacing', len(fox) == 1 and 'fox' not in ''.join(l for l in lines if l.startswith('The quick') and len(l) > 60) and any(l.endswith('again') for l in lines), lines[:6])
    check('...none of them left to Word to wrap or hyphenate', all('<w:suppressAutoHyphens/>' in p and '<w:br' not in p for p in exact) and len(exact) >= 14, len(exact))
    check('...each starting at its own left indent', all(re.search(r'<w:ind w:left="-?\d+" w:right="0" w:firstLine="0"/>', p) for p in exact))
    check('a word broken at the end of a line ends in a hyphen', any(l.endswith('-') for l in lines) and 'internationalisation' in ''.join(lines).replace('-', ''), [l for l in lines if 'inter' in l or l.endswith('-')])
    bullets = [p for p in exact if words(p).startswith('\u2022')]
    check('a bullet is followed by a tab to where its words start', len(bullets) == 2 and all('<w:tabs><w:tab w:val="left" w:pos="' in p and '<w:tab/>' in p for p in bullets), [words(p) for p in bullets])
    check('words after a tab start at a tab stop of their own', any(words(p) == 'NameScore' and p.count('<w:tab/>') == 1 for p in exact), [l for l in lines if 'Name' in l])
    check('a table\'s rows are exactly as tall as on the page, and its cells never wrap', 'w:hRule="exact"' in xml and xml.count('<w:noWrap/>') >= 4 and 'Topleft' in ''.join(lines).replace(' ', ''))
    check('words in a font that isn\'t installed are written in the font they were drawn in', 'Zzyzx' not in xml and any('Calibri' in p and words(p).replace(' ', '') == 'Nosuchfont' for p in exact))
    check('the turned box\'s text is in a turned frame of its own', bool(re.search(r'<a:xfrm rot="1800000">', xml)))
    # WordArt and the pattern-filled shape: pictures, described for a screen reader; no WordArt of Word's own
    described = re.findall(r'<wp:docPr [^>]*name="(WordArt|Shape) \d+"[^>]*descr="([^"]*)"', xml)
    check('WordArt is in the document as a picture of itself, with its words as the description', ('WordArt', 'Your text') in described and 'fromWordArt' not in xml and 'prstTxWarp' not in xml, described)
    with zipfile.ZipFile(files[0]) as z:
        pngs = [n for n in z.namelist() if n.startswith('word/media/') and n.endswith('.png')]
    check('...and so is the shape filled with a pattern (two pictures in the file)', len(pngs) >= 2 and len(re.findall(r'<pic:pic\b', xml)) >= 2, pngs)
    spaced = re.findall(r'<w:spacing w:val="(-?\d+)"/>', xml)
    check('words and spaces are fitted to their widths (a little closer or further apart, never much)', len(spaced) > 5 and all(abs(int(v)) < 200 for v in spaced), spaced[:10])
elif what == 'pagelinks':
    # (tools/objlinktest.js) links to pages: words to a bookmark, objects through a relationship
    for f in files:
        xml, name = body(f), f.replace('\\', '/').split('/')[-1]
        with zipfile.ZipFile(f) as z:
            rels = dict(re.findall(r'Id="(rIdLink\d+)"[^>]*Target="([^"]*)"', z.read('word/_rels/document.xml.rels').decode('utf-8')))
        marks = re.findall(r'<w:bookmarkStart w:id="\d+" w:name="(op_page_\d)"/>', xml)
        check(f'{name}: every page something links to has one bookmark', marks == ['op_page_1', 'op_page_2', 'op_page_3', 'op_page_4'], marks)
        got = [rels.get(r) for r in re.findall(r'<a:hlinkClick [^>]*r:id="(rIdLink\d+)"', xml)]
        want = ['https://www.example.org/shape', '#op_page_3', '#op_page_4', '#op_page_1', '#op_page_4', '#op_page_2', '#op_page_4', '#op_page_2', '#op_page_1', '#op_page_1']
        check(f'{name}: the objects link where they do in Publisher', sorted(got) == sorted(want), got)
        words = re.findall(r'<w:hyperlink w:anchor="(op_page_\d)"', xml)
        check(f'{name}: and the words', list(dict.fromkeys(words)) == ['op_page_1', 'op_page_4', 'op_page_3'] and len(words) >= 5, words)
elif what == 'looks':
    # (tools/lookstest.js) soft edges and reflections are Word's own effects in both documents;
    # curved WordArt is Word's own in the one to edit, a picture in the one that looks the same
    for f in files:
        xml, name = body(f), f.replace('\\', '/').split('/')[-1]
        rad = {int(v) for v in re.findall(r'<a:softEdge rad="(\d+)"/>', xml)}
        check(f'{name}: soft edges in all six sizes', rad >= {12700, 31750, 63500, 127000, 317500, 635000}, rad)
        ref = {(p, d) for p, d in re.findall(r'<a:reflection [^>]*endPos="(\d+)" dist="(\d+)"', xml)}
        check(f'{name}: nine kinds of reflection', len(ref) == 9, ref)
        check(f'{name}: an effect list holds them in the order Word wants', not re.search(r'<a:softEdge[^>]*/><a:(reflection|outerShdw)|<a:reflection[^>]*/><a:outerShdw', xml))
    a, b = body(files[0]), body(files[1])
    warps = set(re.findall(r'prst="(text(?:Circle|Button|ArchUp|ArchDown|RingInside|RingOutside)(?:Pour)?)"', a))
    check('the document to edit has Word\'s own curved WordArt', len(warps) >= 8, warps)
    check('...the one that looks the same has pictures of it', 'prst="textCircle"' not in b and b.count('<pic:pic') > a.count('<pic:pic'), (a.count('<pic:pic'), b.count('<pic:pic')))
elif what == 'solid':
    # (tools/solidtest.js) 3-D shapes are Word's own in the document to edit; those with depth are
    # pictures in the one that looks the same
    a, b = body(files[0]), body(files[1])
    cams = set(re.findall(r'<a:camera prst="(\w+)"', a))
    check('the document to edit has Word\'s own 3-D', a.count('<a:sp3d ') > 40 and {'legacyPerspectiveTopRight', 'legacyPerspectiveFront', 'legacyPerspectiveBottom'} <= cams, cams)
    check('...in the place Word wants it', not re.search(r'</a:sp3d>(?!</(?:wps|pic):spPr>)', a))
    check('the parallel ones have no depth, as Publisher draws them', 'extrusionH="0"' in a and 'legacyOblique' not in a)
    check('the one that looks the same has pictures of those with depth', b.count('<pic:pic') > a.count('<pic:pic') + 10 and 'extrusionH="457200"' not in b, (a.count('<pic:pic'), b.count('<pic:pic')))
elif what == 'fill':
    # (tools/filltest.js) a texture's and a picture's fill, and alternative text, in both kinds of document
    for name in sys.argv[2:4]:
        doc = body(name)
        check(f'{name}: the picture\'s words', 'descr="Hills &amp; a &quot;sun&quot;"' in doc, re.findall(r'descr="[^"]*"', doc)[:6])
        check('...one marked as decoration, in Word\'s way', doc.count('<adec:decorative') == 1)
        check('...a fill cut to its shape', re.search(r'<a:srcRect l="10000" t="0" r="10000" b="0"/><a:stretch>', doc) is not None, re.findall(r'<a:srcRect[^>]*>', doc))
elif what == 'letters':
    # (tools/lettertest.js) letter shapes and small text above words are Word's own, in both
    for name, x in [('edit', body(files[0])), ('same', body(files[1]))]:
        kinds = set(re.findall(r'<w14:ligatures w14:val="(\w+)"', x))
        check(f'{name}: joined letters are Word\'s own', {'none', 'standardContextualDiscretional', 'all'} <= kinds, kinds)
        check(f'{name}: number styles', all(f'<w14:num{k}"/>' in x for k in ('Form w14:val="oldStyle', 'Form w14:val="lining', 'Spacing w14:val="proportional', 'Spacing w14:val="tabular')))
        check(f'{name}: stylistic sets', '<w14:styleSet w14:id="7"/>' in x)
        rubies = re.findall(r'<w:ruby>(.*?)</w:ruby>', x)
        check(f'{name}: small text above words', len(rubies) >= 12, len(rubies))
        check(f'{name}: each has its text and its words', all(re.search(r'<w:rt><w:r>.*?<w:t[ >].*?</w:rt><w:rubyBase><w:r>.*?<w:t[ >]', r) for r in rubies))
        check(f'{name}: a soft shadow', '<w14:shadow ' in x)
        check(f'{name}: nothing after Word\'s newer settings', not re.search(r'<w14:(?:cntxtAlts|ligatures)[^>]*/>(?:(?!</w:rPr>|<w14:).)', x))
elif what == 'glow':
    # (tools/glowtest.js) glows and bevels are Word's own, in both documents
    for name, x in (('edit', body(files[0])), ('same', body(files[1]))):
        glows = re.findall(r'<a:glow rad="(\d+)">', x)
        check(f'{name}: glows are Word\'s own', len(glows) >= 11, len(glows))
        kinds = set(re.findall(r'<a:bevelT [^>]*prst="(\w+)"', x))
        check(f'{name}: all twelve kinds of bevel', len(kinds) == 12, kinds)
        check(f'{name}: ...in the place Word wants them', not re.search(r'</a:sp3d>(?!</(?:wps|pic):spPr>)', x))
        # (WordArt is a picture, glow and all, in the one that looks the same)
        check(f'{name}: letters glow too', '<w14:glow ' in x or (name == 'same' and x.count('<pic:pic') >= 3), x.count('<pic:pic'))
        check(f'{name}: blends that follow the shape or start in a corner', '<a:path path="shape">' in x and '<a:path path="rect">' in x)
elif what == 'solidline':
    # (tools/solidlinetest.js) 3-D lines are Word's own plain bars in the document to edit, and
    # pictures in the one that looks the same
    a, b = body(files[0]), body(files[1])
    lines = re.findall(r'<wps:cNvCnPr/><wps:spPr>.*?</wps:spPr>', a)
    solid = [x for x in lines if '<a:sp3d ' in x]
    check('the document to edit has Word\'s own 3-D lines', len(solid) > 30, (len(lines), len(solid)))
    check('...plain ones, as in Publisher', not any('prstDash' in x and 'val="solid"' not in x or 'headEnd' in x or 'tailEnd' in x for x in solid))
    check('...and the flat ones keep their dashes and arrowheads', any('prstDash' in x for x in lines if x not in solid) and any('tailEnd' in x for x in lines if x not in solid))
    check('a filled open shape is closed, or Word leaves its fill out', '<a:custGeom>' in a and '<a:close/>' in a)
    # (those of the parallel styles are flat: they stay lines)
    check('the one that looks the same has pictures of those with depth', b.count('<pic:pic') >= a.count('<pic:pic') + 14, (a.count('<pic:pic'), b.count('<pic:pic')))
elif what == 'cells':
    # (tools/celltest.js) diagonals are Word's own; what fills a cell lies behind the table
    for f in files:
        a = body(f)
        check('the diagonals are in the table', a.count('<w:tl2br ') == 1 and a.count('<w:tr2bl ') == 2, (a.count('<w:tl2br '), a.count('<w:tr2bl ')))
        check('the cells\' pictures are in the document', a.count('<a:blip ') >= 13, a.count('<a:blip '))
        check('...the see-through one too', a.count('<a:alphaModFix amt="39999"/>') + a.count('<a:alphaModFix amt="40000"/>') >= 1)
        check('pictures keep the shape they are cropped to', all(f'prst="{x}"' in a for x in ('ellipse', 'hexagon', 'star5', 'heart', 'rightArrow')))
elif what == 'sections':
    # (tools/sectiontest.js) i ii | 1 2 3 | carries on | E F: Word's own sections
    xml = body(files[0])
    got = re.findall(r'<w:pgNumType([^>]*)/>', xml)
    want = [' w:fmt="lowerRoman" w:start="1"', ' w:start="1"', ' w:fmt="decimal"', ' w:fmt="upperLetter" w:start="5"']
    check('four sections, numbered as in the publication', got == want, got)
    check('three end in a paragraph, the last with the document', len(re.findall(r'</w:sectPr></w:pPr>', xml)) == 3 and xml.endswith('</w:sectPr></w:body></w:document>'))
    check('the other pages start with a page break', xml.count('<w:pageBreakBefore/>') == 4, xml.count('<w:pageBreakBefore/>'))
elif what == 'numbers':
    # (tools/numdatetest.js) page numbers a, b, c from c (3), as Word's own
    xml = body(files[0])
    check('the section numbers its pages in that style, from that number', '<w:pgNumType w:fmt="lowerLetter" w:start="3"/>' in xml, re.findall(r'<w:pgNumType[^>]*>', xml))
    got = re.findall(r'<w:fldSimple w:instr=" PAGE "><w:r>.*?<w:t[^>]*>([^<]*)</w:t>', xml, re.S)
    check('each page has a page-number field, showing its number meanwhile', got[:3] == ['c', 'd', 'e'], got)
elif what == 'styles':
    # (tools/styletest.js) paragraphs in a style are in Word's own style of that kind
    xml = body(files[0])
    with zipfile.ZipFile(files[0]) as z:
        styles = z.read('word/styles.xml').decode('utf-8')
    paras = re.findall(r'<w:p>.*?</w:p>', xml, re.S)
    words = lambda p: ''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', p))
    by = {words(p): (re.search(r'<w:pStyle w:val="(\w+)"/>', p) or [None, None])[1] for p in paras if words(p).strip()}
    check('a Heading is a "heading 1" paragraph in Word', by.get('Second line here') == 'Heading1', by)
    check('...a Title a Title, and text in no style has none', by.get('Another box more') == 'Title' and by.get('First line') is None, by)
    check('...and the styles are defined, headings with their level', all(f'w:styleId="{s}"' in styles for s in ('Title', 'Heading1', 'Heading2', 'Caption')) and '<w:outlineLvl w:val="0"/>' in styles)
    own = re.search(r'<w:style w:type="paragraph" w:customStyle="1" w:styleId="(OpenPub[0-9A-F]{8})"><w:name w:val="Key &amp; word"/>', styles)
    check('a style of the user\'s own is a Word style of that name', own is not None and by.get('My own words') == own.group(1), (own and own.group(1), by.get('My own words')))
    check('...the style comes first in the paragraph\'s settings, as Word requires', all('<w:pPr><w:pStyle' in p for p in paras if '<w:pStyle' in p))
elif what == 'compat':
    # (tools/compattest.js) what was read from a Publisher file: links, kinds of underline, leaders
    xml, same = body(files[0]), body(files[1])
    def rels_of(path):
        try:
            with zipfile.ZipFile(path) as z:
                return z.read('word/_rels/document.xml.rels').decode('utf-8')
        except (OSError, zipfile.BadZipFile, KeyError):
            return ''
    words = lambda p: ''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', p))
    for name, doc, rels in (('to edit', xml, rels_of(files[0])), ('that looks the same', same, rels_of(files[1]))):
        links = re.findall(r'<w:hyperlink [^>]*r:id="(\w+)"[^>]*>(.*?)</w:hyperlink>', doc, re.S)
        # (in the document that looks the same every word is a link of its own)
        got = {}
        for i, inner in links:
            t = re.search(r'<Relationship Id="%s"[^>]*Target="([^"]*)"[^>]*TargetMode="External"' % i, rels)
            if t:
                got[t.group(1)] = got.get(t.group(1), '') + words(inner)
        check(f'the document {name}: the linked words from the Publisher file are hyperlinks', got.get('https://www.example.org/words', '').strip() == 'a link' and got.get('mailto:office@example.org', '').strip() == 'this address', got)
        check('...and so are the linked shape and picture', 'https://www.example.org/shape' in rels and 'https://www.example.org/picture' in rels, re.findall(r'Target="((?:https?|mailto):[^"]*)"', rels))
        kinds = set(re.findall(r'<w:u w:val="(\w+)"/>', doc))
        check('...the kinds of underline are Word\'s own', {'single', 'words', 'double', 'dotted', 'thick', 'dash', 'dotDash', 'dotDotDash', 'wave', 'wavyHeavy', 'dottedHeavy', 'dashedHeavy', 'dashDotHeavy', 'dashDotDotHeavy', 'dashLong', 'dashLongHeavy', 'wavyDouble'} <= kinds, sorted(kinds))
        lums = re.findall(r'<a:lum bright="(-?\d+)" contrast="(-?\d+)"/>', doc)
        check('...and a watermark made in Publisher is one in Word (70% brighter, 70% less contrast)', ('70000', '-70000') in lums and ('40000', '0') in lums and ('0', '60000') in lums, lums)
    check('the document to edit: a date that updates is Word\'s own date field', re.search(r'<w:fldSimple w:instr=" DATE \\@ &quot;dddd, dd MMMM yyyy&quot; "><w:r>.*?<w:t[^>]*>\w+day, \d\d \w+ \d{4}</w:t></w:r></w:fldSimple>', xml) is not None, re.findall(r'instr="[^"]*"', xml)[:4])
    leaders = re.findall(r'<w:tab w:val="(\w+)" w:leader="(\w+)" w:pos="(\d+)"/>', xml)
    check('the document to edit: tab stops have their leaders (dots, dashes, a line)', {('right', 'dot', '9200'), ('right', 'hyphen', '9200'), ('right', 'underscore', '9200'), ('center', 'dot', '6000'), ('decimal', 'dot', '6000'), ('left', 'dot', '6000')} <= set(leaders), sorted(set(leaders)))
    paras = re.findall(r'<w:p>.*?</w:p>', same, re.S)
    line = [words(p) for p in paras if words(p).startswith('Leader 1 Dot')]
    check('the document that looks the same: a leader\'s dots are in the line as text', len(line) == 1 and re.search(r'Leader 1 Dot\.{60,}page 12$', line[0].replace(' ', '').replace('Leader1Dot', 'Leader 1 Dot').replace('page12', 'page 12')) is not None, line)
    contents = [words(p) for p in paras if words(p).startswith('Glossary')]
    check('...and a contents line ends in its page number', len(contents) == 1 and re.search(r'^Glossary\.{60,}27$', contents[0].replace(' ', '')) is not None, contents)
else:
    sys.exit('unknown check ' + what)
print(f'SUMMARY {okN} OK, {failN} FAIL')
sys.exit(1 if failN else 0)
