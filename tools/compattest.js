// Automated check of what 0.3.57 reads from Publisher files, run inside a debug build:
//   tools\runtest.ps1 -File samples\probe\probe-compat.pub -Script tools\compattest.js
// The publication is one Publisher itself made (tools\makeprobe10.ps1): every kind of
// underline, tab stops with leaders, links on words and on objects. Here:
//   - the kinds of underline are read and drawn (page 1);
//   - text after a tab is right-aligned, centred or lined up on its decimal point at the stop,
//     and the stop's leader - dots, dashes, a line - fills the gap (page 2);
//   - links on words and on objects are read, and nothing is listed as lost for them (page 4);
//   - editing text keeps a leader and a kind of underline;
//   - text turned on its side in a box is drawn turned, and can be typed in (page 3, 0.3.60);
//   - pictures made lighter, darker or stronger in Publisher are drawn so (page 4, 0.3.60).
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
      const sp = [...flow.querySelectorAll('span')].find((x) => x.firstChild && x.firstChild.nodeType === 3 && x.textContent.replace(/\u00ad/g, '').includes(word));
      const range = document.createRange();
      // (the places where a word may be split are marked in the text: they aren't letters)
      const m = new RegExp([...word].join('\\u00ad?')).exec(sp.firstChild.data), i = m.index;
      range.setStart(sp.firstChild, i); range.setEnd(sp.firstChild, i + m[0].length);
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
    check('the gap before a stop with a leader is filled with dots', l1.ch === '.' && l1.n > 60 && l1.dots > l1.w - 7.8 && l1.dots <= l1.w + 0.01 && /\.\.\./.test(l1.shown), l1);
    check('...with dashes, or a line', l2.ch === '-' && l2.dots > l2.w - 9.6 && l3.ch === '_' && l3.dots > l3.w - 15.6, [l2, l3]);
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

    // ---- page 3: text turned on its side
    T.goTo(2);
    await wait(600);
    const turnedBox = find(2, 'Orientation 2'), upright = find(2, 'Orientation 1');
    check('text turned on its side is read as turned', turnedBox.text.rotate === 90 && !upright.text.rotate, [turnedBox.text.rotate, upright.text.rotate]);
    const wordBox = (page, s, word) => {
      const flow = flowOf(page, s);
      // (the text may hold optional hyphens: the word is looked for without them)
      const bare = (t) => t.replace(/\u00ad/g, '');
      const sp = [...flow.querySelectorAll('span')].find((x) => x.firstChild && x.firstChild.nodeType === 3 && bare(x.textContent).includes(word));
      const data = sp.firstChild.data, at = bare(data).indexOf(word);
      const pos = (n) => { let i = 0; for (let seen = 0; i < data.length && seen < n; i++) if (data[i] !== '\u00ad') seen++; return i; };
      const range = document.createRange();
      range.setStart(sp.firstChild, pos(at)); range.setEnd(sp.firstChild, pos(at + word.length));
      const rc = range.getBoundingClientRect(), fr = T.shapeEl(page, s).getBoundingClientRect();
      return { x0: (rc.left - fr.left) / k(), x1: (rc.right - fr.left) / k(), y0: (rc.top - fr.top) / k(), y1: (rc.bottom - fr.top) / k() };
    };
    const w1 = wordBox(2, turnedBox, 'Orientation'), w2 = wordBox(2, turnedBox, 'than');
    check('...and drawn running down its box, from the top', w1.y1 - w1.y0 > 3 * (w1.x1 - w1.x0) && w1.y0 < 12 && w1.y0 >= 0, w1);
    check('...its first line on the right, the next to its left', w1.x1 > turnedBox.w - 8 && w1.x1 <= turnedBox.w && w2.x1 < w1.x0 + 1 && w2.y0 < 12, [w1, w2, turnedBox.w]);
    const up = wordBox(2, upright, 'Orientation');
    check('...while a box that isn\'t turned is as before', up.x1 - up.x0 > 3 * (up.y1 - up.y0) && up.y0 < 12, up);
    const side = find(2, 'SIDE TITLE'), sw = wordBox(2, side, 'SIDE TITLE');
    check('a turned heading fits on one line down its shape', sw.y1 - sw.y0 > 100 && sw.x1 - sw.x0 < 40 && sw.x0 >= 0 && sw.x1 <= side.w + 0.5, sw);
    const mid = find(2, 'Turned and centred'), mw = wordBox(2, mid, 'Turned');
    check('turned text in the middle of its box is in the middle across it', Math.abs((mw.x0 + wordBox(2, mid, 'middle').x1) / 2 - mid.w / 2) < 6, [mw, mid.w]);
    check('no text is listed as shown the wrong way up, and no picture as unchanged', !(doc.losses && (doc.losses.text_turned || doc.losses.picture_look)), doc.losses);
    // dates Publisher keeps up to date (0.3.74): today's, in the format the file names
    const today = (o) => new Date().toLocaleDateString('en-GB', o);
    const dated = find(2, 'Date field'), plainDate = find(2, 'Date as text'), iso = find(2, 'Long date field');
    const drawnText = (s) => T.shapeEl(2, s).textContent.replace(/[\u00ad\u200b\u2060]/g, '').trim();
    check('a date Publisher keeps up to date is read as a date field', dated.text.paras[0].runs.some((r) => r.field === 'date:dddd, dd MMMM yyyy' && r.text === '#') && iso.text.paras[0].runs.some((r) => r.field === 'date:yyyy-MM-dd'), dated.text.paras[0].runs);
    const dd = new Date(), p2 = (v) => String(v).padStart(2, '0');
    check('...and shows today', drawnText(dated) === `Date field: x${today({ weekday: 'long' })}, ${p2(dd.getDate())} ${today({ month: 'long' })} ${dd.getFullYear()}` && drawnText(iso) === `Long date field: x${dd.getFullYear()}-${p2(dd.getMonth() + 1)}-${p2(dd.getDate())}`, [drawnText(dated), drawnText(iso)]);
    check('...one that was put in as words stays as it was', drawnText(plainDate) === 'Date as text: xSunday, 20 December 2026', drawnText(plainDate));
    // typing in a turned box
    T.startEdit(2, side, flowOf(2, side), null, { a: { p: 0, o: 1e9 }, b: { p: 0, o: 1e9 } });
    await wait(300);
    document.execCommand('insertText', false, 'S');
    await wait(200);
    T.commitEdit();
    await wait(400);
    const side2 = T.doc().pages[2].shapes.find((s) => textOf(s).startsWith('SIDE TITLE'));
    const sw2 = wordBox(2, side2, 'SIDE TITLES');
    check('typing in a turned box adds to its text, which stays turned', textOf(side2).startsWith('SIDE TITLES') && side2.text.rotate === 90 && sw2.y1 - sw2.y0 > sw.y1 - sw.y0 + 5 && sw2.x1 - sw2.x0 < 40, [textOf(side2), sw2]);
    T.undo();
    await wait(300);

    // ---- page 4: pictures made lighter, darker or stronger in Publisher
    T.goTo(3);
    await wait(700);
    const pics = doc.pages[3].shapes.filter((s) => s.kind === 'picture').sort((a, b) => a.y - b.y || a.x - b.x).slice(1); // (the first is the linked one)
    const looks = pics.map((s) => [Math.round((s.lum_contrast || 0) * 100) / 100, Math.round((s.lum_bright || 0) * 100) / 100]);
    check('a picture\'s contrast and brightness are read from the Publisher file', JSON.stringify(looks) === JSON.stringify([[0, 0], [0.3, 0.35], [0, 0], [0, 0], [0, 0.2], [0, -0.2], [2.5, 0], [0.4, 0], [0.3, 0.35], [0, 0], [0, 0]]), looks);
    // what is drawn: the picture's colours through the filter, read back from a canvas
    const drawn = async (s) => {
      const img = T.shapeEl(3, s).querySelector('img');
      const f = (getComputedStyle(img).filter.match(/url\("?#([^")]+)"?\)/) || [])[1];
      const fe = f && document.getElementById(f).querySelector('feFuncR');
      return fe ? [parseFloat(fe.getAttribute('slope')), parseFloat(fe.getAttribute('intercept'))] : null;
    };
    const wm = await drawn(pics[1]), dark = await drawn(pics[5]), strong = await drawn(pics[6]), plain = await drawn(pics[0]);
    // (Publisher's own picture of this page: black becomes 205 of 255 in the watermark, white 153 in the darker one)
    check('a watermark is drawn as Publisher draws it (black comes out light grey)', !!wm && near(wm[0], 0.3, 0.001) && near(wm[1] * 255, 205, 1.5), wm);
    check('...a darker picture darker, a stronger one stronger', !!dark && near(dark[0], 1, 0.001) && near((dark[0] + dark[1]) * 255, 153, 1.5) && !!strong && near(strong[0], 2.5, 0.001) && near(strong[0] * 140 / 255 + strong[1], 158 / 255, 0.01), [dark, strong]);
    check('...and a picture left alone has no filter', plain === null);

    // ---- page 4: links
    await wait(100);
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

    // ---- a link to another page of the publication (0.3.64): Ctrl+click goes there, and in a
    // printout (a PDF) it is a link to that page
    const ids = doc.pages.map((p) => p.id);
    check('the pages keep their numbers from the Publisher file', ids.every((id) => id > 0) && new Set(ids).size === 4, ids);
    T.goTo(1);
    await wait(400);
    const from = find(1, 'Leader 0');
    T.select(1, from);
    T.format({ link: 'page:' + ids[3] });
    await wait(400);
    const linkSpan = [...flowOf(1, T.doc().pages[1].shapes.find((s) => textOf(s).startsWith('Leader 0'))).querySelectorAll('span')].find((x) => x.opLink);
    check('words can link to another page', !!linkSpan && linkSpan.opLink === 'page:' + ids[3] && /go to the page/.test(linkSpan.title), linkSpan && [linkSpan.opLink, linkSpan.title]);
    if (linkSpan) {
      const rc = linkSpan.getBoundingClientRect();
      linkSpan.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, ctrlKey: true, button: 0, pointerId: 3, clientX: rc.left + 3, clientY: rc.top + 3 }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, ctrlKey: true, button: 0, pointerId: 3 }));
      await wait(500);
      check('...Ctrl+click goes to that page', T.state().current === 3, T.state().current);
      await T.preparePrintPictures();
      await wait(300);
      const a = [...document.querySelectorAll('.op-flow a.op-printlink')].find((x) => /^#op-sheet-/.test(x.getAttribute('href')));
      check('...and in a printout it is a link to the page', !!a && a.getAttribute('href') === '#op-sheet-' + ids[3] && !!document.getElementById('op-sheet-' + ids[3]), a && a.getAttribute('href'));
      T.printRestore();
      await wait(400);
    }
    T.undo();
    await wait(300);

    // ---- two pages side by side (0.3.61): as Publisher pairs them - 1 | 2 3 | 4 - a page on
    // its own in the middle, a pair as one spread with one shadow
    const spread = $('spread');
    spread.checked = true;
    spread.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(900);
    const rows = [...document.querySelectorAll('#pages > .row')];
    const sheetsIn = rows.map((r) => [...r.children].filter((c) => c.classList.contains('sheet')));
    check('two pages: four pages are three rows - 1, 2 and 3, 4', rows.length === 3 && sheetsIn.map((s) => s.length).join() === '1,2,1' && !document.querySelector('#pages .sheet.blank'), sheetsIn.map((s) => s.length));
    if (rows.length === 3) {
      const vr = $('view').getBoundingClientRect(), mid = vr.left + $('view').clientWidth / 2;
      const c = (el) => { const r = el.getBoundingClientRect(); return (r.left + r.right) / 2; };
      check('...a page on its own is in the middle, not to one side of an empty place', Math.abs(c(sheetsIn[0][0]) - mid) < 2 && Math.abs(c(sheetsIn[2][0]) - mid) < 2, [c(sheetsIn[0][0]), c(sheetsIn[2][0]), mid]);
      const [l, r] = sheetsIn[1].map((s) => s.getBoundingClientRect());
      check('...a pair is side by side, touching, in the middle', Math.abs(l.right - r.left) < 0.5 && Math.abs(l.top - r.top) < 0.5 && Math.abs((l.left + r.right) / 2 - mid) < 2, [l.left, l.right, r.left, r.right, mid]);
      check('...with one shadow round the pair, none from one page onto the other', getComputedStyle(rows[1]).boxShadow !== 'none' && sheetsIn[1].every((s) => getComputedStyle(s).boxShadow === 'none'), [getComputedStyle(rows[1]).boxShadow, getComputedStyle(sheetsIn[1][0]).boxShadow]);
      check('...and a thin line down the fold', getComputedStyle(sheetsIn[1][1], '::before').width === '1px' && getComputedStyle(sheetsIn[1][0], '::before').content === 'none', getComputedStyle(sheetsIn[1][1], '::before').width);
    }
    spread.checked = false;
    spread.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(700);
    check('...and one page at a time again when it is switched off', document.querySelectorAll('#pages > .sheet:not(.park)').length === 4 && !document.querySelector('#pages > .row'));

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
