// Automated checks that publications saved by past releases still open and draw (0.3.47), and
// that one saved by a NEWER OpenPub is opened with a warning and not saved over. The fixtures
// are app/fixtures/<release>.opub (made by tools/fixture.js); the runner makes out/newer.opub.
//   openpub.exe app/fixtures/0.3.47.opub --eval=tools/oldfilestest.js
// Prints OK / FAIL lines and a SUMMARY line.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : ''));
};
const open = async (path, name) => {
  T.send({ cmd: 'openPath', path });
  for (let i = 0; i < 100 && !(T.doc() && T.doc().name === name); i++) await wait(100);
  await wait(600);
  return T.doc() && T.doc().name === name;
};

(async () => {
  try {
    // [release, pages, pictures]
    for (const [v, pages, pictures] of [['0.2.3', 6, 0], ['0.3.14', 11, 2], ['0.3.43', 11, 2], ['0.3.47', 11, 2]]) {
      const ok = await open('app/fixtures/' + v + '.opub', v + '.opub');
      check(`${v}: the publication opens`, ok, T.doc() && T.doc().name);
      if (!ok) continue;
      const doc = T.doc();
      check(`${v}: all its pages and pictures are there`, doc.pages.length === pages && doc.images.length === pictures, [doc.pages.length, doc.images.length]);
      check(`${v}: nothing to warn about`, doc.newer == null && !(doc.notes || []).length, [doc.newer, doc.notes]);
      // every object of every page is drawn
      let missing = 0, total = 0;
      for (let p = 0; p < doc.pages.length; p++) {
        T.goTo(p);
        await wait(250);
        for (const s of doc.pages[p].shapes) { total++; if (!T.shapeEl(p, s)) missing++; }
      }
      check(`${v}: every object on every page is drawn`, total > 40 && missing === 0, [total, missing]);
      T.goTo(0);
      await wait(300);
      const page1 = T.sheets()[0].el;
      const first = doc.pages[0].shapes;
      const box = first.find((s) => s.text && !s.table);
      const flow = box && T.shapeEl(0, box);
      // (as read from the page: without the optional hyphens OpenPub draws with)
      const shown = (e) => e.textContent.replace(/[\u00ad\u200b]/g, '');
      check(`${v}: its text reads as typed`, flow && /Fixture heading/.test(shown(flow)) && /Body text with bold, colour and a list\./.test(shown(flow)), flow && shown(flow).slice(0, 80));
      const head = flow && [...flow.querySelectorAll('span')].filter((e) => /Fixture heading/.test(shown(e))).pop();
      const cs = head && getComputedStyle(head);
      check(`${v}: ...with its formatting (bold, 22pt, blue)`, cs && +cs.fontWeight >= 600 && cs.color === 'rgb(31, 78, 121)' && Math.abs(parseFloat(cs.fontSize) * 0.75 - 22) < 0.1, cs && [cs.fontWeight, cs.color, cs.fontSize]);
      const wa = first.find((s) => s.wordart);
      check(`${v}: its WordArt is drawn`, wa && /Fixture/.test(T.shapeEl(0, wa).textContent), wa && wa.wordart);
      const tb = first.find((s) => s.table);
      check(`${v}: its table has its cells`, tb && T.shapeEl(0, tb).querySelectorAll('td').length === 9, tb && T.shapeEl(0, tb).querySelectorAll('td').length);
      const grad = first.find((s) => s.fill && s.fill.color2);
      check(`${v}: its gradient is drawn`, grad && !!T.shapeEl(0, grad).querySelector('linearGradient'), grad && grad.fill);
      if (pictures) {
        const imgs = [...page1.querySelectorAll('img')];
        await Promise.all(imgs.map((im) => (im.decode ? im.decode().catch(() => {}) : null)));
        check(`${v}: its pictures load`, imgs.length >= 1 && imgs.every((im) => im.naturalWidth > 0), imgs.map((im) => im.naturalWidth));
      }
      check(`${v}: nothing counts as changed just by opening it`, !T.state().dirty);
    }

    // ---- a publication from a newer OpenPub, in a format this one doesn't know
    const ok = await open(OPENPUB_OUT + 'newer.opub', 'newer.opub');
    check('a publication saved by a newer OpenPub still opens', ok && T.doc().pages.length === 11, T.doc() && T.doc().name);
    check('...and says which version saved it', T.doc().newer === '9.9.9', T.doc().newer);
    check('...with a note that explains what Save will do', !$('notes').hidden && /newer OpenPub \(9\.9\.9\)/.test($('notes').textContent) && /new name/.test($('notes').textContent), $('notes').textContent);
    $('filebtn').click();
    await wait(300);
    [...document.querySelectorAll('#filenav button')].find((b) => /Info/.test(b.textContent)).click();
    await wait(300);
    check('...also listed under File > Info', !$('infonotes').hidden && /newer OpenPub/.test($('infonotelist').textContent), $('infonotelist').textContent);
    $('fileback').click();
    await wait(200);
    // saved under another name (the test names the file; a person is asked for one): the copy
    // is an ordinary publication of this version
    T.send({ cmd: 'saveAs', doc: OpenPubApp.docJson(), path: OPENPUB_OUT + 'newer-copy.opub' });
    for (let i = 0; i < 50 && T.doc().name !== 'newer-copy.opub'; i++) await wait(100);
    check('saved under a new name, it is an ordinary publication again', T.doc().name === 'newer-copy.opub' && T.doc().newer == null, [T.doc().name, T.doc().newer]);
    const back = await open(OPENPUB_OUT + 'newer-copy.opub', 'newer-copy.opub');
    check('...which opens without the warning', back && T.doc().newer == null && T.doc().pages.length === 11 && !/newer OpenPub/.test($('notes').hidden ? '' : $('notes').textContent));
  } catch (err) {
    check('no error', false, String(err) + ' ' + err.stack);
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
