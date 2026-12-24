// Automated check of the everyday ease-of-use behaviour (0.3.49), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\easetest.js
// Typing is done with real key presses (the test aid's "cdp"), because what Tab, Ctrl+Z and a
// typed letter do is the browser's business as much as OpenPub's:
//   - Tab types a tab in a text box and goes from cell to cell in a table;
//   - Undo and Redo take typing back and on a piece at a time and carry on typing;
//   - objects go forward and backward one step, are spaced out evenly, line up with the margins;
//   - an error message stays until it is closed, in plain words with the details below;
//   - New and Open with unsaved changes ask Save / Don't save / Cancel in the page.
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const out = window.OPENPUB_OUT;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
const aid = (m) => window.ipc.postMessage(JSON.stringify(m));
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(60); } return false; };
const CTRL = 2, SHIFT = 8;
const press = async (key, code, vk, mods = 0, text) => {
  aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers: mods }, text ? { text } : {}) });
  aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers: mods } });
  await wait(90);
};
const type = async (s) => { for (const ch of s) await press(ch, ch === ' ' ? 'Space' : 'Key' + ch.toUpperCase(), ch.toUpperCase().charCodeAt(0), 0, ch); };
const tab = (mods) => press('Tab', 'Tab', 9, mods);
const undoKey = () => press('z', 'KeyZ', 90, CTRL);
const redoKey = () => press('y', 'KeyY', 89, CTRL);
const esc = () => press('Escape', 'Escape', 27);
const textOf = (o) => o.paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
/** The words in the box being typed in, as they stand (with the typing not yet finished). */
const liveText = (seq) => {
  const d = JSON.parse(T.docJsonLive());
  for (const pg of d.pages) for (const s of pg.shapes) if (s.seq === seq && s.text) return textOf(s.text);
  return null;
};
const caretAtEnd = () => {
  const s = getSelection();
  if (!s.rangeCount || !s.isCollapsed) return false;
  const flow = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('.op-flow');
  if (!flow) return false;
  const r = document.createRange();
  r.selectNodeContents(flow);
  r.setStart(s.anchorNode, s.anchorOffset);
  return r.toString().replace(/[\u00ad\u200b\n]/g, '') === '';
};

