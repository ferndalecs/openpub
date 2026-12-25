// Colour and font schemes (0.3.83), as in Publisher: choose one and the whole publication takes it.
// A colour that follows the scheme says so beside it (`sc`; core/src/model.rs Scheme): "3" is the
// scheme's colour 3, "3+153" / "3-64" that colour mixed 153/255 with white / 64/255 with black (as
// Publisher keeps its lighter and darker colours), "3y183" that colour made as light as a luminance
// of 0.183. The mark only counts while the colour written is what it gives: whatever sets a colour
// needn't know about marks.
(function () {
  'use strict';
  // the order Publisher files keep them in: main (text), accents 1-4, link, followed link, accent 5 (paper)
  const make = ([name, a, b, c, d]) => ({ name, colors: ['#000000', a, b, c, d, '#0563c1', '#954f72', '#ffffff'] });
  const LIST = [
    ['Ocean', '#0b3c5d', '#328cc1', '#1d8a8a', '#d9b310'], ['Forest', '#2d5a27', '#7a9e3a', '#c98b2b', '#8c5a2b'], ['Sunset', '#8c2f39', '#e07a2f', '#f2b134', '#5b3a6b'],
    ['Royal', '#2b2d7c', '#6a5acd', '#c9a227', '#3f88c5'], ['Berry', '#6a1b4d', '#c2407e', '#7b5ea7', '#e59bb8'], ['Mint', '#0f5f54', '#2aa889', '#7bc8a4', '#f0a35e'],
    ['Dragon', '#c8102e', '#00843d', '#8a1c22', '#6bbf7b'], ['Daffodil', '#1c6b36', '#f2c200', '#e98300', '#8fb339'], ['Autumn', '#7f3b08', '#c65d07', '#e0a526', '#5f6b1f'],
    ['Night', '#14213d', '#fca311', '#3d5a80', '#98c1d9'], ['Lavender', '#4b3f72', '#8e7cc3', '#b39ddb', '#e6a4b4'], ['Earth', '#5c4033', '#a47148', '#7d8f69', '#d4a373'],
    ['Slate', '#2f3e46', '#52796f', '#84a98c', '#cb8a5c'], ['Bright', '#1565c0', '#e53935', '#43a047', '#fb8c00'], ['Candy', '#c2185b', '#7b1fa2', '#0288d1', '#f9a825'],
    ['Greys', '#333333', '#666666', '#999999', '#cccccc'],
  ].map(make);
  const FONTS = [
    ['Plain', 'Calibri', 'Calibri Light'], ['Office', 'Cambria', 'Calibri'], ['Storybook', 'Georgia', 'Calibri'], ['Newspaper', 'Times New Roman', 'Georgia'], ['Clean', 'Segoe UI Semibold', 'Segoe UI'],
    ['Bold', 'Arial Black', 'Arial'], ['Poster', 'Impact', 'Verdana'], ['Easy to read', 'Verdana', 'Tahoma'], ['Modern', 'Century Gothic', 'Calibri'], ['Friendly', 'Segoe Print', 'Comic Sans MS'],
    ['Comic', 'Comic Sans MS', 'Trebuchet MS'], ['Elegant', 'Gabriola', 'Palatino Linotype'], ['Bookish', 'Palatino Linotype', 'Candara'],
  ].map(([name, heading, body]) => ({ name, heading, body }));
  const ACCENTS = [1, 2, 3, 4];
  /** The lighter and darker colours of each accent offered in the colour boxes. */
  const SHADES = ['-64', '', '+102', '+153', '+204'];

  const HEX = /^#[0-9a-f]{6}$/i;
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const hex = (v) => '#' + v.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
  const linear = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (v) => 0.2126 * linear(v[0]) + 0.7152 * linear(v[1]) + 0.0722 * linear(v[2]);
  /** { h, s, l } of a colour. */
  function hsl(v) {
    const [r, g, b] = v.map((x) => x / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
    const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l, d };
  }
  /** Black, white and greys (and near enough): they stay as they are, but for marked ones. */
  const plain = (c) => { const q = hsl(rgb(c)); return q.s < 0.12 || q.d < 0.024; };
  const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

  /** The colour a mark gives in a scheme's colours (null: not a mark). */
  function compute(ref, colors) {
    const m = /^([0-7])(?:([+\-y])(\d{1,4}))?$/.exec(ref || ''), base = m && colors[+m[1]];
    if (!base || !HEX.test(base)) return null;
    if (!m[2]) return base.toLowerCase();
    const c = rgb(base), n = +m[3];
    if (m[2] === 'y') {
      const want = Math.min(1000, n) / 1000, to = lum(c) < want ? 255 : 0;
      let lo = 0, hi = 1;
      const at = (t) => c.map((x) => x + (to - x) * t);
      for (let i = 0; i < 24; i++) { const t = (lo + hi) / 2; if (to ? lum(at(t)) < want : lum(at(t)) > want) lo = t; else hi = t; }
      return hex(at(hi));
    }
    const p = 255 - Math.min(255, n);
    return hex(c.map((x) => (m[2] === '-' ? Math.floor(x * p / 255) : 255 - Math.floor((255 - x) * p / 255))));
  }
  /** Whether a colour is still what its mark says (Publisher's own rounding can be one out). */
  function follows(ref, color, colors) {
    const c = ref && colors && compute(ref, colors);
    if (!c || !HEX.test(color || '')) return false;
    const a = rgb(c), b = rgb(color);
    return a.every((x, i) => Math.abs(x - b[i]) <= 1);
  }

  /** Visits every colour of some shapes: fn(colour, mark, weight) gives { color, ref } to change it.
   * `area`: of the page, to weigh what stands out. */
  function eachIn(shapes, area, fn) {
    const mark = (o, keys, w, name) => {
      if (!o) return;
      name = name || 'sc';
      const refs = typeof o[name] === 'string' ? o[name].split(',') : [];
      let any = false;
      const one = (c, i, set, k) => {
        if (!HEX.test(c || '')) return;
        const r = fn(c.toLowerCase(), refs[i] || '', w * (k || 1));
        if (r) { set(r.color); refs[i] = r.ref || ''; any = true; }
      };
      keys.forEach((key, i) => one(o[key], i, (c) => { o[key] = c; }));
      if (Array.isArray(o.stops)) o.stops.forEach((s, i) => one(s[0], 3 + i, (c) => { s[0] = c; }, 0.3));
      if (!any) return;
      const list = Array.from(refs, (x) => x || '');
      while (list.length && !list[list.length - 1]) list.pop();
      if (list.length) o[name] = list.join(','); else delete o[name];
    };
    const fill = (f, w) => mark(f, ['color', 'color2', 'back'], w);
    const paras = (list) => {
      for (const p of list || []) {
        if (p.drop) mark(p.drop, ['color'], 0.001);
        for (const r of p.runs || []) {
          if (r.object) walk([r.object]);
          else mark(r, ['color'], Math.min(1, (r.text || '').trim().length * r.size * r.size * 0.5 / area));
        }
      }
    };
    const walk = (list) => {
      for (const s of list || []) {
        const w = Math.max(0.0005, Math.min(1, s.w * s.h / area));
        fill(s.fill, w);
        mark(s.line, ['color'], 0.002);
        mark(s.recolor, ['color'], w * 0.3);
        mark(s.shadow, ['color'], 0.0005);
        mark(s.extrude, ['color'], 0.0005);
        mark(s.glow, ['color'], 0.0005);
        if (s.text) paras(allParas(s.text));
        for (const c of (s.table && s.table.cells) || []) {
          fill(c.fill, w / s.table.cells.length);
          for (const b of (c.borders || []).concat(c.diagonal || [])) mark(b, ['color'], 0.0002);
          paras(c.paras);
        }
        walk(s.children);
      }
    };
    walk(shapes);
    return { mark, fill };
  }
  // (the words of a box, with its notices "Continued on page...", 0.4.22)
  const allParas = (t) => (t.paras || []).concat([t.continued_on, t.continued_from].filter(Boolean));
  // (what is beside the pages, where app.js keeps it)
  const everyPage = (doc) => doc.pages.concat([-100, -101].map((i) => doc.pages[i]).filter(Boolean));
  /** The same for a whole publication. */
  function each(doc, fn) {
    const area = Math.max(1, doc.width * doc.height), { mark, fill } = eachIn([], area, fn);
    for (const p of everyPage(doc)) { mark(p, ['background'], 1, 'background_sc'); fill(p.background_fill, 1); eachIn(p.shapes, area, fn); }
    for (const m of doc.masters || []) { mark(m, ['background'], 1, 'background_sc'); fill(m.background_fill, 1); eachIn(m.shapes, area, fn); }
    for (const st of Object.values(doc.styles || {})) mark(st, ['color'], 0.0005);
  }
  /** The scheme's own colours, and the shades of them offered: colour -> its mark. */
  function known(colors) {
    const m = new Map();
    for (const i of ACCENTS) for (const s of SHADES) { const c = compute(i + s, colors); if (!plain(c) && !m.has(c)) m.set(c, i + s); }
    return m;
  }

  /** How many colours of a publication follow its scheme (black, white and greys not counted). */
  function following(doc) {
    const colors = doc.scheme && doc.scheme.colors;
    let n = 0;
    if (colors) each(doc, (c, ref) => { if (!plain(c) && follows(ref, c, colors)) n++; return null; });
    return n;
  }
  /**
   * Gives a publication another colour scheme. What follows the scheme takes the new colours;
   * with `all`, so does every other colour: colours of a like hue go to the same scheme colour,
   * the most used first, each staying as light or dark as it was so that what could be read
   * still can. Black, white and greys that aren't marked are left alone. Returns how many
   * colours changed.
   */
  function recolour(doc, next, all) {
    const old = doc.scheme && doc.scheme.colors && doc.scheme.colors.length >= 8 ? doc.scheme.colors : null;
    const own = old ? known(old) : new Map(), use = new Map();
    const fixed = (c, ref) => !(old && follows(ref, c, old)) && !own.has(c);
    if (all) each(doc, (c, ref, w) => { if (fixed(c, ref) && !plain(c)) use.set(c, (use.get(c) || 0) + w); return null; });
    // like hues together, from the most used on; the scheme's own hues come first
    const groups = [], slot = new Map();
    if (old && following(doc)) for (const i of ACCENTS) if (!plain(old[i])) groups.push({ h: hsl(rgb(old[i])).h, slot: i });
    for (const [c] of [...use].sort((a, b) => b[1] - a[1])) {
      const h = hsl(rgb(c)).h;
      let g = groups.filter((x) => hueGap(x.h, h) <= 22).sort((a, b) => hueGap(a.h, h) - hueGap(b.h, h))[0];
      if (!g) {
        const free = ACCENTS.find((i) => !groups.some((x) => x.slot === i));
        if (free) groups.push(g = { h, slot: free });
        else g = groups.slice().sort((a, b) => hueGap(a.h, h) - hueGap(b.h, h))[0];
      }
      slot.set(c, g.slot);
    }
    let n = 0;
    each(doc, (c, ref) => {
      const to = old && follows(ref, c, old) ? ref : own.get(c) || (slot.has(c) ? slot.get(c) + 'y' + Math.round(lum(rgb(c)) * 1000) : '');
      if (!to) return ref ? { color: c, ref: '' } : null;
      const color = compute(to, next.colors);
      if (color !== c) n++;
      return { color, ref: to };
    });
    doc.scheme = { name: next.name || '', colors: next.colors.slice(0, 8) };
    return n;
  }

  // ---- fonts
  const PICTURES = /^(symbol|wingdings|wingdings 2|wingdings 3|webdings|marlett|segoe ui (symbol|emoji)|segoe mdl2.*|bookshelf symbol 7|ms outlook)$/i;
  const CODE = /^(courier new|courier|consolas|lucida console|cascadia.*)$/i;
  const HEADS = ['Title', 'Heading', 'Subheading'], TEXTS = ['Body', 'Caption'];
  function eachPara(doc, fn) {
    const list = (l) => { for (const p of l || []) { fn(p); for (const r of p.runs || []) if (r.object) walk([r.object]); } };
    const walk = (l) => { for (const s of l || []) { if (s.text) list(allParas(s.text)); for (const c of (s.table && s.table.cells) || []) list(c.paras); walk(s.children); } };
    for (const p of everyPage(doc)) walk(p.shapes);
    for (const m of doc.masters || []) walk(m.shapes);
  }
  const letters = (font) => !!font && !PICTURES.test(font) && !CODE.test(font);
  /** Gives a publication another pair of fonts: one for headings, one for the rest. Text in a
   * Title or Heading style is a heading, and so is text in the scheme's heading font; failing
   * that, text a good deal bigger than most. Symbols and program code keep their fonts. */
  function setFonts(doc, next) {
    const cur = doc.font_scheme && doc.font_scheme.heading !== doc.font_scheme.body ? doc.font_scheme : null, sizes = new Map();
    eachPara(doc, (p) => { for (const r of p.runs) if (!r.object && letters(r.font)) sizes.set(r.size, (sizes.get(r.size) || 0) + (r.text || '').length); });
    const usual = [...sizes].sort((a, b) => a[0] - b[0]), half = usual.reduce((a, b) => a + b[1], 0) / 2;
    let seen = 0, size = 12;
    for (const [s, n] of usual) { seen += n; if (seen >= half) { size = s; break; } }
    let n = 0;
    eachPara(doc, (p) => {
      const top = Math.max(0, ...p.runs.filter((r) => !r.object && (r.text || '').trim()).map((r) => r.size));
      for (const r of p.runs) {
        if (r.object || !letters(r.font)) continue;
        const head = HEADS.includes(p.style) ? true : TEXTS.includes(p.style) ? false : cur && r.font === cur.heading ? true : cur && r.font === cur.body ? false : (top || r.size) >= size * 1.3;
        const f = head ? next.heading : next.body;
        if (r.font !== f) { r.font = f; n++; }
      }
    });
    for (const [name, st] of Object.entries(doc.styles || {})) if (letters(st.font)) st.font = HEADS.includes(name) || (st.size || 0) >= size * 1.3 ? next.heading : next.body;
    doc.font_scheme = { name: next.name || '', heading: next.heading, body: next.body };
    return n;
  }

  window.OpenPubSchemes = { LIST, FONTS, ACCENTS, SHADES, compute, follows, following, recolour, setFonts, eachIn, each, plain, lum: (c) => lum(rgb(c)), known };
})();
