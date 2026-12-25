// with: realinput.js
// Glitches found by the scan of 0.4.22: tables, groups, pictures, pasting.
//   tools\\suites.ps1 glitchtest3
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
const photo = async (w, h, o) => { const got = await T.addImages([png(w, h, '#cc3333')]); T.commitEdit(); T.select(page(), null); T.addShape(Object.assign({ kind: 'picture', shape_type: 75, x: 120, y: 200, w, h, image: got[0] }, o || {})); await wait(150); T.commitEdit(); return S().sel.shape; };
const star = async (x, y, o) => { T.commitEdit(); T.select(page(), null); T.addShape(Object.assign({ kind: 'shape', shape_type: 12, x, y, w: 60, h: 60, fill: { color: '#ffcc00' } }, o || {})); await wait(80); T.commitEdit(); return S().sel.shape; };
const said = async (x) => { aid({ cmd: 'cdp', method: 'Input.insertText', params: { text: x } }); await wait(90); };
const G = (s) => { const q = live(s); return [q.x, q.y, q.w, q.h].map((v) => Math.round(v)); };
const LONG = 'The river starts in the hills above the town and runs past the mill, the school and the old bridge before it reaches the sea. '.repeat(8);
/** Where the letters of a box are on the page: rectangles in points. */
const inks = (s) => { const r0 = T.sheets()[page()].el.getBoundingClientRect(), k = r0.width / T.doc().width, r = document.createRange(), out = [], w = document.createTreeWalker(el(s).querySelector('.op-flow'), NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { if (!n.nodeValue.trim()) continue; r.selectNodeContents(n); for (const q of r.getClientRects()) out.push([(q.left - r0.left) / k, (q.top - r0.top) / k, (q.right - r0.left) / k, (q.bottom - r0.top) / k]); } return out; };
const hits = (s, b) => inks(s).filter((q) => q[0] < b[2] - 2 && q[2] > b[0] + 2 && q[1] < b[3] - 2 && q[3] > b[1] + 2).length;
suite([
  ['a table grows with its words (#12)', async () => {
    T.addTable(4, 3); await wait(200); const t = S().sel.shape, first = t.table.cells[0].paras[0].runs[0].size, before = G(t)[3], drawn = () => el(t).querySelector('table').getBoundingClientRect().height * T.doc().width / T.sheets()[page()].el.getBoundingClientRect().width;
    for (let i = 0; i < 6; i++) { await said('Several words that need more than one line in this cell'); await press('Tab'); }
    await press('Escape'); await wait(120); check('its box is as tall as it is drawn', G(t)[3] > before && near(G(t)[3], drawn(), 3), [before, G(t)[3], drawn()]); check('and the rows are as they were made', near(live(t).table.rows.reduce((a, b) => a + b, 0), before, 0.6), [live(t).table.rows, before]);
    const tall = G(t)[3]; T.select(page(), live(t)); await tap('t-home'); T.alignSel('bottom'); await wait(80); const q = live(t); check('Align bottom: all of it is on the page', q.y + drawn() < T.doc().height + 2, [q.y, drawn(), T.doc().height]);
    T.selectCells(0, 0, 0, 0); T.format({ size: 30 }); await wait(150); check('larger words: taller again', G(t)[3] > tall && near(G(t)[3], drawn(), 3), [tall, G(t)[3], drawn()]);
    T.selectCells(0, 0, 1, 2); await press('Delete'); await wait(200); check('the words gone: lower again', G(t)[3] < tall && near(G(t)[3], drawn(), 3), [before, G(t)[3], drawn()]); T.selectCells(0, 0, 0, 0); T.format({ size: first }); await wait(150); check('and ordinary letters: as low as it was', near(G(t)[3], before, 3), [before, G(t)[3], drawn()]);
    await press('z', CTRL); await wait(150); check('Undo: all as before', G(t)[3] > before + 20, G(t)); for (let i = 0; i < 40 && live(t) && G(t)[3] > before; i++) { await press('z', CTRL); } check('Undo to the start: its first height', !shapes().some((x) => x.seq === t.seq) || near(G(t)[3], before, 1), G(t));
  }],
  ['a picture with a caption keeps its shape (#13)', async () => {
    const p = await photo(200, 100); T.setCaption('under'); await wait(200); if (S().sel.shape.kind !== 'group') { await tap('t-picture'); const b = document.querySelector('#cappop [data-cap]'); if (b) b.click(); await wait(200); }
    await press('Escape'); await wait(80); const g = shapes()[shapes().length - 1]; check('it is a group', g.kind === 'group', g.kind); if (g.kind !== 'group') return; T.select(page(), g); await wait(100);
    const h = document.querySelector('.selbox .h[data-h="se"]') || [...document.querySelectorAll('.selbox .h')].pop(), a = mid(h); await drag(a, [a[0] + 90, a[1] + 4]); await wait(120);
    const im = live(g).children.find((c) => c.image != null); check('a corner: the picture is not squashed', near(im.w / im.h, 2, 0.05) && im.w > 205, [im.w, im.h]);
  }],
  ['groups keep how the words go round (#14, #20)', async () => {
    const b = await box([LONG], { w: 420, h: 300 }), a = await star(120, 120, { wrap: 'none' }), c = await star(330, 220, { wrap: 'none' }), was = JSON.stringify(inks(b));
    T.selectMany(page(), [live(a), live(c)]); await press('g', CTRL); await wait(150); const g = S().sel.shape; check('grouped in front of the words: nothing moves', g.kind === 'group' && g.wrap === 'none' && JSON.stringify(inks(b)) === was, [g.kind, g.wrap]);
    g.link = 'https://www.bbc.co.uk'; await press('g', CTRL + SHIFT); await wait(150); check('ungrouped: still in front, and linked', live(a).wrap === 'none' && live(a).link && live(c).link && JSON.stringify(inks(b)) === was, [live(a).wrap, live(a).link]);
    live(a).wrap = 'square'; live(c).wrap = 'square'; T.selectMany(page(), [live(a), live(c)]); T.groupSel(); await wait(100); const h = S().sel.shape; check('objects the words go round: they go round the group', h.wrap === 'square', h.wrap); h.wrap = 'none'; T.ungroupSel(); await wait(100); check('a group in front: its parts too', live(a).wrap === 'none' && live(c).wrap === 'none', [live(a).wrap]);
    T.selectMany(page(), [live(a), live(c)]); T.groupSel(); await wait(80); T.lockObject ? null : null; S().sel.shape.locked = true; hush(); await press('g', CTRL + SHIFT); await wait(100); check('a locked group stays one, and it says so', S().sel.shape.kind === 'group' && /locked/.test(note()), note()); hush();
  }],
  ['words go round a turned group (#15)', async () => {
    const b = await box([LONG + LONG], { x: 60, y: 60, w: 460, h: 600 }), a = await star(200, 300, { w: 80, h: 60 }), c = await star(320, 300, { w: 80, h: 60 }); T.selectMany(page(), [live(a), live(c)]); T.groupSel(); await wait(80); T.rotateBy(90); await wait(200);
    const g = live(S().sel.shape), cx = g.x + g.w / 2, cy = g.y + g.h / 2, seen = [cx - g.h / 2, cy - g.w / 2, cx + g.h / 2, cy + g.w / 2]; check('no words under it', hits(b, seen) === 0, [hits(b, seen), seen]); check('and none kept out beside it', hits(b, [g.x, cy - 20, cx - g.h / 2 - 12, cy + 20]) > 0, G(g));
  }],
  ['a calendar with banded rows (#16)', async () => {
    const parts = T.PARTS || null; T.commitEdit(); T.select(page(), null); await tap('t-insert'); await tap('calbtn'); await wait(250); const card = $('partpop').querySelector('[data-part="k-grid"]'); card.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(card)); await wait(300);
    const g = S().sel.shape, find = (s) => (s.kind === 'table' ? s : (s.children || []).map(find).find(Boolean)), t = () => find(live(g)); if (!t()) { check('a calendar table', false, g.kind); return; }
    T.changeCalendar && T.changeCalendar({ year: 2026, month: 11, sunday: false }); await wait(200); const n0 = t().table.rows.length, rowFill = () => { const tt = t().table; return tt.rows.map((_, r) => [...new Set(tt.cells.filter((x) => x.r0 === r && x.r1 === r && x.c0 > 0).map((x) => (x.fill && x.fill.color) || '-'))].join('/')); };
    const tt = t().table, first = tt.rows.length - 5; tt.cells.forEach((x) => { if (x.r0 >= first) { if ((x.r0 - first) % 2) x.fill = { color: '#ddeeff' }; else delete x.fill; } }); T.rerender(page()); T.select(page(), live(g)); await wait(100);
    const want = rowFill().slice(first).slice(0, 4).join(); T.changeCalendar({ year: 2027, month: 0 }); await wait(250); check('Next month: the bands stay with the weeks', rowFill().slice(first).slice(0, 4).join() === want && want === '-,#ddeeff,-,#ddeeff', [want, rowFill()]);
    T.changeCalendar({ year: 2027, month: 4 }); await wait(250); check('a month with six weeks too', rowFill().slice(-6).join() === '-,#ddeeff,-,#ddeeff,-,#ddeeff' || rowFill().slice(first).slice(0, 4).join() === want, rowFill());
  }],
  ['pasting twice on another page (#17)', async () => {
    const a = await star(100, 100); T.copySel(false); T.addPage(); await wait(200); T.pasteClip(); T.pasteClip(); await wait(100); const s = shapes().filter((x) => x.shape_type === 12); check('the second is beside the first', s.length === 2 && s[0].x === 100 && s[1].x === 112 && s[1].y === 112, s.map((x) => [x.x, x.y]));
  }],
  ['Format painter from a picture (#18)', async () => {
    const p = await photo(120, 80, { line: { color: '#ff0000', width: 4 } }), b = await box([{ t: { text: 'Title', color: '#ffffff' } }], { y: 420, h: 60 }); live(b).fill = { color: '#223355' }; T.rerender(page()); T.select(page(), live(p)); await home(); await tap('painter'); await click(mid(el(b), 0.8, 0.5)); await wait(150);
    check('the border comes over and the colour stays', live(b).line && live(b).line.width === 4 && live(b).fill && live(b).fill.color === '#223355', [live(b).line, live(b).fill]);
  }],
  ['Change picture keeps the size (#19)', async () => {
    const p = await photo(400, 300, { x: 60, y: 60 }), swap = async (w, h) => { const got = await T.addImages([png(w, h, '#3366cc')]); T.replacePicture ? null : null; T.finishReplace({ page: page(), shape: live(p) }, got[0], w, h); await wait(100); };
    await swap(300, 400); check('a tall one fits in the space', near(live(p).h, 300, 1) && near(live(p).w, 225, 1), G(p)); await swap(400, 300); check('a wide one has the first size again', near(live(p).w, 400, 1) && near(live(p).h, 300, 1), G(p));
    T.select(page(), live(p)); T.setGeom('w', 200); await wait(80); await swap(300, 400); check('sized by hand: in that space', near(live(p).h, 150, 1.5), G(p));
  }],
]);
