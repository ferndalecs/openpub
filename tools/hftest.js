// Automated check of Insert > Header and footer (0.3.68), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\hftest.js
// One question puts words at the top and the foot of every page, with page numbers:
//   - the boxes are on every page, the header at the top and the footer at the foot, centred;
//   - each page's footer shows its own number; a page added later gets them too;
//   - asking again shows what is there and changes it (never a second header); Remove takes
//     them off; Esc changes nothing; undo puts them back.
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
const key = (k, el) => (el || window).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

(async () => {
  try {
    await wait(1500);
    const pages = () => T.doc().pages;
    const role = (pg, r) => pg.shapes.filter((s) => s.role === r);
    const words = (s) => s.text.paras.flatMap((p) => p.runs).map((r) => (r.field === 'page' ? '<#>' : r.text)).join('');
    const n0 = pages().length, shapes0 = pages().map((p) => p.shapes.length);
    T.showTab('insert');
    await wait(200);
    check('Insert has a Header & footer button', !!$('addhf') && !!$('addhf').offsetParent && !$('addhf').disabled);
    $('addhf').click();
    await wait(200);
    check('it asks for the words at the top and the foot, with nothing there yet', !$('hfask').hidden && $('hfhead').value === '' && $('hffoot').value === '' && !$('hfnum').checked && $('hfdel').hidden && document.activeElement === $('hfhead'));
    key('Escape');
    await wait(200);
    check('Esc changes nothing', $('hfask').hidden && pages().every((p, i) => p.shapes.length === shapes0[i]) && T.state().dirty === false);

    $('addhf').click();
    await wait(200);
    $('hfhead').value = 'Year 8 Science';
    $('hffoot').value = 'Ferndale';
    $('hfnum').checked = true;
    key('Enter', $('hffoot'));
    await wait(700);
    check('Enter puts a header and a footer on every page', $('hfask').hidden && pages().every((p) => role(p, 'header').length === 1 && role(p, 'footer').length === 1), pages().map((p) => [role(p, 'header').length, role(p, 'footer').length]));
    const h = role(pages()[0], 'header')[0], f = role(pages()[0], 'footer')[0];
    check('...the header at the top and the footer at the foot, between the margins, centred', h.y < 36 && f.y + f.h > T.doc().height - 36 && h.x === 36 && Math.abs(h.w - (T.doc().width - 72)) < 0.01 && h.text.paras[0].align === 'center' && f.text.valign === 'bottom', [h.y, f.y, h.x, h.w]);
    check('...with the words asked for, and the page number after the footer\'s', words(h) === 'Year 8 Science' && /^Ferndale\s+\u2013\s+<#>$/.test(words(f)), [words(h), words(f)]);
    check('...as master-page items, the same on every page', pages().every((p) => role(p, 'header')[0].from_master && role(p, 'header')[0].seq === h.seq && role(p, 'footer')[0].seq === f.seq));
    for (let i = 0; i < pages().length; i++) { T.goTo(i); await wait(350); }
    // (what is drawn, without the marks that aren't seen: optional hyphens, zero-width places)
    const seen = (el) => (el ? el.textContent.replace(/[\u00ad\u200b\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim() : null);
    const shown = pages().map((p, i) => seen(T.shapeEl(i, role(p, 'footer')[0])));
    check('each page\'s footer shows its own page number', shown.every((t, i) => new RegExp('Ferndale \u2013 ' + (i + 1) + '$').test(t || '')), shown);
    const topEl = T.shapeEl(0, role(pages()[0], 'header')[0]);
    check('the header is drawn on the page', !!topEl && seen(topEl) === 'Year 8 Science', seen(topEl));

    // ---- asked again: what is there, changed in place
    $('addhf').click();
    await wait(200);
    check('asked again, it shows what is there', $('hfhead').value === 'Year 8 Science' && $('hffoot').value === 'Ferndale' && $('hfnum').checked && !$('hfdel').hidden, [$('hfhead').value, $('hffoot').value, $('hfnum').checked]);
    $('hfhead').value = 'Forces and motion';
    $('hffoot').value = '';
    $('hfok').click();
    await wait(600);
    check('...and changes it: one header still, and a footer with just the number', pages().every((p) => role(p, 'header').length === 1 && words(role(p, 'header')[0]) === 'Forces and motion' && role(p, 'footer').length === 1 && words(role(p, 'footer')[0]) === '<#>'), pages().map((p) => [words(role(p, 'header')[0]), words(role(p, 'footer')[0])]));
    check('...the rest of each page is untouched', pages().every((p, i) => p.shapes.length === shapes0[i] + 2));

    // ---- a page added later
    T.goTo(n0 - 1);
    await wait(300);
    T.addPage();
    await wait(600);
    const added = pages()[pages().length - 1];
    check('a page added later has the header and footer too', pages().length === n0 + 1 && role(added, 'header').length === 1 && role(added, 'footer').length === 1);
    const el = T.shapeEl(pages().length - 1, role(added, 'footer')[0]);
    check('...with its own number', seen(el) === String(n0 + 1), seen(el));

    // ---- Remove, and undo
    T.showTab('insert');
    $('addhf').click();
    await wait(200);
    $('hfdel').click();
    await wait(600);
    check('Remove takes them off every page', pages().every((p) => role(p, 'header').length === 0 && role(p, 'footer').length === 0));
    T.undo();
    await wait(600);
    check('undo puts them back', pages().every((p) => role(p, 'header').length === 1 && role(p, 'footer').length === 1));
    check('the header and footer are kept in the publication', /"role":"header"/.test(OpenPubApp.docJson()) && /"role":"footer"/.test(OpenPubApp.docJson()));
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
