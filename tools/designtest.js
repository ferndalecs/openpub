// Automated check of the ready-made designs (File > New), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\designtest.js
// Every design is laid out and looked at as Check the publication would: all its text fits,
// nothing is off the page, and the words left to replace are found as placeholders. Saves a
// picture of every page in out/designs/. Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test, D = OpenPubDesigns;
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
    await wait(1000);
    // ---- File > New
    $('filebtn').click(); await wait(150);
    [...document.querySelectorAll('#filenav button')].find((b) => /^New/.test(b.textContent.trim())).click();
    const ids = T.DESIGN_GROUPS.flatMap(([, l]) => l);
    for (let i = 0; i < 60 && document.querySelectorAll('#tplcards .op-page').length < ids.length; i++) await wait(100);
    const cards = [...document.querySelectorAll('#tplcards .card')];
    check('File > New has every design, in three groups', document.querySelectorAll('#tplcards h3').length === 3 && cards.length === ids.length && new Set(ids).size === ids.length && ids.length === Object.keys(T.TEMPLATES).length && ids.length >= 24, [cards.length, ids.length]);
    const dull = cards.filter((c) => { const m = c.querySelector('.mini').getBoundingClientRect(); return !c.querySelector('.op-page .op-shape') || m.width < 50 || m.width > 170; }).map((c) => c.dataset.design);
    check('...each card with a small picture of the design', !dull.length, dull);
    $('fileback').click(); await wait(200);

    // ---- each design
    for (const id of ids) {
      T.tryDesign(id);
      await wait(60);
      const doc = T.doc(), t = T.TEMPLATES[id], found = await T.checkPublication();
      const bad = found.filter((f) => f.what !== 'Placeholder text' && f.what !== 'Empty picture frame').map((f) => f.what + ': ' + f.detail);
      const n = doc.pages.reduce((a, p) => a + p.shapes.length, 0);
      const seqs = doc.pages.flatMap((p) => p.shapes.map((s) => s.seq));
      const fonts = [...new Set(doc.pages.flatMap((p) => p.shapes).flatMap((s) => (s.text ? s.text.paras : []).flatMap((p) => p.runs.map((r) => r.font))))].filter((f) => !T.commonFont(f));
      check(`${t.name}: all its text fits and nothing is off the page`, n > 3 && !bad.length && !fonts.length && new Set(seqs).size === seqs.length && Math.abs(doc.width - t.w) < 0.01, bad.slice(0, 4).concat(fonts));
      if (found.length === bad.length) check(`${t.name}: Check finds the words to replace`, false);
      const wrong = found.filter((f) => f.what === 'Placeholder text' && D.fixed.has(f.detail.replace(/^"|" – .*$/g, '')));
      if (wrong.length) check(`${t.name}: its own words aren't taken for placeholders`, false, wrong.map((f) => f.detail));
      for (let i = 0; i < doc.pages.length; i++) T.send({ cmd: 'savePng', data: await T.pagePng(i, 60), name: 'd', path: OPENPUB_OUT + `designs/${id}-${i + 1}.png` });
    }
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
