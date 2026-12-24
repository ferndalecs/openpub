// Recovery test, part 5 (run by tools/rectest.ps1 after another crash, with OPENPUB_TEST_ASK): the
// question comes from the program before the page has loaded, and has to be there all the same.
const T = OpenPubApp.test, $ = (id) => document.getElementById(id);
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
const allText = () => JSON.stringify(T.doc().pages);
(async () => {
  try {
    for (let i = 0; i < 40 && $('ask').hidden; i++) await wait(100);
    await wait(800);
    check('the copy is offered in the page', !$('ask').hidden && /Recover the changes to .*rectest/.test($('askq').textContent), $('askq').textContent);
    check('with the keyboard on Recover', document.activeElement === $('asksave') && $('asksave').textContent === 'Recover', document.activeElement && document.activeElement.id);
    check('the file itself is open behind it', !allText().includes('RECOVER-ME'));
    $('asksave').click();
    for (let i = 0; i < 40 && !allText().includes('RECOVER-ME'); i++) await wait(100);
    check('Recover brings the changes back', $('ask').hidden && allText().includes('RECOVER-ME LIVE') && T.state().dirty);
  } catch (e) { check('no error', false, String(e)); }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
