// with: realinput.js
// Words on their side in the cells of a table (0.4.20).
//   tools\suites.ps1 cellturntest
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
const Z = () => { const r = el(live(shapes().find((s) => s.kind === 'table'))).querySelector('table'); return r.getBoundingClientRect().width / r.offsetWidth; };
const para = (text) => { const p = JSON.parse(JSON.stringify(shapes().find((s) => s.kind === 'table').table.cells[8].paras[0])); p.runs[0].text = text; return p; };
const para2 = (run) => { const p = JSON.parse(JSON.stringify(shapes().find((s) => s.kind === 'table').table.cells[1].paras[0])); p.runs = [run]; return p; };
const say = async (t, r, c, words) => { T.commitEdit(); T.select(page(), null); await click(mid(td(t, r, c))); await click(mid(td(t, r, c))); if (words) await type(words); };
const turn = async (deg) => { await menu('celldirbtn', 'celldirpop'); await inPop('celldirpop', `[data-celldir="${deg}"]`); };
const flow = (t, r, c) => td(t, r, c).querySelector('.op-flow');
const letters = (t, r, c) => { const out = [], g = document.createRange(), w = document.createTreeWalker(flow(t, r, c), NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { g.selectNodeContents(n); for (const q of g.getClientRects()) if (q.width > 0.5 && q.height > 0.5) out.push(q); }
  // (a line can be in pieces: one box to a line)
  const rows = []; for (const q of out) { const l = rows.find((o) => Math.abs(o.left - q.left) < 4); if (l) { l.top = Math.min(l.top, q.top); l.bottom = Math.max(l.bottom, q.bottom); l.height = l.bottom - l.top; } else rows.push({ left: q.left, right: q.right, top: q.top, bottom: q.bottom, width: q.width, height: q.height }); } return rows; };
const inside = (t, r, c) => { const b = td(t, r, c).getBoundingClientRect(); return letters(t, r, c).every((q) => q.left >= b.left - 1.5 && q.right <= b.right + 1.5 && q.top >= b.top - 1.5 && q.bottom <= b.bottom + 1.5); };
const sums = (t) => near(live(t).w, tb(t).cols.reduce((a, b) => a + b, 0), 0.05) && near(live(t).h, tb(t).rows.reduce((a, b) => a + b, 0), 0.05);
const drawnRows = (t) => [...el(t).querySelectorAll('tr')].map((x) => x.offsetHeight * 0.75);
suite([
  ['turning the headings', async () => {
    const t = await fresh(4, 6); const names = ['Name', 'Monday', 'Wednesday', 'Swimming club', 'Football and netball', 'Art'];
    names.forEach((n, c) => { cellAt(t, 0, c).paras[0].runs[0].text = n; }); T.rerender(page());
    await mark(t, 0, 1, 0, 5); await fill('colw', '1 cm'); const low = tb(t).rows[0], h0 = tb(t).rows.reduce((a, b) => a + b, 0), box0 = live(t).h, n0 = S().undo;
    await mark(t, 0, 1, 0, 5); await turn(90);
    check('only the marked cells', cellAt(t, 0, 1).rotate === 90 && cellAt(t, 0, 5).rotate === 90 && !cellAt(t, 0, 0).rotate && !cellAt(t, 1, 1).rotate);
    check('one step', S().undo === n0 + 1, [n0, S().undo]);
    check('the row has grown, and the table with it', tb(t).rows[0] > low + 20 && live(t).h > h0 + 20 && sums(t), [low, tb(t).rows, live(t).h]);
    check('what is drawn is what is kept', drawnRows(t).every((h, i) => near(h, tb(t).rows[i], 1.6)), [drawnRows(t), tb(t).rows]);
    check('all the words are in their cells', [1, 2, 3, 4, 5].every((c) => inside(t, 0, c)));
    const l = letters(t, 0, 2); check('one line, no word cut in two', l.length === 1 && l[0].height > l[0].width * 2, l.map((q) => [q.width, q.height])); const m = td(t, 0, 2).getBoundingClientRect();
    check('it starts at the top', near(l[0].top, m.top + cellAt(t, 0, 2).margins[1] * 4 / 3 * Z(), 4), [l[0].top, m.top]);
    await mark(t, 0, 1, 0, 5); await menu('celldirbtn', 'celldirpop'); check('the menu ticks it', $('celldirpop').querySelector('[data-celldir="90"]').getAttribute('aria-checked') === 'true' && $('celldirbtn').classList.contains('on')); await press('Escape');
    check('the buttons say which side', /right/.test($('cvt').title) && /left/.test($('cvb').title), $('cvt').title);
    await turn(270); const u = letters(t, 0, 2); check('reading up: starts at the bottom', cellAt(t, 0, 2).rotate === 270 && near(u[u.length - 1].bottom, td(t, 0, 2).getBoundingClientRect().bottom - cellAt(t, 0, 2).margins[3] * 4 / 3 * Z(), 4) && inside(t, 0, 2)); check('and the sides are the other way', /left/.test($('cvt').title));
    await turn(0); check('upright again', !cellAt(t, 0, 2).rotate && !td(t, 0, 2).classList.contains('op-sided') && /top/.test($('cvt').title));
    await undo(); await undo(); await undo(); check('Undo gives back the row as it was', near(tb(t).rows[0], low, 0.01) && near(live(t).h, box0, 0.01) && !cellAt(t, 0, 2).rotate, [tb(t).rows[0], low]);
  }],
  ['typing in a turned cell', async () => {
    const t = await fresh(3, 3); await mark(t, 0, 0); await turn(90); const low = drawnRows(t)[0];
    await say(t, 0, 0, 'Wednesday'); check('typing', S().editing && /Wed.?nes.?day/.test(flow(t, 0, 0).textContent), flow(t, 0, 0).textContent);
    check('the row grows with the word', drawnRows(t)[0] > low + 15, [low, drawnRows(t)[0]]); check('whole, in the cell', inside(t, 0, 0) && letters(t, 0, 0).length === 1);
    const at = () => { const s = getSelection(), g = s.getRangeAt(0).cloneRange(); let q = g.getClientRects()[0]; if (!q && g.startOffset) { g.setStart(g.startContainer, g.startOffset - 1); q = g.getBoundingClientRect(); } return q; };
    await press('Enter'); await type('afternoon'); const w0 = tb(t).cols[0]; check('a second line, still in the cell', inside(t, 0, 0) && letters(t, 0, 0).length === 2, letters(t, 0, 0).map((q) => [q.left, q.top])); const c = at(), b = td(t, 0, 0).getBoundingClientRect(); check('the cursor can be seen', !!c && c.left >= b.left - 2 && c.right <= b.right + 2 && c.bottom <= b.bottom + 2, [c, b]);
    for (let i = 0; i < 8; i++) { await press('Enter'); await type('x'); } check('many lines: the column grows', inside(t, 0, 0) && td(t, 0, 0).offsetWidth * 0.75 > w0 + 10, [td(t, 0, 0).offsetWidth * 0.75, w0]);
    T.commitEdit(); await wait(120); check('kept when the typing ends', tb(t).cols[0] > w0 + 10 && tb(t).rows[0] > low + 15 && sums(t) && inside(t, 0, 0), [tb(t).cols, tb(t).rows]);
    await undo(); check('after one Undo what is left still fits', cellAt(t, 0, 0).paras.length > 5 && inside(t, 0, 0) && sums(t) && tb(t).cols[0] > w0 + 10, [tb(t).cols, cellAt(t, 0, 0).paras.length]);
    for (let i = 0; i < 40 && cellAt(t, 0, 0).paras.concat([]).some((p) => p.runs.some((r) => r.text)); i++) await undo(); check('Undo takes the words and the sizes back', near(tb(t).cols[0], w0, 0.01) && near(tb(t).rows[0], low, 1.6), [tb(t).cols, tb(t).rows, low]);
    // clicks beside the words, and Tab
    cellAt(t, 0, 0).paras = [para('Monday morning'), para('Art')]; tb(t).rows[0] = 160; tb(t).cols[0] = 90; live(t).h = tb(t).rows.reduce((a, q) => a + q, 0); live(t).w = tb(t).cols.reduce((a, q) => a + q, 0); T.rerender(page()); T.select(page(), null); await wait(80);
    const two = letters(t, 0, 0), art = two[two.length - 1]; await click([art.left + art.width / 2, art.bottom + 40]); await click([art.left + art.width / 2, art.bottom + 40]); await type('!'); check('a click below a short line goes to its end', cellAt(t, 0, 0) && /Art!/.test(flow(t, 0, 0).textContent), flow(t, 0, 0).textContent);
    const mon = letters(t, 0, 0)[0]; await click([mon.left + mon.width / 2, mon.top - 3]); await type('?'); check('and one above, to its start', /\?Mon.?day/.test(flow(t, 0, 0).textContent), flow(t, 0, 0).textContent);
    await press('Tab'); check('Tab goes to the next cell', S().editing && T.editingCell ? T.editingCell().c0 === 1 : range() === '0,1,0,1', range()); T.commitEdit();
  }],
  ['the table round them', async () => {
    const t = await fresh(3, 3); [0, 1, 2].forEach((c) => { cellAt(t, 0, c).paras[0].runs[0].text = ['Mon', 'Tuesday', 'Wed'][c]; }); T.rerender(page()); await mark(t, 0, 0, 0, 2); await turn(90);
    await mark(t, 0, 1); await tap('colright'); check('a column beside a turned one is turned too', cellAt(t, 0, 2).rotate === 90 && !cellAt(t, 1, 2).rotate); await undo();
    await mark(t, 0, 0, 0, 1); await tap('merge'); check('merged: still turned', cellAt(t, 0, 0).rotate === 90 && cellAt(t, 0, 0).c1 === 1 && inside(t, 0, 0)); await tap('split'); check('and split', cellAt(t, 0, 0).rotate === 90 && cellAt(t, 0, 1).rotate === 90);
    // the first cell with words says which way
    const u = await fresh(3, 3); await mark(u, 0, 0); await turn(90); cellAt(u, 0, 1).paras[0].runs[0].text = 'Title'; T.rerender(page()); await mark(u, 0, 0, 0, 2); await tap('merge'); check('an empty turned corner leaves a title upright', !cellAt(u, 0, 0).rotate);
    // bigger words, a row made too short, a column made too narrow
    const v = await fresh(3, 3); cellAt(v, 0, 0).paras[0].runs[0].text = 'Wednesday'; T.rerender(page()); await mark(v, 0, 0); await turn(90); const h = tb(v).rows[0]; await mark(v, 0, 0); await fill('size', '24'); check('bigger words: a taller row', tb(v).rows[0] > h + 20 && inside(v, 0, 0) && sums(v), [h, tb(v).rows[0]]);
    await mark(v, 0, 0); await fill('rowh', '0.5 cm'); check('no word is cut by a short row', letters(v, 0, 0).length === 1 && inside(v, 0, 0), [tb(v).rows[0], letters(v, 0, 0)]); await mark(v, 0, 0); await fill('colw', '0.3 cm'); check('nor by a narrow column', tb(v).cols[0] > 24 && inside(v, 0, 0) && sums(v), tb(v).cols);
    T.select(page(), null); T.select(page(), live(v)); await wait(60); await tap('evenrows'); check('even rows', tb(v).rows.every((q) => near(q, tb(v).rows[0], 1.6)), [tb(v).rows, range()]);
    // where the words stand
    const w = await fresh(2, 2); cellAt(w, 0, 0).paras[0].runs[0].text = 'Hi'; tb(w).cols[0] = 120; T.rerender(page()); await mark(w, 0, 0); await turn(90); const b = () => td(w, 0, 0).getBoundingClientRect(), x = () => letters(w, 0, 0)[0];
    check('at the right', b().right - x().right < 14 * Z(), [b().right, x().right]); await tap('cvb'); check('at the left', x().left - b().left < 14 * Z(), [b().left, x().left]); await tap('cvm'); check('in the middle', near(x().left + x().width / 2, b().left + b().width / 2, 3 * Z()));
    // right-click
    let k = await ctx(mid(td(w, 0, 0)), 'Put the words upright'); check('right-click puts them upright', !!k && !cellAt(w, 0, 0).rotate); T.select(page(), live(w)); T.selectCells(1, 1, 1, 1); k = await ctx(mid(td(w, 1, 1)), 'Turn the words on their side'); check('and on their side', !!k && cellAt(w, 1, 1).rotate === 90 && !cellAt(w, 0, 0).rotate);
  }],
  ['turned, grouped, copied, saved', async () => {
    const t = await fresh(3, 3); cellAt(t, 0, 0).paras[0].runs[0].text = 'Wednesday'; T.rerender(page()); await mark(t, 0, 0); await turn(90); const rows = tb(t).rows.slice();
    live(t).rotation = 30; T.rerender(page()); await wait(60); check('a turned table keeps its rows', drawnRows(t).every((h, i) => near(h, rows[i], 1.6)), drawnRows(t)); live(t).rotation = 0; T.rerender(page());
    T.select(page(), live(t)); await press('d', CTRL); const d = S().sel.shape; check('a copy is the same', d !== live(t) && d.table.cells.find((c) => c.r0 === 0 && c.c0 === 0).rotate === 90 && d.table.rows.join() === rows.join(), d.table.rows);
    // a merged heading down the side
    const m = await fresh(4, 3); cellAt(m, 0, 0).paras[0].runs[0].text = 'Period one and two of the timetable'; T.rerender(page()); await mark(m, 0, 0, 3, 0); await tap('merge'); await mark(m, 0, 0); await turn(270); check('down the side of four rows', inside(m, 0, 0) && sums(m) && drawnRows(m).every((h, i) => near(h, tb(m).rows[i], 1.6)), [drawnRows(m), tb(m).rows]);
  }],
  ['fills, tabs, tall neighbours, narrow columns', async () => {
    const t = await fresh(3, 3); cellAt(t, 0, 0).paras[0].runs[0].text = 'Wednesday'; cellAt(t, 0, 0).fill = { color: '#1b5e20', opacity: 1, pattern: 'aa55aa55aa55aa55', back: '#ffffff' }; T.rerender(page()); await mark(t, 0, 0); await turn(90);
    check('a pattern behind turned words', cellAt(t, 0, 0).rotate === 90 && inside(t, 0, 0) && letters(t, 0, 0).length === 1 && drawnRows(t)[0] > 40, [drawnRows(t), letters(t, 0, 0).length]);
    // a tab: the words after it start at its stop, down the cell
    const u = await fresh(3, 3); cellAt(u, 0, 0).paras = [Object.assign(para('A\tB'), { tabs: [{ pos: 60, align: 'left' }] })]; tb(u).rows[0] = 120; T.rerender(page()); await mark(u, 0, 0); await turn(90);
    const spans = [...flow(u, 0, 0).querySelectorAll('span')].filter((e) => !e.children.length && /^[AB]$/.test(e.textContent)).map((e) => e.getBoundingClientRect());
    check('a tab goes down the cell', spans.length === 2 && near((spans[1].top - spans[0].top) / Z(), 80, 3), spans.map((q) => q.top)); check('and its words are in the cell', inside(u, 0, 0));
    // an upright cell in the same row grows: words in the middle move with it
    const v = await fresh(3, 3); cellAt(v, 0, 0).paras = [Object.assign(para('Hi'), { align: 'center' })]; T.rerender(page()); await mark(v, 0, 0); await turn(90); T.commitEdit();
    cellAt(v, 0, 1).paras = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'].map(para); T.rerender(page()); await wait(80);
    const b = td(v, 0, 0).getBoundingClientRect(), l = letters(v, 0, 0)[0]; check('centred along a row that has grown', near((l.top + l.bottom) / 2, (b.top + b.bottom) / 2, 4), [l.top, l.bottom, b.top, b.bottom]);
    // too narrow a column: it grows, unless the page has the last word (a file with a fixed one, as drawn first)
    cellAt(v, 0, 0).paras = [1, 2, 3, 4, 5].map((n) => para('Line ' + n)); tb(v).cols[0] = 24; T.rerender(page()); await wait(80); check('a column too narrow for its lines grows', tb(v).cols[0] > 60 && inside(v, 0, 0), tb(v).cols);
  }],
  ['words that change by themselves', async () => {
    // Replace All, on a page with no fitted box
    const t = await fresh(3, 3); cellAt(t, 0, 0).paras[0].runs[0].text = 'Zed'; T.rerender(page()); await mark(t, 0, 0); await turn(90); T.commitEdit(); T.select(page(), null);
    await press('h', CTRL); await wait(150); const put = async (id, v) => { await click(mid($(id))); await press('a', CTRL); await type(v); await wait(60); }; await put('findq', 'Zed'); await put('findr', 'Wednesday'); await tap('replall'); await press('Escape'); await wait(150);
    check('Replace all: the row grows for the new word', letters(t, 0, 0).length === 1 && inside(t, 0, 0) && near(drawnRows(t)[0], tb(t).rows[0], 1.6) && tb(t).rows[0] > 50, [tb(t).rows, letters(t, 0, 0).length]);
    const h = tb(t).rows.join(), n = S().undo; await say(t, 1, 1); T.commitEdit(); await wait(100); check('a click with nothing typed changes nothing', tb(t).rows.join() === h && S().undo === n, [tb(t).rows, h]);
    // thicker borders take some of the room
    await mark(t, 0, 0, 2, 2); T.setPen({ color: '#000000', width: 6 }); T.setBorders('all'); await wait(120); check('thick borders cut no word', letters(t, 0, 0).length === 1 && inside(t, 0, 0), [tb(t).rows, letters(t, 0, 0).length]); T.setPen({ color: '#000000', width: 1 });
    // a merged heading a little too long for its rows
    const m = await fresh(6, 3); cellAt(m, 0, 0).paras[0].runs[0].text = 'Wednesday'; T.rerender(page()); await mark(m, 0, 0, 5, 0); await tap('merge'); await mark(m, 0, 0); await turn(270);
    const all = () => tb(m).rows.reduce((a, b) => a + b, 0); let ok = true, last = null; for (let z = 24; z <= 34 && ok; z += 0.5) { await mark(m, 0, 0); T.format({ size: z }); await wait(40); ok = letters(m, 0, 0).length === 1; last = [z, all()]; }
    check('a merged heading stays whole at every size', ok, last); check('and its rows are kept as drawn', near(drawnRows(m).reduce((a, b) => a + b, 0), all(), 2), [drawnRows(m), tb(m).rows]);
    // even columns, with one that needs more
    const e = await fresh(3, 3); cellAt(e, 0, 0).paras = [1, 2, 3, 4].map((q) => para('Line ' + q)); tb(e).cols = [113, 20, 20]; live(e).w = 153; cellAt(e, 0, 0).rotate = 90; T.rerender(page()); T.select(page(), null); T.select(page(), live(e)); await wait(60); await tap('evencols');
    check('even columns are even', tb(e).cols.every((q) => near(q, tb(e).cols[0], 0.06)) && tb(e).cols[0] > 55, tb(e).cols);
    // words with a tab that only just fill one line
    const b = await fresh(3, 3); cellAt(b, 0, 0).paras = [Object.assign(para('Swimming club\tFootball'), { tabs: [] })]; tb(b).cols[0] = 28; T.rerender(page()); await mark(b, 0, 0); await turn(90); check('a tab: one line, and the column as it was', near(tb(b).cols[0], 28, 0.5) && letters(b, 0, 0).length === 1, [tb(b).cols, letters(b, 0, 0).length]);
  }],
  ['a longer name, and typing beside', async () => {
    const t = await fresh(3, 3); cellAt(t, 0, 0).paras[0].runs[0] = Object.assign({}, cellAt(t, 0, 0).paras[0].runs[0], { text: '\u00abName\u00bb', field: 'merge:Name' }); T.rerender(page()); await mark(t, 0, 0); await turn(90); const low = tb(t).rows[0]; T.commitEdit();
    const mr = OpenPub.mergeRow; OpenPub.mergeRow = { Name: 'Christopherson' }; T.rerender(page()); await wait(80); const l = letters(t, 0, 0).length; OpenPub.mergeRow = mr; T.rerender(page()); await wait(60);
    check('a long name in the preview is whole', l === 1 && near(tb(t).rows[0], low, 0.01), [l, tb(t).rows[0], low]);
    // an upright cell grows while typed in: words reading up stay at the foot of theirs
    const u = await fresh(3, 3); cellAt(u, 0, 0).paras[0].runs[0].text = 'Wednesday'; T.rerender(page()); await mark(u, 0, 0); await turn(270); await say(u, 0, 1, 'a'); for (let i = 0; i < 6; i++) { await press('Enter'); await type('b'); }
    const b = td(u, 0, 0).getBoundingClientRect(), q = letters(u, 0, 0)[0]; check('words beside the typing keep their place', S().editing && b.bottom - q.bottom < 9 * Z() && b.height > 100 * Z(), [b.bottom, q.bottom, b.height]); T.commitEdit();
    // a turned cell in a table in a line of a text box
    T.addPage(); await wait(200); T.addTable(2, 2); await wait(200); T.commitEdit(); const inner = JSON.parse(JSON.stringify(shapes().find((s) => s.kind === 'table'))); inner.table.cells[0].rotate = 90; inner.seq = 990002; inner.x = 0; inner.y = 0; inner.table.cells[0].paras[0].runs[0].text = 'Mon'; const run = Object.assign({}, inner.table.cells[0].paras[0].runs[0]);
    T.select(page(), null); T.addShape({ kind: 'text', shape_type: 202, x: 60, y: 60, w: 300, h: 260, rotation: 0, text: { margins: [3, 3, 3, 3], valign: 'top', columns: 1, column_gap: 0, story: 0, paras: [Object.assign(para2(run), { runs: [Object.assign({}, run, { text: '\ufffc', object: inner })] })] } }); await wait(200); T.commitEdit();
    const box1 = shapes().find((s) => s.kind === 'text'), io = () => live(box1).text.paras[0].runs[0].object, itd = () => el(live(box1)).querySelector('td.op-sided'); check('drawn in the line', !!itd());
    if (itd()) { T.select(page(), live(box1)); await wait(80); await click(mid(itd())); check('a click beside the words of its cell types there', S().editing && !!document.activeElement.closest('td')); await press('End', CTRL); await type('day and Wednesday '); T.commitEdit(); await wait(150); check('its row is kept as tall as its words need', /day and/.test(itd().textContent) && io().table.rows[0] > 45, [itd().textContent, io().table.rows]);
      T.select(page(), live(box1)); await wait(80); const r = el(live(box1)).getBoundingClientRect(), y0 = $('view').scrollTop; await click([r.left + r.width / 2, r.bottom - 12]); await press('End', CTRL); await wait(500); check('Ctrl+End after a table in the text: the box stays in view', S().editing && Math.abs($('view').scrollTop - y0) < 5, $('view').scrollTop - y0); T.commitEdit(); }
    // a long box with an empty last line: Ctrl+End goes there
    T.addPage(); await wait(200); T.select(page(), null); const line = (x) => para2(Object.assign({}, run, { text: x })); T.addTable(2, 2); await wait(150); T.commitEdit();
    T.addShape({ kind: 'text', shape_type: 202, x: 40, y: 20, w: 300, h: 780, rotation: 0, text: { margins: [3, 3, 3, 3], valign: 'top', columns: 1, column_gap: 0, story: 0, paras: [...Array(50)].map((q, i) => line(i < 49 ? 'Words' : '')) } }); await wait(200); T.commitEdit();
    T.setZoom(2); await wait(300); const long = shapes().find((s) => s.kind === 'text'); T.select(page(), live(long)); el(live(long)).scrollIntoView({ block: 'start' }); await wait(200); const words1 = el(live(long)).querySelector('.op-para span').getBoundingClientRect(); await click([words1.left + 10, words1.top + words1.height / 2]); const y1 = $('view').scrollTop; await press('End', CTRL); await wait(700);
    check('Ctrl+End to an empty last line scrolls there', S().editing && $('view').scrollTop > y1 + 200, [y1, $('view').scrollTop]); T.commitEdit(); T.setZoom('page'); await wait(200);
  }],
  ['key tips stay the same', async () => {
    const alt = async () => { for (const [type, modifiers] of [['rawKeyDown', 1], ['keyUp', 0]]) aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: { type, key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18, modifiers } }); await wait(180); };
    const t = await fresh(3, 3); const code = async () => { await alt(); await press('j'); await wait(60); await press('l'); await wait(200); const o = [...document.querySelectorAll('#keytips span')].map((x) => x.textContent).sort().join(); await press('Escape'); await press('Escape'); await press('Escape'); await wait(80); return o; };
    await mark(t, 1, 1); const up = await code(); await mark(t, 1, 1); T.commitEdit(); cellAt(t, 1, 1).rotate = 90; T.rerender(page()); await mark(t, 1, 1); const side1 = await code(); check('the letters of the Table tab', up.length > 10 && up === side1, [up.slice(0, 200), side1.slice(0, 200)]);
  }],
  ['on the master page', async () => {
    T.commitEdit(); T.setMasterMode(true); await wait(150); T.addTable(2, 3); await wait(200); T.commitEdit(); const t = S().sel.shape; cellAt(t, 0, 0).paras[0].runs[0].text = 'Wednesday'; T.rerender(page()); await mark(t, 0, 0); await turn(90); const high = tb(t).rows[0];
    T.setMasterMode(false); await wait(200); const all = T.doc().pages.map((p) => p.shapes.find((s) => s.from_master && s.kind === 'table')).filter(Boolean);
    check('turned, and as tall, on every page', all.length > 1 && high > 40 && all.every((s) => s.table.cells[0].rotate === 90 && near(s.table.rows[0], high, 0.01)), all.map((s) => [s.table.cells[0].rotate, s.table.rows[0]]));
    T.undo(); T.undo(); T.undo(); await wait(150);
  }],
  ['from Word and Excel, and to Word', async () => {
    const paste = async (html) => { T.commitEdit(); T.addPage(); await wait(200); T.select(page(), null); T.forgetClip && T.forgetClip(); const d = new DataTransfer(); d.setData('text/html', html); d.setData('text/plain', 'x'); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); await wait(500); return shapes().find((s) => s.kind === 'table'); };
    const rowOf = (a, b) => `<tr><td width=80 ${a}>Wednesday</td><td width=80 ${b}>Thursday</td></tr><tr><td>1</td><td>2</td></tr>`;
    let t = await paste(`<html><body><!--StartFragment--><table>${rowOf('style="width:60pt;mso-rotate:-90"', 'style="width:60pt;mso-rotate:90"')}</table><!--EndFragment--></body></html>`);
    check('from Word: both ways', !!t && cellAt(t, 0, 0).rotate === 90 && cellAt(t, 0, 1).rotate === 270 && !cellAt(t, 1, 0).rotate, t && t.table.cells.map((c) => c.rotate));
    check('whole words, in cells tall enough', !!t && letters(t, 0, 0).length === 1 && inside(t, 0, 0) && inside(t, 0, 1) && sums(t) && tb(t).rows[0] > 40, t && [tb(t).rows, letters(t, 0, 0).length]);
    t = await paste(`<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=Generator content="Microsoft Excel 15"><style>td{font-size:11.0pt;font-family:Calibri;vertical-align:bottom;} .xl65{mso-rotate:90;} .xl66{mso-rotate:45;}</style></head><body><!--StartFragment--><table>${rowOf('class=xl65', 'class=xl66')}</table><!--EndFragment--></body></html>`);
    check('from Excel: reading up, from the bottom', !!t && cellAt(t, 0, 0).rotate === 270 && !cellAt(t, 0, 1).rotate && (cellAt(t, 0, 0).paras[0].align || 'left') === 'left' && cellAt(t, 0, 0).valign === 'top', t && [cellAt(t, 0, 0).rotate, cellAt(t, 0, 0).valign, cellAt(t, 0, 0).paras[0].align]);
    const html = OpenPubPaste.tableHtml(t.table); check('copied out as Word writes it', /mso-rotate:90/.test(html) && !/layout-flow/.test(html));
    // both Word documents of a page with turned headings
    const d = await fresh(3, 4); ['Lesson', 'Monday', 'Wednesday', 'Swimming club'].forEach((n, c) => { cellAt(d, 0, c).paras[0].runs[0].text = n; cellAt(d, 1, c).paras[0].runs[0].text = 'Words ' + c; }); T.rerender(page()); await mark(d, 0, 1, 0, 2); await turn(90); await mark(d, 0, 3); await turn(270); T.commitEdit();
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: OPENPUB_OUT + 'side-edit.docx' }); await wait(1200);
    T.exportDocx.path = OPENPUB_OUT + 'side-same.docx'; T.exportDocx('same'); check('the Word documents are written', await until(() => /side-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
    // a picture in a line of an upright cell: that table goes to Word the ordinary way, which keeps it
    const im = await T.addImages(['iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==']), exact = () => { const l = []; T.measureExact(l); const r = !!cellAt(d, 2, 0).exact; T.clearExact(l); return r; };
    const plain = exact(); cellAt(d, 2, 0).paras[0].runs.push(Object.assign({}, cellAt(d, 2, 0).paras[0].runs[0], { text: '\ufffc', object: { kind: 'picture', shape_type: 75, seq: 990001, x: 0, y: 0, w: 20, h: 10, rotation: 0, image: im[0] } })); T.rerender(page()); await wait(200);
    check('a picture in a cell is not left out of the Word document', plain && !!td(d, 2, 0).querySelector('.op-obj') && !exact(), [plain, !!td(d, 2, 0).querySelector('.op-obj')]);
    aid({ cmd: 'uiPicture', name: 'cellturn' }); await wait(600);
  }],
]);
