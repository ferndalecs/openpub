// with: realinput.js
// Links on objects and words to another page of the publication (0.3.96), on a Publisher file with one
// of every kind (tools/makeprobe27.vbs): suites.ps1 objlinktest
// Writes out/objlink.pdf (its links are compared with Publisher's own PDF), out/objlink.docx and
// out/objlink-same.docx, which the runner looks into.
const D = () => T.doc(), out = OPENPUB_OUT;
const find = (i, x, y) => D().pages[i].shapes.find((s) => near(s.x, x, 1.5) && near(s.y, y, 1.5));
const goes = () => S().current + 1;
const over = (i, s) => mid(T.shapeEl(i, s));
const go = async (i) => { T.goTo(i); await until(() => T.sheets()[i].rendered, 1500); await wait(150); };
const follow = async (i, s) => { await go(i); await click(over(i, s), { mods: CTRL }); await wait(250); return goes(); };
(async () => {
  try {
    await wait(1100);
    T.quiet(true);
    const ids = D().pages.map((p) => p.id), at = (n) => 'page:' + ids[n - 1];

    // ---- read from the Publisher file
    const kinds = [[60, 60, 'https://www.example.org/shape'], [200, 60, at(3)], [340, 60, at(4)], [60, 140, 'page:first'], [180, 140, 'page:last'], [300, 140, 'page:next'], [420, 140, 'page:back'], [60, 220, at(2)]];
    check('links on shapes and a picture are read, each kind', kinds.every(([x, y, l]) => (find(0, x, y) || {}).link === l), kinds.map(([x, y]) => (find(0, x, y) || {}).link));
    const wordLinks = D().pages[1].shapes.sort((a, b) => a.y - b.y).map((s) => s.text.paras[0].runs[0].link || null);
    check('...and on words', JSON.stringify(wordLinks) === JSON.stringify(['page:first', 'page:last', 'page:next', 'page:back', at(4), null]), wordLinks);
    const group = D().pages[2].shapes.find((s) => s.kind === 'group');
    check('...and on an object in a group', group.children.some((c) => c.link === at(1)) && !group.link);
    check('only the links to a file are listed as lost', D().losses && D().losses.link === 2, D().losses);

    // ---- the PDF and the Word documents (looked into by the runner)
    T.exportPdf.path = out + 'objlink.pdf';
    T.exportPdf();
    check('a PDF is written', await until(() => /objlink\.pdf/.test($('notes').textContent) && !document.querySelector('.op-printlink'), 20000), $('notes').textContent);
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'objlink.docx' });
    await wait(1200);
    T.exportDocx.path = out + 'objlink-same.docx';
    T.exportDocx('same');
    check('the Word documents are written', await until(() => /objlink-same\.docx/.test($('notes').textContent), 30000), $('notes').textContent);
    await wait(400);

    // ---- followed with a real Ctrl+click
    T.setZoom && T.setZoom('fit-page');
    await go(0);
    const to = [];
    for (const [x, y] of kinds.slice(1)) to.push(await follow(0, find(0, x, y)));
    check('Ctrl+click goes where Publisher goes', to.join() === '3,4,1,4,2,4,2', to.join());
    check('...from an object in a group', await follow(2, group.children.find((c) => c.link)) === 1, goes());
    check('...round from the last page to the first', await follow(3, find(3, 60, 60)) === 1, goes());
    await go(1);
    const w = D().pages[1].shapes.sort((a, b) => a.y - b.y)[2], span = [...T.shapeEl(1, w).querySelectorAll('span')].find((x) => x.opLink);
    await click(mid(span), { mods: CTRL }); await wait(250);
    check('...and from words: the next page', goes() === 3, goes());
    check('an object says where it goes', T.shapeEl(1, w) && /the next page/.test(span.title), span.title);

    // ---- made here: Ctrl+K, with a page that has no number yet
    await go(3);
    T.addPage(); await wait(250);
    T.addPage(); await wait(250);
    check('two new pages', D().pages.length === 6 && !D().pages[4].id && goes() === 6);
    T.addBasic(1); await wait(200);
    const s = shapes().slice(-1)[0]; Object.assign(s, { x: 100, y: 100, w: 160, h: 80 }); T.rerender(5); await wait(100);
    const me = () => D().pages.flatMap((p) => p.shapes).find((x) => x.seq === s.seq);
    await click(over(5, s)); await press('k', CTRL); await wait(150);
    check('Ctrl+K on an object asks what to link to', !$('linkask').hidden && /object/.test($('linkq').textContent) && $('linkaddrto').value === 'web' && document.activeElement === $('linkaddr'), document.activeElement.id);
    check('...the address box in reach', reach($('linkaddr')) === true && reach($('linkaddrto')) === true, [reach($('linkaddr')), reach($('linkaddrto'))]);
    await choose('linkaddrto', 'at:4'); await wait(120);
    check('a page chosen: no address to type', !$('linkaddr').getClientRects().length && !$('linkask').hidden && $('linkaddrto').value === 'at:4');
    aid({ cmd: 'uiPicture', name: 'objlink-ask' }); await wait(500);
    await click(mid($('linkaskok'))); await wait(200);
    const p5 = D().pages[4].id;
    check('the page gets a number no other has, and the link goes to it', p5 > 0 && !ids.includes(p5) && me().link === 'page:' + p5, [p5, me().link]);
    check('Ctrl+click goes there', await follow(5, me()) === 5, goes());
    await go(5); await click(over(5, me()));
    await press('z', CTRL); await wait(200); check('one step to undo', !me().link, me().link);
    await press('y', CTRL); await wait(200); check('...and to do again', me().link === 'page:' + p5 && D().pages[4].id === p5, me().link);

    // ---- the Link menu, with the keyboard in the list
    T.select(5, me()); await wait(80);
    await tap('linkbtn'); await wait(150);
    check('the Link menu shows the page', $('linkurlto').value === 'at:4' && !$('linkurl').getClientRects().length, $('linkurlto').value);
    aid({ cmd: 'uiPicture', name: 'objlink-menu' }); await wait(500);
    await choose('linkurlto', 'page:back'); await wait(100);
    check('...stays open when another is chosen', !$('linkpop').hidden && $('linkurlto').value === 'page:back');
    await tap('linkset'); await wait(150);
    check('Set link sets it', me().link === 'page:back' && $('linkbtn').classList.contains('has'), me().link);
    await tap('linkbtn'); await wait(120); await tap('linkopen'); await wait(250);
    check('Open link goes there', goes() === 5 && $('linkpop').hidden, goes());
    await go(5); T.select(5, me()); await wait(80);
    await tap('linkbtn'); await wait(120); await choose('linkurlto', 'web'); await wait(100);
    check('back to an address: its box is ready', document.activeElement === $('linkurl') && !!$('linkurl').getClientRects().length, document.activeElement.id);
    await type('example.org'); await press('Enter'); await wait(150);
    check('...typed in', me().link === 'https://example.org', me().link);
    await press('k', CTRL); await wait(120);
    check('Ctrl+K shows the address', $('linkaddr').value === 'https://example.org' && $('linkaddrto').value === 'web');
    await click(mid($('linkaskdel'))); await wait(120);
    check('Remove link', !me().link);

    // ---- the link stays with its page
    T.setLink('page:' + p5); await wait(100);
    T.movePage(4, 0); await wait(250);
    check('moved, the page is still where the link goes', T.pageOfLink('page:' + p5, 5) === 0 && await follow(5, me()) === 1, goes());
    T.duplicatePage(); await wait(250);
    check('a copy of the page doesn\'t take its links', !D().pages[1].id && T.pageOfLink('page:' + p5, 0) === 0);
    T.goTo(0); T.deletePage(); await wait(250);
    const last = D().pages.length - 1, sh = D().pages[last].shapes.slice(-1)[0];
    await follow(last, sh);
    check('deleted: the link says so', /no longer in the publication/.test($('notes').textContent) && goes() === last + 1, $('notes').textContent);
    const f = (await T.checkFindings()).filter((x) => x.what === 'Link to a deleted page');
    check('...and so does Check the publication', f.length === 1 && f[0].page === last, f.length);
    T.select(last, sh); await wait(80); await press('k', CTRL); await wait(120);
    check('...and the dialog', $('linkaddrto').selectedOptions[0].textContent === 'A page that was deleted', $('linkaddrto').value);
    await press('Escape'); await wait(80);

    // ---- a copy for each person (mail merge): links stay within the copy
    T.mail.list = { fields: ['Name'], rows: [['A'], ['B']] };
    const pages = T.mergedPages(false), n = D().pages.length;
    const linkOf = (p) => { const x = p.shapes.find((q) => near(q.x, 200, 1.5) && near(q.y, 60, 1.5)); return x && x.link; };
    const one = D().pages.findIndex((p) => p.id === ids[0]), three = D().pages.findIndex((p) => p.id === ids[2]);
    check('links in merged copies go to the person\'s own pages', pages.length === 2 * n && linkOf(pages[one]) === 'page:' + pages[three].id && linkOf(pages[n + one]) === 'page:' + pages[n + three].id && pages[three].id !== pages[n + three].id, [linkOf(pages[one]), linkOf(pages[n + one])]);
  } catch (e) { check('no error', false, String((e && e.stack) || e).slice(0, 400)); }
  finish();
})();
