// The other half of tools/cliptest.js: run in ANOTHER window (another program running, with
// another publication open) straight after it:
//   tools\runtest.ps1 -File samples\year7-booklet.pub -Script tools\cliptest2.js
// Pastes the copy cliptest left with the program ("test-two-windows": a picture and a text
// box) and checks that both arrive in this publication - the picture as one of its own
// pictures, after the many it already has. Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const out = window.OPENPUB_OUT;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(60); } return false; };
const textOf = (o) => o.paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n');

(async () => {
  try {
    await wait(2000);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    const used = [];
    const walk = (v) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') for (const k in v) { if (k === 'image' && Number.isInteger(v[k])) used.push(v[k]); else walk(v[k]); }
    };
    walk(T.doc().pages);
    const top = Math.max(...used);
    check('this publication has pictures of its own', used.length > 5 && top >= 5, [used.length, top]);
    check('this window has copied nothing itself', T.clipId() === null);

    const n0 = shapes().length;
    let other = false;
    T.askClip('test-two-windows', () => { other = true; });
    const got = await waitFor(() => other || shapes().length !== n0, 10000);
    check('the copy made in the other window is pasted here', got && !other && shapes().length === n0 + 2, other ? 'the program had no such copy (run tools/cliptest.js first)' : shapes().length - n0);
    if (shapes().length === n0 + 2) {
      const [pic, box] = shapes().slice(n0);
      check('...a picture and a text box, selected', pic.kind === 'picture' && !!box.text && T.state().sel.shapes.length === 2, [pic.kind, box.kind]);
      check('...the words with their look', textOf(box.text) === 'Copied words' && box.text.paras[0].runs[0].bold === true && box.text.paras[0].runs[0].color === '#008000', box.text.paras[0].runs);
      check('...the picture numbered after this publication\'s own', pic.image > top, [top, pic.image]);
      check('...inside the page', pic.x >= -0.01 && pic.y >= -0.01 && pic.x + pic.w <= T.doc().width + 0.01 && pic.y + pic.h <= T.doc().height + 0.01, [pic.x, pic.y, pic.w, pic.h]);
      await wait(800);
      const im = T.shapeEl(page, pic).querySelector('img, image');
      const res = im ? await fetch(im.getAttribute('src') || im.getAttribute('href')) : null;
      const bytes = res ? new Uint8Array(await res.arrayBuffer()) : [];
      check('...and it is the picture that was copied there (drawn, a PNG)', !!res && res.ok && bytes[1] === 0x50 && bytes[2] === 0x4e, res && [res.status, bytes.length]);
      // the publication's own pictures are as they were
      const own = shapes().slice(0, n0).find((s) => s.kind === 'picture' && Number.isInteger(s.image));
      if (own) {
        const oi = T.shapeEl(page, own).querySelector('img, image');
        check('this publication\'s own pictures are untouched', !!oi && own.image <= top);
      }
      T.undo();
      await wait(300);
      check('Undo takes them back', shapes().length === n0);
    }
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
