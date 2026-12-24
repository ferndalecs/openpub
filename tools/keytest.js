// Automated check of the key tips and F6 (0.3.75: web/keytips.js), run inside a debug build with
// real key presses (sent to the web view, not through Windows):
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\keytest.js
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test, K = OpenPubKeys;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
const aid = (m) => window.ipc.postMessage(JSON.stringify(m));
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const ALT = 1, CTRL = 2, SHIFT = 8;
const send = (type, key, code, vk, modifiers, text) => aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type, key, code, windowsVirtualKeyCode: vk, modifiers }, text ? { text } : {}) });
const alt = async () => { send('rawKeyDown', 'Alt', 'AltLeft', 18, ALT); send('keyUp', 'Alt', 'AltLeft', 18, 0); await wait(160); };
const press = async (key, code, vk, mods = 0) => { send('rawKeyDown', key, code, vk, mods); send('keyUp', key, code, vk, mods); await wait(120); };
const keys = async (s) => { for (const ch of s) { const d = /\d/.test(ch); send('keyDown', ch.toLowerCase(), (d ? 'Digit' : 'Key') + ch, ch.charCodeAt(0), 0, ch.toLowerCase()); send('keyUp', ch.toLowerCase(), (d ? 'Digit' : 'Key') + ch, ch.charCodeAt(0), 0); await wait(140); } };
const esc = () => press('Escape', 'Escape', 27);
const tips = () => [...document.querySelectorAll('#keytips span')].map((b) => b.textContent);
const has = (list, all) => all.every((x) => list.includes(x));
(async () => {
  try {
    await wait(1200);
    // ---- the letters themselves: on every tab, each its own, none the start of another
    const bad = [], sizes = {};
    for (const p of ['home', 'insert', 'page', 'mail', 'review', 'view', 'shape', 'textbox', 'table', 'picture']) {
      const els = K.controls($('p-' + p)), c = [...K.letters(els, K.FIXED).values()];
      sizes[p] = c.length;
      if (c.length !== els.length) bad.push(p + ': ' + (els.length - c.length) + ' without letters');
      for (const a of c) for (const b of c) if (a !== b && b.startsWith(a)) bad.push(p + ': ' + a + '/' + b);
      if (new Set(c).size !== c.length) bad.push(p + ': twice the same');
      for (const f of Object.keys(K.FIXED)) if ($(f) && $(f).closest('#p-' + p) && !c.includes(K.FIXED[f])) bad.push(p + ': ' + f + ' has not its own ' + K.FIXED[f]);
    }
    check('every control of every tab has letters of its own, none the start of another\'s', !bad.length && sizes.home > 30, bad.slice(0, 6).concat(JSON.stringify(sizes)));

    // ---- Alt, then letters
    T.goTo(0); T.select(0, null); $('view').focus();
    await alt();
    check('a tap of Alt puts letters on the tabs', has(tips(), ['F', 'H', 'N', 'P', '1', 'Y']) && !tips().includes('JD'), tips());
    const b0 = [...document.querySelectorAll('#keytips span')].find((b) => b.textContent === 'H').getBoundingClientRect(), h0 = $('t-home').getBoundingClientRect();
    check('...each on its tab', b0.left >= h0.left - 2 && b0.right <= h0.right + 2 && b0.top > h0.top && b0.top < h0.bottom + 4, [b0.left, h0.left]);
    await alt();
    check('Alt again puts them away', !tips().length && !K.layer());
    await alt(); await keys('N');
    check('N opens Insert, with letters on its controls', T.state().tab === 'insert' && tips().length > 12, tips());
    await esc();
    check('Esc goes back to the tabs, and again away', tips().includes('H'));
    await esc();
    check('...', !tips().length);

    // ---- a command, while typing: the words selected stay selected
    T.addPage(); await wait(300);
    const page = T.state().current;
    T.addText(); document.execCommand('insertText', false, 'Some words'); document.execCommand('selectAll');
    const box = () => T.doc().pages[page].shapes[T.doc().pages[page].shapes.length - 1];
    await alt(); await keys('H');
    check('while typing too, and on Home the letters are Word\'s', T.state().editing && has(tips(), ['1', '2', '3', 'FF', 'FS', 'AC', 'V']), tips());
    await keys('1');
    check('Alt, H, 1 makes the selected words bold, and the letters go', !tips().length && T.docJsonLive().includes('"text":"Some words","font"') && /"text":"Some words"[^}]*"bold":true/.test(T.docJsonLive()), (T.docJsonLive().match(/"text":"Some words"[^}]*/) || [])[0]);
    await alt(); await keys('HAC');
    const live = () => { const l = JSON.parse(T.docJsonLive()).pages[page].shapes; return l[l.length - 1].text.paras; };
    check('two letters: Alt, H, A, C centres them', live().length === 1 && live()[0].align === 'center', live());
    check('none of the letters got into the text', live().map((p) => p.runs.map((r) => r.text).join('')).join('|') === 'Some words', live());
    // ---- a box to type in
    await alt(); await keys('HFS');
    check('Alt, H, F, S goes to the font size, ready to type over', document.activeElement === $('size'), document.activeElement.id);
    await esc(); T.commitEdit(); T.select(page, null); $('view').focus(); await wait(150);

    // ---- a menu: letters of its own
    await alt(); await keys('N');
    const code = K.layer().items.find((i) => i.el.id === 'shapesbtn');
    if (code) {
      await keys(code.code); await wait(200);
      const n = document.querySelectorAll('#shapepop button').length;
      check('a menu opens with letters on everything in it', !$('shapepop').hidden && K.layer() && K.layer().name === 'menu' && K.layer().items.length === n && n > 20, [n, K.layer() && K.layer().items.length]);
      await esc();
      check('...Esc closes it and goes back to the tab', $('shapepop').hidden && K.layer() && K.layer().name === 'tab');
      await esc(); await esc();
    } else check('Shapes has letters on Insert', false);
    await alt(); await keys('N');
    const pn = K.layer().items.find((i) => i.el.id === 'pnbtn').code;
    await keys(pn); await wait(200);
    const br = K.layer().items.find((i) => i.el.dataset.pn === 'br').code;
    await keys(br); await wait(300);
    check('and works: Page number, Bottom right', T.pageNumberPlace() === 'br', T.pageNumberPlace());
    T.undo(); await wait(200);

    // ---- a folded group (a narrow window)
    T.select(page, box()); await wait(150);
    await alt();
    check('with an object selected its tabs have letters too', has(tips(), ['JD', 'JT']), tips());
    await keys('J');
    check('...after J only those are left', tips().every((t) => t[0] === 'J') && tips().length >= 2, tips());
    await esc(); await esc();
    $('p-shape').style.maxWidth = '640px'; T.showTab('shape'); window.dispatchEvent(new Event('resize')); await wait(400);
    await alt(); await keys('JD'); await wait(150);
    const z = K.layer().items.filter((i) => i.el.classList.contains('gfold'));
    check('a folded group has a number of its own', z.length > 0 && z[0].code === 'Z1' && tips().includes('Z1'), tips());
    const g = z[0].el.closest('.grp');
    await keys('Z1'); await wait(200);
    check('...that opens it, with letters on what is in it', g.classList.contains('open') && K.layer() && K.layer().name === 'group' && K.layer().items.length > 0 && K.layer().items.every((i) => g.contains(i.el)));
    await esc(); await esc(); await esc();
    const rot = K.controls($('p-shape')).find((e) => e.id === 'rotr'), rc = rot && K.letters(K.controls($('p-shape')), K.FIXED).get(rot);
    if (rot && rot.closest('.grp.folded')) {
      const a0 = box().rotation || 0;
      await alt(); await keys('JD' + rc); await wait(250);
      check('...and the letters of something inside work straight away (Rotate right)', (box().rotation || 0) !== a0, [rc, box().rotation]);
      T.undo();
    }
    $('p-shape').style.maxWidth = ''; window.dispatchEvent(new Event('resize')); await wait(300);

    // ---- what isn't a tap of Alt
    T.select(page, null); $('view').focus();
    send('rawKeyDown', 'Control', 'ControlLeft', 17, CTRL); send('rawKeyDown', 'Alt', 'AltRight', 18, CTRL | ALT); send('keyUp', 'Alt', 'AltRight', 18, CTRL); send('keyUp', 'Control', 'ControlLeft', 17, 0); await wait(150);
    check('Alt Gr (for ŵ and €) shows nothing', !tips().length);
    send('rawKeyDown', 'Alt', 'AltLeft', 18, ALT); send('rawKeyDown', 'F10', 'F10', 121, ALT); send('keyUp', 'F10', 'F10', 121, ALT); send('keyUp', 'Alt', 'AltLeft', 18, 0); await wait(250);
    check('Alt+F10 is still the Objects list, with no letters after it', !$('objpane').hidden && !tips().length);
    send('rawKeyDown', 'Alt', 'AltLeft', 18, ALT); send('rawKeyDown', 'n', 'KeyN', 78, ALT); send('keyUp', 'n', 'KeyN', 78, ALT); send('keyUp', 'Alt', 'AltLeft', 18, 0); await wait(300);
    check('Alt held with N opens Insert with its letters', T.state().tab === 'insert' && K.layer() && K.layer().name === 'tab', tips().length);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    check('a click puts them away', !tips().length);

    // ---- F6
    $('view').focus();
    const seen = [];
    for (let i = 0; i < 5; i++) { await press('F6', 'F6', 117); const a = document.activeElement; seen.push(['#bar', '#objpane', '#thumbs', '#status', '#view'].find((s) => document.querySelector(s).contains(a)) || a.tagName); }
    check('F6 goes round the ribbon, the Objects list, the page list, the bottom bar and the page', seen.join() === '#bar,#objpane,#thumbs,#status,#view', seen);
    await press('F6', 'F6', 117, SHIFT);
    check('...Shift+F6 the other way', $('status').contains(document.activeElement));
    T.showObjects(false);

    // ---- the File screen
    $('view').focus();
    await alt(); await keys('F'); await wait(200);
    check('F opens File, with letters on its pages', !$('file').hidden && K.layer() && K.layer().name === 'file' && tips().includes('B') && tips().includes('P'), tips());
    await keys('P'); await wait(200);
    check('...P goes to Print, the keyboard on its first button', !$('fp-print').hidden && document.activeElement.closest('#fp-print') !== null, document.activeElement.id);
    await alt(); await keys('B'); await wait(200);
    check('...B goes back to the page', $('file').hidden && !tips().length);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
