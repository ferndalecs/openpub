// Makes a publication holding one of each thing the editor adds (page 1) and every built-in
// design (the pages after), and saves it as out/fixture.opub. Run in a debug build of ANY
// release - it only uses what that release has:
//   openpub.exe <any .opub> --eval=tools/fixture.js
// The files it made with past releases are kept in app/fixtures/ (named after the release);
// `cargo test -p openpub` and tools/oldfilestest.js check that today's OpenPub still opens
// them as they were. Add one for each release that changes what is saved.
// Nothing here comes from anyone's publication: the content is OpenPub's own.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const attempt = async (name, fn) => {
  try { await fn(); log('made ' + name); } catch (e) { log('skipped ' + name + ': ' + e); }
};
(async () => {
  try {
    const W = 595.276, H = 841.89;
    T.send({ cmd: 'new', width: W, height: H });
    await wait(1800);
    const sel = () => T.state().sel && T.state().sel.shape;

    // ---- page 1: one of each thing the editor adds
    await attempt('a text box with formatted text', async () => {
      T.addText();
      await wait(200);
      document.execCommand('insertText', false, 'Fixture heading');
      document.execCommand('insertParagraph');
      document.execCommand('insertText', false, 'Body text with bold, colour and a list.');
      await wait(100);
      T.commitEdit();
      await wait(200);
      const s = sel() || T.doc().pages[0].shapes[0];
      T.select(0, s);
      T.setGeom('x', 40); T.setGeom('y', 40); T.setGeom('w', 300); T.setGeom('h', 90);
      const p = s.text.paras;
      // (set in the model, as every release stores these the same way)
      Object.assign(p[0].runs[0], { bold: true, size: 22, color: '#1f4e79', font: 'Arial' });
      p[0].align = 'center';
      if (p[1]) { p[1].bullet = { text: '•' }; p[1].left = 18; p[1].first = -18; p[1].after = 6; p[1].runs[0].italic = true; p[1].runs[0].underline = true; }
    });
    await attempt('a rectangle with a gradient and an outline', async () => {
      T.addBasic(1);
      await wait(150);
      T.setGeom('x', 40); T.setGeom('y', 150); T.setGeom('w', 140); T.setGeom('h', 80);
      T.setFill('#f4a261');
      T.setGradient(90, '#1f4e79');
      T.setLine({ color: '#333333', width: 2 });
    });
    await attempt('an ellipse with a shadow, see-through, turned', async () => {
      T.addBasic(3);
      await wait(150);
      T.setGeom('x', 200); T.setGeom('y', 150); T.setGeom('w', 120); T.setGeom('h', 80);
      T.setFill('#2a9d8f');
      T.setShadow(true, '#808080');
      T.setTransparency(30);
      T.setRotation(20);
    });
    await attempt('a star with a link', async () => {
      T.addBasic(12);
      await wait(150);
      T.setGeom('x', 340); T.setGeom('y', 150); T.setGeom('w', 90); T.setGeom('h', 90);
      T.setLink('https://example.org/');
    });
    await attempt('a table with a style and merged cells', async () => {
      T.addTable(3, 3);
      await wait(300);
      if (T.state().editing) T.commitEdit();
      const t = T.doc().pages[0].shapes.find((s) => s.table);
      T.select(0, t);
      T.setGeom('x', 40); T.setGeom('y', 260); T.setGeom('w', 300); T.setGeom('h', 90);
      T.setTableStyle('header');
      t.table.cells[0].paras = [{ runs: [{ text: 'Name', font: 'Arial', size: 11, bold: true }] }];
    });
    await attempt('WordArt', async () => {
      T.addWordArt();
      await wait(300);
      if (T.endWordArt) T.endWordArt();
      if (T.state().editing) T.commitEdit();
      await wait(150);
      const wa = T.doc().pages[0].shapes.find((s) => s.wordart);
      T.select(0, wa);
      T.setGeom('x', 40); T.setGeom('y', 370); T.setGeom('w', 300); T.setGeom('h', 70);
      T.setWordArt({ text: 'Fixture' }, 172);
    });
    await attempt('a line with an arrowhead', async () => {
      const before = T.doc().pages[0].shapes.length;
      T.addBasic(20);
      await wait(150);
      const ln = T.doc().pages[0].shapes[before];
      if (!ln) throw new Error('no line');
      T.setGeom('x', 360); T.setGeom('y', 280); T.setGeom('w', 150); T.setGeom('h', 40);
      if (T.setArrows) T.setArrows('end');
    });
    await attempt('a pasted picture, cropped', async () => {
      const cv = document.createElement('canvas'); cv.width = 80; cv.height = 60;
      const g = cv.getContext('2d'); g.fillStyle = '#e76f51'; g.fillRect(0, 0, 80, 60); g.fillStyle = '#fff'; g.fillRect(20, 15, 40, 30);
      const n = T.doc().pages[0].shapes.length;
      T.send({ cmd: 'pastePicture', data: cv.toDataURL('image/png').split(',')[1] });
      for (let i = 0; i < 50 && T.doc().pages[0].shapes.length === n; i++) await wait(100);
      const pic = T.doc().pages[0].shapes.find((s) => s.image != null);
      if (!pic) throw new Error('this release has no paste of pictures');
      T.select(0, pic);
      T.setGeom('x', 360); T.setGeom('y', 360); T.setGeom('w', 160); T.setGeom('h', 120);
      pic.crop = [0.1, 0, 0.1, 0];
    });
    await attempt('a picture border', async () => {
      if (!T.setBorderArt) throw new Error('this release has no picture borders');
      T.addBasic(1);
      await wait(150);
      T.setGeom('x', 40); T.setGeom('y', 470); T.setGeom('w', 200); T.setGeom('h', 110);
      await T.setBorderArt('stars');
      await wait(800);
    });
    await attempt('a page background', async () => { T.setPageBackground('#fbf6e9'); });
    if (T.state().editing) T.commitEdit();
    const first = JSON.parse(JSON.stringify(T.doc().pages[0]));

    // ---- then every built-in design this release has
    const pages = [first];
    let last = JSON.stringify(T.doc().pages);
    for (const id of ['flyer', 'newsletter', 'certificate', 'poster', 'leaflet', 'card', 'cover']) {
      await attempt('design ' + id, async () => {
        T.applyTemplate(id);
        const now = JSON.stringify(T.doc().pages);
        if (now === last) throw new Error('this release has no such design');
        last = now;
        pages.push(...JSON.parse(now));
      });
    }
    pages.forEach((p, i) => { p.name = 'Page ' + (i + 1); p.number = i + 1; });
    T.doc().pages = pages;
    window.ipc.postMessage(JSON.stringify({ cmd: 'saveAs', doc: JSON.stringify(T.doc()), path: OPENPUB_OUT + 'fixture.opub' }));
    await wait(1500);
    const said = document.getElementById('notes').textContent;
    log(/^Saved/.test(said) ? `SUMMARY ${pages.length} pages saved` : 'SUMMARY not saved: ' + said);
  } catch (err) {
    log('SUMMARY failed: ' + err + ' ' + err.stack);
  }
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
