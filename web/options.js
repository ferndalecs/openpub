// File > Options (0.4.8): the settings with their usual values, measurements in the unit chosen,
// and the corrections made while typing, as Publisher's AutoCorrect makes them. Only rules here:
// app.js puts them to work, app/src/options.rs keeps what is chosen.
(function () {
  'use strict';
  const USUAL = {
    start: 'auto', unit: 'cm', recent: 15, lang: 0x809,
    spelltype: true, ignorecaps: false, ignorenumbers: true, repeats: true,
    quotes: true, dashes: true, sentences: true, twocaps: true, typos: true,
    hyphenate: true, pastechip: true, minibar: true, folder: '', recovery: 30, remind: true,
  };
  /** The usual settings with what the person has changed. */
  function from(stored) {
    const o = Object.assign({}, USUAL);
    for (const k in USUAL) if (stored && typeof stored[k] === typeof USUAL[k]) o[k] = stored[k];
    if (!UNITS[o.unit]) o.unit = 'cm';
    return o;
  }

  // ---- measurements ------------------------------------------------------------------------
  // pt: points in one; ruler: points between the ruler's whole marks, what one of them counts as,
  // and into how many parts it can be divided
  const UNITS = {
    cm: { pt: 72 / 2.54, name: 'centimetres', ruler: [72 / 2.54, 1, [10, 4, 2]] },
    mm: { pt: 72 / 25.4, name: 'millimetres', ruler: [72 / 2.54, 10, [10, 2]] },
    in: { pt: 72, name: 'inches', ruler: [72, 1, [16, 8, 4, 2]] },
    pt: { pt: 1, name: 'points', ruler: [10, 10, [10, 5, 2]] },
  };
  /** Points as a number in a unit: to about a tenth of a millimetre (`rough`: for reading only). */
  function show(pt, unit, rough) {
    const f = unit === 'mm' || unit === 'pt' ? 10 : unit === 'in' && !rough ? 1000 : 100;
    return String(Math.round(pt / UNITS[unit].pt * f) / f);
  }
  /** Words that speak of centimetres ("Width (cm)", "21 \u00d7 29.7 cm") in another unit. */
  function words(text, unit) {
    if (unit === 'cm') return text;
    const to = (n) => show(parseFloat(n) * UNITS.cm.pt, unit, true);
    return text
      .replace(/(\d+(?:\.\d+)?) \u00d7 (\d+(?:\.\d+)?) cm\b/g, (m, a, b) => `${to(a)} \u00d7 ${to(b)} ${unit}`)
      .replace(/(\d+(?:\.\d+)?) cm\b/g, (m, a) => `${to(a)} ${unit}`)
      .replace(/\bcm\b/g, unit).replace(/\bcentimetres\b/g, UNITS[unit].name);
  }

  // ---- corrections while typing --------------------------------------------------------------
  // (common slips that are never a word themselves)
  const TYPOS = {};
  ('teh the|hte the|thier their|taht that|adn and|nad and|recieve receive|recieved received|beleive believe|freind friend|freinds friends|wich which|whcih which|becuase because|becasue because|' +
   'definately definitely|seperate separate|occured occurred|occuring occurring|untill until|tommorow tomorrow|tommorrow tomorrow|wierd weird|begining beginning|goverment government|enviroment environment|' +
   'neccessary necessary|necesary necessary|accross across|alot a lot|arguement argument|calender calendar|collegue colleague|commitee committee|existance existence|foriegn foreign|greatful grateful|' +
   'happend happened|imediately immediately|independant independent|knowlege knowledge|libary library|occassion occasion|peice piece|posible possible|privelege privilege|realy really|refered referred|' +
   'succesful successful|sucessful successful|suprise surprise|truely truly|wether whether|yuo you|yoru your|abuot about|agian again|alwasy always|befoer before|coudl could|shoudl should|woudl would|' +
   'didnt didn\u2019t|doesnt doesn\u2019t|dont don\u2019t|isnt isn\u2019t|wasnt wasn\u2019t|arent aren\u2019t|werent weren\u2019t|hasnt hasn\u2019t|havent haven\u2019t|hadnt hadn\u2019t|couldnt couldn\u2019t|wouldnt wouldn\u2019t|shouldnt shouldn\u2019t|youre you\u2019re|theyre they\u2019re')
    .split('|').forEach((p) => { const i = p.indexOf(' '); TYPOS[p.slice(0, i)] = p.slice(i + 1); });
  const SHORT = /^(e\.g|i\.e|etc|vs|mr|mrs|ms|dr|prof|st|no|nos|p|pp|pg|tel|fig|approx|dept|ext|min|max|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|[a-z]|[a-z](\.[a-z])+)$/i;
  /** Fonts for computer programs: what is typed in them stays exactly as typed. */
  const CODE = /consol|courier|mono\b|monospace|cascadia (code|mono)|fixedsys|terminal|source code/i;
  const OPENER = /[\s([{<\u2013\u2014\/\u2018\u201c-]$/;
  /** What a straight quotation mark typed after `before` should be. */
  function quote(before, ch, tag) {
    const lang = String(tag || 'en').slice(0, 2), opens = !before || OPENER.test(before);
    if (ch === "'") return opens ? '\u2018' : '\u2019';
    // (French, German... have marks of their own: left as typed)
    if (!['en', 'cy', 'es'].includes(lang)) return ch;
    if (opens) return '\u201c';
    // 12" is inches, unless a quotation is open
    if (/\d$/.test(before) && (before.match(/\u201c/g) || []).length <= (before.match(/\u201d/g) || []).length) return ch;
    return '\u201d';
  }
  const like = (from, to) => (from.length > 1 && from === from.toUpperCase() ? to.toUpperCase() : /^\p{Lu}/u.test(from) ? to[0].toUpperCase() + to.slice(1) : to);
  /** The words before the cursor, just after a word was ended with `sep` (a space, a full stop...,
   * or '\n' for Enter), as they should be. `first`: whether the paragraph's own first word is the
   * start of a sentence (not in a table's cell). Gives { at, len, text } to replace, or null. */
  function correct(before, sep, o, tag, first) {
    if (!/^[\s.,;:!?)\]\u201d"]$/.test(sep)) return null;
    const lang = String(tag || 'en').slice(0, 2);
    const m = /(\S+)$/.exec(before);
    if (!m) return null;
    const open = /^[(["'\u2018\u201c]*/.exec(m[1])[0];
    // (an address, a file name or part of a program is left alone)
    if (/[@\\_=<>{}]|:\/\/|^www\.|\.\p{L}{2,}$/iu.test(m[1]) && !/^--?>$/.test(m[1])) return null;
    let at = m.index + open.length, word = m[1].slice(open.length), start = at;
    const old = before.slice(at);
    if (!word && !open) return null;
    if (o.quotes && open.endsWith('\u2018') && /^(r|n|w|i|u|na|ma|ch|m|th|tis|twas|em|til|cause)$/i.test(word) && (lang === 'cy' || word.length > 1)) {
      // 'r and 'n (Welsh), 'tis: a letter is left out here, nothing is being quoted
      at -= 1; start = at; word = '\u2019' + word;
    }
    if (o.typos) {
      const sign = { '(c)': '\u00a9', '(r)': '\u00ae', '(tm)': '\u2122', '-->': '\u2192', '->': '\u2192' }[(open + word + (sep === ')' ? ')' : '')).toLowerCase()];
      if (sign && sep !== ')') return { at: m.index, len: before.length - m.index, text: sign };
      if (/^\p{L}+$/u.test(word) && lang === 'en') {
        const right = TYPOS[word.toLowerCase()];
        if (right) word = like(word, right);
      }
      if (lang === 'en' && /^i(['\u2019](m|ll|ve|d))?$/.test(word) && /[\s,!?]/.test(sep) && !/[=+*\/<>-]\s*$/.test(before.slice(0, m.index))) word = 'I' + word.slice(1);
    }
    if (o.twocaps && ['en', 'cy'].includes(lang) && /^\p{Lu}{2}\p{Ll}+$/u.test(word) && !/^\p{Lu}{2}s$/u.test(word)) word = word[0] + word[1].toLowerCase() + word.slice(2);
    const lead = before.slice(0, m.index);
    if (o.sentences && /^\p{Ll}/u.test(word) && !/[\p{Lu}\d.]/u.test(word)) {
      const s = /(\S+)\s+$/.exec(lead);
      const last = s ? s[1].replace(/["'\u2019\u201d)\]]+$/, '') : '';
      const ended = s ? /[.!?]$/.test(last) && !/\.\.$/.test(last) && !(last.endsWith('.') && SHORT.test(last.slice(0, -1).replace(/^[(["'\u2018\u201c]+/, ''))) && !/^\d+\.$/.test(last)
        : first && !lead.trim() && sep !== '\n';
      if (ended) word = word[0].toLocaleUpperCase(tag || 'en') + word.slice(1);
    }
    if (o.dashes) {
      const joined = /^(\p{L}[^-]*)--(\p{L}[^-]*)$/u.exec(word);
      if (joined) word = joined[1] + '\u2013' + joined[2];
      const d = /(\S)( )(--?)( )$/.exec(lead);
      if (d && !open && !(/\d/.test(d[1]) && /^\d/.test(word)) && !/[=+*/<>]/.test(d[1])) { start = lead.length - 1 - d[3].length; word = '\u2013 ' + word; }
    }
    const was = before.slice(start);
    return word === was || (start === at && word === old) ? null : { at: start, len: before.length - start, text: word };
  }
  window.OpenPubOptions = { USUAL, UNITS, from, show, words, quote, correct, isCode: (font) => CODE.test(font || '') };
})();
