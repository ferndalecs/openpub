// Automated check of Text fit (0.3.80), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\fittest.js
//   - Best fit fills the box and never cuts a word in two, Shrink only makes smaller, Grow makes
//     the box as tall as its text;
//   - each keeps doing so when the text or the box changes, in the same undo step;
//   - Do not fit stops it; the menu shows the choice.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
(async () => {
  try {
    await wait(1200);
    const page = () => T.doc().pages[0];
    const long = 'Once upon a time the quick brown fox jumps over the lazy dog while the band plays on and the crowd in the hall sings along with every single word of the old song that they all know and love. ';
    const base = page().shapes.find((s) => s.kind === 'text' && !s.from_master);
    const run = (text, size) => Object.assign(JSON.parse(JSON.stringify(base.text.paras[0].runs[0])), { text, size, font: 'Arial', bold: false, italic: false });
    let seq = 90000;
    const box = (x, y, w, h, paras) => {
      const s = JSON.parse(JSON.stringify(base));
      Object.assign(s, { x, y, w, h, seq: ++seq, rotation: 0 });
      s.text.story = seq; s.text.chain = 0; s.text.valign = 'top'; delete s.text.wrap; delete s.text.fit; delete s.text.wrap_with;
      s.text.paras = paras.map((rs) => Object.assign(JSON.parse(JSON.stringify(base.text.paras[0])), { align: 'left', space_before: 0, space_after: 0, runs: rs }));
      page().shapes.push(s); return s;
    };
    page().shapes.length = 0;
    const a = box(40, 40, 240, 90, [[run('Sports Day on Friday', 14)]]);
    const b = box(310, 40, 240, 90, [[run('Big heading', 30)], [run(long, 15)]]);
    const c = box(40, 300, 240, 40, [[run(long, 14)]]);
    const d = box(310, 300, 60, 200, [[run('Congratulations everybody', 12)]]);
    T.rerender(0); await wait(300);
    const now = (s) => page().shapes.find((x) => x.seq === s.seq);
    const size = (s, p = 0) => now(s).text.paras[p].runs[0].size;
    const pick = async (s, how) => { T.select(0, now(s)); T.showTab('textbox'); $('fitbtn').click(); document.querySelector(`#fitpop [data-fit="${how}"]`).click(); await wait(150); };
    const typeEnd = async (s, text) => { const sh = now(s), f = T.shapeEl(0, sh).querySelector('.op-flow'); T.startEdit(0, sh, f, null, { a: { p: 0, o: 3 }, b: { p: 0, o: 3 } }); await wait(120); document.execCommand('insertText', false, text); await wait(120); T.commitEdit(); await wait(150); };
    const fits = (s) => !T.overflowing(0, now(s));

    await pick(a, 'best');
    const big = size(a);
    check('Best fit makes a short heading large', big > 30 && fits(a), big);
    await typeEnd(a, ' and Saturday and Sunday and Monday as well ');
    check('...and smaller when more is typed', size(a) < big && fits(a), [size(a), big]);
    T.undo(); await wait(200);
    check('...Undo takes back the words and the size together', size(a) === big && !/Saturday/.test(now(a).text.paras[0].runs[0].text), [size(a), big]);
    T.redo(); await wait(200);
    check('...Redo puts both back', size(a) < big, size(a));
    await pick(d, 'best');
    check('Best fit never cuts a word in two', size(d) < 12 && fits(d), size(d));

    await pick(b, 'shrink');
    const s1 = size(b, 1), h1 = size(b, 0);
    check('Shrink makes text that overflows smaller', s1 < 15 && fits(b), s1);
    check('...with the heading in proportion', Math.abs(h1 / s1 - 2) < 0.25, [h1, s1]);
    T.select(0, now(b));
    { const sh = now(b); T.pushUndo(0); sh.h = 300; T.rerender(0); await wait(150); }
    check('...and leaves it alone when there is room', size(b, 1) === s1, size(b, 1));
    { const sh = now(b); T.pushUndo(0); sh.h = 70; T.rerender(0); await wait(150); }
    check('...shrinks again in a smaller box', size(b, 1) < s1 && fits(b), size(b, 1));

    await pick(c, 'grow');
    const h0 = now(c).h;
    check('Grow makes the box as tall as its text', Math.abs(h0 - T.textBottom(0, now(c)) - 2.88 - 2) < 1.5 && fits(c) && size(c) === 14, [h0, T.textBottom(0, now(c))]);
    await typeEnd(c, long);
    const h2 = now(c).h;
    check('...taller as more is typed', h2 > h0 + 30 && fits(c), [h0, h2]);
    { const sh = now(c); T.pushUndo(0); sh.h = 400; T.rerender(0); await wait(150); }
    check('...and back to its text when it is dragged taller', Math.abs(now(c).h - h2) < 1.5, now(c).h);
    { const sh = now(c); T.pushUndo(0); sh.x += 5; T.rerender(0); await wait(150); }
    check('...moving it changes nothing else', Math.abs(now(c).h - h2) < 1.5, now(c).h);
    T.select(0, now(c)); $('fitbtn').click(); await wait(50);
    check('the menu ticks the choice', document.querySelector('#fitpop [data-fit="grow"]').getAttribute('aria-checked') === 'true');
    document.querySelector('#fitpop [data-fit=""]').click(); await wait(150);
    { const sh = now(c); T.pushUndo(0); sh.h = 30; T.rerender(0); await wait(150); }
    check('Do not fit stops it', now(c).h === 30 && !now(c).text.fit, now(c).h);
  } catch (e) { check('no error', false, String(e.stack || e).slice(0, 400)); }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
