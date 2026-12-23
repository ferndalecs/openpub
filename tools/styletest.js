// Automated check of text styles (0.3.65), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\styletest.js
// Home > Styles lists Title, Heading, Subheading, Body and Caption. Here:
//   - picking a style gives the whole paragraph the cursor is in its look and its name - or
//     every paragraph of a selected box;
//   - "Update the style to match this text" changes the style, and every paragraph of that
//     style in the publication with it; undo puts it all back;
//   - "No style" takes the name off and leaves the look; typing keeps a paragraph's style.
// Saves out/style.docx, which the runner looks into (tools/docx-inside.py styles): headings
// are Word's own heading styles. Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const out = window.OPENPUB_OUT;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};

(async () => {
  try {
    await wait(1500);
    T.addPage();
    await wait(400);
    const page = T.state().current;
    const bySeq = (seq) => T.doc().pages[page].shapes.find((s) => s.seq === seq);
    const box = (x, y, text) => {
      T.addText();
      const seq = T.state().sel.shapes[0].seq;
      document.execCommand('insertText', false, text);
      T.commitEdit();
      T.select(page, bySeq(seq));
      T.setGeom('x', x); T.setGeom('y', y); T.setGeom('w', 300); T.setGeom('h', 160);
      T.format({ font: 'Arial', size: 12 });
      return seq;
    };
    const a = box(40, 40, 'First line\nSecond line here\nThird line');
    const b = box(40, 230, 'Another box\nIts second line');
    const paras = (seq) => bySeq(seq).text.paras;
    const look = (p) => p.runs.filter((r) => r.text).map((r) => [r.size, !!r.bold, !!r.italic, r.color].join('/')).join(' ');
    const edit = (seq, sel) => T.startEdit(page, bySeq(seq), T.shapeEl(page, bySeq(seq)).querySelector('.op-flow'), null, sel);

    // ---- the menu
    T.showTab('home');
    T.select(page, bySeq(a));
    await wait(200);
    $('stylebtn').click();
    await wait(200);
    const items = [...document.querySelectorAll('#stylelist button')];
    check('Home > Styles lists Title, Heading, Subheading, Body, Caption', !$('stylepop').hidden && items.map((x) => x.textContent).join() === 'Title,Heading,Subheading,Body,Caption', items.map((x) => x.textContent));
    check('...each in its own look', items.length === 5 && parseFloat(items[0].style.fontSize) > parseFloat(items[3].style.fontSize) && items[1].style.fontWeight === '700' && items[4].style.fontStyle === 'italic');
    check('...with nothing to update or take off yet', $('styleupdate').disabled && $('styleclear').disabled);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(150);

    // ---- one paragraph: the one the cursor is in, all of it
    edit(a, { a: { p: 1, o: 3 }, b: { p: 1, o: 3 } });
    await wait(300);
    $('stylebtn').click();
    await wait(150);
    [...document.querySelectorAll('#stylelist button')].find((x) => x.dataset.style === 'Heading').click();
    await wait(400);
    T.commitEdit();
    let ps = paras(a);
    check('picking Heading with the cursor in a paragraph gives that whole paragraph the look', ps[1].style === 'Heading' && look(ps[1]) === '18/true/false/#000000' && ps[1].runs.filter((r) => r.text).length === 1, [ps[1].style, look(ps[1])]);
    check('...and leaves the paragraphs around it alone', !ps[0].style && !ps[2].style && look(ps[0]) === '12/false/false/#000000' && look(ps[2]) === '12/false/false/#000000', [look(ps[0]), look(ps[2])]);
    check('...the font stays the text\'s own', ps[1].runs[0].font === 'Arial', ps[1].runs[0].font);

    // ---- a whole box
    T.select(page, bySeq(b));
    T.applyStyle('Body');
    await wait(300);
    check('picking a style with a box selected gives every paragraph in it the style', paras(b).every((p) => p.style === 'Body' && look(p) === '11/false/false/#000000' && p.after === 6), paras(b).map((p) => [p.style, look(p), p.after]));
    T.applyStyle('Heading');
    await wait(300);
    check('...and another style replaces it', paras(b).every((p) => p.style === 'Heading' && look(p) === '18/true/false/#000000'));

    // ---- changing a style changes all the text in it
    edit(a, { a: { p: 1, o: 0 }, b: { p: 1, o: 1e9 } });
    await wait(300);
    T.format({ size: 24, color: '#c00000' });
    await wait(300);
    $('stylebtn').click();
    await wait(150);
    check('with the cursor in a Heading, the menu marks Heading and offers to update it', document.querySelector('#stylelist button[aria-selected=true]').dataset.style === 'Heading' && !$('styleupdate').disabled && /Update Heading/.test($('styleupdate').textContent), $('styleupdate').textContent);
    $('styleupdate').click();
    await wait(700);
    check('updating the style gives every Heading in the publication the new look', look(paras(a)[1]) === '24/true/false/#c00000' && paras(b).every((p) => look(p) === '24/true/false/#c00000'), [look(paras(a)[1]), paras(b).map(look)]);
    check('...text in no style, or another, stays as it was', look(paras(a)[0]) === '12/false/false/#000000', look(paras(a)[0]));
    check('...the publication keeps the changed style', T.doc().styles && T.doc().styles.Heading.size === 24 && T.doc().styles.Heading.color === '#c00000' && T.styleLook('Heading').size === 24 && T.styleLook('Title').size === 28, T.doc().styles);
    check('...and says how much changed', /Heading updated: 3 paragraphs/.test($('notes').textContent), $('notes').textContent);
    T.select(page, bySeq(a));
    T.applyStyle('Heading');
    await wait(300);
    check('Heading picked afterwards has the new look', paras(a).every((p) => look(p) === '24/true/false/#c00000'));
    T.undo();
    await wait(300);
    T.undo();
    await wait(400);
    check('undo puts the text and the style back', look(paras(b)[0]) === '18/true/false/#000000' && !(T.doc().styles && T.doc().styles.Heading), [look(paras(b)[0]), T.doc().styles]);

    // ---- typing keeps the style; No style takes the name off, not the look
    edit(b, { a: { p: 0, o: 1e9 }, b: { p: 0, o: 1e9 } });
    await wait(300);
    document.execCommand('insertText', false, ' more');
    await wait(200);
    T.commitEdit();
    check('typing in a styled paragraph keeps its style', paras(b)[0].style === 'Heading' && paras(b)[0].runs.map((r) => r.text).join('') === 'Another box more', paras(b)[0]);
    T.select(page, bySeq(b));
    T.clearStyle();
    await wait(300);
    check('"No style" takes the name off and leaves the look', paras(b).every((p) => !p.style && look(p) === '18/true/false/#000000'), paras(b).map((p) => [p.style, look(p)]));
    T.applyStyle('Title');
    await wait(200);
    check('a name that is no style does nothing', T.applyStyle('Nonsense') === false && paras(b).every((p) => p.style === 'Title'));

    // ---- a style of the user's own (0.3.77)
    const c = box(40, 420, 'My own words\nMore of them');
    T.format({ font: 'Georgia', size: 16, italic: true, color: '#1f6fb2' });
    edit(c, { a: { p: 0, o: 2 }, b: { p: 0, o: 2 } });
    await wait(250);
    $('stylebtn').click();
    await wait(150);
    $('styleadd').click();
    await wait(100);
    check('a new style wants a name', !$('stylepop').hidden && !$('stylewhy').hidden && /name/.test($('stylewhy').textContent) && $('styledel').hidden);
    $('stylename').value = 'heading';
    $('styleadd').click();
    await wait(100);
    check('...one that isn\'t taken', !$('stylepop').hidden && /already a style called Heading/.test($('stylewhy').textContent), $('stylewhy').textContent);
    const u0 = T.state().undo;
    $('stylename').value = '  Key  & word ';
    $('stylename').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await wait(400);
    T.commitEdit();
    check('Enter makes the style from the look of the text, and gives it to that paragraph', $('stylepop').hidden && T.styleNames().includes('Key & word') && paras(c)[0].style === 'Key & word' && !paras(c)[1].style && T.styleLook('Key & word').font === 'Georgia' && T.styleLook('Key & word').size === 16, [T.styleNames(), T.styleLook('Key & word')]);
    check('...as one step to undo', T.state().undo === u0 + 1, T.state().undo - u0);
    T.undo(); await wait(300);
    check('...which takes both away', !T.styleNames().includes('Key & word') && !paras(c)[0].style, T.doc().styles);
    T.redo(); await wait(300);
    check('...and redo brings them back', T.styleNames().includes('Key & word') && paras(c)[0].style === 'Key & word');
    T.select(page, bySeq(b));
    T.applyStyle('Key & word');
    await wait(250);
    check('it can be given to other text, font and colour too', paras(b).every((p) => p.style === 'Key & word' && look(p) === '16/false/true/#1f6fb2' && p.runs[0].font === 'Georgia'), paras(b).map(look));
    edit(b, { a: { p: 0, o: 0 }, b: { p: 0, o: 1e9 } });
    await wait(250);
    T.format({ size: 20 });
    await wait(250);
    $('stylebtn').click();
    await wait(150);
    const row = document.querySelector('#stylelist [data-style="Key & word"]');
    check('the menu lists it after the others, marked for this text, and offers to delete it', !!row && row === $('stylelist').lastElementChild && row.getAttribute('aria-selected') === 'true' && !$('styledel').hidden && /Key & word/.test($('styledel').textContent), $('styledel').textContent);
    $('styleupdate').click();
    await wait(400);
    check('updating it changes all its text', paras(c)[0].runs[0].size === 20 && T.styleLook('Key & word').size === 20, paras(c)[0].runs[0].size);
    check('it is saved with the publication', /"styles":\{[^}]*"Key & word":\{/.test(OpenPubApp.docJson()));
    check('odd names are refused', ['', '  ', '__proto__', 'x'.repeat(41), 'KEY & WORD'].every((x) => T.addStyle(x) !== ''));
    // ---- renamed (0.3.95)
    edit(b, { a: { p: 0, o: 1 }, b: { p: 0, o: 1 } });
    await wait(200);
    $('stylebtn').click(); await wait(150);
    check('a style of one\'s own can be renamed from the menu', !$('stylerename').hidden && /Key & word/.test($('stylerename').textContent) && $('stylerenbox').hidden, $('stylerename').textContent);
    $('stylerename').click(); await wait(80);
    check('...which asks for the name, with the old one in the box', !$('stylepop').hidden && !$('stylerenbox').hidden && (document.activeElement === $('stylerenname') || !$('stylerenname').getClientRects().length /* folded, on a small screen: realtext.js opens it */) && $('stylerenname').value === 'Key & word');
    T.send({ cmd: 'uiPicture', name: 'style-rename' }); await wait(500);
    $('stylerenname').value = 'body';
    $('stylerenok').click(); await wait(80);
    check('...one that isn\'t taken', !$('stylepop').hidden && /already a style called Body/.test($('stylerenwhy').textContent) && !$('stylerenwhy').hidden, $('stylerenwhy').textContent);
    const inKey = (n) => T.doc().pages.flatMap((p) => p.shapes).flatMap((s) => (s.text ? s.text.paras : [])).filter((p) => p.style === n).length;
    const had = inKey('Key & word'), u1 = T.state().undo, looks = JSON.stringify(T.styleLook('Key & word'));
    $('stylerenname').value = ' House  style ';
    $('stylerenname').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await wait(200);
    check('Enter renames it, and all its text stays in it', $('stylepop').hidden && had >= 2 && inKey('House style') === had && !inKey('Key & word') && !T.styleNames().includes('Key & word') && JSON.stringify(T.styleLook('House style')) === looks, [had, inKey('House style'), T.styleNames()]);
    check('...as one step to undo', T.state().undo === u1 + 1, T.state().undo - u1);
    T.undo(); await wait(300);
    check('...which gives the old name back', inKey('Key & word') === had && T.styleNames().includes('Key & word') && !T.styleNames().includes('House style'), T.styleNames());
    T.redo(); await wait(300);
    check('...capitals alone can be changed', T.renameStyle('House style', 'HOUSE style') === '' && inKey('HOUSE style') === had, T.styleNames());
    check('...but not to nothing, nor the names of OpenPub\'s own styles', T.renameStyle('HOUSE style', ' ') !== '' && T.renameStyle('Heading', 'Other') !== '' && T.styleNames().includes('Heading'));
    T.renameStyle('HOUSE style', 'Key & word'); await wait(100);
    check('OpenPub\'s own styles can\'t be deleted', T.deleteStyle('Heading') === false && T.styleNames().includes('Heading'));
    T.select(page, bySeq(b));
    T.applyStyle('Title');
    await wait(200);

    // ---- the Word document (looked into by the runner)
    T.send({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'style.docx' });
    await wait(2500);
    check('a Word document is written (looked into by the runner)', true);
    T.deleteStyle('Key & word');
    await wait(200);
    check('deleting it takes it off the text, which keeps its look', !T.styleNames().includes('Key & word') && !paras(c)[0].style && look(paras(c)[0]) === '20/false/true/#1f6fb2', [paras(c)[0].style, look(paras(c)[0])]);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
