// with: realinput.js
// 3-D shapes (0.3.99), on a publication Publisher made with its 3-D styles (tools/makeprobe30.vbs):
// suites.ps1 solidtest
// Writes out/solid.docx and out/solid-same.docx, which the runner looks into.
const D = () => T.doc(), out = OPENPUB_OUT;
const onPage = (i) => D().pages[i].shapes;
(async () => {
  try {
    await wait(1100);
    T.quiet(true);
    // ---- read from the Publisher file, and drawn
    const solids = D().pages.flatMap((p, i) => p.shapes.filter((s) => s.extrude).map((s) => [i, s]));
    check('3-D shapes are read', solids.length > 40, solids.length);
    check('nothing is listed as lost for them', !(D().losses || {}).shape_3d, D().losses);
    const el = async (i, s) => { if (S().current !== i || !T.sheets()[i].rendered) { T.goTo(i); await until(() => T.sheets()[i].rendered, 2000); await wait(80); } return T.shapeEl(i, s); };
    const deep = solids.filter(([, s]) => !s.extrude.view.parallel && !s.extrude.view.wire && s.fill), flat = solids.filter(([, s]) => s.extrude.view.parallel && !s.extrude.view.wire && s.fill);
    const bad = [];
    for (const [i, s] of deep) { const e = await el(i, s), n = e.querySelectorAll('.op-sides path').length; if (!n || /NaN|undefined|Infinity/.test(e.innerHTML)) bad.push([i, s.seq, n]); }
    check('every one seen in perspective has sides', deep.length > 10 && !bad.length, { n: deep.length, bad });
    let e = await el(...flat[0]);
    check('a parallel one is drawn flat, as Publisher does, in its light', !e.querySelector('.op-sides') && /^#2[345]6[0-3]9[c-f]$/.test((e.querySelector('.op-face path') || e).getAttribute('fill')), [...e.querySelectorAll('path')].map((p) => p.getAttribute('fill')));
    const words = D().pages.flatMap((p, i) => p.shapes.filter((s) => s.extrude && s.text && s.fill).map((s) => [i, s]))[0];
    e = await el(...words);
    check('words stay outside what is turned', !!e.querySelector('.op-text') && !e.querySelector('.op-face .op-text'));

    // ---- the menu, with the real mouse, on a shape of one's own
    T.goTo(1); await until(() => T.sheets()[1].rendered, 2000);
    const mine = { kind: 'shape', shape_type: 1, seq: 1900001, x: 330, y: 560, w: 90, h: 70, rotation: 0, fill: { color: '#c04020', opacity: 1 }, line: { color: '#000000', width: 1 }, shadow: { color: '#808080', opacity: 1, dx: 4, dy: 4 } };
    onPage(1).push(mine); T.rerender(1); await wait(150);
    const now = () => onPage(1).find((s) => s.seq === mine.seq), choose = () => { T.select(1, null); T.select(1, now()); };
    const cell = (k) => document.querySelector(`#fxpop [data-fx="${k}"]`);
    const open = async () => { choose(); await wait(120); await tap('fxbtn'); await wait(300); };
    const pickCell = async (k) => { cell(k).scrollIntoView({ block: 'center' }); await wait(80); await click(mid(cell(k))); await wait(250); };
    choose(); await wait(150);
    await click(mid($('t-shape'))); await wait(200);
    await open();
    check('the Effects menu has the 3-D choices', [...Array(9).keys()].every((i) => !!cell('d' + i)) && cell('d0').getAttribute('aria-checked') === 'true');
    check('...each showing the shape with its sides', [1, 2, 3, 4, 5, 6, 7, 8].every((i) => cell('d' + i).querySelector('.op-sides path')));
    cell('d8').scrollIntoView({ block: 'center' }); await wait(100);
    aid({ cmd: 'uiPicture', name: 'solid-menu' }); await wait(500);
    await pickCell('d1');
    check('the shape is made 3-D', !!now().extrude && near(now().extrude.view.depth, 36, 0.1) && !!T.shapeEl(1, now()).querySelector('.op-sides path'));
    check('...and its shadow goes, as in Publisher', !now().shadow);
    T.undo(); await wait(200);
    check('Undo brings the flat shape and its shadow back', !now().extrude && !!now().shadow);
    T.redo(); await wait(200);
    await open();
    check('the menu marks what is set', cell('d1').getAttribute('aria-checked') === 'true' && $('fxdepth').value === '36');
    $('fxdepth').value = '72'; $('fxdepth').dispatchEvent(new Event('change')); await wait(200);
    check('the depth can be changed', near(now().extrude.view.depth, 72, 0.1));
    await open(); await pickCell('d5');
    check('another style keeps the depth', near(now().extrude.view.depth, 72, 0.1) && near(now().extrude.view.rot_y, 25, 0.1));
    // where the solid is drawn is where solidBox says (the Word export cuts its picture by it)
    const box = OpenPub.solidBox(now()), sheet = T.shapeEl(1, now()).closest('.op-page').getBoundingClientRect(), k = sheet.width / D().width;
    const parts = [...T.shapeEl(1, now()).querySelectorAll('.op-sides path')].map((p) => p.getBoundingClientRect());
    const x1 = (Math.max(...parts.map((r) => r.right)) - sheet.left) / k, y1 = (Math.max(...parts.map((r) => r.bottom)) - sheet.top) / k;
    check('its box on the page is known', near(box[2], x1, 3) && near(box[3], y1, 3), [box, x1, y1]);
    aid({ cmd: 'uiPicture', name: 'solid-page' }); await wait(500);
    await click(mid(T.shapeEl(1, now()))); await wait(150);
    check('a click still selects it', S().sel && S().sel.shape === now());
    // a shadow instead
    await tap('shadowbtn'); await wait(200);
    check('a shadow takes the 3-D off', !!now().shadow && !now().extrude);
    await open(); await pickCell('d2'); await open(); await pickCell('d0');
    check('None leaves no trace', !('extrude' in now()));
    // not for a can, which is drawn as a solid already
    now().shape_type = 22; T.rerender(1); await open();
    check('a can has no 3-D choices, as in Publisher', !cell('d1') && !!cell('s1'));
    await press('Escape'); await wait(100);
    // hostile numbers from a file
    const was = JSON.parse(JSON.stringify(now()));
    now().shape_type = 1;
    let threw = '';
    for (const x of [{}, { view: null }, { view: { depth: 'x', key: 'no', vz: 0 } }, { view: { depth: 1e12, rot_x: 1e9, vz: -5, ox: NaN } }, { view: { rot_y: 180 } }, { view: { rot_y: 90, vz: 50, depth: 400 } }, 7, { color: '"><script>', view: { vx: 1e99 } }]) {
      now().extrude = x;
      try { T.rerender(1); if (/NaN|Infinity|undefined/.test(T.shapeEl(1, now()).innerHTML)) threw += JSON.stringify(x); } catch (err) { threw += String(err); }
    }
    check('odd settings in a file do no harm', !threw, threw);
    Object.assign(now(), was); delete now().extrude; now().shape_type = 1; T.rerender(1);

    // ---- the Word documents (looked into by the runner)
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'solid.docx' });
    await wait(1500);
    T.exportDocx.path = out + 'solid-same.docx';
    T.exportDocx('same');
    check('the Word documents are written', await until(() => /solid-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
  } catch (e) { check('no error', false, String(e && e.stack || e)); }
  log(`SUMMARY ${okN} ok, ${failN} failed`);
  aid({ cmd: 'dirty', value: false });
  aid({ cmd: 'quit' });
})();
