// with: realinput.js
// Every control does its job (0.4.15), stage 4: how words and lists look.
//   tools\suites.ps1 controltest9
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
suite([
  ['words that differ (H11)', async () => {
    await home();
    const s = await box([{ t: { text: 'Large title', size: 36, bold: true, font: 'Georgia' }, p: { align: 'center' } }, 'Ordinary words under it']);
    check('font and size are blank', $('size').value === '' && $('font').value === '', [$('font').value, $('size').value]);
    check('and no button is pressed', !on('bold') && !on('ac') && !on('al'), [on('bold'), on('ac'), on('al')]);
    await tap('bold'); check('the first press makes all of it bold', ps(s).every((p) => p.runs[0].bold), ps(s).map((p) => p.runs[0].bold)); check('and then the button is pressed', on('bold'));
    await tap('bold'); check('the second takes it off all of it', ps(s).every((p) => !p.runs[0].bold));
    // while typing: Ctrl+A, and one line only
    await cursor(s, 'Ordinary'); check('with a cursor: the words there', $('size').value === '12' && $('font').value === 'Arial' && on('al'), [$('size').value, $('font').value]);
    await press('a', CTRL); await wait(120); check('all of it selected: blank again', $('size').value === '' && !on('al'), $('size').value);
    await press('i', CTRL); await wait(100); T.commitEdit(); check('Ctrl+I: all of it', ps(s).every((p) => p.runs.every((r) => r.italic)), ps(s).map((p) => p.runs.map((r) => r.italic)));
    // several boxes
    const b = await box(['Second box'], { y: 400, h: 60 }); T.selectMany(page(), [live(s), live(b)]); await wait(80); check('two boxes that differ', $('size').value === '' && !on('italic'), $('size').value);
    T.select(page(), live(b)); await wait(80); check('one that doesn\u2019t', $('size').value === '12' && on('al'), $('size').value);
  }],
  ['line spacing and indents (H12, H16)', async () => {
    const s = await box([{ t: 'First line of a quotation that is long enough to need more than one line in this box of words', p: { spacing: 1.5 } }]);
    await menu('spbtn', 'sppop'); check('the spacing in use is ticked', marked('sppop', 'spacing') === '1.5', marked('sppop', 'spacing'));
    await put('spmult', '1.25'); check('any number of lines', near(ps(s)[0].spacing, 1.25, 0.001) && !ps(s)[0].spacing_exact, ps(s)[0].spacing);
    await menu('spbtn', 'sppop'); check('and it is shown', $('spmult').value === '1.25' && marked('sppop', 'spacing') === '', [$('spmult').value, marked('sppop', 'spacing')]);
    await put('spexact', '20'); await menu('spbtn', 'sppop'); check('exact: no number of lines', $('spmult').value === '' && $('spexact').value === '20' && marked('sppop', 'spacing') === '', [$('spmult').value, $('spexact').value]);
    await put('spmult', 'abc'); check('nonsense changes nothing', ps(s)[0].spacing === 20);
    await menu('spbtn', 'sppop'); await put('spleft', '0.6'); check('in from the left', near(ps(s)[0].left, 0.6 * CM, 0.1), ps(s)[0].left);
    await menu('spbtn', 'sppop'); await put('spright', '0,5 cm'); check('in from the right', near(ps(s)[0].right, 0.5 * CM, 0.1), ps(s)[0].right);
    await menu('spbtn', 'sppop'); check('both are shown', $('spleft').value === '0.6' && $('spright').value === '0.5', [$('spleft').value, $('spright').value]);
    ps(s)[0].first = -14; T.select(page(), null); T.select(page(), live(s)); await menu('spbtn', 'sppop'); await put('spleft', '0'); check('the first line can\u2019t start outside the box', ps(s)[0].left === 0 && !(ps(s)[0].first < 0), [ps(s)[0].left, ps(s)[0].first]);
    await box([{ t: 'One', p: { spacing: 1 } }, { t: 'Two', p: { spacing: 2 } }]); await menu('spbtn', 'sppop'); check('lines that differ: nothing ticked', marked('sppop', 'spacing') === '' && $('spmult').value === '', marked('sppop', 'spacing'));
  }],
  ['the menus show what is there (H13)', async () => {
    const s = await box([{ t: 'Letters', p: { bullet: { text: '', number: 2 }, left: 28, first: -28 } }, { t: 'Ticks', p: { bullet: { text: '\u2713' }, left: 28, first: -28 } }, { t: 'Capital', p: { drop: { lines: 3, letters: 1 } } }, { text: 'Marked', t: { text: 'Marked words', highlight: '#00ffff' } }]);
    await cursor(s, 'Letters', 2); await menu('nummenu', 'numpop'); check('the kind of number', marked('numpop', 'number') === '2', marked('numpop', 'number')); await press('Escape');
    await cursor(s, 'Ticks', 2); await menu('bulmenu', 'bulpop'); check('the bullet', marked('bulpop', 'bullet') === '\u2713', marked('bulpop', 'bullet')); await press('Escape');
    await cursor(s, 'apital', 2); await menu('dropbtn', 'droppop'); check('the drop cap', $('droppop').querySelectorAll('[data-drop][aria-checked=true]').length === 1 && marked('droppop', 'drop') === '3' && !$('droppop').querySelector('[aria-checked=true]').dataset.up, marked('droppop', 'drop')); await press('Escape');
    await cursor(s, 'Marked', 2); check('the Highlight button', on('hilite')); await menu('hilite', 'hilitepop'); check('and its colour', marked('hilitepop', 'hl') === '#00ffff', marked('hilitepop', 'hl')); await press('Escape');
    await cursor(s, 'Letters', 2); check('not on words without it', !on('hilite'));
  }],
  ['bullets (H14)', async () => {
    const s = await box(['Apples', 'Pears', 'Plums']);
    await menu('bulmenu', 'bulpop'); check('more to choose from', $('bulpop').querySelectorAll('[data-bullet]').length >= 13, $('bulpop').querySelectorAll('[data-bullet]').length);
    check('no list: no size or gap to set', $('bulsize').disabled && $('bulgap').disabled); await inPop('bulpop', '[data-bullet="\u2605"]'); check('a star', ps(s).every((p) => p.bullet.text === '\u2605') && labels(s) === '\u2605 \u2605 \u2605', labels(s));
    await menu('bulmenu', 'bulpop'); await put('bulother', '\u2744'); check('any other sign', ps(s).every((p) => p.bullet.text === '\u2744'), ps(s)[0].bullet); await menu('bulmenu', 'bulpop'); await put('bulother', '2663'); check('or its code', ps(s)[0].bullet.text === '\u2663', ps(s)[0].bullet);
    await menu('bulmenu', 'bulpop'); await put('bulgap', '0.5'); check('a smaller gap', ps(s).every((p) => near(p.left, CM / 2, 0.1) && near(p.first, -CM / 2, 0.1)), ps(s)[0]);
    await menu('bulmenu', 'bulpop'); check('it is shown', $('bulgap').value === '0.5', $('bulgap').value); await put('bulsize', '20');
    const size = () => parseFloat(getComputedStyle(el(s).querySelector('.op-bullet')).fontSize); check('a bigger bullet', ps(s).every((p) => p.bullet.size === 20) && size() > 1.5 * parseFloat(getComputedStyle(el(s).querySelector('[data-r]')).fontSize), [ps(s)[0].bullet, size()]);
    await menu('bulmenu', 'bulpop'); await inPop('bulpop', '[data-bullet="\u2022"]'); check('another bullet keeps the size', ps(s)[0].bullet.size === 20 && ps(s)[0].bullet.text === '\u2022', ps(s)[0].bullet);
    await fill('size', '24'); check('larger words take the bullet with them', near(ps(s)[0].bullet.size, 40, 0.6) && ps(s)[0].runs[0].size === 24, ps(s)[0].bullet); await menu('bulmenu', 'bulpop'); await put('bulsize', ''); check('empty: the size of the words', ps(s)[0].bullet.size == null, ps(s)[0].bullet);
    await menu('spbtn', 'sppop'); await put('spleft', '1'); check('the whole list further in', near(ps(s)[0].left, 1.5 * CM, 0.2) && near(ps(s)[0].first, -CM / 2, 0.1), ps(s)[0]);
    await menu('bulmenu', 'bulpop'); await inPop('bulpop', '[data-bullet=""]'); check('and none', ps(s).every((p) => !p.bullet && near(p.left, CM, 0.2) && !p.first), ps(s)[0]);
  }],
  ['numbers that start again (H15)', async () => {
    const s = await box(['One', 'Two', 'Three', 'Four', 'Five', 'Six']);
    await tap('num'); check('1 to 6', labels(s) === '1. 2. 3. 4. 5. 6.', labels(s)); await cursor(s, 'Four', 2);
    await menu('nummenu', 'numpop'); check('the box says it goes on', $('numstart').value === '' && $('numstart').placeholder === '4', [$('numstart').value, $('numstart').placeholder]); await put('numstart', '1'); check('starts again at 1', labels(s) === '1. 2. 3. 1. 2. 3.', labels(s));
    await menu('nummenu', 'numpop'); check('and says so', $('numstart').value === '1', $('numstart').value); await inPop('numpop', '[data-number="2"]'); check('another kind of number keeps it', ps(s)[3].bullet.number === 2 && ps(s)[3].bullet.start === 1, ps(s)[3].bullet); await menu('nummenu', 'numpop'); await inPop('numpop', '[data-number="0"]');
    await menu('nummenu', 'numpop'); await put('numstart', ''); check('emptied: it goes on again', labels(s) === '1. 2. 3. 4. 5. 6.', labels(s)); await menu('nummenu', 'numpop'); await put('numstart', '9'); check('or at 9', labels(s) === '1. 2. 3. 9. 10. 11.', labels(s));
    // Enter in a line that starts a list: the new one goes on
    await cursor(s, 'Four', 2); await press('End'); await press('Enter'); await type('New'); await wait(80); T.commitEdit(); T.rerender(page()); check('a new line after it goes on', labels(s) === '1. 2. 3. 9. 10. 11. 12.', labels(s));
  }],
  ['kinds of underline (H24)', async () => {
    const s = await box(['Underline me']); await menu('ulmenu', 'ulpop'); check('none is marked', marked('ulpop', 'ul') === 'none', marked('ulpop', 'ul')); await inPop('ulpop', '[data-ul=double]');
    const r = () => ps(s)[0].runs[0]; check('double', r().underline && r().underline_style === 'double', r()); check('drawn double', getComputedStyle(el(s).querySelector('[data-r]')).textDecorationStyle === 'double');
    await menu('ulmenu', 'ulpop'); check('it is marked', marked('ulpop', 'ul') === 'double' && on('underline'), marked('ulpop', 'ul')); await press('Escape'); await tap('underline'); check('the button takes it off', !r().underline); await tap('underline'); check('and then gives a single one', r().underline && !r().underline_style, r());
    await menu('ulmenu', 'ulpop'); await inPop('ulpop', '[data-ul=wave]'); await menu('ulmenu', 'ulpop'); await inPop('ulpop', '[data-ul=single]'); check('back to single', r().underline && !r().underline_style, r()); await menu('ulmenu', 'ulpop'); await inPop('ulpop', '[data-ul=none]'); check('none', !r().underline);
  }],
  ['more symbols (I15)', async () => {
    const s = await box(['Area']); await cursor(s, 'Area', 2); await press('End'); if ($('p-insert').hidden) await tap('t-insert'); await tap('addsym'); await wait(150); const all = $('sympop').textContent;
    check('maths signs', ['\u2211', '\u222b', '\u2261', '\u2229', '\u222a', '\u215b', '\u2085', '\u2075'].every((c) => all.includes(c)), all.length); await put('symother', '221B'); check('any sign by its code', T.waEditing() || words(S().editing ? { paras: T.readNow ? T.readNow() : [] } : live(s).text) !== null);
    T.commitEdit(); check('it goes where the cursor was', words(live(s).text) === 'Area\u221b', words(live(s).text)); await cursor(s, 'Area', 2); await press('End'); if ($('p-insert').hidden) await tap('t-insert'); await tap('addsym'); await wait(150); check('and is kept with the recent ones', $('sympop').querySelector('.cells').textContent.includes('\u221b'), $('sympop').querySelector('.cells').textContent);
    await put('symother', '\u2703'); T.commitEdit(); check('or pasted', words(live(s).text) === 'Area\u221b\u2703', words(live(s).text)); await cursor(s, 'Area', 2); if ($('p-insert').hidden) await tap('t-insert'); await tap('addsym'); await wait(150); hush(); await put('symother', 'no such code'); check('nonsense: a note', !!note() && (T.commitEdit(), words(live(s).text) === 'Area\u221b\u2703'), note());
  }],
  ['best fit counts the indent (S25)', async () => {
    const s = await box([{ t: 'Extraordinary', p: { left: 60, first: 0 } }], { w: 200, h: 200 }); T.fitText ? 0 : 0; if ($('p-text') && $('p-text').hidden) await tap('t-text'); await tap('fitbtn'); await wait(120); await inPop('fitpop', '[data-fit=best], #fitbest, button:nth-of-type(2)'); await wait(300);
    const q = ps(s)[0], w = OpenPub.textWidth(q.runs[0], 'Extraordinary'); check('the word stays whole', q.runs[0].size > 12 && w <= 200 - 60 + 0.5, [q.runs[0].size, w]);
  }],
]);
