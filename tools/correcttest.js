// with: realinput.js
// The corrections made while typing (0.4.8: File > Options > Correct as you type; the rules are in
// web/options.js), with real key presses. A test run starts with them off (app/src/options.rs):
//   tools\suites.ps1 correcttest
const optEl = (k) => document.querySelector(`#fp-options [data-opt="${k}"]`);
const stored = async () => (await fetch('options.json?v=' + Math.random())).json();
const showOptions = async () => { if ($('file').hidden) { await click(mid($('filebtn'))); await wait(150); } await click(mid(document.querySelector('#filenav [data-pane="options"]'))); await wait(150); };
const toPage = async () => { await press('Escape'); await until(() => $('file').hidden, 2000); await wait(100); };
const setBox = async (k, want) => {
  const e = optEl(k); e.scrollIntoView({ block: 'center' }); await wait(60);
  if (e.checked !== want) await click(mid(e.closest('label'), 0.2));
  await until(async () => (await stored())[k] === want, 1500); await wait(60);
};
const allCorrections = async (on) => { await showOptions(); for (const k of ['sentences', 'twocaps', 'typos', 'quotes', 'dashes']) await setBox(k, on); await toPage(); };
/** A new text box with something typed in it; it stays open for typing. */
const typed = async (t) => { T.commitEdit(); T.addText(); await wait(150); await type(t); return now(); };
const now = () => { const f = document.querySelector('#pages [contenteditable="true"]'); return f ? [...f.querySelectorAll('.op-para')].map((p) => p.textContent).join('/').replace(/[\u00ad\u200b]/g, '').replace(/\u00a0/g, ' ') : null; };
suite([
  ['corrections', async () => {
    check('off: what is typed stays', (await typed('teh cat - "a" ')) === 'teh cat - "a" ', now());
    await allCorrections(true);
    check('a capital, and the', (await typed('teh cat ')) === 'The cat ', now());
    await type('sat. it slept'); check('a capital after a full stop', now() === 'The cat sat. It slept', now());
    await type(' '); check('and no other', now() === 'The cat sat. It slept ', now());
    check('each new sentence', (await typed('One. two ')) === 'One. Two ', now());
    check('two capitals', (await typed('THe HAll ')) === 'The Hall ', now());
    check('quotation marks and an apostrophe', (await typed('"Hello," she said, "it isn\'t" ')) === '\u201cHello,\u201d she said, \u201cit isn\u2019t\u201d ', now());
    check('a dash', (await typed('Bread - butter ')) === 'Bread \u2013 butter ', now());
    check('i alone', (await typed('Can i go? ')) === 'Can I go? ', now());
    check('an address stays', (await typed('See www.teh.com ')) === 'See www.teh.com ', now());
    await typed('Ann saw teh\n'); check('Enter corrects the line before', now().startsWith('Ann saw the/'), now());
    await type('b'); check('and typing goes on below it', now() === 'Ann saw the/b', now());
    await typed('Ann saw teh '); check('corrected', now() === 'Ann saw the ', now());
    await press('z', CTRL); await wait(150); check('Undo gives back what was typed', now() === 'Ann saw teh ', now());
    await type('end '); check('and it is left alone after that', now() === 'Ann saw teh end ', now());
    await typed('Ann '); await press('b', CTRL); await type('saw teh '); await press('b', CTRL); await type('end'); T.commitEdit(); await wait(100);
    const s = shapes()[shapes().length - 1], runs = s.text.paras[0].runs.filter((r) => r.text);
    check('the look stays with the words', words(s.text) === 'Ann saw the end' && runs.filter((r) => r.bold).map((r) => r.text).join('') === 'saw the ', runs.map((r) => [r.text, !!r.bold]));
    T.addTable(2, 2); await wait(200); await type('red'); await press('Tab'); await type('a '); T.commitEdit(); await wait(100);
    const t = shapes()[shapes().length - 1].table; check('no capitals forced on a table\'s cells', words(t.cells[1]) === 'a ', words(t.cells[1]));
    T.addText(); await wait(150); T.format({ font: 'Consolas' }); await wait(120);
    if (!T.state().editing) { await dbl(mid(el(T.state().sel.shape))); }
    await type('print "teh" - x '); check('a program is left exactly as typed', now() === 'print "teh" - x ', now());
    T.commitEdit();
    await showOptions(); await setBox('typos', false); await toPage();
    check('one of them off, the others on', (await typed('teh cat ')) === 'Teh cat ', now());
    T.commitEdit(); await allCorrections(false);
  }],
]);
