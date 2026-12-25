// with: realinput.js
// Glitches found by the fourth review of 0.4.22: the height of tables, and the cursor after Undo.
//   tools\suites.ps1 glitchtest9
const box = async (paras, more) => {
  T.commitEdit(); T.select(page(), null); T.addText(); await wait(140); T.commitEdit();
  const s = S().sel.shape, p0 = s.text.paras[0], r0 = p0.runs[0], o = Object.assign({ x: 60, y: 90, w: 400, h: 240 }, more);
  Object.assign(s, { x: o.x, y: o.y, w: o.w, h: o.h });
  s.text.paras = paras.map((p) => { const q = typeof p === 'string' ? { t: p } : p; return Object.assign({}, p0, q.p, { runs: [].concat(q.t).map((r) => Object.assign({}, r0, { font: 'Arial', size: 12 }, typeof r === 'string' ? { text: r } : r)) }); });
  T.select(page(), null); T.rerender(page()); await wait(80); T.select(page(), live(s)); await wait(60);
  return s;
};
const ps = (s) => live(s).text.paras, home = async () => { if ($('p-home') && $('p-home').hidden) await tap('t-home'); await wait(60); };
const menu = async (btn, pop) => { await home(); if ($(pop).hidden) await tap(btn); await wait(150); };
const inPop = async (pop, q) => { const b = $(pop).querySelector(q); if (!b) throw new Error('no ' + q); b.scrollIntoView({ block: 'nearest' }); await wait(40); await click(mid(b)); await wait(140); };
const put = async (id, v) => { const e = $(id); if (!e) throw new Error('no box ' + id); e.scrollIntoView({ block: 'nearest' }); await wait(30); await click(mid(e)); await press('a', CTRL); if (v === '') await press('Delete'); else await type(String(v)); await press('Enter'); await wait(140); };
const on = (id) => $(id).getAttribute('aria-pressed') === 'true';
const marked = (pop, key) => [...$(pop).querySelectorAll(`[data-${key}]`)].filter((b) => b.getAttribute('aria-checked') === 'true' || b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset[key]).join();
const cursor = async (s, word, i) => { T.select(page(), live(s)); await click(letter(s, word, i || 0)); await wait(80); };
const pick2 = async (s, a, b) => { await cursor(s, a); await click(letter(s, b, b.length - 1).map((v, k) => (k ? v : v + 1)), { mods: SHIFT }); await wait(120); };
const labels = (s) => [...el(s).querySelectorAll('.op-bullet')].map((b) => b.textContent).join(' ');
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const CM = 72 / 2.54;
const said = async (t) => { aid({ cmd: 'cdp', method: 'Input.insertText', params: { text: t } }); await wait(90); };
const G = (s) => [live(s).x, live(s).y, live(s).w, live(s).h];
const wheel = async (dy, mods) => { const [x, y] = mid($('view')); mouse('mouseWheel', x, y, { deltaX: 0, deltaY: dy, modifiers: mods || 0 }); await wait(260); };
/** n empty pages, the first of them shown. */
const clear = async (n) => { T.commitEdit(); T.cancelTool(); T.setMasterMode(false); T.select(0, null); const d = T.doc(); while (d.pages.length > 1) T.deletePage(); d.pages[0].shapes.length = 0; d.pages[0].master = 0; delete d.masters; delete d.pages[0].layout; T.build(); if (n > 1) T.insertPages(n - 1); T.goTo(0); await wait(250); };
const on1 = (i, s) => T.doc().pages[i].shapes.find((x) => x.seq === s.seq);
const star = async (x, y, w, h) => { T.addShape({ kind: 'shape', shape_type: 12, x, y, w: w || 120, h: h || 120, fill: { color: '#ffcc00' } }, false); await wait(80); const s = S().sel.shape; return s; };
const LIST5 = 'Name\tForm\nAnn\t7A\nBen\t7B\nCat\t7C\nDai\t7D\nElin\t7E';
const load5 = async () => { T.mail.list = OpenPubMerge.parse(LIST5); T.mail.skip.clear(); T.showPerson(null); await wait(80); };
const text = (s) => words(s.text), field = (n) => ({ text: '#', field: 'merge:' + n });
/** A story over pages a and b (from 0): its boxes. */
const over = async (a, b) => { T.goTo(a); await wait(80); const s = await box([{ t: Array.from({ length: 60 }, (_, i) => 'w' + (100 + i)).join(' '), p: {} }], { x: 60, y: 90, w: 200, h: 100 }); T.armLink(); const why = T.linkTo(b, null, { x: 60, y: 90 }); if (why) check('linked', false, why); await wait(300); T.commitEdit(); T.goTo(a); await wait(150); return s; };
const cursor2 = async (s, word, i) => { await click(letter(s, word, i)); await wait(80); };
const LIST = { bullet: { text: '', number: 0, separator: '.' }, left: 28.35, first: -28.35 }, DOTS = { bullet: { text: '\u2022' }, left: 28.35, first: -28.35 };
const cell = (t, n) => el(t).querySelectorAll('td')[n], rowsOf = (t) => T.drawnRows(page(), live(t)).map((v) => Math.round(v)), made = (t) => live(t).table.rows.map((v) => Math.round(v));
const LONG = 'The river starts in the hills above the town and runs past the mill, the school and the old bridge before it reaches the sea. ';
const fake = () => new DataTransfer();
const pic = async (o) => { const got = await T.addImages([png(300, 200, '#3366cc')]); T.addShape(Object.assign({ kind: 'image', image: got[0], x: 90, y: 110, w: 90, h: 60 }, o), false); await wait(120); return S().sel.shape; };
const said0 = (ch) => press(ch, SHIFT);
const THREE = ['One', 'Two', 'Three'].map((t) => ({ t, p: DOTS }));
const HALL = 'The choir sings in the hall on Friday and every parent is welcome to come along and hear them';
/** The object now, on whichever page: its paragraphs. */
const typed = async (t) => { for (const w of t.split(' ')) { await press(' '); await said(w); } };
const sumOf = (t) => T.drawnRows(page(), live(t)).reduce((x, y) => x + y, 0);
const asHigh = (name, t) => check(name, near(live(t).h, sumOf(t), 1.5), [live(t).h, sumOf(t)]);
/** Clicks into a cell and leaves the cursor at the end of its words. */
const into = async (t, n) => { await click(mid(cell(t, n))); await wait(80); if (!S().editing) { await click(mid(cell(t, n))); await wait(80); } await press('End'); };
const setCell = (t, n, words) => { const c = live(t).table.cells[n], p0 = c.paras[0], r0 = p0.runs[0]; c.paras = [].concat(words).map((w) => Object.assign({}, p0, { runs: [Object.assign({}, r0, typeof w === 'string' ? { text: w } : w)] })); };
suite([
  ['a table with fields changed in the preview', async () => {
    await clear(1); T.mail.list = OpenPubMerge.parse('Name\tA1\tA2\tTown\nAnn\t1 Hill\t\tNeath\nBen\t2 Hill\tFlat 1\tBarry'); T.mail.skip.clear(); T.showPerson(null); T.addTable(1, 1); await wait(150); const t = S().sel.shape; Object.assign(live(t), { x: 60, y: 100 });
    setCell(t, 0, ['Name', 'A1', 'A2', 'Town'].map(field)); T.rerender(page()); await wait(60); T.select(page(), null); T.select(page(), live(t)); T.selectCells(0, 0); T.setCellFill('#ddeeff'); await wait(100); const h = live(t).h; check('four lines tall', h > 45, h);
    T.showPerson(0); await wait(120); T.select(page(), live(t)); T.selectCells(0, 0); T.setCellFill('#ffeeaa'); await wait(150); check('the preview is still on', /Ann/.test(el(t).textContent), el(t).textContent.slice(0, 60)); T.showPerson(null); await wait(150); check('the box is as high as before', near(live(t).h, h, 1.5), [h, live(t).h]); asHigh('and as what is drawn', t); T.mail.list = null;
  }],
  ['Replace all in a table', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape; for (const n of [0, 4, 8]) setCell(t, n, 'HT'); T.rerender(page()); T.select(page(), null); const low = live(t).h;
    const all = async (a, b) => { await press('f', CTRL); await wait(150); $('findq').value = a; $('findq').dispatchEvent(new Event('input', { bubbles: true })); $('findr').value = b; T.replaceAll(); await wait(200); await press('Escape'); };
    await all('HT', 'Headteacher and the lead for safeguarding in the whole of the lower school'); check('replaced', words(live(t).table.cells[4]).startsWith('Headteacher')); check('the rows grew', sumOf(t) > low + 15, [low, sumOf(t)]); asHigh('and the box', t);
    await all('Headteacher and the lead for safeguarding in the whole of the lower school', 'HT'); check('low again', near(live(t).h, low, 1.5), [low, live(t).h]); T.undo(); await wait(150); asHigh('Undo', t);
  }],
  ['a lower height typed for a table with a tall row', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape; live(t).y = 40; setCell(t, 0, Array.from({ length: 24 }, () => 'line')); live(t).table.rows[1] = live(t).table.rows[2] = 113.4; T.rerender(page()); T.select(page(), live(t)); T.selectCells(0, 0); T.setCellFill('#eeeeee'); await wait(100); const tall = T.drawnRows(page(), live(t))[0];
    T.select(page(), null); T.select(page(), live(t)); await wait(60); await tap('t-shape'); const want = Math.round((tall + 56.8) / CM * 10) / 10; await fill('gh', want + ' cm'); await wait(150); check('that height, the first time', near(live(t).h, want * CM, 2.5), [want * CM, live(t).h, rowsOf(t)]);
    await fill('gh', '5 cm'); await wait(150); check('never less than its words, and every row stays', made(t).every((v) => v > 0) && near(live(t).h, sumOf(t), 1.5), [live(t).h, made(t)]);
  }],
  ['a wide font that is loaded late', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape; for (const n of [0, 4]) setCell(t, n, 'Every pupil needs a coat and a packed lunch'); T.rerender(page()); T.select(page(), live(t)); T.selectCells(2, 2); T.setCellFill('#eeeeee'); await wait(80); T.select(page(), null); T.select(page(), live(t)); await home(); await put('font', 'Rockwell Extra Bold'); await wait(900); asHigh('the box follows', t); T.undo(); await wait(200); asHigh('Undo', t);
  }],
  ['Undo brings an object back while the cursor is in a cell', async () => {
    await clear(1); const b = await box(['A word'], { y: 40, h: 40 }); T.addTable(3, 3); await wait(150); const t = S().sel.shape; live(t).y = 150; setCell(t, 4, 'Monday'); T.rerender(page()); T.select(page(), live(b)); await press('Delete'); await wait(100); check('gone', shapes().length === 1); await into(t, 4); await press('z', CTRL); await wait(200);
    check('it is back, and the cursor is where it was', shapes().length === 2 && S().editing && S().sel.shape.seq === t.seq, [shapes().length, S().editing]); await press('Backspace'); await press('Escape'); await wait(100); check('Backspace takes one letter', shapes().length === 2 && words(live(t).table.cells[4]) === 'Monda', shapes().length === 2 && words(live(t).table.cells[4]));
  }],
  ['Undo of Bring to front while typing in a cell', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape; live(t).y = 150; setCell(t, 4, 'Monday'); T.rerender(page()); await star(420, 40, 60, 60); await into(t, 4); T.reorder(true); await wait(150);
    check('in front', shapes()[1].seq === t.seq, shapes().map((x) => x.seq)); if (!S().editing) await into(t, 4); await press('z', CTRL); await wait(200); await press('Backspace'); await press('Escape'); await wait(100); check('Backspace takes one letter', words(live(t).table.cells[4]) === 'Monda', words(live(t).table.cells[4]));
  }],
  ['Undo in a group', async () => {
    await clear(1); const a = await box(['One'], { y: 60, w: 200, h: 40 }), b = await box(['Two'], { y: 130, w: 200, h: 40 }), c = await box(['Three'], { y: 200, w: 200, h: 40 }); T.selectMany(page(), [live(a), live(b), live(c)]); T.groupSel(); await wait(120); const g = S().sel.shape, kids = () => live(g).children.map((x) => words(x.text)).join();
    await click(letter(g, 'One', 1)); await wait(100); if (S().editing) await press('Escape'); if (S().sel.shape.seq !== a.seq) { await click(letter(g, 'One', 1)); await wait(100); if (S().editing) await press('Escape'); } check('One is selected', S().sel.shape.seq === a.seq, S().sel.shape.kind); await press('Delete'); await wait(120); check('deleted', kids() === 'Two,Three', kids());
    for (let i = 0; i < 3 && !(S().editing && S().sel.shape.seq === b.seq); i++) { await click(letter(g, 'Two', 2)); await wait(120); } await press('End'); await press('z', CTRL); await wait(250); check('One is back, the cursor is in Two', kids() === 'One,Two,Three' && S().editing && S().sel.shape.seq === b.seq, [kids(), S().editing, S().sel && S().sel.shape.seq, b.seq]); await press('Backspace'); await press('Escape'); await wait(100); check('Two is changed', kids() === 'One,Tw,Three', kids());
  }],
  ['words undone on the master page', async () => {
    await clear(1); T.newMaster(); T.setMasterMode(true); await wait(150); const s = await box(['The school fair']); await cursor(s, 'school', 0); if (!S().editing) await click(letter(s, 'school', 0)); await press('Home'); for (let i = 0; i < 4; i++) await press('ArrowRight'); await said('summer '); check('typed', S().editing); T.undo(); await wait(250);
    check('undone', words(live(s).text) === 'The school fair' && S().editing, words(live(s).text)); await said('spring '); await press('Escape'); await wait(150); check('the next words go to the same place', words(live(s).text) === 'The spring school fair', words(live(s).text)); T.setMasterMode(false); await wait(80);
  }],
  ['words done again on the master page', async () => {
    await clear(1); T.newMaster(); T.setMasterMode(true); await wait(150); const s = await box(['School']); await cursor(s, 'School', 3); if (!S().editing) await click(letter(s, 'School', 3)); await press('End'); await said(' Newsletter'); T.undo(); await wait(250); T.redo(); await wait(250); await said(' 2026'); await press('Escape'); await wait(150); check('after them', words(live(s).text) === 'School Newsletter 2026', words(live(s).text)); T.setMasterMode(false); await wait(80);
  }],
  ['words undone in a linked box', async () => {
    await clear(1); const a = await box(['The school fair'], { w: 220, h: 60 }), b = await box([''], { x: 320, w: 200, h: 200 }); T.select(page(), live(a)); T.armLink(); await wait(60); await click(mid(el(b))); await wait(250); T.commitEdit(); const first = () => T.chainOf(live(a))[0].shape.text.paras[0].runs.map((r) => r.text).join('');
    T.select(page(), live(a)); await click(letter(a, 'school', 0)); await wait(80); if (!S().editing) await click(letter(a, 'school', 0)); await press('Home'); for (let i = 0; i < 4; i++) await press('ArrowRight'); await said('summer '); T.undo(); await wait(250); check('undone', first().replace(/\u00ad/g, '') === 'The school fair' && S().editing, first()); await said('spring '); await press('Escape'); await wait(150); check('the next words go to the same place', first().replace(/\u00ad/g, '') === 'The spring school fair', first());
  }],
  ['Undo of the row that Tab made', async () => {
    for (const master of [false, true]) {
      await clear(1); if (master) { T.newMaster(); T.setMasterMode(true); await wait(150); } T.addTable(3, 3); await wait(150); const t = S().sel.shape; setCell(t, 6, 'Total'); setCell(t, 8, '25'); T.rerender(page()); await into(t, 8); await press('Tab'); await wait(200); check('a new row', live(t).table.rows.length === 4); await press('z', CTRL); await wait(250);
      check('it goes, and the cursor is back in the last cell', live(t).table.rows.length === 3 && S().editing, [live(t).table.rows.length, S().editing, master]); await said('0'); await press('Escape'); await wait(100); check('typed there', words(live(t).table.cells[8]) === '250' && words(live(t).table.cells[6]) === 'Total', [words(live(t).table.cells[6]), words(live(t).table.cells[8])]);
      if (master) T.setMasterMode(false); await wait(80);
    }
  }],
  ['Undo of a row put in above, with the cursor in a cell', async () => {
    await clear(1); T.addTable(3, 2); await wait(150); const t = S().sel.shape; ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'].forEach((w, n) => setCell(t, n, w)); T.rerender(page()); T.select(page(), live(t)); T.selectCells(0, 0); T.insertRows(false); await wait(150); T.select(page(), null); const at = () => live(t).table.cells.map((c) => words(c)).join(); const n = [...el(t).querySelectorAll('td')].findIndex((d) => /b2/.test(d.textContent)); await into(t, n);
    await press('z', CTRL); await wait(250); check('the row goes', live(t).table.rows.length === 3); await press('Backspace'); await press('Escape'); await wait(100); check('only the cell with the cursor is changed, if any', !!live(t) && ['a1,a2,b1,b,c1,c2', 'a1,a2,b1,b2,c1,c2'].includes(at()), live(t) ? at() : 'the table is gone');
  }],
  ['the sign after a link put right', async () => {
    const link = { text: 'website', link: 'https://www.bbc.co.uk', color: '#0563c1', underline: true }, linked = (s) => ps(s)[0].runs.filter((r) => r.link).map((r) => r.text).join('').replace(/\u00ad/g, '');
    await clear(1); const s = await box([{ t: ['Visit our ', link, '.'] }]); await cursor(s, 'our', 1); await press('End'); await press('Backspace'); await said('!'); await press('Escape'); await wait(100); check('the new sign is not in the link', linked(s) === 'website' && words(live(s).text) === 'Visit our website!', [linked(s), words(live(s).text)]);
    const q = await box([{ t: ['Visit our ', link, '.'] }]); await cursor(q, 'our', 1); await press('End'); await press('Backspace'); await press('Backspace'); await said('e'); await press('Escape'); await wait(100); check('a letter of the link is', linked(q) === 'website', [linked(q), words(live(q).text)]);
    const r = await box([{ t: ['Visit our ', link, ' today'] }]); await cursor(r, 'our', 1); await press('Home'); for (let i = 0; i < 16; i++) await press('ArrowRight'); await press('ArrowRight', SHIFT); await press('Backspace'); await said('e'); await press('Escape'); await wait(100); check('a marked letter too', linked(r) === 'website', [linked(r), words(live(r).text)]);
  }],
  ['Undo of a colour given to three cells, with the cursor in another', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape, at = () => live(t).table.cells.map((c) => words(c)).join(); for (let n = 0; n < 9; n++) setCell(t, n, 'ab' + n); T.rerender(page()); T.select(page(), live(t)); T.selectCells(0, 0, 0, 2); T.setCellFill('#ffeeaa'); await into(t, 4); await press('z', CTRL); await wait(200);
    check('the cursor stays', S().editing && !live(t).table.cells[0].fill, S().editing); await press('Backspace'); await press('Escape'); await wait(100); check('one letter goes', at() === 'ab0,ab1,ab2,ab3,ab,ab5,ab6,ab7,ab8', at());
    T.select(page(), null); T.select(page(), live(t)); T.selectCells(0, 0, 0, 1); T.mergeCells(); await wait(120); const n = live(t).table.cells.findIndex((c) => words(c) === 'ab8'), td = [...el(t).querySelectorAll('td')].find((d) => /ab8/.test(d.textContent)); await click(mid(td)); await wait(80); if (!S().editing) await click(mid(td)); await press('End'); await press('z', CTRL); await wait(200); await press('Backspace'); await press('Escape'); await wait(100); check('after Undo of Merge cells too', n === 7 && at() === 'ab0,ab1,ab2,ab3,ab,ab5,ab6,ab7,ab', [n, at()]);
  }],
  ['Undo and Redo of Merge cells, with the cursor in the merged words', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape, at = () => live(t).table.cells.slice(0, 2).map((c) => words(c)).join(), start = async () => { T.select(page(), null); T.select(page(), live(t)); T.selectCells(0, 0, 0, 1); T.mergeCells(); await wait(120); }; setCell(t, 0, 'one'); setCell(t, 1, 'two'); T.rerender(page()); await start(); check('merged', words(live(t).table.cells[0]) === 'one/two', at());
    T.select(page(), live(t)); await click(letter(t, 'two', 2)); await wait(80); if (!S().editing) await click(letter(t, 'two', 2)); await press('End'); await press('z', CTRL); await wait(200); await press('Backspace'); if (S().editing) await press('Escape'); await wait(100); check('Undo: no other words are changed', !!live(t) && at() === 'one,two', live(t) && at());
    await start(); T.undo(); await wait(150); T.select(page(), null); await into(t, 1); await press('y', CTRL); await wait(200); await press('Backspace'); if (S().editing) await press('Escape'); await wait(100); check('Redo: the same', !!live(t) && words(live(t).table.cells[0]) === 'one/two', live(t) && at());
  }],
  ['Undo of a new row, with the cursor in an empty cell', async () => {
    for (const fresh of [false, true]) {
      await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape, at = () => live(t).table.cells.map((c) => words(c)).join(); setCell(t, 0, 'Monday'); T.rerender(page()); await into(t, 0); T.insertRows(true); await wait(150); if (S().editing) await press('Escape'); check('a row', live(t).table.rows.length === 4); await into(t, fresh ? 4 : 1); await press('z', CTRL); await wait(200);
      check(fresh ? 'its cell is gone: nothing is selected' : 'the cursor stays in the empty cell', live(t).table.rows.length === 3 && S().editing === !fresh && (!fresh || !S().sel), [S().editing, !!S().sel]); await said('9'); if (S().editing) await press('Escape'); await wait(100); check('Monday is as it was', !!live(t) && words(live(t).table.cells[0]) === 'Monday' && (fresh || words(live(t).table.cells[1]) === '9'), at());
    }
  }],
  ['a line end taken out after a link', async () => {
    const link = { text: 'website', link: 'https://www.bbc.co.uk', color: '#0563c1', underline: true }, linked = (s) => ps(s)[0].runs.filter((r) => r.link).map((r) => r.text).join('').replace(/\u00ad/g, '');
    for (const key of ['Enter', 'Tab']) { await clear(1); const s = await box([{ t: ['Visit our ', link] }]); await cursor(s, 'our', 1); await press('End'); await press(key); await wait(80); await press('Backspace'); await wait(80); await said('.'); await press('Escape'); await wait(100); check(key + ': the full stop is not in the link', linked(s) === 'website' && words(live(s).text) === 'Visit our website.', [linked(s), words(live(s).text)]); }
    await clear(1); const q = await box([{ t: [link, ' today'] }]); await cursor(q, 'website', 3); await press('End'); for (let i = 0; i < 6; i++) await press('ArrowLeft'); await press('Delete'); await said('!'); await press('Escape'); await wait(100); check('Delete of the space after it: the same', linked(q) === 'website' && words(live(q).text) === 'website!today', [linked(q), words(live(q).text)]);
  }],
  ['Tab in the last cell beside a merged one', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape; T.selectCells(1, 0, 2, 0); T.mergeCells(); await wait(120); T.select(page(), null); const td = [...el(t).querySelectorAll('td')].pop(); await click(mid(td)); await wait(80); if (!S().editing) await click(mid(td)); await press('Tab'); await wait(200); check('one row', live(t).table.rows.length === 4, live(t).table.rows.length); await press('Escape');
  }],
  ['Esc in a drag changes no other table', async () => {
    await clear(2); T.goTo(1); await wait(150); T.addTable(2, 2); await wait(150); const t = S().sel.shape, on = () => T.doc().pages[1].shapes.find((x) => x.seq === t.seq); setCell(on(), 0, ['one', 'two', 'three', 'four']); on().h = 45.35; T.build(); await wait(200); T.goTo(0); await wait(200); const b = await box(['Words'], { h: 40 }); await cursor(b, 'Words', 2); if (!S().editing) await click(letter(b, 'Words', 2)); await said('x'); await press('Escape'); await wait(100); T.select(0, null); T.goTo(1); await wait(300);
    const h = on().h; T.rerender(1); await wait(100); check('its height is as it was', on().h === h && h < 46, [h, on().h]);
  }],
  ['typing in the preview, then Undo', async () => {
    await clear(1); T.mail.list = OpenPubMerge.parse('Name\tTown\nAnn\tNeath\nBen\tBarry'); T.mail.skip.clear(); T.showPerson(null); T.addTable(2, 2); await wait(150); const t = S().sel.shape; setCell(t, 0, [field('Name')]); T.rerender(page()); T.showPerson(0); await wait(120); await into(t, 1); await typed(HALL + ' and ' + HALL); await press('Escape'); await wait(150); asHigh('typed', t); await press('z', CTRL); await wait(200); asHigh('Undo of a word', t); check('it is still tall', live(t).h > 80, live(t).h); T.showPerson(null); T.mail.list = null;
  }],
  ['a wide font chosen for the words of a cell', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape; setCell(t, 0, 'Every pupil needs a coat and a packed lunch'); T.rerender(page()); await into(t, 0); await press('a', CTRL); await home(); await put('font', 'Gill Sans Ultra Bold'); await wait(900); if (S().editing) await press('Escape'); T.select(page(), null); await wait(150); asHigh('the box follows', t);
  }],
  ['Word document while a person is shown', async () => {
    await clear(1); T.mail.list = OpenPubMerge.parse('Name\tA1\tA2\tTown\nAnn\t1 Hill\t\tNeath'); T.mail.skip.clear(); T.showPerson(null); T.addTable(2, 1); await wait(150); const t = S().sel.shape; setCell(t, 0, ['Name', 'A1', 'A2', 'Town'].map(field)); live(t).table.cells[1].fill = { color: '#003366', color2: '#66aaff', angle: 90 }; T.rerender(page()); await wait(80); const h = T.drawnRows(page(), live(t))[0]; T.showPerson(0); await wait(120); const low = T.drawnRows(page(), live(t))[0], got = [...T.richRows().values()][0]; check('four lines, as with the names', low < h - 8 && near(got[0], h, 1), [h, low, got]); check('the preview is still there', /Ann/.test(el(t).textContent)); T.showPerson(null); T.mail.list = null;
  }],
  ['one key press, one letter', async () => {
    // (long words carry marks where they may be divided, which nobody sees)
    const W = 'Visit our website yesterday', off = () => { const r = getSelection().getRangeAt(0).cloneRange(); r.setStart(S().sel && el(S().sel.shape).querySelector('.op-para') || r.startContainer, 0); return r.toString().replace(/\u00ad/g, '').length; }, shown = () => el(S().sel.shape).querySelector('.op-flow').textContent.replace(/[\u00ad\u200b]/g, '');
    for (const bold of [false, true]) {
      const make = async () => { await clear(1); const s = await box([bold ? { t: ['Visit our web', { text: 'site yester', bold: true }, 'day'] } : W], { h: 60 }); await cursor(s, 'our', 1); if (!S().editing) await click(letter(s, 'our', 1)); return s; };
      let s = await make(); check('there are marks in it', /\u00ad/.test(el(s).textContent)); await press('Home'); const right = []; for (let i = 0; i < W.length; i++) { await press('ArrowRight'); right.push(off()); } check('ArrowRight', right.every((v, i) => v === i + 1), right); const left = []; for (let i = 0; i < W.length; i++) { await press('ArrowLeft'); left.push(off()); } check('ArrowLeft', left.every((v, i) => v === W.length - 1 - i), left);
      await press('End'); let bad = 0; for (let i = 1; i <= 20; i++) { await press('Backspace'); if (shown() !== W.slice(0, W.length - i)) bad = bad || i; } check('Backspace', !bad, [bad, shown()]); await press('Escape');
      s = await make(); await press('Home'); bad = 0; for (let i = 1; i <= 20; i++) { await press('Delete'); if (shown() !== W.slice(i)) bad = bad || i; } check('Delete', !bad, [bad, shown()]); await press('Escape'); await wait(80); check('kept', words(live(s).text) === W.slice(20), words(live(s).text));
      s = await make(); await press('Home'); for (let i = 0; i < 17; i++) await press('ArrowRight', SHIFT); check('Shift and the arrow', getSelection().toString().replace(/\u00ad/g, '') === W.slice(0, 17), getSelection().toString()); await press('Escape');
    }
  }],
  ['blended cells in the Word document', async () => {
    await clear(1); T.addTable(3, 3); await wait(150); const t = S().sel.shape; setCell(t, 0, ['one', 'two', 'three']); live(t).table.cells[3].fill = { color: '#003366', color2: '#66aaff', angle: 90 }; T.rerender(page()); await wait(80); const now = JSON.stringify(live(t).table.rows);
    const rows = T.richRows ? JSON.parse(T.forWord(JSON.stringify(T.doc()), T.richRows())).pages[0].shapes[0].table.rows : live(t).table.rows, d = T.drawnRows(page(), live(t)); check('the rows as they are drawn', rows.every((v, i) => near(v, d[i], 0.1)) && rows[0] > 35, [rows, d]); check('the publication keeps its own', JSON.stringify(live(t).table.rows) === now);
  }],
]);
