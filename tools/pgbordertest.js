// with: realinput.js
// Page Design > Page border and Background (0.4.11): every kind of border, its colour, width and
// place, taking it off again, a background of one's own, and taking that off.
//   tools\suites.ps1 pgbordertest
const pick = async (sel) => { const b = typeof sel === 'string' ? document.querySelector(sel) : sel; b.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(b)); await wait(300); };
const pg = () => T.doc().pages[page()], el0 = () => T.sheets()[page()].el, back = () => el0().querySelector('.op-pagebg');
const mine = () => T.bordersOf(page()), b0 = () => mine()[0], W = () => T.doc().width, H = () => T.doc().height;
const tile = (k) => document.querySelector(`#pgblist [data-border="${k}"]`), on = () => [...document.querySelectorAll('#pgblist [aria-pressed=true]')].map((b) => b.dataset.border).join();
const open = async (b, p) => { if ($(p).hidden) await tap(b); await wait(250); return !$(p).hidden; };
const put = async (id, v) => { const e = $(id); e.scrollIntoView({ block: 'nearest' }); await click(mid(e)); e.select(); await type(v); await press('Enter'); await wait(250); };
const set = async (id, v) => { const e = $(id); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); await wait(250); };
suite([
  ['the menu', async () => {
    T.addPage(); await wait(300); await tap('t-page'); const n = shapes().length;
    check('opens', await open('pgborder', 'pgborderpop')); check('with nothing on the page yet', shapes().length === n && on() === 'none' && $('pbsel').disabled && $('pball').disabled, on());
    const all = [...document.querySelectorAll('#pgblist [data-border]')]; check('twelve kinds of line and twenty of pictures, each with its drawing', all.length === 32 && all.every((b) => b.querySelector('svg')), all.length);
    const r = $('pgborderpop').getBoundingClientRect(); check('it fits the window', r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, [r.left, r.right, r.bottom]);
  }],
  ['every line', async () => {
    const want = { thin: [0.75, 0, 0], medium: [1.5, 0, 0], thick: [4.5, 0, 0], double: [4.5, 1, 0], triple: [6, 4, 0], thickthin: [6, 2, 0], thinthick: [6, 3, 0], dash: [2.25, 0, 6], dot: [3, 0, 5], dashdot: [2.25, 0, 8], round: [3, 0, 0] };
    await tap('t-page'); await open('pgborder', 'pgborderpop'); const bad = [];
    for (const k in want) { await pick(`#pgblist [data-border="${k}"]`); const l = b0() && b0().line; if (mine().length !== 1 || !l || l.width !== want[k][0] || (l.compound || 0) !== want[k][1] || (l.dash || 0) !== want[k][2] || on() !== k || $('pgborderpop').hidden || (b0().shape_type === 2) !== (k === 'round')) bad.push([k, on(), mine().length, l]); }
    check('goes on in its turn, one border at a time, and the menu stays open', !bad.length, bad);
    check('evenly inside the edge', Math.abs(b0().x * 2 + b0().w - W()) < 0.1 && Math.abs(b0().y * 2 + b0().h - H()) < 0.1 && b0().x === 36, b0());
    check('not selected, so Page Design stays', !S().sel && !$('p-page').hidden);
  }],
  ['its colour, width and place', async () => {
    await open('pgborder', 'pgborderpop'); await pick('#pgblist [data-border="double"]'); await pick('#pbcolor'); await wait(200); check('the colours open over the menu', !$('swatchpop').hidden && !$('pgborderpop').hidden);
    await click(mid($('swatchpop').querySelectorAll('.sw button')[14])); await wait(300); check('a colour', b0().line.color !== '#000000' && b0().line.compound === 1 && !$('pgborderpop').hidden, b0().line);
    const c = b0().line.color; await put('pbwidth', '9'); check('a width', b0().line.width === 9 && b0().line.compound === 1, b0().line);
    await put('pbgap', '2'); check('how far in', Math.abs(b0().x - 2 * 72 / 2.54) < 0.1 && Math.abs(b0().w + 2 * b0().x - W()) < 0.1, b0());
    await put('pbgap', '99'); check('not further than fits', b0().w > 50 && b0().h > 50 && Math.abs(b0().x * 2 + b0().w - W()) < 0.1, b0()); await put('pbgap', '1');
    await put('pbwidth', 'wide'); check('words that are no width change nothing', b0().line.width === 9, b0().line.width);
    await pick('#pgblist [data-border="dash"]'); check('another kind keeps the colour and the place', b0().line.color === c && Math.abs(b0().x - 72 / 2.54) < 0.1 && !b0().line.compound, b0());
    await press('Escape'); await wait(150); check('Esc closes the menu', $('pgborderpop').hidden);
    await press('z', CTRL); await wait(300); check('Undo goes back a step', b0().line.compound === 1 && b0().line.width === 9, b0().line);
  }],
  ['pictures', async () => {
    await open('pgborder', 'pgborderpop'); await pick('#pgblist [data-border="a-stars"]'); await until(() => b0() && b0().border_art); await wait(300);
    check('stars take the place of the line', mine().length === 1 && b0().border_art.tiles.length === 8 && !b0().line && on() === 'a-stars', [on(), b0()]);
    check('they have a size, and a colour', !$('pbcolor').disabled && /pictures/.test($('pbwhat').textContent) && $('pbwidth').value === '16', $('pbwidth').value);
    await put('pbwidth', '30'); check('which can be changed', b0().border_art.size === 30, b0().border_art.size);
    await pick('#pgblist [data-border="a-hearts"]'); await until(() => on() === 'a-hearts'); check('hearts, as big', b0().border_art.size === 30 && mine().length === 1);
    await pick('#pgblist [data-border="none"]'); check('No border takes it off', !mine().length && on() === 'none' && !$('pgborderpop').hidden, mine());
    await press('Escape');
  }],
  ['all pages', async () => {
    await open('pgborder', 'pgborderpop'); await pick('#pgblist [data-border="thick"]'); const u = S().undo; await pick('#pball'); await wait(400);
    const each = () => T.doc().pages.map((p, i) => T.bordersOf(i).length); check('every page gets it, once, in one step', each().every((n) => n === 1) && S().undo === u + 1, [each(), S().undo - u]);
    const seqs = T.doc().pages.map((p, i) => T.bordersOf(i)[0].seq); check('each its own', new Set(seqs).size === seqs.length);
    await open('pgborder', 'pgborderpop'); await pick('#pbnone'); check('and every page loses it', each().every((n) => !n)); await press('z', CTRL); await wait(400); check('Undo puts them back', each().every((n) => n === 1), each());
  }],
  ['the rest', async () => {
    await open('pgborder', 'pgborderpop'); await pick('#pbsel'); check('Select the border', S().sel && live(b0()) === live(shapes()[shapes().indexOf(b0())]) && $('pgborderpop').hidden);
    T.lockObject(live(b0()), true); await tap('t-page'); await open('pgborder', 'pgborderpop'); await pick('#pgblist [data-border="none"]'); check('a locked one stays', mine().length === 1); T.lockObject(live(b0()), false);
    await press('Escape'); T.select(page(), null); const w = W(), gap = b0().x; T.setPageSize(H(), w); await wait(600); check('it fits the page when that is turned', Math.abs(b0().x - gap) < 0.1 && Math.abs(b0().w + 2 * gap - W()) < 0.1 && Math.abs(b0().h + 2 * gap - H()) < 0.1, b0());
    await press('z', CTRL); await wait(500);
    delete live(b0()).role; check('an outline round the page from before counts', mine().length === 1);
    T.insertPart('b-round'); await wait(300); T.select(page(), null); check('one from Insert > Borders takes the place of the old one', mine().length === 1 && mine()[0].shape_type === 2, mine().length); await tap('t-page'); await open('pgborder', 'pgborderpop'); await pick('#pgblist [data-border="none"]'); check('No border takes it', !mine().length, mine()); await press('Escape');
    T.addShape({ kind: 'shape', shape_type: 1, x: 100, y: 100, w: 200, h: 100, line: { color: '#000000', width: 1 } }); await wait(200); check('a small box is no page border', !mine().length);
  }],
  ['borders that hold something', async () => {
    T.select(page(), null); T.borderEverywhere(true); await wait(200); await T.setPageBorder('thick'); const b = b0(); live(b).text = T.newTextBody(); live(b).text.paras[0].runs[0].text = 'My words'; live(b).fill = { color: '#ffeeaa', opacity: 1 };
    const p = page(), other = p ? 0 : 1, n = T.doc().pages[other].shapes.length; T.borderEverywhere(false); await wait(300); const o = T.bordersOf(other)[0], own = T.doc().pages[other].shapes.filter((s) => !s.from_master);
    check('on the other pages it is under everything, without the words', o && !o.text && own[0] === o && T.doc().pages[other].shapes.length === n + 1, o);
    await T.setPageBorder('none'); check('No border takes the line, not the words', !mine().length && shapes().some((s) => s.seq === b.seq && !s.line && s.text), shapes().length); T.undo(); T.undo(); await wait(300);
    await T.setPageBorder('none'); T.addShape({ kind: 'shape', shape_type: 1, x: 20, y: 20, w: W() - 40, h: H() - 40, line: { color: '#000000', width: 5 } }); T.addShape({ kind: 'shape', shape_type: 1, x: 28, y: 28, w: W() - 56, h: H() - 56, line: { color: '#000000', width: 1 } }); T.select(page(), null); await wait(200);
    await tap('t-page'); await open('pgborder', 'pgborderpop'); check('two frames, one in the other', mine().length === 2); await put('pbwidth', '3'); check('only the one shown changes width', mine().map((s) => s.line.width).join() === '5,3', mine().map((s) => s.line.width));
    await pick('#pgblist [data-border="none"]'); const u = S().undo; await put('pbwidth', '6'); check('a width where there is no border makes one, in one step', b0() && b0().line.width === 6 && S().undo === u + 1, S().undo - u); await press('Escape');
    T.setMasterMode(true); await wait(500); await T.setPageBorder('thick'); live(b0()).text = T.newTextBody(); T.setMasterMode(false); await wait(500);
    check('a border on the master page stays when that is closed', T.bordersOf(page(), true).length === 1, T.bordersOf(page(), true).length); await tap('t-page'); await open('pgborder', 'pgborderpop'); check('and the menu says so', !$('pbnote').hidden);
  }],
  ['the publication\'s own picture borders', async () => {
    await press('Escape'); const p = page(); await T.setPageBorder('none'); const im = await T.addImages([png(20, 20, '#cc3300').replace(/^data:[^,]*,/, '')]); T.addShape({ kind: 'shape', shape_type: 1, x: 36, y: 36, w: W() - 72, h: H() - 72, border_art: { tiles: new Array(8).fill(im[0]), size: 14, long: [0, 2, 0, 0, 0, 2, 0, 0] } }); T.select(p, null); await wait(300);
    await tap('t-page'); await open('pgborder', 'pgborderpop'); check('is in the menu, chosen', on() === 'doc:0', on()); await pick('#pgblist [data-border="a-hearts"]'); await until(() => on() === 'a-hearts');
    await pick('#pgblist [data-border="doc:0"]'); check('and can be put back, as it was', b0().border_art.tiles[0] === im[0] && b0().border_art.long && b0().border_art.long[1] === 2 && on() === 'doc:0', [on(), b0().border_art]);
  }],
  ['the background', async () => {
    T.setPageBackground(null, true); await wait(200);
    T.select(page(), null); await tap('t-page'); await open('bgbtn', 'bgpop'); const st = () => [...document.querySelectorAll('#bglist [aria-pressed=true]')].map((b) => b.dataset.bg).join();
    check('none to begin with', st() === 'none' && $('pgbgnone').disabled, st());
    await pick('#bglist [data-bg="white"]'); check('white', pg().background === '#ffffff' && !!back() && !$('pgbgnone').disabled, [pg().background, !!back(), page(), S().masterMode, $('pgbgnone').disabled, el0().childElementCount, el0().isConnected, el0().innerHTML.slice(0, 300)]);
    await open('bgbtn', 'bgpop'); check('which the menu shows', st() === 'white', st()); await pick('#bglist [data-bg="none"]'); check('No background', !pg().background && !back());
    await open('bgbtn', 'bgpop'); await pick('#bgc1'); await click(mid($('swatchpop').querySelectorAll('.sw button')[45])); await wait(300); const c = pg().background; check('a colour of one\'s own, the menu open', /^#/.test(c || '') && !$('bgpop').hidden, c);
    await set('bgc2', '#ffee00'); const f = () => pg().background_fill; check('a second colour blends', f() && f().color === c && f().color2 === '#ffee00' && f().angle === 180, f());
    for (const [v, ok] of [['90', () => f().angle === 90], ['135', () => f().angle === 135], ['middle', () => f().radial && /radial/.test(getComputedStyle(back()).backgroundImage)]]) { await set('bgdir', v); check('blend ' + v, ok(), f()); }
    await set('bgpat', '8800220088002200'); check('a pattern in the two colours', f().pattern === '8800220088002200' && f().back === '#ffee00' && !f().color2 && !$('bgdir').value, f());
    await set('bgpat', ''); check('without it, one colour', !f() && pg().background === c, [f(), pg().background]);
    check('no strength for a colour', $('bgfaint').disabled); await pick('#bglist [data-bg="t-oak"]'); await until(() => !!f() && f().image != null); await open('bgbtn', 'bgpop'); check('a texture shows as chosen', st() === 't-oak', st());
    await set('bgfaint', '0.25'); check('and can be faint', f().opacity === 0.25 && getComputedStyle(back()).opacity === '0.25' && f().tile, f());
    T.setPageFill({ color: '#336699', color2: '#ffffff', angle: 0, blend: 'soft', opacity: 1 }); check('a blend that isn\'t in the list', $('bgdir').value === 'asis', $('bgdir').value); await set('bgc1', '#993366'); check('keeps its direction when a colour changes', f().angle === 0 && f().color === '#993366', f());
    await pick('#bglist [data-bg="white"]'); await open('bgbtn', 'bgpop'); await set('bgc2', '#ffffff'); await pick('#bglist [data-bg="white"]'); await open('bgbtn', 'bgpop'); await set('bgpat', 'ff000000ff000000'); check('a pattern on white can be seen', f().color !== f().back, f());
    $('bgpat').focus(); await press('z', CTRL); await wait(250); check('Undo works from a list in the menu', !f() && pg().background === '#ffffff', f());
    const here = page(); T.goTo(here ? here - 1 : 1); await wait(300); const off = $('pgbgnone').disabled; T.goTo(here); await wait(300); check('Remove follows the page', off && !$('pgbgnone').disabled, off);
    await press('Escape'); await tap('pgbgnone'); await wait(200); check('Remove', !f() && !back() && $('pgbgnone').disabled);
    T.setPageBackground('#ddeeff', true); await wait(300); await open('bgbtn', 'bgpop'); await pick('#pgbgoff'); await wait(300); check('off every page', T.doc().pages.every((p) => !p.background && !p.background_fill)); await press('z', CTRL); await wait(300); check('in one step', T.doc().pages.every((p) => p.background === '#ddeeff'));
  }],
  ['the questions', async () => {
    const q = (o) => { const got = []; return [got, (v) => got.push(v)]; };
    T.askNow({ title: 'Recover?', text: 'Line one\nLine two', yes: 'Recover', no: 'Delete the copy', cancel: 'Decide later' });
    await wait(150); check('a question of the program has its own words', !$('ask').hidden && $('askq').textContent === 'Recover?' && [$('asksave'), $('askdont'), $('askcancel')].map((b) => b.textContent).join('|') === 'Recover|Delete the copy|Decide later');
    await press('d'); await wait(100); check('a letter two buttons begin with presses neither', !$('ask').hidden); await press('Escape'); await wait(100); check('Esc is the last one', $('ask').hidden && T.asked === 'cancel', T.asked);
    T.askNow({ title: 'Open?', text: 'x', yes: 'Open', cancel: 'Cancel' }); await wait(100); check('two buttons', $('askdont').hidden); await press('Tab'); check('Tab passes over the missing one', document.activeElement === $('askcancel')); await press('o'); await wait(100); check('O opens', T.asked === 'yes', T.asked);
    aid({ cmd: 'dirty', value: true }); T.nudge && T.select(page(), shapes()[shapes().length - 1]); T.nudge(1, 0); aid({ cmd: 'testAsk', value: true }); await wait(150); aid({ cmd: 'closeWindow' });
    check('closing the window asks in the same box', await until(() => !$('ask').hidden) !== false && /before closing/.test($('askq').textContent) && $('asksave').textContent === 'Save', $('askq').textContent);
    const st = getComputedStyle($('asksave')); check('with the green button', st.backgroundColor === getComputedStyle(document.querySelector('.askbox .primary')).backgroundColor && !/rgba\(0, 0, 0, 0\)/.test(st.backgroundColor), st.backgroundColor);
    aid({ cmd: 'closeWindow' }); await wait(400); check('asked twice, it still asks', !$('ask').hidden);
    await press('Escape'); await wait(300); check('Cancel keeps it open', $('ask').hidden); aid({ cmd: 'testAsk', value: false });
  }],
]);
