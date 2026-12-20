// Automated check of the Word export that looks the same (0.3.55), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\sametest.js
// For that export the pages are laid out as for printing and every line of every text box and
// table cell is measured (web/app.js flowLines, measureExact); the program then writes each
// line into the Word document where it was (core/src/docx.rs exact_text). Here:
//   - what is measured: the lines of a text box - their words, where each starts, how wide it
//     is, and the baseline - a line broken at a hyphen, a bullet, a tab, centred text, a table,
//     a turned box, a font that isn't installed;
//   - measuring changes nothing in the publication, and nothing of it is saved;
//   - File > Export has the three kinds of Word document.
// Saves out/same-look.docx, which the runner looks into (tools/docx-inside.py same). How the
// document looks in Word is measured by tools/docx-vs-openpub.py --same (it needs Word).
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const out = window.OPENPUB_OUT;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(60); } return false; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const textOf = (line) => line.pieces.map((p) => p.t).join('');

(async () => {
  try {
    await wait(1500);
    T.addPage();
    await wait(400);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    const bySeq = (seq) => shapes().find((s) => s.seq === seq);
    const box = (x, y, w, h, text) => {
      T.addText();
      const seq = T.state().sel.shapes[0].seq;
      if (text) document.execCommand('insertText', false, text);
      T.commitEdit();
      T.select(page, bySeq(seq));
      T.setGeom('x', x); T.setGeom('y', y); T.setGeom('w', w); T.setGeom('h', h);
      return seq;
    };

    // ---- the boxes to measure
    const plain = box(40, 40, 200, 90, 'The quick brown fox jumps over the lazy dog and runs away again');
    T.select(page, bySeq(plain));
    T.format({ font: 'Arial', size: 12 });
    const narrow = box(260, 40, 62, 120, 'internationalisation of organisations');
    T.select(page, bySeq(narrow));
    T.format({ font: 'Arial', size: 11 });
    const list = box(40, 150, 200, 80, 'First thing\nSecond thing');
    T.select(page, bySeq(list));
    T.format({ font: 'Arial', size: 12 });
    T.setBullet('\u2022');
    const tabbed = box(40, 250, 300, 40, 'Name\tScore');
    T.select(page, bySeq(tabbed));
    T.format({ font: 'Arial', size: 12 });
    const centred = box(40, 310, 300, 40, 'In the middle');
    T.select(page, bySeq(centred));
    T.format({ font: 'Arial', size: 14, bold: true, align: 'center' });
    const turned = box(380, 60, 150, 60, 'Turned words here');
    T.select(page, bySeq(turned));
    T.format({ font: 'Arial', size: 12 });
    T.setRotation(30);
    const missing = box(380, 200, 180, 40, 'No such font');
    T.select(page, bySeq(missing));
    T.format({ font: 'Zzyzx Not A Font', size: 12 });
    T.addTable(2, 2);
    await wait(300);
    const tseq = T.state().sel.shapes[0].seq;
    T.setGeom('x', 40); T.setGeom('y', 400);
    const cellFlow = (r, c) => [...T.shapeEl(page, bySeq(tseq)).querySelectorAll('.op-flow')].find((f) => f.opOwner && f.opOwner.r0 === r && f.opOwner.c0 === c);
    T.startEdit(page, bySeq(tseq), cellFlow(0, 0));
    document.execCommand('insertText', false, 'Top left');
    T.commitEdit();
    await wait(150);
    T.startEdit(page, bySeq(tseq), cellFlow(1, 1));
    document.execCommand('insertText', false, 'Bottom right');
    T.commitEdit();
    await wait(300);
    // shapes Word can't draw alike: WordArt, and a shape filled with a pattern
    T.addWordArt();
    await wait(300);
    T.endWordArt();
    await wait(200);
    const wa = T.state().sel.shapes[0].seq;
    T.select(page, bySeq(wa));
    T.setGeom('x', 360); T.setGeom('y', 300); T.setGeom('w', 180); T.setGeom('h', 60);
    T.addBasic(1);
    await wait(150);
    const patt = T.state().sel.shapes[0].seq;
    T.setGeom('x', 360); T.setGeom('y', 400); T.setGeom('w', 160); T.setGeom('h', 70);
    T.setPattern('aa55aa55aa55aa55');
    await wait(50);
    T.select(page, null);
    const before = JSON.stringify(T.doc().pages[page]);
    const dirty0 = T.state().dirty;

    // ---- measuring (as the export does: the pages laid out as for printing)
    log('--- measuring');
    await T.preparePrintPictures();
    await wait(300);
    const touched = [];
    T.measureExact(touched);
    const ex = (seq) => bySeq(seq).text.exact;
    const sorted = (e) => e.lines.slice().sort((a, b) => a.y - b.y);

    const p = ex(plain), pl = p ? sorted(p) : [];
    check('a text box is measured: its lines in order, each with its words', !!p && pl.length >= 2 && pl.map(textOf).join(' ').replace(/\s+/g, ' ') === 'The quick brown fox jumps over the lazy dog and runs away again', pl.map(textOf));
    check('...each word and each space a piece of its own, from left to right', pl.every((l) => l.pieces.length >= 3 && l.pieces.every((q, i) => i === 0 || q.x >= l.pieces[i - 1].x) && l.pieces.some((q) => q.t === ' ') && l.pieces.every((q) => q.t === ' ' || !/\s/.test(q.t))), pl[0] && pl[0].pieces);
    check('...no space left hanging at the end of a line', pl.every((l) => l.pieces[l.pieces.length - 1].t.trim() !== ''), pl.map((l) => l.pieces[l.pieces.length - 1].t));
    check('...starting at the box\'s left margin, inside the box', pl.every((l) => near(l.pieces[0].x, 2.88, 0.6) && l.pieces[l.pieces.length - 1].x + l.pieces[l.pieces.length - 1].w <= 200.5), pl.map((l) => l.pieces[0].x));
    // Arial 12 pt: lines about 13.8 pt apart, the first baseline about 14 pt below the box's top
    const pitch = pl.length > 1 ? pl[1].y - pl[0].y : 0;
    check('...the baselines a line apart, the first where Publisher puts it', near(pitch, 13.8, 0.5) && near(pl[0].y, 2.88 + 11.2, 1.0), [pl[0] && pl[0].y, pitch]);
    check('...in one look: the font, size and colour of the run', p.styles.length === 1 && p.styles[0].font === 'Arial' && p.styles[0].size === 12 && p.styles[0].color === '#000000' && !('text' in p.styles[0] && p.styles[0].text), p.styles);
    // widths: the pieces of a line are as wide together as the browser draws the words
    const cv = document.createElement('canvas').getContext('2d');
    cv.font = '16px Arial';
    const w0 = pl[0].pieces[0], drawn = cv.measureText(w0.t).width * 0.75;
    check('...and a word as wide as it is drawn', near(w0.w, drawn, 0.6), [w0, drawn]);

    const nl = sorted(ex(narrow));
    const hyph = nl.filter((l) => /-$/.test(textOf(l)));
    check('a word broken at the end of a line ends in a hyphen there, and carries on in the next line', hyph.length >= 1 && nl.map(textOf).join('').replace(/-/g, '').replace(/\s/g, '') === 'internationalisationoforganisations', nl.map(textOf));
    check('...the hyphen counted in the line\'s width', hyph.every((l) => l.pieces[l.pieces.length - 1].x + l.pieces[l.pieces.length - 1].w <= 62.5), hyph.map((l) => l.pieces));

    const ll = sorted(ex(list));
    check('a bulleted line: the bullet a piece of its own, then a gap, then the words', ll.length === 2 && ll[0].pieces[0].t === '\u2022' && ll[0].pieces[1].t === 'First' && ll[0].pieces[1].x - (ll[0].pieces[0].x + ll[0].pieces[0].w) > 5, ll[0] && ll[0].pieces.slice(0, 3));

    const tl = sorted(ex(tabbed));
    check('a tab: the words after it start at the tab stop, a gap away', tl.length === 1 && tl[0].pieces.length === 2 && tl[0].pieces[1].t === 'Score' && tl[0].pieces[1].x - (tl[0].pieces[0].x + tl[0].pieces[0].w) > 3 && (() => { const n = (tl[0].pieces[1].x - 2.88) / (T.doc().default_tab || 36); return near(n, Math.round(n), 0.03) && Math.round(n) >= 1; })(), [T.doc().default_tab, tl[0] && tl[0].pieces]);

    const cl = sorted(ex(centred));
    const mid = cl.length ? (cl[0].pieces[0].x + cl[0].pieces[cl[0].pieces.length - 1].x + cl[0].pieces[cl[0].pieces.length - 1].w) / 2 : 0;
    check('centred words are measured where they are: about the middle of the box', cl.length === 1 && near(mid, 150, 1) && ex(centred).styles[0].bold === true, [mid, cl[0] && cl[0].pieces]);

    const tu = sorted(ex(turned));
    check('a turned box is measured as if it stood upright', tu.length >= 1 && near(tu[0].pieces[0].x, 2.88, 0.6) && tu[0].y > 5 && tu[0].y < 25 && tu.every((l) => l.pieces.every((q) => q.x >= 0 && q.x + q.w <= 150.5)), tu[0]);

    check('words in a font that isn\'t installed are in the font they are drawn in (Calibri)', ex(missing).styles[0].font === 'Calibri' && bySeq(missing).text.paras[0].runs[0].font === 'Zzyzx Not A Font', ex(missing).styles);

    const tb = bySeq(tseq).table;
    const c00 = tb.cells.find((c) => c.r0 === 0 && c.c0 === 0), c11 = tb.cells.find((c) => c.r0 === 1 && c.c0 === 1), c01 = tb.cells.find((c) => c.r0 === 0 && c.c0 === 1);
    check('a table: every cell measured from its own corner, and the rows as tall as they are drawn', !!c00.exact && !!c11.exact && !!c01.exact && c01.exact.lines.length === 0 && textOf(c00.exact.lines[0]) === 'Top left' && textOf(c11.exact.lines[0]) === 'Bottom right' && Array.isArray(tb.exact_rows) && tb.exact_rows.length === 2 && tb.exact_rows.every((h, i) => h >= tb.rows[i] - 0.5), [c00.exact, tb.exact_rows, tb.rows]);
    check('...a cell\'s words a margin in from its corner (not from the table\'s)', near(c11.exact.lines[0].pieces[0].x, c00.exact.lines[0].pieces[0].x, 1.0) && c11.exact.lines[0].pieces[0].x < 15 && c11.exact.lines[0].y < tb.exact_rows[1], [c00.exact.lines[0].pieces[0], c11.exact.lines[0].pieces[0]]);
    check('every text box and table of the page was measured', touched.length >= 8 + 4 + 1, touched.length);
    // put away again, as the export does
    // ---- pictures of what Word can't draw alike
    const pics = await T.shapePictures(touched);
    const wp = bySeq(wa).as_picture, pp = bySeq(patt).as_picture;
    check('WordArt and a pattern-filled shape each get a picture of themselves', pics.length === 2 && !!wp && !!pp && wp.image !== pp.image && pics.every((p) => typeof p === 'string' && p.startsWith('iVBOR') && p.length > 400), [pics.length, wp, pp]);
    check('...covering the shape with room around it (a shadow, letters turned in space)', !!wp && wp.x < 360 && wp.y < 300 && wp.x + wp.w > 540 && wp.y + wp.h > 360 && !!pp && pp.x < 360 && pp.x + pp.w > 520 && pp.w < 190, [wp, pp]);
    check('...the WordArt\'s with its words, for a screen reader', !!wp && wp.words === 'Your text' && !!pp && pp.words === '', [wp && wp.words, pp && pp.words]);
    // the picture has see-through paper: its corner is clear, its middle isn't
    const im = new Image();
    im.src = 'data:image/png;base64,' + pics[wp ? wp.image : 0];
    await im.decode();
    const cvs = document.createElement('canvas');
    cvs.width = im.width; cvs.height = im.height;
    const g2 = cvs.getContext('2d');
    g2.drawImage(im, 0, 0);
    const corner = g2.getImageData(2, 2, 1, 1).data[3];
    const all = g2.getImageData(0, 0, im.width, im.height).data;
    let inked = 0;
    for (let q = 3; q < all.length; q += 4) if (all[q] > 200) inked++;
    check('...drawn on clear paper, not white', corner === 0 && inked > 500 && inked < all.length / 4 * 0.9, [corner, inked, im.width, im.height]);
    T.clearExact(touched);
    T.printRestore();
    await wait(500);
    check('measuring leaves the publication as it was', JSON.stringify(T.doc().pages[page]) === before && T.state().dirty === dirty0);

    // ---- fonts other computers may not have (Check the publication)
    log('--- fonts');
    check('the fonts that come with Windows and Office are known', ['Arial', 'calibri', 'Segoe UI Semibold', 'Century Gothic', 'Gill Sans MT Condensed', 'Comic Sans MS', 'Times New Roman'].every((f) => T.commonFont(f)) && !T.commonFont('Zzyzx Not A Font') && !T.commonFont('Architects Daughter') && !T.commonFont('Arialish'));
    const found = await T.checkFindings();
    const said = found.filter((f) => /Font/.test(f.what)).map((f) => f.what + ': ' + f.detail);
    check('Check the publication lists the font that isn\'t installed, and warns of none that every computer has', said.some((t) => /^Font not installed: Zzyzx Not A Font/.test(t)) && !said.some((t) => /other computers.*(Arial|Calibri)\b/.test(t)), said);

    // ---- the export
    log('--- export');
    $('filebtn').click();
    await wait(200);
    document.querySelector('#filenav [data-pane="export"]').click();
    await wait(200);
    const rows = ['docxsame', 'docx', 'docxpics'].map((id) => $(id));
    check('File > Export has three Word documents: looks the same, to edit, pages as pictures', rows.every((b) => b && b.offsetParent) && /looks the same/.test(rows[0].textContent) && /to edit/.test(rows[1].textContent) && /pictures/.test(rows[2].textContent) && rows[0].compareDocumentPosition(rows[1]) & Node.DOCUMENT_POSITION_FOLLOWING);
    T.exportDocx.path = out + 'same-look.docx';
    $('docxsame').click();
    check('the one that looks the same is exported', await waitFor(() => /Exported same-look\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
    await wait(300);
    check('...and the publication is as it was, with nothing left on it from the measuring', JSON.stringify(T.doc().pages[page]) === before && !/"exact/.test(JSON.stringify(T.doc())) && !T.state().busy && $('file').hidden);
    // saved: nothing of the measuring goes into the file
    T.send({ cmd: 'save', doc: OpenPubApp.docJson(), path: out + 'same-saved.opub' });
    check('the publication can be saved afterwards', await waitFor(() => !T.state().dirty));
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
