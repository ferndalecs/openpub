// Automated checks of the ribbon on a small screen (0.3.46): the school's test PC had one
// 1024x768 screen. Run by tools/suites.ps1 in a 1024x700 window (OPENPUB_TEST_SIZE) on the Year 7
// booklet (text boxes, tables, pictures):
//   openpub.exe samples/year7-booklet.pub --eval=tools/smalltest.js
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : ''));
};
const groups = (name) => [...$('p-' + name).children].filter((g) => g.classList.contains('grp') && g.offsetParent);
const rows = (name) => new Set(groups(name).map((g) => g.offsetTop)).size;
/** Controls of the tab that are on screen but outside the window. */
const outside = (name) => [...$('p-' + name).querySelectorAll('button, select, input')].filter((e) => {
  if (!e.offsetParent) return false;
  const r = e.getBoundingClientRect();
  return r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5 || r.bottom > innerHeight + 0.5);
}).map((e) => e.id || e.title);
const click = (e) => e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

(async () => {
  try {
    await wait(1500);
    check('the window is small (as on the school test PC)', innerWidth <= 1100 && innerHeight <= 760, [innerWidth, innerHeight]);
    // something of each kind selected in turn, so every tab can be shown
    const find = (pick) => {
      for (let pg = 0; pg < T.doc().pages.length; pg++) {
        const s = T.doc().pages[pg].shapes.find(pick);
        if (s) return [pg, s];
      }
      return null;
    };
    const kinds = { textbox: (x) => x.text && !x.table, table: (x) => x.table, picture: (x) => x.image != null };
    const ribbonBottom = {};
    // (controls of an open group that are lower than the ribbon: over the ruler and the page)
    const hanging = (name) => { const p = $('p-' + name), b = p.getBoundingClientRect().bottom; return [...p.querySelectorAll('.grp:not(.folded) button, .grp:not(.folded) select, .grp:not(.folded) input, .grp:not(.folded) label')].filter((el) => el.offsetParent && !el.closest('.pop, .menu > div') && el.getBoundingClientRect().bottom > b + 1).map((el) => el.id || el.textContent.trim().slice(0, 20)); };
    for (const name of ['home', 'insert', 'page', 'mail', 'review', 'view', 'textbox', 'shape', 'table', 'picture']) {
      const k = kinds[name] || (name === 'shape' && kinds.textbox);
      if (k) {
        const f = find(k);
        if (!f) { check(name + ': something to select', false); continue; }
        T.goTo(f[0]);
        await wait(300);
        T.select(f[0], f[1]);
      }
      T.showTab(name);
      await wait(250);
      ribbonBottom[name] = document.querySelector('.ribbon').getBoundingClientRect().bottom;
      check(`${name}: the ribbon is one row`, rows(name) === 1, groups(name).map((g) => g.getAttribute('aria-label') + '@' + g.offsetTop));
      check(`${name}: nothing sticks out of the window`, outside(name).length === 0, outside(name));
      check(`${name}: no control hangs below the ribbon`, hanging(name).length === 0, hanging(name));
    }
    const heights = Object.values(ribbonBottom);
    check('every tab keeps the same ribbon height, so the page doesn\'t jump', Math.max(...heights) - Math.min(...heights) < 2, ribbonBottom);

    // Shape Format folds groups into buttons, the least used first
    const f = find(kinds.textbox);
    T.goTo(f[0]);
    await wait(300);
    T.select(f[0], f[1]);
    T.showTab('shape');
    await wait(250);
    const folded = groups('shape').filter((g) => g.classList.contains('folded'));
    const label = (g) => g.getAttribute('aria-label');
    check('Shape Format folds some groups to fit', folded.length >= 1, folded.map(label));
    check('...the least used first (Picture border), and never Fill before the rest', folded.some((g) => label(g) === 'Picture border') && (!folded.some((g) => label(g) === 'Fill') || folded.length === groups('shape').length), folded.map(label));
    const pb = groups('shape').find((g) => label(g) === 'Picture border');
    const btn = pb.querySelector(':scope > .gfold');
    check('...each folded group is a button with its name', btn && btn.offsetParent && /Picture border/.test(btn.textContent) && btn.getAttribute('aria-expanded') === 'false');
    check('...and its controls are out of the way until then', !$('borderart').offsetParent);
    click(btn);
    await wait(150);
    const sel = $('borderart');
    const r = sel.getBoundingClientRect();
    check('clicking it shows its controls below it', sel.offsetParent && r.top >= btn.getBoundingClientRect().bottom - 1 && btn.getAttribute('aria-expanded') === 'true', [r.top, btn.getBoundingClientRect().bottom]);
    check('...inside the window', r.right <= innerWidth && r.left >= 0 && r.bottom <= innerHeight, [r.left, r.right, r.bottom]);
    click(sel);
    await wait(100);
    check('...it stays open while a list in it is used', pb.classList.contains('open'));
    // the last group (the one furthest right) opens inside the window too
    const lastFolded = folded[folded.length - 1];
    click(lastFolded.querySelector(':scope > .gfold'));
    await wait(150);
    check('opening another group closes the first', !pb.classList.contains('open') && lastFolded.classList.contains('open'));
    const lb = lastFolded.querySelector(':scope > .gb').getBoundingClientRect();
    check('...and every folded group opens inside the window', lb.right <= innerWidth + 0.5 && lb.left >= -0.5, [label(lastFolded), lb.left, lb.right]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(100);
    check('Esc closes it', !lastFolded.classList.contains('open'));

    // a button inside a folded group works, and closes it afterwards
    log('folded at this size: ' + folded.map((g) => label(g) + ' ' + Math.round(g.getBoundingClientRect().width)).join(', ') + '; open: ' + groups('shape').filter((g) => !g.classList.contains('folded')).map((g) => label(g) + ' ' + Math.round(g.getBoundingClientRect().width)).join(', '));
    const ro = groups('shape').find((g) => label(g) === 'Rotate');
    if (ro && ro.classList.contains('folded')) {
      const s = f[1], a0 = s.rotation || 0;
      click(ro.querySelector(':scope > .gfold'));
      await wait(150);
      $('rotr').click();
      await wait(200);
      check('a button in a folded group works (Rotate right), and the group closes', Math.round((s.rotation || 0) - a0) % 90 === 0 && (s.rotation || 0) !== a0 && !ro.classList.contains('open'), [a0, s.rot, ro.className]);
    } else check('Rotate is folded at this size', false, ro && ro.className);
    // a menu inside a folded group (Effects, or Texture in Fill) opens and stays put
    // (Wrap text and Link were used here until 0.4.7: groups of one button now fold last of all)
    const menus = [['Gradient and shadow', 'fxbtn', 'fxpop'], ['Fill', 'texbtn', 'texpop']];
    const menuGroup = () => menus.map(([n, b, m]) => [groups('shape').find((g) => label(g) === n), b, m]).find(([g]) => g && g.classList.contains('folded'));
    let mg = menuGroup();
    // (since 0.3.49 the wider Align group folds first and leaves room for these at 1024 pixels:
    // the tab is made narrower, as in a narrower window, so that one of them folds)
    const panel = $('p-shape');
    for (const w of [860, 760, 660]) {
      if (mg) break;
      panel.style.maxWidth = w + 'px';
      window.dispatchEvent(new Event('resize'));
      await wait(500);
      mg = menuGroup();
    }
    check('a group with a menu folds when the tab is narrow enough', !!mg);
    check('...while Wrap text and Link, one button each, stay as they are', ['Wrap text', 'Link'].every((n) => !groups('shape').find((g) => label(g) === n).classList.contains('folded')));
    if (mg) {
      const [lk, b, m] = mg;
      click(lk.querySelector(':scope > .gfold'));
      await wait(150);
      $(b).click();
      await wait(150);
      const pr = $(m).getBoundingClientRect();
      check(`a menu in a folded group opens (${label(lk)}) with the group still open`, !$(m).hidden && lk.classList.contains('open') && pr.height > 0 && pr.bottom <= innerHeight, [$(m).hidden, lk.className, pr.bottom]);
      click(document.body);
      await wait(100);
      check('...and a click elsewhere closes both', $(m).hidden && !lk.classList.contains('open'));
    }
    if (panel.style.maxWidth) {
      panel.style.maxWidth = '';
      window.dispatchEvent(new Event('resize'));
      await wait(500);
    }
    // a drop-down list inside a folded group ("Line up with" in Align and flip, 0.3.49)
    const al = groups('shape').find((g) => label(g) === 'Align and flip');
    if (al && al.classList.contains('folded')) {
      click(al.querySelector(':scope > .gfold'));
      await wait(150);
      const pickTo = $('alnto');
      pickTo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      await wait(200);
      const lp = $('listpop'), lr = lp ? lp.getBoundingClientRect() : null;
      check('a drop-down list in a folded group opens (Line up with) with the group still open', !!lp && !lp.hidden && al.classList.contains('open') && lr.height > 0 && lr.bottom <= innerHeight, [lp && lp.hidden, al.className]);
      const opt = lp && [...lp.querySelectorAll('[role="option"]')].find((o) => /margins/i.test(o.textContent));
      if (opt) { opt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })); opt.click(); }
      await wait(150);
      check('...and choosing from it works', pickTo.value === 'margins', pickTo.value);
      T.setAlignTo('auto');
      click(document.body);
      await wait(100);
    } else check('Align and flip is there, folded or with all of its buttons in view', !!al && al.classList.contains('compact') && $('alnto').getBoundingClientRect().right <= innerWidth, al && al.className);
    // a colour swatch in a folded group opens the colour choices
    const fx = groups('shape').find((g) => label(g) === 'Gradient and shadow');
    if (fx && fx.classList.contains('folded')) {
      click(fx.querySelector(':scope > .gfold'));
      await wait(150);
      click($('shadowcolor'));
      await wait(150);
      const sp = $('swatchpop').getBoundingClientRect();
      check('a colour in a folded group opens the colour choices beside it', !$('swatchpop').hidden && fx.classList.contains('open') && sp.width > 0 && sp.top > 0, [$('swatchpop').hidden, sp.top]);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(100);
      check('...Esc closes the colours first, then the group', $('swatchpop').hidden && fx.classList.contains('open'));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(100);
    }
    // a tab that was folded and then gets room again (a wider window, a bigger screen): the groups
    // that open again show their controls only - not the fold button as well (0.3.57: it stayed,
    // so every such group was there twice and its controls hung below the ribbon)
    panel.style.maxWidth = '420px';
    window.dispatchEvent(new Event('resize'));
    await wait(500);
    const allFolded = groups('shape').filter((g) => g.classList.contains('folded')).length;
    panel.style.maxWidth = '';
    window.dispatchEvent(new Event('resize'));
    await wait(500);
    const again = groups('shape').filter((g) => !g.classList.contains('folded'));
    const stray = again.filter((g) => { const b = g.querySelector(':scope > .gfold'); return b && b.offsetParent; }).map(label);
    check('groups folded in a narrow window and open again in a wider one have no fold button left', allFolded > again.length && again.length >= 2 && again.every((g) => g.querySelector(':scope > .gfold')) && !stray.length, [allFolded, again.map(label), stray]);
    const pr2 = panel.getBoundingClientRect();
    const low = again.filter((g) => [...g.querySelectorAll(':scope > .gb *')].some((el) => el.offsetParent && el.getBoundingClientRect().bottom > pr2.bottom + 1)).map(label);
    check('...and none of their controls hangs below the ribbon', !low.length, low);
    check('every group of the tab can still be reached', groups('shape').every((g) => g.classList.contains('folded') ? g.querySelector(':scope > .gfold').offsetParent : g.querySelector(':scope > .gb').offsetParent));
  } catch (err) {
    check('no error', false, String(err) + ' ' + err.stack);
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
