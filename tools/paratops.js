// Where each paragraph of each text box starts on the page in OpenPub, for
// paratops-vs-publisher.py (Publisher's own positions are in truth.json). Run inside a debug build:
//   openpub.exe <file.pub> --eval=tools/paratops.js
// Prints one line: TOPS {"name": ..., "boxes": [{page, x, y, w, h, seq, paras: [{top, text}]}]}
//   - top: the top of the paragraph's first line in points from the top of the page (null for a
//   paragraph that isn't shown).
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
      const pageEl = sheet.el.querySelector('.op-page');
      const pr = pageEl.getBoundingClientRect();
      const k = pr.width / doc.width;
      for (const el of sheet.el.querySelectorAll('.op-shape')) {
        const sh = el.opShape;
        if (!sh || !sh.text || sh.kind === 'table' || sh.rotation || sh.wordart || sh.from_master) continue;
        if (el.parentElement && el.parentElement.closest('.op-obj, .op-group')) continue;
        const box = el.querySelector(':scope > .op-text');
        const flow = box && box.querySelector(':scope > .op-flow');
        if (!flow || flow.opCols) continue;
        const shownTo = flow.classList.contains('op-cut') ? flow.getBoundingClientRect().bottom
          : box.classList.contains('op-whole') ? Infinity : box.getBoundingClientRect().bottom;
        const paras = [];
        for (const para of flow.children) {
          if (!para.classList.contains('op-para')) continue;
          const span = [...para.querySelectorAll('span')].find((s) => s.opLine && !s.closest('.op-obj') && !s.classList.contains('op-wrap'));
          const r = span && span.getClientRects()[0];
          let top = null;
          if (r && para.style.visibility !== 'hidden' && (r.top + r.bottom) / 2 <= shownTo) top = Math.round(((r.top - pr.top) / k + span.opLine.base - span.opLine.top) * 100) / 100;
          paras.push({ top, text: para.textContent.replace(/[­⁠\u200B]/g, '').slice(0, 30) });
        }
        boxes.push({ page: p + 1, x: sh.x, y: sh.y, w: sh.w, h: sh.h, seq: sh.seq, paras });
      }
    }
    log('TOPS ' + JSON.stringify({ name: doc.name, boxes }));
  } catch (e) {
    log('ERROR ' + e + ' ' + e.stack);
  }
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  T.send({ cmd: 'quit' });
})();
