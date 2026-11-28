// The height OpenPub gives each table row, for rowheights-vs-publisher.py (Publisher's own row
// heights are in truth.json). Run inside a debug build:
//   openpub.exe <file.pub> --eval=tools/rowheights.js
// Prints one line: ROWS {"name": ..., "tables": [{page, x, y, w, h, rows: [{saved, h, bt, bb,
//   font, size, top}]}]} - per row its saved height, the height drawn, the widest top and bottom
//   border of its cells, the font and size of its first text, and how far below the row's top
//   the first cell's first line of letters starts (points).
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await T.checkPublication(); // (draws every page)
    await wait(300);
    const doc = T.doc();
    const tables = [];
    const round = (v) => Math.round(v * 100) / 100;
    for (let p = 0; p < doc.pages.length; p++) {
      const sheet = T.sheets()[p];
      if (!sheet || !sheet.el) continue;
      for (const el of sheet.el.querySelectorAll('.op-tablewrap')) {
        const sh = el.opShape;
        if (!sh || !sh.table || sh.from_master || sh.rotation) continue;
        if (el.parentElement && el.parentElement.closest('.op-obj')) continue;
        const table = el.querySelector('table');
        const k = el.getBoundingClientRect().width / sh.w;
        const trs = [...table.querySelectorAll(':scope > tr, :scope > tbody > tr')];
        const rows = trs.map((tr, r) => {
          const out = { saved: round(sh.table.rows[r]), h: round(tr.getBoundingClientRect().height / k), bt: 0, bb: 0, font: null, size: null, top: null };
          for (const td of tr.children) {
            const c = td.opCell;
            if (!c || c.r1 !== c.r0) continue;
            const b = c.borders || [];
            out.bt = Math.max(out.bt, b[1] ? b[1].width : 0);
            out.bb = Math.max(out.bb, b[3] ? b[3].width : 0);
            const run = c.paras.flatMap((q) => q.runs).find((q) => !q.object && q.text && q.text.trim());
            if (run && !out.font) {
              out.font = run.font;
              out.size = run.size;
              out.va = c.valign;
              out.mt = c.margins[1];
              out.mb = c.margins[3];
              const span = [...td.querySelectorAll('span')].find((s) => s.firstChild && s.firstChild.nodeType === 3 && /\S/.test(s.textContent));
              const q = span && span.getClientRects()[0];
              if (q) out.top = round((q.top - tr.getBoundingClientRect().top) / k);
            }
          }
          return out;
        });
        tables.push({ page: p + 1, x: sh.x, y: sh.y, w: sh.w, h: sh.h, rows });
      }
    }
    log('ROWS ' + JSON.stringify({ name: doc.name, tables }));
  } catch (e) {
    log('ERROR ' + e + ' ' + e.stack);
  }
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  T.send({ cmd: 'quit' });
})();
