// Automated check of the Fix buttons in Check the publication (0.3.69), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\fixtest.js
// Three of the things the check finds can be put right with one click:
//   - text that doesn't fit its box: the box is made as tall as its text;
//   - an object off the page, or partly: it is moved just inside the edge;
//   - an empty text box: it is deleted.
// The list is made again after a fix, and Undo takes a fix back. What has no safe fix (a blurry
// picture, a font that isn't installed) has only Show.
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
const LONG = 'Our class trip to the science museum was the best day of the year. We saw rockets, robots and a real dinosaur skeleton. ';

(async () => {
  try {
    await wait(1500);
    T.addPage();
    await wait(400);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    const bySeq = (seq) => shapes().find((s) => s.seq === seq);
    const lastSeq = () => shapes()[shapes().length - 1].seq;
    const W = T.doc().width, H = T.doc().height;

    T.addText(); await wait(150);
    document.execCommand('insertText', false, LONG.repeat(3));
    T.commitEdit(); await wait(150);
    const over = lastSeq();
    T.select(page, bySeq(over)); T.setGeom('x', 60); T.setGeom('y', 100); T.setGeom('w', 240); T.setGeom('h', 30); await wait(200);
    T.addBasic(1); await wait(150);
    const partly = lastSeq();
    T.select(page, bySeq(partly)); T.setGeom('x', W - 30); T.setGeom('y', 300); await wait(150);
    T.addBasic(1); await wait(150);
    const gone = lastSeq();
    Object.assign(bySeq(gone), { x: -400, y: H + 80 }); T.select(page, null); await wait(150); // (typed, that would park it beside the page)
    T.addText(); await wait(150); T.commitEdit(); await wait(150);
    const empty = lastSeq();
    T.select(page, bySeq(empty)); T.setGeom('x', 60); T.setGeom('y', 500); await wait(150);

    const mine = async () => (await T.checkPublication()).filter((f) => f.page === page);
    let found = await mine();
    const of = (list, seq) => list.find((f) => f.shape && f.shape.seq === seq);
    check('the check finds the four problems put on the page', ["Text doesn't fit", 'Partly off the page', 'Off the page', 'Empty text box'].join() === [over, partly, gone, empty].map((s) => (of(found, s) || {}).what).join(), found.map((f) => f.what));
    check('...and offers a fix for each', [over, partly, gone, empty].map((s) => of(found, s) && of(found, s).fix && of(found, s).fix.kind).join() === 'fit,onpage,onpage,delete', found.map((f) => f.fix && f.fix.kind));

    // ---- the list has a Fix button beside Show
    await T.showCheck();
    const rows = () => [...document.querySelectorAll('#checklist .chk')].filter((r) => r.querySelector('.pg').textContent === 'Page ' + (page + 1));
    check('each of them has a Fix button beside Show', rows().length === 4 && rows().every((r) => r.querySelector('button.fix') && [...r.querySelectorAll('button')].some((b) => b.textContent === 'Show')), rows().map((r) => r.textContent));
    check('...that says what it will do', rows().map((r) => r.querySelector('button.fix').textContent).sort().join() === 'Delete it,Make the box fit,Move onto the page,Move onto the page');
    const others = [...document.querySelectorAll('#checklist .chk')].filter((r) => /Font|Blurry|Placeholder/.test(r.textContent));
    check('what has no safe fix has only Show', others.every((r) => !r.querySelector('button.fix')), others.length);

    // ---- text that doesn't fit
    const h0 = bySeq(over).h;
    rows().find((r) => /doesn't fit/.test(r.textContent)).querySelector('button.fix').click();
    await wait(1200);
    check('"Make the box fit" makes the box tall enough for its text', bySeq(over).h > h0 + 30 && !T.overflowing(page, bySeq(over)), [h0, bySeq(over).h]);
    check('...and the list is made again without it', rows().length === 3 && !rows().some((r) => /doesn't fit/.test(r.textContent)), rows().map((r) => r.textContent));

    // ---- off the page
    found = await mine();
    check('"Move onto the page" moves a shape that hangs over the edge just inside it', T.fixFinding(of(found, partly)) === true && Math.abs(bySeq(partly).x + bySeq(partly).w - W) < 0.01 && bySeq(partly).y === 300, [bySeq(partly).x, bySeq(partly).w, W]);
    check('...and one that is off the page altogether', T.fixFinding(of(found, gone)) === true && Math.abs(bySeq(gone).x) < 0.01 && Math.abs(bySeq(gone).y + bySeq(gone).h - H) < 0.01, [bySeq(gone).x, bySeq(gone).y]);

    // ---- an empty text box
    found = await mine();
    check('only the empty box is left to fix', found.length === 1 && found[0].what === 'Empty text box', found.map((f) => f.what));
    const n = shapes().length;
    check('"Delete it" takes the empty box off the page', T.fixFinding(found[0]) === true && shapes().length === n - 1 && !bySeq(empty));
    check('...and nothing is left to look at on the page', (await mine()).length === 0);
    T.undo();
    await wait(400);
    check('Undo takes a fix back', !!bySeq(empty) && (await mine()).length === 1);
    check('a finding that is no longer true fixes nothing', T.fixFinding({ page, shape: { seq: -1 }, fix: { kind: 'delete' } }) === false && T.fixFinding(null) === false);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
