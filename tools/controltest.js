// with: realinput.js
// Every control does its job (0.4.12), part 1: typing, keys, Delete, Undo, tables and the text
// buttons. The codes are those of the check of all 587 controls.
//   tools\suites.ps1 controltest
const fresh = async () => { T.commitEdit(); T.addPage(); await wait(250); };
const make = async (s) => { T.addShape(s); await wait(150); const x = S().sel.shape; T.select(page(), null); await wait(60); return x; };
const box = (text, x, y, w, h) => make({ kind: 'text', shape_type: 202, x: x || 100, y: y || 100, w: w || 240, h: h || 60, text: T.newTextBody(text) });
const art = (t, x, y) => make({ kind: 'shape', shape_type: 136, x: x || 100, y: y || 100, w: 240, h: 60, fill: { color: '#1f4e79', opacity: 1 }, wordart: { text: t, font: 'Arial', size: 36 } });
const pick = async (s) => { T.select(page(), live(s)); await wait(80); };
const text = (s) => words(live(s).text), there = (s) => shapes().some((x) => x.seq === s.seq);
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const table = async (r, c) => { T.addTable(r, c); await wait(250); T.commitEdit(); const s = S().sel.shape; for (const x of s.table.cells) x.paras[0].runs[0].text = 'r' + x.r0 + 'c' + x.c0; T.select(page(), null); T.rerender(page()); await wait(150); return s; };
const td = (s, r, c) => [...el(s).querySelectorAll('td')].find((t) => t.opCell && t.opCell.r0 === r && t.opCell.c0 === c);
const cell = (s, r, c) => live(s).table.cells.find((x) => x.r0 === r && x.c0 === c), said = (s, r, c) => cell(s, r, c).paras.map((p) => p.runs.map((x) => x.text).join('')).join('/');
const cells = async (s, a, b) => { await pick(s); T.selectCells(...a, ...b); await wait(120); };
const ctx = async (name) => { const b = [...document.querySelectorAll('#ctxmenu button')].find((x) => x.textContent.startsWith(name)); if (!b) return false; await click(mid(b)); await wait(200); return true; };
suite([
  ['H1 the Delete button and the words', async () => {
    await fresh(); const s = await box('one two three'); await tap('t-home');
    await dbl(letter(s, 'two', 1)); await wait(150); await dbl(letter(s, 'two', 1)); await wait(150);
    check('H1 a word is selected', selText().trim() === 'two', selText()); await tap('del'); await wait(200); T.commitEdit();
    check('H1 Delete takes the word, not the box', there(s) && /^one +three$/.test(text(s)), there(s) && text(s));
    await click(letter(s, 'three', 2)); await click(letter(s, 'three', 2)); hush(); await tap('del'); await wait(200); T.commitEdit();
    check('H1 with only a cursor nothing goes, and it says why', there(s) && /select/i.test(note()), [there(s), note()]);
    await pick(s); await tap('del'); await wait(150); check('H1 a selected box still goes', !there(s));
  }],
  ['T4 cells and the right-click menu', async () => {
    await fresh(); const s = await table(3, 3); await cells(s, [0, 0], [0, 1]);
    await click(mid(td(s, 0, 1)), { right: true }); await wait(150); const n = shapes().length;
    const one = [...document.querySelectorAll('#ctxmenu button')].map((b) => b.textContent); await ctx('Empty the cells') || await ctx('Delete');
    check('T4 the cells are emptied and the table stays', shapes().length === n && there(s) && said(s, 0, 0) === '' && said(s, 0, 1) === '' && said(s, 1, 0) === 'r1c0', one.slice(0, 7));
    if (there(s)) { await cells(s, [1, 0], [1, 1]); await tap('t-home'); await tap('del'); await wait(150); check('H1 so does the button', there(s) && said(s, 1, 0) === '' && said(s, 2, 0) === 'r2c0'); }
    if (there(s)) { await cells(s, [2, 0], [2, 0]); await click(mid(td(s, 2, 0)), { right: true }); await wait(150); check('T4 the whole table can go too', await ctx('Delete the whole table') && !there(s)); }
  }],
  ['P1 Delete after choosing another page', async () => {
    await fresh(); const s = await box('keep me'), was = page(); await pick(s); const n = T.doc().pages.length;
    const other = was - 1, th = document.querySelectorAll('.thumb')[other]; th.scrollIntoView({ block: 'nearest' }); await wait(200); await click(mid(th)); await wait(300);
    check('P1 the other page is shown', page() === other && !S().sel, [page(), other, !!S().sel]);
    await tap('t-home'); await click(mid($('prev'))); await wait(150); await click(mid($('next'))); await wait(150); const c = T.doc().pages[was].shapes.length;
    await press('Delete'); await wait(200); check('P1 the object nobody sees stays', T.doc().pages.length < n || T.doc().pages[was].shapes.length === c && c > 0, [n, T.doc().pages.length]);
    while (T.doc().pages.length < n) { await press('z', CTRL); await wait(250); }
    T.goTo(was); await wait(250);
  }],
  ['P15 Enter on a button outside the ribbon', async () => {
    await fresh(); const s = await box('some words'); await pick(s); $('next').focus(); const p = page(); await press('Enter'); await wait(200);
    check('P15 Enter does not start typing in the box', !S().editing, S().editing); T.commitEdit(); T.goTo(p); await wait(100);
    await pick(s); $('prev').focus(); await press(' '); await wait(200); check('P15 Space works the button', page() === p - 1, [page(), p]); T.goTo(p); await wait(200);
  }],
  ['H5 H6 F12 keys that save, help and zoom', async () => {
    await fresh(); const s = await box('typing here'); T.holdSends(true);
    await click(letter(s, 'here', 1)); await click(letter(s, 'here', 1)); await wait(100); check('typing', S().editing);
    await press('S', CTRL + SHIFT); check('H5 Ctrl+Shift+S is Save as', T.sent().join() === 'saveAs', T.sent());
    T.holdSends(true); await press('s', CTRL); check('H5 Ctrl+S saves', T.sent().join() === 'save', T.sent()); check('and the typing goes on after saving', S().editing); await type('Z'); await wait(100); check('with the cursor where it was', /h.*Z.*ere/.test(el(s).textContent.replace(/\u00ad/g, '')), el(s).textContent);
    T.holdSends(true); await press('o', CTRL); check('H6 Ctrl+O opens', T.sent().join() === 'open', T.sent()); if (!S().editing) { await click(letter(s, 'ere', 1)); await click(letter(s, 'ere', 1)); await wait(100); }
    const z = $('zoom').value, w = T.sheets()[page()].el.offsetWidth; await press('F9'); await wait(300); check('H6 F9 changes the zoom', T.sheets()[page()].el.offsetWidth !== w, [w, z]);
    check('H6 and the typing goes on', S().editing); await press('F9'); await wait(300);
    await press('F1'); await wait(300); check('H6 F1 opens Help', !$('file').hidden && !$('fp-help').hidden, [$('file').hidden, $('fp-help').hidden]);
    T.holdSends(true); await press('s', CTRL); await wait(200); check('F12 Ctrl+S saves from the File screen', T.sent().join() === 'save' && $('file').hidden, [T.sent(), $('file').hidden]);
    if (!$('file').hidden) { await press('Escape'); await wait(150); }
    await click(letter(s, 'ere', 1)); await click(letter(s, 'ere', 1)); await press('n', CTRL); await wait(250); check('H6 Ctrl+N opens New', !$('file').hidden && !$('fp-new').hidden); if (!$('file').hidden) await press('Escape');
    await wait(200); T.holdSends(false);
  }],
  ['H2 H3 what the text buttons change', async () => {
    await fresh(); const s = await box('first line'); await tap('t-home');
    await dbl(letter(s, 'first', 1)); await dbl(letter(s, 'first', 1)); await wait(150); await press('Escape'); await wait(150); check('H3 Esc leaves the box selected', !!S().sel && !S().editing);
    await tap('bold'); await wait(150); check('H3 then Bold is for the whole box', live(s).text.paras[0].runs.every((r) => r.bold), live(s).text.paras[0].runs.map((r) => [r.text, !!r.bold]));
    const r = await make({ kind: 'picture', shape_type: 75, x: 100, y: 300, w: 80, h: 60, line: { color: '#000000', width: 1 } }); await pick(r); check('H2 grey where there are no words', $('bold').disabled && $('font').disabled && $('al').disabled, [$('bold').disabled, $('font').disabled]);
    const w = await art('Hello', 100, 420); await pick(w); await wait(100); check('H2 WordArt: font, bold and italic can be used', !$('font').disabled && !$('bold').disabled && !$('italic').disabled && $('underline').disabled, [$('font').disabled, $('bold').disabled, $('underline').disabled]);
    check('H2 and its font is shown', $('font').value === 'Arial', $('font').value); await tap('t-home'); if (!$('bold').disabled) await tap('bold'); await wait(150); check('H2 Bold makes WordArt bold', !!live(w).wordart.bold, live(w).wordart);
    if (!$('font').disabled) { await fill('font', 'Georgia'); await wait(150); } check('H2 and the font changes', live(w).wordart.font === 'Georgia', live(w).wordart.font);
  }],
  ['H18 Select all while typing', async () => {
    await fresh(); const s = await box('all of this'); await box('another', 100, 300); await tap('t-home'); await click(letter(s, 'this', 1)); await click(letter(s, 'this', 1)); await wait(100);
    await tap('selall'); await wait(150); check('H18 selects the text being typed', S().editing && selText().trim() === 'all of this', [S().editing, selText()]);
    await tap('selall'); await wait(150); check('H18 a second time, the page', !S().editing && S().sel && S().sel.shapes.length === 2, S().sel && S().sel.shapes.length);
  }],
  ['H20 an arrow key held down', async () => {
    await fresh(); const s = await box('move'); await pick(s); const x = live(s).x, u = S().undo;
    const key = (type, more) => aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type, key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 }, more) });
    $('view').focus(); key('rawKeyDown'); for (let i = 0; i < 9; i++) { key('rawKeyDown', { autoRepeat: true }); await wait(20); } key('keyUp'); await wait(250);
    check('H20 moves ten points', near(live(s).x, x + 10), live(s).x - x); check('H20 as one step', S().undo === u + 1, S().undo - u);
    await press('z', CTRL); await wait(200); check('H20 Undo takes it all back', near(live(s).x, x), live(s).x - x);
    const u2 = S().undo; await press('ArrowRight'); await press('ArrowRight'); check('H20 two presses are two steps', S().undo === u2 + 2, S().undo - u2);
  }],
  ['H21 Undo after Replace all', async () => {
    await fresh(); const s = await box('cat and cat'); T.showFind(true); await wait(150); $('findq').value = 'cat'; $('findq').dispatchEvent(new Event('input')); $('findr').value = 'dog'; await click(mid($('replall'))); await wait(300);
    check('H21 replaced', text(s) === 'dog and dog', text(s)); await press('z', CTRL); await wait(300); check('H21 Ctrl+Z takes it back', text(s) === 'cat and cat', text(s)); T.hideFind(); await wait(100);
  }],
  ['H22 sizes and spaces', async () => {
    await fresh(); const s = await box('size'); await pick(s); await tap('t-home'); await fill('size', '10.3'); check('H22 a size to a tenth', live(s).text.paras[0].runs[0].size === 10.3, live(s).text.paras[0].runs[0].size);
    hush(); await fill('size', '5000'); check('H22 too big says so', live(s).text.paras[0].runs[0].size === 10.3 && /999/.test(note()), note());
    await tap('spbtn'); await wait(150); const e = $('spafter'); await click(mid(e)); e.select(); await type('lots'); await press('Enter'); await wait(150); check('H22 what is no space is put back', /^\d/.test($('spafter').value), $('spafter').value); await press('Escape');
  }],
  ['T5 rows and columns', async () => {
    await fresh(); const s = await table(3, 3); await pick(s); await tap('t-table'); await tap('rowbelow'); await wait(200); check('T5 one row for a selected table', live(s).table.rows.length === 4, live(s).table.rows.length);
    await tap('colright'); await wait(200); check('T5 and one column', live(s).table.cols.length === 4, live(s).table.cols.length);
    await cells(s, [1, 1], [1, 1]); await tap('rowbelow'); await wait(200); const n = live(s).table.rows.length; await tap('undo'); await wait(250);
    check('T5 after Undo the cell is still marked', !!S().cellSel && S().cellSel.r0 === 1, S().cellSel && S().cellSel.r0); if (!S().cellSel) await cells(s, [1, 1], [1, 1]);
    await tap('rowbelow'); await wait(200); check('T5 so again adds one', live(s).table.rows.length === n, [live(s).table.rows.length, n]);
    await cells(s, [1, 1], [1, 1]); await tap('delrows'); await wait(200); check('T5 deleting a row leaves a cell marked', !!S().cellSel && S().cellSel.r0 === 1, !!S().cellSel); await tap('delrows'); await wait(200); check('T5 so the next can go', live(s).table.rows.length === n - 2, [live(s).table.rows.length, n]);
  }],
  ['T1 a plain table', async () => {
    await fresh(); const s = await table(3, 2); await pick(s); T.setTableStyle({ head: '#1f4e79' }); await wait(150); check('white on dark', cell(s, 0, 0).paras[0].runs[0].color === '#ffffff'); await tap('t-table'); await tap('tblplain'); await wait(200);
    check('T1 words can be read again', cell(s, 0, 0).paras[0].runs[0].color === '#000000' && !cell(s, 0, 0).paras[0].runs[0].bold && !cell(s, 0, 0).fill, cell(s, 0, 0).paras[0].runs[0]);
  }],
  ['I12 a long table', async () => {
    await fresh(); hush(); T.addTable(40, 3); await wait(300); T.commitEdit(); const s = S().sel.shape, H = T.doc().height; check('I12 forty rows fit the page', s.y >= 0 && s.y + s.h <= H + 0.5, [s.y, s.h, H]);
    T.removeSelected(); hush(); T.addTable(60, 3); await wait(300); T.commitEdit(); const q = S().sel.shape; check('I12 sixty: they fit, or it says why not', q.y + q.h <= H + 0.5 || /fit/i.test(note()), [q.h, note()]);
  }],
  ['T18 T19 what the Table tab shows', async () => {
    await fresh(); const s = await table(2, 2); await cells(s, [0, 0], [0, 0]); await tap('t-table'); check('T19 no lines between, for one cell', $('bin').disabled);
    live(s).table.cells[0].valign = 'middle'; live(s).table.cells[1].valign = 'top'; T.select(page(), null); await pick(s); T.syncToolbar(); await wait(100); check('T18 no alignment shown when they differ', !$('cvt').classList.contains('on') && !$('cvm').classList.contains('on'));
    check('T18 no fill is shown as none', $('cellfill').closest('.swatch').classList.contains('none'), $('cellfill').closest('.swatch').className);
  }],
  ['T20 a locked table', async () => {
    await fresh(); const s = await table(2, 2); T.lockObject(live(s), true); await pick(s); const w = live(s).table.cols[0], r = td(s, 0, 0).getBoundingClientRect(); hush();
    await drag([r.right, r.top + r.height / 2], [r.right + 40, r.top + r.height / 2]); await wait(200); check('T20 its lines stay', near(live(s).table.cols[0], w) && /locked/i.test(note()), [live(s).table.cols[0], w, note()]); T.lockObject(live(s), false);
  }],
  ['I2 where symbols, dates and numbers go', async () => {
    await fresh(); const s = await table(3, 3); await cells(s, [1, 1], [1, 1]); T.insertSymbol('©'); await wait(200); T.commitEdit(); check('I2 a symbol goes in the selected cell', said(s, 1, 1) === 'r1c1©' && said(s, 0, 0) === 'r0c0', [said(s, 1, 1), said(s, 0, 0)]);
    const n = shapes().length; await cells(s, [2, 2], [2, 2]); T.insertDate('yyyy', false); await wait(200); T.commitEdit(); check('I2 so does a date', shapes().length === n && said(s, 2, 2).length > 4, [shapes().length - n, said(s, 2, 2)]);
    const r = await make({ kind: 'shape', shape_type: 1, x: 100, y: 400, w: 150, h: 60, line: { color: '#000000', width: 1 }, text: T.newTextBody('in a shape') }); await pick(r); T.insertDate('yyyy', false); await wait(200); T.commitEdit(); check('I2 and into a shape with words', /in a shape.+/.test(text(r)) && shapes().length === n + 1, [text(r), shapes().length - n]);
  }],
  ['H23 P10 F19 what is said', async () => {
    await fresh(); T.forgetClip(); hush(); await T.pasteButton(true); await wait(250); check('H23 no words to paste: it says so', /no words/i.test(note()), note());
    hush(); await T.pasteButton(); await wait(400); check('H23 nothing to paste: it says so', /nothing to paste/i.test(note()), note()); hush();
    T.setPageNumber('bc'); await wait(200); T.setMasterMode(false); const f = T.findHeaderFooter(page(), 'footer'); f.text.paras[0].runs.unshift(Object.assign({}, f.text.paras[0].runs[0], { text: 'School news ', field: undefined })); T.rerender(page()); await wait(100);
    await press('F7'); await until(() => $('spmsg').textContent || !$('spword') || !$('spskipall').disabled, 8000);
    for (let i = 0; i < 300 && !/finished/.test($('spmsg').textContent); i++) { $('spskipall').click(); await wait(25); }
    check('P10 the check says the footer was not looked at', /finished/.test($('spmsg').textContent) && /master page/.test($('spmsg').textContent), $('spmsg').textContent); if (!$('spdone').hidden) $('spdone').click(); await wait(100); T.setPageNumber(null); await wait(150);
    check('F19 the tab is called by its name', !/[^n] > Add page/.test($('fp-print').textContent), $('fp-print').textContent.match(/.{20}Add page/));
  }],
  ['the rest of the row', async () => {
    T.holdSends(false); check('nothing open', document.querySelectorAll('.pop:not([hidden])').length === 0);
  }],
]);
