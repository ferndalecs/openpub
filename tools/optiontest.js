// with: realinput.js
// File > Options (0.4.8): each setting is changed with the mouse and does what it says (a test run
// has settings of its own: app/src/options.rs). The corrections while typing are in correcttest.js:
//   tools\suites.ps1 optiontest
const optEl = (k) => document.querySelector(`#fp-options [data-opt="${k}"]`);
const stored = async () => (await fetch('options.json?v=' + Math.random())).json();
const showOptions = async () => { if ($('file').hidden) { await click(mid($('filebtn'))); await wait(150); } await click(mid(document.querySelector('#filenav [data-pane="options"]'))); await wait(150); };
const toPage = async () => { await press('Escape'); await until(() => $('file').hidden, 2000); await wait(100); };
const setBox = async (k, want) => {
  const e = optEl(k); e.scrollIntoView({ block: 'center' }); await wait(60);
  if (e.checked !== want) await click(mid(e.closest('label'), 0.2));
  await until(async () => (await stored())[k] === want, 1500); await wait(60);
};
const setList = async (k, v) => {
  const e = optEl(k); e.scrollIntoView({ block: 'center' }); await wait(60);
  await click(mid(e));
  const i = [...e.options].findIndex((o) => o.value === String(v)), row = [...document.querySelectorAll('#listpop .pr')].find((d) => d.opIndex === i);
  if (!row) { check(`${k} opens its list`, false); return; }
  row.scrollIntoView({ block: 'nearest' }); await wait(30); await click(mid(row)); await wait(150);
};
/** A new text box with something typed in it; it stays open for typing. */
const typed = async (t) => { T.commitEdit(); T.addText(); await wait(150); await type(t); return now(); };
const now = () => { const f = document.querySelector('#pages [contenteditable="true"]'); return f ? [...f.querySelectorAll('.op-para')].map((p) => p.textContent).join('/').replace(/[\u00ad\u200b]/g, '').replace(/\u00a0/g, ' ') : null; };
suite([
  ['the page', async () => {
    await showOptions();
    const ctl = [...document.querySelectorAll('#fp-options [data-opt]')];
    check('every setting is there, once', ctl.length === Object.keys(OpenPubOptions.USUAL).length - 1 && new Set(ctl.map((c) => c.dataset.opt)).size === ctl.length, ctl.map((c) => c.dataset.opt));
    const usual = OpenPubOptions.USUAL, off = ['quotes', 'dashes', 'sentences', 'twocaps', 'typos', 'minibar'];
    check('and shows what it is set to', ctl.every((c) => (c.type === 'checkbox' ? c.checked === (off.includes(c.dataset.opt) ? false : usual[c.dataset.opt]) : c.value === String(usual[c.dataset.opt]))), ctl.map((c) => c.value));
    check('each has words of its own to click', ctl.every((c) => c.closest('label') && c.closest('label').textContent.trim().length > 8));
    const wide = $('fp-options').getBoundingClientRect();
    check('nothing sticks out of the page', [...document.querySelectorAll('.optlist, .optrow, .optrow *')].every((e) => e.getBoundingClientRect().right <= wide.right + 1 && e.scrollWidth <= e.clientWidth + 2 || e.tagName === 'SELECT' || !e.clientWidth));
    optEl('pastechip').focus(); await press(' '); await wait(200);
    check('the space bar turns one off', (await stored()).pastechip === false);
    await press(' '); await wait(200);
    check('and on again', (await stored()).pastechip === true);
    aid({ cmd: 'option', key: 'unit', value: 'miles' }); await wait(250);
    check('a value that makes no sense is refused', (await stored()).unit === undefined && optEl('unit').value === 'cm');
    await toPage();
  }],
  ['measurements', async () => {
    T.commitEdit(); T.addBasic(1); await wait(150);
    const s = T.state().sel.shape; for (const [k, v] of [['w', 144], ['h', 72], ['x', 72], ['y', 144]]) T.setGeom(k, v); await wait(150);
    await click(mid($('t-shape'))); await wait(120);
    check('sizes are in centimetres to begin with', $('gw').value === '5.08' && /5\.08 × 2\.54 cm/.test($('selgeom').textContent), [$('gw').value, $('selgeom').textContent]);
    for (const [u, w, bar, name, a4] of [['in', '2', '2 × 1 in', 'inches', '8.27 × 11.69 in'], ['mm', '50.8', '50.8 × 25.4 mm', 'millimetres', '210 × 297 mm'], ['pt', '144', '144 × 72 pt', 'points', '595.3 × 841.9 pt']]) {
      await showOptions(); await setList('unit', u); await toPage();
      check(`${u}: the size boxes`, $('gw').value === w, $('gw').value);
      check(`${u}: the bar at the bottom`, $('selgeom').textContent.includes(bar), $('selgeom').textContent);
      check(`${u}: what the boxes are called`, $('gw').getAttribute('aria-label') === 'Width in ' + name && $('gw').closest('label').title === `Width (${u})` && $('ml').getAttribute('aria-label') === 'Left margin in ' + name, $('gw').getAttribute('aria-label'));
      check(`${u}: no centimetres are left on the ribbon`, ![...document.querySelectorAll('.ribbon *')].some((e) => /\bcm\b|centimetres/.test((e.title || '') + (e.getAttribute('aria-label') || '') + [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' '))));
      await click(mid($('filebtn'))); await wait(120); await click(mid(document.querySelector('#filenav [data-pane="new"]'))); await wait(150);
      check(`${u}: the page sizes under New`, $('newcards').children[0].textContent.includes(a4), $('newcards').children[0].textContent);
      await click(mid(document.querySelector('#filenav [data-pane="info"]'))); await wait(150);
      check(`${u}: and under Info`, new RegExp(` ${u}(?![a-z])`).test($('infogrid').textContent));
      await toPage();
    }
    await showOptions(); await setList('unit', 'in'); await toPage();
    await fill('gw', '3'); check('3 is three inches', near(live(s).w, 216, 0.1), live(s).w);
    await fill('gw', '50 mm'); check('another unit can still be typed', near(live(s).w, 141.7, 0.2), live(s).w);
    const was = T.doc().width, tall = T.doc().height;
    await click(mid($('t-page'))); await wait(120); await fill('pgw', '7'); await wait(200);
    check('a page 7 inches wide', near(T.doc().width, 504, 0.1), T.doc().width);
    await press('z', CTRL); await wait(250); check('and back', near(T.doc().width, was, 0.1) && near(T.doc().height, tall, 0.1));
    await showOptions(); await setList('unit', 'cm'); await toPage();
    check('back in centimetres', $('gw').getAttribute('aria-label') === 'Width in centimetres' && $('gw').value === '5', $('gw').value);
  }],
  ['new text', async () => {
    await showOptions(); await setList('lang', 0x452); await setBox('hyphenate', false); await setBox('spelltype', false); await toPage();
    await typed('Bore da'); const flow = document.querySelector('[contenteditable="true"]');
    check('misspelt words are not underlined', flow && flow.spellcheck === false);
    T.commitEdit(); await wait(100); const s = shapes()[shapes().length - 1];
    check('new text is Welsh', s.text.paras[0].runs[0].lang === 0x452, s.text.paras[0].runs[0]);
    check('and its words are kept whole', s.text.no_hyphen === true);
    await showOptions(); await setList('lang', 0x809); await setBox('hyphenate', true); await setBox('spelltype', true); await toPage();
    await typed('Hello'); check('and underlined again', document.querySelector('[contenteditable="true"]').spellcheck === true);
    T.commitEdit(); await wait(100); const e = shapes()[shapes().length - 1];
    check('back to the usual', !e.text.no_hyphen && (e.text.paras[0].runs[0].lang || 0x809) === 0x809);
  }],
  ['spelling and saving', async () => {
    const w = OpenPubSpelling.worth, t = 'WELCOMME to 7Bx ICTT', o = (m) => Object.assign({}, OpenPubOptions.USUAL, m);
    check('long words in capitals', w(t, 0, 8, o()) && !w(t, 0, 8, o({ ignorecaps: true })) && !w(t, 16, 4, o()));
    check('words with numbers', !w(t, 12, 3, o()) && w(t, 12, 3, o({ ignorenumbers: false })));
    T.setUnsavedSince(Date.now() - 6 * 60000); await showOptions(); await setBox('remind', false); await toPage(); T.setUnsavedSince(Date.now() - 6 * 60000); T.checkUnsaved();
    check('no reminder to save when it is off', $('savebar').hidden);
    await showOptions(); check('the folder starts as the one used last', $('optfolder').textContent === 'The one used last' && $('optfolderx').hidden);
    aid({ cmd: 'option', key: 'folder', value: 'C:\\Users\\Public' }); await wait(250);
    check('a folder chosen is shown', $('optfolder').textContent === 'C:\\Users\\Public' && !$('optfolderx').hidden);
    $('optfolderx').scrollIntoView({ block: 'center' }); await wait(80); await tap('optfolderx'); await wait(250); check('and can be cleared', $('optfolderx').hidden && (await stored()).folder === undefined);
    await setList('recent', 5); await setList('start', 'new'); await setList('recovery', 300);
    const now5 = await stored(); check('lists are kept', now5.recent === 5 && now5.start === 'new' && now5.recovery === 300, now5);
    $('optreset').scrollIntoView({ block: 'center' }); await wait(80); await tap('optreset'); await wait(300);
    check('the usual settings are asked about first', !$('ask').hidden && (await stored()).recent === 5, await stored());
    $('asksave').click(); await wait(300);
    const none = await stored(); check('the usual settings come back', !Object.keys(none).filter((k) => k !== 'assocAsked').length && optEl('recent').value === '15' && optEl('quotes').checked && optEl('remind').checked, none);
    await toPage();
  }],
]);
