// Automated check of the picture tools and of pages saved as pictures (0.3.53), run inside a
// debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\pictest.js
//   - Fit and Fill put a squashed picture right (the frame takes the picture's proportions, or
//     the picture's edges are cut off to fill the frame);
//   - a picture can be see-through, and Watermark makes it faint in one click;
//   - File > Export > Pictures of every page: each page as a PNG or JPG in a new folder.
//   - File > Export > Word document (pages as pictures): a page each, the words kept as the
//     pictures' descriptions.
// Saves out/pic-look.docx, out/pic-pages.docx and the folders under out/pagepics, which the
// runner looks into (tools/docx-inside.py piclook and pagepics, tools/pagepics.py). Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const out = window.OPENPUB_OUT;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(60); } return false; };
const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

(async () => {
  try {
    await wait(1500);
    const pages0 = T.doc().pages.length;
    T.addPage();
    await wait(400);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    const bySeq = (seq) => shapes().find((s) => s.seq === seq);

    // ---- a picture 60 by 40 (3 : 2), squashed into a square frame
    log('--- fit and fill');
    const cv = document.createElement('canvas');
    cv.width = 60; cv.height = 40;
    const g = cv.getContext('2d');
    g.fillStyle = '#1565c0'; g.fillRect(0, 0, 60, 40); g.fillStyle = '#ffeb3b'; g.beginPath(); g.arc(30, 20, 14, 0, 7); g.fill();
    const n0 = shapes().length;
    T.send({ cmd: 'pastePicture', data: cv.toDataURL('image/png').split(',')[1] });
    await waitFor(() => shapes().length === n0 + 1);
    await wait(300);
    const seq = shapes()[shapes().length - 1].seq;
    const pic = () => bySeq(seq);
    T.select(page, pic());
    document.getElementById('gkeep').click(); // (a typed width would keep its shape, 0.4.12)
    T.setGeom('x', 100); T.setGeom('y', 100); T.setGeom('w', 200); T.setGeom('h', 200);
    await wait(300);
    check('a picture is on the page, squashed into a square', pic().image != null && near(pic().w, 200) && near(pic().h, 200));
    T.showTab('picture');
    await wait(200);
    check('the Picture tab has Fit, Fill, See-through and Watermark', ['picfit', 'picfill', 'pictransp', 'picmark'].every((id) => !!$(id) && (!!$(id).offsetParent || !!$(id).closest('.grp.folded'))));
    $('picfit').click();
    await wait(300);
    check('Fit gives the frame the picture\'s proportions, inside where it was', near(pic().w, 200) && near(pic().h, 200 / 1.5) && near(pic().x, 100) && near(pic().y, 100 + (200 - 200 / 1.5) / 2) && !pic().crop, [pic().x, pic().y, pic().w, pic().h, pic().crop]);
    T.undo();
    await wait(200);
    check('...as one step for Undo', near(pic().h, 200) && near(pic().y, 100));
    T.select(page, pic());
    $('picfill').click();
    await wait(300);
    const c = pic().crop || [];
    check('Fill keeps the frame and cuts the picture\'s sides off evenly', near(pic().w, 200) && near(pic().h, 200) && near(c[0], 1 / 6, 0.001) && near(c[2], 1 / 6, 0.001) && c[1] === 0 && c[3] === 0, c);
    const im = () => T.shapeEl(page, pic()).querySelector('.op-pic img');
    const r = im().getBoundingClientRect();
    check('...so that the picture is drawn in its own proportions again', near(r.width / r.height, 1.5, 0.02), [r.width, r.height]);
    // a tall frame: the top and bottom go
    T.select(page, pic());
    T.setGeom('w', 60); T.setGeom('h', 200);
    T.fitPicture('fill');
    await wait(200);
    const c2 = pic().crop || [];
    check('in a tall frame Fill cuts off the left and right instead... the picture still isn\'t squashed', near(c2[0], (1 - 0.3 / 1.5) / 2, 0.001) && near(c2[2], c2[0], 0.0001) && c2[1] === 0, c2);
    T.fitPicture('fit');
    await wait(200);
    check('Fit after that shows the whole picture again', !pic().crop && near(pic().w / pic().h, 1.5, 0.001), [pic().w, pic().h, pic().crop]);
    T.select(page, null);
    check('with no picture selected, Fit says so and changes nothing', T.fitPicture('fit') === 0);

    // ---- see-through
    log('--- see-through');
    T.select(page, pic());
    T.syncToolbar();
    $('pictransp').value = '40';
    $('pictransp').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(300);
    check('See-through 40% is kept with the picture', pic().transparency === 0.4, pic().transparency);
    check('...and drawn', near(parseFloat(getComputedStyle(im()).opacity), 0.6, 0.001), getComputedStyle(im()).opacity);
    $('picmark').click();
    await wait(300);
    check('Watermark makes it faint (80% see-through), and the button shows it', pic().transparency === 0.8 && $('picmark').classList.contains('on') && $('pictransp').value === '80', [pic().transparency, $('pictransp').value]);
    $('picmark').click();
    await wait(300);
    check('Watermark again makes it solid', !pic().transparency && !$('picmark').classList.contains('on') && getComputedStyle(im()).opacity === '1', pic().transparency);
    T.setPicture({ transparency: 5 });
    await wait(150);
    check('a picture can\'t be made to vanish altogether (95% at most)', pic().transparency === 0.95, pic().transparency);
    T.setPicture({ transparency: 0.8, gray: true });
    await wait(150);
    $('picreset').click();
    await wait(300);
    check('Reset takes the see-through off with the other adjustments', !pic().transparency && !pic().gray);
    T.setPicture({ transparency: 0.8 });
    await wait(200);
    // a thumbnail picture of the page shows the faint picture (the page-as-picture path)
    const b64 = await T.pagePicture(page, 48, 'png');
    check('a picture of the page can be made with the watermark on it', typeof b64 === 'string' && b64.length > 500 && b64.startsWith('iVBOR'), b64 && b64.length);
    const jpg = await T.pagePicture(page, 48, 'jpg');
    check('...as a JPG too', typeof jpg === 'string' && jpg.startsWith('/9j/'), jpg && jpg.slice(0, 8));
    T.send({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'pic-look.docx' });
    await wait(2500);

    // ---- every page as a picture
    log('--- pages as pictures');
    T.showTab('home');
    $('filebtn').click();
    await wait(200);
    document.querySelector('#filenav [data-pane="export"]').click();
    await wait(200);
    check('File > Export offers pictures of every page, as PNG and as JPG', !!$('pngall').offsetParent && !!$('jpgall').offsetParent && /PNG/.test($('pngall').textContent) && /JPG/.test($('jpgall').textContent));
    const total = T.doc().pages.length;
    T.exportPages.path = out + 'pagepics';
    $('pngall').click();
    check('the pictures are being made', await waitFor(() => T.pagesBusy(), 3000) && $('file').hidden);
    const done = await waitFor(() => !T.pagesBusy() && /Saved \d+ pictures? in the folder/.test($('notes').textContent), 120000);
    check('...and a message says how many were saved, and where', done && new RegExp(`Saved ${total} pictures in the folder`).test($('notes').textContent) && /pictures\u201d/.test($('notes').textContent), $('notes').textContent);
    check('the publication is as it was (not marked as changed by the export, still editable)', T.doc().pages.length === total && total === pages0 + 1 && !T.state().busy);
    await wait(300);
    T.exportPages('jpg');
    const done2 = await waitFor(() => !T.pagesBusy() && /pictures \(2\)/.test($('notes').textContent), 120000);
    check('doing it again (as JPG) makes a second folder, and writes over nothing', done2, $('notes').textContent);
    // ---- a Word document whose pages are pictures (0.3.54)
    log('--- Word, pages as pictures');
    $('filebtn').click();
    await wait(200);
    document.querySelector('#filenav [data-pane="export"]').click();
    await wait(200);
    check('File > Export offers a Word document to edit and one of pages as pictures', !!$('docx').offsetParent && !!$('docxpics').offsetParent && /to edit/.test($('docx').textContent) && /pages as pictures/.test($('docxpics').textContent));
    T.exportPages.path = out + 'pic-pages.docx';
    $('docxpics').click();
    check('the pictures for it are being made', await waitFor(() => T.pagesBusy(), 3000));
    const done3 = await waitFor(() => !T.pagesBusy() && /Exported pic-pages\.docx/.test($('notes').textContent), 180000);
    check('...and a message says the document was exported', done3, $('notes').textContent);
    check('the publication is as it was', T.doc().pages.length === total && !T.state().busy);
    log('PAGES ' + total);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
