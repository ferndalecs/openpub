// with: realinput.js
// Another month for a calendar on the page, and Change case, with a real mouse and keys (0.3.88):
// tools\suites.ps1 caltest   (web/calendar.js itself: node tools\calcheck.js)
const tx = (ps) => ps.map((p) => p.runs.map((r) => r.text || '').join('')).join('\n');
const table = () => shapes().find((s) => s.kind === 'table');
const cells = () => table().table.cells.map((c) => tx(c.paras));
const cellAt = (t) => { const c = [...T.sheets()[page()].el.querySelectorAll('.op-cell')].find((x) => x.textContent.replace(/[\u200B\u00AD]/g, '').trim() === t && x.getClientRects().length); return c ? mid(c) : null; };
const pic = async (name) => { aid({ cmd: 'uiPicture', name }); await wait(450); };
suite([
  ['a calendar changed from the Table tab', async () => {
    await tap('calbtn'); await wait(150);
    check('no "change it" on a page without one', !$('calthis'));
    $('calyear').value = '2026'; $('calyear').dispatchEvent(new Event('change')); await choose('calmonth', '11');
    const b = $('partpop').querySelector('[data-part="k-grid"]'); b.scrollIntoView({ block: 'nearest' }); await wait(60); await click(mid(b)); await wait(250);
    if (!check('a calendar of December 2026', table() && cells()[0] === 'December 2026', cells().slice(0, 3))) return;
    const s = table(), h = s.h, fill = JSON.stringify(s.table.cells[0].fill);
    await click(mid($('t-table'))); await wait(150);
    check('the Table tab has the calendar\u2019s buttons', !$('calgrp').hidden && reach($('calnext')) === true, reach($('calnext')));
    await pic('cal-ribbon');
    await tap('calnext'); await wait(200);
    check('Next month: January 2027, its 1st on a Friday', cells()[0] === 'January 2027' && cells().indexOf('1') === 8 + 4, [cells()[0], cells().indexOf('1')]);
    await tap('calnext'); await wait(150); check('February 2027: four weeks, the same height and colours', cells()[0] === 'February 2027' && table().table.rows.length === 6 && near(table().h, h, 0.05) && JSON.stringify(table().table.cells[0].fill) === fill, [cells()[0], table().table.rows.length, table().h, h]);
    await tap('calprev'); await wait(150); check('Month before', cells()[0] === 'January 2027');
    check('it stays selected', S().sel && S().sel.shape === table());
    await press('z', CTRL); await wait(150); check('Undo', cells()[0] === 'February 2027'); await press('y', CTRL); await wait(150); check('and Redo', cells()[0] === 'January 2027');
  }],
  ['another month, from the question', async () => {
    T.select(page(), table()); await tap('calmore'); await wait(150);
    check('it asks, with what the calendar is now', !$('calask').hidden && $('cam').value === '0' && $('cay').value === '2027', [$('cam').value, $('cay').value]);
    await pic('cal-ask');
    await choose('cam', '8'); await choose('cal', '1'); await wait(80);
    check('Welsh: the months in the list are Welsh', $('cam').selectedOptions[0].textContent === 'Medi', $('cam').selectedOptions[0].textContent);
    await click(mid($('cay'))); await press('a', CTRL); await type('2028'); await press('Enter'); await wait(250);
    check('Medi 2028, with Welsh days', $('calask').hidden && cells()[0] === 'Medi 2028' && cells()[1] === 'Llun', cells().slice(0, 4));
    await press('ArrowRight'); const x = table().x; await press('ArrowRight'); check('the keyboard is back on the page', table().x > x);
    await tap('calmore'); await wait(120); await press('Escape'); await wait(80); check('Esc leaves it as it is', $('calask').hidden && cells()[0] === 'Medi 2028');
    await tap('calmore'); await choose('cal', '0'); await choose('cas', '1'); await click(mid($('caok'))); await wait(200);
    check('a week from Sunday, in English', cells()[0] === 'September 2028' && cells()[1] === 'Sun', cells().slice(0, 3));
  }],
  ['words typed in the days', async () => {
    const p = cellAt('14'); if (!check('a day to click', !!p)) return;
    await click(p); await wait(120); await press('End'); await type(' Trip'); await press('Escape'); await wait(150);
    check('typed in a day', cells().some((t) => /Trip/.test(t)));
    T.select(page(), table()); await tap('calnext'); await wait(200);
    check('they go with the month, and it is said', !cells().some((t) => /Trip/.test(t)) && /Undo/.test($('notes').textContent), $('notes').textContent);
    await press('z', CTRL); await wait(200); check('Undo brings them back', cells().some((t) => /14.*Trip/.test(t)));
  }],
  ['the right-click menu, and the Insert menu', async () => {
    const box = el(table()).getBoundingClientRect(); T.select(page(), table()); await click([box.left + box.width / 2, box.top + 8], { right: true }); await wait(150);
    const item = [...$('ctxmenu').querySelectorAll('button')].find((b) => b.textContent === 'Next month'); if (check('Next month on the right-click menu', !!item)) { await click(mid(item)); await wait(200); check('... does it', cells()[0] === 'October 2028', cells()[0]); }
    T.select(page(), null); await tap('calbtn'); await wait(150); check('Insert > Calendar offers the one on the page', !!$('calthis') && reach($('calthis')) === true);
    await click(mid($('calthis'))); await wait(150); check('... and asks', !$('calask').hidden && $('cam').value === '9'); await press('Escape');
  }],
  ['as Publisher has it: the month in a box above the table', async () => {
    T.addText(); await wait(100); await type('NOVEMBER 2026'); T.commitEdit(); const t = shapes().find((s) => s.kind === 'text');
    const c = table(); T.select(page(), c); await tap('calmore'); await choose('cam', '10'); await click(mid($('cay'))); await press('a', CTRL); await type('2026'); await press('Enter'); await wait(150);
    const cal = live(c), tb = cal.table; tb.cells = tb.cells.filter((x) => x.r0 > 0); tb.cells.forEach((x) => { x.r0--; x.r1--; }); tb.rows.shift(); cal.h = tb.rows.reduce((a, b) => a + b, 0);
    live(t).x = cal.x; live(t).y = Math.max(0, cal.y - 70); T.rerender(page());
    T.select(page(), live(t)); await click(mid(el(live(t))), { right: true }); await wait(150);
    const item = [...$('ctxmenu').querySelectorAll('button')].find((b) => b.textContent === 'Next month'); check('the month\u2019s name knows its calendar', !!item);
    if (item) { await click(mid(item)); await wait(200); check('both change, and the name stays in capitals', tx(live(t).text.paras) === 'DECEMBER 2026' && cells().indexOf('1') === 7 + 2, [tx(live(t).text.paras), cells().slice(0, 12)]); }
    T.select(page(), live(t)); await press('Delete'); T.select(page(), table()); await press('Delete'); await wait(100);
  }],
  ['an ordinary table', async () => { T.addTable(3, 3); await wait(150); T.select(page(), table()); await click(mid($('t-table'))); await wait(120); check('has no calendar buttons', $('calgrp').hidden); T.select(page(), table()); await press('Delete'); }],
  ['change case', async () => {
    T.addText(); await wait(100); await type('hello there. it is SPORTS day'); const s = shapes().find((x) => x.kind === 'text'), w = () => { const p = live(s).text.paras; return tx(p); };
    const pick = async (k) => { await tap('casebtn'); await wait(100); await click(mid(document.querySelector(`#casepop [data-case="${k}"]`))); await wait(150); };
    await press('Home'); await pick('upper'); check('with a cursor: the word', S().editing && /^HELLO there/.test(document.querySelector('.editing, [contenteditable=true]').textContent.replace(/\u00AD/g, '')), document.querySelector('[contenteditable=true]').textContent);
    await pic('case-menu');
    await press('a', CTRL); await pick('sentence'); T.commitEdit(); check('Sentence case.', w() === 'Hello there. It is sports day', w());
    T.select(page(), live(s)); await pick('title'); check('Capitalise Each Word, the whole box', w() === 'Hello There. It Is Sports Day', w());
    await press('F3', SHIFT); await wait(100); check('Shift+F3: capitals', w() === 'HELLO THERE. IT IS SPORTS DAY', w()); await press('F3', SHIFT); await wait(100); check('again: small letters', w() === 'hello there. it is sports day', w()); await press('F3', SHIFT); await wait(100); check('again: each word', w() === 'Hello There. It Is Sports Day', w());
    await pick('toggle'); check('tOGGLE', w() === 'hELLO tHERE. iT iS sPORTS dAY', w()); await press('z', CTRL); await wait(120); check('Undo', w() === 'Hello There. It Is Sports Day', w());
    T.select(page(), live(s)); await press('Enter'); await press('Home'); await press('ArrowRight', CTRL | SHIFT); await press('F3', SHIFT); await wait(120); check('Shift+F3 while typing: only what is selected, which stays selected', selText().trim() === 'HELLO', selText()); T.commitEdit(); check('... in the box', w() === 'HELLO There. It Is Sports Day', w());
  }],
]);
