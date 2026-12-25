// with: realinput.js
// Every control does its job (0.4.16), stage 5: pages. Master pages (rename, copy, delete, sides, a
// range, their background), guides (position, right-click), page numbers anywhere, page sizes, the page
// list's menu, copies of a page, and colour and font schemes of one's own.
//   tools\suites.ps1 controltest12
const D = () => T.doc(), M = (i) => D().pages[i].master, all = () => D().pages.map((p) => p.master), name = (id) => T.masterList().find((m) => m.id === id).name;
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const menu = async (btn) => { await tap(btn); await wait(120); };
const put = async (id, v) => { await click(mid($(id))); await press('a', CTRL); await type(String(v)); await wait(60); };
const items = (i) => D().pages[i].shapes.filter((s) => s.from_master);
const numbers = (i) => { const out = []; const go = (l) => { for (const s of l) { if (s.children) go(s.children); if (s.text) for (const p of s.text.paras) for (const r of p.runs) if (r.field === 'page') out.push(s); } }; go(items(i)); return out; };
const thumb = (i) => [...document.querySelectorAll('.thumb')].find((t) => t.opThumb && t.opThumb.index === i);
const ctx = async (words) => { const b = [...document.querySelectorAll('#ctxmenu button')].find((x) => x.textContent.startsWith(words)); if (!b) { check('the menu has ' + words, false, $('ctxmenu').textContent); return; } await click(mid(b)); await wait(150); };
/** A publication of n empty pages, all with one master page. */
const pages = async (n) => {
  T.commitEdit(); if (S().masterMode) T.setMasterMode(false);
  T.goTo(0); await wait(60);
  const d = D(); d.masters = []; delete d.guides; delete d.hide_first_number;
  while (d.pages.length > 1) { T.goTo(d.pages.length - 1); T.deletePage(); }
  await wait(120); const p = D().pages[0]; p.shapes = []; p.master = 1; for (const k of ['background', 'background_sc', 'background_fill', 'section', 'guides']) delete p[k]; D().masters = [];
  T.rerender(0); while (D().pages.length < n) T.addPage();
  T.goTo(0); await wait(250); T.select(0, null); hush();
};
suite([
  ['master pages: copy, rename, delete', async () => {
    await pages(4); T.setPageNumber('bc'); await wait(150); T.goTo(1); await wait(100);
    await menu('mastersbtn'); check('the last one can not be deleted', $('masterdel').disabled); check('the menu fits the window', $('masterpop').getBoundingClientRect().bottom <= innerHeight + 1, $('masterpop').getBoundingClientRect().bottom); await tap('mastercopy'); await wait(200);
    check('page 2 has a copy', M(1) !== M(0) && M(2) === M(0) && items(1).length === items(0).length && items(1)[0].seq !== items(0)[0].seq, all()); check('and says so', /Page 2 uses/.test(note()), note());
    await menu('mastersbtn'); await click(mid($('masterren'))); await wait(80); check('the name is ready to type over', document.activeElement === $('masterrenname')); await press('a', CTRL); await type('Cover'); await press('Enter'); await wait(120);
    check('it is renamed', name(M(1)) === 'Cover' && $('masterpop').hidden, name(M(1)));
    await menu('mastersbtn'); await click(mid($('masterren'))); await press('a', CTRL); await type(name(M(0))); await press('Enter'); await wait(80); check('not to a name another has', !$('masterrenwhy').hidden && name(M(1)) === 'Cover', $('masterrenwhy').textContent);
    await press('Escape'); await wait(60); check('Esc shuts the box first', $('masterrenbox').hidden && !$('masterpop').hidden); await press('Escape');
    await menu('mastersbtn'); check('Delete names it', $('masterdel').textContent === 'Delete Cover', $('masterdel').textContent); await tap('masterdel'); await wait(200);
    check('its page goes to the other', M(1) === M(0) && T.masterList().length === 1, [all(), T.masterList()]); T.undo(); await wait(150); check('Undo brings it back', M(1) !== M(0) && name(M(1)) === 'Cover', all());
  }],
  ['master pages for some pages', async () => {
    await pages(8); T.goTo(1); await wait(80); T.copyMaster(); await wait(150); const b = M(1);
    await menu('mastersbtn'); await put('masterpages', '4-5, 7'); await press('Enter'); await wait(200); check('a range', [1, 3, 4, 6].every((i) => M(i) === b) && [0, 2, 5, 7].every((i) => M(i) !== b), all());
    await menu('mastersbtn'); await put('masterpages', '4-9'); await press('Enter'); await wait(100); check('pages there are not', !$('masterpageswhy').hidden && /1 to 8/.test($('masterpageswhy').textContent), $('masterpageswhy').textContent); await press('Escape');
    check('ranges are read', JSON.stringify([T.readPages('2 - 4'), T.readPages('3 to 5;8'), T.readPages('5-3'), T.readPages('1 2'), T.readPages('x'), T.readPages('0'), T.readPages('')]) === '[[1,2,3],[2,3,4,7],[2,3,4],[0,1],null,null,null]', [T.readPages('2 - 4'), T.readPages('3 to 5;8'), T.readPages('1 2')]);
  }],
  ['left and right', async () => {
    await pages(5); T.goTo(1); await wait(80);
    await menu('mastersbtn'); await tap('masterleft'); await wait(120); check('with one for all it says what to do', /Every page uses/.test(note()) && !T.masterPair(), note());
    T.copyMaster(); await wait(120); const b = M(1), a = M(0); await menu('mastersbtn'); await tap('masterleft'); await wait(200); check('left-hand pages', all().join() === [a, b, a, b, a].join() && !!T.masterPair(), all());
    T.goTo(1); T.addPage(); await wait(200); check('a page added: each has its side', all().join() === [a, b, a, b, a, b].join(), all());
    T.goTo(0); T.deletePage(); await wait(200); check('one taken out', all().join() === [a, b, a, b, a].join(), all()); T.undo(); await wait(150); check('Undo', all().join() === [a, b, a, b, a, b].join(), all());
    T.movePage(0, 3); await wait(200); check('one moved', all().join() === [a, b, a, b, a, b].join(), all()); T.goTo(2); T.duplicatePage(); await wait(200); check('one copied', all().join() === [a, b, a, b, a, b, a].join(), all());
    T.goTo(1); await wait(80); await menu('mastersbtn'); check('the menu says which side', /left-hand/.test($('masterlist').textContent) && /right-hand/.test($('masterlist').textContent), $('masterlist').textContent); await tap('masterall'); await wait(200); check('one for all pages ends it', !T.masterPair() && all().every((m) => m === b), all());
  }],
  ['page number on the outside edge', async () => {
    await pages(4); await menu('pnbtn'); await click(mid(document.querySelector('#pnpop [data-pn=bo]'))); await wait(250);
    const side = (i) => { const s = numbers(i)[0], e = s && T.sheets()[i].el.querySelector(`[data-seq="${s.seq}"]`); return T.masterPair() && (M(i) === T.masterPair().left ? 'left' : 'right'); };
    check('two master pages', !!T.masterPair() && [0, 1, 2, 3].map(side).join() === 'right,left,right,left', all()); check('and it says so', /master page each/.test(note()), note());
    const txt = (i) => { const p = numbers(i)[0].text.paras[0]; return p.runs.map((r) => (r.field ? '#' : r.text)).join(''); };
    check('right on the right, left on the left', txt(0) === '\t\t#' && txt(1) === '#', [txt(0), txt(1)]); check('the menu shows it', T.pageNumberPlace() === 'bo', T.pageNumberPlace()); T.goTo(1); await wait(80); check('on a left page too', T.pageNumberPlace() === 'bo', T.pageNumberPlace());
    await menu('pnbtn'); await tap('pnoff'); await wait(200); check('Remove takes both off', [0, 1, 2, 3].every((i) => !numbers(i).length), [0, 1, 2, 3].map((i) => numbers(i).length));
    T.undo(); await wait(150); T.undo(); await wait(150); check('Undo twice: one master page again', T.masterList().length === 1 && !T.masterPair(), T.masterList());
    await pages(1); T.setPageNumber('bo'); await wait(200); T.addPage(); await wait(200); check('a page added later has it on its side', numbers(1).length === 1 && txt(1) === '#' && txt(0) === '\t\t#', [numbers(1).length]);
  }],
  ['page numbers in other boxes', async () => {
    await pages(3); T.setMasterMode(true); await wait(150); T.addText(); await wait(150); T.commitEdit(); let s = S().sel.shape; s.x = 200; s.y = 300; s.w = 120; s.h = 30; s.text.paras[0].runs = [Object.assign({}, s.text.paras[0].runs[0], { text: 'Page ' }), Object.assign({}, s.text.paras[0].runs[0], { text: '#', field: 'page' })];
    T.nudge ? T.nudge(1, 0) : 0; await wait(150); T.setMasterMode(false); await wait(200); check('a number in a box on the master page', numbers(2).length === 1, items(2).length);
    await menu('pnbtn'); check('Remove is there', !$('pnoff').disabled); await tap('pnoff'); await wait(200); check('the box goes with it', [0, 1, 2].every((i) => !items(i).length), items(0).map((x) => x.text && words(x.text))); T.undo(); await wait(200); check('Undo', numbers(1).length === 1);
    T.setPageNumber('tr'); await wait(200); check('choosing a place moves it', numbers(1).length === 1 && T.pageNumberPlace() === 'tr' && items(1).length === 1, [numbers(1).length, T.pageNumberPlace()]);
    T.undo(); await wait(150); for (const p of D().pages) for (const x of p.shapes) if (x.from_master) x.text.paras[0].runs[0].text = 'Year 7 news, page '; await menu('pnbtn'); await tap('pnoff'); await wait(200); check('other words stay', items(1).length === 1 && words(items(1)[0].text) === 'Year 7 news, page ' && !numbers(1).length, items(1).map((x) => words(x.text)));
  }],
  ['the background of a master page', async () => {
    await pages(2); T.setMasterMode(true); await wait(120); T.setPageBackground('#ffeecc'); await wait(150); T.setMasterMode(false); check('its pages have it', D().pages.every((p) => p.background === '#ffeecc')); T.goTo(1); T.addPage(); await wait(200); check('and a new page', D().pages[2].background === '#ffeecc', D().pages[2].background);
    T.insertPages(2, true); await wait(200); check('and several', D().pages.every((p) => p.background === '#ffeecc'), D().pages.map((p) => p.background)); T.copyMaster(); await wait(100); T.setMasterMode(true); T.setPageBackground('#ccddff'); await wait(100); T.setMasterMode(false); const i = page(), b = M(i);
    T.goTo(0); T.applyMaster([0], b); await wait(150); check('changing master page changes the background', D().pages[0].background === '#ccddff', D().pages[0].background); T.setPageBackground('#00ff00'); T.applyMaster([0], M(1)); await wait(150); check('but not one of its own', D().pages[0].background === '#00ff00', D().pages[0].background);
    T.setPageBackground(null, true); await wait(150); T.addPage(); await wait(150); check('off every page: new pages have none', D().pages.every((p) => !p.background), D().pages.map((p) => p.background)); 
    T.setPageBackground('#abcdef', true); await wait(100); T.undo(); await wait(150); check('Undo takes it off the master pages', D().masters.every((m) => !m.background), D().masters);
    T.setPageBackground('#abcdef', true); await wait(100); const S0 = OpenPubSchemes.LIST[1]; T.setColours(S0, true); await wait(200); const bg = D().masters.filter((m) => m.background).map((m) => m.background); check('new colours change it as they do the pages', bg.length > 0 && bg.every((x) => x === D().pages[0].background && x !== '#abcdef'), [bg, D().pages[0].background]);
  }],
  ['different first page and backgrounds', async () => {
    await pages(4); T.setPageNumber('bc'); T.setPageBackground('#cfe6fa', true); await wait(100); T.setDifferentFirst(true); await wait(150); check('a different first page keeps the background', D().pages[0].background === '#cfe6fa' && !numbers(0).length, [D().pages[0].background, numbers(0).length]);
    T.goTo(0); T.insertPages(1, true); await wait(150); check('and a page put before it has it', D().pages[0].background === '#cfe6fa', D().pages.map((p) => p.background));
    await pages(4); T.setPageNumber('bo'); T.setPageBackground('#cfe6fa', true); await wait(100); T.goTo(2); await wait(60); T.setPageFill(null); T.goTo(0); T.addPage(); await wait(200); check('a page made white stays white when pages are added', !D().pages[3].background && D().pages.filter((p) => p.background === '#cfe6fa').length === 4, D().pages.map((p) => p.background)); check('though it has the other master page now', M(3) === T.masterPair().left, all());
    await pages(2); T.setPageBackground(null, true, { color: '#ffffff', image: 0, opacity: 1, crop: [0.1, 0, 0.1, 0] }); await wait(100); const f = () => [...D().pages, ...D().masters].filter((p) => p.background_fill).map((p) => JSON.stringify(p.background_fill.crop)); T.setPageSize(D().height, D().width); await wait(200); T.addPage(); await wait(150); check('a picture is cut again for new pages too', f().length > 3 && new Set(f()).size === 1, f()); T.setPageSize(D().height, D().width); await wait(150);
    await pages(3); T.setMasterMode(true); T.setPageBackground('#cfe6fa'); T.setMasterMode(false); T.goTo(0); T.setPageFill(null); await wait(100); T.setMasterMode(true); await wait(100); await tap('t-page'); await menu('bgbtn'); check('None can be chosen for the master page', !$('pgbgnone').disabled); await press('Escape'); T.setPageFill(null); await wait(100); T.setMasterMode(false); check('and takes it off', D().pages.every((p) => !p.background) && D().masters.every((m) => !m.background), D().pages.map((p) => p.background));
  }],
  ['left and right, harder cases', async () => {
    await pages(4); T.goTo(1); T.copyMaster(); await wait(60); const b = M(1), a = M(0); T.applyMaster([3], b); T.goTo(1); T.setPageNumber('bo'); await wait(200); check('a left and a right one that were there are used', all().join() === [a, b, a, b].join() && T.masterList().length === 2 && T.masterPair().left === b && [0, 1, 2, 3].every((i) => numbers(i).length === 1), [all(), T.masterList(), T.masterPair()]);
    T.setDifferentFirst(true); await wait(150); T.goTo(0); T.setPageNumber('bo'); await wait(200); check('a cover gets its number on the right, and the others stay a pair', numbers(0).length === 1 && T.pageNumberPlace() === 'br' && T.masterList().length === 3 && !!T.masterPair() && T.masterPair().left === b, [T.masterList(), T.masterPair(), T.pageNumberPlace()]);
    T.goTo(1); T.addPage(); await wait(200); check('pages still change sides', all().slice(1).join() === [b, a, b, a].join(), all());
    await pages(4); T.setPageNumber('bo'); await wait(100); const p = T.masterPair(); T.goTo(3); T.copyMaster(); await wait(100); T.deleteMaster(M(3)); await wait(150); check('a copy deleted: the page gets the one of its side', M(3) === p.left && T.masterPair() && all().join() === [p.right, p.left, p.right, p.left].join(), all());
    await pages(2); T.setPageNumber('bo'); await wait(100); check('two pages, left and right: page 1 is not a different first page', !T.firstIsDifferent()); T.setDifferentFirst(true); await wait(100); check('but it can be', T.firstIsDifferent() && !numbers(0).length, all()); T.setDifferentFirst(false); await wait(100); check('and back', !T.firstIsDifferent() && numbers(0).length === 1, all());
    await pages(3); T.setPageNumber('bo'); T.goTo(0); T.addText(); await wait(150); T.commitEdit(); const s = S().sel.shape; s.h = 60; s.text.paras = Array.from({ length: 260 }, (_, i) => ({ runs: [Object.assign({}, s.text.paras[0].runs[0], { text: 'Line ' + i })] })); T.rerender(0); const n = T.flowOnPages({ page: 0, shape: s }); await wait(400); const q = T.masterPair(); check('pages added for a long text have their sides', n > 1 && all().every((m, i) => m === (i % 2 ? q.left : q.right)), [n, all()]);
  }],
  ['a cover, and a third master page', async () => {
    const txt = (i) => numbers(i).map((s) => s.text.paras[0].runs.map((r) => (r.field ? '#' : r.text)).join('')).join('|');
    await pages(2); T.setDifferentFirst(true); T.goTo(1); T.setPageNumber('bo'); await wait(150); T.addPage(); await wait(200); check('a cover and one page: a page added has it on its side', txt(1) === '#' && txt(2) === '\t\t#' && T.pageNumberPlace() === 'bo', [txt(1), txt(2), T.pageNumberPlace(), all()]);
    await pages(8); T.setPageNumber('bo'); await wait(150); const p = T.masterPair(); T.goTo(4); T.copyMaster(); await wait(100); const c = M(4); T.applyMaster([5], c); await wait(100); check('the pair stays marked', T.masterPair() && T.masterPair().left === p.left);
    T.goTo(4); T.setPageNumber('bo'); await wait(200); check('pages of another master page get theirs', txt(4) === '\t\t#' && txt(5) === '#' && M(4) === c && M(5) !== c && /right-hand pages now/.test(note()), [txt(4), txt(5), all(), note()]); check('and the pair is still the pair', T.masterPair() && T.masterPair().left === p.left && T.masterPair().right === p.right, T.masterPair());
    T.goTo(2); T.addPage(); await wait(200); check('its pages still change sides', all().every((m, i) => (m !== p.left && m !== p.right) || m === (i % 2 ? p.left : p.right)) && txt(3) === '#', [all(), p]);
  }],
  ['a left and right pair that is no longer used', async () => {
    await pages(2); T.setPageNumber('bo'); await wait(100); T.goTo(0); T.newMaster(); await wait(100); T.setMasterMode(false); T.goTo(1); T.newMaster(); await wait(100); T.setMasterMode(false); const c = M(0), d = M(1); T.goTo(0); T.setPageNumber('bo'); await wait(150);
    check('the two in use are the pair now', T.masterPair().right === c && T.masterPair().left === d && numbers(0).length === 1 && numbers(1).length === 1, [T.masterPair(), all()]); T.goTo(1); T.addPage(); await wait(200); check('and a page added follows', M(2) === c, all());
  }],
  ['a hidden page number on paper', async () => {
    await pages(2); T.setPageNumber('bc'); T.setFirstNumber(false); T.setMasterMode(true); await wait(200); const shown = (i) => /\d/.test([...T.sheets()[i].el.querySelectorAll('.op-shape')].map((e) => e.textContent).join('')); check('it shows on the master page', shown(0)); await T.preparePrint(); check('and is not printed', !shown(0) && shown(1), [shown(0), shown(1)]); T.printRestore(); await wait(200); check('after that it shows again', shown(0)); T.setMasterMode(false); await wait(100); check('and not on the page', !shown(0));
  }],
  ['guides', async () => {
    await pages(2); T.removeAllGuides(); if (!document.body.classList.contains('rulers')) { await tap('t-view'); T.setShown ? T.setShown('rulers', true) : 0; } await wait(150); const g = () => T.guidesOf(page()), rh = $('hruler').getBoundingClientRect();
    T.setGuidesShown(false); await wait(80); const from = [rh.left + rh.width / 2, rh.top + rh.height / 2], to = at(200, 260); await drag([to[0], from[1]], to); check('a guide dragged out shows the guides', document.body.classList.contains('guides') && g().h.length === 1 && near(g().h[0], 260, 4), [g(), document.body.className]);
    const line = () => document.querySelector('.sheet .guideline.h:not(.fixed)'); await click([to[0], mid(line())[1]]); check('a click leaves it', g().h.length === 1);
    const eye = () => { const all = [...document.querySelectorAll('.sheet .guideline.h:not(.fixed)')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'); return all.map((e) => Math.round(mid(e)[1])); }, seen0 = eye(); let held; await drag([to[0], mid(line())[1]], [to[0], mid(line())[1]], 0, async () => { held = eye(); }); check('held still, the guide stays where it is', held.join() === seen0.join(), [seen0, held]);
    const y0 = g().h[0]; await drag([to[0], mid(line())[1]], at(200, 400), 0, async () => { await press('Escape'); }); check('Esc while dragging leaves it', g().h[0] === y0, g());
    await click([to[0], mid(line())[1]], { right: true }); await ctx('Position of this guide'); check('the box asks', !$('gposask').hidden && document.activeElement === $('gpos'), $('gpos').value); await press('a', CTRL); await type('5'); await press('Enter'); await wait(120); check('5 cm from the top', near(g().h[0], 141.73, 0.1) && $('gposask').hidden, g());
    await click([to[0], mid(line())[1]], { right: true }); await ctx('Position'); await press('a', CTRL); await type('99'); await press('Enter'); await wait(80); check('off the page: it says so', !$('gposwhy').hidden && near(g().h[0], 141.73, 0.1), $('gposwhy').textContent); await press('Escape'); await wait(60); check('Esc shuts it', $('gposask').hidden);
    T.addGuide('v', 100); await click([to[0], mid(line())[1]], { right: true }); await ctx('Delete this guide'); check('Delete takes that one', !g().h.length && g().v.length === 1, g()); T.addGuide('h', 300); await wait(60); await click([to[0], mid(line())[1]], { right: true }); await ctx('Clear guides'); check('Clear takes all', !g().h.length && !g().v.length, g());
    T.addGuide('h', 300); await wait(60); await drag([to[0], mid(line())[1]], [to[0], rh.top + 4]); check('let go on the ruler: gone', !g().h.length, g());
  }],
  ['page list and copies', async () => {
    await pages(3); T.addText(); await wait(150); T.commitEdit(); T.select(0, null); await click(mid(thumb(0)), { right: true }); await ctx('Move this page later'); check('Move later', !D().pages[0].shapes.length && D().pages[1].shapes.length === 1, D().pages.map((p) => p.shapes.length));
    await click(mid(thumb(1)), { right: true }); await ctx('Move this page earlier'); check('Move earlier', D().pages[0].shapes.length === 1); T.setMasterMode(true); await wait(120); await click(mid(thumb(2)), { right: true }); await wait(80); check('the menu on the master page', !$('ctxmenu').hidden && /Duplicate/.test($('ctxmenu').textContent)); await press('Escape'); T.setMasterMode(false); await wait(100);
    T.goTo(0); await wait(80); await menu('inspagemenu'); await put('inscount', 2); await choose('inswith', 'copy'); await tap('insmany'); await wait(250); check('two copies of the page', D().pages.length === 5 && D().pages[1].shapes.length === 1 && D().pages[2].shapes.length === 1 && new Set([0, 1, 2].map((i) => D().pages[i].shapes[0].seq)).size === 3, D().pages.map((p) => p.shapes.length)); T.undo(); await wait(200); check('one step', D().pages.length === 3, D().pages.length); T.undo(); await wait(150); check('Undo', D().pages.length === 3);
  }],
  ['page size', async () => {
    await pages(1); const w = D().width; await tap('t-page'); await choose('pgsize', 'custom'); await wait(100); check('Custom puts the cursor in the width', document.activeElement === $('pgw') && /width/.test(note()), [document.activeElement.id, note()]);
    await press('a', CTRL); await type('900'); await press('Enter'); await wait(120); check('a size that can not be says so', /from 1/.test(note()) && D().width === w, [note(), D().width]); await put('pgw', '15'); await press('Enter'); await wait(200); check('one that can is used', near(D().width, 425.2, 0.3), D().width); check('the list says Custom', $('pgsize').value === 'custom'); T.undo(); await wait(200);
    T.setPageSize(425.2, 500); await wait(150); await tap('t-page'); await choose('pgsize', 'custom'); await wait(100); check('Custom again, for a size of its own', document.activeElement === $('pgw'), document.activeElement.id); T.undo(); await wait(150);
    T.addText(); await wait(150); await type('Hello there'); await press('a', CTRL); await tap('t-page'); await choose('pgsize', 'custom'); await wait(150); await press('a', CTRL); await type('16'); await press('Enter'); await wait(200); check('what is typed goes in the box, not in the text', near(D().width, 453.5, 0.3) && words(D().pages[0].shapes[0].text) === 'Hello there', [D().width, words(D().pages[0].shapes[0].text)]); T.commitEdit(); T.undo(); await wait(200);
  }],
  ['schemes of your own', async () => {
    const keep = ['openpub.schemes', 'openpub.fontpairs'].map((k) => [k, localStorage.getItem(k)]); for (const [k] of keep) localStorage.removeItem(k);
    try {
      await pages(1); await menu('colschbtn'); $('schown1').value = '#7a0019'; $('schemesname').scrollIntoView({ block: 'nearest' }); await put('schemesname', 'School'); $('schownuse').scrollIntoView({ block: 'nearest' }); await click(mid($('schownuse'))); await wait(200);
      check('it is used', D().scheme && D().scheme.name === 'School' && D().scheme.colors[1] === '#7a0019', D().scheme); await menu('colschbtn'); const mine = () => document.querySelector('#colschpop .schmine'); check('and is in the menu, ticked', !!mine() && /School/.test(mine().textContent) && mine().firstChild.getAttribute('aria-checked') === 'true', $('colschpop').textContent.slice(-120));
      mine().scrollIntoView({ block: 'nearest' }); await click(mid(mine().querySelector('.schx'))); await wait(80); check('× forgets it', !mine() && !$('colschpop').hidden && T.ownSchemes('schemes').length === 0); await press('Escape');
      await menu('fontschbtn'); await wait(200); $('schfontuse').scrollIntoView({ block: 'nearest' }); await click(mid($('schfontuse'))); await wait(250); await menu('fontschbtn'); check('a pair of fonts too', T.ownSchemes('fontpairs').length === 1 && !!document.querySelector('#fontschpop .schmine'), T.ownSchemes('fontpairs')); await press('Escape');
      localStorage.removeItem('openpub.schemes'); const c = (n) => OpenPubSchemes.LIST[0].colors.map((x, i) => (i === 1 ? '#0000' + String(10 + n) : x.toLowerCase())); T.keepOwn('schemes', { name: 'School', colors: c(0) }); for (let i = 1; i < 12; i++) T.keepOwn('schemes', { name: 'My colours ' + i, colors: c(i) }); let l = T.ownSchemes('schemes').map((s) => s.name); check('tries push out tries, not the one with a name', l.length === 8 && l.includes('School') && l[0] === 'My colours 11', l);
      T.keepOwn('schemes', { name: 'My colours 40', colors: c(0) }); l = T.ownSchemes('schemes').map((s) => s.name); check('the same colours again are the one there is', l[0] === 'School' && l.length === 8, l);
      await menu('colschbtn'); $('schown1').value = '#123456'; $('schemesname').scrollIntoView({ block: 'nearest' }); await put('schemesname', 'By Enter'); await press('Enter'); await wait(200); check('Enter in the name uses it', D().scheme && D().scheme.name === 'By Enter' && $('colschpop').hidden, D().scheme && D().scheme.name);
    } finally { for (const [k, v] of keep) if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
  }],
]);
