// Key tips (0.3.75): the ribbon from the keyboard, as in Office. Tap Alt (or F10) and a letter
// appears on every tab; press it and the tab opens with a letter or two on each of its controls;
// press those and the control does its work, a menu opens with letters of its own, or a box is
// ready to type in. Esc goes back a step, Alt or a click puts them away. Alt+H straight away
// does the same as Alt, then H. F6 moves between the page, the ribbon, the Objects list, the
// page list and the bar at the bottom.
// Each control's letters come from its name and never change with what is selected, so they can
// be learnt; no letters of one are the start of another's.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const app = () => window.OpenPubApp && window.OpenPubApp.keys;
  // the same letters as Word and Publisher, where they have the same thing
  const TOP = { filebtn: 'F', 't-home': 'H', 't-insert': 'N', 't-page': 'P', 't-mail': 'M', 't-review': 'R', 't-view': 'W', 't-shape': 'JD', 't-textbox': 'JT', 't-table': 'JL', 't-picture': 'JP', save: '1', undo: '2', redo: '3', helpbtn: 'Y' };
  const FIXED = {
    paste: 'V', cut: 'X', copy: 'C', bold: '1', italic: '2', underline: '3', strike: '4', sub: '5', super: '6',
    painter: 'FP', font: 'FF', size: 'FS', grow: 'FG', shrink: 'FK', color: 'FC', hilite: 'I', casebtn: '7', textfx: 'FT',
    al: 'AL', ac: 'AC', ar: 'AR', aj: 'AJ', bul: 'U', num: 'N', indl: 'AO', indr: 'AI', spbtn: 'K', dropbtn: 'RC', stylebtn: 'L', findbtn: 'FD', spellbtn: 'S',
    objbtn: 'AP', gkeep: 'KS', group: 'GG', ungroup: 'GU', fwd: 'BR', bwd: 'BW', fwdmenu: 'BF', bwdmenu: 'BB',
    pastemenu: 'PM', clearfmt: 'E', colbtn: 'J', marks: '8', 'h-wrap': 'TW', 'h-align': 'AA', 'h-rot': 'AY',
    'rv-spell': 'S', 'rv-lang': 'L', 'rv-check': 'C', 'rv-under': 'U', vnormal: 'N', vmaster: 'M', vsingle: 'S', vtwo: 'T', vz100: 'Q', vzpage: 'P', vzwidth: 'I', vzsel: 'E', vzoom: 'K',
    // (0.4.10: the letters these had, now that there are more controls beside them)
    inspage: 'PA', inspagemenu: 'PU', addtable: 'TA', addpic: 'PI', shapesbtn: 'SH', addrect: 'RE', addellipse: 'EL', addline: 'LI', addframe: 'PP', partsbtn: 'PG', calbtn: 'CA', borderbtn: 'BO', advbtn: 'AD', addtext: 'TB', addwa: 'WO', addsym: 'SY', dtbtn: 'DT', addlink: 'LN', addqr: 'QC', addfile: 'WF', filepick: 'WD', pnbtn: 'PN', addheader: 'HE', addfooter: 'FO',
    addpage: 'AP', duppage: 'DP', delpage: 'DE', pgsize: 'PS', pgport: 'PO', pgland: 'LA', pgw: 'PW', pgh: 'PH', pgbg: 'PB', pgbgnone: 'NO', bgbtn: 'BG', colschbtn: 'CO', fontschbtn: 'FO', pgborder: 'PA', pageup: 'MU', pagedown: 'MD', marginbtn: 'MA', guidebtn: 'GU', mastersbtn: 'MP', mastermode: 'EM',
    cvt: 'AC', cvm: 'CC', cvb: 'AL', // (their names change with words on their side, 0.4.20)
    maillist: 'C', fieldbtn: 'I', mailfolder: 'P', mailprev: 'R', mailback: 'E', mailnext: 'N', mailgo: 'M', mailfirst: 'F', mailend: 'L', mailno: 'O', mailfind: 'D', mailskip: 'V',
  };
  let armed = false;   // Alt is down and nothing else has been pressed
  let layer = null;    // what the letters are on now: { items: [{ el, code, at }], back, name }
  let typed = '';
  let box = null;

  const shown = (el) => !!el && el.offsetParent !== null && el.getClientRects().length > 0;
  /** What a control is called: its letters are made from this. */
  function nameOf(el) {
    const t = el.getAttribute('aria-label') || (el.tagName === 'BUTTON' ? el.textContent : '') || (el.closest('label') ? el.closest('label').textContent : '') || el.title || el.id;
    return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').trim();
  }
  /** Letters for a list of controls: `fixed` ones first; then one letter each when there are few,
   * two when there are many - from the first letters of its words, then any of its letters. */
  function letters(els, fixed) {
    const out = new Map(), used = new Set();
    const clash = (c) => { for (const u of used) if (u.startsWith(c) || c.startsWith(u)) return true; return false; };
    const take = (el, c) => { out.set(el, c); used.add(c); };
    for (const el of els) if (fixed[el.id] && !clash(fixed[el.id])) take(el, fixed[el.id]);
    const rest = els.filter((el) => !out.has(el));
    const one = rest.length + used.size <= 18;
    const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', all = ABC + '123456789';
    for (const el of rest) {
      const n = nameOf(el), words = n.split(/\s+/).filter(Boolean), first = words.map((w) => w[0]).join(''), any = n.replace(/ /g, '');
      let c = null;
      if (one) c = [...first, ...any, ...all].find((x) => !clash(x));
      else {
        const tries = [];
        if (first.length > 1) tries.push(first.slice(0, 2));
        for (const a of any.slice(0, 1) + first) for (const b of any.slice(1)) tries.push(a + b);
        for (const a of any + ABC) for (const b of all) tries.push(a + b);
        c = tries.find((x) => x.length === 2 && !clash(x));
      }
      if (c) take(el, c);
    }
    return out;
  }

  // ---- the letters on the screen
  function draw() {
    if (!box) {
      box = document.createElement('div');
      box.id = 'keytips';
      box.setAttribute('aria-hidden', 'true');
      document.body.appendChild(box);
    }
    box.textContent = '';
    for (const it of layer.items) {
      if (!it.code.startsWith(typed)) continue;
      const on = it.at || it.el, r = on.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const b = document.createElement('span');
      b.textContent = it.code;
      if (typed) b.className = 'part';
      box.appendChild(b);
      const w = b.offsetWidth, h = b.offsetHeight;
      b.style.left = Math.max(1, Math.min(innerWidth - w - 1, r.left + r.width / 2 - w / 2)) + 'px';
      b.style.top = Math.max(1, Math.min(innerHeight - h - 1, r.bottom - h * 0.55)) + 'px';
    }
  }
  function put(name, items, back) {
    layer = { name, items, back };
    typed = '';
    if (!items.length) { end(); return; }
    draw();
  }
  function end() {
    layer = null;
    typed = '';
    if (box) box.textContent = '';
  }
  const list = (els, fixed, place) => { const c = letters(els, fixed || {}); return els.filter((el) => c.has(el) && shown(place ? place(el) : el) && !el.disabled).map((el) => ({ el, code: c.get(el), at: place ? place(el) : null })); };
  // (a colour box is a small input inside its label: the letters go on the label)
  const spot = (el) => (el.type === 'color' || el.type === 'checkbox' ? el.closest('label') || el : el);

  function startTop() {
    if ($('file') && !$('file').hidden) {
      const nav = [...document.querySelectorAll('#filenav button')];
      put('file', list(nav, { fileback: 'B', saveas: 'A', fsave: 'S' }), null);
    } else {
      const els = Object.keys(TOP).map($).filter(Boolean);
      put('tabs', list(els, TOP), null);
      app().announce('Key tips: press the letter of a tab. Home is H.');
    }
  }
  /** Every control of a tab, also those out of sight in a folded group: the letters must not
   * depend on the window. */
  const controls = (panel) => [...panel.querySelectorAll('button, select, input')].filter((el) => !el.closest('.pop') && !el.classList.contains('gfold'));
  function startTab(id) {
    const panel = $('p-' + id);
    if (!panel) { end(); return; }
    const c = letters(controls(panel), FIXED), items = [];
    for (const [el, code] of c) if (!el.disabled && shown(spot(el))) items.push({ el, code, at: spot(el) });
    // a folded group: a number on its button; the letters of what is in it work as well
    let n = 0;
    for (const f of panel.querySelectorAll('.grp.folded > .gfold')) items.push({ el: f, code: 'Z' + ++n });
    for (const [el, code] of c) if (!el.disabled && el.closest('.grp.folded:not(.open)')) items.push({ el, code, at: null, inside: el.closest('.grp') });
    put('tab', items, startTop);
    app().announce(`${id === 'textbox' ? 'Text box' : id === 'shape' ? 'Shape Format' : id === 'page' ? 'Page Design' : id[0].toUpperCase() + id.slice(1)} tab: press the letters of a command.`);
  }
  const later = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));
  /** After a button that opens a menu: letters on what is in the menu. */
  function startMenu(back) {
    const pop = [...document.querySelectorAll('.pop')].find((p) => !p.hidden && shown(p));
    if (!pop) { end(); return; }
    put('menu', list([...pop.querySelectorAll('button, select, input')], {}, spot), back);
  }

  function act(it) {
    const el = it.el, tab = layer.name === 'tab' ? app().tab() : null;
    if (el.getAttribute('role') === 'tab') { app().showTab(el.id.slice(2)); later(() => startTab(app().tab())); layer.items = []; typed = ''; draw(); return; }
    if (el.classList.contains('gfold')) {
      const g = el.closest('.grp');
      el.click();
      const c = letters(controls($('p-' + tab)), FIXED);
      put('group', [...c].filter(([x]) => g.contains(x) && !x.disabled && shown(spot(x))).map(([x, code]) => ({ el: x, code, at: spot(x) })), () => startTab(tab));
      return;
    }
    const file = layer.name === 'file', back = tab ? () => startTab(tab) : null;
    end();
    if (it.inside) it.inside.querySelector('.gfold').click();
    if (el.tagName === 'BUTTON') {
      const opens = el.getAttribute('aria-haspopup') === 'true';
      el.click();
      if (opens) later(() => startMenu(back));
      else if (el.id === 'filebtn') later(startTop);
      // (a page of the File screen: the keyboard goes to its first button)
      else if (file && el.dataset.pane) later(() => { const f = document.querySelector('#filebody section:not([hidden]) button:not(:disabled), #filebody section:not([hidden]) input'); if (f) f.focus(); });
    } else if (el.tagName === 'SELECT') {
      el.focus();
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'F4', bubbles: true, cancelable: true }));
    } else if (el.type === 'color' || el.type === 'checkbox') el.click();
    else { el.focus(); if (el.select) el.select(); }
  }
  function feed(ch) {
    const next = typed + ch.toUpperCase();
    const left = layer.items.filter((i) => i.code.startsWith(next));
    if (!left.length) return; // (not a letter shown: the tips wait)
    const hit = left.find((i) => i.code === next);
    if (hit) { act(hit); return; }
    typed = next;
    draw();
  }

  // ---- F6: from part to part of the window
  const REGIONS = [
    ['page', () => ($('file').hidden ? $('view') : null)],
    ['ribbon', () => document.querySelector('#bar .tabs [aria-selected=true]')],
    ['Objects list', () => ($('objpane').hidden ? null : $('objlist').querySelector('.on .nm, .nm') || $('objclose'))],
    ['page list', () => (shown($('thumbs')) ? $('thumbs').querySelector('.current[tabindex], [tabindex="0"], button') : null)],
    ['bar at the bottom', () => [...$('status').querySelectorAll('button, input')].find((b) => !b.disabled && shown(b))],
  ];
  const holder = { page: '#view', ribbon: '#bar', 'Objects list': '#objpane', 'page list': '#thumbs', 'bar at the bottom': '#status' };
  function nextRegion(step) {
    const now = REGIONS.findIndex(([n]) => { const h = document.querySelector(holder[n]); return h && h.contains(document.activeElement); });
    for (let i = 1; i <= REGIONS.length; i++) {
      const [name, get] = REGIONS[((now < 0 ? 0 : now) + step * i + REGIONS.length * 2) % REGIONS.length];
      const el = get();
      if (!el) continue;
      el.focus({ preventScroll: true });
      if (document.activeElement === el) { app().announce('The ' + name + '.'); return; }
    }
  }

  const MODS = ['Shift', 'Control', 'Meta', 'CapsLock', 'AltGraph'];
  const eat = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  window.addEventListener('keydown', (e) => {
    if (!app()) return;
    const plain = !e.ctrlKey && !e.shiftKey && !e.metaKey;
    if (layer) {
      if (e.key === 'Alt' && plain) { if (!e.repeat) { end(); armed = false; } eat(e); return; }
      if (e.key === 'F10' && plain && !e.altKey) { eat(e); end(); return; }
      if (e.key === 'Escape') { eat(e); const back = layer.back, menu = layer.name === 'menu' || layer.name === 'group'; if (typed) { typed = ''; draw(); return; } end(); if (menu) app().closeMenus(); if (back) back(); return; }
      if (e.key === 'Backspace' && typed) { eat(e); typed = ''; draw(); return; }
      if (!e.ctrlKey && !e.metaKey && /^[a-z0-9]$/i.test(e.key)) { eat(e); feed(e.key); return; }
      if (MODS.includes(e.key)) { if (e.key === 'Control' || e.key === 'Meta') end(); return; }
      end(); // (an arrow, Tab, Enter: the keyboard goes on as usual)
      return;
    }
    if (e.key === 'Alt') {
      // (Alt Gr, for ŵ and €, is Ctrl and Alt together: not this)
      if (!e.repeat) armed = plain;
      if (plain) e.preventDefault();
      return;
    }
    const was = armed;
    armed = false;
    if (app().blocked()) return;
    if (e.key === 'F10' && plain && !e.altKey) { eat(e); startTop(); return; }
    if (e.key === 'F6' && !e.ctrlKey && !e.altKey && !e.metaKey) { eat(e); nextRegion(e.shiftKey ? -1 : 1); return; }
    if (was && e.altKey && plain && /^[a-z0-9]$/i.test(e.key)) { eat(e); startTop(); if (layer) feed(e.key); }
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Alt' || !armed) return;
    armed = false;
    if (!app() || app().blocked()) return;
    e.preventDefault();
    startTop();
  }, true);
  // a click, a turn of the wheel, another window: the letters go
  for (const ev of ['pointerdown', 'wheel', 'resize', 'blur']) window.addEventListener(ev, () => { armed = false; if (layer) end(); }, { capture: true, passive: true });

  window.OpenPubKeys = { letters, controls, FIXED, TOP, layer: () => layer, end };
})();
