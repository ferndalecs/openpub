// with: realinput.js
// The Mini Toolbar (0.4.9), with the real mouse and keys: when it shows and goes, where it is,
// what its buttons do, and that the words stay selected:
//   tools\suites.ps1 minitest
const bar = () => $('minibar'), shown = () => !bar().hidden;
const flow = () => document.querySelector('#pages [contenteditable="true"]');
const runs = (s) => live(s).text.paras.flatMap((p) => p.runs);
const upTo = (ms) => until(shown, ms || 900);
const has = (s, k, v) => runs(s).filter((r) => (v === undefined ? r[k] : r[k] === v)).map((r) => r.text).join('|');
let s = null;
const word = async (w) => { if (!S().editing) { T.select(page(), live(s)); await click(letter(s, w, 1)); } await wait(420); if (!S().editing) await dbl(letter(s, w, 1)); if (shown()) { T.hideMini(); await wait(420); } const p = letter(s, w, 1); await dbl(p); if (await upTo()) return true; log('NOTE ' + w + ' ' + p + ' ' + S().editing + ' [' + selText() + '] ' + T.miniBusy()); return false; };
const inView = () => { const v = $('view').getBoundingClientRect(), r = bar().getBoundingClientRect(); return r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom; };
const clear = (w) => { const r = bar().getBoundingClientRect(), p = letter(s, w, 0); return p[1] < r.top || p[1] > r.bottom || p[0] < r.left || p[0] > r.right; };
const off = async () => { await press('ArrowRight'); await wait(60); };
suite([
  ['in Options', async () => {
    check('the tests start with it off', T.prefsNow().minibar === false, T.prefsNow().minibar);
    T.addText(); await wait(120); T.setGeom('x', 150); T.setGeom('y', 300); T.setGeom('w', 260); T.setGeom('h', 90); await wait(60);
    s = shapes()[shapes().length - 1]; await dbl(mid(el(s))); await type('Summer fair on Friday afternoon'); T.commitEdit(); await wait(80);
    await dbl(letter(s, 'fair', 1)); await wait(450);
    check('off: selecting words shows nothing', selText().trim() === 'fair' && !shown(), selText());
    aid({ cmd: 'option', key: 'minibar', value: true }); await until(() => T.prefsNow().minibar === true);
  }],
  ['when it shows', async () => {
    await click(letter(s, 'fair', 1)); await wait(80); await click(letter(s, 'Friday', 1)); await wait(450);
    check('a plain click in the words shows nothing', S().editing && !shown());
    await press('ArrowRight', SHIFT + CTRL); await wait(400);
    check('nor does selecting with the keys', selText().length > 0 && !shown(), selText());
    await off();
    check('a double click on a word shows it', await word('fair') && selText().trim() === 'fair', selText());
    check('beside the word, not over it, inside the window', clear('fair') && inView());
    check('without taking the keyboard', flow().contains(document.activeElement) || document.activeElement === flow());
    check('its boxes show the words\' own font and size', $('m-font').value === $('font').value && $('m-size').value === $('size').value && !!$('m-size').value, [$('m-font').value, $('m-size').value]);
    await click(letter(s, 'Friday', 1)); check('a click somewhere else puts it away', !shown());
    const a = letter(s, 'Summer', 0), b = letter(s, 'Friday', 3); await drag(a, b);
    check('dragging over words shows it', await upTo() && /^Summer fair on Fri/.test(selText()) === true, selText());
    await press('Escape'); await wait(80); check('Esc puts it away', !shown());
    if (!S().editing) await dbl(letter(s, 'fair', 1));
    await click(letter(s, 'fair', 1), { n: 3 }); check('three clicks show it', await upTo() && selText().startsWith('Summer'), selText());
    mouse('mouseWheel', ...letter(s, 'fair', 1), { deltaX: 0, deltaY: 40 }); await wait(150); check('turning the wheel puts it away', !shown());
    await wait(200);
    await word('fair'); const r = bar().getBoundingClientRect(), v = $('view').getBoundingClientRect();
    await moveTo([r.left + 10, r.top + 10]); await wait(60); check('it stays under the pointer', shown());
    await moveTo([v.right - 30, r.top > (v.top + v.bottom) / 2 ? v.top + 20 : v.bottom - 20]); await wait(80); check('and goes when the pointer moves well away', !shown());
    await word('fair'); await press('x'); await wait(60); check('typing puts it away, and types', !shown() && /Summer x ?on/.test(flow().textContent.replace(/[\u00ad\u200b]/g, '')), flow().textContent);
    await press('z', CTRL); await wait(100); if (!S().editing) await dbl(letter(s, 'Friday', 1));
  }],
  ['its buttons', async () => {
    const steps = async (id, name, ok) => {
      T.commitEdit(); await wait(60); if (!(await word('fair'))) { check(name, false, 'the toolbar did not show'); return; }
      const before = JSON.stringify(live(s).text);
      const h = reach($(id)); check(`${name}: it can be clicked`, h === true, h);
      await click(mid($(id))); await wait(130);
      check(`${name}`, ok(), runs(s).map((r) => [r.text, r.size, r.bold]));
      check(`${name}: the words stay selected and the toolbar stays`, selText().trim() === 'fair' && S().editing && shown(), [selText(), S().editing, shown()]);
      T.commitEdit(); await wait(80); await press('z', CTRL); await wait(130);
      check(`${name}: one Undo takes it back`, JSON.stringify(live(s).text) === before, live(s).text.paras);
    };
    const size0 = runs(s)[0].size;
    await steps('m-bold', 'Bold', () => has(s, 'bold').trim() === 'fair' && $('m-bold').getAttribute('aria-pressed') === 'true');
    await steps('m-italic', 'Italic', () => has(s, 'italic').trim() === 'fair');
    await steps('m-underline', 'Underline', () => has(s, 'underline').trim() === 'fair');
    await steps('m-grow', 'Larger text', () => runs(s).find((r) => r.text.trim() === 'fair').size > size0);
    await steps('m-shrink', 'Smaller text', () => runs(s).find((r) => r.text.trim() === 'fair').size < size0);
    await steps('m-bul', 'Bullets', () => !!live(s).text.paras[0].bullet);
    await steps('m-num', 'Numbering', () => !!live(s).text.paras[0].bullet);
  }],
  ['its lists and menus', async () => {
    await word('Friday'); await click(mid($('m-size'))); await wait(120);
    const pk = [...document.querySelectorAll('.pickpop')].find((d) => d.getClientRects().length), row = pk && [...pk.querySelectorAll('.pr')].find((d) => d.textContent.trim() === '36');
    check('its size box opens the list of sizes', !!row);
    if (row) { row.scrollIntoView({ block: 'nearest' }); await wait(40); const r = reach(row); check('... in reach', r === true, r); await click(mid(row)); await wait(150); }
    check('a size chosen there is given to the words', has(s, 'size', 36).trim() === 'Friday', runs(s).map((r) => [r.text, r.size]));
    check('and they are still selected, ready for more typing', selText().trim() === 'Friday' && S().editing, selText());
    if (!shown()) await word('Friday');
    await click(mid($('m-size'))); await press('a', CTRL); await type('20'); await press('Enter'); await wait(150);
    check('a size typed there too', has(s, 'size', 20).trim() === 'Friday' && S().editing, runs(s).map((r) => [r.text, r.size]));
    T.commitEdit(); await wait(60); await word('Friday');
    await click(mid($('m-font'))); await press('a', CTRL); await type('Georgia'); await press('Tab'); await wait(170);
    check('a font typed there, and Tab', has(s, 'font', 'Georgia').trim() === 'Friday' && S().editing, runs(s).map((r) => [r.text, r.font]));
    T.commitEdit(); await wait(60); await word('Friday');
    await click(mid($('m-color').closest('label'))); await wait(120);
    const sw = [...document.querySelectorAll('#swatchpop .sw button')].find((b) => !$('swatchpop').hidden && /red/i.test(b.title + b.getAttribute('aria-label')) || b.style.background === 'rgb(192, 0, 0)') || document.querySelectorAll('#swatchpop .sw button')[4];
    check('its colour box opens the colours', !$('swatchpop').hidden && shown());
    const c0 = runs(s).find((r) => r.text.trim() === 'Friday').color; await click(mid(sw)); await wait(150);
    check('a colour chosen there is given to the words', runs(s).find((r) => r.text.trim() === 'Friday').color !== c0 && selText().trim() === 'Friday', runs(s).map((r) => [r.text, r.color]));
    T.commitEdit(); await wait(60); await word('Friday'); await click(mid($('m-hilite'))); await wait(100);
    const hp = $('hilitepop'), hb = hp.querySelector('[data-hl]:not([data-hl=""])');
    check('Highlight opens its colours in the toolbar', !hp.hidden && bar().contains(hp) && reach(hb) === true, reach(hb));
    await click(mid(hb)); await wait(150); check('and highlights the words', has(s, 'highlight').trim() === 'Friday', runs(s).map((r) => [r.text, r.highlight]));
    T.commitEdit(); await wait(60); await word('Friday'); await click(mid($('m-style'))); await wait(120);
    const st = [...$('stylepop').querySelectorAll('button')].find((b) => /^Heading/.test(b.textContent.trim()));
    check('Styles opens in the toolbar', !$('stylepop').hidden && bar().contains($('stylepop')) && reach(st) === true, st && reach(st));
    await click(mid(st)); await wait(150); check('and gives the paragraph the style', /heading/i.test(live(s).text.paras[0].style || ''), live(s).text.paras[0].style);
    // its name box can be typed in
    await word('Friday'); await click(mid($('m-style'))); await wait(120); await click(mid($('stylename'))); await wait(60);
    check('the name box in Styles takes the keyboard', document.activeElement === $('stylename'), document.activeElement.id);
    await type('Poem'); check('and the name goes there, not over the words', $('stylename').value === 'Poem' && /Friday/.test(live(s).text.paras.flatMap((p) => p.runs).map((r) => r.text).join('')), $('stylename').value);
    await press('Escape'); await press('Escape'); T.commitEdit(); await wait(60);
    // the wheel over a list turns the list
    await word('Friday'); await click(mid($('m-font'))); await wait(150); const fl = $('pickpop'), t0 = fl.scrollTop;
    mouse('mouseWheel', ...mid(fl), { deltaX: 0, deltaY: 200 }); await wait(250);
    check('the wheel over its list of fonts turns the list', shown() && !fl.hidden && fl.scrollTop > t0, [shown(), fl.hidden, fl.scrollTop]);
    await press('Escape'); await press('Escape'); T.commitEdit(); await wait(60);
    await word('Friday'); await click(mid($('m-hilite'))); await wait(100); await press('q'); await wait(80);
    check('typing with one of its menus open puts both away', !shown() && $('hilitepop').hidden); T.commitEdit(); await wait(60); await press('z', CTRL); await wait(100);
    await tap('stylebtn'); await wait(100); check('the Home tab still has its own Styles menu', !$('stylepop').hidden && $('p-home').contains($('stylepop'))); await press('Escape');
  }],
  ['the format painter from it', async () => {
    T.commitEdit(); await wait(60); await word('fair'); await click(mid($('m-italic'))); await wait(120); await click(mid($('m-painter'))); await wait(120);
    await drag(letter(s, 'after', 0), letter(s, 'noon', 3)); await wait(200);
    check('and the next words get the look', /after/.test(has(s, 'italic')), runs(s).map((r) => [r.text, r.italic]));
    check('and the toolbar went when the page was clicked', !shown() || /after/.test(selText()));
    await press('Escape'); await press('Escape'); T.commitEdit(); await wait(60);
    const was = JSON.stringify(live(s).text); await word('fair'); await click(mid($('m-painter')), { n: 2 }); await wait(150);
    check('a double click on it keeps the painter, and paints nothing', $('painter').getAttribute('aria-pressed') === 'true' && JSON.stringify(live(s).text) === was, $('painter').getAttribute('aria-pressed'));
    await press('Escape'); await press('Escape');
  }],
  ['at the edges', async () => {
    for (const [x, y, where] of [[2, 2, 'top left'], [T.doc().width - 100, 2, 'top right'], [2, T.doc().height - 40, 'bottom left'], [T.doc().width - 100, T.doc().height - 40, 'bottom right']]) {
      T.commitEdit(); T.select(page(), live(s)); T.setGeom('w', 98); T.setGeom('h', 38); T.setGeom('x', x); T.setGeom('y', y); await wait(100);
      for (const z of ['fit-page', '0.5', '4']) {
        T.select(page(), live(s)); T.setZoom(z); await wait(300); T.select(page(), live(s));
        const p = letter(s, 'Summer', 1), v = $('view').getBoundingClientRect();
        if (!p || p[0] < v.left || p[0] > v.right - 20 || p[1] < v.top || p[1] > v.bottom - 20) { check(`${where} at ${z}: the word is in the window`, false, p); continue; }
        const ok = await word('Summer');
        check(`${where} at ${z}: the toolbar is inside the window and clear of the word`, ok && inView() && clear('Summer'), [ok, bar().getBoundingClientRect(), p]);
        T.commitEdit();
      }
    }
    T.setZoom('fit-page'); await wait(200);
  }],
  ['the right button', async () => {
    T.select(page(), live(s)); T.setGeom('x', 150); T.setGeom('y', 300); T.setGeom('w', 260); T.setGeom('h', 120); await wait(100);
    await dbl(letter(s, 'fair', 1)); await wait(60);
    // (the menu itself is Windows' own, so the event is made up here: a real one would open it)
    const p = letter(s, 'fair', 1);
    flow().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: p[0], clientY: p[1] })); await wait(80);
    check('shows it over the pointer, clear of the menu', shown() && bar().getBoundingClientRect().bottom <= p[1], bar().getBoundingClientRect());
  }],
  ['turned off again', async () => {
    T.commitEdit(); await wait(60); await word('fair'); aid({ cmd: 'option', key: 'minibar', value: false });
    check('it goes at once', await until(() => !shown(), 1500));
  }],
]);
