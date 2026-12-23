// Automated check of the spelling check (0.3.86: F7, Home > Spelling), run inside a debug build:
//   tools\suites.ps1 spelltest
// Windows' own spelling service does the checking, so English must be set up on the computer. A
// test run never adds a word to anybody's dictionary (app/src/spell.rs). OK / FAIL lines, SUMMARY.
const T = OpenPubApp.test, aid = (o) => window.ipc.postMessage(JSON.stringify(o)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (t) => aid({ cmd: 'log', text: String(t) });
const $ = (id) => document.getElementById(id);
let okN = 0, failN = 0;
const check = (name, cond, detail) => { if (cond) okN++; else failN++; log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + JSON.stringify(detail) : '')); };
const press = async (key, vk) => { aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: vk } }); aid({ cmd: 'cdp', method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', key, code: key, windowsVirtualKeyCode: vk } }); await wait(80); };
const until = async (f, ms) => { for (let t = 0; t < (ms || 8000); t += 40) { if (f()) return true; await wait(40); } return false; };
const open = () => !$('spellpane').hidden;
const settled = () => open() && ((!$('spword').hidden && !$('spchange').disabled) || !$('spdone').hidden);
const word = () => ($('spword').hidden ? null : $('spctx').querySelector('b').textContent);
const words = (o) => o.paras.map((p) => p.runs.map((r) => r.text).join('')).join('/').replace(/\u00ad/g, '');
const go = async (id) => { const was = T.spell().now; $(id).click(); await until(() => T.spell().now !== was && settled()); };
(async () => {
  try {
    await wait(1200);
    T.quiet(true);
    aid({ cmd: 'new', width: 595.3, height: 841.9 });
    await until(() => T.doc() && T.doc().pages.length === 1 && !T.doc().pages[0].shapes.length && !T.state().busy);
    await wait(400);
    const shapes = (p) => T.doc().pages[p].shapes;
    const box = async (p, y, paras, more) => {
      T.addText(); await wait(120); T.commitEdit();
      const s = T.state().sel.shape, para = s.text.paras[0], base = Object.assign({}, para.runs[0], { lang: 0x809 });
      s.x = 60; s.y = y; s.w = 400; s.h = 70;
      s.text.paras = paras.map((runs) => Object.assign({}, para, { runs: [].concat(runs).map((r) => Object.assign({}, base, typeof r === 'string' ? { text: r } : r)) }));
      T.select(p, s); T.format({ italic: false }); await wait(80);
      return s;
    };
    const a = await box(0, 60, ['We recieve letters. ICTT is in room 7Bx, see www.exampel.com or a.jonse@exampel.com.', ['the ', { text: 'garde', bold: true }, 'nn is lovely']]);
    T.addTable(2, 2); await wait(150); T.commitEdit();
    const t = shapes(0)[shapes(0).length - 1];
    t.y = 300; t.table.cells[1].paras[0].runs[0].text = 'recieve'; t.table.cells[1].paras[0].runs[0].lang = 0x809;
    T.select(0, t); T.format({ italic: false });
    T.addWordArt(); await wait(250);
    const wa = shapes(0).find((s) => s.wordart);
    wa.wordart.text = 'Summmer Fair'; wa.y = 420;
    T.select(0, wa); T.nudge(0, 1);
    T.addPage(); await wait(200);
    const b = await box(1, 60, ['It was the the best. Please recieve it. Colour and centre are fine.', [{ text: 'zzqq mots', lang: 0x999 }]]);
    T.goTo(0); T.select(0, null); await wait(200);

    // F7, while typing
    T.startEdit(0, a, a.text); await wait(100);
    await press('F7', 118);
    await until(settled);
    check('F7 opens the spelling check, also while typing', open() && !T.state().editing);
    check('the first word is shown with the words round it', word() === 'recieve' && /We recieve letters/.test($('spctx').textContent), $('spctx').textContent);
    check('it is marked on the page and its box selected', CSS.highlights.has('op-find') && T.state().sel.shape === a);
    check('the best suggestion is ready to use', $('spto').value === 'receive' && $('splist').value === 'receive' && document.activeElement === $('spto'), $('spto').value);
    const rect = $('spellpane').getBoundingClientRect();
    check('the pane is inside the window', rect.top >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth, [rect.top, rect.bottom, innerHeight]);
    aid({ cmd: 'uiPicture', name: 'spelling' }); await wait(500);

    const undo = T.state().undo;
    await press('Enter', 13); await until(() => word() !== 'recieve' && settled());
    check('Enter changes it, as one step to undo', words(a.text).startsWith('We receive letters') && T.state().undo === undo + 1, words(a.text));
    check('short capitals, room numbers and addresses are left alone; the next word is in two looks', word() === 'gardenn', word());
    $('spto').value = 'garden'; await go('spchange');
    check('a word half in bold is changed whole', words(a.text).endsWith('/the garden is lovely') && a.text.paras[1].runs.some((r) => r.bold && /garden/.test(r.text)), a.text.paras[1].runs);

    // the rest, in the order they come: a table, WordArt, the next page
    const seen = [];
    for (let i = 0; i < 6 && word(); i++) {
      seen.push(($('spkind').textContent.startsWith('The same') ? '2x ' : '') + word());
      if (word() === 'recieve') {
        const u = T.state().undo; await go('spall');
        check('Change all changes a table and another page together, as one step', words(t.table.cells[1]) === 'receive' && /Please receive it/.test(words(b.text)) && T.state().undo === u + 1, [words(t.table.cells[1]), words(b.text)]);
      } else if (word() === 'Summmer') {
        check('WordArt is checked too', T.state().sel.shape === wa);
        $('spto').value = 'Summer'; await go('spchange');
        check('and changed', wa.wordart.text === 'Summer Fair', wa.wordart.text);
      } else if (word() === 'the') {
        check('a repeated word can be deleted', $('spchange').textContent === 'Delete one' && $('spto').hidden && $('spadd').hidden);
        await go('spchange');
        check('with its space', words(b.text).startsWith('It was the best.'), words(b.text));
      } else { seen.push('?'); await go('spskip'); }
    }
    check('every mistake is found once, and nothing else', JSON.stringify([...seen].sort()) === JSON.stringify(['2x the', 'Summmer', 'recieve']), seen);
    check('it says when it is finished, and how many were changed', /finished\. 6 words were changed/.test($('spmsg').textContent) && !$('spdone').hidden, $('spmsg').textContent);
    aid({ cmd: 'uiPicture', name: 'spelling-done' }); await wait(500);
    await press('Escape', 27);
    check('Esc closes it and the mark goes', !open() && !CSS.highlights.has('op-find'));

    // ignoring, adding, a page changed meanwhile
    a.text.paras[0].runs[0].text = 'A florble and a florble and a wibblet.';
    T.select(0, a); T.format({ italic: false });
    T.showTab('home'); $('spellbtn').click(); await until(settled);
    check('the button on Home opens it', word() === 'florble', word());
    await go('spskip'); check('Ignore leaves one and finds the next like it', word() === 'florble' && T.spell().now.o > 5, T.spell().now && T.spell().now.o);
    await go('spskipall'); check('Ignore all leaves the rest', word() === 'wibblet', word());
    T.undo(); await wait(200); // (the page goes back under it)
    $('spto').value = 'rabbit'; $('spchange').click(); await until(settled, 3000); await wait(200);
    check('a page changed meanwhile is looked at again, not written over', !/rabbit/.test(words(shapes(0)[0].text)), words(shapes(0)[0].text));
    T.redo(); await wait(200); T.hideSpelling();
    T.showSpelling(); await until(settled);
    check('ignored words stay ignored in this publication', word() === 'wibblet', word());
    await go('spadd'); check('Add to dictionary leaves the word and goes on', !word() && /finished/.test($('spmsg').textContent), $('spmsg').textContent);
    T.hideSpelling();

    // a language this computer can't check
    const s = shapes(0)[0];
    s.text.paras[0].runs[0].text = 'takk skal du'; s.text.paras[0].runs[0].lang = 0x43f; // (Kazakh)
    T.select(0, s); T.format({ italic: false });
    T.showSpelling(); await until(settled);
    check('a language that is not set up is said, not marked wrong', !word() && (/was not checked/.test($('spmsg').textContent) || OpenPub.langTag(0x43f) === ''), $('spmsg').textContent);
    T.hideSpelling();

    // the master page: checked while it is open, and put right on every page
    s.text.paras[0].runs[0].lang = 0x809; s.text.paras[0].runs[0].text = 'Fine.';
    T.goTo(0); T.setMasterMode(true); await wait(300);
    await box(0, 700, ['Our scchool']);
    T.showSpelling(); await until(settled);
    check('on the master page, its own words are checked', word() === 'scchool', word());
    $('spto').value = 'school'; await go('spchange');
    check('and it says that was the master page only', /master page only/.test($('spmsg').textContent), $('spmsg').textContent);
    T.hideSpelling(); T.setMasterMode(false); await wait(300);
    const heads = T.doc().pages.map((pg) => pg.shapes.filter((x) => x.from_master && x.text).map((x) => words(x.text)));
    check('the change is on every page', heads.length === 2 && heads.every((h) => h[0] === 'Our school'), heads);
    T.showSpelling(); await until(settled);
    check('from a page, the check is the pages\u2019 own words', !word() || word() === 'wibblet', word());
    T.hideSpelling();

    // a word near the end of a long publication: how long it takes
    const long = shapes(1)[0], line = 'The quick brown fox jumps over the lazy dog near the river bank. ';
    long.text.paras = Array.from({ length: 1500 }, () => ({ ...long.text.paras[0], runs: [{ ...long.text.paras[0].runs[0], text: line }] }));
    const t0 = performance.now();
    T.showSpelling(); await until(settled, 20000);
    const ms = Math.round(performance.now() - t0);
    log('18,000 words were checked in ' + ms + ' ms');
    check('a long publication is checked in a few seconds', settled() && ms < 8000, ms);
    T.hideSpelling();
  } catch (e) { check('no error', false, String(e && e.stack || e)); }
  log(`SUMMARY ${okN} OK, ${failN} failed`);
  aid({ cmd: 'dirty', value: false });
  aid({ cmd: 'quit' });
})();
