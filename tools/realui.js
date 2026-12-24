// with: realinput.js
// The window itself - every control in reach, menus, pages, zoom, rulers, the File screen - with a
// real mouse and real keys (0.3.87): tools\suites.ps1 realui
const seen = (x) => x.getClientRects().length > 0;
/** Every control in `root` that shows: those a click in their middle doesn't reach. */
const hidden = (root) => [...root.querySelectorAll('button, input, select')].filter((x) => seen(x) && !x.closest('.pop') && x.type !== 'file').map((x) => [x.id || x.title || x.textContent, reach(x)]).filter((x) => x[1] !== true);
const sweep = async (tab, name) => {
  if ($('t-' + tab).hidden || !seen($('t-' + tab))) { check(`${name}: the ${tab} tab is there`, false); return; }
  await click(mid($('t-' + tab))); await wait(120);
  const p = $('p-' + tab);
  let bad = hidden(p);
  const n = [...p.querySelectorAll('button, input, select')].filter((x) => !x.closest('.pop')).length;
  for (const g of p.querySelectorAll('.grp.folded > .gfold')) {
    await click(mid(g)); await wait(70);
    bad = bad.concat(hidden(g.parentNode));
    await click(mid(g)); await wait(50);
    if (g.parentNode.classList.contains('open')) await press('Escape');
  }
  check(`${name}: every control on ${tab} can be clicked (${n})`, !bad.length, bad.slice(0, 6));
};
/** Opens a menu with its button: everything in it can be clicked, and Esc closes it. */
const menu = async (btn, pop) => {
  await tap(btn); await wait(130);
  const m = $(pop);
  if (!check(`${btn} opens its menu`, !m.hidden && seen(m))) return;
  const bad = [];
  for (const x of m.querySelectorAll('button, input, select')) {
    if (!seen(x) || x.disabled) continue;
    x.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = reach(x); if (r !== true) bad.push([x.id || x.title || x.textContent, r]);
  }
  check(`... all of it in reach`, !bad.length, bad.slice(0, 5));
  await press('Escape'); await wait(40);
  if (!m.hidden) await press('Escape');
  check(`... and Esc closes it`, m.hidden);
};
suite([
  ['every control', async () => {
    for (const t of ['home', 'insert', 'page', 'mail', 'review', 'view']) await sweep(t, 'nothing selected');
    T.addText(); await wait(100); await type('Some words'); T.commitEdit(); const tb = shapes()[0]; T.select(page(), tb);
    for (const t of ['home', 'shape', 'textbox']) await sweep(t, 'a text box');
    T.addTable(2, 2); await wait(120); await sweep('table', 'a table'); T.commitEdit();
    aid({ cmd: 'pastePicture', data: png(90, 60, '#aa5533') }); const n = shapes().length; await until(() => shapes().length > n); await wait(150);
    T.select(page(), shapes()[shapes().length - 1]); await sweep('picture', 'a picture'); await sweep('shape', 'a picture');
    const low = [...document.querySelectorAll('#status button, #status input, #status select')].filter(seen).map((x) => [x.id, reach(x)]).filter((x) => x[1] !== true);
    check('every control on the bottom bar can be clicked', !low.length, low);
  }],
  ['menus', async () => {
    T.select(page(), shapes()[0]);
    for (const [b, p] of [['inspagemenu', 'inspagepop'], ['addwa', 'wapop'], ['bgbtn', 'bgpop'], ['pgborder', 'pgborderpop'], ['pastemenu', 'pastepop'], ['colbtn', 'colpop'], ['fwdmenu', 'fwdpop'], ['bwdmenu', 'bwdpop'], ['h-wrap', 'wrappop'], ['h-align', 'alignpop'], ['h-rot', 'rotpop'], ['rv-lang', 'langpop'], ['bulmenu', 'bulpop'], ['nummenu', 'numpop'], ['spbtn', 'sppop'], ['dropbtn', 'droppop'], ['stylebtn', 'stylepop'], ['h-addtable', 'tblpop'], ['h-shapes', 'shapepop'], ['shapesbtn', 'shapepop'], ['partsbtn', 'partpop'], ['calbtn', 'partpop'], ['borderbtn', 'partpop'], ['advbtn', 'partpop'], ['addsym', 'sympop'], ['dtbtn', 'dtpop'], ['pnbtn', 'pnpop'], ['colschbtn', 'colschpop'], ['fontschbtn', 'fontschpop'], ['marginbtn', 'marginpop'], ['guidebtn', 'guidepop'], ['mastersbtn', 'masterpop'], ['linkbtn', 'linkpop'], ['wrapbtn', 'wrappop'], ['fitbtn', 'fitpop']]) {
      if (!$(p)) { check(`menu ${p}`, false, 'no such menu'); continue; }
      await menu(b, p);
      if (!S().sel) T.select(page(), shapes()[0]);
    }
  }],
  ['the keyboard after the ribbon', async () => {
    const s = shapes()[0]; T.select(page(), s); await wait(60);
    const x = s.x; await choose('zoom', 'fit-page'); await choose('zoom', '1'); await wait(200); await press('ArrowRight');
    check('after choosing a zoom, the arrow keys move the object', live(s).x > x, [x, live(s).x, document.activeElement.id]);
    await tap('rulers'); await tap('rulers'); const x2 = live(s).x; await press('ArrowRight'); check('after ticking Rulers too', live(s).x > x2, document.activeElement.id);
    await tap('undo'); check('Undo keeps the object selected', !!S().sel && S().sel.shape.seq === s.seq);
    await fill('gx', '3'); const x3 = live(s).x; await press('ArrowRight'); check('after a number typed on the ribbon', near(x3, 85, 0.2) && live(s).x > x3, [x3, live(s).x, document.activeElement.id]);
    await choose('zoom', 'fit-page'); await wait(200);
  }],
  ['pages', async () => {
    const was = [S().current, T.doc().pages.length]; await tap('addpage'); await wait(250); const n = T.doc().pages.length; check('Add page puts one after this page', n === was[1] + 1 && S().current === was[0] + 1, [was, S().current, n]);
    const th = () => [...document.querySelectorAll('#thumbs .thumb')];
    th()[0].scrollIntoView({ block: 'nearest' }); await wait(80); await click(mid(th()[0])); await wait(150); check('a click on a page in the list goes to it', S().current === 0, S().current);
    await press('PageDown'); await wait(150); check('Page Down goes to the next', S().current === 1, S().current);
    await tap('prev'); await wait(120); check('and the arrow at the bottom back', S().current === 0);
    await tap('pageno'); await press('a', CTRL); await type(String(n)); await press('Enter'); await wait(200); check('a page number typed', S().current === n - 1, S().current);
    const mark = T.doc().pages[n - 2]; th()[n - 1].scrollIntoView({ block: 'nearest' }); await wait(100);
    const a = mid(th()[n - 2]), b = mid(th()[n - 1]); await drag(a, [b[0], b[1] + th()[n - 1].offsetHeight * 0.4]); await wait(250);
    check('a page dragged down the list moves', T.doc().pages[n - 1] === mark || JSON.stringify(T.doc().pages[n - 1].shapes) === JSON.stringify(mark.shapes), T.doc().pages.map((p) => p.shapes.length));
    await tap('undo'); await wait(200);
    await tap('duppage'); await wait(200); check('Duplicate page', T.doc().pages.length === n + 1); await tap('delpage'); await wait(250); check('Delete page', T.doc().pages.length === n, T.doc().pages.length);
    await tap('pgland'); await wait(250); check('Landscape', T.doc().width > T.doc().height); await tap('pgport'); await wait(250); check('Portrait', T.doc().width < T.doc().height);
    await tap('pgbg'); await click(mid($('swatchpop').querySelectorAll('.sw button')[4])); check('a page colour', !!T.doc().pages[page()].background); await tap('pgbgnone');
    await tap('spread'); await wait(250); check('Two pages', $('spread').checked && document.querySelectorAll('.row').length > 0); await tap('spread'); await wait(250);
  }],
  ['zoom', async () => {
    await choose('zoom', '1'); await wait(200); const z = () => $('zoompct').textContent; check('100% from the list', z() === '100%', z());
    await tap('zoomin'); await wait(120); check('+', parseInt(z()) > 100, z()); await tap('zoomout'); await wait(120); check('and -', z() === '100%', z());
    const sl = $('zoomslider').getBoundingClientRect(), y = sl.top + sl.height / 2; await drag([sl.left + sl.width * 0.5, y], [sl.left + sl.width * 0.8, y]); await wait(300); check('the slider', parseInt(z()) > 100, z());
    await dbl(mid($('zoompct'))); await wait(150); check('a double-click on the percentage: 100%', z() === '100%', z());
    const v = mid($('view')); mouse('mouseWheel', ...v, { deltaX: 0, deltaY: -120, modifiers: CTRL }); await wait(250); check('Ctrl+wheel', parseInt(z()) > 100, z());
    await choose('zoom', 'fit-page'); await wait(250);
    const top = $('view').scrollTop; mouse('mouseWheel', ...v, { deltaX: 0, deltaY: -400 }); await wait(400); check('the wheel scrolls the pages', $('view').scrollTop < top, [top, $('view').scrollTop]);
    await press('End', CTRL); await wait(200); T.goTo(T.doc().pages.length - 1); await wait(150);
  }],
  ['guides from the rulers', async () => {
    const g = () => [...T.sheets()[page()].el.querySelectorAll('.guideline:not(.fixed)')];
    const h = mid($('hruler')); await drag([h[0], h[1]], at(300, 300)); await wait(100);
    check('a guide dragged out of the ruler stays on the page', g().length === 1, g().length);
    if (!g().length) return;
    const q = g()[0].getBoundingClientRect(); await drag([q.left + 60, q.top + q.height / 2], [q.left + 60, q.top + 80]); await wait(80);
    check('it can be moved', g().length === 1 && g()[0].getBoundingClientRect().top > q.top + 40);
    const w = g()[0].getBoundingClientRect(); await drag([w.left + 60, w.top + w.height / 2], [w.left + 60, $('view').getBoundingClientRect().top - 30]); await wait(80);
    check('and dragged off the page to go', g().length === 0, g().length);
  }],
  ['the master page', async () => {
    await tap('addheader'); await wait(350); check('Header opens the master page, ready to type', S().masterMode && S().editing); await type('Year 8');
    await tap('mastershut'); await wait(350); check('Close goes back, the header on the page', !S().masterMode && JSON.stringify(shapes()).includes('Year 8'));
    const hd = shapes().find((s) => s.from_master); const c = mid(el(hd)); await click(c); check('a click on it on the page selects nothing', !S().sel || S().sel.shape !== hd);
    await tap('pnbtn'); await click(mid(document.querySelectorAll('#pnpop [data-pn]')[4])); await wait(250); check('a page number from its menu', shapes().some((s) => s.from_master && JSON.stringify(s).includes('"field"')));
  }],
  ['find, spelling and messages', async () => {
    await press('f', CTRL); await wait(80); check('Ctrl+F opens Find with the cursor in it', document.activeElement === $('findq')); await type('words'); await press('Enter'); await wait(150);
    check('Enter finds', S().sel && CSS.highlights.has('op-find'), $('findmsg').textContent); await click(mid($('findclose'))); check('x closes it', $('findbar').hidden);
    await tap('spellbtn'); await until(() => !$('spdone').hidden || !$('spword').hidden); await click(mid($('spclose'))); check('Spelling opens and closes', $('spellpane').hidden);
    await press('F10', ALT); await wait(120); check('Alt+F10 opens the Objects list', !$('objpane').hidden); await click(mid($('objclose')));
  }],
  ['the File screen', async () => {
    await click(mid($('filebtn'))); await wait(150); check('File opens', !$('file').hidden);
    for (const b of document.querySelectorAll('#filenav [data-pane]')) {
      await click(mid(b)); await wait(180);
      const s = $('fp-' + b.dataset.pane), bad = [];
      if (!s || !seen(s)) { check(`File > ${b.textContent}`, false, 'not shown'); continue; }
      for (const x of s.querySelectorAll('button, input, select')) { if (!seen(x) || x.disabled) continue; x.scrollIntoView({ block: 'nearest' }); const r = reach(x); if (r !== true) bad.push([x.id || x.textContent.slice(0, 30), r]); }
      check(`File > ${b.textContent.trim()}: everything on it can be clicked`, !bad.length, bad.slice(0, 5));
    }
    await press('Escape'); await wait(100); check('Esc goes back to the page', $('file').hidden);
    await click(mid($('helpbtn'))); await wait(120); check('? opens Help', !$('file').hidden && seen($('fp-help'))); await click(mid($('fileback'))); await wait(100); check('and Back closes it', $('file').hidden);
  }],
]);
