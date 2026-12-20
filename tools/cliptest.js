// Automated check of copying objects between OpenPub windows (0.3.52), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\cliptest.js
// then, in another window (another program running), tools\cliptest2.js pastes what this one
// left behind. A copy of objects is kept in this window's memory and also, with its pictures,
// by the program (app/src/clip.rs); a paste asks the program whether the clipboard still holds
// such a copy. Here:
//   - a paste that brings the copy's id pastes this window's own copy at once;
//   - with the copy forgotten (as another window would be), the same objects come back from
//     the program's file: the picture too, numbered after this publication's pictures;
//   - the program's note of the clipboard's state decides when a paste brings no id;
//   - once something else has been copied, the paste does what it did before;
//   - the pasted objects are saved with the publication.
// The real clipboard is never written to (test runs keep their copies in out\clipboard-test).
// Prints OK / FAIL lines and a SUMMARY line.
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
const textOf = (o) => o.paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
/** Asks the program, as a paste does; resolves to 'pasted' or 'otherwise'. */
const ask = (mark, n0, shapes) => new Promise((res) => {
  let other = false;
  T.askClip(mark, () => { other = true; });
  const t0 = Date.now();
  const tick = () => {
    if (other) res('otherwise');
    else if (shapes().length !== n0) res('pasted');
    else if (Date.now() - t0 > 6000) res('nothing');
    else setTimeout(tick, 50);
  };
  tick();
});

