// Check before printing (0.3.30): File > Info > Check the publication lists text that doesn't fit,
// objects off the page, empty text boxes, placeholder text, blurry pictures and missing fonts,
// each with a Show button. Run inside a debug build:
//   openpub.exe samples/Worksheet_8.pub --eval=tools/checktest.js
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
const LONG = 'Our class trip to the science museum was the best day of the year. We saw rockets, robots and a real dinosaur skeleton. ';
(async () => {
  try {
    T.goTo(0);
    await wait(300);
    const list = () => T.doc().pages[0].shapes;
    const last = () => list()[list().length - 1];
    const before = await T.checkPublication();
    const has = (items, what, shape) => items.some((it) => it.what === what && (!shape || it.shape === shape));

    // one of each problem on page 1
    T.addText(); await wait(150);
    document.execCommand('insertText', false, LONG.repeat(3));
    T.commitEdit(); await wait(150);
    const over = last();
    T.select(0, over); T.setGeom('h', 30); T.setGeom('y', 400); await wait(200);
    T.addBasic(1); await wait(150);
    const off = last();
    T.select(0, off); T.setGeom('x', T.doc().width - 30); T.setGeom('y', 500); await wait(150);
    T.addText(); await wait(150); T.commitEdit(); await wait(150);
    const empty = last();
    T.select(0, empty); T.setGeom('y', 600); await wait(100);
    T.addWordArt(); await wait(300); T.endWordArt(); await wait(200);
    const wa = last();
    // a 40-pixel picture, stretched large: blurry
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 40;
    const g = cv.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 40, 40); g.fillStyle = '#fff'; g.fillRect(10, 10, 20, 20);
    T.send({ cmd: 'pastePicture', data: cv.toDataURL('image/png').split(',')[1] });
    // (until the picture is there, not a fixed time: on the school's VM 1.5 s wasn't always enough)
    for (let i = 0; i < 150 && last() === wa; i++) await wait(100);
    await wait(200);
    const pic = last();
    check('a picture was added', pic.image != null, pic.kind);
    T.select(0, pic); T.setGeom('w', 200); T.setGeom('h', 200); T.setGeom('y', 120); await wait(300);

    const found = await T.checkPublication();
    check('text that doesn\'t fit is listed', has(found, "Text doesn't fit", over), found.map((f) => f.what));
    check('an object partly off the page', has(found, 'Partly off the page', off));
    check('an empty text box', has(found, 'Empty text box', empty));
    check('WordArt still saying "Your text"', has(found, 'Placeholder text', wa));
    check('a picture too small for its size (blurry)', has(found, 'Blurry picture', pic), found.filter((f) => f.shape === pic).map((f) => f.what + ' ' + f.detail));
    check('...with how many dots per inch it has', found.some((f) => f.shape === pic && /\d+ dots per inch/.test(f.detail)));
    check('all on page 1, in page order', found.filter((f) => [over, off, empty, wa, pic].includes(f.shape)).every((f) => f.page === 0) && found.every((f, i) => i === 0 || found[i - 1].page <= f.page));
    check('nothing new about the publication\'s own text', found.length - before.length >= 5);

    // in File > Info
    T.select(0, null);
    $('filebtn').click(); await wait(100);
    document.querySelector('#filenav [data-pane="info"]').click(); await wait(100);
    $('checkpub').click();
    for (let i = 0; i < 50 && !document.querySelector('#checklist .chk'); i++) await wait(100);
    const rows = [...document.querySelectorAll('#checklist .chk')];
    check('Check the publication lists them in File > Info', rows.length === found.length && /things to look at/.test($('checklist').textContent), [rows.length, found.length]);
    const row = rows.find((r) => /Text doesn't fit/.test(r.textContent));
    check('...each with its page and a Show button', !!row && /Page 1/.test(row.textContent) && !!row.querySelector('button'));
    // (since 0.3.69 a row may have a Fix button before Show: tools/fixtest.js)
    [...row.querySelectorAll('button')].find((b) => b.textContent === 'Show').click();
    await wait(300);
    check('Show goes to it: the File screen closes and the box is selected', $('file').hidden && T.state().sel && T.state().sel.shape === over);

    // fixed: no longer listed
    T.select(0, off); T.setGeom('x', 100); await wait(200);
    const again = await T.checkPublication();
    check('after moving the object onto the page, it isn\'t listed', !has(again, 'Partly off the page', off) && has(again, 'Empty text box', empty));
    // a one-line heading in a box cut close round it: Publisher shows it whole, so no warning
    T.addText(); await wait(150);
    document.execCommand('insertText', false, 'Healthy Eating');
    T.commitEdit(); await wait(150);
    const head = last();
    T.select(0, head); T.format({ size: 36 }); T.setGeom('h', 30); T.setGeom('y', 700); await wait(300);
    check('a one-line heading in a tight box isn\'t "doesn\'t fit" (its first line always shows)', !T.overflowing(0, head) && !has(await T.checkPublication(), "Text doesn't fit", head));
    // (0.3.35) ...and it is drawn: its letters are in the box
    const hb = T.shapeEl(0, head).querySelector('.op-text').getBoundingClientRect();
    const hr = document.createRange(); hr.selectNodeContents(T.shapeEl(0, head).querySelector('.op-para span'));
    const lr = hr.getClientRects()[0];
    check('...and is drawn in its box', !!lr && (lr.top + lr.bottom) / 2 < hb.bottom && (lr.top + lr.bottom) / 2 > hb.top, lr && [lr.top, lr.bottom, hb.top, hb.bottom]);
    // ...but a second line that doesn't fit is
    T.select(0, head); T.setGeom('w', 120); await wait(300);
    check('...a second line below the box is', T.overflowing(0, head));
    // the Print screen offers the check too
    check('File > Print has "Check first"', !!$('printcheck') && !!$('printcheck').closest('#fp-print'));
  } catch (e) {
    check('no error', false, String(e && e.stack || e));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  T.send({ cmd: 'quit' });
})();
