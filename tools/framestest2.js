// Automated check of Publisher's own empty picture frames (0.3.85), run inside a debug build on
// the file tools\makeprobe22.vbs has Publisher make: tools\suites.ps1 framestest2
const T = OpenPubApp.test;
const send = (o) => window.ipc.postMessage(JSON.stringify(o));
const log = (t) => send({ cmd: 'log', text: String(t) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
(async () => {
  try {
    await wait(1200);
    T.quiet(true); // (no file window)
    const doc = T.doc(), all = doc.pages[0].shapes, f = all.filter((s) => s.placeholder);
    check('three empty picture frames are read as such', f.length === 3, all.map((s) => [s.kind, s.placeholder]));
    check('and none is reported as a lost picture', !(doc.losses && doc.losses.picture), doc.losses);
    check('the real picture is a picture', all.some((s) => s.image != null && !s.placeholder));
    check('the rectangle is still a rectangle', all.some((s) => s.kind === 'shape' && !s.placeholder));
    check('each offers to take a picture', f.every((s) => T.shapeEl(0, s).querySelector('.op-ask')));
    check('a frame keeps its line, fill and turn', f.some((s) => s.line && s.line.width === 3 && s.fill && s.fill.color === '#fff0c8') && f.some((s) => Math.round(s.rotation) === 20), f);
    send({ cmd: 'uiPicture', name: 'frames-pub' }); await wait(500);
    T.select(0, f[2]);
    OpenPubApp.picturesAdded([{ index: all.find((s) => s.image != null).image, w: 300, h: 300 }], null); await wait(150);
    check('a picture fills the turned frame', f[2].image != null && !f[2].placeholder && Math.round(f[2].rotation) === 20 && !!f[2].crop, f[2]);
  } catch (e) { check('no error', false, e.stack); }
  log(`SUMMARY: ${okN} ok, ${failN} failed`);
  send({ cmd: 'dirty', value: false });
  send({ cmd: 'quit' });
})();
