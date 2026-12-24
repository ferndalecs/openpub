// with: realinput.js
// Page Design's additions (0.4.10): the Background menu, ready-made guides, and snapping that
// can be switched off.
//   tools\suites.ps1 backtest
const pick = async (sel) => { const b = document.querySelector(sel); b.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(b)); await wait(300); };
const pg = () => T.doc().pages[page()], back = () => el0().querySelector('.op-pagebg'), el0 = () => T.sheets()[page()].el;
const addPic = async (w, h, c) => { aid({ cmd: 'pastePicture', data: png(w, h, c) }); const n = shapes().length; await until(() => shapes().length > n); await wait(300); return shapes()[shapes().length - 1]; };
const keep = {}; for (const k of ['openpub.snap.guides', 'openpub.snap.objects', 'openpub.guides']) keep[k] = localStorage.getItem(k);
suite([
  ['colours and blends', async () => {
    await tap('t-page'); const u = S().undo; await tap('bgbtn'); await wait(400);
    const all = [...document.querySelectorAll('#bglist [data-bg]')]; check('the menu shows colours, blends and textures', all.length >= 26 && !$('bgpop').hidden, all.length);
    check('with nothing selected the picture row is off', $('bgsel').disabled);
    await click(mid(all[2])); await wait(300); const c = pg().background; check('a pale colour', /^#[0-9a-f]{6}$/i.test(c || '') && !pg().background_fill && !!back() && S().undo === u + 1 && $('bgpop').hidden, [c, S().undo - u]);
    if (pg().background_sc) check('that follows the scheme', /^[0-7]\+\d+$/.test(pg().background_sc), pg().background_sc);
    await tap('bgbtn'); await wait(300); await pick('#bglist [data-bg="b0"]'); const f = pg().background_fill;
    check('a blend of two colours takes its place', f && f.color2 && f.blend === 'soft' && !pg().background && !pg().background_sc && /gradient/.test(getComputedStyle(back()).backgroundImage), f);
    await press('z', CTRL); await wait(250); check('Undo brings the colour back', pg().background === c && !pg().background_fill);
    await tap('pgbgnone'); await wait(200); check('Remove takes it off', !pg().background && !pg().background_fill && !pg().background_sc && !back());
  }],
  ['a texture', async () => {
    await tap('t-page'); await tap('bgbtn'); await wait(300); await pick('#bglist [data-bg="t-oak"]'); await until(() => !!pg().background_fill); await wait(300);
    const f = pg().background_fill, st = back() && getComputedStyle(back()); check('is repeated over the page', f && Number.isInteger(f.image) && f.tile[0] === 96 && /url/.test(st.backgroundImage) && st.backgroundSize === '128px 128px' && /repeat/.test(st.backgroundRepeat), [f, st && st.backgroundSize, st && st.backgroundRepeat]);
    await tap('bgbtn'); await wait(300); $('pgbgall').scrollIntoView({ block: 'nearest' }); await click(mid($('pgbgall'))); await wait(400); check('and can go on every page', T.doc().pages.every((p) => p.background_fill && p.background_fill.image === f.image));
    await press('z', CTRL); await wait(300); check('in one step', T.doc().pages.filter((p) => p.background_fill).length === 1);
  }],
  ['the selected picture', async () => {
    T.addPage(); await wait(250); const p = await addPic(400, 100, '#336699'); T.select(page(), p); T.setPicture({ transparency: 0.6 }); await wait(200); const u = S().undo, n = shapes().length;
    await tap('t-page'); await tap('bgbtn'); await wait(300); check('its row is on', !$('bgsel').disabled); $('bgsel').scrollIntoView({ block: 'nearest' }); await click(mid($('bgsel'))); await wait(400);
    const f = pg().background_fill; check('it leaves the page and lies behind it', shapes().length === n - 1 && f && f.image === p.image && !S().sel && S().undo === u + 1, [shapes().length, n, f]);
    const W = T.doc().width, H = T.doc().height, vis = (400 * (1 - f.crop[0] - f.crop[2])) / (100 * (1 - f.crop[1] - f.crop[3])); check('cut to the shape of the page, not squashed', near(vis, W / H, 0.01) && near(f.crop[0], f.crop[2], 0.001), [f.crop, vis, W / H]);
    check('as faint as it was', near(f.opacity, 0.4, 0.001) && near(+getComputedStyle(back()).opacity, 0.4, 0.01), f.opacity);
    await press('z', CTRL); await wait(300); check('one Undo puts it back', shapes().length === n && !pg().background_fill && near(live(p).transparency, 0.6, 0.001));
    T.select(page(), live(p)); T.lockObject(live(p), true); await wait(100); await tap('bgbtn'); await wait(300); check('not one that is locked', $('bgsel').disabled); await press('Escape'); T.lockObject(live(p), false);
    T.select(page(), live(p)); await wait(100); await click(mid(el(p)), { right: true }); await wait(200); const m = [...$('ctxmenu').querySelectorAll('button')].find((b) => /page background/.test(b.textContent)); check('it is on the right-click menu', !!m);
    if (m) { await click(mid(m)); await wait(400); } check('and works from there', !!pg().background_fill);
    // from a file: what the program sends back
    T.addPage(); await wait(250); T.askBackground(); OpenPubApp.pictureAdded(f.image, 400, 100); await wait(300); check('a picture from a file fills the page', pg().background_fill && pg().background_fill.image === f.image && !shapes().some((s) => s.image != null) && pg().background_fill.crop.length === 4, pg().background_fill);
    T.addPage(); await wait(250); T.askBackground(); aid({ cmd: 'pastePicture', data: png(50, 50, '#aa0000') }); await until(() => shapes().length > 0, 3000); await wait(100);
  }],
  ['as it stands, and on any page', async () => {
    // left half red, right half blue
    const two = () => { const c = document.createElement('canvas'); c.width = 400; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(0, 0, 200, 200); g.fillStyle = '#0000ff'; g.fillRect(200, 0, 200, 200); return c.toDataURL('image/png').split(',')[1]; };
    const put = async () => { T.addPage(); await wait(200); aid({ cmd: 'pastePicture', data: two() }); await until(() => shapes().length > 0); await wait(300); return shapes()[0]; };
    const colours = async () => { const f = pg().background_fill, i = new Image(); i.src = 'img/' + f.image + '?v=t'; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const at = (x, y) => { const d = g.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data; return d[0] > 128 ? 'r' : d[2] > 128 ? 'b' : '?'; }; return [c.width, c.height, at(0.1, 0.1), at(0.9, 0.1), at(0.1, 0.9), at(0.9, 0.9)].join(' '); };
    for (const [name, look, want] of [['turned right', { rotation: 90 }, '200 400 r r b b'], ['turned left', { rotation: 270 }, '200 400 b b r r'], ['flipped', { flip_h: true }, '400 200 b r b r'], ['turned and flipped', { rotation: 90, flip_h: true }, '200 400 b b r r'], ['turned with its right half cut off', { rotation: 90, crop: [0, 0, 0.5, 0] }, '200 200 r r r r']]) {
      const p = await put(); Object.assign(live(p), look); T.rerender(page()); await wait(250); T.select(page(), live(p));
      await T.pictureToBackground(); await wait(150); const got = pg().background_fill ? await colours() : 'none'; check('a picture ' + name + ' is a background like that', got === want, got);
    }
    { // a photo, larger than the small pictures the page sends otherwise
      const c = document.createElement('canvas'); c.width = 2400; c.height = 1600; const g = c.getContext('2d'), d = g.createImageData(2400, 1600); for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 90; d.data[i] = i % 9600 < 4800 ? 165 + v : v; d.data[i + 1] = v; d.data[i + 2] = i % 9600 < 4800 ? v : 165 + v; d.data[i + 3] = 255; } g.putImageData(d, 0, 0);
      const data = c.toDataURL('image/jpeg', 0.92).split(',')[1]; T.addPage(); await wait(200); aid({ cmd: 'pastePicture', data }); await until(() => shapes().length > 0, 8000); await wait(500); const s = shapes()[0]; live(s).rotation = 90; T.rerender(page()); await until(() => { const i = el(live(s)).querySelector('img'); return i && i.naturalWidth > 0; }, 5000); T.select(page(), live(s));
      await T.pictureToBackground(); await wait(300); const got = pg().background_fill ? await colours() : 'none'; check('so is a large photo', data.length > 1400000 && got === '1600 2400 r r b b', [data.length, got, $('notes').textContent]);
    }
    const vis = () => { const c = pg().background_fill.crop, d = T.doc(); return (400 * (1 - c[0] - c[2])) / (200 * (1 - c[1] - c[3])) / (d.width / d.height); };
    const p = await put(); T.select(page(), p); await T.pictureToBackground(); await wait(150); const first = pg().background_fill.crop.join(); check('cut to the page', near(vis(), 1, 0.01), vis());
    await tap('t-page'); await tap('pgland'); await wait(400); check('and cut again when the page is turned', near(vis(), 1, 0.01) && pg().background_fill.crop.join() !== first, [vis(), first]); await tap('pgport'); await wait(400); check('and back', pg().background_fill.crop.join() === first, pg().background_fill.crop);
    { // cropped on one side: cut from the same part each time
      T.addPage(); await wait(200); const q = await put(); live(q).crop = [0.1, 0, 0, 0]; T.rerender(page()); await wait(250); T.select(page(), live(q)); await T.pictureToBackground(); await wait(150); const was = pg().background_fill.crop.join(); for (let i = 0; i < 2; i++) { await tap('pgland'); await wait(300); await tap('pgport'); await wait(300); }
      check('a cropped one comes back as it was too', pg().background_fill.crop.join() === was && was !== '0,0,0,0', [was, pg().background_fill.crop]);
      T.addPage(); await wait(200); const m = await put(); live(m).crop = [-0.2, 0, 0.1, 0]; T.rerender(page()); await wait(250); T.select(page(), live(m)); await T.pictureToBackground(); await wait(150); const one = vis(); await tap('pgland'); await wait(300); await tap('pgport'); await wait(300);
      check('a frame larger than its picture does not stretch it', near(one, 1, 0.01) && near(vis(), 1, 0.01), [one, vis()]);
      const f = pg().background_fill, k = 1 - f.crop[0] - f.crop[2], px = T.picturePixels(220).get(f.image); check('a cut picture is sent to the printer sharp enough', px >= Math.floor(T.doc().width / k / 72 * 220), [px, k]);
    }
    // the scheme's colour on every page; the master page's pages
    await tap('bgbtn'); await wait(300); await click(mid(document.querySelectorAll('#bglist [data-bg]')[2])); await wait(300); pg().background_sc = pg().background_sc || '1+204'; const sc = pg().background_sc;
    await tap('bgbtn'); await wait(300); $('pgbgall').scrollIntoView({ block: 'nearest' }); await click(mid($('pgbgall'))); await wait(300); check('Apply to all pages goes on following the scheme', T.doc().pages.every((q) => q.background_sc === sc), T.doc().pages.map((q) => q.background_sc)); await press('z', CTRL); await wait(300);
    T.setMasterMode(true); await wait(300); const same = T.doc().pages.filter((q) => q.master === pg().master).length; T.setPageFill({ color: '#eeeeff', color2: '#ffffff', angle: 90, blend: 'soft', opacity: 1 }); await wait(300); check('on the master page it goes on all of its pages', same > 1 && T.doc().pages.filter((q) => q.background_fill && q.background_fill.color === '#eeeeff').length === same, same);
    T.setMasterMode(false); await wait(300);
    // printing: a see-through photo behind the page goes whole
    const need = T.picturePixels(220); check('a picture behind the page is told apart for printing', need.fills instanceof Set && T.doc().pages.every((q) => !q.background_fill || q.background_fill.image == null || need.fills.has(q.background_fill.image)));
  }],
  ['guides', async () => {
    T.addPage(); await wait(250); await tap('t-page'); await tap('guidebtn'); await wait(200); const b = [...document.querySelectorAll('#glayouts button')]; check('six ready-made layouts', b.length === 6, b.length);
    await click(mid(b.find((x) => x.dataset.guides === 'head3'))); await wait(250); const g = pg().guides, L = T.layoutOf(page()), W = T.doc().width;
    check('three columns under a heading', g && g.v.length === 4 && g.h.length === 1 && near(g.v[0] - L.left, W - L.right - g.v[3], 0.1) && near(g.v[2] - g.v[1], g.v[0] - L.left, 0.1), g);
    await tap('guidebtn'); await wait(150); await click(mid(document.querySelector('[data-guides=thirds]'))); await wait(200); check('another takes their place', pg().guides.v.length === 2 && near(pg().guides.v[0], W / 3, 0.05));
    await press('z', CTRL); await wait(200); check('and Undo brings the first back', pg().guides.v.length === 4);
    await tap('guidebtn'); await wait(150); await click(mid($('guideclear'))); await wait(150); check('Clear takes them off', !pg().guides);
  }],
  ['snapping', async () => {
    T.setSnap('guides', true); T.setSnap('objects', true); T.addPage(); await wait(250);
    const L = T.layoutOf(page()), make = async (x, y) => { T.addBasic(1); await wait(120); T.commitEdit(); T.setGeom('x', x); T.setGeom('y', y); T.setGeom('w', 100); T.setGeom('h', 60); await wait(80); return shapes()[shapes().length - 1]; };
    const a = await make(200, 200), z = T.sheets()[page()].el.getBoundingClientRect().width / T.doc().width;
    const go = async (s, x, y) => { T.select(page(), null); await wait(60); const m = mid(el(s)), q = live(s); await drag(m, [m[0] + (x - q.x) * z, m[1] + (y - q.y) * z]); await wait(200); return live(s); };
    let s = await go(a, L.left + 3, 330); check('an object jumps to the margin', near(s.x, L.left, 0.2), [s.x, L.left]);
    await tap('t-page'); await tap('guidebtn'); await wait(150); check('ticked at first', $('snapguides').getAttribute('aria-checked') === 'true'); await click(mid($('snapguides'))); await wait(150);
    await go(a, 200, 330); s = await go(a, L.left + 3, 330); check('not once Snap to guides is off', near(s.x, L.left + 3, 1.6) && !near(s.x, L.left, 0.2), [s.x, L.left]);
    const o = await make(300, 500); s = await go(a, 303, 330); check('it still lines up with other objects', near(s.x, live(o).x, 0.2), [s.x, live(o).x]);
    await tap('guidebtn'); await wait(150); check('the tick has gone', $('snapguides').getAttribute('aria-checked') === 'false'); await click(mid($('snapobjects'))); await wait(150);
    await go(a, 200, 330); s = await go(a, 303, 330); check('nor with that off', !near(s.x, live(o).x, 0.2) && near(s.x, 303, 2), [s.x, live(o).x]);
    T.setSnap('guides', true); T.setSnap('objects', true);
    for (const k in keep) if (keep[k] == null) localStorage.removeItem(k); else localStorage.setItem(k, keep[k]);
  }],
]);
