// with: realinput.js
// Every control does its job (0.4.12), part 3: what the review of parts 1 and 2 found.
//   tools\suites.ps1 controltest3
const fresh = async () => { T.commitEdit(); T.addPage(); await wait(250); };
const make = async (s) => { T.addShape(s); await wait(150); const x = S().sel.shape; T.select(page(), null); await wait(60); return x; };
const box = (text, x, y, w, h) => make({ kind: 'text', shape_type: 202, x: x || 100, y: y || 100, w: w || 240, h: h || 60, text: T.newTextBody(text) });
const rect = (x, y, w, h, more) => make(Object.assign({ kind: 'shape', shape_type: 1, x, y, w, h, line: { color: '#000000', width: 1 } }, more));
const line = (x, y, w, h, more) => make(Object.assign({ kind: 'line', shape_type: 20, x, y, w, h, line: { color: '#000000', width: 2 } }, more));
const pick = async (s) => { T.select(page(), live(s)); await wait(80); };
const text = (s) => words(live(s).text), note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const photo = async (x, y, w, h, c) => { const got = await T.addImages([png(200, 100, c || '#cc3333')]); await wait(100); const at = got && got[0]; const s = await make({ kind: 'picture', shape_type: 75, x, y, w, h, image: at && at.index != null ? at.index : at }); await wait(200); return s; };
const drawn = (s) => { const r = el(s).getBoundingClientRect(), g = T.sheets()[page()].el.getBoundingClientRect(), k = g.width / T.doc().width; return { x: (r.left - g.left) / k, y: (r.top - g.top) / k, w: r.width / k, h: r.height / k }; };
const ends = (s) => { const n = el(s).querySelector('line,path'), m = n.getScreenCTM(), l = n.getTotalLength(), g = T.sheets()[page()].el.getBoundingClientRect(), k = g.width / T.doc().width; return [0, l].map((d) => { const p = n.getPointAtLength(d).matrixTransform(m); return [(p.x - g.left) / k, (p.y - g.top) / k]; }); };
const table = async (r, c) => { T.addTable(r, c); await wait(250); T.commitEdit(); const s = S().sel.shape; for (const x of s.table.cells) x.paras[0].runs[0].text = 'r' + x.r0 + 'c' + x.c0; T.select(page(), null); T.rerender(page()); await wait(150); return s; };
const td = (s, r, c) => [...el(s).querySelectorAll('td')].find((t) => t.opCell && t.opCell.r0 === r && t.opCell.c0 === c);
const cell = (s, r, c) => live(s).table.cells.find((x) => x.r0 === r && x.c0 === c), said = (s, r, c) => cell(s, r, c).paras.map((p) => p.runs.map((x) => x.text).join('')).join('/');
const cells = async (s, a, b) => { await pick(s); T.selectCells(...a, ...b); await wait(120); };
const ctx = async (name) => { const b = [...document.querySelectorAll('#ctxmenu button')].find((x) => x.textContent.startsWith(name)); if (!b) return false; await click(mid(b)); await wait(200); return true; };
const there = (s) => shapes().some((x) => x.seq === s.seq);
suite([
  ['1 5 saving and typing on', async () => {
    await fresh(); const s = await box('typing here'); await click(letter(s, 'here', 1)); await click(letter(s, 'here', 1)); await wait(80); T.holdSends(true); await press('s', CTRL); await type('Q'); await wait(80);
    OpenPubApp.saved('a.opub'); check('1 words typed while the file was written are not saved', S().dirty); T.commitEdit(); await press('s', CTRL); OpenPubApp.saved('a.opub'); check('1 a save with nothing typed after it is', !S().dirty);
    const w = await make({ kind: 'shape', shape_type: 136, x: 100, y: 300, w: 240, h: 60, fill: { color: '#1f4e79', opacity: 1 }, wordart: { text: 'Big Sale', font: 'Arial', size: 36 } }); T.holdSends(true); T.editWordArt(page(), live(w)); await wait(150); let ta = document.activeElement; ta.setSelectionRange(3, 8); await press('s', CTRL); check('5 Ctrl+S in WordArt saves', T.sent().join() === 'save', T.sent()); ta = document.activeElement; check('5 and the typing goes on', ta.tagName === 'TEXTAREA' && ta.selectionStart === 3, ta.tagName);
    await tap('t-home'); ta = document.activeElement; if (ta.tagName === 'TEXTAREA') ta.setSelectionRange(3, 8); await tap('del'); await wait(200); T.endWordArt(); check('6 Delete takes the selected letters of WordArt', there(w) && live(w).wordart.text.trim() === 'Big', there(w) && live(w).wordart.text);
    T.holdSends(false);
  }],
  ['2 Delete held down in the page list', async () => {
    await fresh(); await fresh(); const n = T.doc().pages.length; T.select(page(), null); await click(mid(document.querySelectorAll('.thumb')[page()])); await wait(200);
    const go = (repeat) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', repeat, bubbles: true, cancelable: true })); go(false); await wait(200); go(true); await wait(150); go(true); await wait(150);
    check('2 one press takes one page', T.doc().pages.length === n - 1, [n, T.doc().pages.length]); hush();
  }],
  ['3 Help and back while typing', async () => {
    await fresh(); const s = await box('typing here'); await click(letter(s, 'here', 1)); await click(letter(s, 'here', 1)); await wait(80); await press('F1'); await wait(250); await press('Escape'); await wait(250);
    check('3 the typing goes on after Help', S().editing); await press('Backspace'); await wait(100); T.commitEdit(); check('3 Backspace takes a letter, not the box', there(s) && text(s).length === 10, there(s) && text(s));
  }],
  ['4 7 8 11 15 spaces and cells', async () => {
    await fresh(); const b = await box('a line'); await pick(b); await tap('t-home'); live(b).text.paras[0].before = 12; T.rerender(page()); await click(mid($('spbtn'))); await wait(150); await fill('spbefore', '6 points'); await wait(150); check('4 words in Space before change nothing', live(b).text.paras[0].before === 12, live(b).text.paras[0].before); await press('Escape'); await wait(100);
    const s = await table(3, 3); await cells(s, [0, 0], [0, 0]); const r = td(s, 2, 2).getBoundingClientRect(); await click([r.left + r.width / 2, r.top + r.height / 2], { right: true }); await wait(200); await ctx('Empty the cells'); check('8 the cell that was right-clicked', said(s, 2, 2) === '' && said(s, 0, 0) === 'r0c0', [said(s, 2, 2), said(s, 0, 0)]);
    await cells(s, [0, 0], [1, 1]); T.copySel(false); await pick(s); T.select(page(), null); await pick(s); const q = td(s, 1, 1).getBoundingClientRect(); await click([q.left + q.width / 2, q.top + q.height / 2]); await wait(200); check('typing in the cell', S().editing);
    hush(); await T.pasteButton(); await wait(300); T.commitEdit(); check('11 cells pasted with the cursor in a cell go in from there', said(s, 1, 1) === 'r0c0' && said(s, 1, 2) === 'r0c1' && said(s, 2, 1) === 'r1c0', [said(s, 1, 1), said(s, 1, 2), said(s, 2, 1)]);
    await cells(s, [2, 2], [2, 2]); hush(); await T.pasteButton(); await wait(300); check('15 what has no room is told', /no room/.test(note()), note()); hush();
    await pick(s); const z = td(s, 0, 2).getBoundingClientRect(); await click([z.left + z.width / 2, z.top + z.height / 2]); await wait(150); await tap('t-home'); await tap('del'); await wait(100); check('7 the note is about the table', /table, press Esc twice/.test(note()), note()); hush(); await press('Escape'); await press('Escape'); await press('Delete'); await wait(150); check('7 and what it says works', !there(s));
  }],
  ['9 14 new tables', async () => {
    await fresh(); T.setZoom('2'); await wait(400); const v = document.getElementById('view'); v.scrollTop += 0; const sh = T.sheets()[page()].el.getBoundingClientRect(); v.scrollTop += sh.bottom - v.getBoundingClientRect().bottom; await wait(200);
    T.addTable(8, 3); await wait(300); T.commitEdit(); const s = S().sel.shape; check('9 a new table is put where the page is seen', live(s).y > T.doc().height / 3, live(s).y); T.setZoom('fit-page'); await wait(400);
    hush(); T.addTable(3, 40); await wait(300); T.commitEdit(); check('14 the most columns there can be are told', /at most 60 rows and 30 columns/.test(note()), note()); hush();
  }],
  ['10 13 pictures', async () => {
    await fresh(); const s = await photo(100, 100, 200, 100); live(s).lum_bright = 0.2; T.rerender(page()); await pick(s); await tap('t-picture'); await fill('piccon', '-100'); await wait(200); check('13 no contrast at all is flat grey', live(s).lum_contrast > 0 && live(s).lum_contrast < 0.01 && $('piccon').value === '-100', [live(s).lum_contrast, $('piccon').value]);
  }],
  ['16 17 19 20 a page size and back', async () => {
    await fresh(); await fresh(); const W = T.doc().width, H = T.doc().height, wide = Math.max(W, H), tall = Math.min(W, H); T.setPageSize(tall, wide); await wait(400);
    const a = await box('low one', 60, wide - 120), c = await rect(80, wide - 200, 100, 60), hi = await box('high one', 60, 60); const order = shapes().map((x) => x.seq).join(); T.goTo(page() - 1); await wait(200); const d = await box('low two', 60, wide - 120); const p1 = page();
    const all = () => JSON.stringify(T.doc().pages.map((p) => p.shapes.map((x) => [x.seq, Math.round(x.x), Math.round(x.y), Math.round(x.w), Math.round(x.h)])));
    const was = all(); T.setPageSize(wide, tall); await wait(500); const parked = [...document.querySelectorAll('.sheet.park')].map((x) => x.textContent.replace(/\u00ad/g, '')).join(' '); check('16 low things are beside the wide page', /low one/.test(parked) && /low two/.test(parked), parked.slice(0, 80));
    const bx = [-100, -101].flatMap((i) => (T.doc().pages[i] || { shapes: [] }).shapes).filter((x) => [a.seq, d.seq].includes(x.seq)); check('19 not one on the other', bx.length === 2 && (bx[0].x + bx[0].w <= bx[1].x || bx[1].x + bx[1].w <= bx[0].x || bx[0].y + bx[0].h <= bx[1].y || bx[1].y + bx[1].h <= bx[0].y), bx.map((x) => [x.x, x.y, x.w, x.h]));
    T.setPageSize(420, 595); await wait(400); T.setPageSize(298, 420); await wait(400); T.setPageSize(tall, wide); await wait(500); check('16 and back in their places, in order, when it is as it was', all() === was && shapes(p1 + 1).length >= 0, all() === was ? '' : [was.slice(0, 300), all().slice(0, 300)]);
    T.setPageSize(W, H); await wait(300);
  }],
  ['17 20 the master page and a size', async () => {
    await fresh(); const W = T.doc().width, H = T.doc().height; T.setPageNumber('bc'); await wait(200); T.setMasterMode(true); await wait(200); T.addShape({ kind: 'shape', shape_type: 1, x: W - 110, y: H - 90, w: 80, h: 60, line: { color: '#000000', width: 1 } }); await wait(200); const logo = S().sel.shape.seq; const f = T.findHeaderFooter(page(), 'footer'); f.w = 150; T.setMasterMode(false); await wait(200);
    T.setMasterMode(true); T.addShape({ kind: 'shape', shape_type: 1, x: 0, y: 0, w: W, h: H, fill: { color: '#eef6ff', opacity: 1 } }); await wait(150); const bg = S().sel.shape.seq; T.addShape({ kind: 'shape', shape_type: 1, x: W / 2 - 50, y: H / 2 - 50, w: 100, h: 100, line: { color: '#000000', width: 1 } }); await wait(150); const crest = S().sel.shape.seq; T.setMasterMode(false); await wait(150);
    const mids = () => [bg, crest].map((q) => shapes().find((s) => s.seq === q)).map((s) => [s.x, s.y].map(Math.round).join()).join(' '), mid0 = mids();
    const m = () => shapes().find((s) => s.seq === logo), ft = () => T.findHeaderFooter(page(), 'footer'), was = [m().x, m().y, ft().x, ft().y, ft().w].map(Math.round).join(); T.setPageSize(H, W); await wait(400); check('17 the logo stays in its corner', m().x + m().w <= H && m().y + m().h <= W && m().y > W - 120, [m().x, m().y]); check('20 a narrow footer keeps its width', near(ft().w, 150, 0.5), ft().w);
    T.setPageSize(W, H); await wait(400); check('17 20 and all is as it was after going back', [m().x, m().y, ft().x, ft().y, ft().w].map(Math.round).join() === was, [was, [m().x, m().y, ft().x, ft().y, ft().w].map(Math.round).join()]); check('17 a background and a crest in the middle too', mids() === mid0, [mid0, mids()]); T.setPageSize(420, 595); await wait(300); T.setPageSize(H, W); await wait(300); T.setPageSize(W, H); await wait(300); check('17 20 over three sizes too', mids() === mid0 && [m().x, m().y, ft().x, ft().y, ft().w].map(Math.round).join() === was, [mid0, mids(), was]);
    T.setMasterMode(true); for (const q of [bg, crest, logo]) { T.select(page(), shapes().find((s) => s.seq === q)); T.removeSelected(); } T.setMasterMode(false); T.setPageNumber(null); await wait(200);
  }],
  ['22 an arrow key right across the page', async () => {
    await fresh(); const s = await box('goes over', 5, 200, 60, 30); await pick(s); T.setGeom('x', -80); await wait(300); check('it is beside the page', S().sel.page < 0, S().sel.page); const n = Math.ceil((T.doc().width + 200) / 10); T.nudge(10, 0, false); for (let i = 0; i < n; i++) T.nudge(10, 0, true); await wait(200); check('22 it is beside the page again at the other side', S().sel.page < 0 && S().sel.shape.x > T.doc().width, [S().sel.page, S().sel.shape.x]);
  }],
  ['24 covers of merged copies', async () => {
    await fresh(); T.setPageNumber('bc'); await wait(200); T.setMasterMode(false); const d = T.doc(); T.mail.list = { fields: ['Name'], rows: [['Ann'], ['Bo'], ['Cy']] }; const h = d.hide_first_number; d.hide_first_number = true; const n = d.pages.length, out = T.mergedPages(false);
    const has = out[n].shapes.some((x) => x.from_master), id = out[n].master; check('24 the later covers have a master page of their own', !has || (id !== out[1].master && id === out[2 * n].master && out.covers === id), [has, id, out[1].master, out[2 * n].master]);
    d.hide_first_number = h; T.mail.list = null; T.setPageNumber(null); await wait(150);
  }],
  ['25 26 small pages on big paper', async () => {
    const d = T.doc(), W = d.width, H = d.height; d.width = 297.64; d.height = 419.53; const u = T.sheetsPlan('a4'), f = T.sheetsPlan('a4', true); check('25 four postcards fill an A4', u.cols * u.rows === 2 && u.more === 4 && f.cols * f.rows === 4, [u, f]);
    d.width = 419.53; d.height = 595.28; await click(mid($('filebtn'))); await wait(150); await click(mid(document.querySelector('#filenav [data-pane="print"]'))); await wait(150); $('sheetsbox').hidden = false; $('sheetspaper').dispatchEvent(new Event('change')); check('26 it says when there is no room for cutting marks', /cut between the pages/.test($('sheetsinfo').textContent), $('sheetsinfo').textContent); $('sheetsbox').hidden = true; d.width = W; d.height = H; await press('Escape'); await wait(150);
  }],
  ['18 the check and a group on the master page', async () => {
    await fresh(); T.setPageNumber('bc'); await wait(150); T.setMasterMode(true); await wait(150); T.addShape({ kind: 'group', shape_type: 0, x: 100, y: 100, w: 200, h: 60, children: [{ kind: 'text', shape_type: 202, seq: 990001, x: 100, y: 100, w: 200, h: 30, text: T.newTextBody('words'), link: 'page:99999' }, { kind: 'shape', shape_type: 1, seq: 990002, x: 100, y: 130, w: 200, h: 30, line: { color: '#000000', width: 1 } }] }); await wait(200); const g = S().sel.shape.seq; for (const c of S().sel.shape.children) delete c.from_master; T.setMasterMode(false); await wait(150);
    const list = await T.checkPublication(), it = list.filter((f) => f.shape && f.shape.seq === 990001 && /link/i.test(f.what + f.detail)); check('18 found once, as on the master page', it.length === 1 && it[0].master, it.map((f) => [f.page, f.what, f.master])); if (it[0]) { T.showFound(it[0]); await wait(250); } check('18 Show opens the master page', S().masterMode && S().sel && S().sel.shape.seq === 990001 && T.selection().inside.seq === g, [S().masterMode]); T.select(page(), T.selection().inside); T.removeSelected(); T.setMasterMode(false); T.setPageNumber(null); await wait(150);
  }],
]);
