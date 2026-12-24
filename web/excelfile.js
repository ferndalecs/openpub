// The lists in an Excel workbook (0.4.4): Mailings > Choose list > Open an Excel or CSV file.
// An .xlsx is a ZIP of XML files; this reads the few it needs (nothing is worked out, run or
// fetched: a formula gives the answer Excel saved with it) and gives a sheet as the text that
// copying its cells in Excel would give, which web/merge.js reads like any pasted list.
(function () {
  'use strict';
  const MAX_ROWS = 20000, MAX_COLS = 200;
  const DAMAGED = "This file is damaged, or isn't an Excel workbook. If Excel can open it, save it again as an Excel Workbook (.xlsx) and choose that.";
  const SAY = {
    locked: 'This workbook is protected with a password. Open it in Excel, copy the cells and paste them here.',
    old: 'This is an older kind of Excel file. Open it in Excel, choose File > Save As > "Excel Workbook (.xlsx)", and choose that. Or copy the cells and paste them here.',
    big: 'This workbook is too big to read. Copy the cells you need in Excel and paste them here.',
  };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  // the formats Excel only gives a number for, as it shows them in the UK
  const BUILT_IN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"£"#,##0', 6: '"£"#,##0', 7: '"£"#,##0.00', 8: '"£"#,##0.00', 9: '0%', 10: '0.00%', 14: 'dd/mm/yyyy', 15: 'dd-mmm-yy', 16: 'dd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'hh:mm', 21: 'hh:mm:ss', 22: 'dd/mm/yyyy hh:mm', 37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss' };
  const TOKENS = /"[^"]*"|\\.|\[[^\]]*\]|_.|\*.|am\/pm|a\/p|general|y+|m+|d+|h+|s+(?:\.0+)?|[0#?]|[^]/gi;
  const two = (n) => String(n).padStart(2, '0');

  /** A number as a cell with this format shows it. */
  function shown(v, code, from1904) {
    const plain = () => String(+v.toPrecision(15));
    if (!code || /^general$/i.test(code)) return plain();
    if (/\[\$-F800\]/i.test(code)) code = 'dd mmmm yyyy';
    else if (/\[\$-F400\]/i.test(code)) code = 'hh:mm:ss';
    const parts = code.match(/(?:"[^"]*"|\\.|\[[^\]]*\]|[^;])+/g) || [code];
    let minus = false;
    if (v < 0) { if (parts.length > 1 && !/^@$/.test(parts[1])) code = parts[1]; else { code = parts[0]; minus = true; } v = -v; } else code = v === 0 && parts.length > 2 ? parts[2] : parts[0];
    const t = code.match(TOKENS) || [];
    const word = (x) => (x[0] === '"' ? x.slice(1, -1) : x[0] === '\\' ? x[1] : x[0] === '[' ? ((/^\[\$([^-\]]*)/.exec(x) || [])[1] || '') : null);
    if (t.some((x) => /^(y+|d+|m+|h+|s+(\.0+)?|\[(h+|m+|s+)\])$/i.test(x))) {
      if (minus || v > 2958466) return plain();
      const day = v + (from1904 ? 1462 : v < 60 ? 1 : 0), at = new Date(Date.UTC(1899, 11, 30) + Math.round(day * 86400) * 1000);
      const half = t.some((x) => /^(am\/pm|a\/p)$/i.test(x)), units = t.map((x, i) => i).filter((i) => /^(y+|d+|m+|h+|s+(\.0+)?|\[(h+|m+|s+)\])$/i.test(t[i]));
      return t.map((x, i) => {
        const w = word(x), n = x.length, c = x[0].toLowerCase(), k = units.indexOf(i);
        if (/^\[h+\]$/i.test(x)) return String(Math.floor(v * 24 + 1e-6));
        if (/^\[m+\]$/i.test(x)) return String(Math.floor(v * 1440 + 1e-6));
        if (/^\[s+\]$/i.test(x)) return String(Math.round(v * 86400));
        if (w != null) return w;
        if (c === '_' || c === '*') return c === '_' ? ' ' : '';
        if (/^(am\/pm|a\/p)$/i.test(x)) return at.getUTCHours() < 12 ? 'AM' : 'PM';
        if (k < 0) return x === '@' ? '' : x;
        if (c === 'y') return n > 2 ? String(at.getUTCFullYear()) : two(at.getUTCFullYear() % 100);
        if (c === 'd') return n > 3 ? DAYS[at.getUTCDay()] : n === 3 ? DAYS[at.getUTCDay()].slice(0, 3) : n === 2 ? two(at.getUTCDate()) : String(at.getUTCDate());
        if (c === 'h') { const h = half ? (at.getUTCHours() + 11) % 12 + 1 : at.getUTCHours(); return n > 1 ? two(h) : String(h); }
        if (c === 's') return n > 1 ? two(at.getUTCSeconds()) : String(at.getUTCSeconds());
        // (m: minutes beside hours or seconds, else the month)
        const near = (j) => (j >= 0 && j < units.length ? t[units[j]].replace('[', '')[0].toLowerCase() : '');
        if (n < 3 && (near(k - 1) === 'h' || near(k + 1) === 's')) return n > 1 ? two(at.getUTCMinutes()) : String(at.getUTCMinutes());
        const m = at.getUTCMonth();
        return n > 3 ? MONTHS[m] : n === 3 ? MONTHS[m].slice(0, 3) : n === 2 ? two(m + 1) : String(m + 1);
      }).join('').trim();
    }
    // a number: what stands before and after the digits, how many of them, commas, per cent
    let before = '', after = '', digits = '', per = 0;
    for (const x of t) {
      const w = word(x);
      if (/^[eE\/]$/.test(x) && digits) return (minus ? '-' : '') + plain(); // (powers of ten, fractions)
      if (/^[0#?]$/.test(x) || (digits && !after && (x === '.' || x === ','))) { digits += x; continue; }
      const s = w != null ? w : x[0] === '_' ? ' ' : x[0] === '*' || x === '@' ? '' : x;
      if (w == null && x === '%') per++;
      if (digits) after += s; else before += s;
    }
    if (!digits) return ((minus ? '-' : '') + (/general/i.test(before + after) ? (before + after).replace(/general/i, plain()) : before + after)).trim();
    const thousands = (/,+$/.exec(digits) || [''])[0].length, [whole, part] = digits.replace(/,+$/, '').split('.'), places = Math.min(20, (part || '').length), least = ((part || '').match(/0/g) || []).length;
    const n = +(v * 100 ** per / 1000 ** thousands).toPrecision(15);
    // (rounded as written: 25.65 is a little less than that inside the computer)
    let [a, b] = (/e/.test(String(n)) ? n : +(Math.round(+(n + 'e' + places)) + 'e-' + places)).toFixed(places).split('.');
    b = b || '';
    if (a === '0' && !/0/.test(whole)) a = '';
    while (b.length > least && b.endsWith('0')) b = b.slice(0, -1);
    a = a.padStart((whole.match(/0/g) || []).length, '0');
    if (/,/.test(whole)) a = a.replace(/\B(?=(\d{3})+$)/g, ',');
    return ((minus && /[1-9]/.test(a + b) ? '-' : '') + before.trimStart() + a + (b ? '.' + b : '') + after).trim();
  }

  const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
  const kid = (el, name) => kids(el, name)[0] || null;
  /** The words of a string: its parts put together, without the small guide text above them. */
  const wordsOf = (el) => (el ? [...el.children].map((c) => (c.localName === 't' ? c.textContent : c.localName === 'r' ? kids(c, 't').map((t) => t.textContent).join('') : '')).join('') : '').replace(/_x000D_/gi, '');
  const columnOf = (ref) => { let n = 0; for (const c of (/^[A-Z]+/i.exec(ref || '') || [''])[0].toUpperCase()) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };

  /** Opens a workbook: { sheets: [names], read(i): a sheet's cells as text }, or { error: what to do }. */
  async function open(file) {
    const { zipList, zipXml } = window.OpenPubWord;
    try {
      const h = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      if (h[0] === 0xd0 && h[1] === 0xcf) return { error: /\.xls$/i.test(file.name || '') ? SAY.old : SAY.locked };
      const list = await zipList(file);
      if (!list || !list.size) return { error: DAMAGED };
      if (![...list.keys()].some((k) => k.startsWith('xl/')) || (!list.has('xl/workbook.xml') && list.has('xl/workbook.bin'))) return { error: list.has('xl/workbook.bin') ? SAY.old : DAMAGED };
      const book = await zipXml(file, list, 'xl/workbook.xml'), rels = await zipXml(file, list, 'xl/_rels/workbook.xml.rels');
      const target = new Map(kids(rels, 'Relationship').map((r) => [r.getAttribute('Id'), { type: (r.getAttribute('Type') || '').replace(/.*\//, ''), at: r.getAttribute('Target') || '' }]));
      const path = (t) => (t.startsWith('/') ? t.slice(1) : 'xl/' + t);
      const part = async (type, name) => { const r = [...target.values()].find((x) => x.type === type); return zipXml(file, list, r ? path(r.at) : name); };
      const strings = kids(await part('sharedStrings', 'xl/sharedStrings.xml'), 'si').map(wordsOf);
      const styles = await part('styles', 'xl/styles.xml'), own = new Map(kids(kid(styles, 'numFmts'), 'numFmt').map((f) => [+f.getAttribute('numFmtId'), f.getAttribute('formatCode') || '']));
      const formats = kids(kid(styles, 'cellXfs'), 'xf').map((x) => { const id = +x.getAttribute('numFmtId') || 0; return own.has(id) ? own.get(id) : BUILT_IN[id] || ''; });
      const pr = kid(book, 'workbookPr'), from1904 = !!pr && /^(1|true)$/.test(pr.getAttribute('date1904') || '');
      const sheets = kids(kid(book, 'sheets'), 'sheet').filter((s) => !/hidden/i.test(s.getAttribute('state') || '')).map((s) => {
        const id = [...s.attributes].find((a) => a.localName === 'id' && a.name !== 'id');
        return { name: s.getAttribute('name') || 'Sheet', rel: id && target.get(id.value) };
      }).filter((s) => s.rel && s.rel.type === 'worksheet');
      if (!sheets.length) return { error: DAMAGED };
      const value = (c) => {
        const t = c.getAttribute('t') || 'n', v = kid(c, 'v'), raw = v ? v.textContent : '';
        if (t === 's') return strings[+raw] || '';
        if (t === 'inlineStr') return wordsOf(kid(c, 'is'));
        if (t === 'str') return raw;
        if (t === 'b') return raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : '';
        if (t === 'e' || raw === '') return '';
        if (t === 'd') return raw.replace(/^(\d{4})-(\d\d)-(\d\d).*/, '$3/$2/$1');
        const n = Number(raw);
        return isFinite(n) ? shown(n, formats[+c.getAttribute('s') || 0], from1904) : '';
      };
      const read = async (i) => {
        const xml = await zipXml(file, list, path(sheets[i].rel.at)), rows = [];
        for (const r of kids(kid(xml, 'sheetData'), 'row')) {
          if (rows.length >= MAX_ROWS) break;
          const row = [];
          let at = -1;
          for (const c of kids(r, 'c')) {
            const ref = c.getAttribute('r');
            at = ref ? columnOf(ref) : at + 1;
            if (at >= 0 && at < MAX_COLS) row[at] = value(c).replace(/[\t\r\n]+/g, ' ').trim();
          }
          if (row.some(Boolean)) rows.push(row);
        }
        // (columns with nothing in them are left out)
        const wide = rows.reduce((n, r) => Math.max(n, r.length), 0), used = [];
        for (let x = 0; x < wide; x++) if (rows.some((r) => r[x])) used.push(x);
        const cell = (v) => (/[",;]/.test(v || '') ? '"' + v.replace(/"/g, '""') + '"' : v || '');
        return rows.map((r) => used.map((x) => cell(r[x])).join('\t')).join('\n');
      };
      return { sheets: sheets.map((s) => s.name), read: (i) => read(i).catch(() => '') };
    } catch (e) {
      return { error: SAY[e && e.why] || DAMAGED };
    }
  }
  window.OpenPubExcel = { open, shown };
})();
