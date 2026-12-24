// Automated check of mail merge (0.3.80), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\mailtest.js
//   - lists from Excel (tabs, quoted cells) and CSV files, and what is wrong with one that isn't;
//   - a field in the text, the preview, a copy for each person, several people on a page;
//   - text that keeps fitting its box is fitted for each person;
//   - the copies are a publication that can be opened, and their file is gone once it is.
const T = OpenPubApp.test, M = OpenPubMerge;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
(async () => {
  try {
    await wait(1200);
    // ---- reading a list
    let l = M.parse('First name\tForm\r\nSiân\t7B\r\n"Lee ""Mo"" Ahmed"\t8C\r\n\t\r\n"Two\nlines"\t9A\r\n');
    check('cells pasted from Excel', l.rows && l.fields.join() === 'First name,Form' && l.rows.length === 3 && l.rows[1][0] === 'Lee "Mo" Ahmed' && l.rows[2][0] === 'Two lines', l);
    l = M.parse('Name,Prize\n"Jones, Ann",First\nBo,Second');
    check('a CSV file with a comma in a name', l.rows && l.rows[0][0] === 'Jones, Ann' && l.rows[1][1] === 'Second', l);
    l = M.parse('Name;Name;\nA;B;C');
    check('columns with the same name, or none, get their own', l.fields && l.fields.join() === 'Name,Name 2,Column 3', l);
    check('headings without people are explained', /headings/.test(M.parse('Name\tForm').error));
    check('an old Excel file keeps its accents', M.decode(new Uint8Array([0x5a, 0x6f, 0xeb])) === 'Zo\u00eb' && M.decode(new TextEncoder().encode('Tŷ')) === 'Tŷ');

    // ---- the Mailings tab
    const page = (i = 0) => T.doc().pages[i];
    const base = page().shapes.find((s) => s.kind === 'text' && !s.from_master);
    const run = (text, size) => Object.assign(JSON.parse(JSON.stringify(base.text.paras[0].runs[0])), { text, size, font: 'Arial', bold: false });
    let seq = 91000;
    const box = (x, y, w, h, runs) => {
      const s = JSON.parse(JSON.stringify(base));
      Object.assign(s, { x, y, w, h, seq: ++seq, rotation: 0 });
      s.text.story = seq; s.text.valign = 'top'; delete s.text.wrap; delete s.text.wrap_with;
      s.text.paras = [Object.assign(JSON.parse(JSON.stringify(base.text.paras[0])), { align: 'left', space_before: 0, space_after: 0, runs })];
      page().shapes.push(s); return s;
    };
    T.doc().pages.length = 1; page().shapes.length = 0;
    const a = box(60, 60, 300, 60, [run('Well done ', 14)]);
    T.rerender(0); await wait(200);
    T.showTab('mail');
    check('without a list only Choose list works', !$('maillist').disabled && $('fieldbtn').disabled && $('mailgo').disabled && $('mailprev').disabled);
    $('maillist').click(); await wait(80);
    $('listtext').value = 'First name\tForm\nSiân\t7B\nMaximilian Bartholomew-Featherstonehaugh\t8C\nBo\t9A';
    $('listtext').dispatchEvent(new Event('input'));
    check('the dialog says what it read', /3 rows/.test($('listsay').textContent) && /First name, Form/.test($('listsay').textContent), $('listsay').textContent);
    $('listok').click(); await wait(80);
    check('...and the tab counts them', $('mailcount').textContent === '3 rows' && !$('fieldbtn').disabled);
    T.select(0, page().shapes[0]); await wait(50);
    T.showTab('mail'); $('fieldbtn').click(); await wait(50);
    [...document.querySelectorAll('#fieldlist button')].find((b) => b.textContent === 'First name').click(); await wait(200);
    const now = (s) => page().shapes.find((x) => x.seq === s.seq);
    const words = (s) => T.shapeEl(0, now(s)).querySelector('.op-flow').innerText.replace(/[\u00AD\u200B\u2060]/g, '').trim();
    check('a field goes in at the end of the box', now(a).text.paras[0].runs.some((r) => r.field === 'merge:First name') && words(a) === 'Well done «First name»', words(a));
    $('mailprev').click(); await wait(200);
    check('Preview shows the first person', words(a) === 'Well done Siân' && $('mailwho').textContent === 'of 3' && $('mailno').value === '1', words(a));
    $('mailnext').click(); $('mailnext').click(); await wait(200);
    check('...and the others', words(a) === 'Well done Bo' && $('mailnext').disabled, words(a));
    $('mailprev').click(); await wait(200);
    check('...and then the field again', words(a) === 'Well done «First name»');

    // ---- the copies
    const text = (pg, n = 0) => pg.shapes[n].text.paras.map((p) => p.runs.map((r) => r.text).join('')).join('|');
    const before = JSON.stringify(T.doc().pages);
    let out = T.mergedPages(false);
    check('a page for each person', out.length === 3 && text(out[0]) === 'Well done Siân' && text(out[2]) === 'Well done Bo', out.map((p) => text(p)));
    check('...with no fields left', !JSON.stringify(out).includes('merge:'));
    check('...each with its own text', new Set(out.map((p) => p.shapes[0].text.story)).size === 3);
    check('...and the publication unchanged', JSON.stringify(T.doc().pages) === before);
    // text that keeps fitting
    const f = box(60, 200, 150, 40, [Object.assign(run('#', 30), { field: 'merge:First name' })]);
    f.text.fit = 'best'; T.rerender(0); await wait(100);
    out = T.mergedPages(false);
    const sizes = out.map((p) => p.shapes[1].text.paras[0].runs[0].size);
    check('Best fit is worked out for each person', sizes[1] < sizes[0] && sizes[0] <= sizes[2] && sizes[1] >= 6, sizes);
    // several people on a page: two rows of two
    page().shapes.length = 0;
    for (const [x, y] of [[300, 52], [40, 50], [40, 150], [300, 150]]) box(x, y, 200, 40, [Object.assign(run('#', 14), { field: 'merge:First name' }), run(' ', 14), Object.assign(run('#', 14), { field: 'merge:Form' })]);
    T.rerender(0);
    T.mail.list = M.parse('First name\tForm\n' + ['A', 'B', 'C', 'D', 'E'].map((n, i) => n + '\t' + i).join('\n'));
    out = T.mergedPages(true);
    const at = (pg, x, y) => pg.shapes.find((s) => s.x === x && s.y === y).text.paras[0].runs.map((r) => r.text).join('');
    check('several people fill a page in reading order', out.length === 2 && at(out[0], 40, 50) === 'A 0' && at(out[0], 300, 52) === 'B 1' && at(out[0], 40, 150) === 'C 2' && at(out[0], 300, 150) === 'D 3', out.map((p) => p.shapes.map((s) => s.text.paras[0].runs.map((r) => r.text).join(''))));
    check('...and places left over are empty', at(out[1], 40, 50) === 'E 4' && at(out[1], 300, 150).trim() === '');

    // ---- the new publication
    T.makeCopies(true);
    for (let i = 0; i < 40 && !T.mail.made; i++) await wait(100);
    check('the copies are written for the new window', /merge-test.*copies\.opub$/.test(T.mail.made || ''), T.mail.made);
    const left = T.doc().pages.length;
    window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
    window.ipc.postMessage(JSON.stringify({ cmd: 'openPath', path: T.mail.made }));
    for (let i = 0; i < 60 && T.doc().pages.length === left; i++) await wait(100);
    await wait(400);
    check('...and open there, untitled', T.doc().pages.length === 2 && !T.doc().path && /copies/.test(document.getElementById('docname').textContent), [T.doc().pages.length, T.doc().path, document.getElementById('docname').textContent]);
  } catch (e) { check('no error', false, String(e.stack || e).slice(0, 400)); }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
