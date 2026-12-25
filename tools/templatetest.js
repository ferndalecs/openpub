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
    // ---- staff: saving a publication as a template (0.3.70)
    [...document.querySelectorAll('#filenav button')].find((b) => /^Info/.test(b.textContent.trim())).click();
    await waitFor(() => !$('tplwherebox').hidden, 4000);
    check('File > Info offers "everybody at school" to someone who may save into the folder, but "me only" is chosen', !$('tplwherebox').hidden && $('tplwhere').value === 'own' && [...$('tplwhere').options].map((o) => o.value).join() === 'own,school', $('tplwhere').value);
    $('tplwhere').value = 'school';
    check('...and the name of the publication is filled in', $('tplname').value === before.replace(/\.[a-z]+$/i, ''), $('tplname').value);
    $('tplname').value = 'School newsletter';
    $('tplsavebtn').click();
    await wait(600);
    check('a name that is taken is not replaced at the first click', /already a template called "School newsletter"/.test($('tplsaved').textContent) && T.doc().name === before, $('tplsaved').textContent);
    $('tplname').value = 'Lab report: Year 8?';
    $('tplsavebtn').click();
    const saved = await waitFor(async () => false, 1) || await (async () => { for (let i = 0; i < 80; i++) { const l = await (await fetch('templates.json?v=' + Date.now())).json(); if (l.some((t) => t.name === 'Lab report Year 8')) return true; await wait(100); } return false; })();
    check('a new name is saved into the folder, as a file name Windows allows', saved);
    await wait(500);
    [...document.querySelectorAll('#filenav button')].find((b) => /^New/.test(b.textContent.trim())).click();
    await waitFor(() => document.querySelectorAll('#schoolcards .card').length === 2, 4000);
    check('...and is listed under "From your school" at once', [...document.querySelectorAll('#schoolcards .card b')].map((b) => b.textContent).join() === 'Lab report Year 8,School newsletter', [...document.querySelectorAll('#schoolcards .card b')].map((b) => b.textContent));
    document.querySelectorAll('#schoolcards .card')[1].click();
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
