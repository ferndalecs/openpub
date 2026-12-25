// with: realinput.js
// Glitches found by the second review of 0.4.22: the same in cells, linked boxes and master pages.
//   tools\suites.ps1 glitchtest8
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
suite([
  ['Undo in a table cell', async () => {
    await clear(1); T.addTable(2, 2); await wait(200); const t = S().sel.shape, c = () => live(t).table.cells[0], r0 = c().paras[0].runs[0]; c().paras = THREE.map((x) => Object.assign({}, c().paras[0], x.p, { runs: [Object.assign({}, r0, { text: x.t, size: 12, font: 'Arial' })] })); T.rerender(page()); await wait(100);
    await click(letter(t, 'Two', 1)); if (!S().editing) await click(letter(t, 'Two', 1)); await press('Home'); await press('Backspace'); await wait(150); check('the bullet goes', !c().paras[1].bullet && S().editing); await press('z', CTRL); await wait(150); check('Undo: it is back and the typing goes on', !!c().paras[1].bullet && S().editing, [!!c().paras[1].bullet, S().editing]);
    await press('ArrowRight'); await press('Backspace'); await press('Escape'); await wait(100); check('Backspace takes one letter', words(c()) === 'One/wo/Three', words(c()));
  }],
  ['Undo in a linked box', async () => {
    await clear(1); const a = await box([...THREE, { t: LONG.repeat(3) }], { w: 200, h: 110 }), b = await box([''], { x: 320, w: 200, h: 300 }); T.select(page(), live(a)); T.armLink(); await wait(60); await click(mid(el(b))); await wait(250); T.commitEdit(); T.select(page(), live(a)); await wait(80); const first = () => T.chainOf(live(a))[0].shape.text.paras;
    await click(letter(a, 'Two', 1)); await press('Home'); await press('Backspace'); await wait(150); check('the bullet goes', !first()[1].bullet && S().editing); await press('z', CTRL); await wait(200); check('Undo: it is back and the typing goes on', !!first()[1].bullet && S().editing, [!!first()[1].bullet, S().editing]);
    await press('y', CTRL); await wait(200); check('Redo works at once', !first()[1].bullet, !!first()[1].bullet); await press('z', CTRL); await wait(200); await press('Backspace'); await wait(150); check('no box is lost', shapes().filter((x) => x.text).length === 2, shapes().length);
  }],
  ['Undo on the master page', async () => {
    await clear(1); T.newMaster(); T.setMasterMode(true); await wait(150); const s = await box(THREE); await cursor(s, 'Two', 1); await press('Home'); await press('Backspace'); await wait(150); check('the bullet goes', !ps(s)[1].bullet && S().editing); await press('z', CTRL); await wait(250); check('Undo: it is back and the typing goes on', !!ps(s)[1].bullet && S().editing, [!!ps(s)[1].bullet, S().editing]);
    await press('ArrowRight'); await press('Backspace'); await press('Escape'); await wait(150); check('Backspace takes one letter', shapes().some((x) => x.seq === s.seq) && words(live(s).text) === 'One/wo/Three', words(live(s).text)); T.setMasterMode(false); await wait(100);
  }],
  ['the end of a link put right', async () => {
    await clear(1); const s = await box([{ t: ['See ', { text: 'our websiet', link: 'https://www.bbc.co.uk', color: '#0563c1', underline: true }] }]); await cursor(s, 'websiet', 3); await press('End'); await press('Backspace'); await press('Backspace'); await said('t'); await said('e'); await typed('today'); await press('Escape'); await wait(80);
    const runs = ps(s)[0].runs.filter((r) => r.text); check('all of the word is in the link', runs.some((r) => r.link && r.text.replace(/\u00ad/g, '') === 'our website'), runs.map((r) => [r.text, !!r.link])); check('and the next is not', runs[runs.length - 1].text.includes('today') && !runs[runs.length - 1].link);
  }],
  ['a row that grows as words are typed', async () => {
    await clear(1); T.addTable(3, 3); await wait(200); const t = S().sel.shape, low = rowsOf(t)[0]; await click(mid(cell(t, 8))); await typed(HALL); await press('Tab'); await wait(200); const r = rowsOf(t); check('Tab makes a row of the ordinary height', r.length === 4 && r[2] > low * 1.8 && near(r[3], low, 1), [low, r]); T.commitEdit();
    T.select(page(), null); T.select(page(), live(t)); T.selectCells(2, 2); T.clearCells(); await wait(150); check('the words gone: low again', near(rowsOf(t)[2], low, 1), rowsOf(t)); await press('z', CTRL); await wait(150); check('Undo: tall again', rowsOf(t)[2] > low * 1.8, rowsOf(t)); T.select(page(), null); T.select(page(), live(t)); T.selectCells(2, 2); T.clearCells(); await wait(150); check('and once more low', near(rowsOf(t)[2], low, 1), rowsOf(t));
    await press('z', CTRL); await wait(150); T.select(page(), null); T.select(page(), live(t)); T.selectCells(2, 2); T.insertRows(true); await wait(120); await press('z', CTRL); await wait(120); T.select(page(), null); T.select(page(), live(t)); T.selectCells(2, 2); T.insertRows(true); await wait(120); const q = rowsOf(t); check('a row put in, undone and put in again', q.length === 5 && near(q[3], low, 1), [low, q]);
    check('the box is as high as what is drawn, the rows as they were made', near(live(t).h, T.drawnRows(page(), live(t)).reduce((x, y) => x + y, 0), 1) && made(t).every((v) => near(v, low, 1)), [live(t).h, rowsOf(t), made(t)]);
  }],
  ['a note in a calendar, then another month', async () => {
    await clear(1); await tap('t-insert'); await tap('calbtn'); await wait(250); const card = $('partpop').querySelector('[data-part="k-grid"]'); card.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(card)); await wait(300); const g = S().sel.shape, find = (s) => (s.kind === 'table' ? s : (s.children || []).map(find).find(Boolean)), t = () => find(live(g)), high = () => T.drawnRows(page(), t()).reduce((x, y) => x + y, 0);
    T.changeCalendar({ year: 2026, month: 11, sunday: false }); await wait(200); const h0 = high(), day = t().table.cells.find((x) => words(x) === '16'); day.paras[0].runs[0].text = '16'; T.commitEdit(); T.select(page(), null); await click(letter(t(), '16', 1)); await wait(80); if (!S().editing) await dbl(letter(t(), '16', 1)); await press('End'); await typed(HALL + ' ' + HALL + ' ' + HALL); await press('Escape'); await wait(150); const h1 = high(); check('its week grows', h1 > h0 + 5, [h0, h1, S().editing]);
    T.commitEdit(); T.select(page(), live(g)); T.changeCalendar({ year: 2026, month: 10 }); await wait(250); check('the calendar has its height again', near(high(), h0, 3), [h0, h1, high()]);
  }],
  ['the block of a catalogue: a table', async () => {
    await clear(1); await load5(); const a = await box([{ t: ['Class list ', field('Form')] }], { x: 60, y: 60, w: 300, h: 40 }); T.addTable(1, 2); await wait(150); const t = S().sel.shape; Object.assign(live(t), { x: 60, y: 200, w: 200 }); live(t).table.cells[0].paras[0].runs = [Object.assign({}, live(t).table.cells[0].paras[0].runs[0], { text: '#', field: 'merge:Name' })]; T.rerender(page()); T.select(page(), null); await wait(100); await click(mid(cell(t, 1))); await wait(80); T.commitEdit();
    const heads = () => T.mergedPages('catalogue').flatMap((q) => q.shapes.filter((x) => x.text).map(text)).filter((x) => /Class list/.test(x)).length; check('a table clicked: only that', heads() === 1, heads()); void a;
  }],
  ['typing with the box out of sight', async () => {
    await clear(3); const s = await box(['Hi ']); await wheel(9000); await wheel(9000); check('it is out of sight', page() > 0, page()); await said0('H'); await type('ello'); await press('Escape'); await wait(100); check('all the letters go in', words(on1(0, s).text) === 'Hi Hello' && page() === 0, [words(on1(0, s).text), page()]);
  }],
  ['Enter on a colour box', async () => {
    await clear(1); const s = await star(100, 100); await tap('t-shape'); T.select(page(), live(s)); await wait(80); $('fill').focus(); await press('Enter'); await wait(150); check('the colours open', !$('swatchpop').hidden && !!$('swatchpop').querySelector('.on')); await press('ArrowUp'); await press('ArrowUp'); const want = $('swatchpop').querySelector('.on').dataset.c; await press('Enter'); await wait(150); check('Enter again chooses', $('swatchpop').hidden && want !== '#ffcc00' && live(s).fill.color === want, [want, live(s).fill]);
  }],
  ['each copy as tall as its own words', async () => {
    await clear(1); T.mail.list = OpenPubMerge.parse('A line of the address\tAnother line of it\tAnd one more\nAnn\t\t\nBen\tTwo Hill Road\tNewtown'); T.mail.skip.clear(); T.showPerson(null); T.addTable(2, 2); await wait(150); const t = S().sel.shape, low = rowsOf(t)[1], c = live(t).table.cells[0], p0 = c.paras[0], f = (n) => Object.assign({}, p0, { runs: [Object.assign({}, p0.runs[0], { text: '#', field: 'merge:' + n })] });
    c.paras = ['A line of the address', 'Another line of it', 'And one more'].map(f); T.rerender(page()); await wait(80); T.select(page(), live(t)); T.selectCells(1, 1); T.setCellFill('#ffeeaa'); await wait(120); check('tall for the names of the fields', rowsOf(t)[0] > low * 1.5 && made(t)[0] === low, [rowsOf(t), made(t)]);
    const q = T.mergedPages(false).map((x) => x.shapes.find((y) => y.kind === 'table')); check('a short address: a low row', near(q[0].table.rows[0], low, 1) && q[0].h < q[1].h - 5, q.map((x) => [x.h, x.table.rows])); T.mail.list = null;
  }],
  ['cells copied beside a tall one', async () => {
    await clear(1); T.addTable(3, 3); await wait(200); const t = S().sel.shape, low = rowsOf(t)[0]; await click(mid(cell(t, 6))); await said(LONG.repeat(2)); await press('Escape'); await wait(100); T.select(page(), null); T.select(page(), live(t)); T.selectCells(1, 1, 2, 2); await wait(60); T.copySel(false); T.select(page(), null); T.pasteClip(); await wait(150); const n = S().sel.shape;
    check('the copy has ordinary rows', n.seq !== t.seq && n.table.rows.length === 2 && rowsOf(n).every((v) => near(v, low, 1)) && near(live(n).h, 2 * low, 2), [n.table.rows, live(n).h]);
  }],
  ['a table with a tall row dragged bigger', async () => {
    await clear(1); T.addTable(3, 3); await wait(200); const t = S().sel.shape; live(t).y = 60; T.rerender(page()); await click(mid(cell(t, 8))); await typed(HALL); await press('Escape'); await wait(100); T.select(page(), null); T.select(page(), live(t)); await wait(80); const h = live(t).h, tall = rowsOf(t)[2]; await fill('gh', ((h + 40) / CM).toFixed(2)); await wait(200);
    check('it is as high as was asked', near(live(t).h, h + 40, 2), [h, live(t).h, rowsOf(t)]); check('its other rows took it up', near(rowsOf(t)[2], tall, 2) && rowsOf(t)[0] > 30, [tall, rowsOf(t)]); await click(mid(cell(t, 8))); await press('Tab'); await wait(200); check('a new row is no taller than those', near(rowsOf(t)[3], rowsOf(t)[0], 2), rowsOf(t)); T.commitEdit();
  }],
  ['a word on its side beside a long text', async () => {
    await clear(1); T.addTable(3, 3); await wait(200); const t = S().sel.shape; await click(mid(cell(t, 0))); await said(LONG); await press('Escape'); await click(mid(cell(t, 1))); await said('Monday'); await press('Escape'); await wait(80); T.select(page(), null); T.select(page(), live(t)); T.selectCells(0, 1); T.turnText(90); await wait(200); T.selectCells(0, 0); T.clearCells(); await wait(200);
    const r = document.createRange(), td = cell(t, 1), w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT); let n = 0; for (let x = w.nextNode(); x; x = w.nextNode()) if (x.data.replace(/[\u00ad\u200b]/g, '')) { r.selectNodeContents(x); n += r.getClientRects().length; } check('the word stays whole', n === 1, n);
  }],
  ['Undo and Redo with nothing to take back, and of other things', async () => {
    await clear(1); const a = await box([{ t: LONG.repeat(3) }], { w: 200, h: 110 }), b = await box([''], { x: 320, w: 200, h: 300 }); T.select(page(), live(a)); T.armLink(); await wait(60); await click(mid(el(b))); await wait(250); T.commitEdit(); await cursor(a, 'river', 2); if (!S().editing) await click(letter(a, 'river', 2)); await press('y', CTRL); await wait(120); check('Redo with nothing to redo: the typing goes on', S().editing);
    await press('z', CTRL); await wait(250); check('the link undone: the typing goes on', !T.chainOf(live(a)) && S().editing, [!!T.chainOf(live(a)), S().editing]); await press('Escape'); await press('y', CTRL); await wait(200); await cursor(a, 'river', 2); if (!S().editing) await click(letter(a, 'river', 2)); await said('abc'); await press('z', CTRL); await wait(120); check('the words go', !/abc/.test(words(live(a).text)) && !/abc/.test(el(a).textContent)); await press('z', CTRL); await wait(250); check('once more: the step before', !T.chainOf(live(a)), !!T.chainOf(live(a)));
  }],
  ['Undo of something on another page', async () => {
    await clear(2); const c = await star(300, 300); T.select(0, live(c)); await press('ArrowRight'); await wait(60); T.goTo(1); await wait(200); const s = await box(['Words on the second page']); await cursor(s, 'second', 2); if (!S().editing) await click(letter(s, 'second', 2)); const n = T.doc().pages[1].shapes.length; for (let i = 0; i < 9 && on1(0, c) && on1(0, c).x !== 300; i++) { await press('z', CTRL); await wait(150); }
    await press('Backspace'); await wait(100); check('the box on the other page is still there', T.doc().pages[1].shapes.length <= n && !(T.doc().pages[1].shapes.length === 0 && on1(0, c).x !== 300), T.doc().pages.map((p) => p.shapes.length));
  }],
  ['the table clicked after typing in it', async () => {
    await clear(1); await load5(); await box([{ t: ['Class list ', field('Form')] }], { x: 60, y: 60, w: 300, h: 40 }); T.addTable(1, 2); await wait(150); const t = S().sel.shape; Object.assign(live(t), { x: 60, y: 200, w: 200 }); live(t).table.cells[0].paras[0].runs = [Object.assign({}, live(t).table.cells[0].paras[0].runs[0], { text: '#', field: 'merge:Name' })]; T.rerender(page()); T.select(page(), null); await wait(100); await click(mid(cell(t, 1))); await said('Signed'); await click(mid(cell(t, 0), 0.9)); await wait(80); T.commitEdit();
    const n = T.mergedPages('catalogue').flatMap((q) => q.shapes.filter((x) => x.text).map(text)).filter((x) => /Class list/.test(x)).length; check('only the table is repeated', n === 1, n);
  }],
]);
