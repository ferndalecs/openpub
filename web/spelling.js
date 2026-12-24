// What the spelling check (0.3.86: Home > Spelling, F7) looks at in a paragraph, and what it
// leaves alone. Windows does the checking (app/src/spell.rs); app.js shows what it found.
(function () {
  'use strict';
  const SYMBOLS = /^(symbol|wingdings|webdings|zapf ?dingbats|ms outlook|marlett|monotype sorts)/i;
  /** A paragraph as pieces in one language each: [{ o: where it starts, lang, text }]. Places are
   * counted as Find counts them: without soft hyphens, a picture or a page number as one. */
  function pieces(para, langTag) {
    const out = [];
    let o = 0;
    for (const r of para.runs) {
      const own = !(r.object || r.field), text = own ? String(r.text || '').replace(/\u00AD/g, '') : ' ';
      if (!text) continue;
      const lang = (own && langTag(r.lang)) || (own ? 'en-GB' : null), last = out[out.length - 1];
      // (letters of a symbol font are pictures, not words)
      const shown = own && SYMBOLS.test(r.font || '') ? ' '.repeat(text.length) : text;
      if (last && (lang === last.lang || lang === null || !/\S/.test(shown))) last.text += shown;
      else out.push({ o, lang: lang || 'en-GB', text: shown });
      o += text.length;
    }
    return out;
  }
  /** Whether a word found is worth asking about: not part of an address or a file name, not one with
   * numbers in it (7B, 3rd), not a short one in capitals (ICT, PSHE). `o`: what File > Options
   * says about numbers and capitals. */
  function worth(text, at, len, o) {
    const numbers = !o || o.ignorenumbers !== false;
    const word = text.substr(at, len);
    if (!/\p{L}/u.test(word) || (numbers && /\d/.test(word))) return false;
    let a = at, b = at + len;
    while (a > 0 && !/\s/.test(text[a - 1])) a--;
    while (b < text.length && !/\s/.test(text[b])) b++;
    const all = text.slice(a, b).replace(/^[("'\u2018\u201c[]+|[)"'\u2019\u201d\].,;:!?]+$/g, '');
    if (/@|:\/\/|^www\.|\\|[\p{L}\d-]\.[\p{L}]{2,}(\/|$)/iu.test(all) && !/\p{L}\.\p{Lu}\p{Ll}/u.test(all)) return false;
    if (numbers && /^\d|\d$/.test(all) && !/\s/.test(all) && /\d\p{L}|\p{L}\d/u.test(all)) return false;
    return !((word.length <= 5 || (o && o.ignorecaps)) && word === word.toUpperCase() && word !== word.toLowerCase());
  }
  /** The words round a word, for showing where it is: [before, after]. */
  function around(text, at, len) {
    let a = Math.max(0, at - 34), b = Math.min(text.length, at + len + 34);
    if (a > 0) { const s = text.indexOf(' ', a); if (s >= 0 && s < at) a = s + 1; }
    if (b < text.length) { const s = text.lastIndexOf(' ', b); if (s > at + len) b = s; }
    return [(a > 0 ? '\u2026' : '') + text.slice(a, at), text.slice(at + len, b) + (b < text.length ? '\u2026' : '')];
  }
  window.OpenPubSpelling = { pieces, worth, around };
})();
