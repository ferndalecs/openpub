// with: realinput.js
// Sections with page numbers of their own (0.3.94), on a Publisher file with four of them
// (tools/makeprobe26.vbs): suites.ps1 sectiontest
const D = () => T.doc(), marks = () => D().pages.map((p, i) => (p.section ? i + 1 + (p.section.format || '1') + (p.section.start || '') : '')).filter(Boolean).join(' ');
const foot = (i) => D().pages[i].shapes.find((s) => s.text && s.text.paras.some((p) => p.runs.some((r) => r.field === 'page')));
const seen = (i) => { const s = foot(i), e = s && T.shapeEl(i, s); return e ? e.textContent.replace(/[\u00ad\u200b\u2060\ufeff]/g, '').replace(/^.*words\s*/, '').trim() : '?'; };
/** What is really drawn on every page. */
const numbers = async () => { const at = page(), out = []; for (let i = 0; i < D().pages.length; i++) { T.goTo(i); await until(() => T.sheets()[i].rendered && seen(i) !== '?', 1500); out.push(seen(i)); } T.goTo(at); await wait(120); return out.join(' '); };
const menu = async () => { if ($('pnpop').hidden) { await tap('pnbtn'); await wait(80); } };
const thumb = (i) => document.querySelectorAll('.thumb')[i];
const right = async (i, words) => { thumb(i).scrollIntoView({ block: 'nearest' }); await wait(80); await click(mid(thumb(i)), { right: true }); const b = [...$('ctxmenu').querySelectorAll('button')].find((x) => x.textContent.startsWith(words)); if (b && !b.disabled) await click(mid(b)); await wait(250); return b; };
const rect = (e) => e.getBoundingClientRect();
suite([
  ['read from the Publisher file', async () => {
    await press('z', CTRL); await wait(300); // (the page the suites start with)
    if (D().pages.length !== 8) { T.goTo(1); T.deletePage(); await wait(300); }
    check('eight pages, sections from pages 3, 6 and 7', D().pages.length === 8 && marks() === '311 61 7A5', marks());
    const n = await numbers(); check('numbered as Publisher prints them', n === 'i ii 1 2 3 4 E F', n);
    check('the page list shows where they start', [...document.querySelectorAll('.thumb')].map((t, i) => (t.classList.contains('section') ? i + 1 : '')).filter(Boolean).join() === '3,6,7' && /^Page 7, numbered E /.test(thumb(6).title), thumb(6).title);
  }],
  ['the Page number menu', async () => {
    T.goTo(3); await wait(200); await menu();
    check('says which pages it is about', $('pnwhich').textContent === 'Numbers on pages 3 to 5' && !$('pnwhich').hidden, $('pnwhich').textContent);
    check('with their style and first number', document.querySelector('#pnpop [data-pf=""]').getAttribute('aria-pressed') === 'true' && $('pnstart').value === '1' && $('pncarry').getAttribute('aria-checked') === 'false', $('pnstart').value);
    const r = rect($('pnpop')); check('fits in the window', r.bottom <= innerHeight && r.right <= innerWidth && r.top >= 0, [r.top, r.bottom, innerHeight]);
    check('every line of it can be clicked', ['pnsection', 'pncarry', 'pnstart', 'pnfirst', 'pnoff'].every((id) => $(id).disabled || reach($(id)) === true), ['pnsection', 'pncarry', 'pnstart', 'pnfirst', 'pnoff'].map((id) => reach($(id))));
    await click(mid(document.querySelector('#pnpop [data-pf="a"]'))); await wait(150);
    await press('Escape'); let n = await numbers(); check('another style changes that section only', n === 'i ii a b c 4 E F', n);
    await menu(); await click(mid($('pncarry'))); await wait(150); check('carrying on: the menu shows the number it comes to', $('pnstart').value === '3' && $('pncarry').getAttribute('aria-checked') === 'true', $('pnstart').value);
    await press('Escape'); n = await numbers(); check('and it counts on from the page before', n === 'i ii c d e 6 E F', n);
    await menu(); await dbl(mid($('pnstart'))); await type('9'); await press('Enter'); await wait(200); await press('Escape');
    n = await numbers(); check('a first number typed in', n === 'i ii i j k 12 E F', n);
    T.goTo(0); await press('z', CTRL); await press('z', CTRL); await press('z', CTRL); await wait(300);
    n = await numbers(); check('three steps to undo', n === 'i ii 1 2 3 4 E F', n);
    T.goTo(0); await wait(150); await menu(); check('page 1 always starts the first section', $('pnsection').disabled && $('pncarry').hidden && $('pnwhich').textContent === 'Numbers on pages 1 to 2'); await press('Escape');
  }],
  ['starting and joining sections', async () => {
    T.goTo(4); await wait(200); await menu(); await click(mid($('pnsection'))); await wait(150);
    check('a new section on page 5: the menu stays, to set its numbers', !$('pnpop').hidden && marks() === '311 51 61 7A5' && $('pnwhich').textContent === 'Numbers on page 5', [marks(), $('pnwhich').textContent]);
    await press('Escape'); let n = await numbers(); check('nothing looks different until they are set', n === 'i ii 1 2 3 4 E F', n);
    T.goTo(4); await wait(150); await menu(); await click(mid($('pnsection'))); await wait(150); await press('Escape'); check('and off again', marks() === '311 61 7A5', marks());
    const b = await right(6, 'Join to the section before'); n = await numbers(); check('right-click in the page list: page 7 joins the section before', !!b && marks() === '311 61' && n === 'i ii 1 2 3 4 5 6', [marks(), n]);
    await right(1, 'Start a new section here'); check('and page 2 starts one', marks() === '2i 311 61' && page() === 1, [marks(), page()]);
    const f = await right(0, 'Start a new section here'); check('not page 1', f && f.disabled); await press('Escape');
    await right(4, 'Page numbers'); check('Page numbers… opens the menu for that page', !$('pnpop').hidden && $('pnwhich').textContent === 'Numbers on pages 3 to 5', $('pnwhich').textContent); await press('Escape');
    T.goTo(0); for (let i = 0; i < 2; i++) { await press('z', CTRL); await wait(200); } check('undone', marks() === '311 61 7A5', marks());
  }],
  ['pages added, copied, moved and deleted', async () => {
    const back = async () => { T.select(page(), null); await press('z', CTRL); await wait(300); check('undone', marks() === '311 61 7A5' && D().pages.length === 8, marks()); };
    T.goTo(2); await wait(150); T.duplicatePage ? T.duplicatePage() : await right(2, 'Duplicate'); await wait(300);
    let n = await numbers(); check('a copy of a section\'s first page is in the section', n === 'i ii 1 2 3 4 5 E F', n); await back();
    await right(2, 'Delete this page'); n = await numbers(); check('its first page deleted, the section starts with the next', n === 'i ii 1 2 3 E F', [n, marks()]); await back();
    await right(5, 'Delete this page'); n = await numbers(); check('a section of one page goes with it', n === 'i ii 1 2 3 E F' && marks() === '311 6A5', [n, marks()]); await back();
    T.goTo(2); T.movePage(2, 7); await wait(300); n = await numbers(); check('its first page moved to the end is numbered there', n === 'i ii 1 2 3 E F G', [n, marks()]); await back();
    T.goTo(0); T.movePage(0, 4); await wait(300); n = await numbers(); check('the first page moved away', n === 'i 1 2 3 4 5 E F', [n, marks()]); await back();
    T.goTo(0); await right(0, 'Delete this page'); await right(0, 'Delete this page'); n = await numbers();
    check('without the first section, the next one\'s numbers are the publication\'s', n === '1 2 3 4 E F' && marks() === '41 5A5' && !D().number_format, [n, marks(), D().number_format]);
    T.select(page(), null); await press('z', CTRL); await wait(250); await press('z', CTRL); await wait(300); n = await numbers(); check('and Undo brings i, ii back', n === 'i ii 1 2 3 4 E F', n);
  }],
  ['the Word document', async () => {
    const own = D().pages[6].shapes.find((s) => s.text && !s.from_master); void own;
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: OPENPUB_OUT + 'sections.docx' }); await wait(1500); check('written', true);
  }],
]);
