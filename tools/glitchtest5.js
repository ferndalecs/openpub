// with: realinput.js
// Glitches found by the scan of 0.4.22: linked text, notices, and the copies a mail merge makes.
//   tools\suites.ps1 glitchtest5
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
const said = async (t) => { aid({ cmd: 'cdp', method: 'Input.insertText', params: { text: t } }); await wait(90); };
const G = (s) => [live(s).x, live(s).y, live(s).w, live(s).h];
const wheel = async (dy, mods) => { const [x, y] = mid($('view')); mouse('mouseWheel', x, y, { deltaX: 0, deltaY: dy, modifiers: mods || 0 }); await wait(260); };
/** n empty pages, the first of them shown. */
const clear = async (n) => { T.commitEdit(); T.cancelTool(); T.setMasterMode(false); T.select(0, null); const d = T.doc(); while (d.pages.length > 1) T.deletePage(); d.pages[0].shapes.length = 0; d.pages[0].master = 0; delete d.masters; delete d.pages[0].layout; T.build(); if (n > 1) T.insertPages(n - 1); T.goTo(0); await wait(250); };
const on1 = (i, s) => T.doc().pages[i].shapes.find((x) => x.seq === s.seq);
const star = async (x, y, w, h) => { T.addShape({ kind: 'shape', shape_type: 12, x, y, w: w || 120, h: h || 120, fill: { color: '#ffcc00' } }, false); await wait(80); const s = S().sel.shape; return s; };
const LIST5 = 'Name\tForm\nAnn\t7A\nBen\t7B\nCat\t7C\nDai\t7D\nElin\t7E';
const load5 = async () => { T.mail.list = OpenPubMerge.parse(LIST5); T.mail.skip.clear(); T.showPerson(null); await wait(80); };
const text = (s) => words(s.text), field = (n) => ({ text: '#', field: 'merge:' + n });
/** A story over pages a and b (from 0): its boxes. */
const over = async (a, b) => { T.goTo(a); await wait(80); const s = await box([{ t: Array.from({ length: 60 }, (_, i) => 'w' + (100 + i)).join(' '), p: {} }], { x: 60, y: 90, w: 200, h: 100 }); T.armLink(); const why = T.linkTo(b, null, { x: 60, y: 90 }); if (why) check('linked', false, why); await wait(300); T.commitEdit(); T.goTo(a); await wait(150); return s; };
suite([
  ['words typed in a linked box are in the recovery copy (#21)', async () => {
    await clear(2); const s = await over(0, 1), was = T.chainOf(live(s))[0].shape.text.paras.map((p) => p.runs.map((r) => r.text).join('')).join('/'); await cursor(s, 'w103', 2); await said('NEWWORD'); await wait(100);
    const j = JSON.parse(T.docJsonLive()), st = j.pages[0].shapes.find((x) => x.seq === s.seq).text.paras, all = st.map((p) => p.runs.map((r) => r.text).join('')).join('/').replace(/\u00ad/g, ''); check('the new words', all.includes('w1NEWWORD03') || all.includes('NEWWORD'), all.slice(0, 80)); check('and all the rest', all.includes('w159') && all.replace('NEWWORD', '') === was.replace(/\u00ad/g, ''), all.slice(-60));
    check('the typing goes on', S().editing); await said('X'); await press('Escape'); await wait(120); check('and is kept', words(live(s).text).includes('NEWWORDX') && (words(live(s).text).match(/NEWWORD/g) || []).length === 1, words(live(s).text).slice(0, 80)); await press('z', CTRL); await wait(150); check('Undo takes it back', !words(live(s).text).includes('NEWWORD'));
    // in the second box
    T.goTo(1); await wait(200); const b = T.doc().pages[1].shapes.find((x) => x.text); await cursor(b, 'w150', 2); await said('SECOND'); const all2 = JSON.parse(T.docJsonLive()).pages[0].shapes[0].text.paras.map((p) => p.runs.map((r) => r.text).join('')).join('/'); check('in the second box too', /SECOND/.test(all2) && /w100/.test(all2) && /w159/.test(all2), all2.slice(0, 50)); await press('Escape'); T.goTo(0); await wait(100);
  }],
  ['words typed on a master page are in it on every page (#21)', async () => {
    await clear(3); T.newMaster(); T.setMasterMode(false); const mm = T.masterOf(0); T.applyMaster([0, 1, 2], mm); T.goTo(0); await wait(150); check('one master page for all', [0, 1, 2].every((i) => T.masterOf(i) === T.masterOf(0) && T.masterOf(i) > 0), [0, 1, 2].map((i) => T.masterOf(i))); T.editHeaderFooter('header'); await wait(250); await said('School news'); const j = JSON.parse(T.docJsonLive()); check('all three', j.pages.every((p) => p.shapes.some((x) => x.text && /School news/.test(text(x)))), j.pages.map((p) => p.shapes.filter((x) => x.text).map(text))); await press('Escape'); T.setMasterMode(false); await wait(200);
  }],
  ['a notice to its own page (#24)', async () => {
    await clear(2); const s = await over(0, 1); T.select(0, live(s)); T.toggleContinued(); await wait(200); const has = () => /Continued/.test(T.sheets()[0].el.textContent); check('a notice', has()); const b = T.doc().pages[1].shapes.pop(); T.doc().pages[0].shapes.push(b); b.x = 320; T.build(); T.goTo(0); await wait(250); check('none when both are on one page', !has(), T.sheets()[0].el.textContent.slice(-60)); T.doc().pages[0].shapes.pop(); T.doc().pages[1].shapes.push(b); T.build(); T.goTo(0); await wait(250); check('back when they are apart again', has());
    // (#25) the notices follow the colours and fonts
    for (const p of live(s).text.paras) for (const r of p.runs) { r.color = '#123456'; r.font = 'Arial'; } const n = live(s).text; T.toggleContinued(); T.toggleContinued(); await wait(100); const nr = () => live(s).text.continued_on.runs[0]; check('made like the words', nr().color === '#123456' && nr().font === 'Arial', nr());
    T.setFontScheme({ heading: 'Georgia', body: 'Verdana', name: 'x' }); await wait(200); check('another pair of fonts: the notice too (#25)', nr().font === live(s).text.paras[0].runs[0].font && nr().font !== 'Arial', [nr().font, live(s).text.paras[0].runs[0].font]);
    nr().color = '#123456'; OpenPubSchemes.each(T.doc(), (c) => (c === '#123456' ? { color: '#654321', ref: '' } : null)); check('and another colour', nr().color === '#654321' && live(s).text.paras[0].runs[0].color === '#654321', [nr().color, live(s).text.paras[0].runs[0].color]);
  }],
  ['an article over pages in the copies (#23)', async () => {
    await clear(3); const s = await over(0, 2); T.goTo(1); await wait(100); const n = await box([{ t: [field('Name')] }], { x: 60, y: 90, w: 200, h: 40 }); await load5();
    for (const how of ['catalogue', true]) { if (how === 'catalogue') { T.select(1, null); } const p = T.mergedPages(how), a = p[0].shapes.find((x) => x.text && /w100/.test(text(x))), b = p[p.length - 1].shapes.find((x) => x.text && (x.text.chain || 0) > 0); check(`${how === true ? 'a page filled' : 'a catalogue'}: the boxes are still linked`, a && b && a.text.story && a.text.story === b.text.story, [p.length, a && a.text.story, b && b.text.story]); check('and the names are there', p.some((q) => q.shapes.some((x) => x.text && /Ben/.test(text(x)))), p.map((q) => q.shapes.filter((x) => x.text).map(text).join())); }
  }],
  ['a catalogue with only the last box of the block selected', async () => {
    await clear(1); await load5(); const a = await box([{ t: [field('Name')] }], { x: 60, y: 90, w: 200, h: 30 }), b = await box([''], { x: 60, y: 130, w: 200, h: 30 }); T.select(page(), live(b)); T.insertMergeField('Form'); await wait(120); const all = (p) => p.flatMap((q) => q.shapes.filter((x) => x.text).map(text)).join();
    const got = all(T.mergedPages('catalogue')); check('all of the block is repeated', ['Ann', 'Ben', 'Cat', 'Dai', 'Elin', '7A', '7E'].every((x) => got.includes(x)), got); T.selectMany(page(), [live(a), live(b)]); check('the same with all of it selected', all(T.mergedPages('catalogue')) === got, all(T.mergedPages('catalogue')));
  }],
  ['names in the header of the copies (#22, #26)', async () => {
    await clear(1); T.doc().pages[0].master = 0; await load5(); T.editHeaderFooter('header'); await wait(250); T.insertMergeField('Name'); await wait(100); await press('Escape'); T.setMasterMode(false); await wait(200); T.addText(); await wait(100); await said('Well done'); await press('Escape'); await wait(80);
    check('the field is in the header', shapes().some((x) => x.from_master && x.text.paras.some((p) => p.runs.some((r) => r.field === 'merge:Name'))), shapes().map((x) => [x.from_master, x.role]));
    T.mail.made = null; T.makeCopies(false); check('the copies are made', await until(() => T.mail.made, 8000)); const path = T.mail.made; T.clean(); await wait(80); aid({ cmd: 'openPath', path }); await until(() => /copies/.test($('docname').textContent) && T.doc().pages.length === 5, 8000); await wait(500);
    const names = () => T.doc().pages.map((p) => p.shapes.filter((x) => x.text).map(text).join('|')), ok = () => ['Ann', 'Ben', 'Cat', 'Dai', 'Elin'].every((x, i) => names()[i] && names()[i].includes(x) && (names()[i].match(/Ann|Ben|Cat|Dai|Elin/g) || []).length === 1); check('each has its own name', ok(), names()); check('they count as not saved', S().dirty);
    T.setPageNumber('bc'); await wait(300); check('a page number: each keeps its own name', ok(), names()); check('and the number is there', T.doc().pages.every((p) => p.shapes.some((x) => x.text && x.text.paras.some((q) => q.runs.some((r) => r.field === 'page')))), names()); T.clean();
  }],
]);
