// Automated check of text with a look (0.3.51), run inside a debug build:
//   tools\runtest.ps1 -File samples\Worksheet_8.pub -Script tools\pastetest.js
//   - text pasted from Word, a web page or Google Docs keeps bold, italic, sizes, colours,
//     highlighting, links, lists and alignment (web/paste.js), as one step for Undo, with a
//     "Keep text only" button; nothing else in the clipboard's HTML gets into the page
//     (scripts, pictures, style sheets, forms, addresses that aren't web addresses);
//   - text copied in OpenPub is pasted back with its look, and goes to other programs as HTML;
//   - highlighting; links on words (Ctrl+K), kept in a printout and in a Word document;
//   - Word's keys while typing (Ctrl+] and Ctrl+[, Ctrl+1 / 2 / 5, Ctrl+Space, Ctrl+=).
// Saves out/paste-look.docx and out/paste-look.pdf, which the runner looks into
// (tools/docx-inside.py textlook, tools/pdflinks.py). Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const out = window.OPENPUB_OUT;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
const aid = (m) => window.ipc.postMessage(JSON.stringify(m));
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const CTRL = 2, SHIFT = 8;
const press = async (key, code, vk, mods = 0, text) => {
  aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: Object.assign({ type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers: mods }, text ? { text } : {}) });
  aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers: mods } });
  await wait(120);
};
const type = async (s) => { for (const ch of s) await press(ch, ch === ' ' ? 'Space' : 'Key' + ch.toUpperCase(), ch.toUpperCase().charCodeAt(0), 0, ch); };
const textOf = (o) => o.paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
const clip = (data) => { const dt = new DataTransfer(); for (const k in data) dt.setData(k, data[k]); return dt; };
const paste = (target, data) => target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clip(data), bubbles: true, cancelable: true }));

