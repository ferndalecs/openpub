// with: realinput.js
// Every control does its job (0.4.14), stage 3: tables.
//   tools\suites.ps1 controltest7
const fresh = async (r, c) => { T.commitEdit(); T.addPage(); await wait(200); T.addTable(r || 4, c || 4); await wait(200); T.commitEdit(); T.select(page(), null); const t = shapes().find((s) => s.kind === 'table'); T.select(page(), t); await wait(100); return t; };
const tb = (t) => live(t).table, cellAt = (t, r, c) => tb(t).cells.find((x) => x.r0 <= r && x.r1 >= r && x.c0 <= c && x.c1 >= c);
const td = (t, r, c) => [...el(t).querySelectorAll('td')].find((d) => d.opCell === cellAt(t, r, c));
const widths = (t, r, c) => cellAt(t, r, c).borders.map((b) => (b ? b.width : 0));
const mark = async (t, r0, c0, r1, c1) => { T.select(page(), live(t)); T.selectCells(r0, c0, r1, c1); await wait(60); };
const range = () => { const c = S().cellSel; return c ? [c.r0, c.c0, c.r1, c.c1].join() : null; };
const menu = async (btn, pop) => { if ($(pop).hidden) await tap(btn); await wait(150); };
const inPop = async (pop, q) => { const b = $(pop).querySelector(q); b.scrollIntoView({ block: 'nearest' }); await wait(40); await click(mid(b)); await wait(120); };
const side = async (s) => { await menu('bsides', 'bsidepop'); await inPop('bsidepop', `[data-bside="${s}"]`); };
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const undo = async () => { await click(mid($('undo'))); await wait(150); };
const box = (t) => el(t).querySelector('table').getBoundingClientRect();
const ctx = async (p, name) => { await click(p, { right: true }); await wait(120); const b = [...document.querySelectorAll('#ctxmenu button')].find((x) => x.firstChild.textContent === name); if (!b || $('ctxmenu').hidden) return null; if (name) { b.scrollIntoView({ block: 'nearest' }); await wait(40); if (!b.disabled) await click(mid(b)); await wait(150); } return b; };
suite([
  ['the pen (T2)', async () => {
    let t = await fresh(); await mark(t, 0, 0, 3, 3); hush();
    await choose('bwidth', '3'); await wait(100);
    check('choosing a width leaves the lines alone', widths(t, 0, 0).join() === '1,1,1,1', widths(t, 0, 0)); check('and says what to do next', /pen for the next lines/.test(note()), note());
    await tap('bout'); await choose('bwidth', '1'); check('the outside stays thick', widths(t, 0, 0)[0] === 3 && $('bwidth').value === '1', widths(t, 0, 0)); await tap('bin');
    check('thick outside, thin inside', widths(t, 0, 0).join() === '3,3,1,1' && widths(t, 3, 3).join() === '1,1,3,3' && widths(t, 1, 1).join() === '1,1,1,1', [widths(t, 0, 0), widths(t, 3, 3)]);
    // colour, and the pen kept for other cells of the table
    T.setPen({ color: '#ff0000' }); check('a colour changes nothing yet', cellAt(t, 0, 0).borders[0].color === '#000000'); await mark(t, 2, 2, 2, 2); check('the pen stays as chosen', T.pen().color === '#ff0000' && $('bcolor').value === '#ff0000', T.pen());
    await tap('bout'); check('red round one cell only', cellAt(t, 2, 2).borders.every((b) => b.color === '#ff0000') && cellAt(t, 1, 2).borders[3].color === '#ff0000' && cellAt(t, 1, 2).borders[1].color === '#000000');
    const u = await fresh(2, 2); await mark(u, 0, 0, 0, 0); check('another table has its own pen', T.pen().color === '#000000', T.pen());
  }],
  ['one side (T3)', async () => {
    const t = await fresh(); await mark(t, 0, 0, 0, 3); await tap('bnone'); await mark(t, 0, 0, 3, 3); await tap('bnone'); await mark(t, 0, 0, 0, 3); T.setPen({ color: '#0000ff', width: 2.25 });
    await side('bottom'); check('a line under the heading', [0, 1, 2, 3].every((c) => widths(t, 0, c).join() === '0,0,0,2.25') && widths(t, 1, 2).join() === '0,2.25,0,0', [widths(t, 0, 1), widths(t, 1, 2)]);
    await menu('bsides', 'bsidepop'); check('it is ticked', $('bsidepop').querySelector('[data-bside=bottom]').getAttribute('aria-checked') === 'true' && $('bsidepop').querySelector('[data-bside=top]').getAttribute('aria-checked') === 'false'); check('one row has none between', $('bsidepop').querySelector('[data-bside=rows]').disabled); await inPop('bsidepop', '[data-bside=bottom]');
    check('a second click takes it off, on both sides of it', widths(t, 0, 1).join() === '0,0,0,0' && widths(t, 1, 1).join() === '0,0,0,0', [widths(t, 0, 1), widths(t, 1, 1)]);
    await mark(t, 0, 0, 3, 3); await side('rows'); check('between rows only', widths(t, 1, 1).join() === '0,2.25,0,2.25' && widths(t, 0, 0).join() === '0,0,0,2.25' && widths(t, 3, 3).join() === '0,2.25,0,0'); await side('rows'); await side('cols'); check('between columns only', widths(t, 1, 1).join() === '2.25,0,2.25,0' && widths(t, 0, 0).join() === '0,0,2.25,0', widths(t, 1, 1));
    await side('left'); await side('top'); await side('right'); check('left, top and right', widths(t, 0, 0).join() === '2.25,2.25,2.25,0' && widths(t, 3, 3).join() === '2.25,0,2.25,0', [widths(t, 0, 0), widths(t, 3, 3)]);
    T.setPen({ width: 1 }); await side('left'); check('with another pen a side is drawn again, not taken off', widths(t, 2, 0)[0] === 1, widths(t, 2, 0));
  }],
  ['selecting (T11)', async () => {
    const t = await fresh(); await mark(t, 1, 2); await menu('tselbtn', 'tselpop'); await click(mid($('tselcol'))); check('the column', range() === '0,2,3,2', range()); await mark(t, 1, 2); await menu('tselbtn', 'tselpop'); await click(mid($('tselrow'))); check('the row', range() === '1,0,1,3', range()); await menu('tselbtn', 'tselpop'); await click(mid($('tselall'))); check('the whole table', range() === '0,0,3,3', range());
    // while typing in a cell
    T.select(page(), null); await click(mid(td(t, 2, 1))); await click(mid(td(t, 2, 1))); check('typing in a cell', S().editing); await menu('tselbtn', 'tselpop'); await click(mid($('tselrow'))); check('the row typed in', range() === '2,0,2,3' && !S().editing, range());
    // just beside it
    T.select(page(), live(t)); await wait(80); let b = box(t), r = td(t, 2, 0).getBoundingClientRect(); const beside = [b.left - 8, r.top + r.height / 2]; await moveTo(beside); await wait(60); check('the pointer says so', /url/.test(T.sheets()[page()].el.style.cursor), T.sheets()[page()].el.style.cursor.slice(0, 40)); await click(beside); check('a click left of a row takes the row', range() === '2,0,2,3', range());
    r = td(t, 0, 3).getBoundingClientRect(); await click([r.left + r.width / 2, b.top - 8]); check('a click above a column takes the column', range() === '0,3,3,3', range());
    const c0 = td(t, 0, 0).getBoundingClientRect(), c1 = td(t, 0, 1).getBoundingClientRect(); await drag([c0.left + c0.width / 2, b.top - 8], [c1.left + c1.width / 2, b.top + 30]); check('a drag takes several', range() === '0,0,3,1', range()); const r3 = td(t, 0, 2).getBoundingClientRect(); await click([r3.left + r3.width / 2, b.top - 8], { mods: SHIFT }); check('Shift goes on to it', range() === '0,0,3,2', range());
    await press('Delete'); check('Delete empties, and the table stays', shapes().some((s) => s.kind === 'table'));
    // further away it is the page
    await click([b.left - 40, b.top + 20]); check('further out nothing is selected', !S().sel, S().sel && S().sel.shape.kind);
  }],
  ['sizes (T12)', async () => {
    const t = await fresh(); await mark(t, 1, 0, 2, 0); const other = tb(t).rows[0], n0 = S().undo; await fill('rowh', '1.5 cm'); check('exact row height', near(tb(t).rows[1], 42.52, 0.1) && near(tb(t).rows[2], 42.52, 0.1) && tb(t).rows[0] === other, tb(t).rows); check('one step', S().undo === n0 + 1, S().undo - n0); check('the box shows it', $('rowh').value === '1.5', $('rowh').value); check('the table fits its rows', near(live(t).h, tb(t).rows.reduce((a, b) => a + b, 0), 0.1));
    await mark(t, 0, 1); await fill('colw', '4 cm'); check('exact column width', near(tb(t).cols[1], 113.39, 0.1), tb(t).cols); await mark(t, 0, 0, 0, 3); check('blank when they differ', $('colw').value === '', $('colw').value); const all = tb(t).cols.reduce((a, b) => a + b, 0); await tap('evencols'); check('even columns', tb(t).cols.every((w) => near(w, all / 4, 0.01)), tb(t).cols);
    T.select(page(), null); T.select(page(), live(t)); await wait(60); await tap('evenrows'); check('even rows, all of them', tb(t).rows.every((w) => near(w, tb(t).rows[0], 0.01)), tb(t).rows);
    // words that need more
    await mark(t, 0, 0); cellAt(t, 0, 0).paras[0].runs[0].text = 'Many words in one small cell of the table that need several lines of room'; T.rerender(page()); hush(); await fill('rowh', '0.5 cm'); check('it says when words need more', /need more room/.test(note()), note()); check('and shows what the row has', parseFloat($('rowh').value) > 1, $('rowh').value);
    T.select(page(), null); T.select(page(), live(t)); await tap('evenrows'); const h = [...el(t).querySelectorAll('tr')].map((r) => r.offsetHeight); check('even with tall words too', Math.max(...h) - Math.min(...h) <= 1, h); const n1 = S().undo; await undo(); check('as one step', S().undo === n1 - 1);
    await mark(t, 0, 0); await fill('colw', 'abc'); check('nonsense changes nothing', near(tb(t).cols[0], all / 4, 0.01) && $('colw').value !== 'abc', $('colw').value); await mark(t, 1, 1); hush(); await tap('evenrows'); check('one row cannot be even', /two or more rows/.test(note()), note());
  }],
  ['margins and shading (T10, T24)', async () => {
    const t = await fresh(); await mark(t, 0, 0, 1, 1); await menu('cellmarbtn', 'cellmarpop'); check('the usual is ticked', $('cellmarpop').querySelector('[data-cmar=usual]').getAttribute('aria-checked') === 'true'); await inPop('cellmarpop', '[data-cmar=wide]'); check('wide', cellAt(t, 1, 1).margins.join() === '10.8,7.2,10.8,7.2' && cellAt(t, 2, 2).margins[0] === 5.4, cellAt(t, 1, 1).margins);
    await menu('cellmarbtn', 'cellmarpop'); const o = $('cellmarown'); await click(mid(o)); await press('a', CTRL); await type('0.3'); await press('Enter'); await wait(120); check('own room, in cm', cellAt(t, 0, 0).margins.every((v) => near(v, 8.504, 0.01)), cellAt(t, 0, 0).margins); await press('Escape');
    cellAt(t, 0, 0).fill = { color: '#ff0000', opacity: 0.5 }; T.rerender(page()); await mark(t, 0, 0); T.setCellFill('#00aa00'); check('another colour stays see-through', cellAt(t, 0, 0).fill.opacity === 0.5 && cellAt(t, 0, 0).fill.color === '#00aa00', cellAt(t, 0, 0).fill);
    await menu('shadebtn', 'shadepop'); check('it shows how much', $('celltransp').value === '50', $('celltransp').value); await click(mid($('celltransp'))); await press('a', CTRL); await type('30'); await press('Enter'); await wait(120); check('see-through', near(cellAt(t, 0, 0).fill.opacity, 0.7, 0.001), cellAt(t, 0, 0).fill);
    if ($('shadepop').hidden) await menu('shadebtn', 'shadepop'); await choose('cellgrad', '90'); check('two colours', cellAt(t, 0, 0).fill.angle === 90 && !!cellAt(t, 0, 0).fill.color2 && near(cellAt(t, 0, 0).fill.opacity, 0.7, 0.001), cellAt(t, 0, 0).fill); check('drawn so', /gradient/.test((td(t, 0, 0).querySelector('.op-cellbg') || { style: {} }).style.background || ''));
    if ($('shadepop').hidden) await menu('shadebtn', 'shadepop'); await choose('cellgrad', ''); check('and one again', !cellAt(t, 0, 0).fill.color2 && cellAt(t, 0, 0).fill.color === '#00aa00', cellAt(t, 0, 0).fill); await press('Escape');
    await mark(t, 3, 3); await menu('shadebtn', 'shadepop'); check('no colour: nothing to see through', $('celltransp').disabled);
  }],
  ['right-click (S15)', async () => {
    const t = await fresh(); T.select(page(), null); await ctx(mid(td(t, 1, 1)), 'Insert row above'); check('on a table not selected: at the cell clicked', tb(t).rows.length === 5 && range() !== null, [tb(t).rows.length, range()]);
    await mark(t, 1, 0, 2, 1); let b = await ctx(mid(td(t, 2, 1)), 'Insert 2 rows below'); check('as many as are selected', !!b && tb(t).rows.length === 7, tb(t).rows.length); await mark(t, 1, 0, 1, 1); await ctx(mid(td(t, 1, 1)), 'Merge cells'); check('merge', cellAt(t, 1, 0).c1 === 1); await ctx(mid(td(t, 1, 0)), 'Split cells'); check('split', cellAt(t, 1, 0).c1 === 0);
    await mark(t, 0, 0); await ctx(mid(td(t, 0, 0)), 'Delete column'); check('delete a column', tb(t).cols.length === 3); await mark(t, 1, 1); await ctx(mid(td(t, 1, 1)), 'Select the row'); check('select the row', range() === '1,0,1,2', range());
    // the cursor in an empty cell, and on a word
    T.select(page(), null); await click(mid(td(t, 2, 1))); await click(mid(td(t, 2, 1))); check('typing', S().editing); b = await ctx(mid(td(t, 2, 1)), 'Insert column right'); check('beside the words: ours', !!b && tb(t).cols.length === 4, tb(t).cols.length);
  }],
  ['a title over the table, and other corners', async () => {
    let t = await fresh(4, 5); await mark(t, 0, 0, 0, 4); T.mergeCells(); T.select(page(), null); await click(mid(td(t, 0, 0)), { right: true }); await wait(120); const items = [...document.querySelectorAll('#ctxmenu button')], del = items.find((x) => /^Delete .*column/.test(x.firstChild.textContent)); check('the menu counts what the title covers', del.firstChild.textContent === 'Delete 5 columns' && del.disabled, del.firstChild.textContent); await press('Escape');
    await mark(t, 1, 2); T.setPen({ color: '#ff0000', width: 3 }); await side('top'); check('one cell under a title: only its own top', cellAt(t, 1, 2).borders[1].color === '#ff0000' && !cellAt(t, 0, 0).borders[3] && cellAt(t, 1, 1).borders[1].color === '#000000', [cellAt(t, 0, 0).borders[3], cellAt(t, 1, 1).borders[1]]); await menu('bsides', 'bsidepop'); check('and ticked', $('bsidepop').querySelector('[data-bside=top]').getAttribute('aria-checked') === 'true'); await inPop('bsidepop', '[data-bside=top]'); check('off again, the others stay', !cellAt(t, 1, 2).borders[1] && !!cellAt(t, 1, 3).borders[1]);
    // blends of several cells
    await mark(t, 1, 0, 1, 4); T.setCellFill('#2244aa'); await mark(t, 2, 0, 3, 4); T.setCellFill('#aabbcc'); T.setCellBlend('90'); await mark(t, 1, 0, 3, 4); await menu('shadebtn', 'shadepop'); check('no one blend to show', $('cellgrad').value === 'asis', $('cellgrad').value); await choose('cellgrad', ''); check('None takes them all off', [1, 2, 3].every((r) => !cellAt(t, r, 0).fill.color2)); if ($('shadepop').hidden) await menu('shadebtn', 'shadepop');
    await press('Escape');
    // turned: it grows from its corner
    t = await fresh(3, 3); T.select(page(), live(t)); T.setRotation(90); await wait(80); const corner = (s) => { const a = Math.PI / 2, x = -s.w / 2, y = -s.h / 2; return [s.x + s.w / 2 - y * Math.sin(a) + x * Math.cos(a), s.y + s.h / 2 + x * Math.sin(a) + y * Math.cos(a)]; }, c0 = corner(live(t)); await mark(t, 0, 0, 0, 2); await fill('colw', '5 cm'); const c1 = corner(live(t)); check('a turned table keeps its corner', near(c0[0], c1[0], 0.1) && near(c0[1], c1[1], 0.1) && near(tb(t).cols[0], 141.73, 0.1), [c0, c1]);
  }],
  ['paste in a cell, from the menu', async () => {
    const t = await fresh(3, 3); T.select(page(), null); await click(mid(td(t, 0, 0))); await click(mid(td(t, 0, 0))); await type('pasted words'); await press('a', CTRL); await wait(60); await T.copyButton(false); await wait(150); T.commitEdit(); T.select(page(), null); await click(mid(td(t, 1, 1))); await click(mid(td(t, 1, 1))); check('typing', S().editing); const n = shapes().length; await ctx(mid(td(t, 1, 1)), 'Paste'); await wait(400); check('nothing new on the page', shapes().length === n, shapes().length); check('the words are in the cell, with the cursor', S().editing && /pasted words/.test(td(t, 1, 1).textContent.replace(/\u00ad/g, '')), td(t, 1, 1).textContent); T.commitEdit();
  }],
  ['paste in cells, without the cursor', async () => {
    const words = (t, r, c) => td(t, r, c).textContent.replace(/\u00ad/g, ''), t = await fresh(3, 3);
    await click(mid(td(t, 0, 0))); await click(mid(td(t, 0, 0))); await type('some words'); await press('a', CTRL); await wait(60); await T.copyButton(false); await wait(150); const n = shapes().length;
    await ctx(mid(td(t, 1, 1)), 'Paste'); await wait(400); check('another cell, right-clicked: the words go in it', shapes().length === n && /some words/.test(words(t, 1, 1)), [shapes().length - n, words(t, 1, 1)]);
    T.commitEdit(); $('pastechip').hidden = true; /* (it lies over the next cell; a click clears it) */ T.select(page(), null); await ctx(mid(td(t, 2, 2)), 'Paste'); await wait(400); check('in a table that was not selected too', shapes().length === n && /some words/.test(words(t, 2, 2)), [shapes().length - n, words(t, 2, 2)]);
    T.commitEdit(); await mark(t, 2, 0, 2, 0); await T.pasteButton(); await wait(400); check('a cell selected, no cursor', shapes().length === n && /some words/.test(words(t, 2, 0)), [shapes().length - n, words(t, 2, 0)]);
    T.commitEdit(); await mark(t, 0, 2, 0, 2); await T.pasteButton(true); await wait(400); check('and as plain text', shapes().length === n && /some words/.test(words(t, 0, 2)), [shapes().length - n, words(t, 0, 2)]);
    T.commitEdit(); T.select(page(), null); await T.pasteButton(); await wait(400); check('nothing selected: a text box, as before', shapes().length === n + 1); T.commitEdit();
    // cells left selected on a page that was scrolled past
    const was = page(), sum = T.doc().pages[was].shapes.length; await mark(t, 1, 0, 1, 0); const top = $('view').scrollTop; $('view').scrollTop = 0; await wait(300); const to = S().current; check('another page is looked at', to !== was && !!S().cellSel, [to, was]); const m = T.doc().pages[to].shapes.length, cellText = () => T.doc().pages[was].shapes.find((x) => x.kind === 'table').table.cells.find((c) => c.r0 === 1 && c.c0 === 0).paras.map((q) => q.runs.map((r) => r.text).join('')).join(''); await T.pasteButton(true); await wait(400); check('the words go on the page being looked at', T.doc().pages[to].shapes.length === m + 1 && T.doc().pages[was].shapes.length === sum && !cellText(), [T.doc().pages[to].shapes.length - m, cellText()]); T.commitEdit(); T.undo(); $('view').scrollTop = top; await wait(200);
  }],
  ['a column under a title', async () => {
    let t = await fresh(4, 5); await mark(t, 0, 0, 0, 4); await tap('merge'); await wait(100); await mark(t, 2, 2, 2, 2); await menu('tselbtn', 'tselpop'); await click(mid($('tselcol'))); await wait(120); check('only that column, without the title', range() === '1,2,3,2', range());
    const cols = [...tb(t).cols]; await fill('colw', '2 cm'); await wait(100); check('its width alone changes', near(tb(t).cols[2], 56.7, 0.1) && [0, 1, 3, 4].every((i) => near(tb(t).cols[i], cols[i], 0.1)), tb(t).cols);
    await mark(t, 2, 2, 2, 2); await menu('tselbtn', 'tselpop'); await click(mid($('tselcol'))); await wait(120); await tap('delcols'); await wait(120); check('deleting it leaves the rest', live(t) && tb(t).cols.length === 4 && cellAt(t, 0, 0).c1 === 3, live(t) && tb(t).cols.length);
    t = await fresh(6, 4); for (const r of [0, 3]) { await mark(t, r, 0, r, 3); await tap('merge'); await wait(100); } await mark(t, 5, 1, 5, 1); await menu('tselbtn', 'tselpop'); await click(mid($('tselcol'))); await wait(120); check('cut in parts by a break: the part the cursor is in', range() === '4,1,5,1', range());
    t = await fresh(4, 4); await mark(t, 0, 0, 3, 0); await tap('merge'); await wait(100); await mark(t, 1, 2, 1, 2); await menu('tselbtn', 'tselpop'); await click(mid($('tselrow'))); await wait(120); check('a row beside a label', range() === '1,1,1,3', range());
    t = await fresh(3, 3); await mark(t, 0, 0, 2, 2); await tap('merge'); await wait(100); await mark(t, 0, 0, 2, 2); await menu('tselbtn', 'tselpop'); await click(mid($('tselcol'))); await wait(100); check('all one cell: that cell', range() === '0,0,2,2', range());
  }],
  ['a list after Undo', async () => {
    const t = await fresh(3, 3); await mark(t, 1, 1, 1, 1); T.setFill('#ffcc00'); await wait(80); await mark(t, 1, 1, 1, 1); await menu('shadebtn', 'shadepop'); const g = $('cellgrad'), v = [...g.options].map((o) => o.value).find((x) => /\d/.test(x) && x !== g.value), plain = g.value;
    g.focus(); g.value = v; g.dispatchEvent(new Event('change', { bubbles: true })); await wait(120); check('blended', !!(cellAt(t, 1, 1).fill || {}).grad || JSON.stringify(cellAt(t, 1, 1).fill).length > 40, cellAt(t, 1, 1).fill); check('the list has the keyboard', document.activeElement === g); await press('z', CTRL); await wait(150); check('Undo: the list goes back too', g.value === plain, [g.value, plain]);
  }],
]);
