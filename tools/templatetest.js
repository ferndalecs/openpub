// Automated check of the school's template folder (0.3.67), run inside a debug build with
// OPENPUB_TEMPLATES naming a folder (tools\suites.ps1 makes one: "School newsletter.opub", a
// folder "Old" with another publication in it, and a text file):
//   - File > New lists the folder's publications under "From your school" - not what is in
//     folders inside it, nor other files;
//   - choosing one opens an untitled copy: its name, no file to save over, nothing in Recent;
//   - the page can't open any other file that way.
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
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(60); } return false; };

(async () => {
  try {
    await wait(1500);
    const before = T.doc().name, pagesBefore = T.doc().pages.length;
    $('filebtn').click();
    await wait(300);
    [...document.querySelectorAll('#filenav button')].find((b) => /^New/.test(b.textContent.trim())).click();
    await waitFor(() => !$('schoolbox').hidden, 4000);
    const cards = [...document.querySelectorAll('#schoolcards .card')];
    check('File > New has "From your school" with the folder\'s publication', !$('schoolbox').hidden && cards.length === 1 && cards[0].querySelector('b').textContent === 'School newsletter', cards.map((c) => c.textContent));
    check('...and not what is in a folder inside it, nor other files', !cards.some((c) => /Last year|notes/.test(c.textContent)));
    check('...the ready-made designs are still there', document.querySelectorAll('#tplcards .card').length >= 5);
    // a file that isn't in the folder can't be opened this way
    const list = await (await fetch('templates.json?v=' + Date.now())).json();
    T.send({ cmd: 'openTemplate', path: list[0].path.replace(/School newsletter\.opub$/, 'Old\\Last year.opub') });
    T.send({ cmd: 'openTemplate', path: 'C:\\Windows\\win.ini' });
    await wait(900);
    check('the page can\'t open a file outside the folder that way', T.doc().name === before && T.doc().pages.length === pagesBefore, T.doc().name);
    cards[0].click();
    check('choosing the template opens it', await waitFor(() => T.doc() && T.doc().name === 'School newsletter', 15000), T.doc() && T.doc().name);
    await wait(600);
    check('...as an untitled copy: it has no file to save over', !T.doc().path && T.doc().pages.length >= 1 && T.state().dirty === false, [T.doc().path, T.doc().pages.length]);
    check('...shown by its name', /School newsletter/.test($('docname').textContent) && !/\.opub/.test($('docname').textContent), $('docname').textContent);
    const recent = await (await fetch('recent.json?v=' + Date.now())).json();
    check('...and the template is not listed under recent files', !recent.some((f) => /school-templates/.test(f.path)), recent.map((f) => f.path).slice(0, 3));
    check('its pages are drawn', await waitFor(() => !!document.querySelector('#pages .op-page .op-shape'), 8000));
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
