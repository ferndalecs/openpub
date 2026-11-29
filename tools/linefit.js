// For working out when Publisher counts a line as fitting its frame: every line of every plain,
// top-aligned text box, with where OpenPub lays it out, for linefit-vs-publisher.py. Run inside
// a debug build:
//   openpub.exe <file.pub> --eval=tools/linefit.js
// Prints one line: FIT {"name": ..., "boxes": [{page, x, y, w, h, inner, outer, lines: [{n, top,
//   single, lh, base, gt, gb}]}]} - in points from the top of the text area (the frame's top
//   margin): inner/outer the bottom of the text area / of the frame; per line its number of
//   letters, the top of its line (Publisher's line box), a single line's height, the line height,
//   the baseline and the top/bottom of the letters' box.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await T.checkPublication(); // (draws every page)
    await wait(300);
    const doc = T.doc();
    const boxes = [];
    for (let p = 0; p < doc.pages.length; p++) {
      const sheet = T.sheets()[p];
      if (!sheet || !sheet.el) continue;
      for (const el of sheet.el.querySelectorAll('.op-shape')) {
        const sh = el.opShape;
        if (!sh || !sh.text || sh.kind === 'table' || sh.wordart || sh.from_master || sh.rotation) continue;
        if (el.parentElement && el.parentElement.closest('.op-obj')) continue;
        const box = el.querySelector(':scope > .op-text');
        const flow = box && box.querySelector(':scope > .op-flow');
        if (!flow || flow.opCols || flow.opValign || flow.querySelector('.op-obj') || (box.style.justifyContent && box.style.justifyContent !== 'flex-start')) continue;
        if (sh.text.chain || (flow.opOwner && flow.opOwner._range)) continue;
        const br = box.getBoundingClientRect();
        const kk = br.height / box.offsetHeight;
        const k = kk * 96 / 72; // screen px per point
        const cs = getComputedStyle(box);
        const padTop = parseFloat(cs.paddingTop) * 0.75, padBottom = parseFloat(cs.paddingBottom) * 0.75;
        const top0 = br.top + padTop * k; // the top of the text area
        const lines = [];
        for (const span of flow.querySelectorAll('span')) {
          if (span.classList.contains('op-wrap') || span.closest('.op-obj')) continue;
          const tn = span.firstChild;
          if (!tn || tn.nodeType !== 3 || !span.opLine) continue;
          const l = span.opLine;
          const rects = [...span.getClientRects()].filter((r) => r.height && r.width);
          // letters per line: each letter's line from its own box
          const counts = rects.map(() => 0);
          const rg = document.createRange();
          for (let c = 0; c < tn.data.length; c++) {
            if (/\s|\u200B|­|⁠| /.test(tn.data[c])) continue;
            rg.setStart(tn, c);
            rg.setEnd(tn, c + 1);
            const q = rg.getClientRects()[0];
            if (!q) continue;
            const j = rects.findIndex((r) => Math.abs(r.top - q.top) < 1);
            if (j >= 0) counts[j]++;
          }
          rects.forEach((r, j) => {
            const gt = (r.top - top0) / k, gb = (r.bottom - top0) / k;
            const base = gt + l.base;
            let line = lines.find((x) => Math.min(x.gb, gb) - Math.max(x.gt, gt) > Math.min(x.gb - x.gt, gb - gt) * 0.5);
            if (!line) lines.push((line = { n: 0, top: Infinity, single: 0, lh: 0, base: -Infinity, gt: Infinity, gb: -Infinity }));
            line.n += counts[j];
            line.top = Math.min(line.top, base - l.top);
            line.single = Math.max(line.single, l.single || 0);
            line.lh = Math.max(line.lh, l.lh);
            line.base = Math.max(line.base, base);
            line.gt = Math.min(line.gt, gt);
            line.gb = Math.max(line.gb, gb);
          });
        }
        lines.sort((a, b) => a.top - b.top);
        const round = (v) => Math.round(v * 100) / 100;
        boxes.push({
          page: p + 1, x: sh.x, y: sh.y, w: sh.w, h: sh.h,
          inner: round(br.height / k - padTop - padBottom), outer: round(br.height / k - padTop),
          lines: lines.map((x) => ({ n: x.n, top: round(x.top), single: round(x.single), lh: round(x.lh), base: round(x.base), gt: round(x.gt), gb: round(x.gb) })),
        });
      }
    }
    log('FIT ' + JSON.stringify({ name: doc.name, boxes }));
  } catch (e) {
    log('ERROR ' + e + ' ' + e.stack);
  }
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  T.send({ cmd: 'quit' });
})();
