// with: realinput.js
// Every control does its job (0.4.12), part 2: page size, places, turning, pictures, colours,
// guides, mail merge, printing.
//   tools\suites.ps1 controltest2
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
suite([
  ['P2 page size', async () => {
    await fresh(); const W = T.doc().width, H = T.doc().height; T.setPageNumber('bc'); await wait(200); T.setMasterMode(false); const foot = () => T.findHeaderFooter(page(), 'footer');
    check('a page number at the foot', !!foot() && foot().y > H - 80, foot()); const low = await box('low down', 100, H - 120), high = await box('high', 60, 60, 120, 40), u = S().undo;
    await tap('t-page'); hush(); T.setPageSize(419.53, 595.28); await wait(700); const f = foot();
    check('P2 the number stays on the page', f && f.y + f.h <= T.doc().height + 0.5 && f.x + f.w <= T.doc().width + 0.5 && f.y > T.doc().height - 80, f && [f.x, f.y, f.w, f.h, T.doc().height]);
        const z = [...document.querySelectorAll('.sheet.park')].some((s) => s.textContent.replace(/\u00ad/g, '').includes('low down')); check('P2 beside the page, and it says so', z && /beside/i.test(note()), [z, note()]); check('P2 what fits stays put', near(live(high).x, 60) && near(live(high).y, 60)); check('P2 one step', S().undo === u + 1, S().undo - u);
    await press('z', CTRL); await wait(700); check('P2 Undo puts all back', near(T.doc().width, W) && shapes().some((s) => s.seq === low.seq) && foot() && foot().y > H - 80, [T.doc().width, foot() && foot().y]); T.setPageNumber(null); await wait(200);
  }],
  ['S7 a typed width', async () => {
    await fresh(); const s = await photo(100, 100, 200, 100); await pick(s); await tap('t-shape'); await fill('gw', '4'); await wait(150); check('S7 a picture keeps its shape', near(live(s).w / live(s).h, 2, 0.02) && near(live(s).w, 4 * 72 / 2.54, 0.5), [live(s).w, live(s).h]);
    const r = await rect(100, 300, 100, 50); await pick(r); await fill('gw', '4'); await wait(150); check('S7 a box does not have to', near(live(r).h, 50), live(r).h);
  }],
  ['S2 S9 turned lines and flips', async () => {
    await fresh(); const s = await line(150, 200, 200, 0, { flip_h: true }); await pick(s); await tap('t-shape'); await fill('grot', '30'); await wait(200); const e = ends(s);
    const a = Math.atan2(e[1][1] - e[0][1], e[1][0] - e[0][0]) * 180 / Math.PI, turn = ((a % 180) + 180) % 180; check('S2 30 degrees turns it clockwise', near(turn, 30, 1.5), turn); check('S2 and the box says 30', near(parseFloat($('grot').value), 30), $('grot').value);
    const m = T.shapeEl(page(), live(s)).getBoundingClientRect(), b = document.querySelector('.selbox').getBoundingClientRect(); check('S2 the frame lies on the line', near(m.left + m.width / 2, b.left + b.width / 2, 3) && near(m.height, b.height, 30), [m.height, b.height]);
    const r = await rect(200, 350, 200, 60, { rotation: 30 }); await pick(r); await tap('fliph'); await wait(200); check('S9 a turned box is mirrored on the page', near((((live(r).rotation || 0) % 360) + 360) % 360, 330) && live(r).flip_h, [live(r).rotation, live(r).flip_h]);
  }],
  ['H10 H4 lining up', async () => {
    await fresh(); const W = T.doc().width, r = await rect(200, 200, 200, 40, { rotation: 90 }); await pick(r); await tap('t-shape'); T.setAlignTo('page'); await tap('alnl'); await wait(200); check('H10 a turned box goes to the edge you see', near(drawn(r).x, 0, 1.5), drawn(r).x); T.setAlignTo('auto');
    const p = await box('parked', 100, 100); await pick(p); T.setGeom('x', -400); await wait(300); const sh = S().sel.shape; T.setAlignTo('page'); await tap('alnl'); await wait(300); check('H4 a parked object really comes to the page', shapes().some((s) => s.seq === sh.seq) && near(shapes().find((s) => s.seq === sh.seq).x, 0, 1), [S().sel.page, page()]); T.setAlignTo('auto');
  }],
  ['S4 S18 S19 colours and boxes', async () => {
    await fresh(); const r = await rect(100, 100, 120, 80); await pick(r); await tap('t-shape'); check('S19 no fill shows as none', $('fill').closest('.swatch').classList.contains('none') && $('nofill').classList.contains('on'), $('fill').closest('.swatch').className);
    await choose('graddir', '180'); await wait(200); check('S4 a gradient on a box with no fill', !!(live(r).fill && live(r).fill.color2), live(r).fill); check('S19 now it has one', !$('fill').closest('.swatch').classList.contains('none'));
    const t = await box('words', 100, 300); await pick(t); await tap('t-textbox'); await fill('ncols', '50'); await wait(150); $('ncols').focus(); check('S18 too many columns becomes nine', live(t).text.columns === 9 && $('ncols').value === '9', [live(t).text.columns, $('ncols').value]);
    await fill('ml', 'abc'); await wait(100); check('S18 a margin that is none is put back', /^\d/.test($('ml').value), $('ml').value); await pick(r); await tap('t-shape'); await fill('transp', '900'); await wait(150); check('S18 see-through stops at 100', live(r).fill.opacity === 0 && $('transp').value === '100', [live(r).fill, $('transp').value]);
  }],
  ['T15 T16 T17 T19 T20 pictures', async () => {
    await fresh(); const s = await photo(100, 100, 200, 100); live(s).lum_bright = 0.2; T.rerender(page()); await pick(s); await tap('t-picture'); check('T15 the brightness from Publisher is shown', $('picbri').value === '40', $('picbri').value);
    await fill('picbri', '10'); await wait(200); check('T15 and changed, not added to', near(live(s).lum_bright, 0.05, 0.001) && !live(s).brightness, [live(s).lum_bright, live(s).brightness]); await tap('picreset'); await wait(150); check('T19 nothing left to reset', $('picreset').disabled && $('resetcrop').disabled, [$('picreset').disabled, $('resetcrop').disabled]);
    live(s).flip_h = true; T.rerender(page()); await pick(s); const right = live(s).x + live(s).w; await fill('crl', '20'); await wait(200); check('T16 Left takes the left you see', near(live(s).x + live(s).w, right) && near(live(s).x, right - 160, 1), [live(s).x, live(s).w]); check('T16 and says so', $('crl').value === '20' && $('crr').value === '0', [$('crl').value, $('crr').value]); check('T19 now there is a crop to reset', !$('resetcrop').disabled);
    live(s).alt = 'A red square'; T.lockObject(live(s), true); await pick(s); const c = JSON.stringify(live(s).crop); hush(); await fill('crr', '30'); await wait(150); check('T20 a locked picture is not cropped', JSON.stringify(live(s).crop) === c && /locked/i.test(note()), note()); T.lockObject(live(s), false);
    await pick(s); hush(); await tap('takepic'); await wait(200); check('T17 the description goes with the picture', live(s).alt === undefined, live(s).alt);
  }],
  ['P6 guides', async () => {
    await fresh(); T.addPage(); await wait(200); const p = page(); T.goTo(p - 1); await wait(300); const rows = T.sheets()[p].el.getBoundingClientRect(), view = $('view').getBoundingClientRect();
    if (rows.top < view.bottom - 60) { const y = Math.max(rows.top, view.top) + 40, r = $('hruler').getBoundingClientRect(); await drag([r.left + r.width / 2, r.top + r.height / 2], [rows.left + 80, y]); await wait(200); check('P6 a guide goes on the page it is dropped on', T.guidesOf(p, false).h.length === 1 && !T.guidesOf(p - 1, false).h.length, [T.guidesOf(p, false).h, T.guidesOf(p - 1, false).h]); }
    else { const r = $('vruler').getBoundingClientRect(), a = T.sheets()[p - 1].el.getBoundingClientRect(); await drag([r.left + r.width / 2, view.top + 200], [a.left + 60, view.top + 200]); await wait(200); check('P6 a guide on the page', T.guidesOf(p - 1, false).v.length === 1); }
    const v = $('vruler').getBoundingClientRect(), b = await box('sel', 60, 60); T.goTo(p); await wait(250); T.removeAllGuides && T.removeAllGuides();
  }],
  ['I1 a QR code beside a placeholder', async () => {
    await fresh(); const f = await rect(100, 100, 200, 150, { placeholder: true }); await pick(f); const n = shapes().length; T.addQr('hello'); await until(() => shapes().length > n || live(f).image != null, 4000); await wait(200);
    check('I1 the frame is left for a picture', live(f).image == null && shapes().length === n + 1, [live(f).image, shapes().length - n]);
  }],
  ['F4 P7 Show, for the footer', async () => {
    await fresh(); T.setPageNumber('bc'); await wait(250); T.setMasterMode(false); const f = T.findHeaderFooter(page(), 'footer'); f.text.paras[0].runs.push({ text: 'Lorem ipsum dolor sit amet', font: 'Arial', size: 10, color: '#000000' }); f.x = T.doc().width - 60; T.rerender(page());
    await click(mid($('filebtn'))); await wait(300); T.showCheck && await T.showCheck(); await wait(400); const rows = [...document.querySelectorAll('#checklist .chk')], row = rows.find((r) => /master page/i.test(r.textContent)); check('F4 the list says what is on the master page', !!row, rows.map((r) => r.textContent).slice(0, 4));
    if (rows.length) { const b = [...(row || rows[rows.length - 1]).querySelectorAll('button')].find((x) => x.textContent === 'Show'); b.scrollIntoView({ block: 'nearest' }); await wait(80); await click(mid(b)); await wait(400); } check('P7 Show opens the master page with it selected', S().masterMode && S().sel && !!S().sel.shape.from_master, [S().masterMode, !!S().sel]);
    if (!$('file').hidden) await press('Escape'); T.setMasterMode(false); T.setPageNumber(null); await wait(200);
  }],
  ['I8 I9 mail merge', async () => {
    const d = T.doc(); T.mail.list = { fields: ['Name', 'Form'], rows: [['Ann', '7A'], ['Bo', '7B']] }; await fresh(); const s = await box('Dear '); await pick(s); await dbl(letter(s, 'Dear', 1)); await dbl(letter(s, 'Dear', 1)); T.commitEdit(); live(s).text.paras[0].runs.push({ text: '#', field: 'merge:Surname', font: 'Arial', size: 12, color: '#000000' }); T.rerender(page()); hush(); T.holdSends(true);
    T.makeCopies(false); await wait(200); check('I9 says which field is not in the list', /Surname/.test(note()) && /Name/.test(note()) && !/made/.test(note()), note()); live(s).text.paras[0].runs.pop(); live(s).text.paras[0].runs.push({ text: '#', field: 'merge:Name', font: 'Arial', size: 12, color: '#000000' });
    const n = d.pages.length, out = T.mergedPages(false); check('I8 each copy starts at page 1', out.length === n * 2 && !!out[n].section && !out[0].section === !d.pages[0].section, [out.length, n, out[n] && out[n].section]); T.holdSends(false); T.mail.list = null; hush();
  }],
  ['F1 F2 pictures and paper', async () => {
    await fresh(); const r = await rect(100, 100, 200, 200, { fill: { color: '#ffffff', opacity: 1 } }); await pick(r); const g0 = await photo(400, 600, 20, 20, '#22aa44'); live(r).fill = { color: '#ffffff', opacity: 1, image: live(g0).image }; T.rerender(page()); await wait(300);
    const data = await T.pagePicture(page(), 48), im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode(); const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const g = cv.getContext('2d'); g.drawImage(im, 0, 0); const k = im.width / T.doc().width, px = [...g.getImageData(Math.round(200 * k), Math.round(200 * k), 1, 1).data]; check('F1 a picture fill is in the page picture', px[1] > 140 && px[0] < 90, px);
    const W = T.doc().width, H = T.doc().height; T.doc().width = 419.53; T.doc().height = 595.28; const b = T.sheetsPlan('a4'); check('F2 two A5 pages fit an A4', b.cols * b.rows === 2, [b.cols, b.rows]); T.doc().width = W; T.doc().height = H;
  }],
]);
