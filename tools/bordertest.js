// Automated checks of picture borders added in the editor, 3-D WordArt (0.3.6) and WordArt
// gradients and textures (0.3.14). Run inside a
// debug build on the shapes test file (its first page has 3-D WordArt):
//   openpub.exe samples/probe/probe-shapes.pub --eval=tools/bordertest.js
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

(async () => {
  try {
    // ---- 3-D WordArt from the file
    T.goTo(0);
    await wait(800);
    const wa = T.doc().pages[0].shapes.filter((s) => s.wordart);
    const deep = wa.filter((s) => s.wordart.extrude);
    check('3-D WordArt is read with its depth', deep.length >= 6 && deep.every((s) => isFinite(s.wordart.extrude.dx) && isFinite(s.wordart.extrude.dy)), deep.length);
    const w27 = deep.find((s) => s.wordart.text === 'WordArt 27');
    check('...the depth goes the way the WordArt is turned (WordArt 27: down and to the left)', w27 && w27.wordart.extrude.dx < 0 && w27.wordart.extrude.dy > 0, w27 && w27.wordart.extrude);
    // (0.3.45: drawn in perspective from Office's 3-D settings, one layer per step of depth)
    const el27 = w27 && T.shapeEl(0, w27);
    const layers = el27 ? [...el27.querySelectorAll(':scope > .op-depth')] : [];
    const face27 = el27 && el27.querySelector(':scope > svg.op-svg');
    check('...and drawn with its sides behind the letters', layers.length >= 2 && face27 && layers.every((l) => l.compareDocumentPosition(face27) & Node.DOCUMENT_POSITION_FOLLOWING), layers.length);
    const mid = (e) => { const r = e.getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; };
    const far = layers[0] && mid(layers[0]), near = face27 && mid(face27);
    check('...turned so its right end and bottom come forward: the sides show below and to the right, as in Publisher', far && near && far[0] > near[0] && far[1] > near[1], [far, near]);
    check('...in perspective (WordArt 27 is turned in space)', face27 && /^matrix3d\(/.test(face27.style.transform) && !/,\s*1\)$/.test(face27.style.transform), face27 && face27.style.transform);
    const lit = face27 && /brightness\(([\d.]+)\)/.exec(face27.style.filter);
    check('...its face darkened by the lighting, as Publisher does', lit && +lit[1] < 0.5, face27 && face27.style.filter);
    const w24 = deep.find((s) => s.wordart.text === 'WordArt 24');
    const side24 = w24 && T.shapeEl(0, w24).querySelector(':scope > .op-depth text');
    check('white sides are lit, so they show on white paper (WordArt 24)', side24 && side24.getAttribute('fill') !== '#ffffff', side24 && side24.getAttribute('fill'));
    check('flat WordArt stays flat', wa.filter((s) => !s.wordart.extrude).length >= 10);

    // ---- what isn't drawn as in Publisher is counted and said (0.3.47): this file's WordArt
    // has three shadows of Publisher's slanted kind
    // (since 0.3.63 those three are drawn, and nothing in this file is counted: the list under
    // File > Info is shown what two 3-D shapes would give it, and what a file saved before
    // 0.3.97 may say: of WordArt shapes, all drawn now, and of soft edges, read now)
    check('nothing in this file is counted as different from Publisher any more', !T.doc().losses || Object.keys(T.doc().losses).length === 0, T.doc().losses);
    T.doc().losses = { shape_3d: 2, wordart_plain: 2, effect: 1 };
    $('filebtn').click();
    await wait(300);
    [...document.querySelectorAll('#filenav button')].find((b) => /Info/.test(b.textContent)).click();
    await wait(300);
    check('...and listed in words under File > Info', !$('infonotes').hidden && /3-D effect on 2 objects/.test($('infonotelist').textContent), $('infonotelist').textContent);
    check('...an older file is not said to draw WordArt wrongly, and says how to get its soft edges back', !/WordArt/.test($('infonotelist').textContent) && /Open the Publisher file again/.test($('infonotelist').textContent), $('infonotelist').textContent);
    $('fileback').click();
    await wait(200);

    // ---- WordArt fills (0.3.14): several colours, from the middle out, textures
    const byText = (t) => wa.find((s) => s.wordart.text === t);
    const w15 = byText('WordArt 15');
    check('a rainbow gradient keeps all its colours', w15 && w15.fill.stops && w15.fill.stops.length >= 5, w15 && w15.fill);
    const stopsDrawn = w15 && T.shapeEl(0, w15).querySelectorAll('linearGradient stop').length;
    check('...and draws them', stopsDrawn >= 5, stopsDrawn);
    const w12 = byText('WordArt 12');
    check('a "from the centre" gradient is drawn from the middle out', w12 && w12.fill.radial && !!T.shapeEl(0, w12).querySelector('radialGradient, pattern path, pattern rect'), w12 && w12.fill);
    const w26 = byText('WordArt 26');
    check('focus 50 puts the fill colour in the middle', w26 && w26.fill.stops && w26.fill.stops.length === 3 && Math.abs(w26.fill.stops[1][1] - 0.5) < 0.01, w26 && w26.fill);
    // ---- WordArt shapes (0.3.15): slant up rises from left to right, deflate pinches the middle
    const lettersOf = (s) => [...T.shapeEl(0, s).querySelectorAll('svg text')].filter((t) => /matrix/.test(t.getAttribute('transform') || ''));
    const w1 = byText('WordArt 1');
    const l1 = w1 && lettersOf(w1);
    const baseY = (t) => parseFloat(t.getAttribute('transform').split(/[ ()]+/)[6]);
    check('slant up (WordArt 1) is drawn letter by letter, rising to the right', l1 && l1.length >= 8 && baseY(l1[0]) > baseY(l1[l1.length - 1]) + 10, l1 && l1.map(baseY));
    const w3 = byText('WordArt 3');
    const l3 = w3 && lettersOf(w3);
    const kY = (t) => parseFloat(t.getAttribute('transform').split(/[ ()]+/)[4]);
    check('deflate (WordArt 3) has smaller letters in the middle', l3 && l3.length >= 8 && kY(l3[Math.floor(l3.length / 2)]) < kY(l3[0]) * 0.9, l3 && l3.map(kY));

    const w14 = byText('WordArt 14');
    const tex = w14 && T.shapeEl(0, w14).querySelector('pattern image');
    check('a textured WordArt is filled with its picture', !!tex && !!tex.getAttribute('href'), w14 && w14.fill);

    // ---- picture borders
    T.send({ cmd: 'new', width: 595.276, height: 841.89 });
    await wait(1500);
    T.addBasic(1);
    await wait(200);
    const r = T.state().sel.shape;
    T.setGeom('w', 200);
    T.setGeom('h', 120);
    T.showTab('shape');
    await wait(100);
    check('a shape can be given a picture border', !$('borderart').disabled && $('bordersize').disabled);
    const u0 = T.state().undo;
    if ($('artpop').hidden) $('borderart').click();
    document.querySelector('#artlist [data-art="a-stars"]').click();
    await wait(1500);
    check('choosing Stars puts a border of stars round it', r.border_art && r.border_art.tiles.length === 8 && r.border_art.tiles.every((t) => t === r.border_art.tiles[0]) && !r.line, r.border_art);
    const imgs = T.shapeEl(0, r).querySelectorAll('.op-borderart img');
    const resp = imgs.length ? await fetch(imgs[0].src) : null;
    check('...drawn as pictures all round', imgs.length > 20 && resp && resp.ok, [imgs.length, resp && resp.status]);
    check('...in one undo step', T.state().undo === u0 + 1, T.state().undo - u0);
    $('bordersize').value = '24';
    $('bordersize').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(300);
    check('its size can be changed', r.border_art.size === 24 && T.shapeEl(0, r).querySelectorAll('.op-borderart img').length < imgs.length, [r.border_art.size, T.shapeEl(0, r).querySelectorAll('.op-borderart img').length]);
    // a second shape with the same border uses the same picture
    T.addBasic(3);
    await wait(200);
    const e = T.state().sel.shape;
    if ($('artpop').hidden) $('borderart').click();
    document.querySelector('#artlist [data-art="a-stars"]').click();
    await wait(800);
    check('the same border on another shape reuses its picture', e.border_art && e.border_art.tiles[0] === r.border_art.tiles[0]);
    if ($('artpop').hidden) $('borderart').click();
    document.querySelector('#artlist [data-art="a-hearts"]').click();
    await wait(1200);
    check('a different design changes it', e.border_art.tiles[0] !== r.border_art.tiles[0]);
    if ($('artpop').hidden) $('borderart').click();
    document.querySelector('#artlist [data-art="none"]').click();
    await wait(300);
    check('No picture border takes it off', !e.border_art && !T.shapeEl(0, e).querySelector('.op-borderart img'));
    // kept by saving
    const json = JSON.parse(OpenPubApp.docJson());
    check('the border is saved with the publication', json.pages[0].shapes.some((s) => s.border_art && s.border_art.size === 24));
  } catch (err) {
    check('no error', false, String(err) + ' ' + err.stack);
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
