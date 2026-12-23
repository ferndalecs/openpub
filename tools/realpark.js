// with: realinput.js
// The parking area beside the pages (0.3.92) with a real mouse: suites.ps1 realpark
const L = -100, R = -101;
const P = (i) => T.doc().pages[i].shapes, find = (i, s) => P(i).find((x) => x.seq === s.seq);
const on = (i, x, y) => { const r = T.sheets()[i].el.getBoundingClientRect(), k = r.width / T.doc().width; return [r.left + x * k, r.top + y * k]; };
const box = (s) => s && [s.x, s.y, s.w, s.h].map((v) => Math.round(v));
const elOn = (i, s) => T.shapeEl(i, find(i, s));
const vis = () => $('view').getBoundingClientRect(), rect = (e) => e.getBoundingClientRect();
const saved = () => JSON.parse(JSON.stringify(T.doc())).scratch;
const small = async () => { await choose('zoom', '0.5'); await wait(100); for (let n = 0; n < 4; n++) { await click(mid($('zoomout'))); await wait(120); if (rect(T.sheets()[page()].el).height * 1.55 < vis().height) break; } await wait(200); };
const down = (p) => { mouse('mouseMoved', ...p); mouse('mousePressed', ...p, { button: 'left', buttons: 1, clickCount: 1 }); };
const held = async (p) => { mouse('mouseMoved', ...p, { button: 'left', buttons: 1 }); await wait(40); };
const up = async (p) => { mouse('mouseReleased', ...p, { button: 'left', clickCount: 1 }); await wait(160); };
const ctx = async (p, words) => { await click(p, { right: true }); const b = [...document.querySelectorAll('#ctx button, .ctx button, [role="menuitem"]')].find((x) => x.offsetParent && x.textContent.trim().startsWith(words)); if (b) await click(mid(b)); return !!b; };
let a = 0, t = null, r = null;
suite([
  ['parking', async () => {
    check('nothing beside the pages to begin with', P(L).length === 0 && P(R).length === 0 && saved().length === 0);
    T.addPage(); await wait(100); T.addPage(); await wait(200); a = page() - 2;
    await small(); T.goTo(a); await wait(400);
    T.addText(); await wait(100); await type('Keep me for later'); await press('Escape'); await press('Escape'); await wait(80);
    t = P(a)[P(a).length - 1]; const was = box(t), undos = S().undo, s = rect(T.sheets()[a].el);
    const grey = on(a, T.doc().width + t.w / 2 + 40, 200); let info = '';
    check('there is grey beside the page', grey[0] < vis().right - 5, [grey, vis().right, s.right]);
    await drag(mid(elOn(a, t)), grey, ALT, async () => { info = $('selinfo').textContent; });
    check('the bottom bar says so on the way', /^Beside the page/.test(info), info);
    const n = find(R, t); check('it is parked beside the page', !!n && !find(a, t), [P(a).length, P(L).length, P(R).length]); if (!n) return;
    check('where it was let go', near(n.x, T.doc().width + 40, 3) && near(n.y + n.h / 2, 200, 3), box(n));
    const e = rect(elOn(R, t)); check('it is drawn there', e.left > s.right && Math.abs(e.left + e.width / 2 - grey[0]) < 4, [e.left, s.right, grey]);
    check('still selected, one step to undo', S().sel && S().sel.shape === n && S().undo === undos + 1, [S().undo, undos]);
    check('the page is still the current one', page() === a, page());
    check('it is saved with the publication', saved().length === 1 && saved()[0].seq === t.seq);
    await press('z', CTRL); await wait(100); check('Undo', box(find(a, t)) && box(find(a, t)).join() === was.join() && !P(R).length);
    await press('y', CTRL); await wait(100); check('Redo', !find(a, t) && !!find(R, t) && !!elOn(R, t));
  }],
  ['beside another page, and onto it', async () => {
    await press('Escape'); T.goTo(a + 1); await wait(400);
    const e = rect(elOn(R, t)), s = rect(T.sheets()[a + 1].el);
    check('it goes along to the next page', e.top >= s.top - 2 && e.bottom <= s.bottom && e.left > s.right, [e.top, s.top, s.bottom]);
    await click(mid(elOn(R, t))); check('a click selects it', S().sel && S().sel.page === R && page() === a + 1, S().sel && S().sel.page);
    const y0 = find(R, t).y; await drag(mid(elOn(R, t)), [mid(elOn(R, t))[0], mid(elOn(R, t))[1] + 40], ALT);
    check('it can be moved about there', find(R, t) && find(R, t).y > y0 + 20, [y0, box(find(R, t))]);
    await press('ArrowDown'); check('and with the arrow keys', !!find(R, t));
    await drag(mid(elOn(R, t)), on(a + 1, 250, 300), ALT);
    const n = find(a + 1, t); check('dragged onto the page it is on that page', n && !P(R).length && near(n.x + n.w / 2, 250, 3) && near(n.y + n.h / 2, 300, 3), box(n));
    check('with its words', n && words(n.text) === 'Keep me for later', n && words(n.text));
    check('the other page does not have it', !find(a, t));
  }],
  ['the left side, a copy, typing', async () => {
    const g = on(a + 1, -t.w / 2 - 30, 250); check('there is grey on the left', g[0] - 20 > vis().left, [g, vis().left]);
    await drag(mid(elOn(a + 1, t)), g, CTRL);
    check('Ctrl+drag parks a copy', P(L).length === 1 && !!find(a + 1, t), [P(L).length, !!find(a + 1, t)]);
    const c = P(L)[0]; if (!c) return;
    await dbl(mid(elOn(L, c))); await press('End', CTRL); await type(' too'); await press('Escape'); await press('Escape');
    check('its words can be changed there', words(P(L)[0].text) === 'Keep me for later too', words(P(L)[0].text));
    check('the one on the page is as it was', words(find(a + 1, t).text) === 'Keep me for later');
    T.goTo(a + 1); await wait(100); await click(mid(elOn(L, P(L)[0]))); await press('Escape'); if (S().sel == null) await click(mid(elOn(L, P(L)[0]), 0.5, 0.02));
    T.select(L, P(L)[0]); await press('Delete'); await wait(80); check('Delete takes it away', !P(L).length);
    await press('z', CTRL); await wait(80); check('and Undo brings it back', P(L).length === 1);
  }],
  ['right-click', async () => {
    await press('Escape'); T.select(a + 1, find(a + 1, t)); await wait(60);
    check('Put beside the page is in the menu', await ctx(mid(elOn(a + 1, t)), 'Put beside the page')); await wait(150);
    check('and does so, clear of the page', find(R, t) && find(R, t).x >= T.doc().width, box(find(R, t)));
    const u = S().undo; check('Put on this page is in the menu', await ctx(mid(elOn(R, t)), 'Put on this page')); await wait(150);
    const n = find(a + 1, t); check('and brings it back, all of it on the page', n && n.x >= -0.1 && n.x + n.w <= T.doc().width + 0.1 && S().undo === u + 1, [box(n), S().undo, u]);
  }],
  ['partly on the grey', async () => {
    // (reported: what was dragged over the edge could not be seen until nearly all of it was off the page)
    await press('Escape'); T.goTo(a + 1); await wait(200);
    const n = find(a + 1, t), W = T.doc().width; n.x = 200; n.y = 250; T.select(a + 1, n); await press('ArrowRight'); await wait(120);
    /** How much of the object can be seen: the share of a row of points across it where it is what is on top. */
    const seen = () => { const e = document.querySelector('.dragged .op-shape') || elOn(a + 1, t), b = rect(e), s = rect(T.sheets()[a + 1].el); let cut = null;
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { if (p.id === 'view') break; const c = getComputedStyle(p); if (c.overflowX !== 'visible') cut = p.className || p.id; }
      return [cut, b.left < s.right && b.right > s.right, Math.round((s.right - b.left) / b.width * 100)]; };
    for (const share of [0.9, 0.5, 0.15]) {
      let got = null, info = ''; const c = [W - t.w * share + t.w / 2, 250];
      await drag(mid(elOn(a + 1, t)), on(a + 1, ...c), ALT, async () => { got = seen(); info = $('selinfo').textContent; });
      const pc = Math.round(share * 100) + '% on the page: ';
      check(pc + 'nothing cuts it off while it is dragged', got[0] === null && got[1], got);
      check(pc + 'the bottom bar says what prints', /^Partly off the page/.test(info), info);
      const m = find(a + 1, t); check(pc + 'let go, it stays where it is, on the page', m && !find(R, t) && near(m.x + m.w / 2, c[0], 3), [box(m), box(find(R, t)), c]);
      if (!m) return;
      const e = elOn(a + 1, t), r = rect(e), s = rect(T.sheets()[a + 1].el); await press('Escape'); await press('Escape');
      const p = [Math.min(r.right - 4, vis().right - 12), r.top + 5], hit = document.elementsFromPoint(...p);
      check(pc + 'and the part on the grey is there to be seen and clicked', p[0] > s.right && hit.some((x) => e.contains(x)), [p, s.right, hit.slice(0, 3).map((x) => x.className)]);
      const under = [...T.sheets()[a + 1].el.children].filter((x) => x.classList.contains('op-under'));
      check(pc + 'its words are on white there', under.length === 1 && near(rect(under[0]).left, r.left, 1.5) && near(rect(under[0]).width, r.width, 1.5), under.length);
      await click(p); check(pc + 'a click on that part selects it', S().sel && S().sel.shape === m, S().sel && S().sel.page);
      await press('Escape'); await press('Escape'); T.select(a + 1, m); await wait(50);
    }
    find(a + 1, t).x = 200; T.select(a + 1, find(a + 1, t)); await press('ArrowLeft'); await wait(100);
    check('back on the page the white behind it is gone', ![...T.sheets()[a + 1].el.children].some((x) => x.classList.contains('op-under')));
  }],
  ['the arrow keys', async () => {
    const n = find(a + 1, t); T.select(a + 1, n); n.x = T.doc().width - 0.5; await press('Escape'); T.select(a + 1, n); await wait(50);
    const u = S().undo; await press('ArrowRight'); await wait(120);
    if (!find(R, t)) await press('ArrowRight');
    check('moved right off the page it is beside it', !!find(R, t) && !find(a + 1, t), [box(find(a + 1, t)), box(find(R, t)), u]);
    const v = S().undo; await press('z', CTRL); await wait(100); check('one Undo puts it back on the page', !!find(a + 1, t) && S().undo === v - 1, S().undo);
    n.x = 200; const m = find(a + 1, t); m.x = 200; T.select(a + 1, m);
  }],
  ['room at the side', async () => {
    await choose('zoom', 'fit-width'); await wait(300); T.goTo(a + 1); await wait(300);
    T.select(a + 1, find(a + 1, t)); await wait(80);
    const from = mid(elOn(a + 1, t)), v = vis(), edge = [v.left + $('view').clientWidth - 5, from[1] + 10];
    down(from); await wait(40); await held([from[0] + 20, from[1]]); await held([(from[0] + edge[0]) / 2, from[1]]); await held(edge);
    const w = find(a + 1, t).w, got = await until(() => rect(T.sheets()[a + 1].el).right < v.right - w * T.sheets()[a + 1].el.getBoundingClientRect().width / T.doc().width - 60, 5000);
    check('held at the side, room for it comes into view', got, [rect(T.sheets()[a + 1].el).right, v.right]);
    const to = [edge[0] - 40, from[1] + 10]; await held(to); await up(to); await wait(150);
    check('and it can be let go there', !!find(R, t), [box(find(a + 1, t)), box(find(R, t))]);
    check('it can be scrolled to', $('view').scrollWidth >= rect(elOn(R, t)).right - rect($('pages')).left, $('view').scrollWidth);
    check('the left one too', rect(elOn(L, P(L)[0])).left + $('view').scrollLeft >= v.left, rect(elOn(L, P(L)[0])).left + $('view').scrollLeft);
    check('no room left over from the drag', !document.querySelector('.parkroom'));
  }],
  ['two pages side by side', async () => {
    await small(); await click(mid($('spread'))); await wait(500);
    const left = (a + 1) % 2 === 1 ? a + 1 : a; T.goTo(left); await wait(400);
    const l = rect(T.sheets()[left].el), g = rect(T.sheets()[left + 1].el), el = rect(elOn(L, P(L)[0])), er = rect(elOn(R, t));
    check('what is parked is outside both', el.right <= l.left && er.left >= g.right, [el.right, l.left, g.right, er.left]);
    T.goTo(left + 1); await wait(200); check('from either page', rect(elOn(R, t)).left >= rect(T.sheets()[left + 1].el).right);
    await click(mid($('spread'))); await wait(400);
  }],
  ['the master page, and the whole publication', async () => {
    T.setMasterMode && T.setMasterMode(true); await wait(200);
    if (T.setMasterMode) { check('nothing is parked beside the master page', getComputedStyle(T.sheets()[R].el).display === 'none'); T.setMasterMode(false); await wait(200); }
    const n = saved().length, pages = T.doc().pages.length;
    check('no page more in the publication', JSON.parse(JSON.stringify(T.doc())).pages.length === pages && document.querySelectorAll('.thumb').length === pages && n === 2, [pages, n]);
    T.goTo(a + 1); T.deletePage && T.deletePage(); await wait(200);
    if (T.deletePage) { check('deleting the page leaves what is parked', saved().length === 2 && !!elOn(R, t)); await press('z', CTRL); await wait(250); check('as does Undo', saved().length === 2 && !!elOn(R, t) && T.doc().pages.length === pages); }
  }],
]);
