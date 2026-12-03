// Format painter (0.3.29): Home > Format painter copies the look of text (or of an object), then
// selected text, a clicked word or a clicked object takes it. Run inside a debug build:
//   openpub.exe samples/Worksheet_8.pub --eval=tools/painttest.js
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
const runs = (sh) => sh.text.paras.flatMap((p) => p.runs);
const runOf = (sh, word) => runs(sh).find((r) => r.text.includes(word));
const styled = (r) => !!r && r.bold === true && r.color === '#c00000' && r.size === 20 && r.font === 'Georgia';
(async () => {
  try {
    T.goTo(0);
    await wait(300);
    const list = () => T.doc().pages[0].shapes;
    const newBox = async (text, x, y) => {
      T.addText(); await wait(150);
      document.execCommand('insertText', false, text);
      T.commitEdit(); await wait(150);
      const b = list()[list().length - 1];
      T.select(0, b); T.setGeom('x', x); T.setGeom('y', y); T.setGeom('w', 300);
      await wait(150);
      return b;
    };
    const A = await newBox('Source words', 40, 420);
    const B = await newBox('alpha beta gamma', 40, 500);
    T.select(0, A);
    T.format({ bold: true, color: '#c00000', size: 20, font: 'Georgia' });
    await wait(200);
    check('a box with a look to copy', styled(runOf(A, 'Source')));
    const flow = (sh) => T.shapeEl(0, sh).querySelector('.op-flow');

    // pick up from text, paint a selection
    T.startEdit(0, A, flow(A), null, { a: { p: 0, o: 2 }, b: { p: 0, o: 2 } });
    T.armPainter();
    check('Format painter picks the look up', document.body.classList.contains('painting') && $('painter').classList.contains('on') && !$('toolhint').hidden);
    const u = T.state().undo;
    T.commitEdit();
    T.startEdit(0, B, flow(B), null, { a: { p: 0, o: 6 }, b: { p: 0, o: 10 } });
    check('...and stays picked up while other text is chosen', document.body.classList.contains('painting'));
    const ws = window.getSelection();
    const info = { tool: T.tool(), editing: T.state().editing, sel: ws.toString(), inB: flow(B).contains(ws.anchorNode), anchor: ws.anchorNode && ws.anchorNode.nodeName };
    check('selected text takes the look', T.paintSelection() === true, info);
    await wait(200);
    check('...just that text ("beta")', styled(runOf(B, 'beta')) && !styled(runOf(B, 'alpha')) && runOf(B, 'beta').text.trim() === 'beta', runs(B).map((r) => [r.text, r.bold, r.color]));
    check('...the painter is put down afterwards', !document.body.classList.contains('painting') && !$('painter').classList.contains('on'));
    check('...one undo step', T.state().undo === u + 1, [u, T.state().undo]);
    T.commitEdit();

    // a click in a word: that word
    T.startEdit(0, A, flow(A), null, { a: { p: 0, o: 2 }, b: { p: 0, o: 2 } });
    T.armPainter();
    T.commitEdit();
    T.startEdit(0, B, flow(B), null, { a: { p: 0, o: 13 }, b: { p: 0, o: 13 } });
    T.paintSelection();
    await wait(200);
    T.commitEdit();
    check('a click in a word: the whole word ("gamma")', styled(runOf(B, 'gamma')) && runOf(B, 'gamma').text.trim() === 'gamma', runs(B).map((r) => [r.text, r.bold]));

    // the real pointer path: press and release on a word of another box
    const C = await newBox('delta epsilon', 40, 580);
    T.startEdit(0, A, flow(A), null, { a: { p: 0, o: 2 }, b: { p: 0, o: 2 } });
    T.armPainter();
    const span = [...flow(C).querySelectorAll('span')].find((s) => /delta/.test(s.textContent));
    // (a real pointer is on the screen: the box is brought into view first)
    span.scrollIntoView({ block: 'center' });
    await wait(100);
    const r = span.getBoundingClientRect();
    const at = { clientX: r.left + 8, clientY: r.top + r.height / 2, bubbles: true, cancelable: true, button: 0, pointerId: 1 };
    span.dispatchEvent(new PointerEvent('pointerdown', at));
    document.dispatchEvent(new PointerEvent('pointerup', at));
    await wait(300);
    T.commitEdit();
    await wait(100);
    check('pressing on a word of another box and letting go paints that word', styled(runOf(C, 'delta')) && !styled(runOf(C, 'epsilon')), runs(C).map((r) => [r.text, r.bold]));

    // an object's look
    T.addBasic(3); await wait(150);
    const oval = list()[list().length - 1];
    oval.fill = { color: '#ff0000', opacity: 1 };
    oval.line = { color: '#0000ff', width: 3 };
    oval.shadow = { color: '#808080', opacity: 1, dx: 3, dy: 3 };
    T.addBasic(1); await wait(150);
    const rect = list()[list().length - 1];
    T.select(0, oval);
    T.armPainter();
    const u2 = T.state().undo;
    T.paintShape(0, rect);
    await wait(200);
    check('an object\'s look (fill, outline, shadow) goes to the object clicked', rect.fill && rect.fill.color === '#ff0000' && rect.line.color === '#0000ff' && rect.line.width === 3 && rect.shadow && rect.shadow.dx === 3, [rect.fill, rect.line, rect.shadow]);
    check('...one undo step, and the clicked object is selected', T.state().undo === u2 + 1 && T.state().sel.shape === rect);

    // Word's keys: Ctrl+Shift+C / Ctrl+Shift+V
    const keys = (target, k) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    const D = await newBox('zeta eta theta', 40, 650);
    T.commitEdit();
    T.startEdit(0, A, flow(A), null, { a: { p: 0, o: 2 }, b: { p: 0, o: 2 } });
    keys(flow(A), 'C');
    T.commitEdit();
    T.startEdit(0, D, flow(D), null, { a: { p: 0, o: 5 }, b: { p: 0, o: 8 } });
    keys(flow(D), 'V');
    await wait(200);
    T.commitEdit();
    check('Ctrl+Shift+C then Ctrl+Shift+V on selected text gives it the look', styled(runOf(D, 'eta ')) || styled(runs(D).find((r) => r.text.trim() === 'eta')), runs(D).map((r) => [r.text, r.bold]));
    const r2 = (T.addBasic(1), await wait(150), list()[list().length - 1]);
    const r3 = (T.addBasic(1), await wait(150), list()[list().length - 1]);
    T.select(0, oval);
    keys($('view'), 'C');
    T.selectMany(0, [r2, r3]);
    const u3 = T.state().undo;
    keys($('view'), 'V');
    await wait(200);
    check('...and on selected objects: all of them, in one undo step', [r2, r3].every((s) => s.fill && s.fill.color === '#ff0000' && s.line.color === '#0000ff') && T.state().undo === u3 + 1);

    // the right-click menu
    T.select(0, A);
    T.showCtx(100, 100, 0, A, { x: 0, y: 0 });
    const items = [...$('ctxmenu').querySelectorAll('button')].map((b) => b.textContent);
    check('right-click on a text box offers Format painter, Wrap text and Link to text box', ['Format painter', 'Wrap text…', 'Link to text box…'].every((t) => items.some((i) => i.startsWith(t))), items);
    [...$('ctxmenu').querySelectorAll('button')].find((b) => b.textContent.startsWith('Wrap text')).click();
    await wait(100);
    check('...Wrap text opens the wrap list', !$('wrappop').hidden && T.state().tab === 'shape');
    document.body.click();
    T.showCtx(100, 100, 0, null, { x: 50, y: 50 });
    check('right-click on the page offers Check the publication', [...$('ctxmenu').querySelectorAll('button')].some((b) => b.textContent.startsWith('Check the publication')));
    T.hideCtx();

    // Esc, and nothing to copy
    T.select(0, oval);
    T.armPainter();
    $('view').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await wait(50);
    check('Esc puts the painter down', !document.body.classList.contains('painting'));
    T.startEdit(0, A, flow(A), null, { a: { p: 0, o: 2 }, b: { p: 0, o: 2 } });
    T.armPainter();
    flow(A).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await wait(50);
    check('...also while typing, and the typing goes on', !document.body.classList.contains('painting') && T.state().editing);
    T.commitEdit();
    T.select(0, null);
    T.armPainter();
    check('with nothing chosen it says what to do', !document.body.classList.contains('painting') && /painter copies its look/.test($('notes').textContent));
  } catch (e) {
    check('no error', false, String(e && e.stack || e));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  T.send({ cmd: 'quit' });
})();
