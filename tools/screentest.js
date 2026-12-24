// Automated checks that every drop-down list and menu opens where its button is, on a PC with
// two screens set to different sizes of text (125% and 100%, say), after the window is moved
// from one to the other or maximised there (0.3.48). The lists Windows draws for a drop-down
// are windows of their own, so the program tells the test where they are (windows.json);
// clicks are real ones, sent through the web view (nobody's mouse is moved). Run in a debug
// build on the Year 7 booklet (text boxes, tables, pictures):
//   openpub.exe samples/year7-booklet.pub --eval=tools/screentest.js
// OPENPUB_TEST_SCREENS gives the places to try: "x,y;x,y;max;..." (screen pixels: the window is
// moved to each in turn; "max" maximises it where it is, "restore" undoes that). Without it,
// only where the window already is. Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
const aid = (m) => window.ipc.postMessage(JSON.stringify(m));
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : ''));
};
const mouse = (type, x, y) => aid({ cmd: 'cdp', method: 'Input.dispatchMouseEvent', params: { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 } });
const click = async (el) => {
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  mouse('mouseMoved', x, y); await wait(50); mouse('mousePressed', x, y); await wait(50); mouse('mouseReleased', x, y);
  await wait(350);
};
const key = async (key, code, vk) => {
  for (const type of ['rawKeyDown', 'keyUp']) aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: { type, key, code, windowsVirtualKeyCode: vk } });
  await wait(200);
};
const escape = () => key('Escape', 'Escape', 27);
const windows = () => fetch('windows.json?' + Date.now()).then((r) => r.json());
const mainOf = (list) => list.filter((w) => w.own).sort((a, b) => b.w * b.h - a.w * a.h)[0];
const same = (a, b) => a.class === b.class && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const label = (el) => el.id || el.getAttribute('aria-label') || el.title || el.textContent.trim().slice(0, 20);
const shown = (el) => !!el.offsetParent && el.getBoundingClientRect().width > 0;

/** Clicks a drop-down list. Since 0.3.48 the list is OpenPub's own, drawn in the page (Windows'
 * own list, a window of its own, opened 512 pixels to the left of a box on the part of the
 * window that lay over the other screen): says whether a window of Windows' opened all the same,
 * and where OpenPub's list is against its box. */
async function dropDown(sel) {
  const before = await windows();
  await click(sel);
  await wait(250);
  const after = await windows();
  const main = mainOf(after);
  // (a list of Windows' own is a new window of the web view's at least three rows tall; the
  // small tip that appears under the pointer is one too, but lower)
  const tall = 60 * devicePixelRatio;
  const fresh = after.filter((w) => !w.own && !before.some((b) => same(b, w)));
  const native = fresh.filter((w) => w.h >= tall).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  for (const w of fresh.filter((w) => w.h < tall)) log(`     (a tip showed while the ${label(sel)} list was open: ${w.w}x${w.h} at ${w.x},${w.y})`);
  const pop = $('listpop');
  const got = pop && !pop.hidden ? beside(pop, sel) : null;
  if (native) {
    const r = sel.getBoundingClientRect(), k = devicePixelRatio;
    native.off = Math.round(Math.min(Math.abs(native.x - (main.cx + r.left * k)), Math.abs(native.x + native.w - (main.cx + r.right * k))));
  }
  await escape();
  return { native, got, closed: !pop || pop.hidden };
}
/** One of OpenPub's own lists or menus against its button (page pixels): touching it, inside the window. */
function beside(pop, btn) {
  const p = pop.getBoundingClientRect(), b = btn.getBoundingClientRect();
  const gapY = Math.max(p.top - b.bottom, b.top - p.bottom), gapX = Math.max(p.left - b.right, b.left - p.right);
  const inside = p.left >= -1 && p.right <= innerWidth + 1 && p.top >= -1 && p.bottom <= innerHeight + 1;
  return { ok: p.width > 20 && p.height > 10 && gapY <= 14 && gapX <= 14 && inside, pop: [p.left, p.top, p.right, p.bottom].map(Math.round), btn: [b.left, b.top, b.right, b.bottom].map(Math.round), window: [innerWidth, innerHeight] };
}

