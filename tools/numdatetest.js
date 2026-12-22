// Automated check of page-number styles, starting numbers and dates (0.3.74), run inside a debug
// build on a file Publisher made (tools\makeprobe13.ps1: pages numbered VII, VIII, IX):
//   tools\runtest.ps1 -File samples\probe\probe-number-uroman7.pub -Script tools\numdatetest.js
// Saves out/numdate.docx, which the runner looks into (tools/docx-inside.py numbers).
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test, P = OpenPub;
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
    const D = T.doc(), N = D.pages.length;
    const foot = (i) => D.pages[i].shapes.find((s) => s.text && s.text.paras.some((p) => p.runs.some((r) => r.field === 'page')));
    const seen = (i, s) => { const e = T.shapeEl(i, s); return e ? e.textContent.replace(/[\u00ad\u200b\u2060\ufeff]/g, '').trim() : null; };
    const numbers = async () => { const out = []; for (let i = 0; i < N; i++) { T.goTo(i); await wait(200); out.push(seen(i, foot(i)).replace(/^Footer words\s*/, '')); } T.goTo(0); await wait(150); return out.join(); };

    // ---- page numbers
    check('the style and first number are read from the Publisher file', D.number_format === 'I' && D.number_start === 7, [D.number_format, D.number_start]);
    let n = await numbers();
    check('...and the pages are numbered VII, VIII, IX as in Publisher', n === 'VII,VIII,IX', n);
    T.showTab('insert');
    $('pnbtn').click(); await wait(150);
    check('the Page number menu shows the style and the first number', document.querySelector('#pnpop [data-pf=I]').getAttribute('aria-pressed') === 'true' && $('pnstart').value === '7');
    const r = $('pnpop').getBoundingClientRect();
    check('...and fits in the window', r.bottom <= innerHeight && r.right <= innerWidth, [r.bottom, innerHeight]);
    document.querySelector('#pnpop [data-pf=a]').click(); await wait(200);
    check('choosing a style keeps the menu open and marks it', !$('pnpop').hidden && document.querySelector('#pnpop [data-pf=a]').getAttribute('aria-pressed') === 'true' && D.number_format === 'a');
    $('pnstart').value = '3';
    $('pnstart').dispatchEvent(new Event('change', { bubbles: true })); await wait(200);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    n = await numbers();
    check('a, b, c from the third: c, d, e', n === 'c,d,e', n);
    check('a first number that makes no sense is refused', !T.setNumberStyle({ start: 0 }) && !T.setNumberStyle({ start: NaN }) && !T.setNumberStyle({ format: 'x' }) && D.number_start === 3);
    T.send({ cmd: 'docx', doc: OpenPubApp.docJson(), path: OPENPUB_OUT + 'numdate.docx' });
    await wait(1500);
    T.undo(); T.undo();
    n = await numbers();
    check('undo puts VII back', n === 'VII,VIII,IX', n);
    check('numbers in each style', ['1', 'i', 'I', 'a', 'A'].map((f) => P.pageText({ number_format: f === '1' ? undefined : f }, 28)).join() === '28,xxviii,XXVIII,bb,BB');

    // ---- dates
    const at = new Date(2026, 2, 4, 15, 7, 9);
    const t = (f, l) => P.dateText(f, l, at);
    check('date formats', t('dddd, d MMMM yyyy', 0x809) === 'Wednesday, 4 March 2026' && t('dd/MM/yy', 0x809) === '04/03/26' && t('ddd d MMM', 0x809) === 'Wed 4 Mar' && t('HH:mm', 0x809) === '15:07' && t('h:mm tt', 0x809) === '3:07 pm', [t('dddd, d MMMM yyyy', 0x809), t('ddd d MMM', 0x809), t('h:mm tt', 0x809)]);
    check('...in the language of the text', t('dddd, d MMMM yyyy', 0x452) === 'Dydd Mercher, 4 Mawrth 2026' && /^mercredi, 4 mars 2026$/.test(t('dddd, d MMMM yyyy', 0x40c)), [t('dddd, d MMMM yyyy', 0x452), t('dddd, d MMMM yyyy', 0x40c)]);
    check('...a pattern can\'t bring anything else in', !P.DATE_FIELD.test('date:<img src=x>') && !P.DATE_FIELD.test('date:"d"') && P.DATE_FIELD.test('date:d MMM'));
    const last = () => D.pages[0].shapes[D.pages[0].shapes.length - 1];
    T.addText(); document.execCommand('insertText', false, 'Printed on ');
    $('dtbtn').click(); await wait(150);
    const items = [...document.querySelectorAll('#dtlist button')];
    const today = P.dateText('dddd, d MMMM yyyy', 0x809);
    check('Insert > Date & time lists formats showing today, updating by itself unless unticked', !$('dtpop').hidden && items.length === 10 && items[0].textContent === today && $('dtauto').checked && T.state().editing, items.map((b) => b.textContent));
    items[0].click(); await wait(150);
    document.execCommand('insertText', false, ' at school');
    T.commitEdit(); await wait(200);
    const box = last(), runs = () => box.text.paras[0].runs.map((x) => (x.field ? `[${x.field}]` : x.text)).join('');
    check('it goes where the cursor is, as a date that updates', runs() === 'Printed on [date:dddd, d MMMM yyyy] at school' && seen(0, box) === `Printed on ${today} at school`, [runs(), seen(0, box)]);
    T.startEdit(0, box, T.shapeEl(0, box).querySelector('.op-flow'), null, { a: { p: 0, o: 1e9 }, b: { p: 0, o: 1e9 } });
    document.execCommand('insertText', false, '!');
    T.commitEdit(); await wait(200);
    check('typing round it leaves it whole', runs() === 'Printed on [date:dddd, d MMMM yyyy] at school!', runs());
    T.select(0, box);
    T.insertDate('d MMMM yyyy', false); await wait(200);
    const words = P.dateText('d MMMM yyyy', 0x809);
    check('unticked, the date is put in as words, at the end of a selected box', runs().endsWith(' at school!' + words) && box.text.paras[0].runs.filter((x) => x.field).length === 1, runs());
    check('the Objects list and the check see the date, not a mark', T.objName(box).includes('Printed on ' + today.slice(0, 8)), T.objName(box));
    T.select(0, null);
    T.editHeaderFooter('header'); await wait(250);
    $('mdate').click(); await wait(200);
    $('mastershut').click(); await wait(400);
    check('Insert date in the master page\'s bar dates every page', D.pages.every((p) => p.shapes.some((s) => s.role === 'header' && s.text.paras.some((q) => q.runs.some((x) => x.field === 'date:dddd, d MMMM yyyy')))));
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
