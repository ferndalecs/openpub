// with: realinput.js
// Table cells with a diagonal or a picture, blend or pattern, and pictures cropped to a shape
// (0.4.1), on a publication Publisher made (tools/makeprobe32.vbs): suites.ps1 celltest
// Writes out/cells.docx and out/cells-same.docx, which the runner looks into.
const D = () => T.doc(), out = OPENPUB_OUT;
(async () => {
  try {
    await wait(1000);
    T.quiet(true);
    const list = D().pages[0].shapes, tb = list.find((s) => s.kind === 'table'), t = tb.table;
    const at = (r, c) => t.cells.find((x) => r >= x.r0 && r <= x.r1 && c >= x.c0 && c <= x.c1);
    const td = (r, c) => [...T.shapeEl(0, tb).querySelectorAll('td')].find((e) => e.opCell === at(r, c));
    const diagonals = () => T.shapeEl(0, tb).querySelectorAll('.op-diagonal').length;
    // ---- read
    check('the diagonal down is read, with its colour and width', at(0, 3).diagonal && at(0, 3).diagonal.color === '#ff0000' && Math.abs(at(0, 3).diagonal.width - 3) < 0.01 && !at(0, 3).diagonal_up, at(0, 3).diagonal);
    check('the diagonal up is read as going up', at(3, 2).diagonal && at(3, 2).diagonal_up === true && at(3, 2).diagonal.color === '#0000ff', at(3, 2).diagonal);
    check('a cell without one has none', !at(0, 0).diagonal);
    check('a cell with a diagonal is one cell, not its two halves', t.cells.length === 15, t.cells.length);
    check('cells hold a picture, a texture, a pattern and blends', at(1, 3).fill.image != null && !!at(1, 2).fill.tile && !!at(1, 1).fill.pattern && !!at(2, 0).fill.color2 && at(2, 1).fill.stops.length > 2);
    // ---- drawn
    check('the diagonals are drawn', diagonals() === t.cells.filter((c) => c.diagonal).length && diagonals() === 2, diagonals());
    const bg = (r, c) => { const e = td(r, c).querySelector('.op-cellbg'); return e ? getComputedStyle(e) : null; };
    check('...the picture in its cell', /url\(/.test(bg(1, 3).backgroundImage));
    check('...the blend', /gradient/.test(bg(2, 0).backgroundImage));
    check('...and the picture you can see through', Math.abs(bg(2, 3).opacity - 0.4) < 0.01, bg(2, 3).opacity);
    const box = td(1, 3).querySelector('.op-cellbg').getBoundingClientRect(), cell = td(1, 3).getBoundingClientRect();
    check('the picture fills the cell', Math.abs(box.width - cell.width) < 2 && Math.abs(box.height - cell.height) < 2, [box.width, cell.width, box.height, cell.height]);
    // ---- pictures cropped to shapes
    const pics = list.filter((s) => s.image != null);
    check('pictures keep the shape they are cropped to', JSON.stringify(pics.map((s) => s.shape_type)) === JSON.stringify([3, 9, 12, 56, 2, 6, 74, 13, 77, 109]), pics.map((s) => s.shape_type));
    check('...and are drawn in it', pics.slice(0, 9).every((s) => T.shapeEl(0, s).querySelector('.op-pic').style.clipPath));
    // ---- typing in a picture cell, with the real mouse
    await click(mid(td(1, 3))); await type('Hills'); T.commitEdit(); await wait(80);
    check('a cell with a picture can be typed in', at(1, 3).paras.map((p) => p.runs.map((r) => r.text).join('')).join('') === 'Hills' && at(1, 3).fill.image != null);
    // ---- making a diagonal
    await click(mid(td(0, 0))); T.showTab('table'); await wait(120);
    const diag = async () => { await click(mid($('bdiag'))); await wait(120); return at(0, 0); };
    let c = await diag();
    check('the button draws a line down', !!c.diagonal && !c.diagonal_up, c.diagonal);
    c = await diag(); check('...again, one going up', !!c.diagonal && c.diagonal_up === true);
    const n = diagonals();
    c = await diag(); check('...and once more, none', !c.diagonal && !c.diagonal_up && diagonals() === n - 1, [n, diagonals()]);
    T.undo(); await wait(120);
    const t2 = D().pages[0].shapes.find((s) => s.kind === 'table').table;
    check('undo brings it back', !!t2.cells[0].diagonal && t2.cells[0].diagonal_up === true);
    check('the button is in view', (() => { const r = $('bdiag').getBoundingClientRect(); return r.width > 10 && r.right <= innerWidth; })());
    // ---- Word
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'cells.docx' });
    await wait(1500);
    T.exportDocx.path = out + 'cells-same.docx';
    T.exportDocx('same');
    check('the Word documents are written', await until(() => /cells-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
  } catch (e) { check('no error', false, String(e && e.stack || e)); }
  finish();
})();
