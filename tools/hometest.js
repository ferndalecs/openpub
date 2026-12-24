// with: realinput.js
// The Home tab as in Publisher (0.4.9), with the real mouse and keys: Cut, Copy and Paste while
// typing, three clicks, and a zoom that keeps its place:
//   tools\suites.ps1 hometest
// (The clipboard is one of the test's own: the person's is neither read nor changed.)
const flow = () => document.querySelector('#pages [contenteditable="true"]');
const clip = (t) => (T.testClip() ? T.testClip().getData(t || 'text/plain') : '');
const texts = (s) => s.text.paras.map((p) => p.runs.map((r) => r.text).join(''));
const runs = (s) => s.text.paras.flatMap((p) => p.runs);
const pick = async (a, b) => { // selects letters a..b of the first paragraph with the keys
  await press('Home', CTRL); for (let i = 0; i < a; i++) await press('ArrowRight');
  for (let i = a; i < b; i++) await press('ArrowRight', SHIFT);
};
const box = async (words) => { T.commitEdit(); T.select(0, null); T.addText(); await wait(120); await type(words); const s = S().sel.shape; T.setGeom('w', 260); await wait(60); return s; };
suite([
  ['Cut, Copy and Paste while typing', async () => {
    T.addPage(); await wait(200); T.goTo(S().current); const pg = S().current, n0 = () => T.doc().pages[pg].shapes.length;
    T.addText(); await wait(120); await type('one two three'); const n = n0(), s = () => T.doc().pages[pg].shapes[n - 1];
    await pick(4, 7); await tap('copy');
    check('Copy takes the selected words, not the box', clip() === 'two' && n0() === n, [clip(), n0()]);
    check('and the words stay selected, with the typing going on', S().editing && String(getSelection()) === 'two', String(getSelection()));
    await tap('cut');
    check('Cut takes the words out, and leaves the box', clip() === 'two' && n0() === n && S().editing && flow().textContent.replace(/\u200b/g, '') === 'one  three', [clip(), n0(), flow() && flow().textContent]);
    await press('z', CTRL); await wait(120);
    check('one Undo brings them back', texts(s())[0] === 'one two three' || (flow() && flow().textContent === 'one two three'), [texts(s()), flow() && flow().textContent]);
    if (!S().editing) { await dbl(mid(document.querySelectorAll('#pages .op-flow')[0])); }
    await press('End', CTRL); await tap('copy');
    check('with nothing selected Copy says what to do, and nothing goes', !$('notes').hidden && /Select the words/.test($('notes').textContent) && n0() === n && S().editing, $('notes').textContent);
    // paste with its look
    await pick(0, 3); await tap('bold'); await wait(80); await tap('copy'); await press('End', CTRL); await tap('paste'); await wait(200);
    T.commitEdit(); await wait(80);
    check('Paste while typing puts the words at the cursor, bold as they were', texts(s())[0] === 'one two threeone' && runs(s()).filter((r) => r.bold).map((r) => r.text).join('|') === 'one|one', runs(s()).map((r) => [r.text, r.bold]));
    // pasted on the page
    T.select(0, null); T.setTestClip({ 'text/plain': 'From elsewhere' }); T.forgetClip(); await tap('paste');
    await until(() => n0() > n, 2500); check('Paste with nothing being typed makes a text box', n0() === n + 1 && texts(T.doc().pages[pg].shapes[n])[0] === 'From elsewhere', n0());
    const pic = new Blob([Uint8Array.from(atob(png(60, 40, '#3366aa')), (c) => c.charCodeAt(0))], { type: 'image/png' });
    T.setTestClip({ files: [pic] }); T.select(0, null); T.forgetClip(); await tap('paste');
    await until(() => T.doc().pages[pg].shapes.some((x) => x.kind === 'picture'), 3000);
    check('a copied picture is pasted by the button too', T.doc().pages[pg].shapes.some((x) => x.kind === 'picture'));
  }],
  ['Enter in the box of a menu', async () => {
    T.addPage(); await wait(200); const s = await box('Plain words here');
    for (const [menu, id, v] of [['textfx', 'trackpct', 130], ['spbtn', 'spbefore', 6], ['spbtn', 'spexact', 20], ['spbtn', 'spfirst', 1], ['colbtn', 'colother', 2]]) {
      if (!S().editing) await dbl(letter(s, 'words', 1));
      await press('Home', CTRL); for (let i = 0; i < 5; i++) await press('ArrowRight');
      await tap(menu); await fill(id, v); await press('Escape');
      check(`${id}: Enter there is not typed in the words`, texts(live(s)).join('/') === 'Plain words here' && (!flow() || flow().querySelectorAll('.op-para').length === 1), texts(live(s)));
    }
    const p = live(s).text; check('and all of them were given to the text', near(p.paras[0].before, 6) && p.paras[0].spacing_exact && near(p.paras[0].first, 28.35, 0.2) && p.columns === 2, p);
  }],
  ['three clicks', async () => {
    T.addPage(); await wait(200); T.addText(); await wait(120); await type('First line\nSecond line\nThird line'); const s = S().sel.shape;
    const p = document.querySelectorAll('#pages [contenteditable="true"] .op-para');
    await click(mid(p[0], 0.1), { n: 3 }); await wait(120);
    check('three clicks select the paragraph', /^First line\s*$/.test(String(getSelection())), String(getSelection()));
    await tap('ac'); await wait(150); T.commitEdit(); await wait(80);
    const al = T.doc().pages[S().current].shapes.find((x) => x.seq === s.seq).text.paras.map((q) => q.align || 'left');
    check('Centre then centres that paragraph only', al.join() === 'center,left,left', al);
  }],
  ['three clicks above an empty last line', async () => {
    T.addPage(); await wait(200); const s = await box('My title'); if (!S().editing) await dbl(letter(s, 'title', 1)); await press('End', CTRL); await press('Enter'); await wait(60);
    await click(mid(document.querySelectorAll('#pages [contenteditable="true"] .op-para')[0], 0.05), { n: 3 }); await wait(120);
    await tap('ac'); await wait(120); await tap('bold'); await wait(120); T.commitEdit(); await wait(80); const p = live(s).text.paras;
    check('two looks given one after the other leave the empty line alone', p.length === 2 && p[0].align === 'center' && p[0].runs[0].bold && p[1].align !== 'center' && !p[1].runs[0].bold, p);
  }],
  ['with only a cursor', async () => {
    T.addPage(); await wait(200); const s = await box('Hello there'); if (!S().editing) await dbl(letter(s, 'Hello', 1)); await press('End', CTRL);
    for (const k of ['copy', 'cut']) {
      const dt = new DataTransfer(); dt.setData('text/plain', 'kept');
      const e = new ClipboardEvent(k, { clipboardData: dt, bubbles: true, cancelable: true }); flow().dispatchEvent(e); await wait(60);
      check(`Ctrl+${k === 'copy' ? 'C' : 'X'} with nothing selected leaves the words and the clipboard alone`, !e.defaultPrevented && dt.getData('text/plain') === 'kept' && flow().textContent.replace(/[\u200b\u00ad]/g, '') === 'Hello there', [e.defaultPrevented, flow().textContent]);
    }
    await press('Enter'); await press('a', CTRL); await tap('ac'); await fill('size', 24); T.commitEdit(); await wait(80);
    check('Ctrl+A gives the look to an empty last line too', live(s).text.paras.length === 2 && live(s).text.paras.every((p) => p.align === 'center') && live(s).text.paras[1].runs.every((r) => r.size === 24), live(s).text.paras);
  }],
  ['the zoom keeps its place', async () => {
    T.addPage(); await wait(250); T.addBasic(1); await wait(150); T.commitEdit(); T.setGeom('x', 300); T.setGeom('y', 600); T.setGeom('w', 90); T.setGeom('h', 60); await wait(100);
    const s = S().sel.shape, pg = S().current, v = () => $('view').getBoundingClientRect(), at = () => { const r = T.shapeEl(pg, s).getBoundingClientRect(); return [r.left + r.width / 2 - v().left - $('view').clientWidth / 2, r.top + r.height / 2 - v().top - $('view').clientHeight / 2]; };
    await choose('zoom', '2'); await wait(350);
    check('what is selected is in the middle after zooming in', Math.abs(at()[0]) < 60 && Math.abs(at()[1]) < 40, at());
    check('on its own page', S().current === pg, [S().current, pg]);
    T.select(0, null); const a = T.zoomAnchor(); await tap('zoomout'); await wait(350); const b = T.zoomAnchor();
    check('with nothing selected the middle of the window stays', near(a.y, b.y, 12) && a.page === b.page, [a, b]);
    await choose('zoom', 'fit-page'); await wait(300);
    // something left selected on a page scrolled past long ago
    T.select(pg, s); T.goTo(0); await wait(200); T.setZoom('1.5'); await wait(300); check('something selected on another page does not pull the view back', S().current === 0, S().current);
    T.goTo(pg); T.setZoom('fit-page'); await wait(300);
    const r = T.sheets()[pg].el.getBoundingClientRect();
    check('Whole page shows the page from its top', Math.abs(r.top - v().top - 14) < 4 && S().current === pg, r.top - v().top);
  }],
  ['the background on every page', async () => {
    const d = T.doc(), here = d.pages[S().current];
    here.background_fill = { color: '#ffffff', color2: '#88bbee', angle: 90 }; T.rerender(S().current);
    await tap('t-page'); await tap('bgbtn'); await wait(150); $('pgbgall').scrollIntoView({ block: 'nearest' }); await click(mid($('pgbgall'))); await wait(300);
    check('Apply to all pages takes a gradient with it', d.pages.every((p) => p.background_fill && p.background_fill.color2 === '#88bbee') && d.pages[0].background_fill !== d.pages[1].background_fill, d.pages.map((p) => !!p.background_fill));
    await tap('undo'); await wait(200); check('and one Undo takes it off again', T.doc().pages.filter((p) => p.background_fill).length === 1);
  }],
  ['pressed buttons say so', async () => {
    T.addText(); await wait(120); await type('Words'); await press('a', CTRL); await tap('bold'); await wait(100);
    check('Bold is pressed for a screen reader too', $('bold').getAttribute('aria-pressed') === 'true' && $('italic').getAttribute('aria-pressed') === 'false');
    T.commitEdit();
  }],
]);
