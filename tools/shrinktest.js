// with: realinput.js
// Making pictures smaller (0.4.17): the box, what it does to the pictures, and Undo.
//   tools\suites.ps1 shrinktest
const fresh = async () => { T.commitEdit(); T.addPage(); await wait(200); T.select(page(), null); };
/** A photo, as base64: shades with grain in them, and a red corner top left, a blue one bottom right. */
const photo = (w, h, type) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), d = g.createImageData(w, h);
  for (let i = 0, n = 7; i < w * h; i++) { n = (n * 1103515245 + 12345) & 0x7fffffff; const x = i % w, y = (i / w) | 0; d.data.set([60 + 140 * x / w + (n >> 26), 60 + 140 * y / h + (n >> 26), 120 + (n >> 25) % 40, 255], i * 4); }
  g.putImageData(d, 0, 0); g.fillStyle = '#e00000'; g.fillRect(0, 0, w / 5, h / 5); g.fillStyle = '#0000e0'; g.fillRect(w * 0.8, h * 0.8, w / 5, h / 5);
  return c.toDataURL(type || 'image/jpeg', 0.96).split(',')[1];
};
const put = async (index, w, h, o) => { T.addShape(Object.assign({ kind: 'picture', shape_type: 75, x: 120, y: 200, w, h, image: index }, o || {})); await wait(150); return shapes()[shapes().length - 1]; };
const img = (s) => el(s).querySelector('.op-pic img');
const loaded = (s) => until(() => { const i = el(s) && img(s); return i && i.complete && i.naturalWidth; }, 8000);
/** Several photos put in the publication, one at a time (together they may be 1 MB each at most). */
const photos = async (...l) => { const got = []; for (const [w, h] of l) got.push((await T.addImages([photo(w, h)]))[0]); return got; };
const stored = async (i) => { const x = new Image(); x.src = src(i); await x.decode(); return x; };
let src = () => '';
const pixels = async (i, list) => { const x = await stored(i), c = document.createElement('canvas'); c.width = x.naturalWidth; c.height = x.naturalHeight; const g = c.getContext('2d'); g.drawImage(x, 0, 0); return list.map(([a, b]) => [...g.getImageData(Math.floor(a * c.width), Math.floor(b * c.height), 1, 1).data]); };
const say = () => $('shrsay').textContent, open = () => !$('shrinkask').hidden;
const ready = () => until(() => /They will take|can't be made/.test(say()), 20000);
const room = (t) => { const m = /([\d.]+) (MB|KB)/.exec(t); return m ? m[1] * (m[2] === 'MB' ? 1000 : 1) : NaN; };
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const gone = () => until(() => !open(), 20000);
suite([
  ['the box, and one photo', async () => {
    await fresh(); const [big] = await T.addImages([photo(2400, 1800)]); const s = await put(big, 200, 150); await loaded(s);
    { const url = img(s).src; src = (i) => url.replace(/img\/\d+/, 'img/' + i); } check('the address of a picture', src(big) === img(s).src, img(s).src);
    T.select(page(), s); T.showTab('picture'); await wait(150); check('its button', !$('picsmall').disabled); const n0 = S().undo; await tap('picsmall'); await wait(100);
    check('the box opens', open() && document.activeElement === $('shrfor') && $('shrfor').value === 'usual' && $('shrcut').checked); check('it works it out', await ready(), say());
    const [now, then] = say().split('now.').map(room); check('and says how much', now > 500 && then < now / 5, say()); check('nothing has changed yet', live(s).image === big && S().undo === n0);
    // e-mail: smaller still; Cancel leaves all as it was
    await choose('shrfor', 'small'); await wait(60); await ready(); const least = room(say().split('now.')[1]); check('for e-mail it is smaller', least < then, [least, then]); await choose('shrfor', 'best'); await wait(60); await ready(); check('for the best printing larger', room(say().split('now.')[1]) > then, say());
    await tap('shrcancel'); await wait(150); check('Cancel', !open() && live(s).image === big && S().undo === n0);
    await tap('picsmall'); await ready(); await press('Escape'); check('Esc', !open() && live(s).image === big);
    // pressed before it is worked out
    hush(); await tap('picsmall'); await tap('shrok'); check('pressed at once: remembered', await gone()); await wait(300); const fresh1 = live(s).image; check('another picture in its place', fresh1 !== big && live(s).image != null, [fresh1, say()]);
    check('one step', S().undo === n0 + 1, S().undo - n0); const x = await stored(fresh1); check('as many dots as it needs', near(x.naturalWidth, 200 / 72 * 220, 2) && near(x.naturalHeight, 150 / 72 * 220, 2), [x.naturalWidth, x.naturalHeight]); check('it says so', /instead of/.test(note()), note());
    const [red, blue, mid0] = await pixels(fresh1, [[0.1, 0.1], [0.9, 0.9], [0.5, 0.5]]); check('the same picture', red[0] > 200 && red[1] < 40 && blue[2] > 200 && blue[0] < 40 && near(mid0[0], 145, 22), [red, blue, mid0]); check('the same size on the page', live(s).w === 200 && live(s).h === 150 && !live(s).crop); await loaded(s); const num = (u) => /img\/(\d+)/.exec(u)[1]; check('drawn', num(img(live(s)).src) === String(fresh1), img(live(s)).src);
    // a second time there is nothing to gain
    T.select(page(), live(s)); await tap('picsmall'); await ready(); await wait(50); T.pictureUses(); await press('Escape');
    await click(mid($('undo'))); await wait(200); check('Undo brings the old one back', live(s).image === big); await click(mid($('redo'))); await wait(200); check('Redo', live(s).image === fresh1);
  }],
  ['cropped', async () => {
    await fresh(); const [a] = await T.addImages([photo(1600, 1200)]); const s = await put(a, 200, 150, { crop: [0.25, 0.1, 0.25, 0.4] }), t = await put(a, 100, 100, { x: 360, crop: [0.4, 0.2, 0.1, 0.1], flip_h: true }); await loaded(s);
    const seen = async (q) => { const c = live(q).crop || [0, 0, 0, 0], at = [[0.1, 0.1], [0.5, 0.5], [0.95, 0.95]].map(([x, y]) => [c[0] + x * (1 - c[0] - c[2]), c[1] + y * (1 - c[1] - c[3])]); return pixels(live(q).image, at); };
    const was = [await seen(s), await seen(t)], close = (p, q) => p.every((x, i) => x.every((v, j) => near(v, q[i][j], 34)));
    T.select(page(), live(s)); T.showTab('picture'); await tap('picsmall'); await ready(); await tap('shrok'); await gone(); await wait(300); const n = live(s).image; check('both have the new one', n !== a && live(t).image === n, [n, live(t).image]);
    // kept: 0.25..0.9 across, 0.1..0.9 down
    const c = live(s).crop, e = live(t).crop; check('the hidden edges are gone, the crop is put right', near(c[0], 0, 0.003) && near(c[2], 0.15 / 0.65, 0.003) && near(c[1], 0, 0.003) && near(c[3], 0.3 / 0.8, 0.003), c); check('the other one too', near(e[0], 0.15 / 0.65, 0.003) && near(e[1], 0.1 / 0.8, 0.003) && near(e[2], 0, 0.003) && near(e[3], 0, 0.003), e);
    const is = [await seen(s), await seen(t)]; check('the same part shows', close(was[0], is[0]) && close(was[1], is[1]), [was, is]);
    // kept, if that is what is wanted; and a crop by one alone goes altogether
    T.undo(); await wait(150); T.deletePage && T.select(page(), live(t)); T.removeSelected(); await wait(100); T.select(page(), live(s)); T.showTab('picture'); await tap('picsmall'); await wait(50); await click(mid($('shrcut'))); check('unticked', !$('shrcut').checked); await ready(); await tap('shrok'); await gone(); await wait(200); check('nothing cut away: the crop stays', live(s).crop && near(live(s).crop[0], 0.25, 1e-9), live(s).crop);
    T.undo(); await wait(150); T.select(page(), live(s)); await tap('picsmall'); await ready(); await tap('shrok'); await gone(); await wait(200); check('cut to what shows: no crop left', !live(s).crop, live(s).crop); const x = await stored(live(s).image); check('at the size of what shows', near(x.naturalWidth, 200 / 72 * 220, 4), x.naturalWidth);
  }],
  ['wherever pictures are', async () => {
    await fresh(); const [a, b, c, d, e] = await photos([2600, 3600], [1500, 1101], [1500, 1102], [1500, 1103], [1500, 1104]); const D = T.doc(), P = D.pages[page()];
    P.background_fill = { color: '#ffffff', opacity: 1, image: a }; const g = await put(b, 100, 70, { x: 40, y: 400 }); P.shapes = P.shapes.filter((s) => s !== g); P.shapes.push({ kind: 'group', shape_type: 0, x: 40, y: 400, w: 100, h: 70, seq: 990001, children: [g] });
    P.shapes.push({ kind: 'shape', shape_type: 1, x: 200, y: 400, w: 80, h: 60, seq: 990002, fill: { color: '#ffffff', opacity: 1, image: c, tile: [40, 30] } }, { kind: 'shape', shape_type: 1, x: 300, y: 400, w: 80, h: 60, seq: 990003, fill: { color: '#ffffff', opacity: 1, image: d } });
    P.shapes.push({ kind: 'picture', shape_type: 75, x: 400, y: 400, w: 60, h: 60, seq: 990004, image: e, qr: 'https://example.org' }); T.rerender(page()); await wait(300);
    const uses = T.pictureUses(); check('the background is as large as the page', near(uses.get(a).w, D.width, 0.1), uses.get(a)); check('left alone: a tile and a QR code', uses.get(c).keep && uses.get(e).keep && !uses.get(b).keep && !uses.get(d).keep);
    T.select(page(), null); $('filebtn').click(); await wait(200); document.querySelector('[data-pane="info"]').click(); await until(() => /in the file/.test($('infogrid').textContent), 5000); check('Info says how much room they take', /in the file/.test($('infogrid').textContent), $('infogrid').textContent); await tap('infosmall'); await wait(80); check('the box over it', open() && $('shronlybox').hidden); await ready(); await tap('shrok'); await gone(); await wait(400);
    const at = (q) => T.doc().pages[page()].shapes.find((s) => s.seq === q); check('background, group and fill', T.doc().pages[page()].background_fill.image !== a && at(990001).children[0].image !== b && at(990003).fill.image !== d); check('not the tile or the code', at(990002).fill.image === c && at(990004).image === e); const small = await stored(at(990001).children[0].image); check('its size', near(small.naturalWidth, 306, 3), small.naturalWidth);
    check('still in File > Info', !$('file').hidden); $('fileback') ? $('fileback').click() : await press('Escape'); await wait(200); check('nothing it doesn’t know of', [...T.pictureUses().values()].every((u) => u.shapes.length + u.fills.length > 0 || u.keep));
  }],
  ['only the ones selected; the same one larger elsewhere', async () => {
    await fresh(); const [a, b] = await photos([1400, 1000], [1400, 1002]); const s = await put(a, 100, 70), t = await put(b, 100, 70, { x: 300 }), u = await put(a, 280, 200, { x: 40, y: 420 }); await loaded(t);
    T.select(page(), null); T.select(page(), live(s)); T.showTab('picture'); await tap('picsmall'); await wait(60); check('it can be for this one only', !$('shronlybox').hidden && !$('shronly').checked && /picture selected/.test($('shronlysay').textContent)); await click(mid($('shronly'))); check('ticked', $('shronly').checked); await ready(); await tap('shrok'); await gone(); await wait(250);
    check('that one', live(s).image !== a && live(u).image === live(s).image && live(t).image === b); const x = await stored(live(s).image); check('sharp enough where it is largest', near(x.naturalWidth, 280 / 72 * 220, 3), x.naturalWidth);
    // the keys go round inside the box; what is behind it doesn't hear them
    await tap('picsmall'); await wait(60); const seen = new Set(); for (let i = 0; i < 7; i++) { await press('Tab'); seen.add(document.activeElement.id); } check('Tab stays in the box', [...seen].every((id) => /^shr/.test(id)) && seen.size >= 4, [...seen]); const n = shapes().length; await press('Delete'); await wait(80); check('Delete does nothing behind it', shapes().length === n); await press('Escape');
  }],
  ['one from the file window; never larger; another publication', async () => {
    await fresh(); const i = (await T.addImages([photo(1600, 1200)]))[0]; delete T.doc().images[i]; OpenPubApp.pictureAdded(i, 1600, 1200); await wait(200); const s = shapes()[shapes().length - 1]; check('put on the page, and known', s.image === i && !!T.doc().images[i]);
    delete T.doc().images[i]; T.select(page(), live(s)); T.showTab('picture'); await tap('picsmall'); await ready(); await tap('shrok'); await gone(); await wait(250); check('no gap in the list of pictures', live(s).image !== i && [...T.doc().images].every((x) => x && x.mime)); check('so it can be saved', !JSON.stringify(T.doc()).includes('"images":[null') && !/,null[,\]]/.test(JSON.stringify(T.doc().images)));
    // a photo saved with little care, slightly cropped
    await fresh(); const c = document.createElement('canvas'), im = new Image(); im.src = 'data:image/jpeg;base64,' + photo(1200, 900); await im.decode(); c.width = 1200; c.height = 900; c.getContext('2d').drawImage(im, 0, 0); const [low] = await T.addImages([c.toDataURL('image/jpeg', 0.35).split(',')[1]]);
    const q = await put(low, 390, 290, { crop: [0.06, 0, 0, 0] }); T.select(page(), q); T.showTab('picture'); await tap('picsmall'); await wait(50); if (!$('shronlybox').hidden) await click(mid($('shronly'))); await choose('shrfor', 'best'); await ready(); { const [a, b] = say().split('now.').map(room); check('never larger', /can't be made/.test(say()) ? $('shrok').disabled : b < a, say()); }
    // Ctrl+V doesn't reach the page behind the box
    const n = shapes().length, d = new DataTransfer(); d.setData('text/plain', 'behind'); $('shrfor').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); await wait(200); check('nothing is pasted behind it', shapes().length === n);
    check('it is still open', open()); await OpenPubApp.reload(); await wait(300); check('another publication: the box goes', !open());
  }],
]);
