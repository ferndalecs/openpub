// with: realinput.js
// Drawing, moving and changing objects with a real mouse and real keys (0.3.87): suites.ps1 realobj
const last = () => shapes()[shapes().length - 1];
const handle = (h) => { const b = [...document.querySelectorAll('.selbox .h')].find((x) => x.dataset.h === h); return b ? mid(b) : null; };
const by = (p, dx, dy) => [p[0] + dx, p[1] + dy];
const boxOf = (s) => [s.x, s.y, s.w, s.h].map((v) => Math.round(v));
const ctx = async (s, name) => {
  await click(mid(el(s)), { right: true });
  const b = [...document.querySelectorAll('#ctxmenu button')].find((x) => x.textContent.startsWith(name));
  if (!b || $('ctxmenu').hidden || reach(b) !== true) { check(`right-click > ${name}`, false, b ? reach(b) : 'not in the menu'); return; }
  await click(mid(b));
};
let r = null, e = null;
suite([
  ['drawing', async () => {
    await tap('shapesbtn'); await wait(100);
    const b = [...document.querySelectorAll('#shapepop button')].find((x) => x.title === 'Rectangle');
    check('Shapes opens its gallery, all of it in reach', reach(b) === true, reach(b));
    await click(mid(b)); await drag(at(100, 100), at(220, 180));
    r = last(); check('a rectangle where it was dragged', !!r && r.shape_type === 1 && near(r.x, 100, 6) && near(r.w, 120, 8) && near(r.h, 80, 8), r && boxOf(r));
    await tap('h-shapes'); await click(mid([...document.querySelectorAll('#shapepop button')].find((x) => x.title === 'Ellipse')));
    await drag(at(300, 100), at(380, 150), SHIFT);
    e = last(); check('with Shift, an ellipse is a circle', e !== r && near(e.w, e.h, 0.5), boxOf(e));
    await tap('h-shapes'); await click(mid([...document.querySelectorAll('#shapepop button')].find((x) => x.title === 'Line')));
    await drag(at(100, 250), at(300, 256), SHIFT);
    check('with Shift, a line is level', last().kind === 'line' && last().h < 0.5, boxOf(last()));
    await tap('h-shapes'); await click(mid([...document.querySelectorAll('#shapepop button')].find((x) => x.title === '5-point star')));
    await press('Escape'); const n = shapes().length;
    await drag(at(400, 400), at(450, 450)); check('Esc puts a drawing tool down', shapes().length === n);
  }],
  ['moving and sizing', async () => {
    await click(mid(el(r))); check('a click selects a shape', S().sel && S().sel.shape === r, S().sel && boxOf(S().sel.shape));
    const x = r.x, y = r.y;
    await drag(mid(el(r)), at(r.x + r.w / 2 + 60, r.y + r.h / 2 + 90));
    r = live(r); check('a drag moves it', near(r.x, x + 60, 8) && near(r.y, y + 90, 8), boxOf(r));
    let was = boxOf(r).join();
    await drag(mid(el(r)), at(400, 500), 0, async () => { await press('Escape'); });
    r = live(r); check('Esc in the middle of a drag leaves it where it was', boxOf(r).join() === was && !document.querySelector('.guide'), [boxOf(r), was]);
    await click(mid(el(r))); was = [r.x, r.y];
    await press('ArrowRight'); await press('ArrowDown', SHIFT);
    r = live(r); check('arrow keys move it (Shift: further)', r.x > was[0] && r.y > was[1] + 2, [boxOf(r), was]);
    const w = r.w, h = r.h, rx = r.x + r.w;
    await drag(handle('se'), by(handle('se'), 40, 30)); r = live(r);
    check('the corner handle sizes it', r.w > w + 10 && r.h > h + 10, boxOf(r));
    const right = r.x + r.w; await drag(handle('w'), by(handle('w'), -30, 0)); r = live(r);
    check('the left handle leaves the right side where it is', near(r.x + r.w, right, 0.6) && r.h > h, boxOf(r));
    const rot = handle('rot'), c = mid(el(r));
    await drag(rot, [c[0] + 100, c[1]], SHIFT); r = live(r);
    check('the round handle turns it, by 15 degrees with Shift', near(r.rotation, 90, 0.1), r.rotation);
    const k = [r.x + r.w / 2, r.y + r.h / 2];
    await tap('rot0'); r = live(r); check('No rotation puts it straight', !r.rotation && near(r.x + r.w / 2, k[0], 0.6), r.rotation);
    await fill('gw', '5'); r = live(r); check('a width typed in cm', near(r.w, 141.7, 0.3), r.w);
    check('and it is still selected', S().sel && live(S().sel.shape) === r);
    await tap('undo'); r = live(r); check('Undo takes the width back', !near(r.w, 141.7, 0.3)); await tap('redo'); r = live(r); check('Redo brings it again', near(r.w, 141.7, 0.3));
  }],
  ['copying with Ctrl', async () => {
    const n = shapes().length; await click(mid(el(r)));
    const x = r.x; await drag(mid(el(r)), by(mid(el(r)), 0, 150), CTRL);
    r = live(r); check('Ctrl+drag leaves the shape and makes a copy', shapes().length === n + 1 && near(r.x, x) && last().y > r.y + 60, [shapes().length, n]);
    check('the copy is what is selected', S().sel.shape === last());
    await click(mid(el(last())), { mods: CTRL }); check('Ctrl+click takes something out of the selection', !S().sel);
    await click(mid(el(last()))); await press('Delete'); check('Delete removes it', shapes().length === n);
    await click(mid(el(live(r)))); await press('d', CTRL); check('Ctrl+D makes a copy', shapes().length === n + 1);
    await press('z', CTRL); check('Ctrl+Z takes it back', shapes().length === n);
  }],
  ['several at once', async () => {
    r = live(r); e = live(e);
    await click(mid(el(r))); await click(mid(el(e)), { mods: SHIFT });
    check('Shift+click adds to the selection', S().sel.shapes.length === 2);
    await tap('group'); const g = S().sel.shape;
    check('Group', g.kind === 'group' && g.children.length === 2);
    await press('Escape'); await wait(400); await click(mid(el(g))); // (between its two members, perhaps nothing)
    if (!S().sel) await click(at(g.x + 6 + r.w / 2, r.y + r.h / 2));
    check('a click on a member selects the group', S().sel && live(S().sel.shape) === live(g));
    await tap('ungroup'); check('Ungroup', S().sel.shapes.length === 2);
    await press('Escape');
    await drag(at(20, 20), at(580, 480)); check('dragging a box round things selects them', S().sel && S().sel.shapes.length === 3, S().sel && S().sel.shapes.length);
    await click(at(550, 700)); check('a click on the empty page selects nothing', !S().sel);
    await press('a', CTRL); check('Ctrl+A selects everything', S().sel && S().sel.shapes.length === shapes().length, S().sel && S().sel.shapes.length);
    const y0 = shapes().map((s) => s.y); await drag(mid(el(live(e))), by(mid(el(live(e))), 0, 40));
    check('they move together', shapes().every((s, i) => s.y > y0[i] + 10));
    await tap('undo');
  }],
  ['colours and lines', async () => {
    r = live(r); await click(mid(el(r)));
    await tap('fill'); let sw = $('swatchpop').querySelectorAll('.sw button')[7];
    check('Fill opens the colours', !$('swatchpop').hidden && reach(sw) === true, reach(sw)); await click(mid(sw)); r = live(r);
    check('a fill colour', r.fill && !!JSON.stringify(r.fill).match(/#/), r.fill);
    await tap('linecolor'); sw = $('swatchpop').querySelectorAll('.sw button')[9]; await click(mid(sw)); r = live(r);
    check('a line colour', r.line && /^#/.test(r.line.color), r.line);
    const lw = [...$('linewidth').options].map((o) => o.value).filter((v) => +v >= 3)[0];
    await choose('linewidth', lw); r = live(r); check('a line width from its list', near(r.line.width, +lw, 0.01), [r.line, lw]);
    const da = [...$('dash').options].map((o) => o.value)[2]; await choose('dash', da); r = live(r); check('a dashed line', !!r.line.dash, r.line);
    await tap('nofill'); r = live(r); check('No fill', !r.fill || r.fill.kind === 'none', r.fill);
    await click(at(r.x + r.w / 2, r.y + r.h / 2)); // (through an unfilled shape there is only the page)
    await tap('undo'); r = live(r); check('Undo brings the fill back', !!r.fill);
    await tap('shadowbtn'); r = live(r); check('Shadow', !!r.shadow);
    await tap('linkbtn'); await wait(80); check('Link opens with its box in reach', reach($('linkurl')) === true, reach($('linkurl')));
    await tap('linkurl'); await type('example.com'); await press('Enter'); await wait(100); if (!live(r).link) await tap('linkset'); r = live(r);
    check('a link typed there', /example\.com/.test(r.link || ''), r.link);
    await press('Escape');
    await click(mid(el(r))); await type('Hi'); await press('Escape'); r = live(r);
    check('typing with a shape selected puts words in it', r.text && words(r.text) === 'Hi', r.text && words(r.text));
  }],
  ['the right-click menu', async () => {
    r = live(r); e = live(e);
    await ctx(r, 'Bring to front'); check('Bring to front', last().seq === r.seq);
    await ctx(r, 'Send to back'); check('Send to back', shapes()[0].seq === r.seq);
    await ctx(r, 'Lock in place'); r = live(r); check('Lock in place', r.locked);
    const x = r.x; await drag(mid(el(r)), by(mid(el(r)), 60, 0)); check('a locked shape stays put', near(live(r).x, x));
    await ctx(r, 'Unlock'); check('Unlock', !live(r).locked);
    const n = shapes().length; await ctx(e, 'Duplicate'); check('Duplicate', shapes().length === n + 1);
    await press('Delete'); check('and Delete takes the copy away', shapes().length === n);
    await click(at(550, 700), { right: true });
    const t = [...document.querySelectorAll('#ctxmenu button')].find((b) => b.textContent.startsWith('Add a text box')); await click(mid(t));
    check('right-click on the empty page: Add a text box here, ready to type in', S().editing && last().kind === 'text');
    await type('here'); await press('Escape'); check('typed', words(last().text) === 'here');
    await press('Delete');
  }],
  ['the Objects list', async () => {
    await tap('objbtn'); await wait(150);
    const row = (s) => $('objlist').querySelector(`li[data-seq="${s.seq}"]`);
    e = live(e); await click(mid(row(e).querySelector('.nm'))); check('a click on a name selects it', S().sel && live(S().sel.shape) === e);
    await click(mid(row(e).querySelector('[data-do="hide"]'))); check('the eye hides it', live(e).hidden === true);
    await click(mid(row(e).querySelector('[data-do="hide"]'))); check('and shows it', !live(e).hidden);
    await click(mid(row(e).querySelector('[data-do="lock"]'))); check('the padlock locks it', live(e).locked === true);
    await click(mid(row(e).querySelector('[data-do="lock"]')));
    await tap('objclose'); check('x closes the list', $('objpane').hidden);
  }],
  ['pictures', async () => {
    aid({ cmd: 'pastePicture', data: png(200, 100, '#3377aa') }); const n = shapes().length; await until(() => shapes().length > n);
    let p = last(); await wait(200);
    T.select(page(), p); T.setGeom('x', 60); T.setGeom('y', 520); await wait(80); p = live(p);
    const f = p.w / p.h; await drag(handle('se'), by(handle('se'), 60, 90)); p = live(p);
    check('a picture\'s corner keeps its proportions', p.h > 60 && near(p.w / p.h, f, 0.02), [boxOf(p), f]);
    const b = p.y + p.h, rt = p.x + p.w; await drag(handle('nw'), by(handle('nw'), 40, 5)); p = live(p);
    check('from the other corner too, that corner staying', near(p.w / p.h, f, 0.02) && near(p.y + p.h, b, 0.6) && near(p.x + p.w, rt, 0.6), [boxOf(p), b, rt]);
    await drag(handle('e'), by(handle('e'), 40, 0)); p = live(p); check('a side stretches it', p.w / p.h > f + 0.05, boxOf(p));
    await tap('crop'); await drag(handle('e'), by(handle('e'), -40, 0)); p = live(p);
    check('Crop, then a handle dragged in, cuts the picture', p.crop && p.crop[2] > 0.02, p.crop);
    await press('Escape'); check('Esc ends cropping', !S().cropMode); await tap('resetcrop');
    p = live(p); await tap('recbtn'); await wait(150); await click(mid(document.querySelector('#recpop [data-rec="gray"]'))); await wait(150);
    check('Recolour: black and white', live(p).gray === true, Object.keys(live(p)));
    await tap('recbtn'); await wait(150); await click(mid(document.querySelector('#recpop [data-rec="#704214"]'))); await wait(150);
    check('Recolour: sepia instead', !live(p).gray && live(p).recolor && live(p).recolor.color === '#704214', live(p).recolor);
    await press('z', CTRL); check('Undo goes back to black and white', live(p).gray === true && !live(p).recolor);
    await tap('recbtn'); await wait(150); await click(mid(document.getElementById('reccolor'))); await wait(200);
    const sw = [...document.querySelectorAll('#swatchpop .sw button')].find((b) => /^Colour #|\(#/.test(b.getAttribute('aria-label') + b.title) || b.title);
    check('Another colour opens the colours', !document.getElementById('swatchpop').hidden && !!sw);
    const want = sw && (/#[0-9a-f]{6}/i.exec(sw.title) || [''])[0].toLowerCase(); await click(mid(sw)); await wait(200);
    check('...and the one clicked is the picture\'s', !!live(p).recolor && live(p).recolor.color === want && document.getElementById('recpop').hidden, [want, live(p).recolor]);
    await tap('capbtn'); await wait(120);
    const c = [...document.querySelectorAll('#cappop button')][0]; await click(mid(c)); await wait(200);
    if (S().editing) { await press('a', CTRL); await type('My photo'); await press('Escape'); }
    const g = last(); check('a caption from its menu, typed straight away', g.kind === 'group' && JSON.stringify(g).includes('My photo'), g.kind);
    T.select(page(), null); await wait(500);
    await dbl(letter(g, 'photo')); await wait(100); check('a double-click on the caption types in it', S().editing); await press('End'); await type(' 2'); await press('Escape');
    check('the words change', JSON.stringify(live(g)).includes('My photo 2'));
  }],
  ['tables', async () => {
    await press('a', CTRL); await press('Delete'); check('Ctrl+A, Delete empties the page', !shapes().length);
    await tap('addtable'); await wait(80); await click(mid($('tblgrid').children[22])); await wait(200);
    let t = last(); check('a table from the grid', t.kind === 'table' && t.table.cells.length === 9); await type('a1'); await press('Tab'); await type('b1'); await press('Escape');
    const td = (i) => el(t).querySelectorAll('td')[i];
    t = live(t); const c0 = t.table.cols[0], r0 = td(0).getBoundingClientRect();
    await drag([r0.right, r0.top + r0.height / 2], [r0.right + 30, r0.top + r0.height / 2]); t = live(t);
    check('dragging the line between columns makes a column wider', t.table.cols[0] > c0 + 5, t.table.cols);
    const r1 = td(0).getBoundingClientRect(), h0 = t.table.rows[0];
    await drag([r1.left + 20, r1.bottom], [r1.left + 20, r1.bottom + 25]); t = live(t);
    check('and between rows, a row taller', t.table.rows[0] > h0 + 5, t.table.rows);
    await drag(mid(td(3)), mid(td(4))); check('dragging over cells selects them', S().cellSel && S().cellSel.c1 - S().cellSel.c0 === 1, S().cellSel);
    await tap('merge'); t = live(t); check('Merge cells', t.table.cells.length === 8, t.table.cells.length);
    await tap('split'); t = live(t); check('Split cells', t.table.cells.length === 9, t.table.cells.length);
    await click(mid(td(0))); await tap('rowbelow'); t = live(t); check('Insert below', t.table.rows.length === 4);
    await tap('delrows'); t = live(t); check('Delete rows', t.table.rows.length === 3, t.table.rows.length);
    await click(mid(td(1))); await wait(60); await tap('cellfill'); await click(mid($('swatchpop').querySelectorAll('.sw button')[6])); t = live(t);
    check('a cell colour, in the cell the cursor is in', t.table.cells.filter((c) => c.fill).length === 1, t.table.cells.map((c) => !!c.fill));
    const g = document.querySelector('.selbox .h[data-h="grip"]'), x = t.x; await drag(mid(g), by(mid(g), 40, 40)); t = live(t); check('the grip moves the table', t.x > x + 10, [t.x, x]);
  }],
]);
