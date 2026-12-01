// Lists how many lines each paragraph of each text box takes in OpenPub, and where its lines end
// in a hyphen, for linecount-vs-publisher.py. Run inside a debug build:
//   openpub.exe <file.pub> --eval=tools/linecount.js
// Prints one line: LINES {"name": ..., "boxes": [{page, x, y, w, h, paras: [{n, hy, text}]}]}
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  try {
    const doc = T.doc();
    const boxes = [];
    for (let p = 0; p < doc.pages.length; p++) {
      T.goTo(p);
      await wait(250);
      const sheet = T.sheets()[p];
      if (!sheet || !sheet.el) continue;
      for (const el of sheet.el.querySelectorAll('.op-shape')) {
        const sh = el.opShape;
        if (!sh || !sh.text || sh.kind === 'table' || sh.rotation || sh.wordart) continue;
        const flow = [...el.children].map((c) => c.querySelector && c.querySelector('.op-flow')).find(Boolean) || el.querySelector(':scope > .op-text .op-flow');
        if (!flow || flow.closest('td')) continue;
        // only the lines the box shows count (Publisher's LinesCount is of the text its frame
        // shows): down to where the flow is cut off, or the frame's edge
        const boxEl = flow.parentElement;
        const shownTo = flow.classList.contains('op-cut') ? flow.getBoundingClientRect().bottom
          : boxEl && boxEl.classList.contains('op-whole') ? Infinity : (boxEl || el).getBoundingClientRect().bottom;
        const paras = [];
        for (const para of flow.children) {
          if (!para.classList.contains('op-para')) continue;
          // lines: pieces of text whose heights overlap are on the same line (text of different
          // sizes, or a bullet, starts at different heights on one line)
          const lines = [];
          const cols = flow.opCols;
          const kk = el.getBoundingClientRect().width / sh.w;
          const add = (rc) => {
            if ((rc.top + rc.bottom) / 2 > shownTo) return;
            // (in a box with columns, lines side by side in two columns are two lines)
            const col = cols ? Math.max(0, Math.floor(((rc.left - flow.getBoundingClientRect().left) / kk + 0.5) / (cols.w + cols.gap))) : 0;
            const line = lines.find((l) => l.col === col && Math.min(l.b, rc.bottom) - Math.max(l.t, rc.top) > Math.min(l.b - l.t, rc.height) * 0.5);
            if (line) { line.t = Math.min(line.t, rc.top); line.b = Math.max(line.b, rc.bottom); } else lines.push({ t: rc.top, b: rc.bottom, col });
          };
          const brs = [];
          for (const span of para.querySelectorAll('span')) {
            if (span.classList.contains('op-wrap') || span.closest('.op-obj')) continue;
            for (const n of span.childNodes) {
              if (n.nodeName === 'BR') brs.push(n);
              if (n.nodeType !== 3 || !/\S/.test(n.nodeValue)) continue;
              const r = document.createRange();
              r.selectNodeContents(n);
              for (const rc of r.getClientRects()) if (rc.width > 0.5) add(rc);
            }
          }
          // a line that holds only a line break is a line too (Publisher counts it): after the
          // text, so a break at the end of a line of text joins that line
          for (const br of brs) {
            const rc = br.getBoundingClientRect();
            if (rc.height > 0.5) add(rc);
          }
          const hidden = para.style.visibility === 'hidden';
          paras.push({ n: hidden ? -1 : lines.length, text: para.textContent.replace(/[­⁠\u200B]/g, '').slice(0, 40) });
        }
        boxes.push({ page: p + 1, x: sh.x, y: sh.y, w: sh.w, h: sh.h, paras });
      }
    }
    log('LINES ' + JSON.stringify({ name: doc.name, boxes }));
  } catch (e) {
    log('ERROR ' + e + ' ' + e.stack);
  }
  T.send({ cmd: 'quit' });
})();
