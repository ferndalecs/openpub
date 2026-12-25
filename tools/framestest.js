// Automated check of empty picture frames and captions (0.3.85), run inside a debug build:
//   tools\suites.ps1 framestest
// A frame is added, filled by clicking it, by pasting and by dropping several pictures, emptied
// again, printed and checked; a picture is given each caption, turned, and its caption taken off.
// Prints OK / FAIL lines and a SUMMARY.
const T = OpenPubApp.test;
const send = (o) => window.ipc.postMessage(JSON.stringify(o));
const log = (t) => send({ cmd: 'log', text: String(t) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { for (let i = 0; i < (ms || 4000) / 50; i++) { if (f()) return true; await wait(50); } return !!f(); };
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const near = (a, b, t) => Math.abs(a - b) <= (t || 0.05);
const png = (w, h, c) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.beginPath(); g.arc(w / 2, h / 2, Math.min(w, h) / 4, 0, 7); g.fill(); return cv.toDataURL('image/png').split(',')[1]; };
const press = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse' }));
const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
const click = (el, x, y) => { press(el, 'pointerdown', x, y); press(el, 'pointerup', x, y); };
const boxOf = (s) => [s.x, s.y, s.w, s.h].map((v) => Math.round(v * 100) / 100);
(async () => {
  try {
    await wait(1200);
    T.quiet(true); // (no file window)
    const doc = T.doc();
    T.addPage(); await wait(200);
    const page = T.state().current, shapes = () => T.doc().pages[page].shapes;
    const el = (s) => T.shapeEl(page, s);
    const pic = async (w, h, c) => { const n = shapes().length, was = JSON.stringify(shapes()); send({ cmd: 'pastePicture', data: png(w, h, c) }); await until(() => JSON.stringify(shapes()) !== was); return shapes()[shapes().length - 1]; };

    // ---- an empty frame
    T.showTab('insert'); await wait(80);
    $('addframe').click(); await wait(150);
    const f = shapes()[0];
    check('Insert > Placeholder adds an empty picture frame, selected', shapes().length === 1 && f.placeholder === true && T.selection().shape === f, shapes());
    check('it offers to take a picture on the page', !!el(f).querySelector('.op-ask') && /Click to add a picture/.test(el(f).textContent), el(f).textContent);
    check('and is called a picture placeholder', /Picture placeholder/.test($('selinfo').textContent), $('selinfo').textContent);
    check('the Picture tab is there, to add a picture', !$('t-picture').hidden && $('replacelab').textContent === 'Add a picture…' && !$('replacepic').disabled && $('crop').disabled && $('takepic').disabled && $('picbri').disabled);
    send({ cmd: 'uiPicture', name: 'frame-empty' }); await wait(500);
    const found = (await T.checkPublication()).find((x) => x.shape === f);
    check('Check the publication finds it', found && found.what === 'Empty picture frame' && found.fix && found.fix.kind === 'delete', found);

    // ---- not printed
    const wrap = OpenPub.renderPage(T.doc(), page, { scale: 1, imageUrl: () => '' });
    check('a page drawn to print or export has no offer in it', !wrap.querySelector('.op-frame, .op-ask'));
    const css = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch (e) { return []; } }).filter((r) => r.media && r.media.mediaText === 'print').flatMap((r) => [...r.cssRules]).filter((r) => /\.op-frame/.test(r.selectorText || '') && r.style.display === 'none');
    check('and it is hidden when the page itself is printed', css.length === 1);

    // ---- a click fills it (the file dialog is not opened in a test: the program's answer is given)
    const was = boxOf(f);
    T.select(page, null);
    let ask = el(f).querySelector('.op-ask'), [x, y] = mid(ask);
    click(ask, x, y); await wait(120);
    check('a click on the offer selects the frame', T.selection() && T.selection().shape === f);
    const img = await (async () => { const k = await pic(400, 200, '#3366aa'); return k; })();
    check('a pasted picture goes in the selected frame', shapes().length === 1 && img === f && f.image != null && f.kind === 'picture' && !f.placeholder, shapes());
    check('the frame keeps its place and size', JSON.stringify(boxOf(f)) === JSON.stringify(was), [boxOf(f), was]);
    // 400x200 in a 4:3 frame: a third of the width is cut off, half on each side
    check('and the picture is cut to it, in the middle', f.crop && near(f.crop[0], 1 / 6, 0.001) && near(f.crop[2], 1 / 6, 0.001) && f.crop[1] === 0, f.crop);
    const im = el(f).querySelector('.op-pic img');
    await until(() => im.naturalWidth);
    const ir = im.getBoundingClientRect();
    check('it is drawn in its own proportions', near(ir.width / ir.height, 2, 0.02), [ir.width, ir.height]);
    check('the offer is gone', !el(f).querySelector('.op-frame'));
    T.undo(); await wait(120);
    check('one Undo empties the frame again', shapes().length === 1 && shapes()[0].placeholder === true && shapes()[0].image == null, shapes()[0]);
    T.redo(); await wait(120);

    // ---- change and take out
    const g = shapes()[0], first = g.image;
    T.select(page, g); T.showTab('picture'); await wait(60);
    check('with a picture the tab says Change', $('replacelab').textContent === 'Change picture…' && !$('takepic').disabled && !$('crop').disabled);
    T.replacePicture();
    OpenPubApp.pictureAdded(first, 200, 400); await wait(120);
    check('Change picture keeps the frame of a picture cut to fill it', JSON.stringify(boxOf(g)) === JSON.stringify(was) && near(g.crop[1], (1 - 0.5 / (4 / 3)) / 2, 0.001), [boxOf(g), g.crop]);
    g.brightness = 20; g.line = { color: '#aa0000', width: 3 };
    $('takepic').click(); await wait(120);
    check('Take out leaves the empty frame with its line', g.placeholder === true && g.image == null && !g.crop && !g.brightness && g.kind === 'shape' && g.line.width === 3 && JSON.stringify(boxOf(g)) === JSON.stringify(was), g);
    // the frame's click path, with the program's answer
    ask = el(g).querySelector('.op-ask'); [x, y] = mid(ask);
    await wait(950);
    click(ask, x, y); await wait(60);
    T.select(page, null);
    OpenPubApp.pictureAdded(first, 400, 200); await wait(120);
    check('the picture chosen after the click goes in that frame', shapes().length === 1 && g.image === first && !g.placeholder, shapes());

    // ---- several pictures dropped
    T.addPage(); await wait(200);
    const p2 = T.state().current, list = () => T.doc().pages[p2].shapes;
    for (const [fx, fy] of [[320, 300], [60, 100], [320, 100]]) { T.addFrame(); const s = T.selection().shape; Object.assign(s, { x: fx, y: fy, w: 180, h: 120 }); }
    T.rerender(p2); await wait(150);
    const [low, left, right] = list();
    const e2 = T.shapeEl(p2, left);
    e2.scrollIntoView({ block: 'center' }); await wait(150);
    const at = mid(e2), dpr = window.devicePixelRatio || 1;
    OpenPubApp.picturesAdded([{ index: first, w: 400, h: 200 }, { index: first, w: 400, h: 200 }], [at[0] * dpr, at[1] * dpr]); await wait(200);
    check('two pictures dropped on a frame fill it and the next one', list().length === 3 && left.image === first && right.image === first && low.placeholder === true, list().map((s) => [s.x, s.y, s.image]));
    T.undo(); await wait(120);
    check('one Undo takes both out', list().every((s) => s.placeholder), list());
    T.select(p2, list()[0]);
    OpenPubApp.picturesAdded([1, 2, 3, 4].map(() => ({ index: first, w: 400, h: 200 })), null); await wait(200);
    check('with more pictures than frames, the rest are put on the page', list().length === 4 && list().every((s) => s.image === first), list().length);

    // ---- captions
    T.addPage(); await wait(200);
    const p3 = T.state().current, on = () => T.doc().pages[p3].shapes;
    T.addFrame();
    const c = T.selection().shape;
    Object.assign(c, { x: 150, y: 200, w: 200, h: 150, wrap: 'square' });
    T.rerender(p3); await wait(100);
    const place = boxOf(c);
    for (const cap of OpenPubCaptions.LIST) {
      const r = T.setCaption(cap.id); await wait(60);
      const t = r.children.find((s) => s.text);
      const box = T.shapeEl(p3, t).querySelector('.op-text');
      check(`caption "${cap.name}": one group on the page, the picture where it was, the words fit`, on().length === 1 && r.kind === 'group' && r.children.filter((s) => s.role === 'caption').length === (cap.id === 'card' ? 2 : 1) && JSON.stringify(boxOf(T.picIn(r))) === JSON.stringify(place) && !box.opOverflow && r.wrap === 'square', [boxOf(T.picIn(r)), place, r.children.length]);
      send({ cmd: 'uiPicture', name: 'caption-' + cap.id }); await wait(350);
    }
    let grp = on()[0];
    const typed = grp.children.find((s) => s.text);
    typed.text.paras[0].runs[0].text = 'Our school hall';
    T.select(p3, grp);
    grp = T.setCaption('bar'); await wait(100);
    check('another kind of caption keeps the words', grp.children.find((s) => s.text).text.paras[0].runs[0].text === 'Our school hall');
    check('the words are in the Caption style', grp.children.find((s) => s.text).text.paras[0].style === 'Caption');
    check('the Picture tab still works on the picture', !$('t-picture').hidden && $('replacelab').textContent === 'Add a picture…' && $('crop').disabled && /^Picture placeholder with a caption/.test($('selinfo').textContent), $('selinfo').textContent);
    // the menu
    T.showTab('picture'); await wait(60);
    $('capbtn').click(); await wait(300);
    const pop = $('cappop');
    check('the Caption menu shows a small picture of each kind', !pop.hidden && pop.querySelectorAll('[data-caption]').length === OpenPubCaptions.LIST.length + 1 && [...pop.querySelectorAll('.partpic')].every((b) => b.querySelector('.op-page')), pop.textContent);
    send({ cmd: 'uiPicture', name: 'caption-menu' }); await wait(500);
    pop.querySelector('[data-caption=none]').click(); await wait(120);
    check('No caption leaves the picture alone, where it was', on().length === 1 && on()[0] === T.selection().shape && on()[0].placeholder && JSON.stringify(boxOf(on()[0])) === JSON.stringify(place) && on()[0].wrap === 'square', on()[0]);
    // through the menu, a new caption's words are ready to type over
    T.showTab('picture'); $('capbtn').click(); await wait(200);
    pop.querySelector('[data-caption=under]').click(); await wait(200);
    check('a new caption is ready to type in', T.state().editing && String(getSelection()).replace(/\u00ad/g, '') === OpenPubCaptions.WORDS, String(getSelection()));
    document.execCommand('insertText', false, 'Year 7 at the beach'); T.commitEdit(); await wait(120);
    check('what is typed takes the place of the example words', on()[0].children.find((s) => s.text).text.paras[0].runs.map((r) => r.text).join('') === 'Year 7 at the beach', on()[0].children.find((s) => s.text).text.paras);
    // a picture in a caption's group
    T.select(p3, on()[0]);
    await pic(400, 200, '#aa6633').catch(() => {}); await wait(250);
    const inG = T.picIn(on()[0]);
    check('a picture pasted goes in the frame inside the group', on().length === 1 && inG && inG.image != null && JSON.stringify(boxOf(inG)) === JSON.stringify(place), on().map((s) => s.kind));
    T.select(p3, on()[0]); T.showTab('picture'); await wait(60);
    check('and can be changed, adjusted and cropped there', !$('takepic').disabled && !$('picbri').disabled && !$('crop').disabled && !$('picfit').disabled);
    T.setPicture({ gray: true }); await wait(60);
    check('an adjustment reaches the picture', inG.gray === true);

    // ---- turned, and near the foot of the page
    T.addFrame();
    const r1 = T.selection().shape;
    Object.assign(r1, { x: 100, y: 450, w: 160, h: 120, rotation: 30 });
    T.rerender(p3);
    const m0 = [r1.x + r1.w / 2, r1.y + r1.h / 2];
    const before = T.shapeEl(p3, r1).getBoundingClientRect(), b0 = [before.left + before.width / 2, before.top + before.height / 2];
    const tg = T.setCaption('bar'); await wait(100);
    const after = T.shapeEl(p3, T.picIn(tg)).getBoundingClientRect();
    check('a turned picture stays put and its caption turns with it', tg.rotation === 30 && near(after.left + after.width / 2, b0[0], 1) && near(after.top + after.height / 2, b0[1], 1), [b0, after.left + after.width / 2, after.top + after.height / 2]);
    const back = T.setCaption('none'); await wait(60);
    check('without the caption it is as it was', back.rotation === 30 && near(back.x + back.w / 2, m0[0]) && near(back.y + back.h / 2, m0[1]), back);
    T.addFrame();
    const deep = T.selection().shape;
    Object.assign(deep, { x: 300, y: doc.height - 110, w: 160, h: 110 }); T.rerender(p3);
    const dg = T.setCaption('under'); await wait(60);
    check('a caption at the foot of the page stays on the page', dg.y + dg.h <= doc.height + 0.01, [dg.y, dg.h, doc.height]);
    const n = T.state().undo; T.undo(); await wait(60);
    check('one Undo takes a caption off', T.state().undo === n - 1 && on()[on().length - 1].placeholder === true, on().map((s) => s.kind));

    // ---- the ready-made designs and parts
    const withFrames = [];
    for (const id of Object.keys(T.TEMPLATES)) { const l = T.templatePages ? T.templatePages(id, T.TEMPLATES[id].w, T.TEMPLATES[id].h).flat() : []; if (l.some((s) => s.placeholder)) withFrames.push(id); }
    if (T.templatePages) check('the designs have real picture frames', withFrames.length >= 5, withFrames);
    T.goTo(page); await wait(100);
    const part = T.insertPart('c-pic'); await wait(100);
    check('the part "Picture and caption" has a frame and a caption', T.picIn(part).placeholder === true && part.children.filter((s) => s.role === 'caption').length === 2, part.children);
    const own = T.setCaption('foot'); await wait(60);
    check('whose caption can be changed like any other', own.children.length === 2 && own.children[1].fill.color === '#000000', own.children);


    // ---- the Word documents (looked into by the runner)
    send({ cmd: 'docx', doc: OpenPubApp.docJson(), path: OPENPUB_OUT + 'frames.docx' });
    await wait(1500);
    T.exportDocx.path = OPENPUB_OUT + 'frames-same.docx';
    await T.exportDocx(true); await wait(2000);
  } catch (e) {
    check('no error', false, e.stack);
  }
  log(`SUMMARY: ${okN} ok, ${failN} failed`);
  send({ cmd: 'dirty', value: false });
  send({ cmd: 'quit' });
})();
