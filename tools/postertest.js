// Automated check of File > Print > Print as a large poster (0.3.73), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\postertest.js
//   - the sizes offered, how many sheets each takes, and the map of the sheets;
//   - the sheets laid out: every part of the page is on one, neighbours overlap by 1 cm, each
//     keeps a 1 cm white edge, and says its row and number; dashed lines where it is cut.
// Saves out/poster.pdf (4 sheets) and out/poster-page.pdf (the page as it is), which the runner
// puts together and compares (tools/posterpdf.py). Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const waitFor = async (fn, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(80); } return false; };
const MM = 72 / 25.4, near = (a, b, t) => Math.abs(a - b) <= t;
(async () => {
  try {
    await wait(1200);
    const W = T.doc().width, H = T.doc().height;
    const p2 = T.posterPlan('a4', 2);
    check('an A4 page over 2 sheets across is 4 sheets, 37 x 52 cm', p2.cols === 2 && p2.rows === 2 && near(p2.w, 370 * MM, 0.5) && near(p2.h, 370 * MM * H / W, 0.5), p2);
    check('...3 across is 9, 4 across 16', T.posterPlan('a4', 3).rows === 3 && T.posterPlan('a4', 4).rows === 4);
    check('...on A3 it is bigger', T.posterPlan('a3', 2).cols * T.posterPlan('a3', 2).rows === 4 && T.posterPlan('a3', 2).w > 500 * MM);
    check('an A4 page isn\'t offered at its real size; every size takes more than one sheet', !T.posterSizes('a4').includes('real') && T.posterSizes('a4').length === 5);
    for (const [paper, across] of [['a4', 2], ['a4', 5], ['a3', 3]]) {
      const b = T.posterPlan(paper, across), end = (n, i) => (n - 1) * b.step[i] + b.part[i];
      check(`every part of the page is on a sheet, none is empty (${paper}, ${across})`, end(b.cols, 0) >= b.w - 0.01 && end(b.rows, 1) >= b.h - 0.01 && (b.cols - 1) * b.step[0] < b.w && (b.rows - 1) * b.step[1] + 10 * MM < b.h, b);
    }
    // a page bigger than the paper, and one on its side
    T.setPageSize(420 * MM, 594 * MM);
    const a2 = T.posterPlan('a4', 'real');
    check('an A2 page is offered at its real size', T.posterSizes('a4')[0] === 'real' && a2.k === 1 && near(a2.w, 420 * MM, 0.1) && a2.cols * a2.rows <= 9, a2);
    T.setPageSize(H, W);
    check('a landscape page goes on landscape sheets', T.posterPlan('a4', 2).paper[0] > T.posterPlan('a4', 2).paper[1] && T.posterPlan('a4', 2).rows === 2);
    T.undo(); T.undo();
    await wait(400);

    // ---- File > Print
    $('filebtn').click(); await wait(200);
    [...document.querySelectorAll('#filenav button')].find((b) => /^Print/.test(b.textContent.trim())).click();
    await wait(200);
    check('File > Print has "Print as a large poster", its choices folded away', !!$('printposter').offsetParent && $('posterbox').hidden);
    $('printposter').click();
    await wait(400);
    const opts = [...$('postersize').options].map((o) => o.textContent);
    check('it offers sizes with how many sheets they take', !$('posterbox').hidden && opts.length === 5 && /^37 × 52 cm: 4 sheets$/.test(opts[0]) && /: 9 sheets$/.test(opts[1]), opts);
    check('...says what the one chosen takes', /^4 sheets of A4, 2 across and 2 down\. The finished poster is 37 × 52 cm\.$/.test($('posterinfo').textContent), $('posterinfo').textContent);
    const m = $('postermap').getBoundingClientRect();
    check('...and shows the page with where it is cut', !!$('postermap').querySelector('.op-shape') && $('postermap').querySelectorAll('.pcut').length === 2 && $('postermap').querySelectorAll('.pno').length === 4 && near(m.width / m.height, W / H, 0.02), [m.width, m.height]);
    $('postersize').value = '3';
    $('postersize').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(200);
    check('another size changes both', /^9 sheets/.test($('posterinfo').textContent) && $('postermap').querySelectorAll('.pno').length === 9);
    $('postersize').value = '2';
    $('postersize').dispatchEvent(new Event('change', { bubbles: true }));
    $('fileback').click();
    await wait(200);

    // ---- the sheets
    await T.preparePoster({ page: 0, paper: 'a4', across: 2 });
    const sides = [...document.querySelectorAll('#printbook-out .pside')];
    const px = 96 / 72, R = (el) => el.getBoundingClientRect();
    const slots = sides.map((s) => { const a = R(s), b = R(s.querySelector('.bslot')); return [b.left - a.left, b.top - a.top, a.right - b.right, a.bottom - b.bottom].map((v) => v / px / MM); });
    check('four A4 sheets, each with its picture 1 cm in from the edges', sides.length === 4 && sides.every((s) => near(R(s).width / px, 210 * MM, 0.5) && near(R(s).height / px, 297 * MM, 0.5)) && slots.every((s) => near(s[0], 10, 0.05) && near(s[1], 10, 0.05) && s[2] > 9.9 && s[3] > 9.9), slots);
    const at = (i) => { const s = sides[i].querySelector('.bslot'), w = s.firstElementChild; return [(R(s).left - R(w).left) / px / MM, (R(s).top - R(w).top) / px / MM, R(s).width / px / MM]; };
    check('neighbours overlap by 1 cm', near(at(0)[0] + at(0)[2] - at(1)[0], 10, 0.05) && near(at(2)[1], 267, 0.05), [at(0), at(1), at(2)]);
    check('cut lines only where there is a neighbour to the left or above', sides.map((s) => s.querySelectorAll('.cut.v').length + '' + s.querySelectorAll('.cut.h').length).join() === '00,10,01,11');
    check('each sheet says which it is', sides[2].querySelector('.pname').textContent === 'Row 2, sheet 1  (3 of 4)' && sides.every((s) => R(s.querySelector('.pname')).bottom <= R(s).bottom - 4 * MM * px), sides[2].querySelector('.pname').textContent);
    T.printRestore();
    check('afterwards everything is as it was', !$('printbook-out') && !document.body.classList.contains('bookprint') && !T.state().busy);

    // ---- PDFs for the runner
    T.doPoster.path = OPENPUB_OUT + 'poster.pdf';
    T.doPoster(true);
    check('the poster is saved as a PDF', await waitFor(() => /poster\.pdf/.test($('notes').textContent) && !T.state().busy), $('notes').textContent);
    T.exportPdf.path = OPENPUB_OUT + 'poster-page.pdf';
    T.exportPdf();
    check('...and the page as it is', await waitFor(() => /poster-page\.pdf/.test($('notes').textContent) && !T.state().busy), $('notes').textContent);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
