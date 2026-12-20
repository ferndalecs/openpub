// Automated check of what 0.3.57 reads from Publisher files, run inside a debug build:
//   tools\runtest.ps1 -File samples\probe\probe-compat.pub -Script tools\compattest.js
// The publication is one Publisher itself made (tools\makeprobe10.ps1): every kind of
// underline, tab stops with leaders, links on words and on objects. Here:
//   - the kinds of underline are read and drawn (page 1);
//   - text after a tab is right-aligned, centred or lined up on its decimal point at the stop,
//     and the stop's leader - dots, dashes, a line - fills the gap (page 2);
//   - links on words and on objects are read, and nothing is listed as lost for them (page 4);
//   - editing text keeps a leader and a kind of underline.
// Saves out/compat.docx, out/compat-same.docx and out/compat.pdf, which the runner looks into
// (tools/docx-inside.py compat, tools/pdflinks.py). Prints OK / FAIL lines and a SUMMARY line.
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
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(60); } return false; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  try {
    await wait(1500);
    const doc = T.doc();
    check('the publication Publisher made has its four pages', doc.pages.length === 4, doc.pages.length);
    const textOf = (s) => (s.text ? s.text.paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : '');
    const find = (page, start) => doc.pages[page].shapes.find((s) => textOf(s).startsWith(start));
    const flowOf = (page, s) => T.shapeEl(page, s).querySelector('.op-flow');
    // (screen pixels to a point, from the page the pointer works on - not the small pages of the page list)
    const k = () => { const el = T.shapeEl(T.state().current, doc.pages[T.state().current].shapes[0]).closest('.op-page'); return el.getBoundingClientRect().width / (doc.pages[T.state().current].width || doc.width); };

    // ---- page 1: kinds of underline
    T.goTo(0);
    await wait(500);
    const kinds = {};
    for (const s of doc.pages[0].shapes) {
      const run = s.text && s.text.paras[0].runs[0];
      if (run) kinds[run.text.split(' ')[2]] = run.underline ? run.underline_style || 'single' : 'none';
    }
    const want = { None: 'none', Single: 'single', WordsOnly: 'words', Double: 'double', Dotted: 'dotted', Thick: 'thick', Dash: 'dash', DotDash: 'dotDash', DotDotDash: 'dotDotDash', Wavy: 'wave', WavyHeavy: 'wavyHeavy', DottedHeavy: 'dottedHeavy', DashHeavy: 'dashedHeavy', DotDashHeavy: 'dashDotHeavy', DotDotDashHeavy: 'dashDotDotHeavy', DashLong: 'dashLong', DashLongHeavy: 'dashLongHeavy', WavyDouble: 'wavyDouble' };
    check('every kind of underline is read from the Publisher file', Object.keys(want).every((n) => kinds[n] === want[n]), kinds);
    const lineOf = (start) => { const s = find(0, start); const sp = [...flowOf(0, s).querySelectorAll('span')].find((x) => x.textContent.replace(/\u00ad/g, '').startsWith('Underline')); return getComputedStyle(sp); };
    check('a double underline is drawn double', lineOf('Underline 3').textDecorationStyle === 'double', lineOf('Underline 3').textDecorationStyle);
    check('...a wavy one wavy, a dotted one dotted, a dashed one dashed', lineOf('Underline 9').textDecorationStyle === 'wavy' && lineOf('Underline 4').textDecorationStyle === 'dotted' && lineOf('Underline 6').textDecorationStyle === 'dashed');
    check('...a thick one thicker than a single one', parseFloat(lineOf('Underline 5').textDecorationThickness) > 1 && lineOf('Underline 1').textDecorationThickness === 'auto', [lineOf('Underline 5').textDecorationThickness, lineOf('Underline 1').textDecorationThickness]);
    check('...and a single one as before', lineOf('Underline 1').textDecorationStyle === 'solid' && /underline/.test(lineOf('Underline 1').textDecorationLine));

    // ---- page 2: tab stops and their leaders
    T.goTo(1);
    await wait(600);
    const stopsOf = (start) => find(1, start).text.paras[0].tabs;
    check('a stop\'s leader is read: dots, dashes, a line, or none', stopsOf('Leader 1')[0].leader === '.' && stopsOf('Leader 2')[0].leader === '-' && stopsOf('Leader 3')[0].leader === '_' && !stopsOf('Leader 0')[0].leader, [stopsOf('Leader 1'), stopsOf('Leader 2'), stopsOf('Leader 3')]);
    check('...and whether it is a right, centre or decimal stop', stopsOf('Leader 1')[0].align === 'right' && stopsOf('Centre')[0].align === 'center' && stopsOf('Decimal')[0].align === 'decimal' && stopsOf('Left')[0].align === 'left', [stopsOf('Leader 1')[0].align, stopsOf('Centre')[0].align, stopsOf('Decimal')[0].align]);
    // where the words after the tab are, in points from the left of the text
    const after = (start, word) => {
      const s = find(1, start), flow = flowOf(1, s);
      const tab = flow.querySelector('.op-tab');
      const sp = [...flow.querySelectorAll('span')].find((x) => x.firstChild && x.firstChild.nodeType === 3 && x.textContent.includes(word));
      const range = document.createRange();
      const i = sp.firstChild.data.indexOf(word);
      range.setStart(sp.firstChild, i); range.setEnd(sp.firstChild, i + word.length);
      const rc = range.getBoundingClientRect(), fr = flow.getBoundingClientRect(), tr = tab.getBoundingClientRect();
      return { left: (rc.left - fr.left) / k(), right: (rc.right - fr.left) / k(), tabLeft: (tr.left - fr.left) / k(), tabRight: (tr.right - fr.left) / k(), tab };
    };
    const right = after('Leader 1', 'page 12');
    check('words after a tab to a right stop end at the stop', near(right.right, 460, 0.6), right.right);
    const centre = after('Centre', 'in the middle');
    check('...to a centre stop are centred on it', near((centre.left + centre.right) / 2, 300, 0.6), [centre.left, centre.right]);
    const dec = after('Decimal', '12');
    check('...to a decimal stop have their decimal point at it', near(dec.right, 300, 0.6), dec.right);
    const left = after('Left', 'after the dots');
    check('...to a left stop start at it, as before', near(left.left, 300, 0.6), left.left);
    const lead = (start) => { const t = flowOf(1, find(1, start)).querySelector('.op-tab'); return { n: (t.dataset.lead || '').length, ch: (t.dataset.lead || '')[0], w: t.getBoundingClientRect().width / k(), dots: t.opLead ? t.opLead.w : 0, pad: t.opLead ? t.opLead.pad : 0, shown: getComputedStyle(t, '::before').content }; };
    const l1 = lead('Leader 1'), l0 = lead('Leader 0'), l2 = lead('Leader 2'), l3 = lead('Leader 3');
    check('the gap before a stop with a leader is filled with dots', l1.ch === '.' && l1.n > 60 && l1.dots > l1.w - 4.5 && l1.dots <= l1.w + 0.01 && /\.\.\./.test(l1.shown), l1);
    check('...with dashes, or a line', l2.ch === '-' && l2.dots > l2.w - 5.5 && l3.ch === '_' && l3.dots > l3.w - 8.5, [l2, l3]);
    check('...and a stop without a leader stays empty', l0.n === 0 && l0.w > 300, l0);
    // the dots of the lines of a contents list stand under each other
    const list = flowOf(1, find(1, 'Introduction'));
    const tabs = [...list.querySelectorAll('.op-tab')];
    const fr = list.getBoundingClientRect();
    const ends = tabs.map((t) => (t.getBoundingClientRect().right - fr.left) / k() - t.opLead.pad);
    const adv = tabs[0].opLead.w / tabs[0].dataset.lead.length;
    check('the dots of a contents list stand under each other', tabs.length === 4 && ends.every((e) => { const m = (((e - ends[0]) / adv) % 1 + 1) % 1; return m < 0.03 || m > 0.97; }), [ends, adv]);
    const numbers = ['1', '4', '12', '27'].map((n, i) => { const p = list.children[i]; const sp = p.querySelector('.op-tab').nextSibling; return (sp.getBoundingClientRect().right - fr.left) / k(); });
    check('...and its page numbers end at the same place', numbers.every((x) => near(x, 470, 0.6)), numbers);
    const bold = lead('Big bold');
    check('the dots are in the text\'s size', bold.n > 20 && bold.dots / bold.n > 1.5 * (l1.dots / l1.n), [bold.dots / bold.n, l1.dots / l1.n]);

    // ---- editing keeps a leader, and a kind of underline
    const box = find(1, 'Leader 1');
    T.startEdit(1, box, flowOf(1, box), null, { a: { p: 0, o: 1e9 }, b: { p: 0, o: 1e9 } });
    await wait(300);
    document.execCommand('insertText', false, '3');
    await wait(200);
    T.commitEdit();
    await wait(300);
    const edited = T.doc().pages[1].shapes.find((s) => textOf(s).startsWith('Leader 1'));
    check('typing in a line with a leader keeps the tab and its leader', textOf(edited) === 'Leader 1 Dot\tpage 123' && edited.text.paras[0].tabs[0].leader === '.' && edited.text.paras[0].tabs[0].align === 'right', [textOf(edited), edited.text.paras[0].tabs]);
    const again = (() => { const flow = flowOf(1, edited); const sp = [...flow.querySelectorAll('span')].find((x) => x.textContent.includes('page 123')); return (sp.getBoundingClientRect().right - flow.getBoundingClientRect().left) / k(); })();
    check('...and the longer words still end at the stop', near(again, 460, 0.6), again);
    T.undo();
    await wait(300);
    T.goTo(0);
    await wait(400);
    const wavy = T.doc().pages[0].shapes.find((s) => textOf(s).startsWith('Underline 9'));
    T.startEdit(0, wavy, flowOf(0, wavy), null, { a: { p: 0, o: 1e9 }, b: { p: 0, o: 1e9 } });
    await wait(300);
    document.execCommand('insertText', false, ' more');
    await wait(200);
    T.commitEdit();
    await wait(300);
    const wavy2 = T.doc().pages[0].shapes.find((s) => textOf(s).startsWith('Underline 9'));
    check('typing in wavy-underlined text keeps it wavy', textOf(wavy2).endsWith('words more') && wavy2.text.paras[0].runs.every((r) => !r.text || (r.underline && r.underline_style === 'wave')), wavy2.text.paras[0].runs);
    T.undo();
    await wait(300);

    // ---- page 4: links
    T.goTo(3);
    await wait(500);
    const runs = (start) => find(3, start).text.paras[0].runs;
    const linked = runs('Some words').filter((r) => r.link);
    check('a link on words is read from the Publisher file', linked.length === 1 && linked[0].text === 'a link' && linked[0].link === 'https://www.example.org/words', runs('Some words').map((r) => [r.text, r.link]));
    const mail = runs('Write to us').filter((r) => r.link);
    check('...and an e-mail link', mail.length === 1 && mail[0].text === 'this address' && mail[0].link === 'mailto:office@example.org', runs('Write to us').map((r) => [r.text, r.link]));
    const objects = doc.pages[3].shapes.filter((s) => s.link).map((s) => [s.kind, s.link]);
    check('links on a shape and on a picture are read', objects.length === 2 && objects.some(([kd, u]) => kd === 'shape' && u === 'https://www.example.org/shape') && objects.some(([kd, u]) => kd === 'picture' && u === 'https://www.example.org/picture'), objects);
    check('no link is listed as lost when the file is opened', !(doc.losses && doc.losses.link), doc.losses);
    const sp = [...flowOf(3, find(3, 'Some words')).querySelectorAll('span')].find((x) => x.textContent === 'a link');
    check('the linked words say where they go', !!sp && /example\.org\/words/.test(sp.title), sp && sp.title);

    // ---- the Word documents and the PDF (looked into by the runner)
    T.send({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'compat.docx' });
    await wait(2500);
    T.exportDocx.path = out + 'compat-same.docx';
    T.exportDocx(true);
    check('the Word document that looks the same is exported', await waitFor(() => /Exported compat-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
    await wait(500);
    T.exportPdf.path = out + 'compat.pdf';
    T.exportPdf();
    await wait(6000);
    check('a Word document and a PDF are written (looked into by the runner)', true);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
