// Changing the month of a calendar that is already on the page (0.3.88). A calendar is known by
// what it says, not by a mark, so this works on OpenPub's own (Insert > Calendar), on those put
// on a page with an earlier version, and on Publisher's: a row of seven day names with the days
// of a month under it in a table, or (Publisher's twelve-month designs) the same in lines with
// tabs in text boxes. The month's name is in the table, or in a text box or WordArt near it.
// Everything keeps its look: only words and numbers change, and a table gains or loses a week.
(function () {
  'use strict';
  const P = window.OpenPubParts;
  const LANGS = [[false, P.EN], [true, P.CY]], CY_LANG = 0x452, EN_LANG = 0x809;
  const two = (l) => l.map((x) => x.slice(0, 2));
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const flat = (paras) => (paras || []).map((p) => (p.runs || []).map((r) => (r.object ? '\uFFFC' : r.field ? '\uFFFC' : r.text || '')).join('')).join('\n');
  const bare = (t) => String(t).replace(/\u00AD/g, '').trim().toLowerCase().replace(/\.$/, '').replace(/^dydd /, '');

  // ---- reading
  /** Seven texts as the names of the days: { sunday (first), form, cy, upper }, or null. */
  function dayRow(texts) {
    const t = texts.map(bare);
    if (t.some((x) => !x || x.length > 12)) return null;
    for (const [cy, T] of LANGS) for (const [form, list] of [['long', T.long], ['short', T.short], ['one', T.one], ['two', two(T.long)]]) for (const sunday of [false, true]) {
      const want = sunday ? list : [...list.slice(1), list[0]];
      if (want.every((x, i) => x.toLowerCase() === t[i])) return { sunday, form, cy, upper: form !== 'one' && texts.every((x) => x === x.toUpperCase()) };
    }
    // ("Tues", "Thurs" and the like)
    for (const sunday of [false, true]) {
      const want = sunday ? P.EN.long : [...P.EN.long.slice(1), P.EN.long[0]];
      if (t.every((x, i) => x.length >= 3 && want[i].toLowerCase().startsWith(x))) return { sunday, form: 'short', cy: false, upper: texts.every((x) => x === x.toUpperCase()) };
    }
    return null;
  }
  const nameOf = (d, i, cy, form, upper) => {
    const T = cy ? P.CY : P.EN, n = form === 'two' ? T.long[d].slice(0, 2) : T[form][d];
    return upper ? n.toUpperCase() : n;
  };
  const numOf = (t) => { const m = /^\s*(\d{1,2})(?!\d)/.exec(t); return m && +m[1] >= 1 && +m[1] <= 31 ? +m[1] : 0; };
  /** Where the 1st stands (0-6), from the days found at their places; null when it isn't a month. */
  function leadOf(nums) {
    const votes = {};
    nums.forEach((d, i) => { if (d) { const l = i - d + 1; votes[l] = (votes[l] || 0) + 1; } });
    const best = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
    return best != null && +best >= 0 && +best < 7 && votes[best] >= 20 ? +best : null;
  }
  const MONTHS = LANGS.flatMap(([cy, T]) => T.months.flatMap((m, i) => [[m.toLowerCase(), i, cy, false], [m.slice(0, 3).toLowerCase(), i, cy, true]]));
  const MON = [...new Set(MONTHS.map((m) => m[0]))].sort((a, b) => b.length - a.length).join('|');
  const SHAPES = [
    [new RegExp(`^\\s*(${MON})\\.?[\\s,]+(\\d{4})\\s*$`, 'i'), 1, 2], [new RegExp(`^\\s*(\\d{4})[\\s,]+(${MON})\\s*$`, 'i'), 2, 1],
    [new RegExp(`^\\s*(${MON})\\s*$`, 'i'), 1, 0], [/^\s*(\d{4})\s*$/, 0, 1],
  ];
  /** Words that are a month and a year, or one of them: { month, year, cy, ... } with where each is. */
  function titleOf(text) {
    if (!text || text.length > 40) return null;
    for (const [re, m, y] of SHAPES) {
      const f = re.exec(text);
      if (!f) continue;
      const out = { month: null, year: null };
      if (m) {
        const word = f[m], hit = MONTHS.find((x) => x[0] === word.toLowerCase());
        const at = m === 1 ? text.indexOf(word) : text.lastIndexOf(word);
        Object.assign(out, { month: hit[1], cy: hit[2], short: hit[3] && word.length === 3, upper: word.length > 1 && word === word.toUpperCase(), lower: word === word.toLowerCase(), m0: at, m1: at + word.length });
      }
      if (y) { const at = y === 1 ? text.indexOf(f[y]) : text.lastIndexOf(f[y]); Object.assign(out, { year: +f[y], y0: at, y1: at + 4 }); }
      return out;
    }
    return null;
  }
  const words = (o) => (o.wordart ? String(o.wordart.text || '') : flat(o.paras));

  /** The months in a table: where the names of the days are and how many weeks are under them. */
  function inTable(shape) {
    const t = shape.table, out = [], grid = new Map();
    if (!t || t.cols.length < 7 || t.rows.length < 5) return out;
    for (const c of t.cells) if (c.r0 === c.r1 && c.c0 === c.c1) grid.set(c.r0 * 1000 + c.c0, c);
    const at = (r, c) => grid.get(r * 1000 + c), text = (c) => flat(c.paras);
    for (let r = 0; r < t.rows.length - 3; r++) for (let c = 0; c + 7 <= t.cols.length; c++) {
      const row = [0, 1, 2, 3, 4, 5, 6].map((i) => at(r, c + i));
      if (row.some((x) => !x)) continue;
      const names = dayRow(row.map(text));
      if (!names) continue;
      const weeks = [];
      for (let w = r + 1; w < t.rows.length && weeks.length < 6; w++) {
        const cells = [0, 1, 2, 3, 4, 5, 6].map((i) => at(w, c + i));
        if (cells.some((x) => !x)) break;
        if (!cells.some((x) => numOf(text(x))) && cells.some((x) => text(x).trim())) break;
        weeks.push(cells);
      }
      const nums = weeks.flat().map((x) => numOf(text(x))), lead = leadOf(nums);
      if (lead == null) continue;
      // its month, in the table above it: in one cell, or the month and the year in two
      const above = t.cells.filter((x) => x.r1 < r && x.c0 <= c + 6 && x.c1 >= c).sort((a, b) => b.r0 - a.r0);
      const said = above.map((o) => ({ owner: o, t: titleOf(text(o)) })).filter((x) => x.t);
      const m = said.find((x) => x.t.month != null), y = said.find((x) => x.t.year != null);
      out.push({ kind: 'table', shape, r, c, names, row, weeks, lead, days: Math.max(...nums), m: m || null, y: y || null });
      c += 6;
    }
    return out;
  }
  /** A month in the lines of a text box, with tabs between the days. */
  function inLines(shape) {
    const paras = shape.text && !shape.text.chain ? shape.text.paras : null;
    if (!paras || paras.length < 5 || paras.length > 12) return null;
    const cut = (p) => { const l = flat([p]).split('\t'); while (l.length < 7) l.push(''); return l; };
    const n = paras.findIndex((p) => { const l = cut(p); return l.length === 7 && dayRow(l); });
    if (n < 0 || n > 2) return null;
    const lines = paras.slice(n + 1).map(cut), nums = lines.flatMap((l) => l.slice(0, 7).map(numOf)), lead = leadOf(nums);
    if (lead == null) return null;
    const t = n ? titleOf(flat([paras[n - 1]])) : null, own = n ? { paras: [paras[n - 1]] } : null;
    return { kind: 'lines', shape, n, names: dayRow(cut(paras[n])), lead, days: Math.max(...nums), m: t && t.month != null ? { owner: own, t } : null, y: t && t.year != null ? { owner: own, t } : null };
  }
  const leaves = (list) => list.flatMap((s) => (s.kind === 'group' || (s.children && s.children.length) ? leaves(s.children || []) : [s]));
  const fits = (b, year, month) => { const w = P.weeks(year, month, b.names.sunday), l = w[0].findIndex((d) => d === 1); return l === b.lead && Math.max(...w[w.length - 1]) === b.days; };
  const gap = (a, b) => Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h));

  /**
   * The calendar `target` is (one of the page's `shapes`: the table, a group with it in, or the
   * month's name beside it): { months: [...], month, year, sunday, cy, count, yearOnly }, or null.
   */
  function read(shapes, target) {
    if (!target) return null;
    const all = leaves(shapes), mine = new Set(leaves([target]));
    const tables = all.filter((s) => s.table).map((s) => inTable(s)).filter((l) => l.length);
    const lines = all.map(inLines).filter(Boolean);
    // (the names of months and the years written by themselves, for calendars that don't hold them)
    const loose = all.filter((s) => (s.text && !s.text.chain) || s.wordart).map((s) => ({ shape: s, owner: s.wordart ? s : s.text })).map((x) => ({ ...x, t: titleOf(words(x.owner)) })).filter((x) => x.t);
    const whole = [...tables, ...(lines.length ? [lines] : [])];
    for (const blocks of whole) {
      for (const b of blocks) {
        if (b.m && b.y) continue;
        const near = (list) => list.sort((p, q) => gap(p.shape, b.shape) - gap(q.shape, b.shape))[0] || null;
        if (!b.m) {
          const both = loose.filter((x) => x.t.month != null && x.t.year != null);
          b.m = near(both.filter((x) => fits(b, x.t.year, x.t.month))) || near(both) || near(loose.filter((x) => x.t.month != null));
          if (b.m && b.m.t.year != null) b.y = b.m;
        }
        if (!b.y) b.y = near(loose.filter((x) => x.t.year != null && x.t.month == null));
      }
    }
    const blocks = whole.find((l) => l.some((b) => mine.has(b.shape))) || whole.find((l) => l.some((b) => [b.m, b.y].some((x) => x && x.shape && mine.has(x.shape))));
    if (!blocks) return null;
    // what month each is: as it says, or (nothing says it) the one nearest today with these days
    const now = new Date(), base = now.getFullYear() * 12 + now.getMonth();
    const guess = (b, month) => {
      for (let d = 0; d < 400; d++) for (const n of [base + d, base - d]) if ((month == null || n % 12 === month) && fits(b, Math.floor(n / 12), n % 12)) return n;
      return base;
    };
    for (const b of blocks) {
      const month = b.m ? b.m.t.month : null;
      b.when = month != null && b.y ? b.y.t.year * 12 + month : guess(b, month);
    }
    blocks.sort((a, b) => a.when - b.when);
    const f = blocks[0];
    return {
      blocks, count: blocks.length, month: f.when % 12, year: Math.floor(f.when / 12), sunday: f.names.sunday, cy: f.m ? !!f.m.t.cy : f.names.cy,
      // (twelve months under one year: they go from January)
      yearOnly: blocks.length > 1 && blocks.every((b) => !b.y || !b.m || b.y.owner !== b.m.owner), named: !!f.m, shape: f.shape,
    };
  }

  // ---- writing
  /** Puts `str` in the place of characters a-b of the text, in the look of what was there. */
  function put(owner, a, b, str, lang) {
    if (owner.wordart) { const t = String(owner.wordart.text || ''); owner.wordart.text = t.slice(0, a) + str + t.slice(b); return; }
    let pos = 0, done = false;
    for (const p of owner.paras) {
      for (const r of p.runs) {
        const n = r.object || r.field ? 1 : (r.text || '').length, s = Math.max(a, pos), e = Math.min(b, pos + n);
        if (s < e && !r.object && !r.field) {
          r.text = r.text.slice(0, s - pos) + (done ? '' : str) + r.text.slice(e - pos);
          if (!done && lang) r.lang = lang;
          done = true;
        }
        pos += n;
      }
      pos++;
    }
  }
  /** A paragraph like `p` that says `text`. */
  function say(p, text, lang) {
    const q = clone(p || { runs: [] }), r = clone((q.runs || []).find((x) => !x.object && !x.field) || {});
    delete r.object; delete r.field;
    r.text = text;
    if (lang) r.lang = lang;
    q.runs = [r];
    return q;
  }
  const kept = (c) => ({ para: c.paras[0], fill: c.fill, valign: c.valign, margins: c.margins });
  const same = (list) => { // the look most of them have (one day coloured by hand isn't the rule)
    const n = new Map();
    for (const c of list) { const k = JSON.stringify([c.fill || null, ((c.paras[0] || {}).runs || [])[0] ? { ...c.paras[0].runs[0], text: '' } : null]); n.set(k, [...(n.get(k) || []), c]); }
    return [...n.values()].sort((a, b) => b.length - a.length)[0][0];
  };
  /** Changes one month of a table; the words typed in its days are given back. */
  function fillTable(b, year, month, o, alone) {
    const t = b.shape.table, was = b.names.sunday, wd = (c, sunday) => (sunday ? c : (c + 1) % 7), notes = [];
    const weeks = P.weeks(year, month, o.sunday), text = (c) => flat(c.paras);
    const byDay = [], blank = [], any = [];
    for (let c = 0; c < 7; c++) {
      const list = b.weeks.map((w) => w[c]), num = list.filter((x) => numOf(text(x))), none = list.filter((x) => !text(x).trim());
      byDay[wd(c, was)] = clone(kept(same(num.length ? num : list)));
      if (none.length) { blank[wd(c, was)] = clone(kept(none[0])); any.push([wd(c, was), blank[wd(c, was)]]); }
      for (const x of list) { const more = text(x).replace(/^\s*\d{1,2}(\/\d{1,2})?(?!\d)/, '').trim(); if (more) notes.push(more); }
    }
    const names = b.row.map((x) => clone(kept(x)));
    // (0.4.22) rows in bands of colour, as the table styles have: the colours go by week, not by day
    // (the first column can have a colour of its own)
    const fills = b.weeks.map((w) => w.map((x) => clone(x.fill || null))), lines = fills.map((w) => new Set(w.slice(1).map((x) => JSON.stringify(x))));
    // (every other week; one week coloured by hand is no band)
    const key = lines.map((w) => [...w][0]), bands = fills.length > 3 && lines.every((w) => w.size === 1) && key[0] !== key[1] && key.every((k, r) => k === key[r % 2]), had = b.weeks.length;
    // the weeks: one more or fewer keeps the table's height (the middle ones, so its edges stay)
    const spare = b.weeks.some((w) => !w.some((x) => text(x).trim()));
    if (alone && !spare && weeks.length !== b.weeks.length) {
      const rows = t.rows.slice(b.r + 1, b.r + 1 + b.weeks.length), all = rows.reduce((x, y) => x + y, 0);
      while (b.weeks.length < weeks.length) {
        const at = b.r + 2, like = t.cells.filter((c) => c.r0 <= at && c.r1 >= at);
        t.rows.splice(at, 0, t.rows[at]);
        for (const c of t.cells) if (c.r0 > at) { c.r0++; c.r1++; } else if (c.r1 > at || (c.r0 < at && c.r1 === at)) c.r1++;
        const added = like.filter((c) => c.r0 === at && c.r1 === at).map((c) => { const n = clone(c); n.r0 = n.r1 = at + 1; return n; });
        t.cells.push(...added);
        b.weeks.splice(2, 0, [0, 1, 2, 3, 4, 5, 6].map((i) => added.find((c) => c.c0 === b.c + i)));
      }
      while (b.weeks.length > weeks.length) {
        const at = b.r + 2;
        t.cells = t.cells.filter((c) => !(c.r0 === at && c.r1 === at));
        for (const c of t.cells) { if (c.r0 > at) c.r0--; if (c.r1 >= at) c.r1--; }
        t.rows.splice(at, 1);
        b.weeks.splice(1, 1);
      }
      for (let i = 0; i < weeks.length; i++) t.rows[b.r + 1 + i] = all / weeks.length;
      t.cells.sort((x, y) => x.r0 - y.r0 || x.c0 - y.c0);
    }
    const lang = o.cy !== b.names.cy ? (o.cy ? CY_LANG : EN_LANG) : 0;
    if (lang || o.sunday !== was) b.row.forEach((x, c) => {
      const d = wd(c, o.sunday), k = names[was === o.sunday ? c : [0, 1, 2, 3, 4, 5, 6].find((i) => wd(i, was) === d)];
      x.paras = [say(k.para, nameOf(d, c, o.cy, b.names.form, b.names.upper), lang)];
      if (k.fill) x.fill = clone(k.fill); else delete x.fill;
    });
    b.weeks.forEach((row, r) => row.forEach((x, c) => {
      let d = (weeks[r] || [])[c] || 0, s = d ? String(d) : '';
      // (no room for the last week: it shares the days above it, as printed calendars do)
      if (d && r === b.weeks.length - 1 && weeks[r + 1] && weeks[r + 1][c]) s += '/' + weeks[r + 1][c];
      const day = wd(c, o.sunday), num = byDay[day];
      const usual = !any.length || any.some(([w, k]) => JSON.stringify(k.fill) === JSON.stringify(byDay[w].fill));
      const k = d ? num : blank[day] || { ...num, fill: usual ? num.fill : any[0][1].fill };
      x.paras = [say((d ? k : num).para, s, lang)];
      x.valign = k.valign; x.margins = clone(k.margins);
      const f = !bands ? k.fill : b.weeks.length === had ? fills[r][c] : fills[r % 2][c];
      if (f) x.fill = clone(f); else delete x.fill;
    }));
    return notes;
  }
  function fillLines(b, year, month, o) {
    const paras = b.shape.text.paras, weeks = P.weeks(year, month, o.sunday), wd = (c) => (o.sunday ? c : (c + 1) % 7);
    const lang = o.cy !== b.names.cy ? (o.cy ? CY_LANG : EN_LANG) : 0, old = paras.slice(b.n + 1);
    if (lang || o.sunday !== b.names.sunday) paras[b.n] = say(paras[b.n], [0, 1, 2, 3, 4, 5, 6].map((c) => nameOf(wd(c), c, o.cy, b.names.form, b.names.upper)).join('\t'), lang);
    // (never fewer lines: Publisher keeps a blank one for a sixth week)
    const rows = weeks.slice();
    while (rows.length < old.length) rows.push([]);
    paras.splice(b.n + 1, old.length, ...rows.map((w, i) => say(old[Math.min(i, old.length - 1)], w.map((d) => (d ? String(d) : '')).join('\t').replace(/\t+$/, ''), lang)));
  }
  /**
   * Makes the calendar one of another month: `o` { year, month, sunday, cy }. Gives { notes: the
   * words that were typed in its days, which go with them }.
   */
  function change(cal, o) {
    const want = { year: cal.year, month: cal.month, sunday: cal.sunday, cy: cal.cy, ...o }, notes = [];
    if (cal.yearOnly) want.month = 0;
    const first = want.year * 12 + want.month, wrote = new Set();
    cal.blocks.forEach((b, i) => {
      const n = first + i, year = Math.floor(n / 12), month = n % 12, alone = b.kind === 'table' && cal.blocks.filter((x) => x.shape === b.shape).length === 1;
      if (b.kind === 'table') notes.push(...fillTable(b, year, month, want, alone)); else fillLines(b, year, month, want);
      const lang = b.m && !!b.m.t.cy !== want.cy ? (want.cy ? CY_LANG : EN_LANG) : 0;
      const jobs = [];
      if (b.m) {
        const t = b.m.t, T = want.cy ? P.CY : P.EN;
        let s = T.months[month];
        if (t.short) s = s.slice(0, 3);
        jobs.push([b.m.owner, t.m0, t.m1, t.upper ? s.toUpperCase() : t.lower ? s.toLowerCase() : s]);
      }
      if (b.y && !(wrote.has(b.y.owner))) { wrote.add(b.y.owner); jobs.push([b.y.owner, b.y.t.y0, b.y.t.y1, String(year)]); }
      // (from the back, so that the places in front stay right)
      for (const [owner, a, e, s] of jobs.sort((p, q) => q[1] - p[1])) put(owner, a, e, s, lang);
    });
    return { notes };
  }
  window.OpenPubCalendar = { read, change, titleOf, dayRow };
})();
