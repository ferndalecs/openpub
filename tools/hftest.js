// Automated check of Insert > Header, Footer and Page number, as in Publisher (0.3.71), run
// inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\hftest.js
//   - Header opens the master page with the cursor in a box where Publisher puts it
//     (tools/makeprobe12.ps1); Tab goes to the centre and the right; every page gets the words;
//     closing the master page with nothing typed leaves no trace;
//   - Page number puts the number at the top or foot, left, centre or right, of every page,
//     beside what is there; another place moves it; it can be left off the first page;
//   - undo takes each back. Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  try {
    await wait(1200);
    // a third page, and nothing on the master page to begin with
    T.addPage();
    await wait(300);
    const pages = () => T.doc().pages, W = T.doc().width, H = T.doc().height, N = pages().length;
    pages().forEach((p) => { p.shapes = p.shapes.filter((s) => !s.from_master); });
    T.clean();
    T.goTo(0);
    await wait(400);
    const role = (i, r) => pages()[i].shapes.filter((s) => s.role === r);
    const words = (s) => (s ? s.text.paras.flatMap((p) => p.runs).map((r) => (r.field === 'page' ? '#' : r.text)).join('') : null);
    const seen = (el) => (el ? el.textContent.replace(/[\u00ad\u200b\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim() : null);
    const all = (f) => pages().every((p, i) => f(i));
    const undo0 = T.state().undo;

    // ---- Header: the master page, the cursor in the box
    T.showTab('insert');
    await wait(150);
    check('Insert has Page number, Header and Footer', ['pnbtn', 'addheader', 'addfooter'].every((id) => $(id) && $(id).closest('#p-insert')) && !$('addhf') && !$('hfask'));
    $('addheader').click();
    await wait(300);
    let h = role(0, 'header')[0];
    check('Header opens the master page with the cursor in the header', T.state().masterMode && T.state().editing && !$('masterbar').hidden && !!h && document.activeElement.closest('.op-shape').opShape === h);
    check('...a box where Publisher puts it', !!h && near(h.x, 36, 0.01) && near(h.y, 14.4, 0.01) && near(h.w, W - 72, 0.01) && near(h.h, 21.6, 0.01) && h.text.paras[0].runs[0].size === 10, h && [h.x, h.y, h.w, h.h]);
    const tb = h && h.text.paras[0].tabs;
    check('...with a centre stop and a right stop', !!tb && tb.length === 2 && tb[0].align === 'center' && near(tb[0].pos, (W - 77.76) / 2, 0.01) && tb[1].align === 'right' && near(tb[1].pos, W - 78.76, 0.01), tb);
    $('mastershut').click();
    await wait(300);
    check('closed with nothing typed, it leaves no trace', !T.state().masterMode && all((i) => !role(i, 'header').length) && T.state().undo === undo0 && !T.state().dirty, [T.state().undo, undo0, T.state().dirty]);

    $('addheader').click();
    await wait(300);
    document.execCommand('insertText', false, 'Year 8');
    const tab = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    tab();
    document.execCommand('insertText', false, 'Science');
    tab();
    document.execCommand('insertText', false, 'Hillside');
    await wait(150);
    $('mfooter').click();
    await wait(400);
    check('Footer in the bar goes from the header to the footer', T.state().masterMode && T.state().editing && role(0, 'footer').length === 1 && document.activeElement.closest('.op-shape').opShape === role(0, 'footer')[0]);
    const f0 = role(0, 'footer')[0];
    check('...the footer is where Publisher puts it', !!f0 && near(f0.y, H - 36, 0.01) && near(f0.h, 21.6, 0.01), f0 && f0.y);
    document.execCommand('insertText', false, 'Page ');
    $('mnumber').click();
    await wait(200);
    $('mastershut').click();
    await wait(500);
    check('the header typed is on every page', all((i) => role(i, 'header').length === 1 && words(role(i, 'header')[0]) === 'Year 8\tScience\tHillside' && role(i, 'header')[0].from_master), pages().map((p, i) => words(role(i, 'header')[0])));
    check('...and the footer, with the page number put where the cursor was', all((i) => words(role(i, 'footer')[0]) === 'Page #'), pages().map((p, i) => words(role(i, 'footer')[0])));
    // where the words are across the page
    const at = (i, r, w) => {
      const el = T.shapeEl(i, role(i, r)[0]), sp = [...el.querySelectorAll('span')].find((x) => x.childNodes.length === 1 && x.firstChild.nodeType === 3 && x.textContent.replace(/\u00ad/g, '').includes(w));
      const a = sp.getBoundingClientRect(), p = el.closest('.op-page').getBoundingClientRect(), k = p.width / W;
      return [(a.left - p.left) / k, (a.right - p.left) / k];
    };
    const mid = at(0, 'header', 'Science'), right = at(0, 'header', 'Hillside');
    check('Tab put the words in the middle and on the right', near((mid[0] + mid[1]) / 2, W / 2, 1) && near(right[1], W - 36 - 2.88 - 1, 1), [mid, right]);

    // ---- Page number, by place
    const pick = async (sel) => { $('pnbtn').click(); await wait(100); document.querySelector('#pnpop ' + sel).click(); await wait(400); };
    $('pnbtn').click();
    await wait(100);
    const items = [...document.querySelectorAll('#pnpop button')].map((b) => b.textContent);
    check('the Page number menu has Publisher\'s places', !$('pnpop').hidden && ['Insert in current text box', 'Top left', 'Top centre', 'Top right', 'Bottom left', 'Bottom centre', 'Bottom right', 'Show page number on first page'].every((t) => items.includes(t)), items);
    check('...with the place it is at marked, and nothing to insert it in', document.querySelector('#pnpop [data-pn=bl]').getAttribute('aria-pressed') === 'true' && $('pnhere').disabled && $('pnfirst').getAttribute('aria-checked') === 'true');
    document.querySelector('#pnpop [data-pn=br]').click();
    await wait(400);
    check('Bottom right moves the number there, and leaves the words', all((i) => words(role(i, 'footer')[0]) === 'Page\t\t#') && !T.state().masterMode, words(role(0, 'footer')[0]));
    await pick('[data-pn=tr]');
    check('Top right puts it after what is on the right of the header', all((i) => words(role(i, 'header')[0]) === 'Year 8\tScience\tHillside #' && words(role(i, 'footer')[0]) === 'Page'), [words(role(0, 'header')[0]), words(role(0, 'footer')[0])]);
    const shown = [];
    for (let i = 0; i < N; i++) { T.goTo(i); await wait(250); shown.push(seen(T.shapeEl(i, role(i, 'header')[0]))); }
    check('each page shows its own number', shown.every((t, i) => t.endsWith('Hillside ' + (i + 1))), shown);
    T.goTo(0);
    await wait(250);

    // ---- not on the first page
    await pick('#pnfirst');
    check('"Show page number on first page" unticked: gone from the first page only', T.doc().hide_first_number === true && seen(T.shapeEl(0, role(0, 'header')[0])).endsWith('Hillside') && seen(T.shapeEl(1, role(1, 'header')[0])).endsWith('Hillside 2'), [seen(T.shapeEl(0, role(0, 'header')[0])), seen(T.shapeEl(1, role(1, 'header')[0]))]);
    $('addheader').click();
    await wait(300);
    check('...it still shows while the header is edited, and typing keeps it', seen(T.shapeEl(0, role(0, 'header')[0])).endsWith('Hillside 1'), seen(T.shapeEl(0, role(0, 'header')[0])));
    document.execCommand('insertText', false, '!');
    $('mastershut').click();
    await wait(400);
    check('...', all((i) => words(role(i, 'header')[0]) === 'Year 8\tScience\tHillside #!') && seen(T.shapeEl(0, role(0, 'header')[0])).endsWith('Hillside !'), words(role(0, 'header')[0]));
    T.undo();
    T.undo();
    await wait(400);
    check('undo ticks it again', !T.doc().hide_first_number && seen(T.shapeEl(0, role(0, 'header')[0])).endsWith('Hillside 1'), seen(T.shapeEl(0, role(0, 'header')[0])));

    // ---- taken off; from nothing; a page added later
    await pick('#pnoff');
    check('Remove page numbers leaves the words', T.pageNumberPlace() === null && all((i) => words(role(i, 'header')[0]) === 'Year 8\tScience\tHillside'));
    for (const r of ['addheader', 'addfooter']) { $(r).click(); await wait(250); document.execCommand('selectAll'); document.execCommand('delete'); $('mastershut').click(); await wait(300); }
    check('a header or footer with its words deleted goes', all((i) => !role(i, 'header').length && !role(i, 'footer').length));
    const u = T.state().undo;
    await pick('[data-pn=bc]');
    check('Bottom centre with no footer makes one with just the number, in one undo step', all((i) => words(role(i, 'footer')[0]) === '\t#') && T.state().undo === u + 1, words(role(0, 'footer')[0]));
    const c = at(0, 'footer', '1');
    check('...in the middle of the page', near((c[0] + c[1]) / 2, W / 2, 1), c);
    T.goTo(N - 1);
    await wait(250);
    T.addPage();
    await wait(400);
    check('a page added later is numbered too', pages().length === N + 1 && seen(T.shapeEl(N, role(N, 'footer')[0])) === String(N + 1));
    T.undo();
    T.undo();
    await wait(300);
    check('undo takes the numbers off', all((i) => !role(i, 'footer').length));
    // a header 0.3.68 made: centred, the number after a dash
    pages().forEach((p, i) => { p.shapes.unshift({ kind: 'text', shape_type: 202, seq: 999001, from_master: true, role: 'footer', x: 36, y: H - 30, w: W - 72, h: 18, text: { margins: [2.88, 2.88, 2.88, 2.88], valign: 'bottom', columns: 1, column_gap: 0, story: 0, paras: [{ align: 'center', left: 0, right: 0, first: 0, before: 0, after: 0, spacing: 1, runs: [{ text: 'Hillside  \u2013  ', font: 'Arial', size: 10, color: '#000000' }, { text: '#', field: 'page', font: 'Arial', size: 10, color: '#000000' }] }] } }); });
    T.goTo(0);
    T.setPageNumber('br');
    check('a footer made by an older OpenPub keeps its words in the middle', words(role(0, 'footer')[0]) === '\tHillside\t#' && role(0, 'footer')[0].text.paras[0].align === 'left', words(role(0, 'footer')[0]));
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
