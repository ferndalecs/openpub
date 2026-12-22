// Automated check of master pages by page (0.3.79), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\mastertest.js
//   - pages from before 0.3.79 are given master pages by what they share;
//   - "Different first page" gives page 1 a master page of its own, with its own header, and
//     takes it back; a page added after page 1 is like the pages that follow;
//   - a new master page, None, one for all pages; a master page no page uses keeps its things;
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

(async () => {
  try {
    await wait(1200);
    T.addPage(); await wait(200);
    T.addPage(); await wait(200);
    const pages = () => T.doc().pages, N = pages().length;
    // as an older file has them: no word of master pages, nothing shared
    pages().forEach((p) => { p.shapes = p.shapes.filter((s) => !s.from_master); delete p.master; });
    delete T.doc().masters;
    T.goTo(0); await wait(300);
    const words = (i, r) => pages()[i].shapes.filter((s) => s.role === r).map((s) => s.text.paras.flatMap((p) => p.runs).map((x) => (x.field === 'page' ? '#' : x.text)).join('')).join('|');
    const type = async (id, t) => { $(id).click(); await wait(350); document.execCommand('selectAll'); document.execCommand('insertText', false, t); await wait(100); $('mastershut').click(); await wait(350); };
    const menu = async (sel) => { T.showTab('page'); await wait(100); $('mastersbtn').click(); await wait(150); if (sel) { document.querySelector(sel).click(); await wait(350); } };
    check('pages of an older file with nothing shared use one master page', new Set(pages().map((p, i) => T.masterOf(i))).size === 1 && T.masterOf(0) > 0 && T.masterList()[0].name === 'Master Page A', T.masterList());

    T.addShape({ kind: 'shape', shape_type: 1, x: 5, y: 300, w: 20, h: 20, fill: { color: '#ff0000' } });
    $('mastermode').click(); await wait(300);
    T.addShape({ kind: 'shape', shape_type: 1, x: 5, y: 400, w: 20, h: 20, fill: { color: '#00ff00' } });
    await wait(200);
    $('mastershut').click(); await wait(300);
    await type('addheader', 'School news');
    check('a header on every page', pages().every((p, i) => words(i, 'header') === 'School news') && pages().every((p) => p.shapes.filter((s) => s.from_master).length === 2));

    // ---- a different first page
    const own = pages()[0].shapes.filter((s) => !s.from_master).length;
    await menu('#masterfirst');
    check('"Different first page": page 1 loses the header and keeps the rest', words(0, 'header') === '' && pages()[0].shapes.filter((s) => s.from_master).length === 1 && pages()[0].shapes.filter((s) => !s.from_master).length === own && words(1, 'header') === 'School news' && T.firstIsDifferent());
    T.goTo(0); await wait(300);
    await type('addheader', 'Welcome');
    check('...a header typed on page 1 is on page 1 only', words(0, 'header') === 'Welcome' && pages().slice(1).every((p, i) => words(i + 1, 'header') === 'School news'), pages().map((p, i) => words(i, 'header')));
    T.goTo(2); await wait(300);
    await type('addheader', 'News');
    check('...and one changed on another page is on all but page 1', words(0, 'header') === 'Welcome' && pages().slice(1).every((p, i) => words(i + 1, 'header') === 'News'), pages().map((p, i) => words(i, 'header')));
    $('mastermode').click(); await wait(300);
    check('...the yellow bar says so', $('mfirst').checked && /page/i.test($('masterinfo').textContent) && $('masterinfo').textContent.includes(String(N - 1)), $('masterinfo').textContent);
    $('mastershut').click(); await wait(300);
    T.goTo(0); await wait(200);
    T.addPage(); await wait(300);
    check('a page added after page 1 is like the following ones', words(1, 'header') === 'News' && T.masterOf(1) === T.masterOf(2));
    T.undo(); await wait(300);
    await menu();
    const rows = [...document.querySelectorAll('#masterlist button')].map((b) => [b.firstChild.textContent, b.querySelector('.note') ? b.querySelector('.note').textContent : '', b.getAttribute('aria-checked')]);
    check('the menu lists both, with their pages, and None', rows.length === 3 && rows[1][0] === 'First page' && rows[1][1] === 'page 1' && rows[0][1] === 'pages 2\u2013' + N && rows[2][0] === 'None' && $('masterfirst').getAttribute('aria-checked') === 'true', rows);
    $('masterfirst').click(); await wait(350);
    check('unticked, page 1 is like the others again', words(0, 'header') === 'News' && !T.firstIsDifferent());
    await menu('#masterfirst');
    check('...and ticked again, its own header is back', words(0, 'header') === 'Welcome' && T.firstIsDifferent(), words(0, 'header'));
    // saved and opened: the master pages are in the file
    const back = JSON.parse(OpenPubApp.docJson());
    check('it is kept in the publication', back.pages[0].master > 0 && back.pages[0].master !== back.pages[1].master && back.masters.some((m) => m.name === 'First page'));

    // ---- none, new, all
    T.goTo(N - 1); await wait(300);
    const L = N - 1, was = T.masterOf(L);
    await menu('#masterlist [data-master="0"]');
    check('None: nothing from a master page on this page', T.masterOf(L) === 0 && !pages()[L].shapes.some((s) => s.from_master) && words(1, 'header') === 'News');
    $('mastermode').click(); await wait(300);
    check('...opening the master page goes to a page that uses one', T.state().masterMode && T.masterOf(T.current ? T.current() : 0) > 0);
    $('mastershut').click(); await wait(300);
    T.undo(); await wait(300);
    check('...undo', T.masterOf(L) === was && words(L, 'header') === 'News');
    T.goTo(L); await wait(300);
    await menu('#masternew');
    check('New master page: a blank one for this page, open to work on', T.state().masterMode && T.masterOf(L) !== was && !pages()[L].shapes.some((s) => s.from_master) && T.masterList().length === 3, T.masterList());
    T.addShape({ kind: 'shape', shape_type: 1, x: 50, y: 500, w: 20, h: 20, fill: { color: '#0000ff' } }); await wait(200);
    $('mastershut').click(); await wait(300);
    const nw = T.masterOf(L);
    check('...what is put on it is on its page only', pages()[L].shapes.filter((s) => s.from_master).length === 1 && words(1, 'header') === 'News');
    T.applyMaster([L], was);
    check('...and it is kept while no page uses it', T.masterItems(nw).length === 1 && T.masterList().find((m) => m.id === nw).pages.length === 0 && words(L, 'header') === 'News');
    T.applyMaster([L], nw);
    T.goTo(L); await wait(300);
    await menu('#masterall');
    check('"Use this one for all pages"', pages().every((p, i) => T.masterOf(i) === nw && p.shapes.filter((s) => s.from_master).length === 1) && T.masterItems(was).length === 2, T.masterList());
    T.undo(); await wait(300);
    check('...undo', words(1, 'header') === 'News' && words(0, 'header') === 'Welcome');
    T.goTo(L); await wait(200);
    T.deletePage(); await wait(300);
    check('deleting the only page of a master page keeps the master page', pages().length === N - 1 && T.masterItems(nw).length === 1);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
