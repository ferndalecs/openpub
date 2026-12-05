// PDF export (0.3.18): pictures go into the PDF only as large as they are shown (220 dpi), not at
// the camera's size. Run inside a debug build on the Year 7 booklet (photos of 1600 pixels shown
// 2 cm wide):
//   openpub.exe samples/year7-booklet.pub --eval=tools/pdftest.js
// Writes out/pdf-y7.pdf; the runner checks its size (under 5 MB; it was 40 MB). Also writes
// out/pdfbook-y7.pdf, the booklet, which the runner checks with tools/bookpdf.py.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : ''));
};
(async () => {
  try {
    await wait(1000);
    T.exportPdf.path = OPENPUB_OUT + 'pdf-y7.pdf';
    T.exportPdf();
    // (the program is asked first which pictures go as a JPEG and a mask)
    for (let i = 0; i < 100 && ![...document.querySelectorAll('#pages img')].some((im) => /max=/.test(im.getAttribute('src') || '')); i++) await wait(100);
    // while the PDF is made, the pictures are asked for at the size they are shown
    const srcs = [...document.querySelectorAll('#pages img')].map((i) => i.getAttribute('src') || '');
    const sized = srcs.filter((s) => /[?&]max=\d+/.test(s));
    check('pictures are asked for at the size they are shown', sized.length >= 20, [sized.length, srcs.length]);
    const m = sized.map((s) => +s.match(/max=(\d+)/)[1]);
    check('...small ones small (a photo 2 cm wide: a couple of hundred pixels)', m.length && Math.min(...m) < 300, Math.min(...m));
    for (let i = 0; i < 1800 && T.state().busy; i++) await wait(100);
    check('the export finishes', !T.state().busy);
    // (the pages are drawn again a moment after: on a slow PC the check once looked before any
    // picture was back)
    for (let i = 0; i < 100 && !document.querySelector('#pages img'); i++) await wait(100);
    const after = [...document.querySelectorAll('#pages img')].map((i) => i.getAttribute('src') || '');
    check('...and the page shows the full pictures again', after.length > 0 && after.every((s) => !/max=/.test(s)), after.filter((s) => /max=/.test(s)).length);

    // printing (0.3.22): the same, at 300 dpi
    await T.preparePrintPictures();
    const printed = [...document.querySelectorAll('#pages img')].map((i) => i.getAttribute('src') || '').filter((s) => /max=/.test(s)).map((s) => +s.match(/max=(\d+)/)[1]);
    check('printing asks for the pictures at 300 dpi (more than the PDF\'s 220)', printed.length === m.length && Math.min(...printed) > Math.min(...m) && Math.round(Math.max(...printed) / Math.max(...m) * 100) >= 130, [Math.min(...printed), Math.min(...m)]);
    check('...every picture loaded first', T.lastMissing().length === 0, T.lastMissing());
    T.printRestore();
    await wait(300);
    for (let i = 0; i < 100 && !document.querySelector('#pages img'); i++) await wait(100);
    check('...and afterwards the full pictures again', [...document.querySelectorAll('#pages img')].every((i) => !/max=/.test(i.getAttribute('src') || '')));

    // the same publication as a PDF booklet (0.3.34): tools/bookpdf.py compares each half of
    // each sheet with the page of pdf-y7.pdf it should hold
    T.exportBookletPdf.path = OPENPUB_OUT + 'pdfbook-y7.pdf';
    T.exportBookletPdf();
    for (let i = 0; i < 50 && !document.getElementById('printbook-out'); i++) await wait(100);
    for (let i = 0; i < 1800 && T.state().busy; i++) await wait(100);
    check('a PDF booklet is written, every picture loaded first', !T.state().busy && T.lastMissing().length === 0, T.lastMissing());
  } catch (e) {
    check('no error', false, String(e && e.stack || e));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
