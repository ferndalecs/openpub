// Automated check of guides (0.3.66), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\guidetest.js
// The margins are drawn on every page, and guides are dragged out of the rulers. Here:
//   - the margin box is where objects snap to the margins, and goes with "Guides" switched off;
//   - a guide dragged out of the top ruler is a line across every page; out of the left one,
//     a line down; objects snap to them;
//   - a guide is moved by dragging it, and removed by dragging it off the page;
//   - guides are kept in the publication and are never part of a printout.
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  try {
    await wait(1500);
    T.goTo(0);
    await wait(400);
    const doc = T.doc();
    const sheet = () => T.sheets()[0].el;
    const k = () => sheet().getBoundingClientRect().width / doc.width;
    const lines = (axis) => [...sheet().querySelectorAll(':scope > .guideline.' + axis)];
    const pos = (e, axis) => { const r = e.getBoundingClientRect(), s = sheet().getBoundingClientRect(); return axis === 'h' ? ((r.top + r.bottom) / 2 - s.top) / k() : ((r.left + r.right) / 2 - s.left) / k(); };

    // ---- the margins
    const mb = sheet().querySelector(':scope > .marginbox');
    const mr = mb && mb.getBoundingClientRect(), sr = sheet().getBoundingClientRect();
    check('the margins are drawn on the page, 1.27 cm in', !!mb && near((mr.left - sr.left) / k(), 36, 0.6) && near((sr.bottom - mr.bottom) / k(), 36, 0.6) && getComputedStyle(mb).pointerEvents === 'none', mr && [(mr.left - sr.left) / k(), (sr.bottom - mr.bottom) / k()]);
    check('...where objects snap to them', T.snapTargets(0, null).xs.includes(36) && T.snapTargets(0, null).ys.includes(doc.height - 36));
    check('there are no guides to begin with', lines('h').length === 0 && lines('v').length === 0 && !doc.guides);

    // ---- a guide out of the top ruler: a real drag
    const hr = $('hruler').getBoundingClientRect();
    const y = sr.top + 150 * k(), x = sr.left + 100 * k();
    $('hruler').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 5, clientX: x, clientY: hr.top + 5 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 5, clientX: x, clientY: y - 30 }));
    await wait(100);
    const live = sheet().querySelector(':scope > .guideline.live');
    check('dragging out of the top ruler shows a line across the page under the pointer', !!live && near(pos(live, 'h'), 150 - 30 / k(), 1.5), live && pos(live, 'h'));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 5, clientX: x, clientY: y }));
    await wait(300);
    check('...and letting go leaves a guide there', lines('h').length === 1 && near(pos(lines('h')[0], 'h'), 150, 0.6) && T.doc().guides && T.doc().guides.h.length === 1 && near(T.doc().guides.h[0], 150, 0.6), [lines('h').length, T.doc().guides]);
    check('...on every page that is drawn', T.sheets().filter((s) => s && s.rendered).every((s) => s.el.querySelector(':scope > .guideline.h')));
    check('...and the publication has unsaved changes', T.state().dirty === true);

    // ---- a guide down the page, and snapping
    check('a guide can be put at a place by its number', T.addGuide('v', 200) === true && lines('v').length === 1 && near(pos(lines('v')[0], 'v'), 200, 0.6));
    const tg = T.snapTargets(0, null);
    check('objects snap to guides', tg.xs.includes(200) && tg.ys.some((v) => near(v, 150, 0.6)) && T.snap1([197], tg.xs, 5).at === 200, [T.snap1([197], tg.xs, 5)]);
    check('a guide off the page isn\'t made', T.addGuide('v', doc.width + 50) === false && T.addGuide('x', 10) === false && lines('v').length === 1);

    // ---- moving one, and dragging it off the page
    const g = lines('v')[0], gr = g.getBoundingClientRect();
    g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 6, clientX: gr.left + 3, clientY: sr.top + 300 * k() }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 6, clientX: sr.left + 320 * k(), clientY: sr.top + 300 * k() }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 6, clientX: sr.left + 320 * k(), clientY: sr.top + 300 * k() }));
    await wait(300);
    check('a guide is moved by dragging it', lines('v').length === 1 && near(pos(lines('v')[0], 'v'), 320, 0.8) && near(T.doc().guides.v[0], 320, 0.8), T.doc().guides);
    const g2 = lines('v')[0], r2 = g2.getBoundingClientRect();
    g2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 7, clientX: r2.left + 3, clientY: sr.top + 300 * k() }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 7, clientX: sr.left - 60, clientY: sr.top + 300 * k() }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, clientX: sr.left - 60, clientY: sr.top + 300 * k() }));
    await wait(300);
    check('...and removed by dragging it off the page', lines('v').length === 0 && T.doc().guides.v.length === 0 && lines('h').length === 1, T.doc().guides);

    // ---- kept in the publication; never printed; switched off
    check('guides are kept in the publication', /"guides":\{"h":\[150(\.\d+)?\],"v":\[\]\}/.test(OpenPubApp.docJson()), (OpenPubApp.docJson().match(/"guides":[^}]*\}/) || [])[0]);
    const css = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch (err) { return []; } })
      .filter((r) => r.media && /print/.test(r.media.mediaText)).flatMap((r) => [...r.cssRules]).map((r) => r.cssText);
    check('...and are never printed: nor are the margins', css.some((t) => /\.guideline/.test(t) && /\.marginbox/.test(t) && /display:\s*none/.test(t)));
    check('...they are laid over the sheet, not put in the page', !sheet().querySelector('.op-page .guideline, .op-page .marginbox'));
    $('guides').click();
    await wait(200);
    check('with "Guides" switched off the margins and guides go', !sheet().querySelector(':scope > .guideline, :scope > .marginbox') && !T.snapTargets(0, null).ys.some((v) => near(v, 150, 0.6)) && T.snapTargets(0, null).xs.includes(36));
    $('guides').click();
    await wait(200);
    check('...and come back when it is switched on', lines('h').length === 1 && !!sheet().querySelector(':scope > .marginbox'));
    T.removeAllGuides();
    check('all the guides can be taken off', lines('h').length === 0 && !T.doc().guides, [lines('h').length, T.doc().guides, sheet().querySelectorAll('.guideline').length]);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
