// The text of a Word document (0.3.81): Insert > Word file. A .docx is a ZIP of XML files; this
// reads the few it needs (nothing is run, and nothing is fetched) and gives paragraphs as
// OpenPub keeps them: fonts, sizes, colours, styles, lists, alignment, spacing, links. What a
// line of text can't hold is counted, so that the user can be told: pictures are left out, and
// tables come as lines with tabs. Putting it on the page is in app.js ("text from a file").
(function () {
  'use strict';
  const MAX_XML = 60e6, MAX_PARAS = 5000, MAX_DEPTH = 60;
  // (`why`: for another kind of file read with the same functions, excelfile.js)
  const fail = (say, why) => { const e = new Error(say); e.say = say; e.why = why; throw e; };

  // ---- the ZIP file
  /** The files in a ZIP: name -> { at, size, method }. */
  async function zipList(file) {
    const tailAt = Math.max(0, file.size - 65557);
    const tail = new DataView(await file.slice(tailAt).arrayBuffer());
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return null;
    const size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
    if (at + size > file.size || size > 5e6) return null;
    const dir = new DataView(await file.slice(at, at + size).arrayBuffer()), out = new Map();
    for (let i = 0; i + 46 <= dir.byteLength && out.size < 5000 && dir.getUint32(i, true) === 0x02014b50;) {
      const n = dir.getUint16(i + 28, true), next = i + 46 + n + dir.getUint16(i + 30, true) + dir.getUint16(i + 32, true);
      if (next > dir.byteLength) break;
      const name = new TextDecoder().decode(new Uint8Array(dir.buffer, i + 46, n)).replace(/\\/g, '/').replace(/^\//, '').toLowerCase();
      out.set(name, { locked: !!(dir.getUint16(i + 8, true) & 1), method: dir.getUint16(i + 10, true), size: dir.getUint32(i + 20, true), at: dir.getUint32(i + 42, true) });
      i = next;
    }
    return out;
  }
  /** One of its files as XML (null if it isn't there). */
  async function zipXml(file, list, name) {
    const f = list.get(String(name).toLowerCase());
    if (!f) return null;
    if (f.locked) fail('This document is protected with a password. Open it in Word, save a copy without the password, and choose that.', 'locked');
    const head = new DataView(await file.slice(f.at, f.at + 30).arrayBuffer());
    if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50 || (f.method !== 0 && f.method !== 8)) fail(DAMAGED);
    const from = f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    let stream = file.slice(from, from + f.size).stream();
    if (f.method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
    const parts = [], reader = stream.getReader();
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length;
      if (n > MAX_XML) { reader.cancel().catch(() => {}); fail('This document is too big to read. Copy the part you need in Word and paste it.', 'big'); }
      parts.push(value);
    }
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    const text = new TextDecoder(wide).decode(bytes);
    // (Word never writes a DOCTYPE: it could only be there to do harm)
    if (/<!DOCTYPE/i.test(text)) fail(DAMAGED);
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.getElementsByTagName('parsererror').length) fail(DAMAGED);
    return xml.documentElement;
  }
  const DAMAGED = "This document is damaged, or isn't a Word document. If Word can open it, save it again as a Word document (.docx) and choose that.";

  // ---- reading XML
  const at = (el, name) => (el ? el.getAttribute('w:' + name) : null);
  const kid = (el, name) => { if (el) for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) return c; return null; };
  const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
  const val = (el, name) => at(kid(el, name), 'val');
  const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : null; };
  /** An on/off setting: true, false, or undefined when it isn't said. */
  const flag = (el, name) => { const c = kid(el, name); if (!c) return undefined; const v = at(c, 'val'); return !(v === '0' || v === 'false' || v === 'off'); };
  const HEX = /^[0-9a-f]{6}$/i;
  const HILITE = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff' };
  const LANGS = { 'en-gb': 2057, 'en-us': 1033, 'cy-gb': 1106, 'fr-fr': 1036, 'de-de': 1031, 'es-es': 3082, 'it-it': 1040, 'pl-pl': 1045, 'ga-ie': 2108, 'pt-pt': 2070, 'ro-ro': 1048, 'uk-ua': 1058 };
  const UNDER = ['words', 'double', 'thick', 'dotted', 'dottedHeavy', 'dash', 'dashedHeavy', 'dashLong', 'dashLongHeavy', 'dotDash', 'dashDotHeavy', 'dotDotDash', 'dashDotDotHeavy', 'wave', 'wavyHeavy', 'wavyDouble'];
  const JC = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' };

  /** What an rPr says, over what `o` has already. */
  function runProps(rPr, o, theme) {
    if (!rPr) return o;
    for (const c of rPr.children) {
      const v = at(c, 'val'), yes = !(v === '0' || v === 'false' || v === 'off');
      switch (c.localName) {
        case 'rFonts': { const f = at(c, 'ascii') || at(c, 'hAnsi'), t = at(c, 'asciiTheme') || at(c, 'hAnsiTheme'); const n = (t && theme[t.slice(0, 5)]) || f; if (n) o.font = n; break; }
        case 'b': o.bold = yes; break;
        case 'i': o.italic = yes; break;
        case 'strike': case 'dstrike': o.strike = yes; break;
        case 'caps': o.caps = yes ? 2 : 0; break;
        case 'smallCaps': if (yes || o.caps === 1) o.caps = yes ? 1 : 0; break;
        case 'vanish': o.hidden = yes; break;
        case 'outline': case 'emboss': case 'imprint': { const k = c.localName === 'outline' ? 1 : c.localName === 'emboss' ? 2 : 3; if (yes) o.effect = k; else if (o.effect === k) o.effect = 0; break; }
        case 'sz': if (num(v) > 0) o.size = num(v) / 2; break;
        case 'color': if (v === 'auto') o.color = '#000000'; else if (HEX.test(v || '')) o.color = '#' + v.toLowerCase(); break;
        case 'u': o.underline = !!v && v !== 'none'; if (UNDER.includes(v)) o.underline_style = v; else delete o.underline_style; break;
        case 'vertAlign': o.script = v === 'superscript' ? 1 : v === 'subscript' ? 2 : 0; break;
        case 'highlight': if (HILITE[v]) o.highlight = HILITE[v]; else delete o.highlight; break;
        case 'shd': { const f = at(c, 'fill'); if (HEX.test(f || '') && !/^ffffff$/i.test(f)) o.highlight = '#' + f.toLowerCase(); break; }
        case 'spacing': if (num(v) != null) o.kerning = num(v) / 20; break;
        case 'w': if (num(v) > 0) o.scale = num(v) === 100 ? 0 : num(v) / 100; break;
        case 'lang': { const l = LANGS[String(v || '').toLowerCase()]; if (l) o.lang = l; break; }
        default:
      }
    }
    return o;
  }
  /** What a pPr says, over what `o` has already (lengths in points). */
  function paraProps(pPr, o) {
    if (!pPr) return o;
    for (const c of pPr.children) {
      const pts = (...names) => { for (const n of names) { const v = num(at(c, n)); if (v != null) return v / 20; } return null; };
      switch (c.localName) {
        case 'jc': if (JC[at(c, 'val')]) o.align = JC[at(c, 'val')]; break;
        case 'ind': {
          const l = pts('left', 'start'), r = pts('right', 'end'), f = pts('firstLine'), h = pts('hanging');
          if (l != null) o.left = l;
          if (r != null) o.right = r;
          if (h != null) o.first = -h; else if (f != null) o.first = f;
          break;
        }
        case 'spacing': {
          const b = pts('before'), a = pts('after'), line = num(at(c, 'line')), rule = at(c, 'lineRule') || 'auto';
          if (b != null) o.before = b;
          if (a != null) o.after = a;
          // ("automatic" space, as on a web page)
          if (/^(1|true|on)$/.test(at(c, 'beforeAutospacing') || '')) o.before = 14;
          if (/^(1|true|on)$/.test(at(c, 'afterAutospacing') || '')) o.after = 14;
          if (line > 0) { o.line = line; o.rule = rule; }
          break;
        }
        case 'contextualSpacing': o.close = !/^(0|false|off)$/.test(at(c, 'val') || ''); break;
        case 'tabs': {
          const tabs = new Map((o.tabs || []).map((t) => [t.pos, t]));
          for (const t of kids(c, 'tab')) {
            const pos = num(at(t, 'pos')), kind = at(t, 'val');
            if (pos == null) continue;
            if (kind === 'clear') tabs.delete(pos / 20);
            else if (pos > 0 && kind !== 'bar' && kind !== 'num') tabs.set(pos / 20, { pos: pos / 20, align: { center: 'center', right: 'right', end: 'right', decimal: 'decimal' }[kind] || 'left', leader: at(t, 'leader') });
          }
          o.tabs = [...tabs.values()].sort((a, b) => a.pos - b.pos);
          break;
        }
        case 'numPr': { const id = val(c, 'numId'), lvl = val(c, 'ilvl'); if (id != null) o.numId = id; if (lvl != null) o.level = num(lvl) || 0; break; }
        default:
      }
    }
    return o;
  }

  // ---- the parts of the document that say how things look
  function readTheme(xml) {
    const out = {};
    for (const [key, name] of [['minor', 'minorFont'], ['major', 'majorFont']]) {
      const f = xml && [...xml.getElementsByTagName('*')].find((e) => e.localName === name), l = kid(f, 'latin');
      if (l && l.getAttribute('typeface')) out[key] = l.getAttribute('typeface');
    }
    return out;
  }
  function readStyles(xml, theme) {
    const all = new Map(), usual = {};
    const defs = kid(xml, 'docDefaults');
    const base = { run: runProps(kid(kid(defs, 'rPrDefault'), 'rPr'), { font: 'Times New Roman', size: 10, color: '#000000' }, theme), para: paraProps(kid(kid(defs, 'pPrDefault'), 'pPr'), {}) };
    for (const s of kids(xml, 'style')) {
      const id = at(s, 'styleId');
      if (id == null) continue;
      all.set(id, s);
      if (/^(1|true|on)$/.test(at(s, 'default') || '')) usual[at(s, 'type')] = id;
    }
    /** A style and those it is based on, the furthest first. */
    const chain = (id) => { const out = []; for (let n = id; n != null && all.has(n) && out.length < 20 && !out.includes(all.get(n)); n = val(all.get(n), 'basedOn')) out.unshift(all.get(n)); return out; };
    const nameOf = (id) => (all.has(id) ? String(val(all.get(id), 'name') || '').toLowerCase() : '');
    return { base, usual, chain, nameOf };
  }
  function readNumbering(xml) {
    const shapes = new Map(), out = new Map();
    for (const a of kids(xml, 'abstractNum')) {
      const lv = new Map();
      for (const l of kids(a, 'lvl')) lv.set(num(at(l, 'ilvl')) || 0, l);
      shapes.set(at(a, 'abstractNumId'), { levels: lv, link: val(a, 'numStyleLink'), own: val(a, 'styleLink') });
    }
    const byStyle = new Map([...shapes.values()].filter((s) => s.own).map((s) => [s.own, s]));
    for (const n of kids(xml, 'num')) {
      const id = val(n, 'abstractNumId');
      let s = shapes.get(id);
      if (s && s.link && byStyle.has(s.link)) s = byStyle.get(s.link);
      if (!s) continue;
      const starts = new Map(), levels = new Map(s.levels);
      for (const o of kids(n, 'lvlOverride')) {
        const l = num(at(o, 'ilvl')) || 0, from = num(val(o, 'startOverride'));
        if (from != null) starts.set(l, from);
        if (kid(o, 'lvl')) levels.set(l, kid(o, 'lvl'));
      }
      out.set(at(n, 'numId'), { id, levels, starts });
    }
    return out;
  }

  // ---- lists
  const BULLETS = { 'Symbol:b7': '•', 'Symbol:2d': '-', 'Wingdings:a7': '▪', 'Wingdings:d8': '➢', 'Wingdings:fc': '✓', 'Wingdings:76': '❖', 'Wingdings:e0': '→', 'Wingdings:6c': '●', 'Wingdings:71': '❑', 'Wingdings:a8': '◻', 'Courier New:6f': '○' };
  function bulletOf(lvl) {
    const t = val(lvl, 'lvlText') || '', f = kid(kid(lvl, 'rPr'), 'rFonts'), font = at(f, 'ascii') || at(f, 'hAnsi') || '';
    const c = t.codePointAt(0);
    if (c == null) return '•';
    const known = BULLETS[font + ':' + (c & 0xff).toString(16)];
    if (known && (c >= 0xf000 || c < 0x100)) return known;
    return c >= 0xe000 && c <= 0xf8ff ? '•' : String.fromCodePoint(c);
  }
  // Word's kinds of number -> OpenPub's for "1.", "1)" and "(1)" or bare (model.rs Bullet::number)
  const KINDS = { decimal: [0, 1], lowerLetter: [2, 3], upperLetter: [4, 5], lowerRoman: [6, 6], upperRoman: [7, 7] };
  /** The number of a list as OpenPub keeps it, or null when it has no such kind ("1.2.3"). */
  function numberOf(fmt, text, level) {
    const m = new RegExp('^(\\(?)%' + (level + 1) + '([.):]?)$').exec(String(text || '').trim()), k = KINDS[fmt];
    if (!m || !k || (m[1] && m[2] !== ')')) return null;
    const sep = m[1] ? '()' : m[2];
    if (fmt === 'decimal' && sep === '()') return { text: '', number: 8 };
    if (fmt === 'decimal' && sep === '') return { text: '', number: 9 };
    if (sep === ')' && k[1] !== k[0]) return { text: '', number: k[1] };
    return sep === '.' ? { text: '', number: k[0] } : { text: '', number: k[0], separator: sep };
  }
  const letters = (n) => { const c = 'abcdefghijklmnopqrstuvwxyz'[(n - 1) % 26]; return n > 0 && n < 1000 ? c.repeat(Math.floor((n - 1) / 26) + 1) : String(n); };
  function roman(n) {
    if (!(n > 0 && n < 4000)) return String(n);
    let s = '';
    for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { s += r; n -= v; }
    return s;
  }
  function written(n, fmt) {
    switch (fmt) {
      case 'lowerLetter': return letters(n);
      case 'upperLetter': return letters(n).toUpperCase();
      case 'lowerRoman': return roman(n);
      case 'upperRoman': return roman(n).toUpperCase();
      case 'decimalZero': return n < 10 ? '0' + n : String(n);
      case 'ordinal': return n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
      case 'none': return '';
      default: return String(n);
    }
  }

  const STYLE = { title: 'Title', 'heading 1': 'Heading', 'heading 2': 'Subheading', caption: 'Caption' };
  const NOT_TEXT = new Set(['pPr', 'rPr', 'sectPr', 'del', 'moveFrom', 'instrText', 'delText', 'delInstrText', 'tblPr', 'tblGrid', 'trPr', 'tcPr', 'sdtPr', 'sdtEndPr', 'fldData', 'rt', 'rubyPr', 'ctrlPr']);

  /** Reads a Word document: { paras, tables, pictures, more }; throws an Error whose `say` is for the user. */
  async function readDocx(file) {
    const list = await zipList(file);
    if (!list || !list.size) fail(DAMAGED);
    const relsOf = async (name) => {
      const x = await zipXml(file, list, name), out = new Map();
      for (const r of (x ? x.children : [])) out.set(r.getAttribute('Id'), { type: String(r.getAttribute('Type') || '').replace(/.*\//, ''), target: r.getAttribute('Target') || '', away: r.getAttribute('TargetMode') === 'External' });
      return out;
    };
    const top = [...(await relsOf('_rels/.rels')).values()].find((r) => r.type === 'officeDocument');
    const main = top && list.has(top.target.replace(/^\//, '').toLowerCase()) ? top.target.replace(/^\//, '') : 'word/document.xml';
    if (!list.has(main.toLowerCase())) fail(list.has('content.xml') ? OTHER : DAMAGED);
    const dir = main.replace(/[^/]*$/, ''), rels = await relsOf(dir + '_rels/' + main.slice(dir.length) + '.rels');
    const part = (type) => { const r = [...rels.values()].find((x) => x.type === type && !x.away); return r ? zipXml(file, list, r.target.startsWith('/') ? r.target.slice(1) : dir + r.target) : null; };
    const xml = await zipXml(file, list, main);
    const theme = readTheme(await part('theme')), styles = readStyles(await part('styles'), theme), lists = readNumbering(await part('numbering'));
    const notes = new Map();
    for (const type of ['footnote', 'endnote']) {
      const x = await part(type + 's');
      for (const n of kids(x, type)) if (!at(n, 'type') || at(n, 'type') === 'normal') notes.set(type + at(n, 'id'), n);
    }
    const body = kid(xml, 'body');
    if (!body) fail(DAMAGED);

    const out = [], count = { tables: 0, pictures: 0, more: false }, counts = new Map(), said = [];
    let cell = null; // reading a table's cell: its runs, all in one line

    const styleCache = new Map();
    function lookOf(id) {
      if (!styleCache.has(id)) {
        const run = Object.assign({}, styles.base.run), para = Object.assign({}, styles.base.para), own = {};
        for (const s of styles.chain(id)) { runProps(kid(s, 'rPr'), run, theme); paraProps(kid(s, 'pPr'), para); paraProps(kid(s, 'pPr'), own); }
        styleCache.set(id, { run, para, own });
      }
      return styleCache.get(id);
    }
    /** The number or bullet of a paragraph; keeps count of each list. */
    function listOf(pp) {
      const n = pp.numId != null && pp.numId !== '0' ? lists.get(pp.numId) : null;
      const level = Math.max(0, Math.min(8, pp.level || 0)), lvl = n && n.levels.get(level);
      if (!lvl) return null;
      const fmt = val(lvl, 'numFmt') || 'decimal';
      if (fmt === 'bullet') return { bullet: { text: bulletOf(lvl) }, lvl };
      // (lists made from the same pattern count on together, unless one says where it starts)
      const key = n.id, c = counts.get(key) || { at: [], begun: new Set() };
      counts.set(key, c);
      if (!c.begun.has(pp.numId)) { c.begun.add(pp.numId); for (const [l, from] of n.starts) { c.at[l] = undefined; (c.from = c.from || {})[l] = from; } }
      const first = (l) => { if (c.from && c.from[l] != null) return c.from[l]; const s = num(val(n.levels.get(l), 'start')); return s == null ? 1 : s; };
      for (let l = 0; l < level; l++) if (c.at[l] === undefined) c.at[l] = first(l);
      c.at[level] = c.at[level] === undefined ? first(level) : c.at[level] + 1;
      for (let l = level + 1; l < 9; l++) c.at[l] = undefined;
      const text = val(lvl, 'lvlText') || '', b = numberOf(fmt, text, level);
      if (b) return { bullet: b, n: c.at[level], lvl };
      const legal = !!kid(lvl, 'isLgl');
      return { label: text.replace(/%([1-9])/g, (_, d) => written(c.at[d - 1] || 0, legal && +d <= level ? 'decimal' : val(n.levels.get(d - 1), 'numFmt'))).replace(/[\ue000-\uf8ff]/g, '•'), lvl };
    }

    const LOOK = ['font', 'size', 'color', 'bold', 'italic', 'underline', 'underline_style', 'strike', 'script', 'effect', 'caps', 'kerning', 'scale', 'lang', 'highlight', 'link'];
    function put(runs, text, look, link) {
      if (!text) return;
      const r = { text };
      for (const k of LOOK) if (look[k]) r[k] = look[k];
      if (link) r.link = link;
      const last = runs[runs.length - 1];
      if (last && LOOK.every((k) => last[k] === r[k])) last.text += text; else runs.push(r);
    }
    /** The text in an element of a paragraph, into `p.runs`; what doesn't sit in a line, into `p.after`. */
    function inline(el, p, look, link, depth) {
      if (depth > MAX_DEPTH) return;
      for (const c of el.children) {
        const name = c.localName;
        if (NOT_TEXT.has(name)) continue;
        switch (name) {
          case 'r': {
            const rPr = kid(c, 'rPr'), id = val(rPr, 'rStyle'), l = Object.assign({}, p.look);
            if (id != null) for (const s of styles.chain(id)) runProps(kid(s, 'rPr'), l, theme);
            runProps(rPr, l, theme);
            if (!l.hidden) inline(c, p, l, p.field && p.field.link ? p.field.link : link, depth + 1);
            else for (const f of kids(c, 'fldChar')) fieldMark(p, f);
            break;
          }
          case 't': put(p.runs, c.textContent, look, link); break;
          case 'tab': case 'ptab': put(p.runs, '\t', look, link); break;
          case 'br': { const t = at(c, 'type'); if (t !== 'page' && t !== 'column') put(p.runs, '\n', look, link); break; }
          case 'cr': put(p.runs, '\n', look, link); break;
          case 'noBreakHyphen': put(p.runs, '\u2011', look, link); break;
          case 'softHyphen': put(p.runs, '\u00ad', look, link); break;
          case 'sym': { const code = parseInt(at(c, 'char') || '', 16); if (code > 31 && code < 0xfffe && !(code >= 0xd800 && code < 0xe000)) put(p.runs, String.fromCharCode(code), Object.assign({}, look, { font: at(c, 'font') || look.font }), link); break; }
          case 'hyperlink': { const r = rels.get(c.getAttribute('r:id')); inline(c, p, look, r && r.away ? r.target : link, depth + 1); break; }
          case 'fldChar': fieldMark(p, c); break;
          case 'footnoteReference': case 'endnoteReference': {
            const n = notes.get(name.slice(0, -9) + at(c, 'id'));
            if (n && said.length < 1000) { said.push(n); put(p.runs, String(said.length), Object.assign({}, look, { script: 1 }), link); }
            break;
          }
          case 'drawing': case 'pict': case 'object': case 'AlternateContent': floating(c, p, depth + 1); break;
          case 'p': case 'tbl': p.after.push(c); break;
          default: inline(c, p, look, link, depth + 1);
        }
      }
    }
    /** A field in pieces: begin, its instruction, its result, end. Only the result is text. */
    function fieldMark(p, c) {
      const t = at(c, 'fldCharType');
      if (t === 'begin') {
        let code = '';
        for (let r = c.parentElement; r && code.length < 3000; r = r.nextElementSibling) {
          for (const i of kids(r, 'instrText')) code += i.textContent;
          if (kids(r, 'fldChar').some((f) => f !== c)) break;
        }
        const m = /^\s*HYPERLINK\s+"([^"]+)"/i.exec(code);
        p.field = { link: m ? m[1] : p.field && p.field.link, up: p.field };
      } else if (t === 'end') p.field = p.field ? p.field.up : null;
    }
    /** A picture, or a text box (whose text follows the paragraph it is fixed to). */
    function floating(el, p, depth) {
      if (depth > MAX_DEPTH) return;
      if (el.localName === 'AlternateContent') { const c = kid(el, 'Choice') || kid(el, 'Fallback'); if (c) for (const x of c.children) floating(x, p, depth + 1); return; }
      if (el.localName === 'txbxContent') { p.after.push(el); return; }
      if (el.localName === 'blip' || el.localName === 'imagedata' || el.localName === 'chart' || el.localName === 'relIds') { count.pictures++; return; }
      for (const c of el.children) floating(c, p, depth + 1);
    }

    function paragraph(el, depth) {
      const pPr = kid(el, 'pPr'), id = val(pPr, 'pStyle') ?? styles.usual.paragraph;
      const st = lookOf(id), direct = paraProps(pPr, {}), pp = Object.assign({}, st.para, direct);
      const l = cell ? null : listOf(pp);
      // (the list's own indents come over the style's, unless the list is the style's; what the paragraph says comes over both)
      if (l) { paraProps(kid(l.lvl, 'pPr'), pp); if (st.own.numId != null && direct.numId == null) for (const k of ['left', 'first']) if (st.own[k] != null) pp[k] = st.own[k]; paraProps(pPr, pp); }
      const p = { runs: [], after: [], look: st.run, field: null };
      if (l && l.label) put(p.runs, l.label + '\t', runProps(kid(l.lvl, 'rPr'), Object.assign({}, st.run), theme));
      inline(el, p, st.run, null, depth + 1);
      if (cell) {
        if (p.runs.length) { if (cell.length) put(cell, ' ', st.run); for (const r of p.runs) put(cell, r.text.replace(/[\t\n]/g, ' '), r, r.link); }
      } else {
        const o = { align: pp.align || 'left', left: pp.left || 0, right: pp.right || 0, first: pp.first || 0, before: pp.before || 0, after: pp.after || 0, spacing: 1, tabs: pp.tabs, runs: p.runs };
        if (pp.line && pp.rule === 'auto') o.spacing = pp.line / 240;
        // ("at least" matters only when it is more than the letters need)
        else if (pp.line && (pp.rule === 'exact' || pp.line / 20 > 1.25 * Math.max(st.run.size, ...p.runs.map((r) => r.size || 0)))) { o.spacing = pp.line / 20; o.spacing_exact = true; }
        if (l && l.bullet) { o.bullet = l.bullet; o.n = l.n; }
        if (!p.runs.length) o.runs = [Object.assign({ text: '' }, pick(runProps(kid(pPr, 'rPr'), Object.assign({}, st.run), theme)))];
        const name = STYLE[styles.nameOf(id)];
        if (name) o.style = name;
        o.close = pp.close ? id || '-' : null;
        add(o);
      }
      for (const c of p.after) if (c.localName === 'txbxContent') blocks(c, depth + 1); else blocks({ children: [c] }, depth + 1);
    }
    const pick = (look) => { const r = {}; for (const k of LOOK) if (look[k]) r[k] = look[k]; return r; };
    function add(p) { if (out.length >= MAX_PARAS) { count.more = true; return; } out.push(p); }

    /** A table: a line for each row, with a tab stop where each column starts. */
    function table(el, depth) {
      const inside = !!cell;
      if (!inside) count.tables++;
      const wide = kids(kid(el, 'tblGrid'), 'gridCol').map((g) => (num(at(g, 'w')) || 0) / 20);
      const rows = [];
      const find = (box, name, d) => { const r = []; if (d < 20) for (const c of box.children) { if (c.localName === name) r.push(c); else if (['sdt', 'sdtContent', 'ins', 'customXml', 'smartTag'].includes(c.localName)) r.push(...find(c, name, d + 1)); } return r; };
      for (const tr of find(el, 'tr', 0)) {
        if (out.length + rows.length >= MAX_PARAS) { count.more = true; break; }
        const runs = inside ? cell : [];
        let some = null, tabs = 0;
        for (const tc of find(tr, 'tc', 0)) {
          const was = cell;
          cell = [];
          blocks(tc, depth + 1);
          const got = cell;
          cell = was;
          if (got.length) {
            put(runs, inside ? (runs.length ? ' ' : '') : '\t'.repeat(tabs), Object.assign({}, got[0], { underline: false, strike: false, highlight: null, link: null }));
            tabs = 0;
            for (const r of got) put(runs, r.text, r, r.link);
            some = got[0];
          }
          tabs += Math.max(1, Math.min(60, num(val(kid(tc, 'tcPr'), 'gridSpan')) || 1));
        }
        if (!inside) rows.push({ runs: some ? runs : [Object.assign({ text: '' }, pick(lookOf(styles.usual.paragraph).run))] });
      }
      if (inside) return;
      const stops = [];
      let x = 0;
      for (const w of wide.slice(0, -1)) { x += w; if (x > 0) stops.push({ pos: x, align: 'left' }); }
      rows.forEach((r) => add({ align: 'left', left: 0, right: 0, first: 0, before: 0, after: 2, spacing: 1, tabs: stops.map((t) => Object.assign({}, t)), wide: x + (wide[wide.length - 1] || 0), runs: r.runs }));
    }
    function blocks(box, depth) {
      if (depth > MAX_DEPTH) return;
      for (const c of box.children) {
        if (c.localName === 'p') paragraph(c, depth);
        else if (c.localName === 'tbl') table(c, depth);
        else if (!NOT_TEXT.has(c.localName)) blocks(c, depth + 1);
      }
    }
    blocks(body, 0);
    // the notes, after the text
    for (let i = 0; i < said.length; i++) {
      const from = out.length;
      blocks(said[i], 1);
      if (out.length > from) out[from].runs.unshift(Object.assign({}, out[from].runs[0], { text: i + 1 + ' ', script: 1 }));
    }
    // (Word can leave out the space between paragraphs of one style: lists mostly)
    out.forEach((p, i) => { if (p.close && out[i + 1] && out[i + 1].close === p.close) { p.after = 0; out[i + 1].before = 0; } });
    // where a list doesn't count on by itself, its number is said (render.js renderFlow)
    let prev = null;
    for (const p of out) {
      if (p.bullet && p.bullet.number != null) {
        const n = prev && prev.number === p.bullet.number && prev.left === p.left ? prev.n + 1 : 1;
        if (n !== p.n) p.bullet.start = p.n;
        prev = { number: p.bullet.number, left: p.left, n: p.n };
      } else if (p.runs.some((r) => r.text)) prev = null;
      delete p.close;
      delete p.n;
    }
    // (empty paragraphs at the end are only room to click in)
    while (out.length > 1 && out[out.length - 1].runs.every((r) => !r.text)) out.pop();
    return Object.assign({ paras: out }, count);
  }

  const OTHER = 'This kind of file can\'t be read. Open it in Word, choose File > Save As > "Word Document (.docx)", and choose that.';
  /** Reads a Word document or a text file: { paras, tables, pictures, more }, { text }, or { error: what to do }. */
  async function read(file) {
    try {
      const name = String(file.name || '').toLowerCase();
      if (file.size > 300e6) fail('This document is too big to read. Copy the part you need in Word and paste it.');
      const h = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      if (h[0] === 0xd0 && h[1] === 0xcf) {
        fail(/\.doc[xm]$/.test(name) ? 'This document is protected with a password. Open it in Word, save a copy without the password, and choose that.'
          : 'This is an older kind of Word document (.doc). Open it in Word, choose File > Save As > "Word Document (.docx)", and choose that.');
      }
      if (h[0] === 0x50 && h[1] === 0x4b) return await readDocx(file);
      if (/^\{\\rtf/.test(String.fromCharCode(...h))) fail(OTHER);
      if (!/\.txt$/.test(name)) fail(DAMAGED);
      if (file.size > 5e6) fail('This file is too big to read. Copy the part you need and paste it.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
      const text = (wide ? new TextDecoder(wide).decode(bytes) : OpenPubMerge.decode(bytes)).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
      const lines = text.split('\n');
      return { text: lines.slice(0, MAX_PARAS), more: lines.length > MAX_PARAS };
    } catch (e) {
      return { error: e && e.say ? e.say : DAMAGED };
    }
  }
  window.OpenPubWord = { read, zipList, zipXml };
})();
