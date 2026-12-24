// with: realinput.js
// Glows, bevelled edges and blends (0.4.2), on a publication Publisher made with all of them
// (tools/makeprobe34.vbs, tools/patchglow.py): suites.ps1 glowtest
// Writes out/glow.docx and out/glow-same.docx, which the runner looks into.
const D = () => T.doc(), out = OPENPUB_OUT;
const onPage = (i) => D().pages[i].shapes;
(async () => {
  try {
    await wait(1100);
    T.quiet(true);
    const el = async (i, s) => { if (S().current !== i || !T.sheets()[i].rendered) { T.goTo(i); await until(() => T.sheets()[i].rendered, 2000); await wait(80); } return T.shapeEl(i, s); };
    // ---- read from the Publisher file, and drawn
    const glows = onPage(0).filter((s) => s.glow), bevels = onPage(1).filter((s) => s.bevel);
    check('glows are read', glows.length === 13 && glows.every((s) => s.glow.color === '#ff8000'), glows.length);
    check('...with their sizes and strengths', near(glows[1].glow.size, 11, 0.01) && near(glows[1].glow.opacity, 0.4, 0.01) && near(glows[2].glow.size, 18, 0.01));
    const dull = [];
    for (const s of glows) { const e = await el(0, s); if ((!e.querySelector('.op-glow') && (s.fill || s.line || s.image != null || s.wordart)) || /NaN|undefined/.test(e.innerHTML)) dull.push(s.seq); }
    check('every one with something to glow is drawn (a box of words alone has nothing, as in Publisher)', !dull.length, dull);
    check('all twelve kinds of bevel are read', new Set(bevels.map((s) => s.bevel.kind)).size === 12, bevels.map((s) => s.bevel.kind));
    const flat = [];
    for (const s of bevels) { const e = await el(1, s); if (!e.querySelector('.op-bevel')) flat.push(s.seq); }
    check('every one is drawn', bevels.length > 20 && !flat.length, flat);
    check("a bevel on WordArt is counted as not drawn, and File > Info says so", (D().losses || {}).bevel === 1 && /bevel/.test(document.body.textContent), D().losses);
    const soft = onPage(2).filter((s) => s.fill && s.fill.color2);
    check('blends are read', soft.length > 25 && soft.some((s) => s.fill.shaped) && soft.some((s) => s.fill.blend === 'even') && soft.some((s) => s.fill.rect), soft.length);
    const odd = [];
    for (const s of soft) { const e = await el(2, s); if (!e.querySelector('linearGradient, pattern') || /NaN|undefined/.test(e.innerHTML)) odd.push(s.seq); }
    check('every one is drawn', !odd.length, odd);

    // ---- the menu, with the real mouse, on a shape of one's own
    T.goTo(1); await until(() => T.sheets()[1].rendered, 2000);
    const mine = { kind: 'shape', shape_type: 1, seq: 1900001, x: 430, y: 640, w: 90, h: 70, rotation: 0, fill: { color: '#c04020', opacity: 1 }, line: null };
    onPage(1).push(mine); T.rerender(1); await wait(150);
    const now = () => onPage(1).find((s) => s.seq === mine.seq), choose = () => { T.select(1, null); T.select(1, now()); };
    const cell = (k) => document.querySelector(`#fxpop [data-fx="${k}"]`);
    const open = async () => { choose(); await wait(120); await tap('fxbtn'); await wait(300); };
    const pickCell = async (k) => { cell(k).scrollIntoView({ block: 'center' }); await wait(80); await click(mid(cell(k))); await wait(250); };
    choose(); await wait(150);
    await click(mid($('t-shape'))); await wait(200);
    await open();
    check('the Effects menu has glows and bevels', ['g0', 'g5', 'g8', 'g11', 'g18', 'b0', 'b-circle', 'b-artDeco'].every(cell) && document.querySelectorAll('#fxpop [data-fx^="b-"]').length === 12);
    check('...each showing the shape with it', cell('g11').querySelector('.op-glow') && cell('b-riblet').querySelector('.op-bevel'));
    check('...none set yet', cell('g0').getAttribute('aria-checked') === 'true' && cell('b0').getAttribute('aria-checked') === 'true');
    const pr = $('fxpop').getBoundingClientRect();
    check('the menu stays inside the window', pr.left >= 0 && pr.right <= innerWidth && pr.bottom <= innerHeight + 1, [pr.left, pr.right, pr.bottom, innerWidth, innerHeight]);
    cell('b-circle').scrollIntoView({ block: 'center' }); await wait(100);
    aid({ cmd: 'uiPicture', name: 'glow-menu' }); await wait(500);
    await pickCell('g11');
    check('the shape glows', !!now().glow && near(now().glow.size, 11, 0.01) && !!T.shapeEl(1, now()).querySelector('.op-glow'), now().glow);
    T.undo(); await wait(200);
    check('Undo takes it off', !now().glow && !T.shapeEl(1, now()).querySelector('.op-glow'));
    T.redo(); await wait(200);
    await open();
    check('the menu marks what is set', cell('g11').getAttribute('aria-checked') === 'true');
    $('fxglow').value = '#0055ff'; $('fxglow').dispatchEvent(new Event('change')); await wait(200);
    check('its colour can be changed, and the size stays', now().glow.color === '#0055ff' && near(now().glow.size, 11, 0.01), now().glow);
    await open(); await pickCell('b-coolSlant');
    check('the shape has bevelled edges, and keeps its glow', now().bevel && now().bevel.kind === 'coolSlant' && !!now().glow && !!T.shapeEl(1, now()).querySelector('.op-bevel'), now().bevel);
    aid({ cmd: 'uiPicture', name: 'glow-page' }); await wait(500);
    await open(); await pickCell('d1');
    check('3-D takes the bevel off', !!now().extrude && !now().bevel);
    await open(); await pickCell('b-circle');
    check('...and a bevel the 3-D', !now().extrude && now().bevel.kind === 'circle');
    // the format painter takes them along
    const other = Object.assign(JSON.parse(JSON.stringify(mine)), { seq: 1900002, x: 320 }); delete other.glow; delete other.bevel;
    onPage(1).push(other); T.rerender(1); choose(); await wait(100);
    await click(mid($('t-home'))); await wait(150);
    await tap('painter'); await wait(150);
    const there = () => onPage(1).find((s) => s.seq === other.seq);
    T.shapeEl(1, there()).scrollIntoView({ block: 'center' }); await wait(150);
    await click(mid(T.shapeEl(1, there()))); await wait(300);
    check('the format painter copies both', there().glow && there().glow.color === '#0055ff' && there().bevel && there().bevel.kind === 'circle', [there().glow, there().bevel]);
    await press('Escape'); await wait(100);
    choose(); await wait(100); await click(mid($('t-shape'))); await wait(150);
    await open(); await pickCell('g0'); await open(); await pickCell('b0');
    check('None leaves no trace', !('glow' in now()) && !('bevel' in now()));
    // a line has no surface to bevel
    choose(); T.select(1, null);
    const line = { kind: 'line', shape_type: 20, seq: 1900003, x: 320, y: 730, w: 120, h: 0, rotation: 0, line: { color: '#000000', width: 3 } };
    onPage(1).push(line); T.rerender(1); T.select(1, onPage(1).find((s) => s.seq === line.seq)); await wait(120); await tap('fxbtn'); await wait(300);
    check('a line can glow, but has no bevels', !!cell('g8') && !cell('b-circle'));
    await press('Escape'); await wait(100);
    // a blend made here is blended as Publisher does
    choose(); await wait(100);
    $('graddir').value = '135'; $('graddir').dispatchEvent(new Event('change')); await wait(200);
    check('a new blend is a soft one', now().fill.blend === 'soft' && now().fill.angle === 135 && T.shapeEl(1, now()).querySelectorAll('linearGradient stop').length > 4, now().fill);
    $('graddir').value = ''; $('graddir').dispatchEvent(new Event('change')); await wait(200);
    check('No gradient leaves no trace', !now().fill.blend && !now().fill.color2, now().fill);
    // odd settings from a file
    let threw = '';
    for (const x of [{ glow: 7 }, { glow: { color: '"><script>', size: 5 } }, { glow: { color: '#ff0000', size: 1e12, opacity: NaN } }, { bevel: 'circle' }, { bevel: { kind: '__proto__', w: 5, h: 5 } }, { bevel: { kind: 'circle', w: 'x', h: -4 } }, { bevel: { kind: 'circle', w: 1e9, h: 1e9 } },
      { fill: { color: '#ff0000', color2: '#0000ff', blend: 9, radial: true, rect: ['x', 2, 3] } }, { fill: { color: '#ff0000', color2: '#0000ff', blend: 'soft', radial: true, rect: [9e9, -5, 0, 1], shaped: true } }]) {
      const s = now(), was = JSON.parse(JSON.stringify(s));
      Object.assign(s, x);
      try { T.rerender(1); if (/NaN|Infinity|undefined|<script/.test(T.shapeEl(1, s).innerHTML)) threw += JSON.stringify(x); } catch (err) { threw += JSON.stringify(x) + String(err); }
      delete s.glow; delete s.bevel; Object.assign(s, was);
    }
    T.rerender(1);
    check('odd settings in a file do no harm', !threw, threw);

    // ---- the Word documents (looked into by the runner)
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'glow.docx' });
    await wait(1500);
    T.exportDocx.path = out + 'glow-same.docx';
    T.exportDocx('same');
    check('the Word documents are written', await until(() => /glow-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
  } catch (e) { check('no error', false, String(e && e.stack || e)); }
  log(`SUMMARY ${okN} ok, ${failN} failed`);
  aid({ cmd: 'dirty', value: false });
  aid({ cmd: 'quit' });
})();
