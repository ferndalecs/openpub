// with: realinput.js
// The large first letter of a paragraph (0.4.21): beside centred and right-aligned words, in words
// that flow round a shape, in a box too small for it, and what the highlight covers.
//   tools\suites.ps1 dropbesidetest
const box = async (paras, more) => {
  T.commitEdit(); T.select(page(), null); T.addText(); await wait(140); T.commitEdit();
  const s = S().sel.shape, p0 = s.text.paras[0], r0 = p0.runs[0], o = Object.assign({ x: 60, y: 90, w: 300, h: 160 }, more);
  Object.assign(s, { x: o.x, y: o.y, w: o.w, h: o.h }); if (o.valign) s.text.valign = o.valign;
  s.text.paras = paras.map((p) => { const q = typeof p === 'string' ? { t: p } : p; return Object.assign({}, p0, { align: 'left', after: 0, before: 0 }, q.p, { runs: [Object.assign({}, r0, { font: 'Arial', size: q.s || 16, text: q.t })] }); });
  T.select(page(), null); T.rerender(page()); await wait(80); T.select(page(), live(s)); await wait(60);
  return s;
};
const clean = async () => { T.commitEdit(); T.addPage(); await wait(200); T.select(page(), null); if ($('p-home').hidden) await tap('t-home'); };
const cursor = async (s, word, i) => { T.select(page(), live(s)); await click(letter(s, word, i || 0)); await wait(80); };
const pick = async (q) => { if ($('droppop').hidden) await tap('dropbtn'); await wait(100); await click(mid($('droppop').querySelector(q))); await wait(200); };
const lines = (n) => pick(`[data-drop="${n}"]:not([data-up])`);
const K = () => T.sheets()[page()].el.getBoundingClientRect().width / T.doc().width;
const cap = (s, n) => el(s).querySelectorAll('.op-drop')[n || 0], drop = (s, i) => live(s).text.paras[i || 0].drop;
const ink = (s, n) => cap(s, n).querySelector('.op-cap').getBoundingClientRect();
/** The lines of words (not the large letters): [left, right, top, bottom] in points of the page. */
const rows = (s) => {
  const pg = T.sheets()[page()].el.getBoundingClientRect(), k = K(), out = [], g = document.createRange();
  for (const para of el(s).querySelectorAll('.op-para')) {
    const w = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.parentElement.closest('.op-drop') || para.style.visibility === 'hidden') continue;
      g.selectNodeContents(n);
      for (const q of g.getClientRects()) if (q.width > 0.5) { const l = out.find((o) => Math.abs(o.t - (q.top - pg.top) / k) < 3); if (l) { l.l = Math.min(l.l, (q.left - pg.left) / k); l.r = Math.max(l.r, (q.right - pg.left) / k); } else out.push({ l: (q.left - pg.left) / k, r: (q.right - pg.left) / k, t: (q.top - pg.top) / k, b: (q.bottom - pg.top) / k }); }
    }
  }
  return out.sort((a, b) => a.t - b.t);
};
const at0 = (s, n) => { const q = cap(s, n).getBoundingClientRect(), pg = T.sheets()[page()].el.getBoundingClientRect(), k = K(); return { l: (q.left - pg.left) / k, r: (q.right - pg.left) / k, t: (q.top - pg.top) / k, b: (q.bottom - pg.top) / k }; };
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const block = (x, y, w, h) => { const s = { kind: 'shape', shape_type: 1, x, y, w, h, rotation: 0, fill: { color: '#c8dcff' } }; T.addShape(s, false); const n = shapes()[shapes().length - 1]; n.wrap = 'square'; T.select(page(), null); T.rerender(page()); return n; };
const doc0 = () => T.doc().pages[page()];
const LONG = 'Once upon a time the quick brown fox jumps over the lazy dog while the band plays on and the crowd in the hall sings along with every word of the old song that they all know and love so well';
suite([
  ['beside its words', async () => {
    await clean(); const s = await box([{ t: 'Cracker Races', p: { align: 'center' } }]); await cursor(s, 'Races', 1); await lines(3); T.commitEdit(); hush();
    let c = at0(s), r = rows(s)[0]; check('centred words: the letter is next to them', r.l - c.r >= -0.2 && r.l - c.r < 1.5, [c, r]);
    check('...and they are centred together', near(c.l + r.r, (60 + 150) * 2, 1.5), [c.l, r.r]);
    await cursor(s, 'Races', 1); await tap('ar'); T.commitEdit(); c = at0(s); r = rows(s)[0]; check('right-aligned words: next to them too', r.l - c.r >= -0.2 && r.l - c.r < 1.5 && r.r > 350, [c, r]);
    await cursor(s, 'Races', 1); await tap('al'); T.commitEdit(); c = at0(s); check('left-aligned: at the edge', c.l < 64 && rows(s)[0].l - c.r < 1.5, c);
    drop(s).near = undefined; live(s).text.paras[0].align = 'center'; T.rerender(page()); await wait(80); check('as in a Publisher file: the letter stays at the edge', at0(s).l < 64 && rows(s)[0].l > at0(s).r + 20, at0(s));
    const q = await box([{ t: LONG, p: { align: 'center' } }], { y: 300, h: 260 }); await cursor(q, 'quick', 1); await lines(3); T.commitEdit(); c = at0(q); const w = rows(q).filter((l) => l.t < c.b - 4); check('several lines: next to the longest, over none', w.length === 3 && near(Math.min(...w.map((l) => l.l)), c.r, 1.5) && c.l > 62, [c, w]);
    q.rotation = live(q).rotation = 30; T.rerender(page()); await wait(80); const a = cap(q).style.transform; live(q).rotation = 0; T.rerender(page()); await wait(80); check('the same in a turned box', a && a === cap(q).style.transform, [a, cap(q).style.transform]);
  }],
  ['while typing', async () => {
    await clean(); const s = await box([{ t: 'Cracker', p: { align: 'center' } }]); await cursor(s, 'acker', 2); await lines(2); const was = at0(s).l;
    await press('End'); await type(' Races'); check('the letter keeps beside the words', near(rows(s)[0].l, at0(s).r, 1.5) && at0(s).l < was - 10, [at0(s), rows(s)[0], was]);
    T.commitEdit(); check('and when the typing ends', near(rows(s)[0].l, at0(s).r, 1.5) && words(live(s).text) === 'Cracker Races', words(live(s).text));
    await click(mid(cap(s), 0.3)); await click(mid(cap(s), 0.3)); await type('T'); T.commitEdit(); check('a click on the letter, and typing before it', words(live(s).text) === 'TCracker Races' && cap(s).textContent === 'T', [words(live(s).text), cap(s).textContent]);
  }],
  ['words that flow round a shape', async () => {
    await clean(); const s = await box([{ t: LONG, s: 14 }], { h: 220 }); const b = block(260, 170, 90, 50); await cursor(s, 'quick', 1); await lines(3); T.commitEdit(); hush();
    let c = at0(s), r = rows(s); check('a shape lower down on the right: the letter is at the start', near(c.t, r[0].t, 6) && c.l < 64 && [0, 1, 2].every((i) => near(r[i].l, c.r, 1.5)) && r[3].l < 64, [c, r.slice(0, 4)]);
    live(b).x = 60; T.rerender(page()); await wait(80); c = at0(s); r = rows(s); check('lower down on the left', near(c.t, r[0].t, 6) && c.l < 64 && near(r[0].l, c.r, 1.5), [c, r[0]]);
    live(b).y = 90; T.rerender(page()); await wait(80); c = at0(s); r = rows(s); check('at the top on the left: to the right of it', near(c.t, r[0].t, 6) && c.l > 150 && near(r[0].l, c.r, 1.5), [c, r[0]]);
    live(b).x = 60; live(b).w = 300; T.rerender(page()); await wait(80); c = at0(s); r = rows(s); check('right across the top: all of it below', c.t > 138 && near(c.t, r[0].t, 8) && near(r[0].l, c.r, 1.5), [c, r[0]]);
    Object.assign(live(b), { x: 260, y: 200, w: 90 }); live(s).text.valign = 'middle'; T.rerender(page()); await wait(80); c = at0(s); r = rows(s); check('in the middle of the box', near(c.t, r[0].t, 6) && near(r[0].l, c.r, 1.5) && r[0].t > 92, [c, r[0]]);
    live(s).text.valign = 'top'; live(s).text.paras.unshift(JSON.parse(JSON.stringify(Object.assign({}, live(s).text.paras[0], { drop: undefined })))); live(s).text.paras[0].runs[0].text = 'Intro'; T.rerender(page()); await wait(80);
    await cursor(s, 'Intro', 4); await press('End'); await press('Enter'); await type('more'); c = at0(s); r = rows(s); check('typed above: it goes along with its paragraph', near(c.t, r[2].t, 6) && near(r[2].l, c.r, 1.5) && r[1].l < 64, [c, r.slice(0, 3)]); T.commitEdit();
  }],
  ['a box too small for it', async () => {
    await clean(); const s = await box([{ t: 'Summer Fair', p: { align: 'center' }, s: 28 }, { t: 'Cracker Races', p: { align: 'center' }, s: 28 }], { h: 100, valign: 'middle' }), h0 = live(s).h;
    const n0 = S().undo; await cursor(s, 'Races', 2); await lines(3); const h3 = live(s).h; check('the box is made taller, and says so', h3 > h0 + 20 && /taller/.test(note()) && drop(s, 1).lines === 3, [h0, h3, note()]);
    check('all of it shows', !el(s).querySelector('.op-text').opOverflow && at0(s).b <= live(s).y + live(s).h + 1, [at0(s), live(s).h]);
    await lines(2); const h2 = live(s).h; check('a smaller letter: less tall', h2 < h3 - 10 && h2 >= h0, [h2, h3]); await lines(0); check('none: as it was', near(live(s).h, h0, 0.01) && !drop(s, 1) && !note(), [live(s).h, h0, note()]);
    await lines(4); T.commitEdit(); await click(mid($('undo'))); await wait(150); check('Undo takes both back in one step', near(live(s).h, h0, 0.01) && !drop(s, 1), [live(s).h, h0]);
    block(60, live(s).y + h0 + 6, 300, 60); await cursor(s, 'Races', 2); await lines(4); check('something in the way: as tall as there is room for', near(live(s).h, h0, 40) && (!drop(s, 1) || drop(s, 1).lines < 4) && /room/.test(note()) && rows(s).length === 2 && !el(s).querySelector('.op-text').opOverflow, [live(s).h, drop(s, 1), note()]); T.commitEdit();
    const q = await box([{ t: 'Low down', s: 28 }], { y: T.doc().height - 50, h: 45 }); await cursor(q, 'down', 1); await lines(4); check('at the foot of the page: no room', !drop(q) && near(live(q).h, 45, 0.01) && /no room/.test(note()), [drop(q), live(q).h, note()]); T.commitEdit();
  }],
  ['one line of words', async () => {
    await clean(); hush(); const s = await box([{ t: 'Cracker Races', p: { align: 'center' }, s: 24 }], { h: 220 }); await cursor(s, 'Races', 2); await lines(3); check('it says so, and offers to stand it up', /one line/.test(note()) && $('notes').querySelector('button'), note());
    await click(mid($('notes').querySelector('button'))); await wait(200); const c = at0(s), r = rows(s)[0]; check('standing up: the words at its foot', drop(s).up === 2 && r.b > c.b - 14 && near(r.l, c.r, 1.5) && $('notes').hidden, [drop(s), c, r]); T.commitEdit();
    const q = await box([{ t: LONG }], { y: 330, h: 200 }); await cursor(q, 'quick', 1); await lines(3); check('nothing to say about a whole paragraph', !note(), note()); T.commitEdit();
    T.select(page(), null); T.select(page(), live(q)); await lines(0); check('a whole box selected', !drop(q));
  }],
  ['what the highlight covers', async () => {
    await clean(); const s = await box([{ t: 'Cracker Races', p: { align: 'center' }, s: 24 }], { h: 200 }); await cursor(s, 'Races', 2); await lines(3); const m = getComputedStyle(cap(s)).clipPath; check('only the letter while typing', /inset/.test(m), m); T.commitEdit(); check('nothing cut off after', getComputedStyle(cap(s)).clipPath === 'none', getComputedStyle(cap(s)).clipPath);
  }],
  ['beside a picture (as Publisher: tools/makeprobe44.vbs)', async () => {
    const flat = async (s) => { T.rerender(page()); await wait(90); return [at0(s), rows(s)]; }, big = (n, up) => ({ drop: Object.assign({ lines: n, letters: 1 }, up ? { up } : {}) });
    await clean(); let s = await box([{ t: 'Oh Bryngwynmawrddu a Llanfair are two of the names in the old song that they all know and love so well', s: 12, p: big(3) }], { w: 250, h: 170 }), b = block(160, 90, 150, 90), [c, r] = await flat(s);
    live(s).text.no_hyphen = true; [c, r] = await flat(s); check('a word too long for the room: it goes below, the letter stays', c.t < 96 && near(r[0].t, 94, 6) && r[1].t > c.b - 6 && r[1].l < 66, [c, r.slice(0, 3)]);
    T.select(page(), live(s)); T.removeSelected(); T.select(page(), live(b)); T.removeSelected();
    s = await box([{ t: LONG, s: 12, p: big(3) }], { w: 250, h: 170 }); b = block(82, 90, 80, 60); [c, r] = await flat(s); check('too little room before the picture: to the right of it', c.t < 96 && c.l > 162 && near(r[0].l, c.r, 2), [c, r[0]]);
    live(b).x = 175; live(b).w = 60; [c, r] = await flat(s); check('room enough: before it, with words on both sides', c.l < 66 && near(r[0].l, c.r, 2) && r[0].r > 240, [c, r[0]]);
    live(s).text.paras.unshift(JSON.parse(JSON.stringify(Object.assign({}, live(s).text.paras[0], { drop: undefined, align: 'center' })))); live(s).text.paras[0].runs[0].text = 'A heading'; Object.assign(live(b), { x: 178, y: 106, w: 60, h: 60 }); [c, r] = await flat(s); check('under a centred heading: the words are on the side of their letter', c.l < 66 && near(r[1].l, c.r, 2), [c, r.slice(0, 3)]);
    live(s).text.paras.shift(); Object.assign(live(s).text.paras[0], big(3, 2)); Object.assign(live(b), { x: 50, y: 80, w: 270, h: 60 }); [c, r] = await flat(s); check('standing up under a bar: the words at its foot', c.t > 139 && r[0].b > c.b - 10 && near(r[0].l, c.r, 2), [c, r[0]]);
    Object.assign(live(s).text.paras[0], big(3)); delete live(s).text.paras[0].drop.up; live(s).h = 700; Object.assign(live(b), { shape_type: 3, x: -220, y: -166, w: 512, h: 512, wrap: 'tight' }); [c, r] = await flat(s); check('a tall round shape with no room beside it: below, not off the side', c.r < 312 && c.t > 205 && r.length > 3, [c, r[0]]);
  }],
  ['beside a picture, more', async () => {
    const flat = async (s) => { T.rerender(page()); await wait(90); return [at0(s), rows(s)]; }, cap3 = { drop: { lines: 3, letters: 1 } };
    await clean(); let s = await box([{ t: 'Once upon a time there was a quick brown fox who', s: 12 }, { t: LONG, s: 12, p: cap3 }], { w: 250, h: 260 }), b = block(121, 90, 128, 100), [c, r] = await flat(s), under = r.filter((l) => l.t > 185);
    check('words above on both sides, no room for the letter: it goes below with its words', c.t > 188 && under.length > 3 && near(under[0].l, c.r, 2) && near(under[0].t, c.t, 7) && r.filter((l) => l.t < 185).length >= 2, [c, r.map((l) => [l.l, l.t].map(Math.round).join())]);
    Object.assign(live(b), { x: 50, y: 118, w: 270, h: 30 }); live(s).text.paras[0].runs[0].text = 'Intro'; await flat(s); await cursor(s, 'Intro', 4); await press('End'); await type(' to a story that is somewhat longer than one line of this'); c = at0(s); r = rows(s); under = r.filter((l) => l.t > c.t - 7); check('typed above it: the letter keeps with its words', c.t > 146 && near(under[0].l, c.r, 2) && near(under[0].t, c.t, 7), [c, r.slice(0, 5)]); T.commitEdit();
    T.select(page(), live(s)); T.removeSelected(); T.select(page(), live(b)); T.removeSelected();
    s = await box([{ t: 'Cracker Races', s: 16, p: { align: 'center', drop: { lines: 3, letters: 1, near: true } } }], { w: 300, h: 160 }); b = block(145, 90, 90, 60); [c, r] = await flat(s); check('centred words past the picture: the letter is not under it', c.r < 146 && r[0].l > 234, [c, r[0]]);
    T.select(page(), live(s)); T.removeSelected(); s = await box([{ t: LONG, s: 12, p: Object.assign({ left: 28, first: -28 }, cap3) }], { w: 250, h: 200 }); Object.assign(live(b), { x: 60, y: 90, w: 60, h: 60 }); doc0().shapes.push(doc0().shapes.splice(doc0().shapes.findIndex((x) => x.seq === b.seq), 1)[0]); [c, r] = await flat(s); check('a former list: clear of a picture on its left', c.l > 119 && near(r[0].l, c.r, 2), [c, r[0]]);
  }],
  ['words that jump a picture', async () => {
    const flat = async (s) => { T.rerender(page()); await wait(90); return rows(s); }, over = (r, a, z, y) => r.filter((l) => l.t < y && l.b > 92).some((l) => l.l < z - 1 && l.r > a + 1 && !l.two), pieces = (s) => { const e = T.sheets()[page()].el.getBoundingClientRect(), k = K(), out = [], g = document.createRange(), w = document.createTreeWalker(el(s).querySelector('.op-flow'), NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement.closest('.op-gap')) { const re = /\S+/g; for (let m = re.exec(n.data); m; m = re.exec(n.data)) { g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); for (const q of g.getClientRects()) if (q.width > 1) out.push([m[0], (q.left - e.left) / k, (q.right - e.left) / k, (q.top - e.top) / k, (q.bottom - e.top) / k]); } } return out; };
    const hidden = (s, b) => pieces(s).filter((q) => q[2] > live(b).x + 1 && q[1] < live(b).x + live(b).w - 1 && q[4] > live(b).y + 3 && q[3] < live(b).y + live(b).h - 3);
    await clean(); const s = await box([{ t: LONG, s: 12 }], { w: 250, h: 170 }), b = block(92, 90, 80, 60);
    for (const [x, w, size, t, al] of [[92, 80, 12, LONG, 'left'], [92, 80, 12, 'The responsibilities of representatives notwithstanding, administration of international organisations characteristically necessitates understanding', 'left'], [92, 80, 12, 'Stoke-on-Trent-and-Newcastle-under-Lyme Berwick-upon-Tweed-and-beyond Weston-super-Mare-by-the-sea', 'left'], [90, 12, 22, 'A Competition for Everybody Championship Representatives', 'justify'], [90, 12, 22, 'A Competition for Everybody Championship Representatives', 'left']]) {
      Object.assign(live(b), { x, w }); Object.assign(live(s).text.paras[0], { align: al }); Object.assign(live(s).text.paras[0].runs[0], { text: t, size }); live(s).text.no_hyphen = size === 22; await flat(s); const h = hidden(s, b); check(`no word behind it (${w} wide, ${al}, ${t.slice(0, 18)})`, !h.length && pieces(s).length > 4, h);
    }
    // (a spacer after a hyphen: the piece before it must be on the line above)
    const torn = (s) => { const g = document.createRange(), lineOf = (n, i) => { g.setStart(n, i); g.setEnd(n, i + 1); const q = g.getClientRects(); return q.length ? q[q.length - 1].top : null; }; return [...el(s).querySelectorAll('.op-gap')].filter((p) => { const a = p.previousSibling && p.previousSibling.lastChild, z = p.nextSibling && p.nextSibling.firstChild; if (!a || !z || a.nodeType !== 3 || z.nodeType !== 3 || p.previousSibling.classList.contains('op-gap') || !/[\u00ad-]$/.test(a.data) || a.data.length < 2) return false; return Math.abs(lineOf(a, a.data.length - 2) - lineOf(z, 0)) < 3; }).length; };
    let seen = 0; for (const al of ['center', 'right', 'left']) for (const t of ['The responsibilities of representatives notwithstanding, administration of international organisations characteristically necessitates understanding', 'Stoke-on-Trent-and-Newcastle-under-Lyme Berwick-upon-Tweed-and-beyond Weston-super-Mare-by-the-sea and Stratford-upon-Avon-in-Warwickshire']) { let bad = 0; for (const x of [150, 158, 166, 174]) { Object.assign(live(b), { x, w: 60 }); Object.assign(live(s).text.paras[0], { align: al }); Object.assign(live(s).text.paras[0].runs[0], { text: t, size: 12 }); live(s).text.no_hyphen = false; await flat(s); bad += torn(s); seen += [...el(s).querySelectorAll('.op-gap')].filter((p) => p.previousSibling && /[\u00ad-]$/.test(p.previousSibling.textContent)).length; } check(`a hyphen stays at the end of its line (${al}, ${t.slice(0, 9)})`, !bad, bad); }
    check('(some lines did start after a hyphen)', seen > 3, seen);
    Object.assign(live(b), { x: 92, w: 80 }); live(s).text.paras[0].align = 'left'; Object.assign(live(s).text.paras[0].runs[0], { text: LONG, size: 12 }); await flat(s); const gap = [...el(s).querySelectorAll('.op-gap')].filter((g) => g.textContent && g.nextSibling && g.previousSibling)[0], first = gap && gap.nextSibling.textContent.replace(/[\u00ad\u200b]/g, '').slice(0, 9);
    check('(a line that starts past the picture)', !!first, first); const all = words(live(s).text), at = all.indexOf(first); await cursor(s, first.split(' ')[0], 0); await press('ArrowLeft'); const c0 = T.caretNow().a.o; for (let i = 0; i < 6 && T.caretNow().a.o < at; i++) await press('ArrowRight'); const c1 = T.caretNow().a.o; await press('Backspace'); T.commitEdit(); check('Backspace there takes the character before', words(live(s).text) === all.slice(0, c1 - 1) + all.slice(c1), [at, c0, c1, words(live(s).text).slice(0, at + 12)]);
  }],
  ['the letter deleted while typing', async () => {
    await clean(); const s = await box([{ t: 'Intro', s: 12 }, { t: LONG, s: 12, p: { drop: { lines: 3, letters: 1 } } }, { t: LONG, s: 12 }], { w: 250, h: 260 }); block(260, 100, 60, 40); T.rerender(page()); await wait(80); await cursor(s, 'Intro', 2); const f = el(s).querySelector('.op-flow'), ps = f.querySelectorAll('.op-para'), end = (p) => { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let n = null; while (w.nextNode()) n = w.currentNode; return n; }, a = end(ps[0]), z = end(ps[1]); getSelection().setBaseAndExtent(a, a.data.length, z, z.data.length); await press('Delete'); await wait(80); const r = rows(s); check('no empty room is left', !cap(s) && r.length > 3 && r.every((l) => l.l < 66), r.slice(0, 5)); T.commitEdit();
  }],
  ['in a turned box beside a shape', async () => {
    await clean(); const s = await box([{ t: 'First line of it', s: 12 }, { t: LONG, s: 12, p: { drop: { lines: 3, letters: 1 } } }], { x: 100, y: 200, w: 250, h: 170 }); block(300, 230, 80, 40); T.rerender(page()); await wait(90); const w = el(s).querySelector('.op-drop'), at = () => { const e = el(s), t = e.style.transform; e.style.transform = 'none'; const q = [at0(s), rows(s)]; e.style.transform = t; return q; };
    for (const a of [90, 180, 30]) { live(s).rotation = a; T.rerender(page()); await wait(90); const [c, r] = at(), own = r.filter((l) => l.t > c.t - 3 && l.b < c.b + 6); check('turned by ' + a + ': the words keep clear of the letter', w && own.length >= 2 && own.every((l) => l.l > c.r - 1.5) && r[0].l < 106, [c, r.slice(0, 4)]); }
  }],
  ['linked boxes', async () => {
    await clean(); const s = await box([{ t: 'First line of it', s: 14 }, { t: LONG, s: 14, p: { drop: { lines: 3, letters: 1 } } }], { w: 200, h: 58 }); T.select(page(), live(s)); T.armLink(); T.linkTo(page(), null, { x: 300, y: 90 }); await wait(300); T.commitEdit();
    const q = shapes().filter((x) => x.text && x.text.story === live(s).text.story && x.seq !== s.seq)[0]; live(q).h = 260; T.rerender(page()); await wait(120); const seen = (x) => rows(x).length, all = (x) => [...el(x).querySelectorAll('.op-para')].filter((p) => p.style.visibility !== 'hidden').map((p) => p.textContent).join('').replace(/[\u00ad\u200b\u2060]/g, '');
    check('a letter that does not fit goes on with all its words', seen(s) === 1 && all(q).replace(/\s+/g, ' ').startsWith('Once upon a time'), [all(s), all(q).slice(0, 40)]);
  }],
  ['a second thought', async () => {
    await clean(); hush(); let s = await box([{ t: 'Once', s: 12 }], { w: 200, h: 24 }); await cursor(s, 'ce', 1); await lines(4); const h4 = live(s).h; await press('End'); await type(' upon a time the quick brown fox jumps over the lazy dog while the band'); check('typed beside it: all still shows', !el(s).querySelector('.op-text').opOverflow, live(s).h);
    await lines(2); check('then a smaller letter: the words still show', drop(s) && drop(s).lines === 2 && live(s).h > 40 && !el(s).querySelector('.op-text').opOverflow && rows(s).length >= 3, [h4, live(s).h, drop(s), note()]); T.commitEdit(); hush();
    s = await box([{ t: LONG + ' ' + LONG, s: 12 }], { y: 250, w: 300, h: 200 }); live(s).text.columns = 2; live(s).text.column_gap = 12; T.rerender(page()); T.select(page(), live(s)); T.fitBoxToText ? T.fitBoxToText() : $('fitbox').click(); await wait(300); const hc = live(s).h; await cursor(s, 'quick', 1); await lines(3); check('two columns: the letter fits, the box a little taller', drop(s) && drop(s).lines === 3 && hc < 160 && live(s).h < hc + 60 && new Set(rows(s).map((l) => Math.round(l.l / 40))).size > 1, [hc, live(s).h, drop(s), note()]); T.commitEdit(); hush();
  }],
  ['no room after all', async () => {
    await clean(); hush(); const s = await box([{ t: 'Low down', s: 28, p: { bullet: { text: '\u2022', font: 'Arial' }, left: 20, first: -20 } }], { y: T.doc().height - 50, h: 45 }); await cursor(s, 'down', 1); await lines(4); check('the bullet stays', !drop(s) && live(s).text.paras[0].bullet && /no room/.test(note()), [live(s).text.paras[0], note()]); T.commitEdit(); hush();
    const p = block(300, T.doc().height - 200, 60, 60), q = await box([{ t: 'In a group', s: 20 }], { y: T.doc().height - 45, h: 40 }); T.select(page(), null); T.selectMany(page(), [live(p), live(q)]); T.groupSel(); await wait(120); const g = S().sel.shape, was = [g.x, g.y, g.w, g.h].map(Math.round).join(); await click(letter(q, 'group', 1)); await click(letter(q, 'group', 1)); await wait(100); if (!S().editing) T.startEdit(page(), T.shapeEl(page(), live(q)) && S().sel.shape); await lines(4); const g2 = shapes().find((x) => x.seq === g.seq); check('a group is as it was', !drop(q) && /no room/.test(note()) && [g2.x, g2.y, g2.w, g2.h].map(Math.round).join() === was, [was, g2 && [g2.x, g2.y, g2.w, g2.h], note()]); T.commitEdit(); hush();
  }],
  ['what is close under the box', async () => {
    await clean(); hush(); const q = await box([{ t: LONG, s: 12 }], { y: 126, h: 60 }), s = await box([{ t: 'Cracker Races', p: { align: 'center' }, s: 24 }], { h: 34 }); await cursor(s, 'Races', 2); await lines(4); check('it does not grow over another box', live(s).y + live(s).h <= 126.5 && /room/.test(note()) && rows(q).length === rows(q).length, [live(s).h, note()]); T.commitEdit(); hush();
    T.select(page(), live(q)); T.removeSelected(); const b = block(60, 300, 80, 40); T.select(page(), null); T.selectMany(page(), [live(b), live(s)]); T.groupSel(); await wait(120); const h0 = s.h; await lines(3); const now = T.doc().pages[page()].shapes.flatMap((x) => x.children || []).find((x) => x.text); check('a whole group selected: its box is made taller too', now.text.paras[0].drop && now.h > h0 + 20 && /taller/.test(note()), [h0, now.h, now.text.paras[0].drop, note()]); hush();
  }],
  ['the message', async () => {
    await clean(); hush(); const s = await box([{ t: 'Cracker Races', p: { align: 'center' }, s: 24 }], { h: 220 }), q = await box([{ t: 'Another box', s: 24 }], { y: 330, h: 120 }); await cursor(s, 'Races', 2); await lines(3); T.commitEdit(); T.select(page(), live(q)); await wait(80); await click(mid($('notes').querySelector('button'))); await wait(200); check('its button does nothing to another box', !drop(q) && !drop(s).up && $('notes').hidden, [drop(q), drop(s)]);
    await cursor(s, 'Races', 2); await lines(4); $('notes').textContent = 'Your work has NOT been saved'; $('notes').hidden = false; await lines(0); check('another message stays', /NOT/.test(note()), note()); T.commitEdit(); hush();
  }],
  ['on a master page', async () => {
    await clean(); hush(); T.addPage(); await wait(200); T.setMasterMode(true); await wait(150); const s = await box([{ t: 'School News', p: { align: 'center' }, s: 24 }], { h: 40 }); const h0 = live(s).h; await cursor(s, 'News', 1); await lines(3); T.commitEdit(); await wait(100);
    const like = T.doc().pages.map((p) => p.shapes.filter((x) => x.from_master && x.text && /School News/.test(words(x.text))).map((x) => [Math.round(x.h), x.text.paras[0].drop && x.text.paras[0].drop.lines].join())).filter((x) => x.length); T.setMasterMode(false); check('every page has the taller box and the letter', like.length > 1 && live(s) && like.every((x) => x[0] === like[0][0] && parseFloat(x[0]) > h0 + 5 && x[0].endsWith(',3')), [h0, like]); hush();
  }],
  ['fitting and saving', async () => {
    await clean(); const s = await box([{ t: 'Cracker Races', p: { align: 'center', drop: { lines: 3, letters: 1, near: true } }, s: 24 }], { h: 300 }); T.select(page(), live(s)); T.fitBoxToText ? T.fitBoxToText() : $('fitbox').click(); await wait(200); const c = at0(s); check('Fit box to text: no more than the letter needs', live(s).y + live(s).h >= c.b - 1 && live(s).h < 3 * 24 * 1.5 + 22, [live(s).h, c]);
    T.exportDocx.path = OPENPUB_OUT + 'beside-same.docx'; T.exportDocx('same'); check('the Word document is written', await until(() => /beside-same/.test(note()), 9000), note());
  }],
]);
