// Automated check of what 0.3.79 newly draws from a Publisher file, run inside a debug build:
//   tools\runtest.ps1 -File samples\probe\probe-more.pub -Script tools\droptest.js
// (the file is made by Publisher: tools\makeprobe18.vbs)
//   - a drop cap read from the file stands on the baseline of its last line, and is part of the
//     text when typing; the Drop cap menu; Enter leaves one drop cap;
//   - "(Continued on page...)" and "(Continued from page...)" take a line of their boxes; the button;
//   - shapes filled with a picture and with a texture, a double line, a soft shadow;
//   - "exactly" line spacing, and the space after one paragraph and before the next.
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
(async () => {
  try {
    await wait(1200);
    const pages = () => T.doc().pages;
    const textOf = (s) => s.text.paras.map((p) => p.runs.map((r) => r.text).join('')).join('|');
    const flowOf = (i, s) => T.shapeEl(i, s).querySelector('.op-flow');
    const boxAt = (i, x, y) => pages()[i].shapes.find((s) => Math.abs(s.x - x) < 1 && Math.abs(s.y - y) < 1);
    // the baseline (points below the box's top) of a piece of text
    const k = (i, s) => T.shapeEl(i, s).getBoundingClientRect().height / s.h;
    const capBase = (i, s) => { const c = T.shapeEl(i, s).querySelector('.op-cap'), r = document.createRange(); r.selectNodeContents(c); return (r.getBoundingClientRect().top - T.shapeEl(i, s).getBoundingClientRect().top) / k(i, s) + c.opCap; };
    const lines = (i, s) => T.flowLines(flowOf(i, s), T.shapeEl(i, s), s).lines.filter((l) => l.col < 1000).map((l) => l.y).sort((a, b) => a - b);

    // ---- a drop cap from the file
    const a = boxAt(0, 40, 50);
    check('the drop cap is read', a.text.paras[0].drop && a.text.paras[0].drop.lines === 3 && /Times/.test(a.text.paras[0].drop.font || ''), a.text.paras[0].drop);
    // (Publisher: 95.18 - 50 for the letter, 63.48 - 50 for the first line)
    check('...stands where Publisher has it', Math.abs(capBase(0, a) - 45.18) < 1.2, capBase(0, a));
    check('...beside the first line of the words', Math.abs(lines(0, a)[0] - 13.48) < 1.2, lines(0, a).slice(0, 4));
    const before = textOf(a);
    T.startEdit(0, a, flowOf(0, a), null, { a: { p: 0, o: 0 }, b: { p: 0, o: 0 } });
    await wait(200);
    document.execCommand('insertText', false, 'X'); await wait(300);
    check('a letter typed before it becomes the drop cap', T.state().editing && T.shapeEl(0, a).querySelector('.op-drop').textContent === 'X', T.shapeEl(0, a).querySelector('.op-drop').textContent);
    T.commitEdit(); await wait(150);
    check('...and the words keep their look', textOf(a) === 'X' + before && a.text.paras[0].runs.length === 1 && a.text.paras[0].runs[0].size < 12, a.text.paras[0].runs.slice(0, 3));
    T.startEdit(0, a, flowOf(0, a), null, { a: { p: 0, o: 20 }, b: { p: 0, o: 20 } }); await wait(150);
    document.execCommand('insertParagraph'); await wait(200);
    T.commitEdit(); await wait(200);
    check('Enter: only the first part keeps the drop cap', a.text.paras.length > 1 && !!a.text.paras[0].drop && !a.text.paras[1].drop, a.text.paras.map((p) => !!p.drop));

    // ---- the menu
    // (another object first: the cursor was in the second paragraph)
    T.select(0, boxAt(0, 40, 180)); T.select(0, a); await wait(100);
    T.showTab('home'); await wait(150);
    $('dropbtn').click(); await wait(150);
    document.querySelector('#droppop [data-drop="0"]').click(); await wait(250);
    check('None takes it off', !a.text.paras[0].drop && !T.shapeEl(0, a).querySelector('.op-drop'));
    $('dropbtn').click(); await wait(100);
    $('dropn').value = '4';
    document.querySelector('#droppop [data-drop="2"]').click(); await wait(250);
    check('two lines tall, four letters', a.text.paras[0].drop && a.text.paras[0].drop.lines === 2 && a.text.paras[0].drop.letters === 4 && !a.text.paras[1].drop && T.shapeEl(0, a).querySelector('.op-drop').textContent.length === 4, a.text.paras[0].drop);
    $('dropbtn').click(); await wait(100);
    document.querySelector('#droppop [data-up]').click(); await wait(250);
    const first = lines(0, a)[0];
    check('standing up: the words start two lines lower', Math.abs(first - (13.48 + 2 * 15.98)) < 1.2, first);
    T.undo(); await wait(150);
    check('undo', a && pages()[0].shapes.find((s) => s.seq === a.seq).text.paras[0].drop.lines === 2);

    // ---- continued on page...
    const on = boxAt(0, 40, 180), from = boxAt(1, 40, 100);
    const notice = (i, s) => [...T.shapeEl(i, s).querySelectorAll('.op-notice')].map((n) => n.textContent.trim());
    check('the notices are read and shown', notice(0, on)[0] === '(Continued on page 2)' && notice(1, from)[0] === '(Continued from page 1)', [notice(0, on), notice(1, from)]);
    const shown = (i, s) => T.flowLines(flowOf(i, s), T.shapeEl(i, s), s).lines;
    check('...one on its own line under two of text', shown(0, on).length === 3 && Math.abs(Math.max(...shown(0, on).map((l) => l.y)) - 45.5) < 1.2, shown(0, on).map((l) => l.y));
    // (after an empty line: in Publisher's PDF of this file the text starts on the third)
    check('...the other on the first line, the text below it', Math.abs(Math.min(...shown(1, from).map((l) => l.y)) - 13.54) < 1.2 && Math.abs(lines(1, from)[0] - 45.5) < 1.2, shown(1, from).map((l) => l.y).sort((x, y) => x - y).slice(0, 3));
    T.select(0, on); await wait(150);
    T.showTab('textbox'); await wait(150);
    check('the button is lit', !$('contbtn').disabled && $('contbtn').classList.contains('on'));
    $('contbtn').click(); await wait(300);
    check('...and takes them off', !notice(0, on).length && !notice(1, from).length && lines(0, on).length === 3, lines(0, on));
    T.select(0, on); $('contbtn').click(); await wait(300);
    check('...and puts them on again', notice(0, on)[0] === '(Continued on page 2)' && notice(1, from)[0] === '(Continued from page 1)', [notice(0, on), notice(1, from)]);

    // ---- fills, lines, shadows
    const svg = (s) => T.shapeEl(0, s);
    const pic = boxAt(0, 310, 180), tex = boxAt(0, 410, 180);
    const fillOf = (s) => { const n = [...svg(s).querySelectorAll('path')].find((p) => /^url/.test(p.getAttribute('fill') || '')); return n && svg(s).querySelector(n.getAttribute('fill').replace(/^url\(|\)$/g, '')); };
    check('a shape filled with a picture shows it', !!fillOf(pic) && !!fillOf(pic).querySelector('image') && (fillOf(pic).getAttribute('patternUnits') !== 'userSpaceOnUse' || +fillOf(pic).getAttribute('width') >= pic.w));
    check('a texture is repeated at its own size', tex.fill.tile && Math.abs(tex.fill.tile[0] - 122.88) < 0.1 && fillOf(tex).getAttribute('patternUnits') === 'userSpaceOnUse', tex.fill);
    const dbl = pages()[0].shapes.find((s) => s.kind === 'line' && s.line && s.line.compound === 1);
    check('a double line is two lines', dbl && [...svg(dbl).querySelectorAll('path')].filter((p) => !p.closest('.op-hit') && p.getAttribute('stroke') !== 'none').length === 2);
    const soft = pages()[0].shapes.find((s) => s.shadow && s.shadow.blur > 0);
    check('a soft shadow fades', soft && soft.shadow.blur === 8 && /blur/.test((svg(soft).querySelector('.op-shadow') || { style: {} }).style.filter || ''));
    check('soft edges and reflections are read, not lost', !(T.doc().losses || {}).effect && pages().flatMap((p) => p.shapes).filter((s) => s.soft_edge || s.reflection).length === 2, T.doc().losses);

    // ---- spacing
    T.goTo(1); await wait(300);
    const box = from;
    const paras = JSON.parse(JSON.stringify(pages()[0].shapes.find((s) => s.seq === a.seq).text.paras.slice(0, 1)));
    const plain = Object.assign({}, paras[0], { drop: null, before: 0, after: 0, spacing: 1, runs: [Object.assign({}, paras[0].runs[0], { text: 'one' })] });
    T.addShape({ kind: 'text', shape_type: 202, x: 40, y: 400, w: 200, h: 200, text: { margins: [0, 0, 0, 0], valign: 'top', columns: 1, paras: [plain, Object.assign({}, plain, { runs: plain.runs })] } });
    await wait(200);
    const nb = pages()[1].shapes.find((s) => Math.abs(s.y - 400) < 1);
    const measure = async (f) => { nb.text.paras.forEach(f); T.select(1, nb); T.nudge(0, 0); T.goTo(1); T.format({ para: () => {} }); await wait(200); return lines(1, nb); };
    const l0 = await measure(() => {});
    const l1 = await measure((p, i) => { if (!i) p.after = 6; else p.before = 6; });
    check('space after and space before add up', Math.abs((l1[1] - l1[0]) - (l0[1] - l0[0]) - 12) < 0.4, [l0, l1]);
    const l2 = await measure((p) => { p.after = 0; p.before = 0; p.spacing = l0[1] - l0[0] + 10; p.spacing_exact = true; });
    check('"exactly" puts the extra above the line', Math.abs(l2[0] - l0[0] - 10) < 0.5 && Math.abs((l2[1] - l2[0]) - (l0[1] - l0[0]) - 10) < 0.5, [l0, l2]);

    // ---- Turn text
    T.select(1, nb); T.showTab('textbox'); await wait(150);
    $('turntext').click(); await wait(200);
    check('Turn text: the words on their side', nb.text.rotate === 90 && !!T.shapeEl(1, nb).querySelector('.op-turn') && $('turntext').classList.contains('on'), [nb.text.rotate, !!T.shapeEl(1, nb).querySelector('.op-turn'), $('turntext').disabled, $('turntext').getAttribute('aria-pressed'), T.state().sel && T.state().sel.shapes.length]);
    $('turntext').click(); await wait(200);
    check('...and back', !nb.text.rotate && !T.shapeEl(1, nb).querySelector('.op-turn'));

    // ---- inserting a table by pointing: the squares can be seen
    T.showTab('insert'); await wait(100);
    $('addtable').click(); await wait(150);
    const sq = getComputedStyle(document.querySelector('.tblgrid button'));
    check('the squares of the table menu have an edge', parseFloat(sq.borderTopWidth) >= 0.5 && sq.borderTopStyle === 'solid' && !/, 0\)$/.test(sq.borderTopColor), sq.border);
    $('addtable').click();
  } catch (e) {
    failN++;
    log('FAIL error ' + (e && e.stack || e));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  T.clean();
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
