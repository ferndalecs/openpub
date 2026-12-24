// with: realinput.js
// Every control does its job (0.4.13), stage 2: lines, shapes and WordArt.
//   tools\suites.ps1 controltest4
const fresh = async () => { T.commitEdit(); T.addPage(); await wait(250); };
const make = async (s) => { T.addShape(s); await wait(150); const x = S().sel.shape; T.select(page(), null); await wait(60); return x; };
const rect = (x, y, w, h, more) => make(Object.assign({ kind: 'shape', shape_type: 1, x, y, w, h, line: { color: '#000000', width: 1 } }, more));
const line = (x, y, w, h, more) => make(Object.assign({ kind: 'line', shape_type: 20, x, y, w, h, line: { color: '#000000', width: 2 } }, more));
const art = (x, y, w, h, more) => make({ kind: 'shape', shape_type: 136, x, y, w, h, fill: { color: '#1f4e79', opacity: 1 }, wordart: Object.assign({ text: 'Big Sale', font: 'Arial', size: 36 }, more) });
const pick = async (...list) => { T.select(page(), live(list[0])); for (const s of list.slice(1)) { T.state().sel.shapes.push(live(s)); } if (list.length > 1) T.rerender(page()); await wait(100); };
const note = () => ($('notes').hidden ? '' : $('notes').textContent), hush = () => { $('notes').hidden = true; };
const hand = (h) => document.querySelector(`.selbox [data-h="${h}"]`);
const scale = () => T.sheets()[page()].el.getBoundingClientRect().width / T.doc().width;
const pt = (x, y) => { const r = T.sheets()[page()].el.getBoundingClientRect(), k = scale(); return [r.left + x * k, r.top + y * k]; };
const pull = (h, dx, dy, mods, during) => { const a = mid(hand(h)), k = scale(); return drag(a, [a[0] + dx * k, a[1] + dy * k], mods, during); };
const close = (a, b, d) => Math.abs(a - b) <= (d == null ? 1.5 : d);
const ends = (s) => { s = live(s); const a = [s.flip_h ? s.x + s.w : s.x, s.flip_v ? s.y + s.h : s.y], b = [s.flip_h ? s.x : s.x + s.w, s.flip_v ? s.y : s.y + s.h]; return [a, b]; };
const ctx = async (s, name, look) => { const r = el(s).getBoundingClientRect(); await click([r.left + r.width / 2, r.top + Math.min(3, r.height / 2)], { right: true }); await wait(150); const b = [...document.querySelectorAll('#ctxmenu button')].find((x) => x.textContent.startsWith(name)); if (look || !b) return b && b.textContent; await click(mid(b)); await wait(250); return true; };
/** Opens a ribbon menu as a person does: its folded group first. */
const menu = async (tab, btn, pop) => { await tap(tab); if ($(pop).hidden) await tap(btn); await wait(250); return !$(pop).hidden; };
const inPop = async (pop, q) => { const b = $(pop).querySelector(q); if (!b) throw new Error('not there: ' + q); b.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(b)); await wait(200); };
const undo = async () => { await click(mid($('undo'))); await wait(200); };
suite([
  ['S1 lines', async () => {
    await fresh(); const s = await line(150, 200, 200, 100); await pick(s);
    check('S1 a line has a handle at each end', !!hand('tip0') && !!hand('tip1') && !hand('se'), document.querySelectorAll('.selbox .h').length);
    let u = S().undo; await pull('tip1', 40, 60); let e = ends(s); check('S1 one end is dragged, the other stays', close(e[0][0], 150) && close(e[0][1], 200) && close(e[1][0], 390, 6) && close(e[1][1], 360, 6) && S().undo === u + 1, e);
    await pull('tip1', -400, -300); e = ends(s); check('S1 past the other end', close(e[0][0], 150) && close(e[0][1], 200) && e[1][0] < 0 + 60 && e[1][1] < 120, e);
    await undo(); await undo(); await pick(s); await pull('tip1', 30, -92, SHIFT); e = ends(s); check('S1 Shift keeps it level', close(e[1][1], e[0][1], 0.1) && live(s).h < 0.1, e);
    await pull('tip1', -100, 130, SHIFT); e = ends(s); check('S1 Shift: 45 degrees', close(Math.abs(e[1][0] - e[0][0]), Math.abs(e[1][1] - e[0][1]), 0.2), e);
    const t = await line(150, 500, 200, 0); await pick(t); check('S1 a level line has a turning handle clear of it', !!hand('rot') && Math.abs(mid(hand('rot'))[1] - mid(hand('tip0'))[1]) > 15);
    const m = mid(hand('tip0')), n = mid(hand('tip1')), c = [(m[0] + n[0]) / 2, (m[1] + n[1]) / 2]; await drag(mid(hand('rot')), [c[0] + 80, c[1]], SHIFT); check('S1 it turns the line', close(((live(t).rotation || 0) % 180 + 180) % 180, 90, 1), live(t).rotation);
    const r = await rect(300, 600, 100, 60), l = await line(100, 700, 100, 40); await pick(l); await pull('tip1', 100 - 3, -80 + 2); e = ends(l); check('S1 an end snaps to an object', close(e[1][0], 300, 0.6) || close(e[1][1], 660, 0.6), e); void r;
  }],
  ['S3 yellow handles', async () => {
    await fresh(); const b = await rect(150, 150, 160, 90, { shape_type: 61, fill: { color: '#ffffff', opacity: 1 } }); await pick(b);
    check('S3 a speech bubble has a yellow handle', !!hand('adj0'), document.querySelectorAll('.selbox .h.adj').length); const u = S().undo, at = mid(hand('adj0')); const to = pt(420, 330); await drag(at, to);
    check('S3 its point goes where it is dragged', (live(b).adjust || []).length >= 2 && S().undo === u + 1 && Math.hypot(mid(hand('adj0'))[0] - to[0], mid(hand('adj0'))[1] - to[1]) < 5, [live(b).adjust, mid(hand('adj0')), to]); check('S3 the box itself stays', close(live(b).x, 150) && close(live(b).w, 160)); await undo();
    const r = await rect(150, 420, 160, 90, { shape_type: 2 }); await pick(r); const was = JSON.stringify(live(r).adjust || null); await pull('adj0', 14, 0); check('S3 round corners get rounder', !!live(r).adjust && JSON.stringify(live(r).adjust) !== was && live(r).adjust[0] > 3600, live(r).adjust);
    for (const [type, name] of [[13, 'block arrow'], [12, 'star'], [106, 'thought bubble'], [16, 'cube']]) { const s = await rect(350, 420, 120, 90, { shape_type: type }); await pick(s); const h = hand('adj0'); if (!h) { if (type !== 12) check('S3 a handle on a ' + name, false); await tap('del'); continue; } await pull('adj0', 8, 8); check('S3 it changes a ' + name, !!live(s).adjust, live(s).adjust); await press('Delete'); await wait(80); }
    const f = await rect(150, 560, 160, 90, { shape_type: 61, flip_h: true, rotation: 30 }); await pick(f); const goal = pt(380, 700); await drag(mid(hand('adj0')), goal); check('S3 turned and flipped too', Math.hypot(mid(hand('adj0'))[0] - goal[0], mid(hand('adj0'))[1] - goal[1]) < 6, [mid(hand('adj0')), goal]);
  }],
  ['S5 S12 depth and shadow', async () => {
    await fresh(); const s = await rect(150, 150, 120, 80, { fill: { color: '#ffcc00', opacity: 1 } }); await pick(s); check('the Effects menu opens', await menu('t-shape', 'fxbtn', 'fxpop'));
    await inPop('fxpop', '[data-look="h1"], [data-key="h1"], [title="Soft shadow going down, right"]'); check('S12 a soft shadow', live(s).shadow && live(s).shadow.blur === 6 && live(s).shadow.dx === 3, live(s).shadow);
    if ($('fxpop').hidden) await menu('t-shape', 'fxbtn', 'fxpop'); await fill('fxshblur', '12'); await wait(200); await fill('fxshclear', '25'); await wait(200); await fill('fxshaway', '10'); await wait(200); check('S12 the menu stays open', !$('fxpop').hidden); await choose('fxshdir', '180'); await wait(250);
    const q = live(s).shadow; check('S12 softness, strength, distance, direction', q && q.blur === 12 && close(q.opacity, 0.75, 0.01) && close(q.dx, -10, 0.1) && close(q.dy, 0, 0.1), q); await press('Escape'); await wait(150); check('S12 Esc closes it', $('fxpop').hidden); await press('Escape');
    const w = await art(150, 350, 260, 70, { extrude: { dx: 10, dy: 10 } }); await pick(w); await menu('t-shape', 'fxbtn', 'fxpop'); const none = [...$('fxpop').querySelectorAll('button')].filter((b) => /None$/.test(b.textContent.trim())); check('S5 WordArt has a 3-D choice', none.length >= 3 && [...$('fxpop').querySelectorAll('h3')].some((h) => /^3-D/.test(h.textContent)), none.length);
    const last = [...$('fxpop').querySelectorAll('h3')].find((h) => /^3-D/.test(h.textContent)); let cells = last && last.nextElementSibling; cells.querySelectorAll('button')[2].scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(cells.querySelectorAll('button')[2])); await wait(300); check('S5 its depth can be changed', live(w).wordart.extrude && !!live(w).wordart.extrude.view, live(w).wordart.extrude);
    if ($('fxpop').hidden) await menu('t-shape', 'fxbtn', 'fxpop'); $('fxdepth').scrollIntoView({ block: 'nearest' }); await wait(60); await fill('fxdepth', '30'); await wait(300); check('S5 and typed', live(w).wordart.extrude.view.depth === 30, live(w).wordart.extrude);
    if ($('fxpop').hidden) await menu('t-shape', 'fxbtn', 'fxpop'); cells = [...$('fxpop').querySelectorAll('h3')].find((h) => /^3-D/.test(h.textContent)).nextElementSibling; cells.querySelector('button').scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(cells.querySelector('button'))); await wait(300); check('S5 or taken off', !live(w).wordart.extrude, live(w).wordart.extrude); await press('Escape');
  }],
  ['S6 S20 several, and keys while sizing', async () => {
    await fresh(); const a = await rect(100, 100, 100, 60), b = await rect(260, 200, 60, 40); await pick(a, b); check('S6 several have sizing handles', !!hand('se')); await tap('t-shape'); await fill('gw', '4'); await wait(250); check('S6 a typed width is for each', close(live(a).w, live(b).w, 0.05) && close(live(a).w, 4 * 72 / 2.54, 0.2) && live(a).h === 60, [live(a).w, live(b).w]);
    await undo(); await press('Escape'); await press('Escape'); await pick(a, b); let u = S().undo; await pull('se', 220, 140, SHIFT); check('S6 dragged together', S().undo === u + 1 && close(live(a).x, 100) && close(live(b).w / live(a).w, 0.6, 0.02) && live(a).w > 150, [live(a), live(b)].map((s) => [s.x, s.y, s.w, s.h])); await undo();
    await pick(a); await pull('e', 20, 0, CTRL); check('S20 Ctrl: from the middle', close(live(a).x, 80, 5) && close(live(a).x + live(a).w / 2, 150, 0.6), [live(a).x, live(a).w]); await undo();
    const c = await rect(300, 400, 100, 60, { fill: { color: '#cccccc', opacity: 1 } }); const p = pt(350, 430); await drag(p, [p[0] + 90, p[1] + 14], SHIFT); check('S20 Shift: straight across', close(live(c).y, 400, 0.1) && live(c).x > 330, [live(c).x, live(c).y]);
    T.select(page(), null); await click(pt(live(c).x + 50, 430)); await click(pt(live(c).x + 50, 430), { mods: SHIFT }); check('S20 Shift+click takes it out', !S().sel); 
  }],
  ['S10 S11 S21 fill and outline', async () => {
    await fresh(); const s = await rect(150, 150, 200, 100, { fill: { color: '#ff0000', opacity: 1 } }); await pick(s); await tap('t-shape'); await choose('graddir', '225'); await wait(200); check('S10 other corners', live(s).fill.angle === 225 && !!live(s).fill.color2, live(s).fill);
    await choose('graddir', 'middle'); await wait(200); check('S10 edges to middle', live(s).fill.radial && $('graddir').value === 'middle', live(s).fill); T.setGradient(undefined, '#00ff00'); await wait(150); check('S10 a second colour keeps it', live(s).fill.radial && live(s).fill.color2 === '#00ff00', live(s).fill);
    live(s).fill = { color: '#ff0000', opacity: 1, color2: '#0000ff', angle: 90, stops: [[0, '#ff0000'], [0.5, '#ffff00'], [1, '#0000ff']] }; T.rerender(page()); await pick(s); await choose('graddir', '180'); await wait(200); check('S10 the colours of a file stay', (live(s).fill.stops || []).length === 3 && live(s).fill.angle === 180, live(s).fill);
    live(s).fill.angle = 33; T.rerender(page()); $('view').focus(); T.select(page(), null); await wait(60); await pick(s); check('S10 its own direction is not called another', $('graddir').value === 'asis', $('graddir').value); await choose('pattern', '8888888888888888'); await wait(200); check('S10 a pattern can have its other colour', !$('fill2').disabled); T.setGradient(undefined, '#00aa00'); await wait(150); check('S10 and gets it', live(s).fill.back === '#00aa00' && !!live(s).fill.pattern, live(s).fill);
    await menu('t-shape', 'linemore', 'linepop'); await fill('linew', '7.5'); await wait(200); check('S11 any width', live(s).line.width === 7.5 && $('linewidth').value === '7.5' && /7\.5/.test($('linewidth').selectedOptions[0].textContent), [live(s).line, $('linewidth').value]);
    if ($('linepop').hidden) await menu('t-shape', 'linemore', 'linepop'); await inPop('linepop', '[data-compound="1"]'); check('S11 a double line', live(s).line.compound === 1, live(s).line); await menu('t-shape', 'linemore', 'linepop'); await inPop('linepop', '[data-compound="0"]'); check('S11 and one again', !live(s).line.compound, live(s).line);
    const l = await line(150, 400, 200, 0); await pick(l); await menu('t-shape', 'linemore', 'linepop'); await choose('tipend', '4'); await wait(150); if ($('linepop').hidden) await menu('t-shape', 'linemore', 'linepop'); await choose('tipendsize', '2'); await wait(150); check('S21 a big dot at the end', live(l).line.end_arrow === 4 && live(l).line.end_arrow_w === 2 && live(l).line.end_arrow_l === 2, live(l).line);
    { const d = JSON.parse(OpenPubApp.docJson()); check('S21 kept in the file', d.pages[page()].shapes.some((x) => x.line && x.line.end_arrow === 4 && x.line.end_arrow_w === 2)); } await press('Escape'); await press('Escape'); await pick(l); await choose('arrows', 'both'); await wait(200); check('S21 both ends: the kind stays', live(l).line.end_arrow === 4 && live(l).line.start_arrow === 4, live(l).line);
  }],
]);
