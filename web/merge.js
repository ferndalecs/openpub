// Mail merge (0.3.80): reading a list of people, and which words of a page come from it.
// The list is pasted from Excel (cells arrive as text with tabs) or read from a CSV file. It
// stays in this window's memory and is never saved in a publication. A place for a word from the
// list is a field in the text, "merge:<column>". The rest is in app.js ("mail merge").
(function () {
  'use strict';
  const FIELD = /^merge:[^\u0000-\u001f«»]{1,60}$/u;
  const MAX_ROWS = 1000, MAX_COLS = 60;

  /** Splits text into rows of cells: separated by `sep`, with "quoted" cells as Excel writes them. */
  function cells(text, sep) {
    const rows = [];
    let row = [], cell = '', quoted = false, start = true;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
      } else if (c === '"' && start) { quoted = true; start = false; }
      else if (c === sep) { row.push(cell); cell = ''; start = true; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; start = true; }
      else { cell += c; start = false; }
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const tidy = (s) => String(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

  /** Reads a list: { fields: [names], rows: [[values]] }, or { error: what to do about it }. */
  function parse(text) {
    text = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (!text.trim()) return { error: '' };
    const top = text.slice(0, (text.indexOf('\n') + 1 || text.length + 1) - 1);
    const count = (c) => top.split(c).length - 1;
    // (one heading alone: a list with one column, whatever is in its cells)
    const sep = count('\t') || !count(';') && !count(',') ? '\t' : count(';') > count(',') ? ';' : ',';
    const all = cells(text, sep).map((r) => r.map(tidy)).filter((r) => r.some(Boolean));
    if (all.length < 2) return { error: 'The first row should be headings (First name, Form...), with a person or a thing on each row under it.' };
    const width = Math.min(MAX_COLS, Math.max(...all.map((r) => r.reduce((n, v, i) => (v ? i + 1 : n), 0))));
    const used = new Set(), fields = [];
    for (let i = 0; i < width; i++) {
      const base = (all[0][i] || '').replace(/[«»]/g, '').trim().slice(0, 50) || 'Column ' + (i + 1);
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = base + ' ' + n;
      used.add(name.toLowerCase());
      fields.push(name);
    }
    const rows = all.slice(1).map((r) => fields.map((f, i) => r[i] || ''));
    if (rows.length > MAX_ROWS) return { error: `That is ${rows.length} rows: ${MAX_ROWS} at most in one go.` };
    return { fields, rows };
  }
  /** A CSV file's text: UTF-8, or the Windows letters older versions of Excel save. */
  function decode(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
  }
  const nameOf = (field) => (typeof field === 'string' && FIELD.test(field) ? field.slice(6) : null);

  /** Shapes in the order they are read: rows from the top, each from the left. */
  function inOrder(shapes) {
    const list = shapes.map((s) => ({ s, x: s.x, y: s.y + s.h / 2, h: s.h })).sort((a, b) => a.y - b.y);
    const out = [];
    for (let i = 0; i < list.length;) {
      const row = [list[i]];
      while (i + row.length < list.length && list[i + row.length].y < list[i].y + list[i].h / 2) row.push(list[i + row.length]);
      out.push(...row.sort((a, b) => a.x - b.x).map((r) => r.s));
      i += row.length;
    }
    return out;
  }
  /** Calls fn(run, name, nth) for each field on a page: nth counts that field's places in reading order. */
  function eachField(shapes, owners, fn) {
    const seen = new Map();
    for (const s of inOrder(shapes)) for (const o of owners(s)) for (const p of o.paras || []) for (const r of p.runs) {
      const name = nameOf(r.field);
      if (name == null) continue;
      const n = seen.get(name) || 0;
      seen.set(name, n + 1);
      fn(r, name, n);
    }
    return Math.max(0, ...seen.values());
  }
  /** The same for the picture frames that take their picture from the list: fn(shape, name, nth). */
  function eachPicture(shapes, fn) {
    const seen = new Map();
    const walk = (s) => {
      if (s.merge_picture) { const n = seen.get(s.merge_picture) || 0; seen.set(s.merge_picture, n + 1); fn(s, s.merge_picture, n); }
      (s.children || []).slice().forEach(walk);
    };
    inOrder(shapes).forEach(walk);
    return Math.max(0, ...seen.values());
  }
  window.OpenPubMerge = { parse, decode, nameOf, eachField, eachPicture, FIELD };
})();
