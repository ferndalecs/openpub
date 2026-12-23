// with: realinput.js
// 3-D lines (0.4.0), on a publication Publisher made with them (tools/makeprobe31.vbs):
// suites.ps1 solidlinetest
// Writes out/solidline.docx and out/solidline-same.docx, which the runner looks into.
const D = () => T.doc(), out = OPENPUB_OUT;
const onPage = (i) => D().pages[i].shapes;
(async () => {
  try {
    await wait(1100);
    T.quiet(true);
    // ---- read from the Publisher file, and drawn as bars
    const show = async (i) => { if (S().current !== i || !T.sheets()[i].rendered) { T.goTo(i); await until(() => T.sheets()[i].rendered, 2000); await wait(80); } };
    const all = D().pages.flatMap((p, i) => p.shapes.filter((s) => s.extrude).map((s) => [i, s])), lines = all.filter(([, s]) => s.kind === 'line');
    check('3-D lines are read', lines.length >= 30, lines.length);
    check('...and open shapes', all.length > lines.length, all.length);
    check('nothing is listed as lost', !D().losses || !Object.keys(D().losses).length, D().losses);
    const bad = [];
    for (const [i, s] of all) {
      await show(i);
      const e = T.shapeEl(i, s), deep = !s.extrude.view.parallel;
      if (/NaN|undefined|Infinity/.test(e.innerHTML) || (deep && !e.querySelector('.op-sides path'))) bad.push([i, s.seq]);
    }
    check('every one is drawn with its sides', !bad.length, bad);
    const dashed = lines.find(([, s]) => s.line.dash), arrow = lines.find(([, s]) => s.line.end_arrow);
    check('there are a dashed one and one with an arrowhead', !!dashed && !!arrow);
    await show(dashed[0]);
    check('a dashed one is a plain bar, as in Publisher', !T.shapeEl(...dashed).querySelector('.op-face [stroke-dasharray]'));
    check('...and has no arrowhead', T.shapeEl(...arrow).querySelectorAll('.op-face path').length === 1, T.shapeEl(...arrow).querySelectorAll('.op-face path').length);
    const filled = all.find(([, s]) => s.kind !== 'line' && s.fill);
    await show(filled[0]);
    check('the outline of a filled one goes all the way round', [...T.shapeEl(...filled).querySelectorAll('.op-face path')].every((p) => /z$/i.test(p.getAttribute('d'))));
    check('a table has no 3-D choices, as in Publisher', !OpenPub.canBeSolid(onPage(2).find((s) => s.kind === 'table')));

    // ---- the menu, with the real mouse, on level, upright and flipped lines of one's own
    T.goTo(1); await until(() => T.sheets()[1].rendered, 2000);
    const mk = (seq, x, y, w, h, more) => Object.assign({ kind: 'line', shape_type: 20, seq, x, y, w, h, rotation: 0, line: { color: '#3080d0', width: 8, dash: 6, end_arrow: 1 } }, more);
    const mine = mk(1900001, 60, 600, 150, 0), others = [mk(1900002, 260, 560, 0, 80), mk(1900003, 320, 560, 80, 50, { flip_h: true, rotation: 25 }), mk(1900004, 450, 600, 90, 0, { flip_v: true })];
    onPage(1).push(mine, ...others); T.rerender(1); await wait(150);
    const get = (q) => onPage(1).find((s) => s.seq === q), choose = () => { T.select(1, null); T.select(1, get(mine.seq)); };
    const cell = (k) => document.querySelector(`#fxpop [data-fx="${k}"]`);
    choose(); await wait(150);
    await click(mid($('t-shape'))); await wait(200);
    await tap('fxbtn'); await wait(300);
    check('the Effects menu has the 3-D choices for a line', [...Array(9).keys()].every((i) => !!cell('d' + i)));
    check('...each showing it with its sides', [1, 2, 3, 4, 5, 6, 7, 8].every((i) => cell('d' + i).querySelector('.op-sides path')));
    cell('d8').scrollIntoView({ block: 'center' }); await wait(100);
    aid({ cmd: 'uiPicture', name: 'solidline-menu' }); await wait(500);
    await click(mid(cell('d1'))); await wait(250);
    check('the line is made 3-D', !!get(mine.seq).extrude && !!T.shapeEl(1, get(mine.seq)).querySelector('.op-sides path'));
    check('...keeping its dashes and arrowhead for when it is flat again', get(mine.seq).line.dash === 6 && get(mine.seq).line.end_arrow === 1);
    T.undo(); await wait(200);
    check('Undo makes it flat', !get(mine.seq).extrude && !!T.shapeEl(1, get(mine.seq)).querySelector('[stroke-dasharray]'));
    T.redo(); await wait(200);
    // what is drawn is where solidBox says (the Word export cuts its picture by it), and the front
    // starts and ends where the flat line does
    const view = JSON.parse(JSON.stringify(get(mine.seq).extrude));
    const off = [];
    for (const o of others) {
      const s = get(o.seq);
      delete s.line.dash; delete s.line.end_arrow; T.rerender(1); await wait(80);
      const flat = T.shapeEl(1, get(o.seq)).querySelector('path').getBoundingClientRect();
      get(o.seq).extrude = JSON.parse(JSON.stringify(view)); T.rerender(1); await wait(80);
      const e = T.shapeEl(1, get(o.seq)), front = e.querySelector('.op-face path').getBoundingClientRect();
      if (![['left', 1], ['top', 1], ['right', 1], ['bottom', 1]].every(([k, by]) => near(flat[k], front[k], by))) off.push([o.seq, 'front', flat, front]);
      const sheet = e.closest('.op-page').getBoundingClientRect(), k = sheet.width / D().width, box = OpenPub.solidBox(get(o.seq));
      const parts = [...e.querySelectorAll('.op-sides path')].map((p) => p.getBoundingClientRect());
      const at = [(Math.min(...parts.map((r) => r.left)) - sheet.left) / k, (Math.min(...parts.map((r) => r.top)) - sheet.top) / k, (Math.max(...parts.map((r) => r.right)) - sheet.left) / k, (Math.max(...parts.map((r) => r.bottom)) - sheet.top) / k];
      if (!(box[0] <= at[0] + 1 && box[1] <= at[1] + 1 && box[2] >= at[2] - 1 && box[3] >= at[3] - 1)) off.push([o.seq, 'box', box, at]);
    }
    check('upright, turned and flipped ones stay in their place', !off.length, off);
    aid({ cmd: 'uiPicture', name: 'solidline-page' }); await wait(500);
    // odd files
    let threw = '';
    for (const change of [{ line: null }, { w: 0, h: 0 }, { line: { color: 'x', width: -5 } }, { extrude: { view: { depth: 1e9, vz: 1 } } }]) {
      const s = get(others[0].seq), was = JSON.parse(JSON.stringify(s));
      Object.assign(s, change);
      try { T.rerender(1); if (/NaN|Infinity|undefined/.test(T.shapeEl(1, s).innerHTML)) threw += JSON.stringify(change); } catch (err) { threw += String(err); }
      Object.assign(s, was);
    }
    T.rerender(1);
    check('odd settings in a file do no harm', !threw, threw);

    // ---- the Word documents (looked into by the runner)
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'solidline.docx' });
    await wait(1500);
    T.exportDocx.path = out + 'solidline-same.docx';
    T.exportDocx('same');
    check('the Word documents are written', await until(() => /solidline-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
  } catch (e) { check('no error', false, String(e && e.stack || e)); }
  log(`SUMMARY ${okN} ok, ${failN} failed`);
  aid({ cmd: 'dirty', value: false });
  aid({ cmd: 'quit' });
})();
