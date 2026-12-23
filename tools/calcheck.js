// Changing the month of a calendar (web/calendar.js), checked without the program: every calendar
// of web/parts.js, and any given as models (pubdump json x.pub > x.json), is made another month
// many times over, read back and compared with the true dates.
//   node tools\calcheck.js [x.json ...]
const fs = require('fs'), path = require('path');
global.window = global; global.document = { createElement: () => ({ style: {}, getContext: () => null }) };
for (const f of ['designs.js', 'parts.js', 'calendar.js', 'textcase.js']) (0, eval)(fs.readFileSync(path.join(__dirname, '../web', f), 'utf8'));
const C = window.OpenPubCalendar, P = window.OpenPubParts;
let ok = 0, bad = 0;
const check = (n, v, more) => { if (v) ok++; else { bad++; if (bad < 25) console.log('FAIL', n, more === undefined ? '' : JSON.stringify(more).slice(0, 300)); } };
const text = (ps) => ps.map((p) => p.runs.map((r) => r.text || '').join('')).join('\n');
const days = (n) => new Date(Date.UTC(Math.floor(n / 12), n % 12 + 1, 0)).getUTCDate();
const walk = (l) => l.flatMap((s) => [s, ...walk(s.children || [])]);
function verify(name, shapes, target, n, sunday, cy) {
  const c = C.read(shapes, target);
  if (!c) return check(name + ' still known', false);
  check(name + ' month', c.year * 12 + c.month === n && c.sunday === sunday && c.cy === cy, [c.year, c.month, c.sunday, c.cy, n % 12]);
  c.blocks.forEach((b, i) => {
    const m = n + i, first = new Date(Date.UTC(Math.floor(m / 12), m % 12, 1)).getUTCDay(), lead = sunday ? first : (first + 6) % 7;
    check(name + ' days', b.lead === lead && b.days === days(m) && b.when === m, [b.lead, lead, b.days, days(m), b.when, m]);
  });
}
function run(name, shapes) {
  const target = shapes.find((s) => (s.kind === 'table' || s.kind === 'group' || s.kind === 'text') && C.read(shapes, s));
  if (!target) return check(name + ' is known as a calendar', false);
  const c0 = C.read(shapes, target), y0 = c0.yearOnly, tables = walk(shapes).filter((s) => s.table), high = tables.map((t) => t.table.rows.reduce((a, b) => a + b, 0));
  const start = JSON.stringify(shapes), was = c0.year * 12 + c0.month;
  verify(name + ' as it is', shapes, target, was, c0.sunday, c0.cy);
  for (let k = 0; k < 60; k++) {
    const n = y0 ? (2020 + k % 14) * 12 : 1999 * 12 + k * 7, sunday = k % 5 === 3, cy = k % 4 === 2;
    const c = C.read(shapes, target);
    if (!c) { check(name + ' lost', false, n); return; }
    C.change(c, { year: Math.floor(n / 12), month: n % 12, sunday, cy });
    verify(`${name} ${Math.floor(n / 12)}-${n % 12 + 1}${sunday ? ' Sunday' : ''}${cy ? ' Welsh' : ''}`, shapes, target, n, sunday, cy);
    tables.forEach((t, i) => {
      check(name + ' height kept', Math.abs(t.table.rows.reduce((a, b) => a + b, 0) - high[i]) < 0.01);
      const seen = new Set(); let twice = false;
      for (const x of t.table.cells) for (let r = x.r0; r <= x.r1; r++) for (let q = x.c0; q <= x.c1; q++) { if (seen.has(r + ',' + q)) twice = true; seen.add(r + ',' + q); }
      check(name + ' every place one cell', !twice && seen.size === t.table.rows.length * t.table.cols.length, [seen.size, t.table.rows.length]);
    });
  }
  // back to where it began: nothing else has changed
  C.change(C.read(shapes, target), { year: c0.year, month: c0.month, sunday: c0.sunday, cy: c0.cy });
  const strip = (s) => JSON.stringify(JSON.parse(s), (k, v) => (k === 'rows' ? v.length && Math.round(v.reduce((a, b) => a + b, 0)) : k === 'text' && typeof v === 'string' ? v.replace(/\t+$/, '') : k === 'lang' || (k === 'fill' && v == null) ? undefined : Array.isArray(v) && v.length > 6 && v[0] && v[0].r0 != null ? [...v].sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0) : typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v));
  // (a spare blank line at the end of a month in lines doesn't count)
  const trim = (l) => { for (const x of walk(l)) if (x.text && C.read(l, x)) while (x.text.paras.length > 2 && !text(x.text.paras.slice(-1)).trim()) x.text.paras.pop(); return JSON.stringify(l); };
  const a = strip(trim(JSON.parse(start))), b = strip(trim(shapes));
  let i = 0; while (a[i] === b[i] && i < a.length) i++;
  check(name + ' round trip leaves it as it was', a === b, [a.slice(i - 90, i + 60), b.slice(i - 90, i + 60)]);
}
P.each((p, m) => { if (m.dates || /^k-/.test(p.id)) for (const cy of [false, true]) run(p.id + (cy ? ' cy' : ''), P.build(p.id, { W: 595, H: 842, left: 36, top: 36, right: 36, bottom: 36 }, { color: 0, month: 11, year: 2026, sunday: false, cy }).shapes); });
for (const f of process.argv.slice(2)) run(path.basename(f), JSON.parse(fs.readFileSync(f, 'utf8')).pages[0].shapes);
// ---- change case
const K = window.OpenPubCase, cc = (t, k, a = 0, b = 1e9) => K.change(t, a, b, k);
for (const [t, k, w] of [
  ['hello WORLD. how are YOU? "fine," i said', 'sentence', 'Hello world. How are you? "Fine," i said'], ['HE AND I. DON\u2019T', 'sentence', 'He and I. Don\u2019t'],
  ['SCHOOL FAIR', 'lower', 'school fair'], ["don't stop well-known \u0175y", 'title', "Don't Stop Well-Known \u0174y"], ['stra\u00dfe \u0175', 'upper', 'STRA\u00dfE \u0174'], ['Hello', 'toggle', 'hELLO'], ['3 cats. 4.5 dogs', 'sentence', '3 cats. 4.5 dogs'],
]) check(`case ${k}: ${t}`, cc(t, k) === w, cc(t, k));
check('case: part of the words', cc('one two three', 'upper', 4, 7) === 'one TWO three');
check('case: Shift+F3 goes round', K.next('Hello there') === 'upper' && K.next('HELLO') === 'lower' && K.next('hello') === 'title');
check('case: the word beside the cursor', JSON.stringify([K.around('one two', 7), K.around('one two', 3), K.around('a  b', 2), K.around('A b. C d! E', 6, 'sentence')]) === '[[4,7],[0,3],null,[4,8]]', [K.around('one two', 7), K.around('one two', 3), K.around('a  b', 2), K.around('A b. C d! E', 6, 'sentence')]);
console.log(`SUMMARY ${ok} OK, ${bad} failed`);
process.exit(bad ? 1 : 0);
