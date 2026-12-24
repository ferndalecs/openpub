// with: realinput.js
// The finer looks (0.4.2), on a publication Publisher made (tools/makeprobe33.vbs; its PDF gave
// the numbers): raised and lowered letters, dots before a tab, lines at their full length, and
// table rules. suites.ps1 finetest
const D = () => T.doc();
const onPage = (i) => D().pages[i].shapes;
(async () => {
  try {
    await wait(1100);
    T.quiet(true);
    const show = async (i) => { T.goTo(i); await until(() => T.sheets()[i].rendered, 2000); await wait(120); };
    const k = () => { const s = T.sheets()[S().current]; const p = document.querySelectorAll('.op-page'); const q = [...p].find((x) => x.contains(T.shapeEl(S().current, onPage(S().current)[0]))); return q.getBoundingClientRect().width / D().width; };
    await show(0);
    // ---- raised and lowered letters
    const box = T.shapeEl(0, onPage(0).find((s) => s.seq === 311)), runs = [...box.querySelectorAll('.op-para span')].filter((e) => e.firstChild && e.firstChild.nodeType === 3);
    const size = (e) => parseFloat(getComputedStyle(e).fontSize), small = runs.filter((e) => size(e) < size(runs[0]) * 0.8);
    check('raised and lowered letters are 0.65 of the size', small.length === 2 && small.every((e) => near(size(e) / size(runs[0]), 0.65, 0.01)), runs.map(size));
    const mids = small.map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    check('...one up and one down', Math.abs(mids[0] - mids[1]) > size(runs[0]) * 0.2 * k() * 0.5, mids);
    const lines = (e) => new Set([...e.querySelectorAll('.op-para span')].flatMap((x) => [...x.getClientRects()].map((r) => Math.round(r.bottom / 4)))).size;
    const plain = JSON.parse(JSON.stringify(onPage(0).find((s) => s.seq === 311)));
    const tall = box.querySelector('.op-para').getBoundingClientRect().height;
    for (const p of plain.text.paras) for (const r of p.runs) r.script = 0;
    plain.seq = 1900001; onPage(0).push(plain); T.rerender(0); await wait(120);
    check('...and the line is no taller for them', near(T.shapeEl(0, plain).querySelector('.op-para').getBoundingClientRect().height, tall, 1), [tall, lines(box)]);
    // ---- letter spacing: the same amount after every letter
    const spaced = JSON.parse(JSON.stringify(plain)); spaced.seq = 1900002;
    spaced.text.paras = [Object.assign({}, spaced.text.paras[0], { runs: [Object.assign({}, spaced.text.paras[0].runs[0], { text: 'Headline', size: 20, tracking: 1.4 })] })];
    onPage(0).push(spaced); T.rerender(0); await wait(120);
    const ls = parseFloat(getComputedStyle(T.shapeEl(0, spaced).querySelector('.op-para span')).letterSpacing) * 72 / 96, avg = (D().fonts[spaced.text.paras[0].runs[0].font] || {}).avg;
    check('letter spacing is a share of the font\'s average width', avg > 0.4 && avg < 0.6 && near(ls, 0.4 * avg * 20, 0.07), [ls, avg]);
    // ---- a line is as long as it says
    await show(2);
    const flat = { kind: 'line', shape_type: 20, seq: 1900003, x: 50, y: 700, w: 480, h: 0, rotation: 0, line: { color: '#000000', width: 1 } };
    onPage(2).push(flat); T.rerender(2); await wait(120);
    const r = T.shapeEl(2, flat).querySelector('path').getBoundingClientRect();
    check('a line reaches both its ends', near(r.width / k(), 480, 0.4), r.width / k());
    // ---- table rules: one line for each rule, not a piece for each cell
    await show(4);
    const tables = onPage(4).filter((s) => s.table);
    const rules = tables.map((s) => [...T.shapeEl(4, s).querySelectorAll('svg line')]);
    const cells = tables.map((s) => s.table.cells.reduce((n, c) => n + c.borders.filter(Boolean).length, 0));
    check('table rules are drawn, joined up', rules.every((l, i) => !cells[i] || (l.length > 0 && l.length < cells[i])), [rules.map((l) => l.length), cells]);
    const over = tables.flatMap((s, i) => { const b = T.shapeEl(4, s).getBoundingClientRect(); return rules[i].filter((l) => { const q = l.getBoundingClientRect(); return q.left < b.left - 1 || q.top < b.top - 1; }); });
    check('...and none reaches out of the table', !over.length, over.length);
    // a box with thick rules made in OpenPub keeps its words clear
    check('nothing odd in the drawing', ![...document.querySelectorAll('.op-page')].some((p) => /NaN|undefined|Infinity/.test(p.innerHTML)));
  } catch (e) { check('no error', false, String(e && e.stack || e)); }
  log(`SUMMARY ${okN} ok, ${failN} failed`);
  aid({ cmd: 'dirty', value: false });
  aid({ cmd: 'quit' });
})();