(async () => {
  try {
    await wait(1500);
    T.addPage();
    await wait(400);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    const bySeq = (seq) => shapes().find((s) => s.seq === seq);

    // ---- Tab while typing
    log('--- Tab');
    T.addText();
    await wait(300);
    const seq = T.state().sel.shapes[0].seq;
    await type('ab');
    await tab();
    await wait(250);
    check('Tab while typing stays in the text box', T.state().editing && document.activeElement.classList.contains('op-flow'), document.activeElement.id || document.activeElement.className);
    await type('cd');
    check('...and types a tab', liveText(seq) === 'ab\tcd', liveText(seq));
    check('...which is drawn on its tab stop straight away', !!T.shapeEl(page, bySeq(seq)).querySelector('.op-tab'));
    await tab(SHIFT);
    await wait(150);
    check('Shift+Tab stays in the text box too', T.state().editing && liveText(seq) === 'ab\tcd', liveText(seq));
    await esc();
    await wait(200);
    check('Esc stops typing (the keyboard way out of a text box)', !T.state().editing && textOf(bySeq(seq).text) === 'ab\tcd', textOf(bySeq(seq).text));

    // ---- Undo and Redo a piece at a time
    log('--- undo while typing');
    T.addText();
    await wait(300);
    const s2 = T.state().sel.shapes[0].seq;
    const depth0 = T.state().undo;
    await type('one two three');
    await wait(100);
    check('typing three words is three steps for Undo (two taken while typing)', T.state().undo === depth0 + 2, T.state().undo - depth0);
    await undoKey();
    await wait(250);
    check('Ctrl+Z while typing takes back the last word only', liveText(s2) === 'one two ', liveText(s2));
    check('...and the typing carries on, cursor at the end', T.state().editing && caretAtEnd());
    await undoKey();
    await wait(250);
    check('Ctrl+Z again takes back the word before', liveText(s2) === 'one ' && T.state().editing, liveText(s2));
    await redoKey();
    await wait(250);
    check('Ctrl+Y brings a word back', liveText(s2) === 'one two ' && T.state().editing && caretAtEnd(), liveText(s2));
    await type('four');
    await wait(100);
    check('typing carries on from there', liveText(s2) === 'one two four', liveText(s2));
    check('...and there is nothing left to redo', $('redo').disabled);
    // a run of deleting is one piece
    for (let i = 0; i < 3; i++) await press('Backspace', 'Backspace', 8);
    await wait(100);
    check('Backspace three times', liveText(s2) === 'one two f', liveText(s2));
    await undoKey();
    await wait(250);
    check('...comes back with one Ctrl+Z', liveText(s2) === 'one two four' && T.state().editing, liveText(s2));
    // the Undo button
    $('undo').click();
    await wait(250);
    check('the Undo button takes back a word and keeps typing too', liveText(s2) === 'one two ' && T.state().editing, liveText(s2));
    // something pasted is one piece
    const dt = new DataTransfer();
    dt.setData('text/plain', 'pasted words here');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await wait(150);
    await type(' x');
    check('pasting, then typing', liveText(s2) === 'one two pasted words here x', liveText(s2));
    await undoKey();
    await wait(250);
    await undoKey();
    await wait(250);
    check('two Ctrl+Z take back the typed letter and then the whole paste', liveText(s2) === 'one two ' && T.state().editing, liveText(s2));
    await esc();
    await wait(200);
    check('after Esc the text is as it was left', textOf(bySeq(s2).text) === 'one two ', textOf(bySeq(s2).text));
    await undoKey();
    await wait(250);
    check('Ctrl+Z with the box only selected still takes back one word', textOf(bySeq(s2).text) === 'one ' && !T.state().editing, textOf(bySeq(s2).text));
    await redoKey();
    await wait(250);
    check('...and Ctrl+Y brings it back', textOf(bySeq(s2).text) === 'one two ', textOf(bySeq(s2).text));

    // ---- Tab in a table
    log('--- Tab in a table');
    T.addTable(2, 2);
    await wait(400);
    const tseq = T.state().sel.shapes[0].seq;
    const table = () => bySeq(tseq).table;
    const cell = (r, c) => table().cells.find((x) => x.r0 === r && x.c0 === c);
    const flows = () => [...T.shapeEl(page, bySeq(tseq)).querySelectorAll('.op-flow')];
    T.startEdit(page, bySeq(tseq), flows().find((f) => f.opOwner === cell(0, 0)));
    await wait(200);
    await type('a');
    await tab();
    await wait(250);
    await type('b');
    await wait(100);
    check('Tab in a table goes to the next cell', T.state().editing && textOf(cell(0, 0)) === 'a' && document.activeElement.opOwner === cell(0, 1), [textOf(cell(0, 0)), textOf(cell(0, 1))]);
    await tab();
    await wait(250);
    await type('c');
    await tab();
    await wait(250);
    await type('d');
    await wait(100);
    check('...along the row and on to the next row', document.activeElement.opOwner === cell(1, 1) && textOf(cell(1, 0)) === 'c');
    await tab(SHIFT);
    await wait(250);
    check('Shift+Tab goes back a cell, with its words selected', document.activeElement.opOwner === cell(1, 0) && String(getSelection()).replace(/\s/g, '') === 'c', String(getSelection()));
    await tab();
    await wait(250);
    await tab();
    await wait(400);
    check('Tab in the last cell adds a row', table().rows.length === 3 && T.state().editing && document.activeElement.opOwner === cell(2, 0), table().rows.length);
    await type('e');
    await tab(CTRL);
    await wait(250);
    await type('f');
    await esc();
    await wait(200);
    check('Ctrl+Tab types a tab in a cell', textOf(cell(2, 0)) === 'e\tf' && textOf(cell(1, 1)) === 'd', textOf(cell(2, 0)));

    // ---- forward and backward one step
    log('--- arrange');
    const box = (x, y, w = 80, h = 60) => {
      T.addBasic(1);
      const s = T.state().sel.shapes[0];
      T.setGeom('x', x); T.setGeom('y', y); T.setGeom('w', w); T.setGeom('h', h);
      return s.seq;
    };
    const A = box(300, 300), B = box(320, 320), far = box(40, 600), C = box(340, 340);
    await wait(200);
    const order = () => shapes().map((s) => s.seq).filter((q) => [A, B, far, C].includes(q)).map((q) => ({ [A]: 'A', [B]: 'B', [far]: 'far', [C]: 'C' }[q])).join(' ');
    check('four shapes in the order they were made', order() === 'A B far C', order());
    T.select(page, bySeq(A));
    check('Forward puts an object in front of the next one it overlaps', T.stepStack(true) && order() === 'B A far C', order());
    check('...and again past the next it overlaps, not one that is elsewhere on the page', T.stepStack(true) && order() === 'B far C A', order());
    T.select(page, bySeq(A));
    check('Backward goes behind the next one it overlaps', T.stepStack(false) && order() === 'B far A C', order());
    T.undo();
    T.select(page, bySeq(far));
    T.stepStack(true);
    check('an object that overlaps nothing moves one place', order() === 'B C far A' || order() === 'B C A far', order());
    T.undo();
    await wait(100);
    $('fwd').click;
    check('the Home tab has Forward and Backward buttons, in use with something selected', (T.select(page, bySeq(B)), T.syncToolbar(), !$('fwd').disabled && !$('bwd').disabled));
    T.select(page, bySeq(B));
    await wait(50);
    $('view').focus();
    await press(']', 'BracketRight', 221, CTRL);
    await wait(200);
    check('Ctrl+] brings forward', order().indexOf('B') > order().indexOf('far') || order().startsWith('far') === false && order().split(' ').indexOf('B') > 0, order());

    // ---- space evenly, line up with the margins
    const P = box(60, 100, 40, 40), Q = box(110, 130, 60, 40), R = box(400, 160, 50, 40);
    await wait(100);
    T.selectMany(page, [bySeq(P), bySeq(Q), bySeq(R)]);
    check('Space evenly across works on three objects', T.distributeSel('h') === true);
    const gap1 = bySeq(Q).x - (bySeq(P).x + 40), gap2 = bySeq(R).x - (bySeq(Q).x + 60);
    check('...the ends stay and the gaps become equal', Math.abs(bySeq(P).x - 60) < 0.01 && Math.abs(bySeq(R).x - 400) < 0.01 && Math.abs(gap1 - gap2) < 0.01, [bySeq(P).x, bySeq(Q).x, bySeq(R).x]);
    T.undo();
    check('...as one step for Undo', Math.abs(bySeq(Q).x - 110) < 0.01, bySeq(Q).x);
    T.selectMany(page, [bySeq(P), bySeq(Q)]);
    check('two objects are too few, and a message says so', T.distributeSel('h') === false && !$('notes').hidden && /three or more/.test($('notes').textContent), $('notes').textContent);
    T.selectMany(page, [bySeq(P), bySeq(Q), bySeq(R)]);
    T.distributeSel('v');
    check('Space evenly down', Math.abs((bySeq(Q).y - (bySeq(P).y + 40)) - (bySeq(R).y - (bySeq(Q).y + 40))) < 0.01, [bySeq(P).y, bySeq(Q).y, bySeq(R).y]);
    T.showTab('shape');
    await wait(150);
    const pick = $('alnto');
    check('Shape Format has Space evenly buttons and a "Line up with" list', (!!$('disth').offsetParent || !!$('disth').closest('.grp.folded')) && !!$('distv') && pick.options.length === 3); // (on a small screen the group is one button that opens)
    // (0.3.58: the list was under the two rows of buttons, lower than the ribbon, over the ruler)
    const hanging = (name) => { const p = $('p-' + name), b = p.getBoundingClientRect().bottom; return [...p.querySelectorAll('.grp:not(.folded) button, .grp:not(.folded) select, .grp:not(.folded) input, .grp:not(.folded) label')].filter((el) => el.offsetParent && !el.closest('.pop, .menu > div') && el.getBoundingClientRect().bottom > b + 1).map((el) => el.id || el.textContent.trim().slice(0, 20)); };
    for (const name of ['home', 'insert', 'page', 'mail', 'review', 'view', 'textbox', 'shape']) {
      T.showTab(name);
      await wait(250);
      check(`${name}: no control hangs below the ribbon`, hanging(name).length === 0, hanging(name));
    }
    const al = pick.closest('.grp'), fold = al.classList.contains('folded'); // (one button that opens the group below it, 0.4.13)
    if (fold) { al.querySelector('.gfold').click(); await wait(150); const r = pick.getBoundingClientRect(); check('"Line up with" is the last line of the opened Align group, inside the window', !!pick.offsetParent && r.top >= $('flipv').getBoundingClientRect().bottom - 1 && r.bottom <= innerHeight && r.right <= innerWidth, [r.top, r.bottom, r.right]); al.querySelector('.gfold').click(); await wait(100); }
    else check('"Line up with" is the Align group\'s last line, inside the ribbon', !!pick.offsetParent && !al.classList.contains('folded') && pick.getBoundingClientRect().top >= $('flipv').getBoundingClientRect().bottom - 1 && pick.getBoundingClientRect().bottom <= $('p-shape').getBoundingClientRect().bottom + 0.5 && al.getBoundingClientRect().bottom <= $('p-shape').getBoundingClientRect().bottom + 0.5, [pick.getBoundingClientRect().top, pick.getBoundingClientRect().bottom, $('flipv').getBoundingClientRect().bottom, $('p-shape').getBoundingClientRect().bottom, al.className]);
    check('...and the group is no wider than its buttons need', al.getBoundingClientRect().width < 230, al.getBoundingClientRect().width);
    pick.value = 'margins';
    pick.dispatchEvent(new Event('change', { bubbles: true }));
    T.select(page, bySeq(P));
    T.alignSel('left');
    T.alignSel('top');
    check('with "The margins", Align left and top go to the margins (1.27 cm)', Math.abs(bySeq(P).x - 36) < 0.01 && Math.abs(bySeq(P).y - 36) < 0.01, [bySeq(P).x, bySeq(P).y]);
    T.alignSel('right');
    check('...and Align right to the right margin', Math.abs(bySeq(P).x + 40 - (T.doc().width - 36)) < 0.01, bySeq(P).x);
    T.selectMany(page, [bySeq(P), bySeq(Q), bySeq(R)]);
    T.distributeSel('h');
    const xs = [P, Q, R].map((q) => bySeq(q)).sort((a, b) => a.x - b.x);
    check('Space evenly with "The margins" spreads from margin to margin', Math.abs(xs[0].x - 36) < 0.01 && Math.abs(xs[2].x + xs[2].w - (T.doc().width - 36)) < 0.01, xs.map((s) => s.x));
    T.setAlignTo('page');
    T.select(page, bySeq(Q));
    T.alignSel('left');
    check('with "The page", one object lines up with the page edge', Math.abs(bySeq(Q).x) < 0.01, bySeq(Q).x);
    T.setAlignTo('auto');
    check('...and the list shows the choice', pick.value === 'auto');
    T.showTab('home');

    // ---- Table and Shapes on the Home tab open their menus there (0.3.50)
    log('--- Home menus');
    const under = (pop, btn) => { const p = pop.getBoundingClientRect(), b = btn.getBoundingClientRect(); return p.height > 20 && Math.abs(p.top - b.bottom) < 14 && p.left < b.right && p.right > b.left && p.right <= innerWidth + 1 && p.left >= -1; };
    T.select(page, null);
    T.showTab('home');
    await wait(200);
    $('h-shapes').click();
    await wait(200);
    check('Shapes on the Home tab opens the shapes there, without changing tab', T.state().tab === 'home' && !$('shapepop').hidden && under($('shapepop'), $('h-shapes')), [T.state().tab, $('shapepop').hidden]);
    check('...and says so to a screen reader', $('h-shapes').getAttribute('aria-expanded') === 'true' && $('h-shapes').getAttribute('aria-controls') === 'shapepop');
    $('shapepop').querySelector('.cells button').click();
    await wait(200);
    check('choosing a shape there picks up the drawing tool, still on Home', !!T.tool() && T.state().tab === 'home' && $('shapepop').hidden, [T.tool(), T.state().tab]);
    T.cancelTool();
    $('h-addtable').click();
    await wait(200);
    check('Table on the Home tab opens the table grid there', T.state().tab === 'home' && !$('tblpop').hidden && under($('tblpop'), $('h-addtable')) && $('shapepop').hidden, T.state().tab);
    $('h-addtable').click();
    await wait(100);
    check('...and a second click closes it', $('tblpop').hidden && $('h-addtable').getAttribute('aria-expanded') === 'false');
    $('h-addtable').click();
    await wait(150);
    const tables0 = shapes().filter((s) => s.table).length;
    $('tblrows').value = '2'; $('tblcols').value = '2';
    $('tblinsert').click();
    await wait(400);
    check('a table can be inserted from there', shapes().filter((s) => s.table).length === tables0 + 1);
    T.undo();
    await wait(200);
    T.select(page, null);
    T.showTab('insert');
    await wait(200);
    $('shapesbtn').click();
    await wait(200);
    check('the Insert tab\'s own Shapes button still opens them under itself', !$('shapepop').hidden && under($('shapepop'), $('shapesbtn')));
    $('addtable').click();
    await wait(200);
    check('...and its Table button the grid', !$('tblpop').hidden && under($('tblpop'), $('addtable')) && $('shapepop').hidden);
    document.body.click();
    T.showTab('home');
    await wait(150);

    // ---- the language of text (0.3.53)
    log('--- language');
    check('Windows\' language numbers become language tags', OpenPub.langTag(0x452) === 'cy-GB' && OpenPub.langTag(0x809) === 'en-GB' && OpenPub.langTag(0x40c) === 'fr-FR' && OpenPub.langTag(0x0c0c) === 'fr' && OpenPub.langTag(0) === '' && OpenPub.langTag(0x7fff) === '', [OpenPub.langTag(0x452), OpenPub.langTag(0x0c0c)]);
    const prefers = (p) => (navigator.languages || []).some((l) => l.toLowerCase().split('-')[0] === p);
    check('English is always spell-checked; another language only if Windows is set up for it', OpenPub.spellChecked('en-GB') && OpenPub.spellChecked('cy-GB') === prefers('cy') && OpenPub.spellChecked('fr-FR') === prefers('fr') && !OpenPub.spellChecked('xx'), [navigator.languages, OpenPub.spellChecked('cy-GB')]);
    T.select(page, null);
    T.syncToolbar();
    check('with no text selected the status bar has no Language list', $('langbox').hidden);
    T.addText();
    await wait(300);
    const lseq = T.state().sel.shapes[0].seq;
    T.setGeom('w', 90);
    T.startEdit(page, bySeq(lseq), T.shapeEl(page, bySeq(lseq)).querySelector('.op-flow'));
    await wait(200);
    document.execCommand('insertText', false, 'Rhyngwladoli internationalisation cydweithrediad');
    T.commitEdit();
    await wait(300);
    T.select(page, bySeq(lseq));
    T.syncToolbar();
    const ll = $('textlang');
    check('with a text box selected the Language list shows, on English (UK)', !$('langbox').hidden && ll.value === '2057' && ll.options.length === 11, [$('langbox').hidden, ll.value]);
    const softHyphens = () => (T.shapeEl(page, bySeq(lseq)).querySelector('.op-flow').textContent.match(/\u00ad/g) || []).length;
    const english = softHyphens();
    check('English words in a narrow box may be broken with a hyphen', english > 0, english);
    ll.value = '1106';
    ll.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(300);
    const lruns = bySeq(lseq).text.paras[0].runs;
    check('choosing Cymraeg marks the text as Welsh', lruns.every((r) => r.lang === 0x452), lruns.map((r) => r.lang));
    const lspans = [...T.shapeEl(page, bySeq(lseq)).querySelectorAll('.op-flow span')].filter((s) => s.textContent.trim());
    check('...on the page too (for screen readers)', lspans.length > 0 && lspans.every((s) => s.lang === 'cy-GB'), lspans.map((s) => s.lang));
    check('...its words are not underlined as misspelt English where Windows has no Welsh', lspans.every((s) => (s.getAttribute('spellcheck') === 'false') === !OpenPub.spellChecked('cy-GB')), lspans.map((s) => s.getAttribute('spellcheck')));
    check('...and are not broken with hyphens (Publisher hyphenates English only)', softHyphens() === 0, softHyphens());
    T.select(page, bySeq(lseq));
    T.syncToolbar();
    check('the list shows Cymraeg for it', ll.value === '1106');
    T.undo();
    await wait(200);
    check('one Undo takes the language back', bySeq(lseq).text.paras[0].runs.every((r) => !r.lang));
    T.select(page, bySeq(lseq));
    T.format({ lang: 0x413 });
    await wait(200);
    T.syncToolbar();
    check('a language that isn\'t in the list is shown as "Another language"', ll.value === String(0x413) && /Another language \(nl-NL\)/.test(ll.options[ll.selectedIndex].textContent) && ll.options.length === 12, ll.options[ll.selectedIndex].textContent);
    T.setTextLang(0x809);
    await wait(200);
    T.syncToolbar();
    check('...and goes from the list once the text is English again', ll.value === '2057' && ll.options.length === 11 && bySeq(lseq).text.paras[0].runs.every((r) => r.lang === 0x809));
    T.select(page, bySeq(A));
    T.syncToolbar();
    check('a shape with no words has no Language list', $('langbox').hidden);

    // ---- an error stays, in plain words
    log('--- errors');
    OpenPubApp.note('An ordinary message', 400);
    await wait(700);
    check('an ordinary message goes away by itself', $('notes').hidden);
    OpenPubApp.error("Couldn't save: Access is denied. (os error 5)");
    await wait(900);
    const n = $('notes');
    check('an error message stays', !n.hidden && n.classList.contains('failed') && n.getAttribute('role') === 'alert');
    check('...says what to do in plain words', /NOT been saved/.test(n.textContent) && /Save As/.test(n.textContent), n.textContent);
    check('...with the reason on a Details line', /Details: Access is denied/.test(n.querySelector('.nwhy').textContent), n.textContent);
    const x = n.querySelector('.nclose');
    check('...and a Close button with a name', !!x && x.getAttribute('aria-label') === 'Close this message');
    x.click();
    check('Close puts it away', n.hidden);
    OpenPubApp.error('Something else went wrong');
    check('an error without a known cause is shown as it is', !n.hidden && /Something else went wrong/.test(n.textContent) && !n.querySelector('.nwhy'));
    OpenPubApp.note('Fine again', 300);
    await wait(500);
    check('the next message takes its place', n.hidden && !n.classList.contains('failed'));

    // ---- "Save the changes first?"
    log('--- unsaved changes');
    const file = out + 'ease-saved.opub';
    T.send({ cmd: 'save', doc: OpenPubApp.docJson(), path: file });
    check('the publication is saved under a name', await waitFor(() => !T.state().dirty));
    T.select(page, bySeq(P));
    T.nudge(5, 0);
    await wait(100);
    check('a change after that is unsaved', T.state().dirty);
    const xMoved = bySeq(P).x;
    const pages0 = T.doc().pages.length;
    T.send({ cmd: 'testAsk', value: true });
    T.send({ cmd: 'new', width: 595, height: 842 });
    const ask = $('ask');
    check('New with unsaved changes asks in the page', await waitFor(() => !ask.hidden));
    check('...naming the publication', /ease-saved\.opub/.test($('askq').textContent) && /Save the changes/.test($('askq').textContent), $('askq').textContent);
    check('...with Save, Don\'t save and Cancel, Save ready to press', [...ask.querySelectorAll('button')].map((b) => b.textContent).join('|') === "Save|Don't save|Cancel" && document.activeElement === $('asksave'));
    await tab();
    check('Tab moves between its buttons only', document.activeElement === $('askdont'));
    await tab(); await tab();
    check('...and round again', document.activeElement === $('asksave'));
    await press('d', 'KeyD', 68, CTRL);
    await wait(150);
    check('other keys do nothing while it is up', !ask.hidden && T.doc().pages.length === pages0);
    await esc();
    await wait(300);
    check('Esc is Cancel: the publication stays, still unsaved', ask.hidden && T.doc().pages.length === pages0 && T.state().dirty);
    T.send({ cmd: 'new', width: 595, height: 842 });
    await waitFor(() => !ask.hidden);
    $('askcancel').click();
    await wait(300);
    check('Cancel does the same', ask.hidden && T.doc().pages.length === pages0 && T.state().dirty);
    T.send({ cmd: 'new', width: 595, height: 842 });
    await waitFor(() => !ask.hidden);
    $('asksave').click();
    check('Save saves, then makes the new publication', await waitFor(() => T.doc().pages.length === 1 && !T.state().dirty) && ask.hidden, T.doc().pages.length);
    // the saved file has the change
    T.send({ cmd: 'openPath', path: file });
    check('the file that was saved opens again', await waitFor(() => T.doc().pages.length === pages0));
    await wait(300);
    const back = T.doc().pages[page].shapes.find((s) => s.seq === P);
    check('...and holds the change made before New', !!back && Math.abs(back.x - xMoved) < 0.01, back && back.x);
    // Don't save
    T.select(page, back);
    T.nudge(7, 0);
    await wait(100);
    T.send({ cmd: 'new', width: 595, height: 842 });
    await waitFor(() => !ask.hidden);
    T.send({ cmd: 'new', width: 595, height: 842 }); // (asked again before it is answered)
    await wait(400);
    check('asked twice, there is still the one question', !ask.hidden);
    $('askdont').click();
    check('Don\'t save makes the new publication without saving', await waitFor(() => T.doc().pages.length === 1) && ask.hidden);
    T.send({ cmd: 'openPath', path: file });
    await waitFor(() => T.doc().pages.length === pages0);
    await wait(300);
    const kept = T.doc().pages[page].shapes.find((s) => s.seq === P);
    check('...and the file is as it was last saved', !!kept && Math.abs(kept.x - xMoved) < 0.01, kept && kept.x);
    // Open asks too
    T.select(page, kept);
    T.nudge(3, 0);
    await wait(100);
    T.send({ cmd: 'openPath', path: file });
    check('opening a file with unsaved changes asks too', await waitFor(() => !ask.hidden));
    await press('n', 'KeyN', 78);
    check('N is Don\'t save: the file opens', await waitFor(() => ask.hidden && !T.state().dirty));
    T.send({ cmd: 'testAsk', value: false });
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
