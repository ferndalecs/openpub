// Automated checks of getting into text with the mouse and keyboard: a double-click puts the cursor
// where clicked, a click on a text box that is already selected does too (a drag still moves it),
// a click under the last line goes to the nearest line, a double-click while typing keeps the
// typing working, F2 starts typing, and the pointer and status bar say what a click will do.
// Run inside a debug build:
//   openpub.exe <file.pub> --eval=tools/clicktest.js
// Works on any publication (it adds its own boxes). Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
const pagesEl = $('pages');
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : ''));
};
const S = () => T.state();
const textOf = (o) => o.paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
const pe = (target, type, x, y, opts = {}) => target.dispatchEvent(new PointerEvent(type, Object.assign({ bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, isPrimary: true }, opts)));
const under = (p) => document.elementFromPoint(p.x, p.y);
// one click, as the browser sends it: down on what is under the pointer, up on the page area
const click = (p, opts = {}) => { pe(under(p), 'pointerdown', p.x, p.y, opts); pe(pagesEl, 'pointerup', p.x, p.y, opts); };
// a double-click: two clicks, then the dblclick event on what is under the pointer by then
const dbl = (p) => {
  click(p);
  click(p);
  under(p).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, detail: 2 }));
};
const drag = (from, to) => {
  const o = { altKey: true };
  pe(under(from), 'pointerdown', from.x, from.y, o);
  for (let i = 1; i <= 4; i++) pe(pagesEl, 'pointermove', from.x + (to.x - from.x) * i / 4, from.y + (to.y - from.y) * i / 4, o);
  pe(pagesEl, 'pointerup', to.x, to.y, o);
};
const key = (k, opts = {}) => $('view').dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, opts)));
const type = (t) => document.execCommand('insertText', false, t);

const TEXT = 'The quick brown fox jumps over the lazy dog.\nSecond line here.';
/** The screen point at the left edge (plus a pixel) of the i-th letter of a word in a box's text. */
function letterAt(page, shape, word, i) {
  const el = T.shapeEl(page, shape);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const at = n.nodeValue.indexOf(word);
    if (at < 0) continue;
    const r = document.createRange();
    r.setStart(n, at + i);
    r.setEnd(n, at + i + 1);
    const b = r.getBoundingClientRect();
    return { x: b.left + 1, y: b.top + b.height / 2 };
  }
  return null;
}
const boxRect = (page, shape) => T.shapeEl(page, shape).getBoundingClientRect();
/** The text the cursor is in is the box on the page now (not one taken off it by a redraw). */
const liveCaret = (page, shape) => {
  const a = document.activeElement;
  return !!a && a.isConnected && a.classList.contains('op-flow') && T.shapeEl(page, shape).contains(a);
};
const reset = async () => { T.commitEdit(); T.select(0, null); await wait(80); };

