// Automated check of colour and font schemes (0.3.83: Page > Schemes), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\schemetest.js
// Designs take a scheme's colours and stay readable; what follows a scheme changes with it; the
// colour boxes, page parts and new text use the publication's scheme; Undo puts all of it back.
// Saves pictures of designs in other colours and fonts in out/schemes/, and of the menus in
// out/uipics/. Prints OK / FAIL lines and a SUMMARY.
const T = OpenPubApp.test, S = OpenPubSchemes;
const send = (o) => window.ipc.postMessage(JSON.stringify(o));
const log = (t) => send({ cmd: 'log', text: String(t) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const colours = () => { const out = []; S.each(T.doc(), (c, ref) => { out.push([c, ref]); return null; }); return out; };
const scheme = (n) => S.LIST.find((s) => s.name === n);
const runs = () => T.doc().pages.flatMap((p) => p.shapes).flatMap((s) => (s.text ? s.text.paras : [])).flatMap((p) => p.runs.map((r) => [p, r]));
const design = async (id) => { T.tryDesign(id); delete T.doc().scheme; delete T.doc().font_scheme; delete T.doc().styles; await wait(60); };
const shot = async (name) => send({ cmd: 'savePng', data: await T.pagePng(0, 60), name: 'd', path: OPENPUB_OUT + `schemes/${name}.png` });
(async () => {
  try {
    await wait(1000);
    // ---- a mark and its colour
    const C = scheme('Ocean').colors;
    check('marks give the scheme\'s colour, lighter and darker as Publisher does', S.compute('1', C) === '#0b3c5d' && S.compute('1+255', C) === '#ffffff' && S.compute('1-255', C) === '#000000'
      && S.compute('2+102', ['#000000', '#000000', '#336699']) === '#85a4c2' && Math.abs(S.lum(S.compute('4y170', C)) - 0.17) < 0.01, [S.compute('2+102', ['#000000', '#000000', '#336699'])]);
    check('...and anything else gives none', ['', '9', '1*3', 'x', '1+', null, undefined, '1+99999'].every((r) => S.compute(r, C) === null) && S.compute('3', ['#000000']) === null);

    // ---- the menus
    await design('show');
    T.showTab('page'); await wait(100);
    for (const [btn, pop, n] of [['colschbtn', 'colschpop', S.LIST.length], ['fontschbtn', 'fontschpop', 8]]) {
      if ($(btn).offsetParent === null) $(btn).closest('.grp').querySelector('.gfold').click();
      $(btn).click(); await wait(400);
      const r = $(pop).getBoundingClientRect(), b = [...$(pop).querySelectorAll('.schlist button')];
      check(`${btn}: opens inside the window with its list`, !$(pop).hidden && b.length >= n && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1, [b.length, r.left, r.right, r.bottom, innerHeight]);
      const wide = b.filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent);
      check('...and every name fits', !wide.length, wide);
      send({ cmd: 'uiPicture', name: 'scheme-' + pop }); await wait(500);
      $(btn).click(); await wait(60);
      check('...and shuts with another click', $(pop).hidden);
    }

    // ---- a design in other colours
    const start = JSON.stringify(T.doc().pages), was = colours();
    if ($('colschbtn').offsetParent === null) $('colschbtn').closest('.grp').querySelector('.gfold').click();
    $('colschbtn').click(); await wait(100);
    check('for a design made without a scheme, every colour is offered to change', $('schall').checked);
    $('colschpop').querySelector('[data-scheme="Forest"]').click(); await wait(200);
    const now = colours();
    check('choosing a scheme closes the menu and changes the design', $('colschpop').hidden && T.doc().scheme.name === 'Forest' && now.some(([c], i) => c !== was[i][0]));
    check('...each colour as light or dark as it was', now.every(([c], i) => Math.abs(S.lum(c) - S.lum(was[i][0])) < 0.03), now.map(([c], i) => [was[i][0], c]).filter(([a, b]) => Math.abs(S.lum(a) - S.lum(b)) >= 0.03).slice(0, 5));
    check('...black, white and greys as they were', now.every(([c], i) => !S.plain(was[i][0]) || c === was[i][0]));
    check('...and all of it follows the scheme from now on', now.every(([c, ref], i) => S.plain(was[i][0]) || S.follows(ref, c, T.doc().scheme.colors)), now.filter(([c, ref], i) => !S.plain(was[i][0]) && !S.follows(ref, c, T.doc().scheme.colors)).slice(0, 5));
    $('colschbtn').click(); await wait(100);
    check('the menu now ticks the scheme, and leaves other colours alone', $('colschpop').querySelector('[data-scheme="Forest"]').getAttribute('aria-checked') === 'true' && !$('schall').checked);
    $('colschpop').querySelector('[data-scheme="Berry"]').click(); await wait(150);
    check('a second scheme changes it again', colours().every(([c, ref], i) => S.plain(was[i][0]) || S.follows(ref, c, scheme('Berry').colors)) && colours().some(([c], i) => c !== now[i][0]));
    T.undo(); await wait(100);
    check('Undo goes back to the first scheme', T.doc().scheme.name === 'Forest' && JSON.stringify(colours()) === JSON.stringify(now));
    T.undo(); await wait(100);
    check('...and then to the design as it was, with no scheme', !T.doc().scheme && JSON.stringify(T.doc().pages) === start);

    // ---- each design, in several schemes: still readable, still several colours
    const ids = T.DESIGN_GROUPS.flatMap(([, l]) => l), bad = [], names = ['Ocean', 'Sunset', 'Dragon', 'Daffodil', 'Lavender', 'Greys'];
    for (let k = 0; k < ids.length; k++) {
      await design(ids[k]);
      const a = colours(), sc = scheme(names[k % names.length]);
      T.setColours(sc, true);
      const b = colours();
      if (b.some(([c], i) => Math.abs(S.lum(c) - S.lum(a[i][0])) >= 0.03)) bad.push(ids[k]);
      if (!a.every(([c]) => S.plain(c)) && !T.doc().scheme) bad.push(ids[k] + ' scheme');
      await wait(40);
      await shot(`${String(k).padStart(2, '0')}-${ids[k]}-${sc.name}`);
    }
    check('all the designs take a scheme and stay as light and dark as they were', !bad.length, bad);

    // ---- colours that don't follow the scheme
    await design('flyer');
    T.setColours(scheme('Ocean'), true);
    const box = T.doc().pages[0].shapes.find((s) => s.text);
    box.fill = { color: '#e91e63', opacity: 1 };
    T.setColours(scheme('Mint'), false);
    check('a colour given by hand stays when only the scheme\'s change', box.fill.color === '#e91e63' && !box.fill.sc, box.fill);
    T.select(0, box); await wait(50);
    T.showTab('shape');
    const list = [...T.schemeColours().keys()];
    if ($('fill').offsetParent === null) { const g = $('fill').closest('.grp').querySelector('.gfold'); if (g) g.click(); await wait(80); }
    $('fill').click(); await wait(150);
    const sw = [...$('swatchpop').querySelectorAll('.sw')];
    check('the colour boxes show the scheme\'s colours first', !$('swatchpop').hidden && $('swatchpop').querySelector('h4').textContent === 'Colour scheme' && sw[0].children.length === list.length && list.length >= 16, [list.length, $('swatchpop').textContent.slice(0, 60)]);
    send({ cmd: 'uiPicture', name: 'scheme-swatches' }); await wait(500);
    sw[0].children[0].click(); await wait(100);
    const picked = T.doc().pages[0].shapes.find((s) => s.seq === box.seq).fill.color;
    T.setColours(scheme('Royal'), false);
    const after = T.doc().pages[0].shapes.find((s) => s.seq === box.seq).fill;
    check('a colour chosen from them follows the scheme', picked === list[0] && after.color === S.compute(after.sc, scheme('Royal').colors) && after.color !== picked, [picked, after]);

    // ---- page parts
    T.select(0, null);
    T.showTab('insert'); await wait(80);
    T.fillParts('page');
    check('page parts offer the publication\'s colours, chosen to begin with', $('partpop').querySelector('.partcolors button').dataset.color === 'scheme' && $('partpop').querySelector('.partcolors button').getAttribute('aria-checked') === 'true');
    const part = T.insertPart('h-band');
    const live = () => { const l = []; S.eachIn([part], 1, (c, ref) => { l.push([c, ref]); return null; }); return l; };
    const l0 = live();
    check('a part put in follows the scheme, dark enough for its white words', l0.some(([, r]) => r) && l0.filter(([c]) => !S.plain(c)).every(([c, r]) => S.follows(r, c, T.doc().scheme.colors)) && part.children && S.lum(part.children[0].fill.color) <= 0.18, l0);
    T.partOpts.color = 4;
    const red = T.insertPart('h-band');
    check('a part in one of the parts\' own colours keeps it', red.children[0].fill.color === OpenPubParts.COLORS[4].d && !red.children[0].fill.sc);
    T.partOpts.color = null;

    // ---- your own colours
    T.showTab('page'); await wait(80);
    if ($('colschbtn').offsetParent === null) $('colschbtn').closest('.grp').querySelector('.gfold').click();
    $('colschbtn').click(); await wait(100);
    ['#7a0019', '#ffcc33', '#336699', '#5b8c5a'].forEach((c, i) => { $('schown' + (i + 1)).value = c; });
    $('schownuse').click(); await wait(100);
    check('four colours of one\'s own make a scheme', T.doc().scheme.colors[1] === '#7a0019' && T.doc().scheme.colors[4] === '#5b8c5a' && T.doc().scheme.colors[0] === '#000000' && colours().some(([c, r]) => r === '1' && c === '#7a0019'), T.doc().scheme);

    // ---- fonts
    await design('newsletter');
    T.doc().pages[0].shapes.find((s) => s.text).text.paras[0].runs.push({ text: 'J', font: 'Wingdings', size: 12, color: '#000000' });
    const old = JSON.stringify(T.doc().pages);
    await T.setFontScheme({ name: 'x', heading: 'Georgia', body: 'Verdana' });
    await wait(150);
    const used = new Set(runs().map(([, r]) => r.font));
    check('a font scheme: headings in one font, the rest in the other, symbols as they were', [...used].sort().join() === 'Georgia,Verdana,Wingdings' && T.doc().font_scheme.body === 'Verdana', [...used]);
    const big = runs().filter(([, r]) => r.font === 'Georgia').map(([, r]) => r.size), small = runs().filter(([, r]) => r.font === 'Verdana').map(([, r]) => r.size);
    check('...by size', Math.min(...big) > Math.max(...small) * 0.9 && small.length > 2, [big, small]);
    await shot('fonts-newsletter');
    await T.setFontScheme({ name: 'y', heading: 'Verdana', body: 'Georgia' });
    check('another pair swaps them over', runs().filter(([, r]) => r.font === 'Verdana').length === big.length);
    const words = $('notes').textContent;
    check('...and it says so', /Verdana and Georgia/.test(words), words);
    T.addText(); await wait(100);
    const nu = T.doc().pages[T.state().current].shapes.slice(-1)[0];
    check('a new text box is in the scheme\'s font', nu.text.paras[0].runs[0].font === 'Georgia', nu.text.paras[0].runs);
    check('...and the Heading style in the heading font', T.styleLook('Heading').font === 'Verdana' && T.styleLook('Body').font === 'Georgia');
    for (let i = 0; i < 6 && T.doc().font_scheme; i++) { T.undo(); await wait(50); }
    check('Undo puts the fonts back', !T.doc().font_scheme && JSON.stringify(T.doc().pages) === old);
    check('...and new text is in the usual font again', !T.styleLook('Heading').font);
    // the menu's own pair
    if ($('fontschbtn').offsetParent === null) $('fontschbtn').closest('.grp').querySelector('.gfold').click();
    T.showTab('page'); await wait(50);
    $('fontschbtn').click(); await wait(500);
    check('any two fonts of the computer can be a pair', $('schfonth').options.length > 20 && $('schfontb').value === 'Calibri', [$('schfonth').options.length, $('schfontb').value]);
    $('schfonth').value = 'Georgia';
    $('schfontuse').click(); await wait(400);
    check('...and are used', T.doc().font_scheme && T.doc().font_scheme.heading === 'Georgia' && T.doc().font_scheme.body === 'Calibri', T.doc().font_scheme);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  send({ cmd: 'dirty', value: false });
  send({ cmd: 'quit' });
})();
