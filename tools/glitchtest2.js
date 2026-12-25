// with: realinput.js
// Glitches found by the scan of 0.4.22: links, styles, large first letters.
//   tools\suites.ps1 glitchtest2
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
  ['Update the style keeps words changed by hand (#5)', async () => {
    const s = await box([{ t: ['The ', { text: 'heart', bold: true, color: '#ff0000' }, ' pumps blood round the body'], p: { style: 'Body' } }]), b = await box([{ t: ['Second box with a ', { text: 'key', bold: true, color: '#ff0000' }, ' word in it too'], p: { style: 'Body' } }], { y: 360, h: 80 });
    await cursor(s, 'pumps', 2); await press('a', CTRL); await wait(60); await fill('size', '15'); await click(letter(s, 'pumps', 2)); await wait(80); T.updateStyle(); await wait(150);
    const run = (x, w) => ps(x).flatMap((p) => p.runs).find((r) => r.text.includes(w));
    check('key words stay bold and red', run(s, 'heart').bold && run(s, 'heart').color === '#ff0000' && run(b, 'key').bold && run(b, 'key').color === '#ff0000', [run(s, 'heart'), run(b, 'key')]);
    check('the size changes everywhere', run(b, 'Second').size === 15 && run(b, 'key').size === 15, [run(b, 'Second').size, run(b, 'key').size]); check('plain words stay plain', !run(b, 'Second').bold && !run(s, 'pumps').bold);
    await cursor(s, 'pumps', 2); T.addStyle('Notes'); await wait(120); check('a new style from this text: the same', run(s, 'heart').bold && run(s, 'heart').color === '#ff0000' && !run(s, 'pumps').bold && ps(s)[0].style === 'Notes', [run(s, 'heart'), ps(s)[0].style]);
    // the whole paragraph made red: the style follows
    await press('Escape'); T.select(page(), live(s)); T.format({ color: '#0000ff' }); await cursor(s, 'pumps', 2); T.updateStyle(); await wait(120); check('a colour of the whole paragraph goes into the style', T.styleLook('Notes').color === '#0000ff', T.styleLook('Notes'));
  }],
  ['typing after a link (#6)', async () => {
    const s = await box(['Visit our website']); await cursor(s, 'our'); await press('End', SHIFT); await wait(80); await press('k', CTRL); await wait(150); await click(mid($('linkaddr'))); await press('a', CTRL); await type('www.bbc.co.uk'); await press('Enter'); await wait(200);
    check('the typing goes on', typing()); await said(' for more'); await press('Enter'); await said('Next line'); await press('Escape');
    const r = ps(s).flatMap((p) => p.runs).filter((x) => /more|Next/.test(x.text)); check('it is not part of the link', r.length === 2 && r.every((x) => !x.link && !x.underline && x.color === '#000000'), r);
    const l = ps(s)[0].runs.find((x) => x.link); check('the link is as it was', l && l.text === 'our website', l);
    await cursor(s, 'website', 3); await said('Z'); await press('Escape'); check('inside the link: still the link', ps(s)[0].runs.some((x) => x.link && x.text.includes('webZsite')), ps(s)[0].runs.map((x) => [x.text, x.link]));
  }],
  ['Tab stops and small text in linked boxes (#7)', async () => {
    const [a] = await linked(); await cursor(a, 'hills', 2); await wait(60);
    await menu('spbtn', 'sppop'); await tap('tabstops'); await wait(150); check('Tab stops opens', !$('tabask').hidden); await press('Escape'); await wait(150);
    check('after Cancel the typing goes on', typing()); await said('Q'); check('where it was', el(a).textContent.replace(/[\u00ad\u200b]/g, '').match(/hil?Ql/), el(a).textContent.slice(0, 60)); await press('Backspace'); await press('Escape'); check('the box is still there', shapes().some((x) => x.seq === a.seq));
  }],
  ['Backspace at the start of a list line (#8)', async () => {
    const s = await box([{ t: 'One', p: LIST }, { t: 'Two', p: LIST }, { t: 'Three', p: LIST }]); await cursor(s, 'Two', 1); await press('Home'); await press('Backspace'); await wait(150);
    check('the line leaves the list', typing() && !ps(s)[1].bullet && ps(s)[0].bullet && ps(s)[2].bullet && !(ps(s)[1].first < 0), ps(s).map((p) => [!!p.bullet, p.left, p.first])); check('an ordinary line between them: the numbers start again, as in Publisher', labels(s) === '1. 1.', labels(s));
    await press('Escape'); await wait(80); check('it stays so', !ps(s)[1].bullet && words(live(s).text) === 'One/Two/Three', words(live(s).text)); await press('z', CTRL); await wait(100); check('one Undo brings it back', !!ps(s)[1].bullet && words(live(s).text) === 'One/Two/Three', ps(s).map((p) => !!p.bullet));
  }],
  ['Home in a list line', async () => {
    const s = await box([{ t: 'One', p: LIST }, { t: 'Two', p: LIST }]); await cursor(s, 'Two', 2); await press('Home'); await type('A'); check('typing after Home goes in front of the words', el(s).textContent.replace(/[\u00ad\u200b]/g, '').includes('ATwo'), el(s).textContent);
    await press('End'); await press('Home', SHIFT); await type('B'); await press('Escape'); check('Shift+Home and typing: the words of the line are replaced', words(live(s).text) === 'One/B' && labels(s) === '1. 2.', [words(live(s).text), labels(s)]);
  }],
  ['a large first letter where a line starts with a space (#9, #11)', async () => {
    const s = await box(['\tThe river starts in the hills above the town and runs past the mill, the school and the old bridge before it reaches the sea at last.']); T.setDrop(3); await wait(150);
    check('a tab first: the letter is large all the same', el(s).querySelector('.op-drop') && el(s).querySelector('.op-drop').textContent.trim() === 'T', words(live(s).text).slice(0, 12));
    const e = await box(['', 'The river starts in the hills above the town and runs past the mill, the school and the old bridge.']); T.setDrop(3); await wait(150); check('an empty line first: the first line with words', !ps(e)[0].drop && ps(e)[1].drop && !!el(e).querySelector('.op-drop'), ps(e).map((p) => p.drop));
    hush(); const n = await box(['']); T.setDrop(3); await wait(150); check('no words: it says so', !ps(n)[0].drop && /starts with a letter|no words|Click in/.test(note()), [ps(n)[0].drop, note()]); hush();
    const l = await box([{ t: 'The river starts in the hills above the town and runs past the mill, the school and the old bridge before it reaches the sea at last.', p: DOTS }]); T.setDrop(3); await wait(120); check('on a list line: the indents go with the bullet', !ps(l)[0].bullet && !ps(l)[0].left && !ps(l)[0].first, ps(l)[0]);
    T.setDrop(0); await wait(100); check('and are not left behind', !ps(l)[0].drop && !ps(l)[0].left && !ps(l)[0].first, ps(l)[0]);
  }],
  ['a paragraph cut and pasted (#10)', async () => {
    const s = await box([{ t: 'A first plain line here' }, { t: 'Heading words', p: { style: 'Heading' } }, { t: 'The river starts in the hills above the town and runs past the mill, the school and the old bridge.', p: { drop: { lines: 2, letters: 1, near: true } } }, { t: 'Last' }]);
    const own = JSON.stringify({ v: 1, pub: T.copiedMark ? T.copiedMark() : null, paras: JSON.parse(JSON.stringify(ps(s).slice(1, 3))) });
    const cd = { getData: (t) => (t === 'text/plain' ? 'x' : /openpub/i.test(t) ? own : ''), types: [], files: [] };
    const got = T.pastedLook(cd); check('the paragraphs are read', !!got); const back = got ? got.build() : [];
    check('the large letter comes back', back[1] && back[1].drop && back[1].drop.lines === 2, back[1] && back[1].drop); check('the style too, from this publication', T.copiedMark ? back[0].style === 'Heading' : true, back[0] && back[0].style);
  }],
]);
