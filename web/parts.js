// Ready-made page parts (0.3.82): Publisher's Building Blocks - page parts, calendars, borders
// and accents, adverts. Each part is made of ordinary shapes, text boxes and tables with the
// builders of designs.js, in the colours chosen in the menu; app.js puts it on the page as one
// group (a calendar as one table), so that everything in it can be changed afterwards.
//   make(k, C, o)  gives the shapes. k: the builders; C: { d, m, p } dark, middle and pale;
//                  o: { cw, ch: the room between the margins, W, H, ml, mt: page and margins,
//                       month, year, sunday, cy } - all as if the page were about A4 (see `build`)
//   on: 'page'     placed where it was made (a border round the page), not where the user looks
//   on: 'foot'     at the foot of the page, between the margins
//   wrap: 'none'   text beneath runs on under it (the others push text aside, as in Publisher)
(function () {
  'use strict';
  const D = window.OpenPubDesigns;
  const COLORS = [
    ['Blue', '#1f4e79', '#2f7fc1', '#e3edf6'], ['Teal', '#0f6e5f', '#1f9d88', '#e0f1ed'], ['Green', '#2c6b2f', '#4c9a4f', '#e6f2e4'], ['Purple', '#4b2e83', '#7a55c0', '#ece6f7'],
    ['Red', '#9b1c1c', '#d0453a', '#fbe7e4'], ['Orange', '#9a4a0a', '#e07b1f', '#fdeedd'], ['Pink', '#97195a', '#d8468f', '#fbe5f0'], ['Black', '#2b2b2b', '#7a7a7a', '#eeeeee'],
  ].map(([name, d, m, p]) => ({ name, d, m, p }));

  const EN = { months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], long: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], short: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], one: ['S', 'M', 'T', 'W', 'T', 'F', 'S'] };
  const CY = { months: ['Ionawr', 'Chwefror', 'Mawrth', 'Ebrill', 'Mai', 'Mehefin', 'Gorffennaf', 'Awst', 'Medi', 'Hydref', 'Tachwedd', 'Rhagfyr'], long: ['Sul', 'Llun', 'Mawrth', 'Mercher', 'Iau', 'Gwener', 'Sadwrn'], short: ['Sul', 'Llun', 'Maw', 'Mer', 'Iau', 'Gwe', 'Sad'], one: ['S', 'Ll', 'M', 'M', 'I', 'G', 'S'] };

  /** The weeks of a month: lists of seven day numbers (0: not in the month). */
  function weeks(year, month, sunday) {
    const first = new Date(2000, 0, 1);
    first.setFullYear(year, month, 1);
    const last = new Date(first);
    last.setFullYear(year, month + 1, 0);
    const lead = (first.getDay() + (sunday ? 0 : 6)) % 7, n = last.getDate(), out = [];
    for (let i = 0; i < Math.ceil((lead + n) / 7) * 7; i++) {
      if (i % 7 === 0) out.push([]);
      const d = i - lead + 1;
      out[out.length - 1].push(d >= 1 && d <= n ? d : 0);
    }
    return out;
  }
  const dayNames = (list, sunday) => (sunday ? list : [...list.slice(1), list[0]]);
  const weekend = (c, sunday) => (sunday ? c === 0 || c === 6 : c >= 5);

  /** A calendar as one table: the month, the days of the week, the weeks. */
  function month(k, C, o, w, h, st) {
    const T = o.cy ? CY : EN, L = o.cy ? { lang: 0x452 } : {}, rows = weeks(o.year, o.month, o.sunday);
    const headH = st.headH, dayH = st.dayH, cw = w / 7, rh = (h - headH - dayH) / rows.length;
    const none = [null, null, null, null], line = st.line ? { color: st.line, width: st.lineW || 0.75 } : null, all = () => [0, 1, 2, 3].map(() => (line ? { ...line } : null));
    const cell = (r0, r1, c0, c1, t, look, borders, fill, more) => ({ r0, r1, c0, c1, margins: [3, 1, 3, 1], valign: 'middle', borders, ...(fill ? { fill: { color: fill, opacity: 1 } } : {}), paras: k.text(0, 0, 1, 1, t, { ...L, spacing: 1, ...look }).text.paras, ...more });
    const cells = [cell(0, 0, 0, 6, T.months[o.month] + ' ' + o.year, { size: st.head, bold: true, font: st.font, color: st.headC, align: st.headAlign || 'center' }, st.line && st.headFill ? all() : none.slice(), st.headFill)];
    dayNames(T[st.days], o.sunday).forEach((n, c) => cells.push(cell(1, 1, c, c, n, { size: st.day, bold: true, color: st.dayC, align: st.room ? 'left' : 'center', ...(st.room ? {} : {}) }, st.line ? all() : [null, null, null, st.rule ? { color: st.rule, width: 1.25 } : null], st.dayFill)));
    rows.forEach((row, r) => row.forEach((d, c) => cells.push(cell(r + 2, r + 2, c, c, d ? String(d) : '', { size: st.num, bold: !!st.bold, color: weekend(c, o.sunday) && st.weekC ? st.weekC : k.INK, align: st.room ? 'left' : 'center' },
      st.line ? all() : r === 0 && st.rule ? [null, { color: st.rule, width: 1.25 }, null, null] : none.slice(), st.weekFill && weekend(c, o.sunday) ? st.weekFill : st.fill, st.room ? { valign: 'top', margins: [5, 3, 3, 2] } : {}))));
    return [{ seq: 1, kind: 'table', shape_type: 201, x: 0, y: 0, w, h, table: { cols: Array(7).fill(cw), rows: [headH, dayH, ...Array(rows.length).fill(rh)], cells } }];
  }
  /** Twelve months from the chosen one, three across: one table too, with empty strips between. */
  function year(k, C, o, w, h) {
    const T = o.cy ? CY : EN, L = o.cy ? { lang: 0x452 } : {};
    const gapW = 16, gapH = 12, cw = (w - 2 * gapW) / 21, rh = (h - 3 * gapH) / 32;
    const cols = [], rows = [], cells = [], none = () => [null, null, null, null];
    for (let i = 0; i < 3; i++) { if (i) cols.push(gapW); for (let c = 0; c < 7; c++) cols.push(cw); }
    for (let i = 0; i < 4; i++) { if (i) rows.push(gapH); for (let r = 0; r < 8; r++) rows.push(rh); }
    const put = (r0, r1, c0, c1, t, look, fill, borders) => cells.push({ r0, r1, c0, c1, margins: [0, 0, 0, 0], valign: 'middle', borders: borders || none(), ...(fill ? { fill: { color: fill, opacity: 1 } } : {}), paras: k.text(0, 0, 1, 1, t, { ...L, spacing: 1, align: 'center', ...look }).text.paras });
    const size = Math.max(5, Math.min(11, rh * 0.62));
    for (let i = 0; i < 12; i++) {
      const m = (o.month + i) % 12, y = o.year + Math.floor((o.month + i) / 12), R = Math.floor(i / 3) * 9, K = (i % 3) * 8, ws = weeks(y, m, o.sunday);
      put(R, R, K, K + 6, T.months[m] + ' ' + y, { size: size + 1.5, bold: true, color: '#ffffff' }, C.d);
      dayNames(T.one, o.sunday).forEach((n, c) => put(R + 1, R + 1, K + c, K + c, n, { size: size - 0.5, bold: true, color: C.d }, C.p));
      for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) { const d = (ws[r] || [])[c]; put(R + 2 + r, R + 2 + r, K + c, K + c, d ? String(d) : '', { size, color: weekend(c, o.sunday) ? C.d : k.INK, bold: weekend(c, o.sunday) }); }
      if (i % 3 < 2) put(R, R + 7, K + 7, K + 7, '', { size: 5 });
    }
    for (let i = 1; i < 4; i++) put(i * 9 - 1, i * 9 - 1, 0, 22, '', { size: 5 });
    cells.sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0);
    return [{ seq: 1, kind: 'table', shape_type: 201, x: 0, y: 0, w, h, table: { cols, rows, cells } }];
  }

  const bullets = (list, o) => list.map((t) => [t, { bullet: true, after: 4, ...o }]);
  const G = 'Georgia';
  /** Lines along the four edges of a box, nothing in the middle. */
  const frame = (k, x, y, w, h, color, width, type, dash, more) => k.shape(type || 1, x, y, w, h, null, { color, width, ...(dash || {}) }, more);

  const MENUS = {
    page: { title: 'Page parts', groups: [
      ['Headings', [
        { id: 'h-band', name: 'Band', make: (k, C, o) => [k.rect(0, 0, o.cw, 78, C.d), k.text(14, 8, o.cw - 28, 40, 'Heading', { size: 28, bold: true, font: G, color: '#ffffff', spacing: 1 }), k.text(14, 47, o.cw - 28, 24, 'A line that says a little more', { size: 14, color: '#ffffff' })] },
        { id: 'h-rule', name: 'Line below', make: (k, C, o) => [k.text(0, 0, o.cw, 42, 'Heading', { size: 30, bold: true, font: G, color: C.d, spacing: 1 }), k.text(0, 41, o.cw, 24, 'A line that says a little more', { size: 14, italic: true, color: k.GREY }), k.rect(0, 68, o.cw, 4, C.m)] },
        { id: 'h-block', name: 'Colour block', make: (k, C, o) => [k.box(1, 0, 0, 70, 70, C.m, null, '1', { size: 40, bold: true, color: '#ffffff', margins: [0, 0, 0, 0] }), k.rect(70, 0, o.cw - 70, 70, C.p), k.text(82, 8, o.cw - 94, 36, 'Heading', { size: 25, bold: true, color: C.d, spacing: 1 }), k.text(82, 41, o.cw - 94, 24, 'A line that says a little more', { size: 13 })] },
        { id: 'h-centre', name: 'Centred', make: (k, C, o) => [k.rule(0, 24, o.cw / 2 - 110, C.m, 2), k.rule(o.cw / 2 + 110, 24, o.cw / 2 - 110, C.m, 2), k.text(o.cw / 2 - 108, 3, 216, 42, 'Heading', { size: 28, bold: true, font: G, color: C.d, align: 'center', spacing: 1 })] },
      ]],
      ['Quotations', [
        { id: 'q-lines', name: 'Between lines', make: (k, C) => [k.rect(0, 0, 200, 4, C.m), k.text(0, 10, 200, 92, 'Put a short, striking sentence from the text here.', { size: 18, italic: true, font: G, color: C.d, align: 'center', valign: 'middle' }), k.rect(0, 108, 200, 4, C.m)] },
        { id: 'q-mark', name: 'Quotation mark', make: (k, C) => [k.text(0, 0, 60, 72, '“', { size: 76, bold: true, font: G, color: C.m, spacing: 1, margins: [2, 0, 0, 0] }), k.text(48, 14, 172, 76, 'Put what somebody said here.', { size: 18, font: G, color: C.d }), k.text(48, 92, 172, 24, '– Name', { size: 13, italic: true, color: k.GREY })] },
        { id: 'q-box', name: 'Box', make: (k, C) => [k.rect(0, 0, 200, 112, C.p), k.rect(0, 0, 8, 112, C.m), k.text(14, 6, 180, 100, ['Put a short, striking sentence from the text here.', ['– Name', { size: 12, italic: false, color: k.GREY }]], { size: 16, italic: true, color: C.d, valign: 'middle', after: 4 })] },
      ]],
      ['Sidebars', [
        { id: 's-band', name: 'Did you know?', make: (k, C) => [k.rect(0, 0, 186, 250, C.p), k.box(1, 0, 0, 186, 36, C.d, null, 'Did you know?', { size: 17, bold: true, color: '#ffffff' }), k.text(8, 44, 170, 198, bullets(['Put a short fact here.', 'Put another one here. One or two lines are plenty.', 'And one more to finish.']), { size: 13 })] },
        { id: 's-line', name: 'Outline', make: (k, C) => [k.shape(2, 0, 0, 186, 250, '#ffffff', { color: C.m, width: 2 }, { adjust: [1500] }), k.text(12, 10, 162, 30, 'Key points', { size: 18, bold: true, font: G, color: C.d }), k.rule(14, 42, 158, C.m, 1), k.text(12, 48, 162, 190, bullets(['The first thing to remember', 'The second thing to remember', 'The third thing to remember']), { size: 13 })] },
        { id: 's-solid', name: 'Solid', make: (k, C) => [k.rect(0, 0, 186, 250, C.d), k.text(12, 12, 162, 34, 'Find out more', { size: 19, bold: true, font: G, color: '#ffffff' }), k.text(12, 48, 162, 190, ['Say where people can read more, or whom to ask.', 'www.example.org', 'Room 12, at lunchtime'], { size: 13, color: '#ffffff', after: 8 })] },
      ]],
      ['Lists and boxes', [
        { id: 'c-dots', name: 'In this issue', make: (k, C) => [k.rect(0, 0, 230, 34, C.d), k.text(8, 3, 214, 28, 'In this issue', { size: 16, bold: true, color: '#ffffff', valign: 'middle' }), k.text(4, 40, 222, 104, ['Name of the first story\t1', 'Name of the second story\t2', 'Name of the third story\t3', 'Dates for your diary\t4'], { size: 13, after: 5, tabs: [{ pos: 202, align: 'right', leader: '.' }] })] },
        { id: 'c-three', name: 'Three boxes', make: (k, C, o) => k.each(3, (i) => { const g = 14, w = (o.cw - 2 * g) / 3, x = i * (w + g), c = [C.d, C.m, C.d][i]; return [k.rect(x, 0, w, 136, C.p), k.rect(x, 0, w, 6, c), k.text(x + 6, 12, w - 12, 28, ['First', 'Second', 'Third'][i] + ' point', { size: 17, bold: true, color: C.d }), k.text(x + 6, 40, w - 12, 90, 'Say what it is and why it matters, in a sentence or two.', { size: 13 })]; }) },
        { id: 'c-pic', name: 'Picture and caption', make: (k, C) => [Object.assign(k.rect(0, 0, 240, 200, '#ffffff', { color: C.m, width: 1.5 }), { role: 'caption' }), k.picture(9, 9, 222, 146, C.p), Object.assign(k.text(9, 160, 222, 34, 'Say what the picture shows', { size: 13, italic: true, align: 'center', valign: 'middle' }), { role: 'caption' })] },
      ]],
    ] },
    calendar: { title: 'Calendar', dates: true, groups: [
      ['Small', [
        { id: 'k-plain', name: 'Plain', make: (k, C, o) => month(k, C, o, 196, 160, { headH: 28, dayH: 18, head: 15, font: 'Cambria', headC: C.d, days: 'one', day: 10.5, dayC: C.d, num: 11, rule: C.m }) },
        { id: 'k-band', name: 'Band', make: (k, C, o) => month(k, C, o, 210, 172, { headH: 30, dayH: 20, head: 15, headC: '#ffffff', headFill: C.d, days: 'short', day: 9.5, dayC: C.d, dayFill: C.p, num: 11.5, weekC: C.d, bold: true, fill: '#ffffff' }) },
        { id: 'k-grid', name: 'Grid', make: (k, C, o) => month(k, C, o, 210, 172, { headH: 30, dayH: 20, head: 15, headC: C.d, headFill: C.p, days: 'short', day: 9.5, dayC: '#ffffff', dayFill: C.d, num: 11.5, line: C.m, weekFill: C.p, fill: '#ffffff' }) },
      ]],
      ['Room to write in', [
        { id: 'k-write', name: 'Lines', make: (k, C, o) => month(k, C, o, o.cw, Math.min(o.ch, o.cw * 0.78), { headH: 50, dayH: 24, head: 30, font: 'Cambria', headC: C.d, days: 'long', day: 11, dayC: C.d, num: 13, line: C.m, room: true, bold: true, weekC: C.d }) },
        { id: 'k-bold', name: 'Colour', make: (k, C, o) => month(k, C, o, o.cw, Math.min(o.ch, o.cw * 0.78), { headH: 54, dayH: 26, head: 30, headC: '#ffffff', headFill: C.d, days: 'long', day: 11, dayC: '#ffffff', dayFill: C.d, num: 14, line: '#b8b3a8', room: true, bold: true, weekFill: C.p, weekC: C.d, fill: '#ffffff' }) },
      ]],
      ['Twelve months', [
        { id: 'k-year', name: 'From this month', make: (k, C, o) => year(k, C, o, o.cw, Math.min(o.ch, o.cw * 1.3)) },
      ]],
    ] },
    border: { title: 'Borders and accents', groups: [
      ['Round the page', [
        { id: 'b-double', name: 'Thick and thin', on: 'page', wrap: 'none', make: (k, C, o) => [frame(k, 20, 20, o.W - 40, o.H - 40, C.d, 5), frame(k, 28, 28, o.W - 56, o.H - 56, C.m, 1.25)] },
        { id: 'b-round', name: 'Rounded', on: 'page', wrap: 'none', make: (k, C, o) => [frame(k, 20, 20, o.W - 40, o.H - 40, C.m, 6, 2, null, { adjust: [1100] })] },
        { id: 'b-dash', name: 'Dashes', on: 'page', wrap: 'none', make: (k, C, o) => [frame(k, 20, 20, o.W - 40, o.H - 40, C.d, 3, 1, { dash: 1 })] },
        { id: 'b-corner', name: 'Corners', on: 'page', wrap: 'none', make: (k, C, o) => { const a = 18, L = 86, t = 7; return [[a, a, 0, 0], [o.W - a, a, 1, 0], [a, o.H - a, 0, 1], [o.W - a, o.H - a, 1, 1]].flatMap(([x, y, r, b]) => [k.rect(r ? x - L : x, b ? y - t : y, L, t, C.d), k.rect(r ? x - t : x, b ? y - L : y, t, L, C.d), k.rect(r ? x - L * 0.55 - 12 : x + 12, b ? y - 15 : y + 12, L * 0.55, 3, C.m), k.rect(r ? x - 15 : x + 12, b ? y - L * 0.55 - 12 : y + 12, 3, L * 0.55, C.m)]); } },
        { id: 'b-stars', name: 'Stars', on: 'page', wrap: 'none', make: (k, C, o) => {
          const s = 16, a = 16, nx = Math.max(2, Math.round((o.W - 2 * a - s) / 34)), ny = Math.max(2, Math.round((o.H - 2 * a - s) / 34)), dx = (o.W - 2 * a - s) / nx, dy = (o.H - 2 * a - s) / ny, at = [];
          for (let i = 0; i <= nx; i++) at.push([i, 0], [i, ny]);
          for (let j = 1; j < ny; j++) at.push([0, j], [nx, j]);
          return at.map(([i, j]) => k.shape(12, a + i * dx, a + j * dy, s, s, (i + j) % 2 ? C.m : C.d));
        } },
      ]],
      ['Bars', [
        { id: 'l-double', name: 'Thick and thin', make: (k, C, o) => [k.rect(0, 0, o.cw, 5, C.d), k.rect(0, 8, o.cw, 1.5, C.m)] },
        { id: 'l-diamond', name: 'Diamond', make: (k, C, o) => [k.rule(0, 8, o.cw / 2 - 16, C.m, 1.5), k.shape(4, o.cw / 2 - 8, 0, 16, 16, C.d), k.rule(o.cw / 2 + 16, 8, o.cw / 2 - 16, C.m, 1.5)] },
        { id: 'l-dots', name: 'Dots', make: (k, C, o) => { const n = Math.max(3, Math.round(o.cw / 20)), g = (o.cw - 7) / (n - 1); return k.each(n, (i) => k.shape(3, i * g, 0, 7, 7, i % 2 ? C.m : C.d)); } },
        { id: 'l-blocks', name: 'Blocks', make: (k, C, o) => k.each(12, (i) => k.rect(i * o.cw / 12, 0, o.cw / 12, 12, [C.d, C.m, C.p][i % 3])) },
      ]],
      ['Accents', [
        { id: 'a-corner', name: 'Corner', on: 'page', wrap: 'none', make: (k, C, o) => [k.shape(6, 0, o.H - 170, 170, 170, C.m), k.shape(6, 0, o.H - 120, 120, 120, C.d)] },
        { id: 'a-side', name: 'Side strip', on: 'page', wrap: 'none', make: (k, C, o) => [k.rect(0, 0, 20, o.H, C.d), k.rect(20, 0, 7, o.H, C.m)] },
        { id: 'a-circles', name: 'Circles', wrap: 'none', make: (k, C) => [k.shape(3, 0, 26, 84, 84, { color: C.m, opacity: 0.55 }), k.shape(3, 58, 0, 62, 62, { color: C.d, opacity: 0.6 }), k.shape(3, 72, 58, 44, 44, { color: C.p, opacity: 1 }, { color: C.m, width: 2 })] },
        { id: 'a-stars', name: 'Row of stars', make: (k, C) => k.each(5, (i) => k.shape(12, i * 34, [10, 4, 0, 4, 10][i], 28, 28, i % 2 ? C.m : C.d)) },
      ]],
    ] },
    advert: { title: 'Adverts and slips', groups: [
      ['Catch the eye', [
        { id: 'v-burst', name: 'Starburst', make: (k, C) => [k.box(59, 0, 0, 170, 170, C.d, null, [['Free', { size: 27, after: 0 }], ['entry!', { size: 20 }]], { bold: true, color: '#ffffff', spacing: 1, margins: [0, 0, 0, 0] })] },
        { id: 'v-price', name: 'Price spot', make: (k, C) => [k.shape(3, 0, 0, 120, 120, C.m), k.box(3, 6, 6, 108, 108, C.d, { color: '#ffffff', width: 2 }, [['Only', { size: 14 }], ['£2.50', { size: 27, bold: true }]], { color: '#ffffff', spacing: 1, margins: [0, 0, 0, 0] })] },
        { id: 'v-arrow', name: 'This way', make: (k, C) => [k.box(13, 0, 0, 230, 100, C.d, null, 'This way', { size: 24, bold: true, color: '#ffffff', margins: [6, 0, 16, 0] })] },
        { id: 'v-event', name: 'Date box', make: (k, C) => [k.rect(0, 0, 260, 92, C.p), k.box(1, 0, 0, 84, 92, C.d, null, [['12', { size: 36, bold: true }], ['March', { size: 15 }]], { color: '#ffffff', spacing: 1, margins: [0, 0, 0, 0] }), k.text(92, 6, 162, 80, [['Name of the event', { size: 17, bold: true, color: C.d, after: 3 }], 'Time and place'], { size: 13, valign: 'middle' })] },
      ]],
      ['To cut off or fill in', [
        { id: 'v-coupon', name: 'Coupon', make: (k, C) => [k.rect(0, 0, 270, 126, '#ffffff', { color: C.d, width: 2.25, dash: 1 }), k.text(10, 8, 250, 50, 'Half price', { size: 32, bold: true, color: C.d, align: 'center', spacing: 1 }), k.text(10, 57, 250, 26, 'Say what the coupon is for', { size: 14, align: 'center' }), k.text(10, 94, 250, 24, 'Use it before: date', { size: 11, color: k.GREY, align: 'center' })] },
        { id: 'v-tear', name: 'Tear-off strips', on: 'foot', make: (k, C, o) => { const n = 10, w = o.cw / n, h = 118; return k.each(n, (i) => [k.rect(i * w, 0, w, h, '#ffffff', { color: C.m, width: 0.75, dash: 1 }), { ...k.text(i * w + w / 2 - h / 2 + 3, h / 2 - w / 2 + 3, h - 6, w - 6, [['What it is about', { bold: true, color: C.d }], 'Phone or e-mail'], { size: 11, align: 'center', valign: 'middle', spacing: 1, margins: [1, 1, 1, 1] }), rotation: 270 }]); } },
        { id: 'v-reply', name: 'Reply slip', on: 'foot', make: (k, C, o) => { const w = o.cw, f = (x, y, t, a, b) => [k.text(x, y - 22, a, 24, t, { size: 13, valign: 'bottom', margins: [2, 0, 0, 1] }), k.rule(x + a, y, b - a, k.GREY, 0.75)]; return [k.text(0, 0, 26, 20, '✂', { size: 14, font: 'Segoe UI Symbol', color: k.GREY, margins: [0, 0, 0, 0] }), k.rule(26, 10, w - 26, k.GREY, 1, 1), k.text(0, 22, w, 32, 'Reply slip', { size: 19, bold: true, color: C.d }), k.text(0, 53, w, 24, 'Please return this to the school office by: date', { size: 13 }), ...f(0, 108, 'Name:', 50, w * 0.6 - 10), ...f(w * 0.6, 108, 'Class:', 48, w * 0.4), ...f(0, 142, 'Signed:', 56, w * 0.6 - 10), ...f(w * 0.6, 142, 'Date:', 42, w * 0.4)]; } },
        { id: 'v-contact', name: 'Contact box', make: (k, C) => [k.box(2, 0, 0, 240, 108, C.p, { color: C.m, width: 1.75 }, [['Get in touch', { size: 17, bold: true, color: C.d, after: 4 }], 'Name', 'Phone number', 'E-mail address'], { size: 13 })] },
      ]],
    ] },
  };
  const FIXED = ['Name:', 'Class:', 'Signed:', 'Date:', 'Reply slip', 'Did you know?', 'Key points', 'Find out more', 'In this issue', 'Get in touch', 'Dates for your diary', 'This way'];

  const each = (fn) => { for (const m of Object.values(MENUS)) for (const [, list] of m.groups) for (const p of list) fn(p, m); };
  const find = (id) => { let r = null; each((p) => { if (p.id === id) r = p; }); return r; };

  /** Everything of a list of shapes `z` times the size, words and lines too. */
  function scale(list, z) {
    for (const s of list) {
      for (const key of ['x', 'y', 'w', 'h']) s[key] *= z;
      if (s.line) s.line.width *= z;
      const flow = (o) => { if (o.margins) o.margins = o.margins.map((v) => v * z); for (const p of o.paras) { for (const key of ['left', 'right', 'first', 'before', 'after']) if (p[key]) p[key] *= z; for (const t of p.tabs || []) t.pos *= z; for (const r of p.runs) r.size = Math.max(4, Math.round(r.size * z * 2) / 2); } };
      if (s.text) flow(s.text);
      if (s.table) { s.table.cols = s.table.cols.map((v) => v * z); s.table.rows = s.table.rows.map((v) => v * z); for (const c of s.table.cells) { flow(c); for (const b of c.borders) if (b) b.width *= z; } }
    }
    return list;
  }
  /**
   * A part for a page: { shapes, page: placed where it is }. `pg`: the page's { W, H, left, top,
   * right, bottom }; `o`: { color: which of COLORS (or `palette`, one like them), month, year, sunday, cy }. The parts are drawn for a page of
   * about A4, and made bigger or smaller for a poster or a card.
   */
  function build(id, pg, o) {
    const part = find(id);
    if (!part) return null;
    let z = Math.max(0.3, Math.min(4, Math.min(pg.W, pg.H) / 595));
    if (z > 0.8 && z < 1.25) z = 1;
    const cw = Math.max(120, (pg.W - pg.left - pg.right) / z), ch = Math.max(120, (pg.H - pg.top - pg.bottom) / z);
    const shapes = part.make(D.kit(pg.W / z, pg.H / z), o.palette || COLORS[o.color] || COLORS[0], { ...o, W: pg.W / z, H: pg.H / z, cw, ch });
    return { part, shapes: scale(shapes, z), page: part.on === 'page', foot: part.on === 'foot', wrap: part.wrap };
  }
  window.OpenPubParts = { MENUS, COLORS, EN, CY, build, find, each, weeks, fixed: new Set(FIXED) };
})();