(async () => {
  try {
    await wait(1500);
    const places = (window.OPENPUB_SCREENS || '').split(';').map((p) => p.trim()).filter(Boolean);
    if (!places.length) places.push('here');
    const find = (pick) => {
      for (let pg = 0; pg < T.doc().pages.length; pg++) {
        const s = T.doc().pages[pg].shapes.find(pick);
        if (s) return [pg, s];
      }
      return null;
    };
    const kinds = { textbox: (x) => x.text && !x.table, shape: (x) => x.text && !x.table, table: (x) => x.table, picture: (x) => x.image != null };
    // ---- a drop-down list is OpenPub's own, and works like Windows' (the zoom list)
    {
      const zoom = $('zoom'), pop = $('listpop');
      let changes = 0;
      zoom.addEventListener('change', () => changes++);
      const start = zoom.selectedIndex, pct0 = $('zoompct').textContent;
      await click(zoom);
      const rows = [...pop.querySelectorAll('[role=option]')];
      check('clicking a drop-down box opens a list with every choice', !pop.hidden && rows.length === zoom.options.length && rows.every((r, i) => r.textContent === zoom.options[i].textContent), [pop.hidden, rows.length, zoom.options.length]);
      check('...the one in use marked, and screen readers told the list is open', rows[start].classList.contains('at') && rows[start].getAttribute('aria-selected') === 'true' && zoom.getAttribute('aria-expanded') === 'true' && pop.getAttribute('role') === 'listbox' && document.activeElement === zoom, [start, zoom.getAttribute('aria-expanded')]);
      const want = [...zoom.options].findIndex((o) => /^50\s*%$/.test(o.textContent.trim()));
      await click(rows[want]);
      await wait(300);
      check('clicking a choice takes it, once, and closes the list', pop.hidden && zoom.selectedIndex === want && changes === 1 && zoom.getAttribute('aria-expanded') === 'false', [pop.hidden, zoom.selectedIndex, want, changes]);
      check('...and it is done (the page is at 50%)', $('zoompct').textContent !== pct0 && /^50\s*%$/.test($('zoompct').textContent.trim()), $('zoompct').textContent);
      // the keyboard: Space opens, the arrows move, Esc puts it back, Enter takes it
      zoom.focus();
      await key(' ', 'Space', 32);
      check('Space opens the list from the keyboard', !pop.hidden);
      await key('ArrowDown', 'ArrowDown', 40);
      await key('ArrowDown', 'ArrowDown', 40);
      const live = [...zoom.options].map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
      const two = live[Math.min(live.length - 1, live.indexOf(want) + 2)];
      check('the arrow keys move through it', !pop.hidden && zoom.selectedIndex === two && pop.querySelector('.at').textContent === zoom.options[two].textContent && changes === 1, [zoom.selectedIndex, two, changes]);
      await escape();
      check('Esc closes it and leaves the box as it was', pop.hidden && zoom.selectedIndex === want && changes === 1, [zoom.selectedIndex, changes]);
      await key('F4', 'F4', 115);
      await key('ArrowUp', 'ArrowUp', 38);
      await key('Enter', 'Enter', 13);
      const one = live[Math.max(0, live.indexOf(want) - 1)];
      check('F4 opens it too, and Enter takes the choice', pop.hidden && zoom.selectedIndex === one && changes === 2, [zoom.selectedIndex, one, changes]);
      await click(zoom);
      await click($('pageno'));
      check('clicking somewhere else closes it without changing anything', pop.hidden && zoom.selectedIndex === one && changes === 2, [pop.hidden, zoom.selectedIndex, changes]);
      zoom.selectedIndex = start;
      zoom.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(400);
    }

    for (const place of places) {
      let where = 'where it is';
      if (/^-?\d+,-?\d+$/.test(place)) {
        const [x, y] = place.split(',').map(Number);
        aid({ cmd: 'maximize', on: false });
        await wait(300);
        aid({ cmd: 'moveWindow', x, y });
        where = 'moved to ' + place;
      } else if (place === 'max') {
        aid({ cmd: 'maximize', on: true });
        where = 'maximised';
      } else if (place === 'restore') {
        aid({ cmd: 'maximize', on: false });
        where = 'restored';
      }
      await wait(1800);
      const main = mainOf(await windows());
      where += ` (${Math.round(main.dpi / 0.96)}%)`;
      log(`---- window ${where}: ${main.x},${main.y} ${main.w}x${main.h}, page ${innerWidth}x${innerHeight} at ${devicePixelRatio}`);
      check(`${where}: the page is drawn at the screen's text size`, Math.abs(devicePixelRatio - main.dpi / 96) < 0.01, [devicePixelRatio, main.dpi]);
      check(`${where}: the page fills the window`, Math.abs(innerWidth * devicePixelRatio - (main.w - 2 * (main.cx - main.x))) < 6, [innerWidth, devicePixelRatio, main.w, main.cx - main.x]);
      const bad = [];
      let lists = 0, menus = 0, folds = 0;
      const tryList = async (sel, tab) => {
        if (sel.disabled) return;
        const was = sel.selectedIndex;
        const r = await dropDown(sel);
        lists++;
        if (r.native) bad.push(`${tab}: the ${label(sel)} box opened a list of Windows' own (${r.native.w}x${r.native.h}), ${r.native.off} px from its box`);
        if (!r.got) bad.push(`${tab}: the ${label(sel)} list didn't open`);
        else if (!r.got.ok) bad.push(`${tab}: the ${label(sel)} list isn't beside its box ${JSON.stringify(r.got)}`);
        if (!r.closed) bad.push(`${tab}: Esc didn't close the ${label(sel)} list`);
        if (sel.selectedIndex !== was) bad.push(`${tab}: the ${label(sel)} box changed without anything being chosen`);
      };
      // the zoom list in the status bar
      await tryList($('zoom'), 'status bar');
      for (const tab of ['home', 'insert', 'page', 'mail', 'review', 'view', 'textbox', 'shape', 'table', 'picture']) {
        if (kinds[tab]) {
          const f = find(kinds[tab]);
          if (!f) continue;
          T.goTo(f[0]);
          await wait(300);
          T.select(f[0], f[1]);
        } else T.select(0, null);
        T.showTab(tab);
        await wait(350);
        const panel = $('p-' + tab);
        // Windows' drop-down lists that are in view
        for (const sel of [...panel.querySelectorAll('select')].filter(shown)) await tryList(sel, tab);
        // OpenPub's own menus
        for (const [b, m] of [['inspagemenu', 'inspagepop'], ['addwa', 'wapop'], ['bgbtn', 'bgpop'], ['pgborder', 'pgborderpop'], ['pastemenu', 'pastepop'], ['colbtn', 'colpop'], ['fwdmenu', 'fwdpop'], ['bwdmenu', 'bwdpop'], ['h-wrap', 'wrappop'], ['h-align', 'alignpop'], ['h-rot', 'rotpop'], ['rv-lang', 'langpop'], ['shapesbtn', 'shapepop'], ['h-shapes', 'shapepop'], ['h-addtable', 'tblpop'], ['bulmenu', 'bulpop'], ['nummenu', 'numpop'], ['spbtn', 'sppop'], ['addtable', 'tblpop'], ['addsym', 'sympop'], ['wrapbtn', 'wrappop'], ['linkbtn', 'linkpop']]) {
          const btn = $(b), pop = $(m);
          if (!btn || !panel.contains(btn) || !shown(btn) || btn.disabled) continue;
          await click(btn);
          menus++;
          const got = pop.hidden ? null : beside(pop, btn);
          if (!got) bad.push(`${tab}: the ${b} menu didn't open`);
          else if (!got.ok) bad.push(`${tab}: the ${b} menu isn't beside its button ${JSON.stringify(got)}`);
          await escape();
          document.body.click();
          await wait(120);
        }
        // the font and size lists
        for (const id of ['font', 'size', 'wafont']) {
          const input = $(id);
          if (!input || !panel.contains(input) || !shown(input) || input.disabled) continue;
          await click(input);
          menus++;
          const pop = $('pickpop');
          const got = pop.hidden ? null : beside(pop, input);
          if (!got) bad.push(`${tab}: the ${id} list didn't open`);
          else if (!got.ok) bad.push(`${tab}: the ${id} list isn't beside its box ${JSON.stringify(got)}`);
          await escape();
          document.body.click();
          await wait(120);
        }
        // groups folded into one button: the panel, then the lists and menus in it
        for (const g of [...panel.querySelectorAll('.grp.folded')]) {
          const fold = g.querySelector(':scope > .gfold'), body = g.querySelector(':scope > .gb');
          await click(fold);
          folds++;
          const got = g.classList.contains('open') ? beside(body, fold) : null;
          if (!got) bad.push(`${tab}: the folded ${label(g)} group didn't open`);
          else if (!got.ok) bad.push(`${tab}: the ${label(g)} panel isn't beside its button ${JSON.stringify(got)}`);
          if (got) {
            for (const sel of [...body.querySelectorAll('select')].filter(shown)) {
              if (!g.classList.contains('open')) await click(fold);
              await tryList(sel, tab + ' > ' + label(g));
            }
          }
          document.body.click();
          await wait(150);
        }
      }
      check(`${where}: ${lists} drop-down lists, ${menus} menus and ${folds} folded groups all open at their buttons`, lists >= 6 && menus >= 3 && bad.length === 0, bad);
      for (const b of bad.slice(1)) log('     also: ' + b);
    }
  } catch (err) {
    check('no error', false, String(err) + ' ' + err.stack);
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
