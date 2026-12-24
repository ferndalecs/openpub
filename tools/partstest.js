// Automated check of the ready-made parts (0.3.82: Insert > Page parts, Calendar, Borders,
// Adverts), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\partstest.js
// Every part goes on an A4 page, and on a wide, a small and a large one: all its text fits and
// nothing is off the page. Calendars have the right days. Clicks go through a border to what is
// inside it. Saves a picture of each part in out/parts/. Prints OK / FAIL lines and a SUMMARY.
const T = OpenPubApp.test, P = OpenPubParts;
const send = (o) => window.ipc.postMessage(JSON.stringify(o));
const log = (t) => send({ cmd: 'log', text: String(t) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const words = (c) => c.paras.map((p) => p.runs.map((r) => r.text).join('')).join('|');
(async () => {
  try {
    await wait(1000);
    const doc = T.doc(), MM = 72 / 25.4;
    const blank = (w, h) => { T.select(0, null); doc.width = w; doc.height = h; doc.pages.length = 1; doc.pages[0].shapes = []; delete doc.pages[0].background; T.build(); T.goTo(0); };
    blank(210 * MM, 297 * MM);
    await wait(200);

    // ---- the menus
    T.showTab('insert');
    for (const [btn, kind] of [['partsbtn', 'page'], ['calbtn', 'calendar'], ['borderbtn', 'border'], ['advbtn', 'advert']]) {
      $(btn).click();
      await wait(150);
      const pop = $('partpop'), want = P.MENUS[kind].groups.flatMap(([, l]) => l).length, cards = [...pop.querySelectorAll('.part:not([data-part=none])')], r = pop.getBoundingClientRect();
      const dull = cards.filter((c) => { const w = c.querySelector('.op-page'), q = w && w.getBoundingClientRect(), b = c.getBoundingClientRect(); return !w || !w.querySelector('.op-shape') || q.width > b.width + 1 || q.height > 82 || q.width < 20; }).map((c) => c.dataset.part);
      check(`${P.MENUS[kind].title}: opens under its button, with a picture of each part`, !pop.hidden && pop.parentNode === $(btn).parentNode && cards.length === want && !dull.length && r.right <= innerWidth && r.bottom <= innerHeight, { want, got: cards.length, dull, right: r.right, wide: innerWidth });
      send({ cmd: 'uiPicture', name: 'parts-' + kind }); await wait(450);
      if (kind !== 'advert') { $(btn).click(); await wait(40); check('...and shuts with another click', pop.hidden); }
    }
    $('partpop').querySelector('[data-color="4"]').click(); await wait(80);
    check('a colour chosen is ticked, and the menu stays open', T.partOpts.color === 4 && !$('partpop').hidden && $('partpop').querySelector('[data-color="4"]').getAttribute('aria-checked') === 'true');
    $('partpop').querySelector('[data-part="v-coupon"]').click(); await wait(100);
    const s0 = doc.pages[0].shapes[0];
    check('a click on a part puts it on the page, selected, in that colour', $('partpop').hidden && doc.pages[0].shapes.length === 1 && s0.kind === 'group' && T.selection().shape === s0 && JSON.stringify(s0).includes(P.COLORS[4].d));
    T.undo(); await wait(60);
    T.partOpts.color = 0;
    check('one Undo takes it out', T.doc().pages[0].shapes.length === 0);
    T.partOpts.color = 0;

    // ---- every part, on pages of four sizes
    const ids = [];
    P.each((p) => ids.push(p.id));
    check('every part has a name of its own', new Set(ids).size === ids.length);
    for (const [size, w, h] of [['A4', 210, 297], ['A4 wide', 297, 210], ['A6', 105, 148], ['A2', 420, 594]]) {
      const bad = [];
      for (const id of ids) {
        blank(w * MM, h * MM);
        const s = T.insertPart(id);
        await wait(25);
        const got = T.doc().pages[0].shapes;
        const found = (await T.checkPublication()).filter((f) => f.what !== 'Placeholder text' && f.what !== 'Empty picture frame').map((f) => f.what + ': ' + f.detail);
        const seqs = [];
        const walk = (l) => { for (const x of l) { seqs.push(x.seq); walk(x.children || []); } };
        walk(got);
        if (got.length !== 1 || found.length || new Set(seqs).size !== seqs.length || seqs.some((n) => !(n >= 1000000))) bad.push(id + ': ' + (found[0] || 'shapes ' + got.length + ' ' + seqs.slice(0, 3)));
        if (size === 'A4') send({ cmd: 'savePng', data: await T.pagePng(0, 50), name: 'p', path: OPENPUB_OUT + `parts/${id}.png` });
      }
      check(`${size}: every part fits, with nothing off the page`, !bad.length, bad);
    }

    // ---- calendars
    blank(210 * MM, 297 * MM);
    let wrong = [];
    for (const sunday of [false, true]) for (let y = 1999; y <= 2032; y++) for (let m = 0; m < 12; m++) {
      const ws = P.weeks(y, m, sunday), flat = ws.flat();
      const n = new Date(y, m + 1, 0).getDate();
      const ok = flat.filter(Boolean).length === n && ws.every((r) => r.length === 7 && r.some(Boolean)) && flat.every((d, i) => !d || new Date(y, m, d).getDay() === (i + (sunday ? 0 : 1)) % 7);
      if (!ok) wrong.push([y, m, sunday]);
    }
    check('every month from 1999 to 2032 has its days under the right weekday', !wrong.length, wrong.slice(0, 5));
    Object.assign(T.partOpts, { month: 8, year: 2026, sunday: false, cy: false });
    let s = T.insertPart('k-write');
    let c = s.table.cells;
    check('September 2026 starts on a Tuesday', words(c[0]) === 'September 2026' && words(c[1]) === 'Monday' && words(c[8]) === '' && words(c[9]) === '1', c.slice(0, 11).map(words));
    check('...it is a table, as wide as the space between the margins', s.kind === 'table' && s.x >= 0 && Math.abs(s.w - s.table.cols.reduce((a, b) => a + b, 0)) < 0.01 && Math.abs(s.h - s.table.rows.reduce((a, b) => a + b, 0)) < 0.01);
    Object.assign(T.partOpts, { month: 2, cy: true, sunday: true });
    s = T.insertPart('k-bold'); c = s.table.cells;
    check('in Welsh, from Sunday', words(c[0]) === 'Mawrth 2026' && words(c[1]) === 'Sul' && words(c[2]) === 'Llun' && c[1].paras[0].runs[0].lang === 0x452, c.slice(0, 4).map(words));
    Object.assign(T.partOpts, { month: 8, cy: false, sunday: false });
    s = T.insertPart('k-year');
    const heads = s.table.cells.map(words).filter((t) => /^[A-Z][a-z]+ \d{4}$/.test(t));
    check('twelve months from September go on into the next year', heads.length === 12 && heads[0] === 'September 2026' && heads[4] === 'January 2027' && heads[11] === 'August 2027', heads);
    const grid = new Set();
    let twice = 0;
    for (const x of s.table.cells) for (let r = x.r0; r <= x.r1; r++) for (let k = x.c0; k <= x.c1; k++) { const key = r + ',' + k; if (grid.has(key)) twice++; grid.add(key); }
    check('...with every place in the table filled once', !twice && grid.size === s.table.cols.length * s.table.rows.length, [twice, grid.size]);
    $('calbtn').click(); await wait(120);
    const sel = $('calmonth');
    sel.value = '0'; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(120);
    check('choosing a month redraws the pictures, and the menu stays open', !$('partpop').hidden && T.partOpts.month === 0 && $('partpop').querySelector('[data-part="k-plain"]').textContent.replace(/\u00ad/g, '').includes('January 2026') && document.activeElement === $('calmonth'));
    $('calyear').value = '9'; $('calyear').dispatchEvent(new Event('change')); await wait(80);
    check('a year that makes no sense is put back', $('calyear').value === '2026');
    document.body.click();

    // ---- text makes way for a quotation, but not for a border
    blank(210 * MM, 297 * MM);
    const long = 'The quick brown fox jumps over the lazy dog. '.repeat(60);
    doc.pages[0].shapes.push({ seq: 1000, kind: 'text', shape_type: 202, x: 50, y: 50, w: 495, h: 740, text: { margins: [3, 3, 3, 3], valign: 'top', columns: 1, column_gap: 0, story: 0, paras: [{ align: 'left', left: 0, right: 0, first: 0, before: 0, after: 0, spacing: 1, runs: [{ text: long, font: 'Calibri', size: 14, color: '#000000' }] }] } });
    T.rerender(0);
    const tall = () => { const f = T.sheets()[0].el.querySelector('[data-seq="1000"] .op-flow'); return f.scrollHeight; };
    const h0 = tall();
    T.insertPart('b-double'); await wait(120);
    check('a border round the page leaves the text alone', Math.abs(tall() - h0) < 2, [h0, tall()]);

    // ---- clicks go through the border
    const sheet = () => T.sheets()[0].el, k = () => sheet().getBoundingClientRect().width / doc.width;
    const at = (x, y) => { const r = sheet().getBoundingClientRect(); return [r.left + x * k(), r.top + y * k()]; };
    const under = (x, y) => { const e = document.elementFromPoint(...at(x, y)), o = e && e.closest('.op-shape'); let top = null; for (let n = o; n; n = n.parentElement) if (n.opShape) top = n.opShape; return top; };
    const press = (x, y) => { const [cx, cy] = at(x, y), e = document.elementFromPoint(cx, cy), o = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, buttons: 1, pointerId: 1 }; e.dispatchEvent(new PointerEvent('pointerdown', o)); e.dispatchEvent(new MouseEvent('mousedown', o)); e.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); window.dispatchEvent(new MouseEvent('mouseup', { ...o, buttons: 0 })); document.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); };
    const border = doc.pages[0].shapes[1];
    T.select(0, null);
    check('inside the border, a click finds the text', under(200, 100) && under(200, 100).seq === 1000);
    check('...and on its line, the border', under(200, 21) === border);
    press(200, 100); await wait(60);
    check('...so the text box is selected', T.selection() && T.selection().shape.seq === 1000, T.selection() && T.selection().shape.kind);
    T.select(0, null); press(200, 21); await wait(60);
    check('...or the border', T.selection() && T.selection().shape === border);
    T.select(0, border); $("del").click(); await wait(80);
    doc.pages[0].shapes = doc.pages[0].shapes.filter((x) => x.seq === 1000);
    doc.pages[0].shapes[0].h = 150; T.rerender(0);
    // an outline on its own, with nothing under it, is still picked up by its middle
    doc.pages[0].shapes.push({ seq: 1001, kind: 'shape', shape_type: 1, x: 100, y: 220, w: 200, h: 100, line: { color: '#000000', width: 1 } }); T.rerender(0);
    T.select(0, null); press(200, 270); await wait(60);
    check('an outline with nothing under it is still selected by its middle', T.selection() && T.selection().shape.seq === 1001);
    doc.pages[0].shapes[0].h = 740; T.rerender(0);
    T.select(0, null);
    T.insertPart('q-lines'); await wait(200);
    check('text makes way for a quotation', tall() > h0 + 20 && T.selection().shape.kind === 'group', [h0, tall()]);
    send({ cmd: 'savePng', data: await T.pagePng(0, 60), name: 'p', path: OPENPUB_OUT + 'parts/_wrap.png' });
    const ph = (await T.checkPublication()).filter((f) => f.what === 'Placeholder text');
    check('its example words are found by Check the publication', ph.length >= 1, ph);
    await wait(300);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  send({ cmd: 'dirty', value: false });
  send({ cmd: 'quit' });
})();
