// with: realinput.js
// Dragging objects from page to page with a real mouse (0.3.91): suites.ps1 realpages
const P = (i) => T.doc().pages[i].shapes, find = (i, s) => P(i).find((x) => x.seq === s.seq);
/** Where a place of page i (points) is in the window. */
const on = (i, x, y) => { const r = T.sheets()[i].el.getBoundingClientRect(), k = r.width / T.doc().width; return [r.left + x * k, r.top + y * k]; };
const box = (s) => s && [s.x, s.y, s.w, s.h].map((v) => Math.round(v));
const elOn = (i, s) => T.shapeEl(i, find(i, s));
const vis = () => $('view').getBoundingClientRect();
const inView = (p) => p[1] > vis().top && p[1] < vis().bottom;
const down = (p, m) => { mouse('mouseMoved', ...p); mouse('mousePressed', ...p, { button: 'left', buttons: 1, clickCount: 1, modifiers: m || 0 }); };
const held = async (p) => { mouse('mouseMoved', ...p, { button: 'left', buttons: 1 }); await wait(40); };
const up = async (p) => { mouse('mouseReleased', ...p, { button: 'left', clickCount: 1 }); await wait(160); };
/** Small enough for two pages one above the other. */
const small = async () => { await choose('zoom', '0.5'); await wait(100); for (let n = 0; n < 4; n++) { await click(mid($('zoomout'))); await wait(120); if (T.sheets()[page()].el.getBoundingClientRect().height * 1.55 < vis().height) break; } };
let a = 0, t = null, r = null;
suite([
  ['between two pages', async () => {
    T.addPage(); await wait(100); T.addPage(); await wait(200); a = page() - 2;
    check('three empty pages', [a, a + 1, a + 2].every((i) => P(i).filter((s) => !s.from_master).length === 0));
    await small(); T.goTo(a); await wait(500);
    T.addText(); await wait(100); await type('Carry me over'); await press('Escape'); await press('Escape'); await wait(80);
    t = P(a)[P(a).length - 1]; const was = box(t), undos = S().undo;
    check('both pages are in view', inView(on(a, 300, 100)) && inView(on(a + 1, 300, 300)), [on(a, 300, 100), on(a + 1, 300, 300), vis().bottom]);
    let mid1 = null;
    await drag(on(a, t.x + t.w / 2, t.y + t.h / 2), on(a + 1, t.w / 2 + 90, 300), ALT, async () => {
      // while it is held: it is seen over the other page, not cut off at the edge of its own
      const e = [...document.querySelectorAll('.dragged .op-shape')][0], b = e && e.getBoundingClientRect(), s = T.sheets()[a + 1].el.getBoundingClientRect();
      mid1 = [!!e, e && b.top > s.top && b.bottom < s.bottom && b.width > 20, $('selinfo').textContent];
    });
    check('it is seen over the other page while it is dragged', mid1[0] && mid1[1], mid1);
    check('the bottom bar says which page', mid1[2] === 'To page ' + (a + 2), mid1[2]);
    check('it leaves its page', !find(a, t)); const n = find(a + 1, t);
    check('and is on the other, where it was let go', !!n && near(n.x, 90, 2) && near(n.y + n.h / 2, 300, 2) && near(n.w, was[2], 1), [box(n), was]);
    check('its words came along', n && words(n.text) === 'Carry me over', n && words(n.text));
    check('it is still selected, on that page', S().sel && S().sel.page === a + 1 && S().sel.shape === n && page() === a + 1, [S().sel && S().sel.page, page()]);
    check('it is drawn there, and nothing is left behind', !!elOn(a + 1, t) && !document.querySelector('.dragged') && !T.sheets()[a].clip.textContent.includes('Carry'));
    check('one step to undo', S().undo === undos + 1, [S().undo, undos]);
    await press('z', CTRL); await wait(100);
    check('Undo puts it back where it was', !find(a + 1, t) && box(find(a, t)).join() === was.join() && !!elOn(a, t), [box(find(a, t)), was]);
    check('and it is selected there', S().sel && S().sel.page === a, S().sel && S().sel.page);
    await press('y', CTRL); await wait(100); check('Redo takes it over again', !find(a, t) && !!find(a + 1, t) && !!elOn(a + 1, t));
    T.goTo(a); await wait(150);
    await drag(mid(elOn(a + 1, t)), on(a, 250, 250), 0); check('and it can be dragged back', !!find(a, t) && !find(a + 1, t));
  }],
  ['a copy, several, a picture', async () => {
    await click(mid(elOn(a, t))); await drag(mid(elOn(a, t)), on(a + 1, 250, 200), CTRL);
    check('Ctrl+drag leaves it and puts a copy on the other page', !!find(a, t) && P(a + 1).length === 1 && words(P(a + 1)[0].text) === 'Carry me over', [P(a).length, P(a + 1).length]);
    await press('z', CTRL); await wait(80); check('Undo takes the copy away', P(a + 1).length === 0 && !!find(a, t));
    T.goTo(a); T.select(a, null); await wait(100);
    aid({ cmd: 'pastePicture', data: png(200, 100, '#2266aa') }); await until(() => P(a).some((s) => s.kind === 'picture'));
    r = P(a).find((s) => s.kind === 'picture'); check('a picture', !!r); if (!r) return;
    await wait(200); await drag(mid(elOn(a, r)), on(a, 300, 480), ALT); await wait(100);
    await click(mid(elOn(a, r))); await click(mid(elOn(a, t)), { mods: SHIFT }); check('two are selected', S().sel.shapes.length === 2);
    const gap = [find(a, r).x - find(a, t).x, find(a, r).y - find(a, t).y], u = find(a, r);
    await drag(mid(elOn(a, r)), on(a + 1, u.x + u.w / 2 + 10, u.y + u.h / 2 - 20), ALT);
    const t2 = find(a + 1, t), r2 = find(a + 1, r);
    check('both go, as far apart as they were', t2 && r2 && P(a).length === 0 && near(r2.x - t2.x, gap[0]) && near(r2.y - t2.y, gap[1]), [box(t2), box(r2), gap]);
    check('the picture is drawn there', !!elOn(a + 1, r) && !!elOn(a + 1, r).querySelector('img, image, canvas'));
  }],
  ['off the pages, and Esc', async () => {
    T.goTo(a + 1); await wait(150); await press('Escape');
    const b0 = box(find(a + 1, r)).join(), undos = S().undo, v = vis(), s = T.sheets()[a + 1].el.getBoundingClientRect();
    const grey = [Math.min(v.right - 60, s.right + 200), mid(elOn(a + 1, r))[1]];
    grey[1] = v.top - 60; // (over the ribbon; the grey beside a page is a place of its own: realpark)
    await drag(mid(elOn(a + 1, r)), grey, ALT, async () => { check('over the ribbon the bottom bar says it is not on a page', $('selinfo').textContent === 'Not on a page', $('selinfo').textContent); });
    check('let go there it is back where it was', box(find(a + 1, r)).join() === b0 && S().undo === undos && !!elOn(a + 1, r), [box(find(a + 1, r)), b0]);
    check('and OpenPub says why', !$('notes').hidden && /not on a page/i.test($('notes').textContent), $('notes').textContent.slice(0, 80));
    T.goTo(a); await wait(150);
    await drag(mid(elOn(a + 1, r)), on(a, 200, 200), 0, async () => { await press('Escape'); });
    check('Esc on the way leaves it on its page', !find(a, r) && box(find(a + 1, r)).join() === b0 && !document.querySelector('.dragged') && !!elOn(a + 1, r));
    const e = elOn(a + 1, r).getBoundingClientRect(), z = find(a + 1, r);
    await drag(mid(elOn(a + 1, r)), on(a + 1, 10, 400), ALT); const h = find(a + 1, r);
    check('hanging over the edge of its own page is still allowed', h && h.x < 0, [box(h), box(z), e.width]);
    await press('z', CTRL);
  }],
  ['the list of pages', async () => {
    const th = document.querySelectorAll('.thumb')[a + 2]; th.scrollIntoView({ block: 'nearest' }); await wait(100);
    const was = box(find(a + 1, r)).join(); T.goTo(a + 1); await wait(150);
    await drag(mid(elOn(a + 1, r)), mid(th), 0, async () => { check('the page in the list lights up', th.classList.contains('dropin')); });
    check('let go on a page in the list, it is on that page at the same place', !find(a + 1, r) && box(find(a + 2, r)) && box(find(a + 2, r)).join() === was, [box(find(a + 2, r)), was]);
    check('and that page is shown', page() === a + 2 && !document.querySelector('.dropin') && inView(mid(elOn(a + 2, r))), page());
    await press('z', CTRL); await wait(120); check('Undo', !!find(a + 1, r) && !find(a + 2, r));
  }],
  ['with one page in view', async () => {
    await choose('zoom', 'fit-page'); await wait(200); T.goTo(a + 1); await wait(400);
    const from = mid(elOn(a + 1, r)), v = vis(), edge = [from[0], v.bottom - 6];
    down(from); await wait(40); await held([from[0], from[1] + 30]); await held([from[0], (from[1] + v.bottom) / 2]); await held(edge);
    const got = await until(() => { const b = T.sheets()[a + 2].el.getBoundingClientRect(); return b.top < v.top + v.height * 0.3; }, 6000);
    check('held at the bottom edge, the next page comes up', got, T.sheets()[a + 2].el.getBoundingClientRect().top);
    const to = on(a + 2, 300, 300); await held(to); await up(to); await wait(100);
    const n = find(a + 2, r); check('and takes it, under the pointer', n && !find(a + 1, r) && near(n.x + n.w / 2, 300, 12) && near(n.y + n.h / 2, 300, 12), box(n));
    check('the page it went to is the current one', page() === a + 2 && S().sel.page === a + 2, [page(), S().sel && S().sel.page]);
    const top = $('view').scrollTop; await wait(200); check('the scrolling stops when it is let go', $('view').scrollTop === top);
  }],
  ['two pages side by side', async () => {
    await click(mid($('spread'))); await wait(500); check('two pages side by side', $('spread').checked);
    const left = (a + 1) % 2 === 1 ? a + 1 : a, right = left + 1; T.goTo(left); await wait(400);
    const s = [t, r].find((x) => find(left, x) || find(right, x)), src = find(left, s) ? left : right, dst = src === left ? right : left;
    await drag(mid(elOn(src, s)), on(dst, 300, 400), ALT);
    const n = find(dst, s); check('across the fold', n && !find(src, s) && near(n.x + n.w / 2, 300, 2) && near(n.y + n.h / 2, 400, 2), box(n));
    await click(mid($('spread'))); await wait(300);
  }],
  ['linked boxes and locked ones', async () => {
    await small(); T.goTo(a); await wait(400);
    const s = P(a + 1)[0] ? [a + 1, P(a + 1)[0]] : [a + 2, P(a + 2)[0]]; T.goTo(s[0] - 1); await wait(200);
    T.select(s[0], s[1]); s[1].locked = true; await drag(mid(elOn(s[0], s[1])), on(s[0] - 1, 300, 300), 0);
    check('a locked object stays on its page', !!find(s[0], s[1]) && !find(s[0] - 1, s[1])); delete find(s[0], s[1]).locked;
    const mk = (id, y, h, chain, paras) => ({ kind: 'text', shape_type: 202, seq: 990000 + id, x: 60, y, w: 200, h, text: { story: 777001, chain, margins: [4, 4, 4, 4], valign: 'top', paras } });
    const like = JSON.parse(JSON.stringify(find(a, t) ? find(a, t).text.paras : find(a + 1, t) ? find(a + 1, t).text.paras : find(a + 2, t).text.paras));
    like[0].runs = [Object.assign({}, like[0].runs[0], { text: 'one two three four five six seven eight nine ten '.repeat(8), size: 14 })];
    const b1 = mk(1, 40, 70, 0, like), b2 = mk(2, 600, 60, 1, []); P(a).push(b1, b2); T.goTo(a); await click(mid($('zoomin'))); await wait(150); await click(mid($('zoomout'))); await wait(300); T.goTo(a); await wait(150);
    const before = elOn(a, b2).textContent.replace(/\u00ad/g, '').trim(); check('two linked boxes', before.length > 10, before);
    await drag(mid(elOn(a, b2)), on(a + 1, 160, 300), ALT); await wait(100);
    check('the second goes to the next page and still carries on the text', !!find(a + 1, b2) && elOn(a + 1, b2).textContent.replace(/\u00ad/g, '').trim() === before, elOn(a + 1, b2) && elOn(a + 1, b2).textContent.slice(0, 60));
    await press('z', CTRL); await wait(150); check('Undo brings it back with its text', !!find(a, b2) && elOn(a, b2).textContent.replace(/\u00ad/g, '').trim() === before);
  }],
]);
