// with: realinput.js
// Lettering (0.4.3): letter shapes, small text above words, text effects and tab stops, on a
// publication Publisher made with them (tools/makeprobe35.vbs): suites.ps1 lettertest
// Writes out/letters.docx and out/letters-same.docx, which the runner looks into.
const out = OPENPUB_OUT, D = () => T.doc();
let box = null;
const flat = (s) => s.text.paras.flatMap((p) => p.runs);
const allRuns = () => D().pages.flatMap((p) => p.shapes).filter((s) => s.text).flatMap(flat);
const run = (w) => { T.commitEdit(); return flat(live(box)).find((r) => r.text.includes(w)); };
const put = async (word, i) => { T.select(page(), null); await wait(550); await dbl(letter(box, word, i == null ? 1 : i)); await wait(120); };
/** The word selected, with the mouse. */
const mark = async (word) => { await put(word); await wait(500); await dbl(letter(box, word, 1)); await wait(100); };
const fx = async (q) => { await tap('textfx'); await wait(200); const b = document.querySelector('#textfxpop ' + q); if (!b) { check('the menu has ' + q, false); return; } b.scrollIntoView({ block: 'nearest' }); await wait(60); const r = reach(b); if (r !== true) check(q + ' can be clicked', false, r); await click(mid(b)); await wait(160); };
suite([
  ['read from the Publisher file', async () => {
    const rs = allRuns(), kinds = new Set(rs.flatMap((r) => (r.letters || '').split(',')).filter(Boolean));
    check('letter shapes are read', ['-liga', 'dlig', 'hlig', 'onum', 'lnum', 'pnum', 'tnum', 'ss05'].every((k) => kinds.has(k)), [...kinds]);
    const gs = rs.filter((r) => r.guide);
    check('small text above words is read, and is not among the words', gs.length >= 11 && gs.every((r) => r.guide.text && !r.text.includes(r.guide.text)) && !rs.some((r) => /[\ufeff\ufffe\uffff]/.test(r.text)), gs.length);
    const i = D().pages.findIndex((p) => p.shapes.some((s) => s.text && flat(s).some((r) => r.guide)));
    T.goTo(i); await until(() => T.sheets()[i].rendered, 3000); await wait(200);
    const s = D().pages[i].shapes.find((x) => x.text && flat(x).some((r) => r.guide && r.guide.text === 'koyn')), e = T.shapeEl(i, s);
    const g = e.querySelector('.op-guide [data-guide], .op-guide[data-guide]');
    check('it is drawn above its word', !!g && g.dataset.guide === 'koyn', g && g.outerHTML.slice(0, 200));
    check('what is on the page has nothing odd in it', !/NaN|undefined/.test(T.sheets()[i].el.innerHTML));
  }],
  ['text effects', async () => {
    T.goTo(D().pages.length - 1); await wait(200);
    await tap('addtext');
    if (!S().editing) await drag(at(60, 60), at(520, 400));
    box = shapes()[shapes().length - 1];
    await fill('font', 'Gabriola'); await fill('size', 28);
    await type('first office handy'); await wait(100);
    check('a box to work in', words(live(box).text) === 'first office handy' || (T.commitEdit(), words(live(box).text) === 'first office handy'), words(live(box).text));
    await mark('office');
    check('a word is selected', selText().trim() === 'office', selText());
    await tap('textfx'); await wait(300);
    const pop = $('textfxpop'), r = pop.getBoundingClientRect();
    check('the menu is inside the window', !pop.hidden && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1, [r.left, r.right, r.bottom, innerWidth, innerHeight]);
    check('it shows the sets the font has, on the words selected', pop.querySelectorAll('[data-letters^="set:ss"]').length === 7 && pop.querySelector('[data-letters="set:ss07"]').textContent.startsWith('office'), [...pop.querySelectorAll('[data-letters]')].map((b) => b.dataset.letters + ' ' + b.textContent));
    check('the usual spacing is marked', pop.querySelector('[data-track="0"]').getAttribute('aria-pressed') === 'true');
    aid({ cmd: 'uiPicture', name: 'textfx-menu' }); await wait(500);
    await press('Escape'); await wait(80);
    check('Esc closes the menu, and the typing goes on', pop.hidden && S().editing);
    await mark('office');
    await fx('[data-tfx="caps1"]');
    check('small capitals, for just that word', run('office').caps === 1 && run('office').text.trim() === 'office' && !run('first').caps, flat(live(box)).map((x) => [x.text, x.caps]));
    await mark('office'); await fx('[data-tfx="caps1"]');
    check('...and off again', !run('office').caps);
    for (const [k, n] of [['e1', 1], ['e2', 2], ['e3', 3], ['e4', 4]]) { await mark('office'); await fx(`[data-tfx="${k}"]`); check('effect ' + k, run('office').effect === n, run('office')); }
    check('the shadow is drawn', !!el(box).querySelector('span[style*="text-shadow"]'));
    await mark('office'); await tap('textfx'); await wait(200);
    check('the menu marks the effect', document.querySelector('[data-tfx="e4"]').getAttribute('aria-pressed') === 'true' && document.querySelector('[data-tfx="e1"]').getAttribute('aria-pressed') === 'false');
    await press('Escape'); await wait(80);
    await mark('first'); await fx('[data-track="1.25"]');
    check('very loose letters', near(run('first').tracking, 1.25, 0.001) && !run('office').tracking);
    await mark('first'); await fx('[data-track="0"]');
    check('...and the usual again', !run('first').tracking);
  }],
  ['letter shapes', async () => {
    const wide = () => { const w = document.createTreeWalker(el(box), NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.includes('handy')) { const q = document.createRange(); q.selectNodeContents(n); return q.getBoundingClientRect().width; } return 0; };
    await mark('handy'); await fx('[data-letters="set:ss07"]');
    check('a stylistic set', run('handy').letters === 'ss07' && !run('office').letters, run('handy').letters);
    const sp = [...el(box).querySelectorAll('span')].find((x) => x.textContent.includes('handy') && x.style.fontFeatureSettings);
    check('it is drawn with the set, and its flourishes are not cut off at the side', !!sp && /ss07/.test(sp.style.fontFeatureSettings) && !!el(box).querySelector('.op-swash') && wide() > 20);
    aid({ cmd: 'uiPicture', name: 'textfx-page' }); await wait(500);
    await mark('handy'); await fx('[data-letters="joined:-liga"]');
    check('another kind is added to it', run('handy').letters === '-liga,ss07', run('handy').letters);
    await mark('handy'); await fx('[data-letters="set:"]');
    check('None takes the set off and leaves the other', run('handy').letters === '-liga', run('handy').letters);
    T.undo(); await wait(150);
    check('Undo brings the set back', run('handy').letters === '-liga,ss07', run('handy').letters);
    // a font without any
    T.select(page(), live(box)); await wait(100);
    const was = D().fonts[run('handy').font].feat; D().fonts[run('handy').font].feat = [];
    await tap('textfx'); await wait(200);
    check('a font without extra shapes says so', /no extra shapes/.test($('tfshapes').textContent) && !document.querySelector('[data-letters]'));
    D().fonts[run('handy').font].feat = was;
    await press('Escape');
  }],
  ['small text above a word', async () => {
    await put('office', 2); await fx('#wordguide');
    check('a box asks for the text', !$('guideask').hidden && document.activeElement.id === 'guidetext' && $('guidedel').hidden && $('guidesize').value === '14', [document.activeElement.id, $('guidesize').value]);
    aid({ cmd: 'uiPicture', name: 'guide-box' }); await wait(500);
    await type('swyddfa'); await press('Enter'); await wait(250);
    check('the typing carries on afterwards', $('guideask').hidden && S().editing);
    check('it goes above the word the cursor was in', run('office').guide && run('office').guide.text === 'swyddfa' && run('office').text === 'office' && !run('first').guide, flat(live(box)).map((x) => [x.text, x.guide && x.guide.text]));
    check('it is drawn', !!el(box).querySelector('[data-guide="swyddfa"]'));
    await put('first', 1); await press('Home'); await press('ArrowRight', CTRL); await press('ArrowRight', CTRL); await press('ArrowLeft');
    await type('s');
    const t = words(live(box).text), withGuide = () => { T.commitEdit(); return flat(live(box)).filter((x) => x.guide).map((x) => x.text).join(''); };
    check('letters typed after the word are not under the small text', withGuide() === 'office' && words(live(box).text).includes('offices'), [withGuide(), words(live(box).text), t]);
    await put('office', 2); await type('zz');
    check('...but letters typed inside it are', /zz/.test(withGuide()), withGuide());
    T.undo(); await wait(150);
    await put('office', 2); await fx('#wordguide');
    check('asking again shows it, to change', $('guidetext').value === 'swyddfa' && !$('guidedel').hidden, $('guidetext').value);
    await press('Escape'); await wait(150);
    check('Esc changes nothing', $('guideask').hidden && withGuide() === 'office');
    await put('office', 2); await fx('#wordguide'); await click(mid($('guidedel'))); await wait(200);
    check('Remove takes it away and the word stays', withGuide() === '' && words(live(box).text).includes('office'));
    T.undo(); await wait(150);
    check('Undo brings it back', withGuide() === 'office', withGuide());

    T.commitEdit(); T.select(page(), null);
  }],
  ['tab stops', async () => {
    await drag(at(60, 420), at(61, 421)); T.select(page(), null);
    await tap('addtext'); if (!S().editing) await drag(at(60, 430), at(460, 560));
    const s = shapes()[shapes().length - 1];
    await fill('size', 12);
    await type('Soup'); await press('Tab'); await type('4');
    if (!S().editing) check('Tab types a tab', false);
    const open = async () => { await tap('spbtn'); await wait(150); await click(mid($('tabstops'))); await wait(200); };
    await open();
    check('a box shows the stops: one empty row', !$('tabask').hidden && $('tabrows').children.length === 1 && document.activeElement === $('tabrows').querySelector('input'));
    check('it says how wide the text is', near(parseFloat(/is ([\d.]+) cm/.exec($('tabd').textContent)[1]) * 72 / 2.54, live(s).w - live(s).text.margins[0] - live(s).text.margins[2], 1), [$('tabd').textContent, live(s).w]);
    await type('abc'); await press('Enter'); await wait(100);
    check('a stop that is no number is asked for again', !$('tabask').hidden && !!$('tabsay').textContent);
    await press('a', CTRL); await press('Delete');
    await click(mid($('tabedge'))); await wait(100);
    aid({ cmd: 'uiPicture', name: 'tab-box' }); await wait(500);
    await click(mid($('tabok'))); await wait(250);
    const tabs = () => { T.commitEdit(); return live(s).text.paras[0].tabs || []; };
    check('dots to the right edge', tabs().length === 1 && tabs()[0].align === 'right' && tabs()[0].leader === '.' && near(tabs()[0].pos, live(s).w - live(s).text.margins[0] - live(s).text.margins[2], 1), tabs());
    const lead = el(s).querySelector('.op-tab[data-lead]'), r4 = letter(s, '4', 0), rb = el(s).getBoundingClientRect();
    check('the dots are drawn and the number is at the right', !!lead && /\.{10}/.test(lead.dataset.lead) && r4[0] > rb.left + rb.width * 0.88, [lead && lead.dataset.lead.length, r4, rb.right]);
    await dbl(letter(s, 'Soup', 1)); await wait(100);
    await open();
    check('asking again shows it', $('tabrows').children.length === 1 && $('tabrows').querySelectorAll('select')[1].value === '.');
    await click(mid($('tabadd'))); await type('3.5');
    const sel2 = $('tabrows').children[1].querySelectorAll('select')[0]; sel2.value = 'decimal';
    await press('Enter'); await wait(200);
    check('a second stop, put in order', tabs().length === 2 && near(tabs()[0].pos, 3.5 * 72 / 2.54, 0.1) && tabs()[0].align === 'decimal', tabs());
    await dbl(letter(s, 'Soup', 1)); await wait(100); await open();
    while ($('tabrows').children.length) { await click(mid($('tabrows').querySelector('button'))); await wait(60); }
    await click(mid($('tabok'))); await wait(200);
    check('all taken away', !live(s).text.paras[0].tabs || !tabs().length);
    T.undo(); await wait(150);
    check('Undo brings them back', tabs().length === 2);
  }],
  ['odd settings in a file', async () => {
    let bad = '';
    for (const x of [{ letters: 7 }, { letters: '"><script>,ss99,liga' }, { guide: 5 }, { guide: { text: '<script>x</script>', size: 1e9, raise: NaN, align: 77, font: '";}' } }, { guide: { text: '' } }, { effect: 9 }]) {
      const o = live(box), r = flat(o)[0], was = JSON.stringify(o.text);
      Object.assign(r, x);
      try { T.rerender(page()); const h = el(box).innerHTML; if (/NaN|Infinity|undefined|<script/.test(h)) bad += JSON.stringify(x) + h.slice(0, 300); } catch (e) { bad += JSON.stringify(x) + e; }
      o.text = JSON.parse(was);
    }
    T.rerender(page());
    check('they do no harm', !bad, bad);
  }],
  ['the Word documents', async () => {
    aid({ cmd: 'docx', doc: OpenPubApp.docJson(), path: out + 'letters.docx' });
    await wait(1200);
    T.exportDocx.path = out + 'letters-same.docx';
    T.exportDocx('same');
    check('they are written', await until(() => /letters-same\.docx/.test($('notes').textContent), 60000), $('notes').textContent);
  }],
]);