(async () => {
  try {
    const page = S().current;
    const shapes = () => T.doc().pages[page].shapes;
    const last = () => shapes()[shapes().length - 1];

    // ---- a box with two lines of text and room under them, and a second box beside it
    T.addText();
    await wait(150);
    type('Other box');
    T.commitEdit();
    let other = last();
    T.setGeom('x', 400); T.setGeom('y', 60); T.setGeom('w', 120); T.setGeom('h', 60);
    T.addText();
    await wait(150);
    type(TEXT);
    T.commitEdit();
    let box = last();
    T.setGeom('x', 60); T.setGeom('y', 60); T.setGeom('w', 320); T.setGeom('h', 220);
    // (undo puts back a copy of the page: the boxes are found again after it)
    const again = () => {
      box = shapes().find((s) => s.text && textOf(s.text).startsWith('The quick'));
      other = shapes().find((s) => s.text && textOf(s.text) === 'Other box');
    };
    T.goTo(page);
    await reset();
    let undo0 = S().undo;

    // ---- a single click on a box that isn't selected only selects it
    let p = letterAt(page, box, 'quick', 0);
    click(p);
    await wait(60);
    check('a click on a text box selects it', S().sel && S().sel.shape === box && !S().editing);
    check('...and the status bar says how to type in it', $('selinfo').textContent.includes('click in it or start typing'), $('selinfo').textContent);

    // ---- the pointer: an I-beam over the selected box, arrows over another object
    pe(under(p), 'pointermove', p.x, p.y, { buttons: 0 });
    const sheetEl = T.sheets()[page].el;
    check('the pointer is an I-beam over the selected text box', sheetEl.style.cursor === 'text', sheetEl.style.cursor);
    const ob = boxRect(page, other);
    const op = { x: ob.left + ob.width / 2, y: ob.top + ob.height / 2 };
    pe(under(op), 'pointermove', op.x, op.y, { buttons: 0 });
    check('...and the move arrows over another object', sheetEl.style.cursor === 'move', sheetEl.style.cursor);
    const hb = document.querySelector('.sheet .hoverbox');
    const obr = boxRect(page, other);
    const hbr = hb && hb.getBoundingClientRect();
    check('...whose edges are outlined', !!hb && Math.abs(hbr.left - obr.left) < 2 && Math.abs(hbr.width - obr.width) < 2, hbr && [hbr.left, obr.left, hbr.width, obr.width]);
    pe(pagesEl, 'pointerleave', 0, 0, { buttons: 0, bubbles: false });
    check('...and the outline goes when the pointer leaves the pages', !document.querySelector('.sheet .hoverbox'));
    pe(under(p), 'pointermove', p.x, p.y, { buttons: 0 });
    check('the selected box itself gets no extra outline', !document.querySelector('.sheet .hoverbox'));

    // ---- rulers: shown, the selected box's extent shaded on them, and they can be turned off
    const hr = $('hruler');
    check('rulers are shown along the top and left', hr.offsetHeight >= 14 && $('vruler').offsetWidth >= 14, [hr.offsetHeight, $('vruler').offsetWidth]);
    await wait(120);
    const px = (c, x, y) => {
      const d = window.devicePixelRatio || 1;
      return [...c.getContext('2d').getImageData(Math.round(x * d), Math.round(y * d), 1, 1).data];
    };
    const sb = boxRect(page, box), hrr = hr.getBoundingClientRect();
    const mid = px(hr, sb.left + sb.width / 2 - hrr.left, 2);
    check("the selected box's extent is shaded on the ruler", mid[2] > mid[0] + 15, mid);
    const before = $('view').clientWidth;
    $('rulers').click();
    await wait(200);
    check('...the Rulers box turns them off, giving the pages the room', hr.offsetParent === null && $('view').clientWidth > before, [before, $('view').clientWidth]);
    $('rulers').click();
    await wait(200);
    check('...and on again', hr.offsetHeight >= 14);

    // ---- the ribbon: the Home tab's groups stay on one row (small buttons lose their names first)
    const gs = [...$('p-home').children].filter((g) => g.offsetParent);
    check('the Home tab is one row of groups', gs.every((g) => g.offsetTop === gs[0].offsetTop), gs.map((g) => g.offsetTop));
    check('...with the Objects group on it (Draw Text Box)', !!$('h-addtext') && !$('h-addtext').disabled && $('h-addtext').offsetParent !== null);

    // ---- a second click (not a drag) types where clicked
    click(p);
    await wait(60);
    check('a click on the selected box starts typing', S().editing && liveCaret(page, box));
    check('...and the status bar says so', $('selinfo').textContent.includes('typing'), $('selinfo').textContent);
    type('X');
    T.commitEdit();
    await wait(60);
    check('...with the cursor where clicked', textOf(box.text).startsWith('The Xquick brown'), textOf(box.text));
    check('...as one undo step', S().undo === undo0 + 1, S().undo - undo0);
    T.undo(); again();
    await wait(60);
    check('undo takes the typing out', textOf(box.text) === TEXT, textOf(box.text));
    await reset();

    // ---- a drag on the selected box still moves it
    p = letterAt(page, box, 'quick', 0);
    click(p);
    await wait(60);
    const x0 = box.x;
    drag(p, { x: p.x + 40, y: p.y + 10 });
    await wait(60);
    check('a drag on the selected box moves it, without typing', box.x > x0 + 5 && !S().editing, [x0, box.x, S().editing]);
    T.undo(); again();
    await reset();

    // ---- a double-click on a box that isn't selected types where clicked
    p = letterAt(page, box, 'brown', 2);
    dbl(p);
    await wait(60);
    check('a double-click starts typing', S().editing && liveCaret(page, box));
    const s = window.getSelection();
    check('...with the cursor (not a selection) where clicked', s.isCollapsed, String(s));
    type('Y');
    // ---- a double-click on a word while typing in that box: the typing goes on
    const q = letterAt(page, box, 'lazy', 1);
    pe(under(q), 'pointerdown', q.x, q.y);
    pe(pagesEl, 'pointerup', q.x, q.y);
    under(q).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: q.x, clientY: q.y, detail: 2 }));
    await wait(60);
    check('a double-click while typing keeps the cursor in the text on the page', S().editing && liveCaret(page, box));
    type('Z');
    T.commitEdit();
    await wait(60);
    const t1 = textOf(box.text);
    // (where the second letter goes is the browser's own business: a real double-click selects the word)
    check('...and the text typed before and after it is kept', t1.startsWith('The quick brY') && t1.includes('Z'), t1);
    T.undo(); again();
    await reset();

    // ---- a click under the last line types at the end of it
    click(letterAt(page, box, 'quick', 0));
    await wait(60);
    const br = boxRect(page, box);
    click({ x: br.left + br.width - 12, y: br.bottom - 12 });
    await wait(60);
    check('a click under the text starts typing', S().editing && liveCaret(page, box));
    type('W');
    T.commitEdit();
    await wait(60);
    check('...at the end of the last line', textOf(box.text) === TEXT + 'W', textOf(box.text));
    T.undo(); again();
    await reset();

    // ---- F2 types at the end of the selected box
    T.select(page, box);
    await wait(60);
    key('F2');
    await wait(60);
    check('F2 starts typing in the selected box', S().editing && liveCaret(page, box));
    type('V');
    T.commitEdit();
    await wait(60);
    check('...at the end of its text', textOf(box.text) === TEXT + 'V', textOf(box.text));
    T.undo(); again();
    await reset();

    // ---- an empty text box: a double-click anywhere in it types in it
    T.addText();
    await wait(150);
    T.commitEdit();
    const empty = last();
    T.setGeom('x', 60); T.setGeom('y', 320); T.setGeom('w', 200); T.setGeom('h', 80);
    await reset();
    T.shapeEl(page, empty).scrollIntoView({ block: 'center' });
    await wait(150);
    const er = boxRect(page, empty);
    const ep = { x: er.left + er.width - 10, y: er.bottom - 10 };
    const hitEl = under(ep);
    dbl(ep);
    await wait(60);
    check('a double-click in an empty text box starts typing', S().editing && liveCaret(page, empty),
      [S().editing, S().sel && S().sel.shape === empty, hitEl && hitEl.className, Math.round(er.left), Math.round(er.top), Math.round(er.width), Math.round(er.height), innerHeight, empty.y]);
    type('Fresh');
    T.commitEdit();
    await wait(60);
    check('...and the words go into it', textOf(empty.text) === 'Fresh', textOf(empty.text));

    // ---- clean up
    await reset();
    for (const sh of [empty, box, other]) { T.select(page, sh); T.removeSelected(); }
    await wait(60);
  } catch (e) {
    check('no error', false, String(e) + ' ' + e.stack);
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
