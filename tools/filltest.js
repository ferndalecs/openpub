// with: realinput.js
// Textures, pictures as fills, table styles, swapping pictures and alternative text (0.4.5), with a
// real mouse and keys:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\filltest.js
const FOLDER = OPENPUB_OUT.replace(/out\/$/, 'samples/probe/merge-pictures/');
const L = OpenPubLooks, menuItem = (t) => [...document.querySelectorAll('#ctxmenu button')].find((b) => b.textContent.startsWith(t));
const inMenu = (pop, sel) => $(pop).querySelector(sel);
const pic = (s) => el(s).querySelector('.op-pic img');
let table, box, one, two;

suite([
  ['textures', async () => {
    const seen = new Set();
    for (const t of L.TEXTURES) {
      const got = L.texture(t.id), im = new Image(); im.src = got.url; await im.decode();
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      const d = g.getImageData(0, 0, 128, 128).data, at = (x, y) => (d[(y * 128 + x) * 4] + d[(y * 128 + x) * 4 + 1] + d[(y * 128 + x) * 4 + 2]) / 3;
      // the step over the seam is no bigger than the steps inside
      let seam = 0, inside = 0;
      for (let i = 0; i < 128; i++) { seam += Math.abs(at(127, i) - at(0, i)) + Math.abs(at(i, 127) - at(i, 0)); for (const k of [31, 63, 95]) inside += (Math.abs(at(k, i) - at(k + 1, i)) + Math.abs(at(i, k) - at(i, k + 1))) / 3; }
      if (seam > inside * 1.7 + 128) check(`${t.name}: no seam`, false, [seam, inside]);
      seen.add(got.color);
    }
    check('twelve textures, all different, without a seam', seen.size === 12 && L.TEXTURES.length === 12, [...seen]);
    T.addBasic(3); await wait(80); box = S().sel.shape; Object.assign(live(box), { x: 60, y: 60, w: 160, h: 100 }); T.rerender(page()); T.select(page(), live(box)); await wait(60);
    await tap('t-shape'); await tap('texbtn'); await wait(120);
    check('the menu shows them', $('texpop').querySelectorAll('.part').length === 12 && !$('texpop').hidden);
    const r = $('texpop').getBoundingClientRect(); check('...inside the window', r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, r);
    await click(mid(inMenu('texpop', '[data-texture=oak]'))); await until(() => live(box).fill && live(box).fill.image != null);
    const f = live(box).fill;
    check('a click fills the shape', Number.isInteger(f.image) && f.tile[0] === 96 && f.color === L.texture('oak').color, f);
    check('...and it is drawn, tile by tile', !!el(box).querySelector(`pattern[width="96"] image[href*="img/${f.image}"]`));
    $('transp').value = 50; $('transp').dispatchEvent(new Event('change', { bubbles: true })); await wait(80);
    check('it can be see-through', live(box).fill.opacity === 0.5 && live(box).fill.image === f.image, live(box).fill);
    const many = T.doc().images.length;
    await tap('texbtn'); await click(mid(inMenu('texpop', '[data-texture=oak]'))); await wait(150);
    check('the same texture again is the same picture', T.doc().images.length === many && live(box).fill.image === f.image);
    T.undo(); T.undo(); T.undo(); await wait(80); check('undo takes it off', live(box).fill.image == null, live(box).fill);
  }],
  ['a picture as a fill', async () => {
    T.select(page(), live(box)); await tap('t-shape'); await tap('texbtn'); await click(mid($('texfile'))); await wait(60);
    const many = T.doc().images.length;
    aid({ cmd: 'addPictureFiles', paths: [FOLDER + 'Hills.JPG'], x: 2, y: 2 }); await until(() => T.doc().images.length > many, 8000); await wait(150);
    const got = T.doc().pages[page()].shapes.find((s) => s.kind === 'picture');
    const index = got.image; T.select(page(), got); T.removeSelected(); await wait(60);
    T.select(page(), live(box)); T.askFill(false);
    OpenPubApp.pictureAdded(index, 400, 200); await wait(100);
    const f = live(box).fill; // 160 x 100 from a picture twice as wide as tall
    check('the picture is cut to the shape, not squashed', f.image === index && f.crop && near(f.crop[0], 0.1, 0.001) && near(f.crop[2], 0.1, 0.001) && f.crop[1] === 0, f);
    const im = el(box).querySelector('pattern image');
    check('...and drawn so', near(+im.getAttribute('width'), 1.25, 0.001) && near(+im.getAttribute('x'), -0.125, 0.001), im.outerHTML.slice(0, 200));
    T.select(page(), live(box)); T.askFill(false); T.select(page(), null); OpenPubApp.pictureAdded(index, 400, 200); await wait(60);
    check('nothing is filled if something else was selected meanwhile', /Select the shape again/.test($('notes').textContent));
  }],
  ['table styles', async () => {
    T.addTable(4, 3); await wait(150); T.commitEdit(); table = S().sel.shape;
    Object.assign(live(table), { x: 60, y: 200 }); live(table).table.cells.forEach((c, i) => { c.paras[0].runs[0].text = 'W' + i; });
    T.rerender(page()); T.select(page(), live(table)); await wait(60);
    const cell = (r, c) => live(table).table.cells.find((x) => x.r0 === r && x.c0 === c);
    await tap('t-table'); await tap('tsbtn'); await wait(100);
    check('the menu shows twelve looks', $('tspop').querySelectorAll('[data-look] svg').length === 12);
    const r = $('tspop').getBoundingClientRect(); check('...inside the window', r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, r);
    await click(mid(inMenu('tspop', '[data-color="4"]'))); await wait(60);
    check('another colour redraws them and keeps the menu open', !$('tspop').hidden && !!$('tspop').querySelector('[data-look=banded] rect[fill="#9b1c1c"]'));
    await click(mid(inMenu('tspop', '[data-look=timetable]'))); await wait(100);
    check('a style: headings across and down', cell(0, 1).fill.color === '#9b1c1c' && cell(0, 1).paras[0].runs[0].color === '#ffffff' && cell(0, 1).paras[0].runs[0].bold && cell(2, 0).paras[0].runs[0].bold && cell(2, 0).fill.color === '#fbe7e4' && !cell(2, 1).fill, cell(2, 0));
    check('...lines outside thicker than inside', cell(0, 0).borders[0].width === 1.5 && cell(1, 1).borders[1].width === 0.75);
    cell(2, 1).paras[0].runs[0].bold = true;
    await tap('tsbtn'); await click(mid(inMenu('tspop', '[data-look=banded]'))); await wait(100);
    check('another style leaves nothing of the first', !cell(2, 0).paras[0].runs[0].bold && !cell(2, 0).fill && cell(1, 0).fill.color === '#fbe7e4' && !cell(1, 0).borders[2], cell(2, 0));
    check('...and words made bold stay bold', cell(2, 1).paras[0].runs[0].bold === true);
    const mates = live(table).table.cells.every((c) => { const b = live(table).table.cells.find((x) => x.r0 === c.r1 + 1 && x.c0 === c.c0); return !b || JSON.stringify(b.borders[1]) === JSON.stringify(c.borders[3]); });
    check('cells agree about the line between them', mates);
    // every style can be read
    const lum = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const bad = [];
    for (const st of L.STYLES) for (const C of OpenPubParts.COLORS) {
      const t = JSON.parse(JSON.stringify(live(table).table)); L.styleTable(t, st.id, C);
      for (const c of t.cells) { const a = lum(c.paras[0].runs[0].color), b = lum(c.fill ? c.fill.color : '#ffffff'), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (k < 3) bad.push([st.id, C.name, k.toFixed(2)]); }
    }
    check('the words can be read in every style and colour (3 to 1, bold)', !bad.length, bad.slice(0, 6));
    // a texture in some cells
    T.select(page(), live(table)); T.selectCells(1, 0, 1, 1); await wait(60);
    await tap('celltexbtn'); await click(mid(inMenu('texpop', '[data-texture=paper]'))); await until(() => cell(1, 0).fill && cell(1, 0).fill.image != null);
    check('a texture in the selected cells only', cell(1, 0).fill.image != null && cell(1, 1).fill.image === cell(1, 0).fill.image && (!cell(1, 2).fill || cell(1, 2).fill.image == null));
    T.undo(); await wait(60);
  }],
  ['swapping two pictures', async () => {
    const many = T.doc().images.length;
    aid({ cmd: 'addPictureFiles', paths: [FOLDER + 'Hills.JPG', FOLDER + 'Harbour.png'], x: 2, y: 2 }); await until(() => T.doc().images.length >= many + 2, 9000); await wait(200);
    const l = T.doc().pages[page()].shapes.filter((s) => s.kind === 'picture'); [one, two] = l;
    Object.assign(one, { x: 260, y: 60, w: 120, h: 60, alt: 'Hills', line: { color: '#ff0000', width: 3 } }); Object.assign(two, { x: 420, y: 60, w: 60, h: 120, gray: true });
    T.rerender(page()); await until(() => pic(one) && pic(one).naturalWidth && pic(two) && pic(two).naturalWidth); T.select(page(), null); await wait(80);
    const a = live(one).image, b = live(two).image, ra = pic(one).naturalWidth / pic(one).naturalHeight;
    await click(at(320, 90)); await click(at(450, 120), { mods: CTRL });
    check('two pictures selected: the Picture tab is there, to swap them', S().sel.shapes.length === 2 && !$('t-picture').hidden && true, S().sel && S().sel.shapes.length);
    await tap('swappic'); await wait(120);
    check('each is in the other\'s place', live(one).image === b && live(two).image === a && live(one).x === 260 && live(two).w === 60);
    check('...what belongs to the picture goes with it, the frame\'s line stays', live(two).alt === 'Hills' && live(one).alt === undefined && live(one).gray === true && !live(two).gray && live(one).line.width === 3 && !live(two).line);
    const c = live(two).crop || [0, 0, 0, 0]; check('...cut to fill it, not squashed', near((60 / (1 - c[0] - c[2])) / (120 / (1 - c[1] - c[3])), ra, 0.02), [c, ra]);
    T.undo(); await wait(80); check('undo puts them back', live(one).image === a && live(two).image === b);
    T.select(page(), live(one)); await tap('t-picture'); check('with one picture there is nothing to swap', $('swappic').disabled);
  }],
  ['alternative text', async () => {
    T.select(page(), null); await wait(40); await click(at(450, 120), { right: true }); await wait(80);
    check('it is on the right-click menu', !!menuItem('Alternative text')); await click(mid(menuItem('Alternative text'))); await wait(150);
    check('the box opens ready to type in, with the picture shown', !$('altask').hidden && document.activeElement === $('alttext') && !!$('altpic').querySelector('img'));
    await type('Boats, in a harbour'); await press('Enter'); await wait(80);
    check('Enter keeps the words', $('altask').hidden && live(two).alt === 'Boats, in a harbour', live(two).alt);
    check('...the screen reader and the Objects list have them', pic(two).alt === 'Boats, in a harbour');
    T.select(page(), live(two)); await tap('t-picture'); await tap('altbtn'); await wait(80); check('it shows them again', $('alttext').value === 'Boats, in a harbour');
    await click(mid($('altdeco'))); check('only decoration: nothing to type', $('alttext').disabled); await click(mid($('altok'))); await wait(80);
    check('...is remembered as such', live(two).alt === '');
    await tap('altbtn'); await press('Escape'); await wait(60); check('Esc changes nothing', $('altask').hidden && live(two).alt === '');
    delete live(one).alt; live(two).alt = 'https://example.org/boat.png'; T.rerender(page());
    const n = T.undescribed().filter((x) => x.page === page()).length;
    check('a web address is no description', n === 2, n);
    await click(mid($('filebtn'))); await click(mid(document.querySelector('#filenav [data-pane=info]'))); await click(mid($('checkpub'))); await until(() => $('checkalt'), 8000);
    check('Check says how many have none, apart from its list', !!$('checkalt') && /pictures have no alternative text/.test($('checkalt').textContent), $('checklist').textContent.slice(0, 300));
    const all = T.undescribed().length;
    await click(mid($('checkalt').querySelector('button'))); await wait(250);
    check('...and goes to the first', $('file').hidden && !$('altask').hidden && !$('altnext').hidden);
    await type('First one'); await click(mid($('altnext'))); await wait(250);
    check('...then the next', !$('altask').hidden && T.undescribed().length === all - 1 && $('alttext').value !== 'First one', [T.undescribed().length, all]);
    await press('Escape');
    live(one).alt = 'Hills & a "sun"'; live(two).alt = ''; T.rerender(page());
  }],
  ['Word documents', async () => {
    T.goTo(page());
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: OPENPUB_OUT + 'fill.docx' }); await wait(1500);
    T.exportDocx.path = OPENPUB_OUT + 'fill-same.docx'; T.exportDocx('same');
    check('they are written', await until(() => /fill-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
  }],
]);
