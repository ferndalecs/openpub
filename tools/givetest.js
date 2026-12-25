// with: realinput.js
// Copies objects of every kind with a real Ctrl+C, for tools\givetest.ps1, which runs this in a
// window station of its own (with a clipboard of its own) and pastes each copy into Word and
// PowerPoint. It does nothing anywhere else: that would be the person's clipboard.
const real = async (key, cmd) => {
  if (!window.OPENPUB_CLIP) throw new Error('not here');
  const base = { key, code: 'Key' + key.toUpperCase(), windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: 2 };
  aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type: 'rawKeyDown', commands: [cmd] }, base) });
  aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type: 'keyUp' }, base) });
  await wait(60);
};
const RUN = { font: 'Calibri', size: 14, color: '#000000' }, para = (t, o, p) => Object.assign({ align: 'left', left: 0, right: 0, first: 0, before: 0, after: 0, spacing: 1, runs: [Object.assign({}, RUN, { text: t }, o)] }, p);
const body = (...paras) => ({ margins: [7.2, 3.6, 7.2, 3.6], valign: 'top', columns: 1, column_gap: 0, story: 0, paras });
const photo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), d = g.createImageData(w, h); for (let i = 0; i < d.data.length; i += 4) { const y = i / 4 / w | 0, x = (i / 4) % w; d.data[i] = x * 255 / w + Math.random() * 40; d.data[i + 1] = y * 255 / h + Math.random() * 40; d.data[i + 2] = Math.random() * 90; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1]; };
suite([
  ['copies', async () => {
    check('a clipboard of its own', !!window.OPENPUB_CLIP); if (!window.OPENPUB_CLIP) return;
    T.commitEdit(); T.addPage(); await wait(200); const add = async (s) => { T.addShape(Object.assign({ rotation: 0 }, s)); await wait(80); return shapes()[shapes().length - 1]; };
    const im = await T.addImages([{ mime: 'image/png', data: photo(1600, 1000) }].map((x) => x.data));
    const blue = { color: '#3366cc', opacity: 1 }, line = { color: '#aa0000', width: 2 };
    const say = await add({ kind: 'text', shape_type: 202, x: 60, y: 60, w: 260, h: 90, text: body(para('Year 7 trip', { bold: true, size: 24, color: '#c00000' }, { align: 'center', after: 6 }), para('Bring a coat', {}, { bullet: { text: '\u2022' }, left: 18, first: -18 }), para('and a packed lunch.', { italic: true }, { spacing: 1.5 })) });
    const star = await add({ kind: 'shape', shape_type: 12, x: 350, y: 60, w: 150, h: 150, fill: blue, line, text: body(para('Win!', { color: '#ffffff', size: 20 }, { align: 'center' })) });
    const pic = await add({ kind: 'picture', shape_type: 75, x: 60, y: 220, w: 320, h: 200, image: im[0], alt: 'A "photo" of <colours>' });
    const oval = await add({ kind: 'shape', shape_type: 3, x: 420, y: 240, w: 120, h: 70, rotation: 30, fill: { color: '#ffcc00', opacity: 0.5 }, line: null, shadow: { color: '#000000', opacity: 0.5, dx: 8, dy: 8, blur: 6 } });
    const talk = await add({ kind: 'shape', shape_type: 63, x: 420, y: 350, w: 110, h: 60, fill: { color: '#ffffff', opacity: 1 }, line, adjust: [-20000, 60000], text: body(para('Hello')) });
    const arrow = await add({ kind: 'line', shape_type: 20, x: 60, y: 440, w: 200, h: 0, line: { color: '#008000', width: 4, end_arrow: 1, end_arrow_w: 2, end_arrow_l: 2 } });
    T.select(page(), null); T.addTable(3, 3); await wait(200); T.commitEdit(); const tab = shapes().find((s) => s.kind === 'table'); Object.assign(tab, { x: 60, y: 480 });
    tab.table.cells.forEach((c, i) => { c.paras = [para('Cell ' + (i + 1), i < 3 ? { bold: true, color: '#ffffff' } : {})]; if (i < 3) c.fill = { color: '#1b5e20', opacity: 1 }; });
    const side = JSON.parse(JSON.stringify(tab)); Object.assign(side, { x: 330, y: 480 }); side.table.rows[0] = 80; side.h = side.table.rows.reduce((a, b) => a + b, 0);
    side.table.cells.forEach((c, i) => { if (i < 3) { c.rotate = i === 1 ? 270 : 90; c.paras[0].runs[0].text = ['Monday', 'Tuesday', 'Wednesday'][i]; } }); const sideTab = await add(side);
    T.select(page(), null); T.addWordArt(); await wait(300); T.endWordArt(); const wa = shapes().find((s) => s.wordart); Object.assign(wa, { x: 60, y: 640 });
    T.rerender(page()); await wait(400);
    const names = [];
    const copy = async (name, list, cells) => {
      T.commitEdit(); T.select(page(), null); T.selectMany(page(), list); await wait(120); if (cells) await cells();
      T.forgetClip(); await real('c', 'copy'); check(name + ': copied', !!T.clipNow());
      const c = T.clipNow(); await until(() => c.html || c.given, 6000); check(name + (c.html ? ': as HTML' : ': as a picture'), !!(c.html || c.given), c.given);
      log('CASE ' + names.push(name) + ' ' + name + ' ' + (c.html ? 'html ' + c.html.length : c.given ? `${c.given.w.toFixed(1)} x ${c.given.h.toFixed(1)}` : 'none'));
      await wait(1100);
    };
    const menu = await add({ kind: 'text', shape_type: 202, x: 60, y: 700, w: 260, h: 90, text: body(para('Pizza\t\u00a32', {}, { tabs: [{ pos: 200, align: 'right', leader: '.' }] }), para('Name          ', { underline: true }), para('fifth', {}, { bullet: { text: '', number: 2, start: 5 }, left: 18, first: -18 }), para('sixth', {}, { bullet: { text: '', number: 2 }, left: 18, first: -18 }), para('bracket', {}, { bullet: { text: '', number: 1, start: 7 }, left: 18, first: -18 })) });
    await copy('words', [say]); await copy('menu', [menu]); await copy('star', [star]); await copy('photo', [pic]); await copy('turned', [oval]); await copy('bubble', [talk]); await copy('arrow', [arrow]);
    await copy('table', [tab]); await copy('wordart', [wa]); await copy('sideways', [sideTab]); await copy('several', [star, pic, arrow]);
    // OpenPub's own paste still takes its own objects, by the key and by the button
    let n = shapes().length; await real('v', 'paste'); await wait(500); check('Ctrl+V: the objects', shapes().length === n + 3 && shapes()[n].shape_type === 12, shapes().length - n);
    // (as after a visit to another program: now only the clipboard's number tells)
    window.dispatchEvent(new Event('blur')); n = shapes().length; await tap('paste'); await wait(700); check('the Paste button: the objects', shapes().length === n + 3, shapes().length - n);
    log('CASES END');
  }],
]);
