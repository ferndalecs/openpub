// More ready-made designs for File > New (0.3.76), beside the first seven in app.js (TEMPLATES).
// Each says its name, group and page size, and `pages(k)` gives its pages as lists of shapes,
// made with the small set of builders below. Words a user is meant to replace are ordinary
// text; words that belong to the design (days of the week, "Name:") are listed in `fixed`, so
// that File > Info > Check doesn't take them for text left in by mistake.
(function () {
  'use strict';
  const MM = 72 / 25.4, A4 = [210 * MM, 297 * MM], WIDE = [A4[1], A4[0]];
  const PARA = { align: 'left', left: 0, right: 0, first: 0, before: 0, after: 0, spacing: 1 };

  function kit(W, H) {
    let seq = 1000000;
    const INK = '#23211d', GREY = '#6d685f';
    const run = (t, o) => ({ text: t, font: o.font || 'Calibri', size: o.size || 12, color: o.color || INK, ...(o.bold ? { bold: true } : {}), ...(o.italic ? { italic: true } : {}), ...(o.lang ? { lang: o.lang } : {}) });
    // a paragraph: words (or a list of [words, look] pieces) and its look
    const para = (t, o) => ({ ...PARA, align: o.align || 'left', after: o.after == null ? 0 : o.after, spacing: o.spacing || 1.1, ...(o.bullet ? { bullet: { text: '•' }, left: 16, first: -16 } : {}), ...(o.tabs ? { tabs: o.tabs.map((t) => ({ ...t })) } : {}), runs: (Array.isArray(t) ? t : [[t, {}]]).map(([x, st]) => run(x, { ...o, ...st })) });
    const body = (lines, o) => ({ margins: o.margins || [4, 4, 4, 4], valign: o.valign || 'top', columns: 1, column_gap: 0, story: 0, paras: (Array.isArray(lines) ? lines : [lines]).map((l) => (Array.isArray(l) ? para(l[0], { ...o, ...l[1] }) : para(l, o))) });
    const text = (x, y, w, h, lines, o) => ({ seq: seq++, kind: 'text', shape_type: 202, x, y, w, h, wrap: 'none', text: body(lines, o || {}) });
    const fillOf = (f) => (typeof f === 'string' ? { color: f, opacity: 1 } : f);
    // a shape: type 1 rectangle, 2 rounded, 3 ellipse, 5 triangle, 12 star...
    const shape = (type, x, y, w, h, fill, line, more) => ({ seq: seq++, kind: 'shape', shape_type: type, x, y, w, h, wrap: 'none', ...(fill ? { fill: fillOf(fill) } : {}), ...(line ? { line } : {}), ...(more || {}) });
    const rect = (x, y, w, h, fill, line) => shape(1, x, y, w, h, fill, line);
    // a shape with words in it
    const box = (type, x, y, w, h, fill, line, lines, o) => shape(type, x, y, w, h, fill, line, { text: body(lines, { valign: 'middle', align: 'center', margins: [8, 6, 8, 6], ...o }) });
    const rule = (x, y, w, color, width, dash) => ({ seq: seq++, kind: 'line', shape_type: 20, x, y, w, h: 0, line: { color, width: width || 1, ...(dash ? { dash } : {}) }, wrap: 'none' });
    const down = (x, y, h, color, width, dash) => ({ seq: seq++, kind: 'line', shape_type: 20, x, y, w: 0, h, line: { color, width: width || 1, ...(dash ? { dash } : {}) }, wrap: 'none' });
    const picture = (x, y, w, h, c, type) => box(type || 1, x, y, w, h, c || '#e8edf2', { color: '#b7c7d6', width: 0.75 }, 'Picture', { size: 12, color: '#5d6f80' });
    // a table: rows of words, `cols` widths, `look(r, c)` gives a cell's fill and text look
    const table = (x, y, cols, rowH, rows, line, look) => ({
      seq: seq++, kind: 'table', shape_type: 201, x, y, w: cols.reduce((a, b) => a + b, 0), h: rowH.reduce((a, b) => a + b, 0), wrap: 'none',
      table: { cols, rows: rowH, cells: rows.flatMap((row, r) => row.map((t, c) => { const o = look(r, c) || {}; return { r0: r, r1: r, c0: c, c1: c, margins: [5, 3, 5, 3], valign: o.valign || 'middle', borders: [0, 1, 2, 3].map(() => ({ ...line })), ...(o.fill ? { fill: fillOf(o.fill) } : {}), paras: [para(t, o)] }; })) },
    });
    const each = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).flat();
    return { W, H, MM, INK, GREY, text, shape, rect, box, rule, down, picture, table, each };
  }

  const SCHOOL = 'School work', POSTER = 'Posters and flyers', CUT = 'Cards, leaflets and things to cut out';
  const CUTLINE = { color: '#9a958a', width: 0.75, dash: 1 };
  const LIST = {
    show: { name: 'School show', what: 'A4 portrait', group: POSTER, size: A4, pages: ({ W, H, text, shape, rect, box, rule, each }) => [[
      rect(0, 0, W, H, { color: '#1b1238', opacity: 1, color2: '#5a2a86', angle: 180 }),
      // two spotlights, and a stage
      shape(5, 125, -28, 180, 640, { color: '#ffe08a', opacity: 0.16 }, null, { rotation: -22 }),
      shape(5, W - 305, -28, 180, 640, { color: '#ffe08a', opacity: 0.16 }, null, { rotation: 22 }),
      shape(3, 60, 560, W - 120, 90, { color: '#ffe9ad', opacity: 0.35 }),
      ...each(9, (i) => shape(12, [70, 150, 235, 330, 415, 500, 110, 290, 460][i], [66, 40, 84, 44, 78, 48, 128, 118, 126][i], 14, 14, '#ffd766')),
      text(40, 170, W - 80, 30, 'YOUR SCHOOL PRESENTS', { size: 16, bold: true, color: '#ffd766', align: 'center' }),
      text(20, 205, W - 40, 200, ['The Name', 'of the Show'], { size: 68, bold: true, font: 'Georgia', color: '#ffffff', align: 'center', spacing: 1 }),
      rule(W / 2 - 90, 412, 180, '#ffd766', 2),
      text(60, 424, W - 120, 66, ['A musical in two acts', 'Music, dancing and a few surprises'], { size: 20, italic: true, color: '#efe6ff', align: 'center' }),
      box(2, 90, 665, W - 180, 92, '#ffd766', null, [['Thursday 12 and Friday 13 March, 7 pm', { size: 21, bold: true, color: '#1b1238', after: 3 }], ['Main hall  ·  Tickets £5 from the office', { size: 17, color: '#1b1238' }]], {}),
      text(40, H - 52, W - 80, 26, 'Doors open at 6.30 pm  ·  Refreshments in the interval', { size: 13, color: '#d9cdf0', align: 'center' }),
    ]] },
    sports: { name: 'Sports day', what: 'A4 portrait', group: POSTER, size: A4, pages: ({ W, H, text, shape, rect, box, each }) => [[
      rect(0, 0, W, H, '#fff6e6'),
      rect(0, 0, W, 300, '#0b63b0'),
      ...each(5, (i) => shape(7, -20 + i * 122, 0, 104, 300, { color: '#2f86d6', opacity: 0.45 })),
      text(20, 40, W - 40, 112, 'SPORTS', { size: 92, bold: true, font: 'Arial Black', color: '#ffffff', align: 'center', spacing: 1 }),
      text(20, 148, W - 40, 112, 'DAY', { size: 92, bold: true, font: 'Arial Black', color: '#ffd23f', align: 'center', spacing: 1 }),
      // the track
      rect(0, 520, W, H - 520, '#d1492e'),
      ...each(5, (i) => ({ ...shape(20, i * W / 4, 520, 0, H - 520, null, { color: '#ffffff', width: 4 }), kind: 'line' })),
      ...each(4, (i) => text(i * W / 4, 535, W / 4, 88, String(i + 1), { size: 64, bold: true, font: 'Arial Black', color: '#ffffff', align: 'center', spacing: 1 })),
      box(2, 45, 268, W - 90, 74, '#ffffff', { color: '#0b63b0', width: 3 }, 'Friday 20 June, from 9.30 am', { size: 26, bold: true, color: '#0b63b0' }),
      text(60, 360, W - 120, 140, ['On the school field', ['Races, relays, long jump and tug of war', { size: 18, bold: false }], ['Bring water, a hat and your team colours', { size: 18, bold: false }]], { size: 24, bold: true, align: 'center', after: 6 }),
      box(2, 60, 690, W - 120, 84, '#ffffff', null, [[[['Red', { color: '#c62828' }], ['  ·  ', {}], ['Blue', { color: '#0b63b0' }], ['  ·  ', {}], ['Green', { color: '#1d7a3a' }], ['  ·  ', {}], ['Yellow', { color: '#a87900' }]], { size: 24, bold: true, after: 2 }], ['Which team will win the cup?', { size: 17 }]], {}),
    ]] },
    facts: { name: 'Fact poster', what: 'A4 portrait', group: POSTER, size: A4, pages: ({ W, H, text, rect, box, picture, each }) => [[
      rect(0, 0, W, 168, '#0f6e5f'),
      text(40, 26, W - 80, 84, 'The Water Cycle', { size: 56, bold: true, font: 'Georgia', color: '#ffffff', spacing: 1 }),
      text(40, 112, W - 80, 32, 'Six things everyone should know', { size: 20, color: '#d5ebe6' }),
      picture(40, 190, W - 80, 170, '#e3efec'),
      ...each(6, (i) => {
        const w = (W - 80 - 20) / 2, x = 40 + (i % 2) * (w + 20), y = 382 + Math.floor(i / 2) * 130, c = ['#0f6e5f', '#1f6fb2', '#b3541e'][Math.floor(i / 2)];
        return [
          box(2, x, y, w, 116, '#ffffff', { color: c, width: 1.75 }, [['Heading ' + (i + 1), { size: 16, bold: true, color: c, after: 3 }], ['Write one fact here, in your own words.', { size: 13 }]], { align: 'left', margins: [58, 8, 10, 8] }),
          box(3, x + 11, y + 36, 40, 40, c, null, String(i + 1), { size: 21, bold: true, color: '#ffffff', margins: [0, 0, 0, 0] }),
        ];
      }),
      text(40, H - 52, W - 80, 24, 'Made by ...  ·  Sources: ...', { size: 11, color: '#6d685f' }),
    ]] },
    steps: { name: 'How to, in five steps', what: 'A4 portrait', group: POSTER, size: A4, pages: ({ W, H, text, rect, box, down, each }) => [[
      rect(0, 0, W, H, '#f7f4ff'),
      text(40, 34, W - 80, 66, 'How to wash your hands', { size: 40, bold: true, font: 'Georgia', color: '#3b2a7a', align: 'center', spacing: 1 }),
      text(40, 100, W - 80, 30, 'Follow these five steps every time', { size: 18, color: '#6d5fa8', align: 'center' }),
      down(98, 190, 540, '#b9aee0', 5),
      ...each(5, (i) => {
        const y = 150 + i * 125, c = ['#5b3fc4', '#1f7fbf', '#138a62', '#c4761b', '#c23b5a'][i];
        return [
          box(2, 118, y, W - 158, 108, '#ffffff', { color: c, width: 2 }, [[['Wet your hands', 'Add the soap', 'Rub for 20 seconds', 'Rinse well', 'Dry them properly'][i], { size: 24, bold: true, color: c, after: 2 }], ['Say how to do it, and why it matters.', { size: 15 }]], { align: 'left', margins: [44, 8, 12, 8] }),
          box(3, 58, y + 14, 80, 80, c, { color: '#f7f4ff', width: 5 }, String(i + 1), { size: 38, bold: true, color: '#ffffff', margins: [0, 0, 0, 0] }),
        ];
      }),
      text(40, H - 46, W - 80, 26, 'Change the title and the steps to explain anything you like', { size: 12, italic: true, color: '#6d5fa8', align: 'center' }),
    ]] },
    eisteddfod: { name: 'Eisteddfod', what: 'A4 portrait · in Welsh', group: POSTER, size: A4, pages: ({ W, H, text, shape, rect, box, each }) => {
      const cy = 0x452;
      // a daffodil: six petals round a trumpet
      const flower = (x, y, r) => [
        ...each(6, (i) => { const a = i * Math.PI / 3, w = r * 0.62, h = r * 1.12; return shape(3, x + Math.sin(a) * r * 0.58 - w / 2, y - Math.cos(a) * r * 0.58 - h / 2, w, h, '#ffd21f', { color: '#e0ad00', width: 1 }, { rotation: i * 60 }); }),
        shape(3, x - r * 0.42, y - r * 0.42, r * 0.84, r * 0.84, '#f59a12', { color: '#cf7a00', width: 1.5 }),
        shape(3, x - r * 0.22, y - r * 0.22, r * 0.44, r * 0.44, '#c96b00'),
      ];
      const stem = (x, y, h) => rect(x - 5, y, 10, h, '#3f9142');
      return [[
        rect(0, 0, W, H, '#fffdf4'),
        rect(0, 0, W, 26, '#c8102e'), rect(0, 26, W, 14, '#ffffff'), rect(0, 40, W, 26, '#00843d'),
        text(20, 92, W - 40, 104, 'Eisteddfod', { size: 82, bold: true, font: 'Georgia', color: '#c8102e', align: 'center', spacing: 1, lang: cy }),
        text(20, 196, W - 40, 56, 'yr Ysgol', { size: 44, bold: true, font: 'Georgia', color: '#00843d', align: 'center', spacing: 1, lang: cy }),
        stem(140, 370, 170), stem(W / 2, 360, 180), stem(W - 140, 370, 170),
        ...flower(140, 370, 58), ...flower(W / 2, 348, 70), ...flower(W - 140, 370, 58),
        box(2, 60, 520, W - 120, 118, '#00843d', null, [['Dydd Gŵyl Dewi, 1 Mawrth', { size: 28, bold: true, color: '#ffffff', after: 4 }], ['9.30 y bore, yn neuadd yr ysgol', { size: 20, color: '#ffffff' }]], { lang: cy }),
        text(40, 656, W - 80, 76, ['Canu, llefaru, dawnsio, celf a mwy', ['Croeso i bawb!', { size: 28, color: '#c8102e' }]], { size: 22, bold: true, align: 'center', lang: cy }),
        rect(0, H - 66, W, 26, '#c8102e'), rect(0, H - 40, W, 14, '#ffffff'), rect(0, H - 26, W, 26, '#00843d'),
      ]];
    } },
    timeline: { name: 'Timeline', what: 'A4 landscape', group: POSTER, size: WIDE, pages: ({ W, H, text, shape, rect, box, down, each }) => [[
      rect(0, 0, W, 92, '#7a3b12'),
      text(40, 18, W - 80, 60, 'A History of ...', { size: 40, bold: true, font: 'Georgia', color: '#ffffff', spacing: 1 }),
      rect(30, 328, W - 60, 10, '#d9a066'),
      ...each(6, (i) => {
        const w = 130, x = 34 + i * (W - 68 - w) / 5, up = i % 2 === 0, c = ['#7a3b12', '#a8531a', '#8a6d1d', '#4f6f2a', '#1f6f78', '#3b4a8a'][i], cx = x + w / 2;
        return [
          down(cx, up ? 290 : 344, 34, c, 2),
          box(2, x - 8, up ? 120 : 378, w + 16, 170, '#fffaf2', { color: c, width: 1.75 }, [['Year', { size: 22, bold: true, color: c, after: 2 }], ['What happened', { size: 14, bold: true, after: 3 }], ['Say why it mattered in a sentence or two.', { size: 12 }]], { valign: 'top', margins: [8, 10, 8, 6] }),
          shape(3, cx - 13, 320, 26, 26, c, { color: '#ffffff', width: 3 }),
        ];
      }),
      text(40, H - 34, W - 80, 22, 'Name  ·  Class', { size: 11, color: '#6d685f' }),
    ]] },

    worksheet: { name: 'Worksheet', what: 'A4 portrait', group: SCHOOL, size: A4, fixed: ['Name:', 'Class:', 'Date:'], pages: ({ W, H, text, rect, box, rule, table, each }) => {
      const q = (n, y, t, marks) => [
        box(3, 40, y, 28, 28, '#1f4e79', null, String(n), { size: 15, bold: true, color: '#ffffff', margins: [0, 0, 0, 0] }),
        text(74, y - 1, W - 180, 44, t, { size: 14 }),
        text(W - 104, y + 1, 64, 24, marks, { size: 11, color: '#6d685f', align: 'right' }),
      ];
      return [[
        rect(0, 0, W, 74, '#1f4e79'),
        text(40, 14, W - 80, 50, 'Worksheet title', { size: 32, bold: true, color: '#ffffff', spacing: 1 }),
        text(40, 86, 50, 24, 'Name:', { size: 13, bold: true }), rule(88, 106, 190, '#8a867d', 0.75),
        text(290, 86, 50, 24, 'Class:', { size: 13, bold: true }), rule(336, 106, 70, '#8a867d', 0.75),
        text(418, 86, 50, 24, 'Date:', { size: 13, bold: true }), rule(460, 106, W - 500, '#8a867d', 0.75),
        box(2, 40, 124, W - 80, 54, '#e6eef5', null, 'What to do: read the questions carefully and answer in full sentences.', { size: 13, align: 'left' }),
        ...q(1, 196, 'Write the first question here. Leave room for the answer.', '(2 marks)'),
        ...each(3, (i) => rule(74, 262 + i * 26, W - 114, '#b5b0a5', 0.75)),
        ...q(2, 338, 'Fill in the table.', '(4 marks)'),
        table(74, 372, [150, (W - 264) / 2, (W - 264) / 2], [26, 30, 30, 30], [['', 'First', 'Second'], ['One', '', ''], ['Two', '', ''], ['Three', '', '']], { color: '#7f93a6', width: 0.75 }, (r, c) => (r === 0 ? { fill: '#d3e0ec', bold: true, size: 12, align: 'center' } : { size: 12, bold: c === 0 })),
        ...q(3, 508, 'Draw and label a diagram.', '(4 marks)'),
        rect(74, 544, W - 114, 180, null, { color: '#7f93a6', width: 1 }),
        text(40, H - 78, W - 80, 24, 'Finished? Check your spelling, then try the extra question on the board.', { size: 12, italic: true, color: '#1f4e79', align: 'center' }),
        text(40, H - 48, W - 80, 22, 'Total:        / 10', { size: 13, bold: true, align: 'right' }),
      ]];
    } },
    factfile: { name: 'Fact file or profile', what: 'A4 portrait', group: SCHOOL, size: A4, pages: ({ W, H, text, rect, box, rule, picture, each }) => {
      const L = 200, x = L + 26, w = W - x - 36;
      const part = (y, h, head, words) => [text(x, y, w, 30, head, { size: 18, bold: true, font: 'Georgia', color: '#8e2f5d' }), rule(x + 4, y + 30, w - 8, '#e0b4ca', 1.25), text(x, y + 36, w, h - 36, words, { size: 13, spacing: 1.15, after: 6 })];
      return [[
        rect(0, 0, L, H, '#8e2f5d'),
        picture(24, 40, L - 48, 180, '#f6e6ee'),
        text(14, 236, L - 28, 34, 'Key facts', { size: 20, bold: true, font: 'Georgia', color: '#ffffff', align: 'center' }),
        ...each(5, (i) => text(24, 280 + i * 78, L - 48, 70, [[['Born', 'Lived in', 'Famous for', 'Family', 'Died'][i], { size: 12, bold: true, color: '#f3c6da', after: 1 }], ['Write it here', { size: 14, color: '#ffffff' }]], {})),
        text(x, 36, w, 58, 'Person or animal', { size: 34, bold: true, font: 'Georgia', color: '#23211d', spacing: 1 }),
        text(x, 94, w, 28, 'One line that sums them up', { size: 15, italic: true, color: '#6d685f' }),
        ...part(136, 170, 'Early life', ['Write two or three sentences here about how it all began.', 'Where did they grow up, and what were they like?']),
        ...part(316, 170, 'What they did', ['Explain the most important things they are known for.', 'Give dates and examples.']),
        ...part(496, 150, 'Why it matters today', ['Say what changed because of them.']),
        box(2, x + 4, 668, w - 8, 92, '#f6e6ee', null, [['Did you know?', { size: 16, bold: true, color: '#8e2f5d', after: 3 }], ['Add a surprising fact here.', { size: 13 }]], {}),
      ]];
    } },
    storyboard: { name: 'Storyboard', what: 'A4 landscape', group: SCHOOL, size: WIDE, fixed: ['Title:', 'Name:'], pages: ({ W, H, text, rect, rule, box, each }) => [[
      text(30, 20, 60, 30, 'Title:', { size: 17, bold: true }), rule(80, 46, 380, '#8a867d', 0.75),
      text(480, 20, 64, 30, 'Name:', { size: 17, bold: true }), rule(540, 46, W - 570, '#8a867d', 0.75),
      ...each(6, (i) => {
        const w = (W - 60 - 40) / 3, x = 30 + (i % 3) * (w + 20), y = 66 + Math.floor(i / 3) * 256;
        return [
          rect(x, y, w, 158, '#ffffff', { color: '#23211d', width: 1.5 }),
          box(1, x, y, 26, 24, '#23211d', null, String(i + 1), { size: 14, bold: true, color: '#ffffff', margins: [0, 0, 0, 0] }),
          ...each(3, (n) => rule(x, y + 184 + n * 23, w, '#b5b0a5', 0.75)),
        ];
      }),
      text(30, H - 30, W - 60, 22, 'Draw what we see in each box. Write what is said or heard on the lines.', { size: 11, italic: true, color: '#6d685f' }),
    ]] },
    timetable: { name: 'Timetable', what: 'A4 landscape', group: SCHOOL, size: WIDE, fixed: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Break', 'Lunch'], pages: ({ W, H, text, rect, table }) => {
      const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], w = (W - 60 - 104) / 5;
      const rows = [['', ...days], ...['9.00', '10.00', 'Break', '11.20', '12.20', 'Lunch', '2.10'].map((t) => [t, '', '', '', '', ''])];
      const soft = ['#e8f1fb', '#e9f6ee', '#fff6dd', '#fdeae4', '#f1eafb'], strong = ['#1f6fb2', '#1d8a4e', '#b98a00', '#c8502c', '#6a42b8'];
      return [[
        rect(0, 0, W, 78, '#23395d'),
        text(30, 14, W - 260, 52, 'My timetable', { size: 34, bold: true, color: '#ffffff', spacing: 1 }),
        text(W - 230, 26, 200, 28, 'Name  ·  Class', { size: 15, color: '#d6deec', align: 'right' }),
        table(30, 96, [104, w, w, w, w, w], [36, 72, 72, 28, 72, 72, 28, 72], rows, { color: '#ffffff', width: 2 }, (r, c) => {
          if (r === 0) return c ? { fill: strong[c - 1], bold: true, size: 15, color: '#ffffff', align: 'center' } : {};
          if (r === 3 || r === 6) return { fill: '#d9d5cc', bold: true, size: 13, align: c ? 'center' : 'left' };
          return c ? { fill: soft[c - 1], size: 13, align: 'center' } : { fill: '#e4e8f0', bold: true, size: 14 };
        }),
        text(30, H - 38, W - 60, 24, 'Remember: PE kit, homework, instrument, library books', { size: 12, italic: true, color: '#6d685f' }),
      ]];
    } },

    programme: { name: 'Programme', what: 'A4 landscape · 2 pages · folds in half', group: CUT, size: WIDE, folds: [50], pages: ({ W, H, text, rect, box, rule, picture }) => {
      const P = W / 2, c = '#7b1e3a', dots = [{ pos: P - 92, align: 'right', leader: '.' }];
      return [[
        text(40, 60, P - 80, 34, 'With thanks to', { size: 20, bold: true, font: 'Georgia', color: c, align: 'center' }),
        text(40, 104, P - 80, 120, ['Everyone who helped backstage', 'The parents’ association', 'Our caretaker and office staff'], { size: 13, align: 'center', after: 5 }),
        box(2, 60, H - 150, P - 120, 84, '#f7e9ed', null, [['Next event', { size: 15, bold: true, color: c, after: 2 }], ['What it is, and when', { size: 13 }]], {}),
        rect(P, 0, P, H, c),
        rect(P + 18, 18, P - 36, H - 36, null, { color: '#e8c9a0', width: 1.5 }),
        text(P + 30, 60, P - 60, 28, 'PROGRAMME', { size: 16, bold: true, color: '#e8c9a0', align: 'center' }),
        text(P + 30, 96, P - 60, 110, ['Winter', 'Concert'], { size: 44, bold: true, font: 'Georgia', color: '#ffffff', align: 'center', spacing: 1 }),
        picture(P + 70, 232, P - 140, 190, '#f3dfe5'),
        text(P + 30, 446, P - 60, 60, ['Wednesday 9 December', '7 pm, main hall'], { size: 17, color: '#ffffff', align: 'center' }),
      ], [
        text(40, 36, P - 80, 38, 'Part one', { size: 24, bold: true, font: 'Georgia', color: c }),
        rule(44, 76, P - 88, '#d9b3bf', 1.25),
        text(40, 92, P - 80, 320, ['Opening song\tChoir', 'Piece of music\tYear 7 band', 'A poem\tName', 'A dance\tYear 9', 'Solo\tName', 'Song\tEveryone'], { size: 17, after: 18, tabs: dots }),
        box(2, 44, 430, P - 88, 70, '#f7e9ed', null, 'Interval: 15 minutes, drinks in the canteen', { size: 15, italic: true }),
        text(P + 40, 36, P - 80, 38, 'Part two', { size: 24, bold: true, font: 'Georgia', color: c }),
        rule(P + 44, 76, P - 88, '#d9b3bf', 1.25),
        text(P + 40, 92, P - 80, 280, ['Piece of music\tOrchestra', 'A short play\tDrama club', 'Duet\tNames', 'Song\tYear 8', 'Last song\tEveryone'], { size: 17, after: 18, tabs: dots }),
        text(P + 40, 430, P - 80, 70, ['Please switch off your phone.', 'Photos may be taken after the show.'], { size: 14, italic: true, color: '#6d685f', align: 'center', after: 4 }),
      ]];
    } },
    invitation: { name: 'Invitation', what: 'A5 portrait', group: CUT, size: [148 * MM, 210 * MM], pages: ({ W, H, text, shape, rect, rule, each }) => {
      const dots = ['#f25f5c', '#ffe066', '#247ba0', '#70c1b3', '#f7a072'];
      return [[
        rect(0, 0, W, H, '#fffdf7'),
        // (confetti, top and bottom, spread by the golden ratio so that it never falls in rows)
        ...each(34, (i) => { const n = i >> 1, r = 7 + (i * 7) % 11, x = 8 + ((n * 0.618034 + (i % 2) * 0.3) % 1) * (W - 34), y = (i % 2 ? 8 : H - 78) + ((n * 0.754878) % 1) * 56; return shape(3, x, y, r, r, dots[i % 5]); }),
        text(30, 92, W - 60, 34, 'You are invited to', { size: 20, italic: true, font: 'Georgia', align: 'center', color: '#247ba0' }),
        text(16, 128, W - 32, 118, ['A Party', 'for Name'], { size: 46, bold: true, font: 'Georgia', align: 'center', color: '#f25f5c', spacing: 1 }),
        rule(W / 2 - 60, 256, 120, '#70c1b3', 2.5),
        text(40, 270, W - 80, 150, [['Saturday 7 June', { bold: true, size: 19 }], '2 pm to 5 pm', 'The village hall', 'Games, music and cake'], { size: 16, align: 'center', after: 6 }),
        text(40, 440, W - 80, 54, ['Please reply by 1 June', 'Name, 01234 567890'], { size: 13, align: 'center', color: '#6d685f' }),
      ]];
    } },
    postcard: { name: 'Postcard', what: 'A6 landscape · 2 pages', group: CUT, size: [148 * MM, 105 * MM], pages: ({ W, H, text, shape, rect, down, rule, each }) => [[
      rect(0, 0, W, H, { color: '#7fc4ec', opacity: 1, color2: '#eaf7ff', angle: 180 }),
      shape(3, W - 96, 22, 56, 56, '#ffd84d'),
      shape(5, 20, 78, 210, 150, '#6b8f71'), shape(5, 150, 48, 240, 180, '#4f7a5a'),
      rect(0, 214, W, H - 214, '#2f8fb5'),
      ...each(4, (i) => rule(30 + i * 96, 224 + (i % 2) * 6, 60, '#bfe6f5', 2)),
      text(14, 12, W - 130, 62, 'Greetings from', { size: 28, bold: true, italic: true, font: 'Georgia', color: '#ffffff' }),
      text(14, H - 62, W - 28, 54, 'NAME OF THE PLACE', { size: 27, bold: true, font: 'Arial Black', color: '#ffffff', align: 'center', spacing: 1 }),
    ], [
      down(W / 2, 18, H - 36, '#8a867d', 1),
      rect(W - 78, 18, 60, 72, null, { color: '#8a867d', width: 1, dash: 1 }),
      text(W - 78, 42, 60, 24, 'Stamp', { size: 11, color: '#8a867d', align: 'center' }),
      ...each(4, (i) => rule(W / 2 + 20, 142 + i * 34, W / 2 - 38, '#8a867d', 0.75)),
      text(16, 18, W / 2 - 32, H - 40, [['Dear ...,', { after: 8 }], ['Write your message here.', { after: 8 }], 'From ...'], { size: 14, font: 'Georgia' }),
    ]] },
    menu: { name: 'Menu', what: 'A4 portrait', group: CUT, size: A4, pages: ({ W, H, text, rect, rule }) => {
      const tabs = [{ pos: W - 160, align: 'right', leader: '.' }];
      const part = (y, h, head, items) => [
        text(70, y, W - 140, 36, head, { size: 23, bold: true, font: 'Georgia', color: '#1d5c4a', align: 'center' }),
        text(70, y + 38, W - 140, h, items, { size: 16, after: 7, tabs }),
      ];
      return [[
        rect(0, 0, W, H, '#fbf8ef'),
        rect(22, 22, W - 44, H - 44, null, { color: '#1d5c4a', width: 2.5 }), rect(30, 30, W - 60, H - 60, null, { color: '#c49a3a', width: 0.75 }),
        text(50, 54, W - 100, 74, 'The School Café', { size: 46, bold: true, font: 'Georgia', color: '#1d5c4a', align: 'center', spacing: 1 }),
        text(50, 126, W - 100, 30, 'Fresh every day', { size: 17, italic: true, color: '#8a6d1d', align: 'center' }),
        rule(W / 2 - 80, 166, 160, '#c49a3a', 1.5),
        ...part(184, 100, 'To start', ['Soup of the day\t£2.00', 'Garlic bread\t£1.50', 'Fruit salad\t£1.50']),
        ...part(332, 130, 'Main meals', ['Pasta with tomato sauce\t£3.50', 'Chicken curry and rice\t£4.00', 'Vegetable pie\t£3.50', 'Jacket potato\t£3.00']),
        ...part(510, 100, 'Puddings', ['Apple crumble\t£2.00', 'Chocolate cake\t£2.00', 'Ice cream\t£1.50']),
        ...part(652, 74, 'Drinks', ['Water\tfree', 'Juice or milk\t£1.00']),
        text(50, H - 66, W - 100, 26, 'Please tell us about any allergies', { size: 12, italic: true, color: '#6d685f', align: 'center' }),
      ]];
    } },
    tickets: { name: 'Tickets', what: 'A4 portrait · 10 to cut out', group: CUT, size: A4, pages: ({ W, H, text, rect, box, down, each }) => [each(10, (i) => {
      const w = (W - 40) / 2, h = (H - 40) / 5, x = 20 + (i % 2) * w, y = 20 + Math.floor(i / 2) * h;
      return [
        rect(x, y, w, h, '#ffffff', CUTLINE),
        rect(x + 8, y + 8, w - 16, h - 16, '#fff3d6', { color: '#c4761b', width: 1.5 }),
        down(x + w - 72, y + 8, h - 16, '#c4761b', 1.25, 1),
        text(x + 14, y + 14, w - 92, h - 28, [['Name of the event', { size: 18, bold: true, font: 'Georgia', color: '#9a5510', after: 4 }], ['Day, date and time', { size: 12, after: 1 }], ['Place', { size: 12, after: 5 }], ['Admit one  ·  £3', { size: 15, bold: true }]], { valign: 'middle' }),
        { ...text(x + w - 40 - (h - 28) / 2, y + h / 2 - 22, h - 28, 44, [['TICKET', { size: 13, bold: true, color: '#9a5510' }], ['No. ' + String(i + 1).padStart(3, '0'), { size: 13 }]], { align: 'center', valign: 'middle' }), rotation: 270 },
      ];
    })] },
    badges: { name: 'Name badges', what: 'A4 portrait · 8 to cut out', group: CUT, size: A4, pages: ({ W, H, text, rect, box, each }) => [each(8, (i) => {
      const w = 90 * MM, h = 62 * MM, gx = (W - 2 * w) / 2, x = gx + (i % 2) * w, y = (H - 4 * h) / 2 + Math.floor(i / 2) * h, c = ['#1f6fb2', '#1d8a4e', '#c8502c', '#6a42b8'][Math.floor(i / 2)];
      return [
        rect(x, y, w, h, '#ffffff', CUTLINE),
        box(1, x + 5, y + 5, w - 10, 44, c, null, 'Name of the event', { size: 15, bold: true, color: '#ffffff' }),
        text(x + 8, y + 54, w - 16, 24, 'Hello, my name is', { size: 13, color: '#6d685f', align: 'center' }),
        text(x + 8, y + 76, w - 16, 50, 'Name', { size: 34, bold: true, font: 'Georgia', align: 'center', spacing: 1 }),
        text(x + 8, y + h - 44, w - 16, 26, 'School or job', { size: 14, align: 'center', color: c }),
      ];
    })] },
    bookmarks: { name: 'Bookmarks', what: 'A4 landscape · 5 to cut out', group: CUT, size: WIDE, pages: ({ W, H, text, shape, rect, box, each }) => [each(5, (i) => {
      const w = 50 * MM, h = 186 * MM, x = (W - 5 * w) / 2 + i * w, y = (H - h) / 2, c = ['#c23b5a', '#1f7fbf', '#138a62', '#c4761b', '#5b3fc4'][i], pale = ['#fbe3e9', '#e0f0fa', '#dff3ea', '#fcedd9', '#ebe5fa'][i];
      return [
        rect(x, y, w, h, '#ffffff', CUTLINE),
        rect(x + 7, y + 7, w - 14, h - 14, pale, { color: c, width: 2 }),
        shape(3, x + w / 2 - 7, y + 18, 14, 14, '#ffffff', { color: c, width: 1 }),
        text(x + 11, y + 46, w - 22, 100, ['Reading', 'takes you', 'places'], { size: 21, bold: true, font: 'Georgia', color: c, align: 'center', spacing: 1 }),
        ...each(4, (n) => shape([12, 3, 12, 3][n], x + w / 2 - 34 + (n % 2) * 34, y + 172 + n * 44, 34, 34, { color: c, opacity: 0.35 + n * 0.15 })),
        text(x + 11, y + h - 158, w - 22, 78, ['Books I have enjoyed:', '...', '...'], { size: 12, align: 'center', after: 4 }),
        text(x + 11, y + h - 48, w - 22, 26, 'Name', { size: 14, bold: true, align: 'center' }),
      ];
    })] },
  };

  window.OpenPubDesigns = {
    LIST, POSTER, SCHOOL, CUT,
    pages: (id, w, h) => LIST[id].pages(kit(w, h)),
    kit, // (the builders: parts.js makes its page parts with them too)
    /** Words that belong to a design: not taken for placeholder text. */
    fixed: new Set(Object.values(LIST).flatMap((t) => t.fixed || [])),
  };
})();
