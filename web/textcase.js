// Change Case (0.3.88): Home > Aa, or Shift+F3, as in Publisher and Word. The text keeps its
// length, so the looks of its pieces and what is selected stay where they are.
(function () {
  'use strict';
  const LETTER = /\p{L}/u, WORD = /[\p{L}\p{N}\p{M}]/u, APOS = /['\u2019]/;
  const one = (c, to) => (to.length === c.length ? to : c); // (a letter that would become two stays)
  const up = (c) => one(c, c.toUpperCase()), low = (c) => one(c, c.toLowerCase());
  /** `text` with the characters from a to b in capitals, small letters...: the rest of the
   * paragraph says where a word or a sentence starts. */
  function change(text, a, b, kind) {
    let out = '', word = false, start = true, ended = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i], letter = LETTER.test(c), first = letter && !word;
      let r = c;
      if (letter) {
        if (kind === 'upper') r = up(c);
        else if (kind === 'lower') r = low(c);
        else if (kind === 'toggle') r = c === up(c) ? low(c) : up(c);
        else if (kind === 'title') r = first ? up(c) : low(c);
        else if (kind === 'sentence') r = start || (c === 'I' && first && !(WORD.test(text[i + 1] || ''))) ? up(c) : low(c); // (I, I'm)
      }
      out += i >= a && i < b ? r : c;
      if (c === '\u00AD') continue;
      if (WORD.test(c)) { word = true; start = ended = false; }
      else if (APOS.test(c) && word) { /* (don't: one word) */ }
      else {
        word = false;
        if (/[.!?\u2026]/.test(c)) ended = true;
        else if (/\s/.test(c)) { if (ended) start = true; }
        else if (!/["'\u2019\u201D)\]]/.test(c)) ended = false;
      }
    }
    return out;
  }
  /** What Shift+F3 does next to these words: small letters, Each Word, CAPITALS and round again. */
  function next(t) {
    const L = [...t].filter((c) => LETTER.test(c) && up(c) !== low(c));
    if (!L.some((c) => c === low(c))) return 'lower';
    return L.some((c) => c === up(c)) ? 'upper' : 'title';
  }
  /** The word a cursor is in or beside, or (`kind` sentence) its sentence: [from, to], or null. */
  function around(t, o, kind) {
    const W = (c) => c != null && (WORD.test(c) || APOS.test(c) || c === '\u00AD');
    let a = o, b = o;
    if (kind === 'sentence') {
      if (!t.trim()) return null;
      const ends = (i) => /[.!?\u2026]/.test(t[i] || '') && /\s/.test(t[i + 1] || ' ');
      while (a > 0 && !ends(a - 1)) a--;
      while (b < t.length && !ends(b)) b++;
      return [a, b];
    }
    while (a > 0 && W(t[a - 1])) a--;
    while (b < t.length && W(t[b])) b++;
    return b > a ? [a, b] : null;
  }
  window.OpenPubCase = { change, next, around };
})();
