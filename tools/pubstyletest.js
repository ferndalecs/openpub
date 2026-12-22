// Automated check of the named styles read from a Publisher file (0.3.78), run inside a debug
// build on one Publisher made (tools\\makeprobe14.vbs: text in Title, Heading 1, Heading 2, List
// Bullet and two styles of the user's own):
//   tools\\runtest.ps1 -File samples\\probe\\probe-styles.pub -Script tools\\pubstyletest.js
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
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
    await wait(1200);
    const own = 'Dyfyniad \u0175yl', shapes = T.doc().pages[0].shapes;
    const words = (s) => s.text.paras[0].runs.map((r) => r.text).join('');
    const box = (w, n = 0) => shapes.filter((s) => words(s) === 'In the style ' + w)[n];
    const st = (w, n) => box(w, n).text.paras[0].style;
    check('each paragraph has its Publisher style; Heading 1 and 2 are Heading and Subheading here', st('Title') === 'Title' && st('Heading 1') === 'Heading' && st('Heading 2') === 'Subheading' && st('List Bullet') === 'List Bullet' && st('House heading') === 'House heading' && st('House heading', 1) === 'House heading' && st(own) === own && st('Normal') === undefined, shapes.map((s) => [words(s), s.text.paras[0].style]));
    check('the publication lists the styles it uses and the user\'s own, not all 36 of Publisher\'s', JSON.stringify(T.styleNames()) === JSON.stringify(['Title', 'Heading', 'Subheading', 'Body', 'Caption', own, 'House heading', 'List Bullet']), T.styleNames());
    const h = T.styleLook('House heading'), d = T.styleLook(own), t = T.styleLook('Title');
    check('a style\'s look is read: font, size, bold, colour, alignment, space after', h.font === 'Georgia' && h.size === 20 && h.bold === true && h.italic === false && h.color === '#1f6fb2' && h.align === 'right' && h.after === 12, h);
    check('...and of the other, with a Welsh name', d.font === 'Arial' && d.size === 13 && d.italic === true && d.color === '#1d7b3a' && d.align === 'center' && d.after === 6, d);
    check('OpenPub\'s Title takes the publication\'s own look', t.font === 'Cambria' && t.size === 48 && t.bold === false, t);
    // the text looks as it did: the style only names it
    const r = box('House heading').text.paras[0].runs[0];
    check('the text itself is as Publisher has it', r.font === 'Georgia' && r.size === 20 && r.color === '#1f6fb2' && box('House heading').text.paras[0].align === 'right' && box('Title').text.paras[0].runs[0].size === 48, r);
    check('opening it changes nothing that needs saving', T.state().dirty === false);

    // ---- used: the menu, giving a style, changing one
    const plain = box('Normal');
    T.select(0, plain);
    T.applyStyle('House heading');
    await wait(250);
    const q = plain.text.paras[0];
    check('a Publisher style can be given to other text', q.style === 'House heading' && q.align === 'right' && q.runs[0].font === 'Georgia' && q.runs[0].size === 20, q);
    T.startEdit(0, box('House heading'), T.shapeEl(0, box('House heading')).querySelector('.op-flow'), null, { a: { p: 0, o: 0 }, b: { p: 0, o: 1e9 } });
    await wait(200);
    T.format({ color: '#aa0000' });
    await wait(200);
    T.showTab('home');
    $('stylebtn').click();
    await wait(150);
    check('the menu marks the style of the text', document.querySelector('#stylelist [aria-selected=true]').dataset.style === 'House heading' && /Update House heading/.test($('styleupdate').textContent));
    $('styleupdate').click();
    await wait(400);
    check('updating it changes every heading in that style', [box('House heading'), box('House heading', 1), plain].every((s) => s.text.paras[0].runs[0].color === '#aa0000'), [box('House heading', 1).text.paras[0].runs[0].color, plain.text.paras[0].runs[0].color]);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
