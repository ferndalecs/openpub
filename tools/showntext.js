// For every text box: the text OpenPub really shows - not hidden, not cut off by the edge of its
// frame, not pushed out of it - for showntext-vs-publisher.py, which compares it with the text
// Publisher's frame shows. Run inside a debug build:
//   openpub.exe <file.pub> --eval=tools/showntext.js
// Prints one line: SHOWN {"name": ..., "boxes": [{page, x, y, w, h, seq, story, chain, rot,
//   shown, cut, hidden, offpage, first}]} - shown/cut/hidden: the box's letters (no spaces) drawn
//   whole, drawn sliced by the frame's edge, and not drawn; first: whether its first letter shows.
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// (symbol fonts are drawn from the private-use area: back to the letters Publisher reports)
const plain = (c) => {
  const n = c.codePointAt(0);
  return n >= 0xf020 && n <= 0xf0ff ? String.fromCodePoint(n - 0xf000) : c;
};
// A letter's ink, from the top of its line box, as fractions of that box's height: the box is the
// font's whole ascent and descent, much taller than most letters (a heading in a box cut close
// round it overflows the box with its line box, not with its letters)
const cv = document.createElement('canvas').getContext('2d');
const inkCache = new Map();
function inkOf(host, ch) {
  if (!host.opFont) {
    const cs = getComputedStyle(host);
    host.opFont = `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`;
  }
  const key = host.opFont + '|' + ch;
  let v = inkCache.get(key);
  if (!v) {
    cv.font = host.opFont;
    const m = cv.measureText(ch);
    const box = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
    v = box > 0 ? { top: (m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) / box, bottom: (m.fontBoundingBoxAscent + m.actualBoundingBoxDescent) / box } : { top: 0, bottom: 1 };
    inkCache.set(key, v);
  }
  return v;
}
(async () => {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await T.checkPublication(); // (draws every page, as printing does)
    await wait(300);
    const doc = T.doc();
    const sheets = T.sheets();
    const boxes = [];
    for (let p = 0; p < doc.pages.length; p++) {
      const sheet = sheets[p];
      if (!sheet || !sheet.el) continue;
      const pageEl = sheet.el.querySelector('.op-page');
      for (const el of sheet.el.querySelectorAll('.op-shape')) {
        const sh = el.opShape;
        if (!sh || !sh.text || sh.kind === 'table' || sh.wordart || sh.from_master) continue;
        if (el.parentElement && el.parentElement.closest('.op-obj')) continue;
        const box = el.querySelector(':scope > .op-text');
        const flow = box && box.querySelector(':scope > .op-flow');
        if (!flow) continue;
        // measured unturned (the shape and the groups round it)
        const turned = [];
        for (let e = el; e && e !== pageEl; e = e.parentElement) {
          if (e.classList && e.classList.contains('op-shape') && e.style.transform) { turned.push([e, e.style.transform]); e.style.transform = 'none'; }
        }
        // what can show: the frame, or (0.3.35, render.js cutLines) the frame's width and the
        // lines down to where the flow is cut off
        const bb = box.getBoundingClientRect();
        const clip = { left: bb.left, right: bb.right, top: bb.top, bottom: bb.bottom };
        if (box.classList.contains('op-whole')) {
          clip.top = -Infinity;
          clip.bottom = Infinity;
          if (flow.classList.contains('op-cut')) {
            const fb = flow.getBoundingClientRect();
            clip.top = fb.top;
            clip.bottom = fb.bottom;
          }
        }
        // (nothing shows outside the page - not tested for a turned box, measured unturned)
        const pr = pageEl.getBoundingClientRect();
        if (!turned.length) {
          clip.left = Math.max(clip.left, pr.left);
          clip.right = Math.min(clip.right, pr.right);
          clip.top = Math.max(clip.top, pr.top);
          clip.bottom = Math.min(clip.bottom, pr.bottom);
        }
        let shown = '', cut = '', hidden = '', offpage = 0, first = null;
        const walker = document.createTreeWalker(flow, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const host = n.parentElement;
          if (!host || host.closest('.op-wrap, .op-bullet, .op-obj, .op-empty')) continue;
          const para = host.closest('.op-para');
          const invisible = para && para.style.visibility === 'hidden';
          const text = n.data;
          for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (/\s|\u200B|­|⁠/.test(c)) continue;
            const ch = plain(c);
            let state;
            if (invisible) state = 'hidden';
            else {
              const r = document.createRange();
              r.setStart(n, i);
              r.setEnd(n, i + 1);
              const q = r.getClientRects()[0];
              if (!q || !q.height) state = 'hidden';
              else {
                const cx = (q.left + q.right) / 2;
                const f = inkOf(host, c);
                const top = q.top + f.top * q.height, bottom = Math.max(top + 0.5, q.top + f.bottom * q.height);
                const inside = Math.max(0, Math.min(bottom, clip.bottom) - Math.max(top, clip.top)) / (bottom - top);
                if (cx < clip.left || cx > clip.right || inside <= 0.02) state = 'hidden';
                else state = inside >= 0.98 ? 'shown' : 'cut';
                if (state !== 'hidden' && (bottom > pr.bottom + 0.5 || top < pr.top - 0.5 || cx < pr.left || cx > pr.right)) offpage++;
              }
            }
            if (first === null) first = state === 'shown';
            if (state === 'shown') shown += ch; else if (state === 'cut') cut += ch; else hidden += ch;
          }
        }
        for (const [e, t] of turned) e.style.transform = t;
        boxes.push({ page: p + 1, x: sh.x, y: sh.y, w: sh.w, h: sh.h, seq: sh.seq, story: sh.text.story, chain: sh.text.chain || 0, rot: sh.rotation || 0, shown, cut, hidden, offpage, first });
      }
    }
    log('SHOWN ' + JSON.stringify({ name: doc.name, boxes }));
  } catch (e) {
    log('ERROR ' + e + ' ' + e.stack);
  }
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  T.send({ cmd: 'quit' });
})();
