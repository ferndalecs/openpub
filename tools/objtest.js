// Automated check of the Objects list (0.3.72), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\objtest.js
//   - the list has every object of the page, the front one first, and follows the page and
//     the selection; a click selects an object, also one that lies under another;
//   - the eye hides an object: not drawn, not printed, not found, and text no longer goes
//     round it; the padlock locks it: not moved, sized, turned or deleted; undo works.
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
(async () => {
  try {
    await wait(1200);
    T.addPage();
    await wait(300);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    const by = (seq) => shapes().find((s) => s.seq === seq);
    const last = () => shapes()[shapes().length - 1].seq;
    const put = (seq, x, y, w, h) => { T.select(page, by(seq)); T.setGeom('x', x); T.setGeom('y', y); T.setGeom('w', w); T.setGeom('h', h); };
    T.addText(); document.execCommand('insertText', false, 'The quick brown fox jumps over the lazy dog. '.repeat(6)); T.commitEdit();
    const text = last(); put(text, 60, 60, 300, 200);
    T.addBasic(1); const under = last(); put(under, 100, 300, 100, 60);
    T.addBasic(3); const over = last(); put(over, 90, 290, 200, 120);
    await wait(200);
    const viewW = $('view').getBoundingClientRect().width;

    // ---- the list
    check('Home has an Objects list button, and the list is closed to begin with', !!$('objbtn').closest('#p-home') && $('objpane').hidden);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', altKey: true, bubbles: true, cancelable: true }));
    await wait(300);
    const lis = () => [...document.querySelectorAll('#objlist li')];
    const row = (seq) => lis().find((l) => l.dataset.seq === String(seq));
    const hit = async (seq, what, more) => { row(seq).querySelector(`[data-do=${what}]`).dispatchEvent(new MouseEvent('click', Object.assign({ bubbles: true, cancelable: true }, more))); await wait(200); };
    const pr = $('objpane').getBoundingClientRect();
    check('Alt+F10 opens it at the right of the pages, inside the window', !$('objpane').hidden && $('objbtn').getAttribute('aria-pressed') === 'true' && pr.right <= innerWidth + 0.5 && $('view').getBoundingClientRect().right <= pr.left + 0.5 && $('view').getBoundingClientRect().width < viewW && pr.bottom <= innerHeight, [pr.left, pr.right, innerWidth]);
    check('it lists the page\'s objects, the front one first', lis().map((l) => +l.dataset.seq).join() === [over, under, text].join(), lis().map((l) => l.textContent));
    check('...by kind, and text by its words', row(under).textContent === 'Shape' && /^Text box: The quick brown/.test(row(text).textContent), lis().map((l) => l.textContent));
    check('...the selected one marked', row(over).classList.contains('on') && !row(under).classList.contains('on'));
    await hit(under, 'name');
    check('a click selects an object that lies under another', T.state().sel.shape === by(under) && row(under).classList.contains('on') && lis().filter((l) => l.classList.contains('on')).length === 1);
    await hit(text, 'name', { ctrlKey: true });
    check('Ctrl+click adds another', T.state().sel.shapes.length === 2 && row(text).classList.contains('on') && row(under).classList.contains('on'));
    await hit(under, 'name');
    $('objup').click(); await wait(250);
    check('Forward brings it in front, in the list too', lis()[0].dataset.seq === String(under) && shapes()[shapes().length - 1].seq === under, lis().map((l) => l.dataset.seq));
    $('objdown').click(); await wait(250);
    check('...and Backward sends it back', lis()[0].dataset.seq === String(over));

    // ---- hiding
    put(over, 200, 80, 120, 100);
    await wait(250);
    const lineCount = () => T.flowLines ? new Set([...T.shapeEl(page, by(text)).querySelectorAll('.op-para span')].flatMap((s) => [...s.getClientRects()].map((r) => Math.round(r.top / 4)))).size : 0;
    const wrapped = lineCount();
    await hit(over, 'hide');
    check('the eye hides an object: it isn\'t drawn, and isn\'t selected', by(over).hidden === true && !T.shapeEl(page, by(over)) && !T.state().sel && row(over).classList.contains('away'));
    check('...text no longer goes round it', lineCount() < wrapped, [wrapped, lineCount()]);
    await hit(over, 'name');
    T.selectAll();
    check('...a hidden object can\'t be selected, nor by Select all', T.state().sel.shapes.length === 2 && !T.state().sel.shapes.includes(by(over)));
    T.select(page, null);
    await hit(text, 'hide');
    check('...and its words aren\'t found', T.findMatches('quick brown').every((m) => m.shape !== by(text)));
    await T.preparePrintPictures(); await wait(200);
    const drawn = [...document.querySelectorAll('#pages .op-shape')].map((e) => e.opShape && e.opShape.seq);
    T.printRestore(); await wait(300);
    check('...nor printed', drawn.includes(under) && !drawn.includes(over) && !drawn.includes(text), drawn.filter((s) => s >= 1000000));
    check('...it is kept in the publication', /"hidden":true/.test(OpenPubApp.docJson()));
    T.undo(); await wait(250);
    check('undo shows the last one again', !by(text).hidden && !!T.shapeEl(page, by(text)) && !row(text).classList.contains('away'));
    $('objall').click(); await wait(250);
    check('Show all shows the rest', !by(over).hidden && !!T.shapeEl(page, by(over)) && $('objall').disabled);

    // ---- locking
    await hit(over, 'lock');
    T.select(page, by(over)); await wait(150);
    const was = JSON.stringify([by(over).x, by(over).y, by(over).w, by(over).rotation, by(over).flip_h]), u = T.state().undo;
    const el = T.shapeEl(page, by(over)), r = el.getBoundingClientRect(), at = (dx) => ({ bubbles: true, cancelable: true, button: 0, pointerId: 9, clientX: r.left + r.width / 2 + dx, clientY: r.top + r.height / 2 });
    el.dispatchEvent(new PointerEvent('pointerdown', at(0))); el.dispatchEvent(new PointerEvent('pointermove', at(40))); el.dispatchEvent(new PointerEvent('pointermove', at(60))); el.dispatchEvent(new PointerEvent('pointerup', at(60)));
    await wait(200);
    T.select(page, by(over));
    T.nudge(10, 0); T.setGeom('w', 50); T.setRotation(45); T.rotateBy(90); T.flipSel('h'); T.alignSel('left'); T.removeSelected();
    await wait(150);
    check('a locked object isn\'t moved, sized, turned, flipped or deleted', by(over) && JSON.stringify([by(over).x, by(over).y, by(over).w, by(over).rotation, by(over).flip_h]) === was && T.state().undo === u, [was, T.state().undo - u]);
    check('...it says why', /locked/.test($('notes').textContent), $('notes').textContent);
    const sb = document.querySelector('.selbox.locked');
    check('...and shows a padlock and no handles', !!sb && [...sb.querySelectorAll('.h')].every((h) => getComputedStyle(h).display === 'none'));
    T.setFill('#ff0000');
    check('...its colour can still be changed', by(over).fill.color === '#ff0000');
    T.duplicate(); await wait(200);
    check('a copy of it isn\'t locked', shapes().length === 4 && !shapes()[3].locked);
    T.removeSelected(); await wait(200);
    await hit(over, 'lock');
    T.select(page, by(over)); T.nudge(10, 0);
    check('unlocked, it moves again', by(over).x === 210 && !by(over).locked, by(over).x);

    // ---- another page, the master page, closing
    T.goTo(0); await wait(400);
    check('the list follows the page', lis().length === T.doc().pages[0].shapes.filter((s) => !s.from_master).length && lis().length > 0, lis().length);
    T.setMasterMode(true); await wait(250);
    check('with the master page open it lists that page\'s items', lis().length === T.doc().pages[0].shapes.filter((s) => s.from_master).length && /master page/.test($('objnote').textContent));
    T.setMasterMode(false); await wait(200);
    $('objclose').click(); await wait(250);
    check('✕ closes it and the pages get their room back', $('objpane').hidden && Math.abs($('view').getBoundingClientRect().width - viewW) < 1 && $('objbtn').getAttribute('aria-pressed') === 'false');
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
