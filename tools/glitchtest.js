// with: realinput.js
// Glitches found by the scan of 0.4.22: words, lists, links, styles.
//   tools\suites.ps1 glitchtest
const box = async (paras, more) => {
  T.commitEdit(); T.select(page(), null); T.addText(); await wait(140); T.commitEdit();
  const s = S().sel.shape, p0 = s.text.paras[0], r0 = p0.runs[0], o = Object.assign({ x: 60, y: 90, w: 400, h: 240 }, more);
  Object.assign(s, { x: o.x, y: o.y, w: o.w, h: o.h });
  s.text.paras = paras.map((p) => { const q = typeof p === 'string' ? { t: p } : p; return Object.assign({}, p0, q.p, { runs: [].concat(q.t).map((r) => Object.assign({}, r0, { font: 'Arial', size: 12 }, typeof r === 'string' ? { text: r } : r)) }); });
  T.select(page(), null); T.rerender(page()); await wait(80); T.select(page(), live(s)); await wait(60);
  return s;
};
const ps = (s) => live(s).text.paras, home = async () => { if ($('p-home') && $('p-home').hidden) await tap('t-home'); await wait(60); };
const menu = async (btn, pop) => { await home(); if ($(pop).hidden) await tap(btn); await wait(150); };
const inPop = async (pop, q) => { const b = $(pop).querySelector(q); if (!b) throw new Error('no ' + q); b.scrollIntoView({ block: 'nearest' }); await wait(40); await click(mid(b)); await wait(140); };
const put = async (id, v) => { const e = $(id); if (!e) throw new Error('no box ' + id); e.scrollIntoView({ block: 'nearest' }); await wait(30); await click(mid(e)); await press('a', CTRL); if (v === '') await press('Delete'); else await type(String(v)); await press('Enter'); await wait(140); };
const on = (id) => $(id).getAttribute('aria-pressed') === 'true';
const marked = (pop, key) => [...$(pop).querySelectorAll(`[data-${key}]`)].filter((b) => b.getAttribute('aria-checked') === 'true' || b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset[key]).join();
const cursor = async (s, word, i) => { T.select(page(), live(s)); await click(letter(s, word, i || 0)); await wait(80); };
const pick2 = async (s, a, b) => { await cursor(s, a); await click(letter(s, b, b.length - 1).map((v, k) => (k ? v : v + 1)), { mods: SHIFT }); await wait(120); };
const labels = (s) => [...el(s).querySelectorAll('.op-bullet')].map((b) => b.textContent).join(' ');
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const CM = 72 / 2.54;
const LIST = { bullet: { text: '', number: 0, separator: '.' }, left: 28.35, first: -28.35 }, DOTS = { bullet: { text: '\u2022' }, left: 28.35, first: -28.35 };
const said = async (t) => { aid({ cmd: 'cdp', method: 'Input.insertText', params: { text: t } }); await wait(90); };
const typing = () => S().editing;
/** Two linked boxes with a story that runs from the first into the second. */
const linked = async () => {
  const a = await box([{ t: 'The river starts in the hills above the town and runs past the mill, the school and the old bridge before it reaches the sea. ' + 'Every spring the water rises over the fields. '.repeat(6) }], { x: 60, y: 90, w: 200, h: 100 });
  const b = await box([''], { x: 320, y: 90, w: 200, h: 260 });
  T.linkTo ? T.select(page(), live(a)) : null; T.armLink(); await wait(60); await click(mid(el(b))); await wait(200);
  T.commitEdit(); T.select(page(), live(a)); await wait(80);
  return [a, b];
};
suite([
  ['Enter in a list (#1)', async () => {
    const s = await box([{ t: 'Apples', p: LIST }]);
    await cursor(s, 'Apples', 3); await press('End'); await press('Enter'); await said('Pears'); await press('Enter'); await said('Plums');
    check('each new line has its number at once', typing() && labels(s) === '1. 2. 3.', labels(s));
    await click(letter(s, 'Apples', 3)); await press('End'); await press('Enter'); await wait(60);
    check('and those below move on', labels(s) === '1. 2. 3. 4.', labels(s));
    await said('Figs'); await press('Escape'); check('the words are in their lines', words(live(s).text) === 'Apples/Figs/Pears/Plums', words(live(s).text));
    await press('z', CTRL); await wait(80); check('Undo takes the typing back', words(live(s).text) !== 'Apples/Figs/Pears/Plums', words(live(s).text));
    // two lines joined again
    const d = await box([{ t: 'One', p: LIST }, { t: 'Two', p: LIST }, { t: 'Three', p: LIST }], { y: 380, h: 120 });
    await cursor(d, 'Two', 1); await press('End'); await press('Delete'); await wait(80); check('Delete at the end of a line: the numbers below move back', typing() && labels(d) === '1. 2.' && words(live(d).text).startsWith('One'), labels(d));
    await press('Escape'); check('the joined line', words(live(d).text) === 'One/TwoThree', words(live(d).text));
    const c = await box([{ t: 'say (c', p: DOTS }], { y: 520, h: 80 }); await cursor(c, 'say', 1); await press('End'); await type(')'); await press('Enter'); await said('next'); await press('Escape');
    check('corrections still work at Enter in a list', words(live(c).text) === 'say \u00a9/next' || words(live(c).text) === 'say (c)/next', words(live(c).text));
  }],
  ['Enter in a list in linked boxes (#1)', async () => {
    const [a] = await linked(); live(a).text.paras.forEach((p) => Object.assign(p, JSON.parse(JSON.stringify(LIST)))); T.rerender(page()); await wait(120);
    await cursor(a, 'hills', 2); await press('Enter'); await wait(120); check('a linked box: the number is there at once', typing() && labels(a) === '1. 2.', labels(a));
    await said('X'); await press('Escape'); await wait(80); check('and the words are right', live(a).text.paras.length === 2 && words(live(a).text).startsWith('The river starts in the hi/Xlls'), words(live(a).text).slice(0, 60));
  }],
  ['buttons used while typing (#2)', async () => {
    const s = await box(['Summer fairr'], { h: 90 }), W = () => words(live(s).text);
    const use = async (name, f) => { T.select(page(), live(s)); await click(letter(s, 'Summer', 3)); await wait(60); await f(); await wait(120); const on1 = typing(), n = W().length; if (on1) await said('Q'); check(`${name}: the typing goes on where it was`, on1 && el(s) && plain(el(s)).includes('SumQmer'), [on1, el(s) ? plain(el(s)).slice(0, 30) : 'no box']); if (typing()) { await press('Backspace'); await press('Escape'); } await wait(40); check(`${name}: the box is still there`, shapes().some((x) => x.seq === s.seq) && W() === 'Summer fairr', shapes().some((x) => x.seq === s.seq) && W()); };
    const plain = (e) => e.textContent.replace(/[\u00ad\u200b]/g, '');
    for (const id of ['vm', 'vb', 'vt']) await use(id, () => tap(id));
    await use('Turn text', () => tap('turntext')); await use('Turn text back', () => tap('turntext'));
    for (const f of ['best', 'shrink', 'grow']) await use('Text fit ' + f, async () => { const b = document.querySelector(`[data-fit="${f}"]`), pop = b.closest('.pop'); await click(mid($('t-textbox'))); if (pop.hidden) await tap(pop.parentElement.querySelector('button')); await wait(80); await click(mid(b)); });
    delete live(s).text.fit; T.rerender(page()); await wait(60);
    for (const n of ['Hyphens', 'Hyphens back']) await use(n, async () => { await click(mid($('t-textbox'))); await tap('fitbtn'); await wait(80); await click(mid($('hyphtext'))); });
    await use('Shape colour', async () => { T.setFill('#ffff00'); });
    await use('Outline', async () => { T.setLine({ color: '#ff0000', width: 2 }); });
  }],
  ['Best fit never cuts a word (#3)', async () => {
    const lines = (s) => { const r = document.createRange(), out = new Set(); const w = document.createTreeWalker(el(s).querySelector('.op-flow'), NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { r.selectNodeContents(n); for (const q of r.getClientRects()) if (q.width > 1) out.add(Math.round(q.top)); } return out.size; };
    const s = await box([{ t: 'WELCOME', p: { align: 'center' } }], { w: 200, h: 200 }); Object.assign(live(s), { kind: 'shape', shape_type: 3, fill: { color: '#ffee88' } }); T.rerender(page()); T.select(page(), live(s)); await wait(80);
    T.setFit('best'); await wait(150); check('one word in a circle stays on one line', lines(s) === 1, [lines(s), ps(s)[0].runs[0].size]); check('and is as large as it can be', ps(s)[0].runs[0].size >= 18, ps(s)[0].runs[0].size);
    const c = await box([{ t: { text: 'welcome', caps: 2 } }], { y: 320, w: 160, h: 200 }); T.setFit('best'); await wait(150); check('capitals are measured as capitals', lines(c) === 1, [lines(c), ps(c)[0].runs[0].size]);
    const k = await box([{ t: { text: 'welcome', tracking: 1.5 } }], { x: 300, y: 320, w: 160, h: 200 }); T.setFit('best'); await wait(150); check('and letter spacing counts', lines(k) === 1, [lines(k), ps(k)[0].runs[0].size]);
    const sc = await box([{ t: { text: 'welcome', scale: 1.6 } }], { x: 300, y: 540, w: 160, h: 160 }); T.setFit('best'); await wait(150); check('and stretched letters', lines(sc) === 1, [lines(sc), ps(sc)[0].runs[0].size]);
  }],
  ['Decrease indent on a list (#4)', async () => {
    const s = await box([{ t: 'Apples', p: DOTS }, { t: 'Pears', p: DOTS }]); await home();
    const g = () => ps(s).map((p) => [p.left, p.first].map((v) => Math.round(v || 0)).join()).join(' ');
    await tap('indl'); check('a list at the edge stays as it is', g() === '28,-28 28,-28', g()); await tap('indr'); check('Increase: all of it further in', g() === '57,-28 57,-28', g());
    await tap('indl'); check('and back', g() === '28,-28 28,-28', g());
  }],
]);
