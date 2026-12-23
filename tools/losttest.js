// with: realinput.js
// What used to go missing from publications made by another program (0.4.1): text that goes on
// from box to box, a ribbon banner's outline. On the A4 guide: suites.ps1 losttest
(async () => {
  try {
    await wait(1000);
    T.quiet(true);
    const D = T.doc();
    check('all twelve pages are there', D.pages.length === 12, D.pages.length);
    // ---- text from box to box
    const chain = [];
    D.pages.forEach((p, i) => p.shapes.forEach((s) => { if (s.text && s.text.story === 31) chain.push([i, s]); }));
    check('the story has three boxes on two pages', chain.length === 3 && chain[0][0] === 3 && chain[2][0] === 4, chain.map((c) => c[0]));
    T.goTo ? T.goTo(3) : null;
    for (const i of [3, 4]) T.rerender(i);
    await wait(400);
    const said = (c) => T.shapeEl(c[0], c[1]).textContent.replace(/[\u00ad\u200b]/g, '').replace(/\s+/g, ' ').trim();
    const parts = chain.map(said);
    check('every box of it shows words', parts.every((t) => t.length > 40), parts.map((t) => t.length));
    // ---- a paragraph that goes on in the next box: its last line there is stretched
    const ends = chain.slice(0, 2).map(([i, s]) => { const ps = [...T.shapeEl(i, s).querySelectorAll('.op-para, p')].filter((e) => e.textContent.trim()); return ps[ps.length - 1]; });
    const cut = ends.filter((e) => e && getComputedStyle(e).textAlign === 'justify');
    log('INFO ' + JSON.stringify(ends.map((e) => e && [getComputedStyle(e).textAlign, getComputedStyle(e).textAlignLast, e.textContent.slice(-40)])));
    check('a justified paragraph cut by the end of a box is stretched to its last line', !cut.length || cut.some((e) => getComputedStyle(e).textAlignLast === 'justify'));
    // ---- outlines whose list is stored a head short
    const free = D.pages.flatMap((p) => p.shapes).filter((s) => s.path || s.outline || s.custom);
    log('INFO outlines ' + free.length);
  } catch (e) { check('no error', false, String(e && e.stack || e)); }
  finish();
})();
