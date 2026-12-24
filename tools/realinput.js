// Shared by the suites that start with "// with: realinput.js" (tools/runtest.ps1 puts it in front
// of them). The mouse and the keys are REAL ones, sent through the web view's own input (the test
// aid "cdp"), so they land on whatever is really under the pointer or has the keyboard. An event
// made up in the page goes straight to the element it is sent to, and hides anything in the way.
// Never press Ctrl+C, X or V here: that is the person's own clipboard.
const T = OpenPubApp.test, aid = (o) => window.ipc.postMessage(JSON.stringify(o)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (t) => aid({ cmd: 'log', text: String(t) });
const $ = (id) => document.getElementById(id), S = () => T.state();
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); return !!cond; };
const until = async (f, ms) => { for (let t = 0; t < (ms || 3000); t += 30) { if (f()) return true; await wait(30); } return false; };
const near = (a, b, d) => Math.abs(a - b) <= (d == null ? 0.6 : d);
const CTRL = 2, SHIFT = 8, ALT = 1;
const mouse = (type, x, y, o) => aid({ cmd: 'cdp', method: 'Input.dispatchMouseEvent', params: Object.assign({ type, x, y, button: 'none', buttons: 0, clickCount: 0, modifiers: 0 }, o) });
const moveTo = async (p) => { mouse('mouseMoved', ...p); await wait(30); };
/** A real click: [x, y] of the window; o: { mods, n (2: the second of a double-click), right }. */
const click = async (p, o) => {
  o = o || {};
  const b = o.right ? { button: 'right', buttons: 2 } : { button: 'left', buttons: 1 }, m = { modifiers: o.mods || 0 };
  mouse('mouseMoved', ...p, m); await wait(30);
  for (let n = 1; n <= (o.n || 1); n++) {
    mouse('mousePressed', ...p, Object.assign({ clickCount: n }, b, m)); await wait(25);
    mouse('mouseReleased', ...p, Object.assign({ clickCount: n, button: b.button }, m)); await wait(35);
  }
  await wait(110);
};
const dbl = (p) => click(p, { n: 2 });
/** A real drag from a to b; `during` runs just before the button comes up. */
const drag = async (a, b, mods, during) => {
  const m = { modifiers: mods || 0 };
  mouse('mouseMoved', ...a, m); await wait(20);
  mouse('mousePressed', ...a, Object.assign({ button: 'left', buttons: 1, clickCount: 1 }, m)); await wait(30);
  for (let i = 1; i <= 6; i++) { mouse('mouseMoved', a[0] + (b[0] - a[0]) * i / 6, a[1] + (b[1] - a[1]) * i / 6, Object.assign({ button: 'left', buttons: 1 }, m)); await wait(16); }
  if (during) await during();
  mouse('mouseReleased', ...b, Object.assign({ button: 'left', clickCount: 1 }, m)); await wait(140);
};
const VK = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, ' ': 32, F3: 114, ContextMenu: 93 };
/** A real key: press('b', CTRL), press('ArrowLeft', SHIFT + CTRL), press('F7'). */
const press = async (key, mods) => {
  mods = mods || 0;
  if ((mods & CTRL) && /^[cxv]$/i.test(key)) throw new Error('not the clipboard');
  const f = /^F(\d+)$/.exec(key), vk = f ? 111 + +f[1] : VK[key] || (/[a-z0-9]/i.test(key) ? key.toUpperCase().charCodeAt(0) : key === '.' ? 190 : 222);
  const code = f ? key : key === ' ' ? 'Space' : key.length > 1 ? key : /\d/.test(key) ? 'Digit' + key : /[a-z]/i.test(key) ? 'Key' + key.toUpperCase() : '';
  const text = mods & (CTRL | ALT) ? '' : key === 'Enter' ? '\r' : key.length === 1 ? key : '';
  const base = { key, code, windowsVirtualKeyCode: vk, modifiers: mods };
  aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type: text ? 'keyDown' : 'rawKeyDown' }, base, text ? { text } : {}) });
  aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type: 'keyUp' }, base) });
  await wait(35);
};
const type = async (s) => { for (const ch of s) await press(ch === '\n' ? 'Enter' : ch, /[A-Z]/.test(ch) ? SHIFT : 0); await wait(80); };
const mid = (el, fx, fy) => { const r = el.getBoundingClientRect(); return [r.left + r.width * (fx == null ? 0.5 : fx), r.top + r.height * (fy == null ? 0.5 : fy)]; };
/** Whether a click in the middle of an element reaches it (or the box or label it is part of). */
const reach = (el) => {
  const h = document.elementFromPoint(...mid(el));
  if (h && (h === el || el.contains(h) || h.contains(el) && h.closest('label') && h.closest('label').contains(el))) return true;
  return h ? (h.id ? '#' + h.id : h.tagName + '.' + h.className) : 'nothing there';
};
/** Clicks a control by its id as a person does: its tab, then its folded group, are opened first. */
const tap = async (id, o) => {
  const el = typeof id === 'string' ? $(id) : id, panel = el.closest('.panel');
  if (panel && panel.hidden) { await click(mid($('t-' + panel.id.slice(2)))); await wait(80); }
  const pop = el.closest('.pop'), grp = el.closest('.grp');
  if (!el.getClientRects().length && grp && !pop && grp.querySelector('.gfold')) { await click(mid(grp.querySelector('.gfold'))); await wait(80); }
  const r = el.getClientRects().length ? reach(el) : 'not shown';
  if (r !== true) check(`${typeof id === 'string' ? id : el.title || el.textContent} can be clicked`, false, r);
  await click(mid(el), o);
};
/** Chooses from a drop-down list with the mouse. */
const choose = async (id, value) => {
  const s = $(id), i = [...s.options].findIndex((o) => o.value === String(value));
  await tap(id);
  const row = [...document.querySelectorAll('#listpop .pr')].find((d) => d.opIndex === i);
  if (!row) { check(`${id} opens its list`, false, value); return; }
  row.scrollIntoView({ block: 'nearest' }); await wait(30); { const r = reach(row); if (r !== true) check(`a choice of ${id} can be clicked`, false, r); }
  await click(mid(row));
};
/** Types a value in a box on the ribbon, and Enter. */
const fill = async (id, value) => { await tap(id); await press('a', CTRL); await type(String(value)); await press('Enter'); await wait(120); };
const page = () => S().current, shapes = () => T.doc().pages[page()].shapes;
const words = (o) => o.paras.map((p) => p.runs.map((r) => r.text).join('')).join('/').replace(/\u00ad/g, '');
/** The object as it is now (Undo puts copies in place of the objects of a page). */
const live = (s) => shapes().find((x) => x.seq === s.seq) || s;
const el = (s) => T.shapeEl(page(), live(s));
/** Where a place on the page (points) is in the window. */
const at = (x, y) => { const r = T.sheets()[page()].el.getBoundingClientRect(), k = r.width / T.doc().width; return [r.left + x * k, r.top + y * k]; };
/** The place of the i-th letter (its left edge) of a word shown in a shape. */
const letter = (s, word, i) => {
  const w = document.createTreeWalker(el(s), NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    // (places are counted without the hyphenation points the page has in its words)
    const real = []; let t = '';
    [...n.nodeValue].forEach((ch, k) => { if (!/[\u00ad\u200b]/.test(ch)) { real.push(k); t += ch; } });
    const o = t.indexOf(word);
    if (o < 0) continue;
    const k = real[o + (i || 0)], r = document.createRange();
    r.setStart(n, k); r.setEnd(n, k + 1);
    const b = r.getBoundingClientRect();
    return [b.left + 1, b.top + b.height / 2];
  }
  return null;
};
const selText = () => String(getSelection()).replace(/\u00ad/g, '');
const png = (w, h, c) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, w, h); return cv.toDataURL('image/png').split(',')[1]; };
/** A new empty page to work on, all of it in view. */
const start = async () => {
  await wait(1100);
  T.quiet(true);
  T.addPage(); await wait(200);
  T.setZoom ? T.setZoom('fit-page') : null;
  await choose('zoom', 'fit-page'); await wait(250);
};
const finish = () => { log(`SUMMARY ${okN} OK, ${failN} failed`); aid({ cmd: 'dirty', value: false }); aid({ cmd: 'quit' }); };
const suite = async (parts) => {
  try { await start(); } catch (e) { check('the test starts', false, String(e && e.stack || e)); }
  for (const [name, fn] of parts) {
    try { await fn(); } catch (e) { check(name + ': no error', false, String(e && e.stack || e).slice(0, 400)); }
    // (each part starts from nothing selected, nothing open)
    await press('Escape'); await press('Escape'); T.commitEdit(); T.select(page(), null); await wait(60);
  }
  finish();
};
