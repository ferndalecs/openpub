// Automated checks of patterned fills and booklet printing (0.3.5; the sheet map and pictures
// loaded before printing, 0.3.34). Run inside a debug build:
//   openpub.exe <file.pub> --eval=tools/booktest.js
// Writes out/booklet.pdf (checked afterwards: 4 sides of A4 landscape). Prints OK / FAIL lines
// and a SUMMARY line.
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
    T.send({ cmd: 'new', width: 595.276, height: 841.89 });
    await wait(1500);

    // ---- patterns
    T.addBasic(1);
    await wait(200);
    const r = T.state().sel.shape;
    $('pattern').value = '8040201008040201';
    $('pattern').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(200);
    check('a shape can be filled with a pattern', r.fill && r.fill.pattern === '8040201008040201' && r.fill.back === '#ffffff', r.fill);
    const svgPattern = T.shapeEl(0, r).querySelector('pattern');
    check('...drawn as a repeating pattern', !!svgPattern && svgPattern.querySelectorAll('rect').length === 9, svgPattern && svgPattern.querySelectorAll('rect').length);
    T.setFill('#e53935');
    await wait(200);
    check('changing the fill colour keeps the pattern', r.fill.color === '#e53935' && r.fill.pattern === '8040201008040201');
    $('graddir').value = '90';
    $('graddir').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(200);
    check('a gradient replaces the pattern', r.fill.color2 && !r.fill.pattern, r.fill);
    $('pattern').value = '';
    $('pattern').dispatchEvent(new Event('change', { bubbles: true }));

    // ---- a 6-page publication as a booklet
    for (let i = 1; i < 6; i++) { T.addPage(); await wait(150); }
    check('six pages', T.doc().pages.length === 6, T.doc().pages.length);
    const plan = T.bookletPlan();
    check('6 pages make 2 sheets (8 pages, 2 of them blank)', plan.n === 8 && plan.sides.length === 4);
    check('...in the order for folding: 8|1, 2|7, 6|3, 4|5', JSON.stringify(plan.sides.map((s) => s.map((i) => i + 1))) === '[[8,1],[2,7],[6,3],[4,5]]', plan.sides);
    check('A4 pages go on A4 paper, printed smaller', Math.abs(plan.paper[0] - 841.89) < 1 && Math.abs(plan.paper[1] - 595.28) < 1 && Math.abs(plan.k - 0.7071) < 0.001, plan);
    await T.prepareBooklet();
    const sides = [...document.querySelectorAll('#printbook-out .bside')];
    // (pages 7 and 8 are the blanks)
    check('the booklet is laid out side by side, ready to print', sides.length === 4 && sides[0].dataset.pages === '8,1' && sides[0].querySelectorAll('.op-page').length === 1 && sides[1].querySelectorAll('.op-page').length === 1 && sides[2].querySelectorAll('.op-page').length === 2, sides.map((s) => s.dataset.pages + ':' + s.querySelectorAll('.op-page').length));
    T.printRestore();
    check('...and taken away afterwards', !document.getElementById('printbook-out') && !document.body.classList.contains('bookprint'));

    // ---- File > Print says which halves will be blank, before printing (0.3.34)
    document.querySelector('#filenav [data-pane="print"]').click();
    await wait(200);
    const cards = [...document.querySelectorAll('#bookmap .bsheet')];
    check('File > Print maps the booklet: 2 sheets for 6 pages', cards.length === 2, cards.length);
    check('...sheet 1: a blank beside page 1 on the front, page 2 beside a blank on the back', cards[0] && cards[0].getAttribute('aria-label') === 'Sheet 1: front blank and 1, back 2 and blank', cards[0] && cards[0].getAttribute('aria-label'));
    check('...the 2 blank halves are marked', document.querySelectorAll('#bookmap .bhalf.blank').length === 2);
    check('...it says which pages are blank and how to fill them', /pages 7 and 8/.test($('bookblanks').textContent) && /Add page/.test($('bookblanks').textContent), $('bookblanks').textContent);
    check('...and so does the booklet button', /2 blank pages at the end/.test($('bookinfo').textContent), $('bookinfo').textContent);
    $('fileback').click();
    await wait(150);
    T.addPage(); await wait(150);
    T.addPage(); await wait(150);
    document.querySelector('#filenav [data-pane="print"]').click();
    await wait(200);
    check('with 8 pages there are no blanks', document.querySelectorAll('#bookmap .bhalf.blank').length === 0 && /no blank pages/.test($('bookblanks').textContent) && !/blank/.test($('bookinfo').textContent), $('bookblanks').textContent);
    $('fileback').click();
    await wait(150);

    // ---- table shading prints whatever the print window's "Background graphics" says
    const pageEl = document.querySelector('.sheet .op-page');
    const cs = pageEl && getComputedStyle(pageEl);
    check('page colours print as they are shown', !!cs && (cs.printColorAdjust === 'exact' || cs.webkitPrintColorAdjust === 'exact'), cs && [cs.printColorAdjust, cs.webkitPrintColorAdjust]);

    // ---- pictures: loaded before the booklet prints; one that can't be is named, with its page
    const cv = document.createElement('canvas'); cv.width = 60; cv.height = 40;
    const g = cv.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 60, 40);
    T.send({ cmd: 'pastePicture', data: cv.toDataURL('image/png').split(',')[1] });
    // (until the picture is there, not a fixed time: a slow PC can take longer than 1.5 s)
    for (let i = 0; i < 150 && !T.doc().pages.some((p) => p.shapes.some((s) => s.image != null)); i++) await wait(100);
    await wait(200);
    const at = T.doc().pages.findIndex((p) => p.shapes.some((s) => s.image != null));
    const pic = at >= 0 && T.doc().pages[at].shapes.find((s) => s.image != null);
    check('a picture was added', !!pic, at);
    if (pic) {
      await T.prepareBooklet();
      const im = document.querySelector(`#printbook-out .bslot[data-page="${at + 1}"] img`);
      check('...the booklet has it, loaded, before printing', !!im && im.complete && im.naturalWidth > 0 && T.lastMissing().length === 0, im && [im.complete, im.naturalWidth, T.lastMissing()]);
      T.printRestore();
      const keep = pic.image;
      pic.image = 99999; // (no such picture)
      await T.prepareBooklet();
      check('a picture that can\'t be loaded is named with its page', JSON.stringify(T.lastMissing()) === JSON.stringify([at + 1]) && new RegExp(`page ${at + 1} couldn't be loaded`).test($('notes').textContent), [T.lastMissing(), $('notes').textContent]);
      T.printRestore();
      pic.image = keep;
    }

    // ---- a PDF booklet
    OpenPubApp.test.exportBookletPdf.path = OPENPUB_OUT + 'booklet.pdf';
    T.exportBookletPdf();
    await wait(4000);
    check('a PDF booklet is written (checked by the runner)', !document.getElementById('printbook-out'));
  } catch (e) {
    check('no error', false, String(e) + ' ' + e.stack);
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
