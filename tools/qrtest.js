// Automated check of Insert > QR code (0.3.70), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\qrtest.js
// The address typed is made into a QR code by the program and added to the page as a picture.
// Saves out/qr-page.png, a picture of the page, which the runner reads the code from
// (tools/qrread.py): it must say the address. Prints OK / FAIL lines and a SUMMARY line.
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
const key = (k, el) => (el || window).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

(async () => {
  try {
    await wait(1500);
    T.addPage();
    await wait(400);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    T.showTab('insert');
    await wait(200);
    check('Insert has a QR code button', !!$('addqr') && !!$('addqr').offsetParent && !$('addqr').disabled);
    $('addqr').click();
    await wait(200);
    check('it asks for the address', !$('qrask').hidden && document.activeElement === $('qrtext') && $('qrtext').value === '');
    key('Enter', $('qrtext'));
    await wait(200);
    check('with nothing typed, nothing is added and the question stays', !$('qrask').hidden && shapes().length === 0);
    key('Escape');
    await wait(200);
    check('Esc adds nothing', $('qrask').hidden && shapes().length === 0);
    $('addqr').click();
    await wait(200);
    $('qrtext').value = 'www.example.org/openpub-qr';
    key('Enter', $('qrtext'));
    check('Enter adds a picture to the page', await waitFor(() => shapes().length === 1 && shapes()[0].image != null, 10000), shapes().map((s) => s.kind));
    await wait(600);
    const s = shapes()[0];
    check('...a square one, selected, big enough for a phone to read', !!s && Math.abs(s.w - s.h) < 0.5 && s.w >= 57 && T.state().sel && T.state().sel.shape === s, s && [s.w, s.h]);
    const img = T.shapeEl(page, s).querySelector('img');
    await waitFor(() => img && img.naturalWidth > 0, 5000);
    check('...made of whole squares of 8 dots with a white edge', !!img && img.naturalWidth === img.naturalHeight && img.naturalWidth % 8 === 0 && img.naturalWidth >= 8 * 29, img && img.naturalWidth);
    const cv = document.createElement('canvas');
    cv.width = cv.height = img.naturalWidth;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const px = (x, y) => [...g.getImageData(x, y, 1, 1).data];
    check('...with a see-through background: black squares, and nothing between them', px(2, 2)[3] === 0 && px(4 * 8 + 4, 4 * 8 + 4).join() === '0,0,0,255' && px(5 * 8 + 4, 5 * 8 + 4)[3] === 0, [px(2, 2), px(36, 36), px(44, 44)]);
    check('too long an address is refused with a reason', T.addQr('x'.repeat(601)) === false && /too long/.test($('notes').textContent) && T.addQr('   ') === false);
    T.select(page, null);
    await wait(200);
    const b64 = await T.pagePng(page, 150);
    T.send({ cmd: 'savePng', data: b64, name: 'qr-page', path: out + 'qr-page.png' });
    await wait(1500);
    check('a picture of the page is written (the runner reads the code from it)', true);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
