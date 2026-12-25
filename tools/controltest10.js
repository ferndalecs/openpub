// with: realinput.js
// Every control does its job (0.4.15), stage 4: Find, spelling, links, styles, the format painter.
//   tools\suites.ps1 controltest10
const box = async (paras, more) => {
  T.commitEdit(); T.select(page(), null); T.addText(); await wait(140); T.commitEdit();
  const s = S().sel.shape, p0 = s.text.paras[0], r0 = p0.runs[0], o = Object.assign({ x: 60, y: 90, w: 400, h: 120 }, more);
  Object.assign(s, { x: o.x, y: o.y, w: o.w, h: o.h });
  s.text.paras = paras.map((p) => { const q = typeof p === 'string' ? { t: p } : p; return Object.assign({}, p0, q.p, { runs: [].concat(q.t).map((r) => Object.assign({}, r0, { font: 'Arial', size: 12 }, typeof r === 'string' ? { text: r } : r)) }); });
  T.select(page(), null); T.rerender(page()); await wait(80); T.select(page(), live(s)); await wait(60);
  return s;
};
const art = async (text, y) => { T.commitEdit(); T.select(page(), null); T.addWordArt(); await wait(300); T.endWordArt ? T.endWordArt() : 0; await press('Escape'); const s = shapes().filter((x) => x.wordart).pop(); s.wordart.text = text; s.y = y; T.rerender(page()); await wait(80); return s; };
const ps = (s) => live(s).text.paras, home = async () => { if ($('p-home').hidden) await tap('t-home'); await wait(60); };
const put = async (id, v) => { const e = $(id); if (!e) throw new Error('no box ' + id); await click(mid(e)); await press('a', CTRL); if (v === '') await press('Delete'); else await type(String(v)); await wait(60); };
const cursor = async (s, word, i) => { T.select(page(), live(s)); await click(letter(s, word, i || 0)); await wait(80); };
const pick2 = async (s, a, b) => { await cursor(s, a); await click(letter(s, b, b.length - 1).map((v, k) => (k ? v : v + 6)), { mods: SHIFT }); await wait(120); };
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const undos = () => S().undo, msg = () => $('findmsg').textContent;
const clean = async () => { T.commitEdit(); T.addPage(); await wait(200); T.select(page(), null); };
const settled = () => !$('spellpane').hidden && ((!$('spword').hidden && !$('spchange').disabled) || !$('spdone').hidden);
const word = () => ($('spword').hidden ? null : $('spctx').querySelector('b').textContent);
suite([
  ['whole words, and back (H8)', async () => {
    const s = await box(['The qcat sat. A qcategory of eduqcation.', 'Another qcat, qcat\u2019s bowl.']);
    await press('f', CTRL); await put('findq', 'qcat'); await press('Enter'); await wait(120); check('five without it', /of 5/.test(msg()), msg()); await click(mid($('findword'))); await wait(60); await press('Enter'); await put('findq', 'qcat'); await press('Enter'); await wait(120); check('three whole words', /1 of 3/.test(msg()), msg());
    await press('Enter'); await wait(80); check('next', /2 of 3/.test(msg()), msg()); await press('Enter', SHIFT); await wait(80); check('Shift+Enter goes back', /1 of 3/.test(msg()), msg()); await tap('findprev'); check('and round to the end', /3 of 3/.test(msg()), msg());
    await put('findr', 'dog'); await tap('replall'); check('only the words', words(live(s).text) === 'The dog sat. A qcategory of eduqcation./Another dog, dog\u2019s bowl.', words(live(s).text)); await click(mid($('findword'))); await press('Escape');
  }],
  ['WordArt, headers and hidden objects (H9)', async () => {
    await clean(); const w = await art('Zummer Fair', 120), s = await box(['Come to the Zummer show'], { y: 300 });
    T.select(page(), null); await press('f', CTRL); await put('findq', 'zummer'); await press('Enter'); await wait(150); check('both are found', /1 of 2/.test(msg()), msg()); const first = S().sel && S().sel.shape; await press('Enter'); await wait(150); const second = S().sel && S().sel.shape;
    check('each is selected in turn', first && second && first.seq !== second.seq && [first, second].some((x) => x.wordart), [first && first.kind, second && second.kind]); await put('findr', 'Winter'); await tap('replall'); check('and replaced', live(w).wordart.text === 'Winter Fair' && words(live(s).text) === 'Come to the Winter show', live(w).wordart.text); await press('Escape');
    // in the footer
    await clean(); await box(['Term 2025']); T.editHeaderFooter ? T.editHeaderFooter('footer') : 0; await wait(300); await type('School year 2025'); await wait(80); T.commitEdit(); T.setMasterMode(false); await wait(200); T.select(page(), null);
    await press('f', CTRL); await put('findq', '2025'); await press('Enter'); await wait(150); check('it says where else', $('findalso') && !$('findalso').hidden && /master page/.test($('findalso').textContent), $('findalso') && $('findalso').textContent);
    await tap('findmaster'); await wait(250); check('and goes there', S().masterMode !== false && document.body.classList.contains('master-mode') && S().sel && /School year/.test(words(S().sel.shape.text)), S().sel && words(S().sel.shape.text)); await press('Escape'); T.setMasterMode(false); await wait(100);
    const h = await box(['Qhidden words'], { y: 400 }); live(h).hidden = true; T.select(page(), null); T.rerender(page()); await press('f', CTRL); await put('findq', 'qhidden'); await press('Enter'); await wait(120); check('hidden objects are mentioned', /No matches/.test(msg()) && /hidden/.test($('findalso').textContent), $('findalso').textContent); await press('Escape');
  }],
  ['the format painter (H19)', async () => {
    await clean(); await home(); T.setZoom('0.5'); await wait(150); T.goTo(page()); await wait(100); const a = await box([{ t: { text: 'Red list', color: '#cc0000', bold: true, underline: true, underline_style: 'double' }, p: { bullet: { text: '\u2605' }, left: 20, first: -20, spacing: 1.5, align: 'center' } }]);
    T.addTable(2, 2); await wait(150); T.commitEdit(); const t = S().sel.shape; t.y = 300; for (const c of t.table.cells) c.paras[0].runs[0].text = 'Cell'; T.rerender(page());
    const g1 = await box(['In a group'], { y: 460, h: 40 }), g2 = await box(['Too'], { y: 520, h: 40 }); T.selectMany(page(), [live(g1), live(g2)]); T.groupSel(); await wait(100); const g = S().sel.shape;
    T.select(page(), live(a)); await tap('painter'); let r = el(t).querySelector('td').getBoundingClientRect(); T.select(page(), null); await click([r.left + 30, r.top + r.height / 2]); await wait(150);
    check('a table takes the look', live(t).table.cells.every((c) => c.paras[0].runs[0].color === '#cc0000' && c.paras[0].runs[0].underline_style === 'double'), live(t).table.cells[0].paras[0].runs[0]);
    T.commitEdit(); T.select(page(), live(a)); await tap('painter'); r = el(g).querySelector('.op-flow').getBoundingClientRect(); await click([r.left + 10, r.top + 5]); await wait(150); check('and a group', live(g).children.every((c) => c.text.paras[0].runs[0].bold && c.text.paras[0].bullet && c.text.paras[0].spacing === 1.5 && c.text.paras[0].align === 'center'), live(g).children.map((c) => c.text.paras[0]));
    const b = await box(['Plain line', 'Second plain line'], { y: 600 }); T.select(page(), live(a)); await tap('painter'); await click(letter(b, 'Second', 2)); await wait(120); T.commitEdit(); check('an object takes bullets and spacing too', ps(b).every((p) => p.bullet && p.bullet.text === '\u2605' && p.spacing === 1.5 && p.left === 20), ps(b)[0]);
    // WordArt
    const w = await art('Fair', 680); w.wordart.font = 'Impact'; w.wordart.bold = true; w.fill = { color: '#00aa00', opacity: 1 }; T.rerender(page()); T.select(page(), live(w)); hush(); await tap('painter'); check('WordArt can be copied from', document.body.classList.contains('painting') && !note(), note());
    const v = await art('Show', 740); T.select(page(), live(w)); if (!document.body.classList.contains('painting')) await tap('painter'); r = el(v).getBoundingClientRect(); await click([r.left + r.width / 2, r.top + r.height / 2]); await wait(150); check('to other WordArt', live(v).wordart.font === 'Impact' && live(v).fill.color === '#00aa00', [live(v).wordart.font, live(v).fill]);
    // nothing to give: no empty step
    T.addShape ? 0 : 0; T.select(page(), live(a)); T.copyLook(); const l = await (async () => { T.addBasic('line'); await wait(120); return S().sel.shape; })(); void l; const n = undos(); T.pasteLook(); check('a line takes the outline or nothing, without an error', undos() <= n + 1);
    // part of a line: the letters only
    const c = await box(['Only some words here'], { y: 30, h: 40 }); T.select(page(), live(a)); T.copyLook(); await cursor(c, 'some'); await click(letter(c, 'words', 4).map((x, k) => (k ? x : x + 4)), { mods: SHIFT }); await wait(80); T.pasteLook(); await wait(80); T.commitEdit(); check('part of a line keeps its paragraph', !ps(c)[0].bullet && ps(c)[0].runs.some((x) => x.bold) && ps(c)[0].runs.some((x) => !x.bold), ps(c)[0]);
  }],
  ['styles keep the whole look (H17)', async () => {
    await clean(); const a = await box([{ t: { text: 'Key fact', underline: true }, p: { bullet: { text: '\u2713' }, left: 20, first: -20, spacing: 1.5, before: 8, right: 10 } }]), b = await box(['Another line'], { y: 240 });
    T.select(page(), live(a)); check('a new style', T.addStyle('Key fact') === ''); T.select(page(), live(b)); T.applyStyle('Key fact'); const q = ps(b)[0]; check('underline, bullet, spacing and indents', q.runs[0].underline && q.bullet && q.bullet.text === '\u2713' && q.spacing === 1.5 && q.before === 8 && q.left === 20 && q.first === -20 && q.right === 10, q);
    // updating it: what others have of their own stays
    T.applyStyle('Key fact'); ps(b)[0].bullet = { text: '', number: 0 }; ps(a)[0].spacing = 2; ps(a)[0].runs[0].color = '#0000cc'; T.select(page(), live(a)); T.updateStyle(); check('an update reaches the others', ps(b)[0].spacing === 2 && ps(b)[0].runs[0].color === '#0000cc', ps(b)[0]); check('but not over what they have of their own', ps(b)[0].bullet && ps(b)[0].bullet.number === 0, ps(b)[0].bullet);
    // the styles OpenPub has leave the rest alone
    ps(b)[0].left = 40; T.select(page(), live(b)); T.applyStyle('Heading'); check('Heading leaves indents alone', ps(b)[0].left === 40 && !!ps(b)[0].bullet, ps(b)[0]);
  }],
  ['links (I6, S23)', async () => {
    await clean(); const s = await box(['See our website: ', 'and the page']); await cursor(s, 'website', 3); await press('End'); hush(); await press('k', CTRL); await wait(120); check('the box opens with only a cursor', !$('linkask').hidden, note()); check('and asks for the words', !$('linkwordsrow').hidden && $('linkwords').value === '');
    await put('linkaddr', 'www.example.org/fair'); await put('linkwords', 'the fair'); const n = undos(); await press('Enter'); await wait(200); T.commitEdit(); const run = () => ps(s)[0].runs.find((r) => r.link); check('linked words go in', words(live(s).text) === 'See our website: the fair/and the page' && run() && run().text === 'the fair' && run().link === 'https://www.example.org/fair' && run().underline, ps(s)[0].runs); check('one step', undos() === n + 1, [n, undos()]);
    await cursor(s, 'page', 2); await press('End'); await press('k', CTRL); await wait(100); await put('linkaddr', 'example.org'); await press('Enter'); await wait(150); await type(' ok'); await wait(60); T.commitEdit(); check('no words: the address; typing after it is plain', words(live(s).text).endsWith('and the pageexample.org ok') && ps(s)[1].runs.some((r) => /ok/.test(r.text) && !r.link && !r.underline), ps(s)[1].runs);
    await cursor(s, 'the fair', 3); await press('k', CTRL); await wait(100); check('a link that is there: its words', $('linkwords').value === 'the fair', $('linkwords').value); await put('linkwords', 'our fair'); await press('Enter'); await wait(150); T.commitEdit(); check('can be changed', words(live(s).text).startsWith('See our website: our fair/') && run().link === 'https://www.example.org/fair', words(live(s).text));
    // the menu on Shape Format
    T.select(page(), live(s)); await tap('t-shape'); await tap('linkbtn'); await wait(120); check('no link: nothing to open or remove', $('linkopen').disabled && $('linkdel').disabled); const m = undos(); await tap('linkset'); check('empty: it stays open and says why', !$('linkpop').hidden && !$('linkurlwhy').hidden && undos() === m, [$('linkpop').hidden, undos() - m]);
    await put('linkurl', 'my page'); await tap('linkset'); check('a wrong one too, and keeps it', !$('linkpop').hidden && $('linkurl').value === 'my page' && !live(s).link, $('linkurl').value); await put('linkurl', 'www.example.org'); await tap('linkset'); check('a right one is set', live(s).link === 'https://www.example.org' && $('linkpop').hidden, live(s).link); await tap('linkbtn'); await wait(120); check('now it can be removed', !$('linkopen').disabled && !$('linkdel').disabled); await tap('linkdel'); check('and is', !live(s).link);
  }],
  ['spelling (P11, P12)', async () => {
    await clean(); const s = await box(['Mae hi yn bwrw glaw heddiw.', 'This is definately wrong.']); T.select(page(), live(s)); await press('F7'); await until(settled, 8000); check('a Welsh word is asked about', !!word(), word()); check('the language can be chosen', $('splang') && $('splang').value === '2057', $('splang') && $('splang').value);
    await choose('splang', '1106'); await wait(200); await until(settled, 8000); check('the paragraph is Welsh now', ps(s)[0].runs.every((r) => r.lang === 0x452) && ps(s)[1].runs.every((r) => r.lang !== 0x452), ps(s).map((p) => p.runs.map((r) => r.lang))); check('and the check goes on', word() === 'definately' || word() === null || !/Mae|bwrw|glaw|heddiw/.test(word()), word());
    for (let i = 0; i < 6 && word() && word() !== 'definately'; i++) { await tap('spskip'); await wait(150); await until(settled); } check('at the misspelt word', word() === 'definately', word());
    await tap('spadd'); await wait(200); await until(settled); check('it can be taken back', $('spadded') && !$('spadded').hidden && /definately/.test($('spadded').textContent), $('spadded') && $('spadded').textContent); await tap('spunadd'); await wait(300); await until(settled); check('and is asked about again', word() === 'definately' && $('spadded').hidden, word());
    await tap('spskipall'); await wait(150); for (let i = 0; i < 12 && word(); i++) { await tap('spskip'); await wait(100); await until(settled); } check('at the end: check the ignored ones again', !$('sprecheck').hidden); await tap('sprecheck'); await wait(300); await until(settled); let seen = false; for (let i = 0; i < 12 && word(); i++) { if (word() === 'definately') { seen = true; break; } await tap('spskip'); await wait(100); await until(settled); } check('it comes up again', seen);
    // Review > Language while the pane is open
    ps(s)[1].runs[0].lang = 0x40c; T.select(page(), live(s)); T.setTextLang(0x452); await wait(300); await until(settled); check('a language chosen on the ribbon counts at once', word() !== 'definately', word()); await press('Escape');
  }],
]);
