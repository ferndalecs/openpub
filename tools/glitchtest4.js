// with: realinput.js
// Glitches found by the scan of 0.4.22: pages out of sight, tools, the wheel, menus and colours.
//   tools\suites.ps1 glitchtest4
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
suite([
  ['the last page stays the one chosen (#28)', async () => {
    const z = $('zoom').value; await clear(6); T.setZoom('0.33'); await wait(300); T.goTo(5); await wait(300); check('going to it', page() === 5, page());
    T.goTo(0); await wait(300); T.doc().pages.forEach((p, i) => { p.shapes.push(Object.assign({}, { kind: 'shape', shape_type: 1, x: 50, y: 50, w: 50, h: 50, seq: 880000 + i })); }); T.build(); await wait(250);
    const th = () => [...document.querySelectorAll('.thumb')]; th()[5].scrollIntoView({ block: 'nearest' }); await wait(80); await click(mid(th()[5]), { right: true }); await wait(250); const b = [...document.querySelectorAll('#ctxmenu button')].find((x) => /Delete this page/.test(x.textContent)); check('its menu', !!b); if (b) await click(mid(b)); await wait(300);
    check('Delete takes away the page that was clicked', T.doc().pages.length === 5 && !T.doc().pages.some((p) => p.shapes.some((x) => x.seq === 880005)), T.doc().pages.map((p) => p.shapes.map((x) => x.seq)));
    await click(mid(th()[4])); await wait(300); const s = await star(200, 200); check('what is put in goes on the page clicked in the list', S().sel.page === 4, S().sel.page);
    await wheel(-3000); check('scrolling still turns the pages', page() === 0, page()); T.setZoom(z || 'fit-width'); await wait(250);
  }],
  ['keys on something out of sight (#29)', async () => {
    await clear(3); const s = await star(100, 100); await wheel(9000); await wheel(9000); check('scrolled away', page() > 0, page());
    await press('ArrowDown'); await wait(250); const a = on1(0, s); check('an arrow key only shows it', a.y === 100 && page() === 0, [a.y, page()]); await press('ArrowDown'); await wait(100); check('the next one moves it', on1(0, s).y > 100, on1(0, s).y);
    await wheel(9000); await wheel(9000); await press('Delete'); await wait(250); check('Delete only shows it', !!on1(0, s) && page() === 0); await press('Delete'); await wait(150); check('the next takes it away', !on1(0, s));
    const t = await box(['Words']); await wheel(9000); await wheel(9000); await press('q'); await wait(250); check('a letter shows it and is typed', S().editing && page() === 0, [S().editing, page()]); await press('Escape'); check('at the end', /Wordsq/.test(words(on1(0, t).text)), words(on1(0, t).text));
  }],
  ['Insert > Picture on the page being looked at (#30)', async () => {
    await clear(3); T.addShape({ kind: 'picture', shape_type: 75, x: 80, y: 80, w: 200, h: 150, placeholder: true }, false); await wait(100); const f = S().sel.shape; await wheel(9000); await wheel(9000); const p = page();
    T.picturesAdded([{ index: 0, w: 100, h: 80 }]); await wait(200); check('it goes there', T.doc().pages[p].shapes.length === 1 && on1(0, f).placeholder && on1(0, f).image == null, [p, T.doc().pages.map((x) => x.shapes.length)]);
    T.goTo(0); await wait(200); T.select(0, on1(0, f)); T.picturesAdded([{ index: 0, w: 100, h: 80 }]); await wait(200); check('a frame that is seen is still filled', on1(0, f).image === 0, on1(0, f));
  }],
  ['Undo stays where the work is (#31)', async () => {
    await clear(2); T.setZoom('1.5'); await wait(250); const a = await box([{ t: 'Some words to carry on. '.repeat(40) }], { x: 60, y: 600, w: 200, h: 100 }); T.armLink(); check('linked to the next page', !T.linkTo(1, null, { x: 60, y: 60 })); await wait(250); T.commitEdit(); T.goTo(0); await wait(100); T.select(0, live(a)); await wheel(600); const v = $('view'), top = v.scrollTop; check('scrolled down', top > 200, top);
    T.format({ bold: true }); await wait(150); await press('z', CTRL); await wait(300); check('Undo leaves the page where it was', near(v.scrollTop, top, 3), [top, v.scrollTop]); check('and undoes', !live(a).text.paras[0].runs[0].bold); await press('y', CTRL); await wait(300); check('so does Redo', near(v.scrollTop, top, 3) && live(a).text.paras[0].runs[0].bold, [top, v.scrollTop]); T.setZoom('fit-width'); await wait(200);
  }],
  ['a tool is put down when something else goes in (#32)', async () => {
    await clear(1); T.armTool('text'); check('the tool', !!T.tool()); T.addTable(3, 3); await wait(200); check('a table puts it down', !T.tool()); T.commitEdit(); const n = shapes().length, t = shapes()[0]; await click(mid(el(t).querySelectorAll('td')[1])); await wait(150); check('a click goes in the cell', shapes().length === n && S().editing, [n, shapes().length, S().editing]); T.commitEdit(); T.select(page(), live(t));
    T.copySel(false); T.armTool('text'); T.pasteClip(); await wait(100); check('pasting too', !T.tool()); T.cancelTool(); T.forgetClip();
  }],
  ['the wheel and keys in the middle of a drag (#33)', async () => {
    await clear(3); const z = T.sheets()[0].el.getBoundingClientRect().width, s = await star(100, 100), c = mid(el(s)), b = at(300, 300);
    await drag(c, b, 0, async () => { await wheel(-120, CTRL); await press('PageDown'); await press('Delete'); await wait(80); }); await wait(200);
    check('no zoom and no other page', near(T.sheets()[0].el.getBoundingClientRect().width, z, 1) && page() === 0, [z, T.sheets()[0].el.getBoundingClientRect().width, page()]); const q = on1(0, s); check('it is put under the mouse', q && near(q.x + 60, 300, 8) && near(q.y + 60, 300, 8), q && [q.x, q.y]); check('and it is drawn', !!T.shapeEl(0, q)); await wheel(-120, CTRL); check('afterwards the wheel zooms', T.sheets()[0].el.getBoundingClientRect().width > z + 5); T.setZoom('fit-width'); await wait(200);
  }],
  ['the colours with the keyboard (#34)', async () => {
    await clear(1); const s = await box(['Some words here']); await cursor(s, 'words', 2); await press('a', CTRL); await wait(60); const mk = () => $('swatchpop').querySelector('.on, [aria-selected="true"], .mark'), open = () => !$('swatchpop').hidden;
    await home(); const c = $('color'); c.click(); await wait(150); check('it opens with one marked', open() && !!mk()); const first = mk(); await press('ArrowRight'); check('an arrow moves', mk() && mk() !== first); await press('ArrowDown'); const want = mk() && /#[0-9a-f]{6}/i.exec(mk().title); await press('Enter'); await wait(150);
    check('Enter chooses it', !open() && want && ps(s).length === 1 && T.docJsonLive().includes('"color":"' + want[0]), [open(), want && want[0], ps(s)[0].runs[0].color]); check('the typing goes on', S().editing); c.click(); await wait(100); await press('Escape'); check('Esc closes only the colours', !open() && S().editing); await press('Escape');
    T.select(page(), live(s)); c.click(); await wait(100); const n = shapes().length, y = live(s).y; await press('ArrowDown'); await press(' '); await wait(120); check('with a box selected: it is not moved', live(s).y === y && shapes().length === n && !open(), [y, live(s).y]);
  }],
  ['Esc in a menu\u2019s box (#36)', async () => {
    await clear(1); const s = await box(['Some words here']); await cursor(s, 'words', 2); const was = ps(s)[0].before || 0; await menu('spbtn', 'sppop'); const b = $('spbefore'); b.scrollIntoView({ block: 'nearest' }); await wait(40); await click(mid(b)); await press('a', CTRL); await type('40'); await press('Escape'); await wait(150);
    check('leaves the paragraph as it was', (JSON.parse(T.docJsonLive()).pages[0].shapes.find((x) => x.seq === s.seq).text.paras[0].before || 0) === was, ps(s)[0].before); check('the menu is closed', $('sppop').hidden); await menu('spbtn', 'sppop'); check('and the box shows it again', b.value !== '40', b.value); await click(mid(b)); await press('a', CTRL); await type('20'); await press('Enter'); await wait(120); await press('Escape'); await press('Escape'); check('Enter still sets it', near(ps(s)[0].before, 20, 0.1), ps(s)[0].before);
  }],
  ['a new page after one with its own margins (#27)', async () => {
    await clear(2); const d = T.doc(); d.pages[1].layout = { left: 90, right: 90, top: 90, bottom: 90, columns: 3, gap: 12 }; T.goTo(1); await wait(150); T.addPage(); await wait(200); check('has them too', T.layoutOf(2).left === 90 && T.layoutOf(2).columns === 3, T.layoutOf(2)); T.goTo(1); T.insertPages(2, true); await wait(200); check('pages put before it too', T.layoutOf(1).columns === 3 && T.layoutOf(2).columns === 3, [T.layoutOf(1), T.layoutOf(2)]); check('and the first page has not', T.layoutOf(0).columns !== 3);
  }],
  ['dragging over cells from the one being typed in', async () => {
    await clear(1); T.addTable(4, 4); await wait(200); await press('Escape'); const t = S().sel.shape, td = (n) => el(t).querySelectorAll('td')[n], cs = () => { const c = S().cellSel; return c && [c.r0, c.c0, c.r1, c.c1].join(); };
    await click(mid(td(5))); check('a click puts the cursor in a cell', S().editing); await said('Word'); const at0 = [live(t).x, live(t).y]; await drag(mid(td(5)), mid(td(14))); check('on over others: they are selected', !S().editing && cs() === '1,1,3,2', cs()); check('the word is kept and the table is where it was', words(live(t).table.cells[5]) === 'Word' && live(t).x === at0[0] && live(t).y === at0[1], words(live(t).table.cells[5]));
    T.setCellFill ? 0 : 0; await tap('t-table'); await tap('merge'); await wait(150); check('and can be merged', live(t).table.cells.some((c) => c.r0 === 1 && c.r1 === 3 && c.c0 === 1 && c.c1 === 2)); await press('z', CTRL); await wait(150);
    await click(mid(td(5))); const l = letter(live(t), 'Word', 0), r = letter(live(t), 'Word', 3); await drag(l, r); check('inside the cell it still selects letters', S().editing && String(getSelection()).length >= 2, String(getSelection())); await press('Escape');
  }],
]);
