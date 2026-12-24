// with: realinput.js
// Soft edges, reflections and curved WordArt (0.3.97), on a publication Publisher made with one of
// each (tools/makeprobe28.vbs): suites.ps1 lookstest
// Writes out/looks.docx and out/looks-same.docx, which the runner looks into.
const D = () => T.doc(), out = OPENPUB_OUT;
const onPage = (i) => D().pages[i].shapes;
const all = (list) => list.flatMap((s) => (s.kind === 'group' ? all(s.children) : [s]));
(async () => {
  try {
    await wait(1100);
    T.quiet(true);
    // ---- read from the Publisher file, and drawn
    const every = () => D().pages.flatMap((p, i) => all(p.shapes).map((s) => [i, s]));
    const soft = every().filter(([, s]) => s.soft_edge), refl = every().filter(([, s]) => s.reflection);
    check('soft edges are read, in their six sizes', ['1', '2.5', '5', '10', '25', '50'].every((v) => soft.some(([, s]) => near(s.soft_edge, +v, 0.05))), soft.map(([, s]) => s.soft_edge));
    check('reflections are read, all nine', new Set(refl.map(([, s]) => [s.reflection.size, s.reflection.distance || 0].map((v) => v.toFixed(2)).join())).size === 9, refl.map(([, s]) => s.reflection));
    check('nothing is listed as lost for them', !(D().losses || {}).effect && !(D().losses || {}).wordart_plain && !(D().losses || {}).wordart_near, D().losses);
    const el = async (i, s) => { if (S().current !== i || !T.sheets()[i].rendered) { T.goTo(i); await until(() => T.sheets()[i].rendered, 2000); await wait(80); } return T.shapeEl(i, s); };
    let e = await el(...soft[0]);
    check('soft edges are drawn', !!e.querySelector(':scope > .op-look') && /url/.test(e.querySelector('.op-look').style.filter));
    e = await el(...refl[0]);
    const m = e.querySelector('.op-mirror');
    check('a reflection is drawn below, and hidden from screen readers', !!m && m.getAttribute('aria-hidden') === 'true' && m.firstChild.getBoundingClientRect().top >= e.getBoundingClientRect().top + e.getBoundingClientRect().height * 0.8);
    check('...and no click lands on it', getComputedStyle(m).pointerEvents === 'none');
    const CURVED = [142, 143, 144, 145, 146, 147, 148, 149, 150, 151], bad = [], seen = new Set();
    for (const [i, s] of every().filter(([, x]) => x.wordart && CURVED.includes(x.shape_type))) {
      const w = await el(i, s), n = w.querySelectorAll('svg text, svg path').length;
      seen.add(s.shape_type);
      if (!n || /NaN|undefined|Infinity/.test(w.innerHTML)) bad.push([i, s.shape_type, n]);
    }
    check('every curved WordArt shape is drawn', CURVED.every((t) => seen.has(t)) && !bad.length, { bad, seen: [...seen] });

    // ---- the menu, with the real mouse
    T.goTo(0); await wait(300);
    const tab = async (id) => { await click(mid($(id))); await wait(200); };
    const [pi, pic] = every().find(([, s]) => s.kind === 'picture' && s.image != null && !s.rotation) || [];
    check('there is a picture to work on', !!pic);
    const id = pic.seq, now = () => all(onPage(pi)).find((s) => s.seq === id);
    T.goTo(pi); await until(() => T.sheets()[pi].rendered, 2000); await wait(200);
    const choose = () => { T.select(pi, null); T.select(pi, now()); };
    choose(); await wait(150);
    delete now().soft_edge; delete now().reflection;
    const open = async (btn) => { await tap(btn); await wait(300); };
    const cell = (k) => document.querySelector(`#fxpop [data-fx="${k}"]`);
    const pickCell = async (k) => { cell(k).scrollIntoView({ block: 'center' }); await wait(80); await click(mid(cell(k))); await wait(250); };
    await tab('t-shape');
    await open('fxbtn');
    check('Shape Format > Effects opens', !$('fxpop').hidden && document.querySelectorAll('#fxpop [data-fx]').length === 44, document.querySelectorAll('#fxpop [data-fx]').length);
    const r = $('fxpop').getBoundingClientRect();
    check('...inside the window', r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.width > 200, [r.left, r.right, r.bottom, innerWidth, innerHeight]);
    check('...with None marked in both lists', cell('s0').getAttribute('aria-checked') === 'true' && cell('r0').getAttribute('aria-checked') === 'true');
    check('...and the object itself in each choice', [...document.querySelectorAll('#fxpop [data-fx]')].every((b) => b.querySelector('.op-page img, .op-page image, .op-page path')));
    aid({ cmd: 'uiPicture', name: 'effects-menu' }); await wait(500);
    await pickCell('s10');
    check('10 pt soft edges are set', near(now().soft_edge, 10, 0.01) && $('fxpop').hidden, now().soft_edge);
    check('...and drawn', !!T.shapeEl(pi, now()).querySelector('.op-look'));
    choose(); await wait(100);
    await open('fxbtn');
    check('the menu marks what is set', cell('s10').getAttribute('aria-checked') === 'true' && $('fxsoft').value === '10');
    await pickCell('r2');
    check('a reflection is added, the soft edges stay', now().reflection && near(now().reflection.size, 0.55, 0.01) && near(now().soft_edge, 10, 0.01), now().reflection);
    aid({ cmd: 'uiPicture', name: 'effects-page' }); await wait(500);
    T.undo(); await wait(200);
    check('Undo takes the reflection off', !now().reflection && near(now().soft_edge, 10, 0.01));
    T.redo(); await wait(200);
    choose(); await wait(100);
    await tab('t-picture');
    await open('p-fxbtn');
    check('the same menu opens on the Picture tab', !$('fxpop').hidden && $('fxpop').parentNode === $('p-fxbtn').parentNode && cell('r2').getAttribute('aria-checked') === 'true');
    $('fxsoft').value = '7.5'; $('fxsoft').dispatchEvent(new Event('change')); await wait(200);
    check('another amount can be typed', near(now().soft_edge, 7.5, 0.01), now().soft_edge);
    choose(); await wait(100); await open('p-fxbtn'); await pickCell('s0');
    choose(); await wait(100); await open('p-fxbtn'); await pickCell('r0');
    check('None takes them off, leaving no trace', !('soft_edge' in now()) && !('reflection' in now()));

    // ---- a WordArt heading in a circle
    const wi = every().find(([, s]) => s.wordart && s.shape_type === 146) || every().find(([, s]) => s.wordart);
    T.goTo(wi[0]); await until(() => T.sheets()[wi[0]].rendered, 2000); await wait(200);
    T.select(wi[0], wi[1]); await wait(150);
    check('the circle has its name in the WordArt list', $('wastyle').value === String(wi[1].shape_type) && $('wastyle').selectedOptions[0].textContent === 'Circle', $('wastyle').value);
    for (const t of ['142', '143', '147', '148', '149', '150', '151']) {
      $('wastyle').value = t; $('wastyle').dispatchEvent(new Event('change')); await wait(60);
      const s = all(onPage(wi[0])).find((x) => x.seq === wi[1].seq);
      if (String(s.shape_type) !== t || /NaN/.test(T.shapeEl(wi[0], s).innerHTML)) check('WordArt shape ' + t, false, s.shape_type);
    }
    check('the other round shapes can be chosen', true);
    for (const t of [166, 167]) {
      T.setWordArt(null, t); await wait(60);
      const w = T.shapeEl(wi[0], all(onPage(wi[0])).find((x) => x.seq === wi[1].seq));
      check('deflate-inflate (' + t + ') is drawn', w.querySelectorAll('svg path').length > 0 && !/NaN/.test(w.innerHTML));
    }
    // ---- from the right-click menu, at any width (the group may be folded on the ribbon)
    T.goTo(pi); await until(() => T.sheets()[pi].rendered, 2000); await wait(200);
    for (const [words, menu] of [['Soft edges', 'fxpop'], ['Wrap text', 'wrappop'], ['Recolour', 'recpop']]) {
      choose(); await wait(150);
      await click(mid(T.shapeEl(pi, now())), { right: true });
      const item = [...document.querySelectorAll('[role=menuitem]')].find((b) => b.offsetParent && b.textContent.startsWith(words));
      check('right-click has ' + words, !!item);
      if (!item) continue;
      await click(mid(item)); await wait(500);
      check('...which opens its menu in sight', !!$(menu).offsetParent && $(menu).getBoundingClientRect().height > 40);
      await press('Escape'); await wait(150); await press('Escape'); await wait(150);
    }

    // ---- the Word documents (looked into by the runner)
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'looks.docx' });
    await wait(1500);
    T.exportDocx.path = out + 'looks-same.docx';
    T.exportDocx('same');
    check('the Word documents are written', await until(() => /looks-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
  } catch (e) { check('no error', false, String(e && e.stack || e)); }
  log(`SUMMARY ${okN} ok, ${failN} failed`);
  aid({ cmd: 'dirty', value: false });
  aid({ cmd: 'quit' });
})();
