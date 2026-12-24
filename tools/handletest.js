// with: realinput.js
// Shapes with their yellow handles moved, in a PDF and in Word (0.4.13).
//   tools\suites.ps1 handletest
// Writes out/handles.pdf, out/handles.docx and out/handles-same.docx: every shape of 0.4.13's
// yellow handles, each a good deal changed; then WordArt letters, borders, lines and shadows.
const out = OPENPUB_OUT;
suite([['shapes for Word', async () => {
  const types = []; for (let t = 1; t <= 200; t++) if (OpenPubGeometry.handles({ kind: 'shape', shape_type: t, x: 0, y: 0, w: 70, h: 50 }).length) types.push(t);
  check('there are shapes with yellow handles', types.length > 60, types.length);
  const bad = [], per = 40, line = { color: '#1f3a5f', width: 1 }, fill = { color: '#cfe2f3', opacity: 1 }, pages = [];
  for (let at = 0; at < types.length; at += per) {
    T.addPage(); await wait(150); pages.push(page()); const list = shapes();
    types.slice(at, at + per).forEach((t, i) => {
      const s = { kind: 'shape', seq: 50000 + t, shape_type: t, x: 50 + (i % 5) * 100, y: 50 + Math.floor(i / 5) * 92, w: 70, h: 50, fill: Object.assign({}, fill), line: Object.assign({}, line) }, was = OpenPubGeometry(s).paths.map((p) => p.d).join();
      for (let k = 0; k < OpenPubGeometry.handles(s).length; k++) { const h = OpenPubGeometry.handles(s)[k], to = [h.x + (h.x > 35 ? -11 : 11), h.y + (h.y > 25 ? -8 : 8)]; const a = OpenPubGeometry.handles(s, [k, ...to]); if (a) s.adjust = a; }
      const g = OpenPubGeometry(s).paths.map((p) => p.d).join(); if (g === was || /NaN|Infinity|undefined/.test(g)) bad.push(t); list.push(s);
    });
    T.rerender(page()); await wait(200);
  }
  check('every handle changes its shape', !bad.length, bad);
  T.addPage(); await wait(150); pages.push(page());
  const add = async (s) => { T.addShape(s); await wait(80); return S().sel.shape; }, art = (x, y, w, h, more) => add({ kind: 'shape', shape_type: 136, x, y, w, h, fill: { color: '#1f4e79', opacity: 1 }, wordart: Object.assign({ text: 'Big Sale', font: 'Arial', size: 36 }, more) });
  await art(50, 50, 220, 50, { spacing: 1.5 }); await art(50, 120, 220, 80, { text: 'Big Sale\nnow', align: 'left' }); await art(300, 50, 220, 80, { text: 'Big Sale\nnow', align: 'letters' }); T.select(page(), await art(330, 230, 200, 50, { text: 'Open' })); await wait(100); await tap('t-shape'); await tap('waletters'); await click(mid($('waupright')));
  await add({ kind: 'shape', shape_type: 1, x: 50, y: 230, w: 120, h: 80, fill, line: { color: '#000000', width: 6, compound: 1 } }); await add({ kind: 'shape', shape_type: 1, x: 200, y: 230, w: 120, h: 80, fill, shadow: { color: '#808080', dx: -6, dy: 6, blur: 5, opacity: 0.6 } });
  let y = 350; for (const k of [1, 2, 3, 4, 5]) { await add({ kind: 'line', shape_type: 20, x: 50, y, w: 200, h: 0, line: { color: '#c62828', width: 3, start_arrow: k, end_arrow: k, start_arrow_w: 0, start_arrow_l: 0, end_arrow_w: 2, end_arrow_l: 2 } }); y += 24; }
  await add({ kind: 'line', shape_type: 34, x: 300, y: 350, w: 120, h: 60, line: { color: '#2e7d32', width: 2, end_arrow: 1, end_arrow_w: 1, end_arrow_l: 1 } }); await add({ kind: 'line', shape_type: 38, x: 440, y: 350, w: 100, h: 60, line: { color: '#2e7d32', width: 2, end_arrow: 1, end_arrow_w: 1, end_arrow_l: 1 } });
  const b = await add({ kind: 'shape', shape_type: 1, x: 50, y: 500, w: 200, h: 120, fill }); T.select(page(), b); await T.setBorderArt('snow|#aa00aa'); await until(() => live(b).border_art); await wait(300);
  await add({ kind: 'text', shape_type: 202, x: 300, y: 480, w: 240, h: 180, text: T.newTextBody('Words go only on the right of the square here, and then under it. '.repeat(5)) }); await add({ kind: 'shape', shape_type: 1, x: 330, y: 500, w: 60, h: 60, fill, wrap: 'square', wrap_side: 'right' });
  // what the review of 0.4.13 found: outlines in several pieces, words in a callout's own place, lines of WordArt
  T.addPage(); await wait(150); pages.push(page());
  const nudge = async (type, x, y, more) => { const s = await add(Object.assign({ kind: 'shape', shape_type: type, x, y, w: 140, h: 80, fill, line }, more)), h = OpenPubGeometry.handles(s)[0]; if (h) s.adjust = OpenPubGeometry.handles(s, [0, h.x + (h.x > 70 ? -6 : 6), h.y + (h.y > 40 ? -4 : 4)]) || s.adjust; T.rerender(page()); };
  await nudge(102, 40, 40); await nudge(103, 210, 40); await nudge(104, 380, 40); await nudge(105, 40, 150); await nudge(107, 210, 150); await nudge(108, 380, 150);
  for (const [t, x] of [[78, 40], [77, 210], [91, 380]]) await nudge(t, x, 260, { text: T.newTextBody('Words in their own place') });
  await add({ kind: 'shape', shape_type: 19, x: 40, y: 370, w: 140, h: 80, line, adjust: [-8847360, 1966080] }); await add({ kind: 'shape', shape_type: 19, x: 210, y: 370, w: 140, h: 80, line, fill, adjust: [-8847360, 1966080] });
  let row = 0; for (const align of [null, 'left', 'right', 'letters', 'words', 'stretch']) { await art(40 + (row % 3) * 170, 480 + Math.floor(row / 3) * 90, 150, 70, Object.assign({ text: 'The Big Sale\nis now' }, align ? { align } : {})); row++; }
  for (const [i, align] of ['left', 'letters', 'stretch'].entries()) { const s = await art(40 + i * 170, 670, 150, 80, { text: 'Happy Birthday\nTom', align }); s.shape_type = 144; T.rerender(page()); }
  // (only these pages, or the documents would be slow to make)
  T.select(page(), null); const d = T.doc(); d.pages = pages.map((i) => d.pages[i]); T.goTo(0); await wait(200);
  T.exportPdf.path = out + 'handles.pdf'; T.exportPdf(); check('a PDF is written', await until(() => /handles\.pdf/.test($('notes').textContent), 30000), $('notes').textContent);
  T.exportDocx.path = out + 'handles.docx'; T.exportDocx(); check('a Word document is written', await until(() => /handles\.docx/.test($('notes').textContent), 30000), $('notes').textContent);
  T.exportDocx.path = out + 'handles-same.docx'; T.exportDocx('same'); check('and one that looks the same', await until(() => /handles-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
}]]);
