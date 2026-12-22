// Automated check of guides (0.3.66), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\guidetest.js
// The margins are drawn on every page, and guides are dragged out of the rulers. Here:
//   - the margin box is where objects snap to the margins, and goes with "Guides" switched off;
//   - a guide dragged out of the top ruler is a line across that page only, as in Publisher;
//     out of the left one, a line down; objects snap to them; one put on the master page is on
//     every page that uses it, and stays put from the pages;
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
    const pg = () => T.doc().pages[0];
    const mb = sheet().querySelector(':scope > .marginbox');
    const mr = mb && mb.getBoundingClientRect(), sr = sheet().getBoundingClientRect();
    check('the margins are drawn on the page, 1.27 cm in', !!mb && near((mr.left - sr.left) / k(), 36, 0.6) && near((sr.bottom - mr.bottom) / k(), 36, 0.6) && getComputedStyle(mb).pointerEvents === 'none', mr && [(mr.left - sr.left) / k(), (sr.bottom - mr.bottom) / k()]);
    check('...where objects snap to them', T.snapTargets(0, null).xs.includes(36) && T.snapTargets(0, null).ys.includes(doc.height - 36));
    check('there are no guides to begin with', lines('h').length === 0 && lines('v').length === 0 && !doc.guides && !pg().guides);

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
    check('...and letting go leaves a guide there', lines('h').length === 1 && near(pos(lines('h')[0], 'h'), 150, 0.6) && pg().guides && pg().guides.h.length === 1 && near(pg().guides.h[0], 150, 0.6), [lines('h').length, pg().guides]);
T.goTo(1); await wait(400);
    check('...on that page only', !T.sheets()[1].el.querySelector(':scope > .guideline') && !T.doc().pages[1].guides);
    T.goTo(0); await wait(400);
    T.undo(); await wait(300);
    check('...undo takes it back, and redo puts it there again', !lines('h').length && !pg().guides && (T.redo(), true) && await wait(300) === undefined && lines('h').length === 1);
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
    check('a guide is moved by dragging it', lines('v').length === 1 && near(pos(lines('v')[0], 'v'), 320, 0.8) && near(pg().guides.v[0], 320, 0.8), pg().guides);
    const g2 = lines('v')[0], r2 = g2.getBoundingClientRect();
    g2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 7, clientX: r2.left + 3, clientY: sr.top + 300 * k() }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 7, clientX: sr.left - 60, clientY: sr.top + 300 * k() }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, clientX: sr.left - 60, clientY: sr.top + 300 * k() }));
    await wait(300);
    check('...and removed by dragging it off the page', lines('v').length === 0 && pg().guides.v.length === 0 && lines('h').length === 1, pg().guides);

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
    check('all the guides can be taken off', lines('h').length === 0 && !pg().guides, [lines('h').length, pg().guides, sheet().querySelectorAll('.guideline').length]);

    // ---- on the master page: every page that uses it, moved only there
    $('mastermode').click(); await wait(300);
    check('a guide put on while the master page is open', T.addGuide('v', 100) === true && T.doc().masters.length === 1 && T.doc().masters[0].guides.v[0] === 100 && !pg().guides);
    $('mastershut').click(); await wait(300);
    T.goTo(1); await wait(400);
    const other = T.sheets()[1].el.querySelector(':scope > .guideline.v');
    check('...is on the other pages too, where it can\'t be dragged', !!other && other.classList.contains('fixed') && getComputedStyle(other).pointerEvents === 'none' && T.snapTargets(1, null).xs.includes(100));
    T.removeAllGuides();
    check('...or cleared', T.doc().masters[0].guides.v.length === 1);
    T.undo(); await wait(300);
    check('...and undo takes it off', !T.sheets()[1].el.querySelector(':scope > .guideline'));
    T.goTo(0); await wait(300);

    // ---- margins and columns
    T.showTab('page'); await wait(200);
    $('marginbtn').click(); await wait(150);
    check('Margins shows the ones in use', !$('marginpop').hidden && document.querySelector('[data-margin=moderate]').getAttribute('aria-pressed') === 'true' && $('mgl').value === '1.27' && $('mgcols').value === '1', [$('mgl').value, $('mgcols').value]);
    document.querySelector('[data-margin=wide]').click(); await wait(200);
    const mb2 = sheet().querySelector(':scope > .marginbox').getBoundingClientRect(), sr2 = sheet().getBoundingClientRect();
    check('Wide makes them 2.54 cm, and objects snap there', near((mb2.left - sr2.left) / k(), 72, 0.6) && T.snapTargets(0, null).xs.includes(72) && !T.snapTargets(0, null).xs.includes(36));
    check('three columns with a gap', T.setLayout({ left: 36, top: 36, right: 36, bottom: 36, columns: 3, column_gap: 20 }) === true && sheet().querySelectorAll(':scope > .colguide.v').length === 4);
    const one = (doc.width - 72 - 40) / 3, cg = T.columnGuides(0).v;
    check('...where Publisher has them', near(cg[0], 36 + one, 0.01) && near(cg[1], 56 + one, 0.01) && near(cg[3], doc.width - 36 - one, 0.01), cg);
    check('margins that leave no page are refused', T.setLayout({ left: doc.width }) === false && T.setLayout({ columns: 0 }) === false && T.doc().layout.columns === 3);
    T.undo(); T.undo(); await wait(300);
    check('undo puts the margins back', !T.doc().layout && !sheet().querySelector(':scope > .colguide') && T.layoutOf(0).left === 36);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
