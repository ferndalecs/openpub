// with: realinput.js
// PDFs a screen reader can read (0.4.6; web/pdftags.js, app/src/pdf.rs):
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\tagtest.js
// Writes out/tags.pdf, which the runner looks into with tools/pdftags.py --check.
const FOLDER = OPENPUB_OUT.replace(/out\/$/, 'samples/probe/merge-pictures/'), G = OpenPubTags;
const rect = (x, y, w, h) => ({ x, y, w, h });
const order = (...l) => G.readingOrder(l).map((i) => 'abcdefgh'[i]).join('');
const para1 = (o, style, lang) => ({ align: 'left', spacing: 1, ...(style ? { style } : {}), runs: [{ text: o, font: 'Arial', size: 12, color: '#000000', scale: 1, ...(lang ? { lang } : {}) }] });

suite([
  ['reading order', async () => {
    check('down the page', order(rect(0, 200, 100, 20), rect(0, 0, 100, 20), rect(0, 100, 100, 20)) === 'bca');
    check('a title, then the first column, then the second', order(rect(300, 60, 200, 300), rect(0, 60, 200, 90), rect(0, 0, 500, 40), rect(0, 170, 200, 190)) === 'cbda', order(rect(300, 60, 200, 300), rect(0, 60, 200, 90), rect(0, 0, 500, 40), rect(0, 170, 200, 190)));
    check('label and answer, row by row', order(rect(100, 0, 300, 30), rect(0, 0, 95, 30), rect(100, 60, 300, 30), rect(0, 60, 95, 30)) === 'badc');
    check('boxes over one another: from the top', order(rect(20, 20, 50, 50), rect(0, 0, 200, 200)) === 'ba');
    check('none, one, and boxes without a size', order() === '' && order(rect(1, 1, 1, 1)) === 'a' && order(rect(0, 0, 0, 0), rect(0, 0, 0, 0)) === 'ab');
    const many = Array.from({ length: 600 }, (_, i) => rect((i * 37) % 500, (i * 91) % 800, 60, 20)), t = performance.now(), got = G.readingOrder(many);
    check('600 boxes: each once, and quickly', new Set(got).size === 600 && performance.now() - t < 1500, Math.round(performance.now() - t));
    check('headings by their style', ['Title', 'Heading', 'Subheading', 'Heading 1', 'heading 3', 'Body', '', null].map(G.levelOf).join() === '1,2,3,2,4,0,0,0');
  }],
  ['a PDF', async () => {
    const p = page(), pg = T.doc().pages[p], add = async (o) => { const s = S().sel.shape; Object.assign(live(s), o); T.rerender(p); await wait(60); return s; };
    T.addBasic(1); await wait(60); let s = await add({ x: 60, y: 400, w: 300, h: 40, fill: null, line: null });
    live(s).text = { margins: [2, 2, 2, 2], valign: 'top', columns: 1, paras: [para1('Third in order')] };
    T.addBasic(1); await wait(60); s = await add({ x: 60, y: 40, w: 300, h: 60, fill: null, line: null });
    live(s).text = { margins: [2, 2, 2, 2], valign: 'top', columns: 1, paras: [para1('A title first', 'Title'), para1(''), para1('Croeso i bawb', null, 0x452)] };
    T.addBasic(1); await wait(60); s = await add({ x: 60, y: 140, w: 60, h: 40, alt: 'A described box', fill: { color: '#00aa00', opacity: 1 } });
    T.addBasic(1); await wait(60); await add({ x: 60, y: 200, w: 60, h: 40 });
    T.addTable(2, 2); await wait(120); T.commitEdit(); s = S().sel.shape; Object.assign(live(s), { x: 60, y: 260 });
    live(s).table.cells.forEach((c, i) => { c.paras[0].runs[0].text = 'Cell ' + i; if (i < 2) c.paras[0].runs[0].bold = true; });
    const many = T.doc().images.length; aid({ cmd: 'addPictureFiles', paths: [FOLDER + 'Hills.JPG', FOLDER + 'Harbour.png', FOLDER + 'Hills.JPG'], x: 2, y: 2 });
    await until(() => T.doc().images.length >= many + 2 && pg.shapes.filter((x) => x.kind === 'picture').length === 3, 9000); await wait(200);
    const l = pg.shapes.filter((x) => x.kind === 'picture');
    l.forEach((x, i) => Object.assign(x, { x: 60 + i * 130, y: 460, w: 100, h: 60 })); l[0].alt = 'Hills, \u0175 & "sun"'; l[1].alt = ''; delete l[2].alt;
    pg.shapes.push({ ...JSON.parse(JSON.stringify(live(s))), id: undefined, seq: 990001, kind: 'wordart', shape_type: 136, table: undefined, x: 60, y: 560, w: 200, h: 50, fill: { color: '#cc0000', opacity: 1 }, wordart: { text: 'Big\nwords', font: 'Arial', size: 36, align: 'center' } });
    T.rerender(p); T.goTo(p); await wait(300);
    T.exportPdf.path = OPENPUB_OUT + 'tags.pdf'; T.exportPdf();
    check('it is written', await until(() => /tags\.pdf/.test($('notes').textContent), 30000), $('notes').textContent);
    await wait(300);
    check('nothing of it stays on the screen', !document.querySelector('.op-page[aria-owns], .op-para[role]') && document.title === 'OpenPub' && document.documentElement.lang === 'en', document.title);
    check('...and the page can be used', !T.state().busy && !!document.querySelector('.sheet .op-shape'));
  }],
  ['what can go wrong', async () => {
    T.exportPdf.path = OPENPUB_OUT + 'no-such-folder/x.pdf'; T.exportPdf();
    check('a place that can\'t be written to is told', await until(() => /Couldn't export/.test($('notes').textContent), 30000), $('notes').textContent);
    check('...and OpenPub goes on', await until(() => !T.state().busy, 5000));
  }],
]);
