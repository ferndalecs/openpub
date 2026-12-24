// OpenPubPaste: text copied in another program (Word, a web page, Google Docs), with its
// formatting, as OpenPub paragraphs - and OpenPub paragraphs as HTML for other programs.
//
// The clipboard's HTML is never put into the page. It is read into a document of its own that
// is not shown (DOMParser: its scripts don't run, its pictures and style sheets aren't fetched),
// and only the things on a short list are taken from it:
//   words, line breaks and tabs; bold, italic, underline, strikethrough, superscript and
//   subscript; the size, colour and (when it is installed here) the font; highlighting;
//   links to web and e-mail addresses; left / centre / right / justified; bullets and numbers.
// Everything else - pictures, scripts, forms, positions, classes, ids - is left behind.
// (function () { 'use strict'; ... })() keeps its names to itself.
(function () {
  'use strict';

  const MAX_HTML = 4000000;   // characters of HTML read (more is pasted as plain text)
  const MAX_TEXT = 300000;    // characters of text taken
  const MAX_DEPTH = 150;
  const MAX_RULES = 3000;
  const MAX_MATCHES = 4000000; // elements x rules looked at for the source's style sheet

  // never looked into
  const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK', 'BASE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET',
    'NOSCRIPT', 'TEMPLATE', 'SVG', 'MATH', 'CANVAS', 'AUDIO', 'VIDEO', 'IMG', 'PICTURE', 'SOURCE', 'TRACK', 'MAP', 'AREA', 'INPUT', 'TEXTAREA',
    'SELECT', 'OPTION', 'BUTTON', 'DATALIST', 'PROGRESS', 'METER', 'DIALOG', 'SLOT']);
  // start a paragraph of their own
  const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER',
    'ASIDE', 'NAV', 'MAIN', 'ADDRESS', 'DT', 'DD', 'FIGURE', 'FIGCAPTION', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'UL', 'OL', 'DL', 'HR', 'CAPTION',
    'FIELDSET', 'FORM', 'DETAILS', 'SUMMARY', 'CENTER']);
  const HEADING = { H1: 24, H2: 18, H3: 14, H4: 12, H5: 11, H6: 10 };
  const SIZE_WORDS = { 'xx-small': 7, 'x-small': 7.5, small: 10, medium: 12, large: 13.5, 'x-large': 18, 'xx-large': 24, 'xxx-large': 36 };
  const FONT_SIZES = [0, 7.5, 10, 12, 13.5, 18, 24, 36]; // <font size="1..7">
  const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|fangsong|inherit|initial|unset|revert)$/i;
  const LINK_BLUE = '#0563c1';

  let canvas = null;
  /** A CSS colour as { hex: "#rrggbb", alpha } (null when it isn't a colour, or is see-through). */
  function colour(v) {
    v = String(v || '').trim();
    if (!v || v.length > 80 || /^(inherit|initial|unset|revert|currentcolor|transparent|windowtext|auto)$/i.test(v)) return null;
    if (/url\s*\(|var\s*\(|expression/i.test(v)) return null;
    try {
      if (!canvas) canvas = document.createElement('canvas').getContext('2d');
      canvas.fillStyle = '#010203';
      canvas.fillStyle = v;
      let s = String(canvas.fillStyle);
      if (s === '#010203' && !/^#?010203$/i.test(v.replace(/\s/g, ''))) return null; // (not understood)
      let alpha = 1;
      const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
      if (m) {
        alpha = m[4] == null ? 1 : +m[4];
        s = '#' + [m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, +n)).toString(16).padStart(2, '0')).join('');
      }
      if (!/^#[0-9a-f]{6}$/i.test(s) || alpha < 0.5) return null;
      return s.toLowerCase();
    } catch (e) {
      return null;
    }
  }
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const light = (hex) => { const [r, g, b] = rgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
  /** A highlighter's colour (bright and coloured), not a page's or a box's background. */
  function highlighter(hex) {
    const [r, g, b] = rgb(hex), mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    return mx >= 150 && (mx - mn) / (mx || 1) >= 0.3;
  }
  /** A font size in points from CSS (`parent`: the size it is relative to, in points). */
  function fontSize(v, parent) {
    v = String(v || '').trim().toLowerCase();
    if (!v) return null;
    let pt = null;
    if (v in SIZE_WORDS) pt = SIZE_WORDS[v];
    else if (v === 'larger') pt = (parent || 12) * 1.2;
    else if (v === 'smaller') pt = (parent || 12) / 1.2;
    else {
      const m = /^(-?[\d.]+)(pt|px|em|rem|%|pc|in|cm|mm)$/.exec(v);
      if (!m) return null;
      const n = +m[1];
      if (!isFinite(n) || n <= 0) return null;
      pt = { pt: n, px: n * 0.75, em: n * (parent || 12), rem: n * 12, '%': n / 100 * (parent || 12), pc: n * 12, in: n * 72, cm: n * 72 / 2.54, mm: n * 72 / 25.4 }[m[2]];
    }
    if (!isFinite(pt)) return null;
    return Math.max(4, Math.min(400, Math.round(pt * 2) / 2));
  }
  /** The first font of a CSS font-family that is installed here (its own spelling), else null. */
  function fontName(v, fonts) {
    if (!fonts) return null;
    for (let f of String(v || '').split(',')) {
      f = f.trim().replace(/^["']|["']$/g, '').trim();
      if (!f || f.length > 64 || GENERIC.test(f)) continue;
      const got = fonts.get(f.toLowerCase());
      if (got) return got;
    }
    return null;
  }
  /** A web or e-mail address that may be a link (else null). */
  function linkOf(v) {
    const u = String(v || '').trim();
    if (!/^(https?:\/\/|mailto:)\S+$/i.test(u) || /["<>^`|\\\s]/.test(u) || u.length > 2000) return null;
    return u;
  }

  /** The look a CSS declaration block asks for, added to `st` (the text look) and `pa` (the paragraph's). */
  function fromCss(css, st, pa, inline, opts) {
    if (!css) return;
    const w = css.fontWeight;
    if (w) {
      if (/^(bold|bolder)$/.test(w) || +w >= 600) st.bold = true;
      else if (/^(normal|lighter)$/.test(w) || (+w > 0 && +w < 600)) st.bold = false;
    }
    const fs = css.fontStyle;
    if (fs) st.italic = /italic|oblique/.test(fs);
    const td = (css.textDecorationLine || '') + ' ' + (css.textDecoration || '');
    if (/underline/.test(td)) st.underline = true;
    if (/line-through/.test(td)) st.strike = true;
    const va = css.verticalAlign;
    if (va === 'super') st.script = 1;
    else if (va === 'sub') st.script = 2;
    else if (va === 'baseline') st.script = 0;
    const size = fontSize(css.fontSize, st.size);
    if (size) st.size = size;
    const c = colour(css.color);
    if (c) st.color = c;
    const f = fontName(css.fontFamily, opts.fonts);
    if (f) st.font = f;
    if (inline) {
      const bg = colour(css.backgroundColor);
      if (bg && highlighter(bg)) st.highlight = bg;
    }
    const ta = css.textAlign;
    if (ta && pa) {
      const a = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', justify: 'justify' }[ta.replace(/^-webkit-/, '')];
      if (a) pa.align = a;
    }
    const ws = css.whiteSpace || css.whiteSpaceCollapse;
    if (ws) st.pre = /^(pre|pre-wrap|break-spaces|preserve)/.test(ws);
  }

  /** The rules of the source's own style sheets (Word keeps its styles there), in order. */
  function sheetRules(doc) {
    const out = [];
    let css = '';
    for (const s of doc.querySelectorAll('style')) css += '\n' + String(s.textContent || '').replace(/<!--|-->/g, '');
    if (!css.trim() || css.length > MAX_HTML || typeof CSSStyleSheet !== 'function') return out;
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css.replace(/@import[^;]*;/gi, ''));
      for (const r of sheet.cssRules) {
        if (r.type !== 1 || !r.selectorText) continue; // style rules only (not @page, @font-face, @media)
        out.push(r);
        if (out.length >= MAX_RULES) break;
      }
    } catch (e) { /* a sheet that can't be read is left out */ }
    return out;
  }

  /**
   * Reads clipboard HTML. `opts.fonts`: the fonts installed here (a list of names); without it
   * no font is taken. Returns { paras: [{ align?, list?: 'bullet'|'number', start?, runs: [{ text,
   * bold?, italic?, underline?, strike?, script?, size?, color?, font?, highlight?, link? }] }],
   * plain } - a run holds only what the source says about its look - or null when there is
   * nothing to take (the plain text is pasted then).
   */
  function fromHtml(html, opts) {
    const src = load(html, opts);
    return src && read(src, null);
  }
  /** The clipboard's HTML in a document of its own, with the source's style rules. */
  function load(html, opts) {
    opts = Object.assign({}, opts);
    html = String(html || '');
    if (!html.trim() || html.length > MAX_HTML) return null;
    if (Array.isArray(opts.fonts)) opts.fonts = new Map(opts.fonts.filter((n) => typeof n === 'string').map((n) => [n.toLowerCase(), n]));
    else opts.fonts = null;
    let doc;
    try { doc = new DOMParser().parseFromString(html, 'text/html'); } catch (e) { return null; }
    if (!doc || !doc.body) return null;
    const rules = sheetRules(doc);
    const useRules = rules.length && rules.length * doc.body.getElementsByTagName('*').length <= MAX_MATCHES;
    return { doc, rules, useRules, opts, marked: /<!--\s*StartFragment\s*-->/i.test(html) };
  }
  /** The paragraphs of a clip; or (`only`: { cell, st, pa, light }) of one cell of its table, which has the look
   * `st` and `pa` from the table and row round it. `light`: its words stand on a dark colour. */
  function read(src, only) {
    const { doc, rules, useRules, opts } = src;
    // only what lies between the clipboard's own markers, when it has them
    let inside = !!only || !src.marked;

    const paras = [];
    let para = null;     // the paragraph being filled
    let pending = null;  // the look of the paragraph the next words start
    let total = 0;
    let lastSpace = true;
    const start = (pa) => { pending = pa || {}; para = null; lastSpace = true; };
    const open = () => {
      if (para) return para;
      para = Object.assign({ runs: [] }, pending || {});
      pending = null;
      paras.push(para);
      return para;
    };
    const put = (text, st) => {
      if (!text || total >= MAX_TEXT) return;
      text = text.slice(0, MAX_TEXT - total);
      total += text.length;
      const p = open();
      const look = {};
      for (const k of ['bold', 'italic', 'underline', 'strike', 'script', 'size', 'color', 'font', 'highlight', 'link']) if (st[k] != null) look[k] = st[k];
      // (near-white words from a dark page would be lost on paper: they take the colour of the text they join)
      if (look.color && !look.highlight && !(only && only.light) && light(look.color) > 0.85) delete look.color;
      const last = p.runs[p.runs.length - 1];
      if (last && JSON.stringify(last.look) === JSON.stringify(look)) last.text += text;
      else p.runs.push({ text, look });
    };

    const walk = (node, st, pa, depth, cell) => {
      if (depth > MAX_DEPTH || total >= MAX_TEXT) return;
      for (const c of node.childNodes) {
        if (c.nodeType === 8) {
          if (/^\s*StartFragment\s*$/i.test(c.nodeValue)) inside = true;
          else if (/^\s*EndFragment\s*$/i.test(c.nodeValue)) inside = false;
          continue;
        }
        if (c.nodeType === 3) {
          if (!inside) continue;
          let t = c.nodeValue.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '');
          if (st.pre) {
            const lines = t.replace(/\r\n?/g, '\n').split('\n');
            lines.forEach((l, i) => { if (i) put('\n', st); put(l, st); });
            lastSpace = false;
          } else {
            t = t.replace(/[ \t\r\n\u00a0]+/g, ' ');
            if (lastSpace && t[0] === ' ') t = t.slice(1);
            if (!t) continue;
            put(t, st);
            lastSpace = t[t.length - 1] === ' ';
          }
          continue;
        }
        if (c.nodeType !== 1) continue;
        const tag = c.nodeName.toUpperCase();
        if (SKIP.has(tag) || tag.includes(':') && /^(O|V|W|X|ST1):/.test(tag) && tag !== 'O:P') continue;
        const raw = c.getAttribute('style') || '';
        // Word's own list markers ("·", "1.") stand in front of each list paragraph: left out
        if (/mso-list:\s*ignore/i.test(raw)) continue;
        const root = !!only && c === only.cell;
        const s2 = Object.assign({}, st), p2 = BLOCK.has(tag) || root ? Object.assign({}, pa) : null;
        if (tag === 'B' || tag === 'STRONG') s2.bold = true;
        else if (tag === 'I' || tag === 'EM' || tag === 'CITE' || tag === 'VAR' || tag === 'DFN') s2.italic = true;
        else if (tag === 'U' || tag === 'INS') s2.underline = true;
        else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') s2.strike = true;
        else if (tag === 'SUP') s2.script = 1;
        else if (tag === 'SUB') s2.script = 2;
        else if (tag === 'MARK') s2.highlight = '#ffff00';
        else if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || tag === 'TT' || tag === 'PRE') {
          const mono = fontName('Consolas, Courier New', opts.fonts);
          if (mono) s2.font = mono;
          if (tag === 'PRE') s2.pre = true;
        } else if (tag in HEADING) { s2.bold = true; s2.size = HEADING[tag]; }
        else if (tag === 'TH') s2.bold = true;
        else if (tag === 'CENTER') p2.align = 'center';
        else if (tag === 'A') {
          const u = linkOf(c.getAttribute('href'));
          if (u) { s2.link = u; s2.underline = true; s2.color = LINK_BLUE; }
        } else if (tag === 'FONT') {
          const fc = colour(c.getAttribute('color'));
          if (fc) s2.color = fc;
          const ff = fontName(c.getAttribute('face'), opts.fonts);
          if (ff) s2.font = ff;
          const n = parseInt(c.getAttribute('size'), 10);
          if (n >= 1 && n <= 7 && !/^[+-]/.test(String(c.getAttribute('size')).trim())) s2.size = FONT_SIZES[n];
        }
        const al = (c.getAttribute('align') || '').toLowerCase();
        if (p2 && /^(left|center|right|justify)$/.test(al)) p2.align = al;
        let hidden = c.hasAttribute('hidden');
        const inline = !p2 && tag !== 'TD' && tag !== 'TH' && tag !== 'BODY';
        if (useRules) {
          for (const r of rules) {
            let hit = false;
            try { hit = c.matches(r.selectorText); } catch (e) { /* a selector this browser can't read */ }
            if (!hit) continue;
            fromCss(r.style, s2, p2, inline, opts);
            if (r.style.display === 'none') hidden = true;
          }
        }
        if (c.style) {
          fromCss(c.style, s2, p2, inline, opts);
          if (c.style.display === 'none' || c.style.visibility === 'hidden') hidden = true;
        }
        if (/mso-highlight:/i.test(raw)) {
          const h = colour((/mso-highlight:\s*([^;]+)/i.exec(raw) || [])[1]);
          if (h) s2.highlight = h;
        }
        if (hidden) continue;
        if (tag === 'BR') { if (inside) { put('\n', s2); lastSpace = true; } continue; }
        if (tag === 'HR') continue;
        // lists
        if (tag === 'UL') { p2.list = 'bullet'; delete p2.start; }
        else if (tag === 'OL') {
          p2.list = 'number';
          const n = parseInt(c.getAttribute('start'), 10);
          p2.counter = { next: n > 1 && n < 32767 ? n : 1 };
        } else if (tag === 'LI') {
          if (!p2.list) p2.list = 'bullet';
          if (p2.list === 'number' && pa.counter) { if (pa.counter.next > 1 && !pa.counter.used) p2.start = pa.counter.next; pa.counter.used = true; }
        }
        // Word marks its list paragraphs in their style: "mso-list:l0 level1 lfo1"
        if (p2 && /mso-list:\s*l\d+/i.test(raw)) {
          let mark = '';
          for (const m of c.querySelectorAll('[style*="mso-list"]')) if (/mso-list:\s*ignore/i.test(m.getAttribute('style') || '')) { mark = m.textContent || ''; break; }
          p2.list = /^[\s\u00a0]*(\(?[0-9]+|\(?[a-zA-Z]{1,3})[.)]/.test(mark) ? 'number' : 'bullet';
        }
        if (cell || !p2) {
          // inside a line (or a table's cell, which is part of its row's line)
          if (p2 && inside && para && !lastSpace) { put(' ', s2); lastSpace = true; }
          if ((tag === 'TD' || tag === 'TH') && c.previousElementSibling && inside) { put('\t', s2); lastSpace = true; }
          walk(c, s2, pa, depth + 1, cell || tag === 'TD' || tag === 'TH');
          continue;
        }
        const own = tag === 'P' || tag === 'LI' || tag in HEADING || tag === 'TR' || tag === 'PRE' || tag === 'DT' || tag === 'DD' || tag === 'BLOCKQUOTE' || tag === 'CAPTION';
        const look = {};
        if (p2.align) look.align = p2.align;
        if (p2.list && tag !== 'UL' && tag !== 'OL') { look.list = p2.list; if (p2.start) look.start = p2.start; }
        const before = paras.length;
        if (inside || own) start(look);
        walk(c, s2, p2, depth + 1, tag === 'TR');
        // an empty paragraph is an empty line; other boxes with nothing in them are nothing
        if (own && inside && tag !== 'TR' && tag !== 'LI' && paras.length === before && pending) open();
        if (inside) start(pa && pa.align ? { align: pa.align } : {});
        if (tag === 'LI' && pa.list === 'number' && pa.counter) pa.counter.next++;
      }
    };
    try {
      start({});
      if (only) walk({ childNodes: [only.cell] }, only.st || {}, only.pa || {}, 0, false);
      else walk(doc.body, {}, {}, 0, false);
    } catch (e) {
      return null;
    }
    // (line breaks and spaces at the ends of paragraphs: the browser's, not the writer's)
    for (const p of paras) {
      delete p.counter;
      while (p.runs.length) {
        const r = p.runs[p.runs.length - 1];
        r.text = r.text.replace(/[ \n]+$/, '');
        if (r.text) break;
        p.runs.pop();
      }
    }
    while (paras.length && !paras[paras.length - 1].runs.length) paras.pop();
    while (paras.length && !paras[0].runs.length) paras.shift();
    if (!paras.length) return null;
    const plain = paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
    return { paras, plain };
  }

  /**
   * Cells copied in Excel, Google Sheets or Word (0.4.10): when a clip is one table and nothing
   * else, { rows, cols, widths: [points] | null, cells: [{ r0, r1, c0, c1, fill?, valign?, paras }] }; else
   * null. At most `most` = [rows, columns] are read (`cut`: there were more). A table inside
   * another, or words round it, is a web page's layout: that is pasted as words.
   */
  function tableOf(html, opts, most) {
    const src = load(html, opts);
    if (!src) return null;
    const { doc, rules, useRules } = src, all = doc.body.querySelectorAll('table');
    if (all.length !== 1) return null;
    const table = all[0], words = (e) => { const c = e.cloneNode(true); c.querySelectorAll('style, script, title, meta').forEach((x) => x.remove()); return c.textContent.replace(/[\s\u00a0]+/g, ''); };
    if (words(doc.body) !== words(table)) return null;
    /** What an element and the source's rules for it say. */
    const css = (el) => {
      const out = [];
      if (useRules) for (const r of rules) { try { if (el.matches(r.selectorText)) out.push(r.style); } catch (e) { /* not a selector for here */ } }
      if (el.style) out.push(el.style);
      return out;
    };
    const gone = (el) => css(el).some((c) => c.display === 'none');
    const back = (el, list) => { let v = colour(el.getAttribute('bgcolor')); for (const c of list) { const b = c.backgroundColor || c.background; if (b) v = colour(b); } return v; };
    const points = (el) => { const s = el.style && /^([\d.]+)(pt|px)$/.exec(el.style.width || ''), n = parseFloat(el.getAttribute('width')); return s ? +s[1] * (s[2] === 'px' ? 0.75 : 1) : n > 0 && !/%/.test(el.getAttribute('width')) ? n * 0.75 : 0; };
    // (the look round the cells: Excel says the font for the whole table)
    const st0 = {}, pa0 = {};
    for (const e of [doc.body, table]) for (const c of css(e)) fromCss(c, st0, null, false, src.opts);
    const taken = new Map(), cells = [], given = [];
    // (places are counted with the rows Excel has hidden or filtered out, which a merged cell can run
    // through; `seen` says which row of the pasted table each is. Word ends a table whose columns don't
    // line up with a row of no height that only says how wide they are)
    const seen = [], first = table.caption && !gone(table.caption) && words(table.caption) ? table.caption : null;
    let r = -1, shown = first ? 1 : 0, cols = 0, cut = false;
    for (const tr of table.rows) {
      const hidden = gone(tr) || (tr.getAttribute('height') === '0' && !words(tr));
      if (!hidden && shown >= most[0]) { cut = true; break; }
      r++;
      seen.push(hidden ? -1 : shown++);
      const st1 = Object.assign({}, st0), pa1 = Object.assign({}, pa0), look = css(tr), al = (tr.getAttribute('align') || '').toLowerCase();
      if (/^(left|center|right)$/.test(al)) pa1.align = al;
      for (const c of look) fromCss(c, st1, pa1, false, src.opts);
      const rowBack = back(tr, look);
      let c = 0;
      for (const td of tr.cells) {
        const own = css(td);
        if (own.some((x) => x.display === 'none')) continue;
        while (taken.has(r + ',' + c)) c++;
        if (c >= most[1]) { cut = cut || !hidden; break; }
        // (words that ran on over empty cells in Excel: those cells are still there)
        const ran = /mso-ignore:\s*colspan/i.test(td.getAttribute('style') || '');
        const wide = Math.max(1, Math.min(most[1] - c, td.colSpan || 1)), high = Math.max(1, Math.min(table.rows.length - r, td.rowSpan || 1));
        const fill = back(td, own) || rowBack, cell = { r0: r, r1: r + (ran ? 0 : high - 1), c0: c, c1: c + (ran ? 0 : wide - 1) };
        if (fill && fill !== '#ffffff') cell.fill = fill;
        let va = (td.getAttribute('valign') || tr.getAttribute('valign') || '').toLowerCase();
        for (const x of own) if (x.verticalAlign) va = x.verticalAlign;
        cell.valign = va === 'middle' || va === 'center' ? 'middle' : va === 'bottom' ? 'bottom' : 'top';
        const got = read(src, { cell: td, st: st1, pa: pa1, light: !!fill && light(fill) < 0.6 });
        cell.paras = got ? got.paras : [];
        // (Excel puts numbers on the right without saying so)
        if (/^x:num|\sx:num/i.test(td.outerHTML.slice(0, 400)) || (/xl\d+/.test(td.className) && td.getAttribute('align') === 'right')) for (const p of cell.paras) if (!p.align) p.align = 'right';
        cells.push(cell);
        const w = points(td);
        if (w && wide === 1 && !given[c]) given[c] = w;
        for (let i = 0; i < wide; i++) {
          if (ran && i) cells.push({ r0: r, r1: r, c0: c + i, c1: c + i, valign: 'top', paras: [], ...(cell.fill ? { fill: cell.fill } : {}) });
          for (let j = 0; j < (ran ? 1 : high); j++) taken.set((r + j) + ',' + (c + i), true);
        }
        c += wide;
        cols = Math.max(cols, c);
      }
    }
    // (a short row still has all its cells)
    for (let i = 0; i < seen.length; i++) if (seen[i] >= 0) for (let j = 0; j < cols; j++) if (!taken.has(i + ',' + j)) cells.push({ r0: i, r1: i, c0: j, c1: j, valign: 'top', paras: [], none: true });
    // the rows that are seen, of those each cell runs through
    for (let i = cells.length - 1; i >= 0; i--) {
      const x = cells[i], at = seen.slice(x.r0, x.r1 + 1).filter((v) => v >= 0);
      if (at.length) { x.r0 = at[0]; x.r1 = at[at.length - 1]; } else cells.splice(i, 1);
    }
    // the widths Excel's columns had
    let at = 0;
    for (const col of table.querySelectorAll('col')) { const n = Math.max(1, col.span || 1), w = points(col); for (let i = 0; i < n && at < cols; i++, at++) if (w) given[at] = w; }
    let widths = [];
    for (let i = 0; i < cols; i++) widths.push(given[i] || 0);
    if (!cells.some((x) => x.paras.length)) return null;
    // (columns at the right that only a wide cell reaches, as with "all 100 columns" on a web page, are
    // part of the last one)
    const last = Math.max(0, ...cells.filter((x) => !x.none).map((x) => x.c0));
    if (last < cols - 1) {
      const w = widths.slice(last);
      widths = widths.slice(0, last).concat(w.every((v) => v > 0) ? w.reduce((t, v) => t + v, 0) : w[0]);
      cols = last + 1;
    }
    for (let i = cells.length - 1; i >= 0; i--) { const x = cells[i]; delete x.none; if (x.c0 >= cols) cells.splice(i, 1); else x.c1 = Math.min(x.c1, cols - 1); }
    if (shown < 1 || cols < 2) return null; // (one column, or one cell: better as lines)
    // (a table's caption is its first row)
    if (first) { const got = read(src, { cell: first, st: st0, pa: Object.assign({ align: 'center' }, pa0) }); cells.unshift({ r0: 0, r1: 0, c0: 0, c1: cols - 1, valign: 'middle', paras: got ? got.paras : [] }); }
    return { rows: shown, cols, cut, widths: widths.every((w) => w > 2) ? widths : null, cells };
  }

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /** OpenPub paragraphs as HTML for other programs (Word keeps the look of text pasted from it). */
  function toHtml(paras) {
    const out = [];
    let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const p of paras) {
      const want = p.bullet ? (p.bullet.number != null ? 'ol' : 'ul') : null;
      if (want !== list) { close(); if (want) { out.push(`<${want}>`); list = want; } }
      let inner = '';
      for (const r of p.runs) {
        if (r.object || r.field || !r.text) continue;
        const css = [`font-family:'${String(r.font || 'Calibri').replace(/[^\w .-]/g, '')}'`, `font-size:${+r.size || 11}pt`];
        if (/^#[0-9a-f]{6}$/i.test(r.color || '')) css.push('color:' + r.color);
        if (r.bold) css.push('font-weight:bold');
        if (r.italic) css.push('font-style:italic');
        if (r.underline || r.strike) css.push('text-decoration:' + [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].join(' ').trim());
        if (r.script) css.push('vertical-align:' + (r.script === 1 ? 'super' : 'sub'));
        if (/^#[0-9a-f]{6}$/i.test(r.highlight || '')) css.push('background-color:' + r.highlight);
        let t = esc(r.text.replace(/\u00ad/g, '')).replace(/\n/g, '<br>').replace(/\t/g, '&#9;');
        t = `<span style="${css.join(';')}">${t}</span>`;
        const u = linkOf(r.link);
        inner += u ? `<a href="${esc(u)}">${t}</a>` : t;
      }
      const align = /^(center|right|justify)$/.test(p.align || '') ? 'text-align:' + p.align : '';
      out.push(list ? `<li${align ? ` style="${align}"` : ''}>${inner}</li>` : `<p style="margin:0${align ? ';' + align : ''}">${inner || '<br>'}</p>`);
    }
    close();
    return out.join('');
  }

  window.OpenPubPaste = { fromHtml, tableOf, toHtml, linkOf };
})();