(async () => {
  try {
    await wait(1500);
    T.addPage();
    await wait(400);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    const last = () => shapes()[shapes().length - 1];

    // ---- three objects: a picture, a text box, a linked rectangle
    const cv = document.createElement('canvas');
    cv.width = 60; cv.height = 40;
    const g = cv.getContext('2d');
    g.fillStyle = '#c2185b'; g.fillRect(0, 0, 60, 40); g.fillStyle = '#ffeb3b'; g.fillRect(15, 10, 30, 20);
    const n00 = shapes().length;
    T.send({ cmd: 'pastePicture', data: cv.toDataURL('image/png').split(',')[1] });
    await waitFor(() => shapes().length === n00 + 1);
    await wait(200);
    const pic = last();
    T.select(page, pic); T.setGeom('x', 60); T.setGeom('y', 80); T.setGeom('w', 120); T.setGeom('h', 80);
    T.addText();
    await wait(200);
    document.execCommand('insertText', false, 'Copied words');
    T.commitEdit();
    await wait(200);
    const box = last();
    T.select(page, box); T.setGeom('x', 220); T.setGeom('y', 90);
    T.format({ bold: true, color: '#008000' });
    T.addBasic(1);
    await wait(150);
    const rect = last();
    T.select(page, rect); T.setGeom('x', 100); T.setGeom('y', 220);
    T.setLink('https://example.org/copied');
    await wait(200);
    check('a picture, a text box and a linked rectangle are on the page', pic.image != null && !!box.text && rect.link === 'https://example.org/copied', [pic.image, rect.link]);
    const img0 = pic.image;

    // ---- copying
    T.selectMany(page, [shapes().find((s) => s.seq === pic.seq), shapes().find((s) => s.seq === box.seq), shapes().find((s) => s.seq === rect.seq)]);
    check('Copy', T.copySel(false) === true && /^[a-z0-9-]{8,48}$/.test(T.clipId() || ''), T.clipId());
    const id = T.clipId();
    await wait(900); // (the program writes its file)

    // ---- this window's own copy: a paste that brings its id
    let n0 = shapes().length;
    check('a paste that brings the copy\'s id pastes this window\'s copy', await ask(id, n0, shapes) === 'pasted' && shapes().length === n0 + 3, shapes().length - n0);
    check('...a little down and to the right, as before', Math.abs(shapes()[n0].x - 72) < 0.01 && Math.abs(shapes()[n0].y - 92) < 0.01 && shapes()[n0].image === img0, [shapes()[n0].x, shapes()[n0].y, shapes()[n0].image]);
    T.undo();
    await wait(200);
    check('Undo takes the three back', shapes().length === n0);

    // ---- as another window: the copy comes from the program's file
    T.forgetClip();
    n0 = shapes().length;
    check('with the copy forgotten (as in another window), the paste gets it from the program', await ask(id, n0, shapes) === 'pasted' && shapes().length === n0 + 3, shapes().length - n0);
    const [p2, b2, r2] = shapes().slice(n0);
    check('...the same three objects, where they were', p2.kind === 'picture' && Math.abs(p2.x - 60) < 0.01 && Math.abs(p2.y - 80) < 0.01 && Math.abs(p2.w - 120) < 0.01 && !!b2.text && r2.kind === 'shape', [p2.kind, p2.x, p2.y, b2.kind, r2.kind]);
    check('...the words with their look', textOf(b2.text) === 'Copied words' && b2.text.paras[0].runs[0].bold === true && b2.text.paras[0].runs[0].color === '#008000', b2.text.paras[0].runs);
    check('...the link', r2.link === 'https://example.org/copied', r2.link);
    check('...with numbers of their own, and selected', new Set(shapes().map((s) => s.seq)).size === shapes().length && T.state().sel.shapes.length === 3 && T.state().sel.shapes.includes(p2));
    check('...and the picture as a new picture of this publication', Number.isInteger(p2.image) && p2.image !== img0 && p2.image > img0, [img0, p2.image]);
    await wait(600);
    const im = T.shapeEl(page, p2).querySelector('img, image');
    const loaded = im && (im.naturalWidth ? im.naturalWidth === 60 : true);
    check('...which is drawn', !!im && loaded, im && [im.tagName, im.naturalWidth]);
    const res = await fetch(im.getAttribute('src') || im.getAttribute('href'));
    const bytes = new Uint8Array(await res.arrayBuffer());
    check('...and is the picture that was copied (a PNG of the same size)', res.ok && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes.length > 60, [res.status, bytes.length]);
    // again: a little further down and to the right
    const n1 = shapes().length;
    await ask(id, n1, shapes);
    check('pasting it again puts it a little down and to the right', shapes().length === n1 + 3 && Math.abs(shapes()[n1].x - 72) < 0.01 && Math.abs(shapes()[n1].y - 92) < 0.01, [shapes()[n1].x, shapes()[n1].y]);
    T.undo();
    await wait(200);
    T.undo();
    await wait(200);
    check('Undo twice takes both pastes back', shapes().length === n0);

    // ---- without an id: the program's note of the clipboard's state decides
    T.send({ cmd: 'clipMark', id }); // (as the copy event does: "the clipboard is as it is now")
    await wait(300);
    n0 = shapes().length;
    const r1 = await ask('', n0, shapes);
    check('a paste with no id still gets the copy while nothing else has been copied', r1 === 'pasted' && shapes().length === n0 + 3, r1);
    T.undo();
    await wait(200);
    T.send({ cmd: 'clipMark', id, seq: 1 }); // (as if the clipboard had changed since)
    await wait(300);
    n0 = shapes().length;
    const r3 = await ask('', n0, shapes);
    check('once something else has been copied, the paste goes on to what it did before', r3 === 'otherwise' && shapes().length === n0, r3);
    const r4 = await ask('no-such-copy', n0, shapes);
    check('an id of a copy that isn\'t there gets nothing', r4 === 'otherwise' && shapes().length === n0, r4);

    // ---- a paste event (Ctrl+V) with the id on the clipboard
    T.select(page, null);
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Copied words');
    dt.setData('application/x-openpub-shapes', id);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    check('Ctrl+V with the copy\'s id on the clipboard pastes the objects, not their words', await waitFor(() => shapes().length === n0 + 3) && shapes().slice(n0).some((s) => s.kind === 'picture'), shapes().length - n0);
    // ---- text copied elsewhere still makes a text box
    const n2 = shapes().length;
    const dt2 = new DataTransfer();
    dt2.setData('text/plain', 'Words from somewhere else');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt2, bubbles: true, cancelable: true }));
    check('text copied in another program still makes a text box', await waitFor(() => shapes().length === n2 + 1) && !!last().text && textOf(last().text) === 'Words from somewhere else', shapes().length - n2);

    // ---- a page too small for where the objects were
    T.setPageSize(200, 200);
    await wait(500);
    n0 = shapes().length;
    await ask(id, n0, shapes);
    const moved = shapes().slice(n0);
    const x0 = Math.min(...moved.map((s) => s.x)), y0 = Math.min(...moved.map((s) => s.y));
    check('on a smaller page the objects are moved in from the edge, keeping their places among themselves', moved.length === 3 && x0 >= -0.01 && y0 >= -0.01 && Math.abs((moved[1].x - moved[0].x) - 160) < 0.01, moved.map((s) => [s.x, s.y]));
    T.undo(); await wait(200);
    T.undo(); await wait(400);

    // ---- saved with the publication
    const file = out + 'clip-pasted.opub';
    T.send({ cmd: 'save', doc: OpenPubApp.docJson(), path: file });
    check('the publication is saved', await waitFor(() => !T.state().dirty));
    const count = shapes().length, want = shapes().filter((s) => s.kind === 'picture').map((s) => s.image);
    T.send({ cmd: 'new', width: 595, height: 842 });
    await waitFor(() => T.doc().pages.length === 1);
    T.send({ cmd: 'openPath', path: file });
    await waitFor(() => T.doc().pages.length > page && T.doc().pages[page].shapes.length === count);
    await wait(800);
    const pics = T.doc().pages[page].shapes.filter((s) => s.kind === 'picture');
    const drawn = pics.map((s) => T.shapeEl(page, s).querySelector('img, image')).filter(Boolean);
    check('opened again, the pasted pictures are there', pics.length === want.length && pics.length >= 2 && drawn.length === pics.length, [pics.length, want.length, drawn.length]);

    // ---- left for another window (tools/cliptest2.js)
    T.selectMany(page, T.doc().pages[page].shapes.filter((s) => s.kind === 'picture').slice(0, 1).concat(T.doc().pages[page].shapes.filter((s) => s.text && textOf(s.text) === 'Copied words').slice(0, 1)));
    const two = T.state().sel.shapes.map((s) => JSON.parse(JSON.stringify(s)));
    T.send({ cmd: 'clipCopy', id: 'test-two-windows', doc: JSON.stringify({ width: T.doc().width, height: T.doc().height, pages: [{ shapes: two }] }) });
    await wait(1200);
    check('a copy is left for the next window (cliptest2)', two.length === 2);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
