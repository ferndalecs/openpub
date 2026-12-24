// with: realinput.js
// Typing and text, with a real mouse and real keys (0.3.87): tools\suites.ps1 realtext
let box = null;
const sentence = 'The quick brown fox jumps';
const plain = () => document.activeElement.textContent.replace(/[\u00ad\u200b]/g, '');
const runOf = (s, w) => s.text.paras.flatMap((p) => p.runs).find((r) => r.text.includes(w));
suite([
  ['text that does not fit its box', async () => {
    T.addText(); await wait(150); await type('One'); for (let i = 1; i < 7; i++) { await press('Enter'); await type('Line ' + i); } T.commitEdit(); await wait(80);
    const s = shapes()[shapes().length - 1], words = () => live(s).text.paras.map((q) => q.runs.map((r) => r.text).join('')).join('/'), hidden = () => [...el(s).querySelectorAll('.op-para')].filter((q) => getComputedStyle(q).visibility === 'hidden').length;
    T.select(page(), null); await wait(600); check('lines past the bottom are hidden on the page', hidden() > 0, hidden());
    await dbl(letter(live(s), 'One', 1)); await wait(150); check('and seen while typing', hidden() === 0, hidden());
    await press('End', CTRL); await type('!'); T.commitEdit(); await wait(80); check('Ctrl+End and typing go to the very end', words() === 'One/Line 1/Line 2/Line 3/Line 4/Line 5/Line 6!', words());
    T.select(page(), null); await wait(600); await dbl(letter(live(s), 'One', 1)); await wait(150); for (let i = 0; i < 6; i++) await press('ArrowDown'); await press('End'); await type('?'); T.commitEdit(); await wait(80); check('so do the arrows', words().endsWith('Line 6!?'), words());
    check('hidden again afterwards', hidden() > 0, hidden()); await press('z', CTRL); await press('z', CTRL); await press('z', CTRL); T.select(page(), null); T.doc().pages[page()].shapes = T.doc().pages[page()].shapes.filter((q) => q.seq !== s.seq); T.rerender(page()); await wait(600);
  }],
  ['draw and type', async () => {
    await tap('addtext');
    if (!S().editing) await drag(at(80, 80), at(500, 280));
    check('Draw Text Box, then a drag on the page: the cursor is in a new text box', S().editing && shapes().length === 1, [S().editing, shapes().length]);
    box = shapes()[0];
    check('it is where it was drawn', near(box.x, 80, 6) && near(box.w, 420, 8) && near(box.h, 200, 8), [box.x, box.y, box.w, box.h]);
    await fill('size', 24);
    check('a size chosen before typing keeps the cursor in the box', S().editing && box.text && document.activeElement.classList.contains('op-flow'), document.activeElement.id);
    await type(sentence);
    await press('Enter'); await type('Second line');
    await click(at(300, 700));
    check('a click on the empty page finishes the typing', !S().editing && words(box.text) === sentence + '/Second line', words(box.text));
    check('typed in the size chosen', box.text.paras[0].runs[0].size === 24, box.text.paras[0].runs[0].size);
  }],
  ['the cursor goes where it is clicked', async () => {
    await click(letter(box, 'brown'));
    check('one click selects the box', S().sel && S().sel.shape === box && !S().editing);
    await wait(500);
    await click(letter(box, 'brown'));
    await type('dark ');
    check('a second puts the cursor there', words(box.text) === 'x' || (T.commitEdit(), words(box.text).startsWith('The quick dark brown')), words(box.text));
    T.select(page(), null); await wait(500);
    await dbl(letter(box, 'quick', 2));
    check('a double-click on a box not selected starts typing in it', S().editing);
    await wait(500);
    await dbl(letter(box, 'quick', 2));
    check('and a double-click while typing selects the word', selText().trim() === 'quick', selText());
    await press('b', CTRL);
    check('Ctrl+B makes just that word bold', (T.commitEdit(), runOf(box, 'quick').bold && runOf(box, 'quick').text.trim() === 'quick'), box.text.paras[0].runs.map((r) => [r.text, r.bold]));
  }],
  ['the ribbon keeps the words selected', async () => {
    await dbl(letter(box, 'fox', 1)); await wait(500);
    await dbl(letter(box, 'fox', 1));
    for (const [id, f] of [['italic', (r) => r.italic], ['underline', (r) => r.underline], ['strike', (r) => r.strike], ['super', (r) => r.script === 1], ['super', (r) => !r.script]]) {
      await tap(id);
      check(`${id} from the ribbon, the word still selected`, selText().trim() === 'fox' && S().editing, selText());
    }
    await fill('size', 30);
    check('a size typed in the box, the word still selected', selText().trim() === 'fox' && S().editing, [selText(), S().editing]);
    await tap('font'); await wait(150);
    const row = [...document.querySelectorAll('.pickpop:not([hidden]) .pr')].find((r) => r.textContent.trim() === 'Arial');
    check('a click on Font opens the list of fonts', !!row);
    if (row) { row.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(row)); }
    check('the word is still selected after choosing one', selText().trim() === 'fox' && S().editing, selText());
    await tap('color');
    const sw = $('swatchpop').querySelectorAll('.sw button')[5], colour = sw && sw.style.background;
    check('a click on the font colour opens the colours', !$('swatchpop').hidden && !!sw);
    await click(mid(sw));
    check('choosing one closes them, the word still selected', $('swatchpop').hidden && selText().trim() === 'fox', selText());
    await tap('hilite'); await wait(80);
    const hl = document.querySelector('#hilitepop [data-hl]:not([data-hl=""])');
    if (!$('hilitepop').hidden) await click(mid(hl));
    T.commitEdit();
    const r = runOf(box, 'fox');
    check('all of it is on that word only', r.text.trim() === 'fox' && r.italic && r.underline && r.strike && !r.script && r.size === 30 && r.font === 'Arial' && r.color !== '#000000' && !!r.highlight, r);
    const q = runOf(box, 'jumps');
    check('and the next word is as it was', q.size === 24 && !q.italic && !q.strike, q);
  }],
  ['a look with only a cursor', async () => {
    await tap('addtext'); if (!S().editing) await drag(at(80, 560), at(500, 640));
    await type('one '); await press('b', CTRL);
    check('the B on the ribbon shows it is on', $('bold').classList.contains('on'));
    await type('two'); await press('b', CTRL); await type(' three ');
    await fill('size', 20); await type('four ');
    await tap('color'); await click(mid($('swatchpop').querySelectorAll('.sw button')[5]));
    check('a colour chosen: the cursor is still in the text', S().editing);
    await type('five');
    await press('z', CTRL); await wait(120);
    check('Ctrl+Z takes back the last word typed only', S().editing && /four\s*$/.test(plain()), plain());
    await type('six'); T.commitEdit();
    box = live(box);
    const s = shapes()[shapes().length - 1], runs = s.text.paras[0].runs.map((x) => [x.text, !!x.bold, x.size, x.color !== '#000000']);
    check('Ctrl+B, a word, Ctrl+B: just that word is bold; size and colour go on from there', words(s.text) === 'one two three four six' && runs.filter((x) => x[1]).map((x) => x[0].trim()).join() === 'two' && runs.every((x) => (x[2] === 20) === /four|six/.test(x[0])), runs);
    await wait(500); await click(letter(s, 'three', 2)); await wait(500);
    if (!S().editing) await click(letter(s, 'three', 2));
    await press('i', CTRL);
    check('with the cursor inside a word, Ctrl+I makes that word italic, the cursor where it was', S().editing && s.text.paras[0].runs.filter((x) => x.italic).map((x) => x.text).join('') === 'three', s.text.paras[0].runs);
    await type('X'); T.commitEdit();
    check('and typing goes on there', /thXree/.test(words(s.text)), words(s.text));
    T.select(page(), s); await tap('underline');
    check('with the box selected, the whole box takes the look', s.text.paras[0].runs.every((x) => x.underline));
    // a size typed and left by clicking on something else
    await tap('size'); await press('a', CTRL); await type('33'); await wait(500);
    await click(letter(box, 'brown')); await wait(150);
    check('a size typed and left goes to the box it was typed for, not to the one clicked', s.text.paras[0].runs.every((x) => x.size === 33) && !box.text.paras[0].runs.some((x) => x.size === 33), [s.text.paras[0].runs[0].size, box.text.paras[0].runs[0].size]);
    T.select(page(), s); await press('Delete');
  }],
  ['selecting with the mouse and keys', async () => {
    T.select(page(), box); await wait(500);
    await click(letter(box, 'Second')); await wait(500);
    await drag(letter(box, 'Second'), letter(box, 'line'));
    check('dragging over words selects them (the box stays put)', selText() === 'Second ' && near(box.x, 80, 6), [selText(), box.x]);
    await type('Next ');
    check('typing replaces them', (T.commitEdit(), words(box.text).endsWith('/Next line')), words(box.text));
    T.select(page(), box); await wait(500);
    await click(letter(box, 'Next')); await wait(500);
    await press('Home'); await press('End', SHIFT);
    check('Home, then Shift+End select the line', selText() === 'Next line', selText());
    await press('Home'); await press('ArrowRight', CTRL + SHIFT);
    check('Ctrl+Shift+Right selects a word', selText().trim() === 'Next', selText());
    await press('Delete'); await press('End'); await press('Backspace');
    check('Delete and Backspace take out what they should', (T.commitEdit(), words(box.text).endsWith('/lin')), words(box.text));
    T.select(page(), box); await wait(500);
    await click(letter(box, 'lin')); await wait(500);
    await click(letter(box, 'jumps')); await wait(500);
    await click(letter(box, 'lin', 2), { mods: SHIFT });
    check('Shift+click selects from the cursor to there', /jumps/.test(selText()) && /li$/.test(selText()), selText());
    await wait(500);
    await click(letter(box, 'jumps'), { n: 3 });
    check('three clicks select the paragraph', selText().trim().startsWith('The quick') && selText().trim().endsWith('jumps'), selText());
    await press('a', CTRL);
    check('Ctrl+A while typing selects the text of the box, not the page', S().editing && /lin$/.test(selText().trim()), selText());
  }],
  ['paragraphs', async () => {
    T.select(page(), box); await wait(500);
    await click(letter(box, 'jumps')); await wait(300);
    for (const [id, a] of [['ac', 'center'], ['ar', 'right'], ['aj', 'justify'], ['al', 'left']]) {
      await tap(id); const now = T.doc() && (S().editing ? null : box.text.paras[0].align);
      check(`${id} keeps the cursor in the text`, S().editing, now);
    }
    await tap('ac'); await tap('bul');
    await tap('spbtn'); const two = document.querySelector('[data-spacing="2"]');
    check('Line spacing opens under its button', two && two.getClientRects().length > 0 && reach(two) === true);
    await click(mid(two));
    T.commitEdit();
    check('centred, bulleted and double-spaced, the other paragraph as it was', box.text.paras[0].align === 'center' && !!box.text.paras[0].bullet && box.text.paras[0].spacing === 2 && box.text.paras[1].align === 'left' && !box.text.paras[1].bullet, [box.text.paras[0], box.text.paras[1]]);
    T.select(page(), box); await wait(500);
    await click(letter(box, 'lin')); await wait(300);
    await tap('nummenu'); const num = document.querySelector('[data-number]');
    await click(mid(num));
    await tap('stylebtn'); await wait(80);
    const st = [...document.querySelectorAll('#stylepop button')].find((b) => /^Heading/.test(b.textContent));
    check('Styles opens its list', !!st && reach(st) === true, st && reach(st));
    if (st) await click(mid(st));
    T.commitEdit();
    check('numbering and a style from their menus', !!box.text.paras[1].bullet && /heading/i.test(box.text.paras[1].style || ''), box.text.paras[1]);
    // a style of one's own, made and renamed (0.3.95)
    T.select(page(), box); await wait(500);
    await click(letter(box, 'lin')); await wait(300);
    const into = async (id) => { $(id).scrollIntoView({ block: 'nearest' }); await wait(40); const r = reach($(id)); check(`Styles: ${id} can be clicked`, r === true, r); await click(mid($(id))); };
    await tap('stylebtn'); await wait(80);
    await into('stylename'); await type('Mine'); await press('Enter'); await wait(250);
    const after = () => live(box).text.paras[1].style;
    check('a style of one\'s own', after() === 'Mine', after());
    T.commitEdit(); T.select(page(), live(box)); await wait(500);
    await click(letter(box, 'lin')); await wait(300);
    await tap('stylebtn'); await wait(80);
    await into('stylerename'); await wait(60);
    check('Rename opens its box, with the old name marked', !$('stylerenbox').hidden && document.activeElement === $('stylerenname') && !$('stylename').getClientRects().length && $('stylepop').getBoundingClientRect().bottom <= innerHeight, $('stylepop').getBoundingClientRect().bottom);
    await press('Escape');
    check('Esc closes only the box', $('stylerenbox').hidden && !$('stylepop').hidden && !!$('stylename').getClientRects().length);
    await into('stylerename'); await type('Ours'); await into('stylerenok'); await wait(250);
    check('Rename gives the style and its text the new name', after() === 'Ours' && T.styleNames().includes('Ours') && !T.styleNames().includes('Mine') && $('stylepop').hidden, [after(), T.styleNames()]);
    await press('z', CTRL); await wait(250);
    check('Ctrl+Z gives the old one back', after() === 'Mine' && T.styleNames().includes('Mine'), [after(), T.styleNames()]);
    box = live(box); // (Undo puts copies in place of the objects)
  }],
  ['symbols, dates and links', async () => {
    T.select(page(), box); await wait(500);
    await click(letter(box, 'lin')); await wait(300); await press('End');
    await tap('addsym'); await wait(150);
    const sy = document.querySelector('#sympop button');
    check('Symbol opens its list', !!sy && reach(sy) === true, sy && reach(sy));
    const ch = sy && sy.textContent;
    if (sy) await click(mid(sy));
    check('a symbol goes in at the cursor, and typing goes on', S().editing && el(box).textContent.includes(ch), ch);
    await press('Escape'); // (the list)
    if (!S().editing) { await wait(500); await click(letter(box, 'lin')); await press('End'); }
    await tap('dtbtn'); await wait(120);
    const d = [...document.querySelectorAll('#dtpop button')][0];
    if (d) await click(mid(d));
    T.commitEdit();
    check('a date goes in from Date & time', box.text.paras[1].runs.some((r) => r.field), box.text.paras[1].runs);
    T.select(page(), box); await wait(500);
    await dbl(letter(box, 'jumps', 2)); await wait(300);
    if (!selText().trim()) await dbl(letter(box, 'jumps', 2));
    await press('k', CTRL); await wait(150);
    check('Ctrl+K asks for the address, the cursor in its box', !$('linkask').hidden && document.activeElement === $('linkaddr'), document.activeElement.id);
    await type('example.com'); await press('Enter'); await wait(150);
    T.commitEdit();
    check('and the word is a link', /example\.com/.test((runOf(box, 'jumps') || {}).link || ''), runOf(box, 'jumps'));
  }],
  ['the Text Box tab', async () => {
    T.select(page(), box); await wait(100);
    await tap('vm'); check('Middle', box.text.valign === 'middle' || box.text.valign === 'center', box.text.valign);
    await fill('ml', '1'); check('a margin typed', near(box.text.margins[0], 28.35, 0.1), box.text.margins);
    await fill('ncols', '2'); check('two columns', box.text.columns === 2, box.text.columns);
    await fill('ncols', '1');
    await tap('fitbtn'); await wait(60);
    const g = document.querySelector('#fitpop [data-fit="shrink"]') || document.querySelectorAll('#fitpop [data-fit]')[1];
    await click(mid(g)); check('Text fit from its menu', !!box.text.fit, box.text.fit);
    await tap('undo'); check('Undo takes it back', !shapes()[0].text.fit); box = shapes()[0];
  }],
  ['linked boxes', async () => {
    await tap('addtext'); if (!S().editing) await drag(at(80, 300), at(200, 340));
    await type('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen');
    await click(at(300, 760));
    const a = shapes()[shapes().length - 1];
    await tap('addtext'); if (!S().editing) await drag(at(320, 300), at(480, 420));
    await press('Escape'); await press('Escape');
    let b = shapes().length > 2 ? shapes()[shapes().length - 1] : null;
    check('an empty text box stays', !!b);
    await click(letter(a, 'one')); await tap('linkbox');
    await click(at(400, 380)); await wait(200);
    check('Link, then a click on another box: the text runs on into it', /teen/.test(el(shapes()[shapes().length - 1]).textContent), el(shapes()[shapes().length - 1]).textContent);
    await wait(500); await dbl(letter(shapes()[shapes().length - 1], 'eighteen')); await wait(200);
    check('a double-click types in the second box', S().editing);
    await press('End'); await type(' end'); T.commitEdit();
    check('and the words go in the story', /eighteen end$/.test(words(a.text)) , words(a.text));
  }],
  ['WordArt', async () => {
    const n = shapes().length;
    await tap('addwa'); await wait(250); await click(mid(document.querySelector('#wapop button[data-wa="0"]'))); await wait(250);
    const w = shapes()[n];
    check('WordArt is added', !!w && !!w.wordart);
    const ta = () => document.activeElement && document.activeElement.tagName === 'TEXTAREA';
    if (ta()) { await press('Escape'); }
    T.select(page(), null); await wait(500);
    await dbl(mid(el(w))); await wait(150);
    check('a double-click opens its words', ta(), document.activeElement.tagName);
    await press('a', CTRL); await type('Fair'); await press('Escape'); await wait(150);
    check('typed and Esc: the new words are there', w.wordart.text === 'Fair', w.wordart.text);
    await press('Delete'); await wait(80);
    check('Delete then takes the WordArt away', !shapes().includes(w), shapes().length);
  }],
]);
