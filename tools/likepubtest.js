// Automated check of the text and line rules measured on Publisher's own designs (0.3.89), run
// inside a debug build:
//   tools\runtest.ps1 -File samples\probe\probe-compat.pub -Script tools\likepubtest.js
//   - words are split where British or American English allows it, and only when at least 18 pt of
//     the line would be left empty; Hyphenate this text (Text fit menu) switches it off and on;
//   - letters are kerned from 14 pt up only, unless the text says otherwise;
//   - a word split between two linked boxes ends in a hyphen;
//   - text goes round a picture in a group (a picture with its caption);
//   - a frame drawn inside its edge is as thick as it says;
//   - a recoloured picture is drawn in its colour, and Reset puts it back.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
(async () => {
  try {
    await wait(1200);
    T.goTo(0);
    const page = () => T.doc().pages[0];
    const copy = (x) => JSON.parse(JSON.stringify(x));
    const base = copy(page().shapes.find((s) => s.kind === 'text' && !s.from_master));
    let seq = 1000;
    const box = (x, y, w, h, text, size, more) => {
      const s = copy(base);
      Object.assign(s, { x, y, w, h, seq: ++seq, rotation: 0, fill: null, line: null, wrap: 'none' });
      const run = Object.assign(copy(base.text.paras[0].runs[0]), { text, size, font: 'Arial', bold: false, italic: false, lang: 2057 });
      delete run.kern_from;
      s.text = Object.assign(copy(base.text), { story: seq, chain: 0, valign: 'top', columns: 1, margins: [0, 0, 0, 0], wrap_with: null,
        paras: [Object.assign(copy(base.text.paras[0]), { align: 'left', left: 0, first: 0, right: 0, before: 0, after: 0, spacing: 1, runs: [run], tabs: [] })] }, more || {});
      delete s.text.fit; delete s.text.no_hyphen;
      page().shapes.push(s); return s;
    };
    const now = (s) => page().shapes.find((x) => x.seq === s.seq);
    const flow = (s) => T.shapeEl(0, now(s)).querySelector('.op-flow');
    /** The lines a box shows, as [text, right edge]. */
    const lines = (s) => {
      const out = []; const w = document.createTreeWalker(flow(s), NodeFilter.SHOW_TEXT); let last = null;
      for (let n; (n = w.nextNode());) for (let i = 0; i < n.data.length; i++) {
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const q = r.getClientRects(); if (!q.length) continue; const b = q[q.length - 1]; if (!b.width && n.data[i] !== '­') continue;
        if (last == null || b.top > last + 3) { out.push(''); last = b.top; }
        if (n.data[i] !== '­') out[out.length - 1] += n.data[i];
      }
      return out;
    };
    // the width of words in Arial, in points
    const cv = document.createElement('canvas').getContext('2d');
    const width = (t, size) => { cv.font = `${size}px Arial`; cv.fontKerning = 'none'; return cv.measureText(t).width; };

    // ---- where words are split
    const h = (w) => OpenPubHyphenate(w).split('­');
    const splits = (w, a) => { let n = 0; for (const p of h(w).slice(0, -1)) { n += p.length; if (n === a.length) return true; } return false; };
    check('a split only British English allows', splits('newsletter', 'news') && splits('customers', 'custom'), [h('newsletter'), h('customers')]);
    check('a split only American English allows', splits('articles', 'arti') && splits('stories', 'sto') && splits('editorial', 'edito'), [h('articles'), h('stories'), h('editorial')]);
    check('a word keeps all its letters', ['newsletter', 'organization', 'Personoliaeth'].every((w) => h(w).join('') === w));

    page().shapes.length = 0;
    const words = 'We had information';
    const room = width('We had ', 12);
    const split = box(40, 40, room + width('infor-', 12) + 6, 60, words, 12);
    const kept = box(40, 120, room + 17, 60, words, 12);            // 17 pt left: too little
    const small = box(40, 200, 200, 40, 'AVATAR Water To', 12);
    const large = box(40, 260, 300, 40, 'AVATAR Water To', 14);
    const told = box(40, 320, 300, 40, 'AVATAR Water To', 12);
    told.text.paras[0].runs[0].kern_from = 8;
    T.rerender(0); await wait(400);
    check('a long word is split where there is room for part of it', /infor/.test(lines(split)[0]) && lines(split).length === 2, lines(split));
    check('it goes to the next line whole when under 18 pt is left', !/i/.test(lines(kept)[0]), lines(kept));

    // ---- Hyphenate this text
    T.select(0, now(split)); T.showTab('textbox');
    $('fitbtn').click(); await wait(60);
    check('the menu has Hyphenate this text ticked', $('hyphtext').getAttribute('aria-checked') === 'true');
    $('hyphtext').click(); await wait(200);
    check('unticked, the word stays whole', !/infor/.test(lines(split)[0]) && now(split).text.no_hyphen === true, lines(split));
    $('fitbtn').click(); await wait(60);
    check('and the menu shows it', $('hyphtext').getAttribute('aria-checked') === 'false');
    $('fitbtn').click();
    T.undo(); await wait(200);
    check('Undo splits it again', /infor/.test(lines(split)[0]) && !now(split).text.no_hyphen, lines(split));

    // ---- kerning
    const kern = (s) => getComputedStyle([...flow(s).querySelectorAll('span')].find((e) => e.textContent.includes('AVATAR'))).fontKerning;
    check('12 pt letters are not kerned', kern(small) === 'none', kern(small));
    check('14 pt letters are', kern(large) !== 'none', kern(large));
    check('12 pt letters are when the text says from 8 pt', kern(told) !== 'none', kern(told));

    // ---- a word split between linked boxes
    page().shapes.length = 0;
    const one = box(40, 40, room + width('infor-', 12) + 6, 16, words, 12);
    const two = box(240, 40, 200, 60, '', 12);
    two.text.story = one.text.story; two.text.chain = 1; two.text.paras = copy(one.text.paras);
    T.rerender(0); await wait(400);
    const mark = flow(one).querySelector('.op-split');
    check('a word split between linked boxes ends in a hyphen', !!mark && getComputedStyle(mark, '::after').content === '"-"' && /infor$/.test(flow(one).textContent.replace(/­/g, '')) && /^mation/.test(flow(two).textContent.replace(/­/g, '')), [flow(one).textContent, flow(two).textContent]);
    T.select(0, now(one)); T.showTab('textbox'); $('fitbtn').click(); await wait(60);
    check('in linked boxes only the hyphens can be chosen', !$('hyphtext').disabled && document.querySelector('#fitpop [data-fit="best"]').disabled);
    $('hyphtext').click(); await wait(250);
    check('and the choice is for the whole story', now(one).text.no_hyphen === true && now(two).text.no_hyphen === true && /^information/.test(flow(two).textContent), flow(two).textContent);
    T.undo(); await wait(200);

    // ---- text round a picture in a group
    page().shapes.length = 0;
    const long = 'The quick brown fox jumps over the lazy dog and runs all the way home again. '.repeat(6);
    const text = box(40, 40, 300, 200, long, 12);
    const plain = (x, y, w, hh) => { const s = copy(text); Object.assign(s, { x, y, w, h: hh, seq: ++seq, kind: 'shape', shape_type: 1, fill: { color: '#cc0000', opacity: 1 }, wrap: 'square', wrap_dist: [9, 0, 9, 0] }); delete s.text; return s; };
    const pic = plain(200, 60, 140, 80), cap = plain(200, 142, 140, 16);
    const group = Object.assign(copy(pic), { kind: 'group', seq: ++seq, x: 200, y: 60, w: 140, h: 98, children: [pic, cap], fill: null });
    text.text.wrap_with = [pic.seq, cap.seq];
    page().shapes.push(group);
    T.rerender(0); await wait(400);
    const k = T.shapeEl(0, now(text)).getBoundingClientRect().width / 300;
    const clash = () => {
      const top = T.shapeEl(0, now(text)).getBoundingClientRect(); const w = document.createTreeWalker(flow(text), NodeFilter.SHOW_TEXT); let n, bad = [];
      while ((n = w.nextNode())) { const r = document.createRange(); r.selectNodeContents(n); for (const b of r.getClientRects()) { const x2 = (b.right - top.left) / k, y1 = (b.top - top.top) / k, y2 = (b.bottom - top.top) / k; if (y1 < 116 && y2 > 22 && x2 > 160 + 1) bad.push([y1, y2, x2].map((v) => Math.round(v * 10) / 10)); } }
      return bad;
    };
    check('text goes round a picture and its caption', !clash().length, clash());
    now(text).text.wrap_with = []; T.rerender(0); await wait(300);
    check('but not where Publisher says it has nothing in its way', clash().length > 0);

    // ---- a thick line inside the edge
    page().shapes.length = 0;
    const frame = plain(40, 40, 200, 150); frame.fill = null; frame.line = { color: '#000000', width: 15, inset: true };
    page().shapes.push(frame);
    T.rerender(0); await wait(200);
    const p = T.shapeEl(0, now(frame)).querySelector('path[vector-effect]');
    // (the browser takes this width as CSS pixels: 15 pt = 20 px)
    check('a 15 pt frame is drawn 15 pt thick', !!p && Math.abs(parseFloat(p.getAttribute('stroke-width')) - 20) < 0.01, p && p.getAttribute('stroke-width'));

    // ---- a recoloured picture
    const doc = T.doc();
    if (doc.images && doc.images.length) {
      const pict = Object.assign(plain(40, 220, 100, 80), { kind: 'picture', shape_type: 75, image: 0, fill: null, recolor: { color: '#336699' } });
      page().shapes.push(pict);
      T.rerender(0); await wait(300);
      const tinted = () => /filter/.test(T.shapeEl(0, now(pict)).innerHTML) && !!T.shapeEl(0, now(pict)).querySelector('feColorMatrix');
      check('a recoloured picture is drawn in its colour', tinted());
      T.select(0, now(pict)); T.showTab('picture'); $('picreset').click(); await wait(300);
      check('Reset takes the colour off', !now(pict).recolor && !tinted());
      T.undo(); await wait(200);
      check('and Undo puts it back', !!now(pict).recolor && tinted());

      // ---- the Recolour menu (0.3.90)
      const menu = async (key) => { T.select(0, now(pict)); T.showTab('picture'); $('recbtn').click(); await wait(200); if (!key) return; document.querySelector(`#recpop [data-rec="${key}"]`).click(); await wait(250); };
      const tint = () => [...T.shapeEl(0, now(pict)).querySelectorAll('feColorMatrix')].map((e) => e.getAttribute('values')).join();
      await menu('');
      const all = [...document.querySelectorAll('#recpop [data-rec]')];
      check('the menu shows the picture in each colour', all.length >= 9 && all.every((b) => b.querySelector('img')), all.length);
      check('...and fits in the window', (() => { const r = $('recpop').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })());
      document.querySelector('#recpop [data-rec="gray"]').click(); await wait(250);
      check('black and white takes the place of a colour', now(pict).gray === true && !now(pict).recolor && !tinted());
      await menu('#704214');
      check('sepia takes the place of black and white', !now(pict).gray && now(pict).recolor.color === '#704214' && tinted());
      const v = tint().split(' ').map(Number);
      // black becomes the colour, white stays white, red counts for a fifth of how light a point is
      check('black turns into the colour and white stays white', Math.abs(v[4] - 0x70 / 255) < 0.001 && Math.abs(v[0] + v[1] + v[2] + v[4] - 1) < 0.001 && Math.abs(v[0] / (1 - v[4]) - 0.2126) < 0.001, v.slice(0, 5));
      await menu('');
      check('the menu marks the colour it has', document.querySelector('#recpop [aria-checked="true"]').dataset.rec === '#704214');
      const other = $('reccolor'); other.value = '#8a1c22'; other.dispatchEvent(new Event('change', { bubbles: true })); await wait(250);
      check('any other colour', now(pict).recolor.color === '#8a1c22' && $('recpop').hidden);
      await menu('none');
      check('No recolour gives its own colours back', !now(pict).recolor && !now(pict).gray && !tinted());
    } else check('the sample has a picture to colour', false);
  } catch (e) { failN++; log('FAIL threw: ' + (e && e.stack)); }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
