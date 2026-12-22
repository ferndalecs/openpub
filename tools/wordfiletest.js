// Automated check of text from a Word file (0.3.81), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\wordfiletest.js
//   - what a .docx says is read: styles, looks, lists, tabs, links, tables, notes, text boxes;
//   - it goes into a new box, at the cursor, at the end of the selected box, as one step for Undo;
//   - text too long for its box goes on in linked boxes on new pages;
//   - files that are damaged, protected, too old or made to do harm are refused, with a reason.
// The documents are made here (a small ZIP writer), so nothing of anybody's is in them.
const T = OpenPubApp.test, W = OpenPubWord;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail).slice(0, 700) : '')); };
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const deflate = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
/** A ZIP of `files` (name -> text or bytes), packed as Word packs them. */
async function zip(files, name = 'test.docx', flags = 0) {
  const enc = new TextEncoder(), parts = [], dir = [];
  let at = 0;
  for (const [n, v] of Object.entries(files)) {
    const raw = typeof v === 'string' ? enc.encode(v) : v, data = await deflate(raw), nm = enc.encode(n);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, flags, true); h.setUint16(8, 8, true); h.setUint32(18, data.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, nm.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(8, flags, true); c.setUint16(10, 8, true); c.setUint32(20, data.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, at, true);
    parts.push(h, nm, data); dir.push(c, nm); at += 30 + nm.length + data.length;
  }
  const size = dir.reduce((n, x) => n + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, dir.length / 2, true); e.setUint16(10, dir.length / 2, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new File([...parts, ...dir, e], name);
}
const docx = (body, more = {}, name) => zip(Object.assign({
  '_rels/.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`,
  'word/document.xml': `<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`,
}, more), name);
const p = (t, ppr = '', rpr = '') => `<w:p><w:pPr>${ppr}</w:pPr><w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const textOf = (q) => q.runs.map((r) => r.text).join('');
const lvl = (i, fmt, text, left, rpr = '') => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr><w:rPr>${rpr}</w:rPr></w:lvl>`;
const PARTS = {
  'word/_rels/document.xml.rels': `<Relationships xmlns="x">${['styles', 'numbering', 'theme', 'footnotes'].map((n, i) => `<Relationship Id="p${i}" Type="${REL}${n}" Target="${n === 'theme' ? 'theme/theme1' : n}.xml"/>`).join('')}<Relationship Id="h1" Type="${REL}hyperlink" Target="https://www.example.org/a" TargetMode="External"/><Relationship Id="h2" Type="${REL}hyperlink" Target="javascript:alert(1)" TargetMode="External"/></Relationships>`,
  'word/theme/theme1.xml': '<a:theme xmlns:a="a"><a:themeElements><a:fontScheme><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Verdana"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>',
  'word/styles.xml': `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/><w:sz w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
    <w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="0"/></w:pPr><w:rPr><w:rFonts w:asciiTheme="majorHAnsi"/><w:b/><w:color w:val="2F5496"/><w:sz w:val="32"/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="LP"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>
    <w:style w:type="character" w:styleId="Link"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style></w:styles>`,
  'word/numbering.xml': `<w:numbering ${NS}><w:abstractNum w:abstractNumId="0">${lvl(0, 'decimal', '%1.', 720)}${lvl(1, 'lowerLetter', '%2)', 1440)}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvl(0, 'bullet', '\uf0b7', 720, '<w:rFonts w:ascii="Symbol"/>')}</w:abstractNum><w:abstractNum w:abstractNumId="2">${lvl(0, 'decimal', '%1', 432)}${lvl(1, 'decimal', '%1.%2', 576)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>`,
  'word/footnotes.xml': `<w:footnotes ${NS}><w:footnote w:type="separator" w:id="-1">${p('no')}</w:footnote><w:footnote w:id="2">${p('The note.')}</w:footnote></w:footnotes>`,
};
const inList = (id, l = 0) => `<w:pStyle w:val="LP"/><w:numPr><w:ilvl w:val="${l}"/><w:numId w:val="${id}"/></w:numPr>`;
(async () => {
  try {
    await wait(1000);
    // ---- reading
    let g = await W.read(await docx(p('Big title', '<w:pStyle w:val="H1"/><w:jc w:val="center"/>') + p('Plain ') + p('Mixed', '', '<w:i/><w:u w:val="double"/><w:highlight w:val="yellow"/><w:vertAlign w:val="superscript"/><w:sz w:val="15"/><w:rFonts w:ascii="Arial"/><w:lang w:val="cy-GB"/>'), PARTS));
    check('it reads', !g.error && g.paras.length === 3, g);
    const [a, b, c] = g.paras;
    check('a heading: its style, font of the theme, colour, size', a.style === 'Heading' && a.align === 'center' && a.before === 12 && a.after === 0 && a.runs[0].font === 'Georgia' && a.runs[0].bold && a.runs[0].color === '#2f5496' && a.runs[0].size === 16, a);
    check('ordinary text has the document\'s usual look', b.runs[0].font === 'Verdana' && b.runs[0].size === 11 && !b.runs[0].bold && b.after === 8 && b.spacing === 1.15 && !b.style && b.runs[0].lang === 2057, b);
    const r = c.runs[0];
    check('...and words their own', r.italic && r.underline && r.underline_style === 'double' && r.highlight === '#ffff00' && r.script === 1 && r.size === 7.5 && r.font === 'Arial' && r.lang === 1106, r);
    g = await W.read(await docx(p('one', inList(1)) + p('two', inList(1)) + p('inner', inList(1, 1)) + p('three', inList(1)) + p('between') + p('four', inList(1)) + p('dot', inList(2)) + p('S', inList(3)) + p('S1', inList(3, 1)) + p('S2', inList(3, 1)) + p('again', inList(4)), PARTS));
    const bl = g.paras.map((q) => (q.bullet ? (q.bullet.number != null ? q.bullet.number + ':' + (q.bullet.start || '') : q.bullet.text) : '-') + textOf(q));
    check('numbers, letters and bullets, going on where Word does', bl.join('|') === '0:one|0:two|3:inner|0:3three|-between|0:4four|•dot|9:S|-1.1\tS1|-1.2\tS2|0:again', bl);
    check('...with their indents, and no space inside a list', g.paras[0].left === 36 && g.paras[0].first === -18 && g.paras[2].left === 72 && g.paras[0].after === 0 && g.paras[3].after === 8, g.paras.slice(0, 4));
    g = await W.read(await docx(`<w:p><w:r><w:t>See </w:t></w:r><w:hyperlink r:id="h1"><w:r><w:rPr><w:rStyle w:val="Link"/></w:rPr><w:t>this</w:t></w:r></w:hyperlink><w:hyperlink r:id="h2"><w:r><w:t>bad</w:t></w:r></w:hyperlink><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "https://b.example/" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>that</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>end</w:t></w:r></w:p>`
      + `<w:p><w:ins><w:r><w:t>new</w:t></w:r></w:ins><w:del><w:r><w:delText>old</w:delText></w:r></w:del><w:r><w:br/><w:t>line</w:t><w:tab/><w:t>tab</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>`
      + `<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><a:blip/><wps:txbx><w:txbxContent>${p('In a box')}</w:txbxContent></wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>${p('In a box')}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`
      + p('to 9', '<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="4000"/></w:tabs>'), PARTS));
    const runs = Object.fromEntries(g.paras[0].runs.map((x) => [x.text, x.link || '']));
    check('links, also the ones Word keeps as a field', runs.this === 'https://www.example.org/a' && runs.that === 'https://b.example/' && !runs['See '] && runs.end === '', runs);
    check('changes that were accepted, a new line, a tab; nothing hidden or deleted', textOf(g.paras[1]) === 'new\nline\ttab1', textOf(g.paras[1]));
    check('text in a box follows, once; the picture is counted', g.paras.filter((q) => textOf(q) === 'In a box').length === 1 && g.pictures === 1, g);
    check('a note comes at the end', textOf(g.paras[g.paras.length - 1]) === '1 The note.' && g.paras[1].runs.some((x) => x.text === '1' && x.script === 1), g.paras.map(textOf));
    check('tab stops with dots', g.paras.some((q) => q.tabs && q.tabs[0] && q.tabs[0].pos === 200 && q.tabs[0].align === 'right' && q.tabs[0].leader === 'dot'));
    const tc = (t, pr = '') => `<w:tc><w:tcPr>${pr}</w:tcPr>${t}</w:tc>`;
    g = await W.read(await docx(`<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${tc(p('A') + p('a'))}${tc(p('B'))}${tc(p('C'))}</w:tr><w:tr>${tc(p('wide'), '<w:gridSpan w:val="2"/>')}${tc(p('D', '', '<w:b/>'))}</w:tr></w:tbl>${p('after')}`, PARTS));
    check('a table comes as lines with tabs', g.tables === 1 && g.paras.map(textOf).join('|') === 'A a\tB\tC|wide\t\tD|after' && g.paras[0].tabs.map((t) => t.pos).join() === '100,200' && g.paras[1].runs.some((x) => x.text.trim() === 'D' && x.bold), g.paras.map(textOf));

    // ---- files that can't be read
    const why = async (f) => (await W.read(f)).error || '';
    check('an old .doc says what to do', /older kind.*\.docx/.test(await why(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2])], 'a.doc'))));
    check('...a protected one', /password/.test(await why(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2])], 'a.docx'))) && /password/.test(await why(await zip({ 'word/document.xml': '<a/>' }, 'x.docx', 1))));
    check('...a damaged one', /damaged/.test(await why(new File([new Uint8Array(900).fill(0x50)], 'a.docx'))) && /damaged/.test(await why(new File([(await docx(p('x'))).slice(0, 200)], 'a.docx'))) && /damaged/.test(await why(await docx('<w:p>'))));
    check('...another kind', /Save As/.test(await why(new File(['{\\rtf1 hello}'], 'a.rtf'))) && /Save As/.test(await why(await zip({ 'content.xml': '<a/>' }, 'a.odt'))));
    const bomb = '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY b "bbbbbbbbbb">]><w:document ' + NS + '><w:body>&b;</w:body></w:document>';
    check('...one made to do harm', /damaged/.test(await why(await docx('', { 'word/document.xml': bomb }))) && /too big/.test(await why(await docx('', { 'word/document.xml': new Uint8Array(61e6).fill(32) }))));
    g = await W.read(await docx('<w:sdt><w:sdtContent>'.repeat(3000) + p('deep') + '</w:sdtContent></w:sdt>'.repeat(3000)));
    check('...or nested without end', !!g.error || g.paras.length <= 1, g);
    g = await W.read(await docx(p('&lt;img src=x onerror=alert(1)&gt;', '<w:ind w:left="99999999"/>', '<w:rFonts w:ascii="&quot;;x:url(1)"/><w:sz w:val="99999999"/>')));
    check('...and strange values are only text', textOf(g.paras[0]) === '<img src=x onerror=alert(1)>');

    // ---- on the page
    const page = (i = 0) => T.doc().pages[i];
    const own = (i = 0) => page(i).shapes.filter((s) => !s.from_master);
    const shown = (i, s) => T.shapeEl(i, s).querySelector('.op-flow').innerText.replace(/[\u00AD\u200B\u2060]/g, '').trim();
    T.doc().pages.length = 1; page().shapes = page().shapes.filter((s) => s.from_master); T.rerender(0);
    T.showTab('insert');
    check('Insert has a Word file button', !!$('addfile').offsetParent && /Word file/.test($('addfile').textContent) && $('addfile').getBoundingClientRect().bottom < $('p-insert').getBoundingClientRect().bottom);
    const small = await docx(p('Hello', '<w:pStyle w:val="H1"/>') + p('World', inList(1)), PARTS, 'My essay.docx');
    check('on an empty page the text gets a box as wide as the margins', await T.insertFile(small) && own().length === 1 && own()[0].x > 20 && own()[0].w > T.doc().width * 0.7 && own()[0].h < 120, own()[0]);
    const s0 = own()[0];
    check('...with its look', s0.text.paras[0].runs[0].color === '#2f5496' && s0.text.paras[0].style === 'Heading' && s0.text.paras[1].bullet.number === 0 && /Hello[\s\S]*1\.\s*World/.test(shown(0, s0)), s0.text.paras);
    check('...and says so', /My essay\.docx/.test($('notes').textContent) && $('flowask').hidden, $('notes').textContent);
    check('...laid out with the measurements of its fonts', T.doc().fonts.Verdana && T.doc().fonts.Verdana.ascent > 0.5 && T.doc().fonts.Georgia, Object.keys(T.doc().fonts));
    T.undo(); await wait(100);
    check('one Undo takes it out', own().length === 0);
    T.redo(); await wait(100);
    T.select(0, own()[0]); await T.insertFile(new File(['more\r\nText \u0175'], 'n.txt')); await wait(50);
    check('into the selected box, after its text', own().length === 1 && own()[0].text.paras.map(textOf).join('|') === 'Hello|World|more|Text \u0175', own()[0].text.paras.map(textOf));
    T.addText(); document.execCommand('insertText', false, 'startend');
    const sel = window.getSelection(), node = document.createTreeWalker(document.activeElement, NodeFilter.SHOW_TEXT);
    let n; while ((n = node.nextNode()) && !n.nodeValue.includes('startend')); sel.collapse(n, n.nodeValue.indexOf('end'));
    await T.insertFile(await docx(p('X', '', '<w:b/>') + p('Y'), PARTS)); await wait(100);
    const at = own()[own().length - 1];
    check('where the cursor is', at.text.paras.map(textOf).join('|') === 'startX|Yend' && at.text.paras[0].runs.some((x) => x.text === 'X' && x.bold), at.text.paras);

    // ---- more than fits
    T.commitEdit();
    page().shapes = page().shapes.filter((s) => s.from_master); T.rerender(0); T.select(0, null);
    const words = 'The quick brown fox jumps over the lazy dog and runs home. ';
    const long = await docx(Array.from({ length: 160 }, (_, i) => p(`(${i}) ` + words.repeat(4))).join(''), PARTS, 'long.docx');
    const t0 = performance.now();
    await T.insertFile(long);
    check('text too long asks about more pages', !$('flowask').hidden && document.activeElement === $('flowyes'));
    $('flowno').click(); await wait(50);
    check('...Not now leaves the page as it is', $('flowask').hidden && T.doc().pages.length === 1 && T.overflowing(0, own()[0]));
    T.select(0, own()[0]); T.undo(); await wait(50);
    await T.insertFile(long);
    $('flowyes').click(); await wait(300);
    const took = Math.round(performance.now() - t0), N = T.doc().pages.length;
    const chain = T.chainOf(own(0)[0]);
    check('Add pages carries it on in linked boxes', N >= 5 && N <= 12 && chain && chain.length === N && chain.every((f, i) => f.page === i), [N, chain && chain.length]);
    log(`      ${N} pages in ${took} ms`);
    $('view').scrollTop = 1e7; await wait(600);
    const last = own(N - 1)[0];
    check('...to the last word, and no empty page', /^\(?/.test(shown(N - 1, last)) && /\(159\)/.test(shown(N - 1, last)) && !T.overflowing(N - 1, last), shown(N - 1, last).slice(-80));
    const all = []; for (let i = 0; i < N; i++) { T.rerender(i); all.push(shown(i, own(i)[0])); }
    const seen = all.join('\n').match(/\(\d+\)/g) || [];
    check('...with nothing lost or twice', seen.length === 160 && seen.every((x, i) => x === `(${i})`), seen.length);
    T.select(N - 1, last); await T.insertFile(new File(['THE END'], 'e.txt')); await wait(200);
    check('into linked boxes: at the end of their text', textOf(own(0)[0].text.paras.slice(-1)[0]) === 'THE END', own(0)[0].text.paras.slice(-1));
    T.undo(); await wait(50); T.undo(); await wait(100);
    check('Undo takes the pages out again', T.doc().pages.length === 1 && own().length === 1 && !T.chainOf(own()[0]));
  } catch (e) { check('no error', false, String(e.stack || e).slice(0, 500)); }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
