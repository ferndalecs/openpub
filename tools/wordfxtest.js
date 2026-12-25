// with: realinput.js
// Effects leave words readable (0.4.17): soft edges and 3-D on WordArt and text.
//   tools\suites.ps1 wordfxtest
const fresh = async () => { T.commitEdit(); T.addPage(); await wait(200); T.select(page(), null); };
const put = async (s) => { T.addShape(s); await wait(150); return shapes()[shapes().length - 1]; };
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const fx = async (key) => { if ($('fxpop').hidden) { T.showTab('shape'); await wait(60); await tap('fxbtn'); await wait(250); } const b = $('fxpop').querySelector(`[data-fx="${key}"]`); if (!b) return false; b.scrollIntoView({ block: 'nearest' }); await wait(40); await click(mid(b)); await wait(200); return true; };
const softs = async () => { T.showTab('shape'); await wait(60); if ($('fxpop').hidden) await tap('fxbtn'); await wait(250); return [...$('fxpop').querySelectorAll('[data-fx^="s"]')].map((b) => b.dataset.fx).filter((k) => /^s[\d.]+$/.test(k) && k !== 's0'); };
suite([
  ['soft edges on WordArt', async () => {
    for (const [look, font] of [[0], [2], [0, 'Segoe UI Light'], [6], [9]]) {
      await fresh(); const w = T.wordArtOf(look, { color: 0 }); delete w.wordart.extrude; if (font) w.wordart.font = font; const s = await put(w); T.select(page(), s); hush();
      const list = await softs(), name = `look ${look} ${font || ''}`; check(name + ': some to choose', list.length >= 2, list); const most = T.softMost(live(s)); await fx(list[list.length - 1]);
      check(name + ': no more than the letters can take', live(s).soft_edge > 0 && live(s).soft_edge <= most + 0.05 && live(s).soft_edge <= OpenPub.softLimit(live(s)) * 1.02 + 0.05, [live(s).soft_edge, most, OpenPub.softLimit(live(s))]);
      if (!$('fxpop').hidden) await press('Escape'); const f = [...el(s).querySelectorAll('*')].some((x) => /url|blur/.test(x.getAttribute('filter') || getComputedStyle(x).filter || '')); check(name + ': still drawn soft', f || !!el(s).querySelector('filter, mask'));
    }
  }],
  ['3-D on WordArt', async () => {
    await fresh(); const w = T.wordArtOf(0, { color: 0 }); delete w.wordart.extrude; w.fill = { color: '#000000', opacity: 1 }; const s = await put(w); T.select(page(), s); await fx('d1');
    const x = live(s).extrude || live(s).wordart.extrude; check('its sides stand out from its front', x && x.set_off === true, x); check('not deeper than the letters are high', x && x.view && x.view.depth > 2 && x.view.depth <= 36 && x.view.depth <= live(s).h * 0.5, x);
    if (!$('fxpop').hidden) await press('Escape');
    const u = T.wordArtOf(0, { color: 0 }, 'SPORTS DAY'); delete u.wordart.extrude; u.wordart.vertical = true; Object.assign(u, { w: 300, h: 50 }); const up = await put(u); T.select(page(), null); T.select(page(), up); await fx('d1'); const y = live(up).wordart.extrude; check('upright letters: as deep as suits a letter', y && y.view.depth <= 12, y && y.view.depth); if (!$('fxpop').hidden) await press('Escape');
    const b = await put({ kind: 'shape', shape_type: 1, x: 60, y: 400, w: 160, h: 120, fill: { color: '#1f77b4', opacity: 1 } }); T.select(page(), null); T.select(page(), b); await fx('d1'); check('a shape as before', live(b).extrude && !live(b).extrude.set_off, live(b).extrude); if (!$('fxpop').hidden) await press('Escape');
  }],
  ['pictures and shapes keep Publisher’s sizes', async () => {
    await fresh(); const b = await put({ kind: 'shape', shape_type: 1, x: 60, y: 200, w: 400, h: 300, fill: { color: '#1f77b4', opacity: 1 } }); T.select(page(), b); const list = await softs(); check('all six', list.join() === 's1,s2.5,s5,s10,s25,s50', list); await fx('s50'); check('as chosen', live(b).soft_edge === 50, live(b).soft_edge); if (!$('fxpop').hidden) await press('Escape');
  }],
  ['Check finds a file that has them too strong', async () => {
    await fresh(); const w = T.wordArtOf(0, { color: 0 }); delete w.wordart.extrude; w.soft_edge = 25; const s = await put(w); const list = await T.checkFindings(), f = list.find((x) => /hard to read/i.test(JSON.stringify(x))); check('found', !!f, list.map((x) => x.title || x.what || '')); check('a Publisher file is left as it is until then', live(s).soft_edge === 25);
    if (f) { const n = S().undo; await T.fixFinding(f); await wait(150); check('put right in one step', live(s).soft_edge < 25 && S().undo === n + 1, [live(s).soft_edge, S().undo - n]); T.undo(); await wait(100); check('and back', live(s).soft_edge === 25); }
  }],
  ['words in a box', async () => {
    const box = async (o, words, color, more) => { await fresh(); const s = await put(Object.assign({ kind: 'text', shape_type: 1, x: 60, y: 200, w: 400, h: 300, text: T.newTextBody(words) }, o)); const p = live(s).text.paras[0]; Object.assign(p, more || {}); for (const r of p.runs) Object.assign(r, { color, size: 24 }); T.rerender(page()); T.select(page(), live(s)); hush(); return live(s); };
    const dark = { color: '#10305a', opacity: 1 }; let s = await box({ fill: dark }, 'Welcome', '#ffffff', { align: 'center' }); live(s).text.valign = 'middle'; T.rerender(page()); const far = OpenPub.wordLimit(live(s)); check('a white heading far from the edge: 50 pt', far > 55, far); check('all the sizes', (await softs()).length === 6); await fx('s50'); check('as chosen', live(s).soft_edge === 50 && note() === '', note()); if (!$('fxpop').hidden) await press('Escape');
    s = await box({ fill: dark }, 'White words that go right up to the sides of the box, '.repeat(12), '#ffffff'); check('white words up to the edge: a little', near(OpenPub.wordLimit(live(s)), 5.38, 0.1), OpenPub.wordLimit(live(s))); s = await box({ fill: dark, shape_type: 3 }, 'Welcome', '#ffffff', { align: 'center' }); live(s).text.valign = 'middle'; check('an oval: less than a box', OpenPub.wordLimit(live(s)) < far && OpenPub.wordLimit(live(s)) > 25, OpenPub.wordLimit(live(s)));
    // where the room can't be told: little
    const small = (what) => check(what, near(OpenPub.wordLimit(live(s)), 5.38, 0.1), OpenPub.wordLimit(live(s))), mid1 = { align: 'center' };
    s = await box({ fill: dark, shape_type: 12 }, 'SALE', '#ffffff', mid1); small('a star'); s = await box({ fill: dark }, 'Welcome', '#ffffff', mid1); live(s).text.valign = 'middle'; live(s).text.paras[0].runs[0].caps = 2; small('capitals'); delete live(s).text.paras[0].runs[0].caps; check('without them more', OpenPub.wordLimit(live(s)) > 50); live(s).text.paras[0].runs[0].tracking = 3; small('letters apart');
    s = await box({ fill: dark }, '#', '#ffffff', mid1); live(s).text.paras[0].runs[0].field = 'date:1'; small('a date'); s = await box({ fill: dark }, '', '#ffffff'); live(s).text.paras = []; live(s).text.chain = 1; small('a linked box');
    s = await box({}, 'Plain', '#000000'); delete live(s).fill; delete live(s).line; T.rerender(page()); T.select(page(), live(s)); await softs(); await fx('s10'); T.showTab('shape'); if ($('fxpop').hidden) await tap('fxbtn'); await wait(250); check('the menu shows what was chosen', $('fxsoft').value === '10', $('fxsoft').value); await press('Escape');
    // sharp words, whatever the box does
    s = await box({ fill: null, line: { color: '#000000', width: 1 } }, 'Sharp', '#000000'); check('dark words don’t limit it', OpenPub.wordLimit(live(s)) === Infinity); live(s).soft_edge = 2.5; const list = await T.checkFindings(); check('and Check says nothing', !list.some((f) => f.what === 'Words hard to read' && f.shape === live(s)));
    s = await box({}, 'Plain', '#000000'); delete live(s).fill; delete live(s).line; T.rerender(page()); T.select(page(), live(s)); await softs(); check('a plain box: Publisher’s sizes, no false reason', $('fxpop').querySelectorAll('[data-fx^="s"]').length >= 6 && !/hard to read/.test($('fxpop').textContent)); if (!$('fxpop').hidden) await press('Escape');
  }],
  ['WordArt with a shape', async () => {
    await fresh(); const w = T.wordArtOf(0, { color: 0 }); delete w.wordart.extrude; w.wordart.font = 'Calibri'; const a = await put(w), b = await put({ kind: 'shape', shape_type: 1, x: 60, y: 420, w: 300, h: 200, fill: { color: '#1f77b4', opacity: 1 } }); T.select(page(), null); T.select(page(), live(b)); T.select(page(), live(a), 'toggle'); hush(); T.showTab('shape'); await wait(80); await tap('fxbtn'); await wait(250); await fill('fxsoft', '10'); await wait(200);
    check('each has what it can take', live(b).soft_edge === 10 && live(a).soft_edge < 10, [live(a).soft_edge, live(b).soft_edge]); check('it says some have less', /^Some of the objects/.test(note()), note());
  }],
]);
