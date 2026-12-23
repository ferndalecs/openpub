// with: realinput.js
// What a Publisher file has beside its pages (tools/makeprobe25.vbs) is there when it is opened,
// where Publisher has it (0.3.92): suites.ps1 parktest
const L = -100, R = -101, P = (i) => T.doc().pages[i].shapes;
suite([
  ['a Publisher file', async () => {
    const at = [...P(L), ...P(R)].map((s) => Math.round(s.x) + ',' + Math.round(s.y)).sort().join(' ');
    check('five objects, where Publisher has them', at === ['635,100', '-160,200', '655,300', '635,500', '-200,500'].sort().join(' '), at);
    check('left ones left, right ones right', P(L).length === 2 && P(R).length === 3, [P(L).length, P(R).length]);
    check('all drawn', [L, R].every((i) => P(i).every((s) => { const e = T.shapeEl(i, s); return e && e.getBoundingClientRect().width > 3; })));
    check('nothing is said to be left out', !(T.doc().losses || []).length, T.doc().losses);
    const k = T.sheets()[page()].el.getBoundingClientRect(), s = P(R)[0], e = T.shapeEl(R, s).getBoundingClientRect();
    check('drawn beside the page', e.left > k.right && e.top > k.top && e.bottom < k.bottom, [e.left, k.right, e.top, k.top, e.bottom, k.bottom]);
    const plain = [...P(L), ...P(R)].find((x) => x.text && !x.fill), pe = plain && T.shapeEl(P(L).includes(plain) ? L : R, plain);
    check('words with nothing behind them are on white', pe && getComputedStyle(pe).backgroundColor === 'rgb(255, 255, 255)', pe && getComputedStyle(pe).backgroundColor);
    const words = (i) => P(i).map((x) => T.shapeEl(i, x).textContent.trim()).filter(Boolean); log('NOTE words ' + JSON.stringify([words(L), words(R)]));
    if (T.checkFindings) { const f = await T.checkFindings(); check('Check the publication says nothing of them', !f.some((x) => x.page < 0), f.map((x) => x.what)); }
  }],
  ['changes to the whole publication', async () => {
    const n = P(L).length + P(R).length, t = [...P(L), ...P(R)].find((x) => x.text), i = P(L).includes(t) ? L : R;
    check('one of them has words', !!t); if (!t) return;
    T.goTo(T.doc().pages.length - 1); await wait(300);
    const e = T.shapeEl(i, t).getBoundingClientRect(), k = T.sheets()[page()].el.getBoundingClientRect();
    check('the last page has them beside it too', e.bottom > k.top && e.top < k.bottom, [e.top, k.top, k.bottom]);
    T.addPage(); await wait(300); check('a new page changes nothing about them', P(L).length + P(R).length === n);
    await press('z', CTRL); await wait(300); check('nor does Undo', P(L).length + P(R).length === n && !!T.shapeEl(i, [...P(L), ...P(R)].find((x) => x.seq === t.seq)));
  }],
  ['the PDF', async () => {
    // (the runner looks inside: as many pages as there are, and nothing of what is parked)
    T.exportPdf.path = OPENPUB_OUT + 'park.pdf'; T.exportPdf();
    check('is made', await until(() => S().busy, 3000) && await until(() => !S().busy, 30000)); log('PAGES ' + T.doc().pages.length);
    check('what is parked is still there after', !!T.shapeEl(R, P(R)[0]));
  }],
]);
