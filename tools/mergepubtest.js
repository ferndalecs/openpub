// with: realinput.js
// The mail merge parts of Publisher files (0.4.4): a catalogue made with Publisher's catalogue merge.
//   tools\runtest.ps1 -File samples\probe\merge-catalogue.pub -Script tools\mergepubtest.js
// What it checks against is Publisher's own finished merge of the same file and list.
const LIST = 'Print\tSize\tPrice\tDescription\tPicture\n' + ['Hills', 'Harbour', 'Citrus', 'Letterpress', 'Five', 'Six', 'Seven'].map((n, i) => `${n}\tA4\t£1${i}.00\tWords ${i}.\tC:\\Somewhere\\${n}.jpg`).join('\n');
const leaves = (l) => l.flatMap((s) => (s.children ? leaves(s.children) : [s]));
suite([
  ['a catalogue', async () => {
    T.select(0, null); T.showTab('mail');
    const pg = T.doc().pages[0], g = pg.shapes.find((s) => s.merge_area), all = leaves([g]);
    check('Publisher\'s block and its fields are read', g && g.kind === 'group' && all.filter((s) => s.text).flatMap((s) => s.text.paras.flatMap((p) => p.runs)).filter((r) => r.field).map((r) => r.field.slice(6)).join() === 'Print,Price,Size,Description');
    check('...with the picture that comes from the list', all.filter((s) => s.merge_picture === 'Picture' && s.placeholder).length === 1 && all.length === 4, all.length);
    T.mail.testFolder = OPENPUB_OUT.replace(/out\/$/, 'samples/probe/merge-pictures');
    await tap('maillist');
    check('the list box says which headings it wants', $('listtext').placeholder.split('\t').sort().join() === 'Description,Picture,Price,Print,Size');
    $('listtext').value = LIST; $('listtext').dispatchEvent(new Event('input')); await wait(40);
    await tap('listok'); await wait(150);
    check('it says what to do next', /Pictures folder/.test($('notes').innerText), $('notes').innerText);
    await tap('mailgo'); await wait(60); await tap('mailcat'); await wait(150);
    check('...and makes nothing without the pictures', !T.mail.made && /Pictures folder first/.test($('notes').innerText), $('notes').innerText);
    await tap('mailfolder'); await until(() => T.mail.pics, 8000); await wait(200);
    const out = T.mergedPages('catalogue')[0], blocks = out.shapes.filter((s) => s.kind === 'group');
    check('two across, three down, each step the size of the block, as Publisher does', blocks.length === 6 && blocks.slice(0, 4).map((b) => [b.x, b.y].map((v) => Math.round(v)).join()).join(' ') === '48,120 297,120 48,342 297,342' || blocks.slice(0, 4).map((b) => [b.x, b.y].map((v) => Math.round(v)).join()).join(' ') === '48,120 298,120 48,342 298,342', blocks.map((b) => [b.x, b.y]));
    check('the seventh goes on a second page', T.mergedPages('catalogue').filter((p) => p.shapes.some((s) => s.kind === 'group')).length === 2);
    const pics = leaves(blocks).filter((s) => s.image >= 1000000), first = leaves([blocks[0]]);
    check('pictures fill their frames', pics.length === 2 && near(pics[0].w, 233.5, 0.2) && near(pics[0].h, 156.7, 0.2) && pics[1].crop && pics[1].crop[1] > 0.1, pics);
    check('words are where Publisher puts them', near(first.find((s) => s.text && words(s.text) === 'Hills').y, 285, 0.2) && first.some((s) => s.text && words(s.text) === 'A4. Words 0.'), first.map((s) => s.text && words(s.text)));
    check('nothing is left to fill in, and no block mark', !/merge_|merge:/.test(JSON.stringify(out)));
    const before = JSON.stringify(T.doc().pages[0].shapes);
    T.build(); await wait(200);
    check('the publication stays a template', JSON.stringify(T.doc().pages[0].shapes) === before && /merge_area/.test(before));
  }],
]);
