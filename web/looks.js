// Textures to fill shapes and table cells with, and ready-made table styles (0.4.5).
// The textures are worked out here, dot by dot (none of Publisher's are copied): each is a small
// square that meets itself on every side, so it can be repeated over any shape.
(function (root) {
  'use strict';
  const SIDE = 128;      // dots across a texture
  const TILE = [96, 96]; // its size on the page, in points: 96 dots to the inch, as Word takes it

  // ---- textures
  /** Smooth noise from 0 to 1 that repeats after `n` steps, for u and v from 0 to 1. */
  function noise(seed, n, m) {
    m = m || n;
    const at = (x, y) => {
      let h = (seed * 374761393 + ((x % n) + n) % n * 668265263 + ((y % m) + m) % m * 2147483647) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };
    const ease = (t) => t * t * (3 - 2 * t);
    return (u, v) => {
      const x = u * n, y = v * m, i = Math.floor(x), j = Math.floor(y), a = ease(x - i), b = ease(y - j);
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  }
  /** Noise of several sizes together. */
  function cloud(seed, n, steps) {
    const list = [];
    for (let k = 0; k < steps; k++) list.push([noise(seed + k * 17, n << k), 1 / (1 << k)]);
    const all = list.reduce((t, [, w]) => t + w, 0);
    return (u, v) => list.reduce((t, [f, w]) => t + f(u, v) * w, 0) / all;
  }
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  /** From one colour to the next along a list, t from 0 to 1. */
  function blend(list, t) {
    const x = Math.max(0, Math.min(0.9999, t)) * (list.length - 1), i = Math.floor(x), f = x - i;
    return list[i].map((c, k) => c + (list[i + 1][k] - c) * f);
  }
  const shade = (c, k) => c.map((x) => x * k);
  const speck = (seed, c, by) => { const n = noise(seed, SIDE); return (u, v) => shade(c, 1 + (n(u, v) - 0.5) * by); };
  /** Threads woven over and under: `n` threads each way. */
  function weave(seed, n, light, dark) {
    const wob = noise(seed, SIDE), slub = cloud(seed + 5, 8, 3);
    return (u, v) => {
      const i = Math.floor(u * n), j = Math.floor(v * n), a = Math.sin((u * n - i) * Math.PI), b = Math.sin((v * n - j) * Math.PI);
      const over = (i + j) % 2 ? a * (0.55 + 0.45 * b) : b * (0.55 + 0.45 * a);
      return blend([dark, light], over * 0.75 + wob(u, v) * 0.2 + (slub(u, v) - 0.5) * 0.4);
    };
  }
  function wood(seed, colors, rings) {
    // (long along the grain, close across it)
    const bend = noise(seed, 2, 3), fine = noise(seed + 3, 6, 64), dots = noise(seed + 9, 16, SIDE);
    return (u, v) => {
      const w = v * rings + bend(u, v) * 2.2, r = 0.5 + 0.5 * Math.sin(w * Math.PI * 2);
      return shade(blend(colors, r * 0.6 + fine(u, v) * 0.4), 0.94 + dots(u, v) * 0.1);
    };
  }
  const LIST = [
    ['paper', 'Paper', () => { const c = cloud(3, 8, 4), s = speck(4, [250, 244, 230], 0.05); return (u, v) => shade(s(u, v), 0.95 + c(u, v) * 0.08); }],
    ['recycled', 'Recycled paper', () => { const c = cloud(11, 8, 4), n = noise(12, 48), k = noise(13, 40); return (u, v) => (n(u, v) > 0.88 ? [150, 128, 100] : k(u, v) > 0.9 ? [120, 135, 140] : shade([226, 214, 192], 0.94 + c(u, v) * 0.1)); }],
    ['canvas', 'Canvas', () => weave(21, 32, [244, 236, 218], [196, 182, 154])],
    ['denim', 'Denim', () => { const n = noise(31, SIDE), c = cloud(32, 6, 4); return (u, v) => { const t = ((u * 32 + v * 32) % 1), l = t < 0.5 ? 0.75 : 0.25; return blend([[34, 58, 104], [126, 158, 204]], l * 0.6 + n(u, v) * 0.25 + (c(u, v) - 0.3) * 0.4); }; }],
    ['sand', 'Sand', () => { const n = noise(41, SIDE), m = noise(42, 64), c = cloud(43, 4, 3); return (u, v) => blend([[186, 148, 96], [226, 194, 140], [246, 224, 182]], n(u, v) * 0.45 + m(u, v) * 0.35 + c(u, v) * 0.2); }],
    ['cork', 'Cork', () => { const c = cloud(51, 16, 4), n = noise(52, 40), m = noise(53, 26); return (u, v) => (n(u, v) > 0.83 ? [120, 74, 38] : m(u, v) > 0.86 ? [226, 176, 120] : blend([[158, 104, 56], [208, 154, 98]], c(u, v))); }],
    ['stone', 'Stone', () => { const n = noise(61, 64), m = noise(62, 40), c = cloud(63, 6, 3); return (u, v) => blend([[92, 92, 98], [160, 160, 166], [222, 222, 226]], n(u, v) * 0.45 + m(u, v) * 0.35 + (c(u, v) - 0.4) * 0.5); }],
    ['marble', 'Marble', () => { const c = cloud(71, 3, 5), d = cloud(77, 4, 5); return (u, v) => { const t = Math.abs(Math.sin((u + v + c(u, v) * 1.6) * Math.PI * 2)); return blend([[168, 172, 182], [230, 231, 235], [250, 250, 251]], Math.pow(t, 0.45) * 0.85 + d(u, v) * 0.15); }; }],
    ['oak', 'Light wood', () => wood(81, [[178, 122, 68], [206, 152, 96], [226, 180, 126]], 7)],
    ['walnut', 'Dark wood', () => wood(91, [[56, 34, 20], [88, 56, 34], [116, 76, 46]], 7)],
    ['grass', 'Grass', () => { const n = noise(101, SIDE, 32), m = noise(102, 64, 24), c = cloud(103, 5, 3); return (u, v) => blend([[34, 92, 30], [76, 146, 48], [146, 196, 84]], n(u, v) * 0.45 + m(u, v) * 0.35 + (c(u, v) - 0.4) * 0.5); }],
    ['sky', 'Sky', () => { const c = cloud(111, 2, 5); return (u, v) => blend([[108, 168, 222], [150, 196, 236], [232, 242, 251], [255, 255, 255]], (c(u, v) - 0.28) * 2.1); }],
  ];
  const made = new Map();
  /** A texture: { url: the picture as a PNG, color: what it looks like from a distance }. */
  function texture(id) {
    if (made.has(id)) return made.get(id);
    const t = LIST.find((x) => x[0] === id);
    if (!t) return null;
    const c = document.createElement('canvas');
    c.width = c.height = SIDE;
    const g = c.getContext('2d'), px = g.createImageData(SIDE, SIDE), f = t[2](), sum = [0, 0, 0];
    for (let y = 0, o = 0; y < SIDE; y++) {
      for (let x = 0; x < SIDE; x++, o += 4) {
        const q = f(x / SIDE, y / SIDE);
        for (let k = 0; k < 3; k++) { px.data[o + k] = q[k]; sum[k] += px.data[o + k]; }
        px.data[o + 3] = 255;
      }
    }
    g.putImageData(px, 0, 0);
    const got = { url: c.toDataURL('image/png'), color: '#' + sum.map((s) => Math.round(s / SIDE / SIDE).toString(16).padStart(2, '0')).join('') };
    made.set(id, got);
    return got;
  }

  // ---- table styles
  // d, m, p: a dark, a middle and a pale colour of the set chosen (parts.js COLORS); k: black,
  // g: grey, w: white. `head`, `first`: the first row and column (null: like the rest; 'bold': only
  // bold); `band`: every other row, `cols`: every other column; `all`: the rest. Lines as
  // [colour, points]: `out` round the table, `h` and `v` between rows and columns, `under` the
  // heading row, `ends` above and below only.
  const STYLES = [
    ['grid', 'Grid', { h: ['k', 0.75], v: ['k', 0.75], out: ['k', 0.75] }],
    ['plain', 'No lines', { head: 'bold' }],
    ['heading', 'Heading', { head: 'd', h: ['g', 0.5], out: ['g', 0.5] }],
    ['banded', 'Banded rows', { head: 'd', band: 'p', out: ['d', 1] }],
    ['gridded', 'Heading and grid', { head: 'd', h: ['m', 0.75], v: ['m', 0.75], out: ['d', 1] }],
    ['timetable', 'Timetable', { head: 'd', first: 'p', h: ['m', 0.75], v: ['m', 0.75], out: ['d', 1.5] }],
    ['both', 'Two headings', { head: 'd', first: 'd', band: 'p', h: ['w', 1], v: ['w', 1] }],
    ['columns', 'Banded columns', { head: 'd', cols: 'p', h: ['w', 0.75] }],
    ['tinted', 'Tinted', { head: 'm', all: 'p', h: ['w', 1.5], v: ['w', 1.5] }],
    ['ruled', 'Ruled', { head: 'bold', h: ['g', 0.5], under: ['d', 1.5], ends: ['d', 2.25] }],
    ['simple', 'Simple', { head: 'bold', band: 'p', under: ['d', 1] }],
    ['soft', 'Soft', { head: 'p', h: ['m', 0.5], under: ['m', 1.5], ends: ['m', 1] }],
  ];
  const lum = (h) => { const [r, g, b] = rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
  /** Gives a table (model.rs `Table`) a style in the colours C ({ d, m, p }): every fill and line,
   * and in the headings bold words that can be read on their colour. The words' fonts and sizes stay. */
  function styleTable(t, id, C) {
    const st = STYLES.find((x) => x[0] === id);
    if (!st) return false;
    const s = st[2], rows = t.rows.length, cols = t.cols.length, col = { d: C.d, m: C.m, p: C.p, k: '#000000', g: '#a6a6a6', w: '#ffffff' };
    const line = (l) => (l ? { color: col[l[0]], width: l[1] } : null);
    for (const c of t.cells) {
      const top = c.r0 === 0, left = c.c0 === 0, end = c.r1 >= rows - 1, right = c.c1 >= cols - 1;
      const kind = top && s.head ? s.head : left && s.first ? s.first : null;
      const key = kind && kind !== 'bold' ? kind : kind ? null : s.band && c.r0 % 2 === (s.head ? 1 : 0) ? s.band : s.cols && c.c0 % 2 === 0 ? s.cols : s.all || null;
      if (key) c.fill = { color: col[key], opacity: 1 }; else delete c.fill;
      c.borders = [
        line(left ? s.out : s.v),
        line(top ? s.ends || s.out : c.r0 === 1 && s.under ? s.under : s.h),
        line(right ? s.out : s.v),
        line(end ? s.ends || s.out : top && c.r1 === 0 && s.under ? s.under : s.h),
      ];
      const ink = key && lum(col[key]) < 0.55 ? '#ffffff' : '#000000', edge = top || left;
      for (const p of c.paras || []) {
        for (const r of p.runs || []) {
          if (r.object) continue;
          r.color = ink;
          delete r.sc;
          // (bold goes from a heading of the style before, and stays on words further in)
          if (kind) r.bold = true; else if (edge) r.bold = false;
        }
      }
    }
    return true;
  }
  /** A small picture of a style: an SVG element. */
  function stylePicture(id, C) {
    const R = 5, K = 4, w = 17, h = 9, NS = 'http://www.w3.org/2000/svg';
    const t = { rows: new Array(R).fill(h), cols: new Array(K).fill(w), cells: [] };
    for (let r = 0; r < R; r++) for (let c = 0; c < K; c++) t.cells.push({ r0: r, r1: r, c0: c, c1: c, borders: [], paras: [{ runs: [{ text: 'x' }] }] });
    styleTable(t, id, C);
    const svg = document.createElementNS(NS, 'svg'), add = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); svg.appendChild(e); };
    svg.setAttribute('viewBox', `-1.5 -1.5 ${K * w + 3} ${R * h + 3}`);
    svg.setAttribute('aria-hidden', 'true');
    add('rect', { x: 0, y: 0, width: K * w, height: R * h, fill: '#ffffff' });
    for (const c of t.cells) if (c.fill) add('rect', { x: c.c0 * w, y: c.r0 * h, width: w, height: h, fill: c.fill.color });
    for (const c of t.cells) {
      const x = c.c0 * w, y = c.r0 * h, run = c.paras[0].runs[0];
      add('rect', { x: x + 3, y: y + (run.bold ? 3.4 : 3.9), width: run.bold ? 10 : 8 + ((c.r0 * 3 + c.c0) % 3), height: run.bold ? 2.2 : 1.2, fill: run.color, opacity: run.bold ? 1 : 0.6 });
      [[x, y, x, y + h], [x, y, x + w, y], [x + w, y, x + w, y + h], [x, y + h, x + w, y + h]].forEach(([x1, y1, x2, y2], i) => {
        const b = c.borders[i];
        if (b) add('line', { x1, y1, x2, y2, stroke: b.color, 'stroke-width': Math.max(0.5, b.width * 0.8) });
      });
    }
    return svg;
  }

  root.OpenPubLooks = { TEXTURES: LIST.map(([id, name]) => ({ id, name })), TILE, texture, STYLES: STYLES.map(([id, name]) => ({ id, name })), styleTable, stylePicture };
})(window);
