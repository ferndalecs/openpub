// Automated check of typing in a table, and of double-clicks (0.3.86), run inside a debug build:
//   tools\suites.ps1 tabletest
// The mouse and the keys are real ones (the test aid's "cdp"): a made-up double-click goes straight
// to what it is sent to, and hid that a real one never reached the cell. Prints OK / FAIL lines and a SUMMARY.
const T = OpenPubApp.test, aid = (o) => window.ipc.postMessage(JSON.stringify(o)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (t) => aid({ cmd: 'log', text: String(t) });
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
const mouse = (type, x, y, n) => aid({ cmd: 'cdp', method: 'Input.dispatchMouseEvent', params: { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mouseReleased' ? 0 : type === 'mousePressed' ? 1 : 0, clickCount: n || 1 } });
const click = async (p) => { mouse('mouseMoved', ...p); await wait(50); mouse('mousePressed', ...p); await wait(40); mouse('mouseReleased', ...p); await wait(150); };
const dbl = async (p) => { await click(p); mouse('mousePressed', ...p, 2); await wait(30); mouse('mouseReleased', ...p, 2); await wait(200); };
const drag = async (a, b) => { mouse('mouseMoved', ...a); mouse('mousePressed', ...a); await wait(40); for (let i = 1; i <= 5; i++) { aid({ cmd: 'cdp', method: 'Input.dispatchMouseEvent', params: { type: 'mouseMoved', x: a[0] + (b[0] - a[0]) * i / 5, y: a[1] + (b[1] - a[1]) * i / 5, button: 'left', buttons: 1 } }); await wait(25); } mouse('mouseReleased', ...b); await wait(150); };
const press = async (key, code, vk, text) => { aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk }, text ? { text } : {}) }); aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key, code, windowsVirtualKeyCode: vk } }); await wait(40); };
const type = async (s) => { for (const ch of s) await press(ch, 'Key' + ch.toUpperCase(), ch.toUpperCase().charCodeAt(0), ch); await wait(100); };
const mid = (el, fx, fy) => { const r = el.getBoundingClientRect(); return [r.left + r.width * (fx == null ? 0.5 : fx), r.top + r.height * (fy == null ? 0.5 : fy)]; };
const words = (o) => o.paras.map((p) => p.runs.map((r) => r.text).join('')).join('/').replace(/\u00ad/g, '');
(async () => {
  try {
    await wait(1200);
    T.quiet(true);
    T.addPage(); await wait(250);
    const p = T.state().current, shapes = () => T.doc().pages[p].shapes;
    let t = null;
    const at = (r, c) => words(t.table.cells.find((x) => x.r0 === r && x.c0 === c));
    const cells = () => t.table.cells.map(words), td = (i) => T.shapeEl(p, t).querySelectorAll('td')[i];

    for (const [tab, btn] of [['insert', 'addtable'], ['home', 'h-addtable']]) {
      const n = shapes().length;
      T.showTab(tab); await wait(150);
      // (on a small screen the button is inside its folded group)
      if (!$(btn).offsetWidth) { await click(mid($(btn).closest('.grp').querySelector('.gfold'))); await wait(150); }
      await click(mid($(btn))); await wait(150);
      await click(mid($('tblgrid').children[22])); await wait(250); // 3 x 3
      t = shapes()[n];
      check(`${tab} tab: a table is added, with the cursor in its first cell`, t && t.kind === 'table' && cells().length === 9 && T.state().editing, T.state().editing);
      await type('abc');
      await press('Tab', 'Tab', 9); await type('def');
      T.commitEdit(); await wait(80);
      T.select(p, null); T.select(p, t); await wait(80);
      check('a table is offered no shadow or effects (Publisher draws none on one), but can be wrapped and linked', $('shadowbtn').disabled && $('fxbtn').disabled && !$('wrapbtn').disabled && !$('linkbtn').disabled);
      check('what is typed goes in the first cell, and after Tab in the next', cells()[0] === 'abc' && cells()[1] === 'def', cells());
      await click(mid(td(4))); check('one click in another cell puts the cursor there', T.state().editing && T.state().cellSel && T.state().cellSel.r0 === 1 && T.state().cellSel.c0 === 1);
      await type('ghi'); T.commitEdit(); await wait(80);
      check('and typing goes in it', cells()[4] === 'ghi', cells());
      T.select(p, null); await wait(700);
      await click(mid(td(8))); await type('jkl'); T.commitEdit(); await wait(80);
      check('one click in a table that was not selected does too', cells()[8] === 'jkl', cells());
      T.select(p, null); await wait(700);
      await dbl(mid(td(6))); await type('mno'); T.commitEdit(); await wait(80);
      check('and a double-click', cells()[6] === 'mno', cells());
      if (tab === 'insert') { await drag(mid(td(0)), mid(td(4))); }
      if (tab === 'insert') {
        const c = T.state().cellSel;
        check('dragging over cells still selects them', !T.state().editing && c && c.r0 === 0 && c.r1 === 1 && c.c0 === 0 && c.c1 === 1, c && [c.r0, c.r1, c.c0, c.c1]);
        await type('x'); T.commitEdit(); await wait(80);
        check('a letter then goes in the first of them', cells()[0] === 'abcx', cells());
        // near a grid line a drag moves the line, but a click still types
        const r = td(4).getBoundingClientRect(), w0 = t.table.cols[0];
        await click([r.left + 2, r.top + r.height / 2]);
        check('a click beside a line of the table types too', T.state().editing && t.table.cols[0] === w0);
        T.commitEdit();
        const r2 = td(4).getBoundingClientRect();
        await drag([r2.left + 1, r2.top + 8], [r2.left + 31, r2.top + 8]);
        check('and dragging the line still makes the column wider', t.table.cols[0] > w0 + 5, [w0, t.table.cols[0]]);
        // the Table tab works on the cell the cursor is in
        await click(mid(td(4)));
        T.showTab('table'); await wait(80);
        await click(mid($('rowbelow'))); await wait(150);
        check('Insert below adds one row, under the one the cursor is in', t.table.rows.length === 4 && at(1, 1) === 'ghi' && at(3, 2) === 'jkl' && [0, 1, 2].every((c) => at(2, c) === ''), cells());
        // moving and deleting the whole table
        T.commitEdit(); T.select(p, t); await wait(100);
        const x0 = t.x, grip = document.querySelector('.selbox .h.grip');
        const gp = mid(grip);
        await drag(gp, [gp[0] + 40, gp[1] + 10]);
        check('the grip still moves the table', t.x > x0 + 5, [x0, t.x]);
        await click(mid(td(0)));
        T.commitEdit(); await wait(60);
        await click(mid(document.querySelector('.selbox .h.grip')));
        await press('Delete', 'Delete', 46); await wait(120);
        check('a click on the grip selects all of it, and Delete takes it away', !shapes().includes(t), shapes().length);
      } else {
        T.select(p, null);
      }
    }
    // ---- double-clicks on other things
    T.addPage(); await wait(200);
    const q = T.state().current;
    T.addWordArt(); await wait(300); if (T.endWordArt) T.endWordArt();
    const w = T.doc().pages[q].shapes[0];
    T.select(q, null); await wait(800);
    await dbl(mid(T.shapeEl(q, w))); await wait(150);
    check('a double-click on WordArt opens its words', /WordArt – type the words/.test($('selinfo').textContent), $('selinfo').textContent);
    if (T.endWordArt) T.endWordArt();
    T.select(q, null); await wait(800);
    const g = T.insertPart('c-pic'); await wait(250); T.select(q, null); await wait(800);
    const cap = g.children.find((s) => s.text);
    await dbl(mid(T.shapeEl(q, cap))); await wait(100);
    check('a double-click on a caption types in it', T.state().editing, $('selinfo').textContent);
    await type('zz'); T.commitEdit(); await wait(80);
    check('and what is typed goes in it', words(cap.text).includes('zz'), words(cap.text));
  } catch (e) { check('no error', false, e.stack); }
  log(`SUMMARY: ${okN} ok, ${failN} failed`);
  aid({ cmd: 'dirty', value: false });
  aid({ cmd: 'quit' });
})();