const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset=utf-8>
<style><!--
 p.MsoNormal, li.MsoNormal, div.MsoNormal {margin:0cm; font-size:11.0pt; font-family:"Arial",sans-serif;}
 h1 {margin-top:12.0pt; font-size:16.0pt; font-family:"Arial",sans-serif; color:#2F5496; font-weight:normal;}
 p.MsoListParagraph {margin-left:36.0pt; font-size:11.0pt; font-family:"Arial",sans-serif;}
 @page WordSection1 {size:595.3pt 841.9pt;}
--></style></head><body lang=EN-GB style='word-wrap:break-word'>
<p class=MsoNormal>outside the copied part</p>
<!--StartFragment-->
<h1>Heading<o:p></o:p></h1>
<p class=MsoNormal>Plain <b>bold</b> <i>italic</i> <u>under</u> <span style='font-size:20.0pt;color:red'>big red</span> <span style='background:yellow;mso-highlight:yellow'>marked</span> <a href="https://example.org/a">link</a> x<sup>2</sup><o:p></o:p></p>
<p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>\u00b7<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;</span></span></span><![endif]>First item<o:p></o:p></p>
<p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>\u00b7&nbsp;</span><![endif]>Second item<o:p></o:p></p>
<p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:l1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>Numbered<o:p></o:p></p>
<p class=MsoNormal align=center style='text-align:center'>Centred<o:p></o:p></p>
<!--EndFragment-->
</body></html>`;
const WEB = `<html><body><!--StartFragment--><h2 style="font-size: 24px; font-weight: 700; color: rgb(32, 33, 36); font-family: Arial, sans-serif; background-color: rgb(255, 255, 255);">News</h2>
<p style="font-size: 16px; color: rgb(32, 33, 36); background-color: rgb(255, 255, 255);">Some <strong>strong</strong> and <em>slanted</em> words<br>second line</p>
<ul><li>apple</li><li>pear</li></ul><ol start="3"><li>three</li><li>four</li></ol>
<table><tr><th>Name</th><th>Score</th></tr><tr><td>Ann</td><td>7</td></tr></table>
<p style="color: rgb(250, 250, 250); background-color: rgb(20, 20, 20);">pale on a dark page</p>
<div style="display:none">hidden words</div><!--EndFragment--></body></html>`;
const DOCS = `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.38;text-align: right;"><span style="font-size:14pt;font-family:Arial,sans-serif;color:#0000ff;font-weight:700;font-style:italic;text-decoration:underline;vertical-align:baseline;white-space:pre-wrap;">Docs  text</span><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;font-weight:400;font-style:normal;text-decoration:line-through;vertical-align:sub;white-space:pre-wrap;">low</span></p></b>`;
const HOSTILE = `<img src="https://203.0.113.9/x.png" onerror="window.__pwned=1"><script>window.__pwned=2<\/script>
<a href="javascript:window.__pwned=3">click</a> <a href="file:///c:/windows/win.ini">file</a> <a href="https://exa mple.org/x">spaced</a>
<iframe src="https://203.0.113.9/"></iframe><style>@import url(https://203.0.113.9/a.css); p{background:url(https://203.0.113.9/b.png); color: expression(alert(1))}</style>
<p style="color:red;background:url(https://203.0.113.9/c.png);font-family:Arial" onclick="window.__pwned=4" id="ribbon" class="sheet">Hello <b onmouseover="window.__pwned=5">there</b></p>
<svg onload="window.__pwned=6"><text>svg words</text></svg><meta http-equiv="refresh" content="0;url=https://203.0.113.9/">
<form action="https://203.0.113.9/"><input value="secret"><button>press</button></form><object data="https://203.0.113.9/o"></object>
<link rel=stylesheet href="https://203.0.113.9/l.css"><base href="https://203.0.113.9/"><template><p>templated</p></template>
<span style="font-size:99999pt; color:#12345678zz">huge</span><span style="font-family:'Comic\\"; x'">odd</span>`;

(async () => {
  try {
    await wait(1500);
    const fonts = await (await fetch('fonts.json')).json();
    const P = OpenPubPaste;

    // ---- reading the clipboard's HTML (web/paste.js)
    log('--- reading HTML');
    const w = P.fromHtml(WORD, { fonts });
    const wp = w ? w.paras : [];
    const looks = (p) => p.runs.map((r) => r.text + JSON.stringify(r.look)).join('|');
    check('Word: only the copied part is read, as six paragraphs', wp.length === 6 && !/outside/.test(w.plain), w && w.plain);
    const h = wp[0] && wp[0].runs[0];
    check('Word: a heading takes its style from the style sheet (16 pt, its colour, not bold)', !!h && h.text === 'Heading' && h.look.size === 16 && h.look.color === '#2f5496' && h.look.bold === false && h.look.font === 'Arial', h);
    const body = wp[1] || { runs: [] };
    const run = (t) => body.runs.find((r) => r.text.trim() === t) || { look: {} };
    check('Word: plain text has the Normal style\'s size and font', run('Plain').look.size === 11 && run('Plain').look.font === 'Arial' && !run('Plain').look.bold, looks(body));
    check('Word: bold, italic and underline', run('bold').look.bold === true && run('italic').look.italic === true && run('under').look.underline === true, looks(body));
    check('Word: a size and a colour', run('big red').look.size === 20 && run('big red').look.color === '#ff0000', run('big red'));
    check('Word: highlighting', run('marked').look.highlight === '#ffff00', run('marked'));
    check('Word: a link, underlined in blue', run('link').look.link === 'https://example.org/a' && run('link').look.underline === true && run('link').look.color === '#0563c1', run('link'));
    check('Word: superscript', run('2').look.script === 1, looks(body));
    check('Word: bullets and numbers, without Word\'s own markers', wp[2].list === 'bullet' && wp[2].runs.map((r) => r.text).join('') === 'First item' && wp[3].list === 'bullet' && wp[4].list === 'number' && wp[4].runs.map((r) => r.text).join('') === 'Numbered', wp.slice(2, 5).map((p) => [p.list, p.runs.map((r) => r.text).join('')]));
    check('Word: a centred paragraph', wp[5].align === 'center' && !wp[5].list, wp[5]);

    const web = P.fromHtml(WEB, { fonts });
    const bp = web ? web.paras : [];
    check('web: a heading, a paragraph with a line break, two lists, a table, and no hidden words', !!web && web.plain === 'News\nSome strong and slanted words\nsecond line\napple\npear\nthree\nfour\nName\tScore\nAnn\t7\npale on a dark page', web && web.plain);
    check('web: sizes in pixels become points (24 px = 18 pt, 16 px = 12 pt)', bp[0].runs[0].look.size === 18 && bp[1].runs[0].look.size === 12, [bp[0].runs[0].look, bp[1].runs[0].look]);
    check('web: a page\'s white background is not highlighting', bp.every((p) => p.runs.every((r) => !r.look.highlight)), bp.map(looks));
    check('web: lists, the numbered one starting at 3', bp[2].list === 'bullet' && bp[3].list === 'bullet' && bp[4].list === 'number' && bp[4].start === 3 && bp[5].list === 'number' && !bp[5].start, bp.slice(2, 6).map((p) => [p.list, p.start]));
    check('web: a table\'s heading cells are bold', bp[6].runs[0].look.bold === true && !bp[7].runs[0].look.bold, [looks(bp[6]), looks(bp[7])]);
    check('web: near-white words from a dark page don\'t keep their colour', bp[8] && !bp[8].runs[0].look.color && !bp[8].runs[0].look.highlight, bp[8] && looks(bp[8]));

    const gd = P.fromHtml(DOCS, { fonts });
    const g0 = gd.paras[0].runs[0].look, g1 = gd.paras[0].runs[1].look;
    check('Google Docs: its wrapper isn\'t bold; the spans\' own looks are read', g0.bold === true && g0.italic === true && g0.underline === true && g0.size === 14 && g0.color === '#0000ff' && g1.bold === false && g1.strike === true && g1.script === 2, [g0, g1]);
    check('Google Docs: spaces kept as typed, and right-aligned', gd.paras[0].runs[0].text === 'Docs  text' && gd.paras[0].align === 'right', gd.paras[0]);
    check('a font that isn\'t installed here is not taken', !P.fromHtml('<p style="font-family:\'No Such Font 123\', fantasy">x</p>', { fonts }).paras[0].runs[0].look.font);
    check('nothing to read gives nothing', P.fromHtml('', { fonts }) === null && P.fromHtml('<p> </p><img src="a.png">', { fonts }) === null && P.fromHtml('x'.repeat(5000000), { fonts }) === null);

    // ---- hostile HTML
    log('--- hostile HTML');
    const scripts0 = document.scripts.length, nodes0 = document.querySelectorAll('img, iframe, object, form, link, base, meta, svg').length;
    const bad = P.fromHtml(HOSTILE, { fonts });
    await wait(600);
    check('hostile HTML runs nothing', window.__pwned === undefined, window.__pwned);
    check('...fetches nothing', !performance.getEntriesByType('resource').some((e) => /203\.0\.113\.9/.test(e.name)));
    check('...and only its words are read', !!bad && bad.plain === 'click file spaced\nHello there\npresshuge odd' || /Hello there/.test(bad.plain) && !/secret|svg words|templated|window\./.test(bad.plain), bad && bad.plain);
    const all = bad.paras.flatMap((p) => p.runs);
    check('addresses that aren\'t web or e-mail addresses are not links', all.every((r) => !r.look.link), all.filter((r) => r.look.link));
    check('sizes and colours are kept within bounds', all.every((r) => (r.look.size == null || (r.look.size >= 4 && r.look.size <= 400)) && (r.look.color == null || /^#[0-9a-f]{6}$/.test(r.look.color)) && (r.look.font == null || fonts.includes(r.look.font))), all.map((r) => r.look));

    // ---- pasting into text
    log('--- pasting into text');
    T.addPage();
    await wait(400);
    const page = T.state().current;
    const shapes = () => T.doc().pages[page].shapes;
    const bySeq = (seq) => shapes().find((s) => s.seq === seq);
    T.addText();
    await wait(300);
    const seq = T.state().sel.shapes[0].seq;
    T.setGeom('w', 400); T.setGeom('h', 300);
    T.startEdit(page, bySeq(seq), T.shapeEl(page, bySeq(seq)).querySelector('.op-flow'));
    await wait(200);
    await type('Start ');
    const undo0 = T.state().undo;
    paste(document.activeElement, { 'text/plain': 'Heading\nPlain bold italic', 'text/html': HOSTILE });
    await wait(400);
    check('pasting hostile HTML into text: nothing runs', window.__pwned === undefined, window.__pwned);
    check('...no script, picture, frame or form is added to the page', document.scripts.length === scripts0 && document.querySelectorAll('img, iframe, object, form, link, base, meta, svg').length === nodes0);
    check('...and the page doesn\'t mention the hostile address or carry its handlers', !/203\.0\.113\.9|onclick|onmouseover|javascript:/.test(document.getElementById('pages').outerHTML));
    T.undo();
    await wait(300);
    check('one Undo takes the paste back and typing carries on', T.state().editing && textOf(JSON.parse(T.docJsonLive()).pages[page].shapes.find((s) => s.seq === seq).text) === 'Start ', T.state().editing);

    const undo1 = T.state().undo;
    paste(document.activeElement, { 'text/plain': 'ignored when there is HTML', 'text/html': WORD });
    await wait(400);
    const body1 = () => JSON.parse(T.docJsonLive()).pages[page].shapes.find((s) => s.seq === seq).text;
    let ps = body1().paras;
    check('pasting from Word: six paragraphs, the first joined to what was typed', ps.length === 6 && textOf(body1()).startsWith('Start Heading\nPlain bold italic under big red marked link x2\nFirst item'), textOf(body1()));
    const pr = (i, t) => ps[i].runs.find((r) => r.text.trim() === t) || {};
    check('...what was typed keeps its own look, the heading has Word\'s', ps[0].runs[0].text === 'Start ' && ps[0].runs[0].size === 12 && pr(0, 'Heading').size === 16 && pr(0, 'Heading').color === '#2f5496', ps[0].runs);
    check('...bold, italic, underline, size, colour', pr(1, 'bold').bold === true && pr(1, 'italic').italic === true && pr(1, 'under').underline === true && pr(1, 'big red').size === 20 && pr(1, 'big red').color === '#ff0000', ps[1].runs);
    check('...highlighting and a link', pr(1, 'marked').highlight === '#ffff00' && pr(1, 'link').link === 'https://example.org/a', ps[1].runs);
    check('...bullets and a number, indented as OpenPub\'s lists are', !!ps[2].bullet && ps[2].bullet.number == null && ps[2].first < 0 && !!ps[4].bullet && ps[4].bullet.number != null, [ps[2], ps[4]].map((p) => [p.bullet, p.left, p.first]));
    check('...a centred paragraph', ps[5].align === 'center' && !ps[5].bullet, ps[5]);
    const el = T.shapeEl(page, bySeq(seq));
    const marked = [...el.querySelectorAll('.op-flow span')].find((s) => s.textContent.trim() === 'marked');
    const linked = [...el.querySelectorAll('.op-flow span')].find((s) => s.textContent.trim() === 'link');
    check('the highlight is drawn behind its word', !!marked && getComputedStyle(marked).backgroundColor === 'rgb(255, 255, 0)', marked && getComputedStyle(marked).backgroundColor);
    check('the link is on its word (Ctrl+click opens it)', !!linked && T.linkAt(linked) === 'https://example.org/a' && /Ctrl\+click/.test(linked.title) && T.linkAt(marked) === null);
    check('typing carries on after the pasted text', T.state().editing && (() => { const c = T.caretNow(); return c && c.a.p === 5 && c.a.o === 7; })(), T.caretNow());
    check('it is one step for Undo', T.state().undo === undo1 + 1 && undo1 === undo0 + 1, [undo0, undo1, T.state().undo]);
    const chip = $('pastechip');
    check('a "Keep text only" button appears by the cursor', !chip.hidden && /Keep text only/.test(chip.textContent) && chip.getBoundingClientRect().right <= innerWidth && T.pasteChip() != null);
    $('pastechipplain').click();
    await wait(400);
    ps = body1().paras;
    check('"Keep text only" leaves the words in the look of the text around them', textOf(body1()).startsWith('Start ignored when there is HTML') && ps.every((p) => p.runs.every((r) => r.size === 12 && !r.bold && !r.highlight && !r.link)) && T.state().editing, textOf(body1()));
    check('...and the button goes away', chip.hidden && T.pasteChip() == null);
    T.undo();
    await wait(300);
    paste(document.activeElement, { 'text/plain': 'x', 'text/html': WORD });
    await wait(300);
    check('the button comes back with the next paste', !chip.hidden);
    await type('a');
    check('...and goes away when typing carries on', chip.hidden);
    T.undo(); await wait(200);
    T.undo(); await wait(300);
    check('Undo twice: the letter, then the paste', textOf(body1()) === 'Start ', textOf(body1()));

    // a selection is replaced; one line goes into the middle of a line
    paste(document.activeElement, { 'text/plain': 'x', 'text/html': '<span style="font-weight:700;color:#008000">green</span>' });
    await wait(300);
    T.commitEdit();
    await wait(200);
    let box = bySeq(seq);
    check('one pasted line joins the line it is pasted into', box.text.paras.length === 1 && textOf(box.text) === 'Start green' && box.text.paras[0].runs[1].bold === true && box.text.paras[0].runs[1].color === '#008000', box.text.paras);
    let flow = T.shapeEl(page, box).querySelector('.op-flow');
    T.startEdit(page, box, flow, null, { a: { p: 0, o: 2 }, b: { p: 0, o: 8 } });
    await wait(200);
    paste(document.activeElement, { 'text/plain': 'x', 'text/html': '<p>one</p><p><i>two</i></p>' });
    await wait(300);
    T.commitEdit();
    await wait(200);
    box = bySeq(seq);
    check('pasting over a selection replaces it; two paragraphs split the line', textOf(box.text) === 'Stone\ntwoeen' && box.text.paras[1].runs[0].italic === true && box.text.paras[1].runs[1].color === '#008000', box.text.paras.map((p) => p.runs));

    // ---- copying in OpenPub
    log('--- copy and paste in OpenPub');
    T.select(page, box);
    flow = T.shapeEl(page, box).querySelector('.op-flow');
    T.startEdit(page, box, flow, null, { a: { p: 0, o: 0 }, b: { p: 1, o: 3 } });
    await wait(200);
    T.setHighlight('#00ffff');
    await wait(300);
    const dt = new DataTransfer();
    document.activeElement.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
    check('Copy puts the words on the clipboard as plain text', dt.getData('text/plain') === 'Stone\ntwo', dt.getData('text/plain'));
    const html = dt.getData('text/html');
    check('...as HTML for other programs (Word)', /<i|font-style:italic/.test(html) && /background-color:#00ffff/.test(html) && /Stone/.test(html) && !/<script|on\w+=/.test(html), html.slice(0, 300));
    const own = JSON.parse(dt.getData('application/x-openpub-text') || 'null');
    check('...and with their look for OpenPub itself', !!own && own.v === 1 && own.paras.length === 2 && own.paras[1].runs[0].italic === true && own.paras[0].runs[0].highlight === '#00ffff', own);
    T.commitEdit();
    await wait(200);
    T.addText();
    await wait(300);
    const seq2 = T.state().sel.shapes[0].seq;
    paste(document.activeElement, { 'text/plain': dt.getData('text/plain'), 'text/html': html, 'application/x-openpub-text': dt.getData('application/x-openpub-text') });
    await wait(300);
    T.commitEdit();
    await wait(200);
    const b2 = bySeq(seq2);
    check('pasted in another box, the words look as they did', textOf(b2.text) === 'Stone\ntwo' && b2.text.paras[1].runs[0].italic === true && b2.text.paras.every((p) => p.runs.every((r) => r.highlight === '#00ffff')), b2.text.paras.map((p) => p.runs));
    // (what claims to be OpenPub's own is checked like anything else)
    T.addText();
    await wait(300);
    const seq3 = T.state().sel.shapes[0].seq;
    paste(document.activeElement, { 'text/plain': 'evil', 'application/x-openpub-text': JSON.stringify({ v: 1, paras: [{ align: 'weird', left: 1e12, bullet: { text: 'XXXXXXXXXX', number: -5 }, runs: [{ text: 'evil', font: 'A'.repeat(500), size: 1e9, color: 'url(https://203.0.113.9/)', link: 'javascript:alert(1)', highlight: 'red;background:url(x)', object: { kind: 'picture', image: 9999 }, onclick: 'x' }] }] }) });
    await wait(300);
    T.commitEdit();
    await wait(200);
    const r3 = bySeq(seq3).text.paras[0].runs[0], p3 = bySeq(seq3).text.paras[0];
    check('a made-up "OpenPub" clipboard is cut down to what a run may hold', r3.text === 'evil' && r3.font.length <= 64 && r3.size <= 999 && r3.color === '#000000' && !r3.link && !r3.highlight && !r3.object && !('onclick' in r3) && p3.align === 'left' && p3.left <= 2000 && p3.bullet.text.length <= 4 && p3.bullet.number == null, [r3, p3.bullet, p3.left]);

    // text pasted onto the page (no text being typed) becomes a box with its look
    T.select(page, null);
    const n0 = shapes().length;
    paste(document.body, { 'text/plain': 'Some strong words', 'text/html': '<p>Some <b>strong</b> words</p>' });
    await wait(400);
    const made = shapes()[shapes().length - 1];
    check('text pasted onto the page makes a text box, keeping its look', shapes().length === n0 + 1 && !!made.text && textOf(made.text) === 'Some strong words' && made.text.paras[0].runs.some((r) => r.bold && r.text === 'strong'), made.text && made.text.paras);

    // ---- highlighting
    log('--- highlight and links');
    box = bySeq(seq);
    T.select(page, box);
    flow = T.shapeEl(page, box).querySelector('.op-flow');
    T.startEdit(page, box, flow, null, { a: { p: 1, o: 0 }, b: { p: 1, o: 3 } });
    await wait(200);
    T.showTab('home');
    await wait(100);
    $('hilite').click();
    await wait(150);
    check('the highlighter on the Home tab opens its colours', !$('hilitepop').hidden && $('hilitepop').querySelectorAll('[data-hl]').length === 7 && T.state().editing);
    $('hilitepop').querySelector('[data-hl="#00ff00"]').click();
    await wait(300);
    check('a colour highlights the selected words only, and typing carries on', bySeq(seq).text.paras[1].runs[0].highlight === '#00ff00' && bySeq(seq).text.paras[0].runs[0].highlight === '#00ffff' && T.state().editing && $('hilitepop').hidden, bySeq(seq).text.paras.map((p) => p.runs.map((r) => r.highlight)));
    $('hilite').click();
    await wait(100);
    $('hilitepop').querySelector('[data-hl=""]').click();
    await wait(300);
    check('"No highlight" takes it off', !bySeq(seq).text.paras[1].runs[0].highlight, bySeq(seq).text.paras[1].runs[0]);

    // ---- links on words
    $('view').focus();
    box = bySeq(seq);
    flow = T.shapeEl(page, box).querySelector('.op-flow');
    T.startEdit(page, box, flow, null, { a: { p: 1, o: 0 }, b: { p: 1, o: 3 } });
    await wait(200);
    await press('k', 'KeyK', 75, CTRL);
    await wait(300);
    const ask = $('linkask');
    check('Ctrl+K with words selected asks for an address', !ask.hidden && document.activeElement === $('linkaddr') && /words/.test($('linkq').textContent) && $('linkaskdel').hidden);
    $('linkaddr').value = 'javascript:alert(1)';
    $('linkaskok').click();
    await wait(150);
    check('an address that isn\'t a web address is refused, and the question stays', !ask.hidden && $('linkd').classList.contains('bad') && !bySeq(seq).text.paras[1].runs[0].link);
    $('linkaddr').value = 'www.example.org/words';
    await press('Enter', 'Enter', 13);
    await wait(400);
    let lr = bySeq(seq).text.paras[1].runs[0];
    check('Enter sets the link: the words are linked, blue and underlined', ask.hidden && lr.text === 'two' && lr.link === 'https://www.example.org/words' && lr.underline === true && lr.color === '#0563c1', lr);
    check('...the rest of the line isn\'t', !bySeq(seq).text.paras[1].runs[1].link && !bySeq(seq).text.paras[0].runs.some((r) => r.link));
    check('...and typing carries on after them', T.state().editing && T.caretNow().a.p === 1 && T.caretNow().a.o === 3, T.caretNow());
    // the cursor inside a link: Ctrl+K changes that link
    T.commitEdit();
    await wait(150);
    box = bySeq(seq);
    flow = T.shapeEl(page, box).querySelector('.op-flow');
    T.startEdit(page, box, flow, null, { a: { p: 1, o: 2 }, b: { p: 1, o: 2 } });
    await wait(200);
    T.linkCommand();
    await wait(200);
    check('with the cursor in a link, Ctrl+K shows its address and offers to remove it', !ask.hidden && $('linkaddr').value === 'https://www.example.org/words' && !$('linkaskdel').hidden);
    await press('Escape', 'Escape', 27);
    await wait(250);
    check('Esc changes nothing and goes back to the typing', ask.hidden && bySeq(seq).text.paras[1].runs[0].link === 'https://www.example.org/words' && T.state().editing);
    T.linkCommand();
    await wait(200);
    $('linkaskdel').click();
    await wait(300);
    lr = bySeq(seq).text.paras[1].runs[0];
    check('Remove link takes the link, the blue and the underline off the whole link', !lr.link && !lr.underline && lr.color === '#000000' && lr.text.startsWith('two'), lr);
    T.undo();
    await wait(300);
    check('Undo brings the link back', bySeq(seq).text.paras[1].runs[0].link === 'https://www.example.org/words');
    // no selection: a message, not a question
    T.commitEdit();
    await wait(100);
    box = bySeq(seq);
    flow = T.shapeEl(page, box).querySelector('.op-flow');
    T.startEdit(page, box, flow, null, { a: { p: 0, o: 1 }, b: { p: 0, o: 1 } });
    await wait(150);
    T.linkCommand();
    await wait(150);
    check('Ctrl+K with no words selected asks for the words too (0.4.15)', !ask.hidden && !$('linkwordsrow').hidden && !$('linkwords').value, $('linkq').textContent);
    T.answerLink('cancel');
    await wait(100);
    check('Cancel goes back to typing', T.state().editing);
    T.commitEdit();
    // an object
    T.addBasic(1);
    await wait(200);
    const rect = T.state().sel.shapes[0].seq;
    T.showTab('insert');
    await wait(150);
    $('addlink').click();
    await wait(200);
    check('Insert > Link with an object selected links the object', !ask.hidden && /object/.test($('linkq').textContent));
    $('linkaddr').value = 'https://example.org/object';
    $('linkaskok').click();
    await wait(300);
    check('...to the address given', bySeq(rect).link === 'https://example.org/object' && ask.hidden, bySeq(rect).link);
    T.showTab('home');

    // ---- Word's keys while typing
    log('--- keys');
    box = bySeq(seq2);
    T.select(page, box);
    flow = T.shapeEl(page, box).querySelector('.op-flow');
    T.startEdit(page, box, flow, null, { a: { p: 0, o: 0 }, b: { p: 0, o: 5 } });
    await wait(200);
    const r0 = () => bySeq(seq2).text.paras[0].runs[0];
    const size0 = r0().size;
    await press(']', 'BracketRight', 221, CTRL);
    await wait(250);
    await press(']', 'BracketRight', 221, CTRL);
    await wait(250);
    check('Ctrl+] twice: two points bigger', r0().size === size0 + 2 && T.state().editing, [size0, r0().size]);
    await press('[', 'BracketLeft', 219, CTRL);
    await wait(250);
    check('Ctrl+[: a point smaller', r0().size === size0 + 1, r0().size);
    await press('2', 'Digit2', 50, CTRL);
    await wait(250);
    check('Ctrl+2: double line spacing', bySeq(seq2).text.paras[0].spacing === 2 && bySeq(seq2).text.paras[1].spacing !== 2, bySeq(seq2).text.paras.map((p) => p.spacing));
    await press('5', 'Digit5', 53, CTRL);
    await wait(250);
    check('Ctrl+5: one and a half', bySeq(seq2).text.paras[0].spacing === 1.5);
    await press('1', 'Digit1', 49, CTRL);
    await wait(250);
    check('Ctrl+1: single', bySeq(seq2).text.paras[0].spacing === 1);
    await press('=', 'Equal', 187, CTRL);
    await wait(250);
    check('Ctrl+=: subscript', r0().script === 2, r0());
    await press('+', 'Equal', 187, CTRL | SHIFT);
    await wait(250);
    check('Ctrl+Shift+=: superscript', r0().script === 1, r0());
    await press('b', 'KeyB', 66, CTRL);
    await wait(250);
    await press(' ', 'Space', 32, CTRL);
    await wait(250);
    check('Ctrl+Space: the plain look (the font and size stay)', !r0().bold && !r0().script && !r0().highlight && r0().size === size0 + 1 && r0().color === '#000000', r0());
    check('...for the selected words only', bySeq(seq2).text.paras[1].runs[0].highlight === '#00ffff');
    T.commitEdit();

    // ---- a printout and a Word document keep the links
    log('--- export');
    await T.preparePrintPictures();
    await wait(300);
    const printed = [...document.querySelectorAll('.op-flow a[href]')].map((a) => [a.getAttribute('href'), a.textContent]);
    check('in a printout (and so in a PDF) the linked words are a real link', printed.some(([u, t]) => u === 'https://www.example.org/words' && t === 'two'), printed);
    const twoA = [...document.querySelectorAll('.op-flow a[href]')].find((a) => a.textContent === 'two');
    check('...that looks as the words did', !!twoA && getComputedStyle(twoA).color === 'rgb(5, 99, 193)', twoA && getComputedStyle(twoA).color);
    T.printRestore();
    await wait(500);
    T.send({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'paste-look.docx' });
    await wait(2500);
    T.exportPdf.path = out + 'paste-look.pdf';
    T.exportPdf();
    await wait(5000);
    check('a Word document and a PDF are written (looked into by the runner)', true);
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
