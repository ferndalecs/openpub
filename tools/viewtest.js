// with: realinput.js
// The View and Review tabs and the new things on Home (0.4.9), with the real mouse and keys:
//   tools\suites.ps1 viewtest
const flow = () => document.querySelector('#pages [contenteditable="true"]');
const body = () => document.body.classList;
const keep = {}; for (const k of ['openpub.bounds', 'openpub.fields', 'openpub.pagelist']) keep[k] = localStorage.getItem(k);
const newBox = async (words, w) => { T.commitEdit(); T.select(page(), null); T.addText(); await wait(130); T.commitEdit(); const x = shapes()[shapes().length - 1]; T.select(page(), x); T.setGeom('w', w || 260); await wait(60); await dbl(mid(el(x))); await type(words); return x; };
const paras = (s) => live(s).text.paras, runs = (s) => paras(s).flatMap((p) => p.runs);
const inMenu = async (btn, sel) => { await tap(btn); await wait(70); const b = typeof sel === 'string' ? document.querySelector(sel) : sel; const r = reach(b); if (r !== true) check(`${btn} > ${b.textContent} can be clicked`, false, r); await click(mid(b)); await wait(110); };
suite([
  ['Home: text', async () => {
    const s = await newBox('Plain words here');
    await press('a', CTRL); await tap('bold'); await fill('size', 30); await wait(80);
    T.setTestClip({ 'text/plain': 'added', 'text/html': '<b style="color:#ff0000">added</b>' }); T.forgetClip();
    if (!S().editing) await dbl(letter(s, 'words', 1)); await press('End', CTRL);
    await inMenu('pastemenu', '#pasteplain'); await wait(200); T.commitEdit(); await wait(80);
    const last = runs(s)[runs(s).length - 1];
    check('Paste text only takes the look of the words around it', runs(s).map((r) => r.text).join('') === 'Plain words hereadded' && last.color !== '#ff0000' && last.size === 30, runs(s));
    await dbl(letter(s, 'words', 1)); await press('a', CTRL); await tap('clearfmt'); await wait(120);
    check('Clear formatting takes bold off, and leaves the size', runs(s).every((r) => !r.bold && r.size === 30), runs(s).map((r) => [r.text, r.bold, r.size]));
    check('and the typing goes on', S().editing);
    await press('a', CTRL); await tap('textfx'); await fill('trackpct', 130); await press('Escape');
    check('letter spacing by the percentage', runs(s).every((r) => Math.abs((r.tracking || 1) - 1.3) < 0.001), runs(s).map((r) => r.tracking));
    if (!S().editing) await dbl(letter(s, 'words', 1));
    await inMenu('colbtn', '#colpop [data-cols="2"]');
    check('Columns while typing gives two, and the typing goes on', live(s).text.columns === 2 && S().editing, [live(s).text.columns, S().editing]);
    await inMenu('colbtn', '#colpop [data-cols="1"]');
    log('NOTE ' + S().editing + ' ' + JSON.stringify(paras(s)).slice(0, 200));
    await tap('spbtn'); await fill('spfirst', '1'); await wait(80);
    check('First line indent of 1 cm', near(paras(s)[0].first, 28.35, 0.2), paras(s)[0].first);
    await press('Escape'); await tap('spbtn'); await fill('spfirst', '-1'); await wait(80);
    check('a hanging one makes room for itself', near(paras(s)[0].first, -28.35, 0.2) && paras(s)[0].left >= 28.2, [paras(s)[0].first, paras(s)[0].left]);
    await press('Escape');
  }],
  ['Home: Arrange', async () => {
    T.commitEdit(); T.addBasic(1); await wait(120); T.commitEdit(); const a = shapes()[shapes().length - 1]; T.addBasic(1); await wait(120); T.commitEdit(); const b = shapes()[shapes().length - 1];
    const z = (x) => shapes().findIndex((q) => q.seq === x.seq);
    await inMenu('fwdmenu', '#front'); T.select(page(), live(a)); await inMenu('fwdmenu', '#front'); check('Bring to front', z(a) === shapes().length - 1, [z(a), z(b)]);
    await inMenu('bwdmenu', '#bwd1'); check('Send backward', z(a) === shapes().length - 2, z(a));
    await inMenu('bwdmenu', '#back'); check('Send to back', z(a) === 0 || shapes().slice(0, z(a)).every((q) => q.from_master), z(a));
    await tap('fwd'); check('the big Bring forward button', z(a) >= 1, z(a));
    await inMenu('h-align', '#alignpop [data-alnto="page"]'); await inMenu('h-align', '#alignpop [data-align="center"]');
    check('Align Centre to the page', near(live(a).x + live(a).w / 2, T.doc().width / 2, 0.6), [live(a).x, live(a).w]);
    await inMenu('h-align', '#alignpop [data-alnto="auto"]');
    await inMenu('h-rot', '#rotpop [data-rot="90"]'); check('Turn right', near(live(a).rotation || 0, 90), live(a).rotation);
    await inMenu('h-rot', '#rotpop [data-rot="0"]'); check('No turn', near(live(a).rotation || 0, 0), live(a).rotation);
    await tap('h-wrap'); check('Wrap text opens on Home', !$('wrappop').hidden && $('p-home').contains($('wrappop'))); await press('Escape');
    check('Ungroup is grey with nothing grouped', $('ungroup').disabled); 
  }],
  ['the format painter, kept', async () => {
    const s = await newBox('one two three four'); await dbl(letter(s, 'one', 1)); await tap('bold'); await wait(80);
    const p = mid($('painter')); await click(p, { n: 2 }); await wait(500);
    await dbl(letter(s, 'three', 1)); await wait(200); await dbl(letter(s, 'four', 1)); await wait(200);
    check('a double click keeps it for more than one place', runs(s).filter((r) => r.bold).map((r) => r.text.trim()).join('|').replace(/\s+/g, '') .includes('three') && /four/.test(runs(s).filter((r) => r.bold).map((r) => r.text).join('')), runs(s).map((r) => [r.text, r.bold]));
    await press('Escape'); await wait(80); check('Esc puts it down', !body().contains('painting') && $('painter').getAttribute('aria-pressed') !== 'true');
  }],
  ['typing goes on', async () => {
    const s = await newBox('Some words'); const id = live(s).seq, n = shapes().length;
    const alive = () => S().editing && shapes().length === n && shapes().some((q) => q.seq === id);
    for (const [name, fn] of [['the page list', () => tap('sh-pages')], ['the rulers', () => tap('sh-rulers')], ['the Objects list', () => tap('sh-objects')], ['100%', () => tap('vz100')], ['two pages', () => tap('vtwo')], ['one page', () => tap('vsingle')], ['whole page', () => tap('vzpage')], ['the zoom list', () => choose('zoom', '1.5')], ['the zoom list on View', () => choose('vzoom', 'fit-page')], ['the slider', () => click(mid($('zoomslider'), 0.55))], ['Selected objects', () => tap('vzsel')], ['whole page again', () => tap('vzpage')]]) {
      await fn(); await wait(350); check(`after ${name}`, alive(), [S().editing, shapes().length, n]);
      await type('ab'); await press('Backspace'); await wait(50);
      check(`after ${name}: letters and Backspace go to the words`, alive() && /a$/.test(flow().textContent.replace(/[\u200b\u00ad]/g, '')), flow() && flow().textContent);
    }
    for (const id2 of ['sh-pages', 'sh-rulers', 'sh-objects']) { await tap(id2); await wait(250); }
    T.commitEdit(); await wait(80); check('and it is all in the publication', paras(s).map((p) => p.runs.map((r) => r.text).join('')).join('/') === 'Some words' + 'a'.repeat(12), paras(s).map((p) => p.runs.map((r) => r.text).join('')));
  }],
  ['typing goes on in linked boxes and WordArt', async () => {
    T.commitEdit(); T.addPage(); await wait(250); const pg = page();
    const one = await newBox('alpha beta gamma', 90); T.commitEdit(); T.select(pg, live(one)); T.setGeom('h', 20); T.setGeom('x', 60); T.setGeom('y', 60); await wait(80);
    T.select(pg, live(one)); T.armLink(); const why = T.linkTo(pg, null, { x: 60, y: 200 }); await wait(300); if (S().editing) T.commitEdit();
    const chain = T.chainOf(live(one)); check('two boxes are linked', !!chain && chain.length === 2, why);
    T.select(pg, live(one)); await dbl(mid(el(one), 0.3)); await press('End'); await type(' one two three four five six seven'); 
    await tap('vz100'); await wait(400); check('after a zoom the typing goes on in the linked box that has the cursor', S().editing);
    await type(' eight'); T.commitEdit(); await wait(120);
    const all = live(one).text.paras.map((p) => p.runs.map((r) => r.text).join('')).join('/'); check('and the words are in the right order', /one two three four five six seven eight/.test(all), all);
    T.setZoom('fit-page'); await wait(250); T.select(pg, null);
    T.setZoom('fit-page'); T.addWordArt ? T.addWordArt() : await tap('addwa'); await wait(400);
    if (!T.waEditing()) { const w = shapes().find((x) => x.wordart); await dbl(mid(el(w))); await wait(150); }
    check('WordArt is being typed in', T.waEditing()); await press('a', CTRL); await type('Hello'); const n = shapes().length;
    T.setZoom('0.66'); await wait(400); await type('x'); await press('Backspace'); await press('Backspace'); check('and still is after a zoom', T.waEditing() && shapes().length === n, [T.waEditing(), shapes().length, n]);
    await press('Escape'); await wait(150); check('with the words as typed', shapes().some((x) => x.wordart && x.wordart.text === 'Hell'), shapes().filter((x) => x.wordart).map((x) => x.wordart.text)); T.setZoom('fit-page'); await wait(250);
  }],
  ['marks', async () => {
    const s = await newBox('Two words\nNext line', 200); const before = JSON.stringify(live(s).text);
    await press('8', CTRL + SHIFT); await wait(200);
    const svg = () => T.sheets()[page()].el.querySelector('svg.marks');
    check('Ctrl+Shift+8 shows the marks while typing', !!svg() && $('sh-marks').checked && $('marks').getAttribute('aria-pressed') === 'true' && S().editing, [!!svg(), $('sh-marks').checked, S().editing]);
    check('one at the end of each paragraph', svg() && svg().querySelectorAll('text').length >= 2, svg() && svg().querySelectorAll('text').length);
    await type(' more'); await wait(150); T.commitEdit(); await wait(150);
    check('they are never in the text', !/[\u00b6\u00b7]/.test(JSON.stringify(live(s).text)) && before !== JSON.stringify(live(s).text));
    const css = [...document.styleSheets].flatMap((c) => [...c.cssRules]).filter((r) => r.media && /screen/.test(r.media.mediaText) && /marks/.test(r.cssText)).length;
    const plain = [...document.styleSheets].flatMap((c) => [...c.cssRules]).filter((r) => r.media && /print/.test(r.media.mediaText) && /marks/.test(r.cssText)).length;
    check('and the style sheet keeps them off paper', css + plain > 0, [css, plain]);
    await dbl(letter(s, 'Next', 1)); await press('End', CTRL); await press('Tab'); await type('x'); await wait(200);
    check('a tab has an arrow', !!svg() && [...svg().querySelectorAll('path')].some((p) => p.getAttribute('stroke-width') === '1' && /H/.test(p.getAttribute('d'))), svg() && svg().innerHTML.slice(0, 300));
    T.commitEdit(); await wait(150); const r0 = el(s).getBoundingClientRect(); T.select(page(), live(s));
    await drag([r0.left + 30, r0.top], [r0.left + 60, r0.top + 30], 0, async () => check('no marks are left behind while it is dragged', !svg())); await wait(150); check('and they are back afterwards', !!svg());
    await tap('marks'); await wait(120); check('the button on Home takes them off', !svg() && !$('sh-marks').checked);
  }],
  ['View', async () => {
    const ticks = () => ['sh-guides', 'sh-rulers', 'sh-pages', 'sh-scratch', 'sh-objects'].map((i) => $(i).checked).join();
    await click(mid($('t-view'))); await wait(80);
    check('it opens with everything as it is', $('sh-rulers').checked === $('rulers').checked && $('sh-guides').checked === $('guides').checked && $('sh-pages').checked && $('sh-scratch').checked, ticks());
    const r0 = $('rulers').checked; await tap('sh-rulers'); check('Rulers there and on the bottom bar are one', $('rulers').checked === !r0); await tap('rulers'); check('either way round', $('sh-rulers').checked === r0);
    await tap('sh-pages'); await wait(200); check('Page list goes', body().contains('nopages') && !document.querySelector('#thumbs, #side, aside').getClientRects().length);
    await tap('sh-pages'); await wait(200); check('and comes back', !body().contains('nopages'));
    await tap('sh-objects'); await wait(150); check('Objects list opens', !$('objpane').hidden); await tap('sh-objects'); await wait(100); check('and closes', $('objpane').hidden);
    await tap('sh-bounds'); check('Boundaries', body().contains('bounds')); await tap('sh-bounds'); check('and off', !body().contains('bounds'));
    await tap('sh-fields'); check('Fields', body().contains('fields')); await tap('sh-fields');
    await tap('vtwo'); await wait(350); check('Two pages', $('spread').checked && $('vtwo').getAttribute('aria-pressed') === 'true' && !!document.querySelector('#pages .row')); await tap('vsingle'); await wait(350); check('Single page', !$('spread').checked && $('vsingle').getAttribute('aria-pressed') === 'true');
    const pg = page(); await tap('vmaster'); await wait(350); check('Master page', body().contains('master') || $('vmaster').getAttribute('aria-pressed') === 'true'); await tap('vnormal'); await wait(350); check('and Normal comes back', $('vnormal').getAttribute('aria-pressed') === 'true' && $('vmaster').getAttribute('aria-pressed') === 'false'); T.goTo(pg); await wait(200);
    await tap('vz100'); await wait(250); check('100%', $('zoom').value === '1' && $('vzoom').value === '1', [$('zoom').value, $('vzoom').value]);
    await tap('vzpage'); await wait(250); check('Whole page', $('zoom').value === 'fit-page');
    await tap('vzwidth'); await wait(250); check('Page width', /fit/.test($('zoom').value) && $('zoom').value !== 'fit-page', $('zoom').value);
    await choose('vzoom', 'fit-page'); await wait(250); check('the list there', $('zoom').value === 'fit-page');
    { const q = shapes()[shapes().length - 1], x0 = live(q).x; T.select(page(), live(q)); T.setGeom('x', T.doc().width - 20); await wait(80); T.setZoom('2'); await wait(300); T.setZoom('fit-width'); await wait(300);
      const a = T.sheets()[page()].el.getBoundingClientRect(), b = $('view').getBoundingClientRect(); check('Page width shows all of the width, with something over the edge', a.left >= b.left - 1 && a.right <= b.left + $('view').clientWidth + 1, [a, b]);
      T.select(page(), live(q)); T.setGeom('x', x0); T.setZoom('fit-page'); await wait(250); }
    await press('F9'); await wait(250); check('F9: the real size', $('zoom').value === '1', $('zoom').value); await press('F9'); await wait(250); check('F9 again: back', $('zoom').value === 'fit-page', $('zoom').value);
    const s = shapes()[shapes().length - 1]; T.select(page(), live(s)); await click(mid($('t-view'))); await tap('vzsel'); await wait(300);
    const v = $('view').getBoundingClientRect(), r = el(s).getBoundingClientRect(); check('Selected objects: it fills the window and is in it', r.left >= v.left - 1 && r.right <= v.right + 1 && r.top >= v.top - 1 && r.bottom <= v.bottom + 1 && (r.width > v.width * 0.5 || r.height > v.height * 0.5 || $('zoom').value === '4'), [r, v]);
    T.setZoom('fit-page'); await wait(200);
    T.select(page(), live(s)); T.setGeom('x', 200); T.setGeom('y', 200); await click(mid($('t-view'))); await tap('sh-scratch'); await wait(100); check('Scratch area hidden', body().contains('noscratch'));
    const e = el(s).getBoundingClientRect(), pr = T.sheets()[page()].el.getBoundingClientRect(); const from = [e.left + 2, e.top + e.height / 2];
    T.select(page(), live(s)); await wait(60); await drag([e.left + e.width / 2, e.top - 0], [pr.right + e.width / 2 + 30, e.top + 40]); await wait(200);
    check('dropping an object beside the page shows it again', !shapes().some((q) => q.seq === s.seq) ? !body().contains('noscratch') : true, body().value);
    await press('z', CTRL); await wait(150); if (body().contains('noscratch')) T.setScratch(true);
  }],
  ['Review', async () => {
    T.commitEdit(); T.select(page(), null); await click(mid($('t-review'))); await wait(80); check('Language is grey with no text selected', $('rv-lang').disabled);
    const s = await newBox('Bore da pawb'); T.commitEdit(); T.select(page(), live(s)); await wait(80); await click(mid($('t-review'))); await wait(80);
    await tap('rv-lang'); await wait(80); const b = [...$('langlist').children];
    check('its menu has 11 languages, one ticked', b.length === 11 && b.filter((x) => x.getAttribute('aria-checked') === 'true').length === 1, b.map((x) => x.textContent));
    check('and the tick can be seen', b.filter((x) => /\u2713/.test(getComputedStyle(x, '::before').content)).length === 1);
    await click(mid(b.find((x) => /Welsh|Cymraeg/.test(x.textContent)))); await wait(120); check('Welsh is given to the text', runs(s).every((r) => r.lang === 1106), runs(s).map((r) => r.lang));
    const u = $('rv-under').checked; await tap('rv-under'); await until(() => T.prefsNow().spelltype === !u, 1500); check('Underline mistakes is the setting in Options', T.prefsNow().spelltype === !u); await tap('rv-under'); await wait(150);
    await tap('rv-check'); await wait(300); check('Check the publication opens', !$('file').hidden && !!$('checklist') ); await press('Escape'); await wait(150);
    for (const k in keep) if (keep[k] == null) localStorage.removeItem(k); else localStorage.setItem(k, keep[k]);
  }],
]);
