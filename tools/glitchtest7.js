// with: realinput.js
// Glitches found by the review of 0.4.22: lists, Undo while typing, the palette, rows, groups, copies.
//   tools\suites.ps1 glitchtest7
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
suite([
  ['Enter in an empty list line', async () => {
    await clear(1); const s = await box([{ t: 'Apples', p: DOTS }]); await cursor(s, 'Apples', 2); await press('End'); await press('Enter'); await wait(80); check('a new line has its bullet', labels(s) === '\u2022 \u2022', labels(s)); await press('Enter'); await wait(120);
    check('Enter again: it leaves the list', labels(s) === '\u2022' && S().editing, labels(s)); await said('Then'); await press('Escape'); await wait(80); check('and what is typed is an ordinary line', words(live(s).text) === 'Apples/Then' && !ps(s)[1].bullet && ps(s)[0].bullet, [words(live(s).text), ps(s).map((p) => !!p.bullet)]);
  }],
  ['Undo while typing, then Backspace', async () => {
    await clear(1); const s = await box(['One', 'Two', 'Three'].map((t) => ({ t, p: DOTS }))); await cursor(s, 'Two', 1); await press('Home'); await press('Backspace'); await wait(120); check('the bullet goes', !ps(s)[1].bullet); await press('z', CTRL); await wait(150);
    check('Undo brings it back, and the typing goes on', !!ps(s)[1].bullet && S().editing, [!!ps(s)[1].bullet, S().editing]); await press('ArrowRight'); await press('Backspace'); await wait(120); check('the box is still there', shapes().some((x) => x.seq === s.seq)); await press('Escape'); await wait(60); check('and a letter went', words(live(s).text) === 'One/wo/Three', words(live(s).text));
    await cursor(s, 'Three', 2); await press('b', CTRL); await said('X'); await press('Escape'); await cursor(s, 'One', 2); T.setBodyAnchor ? T.setBodyAnchor('middle') : 0; const c = await star(400, 500); await cursor(s, 'One', 2); await press('z', CTRL); await wait(150); check('Undo of something else: the typing goes on', S().editing && !shapes().some((x) => x.seq === c.seq), [S().editing]);
  }],
  ['the look and the step of what is typed after a link', async () => {
    const link = { text: 'our website', link: 'https://www.bbc.co.uk', color: '#0563c1', underline: true };
    await clear(1); const s = await box([{ t: [{ text: 'Homework:', color: '#ff0000' }, { text: ' see ', color: '#008000' }, link] }]); await cursor(s, 'website', 3); await press('End'); await said(' for more'); await press('Escape'); await wait(60);
    const r = ps(s)[0].runs.find((x) => /more/.test(x.text)); check('the colour of the words next to it', r && r.color === '#008000' && !r.link, r);
    const b = await box([{ t: 'First line' }, { t: ['See ', link] }], { y: 360 }); await cursor(b, 'line', 0); await press('End'); await said('Hello'); await cursor2(b, 'website', 3); await press('End'); await said('!'); await said('?'); await press('z', CTRL); await wait(150);
    check('one Undo takes back what was typed there, and no more', words(live(b).text) === 'First lineHello/See our website', words(live(b).text)); await press('z', CTRL); await wait(120); check('the next the rest', words(live(b).text) === 'First line/See our website', words(live(b).text));
  }],
  ['Enter in the rest of a numbered line that began in another box', async () => {
    await clear(1); const a = await box([{ t: 'One', p: LIST }, { t: 'Two', p: LIST }, { t: LONG.repeat(3), p: LIST }, { t: 'Four', p: LIST }], { w: 200, h: 100 }), b = await box([''], { x: 320, w: 200, h: 300 }); T.select(page(), live(a)); T.armLink(); await wait(60); await click(mid(el(b))); await wait(250); T.commitEdit(); await wait(80);
    check('the last is in the second box', labels(b) === '4.', labels(b)); T.select(page(), live(b)); await click(letter(b, 'Four', 1)); await press('Home'); await press('ArrowLeft'); await press('ArrowLeft'); await press('ArrowLeft'); await press('Enter'); await wait(150); check('the new line has its number, and the next moves on', labels(b) === '4. 5.', labels(b)); await press('Escape'); await wait(120); check('and afterwards', labels(b) === '4. 5.', labels(b));
  }],
  ['a line copied with three clicks', async () => {
    await clear(1); const s = await box([{ t: 'A plain line' }, { t: 'Large letter here', p: { drop: { lines: 3 } } }]); await cursor(s, 'plain', 2); await press('Home'); await press('ArrowDown', SHIFT); await press('Home', SHIFT); await wait(60);
    const dt = fake(), ev = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(ev); const own = dt.getData('application/x-openpub-text'), got = own ? JSON.parse(own).paras : []; check('the next line has no words in it', got.length === 2 && got[1].runs.every((r) => !r.text), [selText(), got.length]); check('nor its large letter', got.length === 2 && !got[1].drop, got[1] && got[1].drop);
  }],
  ['rows put in under a tall one', async () => {
    await clear(1); T.addTable(3, 3); await wait(200); const t = S().sel.shape, low = rowsOf(t)[0]; await click(mid(cell(t, 8))); await said(LONG.repeat(2)); await press('Tab'); await wait(200); const r = rowsOf(t); check('Tab makes a row of the ordinary height', r.length === 4 && r[2] > low * 1.8 && near(r[3], low, 1), [low, r]);
    T.commitEdit(); T.select(page(), live(t)); T.selectCells(2, 2); T.clearCells(); await wait(150); check('and the tall one gets low again', near(rowsOf(t)[2], low, 6), rowsOf(t));
  }],
  ['even rows stay even', async () => {
    await clear(1); T.addTable(3, 3); await wait(200); const t = S().sel.shape; await click(mid(cell(t, 0))); await said(LONG.repeat(2)); await press('Escape'); await wait(120); T.select(page(), null); T.select(page(), live(t)); await tap('t-table'); await tap('evenrows'); await wait(200); const r = rowsOf(t); check('all as tall as the tallest', near(r[0], r[1], 1.5) && near(r[1], r[2], 1.5), r);
    T.selectCells(0, 0); T.clearCells(); await wait(150); const q = rowsOf(t); check('with the words gone too', near(q[0], q[1], 1.5) && near(q[1], q[2], 1.5), q);
  }],
  ['a group in front of the text, ungrouped', async () => {
    await clear(1); const b = await box([LONG.repeat(6)], { w: 300, h: 260 }), p = await pic({ wrap: 'square' }); T.selectMany(page(), [live(b), live(p)]); T.groupSel(); await wait(120); T.setWrap('front'); await wait(100); check('in front of the text', S().sel.shape.wrap === 'none'); T.ungroupSel(); await wait(150); check('the words in it go round the picture', live(p).wrap !== 'none', live(p).wrap);
  }],
  ['one week of a calendar coloured by hand', async () => {
    await clear(1); await tap('t-insert'); await tap('calbtn'); await wait(250); const card = $('partpop').querySelector('[data-part="k-grid"]'); card.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(card)); await wait(300); const g = S().sel.shape, find = (s) => (s.kind === 'table' ? s : (s.children || []).map(find).find(Boolean)), t = () => find(live(g)).table;
    T.changeCalendar({ year: 2026, month: 11, sunday: false }); await wait(200); const first = t().rows.length - 5; t().cells.forEach((x) => { if (x.r0 >= first) delete x.fill; if (x.r0 === first + 1) x.fill = { color: '#ffff00' }; }); T.rerender(page()); T.select(page(), live(g)); await wait(80);
    T.changeCalendar({ year: 2026, month: 10 }); await wait(250); const y = t().cells.filter((x) => x.fill && x.fill.color === '#ffff00').length; check('another month has no stripes', y === 0, y);
  }],
  ['a table changed while a person is shown', async () => {
    await clear(1); T.mail.list = OpenPubMerge.parse('Name\tNote\nAnn\t' + LONG.repeat(3) + '\nBen\tOK'); T.mail.skip.clear(); T.showPerson(null); T.addTable(2, 2); await wait(150); const t = S().sel.shape; live(t).table.cells[0].paras[0].runs = [Object.assign({}, live(t).table.cells[0].paras[0].runs[0], { text: '#', field: 'merge:Note' })]; T.rerender(page()); await wait(80); const was = rowsOf(t);
    T.showPerson(0); await wait(150); T.select(page(), live(t)); T.selectCells(1, 1); T.setCellFill('#ffcc00'); await wait(150); T.showPerson(null); await wait(100); check('its rows are as they were made', String(rowsOf(t)) === String(was), [was, rowsOf(t)]); T.mail.list = null;
  }],
  ['the palette open, and the keyboard elsewhere', async () => {
    await clear(1); const s = await box(['Some words here']), open = () => !$('swatchpop').hidden; await cursor(s, 'words', 2); await home(); await tap('color'); await wait(120); check('the palette opens', open() && S().editing); const c0 = JSON.stringify(ps(s)[0].runs.map((r) => r.color)); await press('ArrowLeft'); await said('Q'); await press(' '); await press('Escape'); await wait(80);
    check('the arrow moves the cursor and Space is a space', words(live(s).text) === 'Some wQ ords here' && !open(), words(live(s).text)); check('no colour is changed', ps(s)[0].runs.every((r) => JSON.parse(c0).includes(r.color)), ps(s)[0].runs.map((r) => r.color));
    const st = await star(100, 420); T.select(page(), live(st)); await wait(80); const f0 = JSON.stringify(live(st).fill); $('fill').click(); await wait(120); check('open for a shape', open()); await press('h', CTRL); await wait(150); check('Find closes it', !open()); await said('cat'); await press('Tab'); await wait(60); check('Tab goes to the next button', document.activeElement.id === 'findnext' && $('findq').value === 'cat', [document.activeElement.id, $('findq').value]); check('and the shape keeps its colour', JSON.stringify(live(st).fill) === f0); await press('Escape');
  }],
  ['Esc with the palette over a menu', async () => {
    await clear(1); await tap('t-page'); await tap('pgborder'); await wait(200); { const d = $('pgblist').querySelector('[data-border="double"]'); d.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(d)); } await wait(200); if ($('pgborderpop').hidden) { await tap('pgborder'); await wait(150); } const w = $('pbwidth'); w.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(w)); await press('a', CTRL); await type('6'); $('pbcolor').scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid($('pbcolor'))); await wait(150); check('the colours are open over it', !$('swatchpop').hidden && !$('pgborderpop').hidden, [$('swatchpop').hidden, $('pgborderpop').hidden]);
    await press('Escape'); await wait(80); check('Esc closes only the colours, and what was typed stays', $('swatchpop').hidden && !$('pgborderpop').hidden && w.value === '6', [w.value, $('pgborderpop').hidden]);
  }],
  ['past the edge of the master page', async () => {
    await clear(1); T.newMaster(); T.setMasterMode(true); await wait(150); const s = await star(60, 100, 80, 80); await choose('zoom', 'fit-width'); await wait(200); live(s).x = -200; T.rerender(page()); T.select(page(), live(s)); await wait(80); await press('ArrowRight'); await wait(60); const x = live(s).x; check('an arrow key moves it', x > -200, x); await press('Delete'); await wait(80); check('Delete takes it away', !shapes().some((q) => q.seq === s.seq)); T.setMasterMode(false); await choose('zoom', 'fit-page'); await wait(150);
  }],
  ['the order of a master page in the copies', async () => {
    await clear(1); T.newMaster(); T.setMasterMode(true); await wait(150); await load5(); const f = await box([{ t: [field('Name')] }], { x: 60, y: 60, w: 300, h: 60 }), l = await star(100, 70, 60, 40), over = await box(['Year 7'], { x: 80, y: 70, w: 120, h: 30 }); T.commitEdit(); T.setMasterMode(false); await wait(150);
    const p = T.mergedPages(false), q = p[1].shapes, i = (s) => q.findIndex((x) => (s === f ? x.text && /Ben/.test(text(x)) : s === over ? x.text && /Year 7/.test(text(x)) : x.shape_type === 12)); check('all three are there, in their order', i(f) >= 0 && i(f) < i(l) && i(l) < i(over), [i(f), i(l), i(over), q.map((x) => x.from_master)]); check('the words still go round the shape', q[i(l)].wrap !== 'none', q[i(l)].wrap);
  }],
  ['the block a catalogue repeats', async () => {
    await clear(1); await load5(); const a = await box([{ t: ['Class list ', field('Form')] }], { x: 60, y: 60, w: 300, h: 40 }), b = await box([{ t: [field('Name')] }], { x: 60, y: 200, w: 200, h: 30 }), all = (p) => p.flatMap((q) => q.shapes.filter((x) => x.text).map(text)); T.select(page(), null); await click([mid(el(b))[0], el(b).getBoundingClientRect().top + 1]); await press('Escape'); if (S().editing) T.commitEdit(); T.select(page(), null); await click(mid(el(a), 0.95, 0.95)); T.commitEdit(); T.select(page(), live(b));
    const one = all(T.mergedPages('catalogue')); check('one box chosen: only that', one.filter((x) => /Class list/.test(x)).length === 1 && one.includes('Elin'), one); await cursor(b, 'Name', 1); await wait(60); await press('End'); await said('.'); await press('Escape'); await wait(60); const got = all(T.mergedPages('catalogue')); check('the one just typed in: all of the block', got.filter((x) => /Class list/.test(x)).length > 1, got);
  }],
]);
