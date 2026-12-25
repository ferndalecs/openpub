// with: realinput.js
// The tidy-up of the window (0.4.7): pictures on folded groups, rows of ticked menus in line, one
// look for drop-down lists and for the keyboard's outline, Help with a search, Export in groups:
//   tools\suites.ps1 tidytest
const seen = (x) => x.getClientRects().length > 0;
const panel = (t) => $('p-' + t);
const grps = (t) => [...panel(t).children].filter((g) => g.classList.contains('grp') && seen(g));
const open = async (t) => { await click(mid($('t-' + t))); await wait(150); };
/** Where the words of a menu's row start. */
const wordsAt = (b) => {
  const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n = w.nextNode();
  while (n && !n.data.trim()) n = w.nextNode();
  const r = document.createRange(); r.selectNodeContents(n); return Math.round(r.getBoundingClientRect().left);
};
suite([
  ['the ribbon', async () => {
    T.addBasic(1); await wait(150); T.commitEdit(); await wait(100);
    for (const t of ['home', 'insert', 'page', 'mail', 'review', 'view', 'shape']) {
      if ($('t-' + t).hidden) { check(`the ${t} tab is there`, false); continue; }
      await open(t);
      const gs = grps(t);
      check(`${t}: its groups are on one row`, gs.every((g) => Math.abs(g.offsetTop - gs[0].offsetTop) < 5), gs.map((g) => g.offsetTop));
      const folded = gs.filter((g) => g.classList.contains('folded'));
      check(`${t}: a folded group has a picture above its name`, folded.every((g) => { const b = g.querySelector('.gfold'), i = b.querySelector('svg.i use'); return i && document.querySelector(i.getAttribute('href')) && b.querySelector('.two').textContent; }), folded.map((g) => g.getAttribute('aria-label')));
      check(`${t}: no group of a single button is folded`, folded.every((g) => [...g.querySelectorAll(':scope > .gb :is(button, input, select)')].filter((x) => !x.closest('.pop')).length > 1), folded.map((g) => g.getAttribute('aria-label')));
      const out = [...panel(t).querySelectorAll('button')].filter((b) => seen(b) && !b.closest('.pop') && b.scrollWidth > b.clientWidth + 2);
      check(`${t}: every button's words fit inside it`, !out.length, out.map((b) => b.id || b.textContent));
    }
    const bare = [...document.querySelectorAll('.ribbon .ib')].filter((b) => !b.querySelector('svg.i use'));
    check('every small button has a picture, for when its words are left off', !bare.length, bare.map((b) => b.id));
    const lost = [...document.querySelectorAll('svg.i use')].filter((u) => !document.querySelector(u.getAttribute('href')));
    check('and every picture exists', !lost.length, lost.map((u) => u.getAttribute('href')));
    const h = $('helpbtn').getBoundingClientRect(), row = document.querySelector('.tabs').getBoundingClientRect();
    check('? sits inside the row of tabs', h.top >= row.top && h.bottom <= row.bottom, [h.top, h.bottom, row.bottom]);
    const names = [...document.querySelectorAll('.ribbon .panel')].map((p) => [...p.querySelectorAll('button')].filter((b) => !b.closest('.pop')).map((b) => b.textContent.trim()).filter((x) => x.length > 2));
    const twice = names.flatMap((l) => l.filter((x, i) => l.indexOf(x) !== i));
    check('no two buttons of a tab have the same words', !twice.length, twice);
  }],
  ['ticked menus', async () => {
    T.addText(); await wait(150); await type('Words'); T.commitEdit(); await wait(120);
    for (const [t, btn, pop] of [['insert', 'pnbtn', 'pnpop'], ['page', 'guidebtn', 'guidepop'], ['page', 'mastersbtn', 'masterpop'], ['textbox', 'fitbtn', 'fitpop'], ['review', 'rv-lang', 'langpop'], ['home', 'colbtn', 'colpop'], ['home', 'h-align', 'alignpop']]) {
      await open(t); await tap(btn); await wait(130);
      const rows = [...$(pop).querySelectorAll('button')].filter((b) => seen(b) && !b.closest('.pnstyles, #glayouts, .popfield'));
      const at = rows.map(wordsAt), wide = rows.map((b) => Math.round(b.getBoundingClientRect().width));
      check(`${pop}: its ${rows.length} rows start in line`, rows.length > 2 && new Set(at).size === 1, at);
      check(`${pop}: and are all as wide as the menu`, Math.max(...wide) - Math.min(...wide) < 14, wide);
      await press('Escape'); await wait(60);
    }
  }],
  ['lists and outlines', async () => {
    const sels = [...document.querySelectorAll('select:not([size])')].filter((s) => getComputedStyle(s).appearance !== 'none' || !getComputedStyle(s).backgroundImage.includes('svg'));
    check('every drop-down list has the same arrow', !sels.length, sels.map((s) => s.id));
    const p = document.createElement('input'); p.type = 'text'; document.body.appendChild(p); p.focus(); await press('a');
    const c = getComputedStyle(p); check('a box with the keyboard has the green outline', c.outlineStyle === 'solid' && c.outlineColor === 'rgb(15, 110, 95)', [c.outlineStyle, c.outlineColor]); p.remove();
    const s = shapes()[shapes().length - 1];
    await open('home'); await tap('objbtn'); await wait(250);
    const li = $('objlist').querySelector(`li[data-seq="${s.seq}"] .nm`);
    check('the Objects list shows a picture of the kind, and still says it', !!li && !!li.querySelector('svg.i use') && /^(Shape|Text box)/.test(li.textContent), li && li.textContent);
    await tap('objbtn'); await wait(120);
  }],
  ['the File screen', async () => {
    const pane = async (x) => { await click(mid(document.querySelector(`#filenav [data-pane=${x}]`))); await wait(150); };
    await tap('filebtn'); await wait(200);
    await pane('export');
    check('Export is in three groups, nothing lost', [...document.querySelectorAll('#fp-export h2')].map((h) => h.textContent).join() === 'PDF,Pictures,Word' && document.querySelectorAll('#fp-export .rowbtn').length === 9);
    await pane('help');
    const tips = [...document.querySelectorAll('#fp-help .howto > div')], keys = [...document.querySelectorAll('#fp-help .keys tr')];
    const vis = () => tips.filter(seen).length;
    check('Help shows every tip at first', tips.length >= 65 && vis() === tips.length && keys.every(seen), vis());
    await click(mid($('helpfind'))); await type('page numb'); await wait(120);
    const v = tips.filter(seen).map((d) => d.querySelector('h3').textContent);
    check('typing finds tips by their words, or the start of them', v.length > 0 && v.length < 12 && v.includes('Page numbers'), v);
    check('...and headings with nothing left are gone', [...document.querySelectorAll('#fp-help h2')].every((h) => seen(h) === [...h.nextElementSibling.querySelectorAll('.howto > div, tr')].some(seen)));
    $('helpfind').select(); await type('zebra'); await wait(120);
    check('nothing found says so', !vis() && $('helpnone').textContent.length > 10, $('helpnone').textContent);
    await press('Escape'); await wait(120);
    check('Esc clears the search and stays in Help', vis() === tips.length && !$('file').hidden && !$('helpfind').value && !$('helpnone').textContent, vis());
    await press('Escape'); await wait(150);
    check('Esc again goes back to the page', $('file').hidden);
  }],
]);
