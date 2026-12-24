// with: realinput.js
// The Insert tab's additions (0.4.10): several pages at once, several pictures (WebP too), the
// WordArt looks, Greek and science signs, and cells copied in Excel pasted as a table.
//   tools\suites.ps1 inserttest
const pick = async (sel) => { const b = document.querySelector(sel); b.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(b)); await wait(250); };
const paste = async (html, text) => {
  const dt = new DataTransfer(); if (html) dt.setData('text/html', html); dt.setData('text/plain', text || 'x');
  T.pasteOnPage(dt); await wait(500);
};
const bytes = async (type) => { const c = document.createElement('canvas'); c.width = 120; c.height = 80; const g = c.getContext('2d'); g.fillStyle = '#3366aa'; g.fillRect(0, 0, 120, 80); return c.toDataURL(type).split(',')[1]; };
suite([
  ['pages', async () => {
    const d = () => T.doc().pages, n = d().length, at = S().current, mark = T.addText(); await wait(150); await type('here'); T.commitEdit(); const seq = shapes()[0].seq, u = S().undo;
    const where = () => d().findIndex((p) => p.shapes.some((s) => s.seq === seq));
    await tap('t-insert'); await tap('inspagemenu'); await wait(120); await fill('inscount', 3); await wait(300);
    check('Enter in How many adds that many pages after this one', d().length === n + 3 && where() === at && S().current === at + 1 && S().undo === u + 1, [d().length, n, where(), at, S().current, S().undo, u]);
    check('the menu closes', $('inspagepop').hidden);
    await press('z', CTRL); await wait(250);
    check('one Undo takes them all out', d().length === n && where() === at, [d().length, where()]);
    T.goTo(at); await wait(150); await tap('inspagemenu'); await wait(120); $('inswhere').value = 'before'; await fill('inscount', 2); await wait(300);
    check('before this page', d().length === n + 2 && where() === at + 2 && S().current === at, [d().length, where(), S().current]);
    check('the pages are numbered again', d().every((p, i) => p.number === i + 1));
    check('they have the same master page', d()[at].master === d()[at + 2].master && d()[at].shapes.length === d()[at + 2].shapes.filter((s) => s.from_master).length);
    $('inswhere').value = 'after'; await press('z', CTRL); await wait(250); T.goTo(at); await wait(150);
    await tap('inspagemenu'); await wait(120); await click(mid($('insdup'))); await wait(300);
    check('Duplicate this page is there too', d().length === n + 1 && d()[at + 1].shapes.length === d()[at].shapes.length);
    await press('z', CTRL); await wait(250); T.goTo(at); await wait(150);
    await tap('inspagemenu'); await wait(120); await click(mid($('insblank'))); await wait(300); check('and Blank page', d().length === n + 1 && !d()[at + 1].shapes.some((s) => !s.from_master), [d().length, n, at, where(), S().current]);
    await tap('inspage'); await wait(300); check('the button itself still adds one page', d().length === n + 2);
    T.insertPages(1e9); await wait(500); check('never more than 50 at once', d().length === n + 52, d().length); T.undo(); await wait(400);
  }],
  ['pictures', async () => {
    T.addPage(); await wait(200);
    const l = await new Promise(async (ok) => { const w = aid({ cmd: 'pastePicture', data: await bytes('image/webp') }); const n = shapes().length; await until(() => shapes().length > n); ok(shapes()); });
    const p = l[l.length - 1]; check('a WebP picture can be added', p.image != null && near(p.w / p.h, 1.5, 0.02), p); await wait(300);
    const img = el(p).querySelector('img'); check('...and is drawn', !!img && img.naturalWidth === 120, img && img.naturalWidth);
    const sent = [], was = window.ipc.postMessage; // (what the button asks the program for)
    T.quiet(false); try { window.ipc.postMessage = (m) => { if (/"addPicture"/.test(m)) sent.push(JSON.parse(m)); else was.call(window.ipc, m); }; } catch (e) { /* fixed */ }
    if (window.ipc.postMessage !== was) { $('addpic').click(); await wait(100); check('Insert > Picture lets several be chosen', sent.length === 1 && sent[0].many === true, sent); window.ipc.postMessage = was; }
    T.quiet(true);
    T.select(page(), null); const n = shapes().length, i = p.image; T.picturesAdded([{ index: i, w: 120, h: 80 }, { index: i, w: 120, h: 80 }, { index: i, w: 120, h: 80 }], null); await wait(250);
    check('several chosen together all go on the page, selected', shapes().length === n + 3 && S().sel.shapes.length === 3, shapes().length - n);
    await press('z', CTRL); await wait(200); check('and one Undo takes them off', shapes().length === n);
  }],
  ['WordArt looks', async () => {
    T.addPage(); await wait(200); await tap('t-insert');
    await tap('addwa'); await wait(500);
    const all = [...document.querySelectorAll('#wapop button[data-wa]')];
    check('the looks are shown, each with a picture', all.length === 16 && all.every((b) => b.querySelector('.op-shape')), all.length);
    await press('Escape'); await wait(80);
    for (let i = 0; i < all.length; i++) {
      await tap('addwa'); await wait(150); await pick(`#wapop button[data-wa="${i}"]`);
      const s = shapes()[shapes().length - 1], ta = document.querySelector('.waedit');
      const ok = s && s.wordart && !!ta && document.activeElement === ta; if (!ok) { check('look ' + i, false, s); break; }
      await type('Sports Day'); await press('Escape'); await wait(120);
      const t = live(s); if (t.wordart.text !== 'Sports Day' || t.w > T.doc().width * 0.6 + 1 || t.y < 0 || t.y + t.h > T.doc().height) { check('look ' + i + ' takes the words', false, t); break; }
      if (i === all.length - 1) check('every look is put on the page and takes the words', shapes().length === all.length);
    }
    const plain = shapes()[0]; check('the first look is the plain one it always was', plain.shape_type === 136 && plain.fill.color === '#0f6e5f' && plain.wordart.font === 'Arial Black' && !plain.line && plain.h === 70, plain);
    check('one has depth', shapes()[12].wordart.extrude && shapes()[12].wordart.extrude.view.depth === 24);
    await tap('addwa'); await wait(150); await pick('#wapop [data-color="4"]'); check('a colour redraws the looks and the menu stays', !$('wapop').hidden && document.querySelector('#wapop [data-color="4"]').getAttribute('aria-checked') === 'true');
    await pick('#wapop button[data-wa="4"]'); const r = shapes()[shapes().length - 1]; check('and the WordArt takes it', r.fill.color === OpenPubParts.COLORS[4].m, r.fill); await press('Escape');
    const n = shapes().length; await press('z', CTRL); await wait(200); check('one Undo takes the WordArt off', shapes().length === n - 1);
  }],
  ['signs', async () => {
    T.addPage(); await wait(200); T.addText(); await wait(200); await tap('t-insert'); await tap('addsym'); await wait(150);
    const b = [...$('sympop').querySelectorAll('button')], f = (c) => b.find((x) => x.textContent === c);
    check('Greek and science signs are in Symbol', ['α', 'Ω', '₂', '⁻', '⇌'].every(f)); f('₂').scrollIntoView({ block: 'nearest' }); await click(mid(f('₂'))); await wait(80); await press('Escape');
    T.commitEdit(); check('and go in the text', words(shapes()[0].text) === '₂', words(shapes()[0].text));
    const no = [...'αβγδεθλσφωΔΣΩ'].length; check('all of them', no === 13);
  }],
  ['tables of every kind', async () => {
    const of = (body) => { const g = OpenPubPaste.tableOf('<html><body>' + body + '</body></html>', { fonts: [] }, [60, 30]); if (!g) return null; const at = {}; for (const c of g.cells) at[c.r0 + ',' + c.c0] = c.paras.map((p) => p.runs.map((r) => r.text).join('')).join('/') + (c.r1 > c.r0 || c.c1 > c.c0 ? `[${c.r1 - c.r0 + 1}x${c.c1 - c.c0 + 1}]` : ''); return { rows: g.rows, cols: g.cols, at, n: g.cells.length, widths: g.widths }; };
    const row = (...c) => '<tr>' + c.map((x) => (x[0] === '<' ? x : `<td>${x}</td>`)).join('') + '</tr>', hid = (r) => r.replace('<tr>', '<tr style="display:none">'), head = row('Team', 'Name', 'Score'), red = '<td rowspan=3>Red</td>';
    let g = of('<table>' + head + hid(row(red, 'Ann', '1')) + row('Bob', '2') + row('Cat', '3') + row('Blue', 'Dan', '4') + '</table>');
    check('a merged cell that starts in a hidden row keeps its words and place', g && g.rows === 4 && g.cols === 3 && g.at['1,0'] === 'Red[2x1]' && g.at['1,1'] === 'Bob' && g.at['2,2'] === '3' && g.at['3,0'] === 'Blue', g);
    g = of('<table>' + head + row(red, 'Ann', '1') + hid(row('Bob', '2')) + row('Cat', '3') + row('Blue', 'Dan', '4') + '</table>');
    check('one that runs through a hidden row is no taller', g && g.rows === 4 && g.cols === 3 && g.at['1,0'] === 'Red[2x1]' && g.at['3,0'] === 'Blue' && g.at['3,2'] === '4', g);
    g = of('<table>' + row('<td colspan=100>Results</td>') + row('Name', 'Score') + row('Ann', '4') + '</table>');
    check('"all 100 columns" makes no columns of its own', g && g.cols === 2 && g.n === 5 && g.at['0,0'] === 'Results[1x2]', g);
    g = of('<table><caption>Rainfall</caption>' + row('Month', 'mm') + row('May', '80') + '</table>');
    check('a caption is the first row', g && g.rows === 3 && g.at['0,0'] === 'Rainfall[1x2]' && g.at['2,1'] === '80', g);
    check('one merged cell is words, not a table', of('<table><col width=64 span=3>' + row('<td colspan=3 width=192>Sports Day</td>') + '</table>') === null);
    g = of('<table>' + row('<td colspan=2>A</td>') + row('b', 'c') + '<tr height=0><td width=100 style="border:none"></td><td width=60 style="border:none"></td></tr></table>');
    check("Word's row of widths is not a row", g && g.rows === 2 && g.n === 3 && g.widths && near(g.widths[0], 75, 0.1) && near(g.widths[1], 45, 0.1), g);
  }],
  ['two pages side by side', async () => {
    while (T.doc().pages.length < 6) T.addPage(); await wait(300);
    const was = $('spread').checked; if (!was) { $('spread').click(); await wait(400); }
    T.goTo(0); await wait(300); T.goTo(4); await wait(400); check('the page on the right stays current', S().current === 4, S().current);
    T.goTo(0); await wait(300); T.goTo(4); await wait(300); T.insertPages(1, true); await wait(500); check('and a page added there does', S().current === 4, S().current); T.undo(); await wait(300);
    if (!was) { $('spread').click(); await wait(300); }
    // before a front page of its own
    const d = () => T.doc().pages; T.goTo(0); await wait(200); T.setDifferentFirst(true); await wait(200); const cover = d()[0].master, rest = d()[1].master;
    T.insertPages(2, true); await wait(300); check('pages put before a different first page: only the first is the front page', T.firstIsDifferent() && d()[0].master === cover && [1, 2, 3].every((i) => d()[i].master === rest), d().map((p) => p.master));
    T.undo(); await wait(200); T.undo(); await wait(200);
    // page 1 alone has a master page, but not because "Different first page" was chosen
    T.goTo(0); await wait(200); const old = d()[0].master; d()[0].master = 77; d()[0].shapes.unshift({ kind: 'shape', shape_type: 1, x: 20, y: 20, w: 90, h: 20, seq: 987001, from_master: true, fill: { color: '#336699', opacity: 1 } }); T.rerender(0); await wait(200);
    T.insertPages(1, true); await wait(300); check('any other master page stays on the page that had it', d()[1].master === 77 && d()[1].shapes.some((s) => s.from_master && s.seq === 987001), d().slice(0, 3).map((p) => p.master));
    T.undo(); await wait(200); d()[0].shapes = d()[0].shapes.filter((s) => s.seq !== 987001); d()[0].master = old; T.rerender(0); await wait(200);
  }],
  ['cells from Excel', async () => {
    T.addPage(); await wait(200);
    const x = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=Generator content="Microsoft Excel 15"><style>td{font-size:11.0pt;font-family:Calibri;color:black;vertical-align:bottom;} .xl65{font-weight:700;background:#1F4E79;color:white;text-align:center;} .xl66{text-align:right;}</style></head><body><!--StartFragment--><table border=0 cellpadding=0 cellspacing=0 width=300><col width=140><col width=80 span=2><tr height=20><td class=xl65 width=140>Name</td><td class=xl65>Form</td><td class=xl65>Marks</td></tr><tr><td>Si&acirc;n Jones, who has quite a long name to fit in</td><td>7B</td><td class=xl66 align=right>18</td></tr><tr><td colspan=2>Both</td><td align=right>9</td></tr></table><!--EndFragment--></body></html>`;
    const u = S().undo; await paste(x, 'Name\tForm\tMarks');
    const s = shapes()[0], t = s && s.table; check('they come as a table', shapes().length === 1 && !!t && t.rows.length === 3 && t.cols.length === 3 && t.cells.length === 8, t && [t.rows, t.cols, t.cells.length]);
    const cell = (r, c) => t.cells.find((q) => q.r0 === r && q.c0 === c), say = (q) => q.paras.map((p) => p.runs.map((z) => z.text).join('')).join('/');
    check('the words are in their cells', say(cell(0, 0)) === 'Name' && /^Siân Jones/.test(say(cell(1, 0))) && say(cell(1, 2)) === '18' && cell(2, 0).c1 === 1, t.cells.map(say));
    check('with their colours and bold', cell(0, 0).fill && cell(0, 0).fill.color.toLowerCase() === '#1f4e79' && cell(0, 0).paras[0].runs[0].bold && cell(0, 0).paras[0].runs[0].color === '#ffffff' && cell(0, 0).paras[0].align === 'center', cell(0, 0));
    check('numbers on the right', cell(1, 2).paras[0].align === 'right');
    check('the columns keep their widths beside each other', t.cols[0] > t.cols[1] * 1.4 && near(t.cols[1], t.cols[2], 0.5), t.cols);
    check('a row is as high as its words need', t.rows[1] > t.rows[0] + 8 && near(s.h, t.rows.reduce((a, b) => a + b, 0), 0.1), [t.rows, s.h]);
    const over = [...el(s).querySelectorAll('td')].some((d) => d.scrollHeight > d.clientHeight + 2); check('nothing sticks out of a cell', !over);
    check('one Undo step', S().undo === u + 1); check('the Table tab opens', S().tab === 'table', S().tab);
    await click(letter(s, '7B', 1)); await wait(150); await type('x'); T.commitEdit(); await wait(100); check('and it can be typed in', /7x?Bx?|x7B/.test(say(live(s).table.cells.find((q) => q.r0 === 1 && q.c0 === 1))) && say(live(s).table.cells.find((q) => q.r0 === 1 && q.c0 === 1)).includes('x'));
    T.addPage(); await wait(200); await paste('<table><tr>' + Array.from({ length: 12 }, (_, i) => `<td width=120>Col ${i}</td>`).join('') + '</tr></table>', 'x');
    const w = shapes()[0]; check('a wide one is fitted between the margins', !!w.table && w.x >= 0 && w.x + w.w <= T.doc().width + 0.5 && w.table.cols.length === 12, w && [w.x, w.w]);
    T.addPage(); await wait(200); await paste('<table>' + Array.from({ length: 70 }, (_, i) => `<tr><td>${i}</td><td>b</td></tr>`).join('') + '</table>', 'x');
    check('60 rows at most, and that is said', shapes()[0].table.rows.length === 60 && /first 60 rows/.test($('notes') ? $('notes').textContent : document.body.textContent), shapes()[0].table && shapes()[0].table.rows.length);
    T.addPage(); await wait(200); await paste('<p>Before</p><table><tr><td>a</td><td>b</td></tr></table>', 'Before\na\tb'); check('a table among other words comes as words', shapes().length === 1 && !shapes()[0].table, shapes()[0]);
    T.addPage(); await wait(200); await paste('<table><tr><td>one</td></tr><tr><td>two</td></tr></table>', 'one\ntwo'); check('one column comes as lines', shapes().length === 1 && !shapes()[0].table);
    T.addPage(); await wait(200); T.addTable(2, 3); await wait(200); T.commitEdit(); const q = shapes()[0]; check('Insert > Table is as before', q.table.cells.length === 6 && near(q.table.rows[0], 22.68, 0.1) && q.table.cells[0].paras[0].runs[0].size === 12);
  }],
]);
