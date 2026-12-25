// OpenPub page renderer: turns the document model (see core/src/model.rs) into DOM.
// All model lengths are points; the page element is laid out in CSS pt and scaled by the caller.
(function () {
  'use strict';

  const SVG = 'http://www.w3.org/2000/svg';

  const CSS = `
.op-page { position: relative; background: #fff; overflow: hidden; font-kerning: normal; text-rendering: geometricPrecision; -webkit-font-smoothing: antialiased; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.op-page * { box-sizing: border-box; }
.op-shape { position: absolute; }
.op-svg { position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none; }
.op-look, .op-mirror { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.op-mirror, .op-glow { pointer-events: none; }
.op-mirror *, .op-glow * { pointer-events: none !important; }
.op-pic { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: hidden; }
.op-pic img { position: absolute; display: block; max-width: none; }
.op-text { position: absolute; left: 0; top: 0; width: 100%; height: 100%; overflow: hidden; display: flex; flex-direction: column; }
.op-flow { flex: none; width: 100%; }
.op-flow.op-under::before { content: ""; display: block; height: var(--op-under); }
.op-text.op-whole { overflow: visible; overflow-x: clip; }
/* (0.4.3) the flourishes of a stylistic set reach past the side of the box, as in Publisher */
.op-text.op-swash { overflow: visible; clip-path: inset(0 -40pt); }
.op-text.op-swash.op-whole { clip-path: none; }
.op-turn { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.op-flow.op-cut { height: var(--op-cut); overflow: visible; overflow-y: clip; }
.op-flow.op-cut.op-close { overflow: visible; clip-path: inset(-200pt -200pt 0 -200pt); }
.op-para { margin: 0; font-size: 0; line-height: 0; white-space: pre-wrap; overflow-wrap: break-word; word-break: normal; hyphens: manual; }
.op-split::after { content: '-'; }
.op-tab { display: inline-block; text-indent: 0; white-space: pre; }
.op-tab[data-lead]::before { content: attr(data-lead); display: block; text-align: right; padding-right: var(--op-lead-pad, 0); letter-spacing: var(--op-lead-ls, 0); overflow-x: clip; overflow-y: visible; text-decoration: none; }
.op-guide { white-space: nowrap; }
.op-guide::before { content: ""; display: inline-block; width: 0; height: var(--gh); vertical-align: var(--gv); }
.op-guide[data-guide]::after { content: attr(data-guide); position: absolute; left: var(--gx); top: var(--gy); font: normal normal normal var(--gs)/0 var(--gf); color: var(--gc); letter-spacing: var(--gl); white-space: pre; text-indent: 0; text-transform: none; font-variant: normal; font-feature-settings: normal; -webkit-text-stroke: 0; -webkit-text-fill-color: currentcolor; text-shadow: none; pointer-events: none; }
.op-obj { display: inline-block; position: relative; text-indent: 0; vertical-align: baseline; }
.op-wrap { margin: 0; padding: 0; }
.op-bullet { display: inline-block; text-indent: 0; white-space: pre; }
.op-table { position: absolute; left: 0; top: 0; border-collapse: collapse; table-layout: fixed; border-spacing: 0; }
.op-table td { padding: 0; overflow: hidden; }
.op-cell { width: 100%; }
/* (0.4.20) words on their side in a cell: laid out flat, and turned once that is done */
.op-table td.op-sided { position: relative; overflow: clip; }
.op-sided > .op-turn > .op-cell { box-sizing: border-box; width: 100%; height: 100%; display: flex; flex-direction: column; }
.op-cellroom { width: 0; }
.op-turn.op-asit { width: max-content !important; }
.op-turn.op-asit .op-para { hyphens: none; }
.op-table td.op-rich { position: relative; isolation: isolate; }
.op-cellbg { position: absolute; left: 0; top: 0; right: 0; bottom: 0; z-index: -1; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

  function ensureCss(doc) {
    if (doc.getElementById('op-css')) return;
    const st = doc.createElement('style');
    st.id = 'op-css';
    st.textContent = CSS;
    doc.head.appendChild(st);
  }

  const pt = (v) => (Math.round(v * 1000) / 1000) + 'pt';

  function el(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }
  function svgEl(tag, attrs) {
    const e = document.createElementNS(SVG, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  // ---- fonts -------------------------------------------------------------------------------

  // Height of a single-spaced line as a multiple of the font size, per font face.
  const naturalCache = new Map();
  let probe = null;
  function naturalLineHeight(font, bold, italic) {
    const key = font + '|' + (bold ? 'b' : '') + (italic ? 'i' : '');
    let v = naturalCache.get(key);
    if (v !== undefined) return v;
    if (!probe) {
      probe = el('div');
      probe.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;white-space:nowrap;line-height:normal;font-size:200px;padding:0;border:0;margin:0';
      document.body.appendChild(probe);
    }
    probe.style.fontFamily = fontFamily(font);
    probe.style.fontWeight = bold ? 'bold' : 'normal';
    probe.style.fontStyle = italic ? 'italic' : 'normal';
    probe.textContent = 'Hg';
    v = probe.getBoundingClientRect().height / 200;
    if (!(v > 0.5 && v < 4)) v = 1.2;
    naturalCache.set(key, v);
    return v;
  }

  const SYMBOL_FONTS = /^(symbol|wingdings|wingdings 2|wingdings 3|webdings)$/i;

  function fontFamily(name) {
    return '"' + String(name).replace(/"/g, '') + '", "Calibri", sans-serif';
  }

  /** Whether CSS finds a font by this family name: a sample is a different width in it than in
   * each generic font. */
  let fontTest = null;
  function familyResolves(name) {
    if (!fontTest) fontTest = document.createElement('canvas').getContext('2d');
    const sample = 'mmmmmmmmmmlliWQ@ 0123456789';
    const q = '"' + String(name).replace(/"/g, '') + '"';
    return ['monospace', 'serif', 'sans-serif'].some((base) => {
      fontTest.font = `72px ${base}`;
      const a = fontTest.measureText(sample).width;
      fontTest.font = `72px ${q}, ${base}`;
      return fontTest.measureText(sample).width !== a;
    });
  }

  /**
   * Installed fonts the browser can't find by the name a publication uses: Windows files "Gill
   * Sans Ultra Bold" and "Rockwell Extra Bold" under the families "Gill Sans" and "Rockwell",
   * and CSS looks fonts up by family, so they were drawn in Calibri (Cymru textbook p9). Each is
   * added under the publication's name from its full name (local()). Must be done before pages
   * are laid out (text is measured as it is drawn). `names`: the fonts to check - by default
   * those of `doc` the program found installed (doc.fonts). Resolves to the names added.
   */
  const aliased = new Map();
  function prepareFonts(doc, names) {
    const list = names || Object.keys((doc && doc.fonts) || {});
    const jobs = [];
    for (const n of list) {
      if (typeof n !== 'string' || !n.trim()) continue;
      if (!aliased.has(n)) {
        aliased.set(n, (async () => {
          if (typeof FontFace === 'undefined' || !document.fonts || familyResolves(n)) return null;
          try {
            const face = new FontFace(n.replace(/"/g, ''), `local("${n.replace(/"/g, '')}")`);
            await face.load();
            document.fonts.add(face);
            // (anything measured in the stand-in font is measured again)
            for (const c of [naturalCache, cssCache, strokeSeen]) for (const k of [...c.keys()]) if (k.startsWith(n + '|')) c.delete(k);
            return n;
          } catch (e) {
            return null; // not installed under that full name either
          }
        })());
      }
      jobs.push(aliased.get(n));
    }
    return Promise.all(jobs).then((r) => r.filter(Boolean));
  }

  // ---- text --------------------------------------------------------------------------------

  // Vertical metrics of the document's fonts (Document.fonts), set by renderPage. Publisher
  // spaces lines with them; browsers use other tables of the same fonts.
  let FONTS = {};
  // the page being rendered's picture URLs (opts.imageUrl), for fills painted in SVG
  let IMAGE_URL = null;

  // The ascent and descent the browser lays text out with (measured in the page: canvas
  // metrics don't always agree with CSS layout). With `size` (points), as it lays out text of
  // that size: the browser rounds a font's ascent and descent to whole pixels, so at 14pt bold
  // Century Gothic is 23px tall and regular 22px, and their boxes stand half a point out of step
  // unless each is placed by its own rounded numbers (Year 7 booklet p18).
  const cssCache = new Map();
  function cssMetrics(font, bold, italic, size) {
    const px = size > 0 ? size * 96 / 72 : 100;
    const key = font + '|' + (bold ? 'b' : '') + (italic ? 'i' : '') + (size > 0 ? '|' + size : '');
    let v = cssCache.get(key);
    if (v) return v;
    const box = el('div');
    box.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;white-space:nowrap;line-height:normal;font-size:' + px + 'px;padding:0;margin:0;border:0';
    const span = el('span');
    span.style.fontFamily = fontFamily(font);
    span.style.fontWeight = bold ? 'bold' : 'normal';
    span.style.fontStyle = italic ? 'italic' : 'normal';
    span.textContent = 'Hg';
    const mark = el('span');
    mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    span.appendChild(mark);
    box.appendChild(span);
    (document.body || document.documentElement).appendChild(box);
    const r = span.getBoundingClientRect(), b = mark.getBoundingClientRect();
    box.remove();
    const asc = (b.top - r.top) / px, desc = (r.bottom - b.top) / px;
    v = asc > 0.3 && asc < 3 && desc > 0 && desc < 2 ? { asc, desc } : { asc: 0.9, desc: 0.22 };
    cssCache.set(key, v);
    return v;
  }

  /** Height of a single-spaced line in Publisher, as a multiple of the font size. */
  function lineEm(font, bold, italic) {
    const f = FONTS[font];
    return f ? f.ascent + f.descent + f.gap : naturalLineHeight(font, bold, italic);
  }

  const faceKey = (run) => run.font + '|' + (run.bold ? 'b' : '') + (run.italic ? 'i' : '') + '|' + run.size;

  /** The baseline below the top of its line, as Publisher has it: the ascent plus most of the line
   * gap, extra line spacing going underneath. With "exactly" spacing it goes above instead, and
   * a line tighter than single has everything closer in proportion (tools/makeprobe20.vbs: 12pt
   * Calibri, exactly 10, 16 and 30pt). */
  function pubBaseline(run, para, single, lh, bm) {
    const f = FONTS[run.font];
    const base = f ? (f.ascent + 0.85 * f.gap) * run.size : (single - (bm.asc + bm.desc) * run.size) / 2 + bm.asc * run.size;
    if (!para.spacing_exact || !(single > 0)) return base;
    return lh >= single ? base + lh - single : base * lh / single;
  }

  /** The run a paragraph's other runs are lined up with (styleRun): how it is placed, and how
   * far the browser's rounded numbers for its size put its box from where that says. */
  function lineRef(run, para) {
    const em = lineEm(run.font, run.bold, run.italic);
    const lh = para.spacing_exact ? para.spacing : para.spacing * em * run.size;
    const bm = cssMetrics(run.font, run.bold, run.italic);
    const cssBase = (lh - (bm.asc + bm.desc) * run.size) / 2 + bm.asc * run.size;
    const pubBase = pubBaseline(run, para, em * run.size, lh, bm);
    const x = cssMetrics(run.font, run.bold, run.italic, run.size);
    const real = (lh - (x.asc + x.desc) * run.size) / 2 + x.asc * run.size;
    return { key: faceKey(run), shift: pubBase - cssBase, e: real - cssBase, pub: pubBase, top: cssBase, dAsc: (bm.asc - x.asc) * run.size };
  }

  // Publisher's kinds of underline (by Word's names: core/src/model.rs Run::underline_style) as
  // [CSS line style, thickness in ems (0: the font's own)]. CSS has no dot-dash lines and
  // can't leave the spaces between words out ("words"): those are drawn dashed, and whole.
  const UNDERLINES = {
    words: ['solid', 0], double: ['double', 0], thick: ['solid', 0.12], dotted: ['dotted', 0], dottedHeavy: ['dotted', 0.11],
    dash: ['dashed', 0], dashedHeavy: ['dashed', 0.11], dashLong: ['dashed', 0], dashLongHeavy: ['dashed', 0.11],
    dotDash: ['dashed', 0], dashDotHeavy: ['dashed', 0.11], dotDotDash: ['dotted', 0], dashDotDotHeavy: ['dotted', 0.11],
    // (a thin line keeps the waves as small as Publisher's)
    wave: ['wavy', 0.035], wavyHeavy: ['wavy', 0.06], wavyDouble: ['wavy', 0.035],
  };

  /** The space after each letter of a run, in points: letter spacing and kerning. */
  function letterGap(run) {
    let ls = run.kerning || 0;
    if (run.tracking && run.tracking !== 1 && run.text) {
      const chars = [...run.text].length;
      // (a hair tighter: Publisher's own character widths are rounded, and lines it just fits
      // must fit here too)
      // (a share of the font's average width, the same after every letter, in whole 600ths of an
      // inch: 0.4.2, measured on tight and loose Rockwell and Calibri)
      const avg = FONTS[run.font] && FONTS[run.font].avg;
      if (avg) ls += Math.round((run.tracking - 1) * avg * run.size * 600 / 72) * 72 / 600;
      else if (chars) ls += (run.tracking - 1) * textWidth(run, run.text) / chars - 0.03;
    }
    return ls;
  }
  /** How wide some of a run's words are drawn: in its capitals, with its letter spacing. */
  function shownWidth(run, text) {
    let t = text, w;
    if (run.caps) { t = text.toUpperCase(); w = textWidth(run, t); if (run.caps === 1) w = Math.max(textWidth(run, text), w * 0.85); } else w = textWidth(run, t);
    w = w * (run.scale > 0 ? run.scale : 1) + letterGap(run) * [...t].length;
    return run.script === 1 || run.script === 2 ? w * 0.65 : w;
  }
  function styleRun(span, run, para, ref) {
    const s = span.style;
    s.fontFamily = fontFamily(run.font);
    s.fontSize = pt(run.size);
    if (run.bold) s.fontWeight = 'bold';
    if (run.italic) s.fontStyle = 'italic';
    if (run.underline || run.strike) s.textDecoration = (run.underline ? 'underline' : '') + (run.strike ? ' line-through' : '');
    // the kind of underline (0.3.57): the nearest CSS has. (Not with a line through the text as
    // well: CSS gives both lines one style.)
    const ul = run.underline && !run.strike && Object.prototype.hasOwnProperty.call(UNDERLINES, run.underline_style || '') ? UNDERLINES[run.underline_style] : null;
    if (ul) {
      if (ul[0] !== 'solid') s.textDecorationStyle = ul[0];
      if (ul[1]) s.textDecorationThickness = ul[1] + 'em';
    }
    // text effects as Publisher draws them: hollow letters; or slightly heavier letters with a
    // soft edge (emboss to the lower right, engrave to the upper left)
    if (run.effect === 1) {
      s.webkitTextStroke = `${pt(run.size * 0.045)} ${run.color || '#000000'}`;
      s.webkitTextFillColor = 'transparent';
    } else if (run.effect === 2 || run.effect === 3) {
      const d = pt(run.size * 0.03 * (run.effect === 2 ? 1 : -1));
      s.webkitTextStroke = `${pt(run.size * 0.02)} ${run.color || '#000000'}`;
      s.textShadow = `${d} ${d} ${pt(run.size * 0.03)} rgba(0,0,0,.4)`;
    }
    else if (run.effect === 4) {
      // (0.4.3) a soft shadow to the lower right
      const d = pt(run.size * 0.055);
      s.textShadow = `${d} ${d} ${pt(run.size * 0.08)} rgba(0,0,0,.45)`;
    }
    const feat = featureCss(run.letters);
    if (feat) s.fontFeatureSettings = feat;
    if (run.caps === 1) s.fontVariantCaps = 'small-caps';
    if (run.caps === 2) s.textTransform = 'uppercase';
    s.color = run.color;
    if (HEX6.test(run.highlight || '')) s.backgroundColor = run.highlight; // highlighting (0.3.51)
    // the words' language (0.3.53), for screen readers - and for spelling: words in a language
    // Windows isn't set up to check here would all be underlined as misspelt English
    const tag = langTag(run.lang);
    if (tag) {
      span.lang = tag;
      if (!spellChecked(tag)) span.spellcheck = false;
    }
    // linked words (0.3.51): Ctrl+click opens the address; printing makes them real links (app.js)
    const link = runLink(run);
    if (link) { span.opLink = link; span.title = linkTitle(link); }
    const em = lineEm(run.font, run.bold, run.italic);
    const lh = para.spacing_exact ? para.spacing : para.spacing * em * run.size;
    s.lineHeight = pt(lh);
    // CSS centres the font's ascent+descent in the line; Publisher puts the baseline a fixed
    // distance from the top of the line (ascent plus most of the line gap) and any extra line
    // spacing underneath. Move the text to where Publisher has it.
    const bm = cssMetrics(run.font, run.bold, run.italic);
    const cssBase = (lh - (bm.asc + bm.desc) * run.size) / 2 + bm.asc * run.size;
    const single = em * run.size;
    const pubBase = pubBaseline(run, para, single, lh, bm);
    const shift = pubBase - cssBase;
    if (Math.abs(shift) > 0.01) { s.position = 'relative'; s.top = pt(shift); }
    // where a line has to end to fit a frame, below the bottom of the letters' box: a single line
    // from the top of the line (the extra spacing of a last line may fall outside the frame)
    span.opBelow = single - (lh + (bm.asc + bm.desc) * run.size) / 2 - shift;
    // for finding the lines again after layout (snapWraps): the CSS baseline below the top of
    // the letters' box, and the line this run asks for (height, baseline below its top)
    span.opLine = { base: bm.asc * run.size - shift, lh, top: cssBase, shift, single };
    // One baseline for a line. A run in another face or size than the paragraph's reference run
    // (`ref`, renderPara) would stand on a baseline of its own: each is moved by its own amount,
    // and the browser places each box by the font's ascent and descent rounded to whole pixels
    // at that size (at 14pt bold Century Gothic is 23px tall, regular 22px). The boxes, out of
    // step, also made the line taller than Publisher's (Year 7 booklet p18: 27.1pt for a 26.5pt
    // line). Such a run's box is raised to where the reference run's box says the line is, and
    // its letters put on the reference run's baseline. (Kept within its box: the paragraph's
    // zero-height strut stays on the common baseline. The reference run, and so every paragraph
    // in one face and size, is placed as before.)
    if (ref && !run.script && ref.key !== faceKey(run)) {
      const x = cssMetrics(run.font, run.bold, run.italic, run.size);
      const real = (lh - (x.asc + x.desc) * run.size) / 2 + x.asc * run.size;
      const d = Math.max(-real, Math.min(lh - real, shift - ref.shift - (real - cssBase - ref.e)));
      s.verticalAlign = pt(d);
      s.position = 'relative';
      s.top = pt(ref.shift + d);
      span.opBelow = single - pubBase - x.desc * run.size;
      span.opLine = { base: x.asc * run.size - ref.shift + ref.dAsc, lh, top: ref.top + pubBase - ref.pub, shift: ref.shift, single };
    }
    // character spacing: tracking is a share of the characters' width (of this run's average
    // where the font doesn't give its own); kerning adds points
    if (!kerned(run)) s.fontKerning = 'none';
    const ls = letterGap(run);
    if (ls) s.letterSpacing = pt(ls);
    if (run.script === 1 || run.script === 2) {
      // raised or lowered by what the font says (its OS/2 table), from the baseline the words
      // beside it stand on; the line is no taller for it (0.4.2, tools/makeprobe33.vbs)
      const f = FONTS[run.font] || {}, up = run.script === 1;
      const off = run.size * (up ? f.sup || 0.35 : f.sub || 0.14);
      s.fontSize = pt(run.size * 0.65);
      s.verticalAlign = 'baseline';
      s.lineHeight = pt(Math.max(0.1, lh - Math.max(0, bm.asc - bm.desc) * 0.35 * run.size));
      s.position = 'relative';
      s.top = pt((ref ? ref.shift : shift) + (up ? -off : off));
      span.opLine = null;
    }
  }

  /** Text with its characters made wider or narrower (Publisher's character scaling): CSS can't
   * do that in a line of text, so each word is a box drawn stretched, taking the space it takes
   * stretched; the spaces between words stretch too. (Such words aren't hyphenated.) */
  function scaledText(span, text, run) {
    const k = Math.max(0.05, Math.min(6, run.scale));
    const ls = parseFloat(span.style.letterSpacing) || 0;
    span.style.wordSpacing = pt((k - 1) * textWidth(run, ' '));
    for (const tok of text.split(/(\s+)/)) {
      if (!tok) continue;
      if (/^\s+$/.test(tok)) { span.appendChild(document.createTextNode(tok)); continue; }
      const w = el('span', 'op-sc');
      w.textContent = tok;
      const natural = textWidth(run, tok) + ls * [...tok].length;
      w.style.cssText = `display:inline-block;transform:scaleX(${k});transform-origin:0 0;margin-right:${pt((k - 1) * natural)}`;
      span.appendChild(w);
    }
  }

  /** Whether a run's pairs of letters are kerned: from 14 pt up in Publisher, unless the text says
   * otherwise (0.3.89: measured in the PDF it made of a test page, and in its newsletters'). */
  const kerned = (run) => !(run.size < (run.kern_from || 14));

  /** Width of text in a run's font, in points. */
  let widthCanvas = null;
  function textWidth(run, text) {
    if (featureCss(run.letters)) return shapedWidth(run, text);
    if (!widthCanvas) widthCanvas = document.createElement('canvas').getContext('2d');
    widthCanvas.font = `${run.italic ? 'italic ' : ''}${run.bold ? 'bold ' : ''}100px ${fontFamily(run.font)}`;
    widthCanvas.fontKerning = kerned(run) ? 'normal' : 'none';
    return widthCanvas.measureText(symbolText(text, run.font)).width * run.size / 100;
  }

  // ---- letter shapes (0.4.3) -------------------------------------------------------------------
  // `letters`: which of the font's own shapes a run asks for (core/src/model.rs LETTERS).
  const LETTERS = ['-liga', 'dlig', 'hlig', '-calt', 'lnum', 'onum', 'pnum', 'tnum', 'swsh', 'salt'];
  for (let i = 1; i <= 20; i++) LETTERS.push('ss' + String(i).padStart(2, '0'));
  /** The known names in a run's `letters`, in their order. */
  const lettersOf = (v) => { const on = typeof v === 'string' ? v.split(',') : []; return LETTERS.filter((t) => on.includes(t)); };
  function featureCss(v) {
    if (!v) return '';
    return lettersOf(v).map((t) => (t === '-liga' ? '"liga" 0,"clig" 0' : t[0] === '-' ? `"${t.slice(1)}" 0` : `"${t}" 1`)).join(',');
  }
  /** Width of text in chosen letter shapes: a canvas can't draw them, so it is laid out unseen. */
  const shapedCache = new Map();
  function shapedWidth(run, text) {
    const key = JSON.stringify([run.font, !!run.bold, !!run.italic, kerned(run), run.letters, text]);
    let w = shapedCache.get(key);
    if (w == null) {
      const s = el('span');
      s.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;white-space:pre;font-size:100px';
      s.style.fontFamily = fontFamily(run.font);
      if (run.bold) s.style.fontWeight = 'bold';
      if (run.italic) s.style.fontStyle = 'italic';
      if (!kerned(run)) s.style.fontKerning = 'none';
      s.style.fontFeatureSettings = featureCss(run.letters);
      s.textContent = symbolText(text, run.font);
      (document.body || document.documentElement).appendChild(s);
      w = s.getBoundingClientRect().width;
      s.remove();
      if (shapedCache.size > 5000) shapedCache.clear();
      shapedCache.set(key, w);
    }
    return w * run.size / 100;
  }

  // ---- small text above words (0.4.3) ----------------------------------------------------------
  // Publisher's phonetic guide, as measured in the PDF of tools/makeprobe35.vbs: its baseline is
  // `raise` plus the words' size above theirs; it makes the line that much taller (and the
  // spacing of the line under it with it); the narrower of the two is lined up in the wider.
  const guideKey = (run) => (run && run.guide && run.guide.text ? JSON.stringify(run.guide) : '');
  /** Draws the guide of a run over its words. `group`: the runs that share it (this is the first). */
  function addGuide(spans, group, para) {
    const span = spans[0], run = group[0], g = run.guide, s = span.style;
    const size = Math.max(1, Math.min(200, g.size || run.size / 2)), look = { font: g.font || run.font, size };
    const spaced = (r) => textWidth(r, r.text) + (parseFloat(spans[group.indexOf(r)].style.letterSpacing) || 0) * [...r.text].length;
    const w = group.reduce((a, r) => a + spaced(r), 0), gw = textWidth(look, g.text);
    const letters = [...g.text].length, last = spans[spans.length - 1];
    let x = 0, ls = 0;
    if (gw <= w) {
      const room = w - gw;
      if (g.align === 1 && letters > 1) ls = room / (letters - 1);
      else if (g.align === 2) { ls = room / letters; x = ls / 2; }
      else x = g.align === 4 ? 0 : g.align === 5 ? room : room / 2;
    } else {
      const room = gw - w, count = group.reduce((a, r) => a + [...r.text].length, 0);
      let before = room / 2, after = room / 2;
      if (g.align === 4) { before = 0; after = room; } else if (g.align === 5) { before = room; after = 0; }
      else if ((g.align === 1 && count > 1) || g.align === 2) {
        const each = room / (g.align === 1 ? count - 1 : count);
        for (const e of spans) e.style.letterSpacing = pt((parseFloat(e.style.letterSpacing) || 0) + each);
        before = g.align === 1 ? 0 : each / 2;
        after = g.align === 1 ? -each : -each / 2;
      }
      if (before) s.paddingLeft = pt(before);
      if (after) last.style.marginRight = pt(after);
    }
    for (const e of spans) e.style.whiteSpace = 'nowrap';
    span.classList.add('op-guide');
    s.position = 'relative';
    const up = (g.raise || 0) + run.size;
    const box = cssMetrics(run.font, run.bold, run.italic, run.size), gm = cssMetrics(look.font, false, false, size);
    span.dataset.guide = g.text;
    const v = (name, value) => s.setProperty(name, value);
    v('--gs', pt(size)); v('--gf', fontFamily(look.font)); v('--gc', HEX6.test(g.color || '') ? g.color : run.color || '#000000');
    v('--gx', pt(x)); v('--gl', pt(ls)); v('--gy', pt(box.asc * run.size - up - (gm.asc - gm.desc) / 2 * size));
    // the room it takes: a box of no width from above the guide down to the end of the line
    const o = span.opLine;
    let h = 0, below = 0;
    if (o && !para.spacing_exact) {
      const top = up + pubBaseline(look, { spacing: 1 }, lineEm(look.font) * size, lineEm(look.font) * size, cssMetrics(look.font));
      const more = top - (o.top + o.shift);
      if (more > 0) { h = top - o.shift; below = o.lh - o.top + more * Math.max(0, (para.spacing || 1) - 1); }
    }
    v('--gh', pt(h + below)); v('--gv', pt(-below));
  }

  // Symbol-encoded fonts keep their glyphs in the private use area.
  function symbolText(text, font) {
    if (!SYMBOL_FONTS.test(font)) return text;
    let out = '';
    for (const ch of text) {
      const c = ch.codePointAt(0);
      out += c >= 0x20 && c <= 0xff ? String.fromCodePoint(0xf000 + c) : ch;
    }
    return out;
  }

  // Publisher hyphenates automatically: mark where words may break.
  // Words joined by a slash ("weights/quantities") aren't hyphenated in Publisher: the line
  // breaks after the slash instead, which the browser needs an invisible break point for
  // (Year 7 p12, Cymru p62). Text read back from the page drops the mark, as it does soft hyphens.
  const SLASHED = /[A-Za-zÀ-ɏ]+(?:\/[A-Za-zÀ-ɏ]+)+/g;
  function hyphenate(text, font, plain) {
    if (SYMBOL_FONTS.test(font)) return text;
    const words = (t) => (plain || !window.OpenPubHyphenate || !t ? t : window.OpenPubHyphenate(t));
    if (text.indexOf('/') < 0) return words(text);
    let out = '', at = 0;
    SLASHED.lastIndex = 0;
    for (let m = SLASHED.exec(text); m; m = SLASHED.exec(text)) {
      out += words(text.slice(at, m.index)) + m[0].replace(/\//g, '/​');
      at = m.index + m[0].length;
    }
    return out + words(text.slice(at));
  }

  // Editing support: formatting is kept on the elements so edited text can be read back.
  const HEX6 = /^#[0-9a-f]{6}$/i;
  // Windows' language numbers (a run's `lang`) as the web's language tags
  const LANG_TAGS = { 0x452: 'cy-GB', 0x809: 'en-GB', 0x409: 'en-US', 0x40c: 'fr-FR', 0xc0a: 'es-ES', 0x40a: 'es-ES', 0x407: 'de-DE', 0x410: 'it-IT', 0x413: 'nl-NL', 0x816: 'pt-PT', 0x416: 'pt-BR', 0x415: 'pl-PL', 0x418: 'ro-RO', 0x422: 'uk-UA', 0x83c: 'ga-IE', 0x491: 'gd-GB' };
  const LANG_PRIMARY = { 0x09: 'en', 0x52: 'cy', 0x0c: 'fr', 0x0a: 'es', 0x07: 'de', 0x10: 'it', 0x13: 'nl', 0x16: 'pt', 0x15: 'pl', 0x3c: 'ga', 0x91: 'gd', 0x19: 'ru', 0x1f: 'tr', 0x01: 'ar', 0x20: 'ur', 0x45: 'bn', 0x46: 'pa', 0x04: 'zh', 0x11: 'ja', 0x12: 'ko', 0x1d: 'sv', 0x06: 'da', 0x14: 'nb', 0x0b: 'fi', 0x08: 'el', 0x0d: 'he', 0x39: 'hi', 0x18: 'ro', 0x0e: 'hu', 0x05: 'cs', 0x1b: 'sk', 0x22: 'uk', 0x02: 'bg', 0x41: 'sw', 0x36: 'af', 0x77: 'so' };
  /** The language tag for a run's language number ('' when it has none, or one not known). */
  function langTag(lcid) {
    return lcid ? LANG_TAGS[lcid] || LANG_PRIMARY[lcid & 0x3ff] || '' : '';
  }
  /** Whether Windows (and so the spelling checker here) is set up for this language: English
   * always is; others when they are among the person's preferred languages. */
  function spellChecked(tag) {
    const p = String(tag).toLowerCase().split('-')[0];
    if (!p || p === 'en') return true;
    const list = (typeof navigator !== 'undefined' && (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language])) || [];
    return list.some((l) => String(l || '').toLowerCase().split('-')[0] === p);
  }
  /** A run's link when it is a web or e-mail address (the only kinds that are followed). */
  // (a web or e-mail address - or a page of the publication: "page:<id>" (0.3.64), or the first,
  // last, next or previous one (0.3.96))
  const LINK_PAGES = { first: 'the first page', last: 'the last page', next: 'the next page', back: 'the page before' };
  const linkTitle = (link) => {
    const to = /^page:(.*)$/.exec(link);
    return to ? 'Ctrl+click to go to ' + (LINK_PAGES[to[1]] || 'the page this links to') : 'Ctrl+click to open ' + link;
  };
  const runLink = (run) => (typeof run.link === 'string' && (/^(https?:\/\/|mailto:)[^\s"<>]+$/i.test(run.link) || /^page:(\d{1,9}|first|last|next|back)$/.test(run.link)) && run.link.length <= 2000 ? run.link : null);
  function runKey(run) {
    return JSON.stringify({ font: run.font, size: run.size, bold: !!run.bold, italic: !!run.italic, underline: !!run.underline, color: run.color, script: run.script || 0, strike: !!run.strike, effect: run.effect || 0, caps: run.caps || 0, tracking: run.tracking || 0, kerning: run.kerning || 0, kern_from: run.kern_from || 0, scale: run.scale || 0, lang: run.lang || 0, sc: run.sc || '', highlight: HEX6.test(run.highlight || '') ? run.highlight : '', link: run.link || '', underline_style: run.underline && run.underline_style ? run.underline_style : '', letters: lettersOf(run.letters).join(','), guide: guideKey(run) ? run.guide : undefined });
  }
  function paraKey(p) {
    const o = Object.assign({}, p);
    delete o.runs;
    return JSON.stringify(o);
  }

  /** The drop cap of a paragraph (0.3.79): { runs: the large letters, rest: the runs after them,
   * size, base (its baseline), width, lines, lh, single }; null when it has none, or nothing to
   * make large. Measured on Publisher's own PDFs (tools/makeprobe19.vbs, makeprobe20.vbs): the
   * letters' ink - down to the baseline, or to the end of a tail - fills the space from just
   * under the paragraph's top to the baseline of the last line, whatever the font; the words
   * start 1pt after the letters. */
  let dropCanvas = null;
  function dropCap(p) {
    const dc = p.drop;
    if (!dc || p.bullet || !(dc.lines >= 2 && dc.lines <= 30)) return null;
    let want = Math.max(1, Math.min(60, dc.letters || 1));
    const runs = [], rest = [];
    for (const r of p.runs) {
      if (want <= 0 || r.object || r.field) { want = 0; rest.push(r); continue; }
      const chars = [...r.text];
      let n = 0;
      while (n < chars.length && want > 0 && !/[\t\n]/.test(chars[n])) { n++; if (chars[n - 1] !== '\u00ad') want--; }
      const head = chars.slice(0, n).join('');
      if (head) runs.push(Object.assign({}, r, { text: head }));
      if (n < chars.length) { want = 0; rest.push(Object.assign({}, r, { text: chars.slice(n).join('') })); }
    }
    if (!runs.some((r) => /\S/.test(r.text))) return null;
    const body = rest.find((r) => !r.object && /\S/.test(r.text || '')) || runs[0];
    const single = lineEm(body.font, body.bold, body.italic) * body.size;
    const lh = p.spacing_exact ? p.spacing : p.spacing * single;
    const base = (dc.lines - 1) * lh + pubBaseline(body, p, single, lh, cssMetrics(body.font, body.bold, body.italic));
    const looks = runs.map((r) => Object.assign({}, r, {
      font: dc.font || r.font, bold: dc.bold != null ? !!dc.bold : !!r.bold, italic: dc.italic != null ? !!dc.italic : !!r.italic,
      color: HEX6.test(dc.color || '') ? dc.color : r.color, guide: null, script: 0, tracking: 0, kerning: 0, scale: 0, highlight: null, underline: false,
    }));
    if (!dropCanvas) dropCanvas = document.createElement('canvas').getContext('2d');
    let up = 0, down = 0;
    for (const r of looks) {
      dropCanvas.font = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}1000px ${fontFamily(r.font)}`;
      const m = dropCanvas.measureText(symbolText(r.text, r.font));
      up = Math.max(up, m.actualBoundingBoxAscent / 1000);
      down = Math.max(down, m.actualBoundingBoxDescent / 1000);
    }
    const size = Math.min(1000, (base - 0.4) / Math.max(0.15, up + down));
    for (const r of looks) r.size = size;
    return {
      runs: looks, text: runs, rest, size, base: base - down * size, lines: dc.lines, up: Math.min(dc.up || 0, dc.lines - 1), lh, single,
      width: looks.reduce((w, r) => w + textWidth(r, r.text), 0) + 1,
      near: !!dc.near && (p.align === 'center' || p.align === 'right'),
    };
  }

  /** A paragraph of nothing but words from a list (and signs and spaces between them) with none
   * of them there: `value(name)` is what the list has, undefined when it has no such column. */
  function emptyLine(p, value) {
    let any = false;
    for (const r of p.runs) {
      if (r.object) return false;
      const m = /^merge:(.+)$/.exec(r.field || '');
      if (m) { const v = value(m[1]); if (v == null || String(v).trim()) return false; any = true; }
      else if (r.field || /[\p{L}\p{N}]/u.test(r.text || '')) return false;
    }
    return any;
  }
  /** In the preview of a person's page: a line of words from the list that they have none of. */
  const notThere = (p) => !!window.OpenPub.mergeRow && emptyLine(p, (name) => window.OpenPub.mergeRow[name]);
  /** The bullet or number in front of a list line. */
  function bulletSpan(p, no, ref) {
    const b = el('span', 'op-bullet'), first = p.runs[0], numbered = p.bullet.number != null;
    // (0.4.15) a bullet can have a size of its own: then it stands on the words' line
    const own = !numbered && p.bullet.size > 0 && p.bullet.size !== first.size ? p.bullet.size : 0;
    const brun = Object.assign({}, first, { font: (!numbered && p.bullet.font) || first.font, bold: numbered && !!first.bold, italic: false, underline: false }, own ? { size: own } : {});
    // (not lined up with `ref`: a bullet is a box of its own, and its lines were right as they
    // were - Year 7 booklet p4's table rows grew 0.2pt a paragraph when it was)
    styleRun(b, brun, p, own ? ref : undefined);
    b.opRun = brun; // (the look it is drawn in: app.js flowLines)
    b.textContent = numbered ? numberLabel(p.bullet.number, no || 1, p.bullet.separator) : symbolText(p.bullet.text, brun.font);
    b.contentEditable = 'false';
    const left = Math.max(0, p.left || 0), hang = Math.max(-left, (p.left || 0) + (p.first || 0) - left);
    if (hang < 0) b.style.minWidth = pt(-hang);
    return b;
  }
  /** The text being typed: each list line has its bullet and its number again. Enter makes a new
   * line without one, and lines that are joined leave one in the middle (0.4.22). */
  function relabel(flow, divs, paras, count) {
    divs.forEach((d, i) => {
      const p = paras[i], no = count(p), has = [...d.querySelectorAll('.op-bullet')].filter((b) => !b.closest('.op-obj'));
      const want = p.bullet && p.runs[0] && !(p.drop && dropCap(p)) ? bulletSpan(p, no) : null;
      const own = want && has.find((b) => b === d.firstChild);
      for (const b of has) if (b !== own) b.remove();
      if (own) { if (own.textContent !== want.textContent) own.textContent = want.textContent; }
      else if (want) d.insertBefore(want, d.firstChild);
    });
  }
  function renderPara(p, ctx) {
    const d = el('div', 'op-para');
    if (ctx.editable) d.dataset.p = paraKey(p);
    // (a line of an address this person hasn't got takes no room, 0.4.10: as in the finished copies)
    if (notThere(p)) d.style.display = 'none';
    if (p.style) d.opStyle = p.style; // (headings in a PDF: pdftags.js)
    const s = d.style;
    s.textAlign = p.align;
    // (the last line of a paragraph isn't stretched - unless it goes on in the next box)
    if (p.align === 'justify') s.textAlignLast = p[ON] ? 'justify' : 'left';
    if (p[ON]) d.classList.add('op-goeson');
    // A negative indent doesn't take text outside the frame's margins: Publisher starts such a
    // line where the others start (Year 7 booklet p10: a line indented -18pt, its first
    // underscores were cut off by the frame's edge). The first line likewise starts no further
    // left than the margin.
    const left = Math.max(0, p.left || 0);
    const indent1 = Math.max(-left, (p.left || 0) + (p.first || 0) - left);
    d.opLeft = left; // (tab positions are measured from the margin: layoutTabs)
    if (left) s.marginLeft = pt(left);
    if (p.right) s.marginRight = pt(p.right);
    if (indent1) s.textIndent = pt(indent1);
    if (p.before) s.marginTop = pt(p.before);
    if (p.after) s.marginBottom = pt(p.after);
    const cap = dropCap(p);
    const first = p.runs[0];
    // Spaces set larger than the words beside them don't make a line taller in Publisher (Year 7
    // booklet p18: two 16pt spaces before 14pt "Task:", the line is a 14pt line; Worksheet 5 p2:
    // a 40pt space before a 28pt title; Cymru p34). `wordSize`: the largest size of the
    // paragraph's words, when it has any.
    let wordSize = 0;
    for (const r of p.runs) if (!r.object && /[^ \u00a0\t\n]/.test(r.text || '')) wordSize = Math.max(wordSize, r.size || 0);
    // the run the others are lined up with (styleRun): the smallest text of the paragraph
    let small = null;
    for (const r of p.runs) if (!r.object && !r.script && r.size && (!small || r.size < small.size)) small = r;
    const ref = small ? lineRef(small, p) : null;
    if (p.bullet && first) {
      d.appendChild(bulletSpan(p, ctx.listNo, ref));
    }
    let any = false;
    // A picture or table alone on its line is placed wherever the line has any room, overlapping
    // shapes the text would avoid (browsers would move the line down until it fits instead)
    const lone = p.runs.every((r) => r.object || !r.text.trim()) && p.runs.filter((r) => r.object).length === 1 && p.runs.some((r) => r.object && r.object.kind === 'picture');
    let off = 0; // position in the paragraph (model characters)
    if (cap) {
      // (a float: the words of the lines beside it start after it. The letters are in it as they
      // are in the paragraph, so editing reads them back with their own look.)
      const w = el('span', 'op-drop');
      s.textIndent = '';
      if (cap.up) s.paddingTop = pt(cap.up * cap.lh);
      w.style.cssText = `float:left;position:relative;width:${pt(cap.width)};height:${pt((cap.lines - 0.3) * cap.lh)};margin-top:${pt(-cap.up * cap.lh)};margin-left:${pt(indent1)}`;
      // (for what is worked out once the text is laid out: `standBeside`, `capRoom`, app.js textBottom)
      w.opCapBox = { near: cap.near, align: p.align, high: cap.lines * cap.lh, after: p.after || 0, wide: cap.width, tall: (cap.lines - 0.3) * cap.lh, up: cap.up * cap.lh, indent: indent1 };
      w.style.setProperty('--op-under', pt(-0.3 * cap.lh));
      w.style.setProperty('--op-beside', cap.runs.some((q) => q.italic) ? pt(-0.2 * cap.size) : '0pt'); // (.editing .op-drop: what the highlight covers)
      const box = el('span', 'op-dropin');
      const cm = cssMetrics(cap.runs[0].font, cap.runs[0].bold, cap.runs[0].italic, cap.size);
      box.style.cssText = `position:absolute;left:0;top:${pt(cap.base - (cm.asc - cm.desc) / 2 * cap.size)};white-space:pre;line-height:0`;
      cap.runs.forEach((run, i) => {
        const span = el('span', 'op-cap');
        span.opOff = off;
        span.opRun = run;
        off += run.text.length;
        styleRun(span, run, p);
        span.style.lineHeight = '0';
        span.style.position = '';
        span.style.top = '';
        const m = cssMetrics(run.font, run.bold, run.italic, run.size);
        span.opLine = null; // (not a line to measure by)
        span.opCap = m.asc * run.size;
        if (ctx.editable) span.dataset.r = runKey(cap.text[i]);
        span.textContent = symbolText(run.text, run.font);
        box.appendChild(span);
      });
      w.appendChild(box);
      d.opCapText = cap.text.map((r) => r.text).join('');
      d.appendChild(w);
      any = true;
    }
    for (const run of cap ? cap.rest : p.runs) {
      if (run.object) {
        const o = el('span', 'op-obj');
        o.opOff = off++;
        o.opRun = run;
        o.contentEditable = 'false';
        o.style.width = pt(run.object.w);
        o.style.height = pt(run.object.h);
        // a table or text box in the text: Publisher leaves about 3.3pt above it and the font's
        // descent below (tables: Cymru p35, Year 7 booklet p11 and p18; a text box: Cymru p34,
        // drawn 3pt lower than the line's top, the line ending 2.8pt below it). Pictures sit on
        // the line's top (Cymru p27, p28).
        if ((run.object.kind === 'table' && run.object.table) || (run.object.kind === 'text' && run.object.text)) {
          const f = FONTS[run.font];
          // (moved down rather than given a top margin: a taller line box can be placed
          // differently beside shapes the text flows round - Year 7 booklet p18)
          // (the box of a text box is drawn 3pt down; a table's 3.3pt, half its border lower)
          const down = run.object.kind === 'text' ? 3 : 3.3;
          o.style.top = pt(down);
          o.opShift = down;
          o.style.marginBottom = pt(3.3 + (f ? f.descent : 0.25) * (run.size || 10));
          // pushed below a shape, the line moves down in steps of its font's line height (snapWraps)
          if (!p.spacing_exact) o.opStep = (run.size || 10) * lineEm(run.font, run.bold, run.italic) * Math.max(1, p.spacing || 1);
        }
        if (lone && run.object.w > 2) {
          const give = run.object.w - 1;
          if (p.align === 'center') { o.style.marginLeft = pt(-give / 2); o.style.marginRight = pt(-give / 2); }
          else if (p.align === 'right') o.style.marginLeft = pt(-give);
          else o.style.marginRight = pt(-give);
        }
        renderShape(run.object, ctx, o);
        d.appendChild(o);
        any = true;
        continue;
      }
      const parts = run.text.split(/(\t|\n)/);
      for (const part of parts) {
        if (part === '') continue;
        if (part === '\n') {
          const br = el('br');
          const holder = el('span');
          holder.opOff = off++;
          if (ctx.editable) holder.dataset.r = runKey(run);
          styleRun(holder, run, p, ref);
          holder.appendChild(br);
          d.appendChild(holder);
          any = true;
          continue;
        }
        const span = el('span', part === '\t' ? 'op-tab' : '');
        span.opOff = off;
        span.opRun = run; // (the run it shows: app.js flowLines)
        off += part.length;
        styleRun(span, run, p, ref);
        if (wordSize && run.size > wordSize && !run.script && /^[ \u00a0]+$/.test(part)) {
          span.style.lineHeight = '0';
          span.opLine = null; // (not a line to measure by)
        }
        if (ctx.editable) span.dataset.r = runKey(run);
        if (run.field) span.dataset.field = run.field;
        if (part === '\t') {
          span.textContent = '';
          span.opTab = { para: p, def: ctx.defaultTab };
          ctx.tabs.push({ span, para: p, block: d });
        } else if (run.scale > 0 && Math.abs(run.scale - 1) > 0.005 && !run.field) {
          scaledText(span, symbolText(part, run.font), run);
        } else {
          // Publisher hyphenates English text only: text marked as another language (Welsh in
          // the Cymru textbook, pages 34, 36, 37, 57) is never broken inside a word
          const english = !run.lang || (run.lang & 0x3ff) === 0x09;
          const shown = run.field ? fieldText(run, ctx.numberOff ? '' : String(ctx.pageNumber)) : null;
          span.textContent = shown != null ? shown : hyphenate(symbolText(part, run.font), run.font, ctx.noHyphen || !english);
        }
        d.appendChild(span);
        any = true;
      }
    }
    // small text above words, once they are all there
    if (p.runs.some(guideKey)) {
      const own = [...d.children].filter((e) => e.opRun && !e.opRun.object && !e.classList.contains('op-bullet') && !e.classList.contains('op-tab'));
      for (let i = 0; i < own.length; i++) {
        const key = guideKey(own[i].opRun);
        if (!key) continue;
        let j = i + 1;
        while (j < own.length && guideKey(own[j].opRun) === key && own[j - 1].nextElementSibling === own[j]) j++;
        const spans = own.slice(i, j);
        addGuide(spans, spans.map((e) => Object.assign({}, e.opRun, { text: e.textContent.replace(/[\u00ad\u200b]/g, '') })), p);
        i = j - 1;
      }
    }
    if (!any && first) {
      const span = el('span', 'op-empty');
      if (ctx.editable) span.dataset.r = runKey(first);
      styleRun(span, first, p, ref);
      // a no-break space: empty paragraphs need some width so shapes push them like other lines
      span.textContent = String.fromCharCode(0xa0);
      // (in a symbol font it is a mark - a small square in Wingdings, Year 7 booklet p14 - so
      // there it isn't drawn; app.js startEdit puts the colour back for typing)
      if (SYMBOL_FONTS.test(first.font || '')) {
        span.opInk = span.style.color;
        span.style.color = 'transparent';
      }
      d.appendChild(span);
    }
    trailingSpaces(d);
    if (p[SPLIT] && d.lastElementChild) d.lastElementChild.classList.add('op-split');
    return d;
  }

  /** Publisher doesn't underline the spaces that end a paragraph (Year 7 booklet p14: "Healthy
   * Eating " was underlined a space too far): they go in a piece of their own, not underlined
   * (the same run when the text is read back for editing). */
  function trailingSpaces(d) {
    const tail = d.lastElementChild;
    if (!tail || tail.tagName !== 'SPAN' || tail.classList.contains('op-tab') || tail.classList.contains('op-empty') || (tail.dataset && tail.dataset.field)) return;
    const tn = tail.firstChild;
    if (!tn || tn.nodeType !== 3 || tn !== tail.lastChild || !/underline/.test(tail.style.textDecoration)) return;
    const m = / +$/.exec(tn.data);
    if (!m || m.index === 0) return;
    const sp = tail.cloneNode(false);
    sp.textContent = m[0];
    tn.data = tn.data.slice(0, m.index);
    sp.style.textDecoration = /line-through/.test(tail.style.textDecoration) ? 'line-through' : 'none';
    sp.opLine = tail.opLine;
    sp.opRun = tail.opRun;
    sp.opBelow = tail.opBelow;
    if (tail.opOff != null) sp.opOff = tail.opOff + tn.data.replace(/[­\u200B]/g, '').length;
    d.appendChild(sp);
  }

  // A tab goes to the next stop after the text before it, however close: Publisher takes a stop
  // 0.4pt after the text (Year 7 booklet p7: "No similarity" ends 0.4pt before a default stop and
  // "Both the same" starts there; skipping it pushed the line's last words onto a line that
  // didn't fit). (TAB_EPS only absorbs rounding in the measured position.)
  const TAB_EPS = 0.02;

  /**
   * The width, in points, of what follows a tab on its line: up to the next tab, the end of the
   * line or of the paragraph - or, for a decimal stop, up to the decimal point.
   */
  function afterTab(span, k, decimal) {
    let end = null, cut = null;
    for (let node = span.nextSibling; node && node.nodeType === 1 && !cut; node = node.nextSibling) {
      if (node.classList.contains('op-tab') || node.classList.contains('op-gap') || node.querySelector('br')) break;
      const tn = decimal && !node.classList.contains('op-obj') && node.firstChild && node.firstChild.nodeType === 3 ? node.firstChild : null;
      const dot = tn ? tn.data.indexOf('.') : -1;
      if (dot >= 0) cut = [tn, dot];
      else end = node;
    }
    if (!end && !cut) return 0;
    const range = document.createRange();
    range.setStartAfter(span);
    if (cut) range.setEnd(cut[0], cut[1]); else range.setEndAfter(end);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.01 && r.height > 0.01);
    if (!rects.length) return 0;
    // (only what is on the first of its lines)
    const first = rects[0];
    let left = Infinity, right = -Infinity;
    for (const r of rects) {
      if (r.bottom <= first.top + 0.5 || r.top >= first.bottom - 0.5) continue;
      left = Math.min(left, r.left);
      right = Math.max(right, r.right);
    }
    return Math.max(0, (right - left) / k);
  }

  /** How wide a tab `x` points along its paragraph is, to reach the stop `stop`: a centre, right
   * or decimal stop has what follows the tab centred on it, or ending at it (measured with
   * tools/makeprobe10.ps1). */
  function tabWidth(span, stop, x, k) {
    let w = stop.pos - x;
    if (stop.align === 'right' || stop.align === 'decimal') w -= afterTab(span, k, stop.align === 'decimal');
    else if (stop.align === 'center') w -= afterTab(span, k, false) / 2;
    return Math.max(0, w);
  }

  /**
   * Where Publisher counts a leader's dots from, in points from the left of the text. Found by
   * fitting: one place that suits every leader measured, to 0.3 pt.
   */
  const LEAD_FROM = 528 * 0.12;

  /**
   * The leader of a tab stop: the dots, dashes or line that fill a tab `w` points wide. Publisher
   * draws them on one grid for every line (so the dots of a contents list stand under each other),
   * counted from a fixed point in the text area. Each is a whole number of 600ths of
   * an inch wide, worked out from a letter size that is itself a whole number of them (0.4.2,
   * measured in the PDFs of tools/makeprobe33.vbs and the tab leaders test: 9.5, 12, 14 and
   * 24 pt; dots, dashes and lines). Only whole characters are drawn.
   */
  function leadTab(span, stop, w, k) {
    const ch = stop && typeof stop.leader === 'string' ? [...stop.leader][0] : '';
    const run = span.opRun;
    const own = ch && ch.trim() && run ? textWidth(run, ch) : 0;
    const size = (run && run.size) || 10;
    const adv = own > 0.05 ? Math.max(1, Math.round((own / size) * Math.round(size / 0.12))) * 0.12 : 0;
    const flow = adv && w > adv ? span.closest('.op-flow') || span.closest('.op-page') : null;
    if (!flow) {
      delete span.dataset.lead;
      span.style.removeProperty('--op-lead-pad');
      span.style.removeProperty('--op-lead-ls');
      span.opLead = null;
      return;
    }
    const end = (span.getBoundingClientRect().left - flow.getBoundingClientRect().left) / k + w;
    const pad = (((end - LEAD_FROM) % adv) + adv) % adv;
    const n = Math.min(4000, Math.max(0, Math.floor((w - pad + 0.01) / adv)));
    span.dataset.lead = ch.repeat(n);
    span.style.setProperty('--op-lead-pad', pt(pad));
    span.style.setProperty('--op-lead-ls', pt(adv - own));
    span.opLead = { pad, w: n * adv };
  }

  // Tabs can only be sized once the text before them has been laid out.
  function layoutTabs(ctx) {
    for (const t of ctx.tabs) {
      const blockRect = t.block.getBoundingClientRect();
      const r = t.span.getBoundingClientRect();
      const k = ctx.pxPerPt();
      // position of the tab inside the paragraph, measured from the paragraph's left indent
      const x = (r.left - blockRect.left) / k + (t.block.opLeft != null ? t.block.opLeft : t.para.left || 0);
      let stop = null;
      for (const ts of t.para.tabs || []) {
        if (ts.pos > x + TAB_EPS) { stop = ts; break; }
      }
      let target;
      if (stop) target = x + tabWidth(t.span, stop, x, k);
      else {
        // A line that starts beside a shape counts its default stops from where it starts, not
        // from the frame's edge (Cymru p62: the dashes beside the photo are 236pt from the
        // line's start, as they are on the full-width lines under it). As segmentTabs, for a
        // line carried on past a shape.
        let o = 0;
        const flow = t.block.parentNode, W = flow && flow.opWrap;
        if (W && W.slabs && !flow.opCols) {
          const y = (r.bottom - flow.getBoundingClientRect().top) / k - 0.5;
          const slab = W.slabs.find((s) => s.a < y && s.b > y);
          if (slab && slab.L > 0.01 && slab.L < x + TAB_EPS) o = slab.L;
        }
        target = o + (Math.floor((x - o + TAB_EPS) / ctx.defaultTab) + 1) * ctx.defaultTab;
      }
      t.span.style.width = pt(Math.max(0, target - x));
      leadTab(t.span, stop, Math.max(0, target - x), k);
    }
    ctx.tabs.length = 0;
  }

  // Numbered lists: see Bullet.number in core/src/model.rs for the format codes.
  function roman(n) {
    const t = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let s = '';
    for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
    return s;
  }
  function letters(n) {
    let s = '';
    for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s;
    return s;
  }
  // ---- page numbers and dates (0.3.74) ----
  /** How page `number` (the first is 1) is numbered: { f: 'i', 'I', 'a', 'A' or nothing for 1, 2,
   * 3; n: what it counts to }. The publication's own numbering (doc.number_format, number_start),
   * and that of each section up to the page (page.section, 0.3.94: core/src/dates.rs the same). */
  function numbering(doc, number) {
    const first = (v) => (Number.isInteger(v) && v > 0 ? v : 0), pages = (doc && doc.pages) || [];
    let f = doc && doc.number_format, n = first(doc && doc.number_start) || 1;
    if (!(number > 1)) return { f, n: n + number - 1 };
    for (let i = 1; i < number; i++) {
      n++;
      const s = pages[i] && pages[i].section;
      if (s) { f = s.format; n = first(s.start) || n; }
    }
    return { f, n };
  }
  /** A page's number as the publication writes it. */
  function pageText(doc, number) {
    const { f, n } = numbering(doc, number);
    // (letters go on as Word's: z, aa, bb)
    const letter = () => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.min(20, Math.floor((n - 1) / 26) + 1));
    const s = !(n > 0) ? String(n) : f === 'i' || f === 'I' ? (n < 5000 ? roman(n) : String(n)) : f === 'a' || f === 'A' ? letter() : String(n);
    return f === 'I' || f === 'A' ? s.toUpperCase() : s;
  }
  const DATE_FIELD = /^date:(?=.*[dMyhHmst])[\p{L}\p{N} ,.\/\-:']{1,60}$/u;
  // (the web engine may not have Welsh dates)
  const WELSH = {
    days: ['Dydd Sul', 'Dydd Llun', 'Dydd Mawrth', 'Dydd Mercher', 'Dydd Iau', 'Dydd Gwener', 'Dydd Sadwrn'], ddd: ['Sul', 'Llu', 'Maw', 'Mer', 'Iau', 'Gwe', 'Sad'],
    months: ['Ionawr', 'Chwefror', 'Mawrth', 'Ebrill', 'Mai', 'Mehefin', 'Gorffennaf', 'Awst', 'Medi', 'Hydref', 'Tachwedd', 'Rhagfyr'],
  };
  /** Today's date (or `now`) in a Windows date pattern ("dddd, d MMMM yyyy"), in a run's language. */
  function dateText(pattern, lcid, now) {
    const t = now || new Date(), tag = langTag(lcid) || 'en-GB', cy = /^cy/.test(tag);
    const name = (o) => { try { return new Intl.DateTimeFormat(tag, o).format(t); } catch (e) { return new Intl.DateTimeFormat('en-GB', o).format(t); } };
    const two = (v, n) => (n >= 2 ? String(v).padStart(2, '0') : String(v));
    return String(pattern).replace(/'([^']*)'|d+|M+|y+|h+|H+|m+|s+|t+/g, (m, words) => {
      if (words != null) return words;
      const n = m.length;
      switch (m[0]) {
        case 'd': return n >= 4 ? (cy ? WELSH.days[t.getDay()] : name({ weekday: 'long' })) : n === 3 ? (cy ? WELSH.ddd[t.getDay()] : name({ weekday: 'short' })) : two(t.getDate(), n);
        case 'M': return n >= 4 ? (cy ? WELSH.months[t.getMonth()] : name({ month: 'long' })) : n === 3 ? (cy ? WELSH.months[t.getMonth()].slice(0, 3) : name({ month: 'long' }).slice(0, 3)) : two(t.getMonth() + 1, n);
        case 'y': return n >= 3 ? String(t.getFullYear()) : two(t.getFullYear() % 100, 2);
        case 'h': return two((t.getHours() + 11) % 12 + 1, n);
        case 'H': return two(t.getHours(), n);
        case 'm': return two(t.getMinutes(), n);
        case 's': return two(t.getSeconds(), n);
        default: return t.getHours() < 12 ? 'am' : 'pm';
      }
    });
  }
  /** What a field shows: the page's number (`page`: as pageText gives it) or a date; null for no field. */
  function fieldText(run, page) {
    if (run.field === 'page') return page;
    // (a word from a mail merge list: the person's being previewed, or the column's name)
    if (typeof run.field === 'string' && run.field.startsWith('merge:')) {
      const name = run.field.slice(6), row = window.OpenPub.mergeRow;
      return row && Object.prototype.hasOwnProperty.call(row, name) ? row[name] : '«' + name + '»';
    }
    return typeof run.field === 'string' && DATE_FIELD.test(run.field) ? dateText(run.field.slice(5), run.lang) : null;
  }

  const CARDINAL = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
  const ORDINAL = ['Zeroth', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth'];
  function ordinalSuffix(n) {
    const t = n % 100;
    if (t >= 11 && t <= 13) return n + 'th';
    return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  }
  /** The number itself, without punctuation, for a format code. */
  function numberBody(fmt, n) {
    switch (fmt) {
      case 2: case 3: return letters(n);
      case 4: case 5: return letters(n).toUpperCase();
      case 6: return roman(n);
      case 7: return roman(n).toUpperCase();
      case 13: return ordinalSuffix(n);
      case 14: return CARDINAL[n] || String(n);
      case 15: return ORDINAL[n] || ordinalSuffix(n);
      default: return String(n);
    }
  }
  function numberLabel(fmt, n, sep) {
    if (sep != null) {
      const b = numberBody(fmt, n);
      return sep === '()' ? '(' + b + ')' : b + sep;
    }
    switch (fmt) {
      case 13: case 14: case 15: return numberBody(fmt, n) + '.';
      case 1: return n + ')';
      case 2: return letters(n) + '.';
      case 3: return letters(n) + ')';
      case 4: return letters(n).toUpperCase() + '.';
      case 5: return letters(n).toUpperCase() + ')';
      case 6: return roman(n) + '.';
      case 7: return roman(n).toUpperCase() + '.';
      case 8: return '(' + n + ')';
      case 9: return String(n);
      default: return n + '.';
    }
  }
  window.OpenPubNumberLabel = numberLabel;
  window.OpenPubListCounter = (owner) => counterOf(owner);
  /** The counter for a body of text. A linked box shows part of a story, and its lists count on
   * from the boxes before it (0.4.15; `_lead`, from chainViews). */
  function counterOf(owner) {
    const count = listCounter(), lead = owner && owner._lead;
    if (!lead) return count;
    lead.before.forEach(count);
    if (!lead.cut) return count;
    count(lead.cut);
    // (the end of a paragraph that began in the box before: it was counted there)
    let carried = true;
    return (p) => { if (!carried) return count(p); carried = false; return 0; };
  }
  const leadOf = (story, from) => ({ before: story.slice(0, from.p), cut: from.o > 0 ? story[from.p] || null : null });

  /** Counts the numbered paragraphs of a text: called with each in turn, it says the number of
   * that one (0: it has none). */
  function listCounter() {
    let prev = null, start = null, no = 0;
    return (p) => {
      const b = p.bullet;
      // (a line this person has nothing for isn't counted: the finished copy hasn't got it)
      if (notThere(p)) {
        if (b && b.number != null && b.start != null) start = [b.number, b.start];
        return 0;
      }
      if (b && b.number != null) {
        const from = b.start != null ? b.start : start && start[0] === b.number ? start[1] : null;
        const cont = prev && prev.number === b.number && prev.left === p.left && from == null;
        start = null;
        no = cont ? no + 1 : (from || 1);
        prev = { number: b.number, left: p.left };
        return no;
      }
      if (p.runs.some((r) => r.text || r.object)) prev = null; // an empty paragraph doesn't end a list
      return 0;
    };
  }

  function renderFlow(paras, ctx, owner) {
    const flow = el('div', 'op-flow'), count = counterOf(owner);
    let last = null;
    for (const p of paras) {
      const no = count(p);
      if (no) ctx.listNo = no;
      if (notThere(p)) {
        flow.appendChild(renderPara(p, ctx));
        continue;
      }
      const d = renderPara(p, ctx);
      // (the space after a paragraph and before the next add up in Publisher: 6 and 6pt are 12.
      // The browser would only leave the larger)
      if (last && last.after > 0 && p.before > 0) d.style.marginTop = pt(last.after + p.before);
      last = p;
      flow.appendChild(d);
    }
    // space after the last paragraph doesn't count towards the height of the text
    if (flow.lastChild) flow.lastChild.style.marginBottom = '0';
    return flow;
  }

  // Text flows around other shapes: one floated element per side whose outline follows the
  // shapes sitting on that side of the frame.
  function addWrap(flow, body, frame) {
    const m = body.margins;
    const cw = frame.w - m[0] - m[2];
    if (cw <= 1) return;
    const rects = [];
    // Publisher tests a line against shapes by its text height; the extra line spacing we add
    // underneath must not count, so shapes start that much lower.
    let slack = 0, head = 0;
    for (const p of body.paras) {
      const r = p.runs[0];
      if (r && !p.spacing_exact && p.spacing > 1) slack = Math.max(slack, (p.spacing - 1) * lineEm(r.font, r.bold, r.italic) * r.size);
    }
    // ...and the empty top of a line, above its capital letters, doesn't count either; nor does
    // the bottom of the line gap, below the descenders (a line reaches from its top to the
    // baseline - ascent plus 85% of the gap - plus the descent)
    let tail = 1.5;
    const fr = body.paras[0] && body.paras[0].runs.find((r) => r.text && r.text.trim());
    if (fr) {
      const f = FONTS[fr.font];
      if (f) {
        head = Math.max(0, (f.ascent + 0.85 * f.gap - 0.72) * fr.size);
        tail = 0.15 * f.gap * fr.size + 0.05;
      }
    }
    const p0 = body.paras[0];
    const firstH = fr ? lineEm(fr.font, fr.bold, fr.italic) * fr.size * (p0.spacing_exact ? 1 : Math.max(1, p0.spacing || 1)) : 0;
    // A shape wrapped tightly comes as thin bands (r[4] says which shape): the line's own top and
    // bottom allowances apply to the shape as a whole, so move all its bands down by the bottom
    // allowance and take the top one off its last.
    const bottoms = new Map();
    for (const r of body.wrap) if (r[4] != null) bottoms.set(r[4], Math.max(bottoms.has(r[4]) ? bottoms.get(r[4]) : -Infinity, r[3]));
    for (const r of body.wrap) {
      const x0 = Math.max(0, r[0] - m[0]), x1 = Math.min(cw, r[2] - m[0]);
      const y0 = Math.max(0, r[1] - m[1] + slack + tail);
      // (a shape hanging down over the top of the text: the first line must clear it entirely,
      // if the frame has room for it below - Year 7 booklet p11, where a heading box reaches
      // 0.7pt into the frame's text; short heading frames (p10) keep their line where it is)
      const over = r[1] - m[1] <= 0;
      const room = frame.h - m[1] - m[3] >= r[3] - m[1] + firstH;
      // ...also when the shape covers the whole width of the text and reaches further down than
      // the line's empty top: with no room below, Publisher leaves the line where it is (Year 7
      // p14 "Healthy Eating", p15 "Nutrients": the "Term 2" box above reaches 7-9pt into these
      // heading frames; taking off only the line's empty top left a strip that pushed the
      // heading a whole line down, out of its frame)
      if (over && !room && r[4] == null && x0 < MIN_GAP && cw - x1 < MIN_GAP) continue;
      const h = over && room ? 0 : head;
      const y1 = r[4] != null ? Math.min(r[3] + slack + tail, bottoms.get(r[4]) - h) - m[1] : r[3] - m[1] - h;
      if (x1 - x0 > 0.5 && y1 - y0 > 0.5) rects.push({ x0, x1, y0, y1 });
    }
    if (!rects.length) return;
    // Text can pass on both sides of a shape when its paragraphs are all aligned the same way
    // (centred and right-aligned lines are centred or right-aligned in each gap: `align` 0.5, 1).
    // (a table or picture in the text can't be split around a shape: such frames keep to one gap)
    const kinds = new Set(body.paras.map((p) => (p.align === 'center' ? 0.5 : p.align === 'right' ? 1 : 0)));
    const twoSided = kinds.size === 1 && body.paras.every((p) => !p.runs.some((r) => r.object));
    const align = twoSided ? [...kinds][0] : 0;
    const cols = columnsOf(body, frame);
    // An unbroken run longer than a line (rows of underscores to write on) is broken wherever a
    // line ends. Publisher doesn't squeeze pieces of it into the slivers beside a shape: for
    // such text a gap must be wide enough to be worth a line.
    // (Only where those paragraphs are: settleGaps measures where they land - Cymru p3, where
    // "Reading:" and "Writing:" sit in 69pt gaps between answer boxes, above rows of underscores.)
    const lineW = cols ? cols.w : cw;
    const isLong = (p) => p.runs.some((r) => !r.object && r.text.split(/\s+/).some((w) => w.length * r.size * 0.45 > lineW));
    const long = [];
    body.paras.forEach((p, i) => { if (isLong(p)) long.push(i); });
    const minGap = long.length ? Math.min(72, lineW / 3) : 0;
    if (cols) {
      // In a frame with columns the browser lays the flow out as one tall strip cut into
      // columns: put each column's part of the shapes at that column's place in the strip.
      const strip = [];
      for (let c = 0; c < cols.n; c++) {
        const left = c * (cols.w + cols.gap);
        for (const r of rects) {
          const x0 = Math.max(0, r.x0 - left), x1 = Math.min(cols.w, r.x1 - left);
          const y0 = Math.max(0, r.y0), y1 = Math.min(cols.h, r.y1);
          if (x1 - x0 > 0.5 && y1 - y0 > 0.5) strip.push({ x0, x1, y0: y0 + c * cols.h, y1: y1 + c * cols.h });
        }
      }
      if (!strip.length) return;
      flow.opWrap = { rects: strip, cw: cols.w, twoSided, align, cols: cols.n, minGap };
      buildFloats(flow);
      return;
    }
    flow.opWrap = { rects, cw, twoSided, align, minGap, long, room: frame.h - m[1] - m[3] };
    buildFloats(flow);
  }

  const MIN_GAP = 12;

  /** The columns of a text body in its frame: how many, how wide, the gap and the height (points),
   * or null for a single column. */
  function columnsOf(body, frame) {
    const n = Math.min(63, Math.floor(body.columns || 1));
    if (!(n > 1) || !frame) return null;
    const m = body.margins;
    const w = frame.w - m[0] - m[2], h = frame.h - m[1] - m[3];
    const gap = Math.max(0, Math.min(body.column_gap || 0, w / n));
    const cw = (w - (n - 1) * gap) / n;
    if (!(cw > 4 && h > 4)) return null;
    return { n, w: cw, gap, h };
  }

  /**
   * Text on both sides of a shape. CSS floats only push text in from the frame's edges, so where a
   * shape sits in the middle (flow.opWrap.holes), each line that would run across it gets an
   * invisible spacer at a word boundary: the line carries on at the far side of the shape, as in
   * Publisher. Spacers have the class op-wrap, which the editor skips when it reads text back.
   */
  /**
   * A tab after a spacer (the line carried on past a shape) goes to the next default tab stop
   * counted from where the text resumes, not from the frame's edge (Cymru p50: three tabs after a
   * box end 85pt after it). Set tab stops keep their places. fillHoles puts the widths back.
   */
  function segmentTabs(flow, k) {
    for (const t of flow.querySelectorAll('span.op-tab')) {
      if (!t.opTab) continue;
      let g = t.previousSibling;
      while (g && !(g.nodeType === 1 && g.classList.contains('op-gap') && g.opSeg)) g = g.previousSibling;
      if (!g) continue;
      const r = t.getBoundingClientRect();
      const gr = g.getClientRects();
      const last = gr[gr.length - 1];
      if (!last || r.bottom < last.top - 0.5 || r.bottom > last.bottom + 0.5) continue; // a spacer on an earlier line
      const { para, def } = t.opTab;
      const blk = t.parentNode.getBoundingClientRect();
      const xa = (r.left - blk.left) / k + (t.parentNode.opLeft != null ? t.parentNode.opLeft : para.left || 0);
      const stop = (para.tabs || []).find((s) => s.pos > xa + TAB_EPS);
      const x = (r.left - g.opSeg.left) / k, o = g.opSeg.x1;
      const w = stop ? tabWidth(t, stop, xa, k) : o + (Math.floor((x - o + TAB_EPS) / def) + 1) * def - x;
      if (t.opTabW0 == null) {
        t.opTabW0 = t.style.width;
        t.opLead0 = [t.dataset.lead, t.style.getPropertyValue('--op-lead-pad'), t.opLead];
      }
      t.style.width = pt(Math.max(0, w));
      leadTab(t, stop, Math.max(0, w), k);
    }
  }

  function fillHoles(flow, k) {
    // start afresh: take the spacers out and join the pieces of text they split
    for (const g of [...flow.querySelectorAll('.op-gap')]) g.remove();
    for (const s of [...flow.querySelectorAll('span')]) {
      if (s.opSpaced) { s.style.wordSpacing = ''; s.opSpaced = false; }
      const before = s.previousSibling;
      if (s.opTail && before && before.nodeType === 1 && before.firstChild && before.firstChild.nodeType === 3 && s.firstChild && s.firstChild.nodeType === 3) {
        before.firstChild.appendData(s.firstChild.data);
        s.remove();
      }
      if (s.opTabW0 != null) {
        s.style.width = s.opTabW0;
        s.opTabW0 = null;
        const [lead, pad, was] = s.opLead0 || [];
        if (lead != null) { s.dataset.lead = lead; s.style.setProperty('--op-lead-pad', pad); } else { delete s.dataset.lead; s.style.removeProperty('--op-lead-pad'); }
        s.opLead = was || null;
        s.opLead0 = null;
      }
    }
    const W = flow.opWrap;
    if (!W || !W.holes || !W.holes.length) return false;
    // Justified text is set out as left-aligned text first (stretched lines can't be measured
    // for what fits beside a shape); justifyParts then spreads each part of a line over its gap.
    const justified = W.align ? [] : [...flow.children].filter((p) => p.classList.contains('op-para') && p.style.textAlign === 'justify');
    for (const p of justified) p.style.textAlign = 'left';
    const sh = W.shift || 0;
    const tried = new Map();
    let cursor = -Infinity, did = false;
    // in a frame with columns the shapes are placed along one tall strip (addWrap): a piece of
    // text in column c is c columns to the left and c column-heights further down the strip
    const cols = flow.opCols;
    for (let guard = 0; guard < 600; guard++) {
      segmentTabs(flow, k);
      const fr = flow.getBoundingClientRect();
      // the lines, with the pieces of text on each
      const lines = [];
      for (const para of flow.children) {
        if (!para.classList.contains('op-para')) continue;
        for (const span of para.children) {
          const l = span.opLine;
          if (!l || span.classList.contains('op-gap') || span.opHang) continue;
          // a tab is an empty box standing on the line's baseline: it can run into a shape too
          const tab = span.classList.contains('op-tab');
          for (const r of span.getClientRects()) {
            if (!r.height && !tab) continue;
            const c = cols ? Math.max(0, Math.min(cols.n - 1, Math.floor(((r.left - fr.left) / k + 0.5) / (cols.w + cols.gap)))) : 0;
            const left = fr.left + (cols ? c * (cols.w + cols.gap) * k : 0);
            // (a tab's box stands on the baseline, moved by the same shift as the text: take it off)
            const base = (tab ? (r.bottom - fr.top) / k - (l.shift || 0) : (r.top - fr.top) / k + l.base) + (cols ? c * cols.h : 0);
            let line = lines.find((x) => Math.abs(x.base - base) < 0.6);
            if (!line && tab) continue;
            if (!line) lines.push((line = { base, above: 0, below: 0, parts: [], left }));
            if (tab) {
              line.parts.push({ span, x0: (r.left - left) / k, x1: (r.right - left) / k, top: r.bottom - l.base * k, bottom: r.bottom + (l.lh - l.base) * k });
              continue;
            }
            line.above = Math.max(line.above, l.top);
            line.below = Math.max(line.below, l.lh - l.top);
            line.parts.push({ span, x0: (r.left - left) / k, x1: (r.right - left) / k, top: r.top, bottom: r.bottom });
          }
        }
      }
      lines.sort((a, b) => a.base - b.base);
      let fixed = false;
      for (const line of lines) {
        const top = line.base - line.above - sh, bottom = line.base + line.below - sh;
        if (top < cursor - 0.25) continue;
        // the shapes in this line's way, from the left
        // (line positions are measured from the drawn text, to about a fifth of a point)
        // where a shape begins, not between the thin bands of a curved outline
        const inWay = W.holes.filter((h) => h.y0 < bottom + (h.first ? 0.2 : -0.01) && h.y1 > top + 0.01).sort((a, b) => a.x0 - b.x0);
        for (const h of inWay) {
          // (several slabs give one shape several holes: take their widest extent on this line)
          const x0 = Math.min(...inWay.filter((q) => q.x0 < h.x1 && q.x1 > h.x0).map((q) => q.x0));
          const x1 = Math.max(...inWay.filter((q) => q.x0 < h.x1 && q.x1 > h.x0).map((q) => q.x1));
          const key = Math.round(top * 4) + ':' + Math.round(x0);
          const n = tried.get(key) || 0;
          if (W.align) {
            // centred or right-aligned: every line beside the shape is set out once, whether or
            // not it reaches across
            if (n >= 1) continue;
            tried.set(key, 1);
            if (placeAligned(line, x0, x1, k, h.leftW, h.rightW, W.align)) { fixed = true; did = true; cursor = top; }
            break;
          }
          const crossing = line.parts.filter((q) => q.x1 > x0 + 0.5 && q.x0 < x1 - 0.5 && q.x1 - q.x0 > 0.01).sort((a, b) => a.x0 - b.x0)[0];
          if (!crossing) continue;
          if (n >= 2) continue;
          tried.set(key, n + 1);
          if (placeGap(crossing, x0, x1, { left: line.left, start: Math.min(...line.parts.map((q) => q.x0)) }, k, h.leftW, h.rightW)) { fixed = true; did = true; cursor = top; }
          break;
        }
        if (fixed) break;
      }
      if (!fixed) break;
    }
    if (justified.length) {
      for (const g of [...flow.querySelectorAll('span.op-gap')]) if (g.opSeg && justified.includes(g.parentNode)) justifyParts(g, k);
      for (const p of justified) p.style.textAlign = 'justify';
    }
    return did;
  }

  /**
   * Justified text beside a shape: Publisher spreads the words before the shape across the gap
   * on its left and the words after it across the gap on its right. `gap` is the spacer over the
   * shape; the pieces of text on its line get the word spacing that fills their gaps.
   */
  function justifyParts(gap, k) {
    const seg = gap.opSeg;
    const g = gap.getClientRects()[0];
    if (!g) return;
    const onLine = (r) => r.width > 0 && r.bottom > g.top + 1 && r.top < g.bottom - 1;
    const rng = document.createRange();
    const boxOf = (tn, i) => {
      rng.setStart(tn, i);
      rng.setEnd(tn, i + 1);
      for (const r of rng.getClientRects()) if (onLine(r)) return r;
      return null;
    };
    const plain = (s) => s && s.nodeType === 1 && s.tagName === 'SPAN' && !s.classList.contains('op-wrap') && !s.classList.contains('op-tab') && !(s.dataset && s.dataset.field) && s.firstChild && s.firstChild.nodeType === 3 && s.firstChild === s.lastChild;
    // the spans of text on this line on one side of the spacer, cut off from their other lines
    const side = (dir) => {
      const out = [];
      let s = dir < 0 ? gap.previousSibling : gap.nextSibling;
      while (plain(s)) {
        const tn = s.firstChild, n = tn.data.length;
        let a = -1, b = -1;
        for (let i = 0; i < n; i++) if (boxOf(tn, i)) { if (a < 0) a = i; b = i; }
        if (a < 0) break;
        // (blank characters at a line's end have no box: they stay with the line)
        let end = b + 1;
        while (end < n && /\s/.test(tn.data[end])) end++;
        const whole = dir < 0 ? a === 0 || !/\S/.test(tn.data.slice(0, a)) : end >= n;
        let piece = s;
        if (!whole) {
          if (dir < 0) piece = splitSpan(s, a);
          else splitSpan(s, end);
        }
        out.push(piece);
        if (!whole) return { spans: out, more: true };
        s = dir < 0 ? piece.previousSibling : piece.nextSibling;
      }
      // more of the paragraph beyond this line?
      let more = false;
      for (let q = s; q; q = dir < 0 ? q.previousSibling : q.nextSibling) if (q.nodeType === 1 && q.tagName !== 'BR' && !q.classList.contains('op-wrap')) { more = true; break; }
      if (s && s.nodeType === 1 && s.tagName === 'BR') more = false;
      return { spans: out, more };
    };
    const spread = (spans, limit) => {
      // the ink's right edge and the spaces between the words
      let right = -Infinity, spaces = 0, pending = 0, seen = false;
      const order = spans.slice().sort((p, q) => (p.compareDocumentPosition(q) & 4 ? -1 : 1));
      for (const s of order) {
        const tn = s.firstChild;
        for (let i = 0; i < tn.data.length; i++) {
          const ch = tn.data[i];
          if (ch === ' ' || ch === '\u00A0') { if (seen) pending++; continue; }
          const r = boxOf(tn, i);
          if (!r) continue;
          seen = true;
          spaces += pending;
          pending = 0;
          right = Math.max(right, (r.right - seg.left) / k);
        }
      }
      const slack = limit - right - 0.3;
      if (!(spaces > 0) || !(slack > 0.05)) return;
      for (const s of order) { s.style.wordSpacing = pt(slack / spaces); s.opSpaced = true; }
    };
    const leftSide = side(-1), rightSide = side(1);
    if (leftSide.spans.length) spread(leftSide.spans, seg.x0);
    // the word after the spacer stays where it is
    const first = rightSide.spans[0];
    if (first) {
      const r = boxOf(first.firstChild, 0);
      if (r) gap.style.paddingLeft = pt(Math.max(0, parseFloat(gap.style.paddingLeft) + seg.x1 - (r.left - seg.left) / k));
    }
    // (a paragraph's last line isn't spread)
    if (rightSide.spans.length && rightSide.more) spread(rightSide.spans, seg.R);
  }

  /** Puts a spacer before the word that reaches across x0 on this piece of a line, so that the
   * word starts at x1. Returns false when there is nothing to move. */
  /**
   * Spaces that run into a shape hang there, taking no room, and the next word starts after the
   * shape (Publisher: "Llafar", 24 spaces, "Darllen" puts Darllen just past the box beside it; the
   * spaces don't carry on past it). The spaces go in a piece of their own pulled back to no width.
   */
  function hangSpaces(part, tn, c, x0, x1, fr, k, box, mkGap, leftW, rightW) {
    const span = part.span;
    const text = tn.data;
    let e = c;
    while (e < text.length && text[e] === ' ') e++;
    const r0 = box(c);
    const sx = r0 ? (r0.left - fr.left) / k : part.x0;
    if (sx >= x1 - 0.3) return false;
    const piece = (node, off) => {
      const s = span.cloneNode(false);
      s.appendChild(node);
      s.opLine = span.opLine;
      s.opRun = span.opRun;
      s.opTail = true;
      s.opBelow = span.opBelow;
      if (span.opOff != null) s.opOff = span.opOff + off;
      return s;
    };
    const before = tn.data.slice(0, c).replace(/[­\u200B]/g, '').length;
    const rest = tn.splitText(c);
    const after = e < text.length ? rest.splitText(e - c) : null;
    const hang = piece(rest, before);
    hang.opHang = true;
    span.after(hang);
    let w = 0;
    for (const r of hang.getClientRects()) w += r.width;
    hang.style.marginRight = pt(-w / k);
    const gap = mkGap(x1 - sx);
    gap.opSeg = { x0, x1, R: x1 + rightW, left: fr.left };
    hang.after(gap);
    if (after) {
      const tail = piece(after, before + (e - c));
      tail.style.overflowWrap = 'normal';
      gap.after(tail);
    }
    return true;
  }

  // What a spacer at the start of a line holds: a line can end before it (also after a hyphen, as it
  // couldn't before a word joiner) and after it. GAPHELD keeps the spacer and its word together.
  const GAPTEXT = '\u2063\u200B', GAPHELD = '\u2063\u2060';
  function placeGap(part, x0, x1, fr, k, leftW, rightW) {
    const span = part.span;
    const tn = span.firstChild && span.firstChild.nodeType === 3 ? span.firstChild : null;
    // The spacer is an empty copy of the text's own span, as wide as its left padding: a line
    // holding nothing else keeps its height, so a word that doesn't fit after the shape can move
    // down a line at a time, as in Publisher.
    const mkGap = (w) => {
      const g = span.cloneNode(false);
      g.className = 'op-wrap op-gap';
      g.removeAttribute('data-r');
      g.removeAttribute('data-field');
      g.contentEditable = 'false';
      g.style.paddingLeft = pt(Math.max(0, w));
      g.style.letterSpacing = '0';
      return g;
    };
    const rng = document.createRange();
    const box = (i) => {
      rng.setStart(tn, i);
      rng.setEnd(tn, i + 1);
      // a character at a line end can report a box on each line: the one on this line counts
      for (const r of rng.getClientRects()) if (r.bottom > part.top + 1 && r.top < part.bottom - 1 && r.width > 0) return r;
      return null;
    };
    let at = 0, startX = part.x0, longWord = false;
    if (tn && tn.data.length > 1 && !span.classList.contains('op-tab') && !(span.dataset && span.dataset.field)) {
      const text = tn.data;
      // the first character on this line that reaches past x0
      let c = -1, first = -1;
      for (let i = 0; i < text.length; i++) {
        const r = box(i);
        if (!r) continue;
        if (first < 0) first = i;
        if ((r.right - fr.left) / k > x0 + 0.3) { c = i; break; }
      }
      if (c < 0) return false;
      if (text[c] === ' ') return hangSpaces(part, tn, c, x0, x1, fr, k, box, mkGap, leftW, rightW);
      // back to the start of its word (not past the start of this line)
      let j = c;
      while (j > first && !/\s/.test(text[j - 1])) j--;
      if (j === first && first > 0 && !/\s/.test(text[first - 1]) && text[first - 1] !== '\u00AD') j = first; // a word carried on from the line above
      at = j;
      const r = box(Math.min(j, text.length - 1));
      if (r) startX = (r.left - fr.left) / k;
      // A "word" too long for any line (a row of underscores, say) is broken at line ends. It
      // doesn't hop over the shape: it keeps to the wider side (Publisher).
      let ws = c, we = c;
      while (ws > 0 && !/\s/.test(text[ws - 1])) ws--;
      while (we < text.length && !/\s/.test(text[we])) we++;
      const cb = box(c);
      const frameW = span.parentNode.getBoundingClientRect().width / k;
      longWord = !!cb && (we - ws) * cb.width / k > frameW;
      if (longWord && j === first) {
        if (leftW >= rightW && c > first) {
          // stay on the left: the line ends before the shape
          const rest = tn.splitText(c);
          const tail = span.cloneNode(false);
          tail.appendChild(rest);
          tail.opLine = span.opLine;
          tail.opRun = span.opRun;
          tail.opTail = true;
          tail.opBelow = span.opBelow;
          if (span.opOff != null) tail.opOff = span.opOff + tn.data.replace(/\u00AD/g, '').length;
          span.after(tail);
          const br = el('br', 'op-wrap op-gap');
          tail.before(br);
          return true;
        }
        // otherwise it starts after the shape (the spacer below)
      }
    }
    if (startX >= x1 - 0.3) return false;
    // the word already follows a spacer on this line (justified text moved it back): widen that
    const prev = at === 0 ? span.previousSibling : null;
    if (prev && prev.nodeType === 1 && prev.tagName === 'SPAN' && prev.classList.contains('op-gap')) {
      const g = prev.getClientRects()[0];
      if (g && g.bottom > part.top + 1 && g.top < part.bottom - 1) {
        prev.style.paddingLeft = pt(Math.max(0, parseFloat(prev.style.paddingLeft) + x1 - startX));
        return true;
      }
    }
    const gap = mkGap(x1 - startX);
    gap.opSeg = { x0, x1, R: x1 + rightW, left: fr.left };
    // (a word that starts its line: an empty box would be left at the end of the line above, and
    // the word behind the shape - 0.4.21, tools/makeprobe44.vbs. The word can still go on a line)
    if (startX <= fr.start + 0.5 && (at > 0 || span.previousSibling)) gap.textContent = GAPTEXT;
    let moved = span;
    if (at > 0) {
      // split the piece of text in two: the same formatting, the spacer between them
      const tail = span.cloneNode(false);
      const rest = tn.splitText(at);
      tail.appendChild(rest);
      tail.opLine = span.opLine;
      tail.opRun = span.opRun;
      tail.opTail = true;
      tail.opBelow = span.opBelow;
      if (span.opOff != null) tail.opOff = span.opOff + tn.data.replace(/\u00AD/g, '').length;
      span.after(tail);
      moved = tail;
    }
    // inside an unbroken run there is nowhere for the line to end before the spacer: end it
    if (longWord && moved.previousSibling) moved.before(el('br', 'op-wrap op-gap'));
    moved.before(gap);
    // A word that doesn't fit after the shape goes to the next line whole (Publisher only breaks
    // a word that is wider than the frame); browsers would break it to fill the space.
    if (!longWord) moved.style.overflowWrap = 'normal';
    // (a narrow spacer can find room at the end of the line above, without its word: together then,
    // unless the word doesn't fit after the shape)
    if (gap.textContent) {
      const g = gap.getClientRects()[0], m = moved.getClientRects()[0];
      if (g && m && g.bottom <= m.top + 1) {
        gap.textContent = GAPHELD;
        const m2 = moved.getClientRects()[0];
        if (!m2 || (m2.right - fr.left) / k > x1 + rightW + 0.5) gap.textContent = GAPTEXT;
      }
    }
    // where justified text moved the word a little, correct the spacer
    for (let n = 0; n < 2; n++) {
      const r = moved.getClientRects()[0];
      const g = gap.getClientRects()[0];
      if (!r || !g || r.top > g.bottom - 1) break; // the word went to the next line
      const off = x1 - (r.left - fr.left) / k;
      if (Math.abs(off) < 0.15) break;
      gap.style.paddingLeft = pt(Math.max(0, parseFloat(gap.style.paddingLeft) + off));
    }
    return true;
  }

  /** Splits a span of text before character `at`: returns the new span holding the rest (the
   * span itself when there is nothing to split off). */
  function splitSpan(span, at) {
    const tn = span.firstChild;
    if (!(at > 0) || !tn || tn.nodeType !== 3 || at >= tn.data.length) return span;
    const tail = span.cloneNode(false);
    tail.appendChild(tn.splitText(at));
    tail.opLine = span.opLine;
    tail.opRun = span.opRun;
    tail.opTail = true;
    tail.opBelow = span.opBelow;
    if (span.opOff != null) tail.opOff = span.opOff + tn.data.replace(/\u00AD/g, '').length;
    span.after(tail);
    return tail;
  }

  /**
   * Centred or right-aligned text beside a shape (`a` 0.5 or 1): the words that fit in the gap on
   * the left stay there, the line carries on in the gap on the right, and each part is centred
   * (or right-aligned) in its own gap, as in Publisher. Done with two spacers: one where the
   * line jumps the shape, one at its start.
   */
  function placeAligned(line, x0, x1, k, leftW, rightW, a) {
    const parts = line.parts.filter((q) => q.x1 - q.x0 > 0.01).sort((p, q) => p.x0 - q.x0);
    if (!parts.length) return false;
    const left = line.left;
    const start = parts[0].x0, X = start + leftW;
    const rng = document.createRange();
    const boxOf = (tn, i, part) => {
      rng.setStart(tn, i);
      rng.setEnd(tn, i + 1);
      for (const r of rng.getClientRects()) if (r.bottom > part.top + 1 && r.top < part.bottom - 1 && r.width > 0) return r;
      return null;
    };
    const textOf = (span) => (span.firstChild && span.firstChild.nodeType === 3 && !span.classList.contains('op-tab') && !(span.dataset && span.dataset.field) ? span.firstChild : null);
    // where the line starts, and the first word that doesn't fit before the shape
    let head = null, cut = null, splitX = null, sw = 0, lastSeen = null;
    for (const part of parts) {
      const tn = textOf(part.span);
      if (!tn) {
        if (!head) head = { span: part.span, at: 0 };
        if (part.x1 > X + 0.3) { cut = { span: part.span, at: 0 }; splitX = part.x0; break; }
        lastSeen = { span: part.span, end: null };
        continue;
      }
      const text = tn.data;
      let first = -1, c = -1, last = -1;
      for (let i = 0; i < text.length; i++) {
        const r = boxOf(tn, i, part);
        if (!r) continue;
        if (first < 0) first = i;
        last = i;
        if ((r.right - left) / k > X + 0.3) { c = i; break; }
      }
      if (first < 0) continue;
      if (!head) head = { span: part.span, at: first };
      if (c >= 0) {
        let j = c;
        while (j > first && !/\s/.test(text[j - 1])) j--;
        cut = { span: part.span, at: j };
        const r = boxOf(tn, j, part);
        splitX = r ? (r.left - left) / k : part.x0;
        if (j > first && /\s/.test(text[j - 1])) { const s = boxOf(tn, j - 1, part); if (s) sw = s.width / k; }
        break;
      }
      lastSeen = { span: part.span, end: last + 1, text };
    }
    if (!head) return false;
    if (!cut) {
      // the whole line fits before the shape: the right-hand part starts with the next line
      splitX = Math.max(...parts.map((q) => q.x1));
      if (lastSeen && lastSeen.end != null) {
        let e = lastSeen.end;
        while (e < lastSeen.text.length && /\s/.test(lastSeen.text[e])) e++;
        if (e < lastSeen.text.length) cut = { span: lastSeen.span, at: e };
      }
      if (!cut && lastSeen) {
        let nx = lastSeen.span.nextSibling;
        while (nx && nx.nodeType === 1 && nx.classList.contains('op-wrap')) nx = nx.nextSibling;
        if (nx && nx.nodeType === 1 && nx.tagName === 'SPAN') cut = { span: nx, at: 0 };
      }
    }
    const mk = (ref, w) => {
      const g = ref.cloneNode(false);
      g.className = 'op-wrap op-gap';
      g.removeAttribute('data-r');
      g.removeAttribute('data-field');
      g.contentEditable = 'false';
      g.style.letterSpacing = '0';
      g.style.textDecoration = 'none';
      g.style.background = 'none';
      // (a word joiner: an empty box could be left at the end of the line above)
      g.textContent = '\u2060';
      size(g, w);
      return g;
    };
    const size = (g, w) => { g.style.paddingLeft = pt(Math.max(0, w)); g.style.marginLeft = w < 0 ? pt(w) : ''; };
    const hole = x1 - x0;
    const lw = Math.max(0, splitX - start), ls = Math.max(0, leftW - lw);
    const sameSpot = cut && cut.span === head.span && cut.at === head.at;
    // the spacer over the shape: first as wide as keeps the right-hand part to its gap
    const mid = mk(head.span, hole + ls);
    if (sameSpot) mid.textContent = GAPHELD; // (it starts the line, which may be after a hyphen)
    let moved = null;
    if (cut) {
      moved = splitSpan(cut.span, cut.at);
      moved.before(mid);
      moved.style.overflowWrap = 'normal';
    } else {
      parts[parts.length - 1].span.after(mid);
    }
    // how much of the right-hand gap the words there take up
    let rw = 0;
    const g = mid.getClientRects()[0];
    if (g && moved) {
      rng.setStartBefore(moved);
      rng.setEndAfter(moved.parentNode.lastChild);
      for (const r of rng.getClientRects()) {
        if (r.width > 0 && r.top < g.bottom - 1 && r.bottom > g.top + 1 && r.left >= g.right - 0.5) rw = Math.max(rw, (r.right - g.right) / k);
      }
    }
    const rs = Math.max(0, rightW - rw);
    size(mid, hole + (1 - a) * ls + a * rs - a * sw);
    const lead = a * (ls - rs + sw);
    if (Math.abs(lead) > 0.1) {
      const at = sameSpot ? mid : splitSpan(head.span, head.at);
      const g0 = mk(head.span, lead);
      g0.textContent = GAPHELD;
      at.before(g0);
    }
    return true;
  }

  function buildFloats(flow) {
    const { cw } = flow.opWrap;
    // (shapes stay where they are when centred or bottom-aligned text starts lower: alignWrapped)
    const sh = flow.opWrap.shift || 0;
    // (a large first letter moves with its words)
    const rects = flow.opWrap.rects.map((r) => ({ x0: r.x0, x1: r.x1, y0: Math.max(0, r.y0 - (r.cap ? 0 : sh)), y1: r.y1 - (r.cap ? 0 : sh), cap: r.cap })).filter((r) => r.y1 > r.y0);
    for (const f of [...flow.querySelectorAll(':scope > .op-wrap')]) f.remove();
    // Cut the frame into horizontal slabs where the set of shapes doesn't change. In each, the
    // text keeps to one of the gaps the shapes leave (Publisher fills every gap wide enough; one
    // is what CSS floats can do): the widest, preferring the one the slab above used.
    const closed = (flow.opWrap.closed || []).map((q) => [Math.max(0, q[0] - sh), q[1] - sh]).filter((q) => q[1] > q[0]);
    const ys = Array.from(new Set(rects.flatMap((r) => [r.y0, r.y1]).concat(closed.flat()))).sort((a, b) => a - b);
    const slabs = [];
    flow.opWrap.slabs = slabs; // (for wholeWords: where the text's lines are narrowed, and how far)
    const holes = [];
    flow.opWrap.holes = holes;
    let prev = null;
    // the free gaps between the shapes overlapping [a, b]
    const gapsIn = (a, b) => {
      const xs = rects.filter((r) => r.y0 < b && r.y1 > a).map((r) => [Math.max(0, r.x0), Math.min(cw, r.x1)]).filter((q) => q[1] > q[0]).sort((u, v) => u[0] - v[0]);
      if (!xs.length) return null;
      const gaps = [];
      let x = 0;
      for (const [p, q] of xs) { if (p > x) gaps.push([x, p]); x = Math.max(x, q); }
      if (x < cw) gaps.push([x, cw]);
      return gaps;
    };
    // the narrowest gap worth using between a and b: wider beside rows of underscores (addWrap),
    // only where they are once settleGaps has measured that
    const bands = flow.opWrap.bands;
    const minAt = (a, b) => (!flow.opWrap.minGap ? 0 : !bands || bands.some((q) => q[0] < b && q[1] > a) ? flow.opWrap.minGap : 0);
    for (let i = 0; i + 1 < ys.length; i++) {
      const a = ys[i], b = ys[i + 1];
      if (b - a < 0.01) continue;
      const xs = gapsIn(a, b);
      let gap = [0, cw];
      // a stretch beside shapes closed for a word that didn't fit there (wholeWords)
      if (xs && closed.some((q) => q[0] < b - 0.005 && q[1] > a + 0.005)) {
        const lastC = slabs[slabs.length - 1];
        if (lastC && Math.abs(lastC.b - a) < 0.01 && lastC.L >= cw - 0.01) lastC.b = b;
        else slabs.push({ a, b, L: cw, R: cw });
        prev = null;
        continue;
      }
      const minGap = minAt(a, b);
      // gaps wide enough for a word: with two or more, the text uses all of them (the floats keep
      // it between the first and the last; fillHoles makes each line skip the shapes in between)
      const narrow = Math.max(MIN_GAP, minGap);
      const usable = xs && flow.opWrap.twoSided ? xs.filter((g) => g[1] - g[0] >= narrow) : null;
      if (usable && (flow.opWrap.align ? usable.length === 2 : usable.length >= 2)) {
        gap = [usable[0][0], usable[usable.length - 1][1]];
        for (let n = 0; n + 1 < usable.length; n++) {
          const h = { x0: usable[n][1], x1: usable[n + 1][0], y0: a, y1: b, leftW: usable[n][1] - usable[n][0], rightW: usable[n + 1][1] - usable[n + 1][0] };
          // the top of a shape (no hole of the slab above continues into this one)
          h.first = !holes.some((q) => Math.abs(q.y1 - a) < 0.01 && q.x0 < h.x1 && q.x1 > h.x0);
          holes.push(h);
        }
        const lastSlab = slabs[slabs.length - 1];
        if (lastSlab && Math.abs(lastSlab.b - a) < 0.01 && Math.abs(lastSlab.L - gap[0]) < 0.01 && Math.abs(lastSlab.R - gap[1]) < 0.01) lastSlab.b = b;
        else slabs.push({ a, b, L: gap[0], R: gap[1] });
        prev = null;
        continue;
      }
      if (xs) {
        let score = -Infinity;
        gap = [cw, cw];
        for (const g of xs) {
          if (g[1] - g[0] < minGap) continue; // (too narrow for this text)
          const keep = prev ? Math.max(0, Math.min(g[1], prev[1]) - Math.max(g[0], prev[0])) : 0;
          let s = g[1] - g[0] + 0.25 * keep;
          // (beside a large first letter: the words stay on its side of the shape)
          if (g[1] - g[0] >= MIN_GAP - 0.01 && rects.some((r) => r.cap && r.y0 < b && r.y1 > a && Math.abs(r.x1 - g[0]) < 0.01)) s += cw;
          if (s > score) { score = s; gap = g; }
        }
      }
      const last = slabs[slabs.length - 1];
      if (last && Math.abs(last.b - a) < 0.01 && Math.abs(last.L - gap[0]) < 0.01 && Math.abs(last.R - gap[1]) < 0.01) last.b = b;
      else slabs.push({ a, b, L: gap[0], R: gap[1] });
      prev = xs ? gap : null;
    }
    // one pair of floats per slab, each pair below the one before (an empty float keeps the space
    // between slabs)
    const frag = document.createDocumentFragment();
    let y = 0;
    const add = (side, w, h) => {
      const f = el('div', 'op-wrap');
      f.style.cssText = `float:${side};clear:${side === 'left' ? 'both' : 'none'};width:${pt(Math.max(0, w))};height:${pt(h)}`;
      frag.appendChild(f);
    };
    for (const s of slabs) {
      if (s.L <= 0.01 && s.R >= cw - 0.01) continue;
      if (s.a > y + 0.01) add('left', 0, s.a - y);
      add('left', s.L, s.b - s.a);
      if (s.R < cw - 0.01) add('right', cw - s.R, s.b - s.a);
      y = s.b;
    }
    flow.insertBefore(frag, flow.firstChild);
  }

  /** The lines of a laid-out flow: { top, h } in points from the top of the flow, and whether
   * the line starts a paragraph (with the paragraph's own top). */
  function flowLines(flow, k) {
    const fb = flow.getBoundingClientRect();
    const ft = fb.top;
    // in a frame with columns, a line in column c is c column-heights further down the strip
    const cols = flow.opCols;
    const down = (r) => (cols ? Math.max(0, Math.floor(((r.left - fb.left) / k + 0.5) / (cols.w + cols.gap))) * cols.h : 0);
    const out = [];
    for (const para of flow.children) {
      if (!para.classList.contains('op-para')) continue;
      const lines = [];
      for (const span of para.querySelectorAll('span')) {
        const l = span.opLine;
        if (!l || span.parentElement.closest('.op-obj')) continue; // (not the text in a table)
        for (const r of span.getClientRects()) {
          if (!r.height) continue;
          const base = (r.top - ft) / k + l.base + down(r);
          let line = lines.find((x) => Math.abs(x.base - base) < 0.6);
          if (!line) lines.push((line = { base, above: 0, below: 0 }));
          line.above = Math.max(line.above, l.top);
          line.below = Math.max(line.below, l.lh - l.top);
        }
      }
      lines.sort((a, b) => a.base - b.base);
      const after = parseFloat(para.style.marginBottom) || 0; // (set in pt by renderPara)
      // a table on a line of its own: the line is the table, and moves in steps of the font's
      // line height (Year 7 booklet p18)
      const obj = !lines.length && para.querySelector('.op-obj');
      if (obj && obj.opStep) {
        const r = obj.getBoundingClientRect();
        out.push({ top: (r.top - ft) / k - (obj.opShift || 0) + down(r), h: r.height / k, paraTop: cols ? NaN : (para.getBoundingClientRect().top - ft) / k, advance: obj.opStep });
        continue;
      }
      lines.forEach((l, i) => out.push({
        top: l.base - l.above,
        h: l.above + l.below,
        // (a paragraph cut across columns has no single top: only the frame's first line is known)
        paraTop: i !== 0 ? null : !cols ? (para.getBoundingClientRect().top - ft) / k : para === flow.querySelector('.op-para') ? 0 : NaN,
        // how far the next line starts below this one's top: its height and, for a paragraph's
        // last line, the space after the paragraph
        advance: l.above + l.below + (i === lines.length - 1 ? after : 0),
      }));
    }
    return out;
  }

  /**
   * An empty line needs no room beside a shape: Publisher leaves it where it is wherever the shape
   * leaves any gap at the side (Cymru p50: an empty line beside the top of a table 7pt in from the
   * frame's edge). The floats close gaps too narrow for words, so CSS pushes the line below the
   * shape; hold the paragraph at one line's height with its (invisible) space at the top.
   * releaseEmpty undoes this once text is typed into it.
   */
  function keepEmptyLines(flow, k) {
    const W = flow.opWrap;
    if (!W || W.cols || !W.rects) return;
    const fr = flow.getBoundingClientRect();
    for (const para of flow.children) {
      if (!para.classList.contains('op-para') || para.children.length !== 1) continue;
      const s = para.firstElementChild;
      if (!s.classList.contains('op-empty') || !s.opLine) continue;
      const l = s.opLine;
      const pr = para.getBoundingClientRect();
      if (pr.height / k <= l.lh + 0.5) continue; // not pushed
      const y0 = (pr.top - fr.top) / k, y1 = y0 + l.lh;
      const xs = W.rects.filter((r) => r.y0 < y1 && r.y1 > y0).map((r) => [Math.max(0, r.x0), Math.min(W.cw, r.x1)]).sort((a, b) => a[0] - b[0]);
      let x = 0, gap = 0;
      for (const [a, b] of xs) { gap = Math.max(gap, a - x); x = Math.max(x, b); }
      gap = Math.max(gap, W.cw - x);
      if (gap < 0.5) continue;
      para.opKept = { height: para.style.height, position: para.style.position, top: s.style.top, sPos: s.style.position, left: s.style.left };
      para.classList.add('op-kept');
      para.style.height = pt(l.lh);
      para.style.position = 'relative';
      s.style.position = 'absolute';
      s.style.left = '0';
      s.style.top = pt(l.top - l.base);
    }
  }

  /** A paragraph held by keepEmptyLines flows like any other again. */
  function releaseEmpty(para) {
    const o = para.opKept;
    if (!o) return;
    para.opKept = null;
    para.classList.remove('op-kept');
    para.style.height = o.height;
    para.style.position = o.position;
    const s = para.firstElementChild;
    if (s) { s.style.position = o.sPos; s.style.top = o.top; s.style.left = o.left; }
  }

  /**
   * Publisher keeps a frame's lines on a grid, one line height apart: a line that can't sit next
   * to a shape moves down a whole line at a time until it's clear, where CSS puts it right under
   * the shape. Lengthen the floats so such lines land where Publisher puts them.
   */
  /**
   * The wide gaps addWrap asks for beside rows of underscores apply only where those paragraphs
   * are: measure where they landed and build the floats again (other text then uses the narrower
   * gaps, and the rows may move: up to three rounds).
   */
  function settleGaps(flow, k) {
    const W = flow.opWrap;
    if (!W.minGap || W.cols || !W.long || !W.long.length) return;
    const paras = [...flow.children].filter((c) => c.classList.contains('op-para'));
    for (let pass = 0; pass < 3; pass++) {
      const top = flow.getBoundingClientRect().top;
      const sh = W.shift || 0;
      const bands = W.long.map((i) => paras[i]).filter(Boolean).map((p) => {
        const r = p.getBoundingClientRect();
        return [(r.top - top) / k - sh, (r.bottom - top) / k - sh];
      });
      if (W.bands && W.bands.length === bands.length && W.bands.every((q, j) => Math.abs(q[0] - bands[j][0]) < 0.5 && Math.abs(q[1] - bands[j][1]) < 0.5)) return;
      W.bands = bands;
      buildFloats(flow);
    }
  }

  /**
   * Publisher never leaves a piece of a word beside a shape: a word - or a row of underscores -
   * that doesn't fit the line a shape has narrowed moves down, line by line, until it fits whole;
   * only a word wider than a whole line is broken, on whole lines (Cymru textbook p52: "1.____"
   * starts under the love spoon, not beside it with its end on the next line; p6: a row of
   * underscores longer than the line, beside a picture that reaches down past the box, isn't
   * shown at all). The browser breaks such a word where it stands, so the stretch beside the
   * shape is closed from that line down to where the word fits, and the floats built again.
   */
  function wholeWords(flow, k) {
    const W = flow.opWrap;
    if (W.cols) return;
    for (let pass = 0; pass < 8; pass++) {
      const hit = brokenWord(flow, k);
      if (!hit) return;
      (W.closed = W.closed || []).push(hit);
      buildFloats(flow);
    }
  }

  /** The first word broken across lines beside a shape: the stretch [from, to] (points down the
   * flow, as the shapes' rectangles) to close so that it moves below, or null. */
  function brokenWord(flow, k) {
    const W = flow.opWrap;
    const slabs = W.slabs || [];
    if (!slabs.some((s) => s.R - s.L < W.cw - 0.5)) return null;
    const sh = W.shift || 0;
    const ft = flow.getBoundingClientRect().top;
    const rg = document.createRange();
    for (const span of flow.querySelectorAll('span')) {
      const l = span.opLine;
      const tn = span.firstChild;
      if (!l || !tn || tn.nodeType !== 3 || tn !== span.lastChild) continue;
      if (span.classList.contains('op-gap') || span.classList.contains('op-tab') || span.closest('.op-obj')) continue;
      if (span.getClientRects().length < 2) continue; // (all on one line)
      // the pieces a line can't end inside: no spaces, hyphens or hyphenation points
      const re = /[^\s­​-]{2,}/g;
      for (let m = re.exec(tn.data); m; m = re.exec(tn.data)) {
        // (the last box: a letter that starts a line can have an empty one at the end of the line before)
        const at = (i) => { rg.setStart(tn, i); rg.setEnd(tn, i + 1); const l = rg.getClientRects(); return l[l.length - 1]; };
        const first = at(m.index), last = at(m.index + m[0].length - 1);
        if (!first || !last || Math.abs(first.top - last.top) < 1) continue; // not broken
        // its first line, in the flow (below any shift for centred text)
        const top = (first.top - ft) / k + l.base - l.top - sh;
        const beside = slabs.filter((s) => s.a < top + l.lh - 0.3 && s.b > top + 0.3);
        if (!beside.some((s) => s.R - s.L < W.cw - 0.5)) continue; // a whole line: broken as Publisher breaks it
        rg.setStart(tn, m.index);
        rg.setEnd(tn, m.index + m[0].length);
        let width = 0;
        for (const r of rg.getClientRects()) width += r.width / k;
        const para = span.closest('.op-para');
        // (at least as wide as where it was broken: it didn't fit there, however little it lacked)
        const need = Math.max(Math.min(width, para ? para.getBoundingClientRect().width / k : W.cw) - 0.5, Math.min(...beside.map((s) => s.R - s.L)) + 0.01);
        // down through the stretches too narrow for it
        let to = top;
        for (const s of slabs) {
          if (s.b <= top + 0.6) continue;
          if (s.a > to + 0.6 || s.R - s.L >= need) break;
          to = s.b;
        }
        // (from a little inside its line: the measured top can be half a point out, and the
        // line above must stay - p6's "Wales." went down with the underscores)
        const from = top + Math.min(2, l.lh * 0.25);
        if (to <= from) continue;
        if ((W.closed || []).some((q) => q[0] <= from + sh + 0.01 && q[1] >= to + sh - 0.01)) continue; // (already closed: something else holds it)
        return [from + sh, to + sh];
      }
    }
    return null;
  }

  // Publisher only breaks a word when there is a good deal of room left on the line: its
  // "hyphenation zone", a quarter of an inch (0.3.89; none of the 175 broken words in the PDFs it
  // made of its own newsletters and leaflets had less). The browser breaks a word wherever a part
  // of it fits. Going down each paragraph, a word broken with less room than that is given back
  // whole to the next line, by taking out its hyphenation points.
  const ZONE = 18.25; // (points, from the end of the space; a little over for the measuring)
  function keepZone(root, k) {
    const rg = document.createRange();
    const rectAt = (tn, i) => { rg.setStart(tn, i); rg.setEnd(tn, i + 1); const l = rg.getClientRects(); return l[l.length - 1]; };
    for (const para of root.querySelectorAll('.op-para')) {
      if (para.textContent.indexOf('\u00ad') < 0) continue;
      // (measured as if to the left: justified and centred lines have their room elsewhere)
      const align = para.style.textAlign;
      if (align && align !== 'left') para.style.textAlign = 'left';
      for (const span of para.querySelectorAll('span')) {
        const tn = span.firstChild;
        if (!tn || tn.nodeType !== 3 || tn !== span.lastChild || tn.data.indexOf('\u00ad') < 0) continue;
        if (span.getClientRects().length < 2) continue; // (all on one line)
        const re = /[^\s]*\u00ad[^\s]*/g;
        for (let m = re.exec(tn.data); m; m = re.exec(tn.data)) {
          const at = m.index, word = m[0];
          const first = rectAt(tn, at), last = rectAt(tn, at + word.length - 1);
          if (!first || !last || last.top - first.top < first.height * 0.5) continue; // (not broken)
          // (a word alone on a line narrower than the zone too: beside a shape it then goes below,
          // wholeWords)
          if (!((lineEnd(para, first, k) - first.left) / k < ZONE)) continue;
          const whole = word.replace(/\u00ad/g, '');
          tn.replaceData(at, word.length, whole);
          re.lastIndex = at + whole.length;
        }
      }
      para.style.textAlign = align;
    }
  }
  // A single word that Publisher fitted to its box ("Best fit") may be a hair too wide here: its
  // last letter would go to a line of its own, out of sight. Its letters are moved together
  // instead, by up to a twenty-fifth of the line in all.
  function keepFitted(root, k) {
    for (const flow of root.querySelectorAll('.op-flow')) {
      if (!flow.opFitted) continue;
      for (const span of flow.querySelectorAll('.op-para > span:only-child')) {
        const tn = span.firstChild;
        if (!tn || tn !== span.lastChild || tn.nodeType !== 3 || !/^\S{2,60}$/.test(tn.data) || span.getClientRects().length < 2) continue;
        const line = span.parentNode.getBoundingClientRect().width / k, was = span.style.letterSpacing;
        span.style.whiteSpace = 'nowrap';
        const over = span.getBoundingClientRect().width / k - line;
        if (over > 0 && over < line / 25) span.style.letterSpacing = `${((parseFloat(was) || 0) - (over + 0.2) / tn.data.length).toFixed(3)}pt`;
        else if (over >= line / 25) span.style.whiteSpace = '';
      }
    }
  }
  /** Takes the turns and flips off an element and what it is in, to measure it upright; returns
   * what puts them back. */
  function upright(node) {
    const was = [];
    for (let n = node; n && !n.classList.contains('op-page'); n = n.parentElement) if (n.style.transform) { was.push([n, n.style.transform]); n.style.transform = 'none'; }
    return () => { for (const [n, t] of was) n.style.transform = t; };
  }
  /** The large first letters among a flow's own paragraphs, with what `renderPara` noted of them. */
  const capsOf = (flow) => [...flow.children].filter((p) => p.classList.contains('op-para')).map((p) => [p, p.querySelector(':scope > .op-drop')]).filter(([, w]) => w && w.opCapBox);
  /**
   * Large first letters in words that flow round shapes (0.4.21; tools/makeprobe43.vbs). As a
   * float of its own such a letter would come no higher than the lowest shape: it stood beside
   * other lines than its paragraph's. Here it is one more thing the words flow round, at the start
   * of its paragraph, to the right of a shape that is there. Returns whether any has moved.
   */
  function placeCaps(flow, k) {
    const W = flow.opWrap, caps = capsOf(flow);
    if (!caps.length) return false;
    const before = W.rects;
    if (before.some((r) => r.cap)) { W.rects = before.filter((r) => !r.cap); buildFloats(flow); }
    let moved = false;
    caps.forEach(([para, w], n) => {
      const c = w.opCapBox, s = w.style;
      // (from the paragraph's own corner: where its first line is moves with the shapes)
      para.style.position = 'relative';
      Object.assign(s, { float: 'none', display: 'block', position: 'absolute', margin: '0', top: '0', left: pt(c.indent) });
      const fr = flow.getBoundingClientRect(), pr = para.getClientRects()[0];
      if (!pr) return;
      const col = flow.opCols ? Math.max(0, Math.floor(((pr.left - fr.left) / k + 0.5) / (flow.opCols.w + flow.opCols.gap))) : 0;
      const top = (pr.top - fr.top) / k - (W.shift || 0) + (flow.opCols ? col * flow.opCols.h : 0);
      // (by the shapes alone: a stretch closed for a word that is too long for the room beside the
      // letter moves that word down, not the letter - tools/makeprobe44.vbs)
      const shut = W.closed;
      if (shut) { W.closed = null; buildFloats(flow); W.closed = shut; }
      const slabs = W.slabs || [], holes = W.holes || [], cw = W.cw, left = para.opLeft || 0;
      // (where a shape leaves no room for the letter, it and its words start below that)
      let y = top, x = left, found = false;
      for (let i = 0; i <= slabs.length + holes.length && !found; i++) {
        const here = slabs.filter((q) => q.a < y + c.tall - 0.1 && q.b > y + 0.1);
        // (a shape with words on both sides: to its right, where there is too little room before it)
        const inWay = holes.filter((h) => h.y0 < y + c.tall - 0.1 && h.y1 > y + 0.1).sort((p, q) => p.x0 - q.x0);
        x = Math.max(left, ...here.map((q) => q.L - Math.min(0, c.indent)));
        for (const h of inWay) if (h.x0 < x + c.indent + c.wide + MIN_GAP && h.x1 > x + c.indent) x = h.x1 - Math.min(0, c.indent);
        found = x + c.indent + c.wide + MIN_GAP <= Math.min(cw, ...here.map((q) => q.R));
        if (found) break;
        const next = Math.min(...here.map((q) => q.b), ...inWay.map((h) => h.y1));
        if (!(next > y) || next === Infinity) break;
        y = next;
      }
      if (!found) { y = top; x = left; }
      s.left = pt(x - left + c.indent);
      s.top = pt(y - top);
      const rect = { cap: true, n, x0: 0, x1: Math.min(cw, x + c.indent + c.wide), y0: y + (y > 0.05 ? 0.1 : 0), y1: y + c.tall };
      // (the words of a letter that stands up start at its foot there too)
      if (y > top + 0.1) W.rects.push({ cap: true, x0: 0, x1: cw, y0: top + (top > 0.05 ? 0.1 : 0), y1: y + c.up });
      W.rects.push(rect);
      buildFloats(flow);
      w.opCapAt = y;
      const old = before.find((q) => q.n === n);
      if (!old || Math.abs(old.y0 - rect.y0) > 0.3 || Math.abs(old.x1 - rect.x1) > 0.3 || w.opCapTop == null || Math.abs(w.opCapTop - top) > 0.3) moved = true;
      w.opCapTop = top; // (the paragraph above can take more lines each time: its words jump the shapes too)
    });
    // (all as they were: with the heights snapWrap gave them)
    if (!moved && before.some((r) => r.cap)) { W.rects = before; buildFloats(flow); }
    return moved;
  }
  /** While typing: the letters again, when words before them have pushed their paragraphs along. */
  function capsAgain(flow) {
    const W = flow.opWrap;
    if (!W) return;
    const now = capsOf(flow).length, other = W.rects.filter((r) => r.n != null).length !== now;
    // (a letter that is gone leaves no room behind)
    if (other) { W.rects = W.rects.filter((r) => !r.cap); buildFloats(flow); }
    if (!now || (flow.opCols && !other)) return;
    const back = upright(flow);
    const fr = flow.getBoundingClientRect(), k = flow.offsetWidth ? fr.width / flow.offsetWidth * 96 / 72 : 0;
    if (k > 0 && (other || capsOf(flow).some(([, w]) => Math.abs((w.getBoundingClientRect().top - fr.top) / k - (flow.opWrap.shift || 0) - (w.opCapAt || 0)) > 0.5))) placeCaps(flow, k);
    back();
  }

  /** Where the line a piece of text (its rectangle) is on ends: the paragraph's edge, or the shape
   * the text makes way for. */
  function lineEnd(para, r, k) {
    // (in columns, the paragraph's part in this one)
    const part = [...para.getClientRects()].find((q) => q.left <= r.left + 1 && q.right >= r.left && q.top <= r.top + 1 && q.bottom >= r.bottom - 1);
    let end = (part || para.getBoundingClientRect()).right;
    const flow = para.closest('.op-flow'), W = flow && flow.opWrap;
    if (W && !W.cols && W.slabs) {
      const f = flow.getBoundingClientRect(), top = (r.top - f.top) / k - (W.shift || 0), bottom = (r.bottom - f.top) / k - (W.shift || 0);
      for (const s of W.slabs) if (s.a < bottom - 1 && s.b > top + 1) end = Math.min(end, f.left + s.R * k);
    }
    return end;
  }

  function snapWraps(flows, k) {
    for (const flow of flows) {
      if (!flow.isConnected || !flow.opWrap) continue;
      const back = capsOf(flow).length ? upright(flow) : null; // (a turned box: measured upright)
      for (let go = 0; go < 8; go++) if (!(placeCaps(flow, k) || !go)) break; else snapWrap(flow, k);
      if (back) back();
    }
  }
  function snapWrap(flow, k) {
    settleGaps(flow, k);
    wholeWords(flow, k);
    alignWrapped(flow, k);
    fillHoles(flow, k);
    keepEmptyLines(flow, k);
    let snapped = false;
    const done = new Set();
    for (let pass = 0; pass < 8; pass++) {
      const lines = flowLines(flow, k);
      let changed = false;
      for (let i = 0; i < lines.length; i++) {
        const L = lines[i];
        const expect = L.paraTop != null ? L.paraTop : i > 0 ? lines[i - 1].top + lines[i - 1].h : null;
        if (expect == null || !(L.top - expect >= 0.5) || L.h < 1) continue;
        // (at least one: a line pushed down a fraction of a point still moves a whole line)
        const steps = Math.max(1, Math.ceil((L.top - expect) / L.advance - 0.02));
        const extra = expect + steps * L.advance - L.top;
        if (extra < 0.3) continue;
        // The frame's first line, pushed down from the very top by a shape, with no room in
        // the frame for a line at the next whole step: Publisher puts it straight under the
        // shape (Cymru p27: a box whose top 133pt lie under a rectangle; one line of 10pt at
        // 134.3pt, where whole lines would put it at 139.4pt and outside the 145.8pt of the box)
        if (i === 0 && L.paraTop != null && L.paraTop < 0.5 && flow.opWrap.room != null && L.top + extra + L.h > flow.opWrap.room + 0.375 && !flow.opValign) continue;
        // the shape it was pushed under
        const r = flow.opWrap.rects.find((q) => !done.has(q) && Math.abs(q.y1 - L.top) < 1.2);
        if (!r) continue;
        done.add(r);
        r.y1 += extra;
        changed = true;
        break;
      }
      if (!changed) break;
      snapped = true;
      buildFloats(flow);
    }
    if (snapped) {
      // (a shape made longer to put a line on the grid narrows that stretch again: a word
      // moved below the shape must stay whole there too - Cymru p52)
      wholeWords(flow, k);
      fillHoles(flow, k); // the floats changed: place the spacers again
    }
    alignWrapped(flow, k);
  }

  /**
   * Centred or bottom-aligned text in a frame with shapes in the way: the floats standing for
   * the shapes would count towards the height of the text if the flex box aligned it, so the text
   * is laid out from the top and moved down here by the space left under its last line.
   */
  function alignWrapped(flow, k) {
    if (!flow.opValign) return;
    const box = flow.parentElement;
    const cs = getComputedStyle(box);
    const avail = box.getBoundingClientRect().height / k - (parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)) * 0.75;
    for (let i = 0; i < 4; i++) {
      const lines = flowLines(flow, k);
      if (!lines.length) return;
      const cur = flow.opWrap.shift || 0;
      const last = lines[lines.length - 1];
      let height = last.top + last.h - cur - (flow.opExtra || 0);
      for (const [, w] of capsOf(flow)) height = Math.max(height, (w.getBoundingClientRect().top - flow.getBoundingClientRect().top) / k - cur + w.opCapBox.high + w.opCapBox.after);
      const off = Math.max(0, (avail - height) / (flow.opValign === 'middle' ? 2 : 1));
      if (Math.abs(off - cur) < 0.2) return;
      flow.opWrap.shift = off;
      flow.style.paddingTop = pt(off);
      buildFloats(flow);
    }
  }

  /**
   * Text turned on its side (0.3.60; Publisher's "text direction", TextBody.rotate 90 or 270):
   * the text is set out in a box as wide as the frame is tall and as tall as it is wide, and
   * that box is turned a quarter turn in the frame - to the right, the lines run down the frame
   * and follow each other from right to left (measured with tools/makeprobe10.ps1). The turn is
   * only put on once the text is laid out (turnText: tab stops and the lines that fit are
   * measured on the box upright).
   */
  const turnOf = (body, frame) => (frame && body && (body.rotate === 90 || body.rotate === 270) ? body.rotate : 0);
  function turnText(root) {
    for (const t of root.querySelectorAll('.op-turn')) if (t.opTurn) t.style.transform = t.opTurn;
  }

  /** The "(Continued on page 2)" and "(Continued from page 1)" notices of a linked frame
   * (0.3.79), where there is a box for the text to go on to or come from: each takes a line of
   * the frame - the first, or the last that fits - and stands on that line's baseline
   * (tools/makeprobe18.vbs). The text after "Continued from" starts as many whole lines
   * down as the notice and the space after it need (0.4.2: that is an empty line). [{ top, y, room, node }] */
  function noticesOf(body, ctx, frame, m) {
    const chain = (body.continued_on || body.continued_from) && ctx.storyFrames ? ctx.storyFrames.get(body.story) : null;
    if (!chain) return [];
    const at = chain.findIndex((f) => (f.shape.text.chain || 0) === (body.chain || 0));
    const story = chain[0].shape.text.paras || [];
    let run = null;
    for (const p of story) { run = p.runs.find((r) => !r.object && /\S/.test(r.text || '')); if (run) { run = { r: run, p }; break; } }
    if (at < 0 || !run) return [];
    const single = lineEm(run.r.font, run.r.bold, run.r.italic) * run.r.size;
    const lh = run.p.spacing_exact ? run.p.spacing : run.p.spacing * single;
    const base = pubBaseline(run.r, run.p, single, lh, cssMetrics(run.r.font, run.r.bold, run.r.italic));
    const h = frame.h - m[1] - m[3];
    const out = [];
    const add = (para, other, top) => {
      // (none to its own page, or to a box beside the pages: a linked box moved there, 0.4.22)
      if (!other || other.page === chain[at].page || other.page < 0) return;
      if (!para || !para.runs || !para.runs.length || h < 2 * lh) return;
      const need = (para.spacing_exact ? para.spacing : para.spacing * lineEm(para.runs[0].font, para.runs[0].bold, para.runs[0].italic) * para.runs[0].size) + (para.before || 0) + (para.after || 0);
      const more = !top ? 0 : Math.max(0, Math.min(Math.ceil(need / lh - 0.02) - 1, Math.floor(h / lh) - 2)) * lh;
      const page = ctx.pageNumber;
      ctx.pageNumber = ctx.pageTextOf(other.page);
      const node = renderPara(Object.assign({}, para, { before: 0, after: 0, drop: null }), Object.assign({}, ctx, { editable: false, numberOff: false, noHyphen: true }));
      ctx.pageNumber = page;
      const r = para.runs[0];
      const em = lineEm(r.font, r.bold, r.italic) * r.size;
      const own = pubBaseline(r, para, em, para.spacing_exact ? para.spacing : para.spacing * em, cssMetrics(r.font, r.bold, r.italic));
      const line = top ? 0 : Math.max(1, Math.floor((h - single + 0.375) / lh)) * lh;
      out.push({ top, y: m[1] + line + base - own, room: (top ? lh : h - line) + more, node });
    };
    add(body.continued_from, chain[at - 1], true);
    add(body.continued_on, chain[at + 1], false);
    return out;
  }

  function renderTextBody(body, ctx, frame, area) {
    const box = el('div', 'op-text');
    const owner = body;
    const turned = turnOf(body, frame);
    let m = body.margins;
    // text keeps clear of the outline: all of it when it's drawn inside the edge, half otherwise
    const lw = frame && frame.line ? (frame.line.inset && insetShape(frame) ? frame.line.width : frame.line.width / 2) : 0;
    // and of the shape's own edges (an ellipse holds its text in a smaller rectangle)
    const a = area || [0, 0, frame ? frame.w : 0, frame ? frame.h : 0];
    const inner = frame ? [a[0], a[1], frame.w - a[2], frame.h - a[3]] : [0, 0, 0, 0];
    if (lw || inner.some((v) => v)) {
      m = m.map((v, i) => v + lw + Math.max(0, inner[i]));
      body = Object.assign({}, body, { margins: m });
    }
    // (the margins stay with the frame's sides: turned to the right, the text's left is the
    // frame's top, its top the frame's right...)
    if (turned) {
      m = turned === 90 ? [m[1], m[2], m[3], m[0]] : [m[3], m[0], m[1], m[2]];
      body = Object.assign({}, body, { margins: m });
      frame = Object.assign(Object.create(Object.getPrototypeOf(frame)), frame, { w: frame.h, h: frame.w, opTurnedFrom: frame });
    }
    const notices = frame ? noticesOf(body, ctx, frame, m) : [];
    if (notices.length) {
      // (in columns the first notice is at the top of the first one only)
      const split = columnsOf(body, frame);
      for (const n of notices) if (n.top && split) { n.first = n.room; n.wide = split.w; }
      m = notices.reduce((v, n) => (n.first ? v : n.top ? [v[0], v[1] + n.room, v[2], v[3]] : [v[0], v[1], v[2], v[3] + n.room]), m);
      body = Object.assign({}, body, { margins: m });
    }
    box.style.padding = `${pt(m[1])} ${pt(m[2])} ${pt(m[3])} ${pt(m[0])}`;
    box.style.justifyContent = body.valign === 'middle' ? 'center' : body.valign === 'bottom' ? 'flex-end' : 'flex-start';
    // (kept and put back: a frame inside this text - an inline text box - sets its own)
    const noHyphen = ctx.noHyphen;
    ctx.noHyphen = !!body.no_hyphen || (!!frame && frame.w < 30);
    const flow = renderFlow(body.paras, ctx, owner);
    ctx.noHyphen = noHyphen;
    if (body.paras.some((p) => p.runs.some((r) => /ss\d|swsh|salt/.test(r.letters || '')))) box.classList.add('op-swash');
    flow.opOwner = owner;
    flow.opFitted = body.fit === 'best' || body.fit === 'shrink';
    if (ctx.editable && frame && frame.kind === 'text' && !owner.chain && body.paras.every((p) => p.runs.every((r) => !r.object && !/\S/.test(r.text)))) flow.classList.add('op-blank');
    // Centring and bottom alignment leave out the extra line spacing under the last line
    // (measured: tools/makeprobe4.ps1)
    if (body.valign === 'middle' || body.valign === 'bottom') {
      const last = body.paras[body.paras.length - 1];
      if (last && !last.spacing_exact && last.spacing > 1) {
        const extra = Math.max(0, ...last.runs.filter((r) => !r.object).map((r) => (last.spacing - 1) * lineEm(r.font, r.bold, r.italic) * r.size));
        if (extra > 0) { flow.style.marginBottom = pt(-extra); flow.opExtra = extra; }
      }
    }
    // columns: the text runs down one and carries on at the top of the next (what doesn't fit
    // the last one is hidden, as text that doesn't fit a frame is)
    const cols = columnsOf(body, frame);
    if (cols) {
      flow.style.columnCount = cols.n;
      flow.style.columnGap = pt(cols.gap);
      flow.style.columnFill = 'auto';
      flow.style.height = pt(cols.h);
      flow.style.marginBottom = '';
      flow.opCols = cols; // { n, w, gap, h }
      box.style.justifyContent = 'flex-start';
    }
    const first = notices.find((n) => n.first);
    if (first && cols) { flow.classList.add('op-under'); flow.style.setProperty('--op-under', pt(first.first)); }
    // (turned text doesn't make way for other objects)
    const wraps = frame && ctx.wraps && !turned ? ctx.wraps.get(frame) : null;
    if (wraps && wraps.length) addWrap(flow, Object.assign({}, body, { wrap: wraps }), frame);
    if (flow.opWrap && ctx.wrapFlows) {
      ctx.wrapFlows.push(flow);
      if (!cols && (body.valign === 'middle' || body.valign === 'bottom')) {
        flow.opValign = body.valign;
        box.style.justifyContent = 'flex-start';
      }
    }
    box.appendChild(flow);
    for (const n of notices) {
      const holder = el('div', 'op-notice');
      holder.contentEditable = 'false';
      holder.style.cssText = `position:absolute;left:${pt(m[0])};${n.wide ? `width:${pt(n.wide)}` : `right:${pt(m[2])}`};top:${pt(n.y)}`;
      holder.appendChild(n.node);
      box.appendChild(holder);
    }
    if (turned) {
      // (frame.w and frame.h are the turned box's here: the frame's height and width)
      const turn = el('div', 'op-turn');
      turn.style.width = pt(frame.w);
      turn.style.height = pt(frame.h);
      turn.opTurn = turned === 90 ? `translateX(${pt(frame.h)}) rotate(90deg)` : `translateY(${pt(frame.w)}) rotate(-90deg)`;
      turn.appendChild(box);
      return turn;
    }
    return box;
  }

  // ---- shapes ------------------------------------------------------------------------------

  let gradId = 0;

  const HEX16 = /^[0-9a-f]{16}$/i;
  /** The dots of a pattern fill: [x, y] of each set bit. */
  function patternDots(bits) {
    const out = [];
    for (let y = 0; y < 8; y++) {
      const row = parseInt(bits.slice(y * 2, y * 2 + 2), 16);
      for (let x = 0; x < 8; x++) if (row & (0x80 >> x)) out.push([x, y]);
    }
    return out;
  }
  // (a pattern dot is 0.75 pt: an 8-dot tile is 6 pt, as Publisher draws it at 96 dots per inch)
  const PATTERN_DOT = 0.75;
  /** A pattern as a picture for a CSS background (page backgrounds). */
  function patternCss(f) {
    const back = /^#[0-9a-f]{6}$/i.test(f.back || '') ? f.back : '#ffffff';
    const rects = patternDots(f.pattern).map(([x, y]) => `<rect x='${x}' y='${y}' width='1' height='1'/>`).join('');
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' shape-rendering='crispEdges'><rect width='8' height='8' fill='${back}'/><g fill='${f.color}'>${rects}</g></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / ${pt(8 * PATTERN_DOT)} ${pt(8 * PATTERN_DOT)} repeat`;
  }

  // ---- blends of colours (0.4.2; model.rs Fill::blend, measured on tools/makeprobe33.vbs and 34)
  const erf = (x) => {
    const k = 1 / (1 + 0.3275911 * Math.abs(x));
    const y = 1 - ((((1.061405429 * k - 1.453152027) * k + 1.421413741) * k - 0.284496736) * k + 0.254829592) * k * Math.exp(-x * x);
    return x < 0 ? -y : y;
  };
  const bellSum = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
  const blendEase = (t) => (bellSum((t - 0.5) / 0.25) - bellSum(-2)) / (bellSum(2) - bellSum(-2));
  function mixLight(a, b, k) {
    const lin = (h, i) => { const s = parseInt(h.slice(i, i + 2), 16) / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return '#' + [1, 3, 5].map((i) => {
      const l = lin(a, i) + (lin(b, i) - lin(a, i)) * k, s = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
      return Math.max(0, Math.min(255, Math.round(s * 255))).toString(16).padStart(2, '0');
    }).join('');
  }
  /** A blend's colours and where each lies (0-1), with a soft one's steps put in. */
  function blendStops(f) {
    const stops = (Array.isArray(f.stops) && f.stops.length > 2 ? f.stops : [[f.color, 0], [f.color2, 1]]).filter((s) => Array.isArray(s) && HEX6.test(s[0] || '') && isFinite(s[1]));
    if (f.blend !== 'soft' || stops.length < 2 || stops.length > 40) return stops;
    const out = [stops[0]];
    for (let i = 1; i < stops.length; i++) {
      const [a, p] = stops[i - 1], [b, q] = stops[i];
      for (let j = 1; j < 12; j++) out.push([mixLight(a, b, blendEase(j / 12)), Math.round((p + (q - p) * j / 12) * 1e4) / 1e4]);
      out.push(stops[i]);
    }
    return out;
  }
  /** The colour `t` (0-1) of the way along a list of stops. */
  function colorAt(stops, t) {
    let i = 1;
    while (i < stops.length - 1 && stops[i][1] < t) i++;
    const [a, p] = stops[i - 1], [b, q] = stops[i], k = q > p ? Math.max(0, Math.min(1, (t - p) / (q - p))) : 1;
    return '#' + [1, 3, 5].map((j) => Math.round(parseInt(a.slice(j, j + 2), 16) * (1 - k) + parseInt(b.slice(j, j + 2), 16) * k).toString(16).padStart(2, '0')).join('');
  }
  /** A blend running out from a box in the shape (Fill::rect), as boxes one inside the other in
   * a unit square; or, with an outline `d` for a shape w × h, as smaller and smaller copies of it. */
  function nestedBlend(f, d, w, h) {
    const N = 64, [l, t, r, b] = f.rect.map((v) => Math.max(0, Math.min(1, +v || 0))), out = [];
    const stops = blendStops(f);
    const cx = (l + r) / 2 * w, cy = (t + b) / 2 * h;
    for (let i = N; i > 0; i--) {
      const k = i / N, fill = colorAt(stops, 1 - (i - 0.5) / N);
      if (d) {
        if (i === N) out.push(svgEl('rect', { x: -w, y: -h, width: 3 * w, height: 3 * h, fill }));
        else out.push(svgEl('path', { d, fill, transform: `translate(${(cx * (1 - k)).toFixed(3)} ${(cy * (1 - k)).toFixed(3)}) scale(${k.toFixed(4)})` }));
        continue;
      }
      const x0 = l * (1 - k), y0 = t * (1 - k), x1 = r + (1 - r) * k, y1 = b + (1 - b) * k;
      // (its edges on the shape's go a little over them)
      const e = 0.002;
      out.push(svgEl('rect', { x: (x0 - e).toFixed(4), y: (y0 - e).toFixed(4), width: (x1 - x0 + 2 * e).toFixed(4), height: (y1 - y0 + 2 * e).toFixed(4), fill }));
    }
    return out;
  }
  const nested = (f) => f.radial && Array.isArray(f.rect) && f.rect.length === 4 && blendStops(f).length > 1;

  /** What is cut off the picture a shape is filled with (model.rs `Fill::crop`), or null. */
  const fillCut = (f) => (Array.isArray(f.crop) && f.crop.length === 4 && f.crop.every((v) => v >= 0 && v < 0.99) && f.crop[0] + f.crop[2] < 0.99 && f.crop[1] + f.crop[3] < 0.99 ? f.crop : null);
  /** A fill that isn't one plain colour as a CSS background (the page's, a table cell's), or null.
   * `url(i)`: the address of picture i. */
  function fillCss(f, url) {
    // (only plain colours: this goes into a style)
    const hex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
    if (!f) return null;
    // (from Publisher: a little past the cell on every side, as in a shape: fillPlace)
    const out = f.upright ? FILL_OUT : 0, over = out ? `calc(100% + ${pt(2 * out)}) calc(100% + ${pt(2 * out)})` : '100% 100%';
    const spread = (css) => (out ? `${css} center / ${over} no-repeat` : css);
    if (Number.isInteger(f.image)) {
      const u = url(f.image), t = Array.isArray(f.tile) && f.tile.length === 2 && f.tile.every((v) => v >= 1 && v < 5000) ? f.tile : null;
      const c = t ? null : fillCut(f);
      if (u && c) { // (CSS places a picture bigger than its box by how much is off each side)
        const at = (a, b) => (a + b > 0 ? (a / (a + b)) * 100 : 50);
        return `url("${u}") ${at(c[0], c[2])}% ${at(c[1], c[3])}% / ${100 / (1 - c[0] - c[2])}% ${100 / (1 - c[1] - c[3])}% no-repeat`;
      }
      return !u ? null : t ? `url("${u}") ${out ? `${pt(-out)} ${pt(-out)}` : '0 0'} / ${pt(t[0])} ${pt(t[1])} repeat` : `url("${u}") center / ${over} no-repeat`;
    }
    if (!hex(f.color)) return null;
    if (HEX16.test(f.pattern || '')) return patternCss(f);
    if (!hex(f.color2)) return null;
    if (nested(f)) {
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1' preserveAspectRatio='none' width='100' height='100'>${nestedBlend(f).map((n) => n.outerHTML.replace(/"/g, "'").replace(/ xmlns='[^']*'/, '')).join('')}</svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / ${over} no-repeat`;
    }
    const stops = blendStops(f);
    // (from corner to corner: CSS says that by the corner's name)
    const turn = ((Number(f.angle) || 0) % 360 + 360) % 360, corner = f.blend && { 45: 'top right', 135: 'bottom right', 225: 'bottom left', 315: 'top left' }[turn];
    if (corner) return spread(`linear-gradient(to ${corner}, ${stops.map(([c, at]) => `${c} ${Math.round(at * 1000) / 10}%`).join(', ')})`);
    return spread(f.radial
      ? `radial-gradient(closest-side, ${[...stops].reverse().map(([c, at]) => `${c} ${Math.round((1 - at) * 1000) / 10}%`).join(', ')})`
      : `linear-gradient(${Number(f.angle) || 0}deg, ${stops.map(([c, at]) => `${c} ${Math.round(at * 1000) / 10}%`).join(', ')})`);
  }

  // ---- fills that stay upright (0.4.22; measured on tools/makeprobe45.vbs to 47)
  // Publisher doesn't turn or flip a blend, picture, texture or pattern with its shape: it lies
  // upright on the page, over the box round the turned shape and FILL_OUT (and half the outline)
  // past it on every side. Fills from Publisher files say so (`Fill::upright`); OpenPub's own turn.
  const FILL_OUT = 2.5;
  let turnedBy = null; // how the groups round the object being drawn turn and flip it (a DOMMatrix)
  const spun = (s) => { const m = new DOMMatrix(); if (s.rotation) m.rotateSelf(+s.rotation || 0); if (s.flip_h || s.flip_v) m.scaleSelf(s.flip_h ? -1 : 1, s.flip_v ? -1 : 1); return m; };
  /** The upright box a fill lies over: its size, and how the shape turns inside it. */
  function uprightBox(s, w, h, turn) {
    const m = turn || spun(s), out = 2 * FILL_OUT + (s.line ? +s.line.width || 0 : 0);
    return { m, W: Math.abs(m.a) * w + Math.abs(m.c) * h + out, H: Math.abs(m.b) * w + Math.abs(m.d) * h + out };
  }
  /** Where the fill of `node` lies when that isn't simply its own box: { W, H, at } - a box W x H and
   * the transform that puts it in the node's own measures. Null: over its own box, as SVG does.
   * (Letters: their own box is as high as the font, so a blend would start and end outside them.) */
  function fillPlace(node, f, s) {
    if (!s || f.shaped || !(s.w > 0 && s.h > 0)) return null;
    const letters = node.tagName === 'text', wa = letters || node.hasAttribute('data-wa');
    // (letters on a curve reach past the shape: a picture or boxes in boxes there cover them all)
    const [x, y, w, h] = node.opArea && (f.image != null || nested(f)) ? node.opArea : [0, 0, s.w, s.h];
    const at = new DOMMatrix();
    if (node.opTurn) at.multiplySelf(node.opTurn.inverse());
    if (!f.upright) {
      if (!wa || HEX16.test(f.pattern || '') || (Array.isArray(f.tile) && f.image != null)) return null;
      at.translateSelf(x, y);
      return isFinite(at.a) ? { W: w, H: h, at } : null;
    }
    const own = spun(s), b = uprightBox(s, w, h, turnedBy ? turnedBy.multiply(own) : own);
    at.translateSelf(x + w / 2, y + h / 2).multiplySelf(b.m.inverse()).translateSelf(-b.W / 2, -b.H / 2);
    return isFinite(at.a) ? { W: b.W, H: b.H, at } : null;
  }
  const matrixText = (m) => `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => +v.toFixed(6)).join(' ')})`;
  function paint(node, shape, svg) {
    const f = shape.fill, place = f && shape.own ? fillPlace(node, f, shape.own) : null;
    if (f && f.image == null && HEX16.test(f.pattern || '') && /^#[0-9a-f]{6}$/i.test(f.color)) {
      const id = 'opp' + (++gradId);
      const u = PATTERN_DOT, p = svgEl('pattern', { id, patternUnits: 'userSpaceOnUse', width: 8 * u, height: 8 * u });
      if (place) p.setAttribute('patternTransform', matrixText(place.at));
      p.appendChild(svgEl('rect', { width: 8 * u, height: 8 * u, fill: /^#[0-9a-f]{6}$/i.test(f.back || '') ? f.back : '#ffffff' }));
      for (const [x, y] of patternDots(f.pattern)) p.appendChild(svgEl('rect', { x: x * u, y: y * u, width: u, height: u, fill: f.color, 'shape-rendering': 'crispEdges' }));
      const defs = svgEl('defs', {});
      defs.appendChild(p);
      svg.appendChild(defs);
      node.setAttribute('fill', `url(#${id})`);
      if (f.opacity < 1) node.setAttribute('fill-opacity', f.opacity);
    } else if (f && Number.isInteger(f.image) && IMAGE_URL) {
      // A picture spread over the shape; a texture (marble, wood...) repeated at its own size
      // from the shape's top left. (Spread over the letters of WordArt: close, on lettering.)
      const id = 'opi' + (++gradId);
      const lettering = node.tagName === 'text' || node.hasAttribute('data-wa');
      const t = !lettering && Array.isArray(f.tile) && f.tile.length === 2 && f.tile.every((v) => v >= 1 && v < 5000) ? f.tile : null;
      const p = t ? svgEl('pattern', { id, patternUnits: 'userSpaceOnUse', width: t[0], height: t[1] })
        : place ? svgEl('pattern', { id, patternUnits: 'userSpaceOnUse', width: place.W, height: place.H })
          : svgEl('pattern', { id, patternContentUnits: 'objectBoundingBox', width: 1, height: 1 });
      if (place) p.setAttribute('patternTransform', matrixText(place.at));
      const pw = !t && place ? place.W : 1, ph = !t && place ? place.H : 1;
      const im = svgEl('image', { width: t ? t[0] : pw, height: t ? t[1] : ph, preserveAspectRatio: 'none' });
      const cut = t || lettering ? null : fillCut(f);
      if (cut) {
        const w = pw / (1 - cut[0] - cut[2]), h = ph / (1 - cut[1] - cut[3]);
        for (const [k, v] of [['x', -cut[0] * w], ['y', -cut[1] * h], ['width', w], ['height', h]]) im.setAttribute(k, v);
      }
      im.setAttribute('href', IMAGE_URL(f.image));
      p.appendChild(im);
      const defs = svgEl('defs', {});
      defs.appendChild(p);
      svg.appendChild(defs);
      node.setAttribute('fill', `url(#${id})`);
      if (f.opacity < 1) node.setAttribute('fill-opacity', f.opacity);
    } else if (f && f.image == null) {
      if (f.color2) {
        const id = 'opg' + (++gradId);
        // (more than two colours: WordArt's rainbow, chrome and gold styles)
        const stops = blendStops(f);
        let g;
        if (nested(f)) {
          const d = f.shaped && shape.w > 0 && shape.h > 0 && ![undefined, 0, 1, 75, 201, 202].includes(shape.shape_type) ? node.getAttribute('d') : null;
          g = d ? svgEl('pattern', { id, patternUnits: 'userSpaceOnUse', x: -shape.w, y: -shape.h, width: 3 * shape.w, height: 3 * shape.h, viewBox: `${-shape.w} ${-shape.h} ${3 * shape.w} ${3 * shape.h}` })
            : place ? svgEl('pattern', { id, patternUnits: 'userSpaceOnUse', width: place.W, height: place.H, viewBox: '0 0 1 1', preserveAspectRatio: 'none', patternTransform: matrixText(place.at) })
              : svgEl('pattern', { id, patternContentUnits: 'objectBoundingBox', width: 1, height: 1 });
          for (const n of nestedBlend(f, d, shape.w, shape.h)) g.appendChild(n);
        } else if (f.radial) {
          // from the edges (the first colour) in to the middle
          g = svgEl('radialGradient', { id, cx: 0.5, cy: 0.5, r: 0.5 });
          for (const [c, at] of [...stops].reverse()) g.appendChild(svgEl('stop', { offset: 1 - at, 'stop-color': c }));
        } else {
          const a = ((f.angle || 0) - 90) * Math.PI / 180;
          // (from corner to corner; 0.4.2)
          const far = f.blend ? Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)) : 1;
          const dx = Math.cos(a) / 2 * far, dy = Math.sin(a) / 2 * far;
          g = svgEl('linearGradient', { id, x1: 0.5 - dx, y1: 0.5 - dy, x2: 0.5 + dx, y2: 0.5 + dy });
          for (const [c, at] of stops) g.appendChild(svgEl('stop', { offset: at, 'stop-color': c }));
        }
        // (over the upright box, or the letters' own: a unit square made that large)
        if (place && !nested(f)) { g.setAttribute('gradientUnits', 'userSpaceOnUse'); g.setAttribute('gradientTransform', matrixText(place.at.scale(place.W, place.H))); }
        const defs = svgEl('defs', {});
        defs.appendChild(g);
        svg.appendChild(defs);
        node.setAttribute('fill', `url(#${id})`);
      } else {
        node.setAttribute('fill', f.color);
      }
      if (f.opacity < 1) node.setAttribute('fill-opacity', f.opacity);
    } else {
      node.setAttribute('fill', 'none');
    }
    const l = shape.line;
    if (l) {
      node.setAttribute('stroke', l.color);
      node.setAttribute('stroke-width', l.width);
      const w = Math.max(l.width, 0.5);
      const dash = { 1: [3, 1], 2: [1, 1], 3: [3, 1, 1, 1], 4: [3, 1, 1, 1, 1, 1], 5: [1, 1], 6: [4, 3], 7: [8, 3], 8: [4, 3, 1, 3], 9: [8, 3, 1, 3], 10: [8, 3, 1, 3, 1, 3] }[l.dash];
      // round ends: the caps add half the width at each end of a dash, so dots come out round
      // and as far apart as square ones would be (Publisher's "round dot": 0x1d7 = 0; style 5)
      const round = l.round || l.dash === 5;
      if (round) node.setAttribute('stroke-linecap', 'round');
      if (dash) node.setAttribute('stroke-dasharray', dash.map((d, i) => (round ? (i % 2 ? d * w + w : Math.max(0.01, d * w - w)) : d * w)).join(' '));
    } else {
      node.setAttribute('stroke', 'none');
    }
  }

  // Shape outlines come from shapes.js (OpenPubGeometry); these are the fallbacks for shapes it
  // doesn't know, in the same form.
  function ellipsePath(x, y, w, h) {
    const rx = w / 2, ry = h / 2;
    return `M${x} ${y + ry}A${rx} ${ry} 0 1 1 ${x + w} ${y + ry}A${rx} ${ry} 0 1 1 ${x} ${y + ry}Z`;
  }
  function fallbackGeometry(shape) {
    const w = shape.w, h = shape.h;
    const adj = (i, d) => (shape.adjust && shape.adjust[i] != null ? shape.adjust[i] : d);
    const box = [0, 0, w, h];
    const one = (d, text) => ({ paths: [{ d, fill: true, stroke: true }], text: text || box });
    switch (shape.shape_type) {
      case 3: {
        const ix = w * 0.1464, iy = h * 0.1464;
        return one(ellipsePath(0, 0, w, h), [ix, iy, w - ix, h - iy]);
      }
      case 2: {
        const r = Math.min(w, h) * adj(0, 3600) / 21600, i = r * 0.29289;
        return one(`M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`, [i, i, w - i, h - i]);
      }
      case 4:
        return one(`M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`, [w / 4, h / 4, w * 3 / 4, h * 3 / 4]);
      case 5: {
        const a = w * adj(0, 10800) / 21600;
        return one(`M${a} 0L${w} ${h}L0 ${h}Z`, [a / 2, h / 2, (a + w) / 2, h]);
      }
      case 6:
        return one(`M0 0L${w} ${h}L0 ${h}Z`, [w / 12, h * 7 / 12, w * 7 / 12, h * 11 / 12]);
      case 13: {
        const ax = w * adj(0, 16200) / 21600, ay = h * adj(1, 5400) / 21600;
        return one(`M0 ${ay}L${ax} ${ay}L${ax} 0L${w} ${h / 2}L${ax} ${h}L${ax} ${h - ay}L0 ${h - ay}Z`, [0, ay, ax + (w - ax) * ay / h, h - ay]);
      }
      case 20: case 32:
        return { paths: [{ d: `M0 0L${w} ${h}`, fill: false, stroke: true }], text: box, ends: lineEnds([[0, 0], [w, h]]) };
      case 33:
        return { paths: [{ d: `M0 0H${w}V${h}`, fill: false, stroke: true }], text: box, ends: lineEnds([[0, 0], [w, 0], [w, h]]) };
      case 34: {
        const a = w * adj(0, 10800) / 21600;
        return { paths: [{ d: `M0 0H${a}V${h}H${w}`, fill: false, stroke: true }], text: box, ends: lineEnds([[0, 0], [a, 0], [a, h], [w, h]]) };
      }
      case 37: case 38: {
        const a = w * adj(0, 10800) / 21600;
        return { paths: [{ d: `M0 0C${a} 0 ${a} ${h} ${w} ${h}`, fill: false, stroke: true }], text: box, ends: lineEnds([[0, 0], [a, 0], [a, h], [w, h]]) };
      }
      case 202: case 1: case 75: case 201: case 0:
        return one(`M0 0H${w}V${h}H0Z`);
      default:
        return null;
    }
  }
  /** End points of a polyline and the directions pointing out of it, for arrowheads. */
  function lineEnds(pts) {
    const dir = (a, b) => {
      const dx = a[0] - b[0], dy = a[1] - b[1], l = Math.hypot(dx, dy) || 1;
      return { dx: dx / l, dy: dy / l };
    };
    const n = pts.length;
    let i = 1;
    while (i < n - 1 && Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]) < 0.01) i++;
    let j = n - 2;
    while (j > 0 && Math.hypot(pts[j][0] - pts[n - 1][0], pts[j][1] - pts[n - 1][1]) < 0.01) j--;
    return {
      start: Object.assign({ x: pts[0][0], y: pts[0][1] }, dir(pts[0], pts[i])),
      end: Object.assign({ x: pts[n - 1][0], y: pts[n - 1][1] }, dir(pts[n - 1], pts[j])),
    };
  }
  function geometryOf(shape) {
    let g = null;
    if (window.OpenPubGeometry) {
      try { g = window.OpenPubGeometry(shape); } catch (e) { g = null; }
    }
    return g || fallbackGeometry(shape) || fallbackGeometry(Object.assign({}, shape, { shape_type: 1 }));
  }

  // Arrowheads (Office styles: 1 triangle, 2 stealth, 3 diamond, 4 oval, 5 open).
  function arrowHead(style, wSize, lSize, lw, end, color) {
    const k = [2, 3, 5];
    const lwB = Math.max(lw, 1);
    const hw = (k[wSize] != null ? k[wSize] : 3) * lwB / 2, len = (k[lSize] != null ? k[lSize] : 3) * lwB;
    const { x, y, dx, dy } = end;
    const px = -dy, py = dx; // perpendicular
    const P = (along, across) => `${x + dx * along + px * across} ${y + dy * along + py * across}`;
    let d, fill = color, stroke = 'none';
    switch (style) {
      case 2: d = `M${P(0, 0)}L${P(-len, hw)}L${P(-len * 0.6, 0)}L${P(-len, -hw)}Z`; break;
      case 3: d = `M${P(len / 2, 0)}L${P(0, hw)}L${P(-len / 2, 0)}L${P(0, -hw)}Z`; break;
      case 4: return svgEl('ellipse', { cx: x, cy: y, rx: Math.max(hw, len / 2), ry: Math.max(hw, len / 2), fill: color });
      case 5: {
        // (two strokes that meet in a point at the line's end; 0.4.2, tools/makeprobe34.vbs)
        const wide = hw * 2 / Math.sqrt(3), tip = openTip(wSize, lSize, lw);
        d = `M${P(-len - tip, wide)}L${P(-tip, 0)}L${P(-len - tip, -wide)}`; fill = 'none'; stroke = color; break;
      }
      default: d = `M${P(0, 0)}L${P(-len, hw)}L${P(-len, -hw)}Z`;
    }
    const node = svgEl('path', { d, fill, stroke });
    if (stroke !== 'none') { node.setAttribute('stroke-width', lw); node.setAttribute('stroke-linejoin', 'miter'); node.setAttribute('stroke-miterlimit', '10'); node.setAttribute('stroke-linecap', 'round'); }
    return node;
  }
  /** How far the strokes of an open arrowhead meet behind its tip. */
  function openTip(wSize, lSize, lw) {
    const k = [2, 3, 5], a = Math.atan((k[wSize] || 3) / Math.sqrt(3) / (k[lSize] || 3));
    return lw / (2 * Math.sin(a));
  }
  /** How far a line should stop short of its end so it doesn't poke through the arrowhead. */
  function arrowInset(style, lSize, lw, wSize) {
    const k = [2, 3, 5];
    const len = (k[lSize] != null ? k[lSize] : 3) * Math.max(lw, 1);
    return style === 1 ? len * 0.9 : style === 2 ? len * 0.55 : style === 5 ? openTip(wSize == null ? 1 : wSize, lSize, lw) : 0;
  }

  function transformOf(shape, flips) {
    const t = [];
    if (shape.rotation) t.push(`rotate(${shape.rotation}deg)`);
    if (flips && (shape.flip_h || shape.flip_v)) t.push(`scale(${shape.flip_h ? -1 : 1}, ${shape.flip_v ? -1 : 1})`);
    return t.join(' ');
  }

  function shadeColor(hex, k) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m || !k) return hex;
    const n = parseInt(m[1], 16);
    const ch = (v) => Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k));
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('');
  }

  /** Publisher keeps an inset outline inside the edge of closed shapes (seen on rectangles,
   * frames, rounded rectangles and callouts); lines and connectors have no inside. */
  function insetShape(shape) {
    return shape.kind !== 'line' && ![20, 32, 33, 34, 35, 36, 37, 38, 39, 40].includes(shape.shape_type);
  }

  /** Keeps a line as thick all the way round when its path is stretched. The browser then takes
   * the width as CSS pixels, not as the drawing's points: a 15 pt frame came out 11 pt (0.3.89). */
  function evenStroke(node) {
    node.setAttribute('vector-effect', 'non-scaling-stroke');
    for (const at of ['stroke-width', 'stroke-dasharray']) {
      const v = node.getAttribute(at);
      if (v) node.setAttribute(at, v.split(' ').map((n) => +(parseFloat(n) * 96 / 72).toFixed(3)).join(' '));
    }
  }

  /** The same for letters: the browser stretches their outline with them whatever it is told, and
   * so it came out a third too thick, and thicker the wider they were (0.4.13). It is made
   * thinner by as much as the letter is enlarged (`by`: what its group adds to that). */
  function evenLetter(node, by) {
    const t = node.transform.baseVal.consolidate(), m = t && t.matrix;
    const f = Math.sqrt(Math.abs((m ? m.a * m.d - m.b * m.c : 1) * (by || 1))) || 1;
    for (const at of ['stroke-width', 'stroke-dasharray']) {
      const v = node.getAttribute(at);
      if (v) node.setAttribute(at, v.split(' ').map((n) => +(parseFloat(n) / f).toFixed(3)).join(' '));
    }
  }

  const STRAIGHT = /^M[-\d.e ,]+L?[-\d.e ,]+$/i; // the path of a straight line
  /** Draws one layer (fills or strokes) of a shape's geometry into an SVG element. */
  function drawPaths(svg, shape, geo, layer) {
    const lw = shape.line ? shape.line.width : 0;
    for (const p of geo.paths) {
      if (layer === 'fill' && (p.fill === false || !shape.fill)) continue;
      if (layer === 'stroke' && (p.stroke === false || !shape.line)) continue;
      const node = svgEl('path', { d: p.d });
      if (p.evenodd) node.setAttribute('fill-rule', 'evenodd');
      if (layer === 'fill') {
        paint(node, { fill: p.shade ? Object.assign({}, shape.fill, { color: shadeColor(shape.fill.color, p.shade) }) : shape.fill, w: shape.w, h: shape.h, shape_type: shape.shape_type, own: shape }, svg);
        svg.appendChild(node);
        continue;
      }
      paint(node, { line: shape.line }, svg);
      // (the dashes round a box start at its bottom left and go right first, as in Publisher)
      if (shape.line.dash && [0, 1, 75, 201, 202].includes(shape.shape_type) && geo.paths.length === 1) node.setAttribute('d', `M0 ${shape.h}H${shape.w}V0H0Z`);
      node.setAttribute('fill', 'none');
      node.setAttribute('stroke-linejoin', geo.join || 'miter');
      node.setAttribute('stroke-miterlimit', '10');
      const l = shape.line;
      // an inset outline is drawn inside the edge: shrink the path by half the line width
      const inset = l.inset && insetShape(shape) && shape.w > lw && shape.h > lw && p.fill !== false;
      const scaleAbout = (by) => `translate(${by} ${by}) scale(${(shape.w - 2 * by) / shape.w} ${(shape.h - 2 * by) / shape.h})`;
      const compound = l.compound || 0;
      const strands = { 1: [[0, 1 / 3], [2 / 3, 1]], 2: [[0, 0.6], [0.8, 1]], 3: [[0, 0.2], [0.4, 1]], 4: [[0, 1 / 6], [1 / 3, 2 / 3], [5 / 6, 1]] }[compound];
      // a straight line: the strands side by side, the first on the right of its direction (on
      // the left when it is flipped one way; 0.4.2, tools/makeprobe33.vbs)
      if (strands && p.fill === false && geo.ends && STRAIGHT.test(p.d) && (shape.w > 0 || shape.h > 0)) {
        const side = !!shape.flip_h !== !!shape.flip_v ? 1 : -1;
        const len = Math.hypot(shape.w, shape.h), nx = side * shape.h / len, ny = -side * shape.w / len;
        for (const [a, b] of strands) {
          const n = node.cloneNode(), off = (0.5 - (a + b) / 2) * lw;
          n.setAttribute('stroke-width', (b - a) * lw);
          n.setAttribute('transform', `translate(${nx * off} ${ny * off})`);
          svg.appendChild(n);
        }
        continue;
      }
      if (compound && p.fill !== false && shape.w > 3 * lw && shape.h > 3 * lw) {
        // double / thick-thin / thin-thick / triple lines: separate strokes inside one band
        const parts = strands || [[0, 1]];
        const base = inset ? 0 : -lw / 2;
        for (const [a, b] of parts) {
          const n = node.cloneNode();
          n.setAttribute('stroke-width', (b - a) * lw);
          evenStroke(n);
          n.setAttribute('transform', scaleAbout(base + (a + b) / 2 * lw));
          svg.appendChild(n);
        }
        continue;
      }
      if (inset || l.shift > 0) {
        evenStroke(node);
        node.setAttribute('transform', scaleAbout(inset ? lw / 2 : l.shift));
      }
      svg.appendChild(node);
    }
    if (layer === 'stroke' && shape.line && geo.ends) {
      const l = shape.line;
      for (const [which, style, ws, ls] of [['start', l.start_arrow, l.start_arrow_w, l.start_arrow_l], ['end', l.end_arrow, l.end_arrow_w, l.end_arrow_l]]) {
        if (!style) continue;
        svg.appendChild(arrowHead(style, ws == null ? 1 : ws, ls == null ? 1 : ls, l.width, geo.ends[which], l.color));
      }
    }
  }

  /** Shortens an open path's ends so the line stops under its arrowheads. */
  function trimForArrows(shape, geo) {
    const l = shape.line;
    if (!l || !geo.ends || (!l.start_arrow && !l.end_arrow)) return geo;
    const cut = (e, style, ls, ws) => {
      const by = arrowInset(style, ls == null ? 1 : ls, l.width, ws);
      return by ? { x: e.x - e.dx * by, y: e.y - e.dy * by } : null;
    };
    const s = l.start_arrow ? cut(geo.ends.start, l.start_arrow, l.start_arrow_l, l.start_arrow_w) : null;
    const e = l.end_arrow ? cut(geo.ends.end, l.end_arrow, l.end_arrow_l, l.end_arrow_w) : null;
    if (!s && !e) return geo;
    const paths = geo.paths.map((p) => {
      if (p.fill !== false) return p;
      let d = p.d;
      // replace the first move-to and the last coordinate pair
      if (s) d = d.replace(/^M\s*[-\d.e]+[ ,]+[-\d.e]+/i, `M${s.x} ${s.y}`);
      if (e) d = d.replace(/([-\d.e]+)[ ,]+([-\d.e]+)\s*$/i, `${e.x} ${e.y}`).replace(/([HV])\s*([-\d.e]+)\s*$/i, (m, cmd) => (cmd.toUpperCase() === 'H' ? `H${e.x}` : `V${e.y}`));
      return Object.assign({}, p, { d });
    });
    return Object.assign({}, geo, { paths });
  }

  function renderShape(shape, ctx, parent) {
    if (shape.hidden) return; // (hidden in the Objects list, 0.3.72)
    if (shape.kind === 'group') {
      const g = el('div', 'op-shape op-group');
      g.opShape = shape;
      if (runLink(shape)) g.title = linkTitle(shape.link);
      g.style.cssText = 'left:0;top:0;width:0;height:0';
      if (shape.rotation || shape.flip_h || shape.flip_v) {
        g.style.transformOrigin = `${pt(shape.x + shape.w / 2)} ${pt(shape.y + shape.h / 2)}`;
        g.style.transform = transformOf(shape, true);
      }
      const round = turnedBy;
      turnedBy = round ? round.multiply(spun(shape)) : spun(shape);
      try { for (const c of shape.children || []) renderShape(c, ctx, g); } finally { turnedBy = round; }
      parent.appendChild(g);
      return;
    }
    if (shape.kind === 'table') {
      parent.appendChild(renderTable(shape, ctx));
      return;
    }
    // (not 'op-' + kind: 'op-text' is the clipping text body, and a frame's outline reaches
    // outside the frame)
    // (a mail merge being previewed: the frame has the person's own picture in it)
    const own = shape;
    if (shape.merge_picture && window.OpenPub.mergeRow && window.OpenPub.mergePicture) shape = window.OpenPub.mergePicture(shape) || shape;
    const d = el('div', 'op-shape op-kind-' + shape.kind);
    d.opShape = own;
    if (runLink(shape)) d.title = linkTitle(shape.link);
    d.dataset.seq = shape.seq;
    d.style.left = pt(shape.x);
    d.style.top = pt(shape.y);
    d.style.width = pt(shape.w);
    d.style.height = pt(shape.h);
    // a line flipped once is mirrored after it's turned (Publisher), which turns it the other way
    const oneFlip = !!shape.flip_h !== !!shape.flip_v;
    const tr = transformOf(shape.kind === 'line' && oneFlip && shape.rotation ? Object.assign({}, shape, { rotation: -shape.rotation }) : shape, false);
    if (tr) d.style.transform = tr;

    // (an SVG without height isn't painted: give lines at least 1pt)
    const W = Math.max(shape.w, 1), H = Math.max(shape.h, 1);
    const mkSvg = () => {
      // (stretched to its box: a line's 1pt, rounded to the screen, would shrink its length too)
      const s = svgEl('svg', { class: 'op-svg', width: pt(W), height: pt(H), viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
      if (shape.flip_h || shape.flip_v) s.style.transform = `scale(${shape.flip_h ? -1 : 1}, ${shape.flip_v ? -1 : 1})`;
      // (mirrored about its own middle, not that of the 1pt it is given)
      if (shape.w < 1 || shape.h < 1) s.style.transformOrigin = `${pt(shape.w / 2)} ${pt(shape.h / 2)}`;
      return s;
    };
    let geo = geometryOf(shape);
    // a 3-D shape: its front is painted as the light falls on it (0.3.99)
    const solid = solidOf(shape), front = solid ? solid.front : shape;
    // (the outline of a filled one goes all the way round)
    if (solid && geo.join) geo = Object.assign({}, geo, { join: null }); // (its corners are sharp)
    if (solid && shape.fill) geo = Object.assign({}, geo, { paths: geo.paths.map((p) => (p.fill === false || /z\s*$/i.test(p.d) ? p : Object.assign({}, p, { d: p.d + 'Z' }))) });
    if (solid && solid.bar) { /* (no arrowheads) */ } else if (shape.kind === 'line' || geo.paths.every((p) => p.fill === false)) geo = trimForArrows(shape, geo);

    if (shape.wordart) {
      const svg = renderWordArt(shape, mkSvg());
      d.appendChild(svg);
      depth3d(shape, d, svg);
      addShadow(d, shape, ctx);
      addLooks(d, shape);
      parent.appendChild(d);
      return;
    }
    // fill first, then picture, then text, then the outline on top
    if (shape.fill && shape.kind !== 'line') {
      const bg = mkSvg();
      drawPaths(bg, front, geo, 'fill');
      d.appendChild(bg);
    }
    if (shape.image != null) {
      const pic = el('div', 'op-pic');
      const img = el('img');
      img.src = ctx.imageUrl(shape.image);
      img.alt = shape.alt || '';
      img.draggable = false;
      // a see-through picture sent to a PDF as a JPEG: its see-through parts come from a mask
      const mask = ctx.imageMask && ctx.imageMask(shape.image);
      if (mask) {
        const m = `url("${mask}") 0 0 / 100% 100% no-repeat`;
        img.style.webkitMask = m;
        img.style.mask = m;
        img.opMask = mask; // (loaded before printing: app.js loadPictures)
      }
      const c = shape.crop || [0, 0, 0, 0];
      const iw = shape.w / Math.max(0.01, 1 - c[0] - c[2]);
      const ih = shape.h / Math.max(0.01, 1 - c[1] - c[3]);
      // Publisher shows photos as stored, but browsers turn them the way the camera recorded
      // (EXIF orientation, even with image-orientation: none for file: pictures): undo that
      const info = ctx.images && ctx.images[shape.image];
      const orient = (info && info.orientation) || 1;
      const holder = el('div');
      holder.style.cssText = `position:absolute;left:${pt(-c[0] * iw)};top:${pt(-c[1] * ih)};width:${pt(iw)};height:${pt(ih)}`;
      const turned = orient >= 5;
      img.style.width = pt(turned ? ih : iw);
      img.style.height = pt(turned ? iw : ih);
      img.style.left = pt(turned ? (iw - ih) / 2 : 0);
      img.style.top = pt(turned ? (ih - iw) / 2 : 0);
      const turn = { 2: 'scaleX(-1)', 3: 'rotate(180deg)', 4: 'scaleY(-1)', 5: 'rotate(90deg) scaleY(-1)', 6: 'rotate(270deg)', 7: 'rotate(90deg) scaleX(-1)', 8: 'rotate(90deg)' }[orient];
      if (turn) img.style.transform = turn;
      // adjustments made in OpenPub
      const fl = [];
      if (shape.brightness) fl.push(`brightness(${Math.max(0, 1 + shape.brightness / 100)})`);
      if (shape.contrast) fl.push(`contrast(${Math.max(0, 1 + shape.contrast / 100)})`);
      if (shape.gray) fl.push('grayscale(1)');
      // ...and in Publisher (0.3.60, model.rs Shape::lum_contrast): one straight line for every
      // colour value, which CSS's own brightness() isn't - an SVG filter, in the picture's own
      // colour space
      // a picture in shades of one colour (0.3.89; Publisher's Recolor Picture): each point is as
      // far from that colour to white as it is light (how light red, green and blue are: measured
      // on tools/makeprobe24.vbs's colour chart, 0.3.90)
      let recolour = '';
      if (shape.recolor && /^#[0-9a-f]{6}$/i.test(shape.recolor.color || '')) {
        const id = 'opl' + (++gradId);
        const defs = svgEl('svg', { class: 'op-svg', width: 0, height: 0 });
        const f = svgEl('filter', { id, 'color-interpolation-filters': 'sRGB', x: 0, y: 0, width: 1, height: 1 });
        const row = (i) => { const c = parseInt(shape.recolor.color.slice(i, i + 2), 16) / 255; return [0.2126, 0.7152, 0.0722].map((k) => (k * (1 - c)).toFixed(4)).join(' ') + ' 0 ' + c.toFixed(4); };
        f.appendChild(svgEl('feColorMatrix', { type: 'matrix', values: `${row(1)} ${row(3)} ${row(5)} 0 0 0 1 0` }));
        defs.appendChild(f);
        d.appendChild(defs);
        recolour = `url(#${id})`;
      }
      const lc = shape.lum_contrast > 0 ? Math.min(100, shape.lum_contrast) : 1, lb = Math.max(-0.5, Math.min(0.5, +shape.lum_bright || 0));
      if (Math.abs(lc - 1) > 0.0005 || Math.abs(lb) > 0.0005) {
        const id = 'opl' + (++gradId);
        const defs = svgEl('svg', { class: 'op-svg', width: 0, height: 0 });
        const f = svgEl('filter', { id, 'color-interpolation-filters': 'sRGB', x: 0, y: 0, width: 1, height: 1 });
        const ct = svgEl('feComponentTransfer', {});
        const lin = { type: 'linear', slope: lc.toFixed(4), intercept: ((1 - lc) / 2 + (1 + lc) * lb).toFixed(4) };
        for (const ch of ['feFuncR', 'feFuncG', 'feFuncB']) ct.appendChild(svgEl(ch, lin));
        f.appendChild(ct);
        defs.appendChild(f);
        d.appendChild(defs);
        fl.unshift(`url(#${id})`);
      }
      if (recolour) fl.splice(Math.abs(lc - 1) > 0.0005 || Math.abs(lb) > 0.0005 ? 1 : 0, 0, recolour);
      if (fl.length) img.style.filter = fl.join(' ');
      // a see-through picture (a watermark behind text)
      if (shape.transparency > 0) img.style.opacity = String(1 - Math.min(0.95, shape.transparency));
      // a picture given a shape (ellipse, star...) shows inside its outline
      const outline = ![0, 1, 75, 201, 202].includes(shape.shape_type) && geo.paths.filter((p) => p.fill !== false);
      if (outline && outline.length) {
        const id = 'opc' + (++gradId);
        const defs = svgEl('svg', { class: 'op-svg', width: 0, height: 0 });
        const cp = svgEl('clipPath', { id, clipPathUnits: 'userSpaceOnUse' });
        for (const p of outline) cp.appendChild(svgEl('path', Object.assign({ d: p.d, transform: `scale(${96 / 72})` }, p.evenodd ? { 'clip-rule': 'evenodd' } : {})));
        defs.appendChild(cp);
        d.appendChild(defs);
        pic.style.clipPath = `url(#${id})`;
      }
      holder.appendChild(img);
      if (shape.flip_h || shape.flip_v) pic.style.transform = `scale(${shape.flip_h ? -1 : 1}, ${shape.flip_v ? -1 : 1})`;
      pic.appendChild(holder);
      d.appendChild(pic);
    }
    let area = geo.text;
    if (area && shape.flip_h) area = [shape.w - area[2], area[1], shape.w - area[0], area[3]];
    if (area && shape.flip_v) area = [area[0], shape.h - area[3], area[2], shape.h - area[1]];
    if (shape.border_art && shape.text) {
      // text keeps inside a picture border
      const b = Math.min(shape.border_art.size, shape.w / 3, shape.h / 3);
      const a = area || [0, 0, shape.w, shape.h];
      area = [Math.max(a[0], b), Math.max(a[1], b), Math.min(a[2], shape.w - b), Math.min(a[3], shape.h - b)];
    }
    if (shape.text) d.appendChild(renderTextBody((ctx.chains && ctx.chains.get(shape)) || shape.text, ctx, shape, area));
    if (shape.line) {
      const fg = mkSvg();
      drawPaths(fg, front, geo, 'stroke');
      d.appendChild(fg);
    }
    if (shape.border_art) d.appendChild(renderBorderArt(shape, ctx));
    if (solid) addSolid(d, shape, geo, solid);
    else addShadow(d, shape, ctx); // (one or the other, as in Publisher)
    const cut = bevelOf(shape);
    if (cut) addBevel(d, shape, geo, cut);
    addLooks(d, shape);
    parent.appendChild(d);
  }

  // ---- 3-D shapes (0.3.99) ----
  // Measured on Publisher's own drawing (tools/makeprobe30.vbs and out/probe-light*.vbs: greys on
  // faces turned every way). The light is reckoned in linear light: an even light, a key light
  // and a fill light opposite it, each strength * cos(angle)^power. One line for each of the three
  // softnesses Publisher offers (harsh, normal, soft): even; the key light as two (strength, how
  // many degrees it stands in front of the shape's plane, power); the fill light.
  const LIGHT_SIDE = [[0.008, [0.563, 9.95, 2.214], [0.136, 19.089, 1.047], [0.069, 7.542, 1.231]],
    [0.108, [0.15, 10.965, 0.7], [0.43, 20.812, 1.777], [0.147, 6.629, 1.023]],
    [0.336, [0.327, 37.03, 1.617], [0.189, 11.657, 0.7], [0.444, 3.122, 1.038]]];
  // light from the front: even, strength, power
  const LIGHT_FRONT = [[0.032, 1.097, 2.044], [0.158, 1.283, 1.692], [0.401, 1.885, 1.514]];
  // light from a corner (the top left; the others are its mirror images): even, and three lights
  // with the way each comes from in the shape's plane
  const LIGHT_CORNER = [0.265, [0.303, 44.32, 0.979, -1.354], [0.595, 3.804, 1.155, -2.07], [0.48, -0.008, 1.707, 0.401]];
  /** How brightly a face with the normal n (right, down, towards the reader) is lit. */
  function solidLight(v, n) {
    const soft = v.ambient < 0.105 ? 0 : v.ambient < 0.245 ? 1 : 2;
    const lamp = ([i, deg, pow], az, q) => {
      const t = deg * Math.PI / 180, c = Math.cos(t);
      return i * Math.pow(Math.max(1e-9, q[0] * c * Math.cos(az) + q[1] * c * Math.sin(az) + q[2] * Math.sin(t)), pow);
    };
    const kx = v.key[0], ky = v.key[1];
    let k;
    if (Math.abs(kx) < 1 && Math.abs(ky) < 1) {
      const f = LIGHT_FRONT[soft];
      k = f[0] + f[1] * Math.pow(Math.max(0, n[2]), f[2]);
    } else if (Math.abs(kx) >= 1 && Math.abs(ky) >= 1 && soft === 2) {
      const q = [kx > 0 ? -n[0] : n[0], ky > 0 ? -n[1] : n[1], n[2]];
      k = LIGHT_CORNER[0] + LIGHT_CORNER.slice(1).reduce((s, L) => s + lamp(L, L[3], q), 0);
    } else {
      const L = LIGHT_SIDE[soft], az = Math.atan2(ky, kx);
      k = L[0] + lamp(L[1], az, n) + lamp(L[2], az, n) + lamp(L[3], az + Math.PI, n);
    }
    return v.metallic ? k * 0.44 : k;
  }
  /** A colour in a light of strength k. */
  function litColor(hex, k) {
    if (!HEX6.test(hex || '')) return hex;
    const n = parseInt(hex.slice(1), 16);
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((c) => {
      const s = c / 255, lin = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      const o = k * lin * Math.pow(Math.max(lin, 0.002) / 0.2159, -0.03);
      const e = o <= 0.0031308 ? o * 12.92 : 1.055 * Math.pow(o, 1 / 2.4) - 0.055;
      return Math.max(0, Math.min(255, Math.round(e * 255))).toString(16).padStart(2, '0');
    }).join('');
  }
  /** A 3-D shape's settings made ready to draw with (they come from a file), or null. */
  function solidOf(shape) {
    const ex = shape.extrude, w = ex && typeof ex === 'object' && ex.view;
    if (!w || typeof w !== 'object' || shape.wordart || shape.kind === 'table') return null;
    if (shape.kind === 'line' ? !shape.line : !shape.fill && !shape.line && shape.image == null) return null; // (only words: they stay flat)
    const num = (v, d, a, b) => (typeof v === 'number' && isFinite(v) ? Math.max(a, Math.min(b, v)) : d);
    const four = (q, d) => (Array.isArray(q) && q.length === 4 ? q.map((x, i) => num(x, d[i], -1e6, 1e6)) : d);
    const v = {
      depth: num(w.depth, 36, 0, 20000), rx: num(w.rot_x, 0, -360, 360), ry: num(w.rot_y, 0, -360, 360), parallel: !!w.parallel,
      vx: num(w.vx, 0, -5000, 5000), vy: num(w.vy, 0, -5000, 5000), vz: num(w.vz, 708.66, 50, 50000), ox: num(w.ox, 0, -10, 10), oy: num(w.oy, 0, -10, 10),
      ambient: num(w.ambient, 0.338, 0, 1), key: four(w.key, [50000, 0, 10000, 0.667]), metallic: !!w.metallic, wire: !!w.wire,
    };
    const W = Math.max(shape.w, 0.1), H = Math.max(shape.h, 0.1), rad = Math.PI / 180;
    const th = num(drawnTurn(shape), 0, -1e6, 1e6) * rad, ct = Math.cos(th), st = Math.sin(th);
    const ay = v.ry * rad, ax = -v.rx * rad;
    // turned on the page first, then in space: round the upright axis, then the level one. (A
    // parallel one is drawn flat: Publisher shows neither its turn nor its depth.)
    v.turn = v.parallel ? (x, y, z) => [x * ct - y * st, x * st + y * ct, z] : (x, y, z) => {
      const x0 = x * ct - y * st, y0 = x * st + y * ct;
      const x1 = x0 * Math.cos(ay) + z * Math.sin(ay), z1 = -x0 * Math.sin(ay) + z * Math.cos(ay);
      return [x1, y0 * Math.cos(ax) - z1 * Math.sin(ax), y0 * Math.sin(ax) + z1 * Math.cos(ax)];
    };
    // the eye, from the shape's middle: it stays put when the shape is turned on the page (and is
    // set by the box the turned shape takes up)
    const EX = v.ox * (Math.abs(W * ct) + Math.abs(H * st)) + v.vx, EY = v.oy * (Math.abs(W * st) + Math.abs(H * ct)) + v.vy;
    v.eye = [EX, EY, -v.vz];
    // the point (u, w) of the shape at the depth z, in the shape's own box: [x, y, 1] scaled
    v.see = (u, w, z) => {
      const [x, y, zz] = v.turn(u - W / 2, w - H / 2, z), k = zz / v.vz;
      const X = x + EX * k, Y = y + EY * k, q = 1 + k;
      return [X * ct + Y * st + W / 2 * q, -X * st + Y * ct + H / 2 * q, q];
    };
    if (!v.parallel) {
      // (so near the eye that it can't be drawn: flat)
      for (const u of [0, W]) for (const w1 of [0, H]) for (const z of [0, v.depth]) if (!(v.see(u, w1, z)[2] > 0.02)) return null;
    }
    v.light = (n) => { const q = v.turn(...n); return solidLight(v, [q[0], q[1], -q[2]]); };
    const flat = (u, w) => { const p = v.see(u, w, 0); return [p[0] / p[2], p[1] / p[2]]; };
    const [a, b, c] = [flat(0, 0), flat(W, 0), flat(0, H)];
    v.back = !v.parallel && (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0; // (turned right round)
    v.faceK = v.parallel ? solidLight(v, [0, 0, 1]) : v.light([0, 0, v.back ? 1 : -1]);
    v.side = HEX6.test(ex.color || '') ? ex.color : null;
    // (with a colour of its own for the sides, Publisher colours the front with it too)
    const mix = (hex) => {
      if (!v.side || !HEX6.test(hex || '')) return hex;
      return '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * parseInt(v.side.slice(i, i + 2), 16) / 255).toString(16).padStart(2, '0')).join('');
    };
    const lit = (hex) => litColor(mix(hex), v.faceK);
    const front = Object.assign({}, shape);
    v.bar = isBar(shape);
    if (shape.fill) {
      front.fill = Object.assign({}, shape.fill, { color: lit(shape.fill.color) });
      if (shape.fill.color2) front.fill.color2 = lit(shape.fill.color2);
      if (shape.fill.back || shape.fill.pattern) front.fill.back = lit(shape.fill.back || '#ffffff');
      if (Array.isArray(shape.fill.stops)) front.fill.stops = shape.fill.stops.map((s) => (Array.isArray(s) ? [lit(s[0]), s[1]] : s));
    }
    if (shape.line) {
      front.line = Object.assign({}, shape.line, { color: lit(shape.line.color) });
      // (Publisher draws the outline of a solid 1.4 times as wide, all of it inwards)
      const lw = shape.line.width || 0;
      // (a line is a plain bar: no dashes, arrowheads or second strand)
      if (v.bar) Object.assign(front.line, { dash: 0, start_arrow: 0, end_arrow: 0, compound: 0, round: false });
      else if (!(shape.line.inset && insetShape(shape)) && shape.fill && W > 3 * lw && H > 3 * lw) Object.assign(front.line, { width: lw * 1.4, shift: lw * 0.2 });
    }
    v.front = front;
    return v;
  }
  /** How far a shape is turned as it is drawn: a line flipped once, the other way (see renderShape). */
  function drawnTurn(shape) {
    return shape.kind === 'line' && !!shape.flip_h !== !!shape.flip_v ? -(+shape.rotation || 0) : shape.rotation;
  }
  /** Whether a 3-D shape is only a line, straight or not, whose ends don't meet: its stroke is
   * made solid, a bar as wide as the line (0.4.0; tools/makeprobe31.vbs). */
  function isBar(shape) {
    if (shape.kind === 'line') return true;
    if (shape.fill || shape.image != null || !shape.line) return false;
    return geometryOf(shape).paths.some((p) => p.stroke !== false && pathLoops(p.d).some((q) => !q.shut && !meets(q.pts)));
  }
  const meets = (q) => q.length > 2 && Math.hypot(q[0][0] - q[q.length - 1][0], q[0][1] - q[q.length - 1][1]) < 0.01;
  /** The outline of a stroke lw wide along a line, its ends cut square and its corners sharp. */
  function strokeLoop(pts, lw) {
    const o = lw / 2, side = [[], []];
    const dir = (a, b) => { const n = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / n, (b[1] - a[1]) / n]; };
    pts.forEach((p, i) => {
      const a = i ? dir(pts[i - 1], p) : null, b = i < pts.length - 1 ? dir(p, pts[i + 1]) : null;
      const [u, w] = [a || b, b || a], n = [u[1] + w[1], -u[0] - w[0]], k = 2 / (n[0] * n[0] + n[1] * n[1]);
      for (const s of [1, -1]) {
        // (a corner sharper than the outline of a shape may have is cut off)
        if (k < 50) side[s < 0 ? 1 : 0].push([p[0] + s * n[0] * k * o, p[1] + s * n[1] * k * o]);
        else for (const q of [u, w]) side[s < 0 ? 1 : 0].push([p[0] + s * q[1] * o, p[1] - s * q[0] * o]);
      }
    });
    return [...side[0], ...side[1].reverse()];
  }
  /** The box on the page a 3-D shape takes up, [x0, y0, x1, y1], or null when it has no depth. */
  function solidBox(shape) {
    const v = shape.hidden ? null : solidOf(shape);
    if (!v || v.parallel) return null;
    const W = shape.w, H = shape.h, o = shape.line ? shape.line.width || 0 : 0, th = (+drawnTurn(shape) || 0) * Math.PI / 180, xs = [], ys = [];
    for (const u of [-o, W + o]) for (const w of [-o, H + o]) for (const z of [0, v.depth]) {
      const p = v.see(u, w, z), x = p[0] / p[2] - W / 2, y = p[1] / p[2] - H / 2;
      xs.push(shape.x + W / 2 + x * Math.cos(th) - y * Math.sin(th));
      ys.push(shape.y + H / 2 + x * Math.sin(th) + y * Math.cos(th));
    }
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  /** Whether a shape can be made 3-D: as in Publisher, not one that is drawn as a solid already
   * (a can, a cube, a bevel: outlines with lighter and darker parts), nor an arc or a table. */
  /** Whether a double or triple outline can be drawn: closed outlines, and straight lines (0.4.13). */
  function canBeDouble(shape) {
    if (shape.wordart || shape.border_art || shape.kind === 'table' || shape.kind === 'group') return false;
    const g = geometryOf(shape);
    return g.paths.some((p) => p.stroke !== false && (p.fill !== false || (!!g.ends && STRAIGHT.test(p.d))));
  }
  function canBeSolid(shape) {
    if (shape.wordart || shape.kind === 'table' || shape.kind === 'group' || shape.border_art || shape.shape_type === 19) return false;
    if (shape.kind === 'line') return !!shape.line;
    return !geometryOf(shape).paths.some((p) => p.shade);
  }
  /** A path as loops of points: [{ pts: [[x, y], ...], shut }]. */
  function pathLoops(d) {
    const loops = [], t = String(d).match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
    let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, was = '', cur = null;
    const num = () => parseFloat(t[i++]) || 0;
    const to = (X, Y) => { if (!cur) { cur = { pts: [[x, y]], shut: false }; loops.push(cur); } cur.pts.push([X, Y]); x = X; y = Y; };
    const curve = (f) => { const n = 20; for (let k = 1; k <= n; k++) { const q = f(k / n); if (!cur) to(x, y); cur.pts.push(q); } const e = f(1); x = e[0]; y = e[1]; };
    for (let guard = 0; i < t.length && guard < 200000; guard++) {
      if (/[a-z]/i.test(t[i])) cmd = t[i++];
      else if (!cmd || /z/i.test(cmd)) { i++; continue; }
      const C = cmd.toUpperCase(), rel = cmd !== C, ox = rel ? x : 0, oy = rel ? y : 0;
      if (C === 'Z') { if (cur) { cur.shut = true; cur = null; } x = sx; y = sy; was = C; continue; }
      if (i >= t.length) break;
      if (C === 'M') { x = ox + num(); y = oy + num(); sx = x; sy = y; cur = null; cmd = rel ? 'l' : 'L'; was = C; continue; }
      if (C === 'L') to(ox + num(), oy + num());
      else if (C === 'H') to(ox + num(), y);
      else if (C === 'V') to(x, oy + num());
      else if (C === 'C' || C === 'S') {
        const x0 = x, y0 = y;
        let x1, y1;
        if (C === 'C') { x1 = ox + num(); y1 = oy + num(); } else { const s = /[CS]/.test(was); x1 = s ? 2 * x - px : x; y1 = s ? 2 * y - py : y; }
        const x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num();
        curve((k) => { const m = 1 - k; return [m * m * m * x0 + 3 * m * m * k * x1 + 3 * m * k * k * x2 + k * k * k * x3, m * m * m * y0 + 3 * m * m * k * y1 + 3 * m * k * k * y2 + k * k * k * y3]; });
        px = x2; py = y2;
      } else if (C === 'Q' || C === 'T') {
        const x0 = x, y0 = y;
        let x1, y1;
        if (C === 'Q') { x1 = ox + num(); y1 = oy + num(); } else { const s = /[QT]/.test(was); x1 = s ? 2 * x - px : x; y1 = s ? 2 * y - py : y; }
        const x2 = ox + num(), y2 = oy + num();
        curve((k) => { const m = 1 - k; return [m * m * x0 + 2 * m * k * x1 + k * k * x2, m * m * y0 + 2 * m * k * y1 + k * k * y2]; });
        px = x1; py = y1;
      } else if (C === 'A') {
        let rx = Math.abs(num()), ry = Math.abs(num());
        const f = num() * Math.PI / 180, large = num() !== 0, sweep = num() !== 0, X = ox + num(), Y = oy + num(), x0 = x, y0 = y;
        if (!rx || !ry || (X === x0 && Y === y0)) { to(X, Y); was = C; continue; }
        const c = Math.cos(f), s = Math.sin(f), dx = (x0 - X) / 2, dy = (y0 - Y) / 2, a = c * dx + s * dy, b = -s * dx + c * dy;
        const L = a * a / (rx * rx) + b * b / (ry * ry);
        if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
        const q = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a) / (rx * rx * b * b + ry * ry * a * a))) * (large === sweep ? -1 : 1);
        const ca = q * rx * b / ry, cb = -q * ry * a / rx, mx = c * ca - s * cb + (x0 + X) / 2, my = s * ca + c * cb + (y0 + Y) / 2;
        const a0 = Math.atan2((b - cb) / ry, (a - ca) / rx);
        let da = Math.atan2((-b - cb) / ry, (-a - ca) / rx) - a0;
        if (sweep && da < 0) da += 2 * Math.PI;
        if (!sweep && da > 0) da -= 2 * Math.PI;
        const n = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 36)));
        if (!cur) to(x, y);
        for (let k = 1; k <= n; k++) { const w = a0 + da * k / n, u = rx * Math.cos(w), v = ry * Math.sin(w); cur.pts.push([c * u - s * v + mx, s * u + c * v + my]); }
        x = X; y = Y;
      } else { i++; }
      was = C;
    }
    return loops;
  }
  /**
   * Makes a solid of a shape already drawn flat in `d`: everything but its words (they stay flat
   * and upright, as in Publisher) becomes the front, seen as it is turned, with the sides behind
   * it, one for each edge of the outline, each lit as it faces.
   */
  function addSolid(d, shape, geo, v) {
    const words = (e) => e.classList.contains('op-text') || e.classList.contains('op-turn') || !!e.querySelector('.op-flow');
    const drawn = [...d.children].filter((e) => !words(e));
    if (!drawn.length) return;
    const W = Math.max(shape.w, 0.1), H = Math.max(shape.h, 0.1), PX = 96 / 72;
    const face = el('div', 'op-look op-face');
    drawn[0].before(face);
    for (const e of drawn) face.appendChild(e);
    // a picture (on the shape or filling it) is darkened by a sheet over it; brightened, by the browser
    const dim = Math.pow(v.faceK, 1 / 2.2);
    if (shape.image != null || (shape.fill && shape.fill.image != null)) {
      if (dim >= 1) face.style.filter = `brightness(${dim.toFixed(3)})`;
      else {
        const veil = svgEl('svg', { class: 'op-svg', width: pt(W), height: pt(H), viewBox: `0 0 ${W} ${H}` });
        if (shape.flip_h || shape.flip_v) veil.style.transform = `scale(${shape.flip_h ? -1 : 1}, ${shape.flip_v ? -1 : 1})`;
        const plain = [0, 1, 75, 201, 202].includes(shape.shape_type);
        for (const p of plain ? [{ d: `M0 0H${W}V${H}H0Z` }] : geo.paths.filter((q) => q.fill !== false)) {
          const n = svgEl('path', { d: p.d, fill: '#000000', 'fill-opacity': ((1 - dim) * (1 - Math.min(0.95, shape.transparency || 0))).toFixed(3) });
          if (p.evenodd) n.setAttribute('fill-rule', 'evenodd');
          veil.appendChild(n);
        }
        // (under the outline, which is the last thing drawn)
        const last = face.lastElementChild;
        if (shape.line && last && last.classList.contains('op-svg')) last.before(veil); else face.appendChild(veil);
      }
    }
    if (v.parallel && !v.wire) return;
    // the outline as loops, each with the shape on its right as it goes round
    const l = shape.line, lw = l ? l.width || 0 : 0, inset = !!l && l.inset && insetShape(shape);
    const bare = !shape.fill && shape.image == null;
    let loops = [];
    for (const p of geo.paths) if (bare ? p.stroke !== false : p.fill !== false) loops.push(...pathLoops(p.d));
    loops = loops.map(({ pts, shut }) => {
      const o = pts.map(([x, y]) => [shape.flip_h ? W - x : x, shape.flip_v ? H - y : y]).filter((q, i, a) => !i || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 0.01);
      if (v.bar && !shut && !meets(o)) return o.length > 1 ? strokeLoop(o, lw) : [];
      while (o.length > 2 && Math.hypot(o[0][0] - o[o.length - 1][0], o[0][1] - o[o.length - 1][1]) < 0.01) o.pop();
      return o;
    }).filter((q) => q.length > 2).slice(0, 60);
    const area = (q) => q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0);
    const inside = ([x, y], q) => q.reduce((c, a, i) => { const b = q[(i + 1) % q.length]; return (a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] ? !c : c; }, false);
    const grown = (q, by) => q.map(([x, y]) => [W / 2 + (x - W / 2) * (W + 2 * by) / W, H / 2 + (y - H / 2) * (H + 2 * by) / H]);
    loops = loops.map((q, i) => {
      const hole = loops.reduce((n, o, j) => (j !== i && inside(q[0], o) ? n + 1 : n), 0) % 2 === 1;
      return { q: (area(q) < 0) !== hole ? [...q].reverse() : q, hole };
    });
    // the outline is part of the solid; a shape that is all outline is a frame
    const out = inset ? 0 : lw / 2;
    if (v.bar) { /* (the bar itself) */ } else if (bare) loops = loops.flatMap((o) => [{ q: grown(o.q, out), hole: o.hole }, { q: [...grown(o.q, out - lw)].reverse(), hole: !o.hole }]);
    else if (out) loops = loops.map((o) => ({ q: grown(o.q, o.hole ? -out : out), hole: o.hole }));
    // (a level line has no height to speak of: too little of one is rounded, and the drawing with it)
    const svg = svgEl('svg', { class: 'op-svg op-sides', width: pt(Math.max(W, 1)), height: pt(Math.max(H, 1)), viewBox: `0 0 ${Math.max(W, 1)} ${Math.max(H, 1)}` });
    const at = (p, z) => { const q = v.see(p[0], p[1], z); return `${(q[0] / q[2]).toFixed(2)} ${(q[1] / q[2]).toFixed(2)}`; };
    const base = v.side || (bare ? l.color : shape.fill && shape.fill.image == null ? (shape.extrude.alt && shape.fill.color2) || shape.fill.color : '#000000');
    if (v.wire) {
      const deep = v.parallel ? 0 : v.depth;
      let line = '';
      for (const { q } of loops) {
        for (const z of deep ? [0, deep] : [0]) line += 'M' + q.map((p) => at(p, z)).join('L') + 'Z';
        if (deep) q.forEach((p, i) => {
          const a = q[(i + q.length - 1) % q.length], b = q[(i + 1) % q.length];
          const turn = Math.abs(Math.atan2((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]), (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1])));
          if (turn > 0.35) line += `M${at(p, 0)}L${at(p, deep)}`;
        });
      }
      svg.appendChild(svgEl('path', { d: line, fill: 'none', stroke: litColor(base, v.faceK), 'stroke-width': 0.2 }));
      face.replaceWith(svg);
      return;
    }
    const seeThrough = (bare && !v.bar) || (shape.fill && shape.fill.opacity < 1) || shape.transparency > 0 || (shape.image != null && !shape.fill);
    const sides = [];
    for (const { q } of loops) {
      q.forEach((p, i) => {
        const b = q[(i + 1) % q.length], len = Math.hypot(b[0] - p[0], b[1] - p[1]);
        let n = [(b[1] - p[1]) / len, -(b[0] - p[0]) / len, 0];
        const mid = v.turn((p[0] + b[0]) / 2 - W / 2, (p[1] + b[1]) / 2 - H / 2, v.depth / 2), t = v.turn(...n);
        const seen = t[0] * (v.eye[0] - mid[0]) + t[1] * (v.eye[1] - mid[1]) + t[2] * (v.eye[2] - mid[2]) > 0;
        if (!seen && !seeThrough) return;
        if (!seen) n = [-n[0], -n[1], 0];
        const c = litColor(base, v.light(n));
        // (on a curve, each reaches under half of the next: no streaks where they meet)
        const next = q[(i + 2) % q.length], bend = Math.abs(Math.atan2((b[0] - p[0]) * (next[1] - b[1]) - (b[1] - p[1]) * (next[0] - b[0]), (b[0] - p[0]) * (next[0] - b[0]) + (b[1] - p[1]) * (next[1] - b[1])));
        const e = [(b[0] + next[0]) / 2, (b[1] + next[1]) / 2], over = bend < 0.35;
        sides.push({ far: Math.hypot(mid[0] - v.eye[0], mid[1] - v.eye[1], mid[2] - v.eye[2]), seen, c,
          d: over ? `M${at(p, 0)}L${at(b, 0)}L${at(e, 0)}L${at(e, v.depth)}L${at(b, v.depth)}L${at(p, v.depth)}Z` : `M${at(p, 0)}L${at(b, 0)}L${at(b, v.depth)}L${at(p, v.depth)}Z` });
      });
    }
    sides.sort((a, b) => (a.seen === b.seen ? b.far - a.far : a.seen ? 1 : -1));
    // (a hair of their own colour round them, or the page shows between them)
    for (const s of sides) svg.appendChild(svgEl('path', { d: s.d, fill: s.c, stroke: s.c, 'stroke-width': 0.15, 'stroke-linejoin': 'round' }));
    face.before(svg);
    const z = v.back ? v.depth : 0;
    // (a bar's front runs into its sides, often in the same colour: no hairline between them)
    if (v.bar) for (const { q } of loops) svg.appendChild(svgEl('path', { d: 'M' + q.map((p) => at(p, z)).join('L') + 'Z', fill: v.front.line.color, stroke: v.front.line.color, 'stroke-width': 0.15 }));
    const o = v.see(0, 0, z), a = v.see(1, 0, z), b = v.see(0, 1, z);
    const cu = a.map((x, i) => x - o[i]), cw = b.map((x, i) => x - o[i]);
    face.style.transformOrigin = '0 0';
    face.style.transform = `matrix3d(${cu[0]},${cu[1]},0,${cu[2] / PX},${cw[0]},${cw[1]},0,${cw[2] / PX},0,0,1,0,${o[0] * PX},${o[1] * PX},0,${o[2]})`;
  }

  // ---- bevelled edges (0.4.2) ----
  // Publisher's own shading of each kind of bevel (tools/makeprobe34.vbs, page 2): how light a grey
  // of 192 comes out, from the edge of the shape inwards in 24 steps, on a face turned up, left,
  // right and down.
  const BEVEL_SHADES = {
    relaxedInset: ['a7b6c0c6ccced0d1d2d1d0be655a5a5a606c7f94a6b4bec5', '6e6f76808c98a1a9b1b7bcb26c636469717e8ea0b0bac2c5', '1e26304152606e7a8690989e9a9a9ca0a4acb6c0c7cac8c8', 'ac948574665f5d68747f8995c2d0d0d0d2d2d0ced0ceccc8'],
    circle: ['acbbc4cacdcfd1d2d1d1d0ceccceced0d0d0d0cfcdcbcac8', '76707a869099a2a8aeb2b8bcc0c2c5c7c8c9cacacacac9c8', '212b3c4c5a657079818b939aa0a6acb0b4b8bcbec1c3c6c7', 'a88b796a62626267707a848b9399a0a5abb0b4b8bcbfc2c6'],
    slope: ['a6a9aab9cdd1cfccc8c7c7c6c3bca576759ba5a59e7296be', '6e6f6f7498bdc9c9c8c7c7c7c4c0af8244231f1f22589fc1', '1e1f202c629bbac3c6c7c7c7c8cac6ae83706f6f7092bfc8', 'aea5a4946d82adbfc4c7c7c7cacdd0d0c9b5a9a9aac2cecb'],
    cross: ['cbcdc7c7c7c7c7c7c7c8cebfcacdc7c7c7c7c7c7c7c7c7c7', 'a2c4c7c7c7c7c7c7c7c6ba86a0c4c7c7c7c7c7c7c7c7c7c7', '70b2c6c7c7c7c7c7c7c098456cb1c6c7c7c7c7c7c7c7c7c7', '829dc2c7c7c7c7c7c7c39d7c7c9cc2c7c7c7c7c7c7c7c7c7'],
    angle: ['d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2d2cf', 'a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6a6ad', '727373737373737373737373737373737373737373737385', '696161616161616161616161616161616161616161616168'],
    softRound: ['9ea9bbb46a6c706c625b5c626e7a85909aa3abb2b8bec2c6', '776f709e7b4b4247505a66717c86919ba4abb2b7bcc0c4c6', '1c1f2e9c9b8381868c949da5adb4bac0c4c6c8c9cacac8c8', 'b4a69293cec8c8caccced1d2d2d1cfcfcfd0d0d0cecccac8'],
    convex: ['cbcdc9cccfd0cfcececfd0d2d2d1d1d0cecccac6bdb6d0ca', 'a9c7c8c9cac9c6c2bebab6b0aba6a09b948f877d727ebac8', '7ebac4bfbab2aaa39c938b837c746d665d554a3e2e389bc1', '88acc2beb6aca2998f867c746c655f5b5c60677382948ab9'],
    coolSlant: ['b2bcc0c0c1c2c4ccd1d0cecfcdc9c7c7c7c7c7c7c7c7c7c7', '6d6f727475767d91a5b7c3c8cac8c7c7c7c7c7c7c7c7c7c7', '23282e3032333c56728ca4b5c0c5c7c7c7c7c7c7c7c7c7c7', 'a08a8482807e79655f7793aabcc4c7c7c7c7c7c7c7c7c7c7'],
    divot: ['aab6bdc4caced2d2d0ccced0bfbcc7c7c7c7c7c6c2d0cec8', '6e6c717a8898a6afb6bec3c8b5bac7c7c7c7c7c5a5c2cac8', '1f242d3b4d6274828f9ba7b2b4c1c7c7c7c7c7c37eaabec5', 'aa9487796a5e606e7e8d9ba8b5c4c7c7c7c7c7c7ae97b6c3'],
    riblet: ['b0bec6cbcdcfd0d1d2d2d2d0cfcfcfccc9c7c7c7c8cacccb', '75717b858d949aa0a4a7acb4bec4c8cac8c8c7c7c7b4a2c7', '222e3e4c565e666c7278808ea0aebbc4c7c7c7c7c47f8ac1', 'a48776695e5a5a5d60646d7c90a4b4c0c5c7c7c7c69e86b8'],
    hardEdge: ['a5a9a9adc9ccc7c7c7c7c7c7c7c7bf866a8498a7b2bac0c5', '6e6f6f74b0c8c7c7c7c7c7c7c7c7c26f6e92a4b0b8bec3c6', '1e1f1f268cc1c7c7c7c7c7c7c7c7c89ea2b8c3c8cacac9c8', 'aca5a5a28eb8c6c7c7c7c7c7c7c7c8cccdcfced0d0ceccc8'],
    artDeco: ['bdcdd0d0cfd0cebeb2c1cacfd2d1d0d0cfcfcfd0d0cecbc8', '7996acbac4c8c9b1707b8c9aa6aeb5bcc0c4c7c8cacac8c8', '365f7e94a6b4bf972638506273808c97a0a8afb6bcc0c4c6', '9266688098aab8c0a1806861626d7b88939ea6aeb4bac0c5'] };
  const BEVEL_FACE = 199 / 192;
  /** A shape's bevel ready to draw with (it comes from a file), or null. */
  function bevelOf(shape) {
    const b = shape.bevel;
    if (!b || typeof b !== 'object' || !Object.prototype.hasOwnProperty.call(BEVEL_SHADES, b.kind) || !canBeBevelled(shape)) return null;
    const len = (v) => (typeof v === 'number' && v > 0.05 ? Math.min(1000, v) : 0), w = len(b.w), h = len(b.h);
    return w && h && !solidOf(shape) ? { kind: b.kind, w, h } : null;
  }
  /** Whether a shape can have bevelled edges: something with a surface. */
  function canBeBevelled(shape) {
    return !shape.wordart && !shape.border_art && !['table', 'group', 'line'].includes(shape.kind) && (!!shape.fill || shape.image != null);
  }
  const bevelMade = new Map();
  /** Draws a shape's bevel: a picture of the light and shade on its edges, over everything it
   * shows but its words. The light stays where it is when the shape is turned. */
  function addBevel(d, shape, geo, b) {
    const W = shape.w, H = shape.h;
    if (!(W > 0.5 && H > 0.5)) return;
    const l = shape.line, lw = l ? l.width || 0 : 0, out = l && !(l.inset && insetShape(shape)) ? lw / 2 : 0;
    const box = [0, 1, 75, 201, 202].includes(shape.shape_type);
    const ds = box ? [`M0 0H${W}V${H}H0Z`] : geo.paths.filter((p) => p.fill !== false).map((p) => p.d);
    const f = shape.fill;
    const plain = f && !l && shape.image == null && f.image == null && !f.color2 && !f.pattern && !(f.opacity < 1) && HEX6.test(f.color || '') && !geo.paths.some((p) => p.shade) ? f.color : null;
    const key = JSON.stringify([W, H, out, ds, b, plain, shape.rotation || 0, !!shape.flip_h, !!shape.flip_v]);
    let url = bevelMade.get(key);
    if (!url) {
      url = bevelPicture(W, H, out, ds, b, plain, shape);
      if (bevelMade.size > 80) bevelMade.delete(bevelMade.keys().next().value);
      bevelMade.set(key, url);
    }
    const img = el('img', 'op-bevel');
    img.src = url;
    img.alt = '';
    img.draggable = false;
    img.style.cssText = `position:absolute;pointer-events:none;left:${pt(-out)};top:${pt(-out)};width:${pt(W + 2 * out)};height:${pt(H + 2 * out)};max-width:none`;
    const words = [...d.children].filter((e) => e.classList.contains('op-text') || e.classList.contains('op-turn') || e.querySelector('.op-flow'));
    d.appendChild(img);
    for (const e of words) d.appendChild(e);
  }
  function bevelPicture(W, H, out, ds, b, plain, shape) {
    const TW = W + 2 * out, TH = H + 2 * out;
    const k = Math.min(3, Math.sqrt(1.2e6 / (TW * TH))), cw = Math.max(1, Math.round(TW * k)), ch = Math.max(1, Math.round(TH * k));
    const kx = cw / TW, ky = ch / TH;
    // for every dot: how far the nearest edge is, and which way
    const far = new Float32Array(cw * ch).fill(1e9), ux = new Float32Array(cw * ch), uy = new Float32Array(cw * ch);
    const grown = ([x, y]) => [W / 2 + (x - W / 2) * TW / W, H / 2 + (y - H / 2) * TH / H];
    for (const d of ds) for (const { pts } of pathLoops(d)) {
      const q = pts.map(grown);
      q.forEach((a, i) => {
        const c = q[(i + 1) % q.length], sx = c[0] - a[0], sy = c[1] - a[1], ll = sx * sx + sy * sy;
        if (ll < 1e-9) return;
        const px0 = Math.max(0, Math.floor((Math.min(a[0], c[0]) - b.w + out) * kx)), px1 = Math.min(cw - 1, Math.ceil((Math.max(a[0], c[0]) + b.w + out) * kx));
        const py0 = Math.max(0, Math.floor((Math.min(a[1], c[1]) - b.w + out) * ky)), py1 = Math.min(ch - 1, Math.ceil((Math.max(a[1], c[1]) + b.w + out) * ky));
        for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
          const x = (px + 0.5) / kx - out, y = (py + 0.5) / ky - out;
          const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / ll));
          const vx = a[0] + t * sx - x, vy = a[1] + t * sy - y, dd = vx * vx + vy * vy, n = py * cw + px;
          if (dd >= far[n]) continue;
          far[n] = dd; ux[n] = vx; uy[n] = vy;
        }
      });
    }
    const rows = BEVEL_SHADES[b.kind].map((s) => s.match(/../g).map((v) => parseInt(v, 16) / 192));
    const a = (+shape.rotation || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), mx = shape.flip_h ? -1 : 1, my = shape.flip_v ? -1 : 1;
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const g = canvas.getContext('2d'), im = g.createImageData(cw, ch), o = im.data;
    const rgb = plain ? [1, 3, 5].map((i) => parseInt(plain.slice(i, i + 2), 16)) : null, steep = b.h / b.w;
    for (let n = 0; n < cw * ch; n++) {
      const dist = Math.sqrt(far[n]);
      let m = BEVEL_FACE, q = dist / b.w;
      if (q < 1) {
        // (a round one that isn't as high as it is wide: as light as the round one is where it
        // slopes as much)
        if (b.kind === 'circle' && Math.abs(steep - 1) > 0.02) { const s = steep * (1 - q) / Math.sqrt(Math.max(1e-6, 1 - (1 - q) * (1 - q))); q = 1 - s / Math.sqrt(1 + s * s); }
        const at = Math.max(0, Math.min(23, q * 24 - 0.5)), i = Math.floor(at), r = at - i;
        const [T, L, R, B] = rows.map((v) => v[i] * (1 - r) + v[Math.min(23, i + 1)] * r);
        // which way the edge faces on the page (up, left, right, down and all between)
        const x = ux[n] * mx / (dist || 1), y = uy[n] * my / (dist || 1), c = x * ca - y * sa, s = x * sa + y * ca;
        m = (T + L + R + B) / 4 + (R - L) / 2 * c + (B - T) / 2 * s + (R + L - T - B) / 4 * (c * c - s * s);
      }
      const j = n * 4;
      if (rgb) { for (let i = 0; i < 3; i++) o[j + i] = Math.max(0, Math.min(255, rgb[i] * m)); o[j + 3] = 255; }
      else if (m < 1) o[j + 3] = Math.min(255, (1 - m) * 255);
      else { o[j] = o[j + 1] = o[j + 2] = 255; o[j + 3] = Math.min(255, (m - 1) * 255); }
    }
    g.putImageData(im, 0, 0);
    // cut out along the shape's own outline
    const cut = document.createElement('canvas');
    cut.width = cw; cut.height = ch;
    const e = cut.getContext('2d');
    e.setTransform(kx, 0, 0, ky, out * kx, out * ky);
    e.lineWidth = 2 * out;
    e.lineJoin = 'miter';
    for (const d of ds) { const p = new Path2D(d); e.fill(p, 'evenodd'); if (out) e.stroke(p); }
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(cut, 0, 0);
    if (mx > 0 && my > 0) return canvas.toDataURL();
    // (a mirrored shape: the light was reckoned for it mirrored)
    const flip = document.createElement('canvas');
    flip.width = cw; flip.height = ch;
    const h = flip.getContext('2d');
    h.setTransform(mx, 0, 0, my, mx < 0 ? cw : 0, my < 0 ? ch : 0);
    h.drawImage(canvas, 0, 0);
    return flip.toDataURL();
  }

  /** A shape's glow as numbers to draw with, or null. */
  function glowOf(shape) {
    const g = shape.glow;
    if (!g || typeof g !== 'object' || !HEX6.test(g.color || '') || !(g.size > 0.05)) return null;
    const opacity = typeof g.opacity === 'number' ? Math.max(0, Math.min(1, g.opacity)) : 1;
    return opacity > 0 ? { color: g.color, opacity, size: Math.min(400, g.size) } : null;
  }
  /** Copies of parts of a drawn shape. */
  function copyDrawn(list, into) {
    for (const e of list) {
      const c = e.cloneNode(true), was = [...e.querySelectorAll('img')];
      [...c.querySelectorAll('img')].forEach((im, i) => { if (was[i].opMask) im.opMask = was[i].opMask; });
      into.appendChild(c);
    }
  }

  // ---- how much an effect may take from words before they can't be read (0.4.17) ----
  const strokeSeen = new Map();
  let strokeCanvas = null;
  /** Half the thickness of the thin strokes of a letter, as a part of `big`: the letter is drawn
   * `sx` by `sy` points to the em, and `big` is the larger of the two. */
  function thinStroke(ch, wa, sx, sy) {
    const big = Math.max(sx, sy), key = [wa.font, ch, !!wa.bold, !!wa.italic, Math.round(sx / big * 20), Math.round(sy / big * 20)].join('|');
    if (strokeSeen.has(key)) return strokeSeen.get(key);
    if (!strokeCanvas) strokeCanvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    // (big enough that the narrow way has room too)
    const g = strokeCanvas, dots = 90 * Math.min(4, Math.max(1, 0.6 * big / Math.max(0.01, Math.min(sx, sy)))), kx = sx / big * dots / 100, ky = sy / big * dots / 100;
    const font = `${wa.italic ? 'italic ' : ''}${wa.bold ? 'bold ' : ''}100px ${fontFamily(wa.font)}`;
    g.font = font;
    const m = g.measureText(ch), l = m.actualBoundingBoxLeft || 0, t = m.actualBoundingBoxAscent || 0;
    const W = Math.ceil((l + (m.actualBoundingBoxRight || 0)) * kx) + 4, H = Math.ceil((t + (m.actualBoundingBoxDescent || 0)) * ky) + 4;
    let half = null;
    if (W > 5 && H > 5 && W < 1600 && H < 1600) {
      g.canvas.width = W;
      g.canvas.height = H;
      g.font = font;
      g.fillStyle = '#000';
      g.setTransform(kx, 0, 0, ky, 2 + l * kx, 2 + t * ky);
      g.fillText(ch, 0, 0);
      const px = g.getImageData(0, 0, W, H).data, far = new Float32Array(W * H);
      for (let i = 0; i < far.length; i++) far[i] = px[i * 4 + 3] > 127 ? 1e6 : 0;
      // how far each dot of the letter is from its edge
      const D = Math.SQRT2;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (far[i]) far[i] = Math.min(far[i], far[i - 1] + 1, far[i - W] + 1, far[i - W - 1] + D, far[i - W + 1] + D); }
      for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; if (far[i]) far[i] = Math.min(far[i], far[i + 1] + 1, far[i + W] + 1, far[i + W + 1] + D, far[i + W - 1] + D); }
      // along the middle of the strokes, the thin parts (not the very thinnest: the tip of a stroke)
      const ridge = [];
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x, v = far[i];
        if (v && v >= far[i - 1] && v >= far[i + 1] && v >= far[i - W] && v >= far[i + W] && v >= far[i - W - 1] && v >= far[i - W + 1] && v >= far[i + W - 1] && v >= far[i + W + 1]) ridge.push(v);
      }
      ridge.sort((a, b) => a - b);
      if (ridge.length) half = Math.max(0.25, ridge[Math.floor(ridge.length * 0.2)] - 0.5) / dots;
    }
    if (strokeSeen.size > 3000) strokeSeen.clear();
    strokeSeen.set(key, half);
    return half;
  }
  /** Half the thickness, in points, of the thinnest strokes of WordArt drawn in `svg`. */
  function thinnest(shape, svg) {
    const all = [...svg.querySelectorAll('text')], step = Math.max(1, Math.ceil(all.length / 80));
    let least = Infinity;
    for (let n = 0; n < all.length; n += step) {
      const e = all[n];
      let M = new DOMMatrix();
      for (let q = e; q && q !== svg; q = q.parentNode) {
        const list = q.transform && q.transform.baseVal;
        for (let i = (list ? list.numberOfItems : 0) - 1; i >= 0; i--) M = DOMMatrix.fromMatrix(list.getItem(i).matrix).multiply(M);
      }
      const em = parseFloat(e.getAttribute('font-size')) || 0, sx = Math.hypot(M.a, M.b) * em, sy = Math.hypot(M.c, M.d) * em;
      if (!(sx > 0 && sy > 0)) continue;
      for (const ch of new Set(e.textContent || '')) {
        const half = ch.trim() ? thinStroke(ch, shape.wordart, sx, sy) : null;
        if (half) least = Math.min(least, half * Math.max(sx, sy));
      }
    }
    return least;
  }
  const lightness = (hex) => { const n = parseInt(String(hex || '').slice(1), 16); return HEX6.test(hex || '') ? (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 : 0; };
  /** The most soft edges (points) an object can have before its words are hard to read; Infinity where
   * they don't touch the words (those in a box stay sharp). `svg`: its letters, if drawn already. */
  function wordLimit(shape, svg) {
    const l = shape.line, lw = l ? l.width || 0 : 0, f = shape.fill;
    if (shape.wordart) {
      // (pale letters are told by their outline)
      if (lw && f && !f.color2 && f.image == null && lightness(f.color) > 0.8 && lightness(l.color) < 0.8) return lw * 0.4;
      let half = Infinity;
      try { half = thinnest(shape, svg || renderWordArt(shape, svgEl('svg', {}))); } catch (e) { /* (letters that can't be drawn) */ }
      if (!isFinite(half)) half = shape.h * 0.05;
      if (!f && lw) half = lw / 2;
      return (half + (f ? lw / 2 : 0)) * SOFT_SHARE;
    }
    // words lighter than the page can only be read on the shape itself
    const body = shape.text;
    if (body && f && f.image == null && lightness(f.color) < 0.6 && (body.paras || []).some((p) => (p.runs || []).some((q) => (q.text || '').trim() && lightness(q.color) > 0.65))) return 2.5 + wordGap(shape, body);
    // (a linked box: its words are kept with the first one, and on a dark box they are pale)
    if (body && body.chain > 0 && f && f.image == null && lightness(f.color) < 0.6 && !(body.paras || []).some((p) => (p.runs || []).some((q) => (q.text || '').trim()))) return 2.5 + Math.min(...[0, 1, 2, 3].map((i) => (body.margins && body.margins[i] >= 0 ? body.margins[i] : 2.88)));
    return Infinity;
  }
  /** How far the words of a shape are from its edge at least (points), as near as can be told
   * without drawing them: never more than it is. */
  function wordGap(shape, body) {
    const m = [0, 1, 2, 3].map((i) => (body.margins && body.margins[i] >= 0 ? body.margins[i] : 2.88)), least = Math.min(...m);
    const W = shape.w - m[0] - m[2], paras = body.paras || [];
    if (!(W > 10) || body.columns > 1 || body.rotate || body._lead || (body.wrap || []).length) return least;
    // (only in a box or an oval can it be told)
    const flat = [0, 1, 75, 202].includes(shape.shape_type || 0);
    if (!flat && shape.shape_type !== 3) return least;
    let wide = 0, high = 0, left = Infinity, right = Infinity;
    for (const p of paras) {
      let w = 0, size = 0;
      for (const q of p.runs || []) {
        // (nor of words that are drawn otherwise than they are kept: dates and names, capitals, letters apart)
        if (q.object || q.field || q.caps || q.tracking || q.kerning || (q.scale && q.scale !== 1 && q.scale !== 100) || q.letters || q.guide || /[\t\n\v]/.test(q.text || '')) return least;
        size = Math.max(size, q.size || 10);
        w += textWidth(q, q.text || '') * 1.05;
      }
      if (p.left || p.right || p.first || p.bullet || p.drop) return least;
      const lines = Math.max(1, Math.ceil(w / W * 1.15)), row = Math.min(w, W);
      if (lines > 1 || w > W * 0.95) { left = right = 0; }
      const at = p.align === 'center' ? (W - row) / 2 : p.align === 'right' ? W - row : 0;
      left = Math.min(left, at);
      right = Math.min(right, W - row - at);
      wide = Math.max(wide, row);
      high += lines * (p.spacing_exact ? Math.max(p.spacing || 0, size || 10) : (size || 10) * 1.6 * Math.max(1, p.spacing || 1)) + (p.before || 0) + (p.after || 0);
    }
    const H = shape.h - m[1] - m[3];
    if (!wide || high > H * 0.9) return least;
    const top = body.valign === 'middle' ? (H - high) / 2 : body.valign === 'bottom' ? H - high : 0, box = [left + m[0], top + m[1], right + m[2], H - high - top + m[3]];
    if (flat) return Math.max(least, Math.min(...box));
    const a = shape.w / 2, b = shape.h / 2;
    const x = Math.max(a - box[0], a - box[2]), y = Math.max(b - box[1], b - box[3]);
    return Math.max(least, (1 - Math.hypot(x / a, y / b)) * Math.min(a, b));
  }
  /** The most soft edges an object can have with its words still easy to read and something of it left. */
  function softLimit(shape, svg) {
    const lw = shape.line ? shape.line.width || 0 : 0, words = wordLimit(shape, svg);
    if (shape.wordart) return words;
    if (shape.border_art) return Math.max(0.3, (shape.border_art.size || 0) * 0.35);
    if (shape.kind === 'line' || (!shape.fill && shape.image == null)) return Math.max(0.2, lw * 0.4);
    return Math.max(0.3, Math.min(words, Math.min(shape.w, shape.h) * ([0, 1, 2, 3, 75, 201, 202].includes(shape.shape_type || 0) ? 0.35 : 0.15)));
  }
  const SOFT_SHARE = 0.8; // (of half the thickness of the thin strokes: out/probe-fx3.js)

  /** A shape's soft edges and reflection as numbers to draw with, or null (they come from a file). */
  function softEdge(shape, svg) {
    const v = typeof shape.soft_edge === 'number' && shape.soft_edge > 0.05 ? Math.min(400, shape.soft_edge) : 0;
    // (chosen in OpenPub: never so much that the words are lost, whatever has been done to them since)
    return v && shape.soft_fit ? Math.min(v, softLimit(shape, svg)) : v;
  }
  function reflectionOf(shape) {
    const r = shape.reflection;
    if (!r || typeof r !== 'object') return null;
    const num = (v, d, most) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(most, v)) : d);
    const o = { opacity: num(r.opacity, 0.5, 1), size: num(r.size, 0.35, 1), distance: num(r.distance, 0, 1000), blur: num(r.blur, 0, 100) };
    return o.opacity > 0 && o.size > 0 ? o : null;
  }

  /**
   * Soft edges and a reflection (0.3.97), measured on Publisher's own drawing of
   * tools/makeprobe28.vbs. Both are of everything drawn but the words: those stay sharp, and
   * aren't mirrored.
   *
   * Soft edges: the outline is drawn in by 0.83 of the radius, then its see-throughness (not its
   * colours) is blurred by a third of it. The shadow is softened the same way, on its own.
   *
   * The reflection hangs below everything the shape draws, its shadow too, as it lies on the
   * page: a turned shape is mirrored turned, about a level line. It fades evenly to nothing.
   */
  function addLooks(d, shape) {
    const soft = softEdge(shape, shape.wordart && d.querySelector(':scope > .op-svg:not([width="0"])')), mirror = reflectionOf(shape), glow = glowOf(shape);
    if (!soft && !mirror && !glow) return;
    const shadow = d.querySelector(':scope > .op-shadow');
    const words = (e) => e.classList.contains('op-text') || e.classList.contains('op-turn') || !!e.querySelector('.op-flow');
    const drawn = [...d.children].filter((e) => e !== shadow && !words(e));
    if (soft && drawn.length) {
      const look = el('div', 'op-look');
      drawn[0].before(look);
      for (const e of drawn) look.appendChild(e);
      const id = 'ops' + (++gradId), px = 96 / 72;
      const defs = svgEl('svg', { class: 'op-svg', width: 0, height: 0 });
      const f = svgEl('filter', { id, x: -0.5, y: -0.5, width: 2, height: 2, 'color-interpolation-filters': 'sRGB' });
      const step = (from, slope, intercept, result) => {
        const t = svgEl('feComponentTransfer', { in: from, result });
        t.appendChild(svgEl('feFuncA', { type: 'linear', slope, intercept }));
        f.appendChild(t);
      };
      // (drawn in the same way all round, by blurring it and keeping only what is nearly solid:
      // the browser's own way, feMorphology, has a square brush, which makes an oval a lemon)
      step('SourceAlpha', 20, 0, 'solid');
      f.appendChild(svgEl('feGaussianBlur', { in: 'solid', stdDeviation: (soft * 0.415 * px).toFixed(2), result: 'spread' }));
      step('spread', 30, 0.5 - 30 * 0.977, 'core');
      f.appendChild(svgEl('feGaussianBlur', { in: 'core', stdDeviation: (soft / 3 * px).toFixed(2), result: 'fade' }));
      f.appendChild(svgEl('feComposite', { in: 'SourceGraphic', in2: 'fade', operator: 'in' }));
      defs.appendChild(f);
      d.insertBefore(defs, d.firstChild);
      look.style.filter = `url(#${id})`;
      if (shadow) shadow.style.filter = `${shadow.style.filter || ''} url(#${id})`.trim();
    }
    // A glow (0.4.2, tools/makeprobe34.vbs): the outline drawn out by a little under half its size,
    // in one colour, and then blurred. It shows through a shape that has no fill.
    if (glow) {
      const now = [...d.children].filter((e) => e !== shadow && !words(e) && !(e.classList.contains('op-svg') && e.getAttribute('width') === '0'));
      if (now.length) {
        const px = 96 / 72, r = glow.size, id = 'ops' + (++gradId);
        const reach = (3 * r + (shape.line ? shape.line.width || 0 : 0) * 5 + (shape.wordart ? 0.4 * Math.max(shape.w, shape.h) : 0)) * px;
        const defs = svgEl('svg', { class: 'op-svg', width: 0, height: 0 });
        const f = svgEl('filter', { id, filterUnits: 'userSpaceOnUse', x: -reach, y: -reach, width: shape.w * px + 2 * reach, height: shape.h * px + 2 * reach, 'color-interpolation-filters': 'sRGB' });
        const step = (from, slope, intercept, result) => {
          const t = svgEl('feComponentTransfer', { in: from, result });
          t.appendChild(svgEl('feFuncA', { type: 'linear', slope, intercept }));
          f.appendChild(t);
        };
        step('SourceAlpha', 20, 0, 'solid');
        f.appendChild(svgEl('feGaussianBlur', { in: 'solid', stdDeviation: (r * 0.3 * px).toFixed(2), result: 'spread' }));
        step('spread', 30, 0.5 - 30 * 0.057, 'core');
        f.appendChild(svgEl('feGaussianBlur', { in: 'core', stdDeviation: (r * 0.16 * px).toFixed(2), result: 'fade' }));
        f.appendChild(svgEl('feFlood', { 'flood-color': glow.color, 'flood-opacity': glow.opacity, result: 'light' }));
        f.appendChild(svgEl('feComposite', { in: 'light', in2: 'fade', operator: 'in' }));
        defs.appendChild(f);
        const light = el('div', 'op-look op-glow');
        light.setAttribute('aria-hidden', 'true');
        light.style.filter = `url(#${id})`;
        copyDrawn(now, light);
        now[0].before(light);
        d.insertBefore(defs, d.firstChild);
      }
    }
    if (!mirror) return;
    const W = shape.w, H = shape.h;
    // what is drawn, in the shape's own box: the outline reaches out, the shadow too
    const l = shape.line, out = l && !shape.wordart && !(l.inset && insetShape(shape)) ? (l.width || 0) / 2 : 0;
    let box = [-out, -out, W + out, H + out];
    const sh = shadow && shape.shadow && !shape.shadow.matrix ? shape.shadow : null;
    if (sh) box = [Math.min(box[0], box[0] + sh.dx), Math.min(box[1], box[1] + sh.dy), Math.max(box[2], box[2] + sh.dx), Math.max(box[3], box[3] + sh.dy)];
    // ...and on the page, about the shape's middle
    const deg = +shape.rotation || 0, a = deg * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    const at = [[0, 1], [2, 1], [2, 3], [0, 3]].map(([i, j]) => { const x = box[i] - W / 2, y = box[j] - H / 2; return [x * cos - y * sin, x * sin + y * cos]; });
    const x0 = Math.min(...at.map((q) => q[0])), x1 = Math.max(...at.map((q) => q[0]));
    const y0 = Math.min(...at.map((q) => q[1])), y1 = Math.max(...at.map((q) => q[1]));
    const tall = y1 - y0, gap = mirror.distance, pad = 2 + mirror.blur;
    const holder = el('div', 'op-mirror');
    holder.setAttribute('aria-hidden', 'true');
    // (upright on the page, whatever the shape is turned to)
    if (deg) holder.style.transform = `rotate(${-deg}deg)`;
    const fade = el('div');
    const from = 0.6 * gap, to = from + mirror.size * (tall + from);
    const mask = `linear-gradient(to bottom, rgba(0,0,0,${mirror.opacity}) ${pt(from)}, rgba(0,0,0,0) ${pt(to)})`;
    fade.style.cssText = `position:absolute;overflow:hidden;left:${pt(W / 2 + x0 - pad)};top:${pt(H / 2 + y1)};width:${pt(x1 - x0 + 2 * pad)};height:${pt(Math.min(gap + tall, to) + 1)}`;
    fade.style.webkitMaskImage = mask;
    fade.style.maskImage = mask;
    const copy = el('div');
    // the shape's own box, turned as it is and then turned over about the level line y1 + gap/2
    copy.style.cssText = `position:absolute;width:${pt(W)};height:${pt(H)};left:${pt(-x0 + pad - W / 2)};top:${pt(-y1 - H / 2)}`;
    copy.style.transform = `translate(0, ${pt(2 * y1 + gap)}) scale(1, -1)${deg ? ` rotate(${deg}deg)` : ''}`;
    if (mirror.blur > 1) copy.style.filter = `blur(${pt(mirror.blur / 2)})`;
    copyDrawn([...d.children].filter((e) => !words(e)), copy);
    fade.appendChild(copy);
    holder.appendChild(fade);
    d.insertBefore(holder, d.firstChild);
  }

  /**
   * A shape's shadow. Publisher's are hard-edged copies of the shape's outline, offset: where
   * everything the shape shows is drawn in its SVGs (WordArt, a filled shape or text box, a
   * line, a photo in a plain frame), a copy of those SVGs in the shadow colour, behind them, is
   * exactly what a CSS drop-shadow draws - and stays drawing in a PDF or on paper, where a CSS
   * filter turns the whole shape into a picture (larger, slower to print, its text no longer
   * text). Anything else (text with no fill behind it, see-through pictures, picture borders)
   * keeps the filter.
   */
  function addShadow(d, shape, ctx) {
    const sh = shape.shadow;
    if (!sh) return;
    const c = /^#[0-9a-f]{6}$/i.test(sh.color || '') ? sh.color : '#808080';
    // (Publisher's softness is the whole width of the fade; the browser's is half of it)
    const blur = sh.blur > 0 && sh.blur <= 200 ? sh.blur / 2 : 0;
    const op = Math.max(0, Math.min(1, sh.opacity == null ? 1 : sh.opacity));
    const dx = isFinite(sh.dx) ? sh.dx : 0, dy = isFinite(sh.dy) ? sh.dy : 0;
    const svgs = [...d.children].filter((e) => e.classList && e.classList.contains('op-svg') && e.getAttribute('width') !== '0');
    const info = shape.image != null && ctx.images && ctx.images[shape.image];
    const opaquePic = !!info && /^image\/(jpeg|bmp)$/i.test(info.mime || '') && [0, 1, 75, 201, 202].includes(shape.shape_type);
    const vector = shape.wordart
      || (!shape.border_art && (svgs.length || opaquePic) && (shape.fill || (!shape.text && (shape.image == null || opaquePic))));
    if (!vector) {
      const a = Math.round(op * 255).toString(16).padStart(2, '0');
      d.style.filter = `drop-shadow(${pt(dx)} ${pt(dy)} ${blur ? pt(blur / 2) : 0} ${c}${a})`;
      return;
    }
    const painted = (e, name) => {
      for (let n = e; n && n.nodeType === 1; n = n.parentNode) {
        const v = (n.style && n.style[name]) || n.getAttribute(name);
        if (v) return v !== 'none';
        if (n.tagName === 'svg') break;
      }
      return name === 'fill'; // (SVG fills in black when nothing is said)
    };
    const copies = [];
    if (opaquePic && !shape.fill) {
      const s = svgEl('svg', { class: 'op-svg', width: pt(shape.w), height: pt(shape.h), viewBox: `0 0 ${shape.w} ${shape.h}` });
      s.appendChild(svgEl('rect', { width: shape.w, height: shape.h }));
      copies.push(s);
    }
    for (const src of svgs) {
      const s = src.cloneNode(true);
      for (const e of [...s.querySelectorAll('*')]) {
        if (e.closest('defs, clipPath, mask, pattern, linearGradient, radialGradient')) continue;
        if (e.tagName === 'image') { e.remove(); continue; }
        if (!/^(text|tspan|path|rect|ellipse|circle|polygon|polyline|line|use)$/.test(e.tagName)) continue;
        if (e.tagName !== 'tspan' || e.hasAttribute('fill')) {
          if (painted(e, 'fill')) { e.setAttribute('fill', c); e.style.fill = ''; }
        }
        if (e.hasAttribute('stroke') || (e.style && e.style.stroke)) {
          if (painted(e, 'stroke')) { e.setAttribute('stroke', c); e.style.stroke = ''; }
        }
        e.removeAttribute('filter');
      }
      copies.push(s);
    }
    // (one box for all of them: a see-through shadow isn't darker where the outline meets the fill)
    const box = el('div', 'op-shadow');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = `position:absolute;left:${pt(dx)};top:${pt(dy)};width:100%;height:100%;pointer-events:none` + (op < 1 ? `;opacity:${op}` : '') + (blur ? `;filter:blur(${pt(blur / 2)})` : '');
    // a stretched or slanted shadow (0.3.63, model.rs Shadow::matrix)
    const m = Array.isArray(sh.matrix) && sh.matrix.length === 4 && sh.matrix.every((v) => typeof v === 'number' && isFinite(v) && Math.abs(v) <= 8) ? sh.matrix : null;
    if (m) {
      const o = Array.isArray(sh.origin) && sh.origin.length === 2 && sh.origin.every((v) => v >= 0 && v <= 1) ? sh.origin : [0.5, 0.5];
      box.style.transformOrigin = `${o[0] * 100}% ${o[1] * 100}%`;
      box.style.transform = `matrix(${m[0]}, ${m[2]}, ${m[1]}, ${m[3]}, 0, 0)`;
    }
    for (const s of copies) {
      s.setAttribute('class', 'op-shadow-svg');
      s.style.position = 'absolute';
      s.style.overflow = 'visible';
      if (!s.style.left) s.style.left = '0';
      if (!s.style.top) s.style.top = '0';
      box.appendChild(s);
    }
    d.insertBefore(box, d.firstChild);
  }

  /** A picture border: square tiles at the corners and, evenly spaced, along the edges. */
  function renderBorderArt(shape, ctx) {
    const box = el('div', 'op-borderart');
    box.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
    const b = shape.border_art, t = b.tiles || [];
    const size = Math.min(b.size, shape.w / 2, shape.h / 2);
    if (!(size >= 1) || t.length !== 8 || t.some((i) => !ctx.images[i])) return box;
    // (Publisher fits the nearest whole number of tiles, squeezing or stretching them a little)
    // (a tile along an edge may be longer than the border is wide: a coupon's dashes. 0.4.2)
    const along = (tile, w) => {
      const k = Array.isArray(b.long) && isFinite(b.long[tile]) ? Math.max(0.1, Math.min(20, b.long[tile])) : 1;
      const n = Math.min(400, Math.max(0, Math.round((w - 2 * size) / (size * k))));
      return [n, (w - 2 * size) / Math.max(1, n)];
    };
    const put = (tile, x, y, w, h) => {
      const img = el('img');
      img.src = ctx.imageUrl(t[tile]);
      img.draggable = false;
      img.style.cssText = `position:absolute;left:${pt(x)};top:${pt(y)};width:${pt(w || size)};height:${pt(h || size)}`;
      box.appendChild(img);
    };
    const right = shape.w - size, bottom = shape.h - size;
    for (const t of [1, 3, 5, 7]) {
      const [n, e] = along(t, t % 4 === 1 ? shape.w : shape.h);
      for (let i = 0; i < n; i++) {
        const at = size + i * e;
        if (t % 4 === 1) put(t, at, t === 1 ? 0 : bottom, e + 0.05); else put(t, t === 3 ? right : 0, at, 0, e + 0.05);
      }
    }
    put(0, 0, 0); put(2, right, 0); put(4, right, bottom); put(6, 0, bottom);
    return box;
  }

  // ---- WordArt -----------------------------------------------------------------------------

  let measureCanvas = null;
  function fontMetrics(font, bold, italic) {
    if (!measureCanvas) measureCanvas = document.createElement('canvas').getContext('2d');
    measureCanvas.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}100px ${fontFamily(font)}`;
    const m = measureCanvas.measureText('Hg');
    const asc = (m.fontBoundingBoxAscent || 90) / 100, desc = (m.fontBoundingBoxDescent || 22) / 100;
    // the ink of capital letters, which WordArt stretches to fill the shape
    const ink = measureCanvas.measureText('HÉgjpÅ');
    // the ink of particular words (above and below the baseline)
    const inkOf = (t) => { const r = measureCanvas.measureText(t); return { a: (r.actualBoundingBoxAscent || 0) / 100, d: (r.actualBoundingBoxDescent || 0) / 100 }; };
    // ...and how far they reach left and right of where they start
    const across = (t) => { const r = measureCanvas.measureText(t); return { l: -(r.actualBoundingBoxLeft || 0) / 100, r: (r.actualBoundingBoxRight || 0) / 100 }; };
    return { asc, desc, across, inkAsc: (ink.actualBoundingBoxAscent || 72) / 100, inkDesc: (ink.actualBoundingBoxDescent || 20) / 100, width: (t) => measureCanvas.measureText(t).width / 100, inkOf };
  }

  /** The letters of a line of WordArt: where each starts (`xs`), how far the ink reaches (`l`,
   * `r`) and how wide it all is, as parts of the size, with the WordArt's letter spacing. */
  function wordArtLine(m, line, wa) {
    const sp = typeof wa.spacing === 'number' && wa.spacing > 0 ? Math.min(10, Math.max(0.1, wa.spacing)) : 1;
    const chars = [...line], xs = [];
    let before = '';
    for (const ch of chars) { before += ch; xs.push((m.width(before) - m.width(ch)) * sp); }
    if (!line.trim()) return { chars, xs, l: 0, r: 0, w: 0, sp };
    if (sp === 1) return Object.assign({ chars, xs, w: m.width(line), sp }, m.across(line));
    const last = chars.length - 1;
    return { chars, xs, l: xs[0] + m.across(chars[0]).l, r: xs[last] + m.across(chars[last]).r, w: xs[last] + m.width(chars[last]), sp };
  }

  /** Lines a line of WordArt up in a block as wide as the widest line (`wide`): its letters'
   * places from the block's left, and how much wider they are drawn. (0.4.13, as Publisher's
   * own picture of tools/makeprobe38.vbs) */
  function alignWordArt(q, wa, wide) {
    const spare = wide - (q.r - q.l);
    let from = -q.l, k = 1, xs = q.xs;
    const a = wa.align;
    if (a === 'stretch' && q.r > q.l) k = wide / (q.r - q.l);
    else if ((a === 'letters' || a === 'words') && spare > 0) {
      const gaps = q.chars.map((c, i) => (i && (a === 'letters' || !q.chars[i - 1].trim()) ? 1 : 0));
      const n = gaps.reduce((s, v) => s + v, 0);
      if (n) { let add = 0; xs = q.xs.map((x, i) => x + (add += gaps[i] * spare / n)); }
    } else if (a === 'right') from += spare;
    else if (a !== 'left') from += spare / 2;
    return { xs: xs.map((x) => (x + (k === 1 ? from : -q.l)) * k), k };
  }

  // Baseline offset (as a fraction of the shape height) and slope along the text, for the
  // common WordArt warps; t runs from 0 to 1 across the text.
  function wordArtWarp(type) {
    return {
      // (rings, arches, circles and buttons: wordArtCurves)
      152: (t) => -0.25 * t * t, 153: (t) => 0.25 * t * t, // curve up / down
      156: (t) => 0.06 * Math.sin(2 * Math.PI * t), 157: (t) => -0.06 * Math.sin(2 * Math.PI * t), // wave 1 / 2
      158: (t) => 0.08 * Math.sin(4 * Math.PI * t), 159: (t) => -0.08 * Math.sin(4 * Math.PI * t), // double wave
      // (slant, fade, inflate, deflate, triangle and can: wordArtEnvelope)
    }[type] || null;
  }

  /** WordArt: one font size for every line, lines centred, the block stretched to fill the shape. */
  function renderWordArt(shape, svg) {
    const wa = shape.wordart;
    const curves = !wa.vertical && shape.w > 0 && shape.h > 0 && wordArtCurves(shape);
    if (curves) return curvedWordArt(shape, svg, curves);
    const env = !wa.vertical && wordArtEnvelope(shape);
    if (env) return envelopeWordArt(shape, svg, env);
    const lines = String(wa.text || '').replace(/\r\n?/g, '\n').split('\n').filter((l, i, a) => l || a.length === 1);
    const n = Math.max(1, lines.length);
    const W = shape.w, H = shape.h;
    const m = fontMetrics(wa.font, wa.bold, wa.italic);
    const warp = wordArtWarp(shape.shape_type);
    // with a warp, the letters need room to move up and down
    const room = warp ? 0.85 : 1;
    // Publisher stretches the words' own ink to the shape, from the top of the first line to the
    // bottom of the last and across the widest: a word without descenders ("Chwaraeon", Cymru
    // p28) has taller letters than one with them. The lines are as far apart as the font's
    // height, each centred by its ink (0.3.97, measured as wordArtCurves)
    const laid = lines.map((l) => wordArtLine(m, l, wa));
    const inks = lines.map((l, i) => (l.trim() ? Object.assign(m.inkOf(l), { l: laid[i].l, r: laid[i].r }) : { a: 0.1, d: 0, l: 0, r: 0 }));
    const pitch = m.asc + m.desc;
    const inkTop = Math.max(...inks.map((q, i) => q.a - i * pitch)), inkFoot = Math.min(...inks.map((q, i) => -q.d - i * pitch));
    const size = H * room / Math.max(0.1, inkTop - inkFoot);
    const block = Math.max(1, ...inks.map((q) => (q.r - q.l) * size));
    const sx = wa.stretch === false ? Math.min(1, W / block) : W / block;
    if (wa.vertical) {
      // stacked letters: along the shape's length, each turned a quarter turn back (the shape
      // itself is turned a quarter turn, so they stand upright) and stretched to its cell
      const band = H / n, ink = m.inkAsc + m.inkDesc * 0.5;
      const stack = svgEl('g', {});
      lines.forEach((line, i) => {
        const chars = [...line];
        if (!chars.length) return;
        const cell = W / chars.length;
        const widest = Math.max(0.2, ...chars.map((ch) => m.width(ch)));
        chars.forEach((ch, j) => {
          if (!ch.trim()) return;
          const t = svgEl('text', { 'text-anchor': 'middle', x: 0, y: (m.inkAsc - ink / 2) * 100, 'font-size': 100 });
          t.setAttribute('font-family', fontFamily(wa.font));
          if (wa.bold) t.setAttribute('font-weight', 'bold');
          if (wa.italic) t.setAttribute('font-style', 'italic');
          t.setAttribute('transform', `translate(${(j + 0.5) * cell} ${(i + 0.5) * band}) rotate(-90) scale(${band * 0.96 / (widest * 100)} ${cell * 0.9 / (ink * 100)})`);
          t.textContent = ch;
          t.opTurn = new DOMMatrix().translate((j + 0.5) * cell, (i + 0.5) * band).rotate(-90).scale(band * 0.96 / (widest * 100), cell * 0.9 / (ink * 100));
          if (shape.fill) paint(t, { fill: shape.fill, line: shape.line, own: shape }, svg);
          else paint(t, { line: shape.line }, svg);
          if (!shape.fill && !shape.line) t.setAttribute('fill', '#000000');
          if (shape.line) evenLetter(t);
          stack.appendChild(t);
        });
      });
      addDepth(shape, svg, stack);
      svg.appendChild(stack);
      svg.style.overflow = 'visible';
      return svg;
    }
    const g = svgEl('g', { transform: `scale(${sx} 1)` });
    const top = H * (1 - room) / 2;
    lines.forEach((line, i) => {
      const t = svgEl('text', {});
      t.setAttribute('font-family', fontFamily(wa.font));
      t.setAttribute('font-size', size);
      if (wa.bold) t.setAttribute('font-weight', 'bold');
      if (wa.italic) t.setAttribute('font-style', 'italic');
      t.setAttribute('xml:space', 'preserve');
      const x0 = block / 2 - (inks[i].l + inks[i].r) / 2 * size;
      const spread = wa.align || laid[i].sp !== 1 ? alignWordArt(laid[i], wa, block / size) : null;
      const base = top + (inkTop + i * pitch) * size;
      if (warp) {
        // place letter by letter along the bent baseline
        let x = x0, n = 0;
        const xs = [], ys = [], rot = [], k = spread ? spread.k : 1; // (k: letters drawn wider)
        for (const ch of line) {
          if (spread) x = spread.xs[n++] * size;
          const cw = m.width(ch) * size * k;
          const mid = (x + cw / 2) / block;
          const y = base + warp(mid) * H;
          const slope = (warp(Math.min(1, mid + 0.01)) - warp(Math.max(0, mid - 0.01))) * H / (0.02 * block * sx);
          xs.push(x / k); ys.push(y); rot.push(Math.atan(slope * k) * 180 / Math.PI);
          x += cw;
        }
        t.setAttribute('x', xs.join(' '));
        t.setAttribute('y', ys.join(' '));
        t.setAttribute('rotate', rot.map((r) => r.toFixed(1)).join(' '));
        if (k !== 1) t.setAttribute('transform', `scale(${k} 1)`);
      } else {
        // (a letter spaced on its own has its own place; one of two code units counts twice)
        const k = spread ? spread.k : 1;
        t.setAttribute('x', spread ? spread.xs.map((x, j) => [...laid[i].chars[j]].concat(Array(laid[i].chars[j].length - 1).fill(0)).map(() => +(x * size / k).toFixed(3)).join(' ')).join(' ') : x0);
        t.setAttribute('y', base);
        if (k !== 1) t.setAttribute('transform', `scale(${k} 1)`);
      }
      t.textContent = line;
      t.opTurn = new DOMMatrix().scale(sx * (spread ? spread.k : 1), 1);
      if (shape.fill) paint(t, { fill: shape.fill, line: shape.line, own: shape }, svg);
      else paint(t, { line: shape.line }, svg);
      if (!shape.fill && !shape.line) t.setAttribute('fill', '#000000');
      // a stroke on stretched text would be stretched too
      if (shape.line) evenLetter(t, sx);
      g.appendChild(t);
    });
    addDepth(shape, svg, g);
    svg.appendChild(g);
    svg.style.overflow = 'visible';
    return svg;
  }

  /** 3-D WordArt: copies of the letters (`g`, a group of text elements) behind them, stepping
   * back along the depth, in the side colour. */
  function addDepth(shape, svg, g) {
    const ex = shape.wordart.extrude;
    // (with Office's 3-D settings the depth is drawn in perspective: depth3d, after the
    // letters are painted)
    if (ex && ex.view && ex.view.depth > 0.2) { svg.opSides = g.cloneNode(true); return; }
    if (!(ex && isFinite(ex.dx) && isFinite(ex.dy) && Math.hypot(ex.dx, ex.dy) > 0.2)) return;
    const len = Math.min(120, Math.hypot(ex.dx, ex.dy));
    const steps = Math.max(2, Math.min(60, Math.ceil(len / 0.6)));
    const base = /^#[0-9a-f]{6}$/i.test(ex.color || '') ? ex.color : shadeColor(shape.fill && /^#[0-9a-f]{6}$/i.test(shape.fill.color) ? shape.fill.color : '#808080', -0.45);
    const back = svgEl('g', {});
    for (let i = steps; i >= 1; i--) {
      const f = i / steps;
      const layer = svgEl('g', { transform: `translate(${ex.dx * f} ${ex.dy * f})` });
      const copy = g.cloneNode(true);
      // (the far end a little darker, so the sides read as sides)
      const c = shadeColor(base, -0.35 * f);
      for (const t of copy.querySelectorAll('text')) {
        t.setAttribute('fill', c);
        t.removeAttribute('fill-opacity');
        if (i < steps) t.setAttribute('stroke', 'none');
      }
      layer.appendChild(copy);
      back.appendChild(layer);
    }
    svg.appendChild(back);
  }

  /** A colour for the sides of 3-D letters that the letters stand out from (0.4.17): paler than dark
   * letters, darker than others. */
  function besides(fill, hex) {
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const all = [hex].concat(fill && fill.color2 && HEX6.test(fill.color2) ? [fill.color2] : []), c = [0, 1, 2].map((i) => all.reduce((t, h) => t + rgb(h)[i], 0) / all.length);
    const light = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255, k = light < 0.36 ? 0.62 : 0.52;
    return '#' + c.map((v) => Math.round(light < 0.36 ? v + (255 - v) * k : v * k).toString(16).padStart(2, '0')).join('');
  }

  /**
   * 3-D WordArt as Office draws it (shape.wordart.extrude.view, from the 3-D properties): the
   * letters turned in depth (rot_x, rot_y round the middle), seen from the viewpoint in
   * perspective (or along the skew, `parallel`), with their sides stepping back `depth` points
   * in the side colour; faces and sides lit by the ambient, key and fill lights. `svg` holds
   * the painted letters (its opSides: the letters unpainted). Each depth layer is a copy of the
   * letters placed with a CSS matrix3d, so the browser does the perspective.
   */
  function depth3d(shape, d, svg) {
    const ex = shape.wordart.extrude, v = ex && ex.view, sides = svg.opSides;
    if (!v || !sides) return;
    delete svg.opSides;
    const W = shape.w, H = shape.h, cx = W / 2, cy = H / 2;
    const rad = Math.PI / 180;
    // (signs, turn centre, viewpoint and light directions chosen by comparing with Publisher's
    // pictures of tools/makeprobe.ps1's WordArt gallery, probe-shapes.pub: Office's X turn tips
    // the bottom towards the viewer, its light y points up)
    const ay = v.rot_y * rad, ax = -v.rot_x * rad;
    const z0 = 0;
    // turn: round the vertical axis, then the horizontal one
    const rot = (x, y, z) => {
      const x1 = x * Math.cos(ay) + z * Math.sin(ay), z1 = -x * Math.sin(ay) + z * Math.cos(ay);
      return [x1, y * Math.cos(ax) - z1 * Math.sin(ax), y * Math.sin(ax) + z1 * Math.cos(ax)];
    };
    const ex0 = cx + v.ox * W + v.vx, ey0 = cy + v.oy * H + v.vy;
    const vz = Math.max(50, v.vz || 708);
    // (parallel: the full depth seen edge-on is too much, Office draws it foreshortened)
    const skew = [Math.cos(v.skew_angle * rad) * v.skew_amount * 0.45, -Math.sin(v.skew_angle * rad) * v.skew_amount * 0.45];
    // homogeneous image of the shape's point (u, w) at depth z: [x, y, w]
    const project = (u, w, z) => {
      const [x, y, zz] = rot(u - cx, w - cy, z - z0);
      const P = [x + cx, y + cy, zz + z0];
      if (v.parallel) return [P[0] + skew[0] * P[2], P[1] + skew[1] * P[2], 1];
      const k = P[2] / vz;
      return [P[0] + ex0 * k, P[1] + ey0 * k, 1 + k];
    };
    // CSS matrix3d (px) for the layer at depth z: columns are the images of u, w, 1
    const PX = 4 / 3;
    const matrix = (z) => {
      const o = project(0, 0, z), a = project(1, 0, z), b = project(0, 1, z);
      const cu = [a[0] - o[0], a[1] - o[1], a[2] - o[2]], cw = [b[0] - o[0], b[1] - o[1], b[2] - o[2]];
      return `matrix3d(${cu[0]},${cu[1]},0,${cu[2] / PX},${cw[0]},${cw[1]},0,${cw[2] / PX},0,0,1,0,${o[0] * PX},${o[1] * PX},0,${o[2]})`;
    };
    // lighting: Lambert, lights in Office's directions (x right, y up, z towards the viewer)
    const norm = (q) => { const l = Math.hypot(...q) || 1; return q.map((c) => c / l); };
    const lights = [v.key, v.fill].map((L) => ({ dir: norm([L[0], -L[1], L[2]]), i: L[3] }));
    const lit = (n) => Math.min(1.2, v.ambient + lights.reduce((s, L) => s + L.i * Math.max(0, n[0] * L.dir[0] + n[1] * L.dir[1] + n[2] * L.dir[2]), 0));
    const front = rot(0, 0, -1).map((c, i) => (i === 2 ? -c : c));
    const faceK = v.light_face ? lit(front) : 1;
    // the sides seen: those facing the way the far face moves
    const f0 = project(cx, cy, 0), f1 = project(cx, cy, v.depth);
    const mx = f1[0] / f1[2] - f0[0] / f0[2], my = f1[1] / f1[2] - f0[1] / f0[2];
    const side = norm([mx, my, 0.5 * Math.hypot(mx, my)]);
    // (each side faces its own way: the brightest that shows stands for them all)
    const cand = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]].map((q) => rot(...q)).filter((n) => n[0] * side[0] + n[1] * side[1] > -0.05);
    const sideK = Math.max(lit(side), ...cand.map((n) => lit([n[0], n[1], -n[2]])));
    const fillHex = shape.fill && /^#[0-9a-f]{6}$/i.test(shape.fill.color) ? shape.fill.color : '#808080';
    const base = /^#[0-9a-f]{6}$/i.test(ex.color || '') ? ex.color : ex.set_off ? besides(shape.fill, fillHex) : fillHex;
    const scale = (hex, k) => {
      const n = parseInt(hex.slice(1), 16);
      return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.max(0, Math.min(255, Math.round(c * k))).toString(16).padStart(2, '0')).join('');
    };
    const len = Math.hypot(mx, my);
    const steps = Math.max(2, Math.min(60, Math.ceil(len / 0.5)));
    // (a flipped shape: mirrored inside its box before it is turned)
    const flip = shape.flip_h || shape.flip_v ? ` translate(${shape.flip_h ? W * PX : 0}px, ${shape.flip_v ? H * PX : 0}px) scale(${shape.flip_h ? -1 : 1}, ${shape.flip_v ? -1 : 1})` : '';
    const place = (e, z) => { e.style.position = 'absolute'; e.style.left = '0'; e.style.top = '0'; e.style.transformOrigin = '0 0'; e.style.transform = matrix(z) + flip; };
    for (let i = steps; i >= 1; i--) {
      const z = v.depth * i / steps;
      const layer = svgEl('svg', { class: 'op-depth', width: svg.getAttribute('width'), height: svg.getAttribute('height'), viewBox: svg.getAttribute('viewBox') });
      layer.style.overflow = 'visible';
      const copy = sides.cloneNode(true);
      const c = scale(base, sideK * (1 - 0.25 * i / steps));
      for (const t of copy.querySelectorAll('text')) {
        t.setAttribute('fill', c);
        t.removeAttribute('fill-opacity');
        t.setAttribute('stroke', i === steps ? scale(base, sideK * 0.5) : 'none');
      }
      layer.appendChild(copy);
      place(layer, z);
      d.insertBefore(layer, svg);
    }
    place(svg, 0);
    if (Math.abs(faceK - 1) > 0.01) svg.style.filter = `brightness(${faceK.toFixed(3)})`;
  }

  /**
   * The shaped WordArt styles that fit the words between a top and a bottom edge (Office's text
   * shapes 138-175 but the arches, circles, curves and waves in wordArtWarp): fractions of the
   * shape's height at a point t (0-1) along its width, and for "fade up/down" how far the top
   * leans in. `a` is the style's adjust value (0-1 of the shape), or Office's default.
   */
  function wordArtEnvelope(shape) {
    const adj = shape.adjust && shape.adjust[0] != null ? shape.adjust[0] / 21600 : null;
    const A = (d) => Math.max(0, Math.min(1, adj == null ? d : adj));
    const bow = (t) => 4 * t * (1 - t); // 0 at the ends, 1 in the middle
    const v = (t) => Math.abs(2 * t - 1); // 1 at the ends, 0 in the middle
    switch (shape.shape_type) {
      // stop, chevron up / down (0.3.62; tools/makeprobe11.ps1): the edges meet in a point in the middle
      case 137: { const a = Math.min(0.45, A(0.25)); return { top: (t) => a * v(t), bottom: (t) => 1 - a * v(t) }; }
      case 140: { const a = Math.min(0.9, A(0.25)); return { top: (t) => a * v(t), bottom: (t) => 1 - a * (1 - v(t)) }; }
      case 141: { const a = Math.min(0.9, A(0.25)); return { top: (t) => a * (1 - v(t)), bottom: (t) => 1 - a * v(t) }; }
      case 138: { const a = A(0.5); return { top: (t) => a * v(t), bottom: () => 1 }; } // triangle up
      case 139: { const a = A(0.5); return { top: () => 0, bottom: (t) => a + (1 - a) * (1 - v(t)) }; } // triangle down
      // cascade up / down: rising and growing towards one end
      case 154: { const a = Math.min(0.8, A(0.44)); return { top: (t) => a * (1 - t), bottom: (t) => 1 - (a / 3) * t }; }
      case 155: { const a = Math.min(0.8, A(0.44)); return { top: (t) => a * t, bottom: (t) => 1 - (a / 3) * (1 - t) }; }
      case 160: { const a = A(0.19); return { top: (t) => a * (1 - bow(t)), bottom: (t) => 1 - a * (1 - bow(t)) }; } // inflate
      case 161: { const a = Math.min(0.45, A(0.19)); return { top: (t) => a * bow(t), bottom: (t) => 1 - a * bow(t) }; } // deflate
      case 162: { const a = A(0.8); return { top: () => 0, bottom: (t) => a + (1 - a) * bow(t) }; } // inflate bottom
      case 163: { const a = A(0.5); return { top: () => 0, bottom: (t) => 1 - (1 - a) * bow(t) }; } // deflate bottom
      case 164: { const a = A(0.2); return { top: (t) => a * (1 - bow(t)), bottom: () => 1 }; } // inflate top
      case 165: { const a = A(0.5); return { top: (t) => a * bow(t), bottom: () => 1 }; } // deflate top
      case 168: { const a = Math.min(0.45, A(0.33)); return { top: (t) => a * t, bottom: (t) => 1 - a * t }; } // fade right
      case 169: { const a = Math.min(0.45, A(0.33)); return { top: (t) => a * (1 - t), bottom: (t) => 1 - a * (1 - t) }; } // fade left
      case 170: { const a = Math.min(0.45, A(0.1)); return { top: () => 0, bottom: () => 1, lean: a }; } // fade up
      case 171: { const a = Math.min(0.45, A(0.1)); return { top: () => 0, bottom: () => 1, lean: -a }; } // fade down
      case 172: { const a = Math.min(0.9, A(0.556)); return { top: (t) => a * (1 - t), bottom: (t) => a * (1 - t) + 1 - a }; } // slant up
      case 173: { const a = Math.min(0.9, A(0.556)); return { top: (t) => a * t, bottom: (t) => a * t + 1 - a }; } // slant down
      case 174: { const a = Math.min(0.45, A(0.143)); return { top: (t) => a * (1 - bow(t)), bottom: (t) => 1 - a * bow(t) }; } // can up
      case 175: { const a = Math.min(0.45, A(0.143)); return { top: (t) => a * bow(t), bottom: (t) => 1 - a + a * bow(t) }; } // can down
      default: return null;
    }
  }

  /** A curve as a run of points: how long it is, and the point and direction (radians) at a part
   * `s` of its length (0-1; before and after it, straight on). */
  function curveOf(points) {
    const run = [0];
    for (let i = 1; i < points.length; i++) run.push(run[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const len = run[run.length - 1] || 1e-6;
    const at = (s) => {
      const q = s * len;
      let lo = 0, hi = points.length - 2;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (run[m] <= q) lo = m; else hi = m - 1; }
      const [p0, p1] = [points[lo], points[lo + 1]], d = run[lo + 1] - run[lo] || 1e-9, k = (q - run[lo]) / d;
      return [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k, Math.atan2(p1[1] - p0[1], p1[0] - p0[0])];
    };
    return { len, at };
  }

  /**
   * The WordArt styles that follow curves (0.3.97: Office's text shapes 142-151, 166 and 167),
   * worked out from the letter outlines in Publisher's own PDF of tools/makeprobe28.vbs:
   * `rigid`: paths the letters stand on, each in its own shape and turned to the path, or
   * `bands`: pairs of a top and a bottom edge the letters are bent between.
   */
  function wordArtCurves(shape) {
    const W = shape.w, H = shape.h, N = 180;
    const adj = (i) => (shape.adjust && typeof shape.adjust[i] === 'number' ? shape.adjust[i] : null);
    const line = (x0, y0, x1, y1) => curveOf([[x0, y0], [x1, y1]]);
    // an arc of an ellipse, from one angle to another (degrees, clockwise from the right)
    const arc = (cy, rx, ry, a0, a1) => curveOf(Array.from({ length: N + 1 }, (_, i) => { const t = (a0 + (a1 - a0) * i / N) * Math.PI / 180; return [W / 2 + rx * Math.cos(t), cy + ry * Math.sin(t)]; }));
    const round = (k, a0, a1) => arc(H / 2, k * W / 2, k * H / 2, a0, a1);
    // a curve level at its ends (at height `end`) and in the middle (`mid`): fractions of the height
    const bend = (end, mid) => curveOf(Array.from({ length: N + 1 }, (_, i) => { const t = i / N; return [W * t, H * (end + (mid - end) * 4 * t * (1 - t))]; }));
    const angle = (d) => { const v = adj(0); return v == null ? d : Math.max(-360, Math.min(360, v / 65536)); };
    // (the pour styles: how far in the inner edge is)
    const inner = () => { const v = adj(1); return v == null ? 0.5 : Math.max(0.02, Math.min(0.98, v / 10800)); };
    const part = (d) => { const v = adj(0); return v == null ? d : Math.max(0, Math.min(1, v / 21600)); };
    const up = (k, a) => round(k, a, 540 - a), down = (k, a) => round(k, 180 - a, a), under = (k, a) => round(k, 360 - a, a - 180);
    switch (shape.shape_type) {
      case 142: case 143: { // rings: round the edge of a drum, seen from inside or outside
        const ry = Math.max(0.01, Math.min(0.5, part(0.625) / 2)) * H, end = shape.shape_type === 142 ? 540 : -180;
        return { bands: [[arc(ry, W / 2, ry, 180, end), arc(H - ry, W / 2, ry, 180, end)]] };
      }
      case 144: return { rigid: [up(1, angle(180))] };
      case 145: return { rigid: [down(1, angle(0))] };
      case 146: { const a = angle(-179); return { rigid: [round(1, a, -a)] }; }
      case 147: { const a = angle(180); return { rigid: [up(1, a), line(0, H / 2, W, H / 2), under(1, a)] }; }
      case 148: { const a = angle(180); return { bands: [[up(1, a), up(inner(), a)]] }; }
      case 149: { const a = angle(0); return { bands: [[down(inner(), a), down(1, a)]] }; }
      case 150: { const a = angle(-179); return { bands: [[round(1, a, -a), round(inner(), a, -a)]] }; }
      case 151: {
        const a = angle(180), k = inner(), x = k * W / 2 * Math.cos(Math.PI / 6), y = k * H / 4;
        return { bands: [[up(1, a), up(k, a)], [line(W / 2 - x, H / 2 - y, W / 2 + x, H / 2 - y), line(W / 2 - x, H / 2 + y, W / 2 + x, H / 2 + y)], [under(k, a), under(1, a)]] };
      }
      case 166: { const m = part(0.2813), g = 0.03125; return { bands: [[bend(0, 0), bend(0.5 - g, m - g)], [bend(0.5 + g, m + g), bend(1, 1)]] }; }
      case 167: { const m = part(0.2803), g = 0.0208, e = 0.3266; return { bands: [[bend(0, 0), bend(e - g, m - g)], [bend(e + g, m + g), bend(1 - e - g, 1 - m - g)], [bend(1 - e + g, 1 - m + g), bend(1, 1)]] }; }
      default: return null;
    }
  }

  /**
   * WordArt along curves (wordArtCurves). Where a style has several paths or bands, each takes its
   * lines in turn (four lines on three: two, one, one); one size serves them all, as large as the
   * fullest allows.
   */
  function curvedWordArt(shape, svg, curves) {
    const wa = shape.wordart, W = shape.w, H = shape.h, S = 100; // (letters are laid out at 100pt)
    const lines = String(wa.text || '').replace(/\r\n?/g, '\n').split('\n').filter((l, i, a) => l || a.length === 1);
    const m = fontMetrics(wa.font, wa.bold, wa.italic);
    const pitch = (m.asc + m.desc) * S;
    const places = curves.rigid || curves.bands;
    // the lines of each place, with where each letter starts in its line
    const groups = [];
    for (let i = 0, from = 0; i < places.length; i++) {
      const n = Math.ceil((lines.length - from) / (places.length - i));
      const mine = lines.slice(from, from + n).map((text) => {
        const q = wordArtLine(m, text, wa), tall = m.inkOf(text);
        const letters = [];
        q.chars.forEach((ch, j) => { if (ch.trim()) letters.push({ ch, j, w: m.width(ch) * S, x: q.xs[j] * S }); });
        return { q, letters, w: q.w * S, l: q.l * S, r: q.r * S, a: tall.a * S, d: tall.d * S };
      });
      from += n;
      // shorter lines at the left, spread out...: each letter's place from the middle, and how much wider (0.4.13)
      const wide = Math.max(...mine.map((z) => z.q.r - z.q.l));
      if (wa.align) for (const z of mine) {
        const p = alignWordArt(z.q, wa, wide);
        z.k = p.k;
        for (const c of z.letters) c.from = (p.xs[c.j] - wide / 2) * S;
      }
      if (mine.some((q) => q.letters.length)) groups.push({ place: places[i], lines: mine });
    }
    const letters = svgEl('g', {});
    const letter = (ch, matrix, anchor) => {
      const tx = svgEl('text', { x: 0, y: 0, 'font-size': S, transform: `matrix(${matrix.map((v) => +v.toFixed(5)).join(' ')})` });
      if (anchor) tx.setAttribute('text-anchor', anchor);
      tx.setAttribute('font-family', fontFamily(wa.font));
      if (wa.bold) tx.setAttribute('font-weight', 'bold');
      if (wa.italic) tx.setAttribute('font-style', 'italic');
      tx.textContent = ch;
      return tx;
    };
    if (curves.rigid && groups.length) {
      // the path runs through the middle of the letters' em square, the lines of one path evenly
      // on both sides of it
      const k = Math.min(...groups.map((g) => g.place.len / Math.max(1, ...g.lines.map((q) => q.w))));
      for (const g of groups) {
        g.lines.forEach((q, j) => {
          const rise = ((g.lines.length - 1) / 2 - j) * pitch - (0.5 - m.desc) * S;
          for (const c of q.letters) {
            const wk = q.k || 1, from = c.from == null ? c.x - q.w / 2 : c.from;
            const [x, y, a] = g.place.at(0.5 + k * (from + c.w * wk / 2) / g.place.len);
            const cos = Math.cos(a) * k, sin = Math.sin(a) * k;
            letters.appendChild(letter(c.ch, [cos * wk, sin * wk, -sin, cos, x + sin * rise, y - cos * rise], 'middle'));
          }
        });
      }
    } else if (groups.length) {
      // bent between a band's two edges: a letter is drawn in thin slices, each one straight
      for (const g of groups) {
        g.wide = Math.max(1, ...g.lines.map((q) => q.r - q.l));
        g.top = Math.max(...g.lines.map((q, j) => q.a - j * pitch));
        g.bottom = Math.min(...g.lines.map((q, j) => -q.d - j * pitch));
        g.len = (g.place[0].len + g.place[1].len) / 2;
      }
      const k = Math.min(...groups.map((g) => g.len / g.wide));
      const tall = Math.max(1, ...groups.map((g) => g.top - g.bottom));
      const slices = wa.extrude ? 48 : 220; // (3-D letters are drawn many times over)
      const defs = svgEl('defs', {});
      const edge = (shape.line ? shape.line.width || 0 : 0) + 0.5;
      for (const g of groups) {
        const [top, bottom] = g.place;
        const mid = (g.top + g.bottom) / 2;
        const at = (X, v) => { const u = 0.5 + k * X / g.len, t = top.at(u), b = bottom.at(u); return [b[0] + (t[0] - b[0]) * v, b[1] + (t[1] - b[1]) * v]; };
        g.lines.forEach((q, j) => {
          const shift = -(q.l + q.r) / 2, base = -j * pitch;
          for (const c of q.letters) {
            const ink = m.across(c.ch);
            const wk = q.k || 1, x0 = c.from == null ? c.x + shift : c.from, l = x0 + ink.l * S * wk, r = x0 + Math.max(ink.r, ink.l + 0.01) * S * wk;
            const n = Math.max(1, Math.ceil((r - l) * k / g.len * slices));
            for (let i = 0; i < n; i++) {
              const a = l + (r - l) * i / n, b = l + (r - l) * (i + 1) / n;
              const [ta, tb, ba, bb] = [at(a, 1), at(b, 1), at(a, 0), at(b, 0)];
              const ax = [0, 1].map((z) => (tb[z] - ta[z] + bb[z] - ba[z]) / 2 / (b - a));
              const ay = [0, 1].map((z) => (ta[z] - ba[z] + tb[z] - bb[z]) / 2 / tall);
              const o = [0, 1].map((z) => (ta[z] + tb[z] + ba[z] + bb[z]) / 4 + ax[z] * (x0 - (a + b) / 2) + ay[z] * (base - mid));
              const tx = letter(c.ch, [ax[0] * wk, ax[1] * wk, -ay[0], -ay[1], ...o]);
              // (a little over at each side, so that no gap shows between two slices)
              const lap = 0.12 / k, id = 'opm' + (++gradId);
              const u0 = a - (i ? lap : edge / k), u1 = b + (i < n - 1 ? lap : edge / k);
              const clip = svgEl('clipPath', { id, clipPathUnits: 'userSpaceOnUse' });
              clip.appendChild(svgEl('path', { d: 'M' + [at(u0, -0.2), at(u0, 1.2), at(u1, 1.2), at(u1, -0.2)].map((p) => p.map((v) => v.toFixed(3)).join(' ')).join('L') + 'Z' }));
              defs.appendChild(clip);
              const cut = svgEl('g', { 'clip-path': `url(#${id})` });
              cut.appendChild(tx);
              letters.appendChild(cut);
            }
          }
        });
      }
      svg.appendChild(defs);
    }
    const over = curves.rigid ? 0.3 : 0.05;
    return paintLetters(shape, svg, letters, { x: -W * over, y: -H * over, width: W * (1 + 2 * over), height: H * (1 + 2 * over) }, !curves.rigid);
  }

  /** WordArt fitted between the edges of `env` (wordArtEnvelope): each letter scaled to the
   * height between them where it stands and sheared to follow them. */
  function envelopeWordArt(shape, svg, env) {
    const wa = shape.wordart;
    const lines = String(wa.text || '').replace(/\r\n?/g, '\n').split('\n').filter((l, i, a) => l || a.length === 1);
    const n = Math.max(1, lines.length);
    const W = shape.w, H = shape.h;
    const m = fontMetrics(wa.font, wa.bold, wa.italic);
    const S = 100; // letters are laid out at 100pt, then scaled
    // (the ink of all the lines together fills the shape, as in renderWordArt)
    const laid = lines.map((l) => wordArtLine(m, l, wa));
    const inks = lines.map((l, i) => (l.trim() ? Object.assign(m.inkOf(l), { l: laid[i].l, r: laid[i].r }) : { a: 0.1, d: 0, l: 0, r: 0 }));
    const pitch = m.asc + m.desc;
    const inkTop = Math.max(...inks.map((q, i) => q.a - i * pitch)), inkFoot = Math.min(...inks.map((q, i) => -q.d - i * pitch));
    const tall = Math.max(0.1, inkTop - inkFoot);
    const sx = W / Math.max(1, ...inks.map((q) => (q.r - q.l) * S));
    const letters = svgEl('g', {});
    lines.forEach((line, i) => {
      const k = inks[i], q = laid[i];
      if (!line.trim()) return;
      const from = (inkTop - k.a + i * pitch) / tall, to = (inkTop + k.d + i * pitch) / tall;
      const edges = (t) => {
        const top = env.top(t), bottom = env.bottom(t);
        // (several lines share the height between the edges)
        return [top + (bottom - top) * from, top + (bottom - top) * to].map((y) => y * H);
      };
      // the baseline where a letter's ink fills the band between the edges
      const base = (t) => { const [y0, y1] = edges(t); return y0 + (y1 - y0) * k.a / (k.a + k.d); };
      const spread = alignWordArt(q, wa, W / (S * sx));
      for (let j = 0; j < q.chars.length; j++) {
        const ch = q.chars[j], cw = m.width(ch) * S * spread.k;
        const mid = (spread.xs[j] * S + cw / 2) * sx;
        if (!ch.trim()) continue;
        const t = Math.max(0, Math.min(1, mid / W));
        const [y0, y1] = edges(t);
        const ky = (y1 - y0) / ((k.a + k.d) * S);
        // the slope of the baseline under the letter (a shear keeps the letter upright)
        const dt = Math.min(0.02, (cw * sx) / (2 * W));
        const slope = dt > 0 ? (base(Math.min(1, t + dt)) - base(Math.max(0, t - dt))) / (2 * dt * W) : 0;
        // fade up / down: the letters lean in towards the middle at the narrow edge (fade down:
        // pivoting on their tops, which keep the full width)
        const lean = env.lean ? (t - 0.5) * 2 * env.lean * W / H : 0;
        const pivot = env.lean < 0 ? lean * ky * k.a * S : 0;
        const tx = svgEl('text', { 'text-anchor': 'middle', x: 0, y: 0, 'font-size': S });
        tx.setAttribute('font-family', fontFamily(wa.font));
        if (wa.bold) tx.setAttribute('font-weight', 'bold');
        if (wa.italic) tx.setAttribute('font-style', 'italic');
        tx.setAttribute('transform', `matrix(${sx * spread.k} ${slope * sx * spread.k} ${lean * ky} ${ky} ${mid + pivot} ${base(t)})`);
        tx.textContent = ch;
        letters.appendChild(tx);
      }
    });
    const top = Math.min(0, ...[0, 0.5, 1].map((t) => env.top(t) * H)) - H * 0.1;
    return paintLetters(shape, svg, letters, { x: -W * 0.1, y: top, width: W * 1.2, height: H * 1.2 - top });
  }

  /** Paints WordArt made letter by letter (`letters`: a group of text elements, perhaps in groups
   * of their own) in the shape's fill and outline; `area`: the rectangle a gradient or picture
   * is spread over. `sliced`: a letter may be several pieces that overlap a little. */
  function paintLetters(shape, svg, letters, area, sliced) {
    const W = shape.w, H = shape.h;
    const texts = (g) => g.querySelectorAll('text');
    addDepth(shape, svg, letters);
    const f = shape.fill;
    const plain = !f || (!f.color2 && !Number.isInteger(f.image) && !HEX16.test(f.pattern || '') && !(sliced && f.opacity < 1));
    if (plain) {
      for (const tx of texts(letters)) {
        if (f) paint(tx, { fill: f, line: shape.line }, svg);
        else paint(tx, { line: shape.line }, svg);
        if (!f && !shape.line) tx.setAttribute('fill', '#000000');
        if (shape.line) evenLetter(tx);
      }
      svg.appendChild(letters);
    } else {
      // a gradient, picture or pattern runs across the whole word: the letters cut it out of
      // a rectangle the size of the shape (each letter has its own scale, so painting them one
      // by one would start the gradient again in every letter)
      const id = 'opm' + (++gradId);
      const mask = svgEl('mask', { id, maskUnits: 'userSpaceOnUse', x: -W, y: -H, width: 3 * W, height: 3 * H });
      const cut = letters.cloneNode(true);
      for (const tx of texts(cut)) tx.setAttribute('fill', '#ffffff');
      mask.appendChild(cut);
      const defs = svgEl('defs', {});
      defs.appendChild(mask);
      svg.appendChild(defs);
      const rect = svgEl('rect', Object.assign({ 'data-wa': 1 }, area));
      rect.opArea = [area.x, area.y, area.width, area.height];
      paint(rect, { fill: f, own: shape }, svg);
      rect.setAttribute('mask', `url(#${id})`);
      svg.appendChild(rect);
      if (shape.line) {
        for (const tx of texts(letters)) {
          tx.setAttribute('fill', 'none');
          paint(tx, { line: shape.line }, svg);
          evenLetter(tx);
        }
        svg.appendChild(letters);
      }
    }
    svg.style.overflow = 'visible';
    return svg;
  }


  function renderTable(shape, ctx) {
    const t = shape.table;
    const wrap = el('div', 'op-shape op-tablewrap');
    wrap.opShape = shape;
    if (runLink(shape)) wrap.title = linkTitle(shape.link);
    wrap.dataset.seq = shape.seq;
    wrap.style.left = pt(shape.x);
    wrap.style.top = pt(shape.y);
    wrap.style.width = pt(shape.w);
    wrap.style.height = pt(shape.h);
    if (shape.rotation) wrap.style.transform = `rotate(${shape.rotation}deg)`;
    const table = el('table', 'op-table');
    wrap.appendChild(table);
    table.style.width = pt(t.cols.reduce((a, b) => a + b, 0));
    table.opCols = t.cols.slice(); // (as drawn: layTurned)
    const cg = el('colgroup');
    for (const w of t.cols) {
      const c = el('col');
      c.style.width = pt(w);
      cg.appendChild(c);
    }
    table.appendChild(cg);
    const rows = t.rows.map((h) => {
      const tr = el('tr');
      tr.style.height = pt(h);
      table.appendChild(tr);
      return tr;
    });
    const taken = new Set();
    const cells = t.cells.slice().sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0);
    // (cells in one solid colour: such neighbours overlap by a hair, or the page shows between them)
    const solid = new Set();
    for (const c of cells) if (c.fill && c.fill.image == null && !c.fill.color2 && !c.fill.pattern && (c.fill.opacity == null || c.fill.opacity >= 1)) for (let r = c.r0; r <= Math.min(c.r1, 9999); r++) for (let k = c.c0; k <= Math.min(c.c1, 999); k++) solid.add(r + ',' + k);
    const drawn = [];
    for (const c of cells) {
      if (c.r0 >= rows.length || c.c0 >= t.cols.length || taken.has(c.r0 + ',' + c.c0)) continue;
      const r1 = Math.min(c.r1, rows.length - 1), c1 = Math.min(c.c1, t.cols.length - 1);
      for (let r = c.r0; r <= r1; r++) for (let k = c.c0; k <= c1; k++) taken.add(r + ',' + k);
      const td = el('td');
      td.opCell = c; // the editor finds cells through this
      if (r1 > c.r0) td.rowSpan = r1 - c.r0 + 1;
      if (c1 > c.c0) td.colSpan = c1 - c.c0 + 1;
      // the text starts inside the border: Publisher draws borders centred on the grid lines and
      // keeps the text clear of the inner half (Cymru p43: 2.25pt borders, lines break earlier).
      // Above and below too, and at the table's top and bottom edges the whole border: measured
      // with tools/rowheights.js on the 19 rows of the samples that Publisher makes taller than
      // saved for their text - text + margins + those borders gives Publisher's row height to
      // 0.1pt (Year 7 booklet p4, p17, p20, p21; no borders, p12: nothing added).
      const bw = (i) => (c.borders[i] ? c.borders[i].width / 2 : 0);
      const m = [c.margins[0] + bw(0) * (c.c0 === 0 ? 2 : 1), c.margins[1] + bw(1) * (c.r0 === 0 ? 2 : 1), c.margins[2] + bw(2) * (c1 === t.cols.length - 1 ? 2 : 1), c.margins[3] + bw(3) * (r1 === rows.length - 1 ? 2 : 1)];
      const side = cellTurn(c);
      if (!side) td.style.padding = `${pt(m[1])} ${pt(m[2])} ${pt(m[3])} ${pt(m[0])}`;
      td.style.verticalAlign = c.valign;
      if (c.fill) {
        // (a see-through fill: Cymru p78's cells are 50% pink over the white page)
        const o = c.fill.opacity == null ? 1 : c.fill.opacity;
        // a picture, blend or pattern (0.4.1) lies in a layer of its own under the text
        const rich = fillCss(c.fill, (i) => ctx.images && ctx.images[i] && ctx.imageUrl(i));
        if (rich) {
          td.classList.add('op-rich');
          const bg = el('div', 'op-cellbg');
          bg.style.background = rich;
          if (o < 1) bg.style.opacity = o;
          td.appendChild(bg);
        } else if (c.fill.image == null && o >= 1) {
          td.style.background = c.fill.color;
          const all = (n, at) => { for (let i = 0; i < n; i++) if (!solid.has(at(i))) return false; return true; };
          const hair = [];
          if (all(r1 - c.r0 + 1, (i) => (c.r0 + i) + ',' + (c1 + 1))) hair.push(`0.4px 0 0 ${c.fill.color}`);
          if (all(c1 - c.c0 + 1, (i) => (r1 + 1) + ',' + (c.c0 + i))) hair.push(`0 0.4px 0 ${c.fill.color}`);
          if (hair.length && /^#[0-9a-f]{6}$/i.test(c.fill.color)) td.style.boxShadow = hair.join(', ');
        } else if (c.fill.image == null) td.style.background = o < 1 ? `color-mix(in srgb, ${c.fill.color} ${Math.round(o * 1000) / 10}%, transparent)` : c.fill.color;
      }
      const inner = el('div', 'op-cell');
      let cellW = -m[0] - m[2];
      for (let k = c.c0; k <= c1; k++) cellW += t.cols[k];
      const noHyphen = ctx.noHyphen;
      const run = side ? t.rows.slice(c.r0, r1 + 1).reduce((a, b) => a + b, 0) - m[1] - m[3] : cellW; // (how long its lines are)
      ctx.noHyphen = !!t.no_hyphen || run < 30;
      const cellFlow = renderFlow(c.paras, ctx);
      ctx.noHyphen = noHyphen;
      cellFlow.opOwner = c;
      inner.appendChild(cellFlow);
      // the extra line spacing under the last line (see the row heights below)
      const lp = c.paras[c.paras.length - 1];
      const lr = lp && lp.runs.find((r) => !r.object && r.size);
      // Publisher's cell: the last line adds none of its extra line spacing to the row, and the
      // text sits a little lower in its lines than in a text box (about a fifth of the font's
      // line gap: Calibri, 16pt, 0.8pt - measured without borders on Year 7 booklet p12). That
      // doesn't make the row taller (p12's rows, tools/rowheights.js), so the text is moved
      // rather than padded as it was until 0.3.36.
      if (lr && !lp.spacing_exact && lp.spacing > 1) inner.style.marginBottom = pt(-(lp.spacing - 1) * lineEm(lr.font, lr.bold, lr.italic) * lr.size);
      const fp = c.paras[0];
      const fr0 = fp && fp.runs.find((r) => !r.object && r.size);
      // (...as far as the top border hasn't already moved it: with 1pt borders Calibri text sits
      // where the border puts it - Cymru p73 - and with none or hairlines lower - p11, Year 7 p12)
      const above = side === 90 ? 2 : side === 270 ? 0 : 1; // (the side the first line is at)
      const lower = fr0 && FONTS[fr0.font] ? 0.22 * FONTS[fr0.font].gap * fr0.size - (m[above] - c.margins[above]) : 0;
      if (lower > 0.05) {
        inner.style.position = 'relative';
        inner.style.top = pt(lower);
      }
      if (side) {
        // (the margins stay with the cell's sides, as those of a turned text box do)
        const q = side === 90 ? [m[1], m[2], m[3], m[0]] : [m[3], m[0], m[1], m[2]];
        inner.style.padding = `${pt(q[1])} ${pt(q[2])} ${pt(q[3])} ${pt(q[0])}`;
        inner.style.justifyContent = c.valign === 'middle' ? 'center' : c.valign === 'bottom' ? 'flex-end' : 'flex-start';
        if (inner.style.marginBottom) { cellFlow.style.marginBottom = inner.style.marginBottom; inner.style.marginBottom = ''; }
        if (inner.style.top) { cellFlow.style.position = 'relative'; cellFlow.style.top = inner.style.top; inner.style.position = inner.style.top = ''; }
        const turn = el('div', 'op-turn'), room = el('div', 'op-cellroom');
        td.classList.add('op-sided');
        td.opSide = { turn: side, c0: c.c0, c1, pad: [q[0] + q[2], q[1] + q[3]], high: t.rows.slice(c.r0, r1 + 1).reduce((a, b) => a + b, 0),
          // (a person's name in the mail merge preview: whole, however long)
          whole: !!window.OpenPub.mergeRow && c.paras.some((p) => p.runs.some((r) => /^merge:/.test(r.field || ''))) };
        turn.appendChild(inner);
        td.append(room, turn);
      } else td.appendChild(inner);
      rows[c.r0].appendChild(td);
      if (c.borders.some((b) => b) || c.diagonal) drawn.push({ td, borders: c.borders, cell: c });
    }
    // grid positions no cell claimed still need a box so the columns line up
    for (let r = 0; r < rows.length; r++) {
      for (let k = 0; k < t.cols.length; k++) {
        if (!taken.has(r + ',' + k)) rows[r].appendChild(el('td'));
      }
    }
    // Borders are drawn over the laid-out cells, centred on the grid lines as Publisher does
    // (rows grow with their text, so positions are only known after layout).
    ctx.after.push(() => {
      const svg = svgEl('svg', { class: 'op-svg' });
      const px = 96 / 72;
      const seen = new Set(), rules = [];
      // exact (fractional) cell edges, in the table's own unscaled pixels: whole-pixel offsets can
      // put a cell's bottom a pixel away from the next one's top, drawing both (Year 7 p17)
      // (a turned table is measured unturned)
      const turned = [];
      for (let n = wrap; n; n = n.parentElement && n.parentElement.closest('.op-shape')) if (n.style.transform) { turned.push([n, n.style.transform]); n.style.transform = 'none'; } // (also when a group round it is, 0.4.18)
      const wr = wrap.getBoundingClientRect();
      const zoom = wrap.offsetWidth ? wr.width / wrap.offsetWidth : 1;
      const edges = drawn.map(({ td }) => td.getBoundingClientRect());
      for (const [n, t] of turned) n.style.transform = t;
      for (let n = 0; n < drawn.length; n++) {
        const { borders } = drawn[n];
        const r = edges[n];
        const x0 = (r.left - wr.left) / zoom, y0 = (r.top - wr.top) / zoom, x1 = (r.right - wr.left) / zoom, y1 = (r.bottom - wr.top) / zoom;
        const sides = [[x0, y0, x0, y1], [x0, y0, x1, y0], [x1, y0, x1, y1], [x0, y1, x1, y1]];
        const dg = drawn[n].cell.diagonal, up = drawn[n].cell.diagonal_up;
        if (dg && dg.width > 0) svg.appendChild(svgEl('line', { x1: x0, y1: up ? y1 : y0, x2: x1, y2: up ? y0 : y1, stroke: dg.color, 'stroke-width': dg.width * px, class: 'op-diagonal' }));
        for (let i = 0; i < 4; i++) {
          const b = borders[i];
          if (!b) continue;
          const key = sides[i].map((v) => Math.round(v * 4)).join(',');
          if (seen.has(key)) continue;
          seen.add(key);
          // (the table's own edges are drawn inside it, and no line reaches out of it: 0.4.2,
          // tools/makeprobe33.vbs)
          let [ax, ay, bx, by] = sides[i];
          const c = drawn[n].cell, half = b.width * px / 2, stand = i % 2 === 0;
          const edge = [c.c0 === 0, c.r0 === 0, c.c1 >= t.cols.length - 1, c.r1 >= rows.length - 1];
          if (edge[i]) { const by1 = i < 2 ? half : -half; if (stand) { ax += by1; bx += by1; } else { ay += by1; by += by1; } }
          rules.push({ stand, at: stand ? ax : ay, a: stand ? ay : ax, b: stand ? by : bx, color: b.color, w: b.width * px, half, from: stand ? edge[1] : edge[0], to: stand ? edge[3] : edge[2] });
        }
      }
      // (pieces of one line are drawn as one: overlapping ends showed as darker ticks. 0.4.2)
      const near = (p, q) => Math.abs(p - q) < 0.3;
      for (const q of rules.sort((p, r) => p.a - r.a)) {
        const on = !q.gone && rules.filter((r) => r !== q && r.stand === q.stand && r.color === q.color && r.w === q.w && near(r.at, q.at)).sort((p, r) => p.a - r.a);
        for (const r of on || []) if (!r.gone && r.a >= q.a && near(r.a, q.b)) { q.b = r.b; q.to = r.to; r.gone = true; }
      }
      for (const q of rules) {
        if (q.gone) continue;
        const a = q.a - (q.from ? 0 : q.half), b = q.b + (q.to ? 0 : q.half);
        svg.appendChild(svgEl('line', Object.assign(q.stand ? { x1: q.at, y1: a, x2: q.at, y2: b } : { x1: a, y1: q.at, x2: b, y2: q.at }, { stroke: q.color, 'stroke-width': q.w })));
      }
      wrap.appendChild(svg);
    });
    return wrap;
  }

  const cellTurn = (c) => (c.rotate === 90 || c.rotate === 270 ? c.rotate : 0);
  /**
   * Words on their side in table cells (0.4.20; Cell.rotate, tools/makeprobe39.vbs): the lines run
   * the way the cell is tall, so its row must be tall enough for them all to stand side by side in
   * the column. (Publisher widens the column instead, and a file from it has those widths:
   * builder.rs. Here the row grows, as for any other cell, and the columns stay as they were made.)
   * Then each is laid out in a box as wide as the cell is tall, to be turned (turnText).
   * `o`: for a page that is finished already, while its words are typed or once they have changed
   * (app.js keepSides): `whole(cell)` - no word of this cell is cut in two; `widen` - a column too
   * narrow for the lines a cell must have is made wider, as Publisher does.
   */
  function layTurned(root, o) {
    const cells = [...root.querySelectorAll('td.op-sided')];
    if (!cells.length) return;
    const px = 96 / 72;
    const across = (td) => { const w = td.closest('table').opCols; let a = 0; for (let k = td.opSide.c0; k <= td.opSide.c1; k++) a += w[k] || 0; return a; };
    for (const td of cells) {
      const s = td.opSide, room = td.querySelector(':scope > .op-cellroom'), turn = td.lastElementChild, inner = turn.firstElementChild, flow = inner.querySelector('.op-flow');
      turn.style.transform = '';
      // (the last line's extra spacing is a margin less than nothing)
      const less = -(parseFloat(flow.style.marginBottom) || 0) * px;
      let most = (across(td) - s.pad[1]) * px + less;
      const tabs = [...flow.querySelectorAll('.op-tab')].filter((e) => e.opTab);
      // (a pixel to spare: the widths from Publisher are exact)
      const tall = (long) => {
        turn.style.width = pt(long + s.pad[0]);
        if (tabs.length) tabsAgain(tabs, turn);
        return flow.offsetHeight;
      };
      const wide = (how) => { turn.classList.add('op-asit'); flow.style.width = how; const w = flow.offsetWidth / px + 1; flow.style.width = ''; turn.classList.remove('op-asit'); return w; };
      const made = Math.max(1, s.high - s.pad[0]), words = () => Math.max(made, Math.min(1500, wide('min-content')));
      const lone = s.whole || (o && o.whole && o.whole(td.opCell)) ? words() : made;
      let long = lone;
      inner.opOverflow = false;
      if (tall(lone) > most + 1) {
        // (as long as its longest line, at the most: past that nothing gets better. And a row that
        // grows is as tall as its longest word: words are only cut where Publisher did)
        let lo = words();
        if (tabs.length) tall(3000); // (tabs as wide as they are when no line is broken)
        let hi = Math.max(lo, Math.min(3000, wide('max-content')));
        const least = tall(hi);
        if (least > most + 1) {
          // (fewer lines than there are can't be: the column is too narrow for them)
          const short = (least - most) / px;
          if (o && o.widen) { const t = td.closest('table'); t.opCols[s.c1] += short; t.querySelectorAll('col')[s.c1].style.width = pt(t.opCols[s.c1]); t.style.width = pt(t.opCols.reduce((a, b) => a + b, 0)); most += short * px; }
          else inner.opOverflow = true;
        }
        const enough = Math.max(least, most + 1);
        if (tall(lo) <= enough) hi = lo;
        while (hi - lo > 0.5) { const mid = (lo + hi) / 2; if (tall(mid) <= enough) hi = mid; else lo = mid; }
        long = hi;
      }
      // (up to a whole pixel: rows are laid out in those)
      s.need = long + s.pad[0];
      room.style.height = long > made ? Math.ceil(s.need * px - 0.01) + 'px' : '';
    }
    // (all the rows and columns have their sizes now)
    const high = cells.map((td) => td.offsetHeight / px || td.opSide.high);
    cells.forEach((td, i) => {
      const s = td.opSide, turn = td.lastElementChild, h = Math.max(1, high[i], s.need), w = across(td);
      turn.style.width = pt(h);
      turn.style.height = pt(w);
      turn.opTurn = s.turn === 90 ? `translateX(${pt(w)}) rotate(90deg)` : `translateY(${pt(h)}) rotate(-90deg)`;
      const tabs = [...turn.querySelectorAll('.op-tab')].filter((e) => e.opTab);
      if (tabs.length) tabsAgain(tabs, turn);
      if (o) turn.style.transform = turn.opTurn;
    });
  }
  /** Tab stops laid out again, for a line length that has changed (words on their side). */
  function tabsAgain(tabs, node) {
    const turned = [];
    for (let n = node; n; n = n.parentElement && n.parentElement.closest('.op-shape')) if (n.style.transform) { turned.push([n, n.style.transform]); n.style.transform = 'none'; }
    for (const e of tabs) e.style.width = '';
    const k = node.offsetWidth ? node.getBoundingClientRect().width / node.offsetWidth * 96 / 72 : 96 / 72;
    layoutTabs({ tabs: tabs.map((e) => ({ span: e, para: e.opTab.para, block: e.parentNode })), defaultTab: tabs[0].opTab.def, pxPerPt: () => k });
    for (const [n, was] of turned) n.style.transform = was;
  }

  /**
   * The large first letter of centred or right-aligned words next to them (0.4.21, DropCap::near).
   * Publisher leaves it at the edge of the box, a long way from its words, and so do files that come
   * from it. The words keep their places: only the letter moves, by the room left before the
   * longest of the lines beside it - so a centred line and its letter are centred together.
   */
  function standBeside(root) {
    for (const w of root.querySelectorAll('.op-drop')) {
      if (!w.opCapBox || !w.opCapBox.near) continue;
      const back = upright(w.parentElement);
      w.style.transform = '';
      // (by the width it was given: offsetWidth is a whole number)
      const own = w.closest('.op-para'), me = w.getBoundingClientRect(), k = me.width ? me.width / (w.opCapBox.wide * 96 / 72) : 1;
      let least = Infinity;
      for (let para = own; para; para = para.nextElementSibling) {
        if (!para.classList.contains('op-para')) continue;
        if (para !== own && para.getBoundingClientRect().top >= me.bottom) break;
        for (const s of para.querySelectorAll('span')) {
          if (w.contains(s) || s.classList.contains('op-wrap') || (s.closest('.op-obj') && s.closest('.op-obj') !== s)) continue;
          if (!s.classList.contains('op-obj') && !/[^\s\u00ad\u200b\u2060\u2063]/.test(s.textContent)) continue;
          for (const r of s.getClientRects()) if (r.width > 0.5 && (r.top + r.bottom) / 2 < me.bottom && r.bottom > me.top) least = Math.min(least, r.left);
        }
      }
      let gap = least - me.right;
      if (least === Infinity) { // (nothing beside it: placed as a word would be)
        const box = own.getBoundingClientRect();
        gap = (box.right - me.right) / (w.opCapBox.align === 'center' ? 2 : 1);
      }
      // (not on to a shape: words that went past it leave the letter where it is)
      const flow = own.parentElement, W = flow.opWrap;
      if (W && W.rects) {
        const u = k * 96 / 72, at = w.opCapAt || 0, sh = W.shift || 0, cols = flow.opCols;
        const fl = flow.getBoundingClientRect().left + (cols ? Math.floor(at / cols.h + 0.001) * (cols.w + cols.gap) * u : 0);
        let free = Infinity;
        for (const r of W.rects) if (!r.cap && r.y0 - sh < at + w.opCapBox.tall && r.y1 - sh > at && fl + r.x0 * u >= me.right - 0.5) free = Math.min(free, fl + r.x0 * u - me.right);
        if (gap > free) gap = least === Infinity ? free : 0;
      }
      if (gap > 0.5 * k) w.style.transform = `translateX(${(gap / k).toFixed(2)}px)`; // (it may be placed by either of two ways: placeCaps)
      back();
    }
  }

  /**
   * Words that stand in the middle or at the bottom of their box: a large first letter that goes
   * down further than the words takes all of its lines, and the paragraph's space after it
   * (measured: tools/makeprobe42.vbs; 0.4.21).
   */
  function capRoom(box, flow) {
    if (flow.opCols || flow.opValign || !/center|flex-end/.test(box.style.justifyContent)) return;
    const own = capsOf(flow);
    if (!own.length) return;
    const extra = flow.opExtra || 0;
    flow.style.marginBottom = extra ? pt(-extra) : '';
    const fr = flow.getBoundingClientRect(), k = flow.offsetWidth ? fr.width / flow.offsetWidth * 96 / 72 : 0;
    if (!(k > 0)) return;
    const cs = getComputedStyle(box), room = box.offsetHeight * 0.75 - (parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)) * 0.75;
    let need = 0;
    for (const [, w] of own) need = Math.max(need, (w.getBoundingClientRect().top - fr.top) / k + w.opCapBox.high + w.opCapBox.after);
    const high = fr.height / k, more = Math.min(need, room) - (high - extra);
    if (more > 0.05) flow.style.marginBottom = pt(more - extra);
  }

  // Publisher doesn't show text that doesn't fit its frame: hide paragraphs that start below
  // the bottom of their frame (the frame itself clips the rest).
  function hideOverflow(pg) {
    for (const box of pg.querySelectorAll('.op-text')) {
      const flow = box.firstElementChild;
      if (!flow) continue;
      // (a turned or flipped box is measured unturned)
      const shapeEl = box.closest('.op-shape');
      const turn = shapeEl && shapeEl.style.transform, turned = [];
      // (also when it is a group round it that is turned, 0.4.18)
      for (let n = shapeEl; n; n = n.parentElement && n.parentElement.closest('.op-shape')) if (n.style.transform) { turned.push([n, n.style.transform]); n.style.transform = 'none'; }
      // (and so is turned text in a box)
      const holder = box.parentElement && box.parentElement.classList.contains('op-turn') ? box.parentElement : null;
      if (holder) holder.style.transform = 'none';
      // the first line always shows; later ones must fit (lineFits)
      flow.classList.remove('op-cut');
      capRoom(box, flow);
      const fc = fitContext(box, flow);
      // (a turned shape keeps the rule before: lineFits was measured on boxes that aren't turned,
      // and a turned star's text area comes out narrower than Publisher's - Cymru p7 "Soft
      // Mutation!" breaks onto a second line that the stricter rule would hide)
      fc.loose = !!turn;
      for (const para of flow.children) {
        if (!para.classList.contains('op-para') || para === flow.querySelector('.op-para')) continue;
        const first = para.querySelector('span');
        const r = first && first.getClientRects()[0];
        if (r && !lineFits(first, r, fc)) para.style.visibility = 'hidden';
      }
      const cut = cutLines(box, flow, fc);
      box.opOverflow = cut || textCutOff(box, flow, fc);
      for (const [n, t] of turned) n.style.transform = t;
      if (holder && holder.opTurn) holder.style.transform = holder.opTurn;
    }
  }

  /** What lineFits needs to know about a frame (measured with the text laid out). */
  function fitContext(box, flow) {
    const br = box.getBoundingClientRect();
    const kk = box.offsetHeight ? br.height / box.offsetHeight : 1; // screen px per CSS px
    const cs = getComputedStyle(box);
    const padTop = parseFloat(cs.paddingTop) || 0, padBottom = parseFloat(cs.paddingBottom) || 0;
    const fr = flow.getBoundingClientRect();
    const shift = ((flow.opWrap && flow.opWrap.shift) || 0) * 96 / 72;
    // (offset: how far the text sits below where it would be from the top - a centred flow that
    // doesn't fit starts above the frame; lines are tested where they'd be from the top)
    return { br, fr, kk, k: kk * 96 / 72, outer: br.bottom, bottom: br.bottom - padBottom * kk, offset: fr.top + shift * kk - (br.top + padTop * kk) };
  }

  /**
   * Whether a line of text fits its frame, as Publisher decides: the top of the line plus a
   * single line's height (no extra line spacing) inside the text area, with a quarter of a pixel
   * to spare - the rule linked frames already used (overflowPoint). Measured against Publisher
   * with tools/linefit.js on 366 boxes of the samples: it shows as many lines as Publisher in 364
   * (the rule before, 95% of the letters inside the frame's outer edge: 357; it kept a second
   * line in a 45pt box, Cymru p29, and lines of double-spaced text, probe-valign). `span`, `r`:
   * a piece of the line and one of its boxes.
   */
  function lineFits(span, r, fc) {
    const l = span.opLine;
    if (!l || !l.single || fc.loose) return r.top - fc.offset + r.height * 0.95 <= fc.outer;
    const top = r.top - fc.offset + (l.base - l.top) * fc.k;
    return top + l.single * fc.k <= fc.bottom + 0.375 * fc.k;
  }

  /** Where the letters of a line (from cutLines) start and end on the screen: [top, bottom] of
   * their ink, from each piece's font (a piece's box is the font's whole ascent and descent). */
  let inkCanvas = null;
  function inkOfLine(line) {
    if (!inkCanvas) inkCanvas = document.createElement('canvas').getContext('2d');
    let top = Infinity, bottom = -Infinity;
    for (const [span, r] of line.items) {
      const cs = getComputedStyle(span);
      inkCanvas.font = `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`;
      // (only the letters on this line: a paragraph's piece runs over several)
      const tn = span.firstChild;
      let text = '';
      if (span.getClientRects().length > 1) {
        const rg = document.createRange();
        for (let c = 0; c < tn.data.length; c++) {
          rg.setStart(tn, c);
          rg.setEnd(tn, c + 1);
          const q = rg.getClientRects()[0];
          if (q && Math.abs(q.top - r.top) < 1) text += tn.data[c];
        }
      } else text = tn.data;
      const m = inkCanvas.measureText(text || ' ');
      const box = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
      if (!(box > 0)) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); continue; }
      const s = r.height / box;
      top = Math.min(top, r.top + (m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * s);
      bottom = Math.max(bottom, r.top + (m.fontBoundingBoxAscent + m.actualBoundingBoxDescent) * s);
    }
    return [top, bottom];
  }

  /**
   * Publisher shows a line of text whole or not at all: a line that doesn't fit the frame
   * (lineFits) isn't drawn, and the lines that fit are drawn whole, even where letters reach past
   * the frame's edge (Cymru textbook p48: half a row of underscores showed under the last one
   * Publisher shows; p27: the last line's descenders were cut off). The flow is cut off between
   * the last line that fits and the next (.op-cut), and the frame lets the lines that fit hang
   * out of it (.op-whole). A centred or bottom-aligned frame then aligns only the lines it shows,
   * as Publisher does. Frames with columns, with a table or picture in the text, centred text
   * flowing round shapes, and linked frames whose text goes on in the next are clipped at the
   * frame's edge as before. Returns whether words were cut off.
   */
  function cutLines(box, flow, fc) {
    flow.classList.remove('op-cut', 'op-close');
    flow.style.removeProperty('--op-cut');
    box.classList.remove('op-whole');
    // (an empty box's "Double-click to type" stays inside it; centred text flowing round shapes
    // is placed by alignWrapped, which would have to place it again)
    if (flow.opValign || flow.opCols || flow.classList.contains('op-blank') || flow.querySelector('.op-obj') || (flow.opOwner && flow.opOwner._range && flow.opOwner._range[1])) return false;
    const { br, fr, kk, offset } = fc;
    if (!br.height || !box.offsetHeight) return false;
    const words = (n) => /\S/.test(n.data.replace(/[­⁠\u2063\u200B ]/g, ''));
    const lines = [];
    let tight = false; // (letters that reach above the box, as Publisher shows them)
    for (const span of flow.querySelectorAll('span')) {
      if (span.classList.contains('op-wrap') || span.classList.contains('op-cap') || span.closest('.op-obj')) continue;
      const tn = span.firstChild;
      if (!tn || tn.nodeType !== 3) continue;
      const para = span.closest('.op-para');
      // (a paragraph that isn't shown takes no room either, even when this line of it would fit:
      // its large first letter doesn't; 0.4.21)
      const out = !!para && para.style.visibility === 'hidden';
      const w = words(tn) && !(para && para.style.visibility === 'hidden');
      // (lines set much closer than their letters are tall lie over each other: told apart by where they start)
      const close = span.opLine && span.opLine.lh > 0 ? span.opLine.lh * fc.k : 0;
      for (const r of span.getClientRects()) {
        if (!r.height || !r.width) continue;
        const line = lines.find((l) => (close && close < r.height * 0.55 ? Math.abs(l.t - r.top) < close * 0.5 : Math.min(l.b, r.bottom) - Math.max(l.t, r.top) > Math.min(l.b - l.t, r.height) * 0.5));
        if (line && out) line.out = true;
        if (close && close < r.height * 0.55) tight = true;
        if (line) { line.t = Math.min(line.t, r.top); line.b = Math.max(line.b, r.bottom); line.h = Math.max(line.h, r.height); line.w = line.w || w; line.items.push([span, r]); } else lines.push({ out, t: r.top, b: r.bottom, h: r.height, w, items: [[span, r]] });
      }
    }
    lines.sort((a, b) => a.t - b.t);
    box.classList.add('op-whole');
    // (the first line always shows - unless a shape has pushed it out of the frame altogether)
    const i = lines.findIndex((l, j) => (j > 0 ? l.out || !l.items.every(([s, r]) => lineFits(s, r, fc)) : (l.t + l.b) / 2 - offset > br.bottom));
    if (i < 0) return false;
    // between the two lines' letters: the boxes the lines are laid out in overlap (Cymru p27:
    // cut at the bottom of the one above, the tops of the next line's tall letters showed)
    let y = lines[0].t;
    if (i > 0) {
      const above = inkOfLine(lines[i - 1]), below = inkOfLine(lines[i]);
      // (where letters overlap - deep descenders over tall letters, Comic Sans single-spaced,
      // Cymru p27, half a point - the middle of the overlap: a hair off each, never a fifth of
      // the line that shows)
      y = Math.max((above[1] + below[0]) / 2, above[0] + (above[1] - above[0]) * 0.8);
    }
    flow.style.setProperty('--op-cut', ((y - fr.top) / kk).toFixed(2) + 'px');
    flow.classList.add('op-cut');
    flow.classList.toggle('op-close', tight);
    return lines.slice(i).some((l) => l.w);
  }

  /** Whether words in a text box are hidden because they don't fit: a paragraph left out, or
   * its last line cut off at the bottom. (Not worked out for table cells, or a linked box whose
   * text carries on in the next one.) */
  function textCutOff(box, flow, fc) {
    const el = box.closest('.op-shape');
    const sh = el && el.opShape;
    if (!sh || box.closest('td')) return false;
    if (flow.opOwner && flow.opOwner._range && flow.opOwner._range[1]) return false;
    const words = (n) => /\S/.test(n.textContent.replace(/[\u00AD\u2060\u2063\u200B]/g, ''));
    // (in columns, what doesn't fit goes on in further columns, off to the right; 0.4.21)
    const wide = flow.style.columnCount ? flow.getBoundingClientRect().right + 1 : Infinity;
    // the box's first line always shows, however tall (a heading in a box cut close round it:
    // Publisher shows it whole - Year 7 p14 "Healthy Eating", Cymru p43's big digits)
    let firstTop = null;
    for (const para of flow.children) {
      if (!para.classList.contains('op-para') || !words(para)) continue;
      if (para.style.visibility === 'hidden') return true;
      const spans = [...para.querySelectorAll('span')].filter((s) => !s.classList.contains('op-wrap') && words(s));
      const last = spans[spans.length - 1];
      const rs = last ? last.getClientRects() : [];
      const r = rs[rs.length - 1];
      if (r && r.left >= wide) return true;
      if (firstTop === null) {
        const f = spans[0] && spans[0].getClientRects()[0];
        firstTop = f ? f.top : null;
        // (...if it is in the box: a first line pushed below it by a shape is lost too)
        if (r && f && r.top - f.top < r.height * 0.5) {
          if ((f.top + f.bottom) / 2 - fc.offset > fc.outer) return true;
          continue;
        }
      }
      if (r && !lineFits(last, r, fc)) return true;
    }
    return false;
  }

  // ---- pages -------------------------------------------------------------------------------

  /**
   * Renders one page. `opts.imageUrl(index)` gives the URL of a picture; `opts.scale` is the
   * zoom (1 = 100%, i.e. 96 CSS px per inch). Returns the wrapper element (sized in px).
   */
  // ---- linked text frames ----------------------------------------------------------------------

  // A story can flow through a chain of frames (TextBody.chain 0, 1, 2 ...; only frame 0 holds the
  // paragraphs). Each frame shows the text from where the previous one filled up. Positions in a
  // story are { p: paragraph, o: character offset in it }.

  const runLen = (r) => (r.object ? 1 : r.text.length);

  /** Paragraphs from position `from` up to (not including) `to` (null = the end). */
  const SPLIT = Symbol('split'), ON = Symbol('goes on');
  function sliceStory(paras, from, to) {
    const out = [];
    const end = to || { p: paras.length, o: 0 };
    for (let p = from.p; p < paras.length && (p < end.p || (p === end.p && end.o > 0)); p++) {
      const src = paras[p];
      const a = p === from.p ? from.o : 0;
      const b = p === end.p ? end.o : Infinity;
      const runs = [];
      let pos = 0;
      for (const r of src.runs) {
        const len = runLen(r), s = Math.max(a, pos), e = Math.min(b, pos + len);
        if (e > s || (len === 0 && pos >= a && pos <= b)) runs.push(r.object ? r : Object.assign({}, r, { text: r.text.slice(s - pos, e - pos) }));
        pos += len;
      }
      const para = Object.assign({}, src, { runs: runs.length ? runs : [Object.assign({}, src.runs[0] || {}, { text: '' })] });
      // (what isn't drawn where it is cut is kept beside it: `_cut` never gets into the publication)
      if (a > 0) { // a paragraph carried on from the previous frame
        para._cut = { bullet: src.bullet || null, drop: src.drop || null, first: src.first || 0, before: src.before || 0 };
        para.bullet = null; para.drop = null; para.first = 0; para.before = 0;
      }
      if (b < Infinity) {
        para._cut = Object.assign({}, para._cut, { after: src.after || 0 });
        para.after = 0;
        para[ON] = true;
        // a word broken where the box is full keeps its hyphen (only drawn: a symbol isn't saved)
        const t = src.runs.map((r) => (r.object ? '\ufffc' : r.text)).join('');
        if (/[A-Za-zÀ-ɏ]/.test(t[b - 1] || '') && /[a-zß-ɏ]/.test(t[b] || '')) para[SPLIT] = true;
      }
      out.push(para);
    }
    return out;
  }

  /** The part of a paragraph a box shows, with the settings that aren't drawn where it is cut. */
  const wholeOf = (p) => {
    const o = Object.assign({}, p);
    for (const k in (p && p._cut) || {}) if (!o[k]) o[k] = p._cut[k];
    delete o._cut;
    return o;
  };
  /** The settings of a paragraph of the story that a box shows part of, with what was changed in
   * that box (`now`, which was `was`): only that, as the part shown has no bullet or space of its
   * own where it was cut (0.4.15: before, the change was lost). */
  function joinedProps(para, now, was) {
    const out = Object.assign({}, para);
    if (!now || !was) return out;
    const val = (v) => (v ? JSON.stringify(v) : 0), changed = (k) => val(now[k]) !== val(was[k]);
    // (the true settings are compared, not those of the part that is drawn)
    was = wholeOf(was);
    now = wholeOf(now);
    for (const k of new Set([...Object.keys(now), ...Object.keys(was)])) {
      if (k === 'runs' || !changed(k)) continue;
      if (now[k] == null) delete out[k]; else out[k] = now[k];
    }
    if (changed('left') && (out.first || 0) < -(out.left || 0)) out.first = -(out.left || 0);
    return out;
  }
  /** Puts edited paragraphs back into the story in place of the range they were cut from (`was`:
   * those paragraphs before they were edited). */
  function spliceStory(paras, from, to, edited, was) {
    // (as many as before: what was changed about the first and the last is known)
    const same = was && was.length === edited.length, only = same && edited.length === 1 && from.o > 0 && to && to.o > 0 && from.p === to.p;
    const first0 = edited[0], last0 = edited[edited.length - 1];
    // (a paragraph made into two: `middle`, both of it from the middle of one)
    const n0 = edited.length, more = was && n0 > was.length, fewer = was && n0 < was.length;
    // (...or the last line is a copy of the paragraph that began in the box before)
    const middle = (more && was.length === 1 && from.o > 0) || (n0 > 1 && !!last0._cut && 'first' in last0._cut);
    const head = sliceStory(paras, { p: 0, o: 0 }, from);
    const tail = to ? sliceStory(paras, to, null) : [];
    if (from.o > 0 && head.length) {
      // the first edited paragraph continues the last one before it
      const last = head.pop(), first = edited[0];
      edited = [Object.assign(joinedProps(paras[from.p], same ? first0 : null, same ? was[0] : null), { runs: last.runs.concat(first ? first.runs : []) })].concat(edited.slice(1));
    }
    if (to && to.o > 0 && tail.length) {
      const first = tail.shift(), last = edited.pop();
      // (paragraphs joined into one are like the first of them, as in a box of its own)
      const props = only || (fewer && n0 === 1 && from.o > 0) ? last : fewer ? wholeOf(last0) : joinedProps(paras[to.p], same ? last0 : null, same ? was[was.length - 1] : null);
      if (more || middle) {
        // (only the first of the two has the large letter, and starts the list again)
        if (middle || !last0.drop) delete props.drop;
        if (props.bullet && props.bullet.start != null && (middle || (last0.bullet && last0.bullet.start == null))) {
          props.bullet = Object.assign({}, props.bullet);
          delete props.bullet.start;
        }
      }
      edited = edited.concat([Object.assign({}, props, { runs: (last ? last.runs : []).concat(first.runs) })]);
    }
    // (a new line made from the part of a paragraph that is in this box: it is like that paragraph)
    edited = edited.map((p) => {
      if (!p._cut) return p;
      const q = Object.assign({}, p);
      for (const k of ['bullet', 'first', 'before', 'after']) if (!q[k] && p._cut[k]) q[k] = p._cut[k];
      if (!p.bullet && q.bullet) { q.bullet = Object.assign({}, q.bullet); delete q.bullet.start; }
      return q;
    });
    return head.concat(edited, tail).map((p) => {
      const q = Object.assign({}, p, { runs: p.runs.filter((r, i, a) => r.object || r.text || a.length === 1) });
      delete q._cut;
      return q;
    });
  }

  /** Where the text in a rendered frame stops fitting: a story position relative to the paragraphs
   * rendered, or null when everything fits. */
  function overflowPoint(box) {
    const flow = box.querySelector('.op-flow');
    if (!flow) return null;
    const br = box.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(box).paddingBottom) || 0;
    const limit = br.bottom - pad + 0.5;
    // (in columns, what doesn't fit goes on in further columns, off to the right: 0.4.1)
    const wide = flow.style.columnCount ? flow.getBoundingClientRect().right + 1 : Infinity;
    const paras = [...flow.children].filter((c) => c.classList.contains('op-para'));
    for (let pi = 0; pi < paras.length; pi++) {
      const para = paras[pi], all = para.getBoundingClientRect();
      // (a large first letter that doesn't fit takes its words along to the next box, as
      // hideOverflow doesn't show them here; 0.4.21)
      const cap = pi > 0 && para.querySelector(':scope > .op-drop');
      if (cap) { const q = cap.getBoundingClientRect(); if (q.top + q.height * 0.95 > br.bottom) return { p: pi, o: 0 }; }
      if (all.bottom <= limit && all.right <= wide) continue;
      // the first piece of this paragraph whose line runs past the bottom
      const items = [];
      for (const span of para.querySelectorAll('*')) {
        if (span.opOff == null || span.classList.contains('op-cap')) continue; // (a drop cap goes with its first line)
        const tn = span.firstChild && span.firstChild.nodeType === 3 && !span.dataset.field ? span.firstChild : null;
        if (tn) {
          let off = span.opOff;
          for (let i = 0; i < tn.data.length; i++) {
            if (tn.data[i] === '­' || tn.data[i] === '\u200B') continue;
            items.push({ node: tn, i, off });
            off++;
          }
        } else items.push({ el: span, off: span.opOff });
      }
      // the bottom of the line a piece sits on
      const px = 96 / 72;
      const bottom = (it) => {
        if (it.el) { const q = it.el.getBoundingClientRect(); return q.left >= wide ? Infinity : q.bottom + (it.el.opBelow || 0) * px; }
        const r = document.createRange();
        r.setStart(it.node, it.i);
        r.setEnd(it.node, it.i + 1);
        const rects = r.getClientRects();
        // (the last: a letter after a broken word's hyphen has an empty one at the end of that line too)
        if (!rects.length) return -Infinity;
        const q = rects[rects.length - 1];
        return q.left >= wide ? Infinity : q.bottom + (it.node.parentNode.opBelow || 0) * px;
      };
      let lo = 0, hi = items.length; // first item that doesn't fit
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bottom(items[mid]) > limit) hi = mid; else lo = mid + 1;
      }
      if (lo >= items.length) continue;
      return { p: pi, o: lo === 0 ? 0 : items[lo].off };
    }
    return null;
  }

  /** Text frames that belong to chains, grouped by story, each list in chain order. */
  function storyChains(doc) {
    const byStory = new Map();
    const walk = (list, page) => {
      for (const s of list) {
        if (s.children) walk(s.children, page);
        if (s.text && s.text.story) {
          if (!byStory.has(s.text.story)) byStory.set(s.text.story, []);
          byStory.get(s.text.story).push({ shape: s, page });
        }
      }
    };
    doc.pages.forEach((pg, i) => walk(pg.shapes, i));
    // (what is beside the pages, where app.js keeps it)
    for (const i of [-100, -101]) if (doc.pages[i]) walk(doc.pages[i].shapes, i);
    const out = new Map();
    for (const [id, frames] of byStory) {
      if (frames.length < 2 || !frames.some((f) => f.shape.text.chain)) continue;
      frames.sort((a, b) => (a.shape.text.chain || 0) - (b.shape.text.chain || 0));
      out.set(id, frames);
    }
    return out;
  }

  // views rendered last time, so changes made through them (formatting) reach the story
  let liveViews = [];
  function flushViews() {
    for (const v of liveViews) {
      const now = JSON.stringify(v.paras);
      if (now !== v._orig) v._commit(v.paras);
    }
    liveViews = [];
  }

  /** Lays a story out from `from` in one frame, off screen: where the frame is full, or null when
   * the rest of the story fits. */
  function fillPoint(doc, page, shape, story, from, base, host) {
    const body = Object.assign({}, shape.text, { paras: sliceStory(story, from, null), valign: 'top', _lead: leadOf(story, from) });
    // (laid out unscaled, off the page)
    const tctx = Object.assign({}, base, { tabs: [], after: [], wrapFlows: [], editable: false, wraps: computeWraps(doc.pages[page]), pxPerPt: () => 96 / 72 });
    const frame = el('div');
    frame.style.cssText = `position:absolute;left:0;top:0;width:${pt(shape.w)};height:${pt(shape.h)}`;
    const geo = geometryOf(shape);
    const made = renderTextBody(body, tctx, shape, geo.text);
    const box = made.classList.contains('op-turn') ? made.firstElementChild : made;
    frame.appendChild(made);
    host.appendChild(frame);
    layoutTabs(tctx);
    keepZone(frame, 96 / 72);
    snapWraps(tctx.wrapFlows, 96 / 72);
    const cut = overflowPoint(box);
    frame.remove();
    return cut ? { p: from.p + cut.p, o: cut.p === 0 ? from.o + cut.o : cut.o } : null;
  }

  /** How many more boxes a story needs after its last one (0.3.81): `next()` makes and links the
   * next box, on a page of its own, and gives { shape, page } - or null to stop. */
  function flowOn(doc, story, next) {
    const frames = storyChains(doc).get(story);
    if (!frames) return 0;
    FONTS = doc.fonts || {};
    const base = contextOf(doc, frames[0].page, null, 1), text = frames[0].shape.text.paras;
    base.storyFrames = storyChains(doc);
    base.pageTextOf = (i) => pageText(doc, doc.pages[i] ? doc.pages[i].number : i + 1);
    const host = el('div', 'op-page');
    host.style.cssText = 'position:absolute;left:-20000px;top:0;visibility:hidden;width:0;height:0;overflow:visible';
    document.body.appendChild(host);
    let n = 0;
    try {
      let from = { p: 0, o: 0 }, list = frames.slice();
      while (list.length) {
        const f = list.shift(), to = fillPoint(doc, f.page, f.shape, text, from, base, host);
        if (!to) break;
        // (a box too small for even one line would go on for ever)
        if (!list.length && to.p === from.p && to.o === from.o && n) break;
        from = to;
        if (list.length) continue;
        const more = next();
        if (!more) break;
        n++;
        list = [more];
      }
    } finally {
      host.remove();
    }
    return n;
  }

  /** For each chained frame on page `index`: a stand-in text body showing its part of the story.
   * Writing its `paras` (the editor does) puts the text back into the story. */
  function chainViews(doc, index, base) {
    const views = new Map();
    const chains = storyChains(doc);
    if (!chains.size) return views;
    // an off-screen page (the page's CSS rules apply to what's laid out in it)
    const host = el('div', 'op-page');
    host.style.cssText = 'position:absolute;left:-20000px;top:0;visibility:hidden;width:0;height:0;overflow:visible';
    (document.body || document.documentElement).appendChild(host);
    try {
      for (const frames of chains.values()) {
        if (!frames.some((f) => f.page === index)) continue;
        const first = frames[0].shape.text;
        const story = first.paras;
        let from = { p: 0, o: 0 };
        const ranges = [];
        for (let k = 0; k < frames.length; k++) {
          const { shape, page } = frames[k];
          if (k === frames.length - 1) { ranges.push([from, null]); break; }
          const to = fillPoint(doc, page, shape, story, from, base, host) || { p: story.length, o: 0 };
          ranges.push([from, to]);
          from = to;
        }
        frames.forEach(({ shape, page }, k) => {
          if (page !== index) return;
          const [a, b] = ranges[k] || [{ p: story.length, o: 0 }, null];
          let cur = sliceStory(story, a, b);
          const view = Object.assign({}, shape.text);
          Object.defineProperty(view, 'paras', {
            get: () => cur,
            set: (v) => { cur = v; view._commit(v); },
            enumerable: true,
          });
          view._orig = JSON.stringify(cur);
          view._range = [a, b];
          Object.defineProperty(view, '_lead', { get: () => leadOf(first.paras, a) }); // (not copied or saved)
          view._commit = (v) => {
            first.paras = spliceStory(first.paras, a, b, JSON.parse(JSON.stringify(v)), JSON.parse(view._orig));
            view._orig = JSON.stringify(v);
          };
          views.set(shape, view);
          liveViews.push(view);
        });
      }
    } finally {
      host.remove();
    }
    return views;
  }

  /** How far the words keep from a shape at its left, top, right and bottom, its border included. */
  function keptFrom(o) {
    const half = o.line && o.line.width > 0 && o.kind !== 'line' ? o.line.width / 2 : 0;
    return (o.wrap_dist || [9, 0, 9, 0]).map((v) => v + half);
  }
  /** Whether something at `r` ([left, top, right, bottom]), with `d` around it, covers all of a
   * frame's text area, but for strips at the sides too narrow for text: no words go round that. */
  function coversFrame(f, r, d) {
    const m = f.text.margins || [0, 0, 0, 0], SIDE = 12;
    return r[0] - d[0] <= f.x + m[0] + SIDE && r[1] - d[1] <= f.y + m[1] && r[2] + d[2] >= f.x + f.w - m[2] - SIDE && r[3] + d[3] >= f.y + f.h - m[3];
  }

  // ---- text wrapping -------------------------------------------------------------------------

  // Publisher's rule (checked against Publisher itself with tools/makeprobe.ps1): text in a
  // frame keeps clear of every shape in front of it on the same page whose wrapping isn't
  // "none", except shapes that cover the frame's whole text area; master-page items don't push
  // page text.
  // "square" keeps clear of the bounding box, "tight"/"through" of the outline, "topbottom" of
  // the full width. Returns Map(frame shape -> [[x0, y0, x1, y1] relative to the frame]).
  function computeWraps(page) {
    const out = new Map();
    const list = page.shapes;
    const box = (s) => {
      if (!s.rotation) return [s.x, s.y, s.x + s.w, s.y + s.h];
      const a = s.rotation * Math.PI / 180, c = Math.abs(Math.cos(a)), si = Math.abs(Math.sin(a));
      const w = s.w * c + s.h * si, h = s.w * si + s.h * c, cx = s.x + s.w / 2, cy = s.y + s.h / 2;
      return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
    };
    // the frames: those on the page itself, and those in groups (they only make way for what
    // Publisher says is in theirs). Not in a turned or mirrored group: its text is laid out unturned.
    const frames = [];
    const inGroup = (g) => {
      if (g.rotation || g.flip_h || g.flip_v) return;
      for (const c of g.children || []) {
        if (c.kind === 'group') inGroup(c);
        else if (c.text && c.text.wrap_with && c.text.wrap_with.length) frames.push([c, -1]);
      }
    };
    list.forEach((s, i) => { if (s.kind === 'group') inGroup(s); else if (s.text) frames.push([s, i]); });
    // The objects in a group that are in `names`: Publisher names the objects themselves, not
    // their group (0.3.89: a picture with its caption). As they stand on the page.
    const named = (g, names, out) => {
      for (let c of g.children || []) {
        if (c.hidden) continue;
        if (g.rotation || g.flip_h || g.flip_v) c = placedIn(c, g);
        if (names.has(c.seq)) out.push(c.from_master === g.from_master ? c : Object.assign({}, c, { from_master: g.from_master }));
        else if (c.kind === 'group') named(c, names, out);
      }
      return out;
    };
    for (const [f, i] of frames) {
      const fr = [f.x, f.y, f.x + f.w, f.y + f.h];
      const rects = [];
      // the shapes Publisher found in this frame's way when it saved the file (shapes added in
      // OpenPub, numbered from 1000000, always count)
      const allowed = f.text.wrap_with ? new Set(f.text.wrap_with) : null;
      const others = [];
      for (let j = i + 1; j < list.length; j++) {
        const o = list[j];
        if (i < 0 && !(o.seq < 1000000)) continue;
        if (o.kind === 'group' && allowed && o.seq < 1000000 && !allowed.has(o.seq)) { if (!o.hidden) named(o, allowed, others); }
        else others.push(o);
      }
      for (const o of others) {
        if (o === f || (i < 0 && o.seq === f.seq)) continue;
        const mode = o.wrap || 'square';
        if (o.hidden || mode === 'none' || (o.from_master && !f.from_master)) continue;
        if (allowed && o.seq < 1000000 && !allowed.has(o.seq)) continue;
        const r = box(o);
        // WordArt wrapped tightly: around its letters, not its whole box
        if (o.wordart && (mode === 'tight' || mode === 'through')) { const h = r[3] - r[1]; r[1] += h * 0.2; r[3] -= h * 0.2; }
        if (r[2] <= fr[0] || r[0] >= fr[2] || r[3] <= fr[1] || r[1] >= fr[3]) continue;
        // the distance is kept from the outer edge of a border half its width wide, even where the
        // border is drawn inside the frame (Cymru p50: text resumes 4.4pt after a 3pt-bordered box)
        const d = keptFrom(o);
        // a shape covering the frame's whole text area - but for strips at the sides too narrow
        // for text - doesn't push its text away
        const m = f.text.margins || [0, 0, 0, 0];
        if (coversFrame(f, r, d)) continue;
        // a shape reaching only a sliver into the top of the text (less than 4pt, wrap distance
        // included) leaves the first line alone: it lies in the line's extra spacing, above the
        // letters (Cymru p1: a photo 3.4pt into "Enw: ____", which stays one line in Publisher).
        // Square wrapping only: a text box wrapped through, 3.5pt into the text, does move it (Year 7 p11)
        if (mode === 'square' && r[1] - d[1] <= fr[1] + m[1] && r[3] + d[3] - (fr[1] + m[1]) < 4) continue;
        // the same at the bottom (0.4.1: the tick-box lists of Publisher's reply forms, where each
        // box touches the next: their first lines were pushed out of sight)
        if (mode === 'square' && r[3] + d[3] >= fr[3] - m[3] && fr[3] - m[3] - (r[1] - d[1]) < 4) continue;
        // text on one side only: the other is closed to it (the wider: as Publisher, the right where
        // both are the same; core/src/builder.rs compute_wraps does the same)
        const one = mode === 'topbottom' ? '' : o.wrap_side || '';
        const left = one === 'left' || (one === 'largest' && r[0] - d[0] - fr[0] - m[0] > fr[2] - m[2] - r[2] - d[2]);
        const closed = (q) => (!one ? q : left ? [q[0], q[1], fr[2] + 1, q[3]] : [fr[0] - 1, q[1], q[2], q[3]]);
        const bands = (mode === 'tight' || mode === 'through') && !o.wordart ? outlineBands(o) : null;
        if (bands) {
          for (const b of bands) {
            const q = closed([b[0] - d[0], b[1], b[2] + d[2], b[3]]);
            rects.push([q[0] - f.x, q[1] - f.y, q[2] - f.x, q[3] - f.y, o.seq]);
          }
          continue;
        }
        // tight and through wrapping keep the distance at the sides only (measured: probe-wrap)
        const close = mode === 'tight' || mode === 'through';
        let w = [r[0] - d[0], close ? r[1] : r[1] - d[1], r[2] + d[2], close ? r[3] : r[3] + d[3]];
        if (mode === 'topbottom') w = [fr[0] - 1, w[1], fr[2] + 1, w[3]];
        w = closed(w);
        rects.push([w[0] - f.x, w[1] - f.y, w[2] - f.x, w[3] - f.y]);
      }
      if (rects.length) out.set(f, rects);
    }
    return out;
  }

  /** A member of a turned or mirrored group as it stands on the page. */
  function placedIn(c, g) {
    const gx = g.x + g.w / 2, gy = g.y + g.h / 2, a = (g.rotation || 0) * Math.PI / 180;
    const dx = (c.x + c.w / 2 - gx) * (g.flip_h ? -1 : 1), dy = (c.y + c.h / 2 - gy) * (g.flip_v ? -1 : 1);
    const mx = gx + dx * Math.cos(a) - dy * Math.sin(a) - c.x - c.w / 2, my = gy + dx * Math.sin(a) + dy * Math.cos(a) - c.y - c.h / 2;
    const move = (s) => Object.assign({}, s, { x: s.x + mx, y: s.y + my }, s.children ? { children: s.children.map(move) } : null);
    const out = move(c);
    out.rotation = (!!g.flip_h !== !!g.flip_v ? -1 : 1) * (c.rotation || 0) + (g.rotation || 0);
    if (g.flip_h) out.flip_h = !c.flip_h;
    if (g.flip_v) out.flip_v = !c.flip_v;
    return out;
  }

  /** The horizontal extent of a shape's outline in thin bands (page coordinates), or null when
   * the outline is its bounding box. */
  function outlineBands(s) {
    if ((s.kind !== 'shape' && s.kind !== 'text') || !s.shape_type || [1, 75, 201, 202].includes(s.shape_type) || !s.w || !s.h) return null;
    const geo = geometryOf(s);
    const p = geo && geo.paths && geo.paths.find((q) => q.fill !== false);
    if (!p) return null;
    const node = document.createElementNS(SVG, 'path');
    node.setAttribute('d', p.d);
    let len = 0;
    try { len = node.getTotalLength(); } catch (e) { return null; }
    if (!(len > 0)) return null;
    const a = (s.rotation || 0) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    const cx = s.w / 2, cy = s.h / 2;
    const step = 3, n = Math.min(4000, Math.ceil(len / 1.5));
    const lo = new Map(), hi = new Map();
    for (let i = 0; i <= n; i++) {
      const q = node.getPointAtLength(len * i / n);
      let x = s.flip_h ? s.w - q.x : q.x, y = s.flip_v ? s.h - q.y : q.y;
      const rx = cx + (x - cx) * cos - (y - cy) * sin, ry = cy + (x - cx) * sin + (y - cy) * cos;
      x = s.x + rx; y = s.y + ry;
      const k = Math.floor(y / step);
      lo.set(k, Math.min(lo.has(k) ? lo.get(k) : Infinity, x));
      hi.set(k, Math.max(hi.has(k) ? hi.get(k) : -Infinity, x));
    }
    const out = [];
    for (const k of [...lo.keys()].sort((a2, b2) => a2 - b2)) out.push([lo.get(k), k * step, hi.get(k), (k + 1) * step]);
    return out;
  }

  /** What drawing a page needs to know, and what it collects as it goes. */
  function contextOf(doc, index, opts, scale) {
    return {
      imageUrl: (opts && opts.imageUrl) || ((i) => 'images/' + i),
      // (the mask of a picture sent as a JPEG, or null)
      imageMask: (opts && opts.imageMask) || null,
      pageNumber: pageText(doc, doc.pages[index].number),
      tabs: [],
      after: [],
      wrapFlows: [],
      editable: !!(opts && opts.editable),
      images: doc.images || [],
      defaultTab: doc.default_tab > 1 ? doc.default_tab : 36,
      pxPerPt: () => scale * 96 / 72,
    };
  }

  function renderPage(doc, index, opts) {
    ensureCss(document);
    const scale = (opts && opts.scale) || 1;
    const page = doc.pages[index];
    FONTS = doc.fonts || {};
    const wrap = el('div', 'op-page-wrap');
    wrap.style.cssText = `position:relative;width:${doc.width * scale * 96 / 72}px;height:${doc.height * scale * 96 / 72}px;overflow:hidden;flex:none`;
    const pg = el('div', 'op-page');
    pg.style.width = pt(doc.width);
    pg.style.height = pt(doc.height);
    pg.style.transformOrigin = '0 0';
    pg.style.transform = `scale(${scale})`;
    wrap.appendChild(pg);
    const ctx = contextOf(doc, index, opts, scale);
    IMAGE_URL = ctx.imageUrl;
    ctx.storyFrames = storyChains(doc);
    ctx.pageTextOf = (i) => pageText(doc, doc.pages[i] ? doc.pages[i].number : i + 1);
    ctx.wraps = computeWraps(page);
    flushViews();
    ctx.chains = chainViews(doc, index, ctx);
    // (only a plain colour: this goes into a style)
    const hex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
    const bf = page.background_fill;
    // (a texture is repeated, as in Publisher: 0.4.10)
    let back = fillCss(bf, (i) => ctx.images[i] && ctx.imageUrl(i));
    if (!back && hex(page.background)) back = page.background;
    if (back) {
      const bg = el('div', 'op-pagebg');
      bg.style.cssText = `position:absolute;left:0;top:0;width:100%;height:100%;background:${back};-webkit-print-color-adjust:exact;print-color-adjust:exact`;
      if (bf && Number.isInteger(bf.image) && bf.opacity < 1) bg.style.opacity = Math.max(0, bf.opacity);
      pg.appendChild(bg);
    }
    for (const s of page.shapes) {
      // ("Show page number on first page" switched off, 0.3.71: the master page's number isn't shown there)
      ctx.numberOff = !!(doc.hide_first_number && index === 0 && s.from_master && !(opts && opts.allNumbers));
      renderShape(s, ctx, pg);
    }
    // tab stops need real layout: the caller attaches the page, then calls finish()
    pg.lang = 'en-GB';
    wrap.opFinish = () => {
      layTurned(pg);
      layoutTabs(ctx);
      keepFitted(pg, ctx.pxPerPt());
      keepZone(pg, ctx.pxPerPt());
      layTurned(pg); // (tabs have their widths now, and other cells their last lines)
      snapWraps(ctx.wrapFlows, ctx.pxPerPt());
      ctx.wrapFlows.length = 0;
      standBeside(pg);
      hideOverflow(pg);
      turnText(pg);
      for (const f of ctx.after) f();
      ctx.after.length = 0;
    };
    return wrap;
  }

  /** The letters of a paragraph that are drawn as its drop cap ('' for none). */
  const dropText = (p) => { const c = dropCap(p); return c ? symbolText(c.text.map((r) => r.text).join(''), c.runs[0].font) : ''; };

  /** An empty piece of text in a run's look, to type into (app.js nextLook). */
  function runSpan(run, para) {
    const span = el('span');
    span.dataset.r = runKey(run);
    styleRun(span, run, para);
    span.textContent = '\u200B';
    return span;
  }

  window.OpenPub = { spliceStory, relabel, shownWidth, uprightBox, standBeside, capsAgain, layTurned, keptFrom, coversFrame, drawnTurn, emptyLine, lettersOf, featureCss, solidBox, canBeSolid, canBeDouble, canBeBevelled, softLimit, wordLimit, runSpan, flowOn, dropText, textWidth, renderPage, naturalLineHeight, storyChains, sliceStory, releaseEmpty, prepareFonts, pageText, numbering, dateText, fieldText, DATE_FIELD, langTag, spellChecked };
})();
