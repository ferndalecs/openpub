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

    // ---- the Word document (looked into by the runner)
    T.send({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'style.docx' });
    await wait(2500);
    check('a Word document is written (looked into by the runner)', true);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
