// with: realinput.js
// Mail merge with an Excel file, pictures and catalogue pages (0.4.4), with a real mouse and keys:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\mergetest.js
//   - a list opened from an Excel workbook: its sheets, dates, money; and what can't be read;
//   - picture frames that take their picture from the list, out of a folder (samples\probe\merge-pictures);
//   - several to a page, and a block repeated down the page for each row;
//   - the publication itself never holds the pictures;
//   - small pages printed several to a sheet.
const M = OpenPubMerge;
/** A workbook made here: a ZIP with nothing packed. sheets: [name, rows of cells' XML, hidden]. */
const book = (sheets, extra) => {
  const enc = new TextEncoder(), files = [
    ['xl/workbook.xml', `<workbook xmlns="m" xmlns:r="r"><sheets>${sheets.map((s, i) => `<sheet name="${s[0]}" sheetId="${i + 1}" ${s[2] ? 'state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships>${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="x/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdS" Type="x/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rIdT" Type="x/styles" Target="/xl/styles.xml"/></Relationships>`],
    ['xl/sharedStrings.xml', '<sst><si><t>Name</t></si><si><r><t>Siân </t></r><r><t>Jones</t></r><rPh><t>no</t></rPh></si></sst>'],
    ['xl/styles.xml', '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="&quot;£&quot;#,##0.00"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="9"/></cellXfs></styleSheet>'],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${s[1].map((r) => `<row>${r}</row>`).join('')}</sheetData></worksheet>`]), ...(extra || []),
  ];
  const parts = [], dir = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), b = enc.encode(text), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint32(18, b.length, true); h.setUint32(22, b.length, true); h.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint32(20, b.length, true); c.setUint32(24, b.length, true); c.setUint16(28, n.length, true); c.setUint32(42, at, true);
    parts.push(h, n, b); dir.push(c, n);
    at += 30 + n.length + b.length;
  }
  const size = dir.reduce((s, d) => s + d.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new File([...parts, ...dir, e], 'list.xlsx');
};
const s = (r, t) => `<c r="${r}" t="inlineStr"><is><t>${t}</t></is></c>`, n = (r, v, st) => `<c r="${r}" s="${st || 0}"><v>${v}</v></c>`;
const PEOPLE = book([
  ['Notes', []],
  ['Class', ['<c r="B2" t="s"><v>0</v></c>' + s('C2', 'Photo') + s('E2', 'Born') + s('F2', 'Paid') + s('G2', 'Score') + s('H2', 'Late'), '<c r="B4" t="s"><v>1</v></c>' + s('C4', 'siân jones') + n('E4', 40179, 1) + n('F4', 1234.5, 2) + n('G4', 0.85, 3) + '<c r="H4" t="b"><v>1</v></c>', s('B5', 'Lee, Bo') + s('C5', 'C:\\Users\\Me\\Hills.jpg') + n('E5', 40180, 1) + `<c r="F5" s="2"><f>2+2</f><v>4</v></c>` + n('G5', 0.5, 3) + '<c r="H5" t="e"><v>#N/A</v></c>', s('B6', 'Ann') + s('C6', 'Nobody')]],
  ['Prizes', [s('A1', 'Prize') + s('B1', 'For'), s('A2', 'Cup') + s('B2', 'Sport')]],
  ['Secret', [s('A1', 'x') + s('B1', 'y'), s('A2', '1')], true],
]);
const FOLDER = OPENPUB_OUT.replace(/out\/$/, 'samples/probe/merge-pictures');
const say = () => $('listsay').textContent, notes = () => $('notes').innerText;
const button = (box, name) => [...document.querySelectorAll(`#${box} button`)].find((b) => b.textContent === name);
const text = (x) => (x.text ? words(x.text) : '');
const pictures = async (was) => { await until(() => T.mail.pics && T.mail.pics !== was, 8000); await wait(250); };

suite([
  ['an Excel list', async () => {
    await tap('maillist');
    check('the box says how', /Excel/.test($('listd').textContent) && document.activeElement === $('listtext'));
    await T.listFile(PEOPLE); await wait(50);
    check('the first sheet with a list on it is read', $('listsheet').value === '1' && $('listtext').value.split('\n')[0] === 'Name\tPhoto\tBorn\tPaid\tScore\tLate', $('listtext').value);
    const l = M.parse($('listtext').value);
    check('names, dates, money, per cent and answers of sums are as Excel shows them', l.rows && l.rows[0].join('|') === 'Siân Jones|siân jones|01/01/2010|£1,234.50|85%|TRUE' && l.rows[1].join('|') === 'Lee, Bo|C:\\Users\\Me\\Hills.jpg|02/01/2010|£4.00|50%|', l);
    check('it says what it found', /^3 rows\. Fields: Name, Photo, Born/.test(say()), say());
    check('hidden sheets are not offered', !$('sheetbox').hidden && [...$('listsheet').options].map((o) => o.textContent).join() === 'Notes,Class,Prizes');
    await choose('listsheet', 2); await until(() => /Prize/.test(say()));
    check('another sheet can be chosen', /^1 row\. Fields: Prize, For\.$/.test(say()), say());
    await T.listFile(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0])], 'old.xls'));
    check('an old .xls says what to do', /older kind/.test(say()) && $('sheetbox').hidden, say());
    await T.listFile(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0])], 'new.xlsx'));
    check('...and one with a password', /password/.test(say()), say());
    await T.listFile(new File(['hello'], 'x.xlsx'));
    check('...and a damaged one', /damaged/.test(say()), say());
    await T.listFile(new File(['Name;Prize\nAnn;1st'], 'x.csv'));
    check('a CSV file still opens', /^1 row\. Fields: Name, Prize/.test(say()), say());
    check('a list of one column keeps its commas', M.parse('Name\nJones, Ann').rows[0].join('|') === 'Jones, Ann');
    await T.listFile(PEOPLE);
    await tap('listok'); await wait(100);
    check('the list is counted', $('mailcount').textContent === '3 rows' && !$('mailfolder').disabled && $('listask').hidden);
  }],
  ['words and pictures', async () => {
    const before = T.doc().images.length;
    await tap('mailfolder');
    check('without a picture field it says what to do first', /Insert field/.test(notes()), notes());
    T.mail.testFolder = FOLDER;
    await tap('fieldbtn'); await wait(60);
    check('the menu offers words and pictures', !!button('fieldlist', 'Name') && !!button('fieldpics', 'Photo'));
    await click(mid(button('fieldpics', 'Photo')));
    await pictures(null);
    const f = shapes().find((x) => x.merge_picture);
    check('a picture field is a frame that says its column', f && f.merge_picture === 'Photo' && f.placeholder && /«Photo»/.test(el(f).textContent), f);
    check('what was found is told, and what was not', /2 of 3 pictures found/.test(notes()) && /Nobody/.test(notes()), notes());
    const p = T.mail.pics;
    check('pictures are found by name, turned upright, and made smaller', p.get('siân jones')[1] === 200 && p.get('siân jones')[2] === 400 && p.get('C:\\Users\\Me\\Hills.jpg')[1] === 3000 && p.get('Nobody') === null, [...p]);
    Object.assign(live(f), { x: 60, y: 60, w: 90, h: 90 }); T.rerender(page()); await wait(80);
    await dbl(at(105, 105));
    check('a double-click on it asks for nothing', !!live(f).merge_picture && !S().editing);
    T.select(page(), null); await wait(40);
    // a field with a word, in a box under it
    T.addText(); await wait(80); T.commitEdit();
    const t = S().sel.shape; Object.assign(live(t), { x: 60, y: 160, w: 200, h: 24 }); T.rerender(page()); T.select(page(), live(t)); await wait(60);
    await tap('fieldbtn'); await wait(60); await click(mid(button('fieldlist', 'Name'))); await wait(120);
    check('a word goes in beside it, on the first line of the empty box', live(t).text.paras.length === 1 && text(live(t)) === '#' && live(t).text.paras[0].runs.some((r) => r.field === 'merge:Name') && /«Name»/.test(el(t).textContent), live(t).text.paras);
    T.select(page(), null);
    await tap('mailprev'); await wait(300);
    const pic = () => el(f).querySelector('.op-pic img');
    check('Preview shows the first picture and name', pic() && /img\/1000000\?/.test(pic().src) && /Siân Jones/.test(el(t).textContent), [pic() && pic().src, el(t).textContent]);
    check('...the picture is really there', pic() && await until(() => pic().naturalWidth === 200, 2000), pic() && pic().naturalWidth);
    check('...filling the frame', near(parseFloat(pic().parentElement.style.height), 180), pic().parentElement.style.cssText);
    check('...and nothing of it is in the publication', live(f).image == null && live(f).placeholder && !JSON.stringify(T.doc()).includes('"image":100000') && T.doc().images.length === before);
    await wait(1200);
    check('the small page shows it too', !!document.querySelectorAll('#thumbs .thumb, #thumbs [data-index]')[0] && !!document.querySelector('#thumbs img[src*="img/1000000"]'));
    await tap('mailnext'); await tap('mailnext'); await wait(150);
    check('a picture that was not found leaves the frame', !pic() && /Ann/.test(el(t).textContent));
    await tap('mailprev'); await wait(150);
    check('Preview off: the field again', !pic() && !!el(f).querySelector('.op-frame') && /«Name»/.test(el(t).textContent), [el(f).innerHTML, el(t).textContent]); // (the column's name only shows when it fits the frame)
  }],
  ['copies', async () => {
    const f = shapes().find((x) => x.merge_picture), of = (pg) => pg.shapes.filter((x) => x.kind === 'picture' && x.image >= 1000000);
    const all = T.mergedPages(false), mine = all.filter((x, i) => i % T.doc().pages.length === page());
    check('each person gets their own picture', mine.length === 3 && of(mine[0]).length === 1 && of(mine[1]).length === 1 && of(mine[0])[0].image !== of(mine[1])[0].image, mine.map((x) => of(x).length));
    check('...an empty frame where there is none', of(mine[2]).length === 0 && mine[2].shapes.some((x) => x.placeholder && !x.merge_picture));
    check('...and nothing still to be filled', !/merge/.test(JSON.stringify(all)));
    // frames alone count as places too
    const g = JSON.parse(JSON.stringify(live(f))); Object.assign(g, { seq: 91001, x: 300 }); shapes().push(g); T.rerender(page());
    const fill = T.mergedPages(true).filter((x) => x.shapes.some((y) => y.seq === f.seq));
    check('several places fill in order', fill.length === 2 && of(fill[0]).length === 2, fill.map((x) => of(x).length));
    check('...a place left over prints nothing', !fill[1].shapes.find((x) => x.seq === 91001).placeholder);
    shapes().pop(); T.rerender(page());
  }],
  ['a catalogue', async () => {
    const b = T.catalogueBlock(page()), H = T.doc().height, W = T.doc().width;
    check('the block is what is round the fields', b && b.list.length === 2 && near(b.dx, 212) && near(b.dy, 136) && b.across === Math.floor((W - 60 - 60 + 13) / 212), b && [b.list.length, b.dx, b.dy, b.across, b.down]);
    // something lower down is in the way
    const foot = { kind: 'shape', shape_type: 1, seq: 91002, x: 40, y: 330, w: W - 80, h: 20, fill: { color: '#cccccc', opacity: 1 } };
    shapes().push(foot); T.rerender(page());
    const c = T.catalogueBlock(page());
    check('it stops at the first object in the way', c.down === 1 + Math.floor((330 - 184 + 1) / 136), [c.down, H]);
    foot.y = 190; T.rerender(page());
    const pages = T.mergedPages('catalogue').filter((x) => x.shapes.some((y) => y.seq === 91002)), d = T.catalogueBlock(page());
    check('rows run on over more pages, with the rest of the page on each', d.down === 1 && pages.length === Math.ceil(3 / d.across), [d.across, d.down, pages.length]);
    const names = pages.flatMap((x) => x.shapes.filter((y) => /Jones|Bo|Ann/.test(text(y))));
    check('every row once, in order, side by side', names.map(text).map((x) => x.trim()).join('/').replace(/Your text ?/g, '') === 'Siân Jones/Lee, Bo/Ann' && near(names[1].x - names[0].x, 212) && names[1].y === names[0].y, names.map((x) => [text(x), x.x, x.y]));
    const seqs = pages[0].shapes.map((x) => x.seq), st = names.map((x) => x.text.story);
    check('each copy is an object and a text of its own', new Set(seqs).size === seqs.length && new Set(st).size === st.length);
    shapes().splice(shapes().indexOf(foot), 1); T.rerender(page());
    // the menu makes them
    T.mail.made = null;
    await tap('mailgo'); await wait(80);
    check('the menu offers it', !$('mailcat').disabled);
    await tap('mailcat');
    check('the copies are made', await until(() => T.mail.made, 8000) && /copies\.opub$/.test(T.mail.made), T.mail.made);
  }],
  ['taking it off', async () => {
    const f = shapes().find((x) => x.merge_picture);
    T.select(page(), f); await wait(50);
    await click(at(105, 105), { right: true });
    const item = [...document.querySelectorAll('#ctxmenu button')].find((x) => /No picture from the list/.test(x.textContent));
    check('the right-click menu can', !!item);
    if (item) await click(mid(item));
    check('...and leaves an ordinary frame', !live(f).merge_picture && live(f).placeholder && /Click to add/.test(el(f).textContent) || live(f).w < 100, live(f));
    await press('z', CTRL); await wait(150);
    check('Undo brings it back', live(f).merge_picture === 'Photo');
    // names that differ only in capitals are the same column; a list without one is told
    await tap('maillist');
    await fillText('NAME\tphoto\nZoë\tHarbour');
    check('capitals do not matter', /^1 row/.test(say()) && !/doesn't have/.test(say()), say());
    await fillText('Name\tForm\nZoë\t7B');
    check('a missing column is told', /«Photo», which this list doesn't have/.test(say()), say());
    await fillText('NAME\tphoto\nZoë\tHarbour\nX\tBroken.jpg');
    const was = T.mail.pics; await tap('listok'); await pictures(was);
    check('the same folder is used for a new list', T.mail.pics.has('Harbour') && Array.isArray(T.mail.pics.get('Harbour')), [...(T.mail.pics || [])]);
    check('a damaged picture is told', typeof T.mail.pics.get('Broken.jpg') === 'string' && /Broken/.test(notes()), notes());
    const one = T.mergedPages(false).find((x) => x.shapes.some((y) => y.image >= 1000000));
    check('...and the words come from it', !!one && one.shapes.some((y) => /Zoë/.test(text(y))));
  }],
  ['the finished copies', async () => {
    const path = T.mail.made, was = T.doc().pages.length;
    aid({ cmd: 'dirty', value: false }); aid({ cmd: 'openPath', path });
    await until(() => T.doc().pages.length !== was || T.doc().name !== undefined && /copies/.test($('docname').textContent), 8000); await wait(600);
    const pics = T.doc().pages.flatMap((p) => p.shapes).filter((x) => x.kind === 'picture' && x.image != null);
    check('open with their pictures in them', /copies/.test($('docname').textContent) && T.doc().images.length > 0 && pics.length >= 2 && pics.every((x) => x.image < T.doc().images.length), [$('docname').textContent, T.doc().images.length, pics.length]);
  }],
  ['several to a sheet', async () => {
    const d = T.doc(); d.pages = JSON.parse(JSON.stringify(new Array(12).fill(d.pages[0]))); d.width = 255; d.height = 156; T.build(); await wait(300);
    const b = T.sheetsPlan('a4');
    check('small pages go side by side on A4', b.cols * b.rows === 10 && b.cols === 2, b);
    await tap('filebtn'); await wait(150);
    await click(mid(document.querySelector('[data-pane="print"], #fn-print') || $('filebtn'))); await wait(150);
    $('printsheet').scrollIntoView({ block: 'nearest' }); await tap('printsheet'); await wait(80);
    check('it says how many sheets', /2 across and 5 down: 10 to a sheet\. 2 sheets of A4/.test($('sheetsinfo').textContent), $('sheetsinfo').textContent);
    await choose('sheetswhat', 'same');
    check('...or a sheet of each', /12 sheets/.test($('sheetsinfo').textContent), $('sheetsinfo').textContent);
    await choose('sheetswhat', 'once');
    T.doSheets.path = OPENPUB_OUT + 'sheets.pdf';
    const most = [0, 0], look = setInterval(() => ['bside', 'bslot'].forEach((c, i) => { most[i] = Math.max(most[i], document.querySelectorAll('#printbook-out .' + c).length); }), 4);
    $('sheetspdf').scrollIntoView({ block: 'nearest' }); await tap('sheetspdf');
    await until(() => most[1], 5000);
    check('the pages are laid out', most.join() === '2,12', most);
    check('...and taken away again', await until(() => !$('printbook-out'), 12000));
    clearInterval(look);
  }],
]);
async function fillText(v) { $('listtext').value = v; $('listtext').dispatchEvent(new Event('input')); await wait(40); }
