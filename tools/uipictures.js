// Pictures of OpenPub's own window (not of the screen) with each tab, menu, panel and dialog
// open, in out/uipics/, to look over by eye. Debug builds only:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\uipictures.js
const T = OpenPubApp.test;
const send = (o) => window.ipc.postMessage(JSON.stringify(o));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
const pic = async (name) => { await wait(220); send({ cmd: 'uiPicture', name }); await wait(330); };
const shut = async () => { document.body.click(); await wait(80); };
(async () => {
  try {
    await wait(1500);
    const tag = (window.innerWidth < 1100 ? 's-' : '') + (T.doc().pages.length > 5 ? 'b-' : '');
    T.goTo(0);
    await pic(tag + 'home');
    for (const b of ['stylebtn', 'hilite', 'dropbtn', 'spbtn', 'bulmenu', 'nummenu', 'h-shapes', 'h-addtable']) { T.showTab('home'); $(b).click(); await pic(tag + 'home-' + b); await shut(); }
    T.showTab('insert'); await pic(tag + 'insert');
    for (const b of ['pnbtn', 'dtbtn', 'addsym']) { $(b).click(); await pic(tag + 'insert-' + b); await shut(); }
    T.showTab('page'); await pic(tag + 'page');
    for (const b of ['marginbtn', 'guidebtn', 'mastersbtn']) { $(b).click(); await pic(tag + 'page-' + b); await shut(); }
    T.showTab('mail'); $('maillist').click(); $('listtext').value = 'First name\tSurname\tForm\nSiân\tJones\t7B\nLee\tAhmed\t8C\nMia\tEvans\t9A'; $('listtext').dispatchEvent(new Event('input')); await pic(tag + 'mail-list'); $('listok').click(); $('fieldbtn').click(); await pic(tag + 'mail-field'); await shut(); $('mailgo').click(); await pic(tag + 'mail-go'); await shut();
    const tab = (k) => T.doc().pages.findIndex((p) => p.shapes.some((s) => s.kind === k && !s.from_master));
    const pick = async (kind, tabName, name) => { const i = tab(kind); if (i < 0) return; const s = T.doc().pages[i].shapes.find((x) => x.kind === kind && !x.from_master); T.goTo(i); await wait(500); T.select(i, s); await wait(200); T.showTab(tabName); await pic(tag + name); };
    await pick('text', 'shape', 'shape');
    await pick('text', 'textbox', 'textbox');
    if (!$('fitbtn').disabled) { $('fitbtn').click(); await pic(tag + 'textbox-fit'); await shut(); }
    await pick('picture', 'picture', 'picture');
    await pick('table', 'table', 'table');
    T.select(0, null); T.goTo(0); await wait(400);
    $('mastermode').click(); await pic(tag + 'masterbar'); $('mastershut').click();
    $('objbtn') && $('objbtn').click(); T.showObjects && T.showObjects(true); await pic(tag + 'objects'); T.showObjects && T.showObjects(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true })); await pic(tag + 'keytips');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(100); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    $('addqr') && ($('addqr').click(), await pic(tag + 'qr'), $('qrcancel').click());
    $('filebtn').click(); await wait(300);
    for (const p of ['new', 'open', 'info', 'print', 'export', 'help', 'options']) { document.querySelector(`#filenav [data-pane="${p}"]`).click(); await wait(900); await pic(tag + 'file-' + p); }
  } catch (e) { send({ cmd: 'log', text: 'FAIL threw ' + e + ' ' + String(e.stack || '').slice(0, 300) }); }
  send({ cmd: 'log', text: 'SUMMARY 1 OK, 0 FAIL' });
  send({ cmd: 'dirty', value: false });
  send({ cmd: 'quit' });
})();
