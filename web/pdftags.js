// What a PDF tells a screen reader (0.4.6). The PDF is made from the page's elements, and the
// browser writes their roles, names and order into it ("tags"). Only pages laid out for a PDF are
// marked, just before they are made: what is on the screen, and what is printed, stays as it was.
(function (root) {
  'use strict';
  const HEAD = { title: 1, heading: 2, subheading: 3 };
  /** A heading's level from its style's name, OpenPub's own or Publisher's ("Heading 2"); or 0. */
  function levelOf(style) {
    const s = String(style || '').trim().toLowerCase(), m = /^heading ([1-6])$/.exec(s);
    return m ? Math.min(6, +m[1] + 1) : HEAD[s] || 0;
  }

  /** The order somebody would read these boxes in ({x, y, w, h}; gives their places in the list):
      the page is cut in two at its widest empty band, across or down, and each part likewise. */
  function readingOrder(boxes) {
    const cut = (list) => {
      if (list.length < 2) return list;
      let best = null;
      for (const [at, size] of [['y', 'h'], ['x', 'w']]) {
        const l = [...list].sort((a, b) => boxes[a][at] - boxes[b][at] || a - b);
        let end = boxes[l[0]][at] + boxes[l[0]][size];
        for (let i = 1; i < l.length; i++) {
          const b = boxes[l[i]], gap = b[at] - end;
          // (boxes often touch, or lie a hair over one another)
          if (gap > -1.5 && (!best || gap > best.gap + 0.01)) best = { gap, one: l.slice(0, i), two: l.slice(i) };
          end = Math.max(end, b[at] + b[size]);
        }
      }
      if (best) return cut(best.one).concat(cut(best.two));
      return [...list].sort((a, b) => boxes[a].y - boxes[b].y || boxes[a].x - boxes[b].x || a - b);
    };
    return cut(boxes.map((_, i) => i));
  }

  const wordsOf = (e) => (e ? e.textContent.replace(/[\u200b\ufeff]/g, '').trim() : '');
  const artWords = (s) => String((s.wordart && s.wordart.text) || '').replace(/[\r\n\v]+/g, ' ').trim();
  const hide = (e) => e.setAttribute('aria-hidden', 'true');
  const name = (e, words) => { e.setAttribute('role', 'img'); e.setAttribute('aria-label', words); };

  /** Of a drawing in several pieces, one stands for it all and has its words. */
  function oneOf(e, words) {
    const all = [...e.querySelectorAll('svg, img')].filter((c) => { const b = c.getBoundingClientRect(); return b.width > 0 && b.height > 0 && !c.closest('[aria-hidden]:not(svg)'); });
    if (!all.length) return;
    for (const c of all) hide(c);
    all[0].removeAttribute('aria-hidden');
    name(all[0], words);
  }

  /** Marks everything in `box` (laid-out pages). `described(shape)`: it has words that say what it
      shows. */
  function tag(box, described) {
    let n = 0;
    const groups = [];
    for (const e of box.querySelectorAll('.op-shape')) {
      const s = e.opShape;
      if (!s) continue;
      const own = [...e.children], svgs = own.filter((c) => c.tagName.toLowerCase() === 'svg');
      const says = described(s) ? s.alt : '', only = s.alt === ''; // (only decoration)
      if (s.kind === 'group') {
        // (a described drawing is one thing; its parts are read only if they have words)
        // (its parts come after it in this list: they are marked then, and this again at the end)
        if (says && !wordsOf(e)) groups.push([e, says]);
        continue;
      }
      for (const c of e.querySelectorAll('svg')) hide(c);
      const img = e.querySelector(':scope > .op-pic img');
      if (img) {
        // (a picture nobody has described is still a picture: told, not passed over in silence)
        if (says) img.alt = says; else if (only) img.alt = ''; else img.removeAttribute('alt');
      } else if (s.wordart) {
        if (artWords(s) || says) oneOf(e, artWords(s) || says);
      } else if (says && svgs.length) oneOf(e, says);
      const t = e.querySelector(':scope > table.op-table');
      if (t) {
        t.setAttribute('role', 'table');
        if (says) t.setAttribute('aria-label', says);
        // (a first row all in bold is the headings)
        const first = t.rows[0] ? [...t.rows[0].cells].filter((c) => wordsOf(c)) : [];
        const bold = (c) => [...c.querySelectorAll('.op-para span')].filter((x) => !x.children.length && wordsOf(x)).every((x) => +getComputedStyle(x).fontWeight >= 600);
        if (t.rows.length > 1 && first.length && first.every(bold)) for (const c of first) c.setAttribute('role', 'columnheader');
      }
    }
    for (const [e, says] of groups) oneOf(e, says);
    for (const p of box.querySelectorAll('.op-para')) {
      if (!wordsOf(p) && !p.querySelector('img')) { hide(p); continue; }
      const level = levelOf(p.opStyle);
      p.setAttribute('role', level ? 'heading' : 'paragraph');
      if (level) p.setAttribute('aria-level', String(level));
      // (the browser passes on a paragraph's language, not that of words inside it: the one most
      // of its letters are in, for the right voice)
      const n = new Map();
      for (const x of p.querySelectorAll('[lang]')) if (x.lang !== 'x-none') n.set(x.lang, (n.get(x.lang) || 0) + wordsOf(x).length);
      const main = [...n].sort((a, b) => b[1] - a[1])[0];
      if (main) p.lang = main[0];
    }
    for (const a of box.querySelectorAll('a.op-printlink')) if (!wordsOf(a)) {
      const on = a.closest('.op-shape');
      a.setAttribute('aria-label', (on && on.title) || a.getAttribute('href'));
    }
    for (const pg of box.querySelectorAll('.op-page')) {
      const list = [...pg.children].filter((e) => e.opShape);
      if (list.length < 2) continue;
      for (const e of list) if (!e.id) e.id = 'op-tag-' + ++n;
      pg.setAttribute('role', 'group');
      pg.setAttribute('aria-owns', readingOrder(list.map((e) => e.opShape)).map((i) => list[i].id).join(' '));
    }
  }

  root.OpenPubTags = { tag, readingOrder, levelOf };
})(window);
