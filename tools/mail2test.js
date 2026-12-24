// with: realinput.js
// The Mailings tab's additions (0.4.10): leaving people out, finding them, going to a number, an
// address in one go, and no blank lines where somebody has nothing for a line of it.
//   tools\suites.ps1 mail2test
const LIST = 'First name\tSurname\tAddress 1\tAddress 2\tTown\tPostcode\nSiân\tJones\t1 High Street\tTreorci\tRhondda\tCF42 1AA\nBo\tLee\t2 Mill Lane\t\tCardiff\tCF10 1AA\nAda\tKhan\t3 Park Road\t\tBarry\tCF62 1AA\nIoan\tRees\t4 The Row\tFlat 2\tPorth\tCF39 1AA';
const load = async (t) => { await tap('t-mail'); await tap('maillist'); await wait(150); $('listtext').value = t; $('listtext').dispatchEvent(new Event('input')); await click(mid($('listok'))); await wait(200); };
const text = (s) => words(s.text), out = (how) => T.mergedPages(how);
const shown = (s) => [...el(s).querySelectorAll('.op-para')].filter((p) => p.offsetHeight > 0).map((p) => p.textContent.replace(/[\u00ad\u200b\u2060]/g, '').trim());
const seen = (e) => !!e && e.getClientRects().length > 0;
suite([
  ['the address', async () => {
    T.doc().pages.length = 1; T.doc().pages[0].shapes.length = 0; T.goTo(0); T.rerender(0); await wait(200);
    await load(LIST); check('the numbers wait for a list', !$('mailno').disabled && $('mailwho').textContent === 'of 4' && $('mailno').value === '' && !$('mailfirst').disabled && $('mailskip').disabled);
    await tap('fieldbtn'); await wait(150); const b = $('fieldaddr'); check('Insert field offers the whole address', !!b && seen(b));
    await click(mid(b)); await wait(400); const s = shapes()[0]; check('a line for each part, first name and surname on one', s && s.text.paras.length === 5 && text(s) === '# #/#/#/#/#' && s.text.paras[0].runs.filter((r) => r.field).map((r) => r.field).join() === 'merge:First name,merge:Surname', s && text(s));
    check('in the order of an address', s.text.paras.map((p) => p.runs.find((r) => r.field).field.slice(6)).join() === 'First name,Address 1,Address 2,Town,Postcode');
    await tap('mailprev'); await wait(250); check('the preview has every line for one who has them all', shown(s).join('/') === 'Siân Jones/1 High Street/Treorci/Rhondda/CF42 1AA', shown(s));
    await tap('mailnext'); await wait(250); check('and no blank line for one who has not', shown(s).join('/') === 'Bo Lee/2 Mill Lane/Cardiff/CF10 1AA', shown(s));
    const p = out(false); check('the copies are the same', p.length === 4 && text(p[1].shapes[0]) === 'Bo Lee/2 Mill Lane/Cardiff/CF10 1AA' && text(p[0].shapes[0]).split('/').length === 5, p.map((q) => text(q.shapes[0])));
    check('the publication keeps all its lines', shapes()[0].text.paras.length === 5);
    await dbl(letter(s, 'Cardiff', 2)); await wait(250); { await press('End', CTRL); await type('!'); T.commitEdit(); await wait(200); check('what is typed after the last field is there', /#!$/.test(text(live(s))), text(live(s))); check('typing with the preview on keeps the hidden line', live(s).text.paras.length === 5 && live(s).text.paras[2].runs.some((r) => r.field === 'merge:Address 2'), live(s).text.paras.map((q) => q.runs.map((r) => r.field || r.text))); await press('z', CTRL); await wait(200); }
    T.select(page(), null); if (T.mail.at == null) await tap('mailprev'); await wait(150);
  }],
  ['going to a person', async () => {
    await tap('t-mail'); await fill('mailno', 3); check('a number goes to that row', T.mail.at === 2 && $('mailno').value === '3', [T.mail.at, $('mailno').value]);
    await fill('mailno', 99); check('one too high goes to the last', T.mail.at === 3 && $('mailno').value === '4' && $('mailend').disabled && $('mailnext').disabled);
    await fill('mailno', 'x'); check('what is not a number changes nothing', T.mail.at === 3 && $('mailno').value === '4', $('mailno').value);
    await tap('mailfirst'); check('first', T.mail.at === 0 && $('mailfirst').disabled && $('mailno').value === '1', [T.mail.at, $('mailno').value]); await tap('mailend'); check('last', T.mail.at === 3 && $('mailno').value === '4');
    await tap('mailfind'); await wait(200); check('Find has the cursor and shows the list', document.activeElement === $('mailfindq') && document.querySelectorAll('#mailfindlist button').length === 4);
    await type('sian'); await wait(150); check('an accent does not matter', document.querySelectorAll('#mailfindlist button').length === 1); await press('Enter'); await wait(200); check('Enter goes to the first found', T.mail.at === 0 && $('mailfindpop').hidden, T.mail.at);
    await tap('mailfind'); await wait(200); await type('khan'); await wait(150); await click(mid(document.querySelector('#mailfindlist button'))); await wait(200); check('or a click', T.mail.at === 2);
    await tap('mailfind'); await wait(200); await type('zzz'); await wait(150); check('nobody found is said', !document.querySelector('#mailfindlist button') && /Nobody/.test($('mailfindlist').textContent)); await press('Escape'); await wait(80); check('Esc closes it', $('mailfindpop').hidden);
  }],
  ['leaving out', async () => {
    await fill('mailno', 2); await tap('mailskip'); await wait(100); check('the person shown is left out', $('mailskip').getAttribute('aria-pressed') === 'true' && $('mailcount').textContent === '4 rows, 1 left out', $('mailcount').textContent);
    await tap('mailnext'); check('the next is not', $('mailskip').getAttribute('aria-pressed') === 'false');
    let p = out(false); check('no copy for them', p.length === 3 && !JSON.stringify(p).includes('Mill Lane'), p.length); check('nor when a page is filled, or a catalogue made', !JSON.stringify(out(true)).includes('Mill Lane') && !JSON.stringify(out('catalogue')).includes('Mill Lane'));
    await load(LIST.replace('3 Park Road', '30 Park Road')); check('the same list again leaves them out still', $('mailcount').textContent === '4 rows, 1 left out', $('mailcount').textContent);
    T.mail.list.rows.forEach((r) => T.mail.skip.add(r)); T.makeCopies(false); await wait(200); check('with everybody left out it says so and makes nothing', !T.mail.made && /Everybody/.test($('notes').textContent), [T.mail.made, $('notes').textContent]); T.mail.skip.clear();
    await fill('mailno', 2); check('and back', out(false).length === 4);
    await load('Thing\tPrice\nBook\t3\nPen\t1'); await tap('fieldbtn'); await wait(120); check('a list without an address offers none', !$('fieldaddr')); await press('Escape');
  }],
  ['the cursor beside a field', async () => {
    T.mail.list = OpenPubMerge.parse('First name\tSurname\nSiân\tJones'); T.showPerson(null); T.showTab('mail');
    const fresh = async (kind) => {
      T.commitEdit(); T.select(page(), null); T.doc().pages[page()].shapes = []; T.rerender(page()); await wait(80); T.addText(); await wait(150);
      if (kind === 'name') { $('fieldbtn').click(); await wait(60); document.querySelector('#fieldlist button').click(); } else T.insertPageNumber();
      await wait(120); T.commitEdit(); T.select(page(), null); await wait(600); return shapes()[0];
    };
    const box = (s) => el(s).querySelector('[data-field]').getBoundingClientRect(), got = () => text(live(shapes()[0]));
    for (const kind of ['name', 'page']) {
      let s = await fresh(kind), f = box(s); await dbl([f.right - 2, f.top + f.height / 2]); await wait(150); await press('ArrowRight'); await type('!'); T.commitEdit(); await wait(80); check(kind + ': typed after it', got() === '#!', got());
      s = await fresh(kind); f = box(s); T.select(page(), s); await wait(60); await click([f.left + 1, f.top + f.height / 2]); await wait(600); if (!S().editing) await click([f.left + 1, f.top + f.height / 2]); await wait(150); await type('To '); T.commitEdit(); await wait(80); check(kind + ': typed before it, with a click on its start', got() === 'To #', got());
    }
    { // Enter, Ctrl+End and Backspace beside a field at the end of a line
      const put = async () => { $('fieldbtn').click(); await wait(60); document.querySelector('#fieldlist button').click(); await wait(100); };
      T.commitEdit(); T.select(page(), null); T.doc().pages[page()].shapes = []; T.rerender(page()); await wait(80); T.addText(); await wait(150);
      await put(); await press('Enter'); await type('next'); await press('Enter'); await put(); await press('Enter'); await put(); T.commitEdit(); await wait(80);
      check('Enter straight after a field starts a new line', got() === '#/next/#/#', got());
      const s = shapes()[0]; T.select(page(), null); await wait(600); await dbl(letter(s, 'next', 1)); await wait(150); await press('End', CTRL); await type('!'); T.commitEdit(); await wait(80); check('Ctrl+End goes past the last field', got() === '#/next/#/#!', got());
      T.select(page(), null); await wait(600); await dbl(letter(s, 'next', 1)); await wait(150); await press('End', CTRL); await press('Backspace'); await press('Backspace'); await type('x'); T.commitEdit(); await wait(80); check('one Backspace takes out a field', got() === '#/next/#/x', got());
    }
    const s = await fresh('name'); let f = box(s); await dbl([f.left + 30, f.top + f.height / 2]); await wait(200); f = box(s); await dbl([f.left + 30, f.top + f.height / 2]); await wait(200); check('a double-click selects all of it', /First name/.test(selText()), selText());
    await type('Bo'); T.commitEdit(); await wait(80); check('and typing takes its place', got() === 'Bo', got());
  }],
  ['words after a field stay words', async () => {
    const clear = async () => { T.commitEdit(); T.select(page(), null); T.doc().pages[page()].shapes = []; T.rerender(page()); await wait(80); T.addText(); await wait(150); };
    const put = async (n) => { $('fieldbtn').click(); await wait(60); document.querySelectorAll('#fieldlist button')[n || 0].click(); await wait(100); }, runs = () => live(shapes()[0]).text.paras.map((p) => p.runs.map((r) => (r.field ? '#' : '') + r.text));
    await clear(); await put(); await press('Enter'); await type('x'); await press('Backspace'); await type('Cardiff'); T.commitEdit(); await wait(80);
    check('typed on a line that was emptied under a field', live(shapes()[0]).text.paras.length === 2 && live(shapes()[0]).text.paras[1].runs.every((r) => !r.field) && text(live(shapes()[0])) === '#/Cardiff', runs());
    const s = shapes()[0]; T.select(page(), null); await wait(600); await dbl(letter(s, 'Cardiff', 1)); await wait(150); await press('ArrowUp'); await press('End'); await press('ArrowLeft', SHIFT); check('one Shift+Left takes the field', /First name/.test(selText()), selText());
    const clipEv = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }); await press('End'); getSelection().modify('extend', 'backward', 'character'); if (!selText().replace(/\u200b/g, '')) { document.activeElement.dispatchEvent(clipEv); check('nothing real selected: nothing is copied', !clipEv.clipboardData.types.length, [...clipEv.clipboardData.types]); }
    await press('End'); await press('b', CTRL); await press('ArrowDown'); await press('ArrowUp'); await press('End'); await press('Enter'); await type('new'); T.commitEdit(); await wait(80); check('a look chosen there and not used leaves Enter working', text(live(s)) === '#/new/Cardiff', text(live(s)));
  }],
  ['what a person has nothing for', async () => {
    await load(LIST); T.commitEdit(); T.doc().pages[page()].shapes = []; T.rerender(page()); await wait(80); await tap('fieldbtn'); await wait(150); await click(mid($('fieldaddr'))); await wait(300); T.commitEdit(); T.showPerson(1); await wait(700);
    const s = shapes()[0]; await dbl(letter(s, 'Cardiff', 2)); await wait(150); await press('Home'); await press('Backspace'); T.commitEdit(); await wait(100);
    check('Backspace in the next line does not take out a line unseen', live(s).text.paras.some((p) => p.runs.some((r) => r.field === 'merge:Address 2')), text(live(s)));
    // a sign alone in its box, and numbers down the side
    const p0 = live(s).text.paras[0], r0 = Object.assign({}, p0.runs[0], { field: undefined }), P = (b, ...r) => Object.assign({}, p0, b ? { bullet: b } : {}, { runs: r.map((x) => Object.assign({}, r0, x[0] === '«' ? { text: '#', field: 'merge:' + x.slice(1) } : { text: x })) });
    live(s).text.paras = [P(null, '£', '«Address 2')]; check('a box of its own keeps no sign in the copy', text(out(false)[1].shapes[0]) === '' && text(out(false)[0].shapes[0]) === '£Treorci', out(false).map((q) => text(q.shapes[0])));
    live(s).text.paras = [P({ number: 'decimal', start: 4 }, '«Address 2'), P({ number: 'decimal' }, '«Town'), P({ number: 'decimal' }, '«Postcode')]; T.rerender(page()); T.showPerson(1); await wait(200);
    const nos = (e) => [...e.querySelectorAll('.op-para')].filter((p) => p.offsetHeight > 0).map((p) => (p.querySelector('.op-bullet') || {}).textContent || '').map((t) => parseInt(t, 10)).join(); check('the preview numbers the lines that are there', nos(el(s)) === '4,5', nos(el(s)));
    check('and so do the copies', out(false)[1].shapes[0].text.paras.map((p) => p.bullet.start || 0).join() === '4,0', out(false)[1].shapes[0].text.paras.map((p) => p.bullet));
  }],
  ['the number box and the buttons', async () => {
    await load(LIST); T.showPerson(0); await wait(100); T.mail.skip.clear();
    const typed = async (n) => { await click(mid($('mailno'))); await press('a', CTRL); await type(String(n)); };
    await typed(3); await tap('mailskip'); await wait(150); check('Leave out is for the number just typed', T.mail.at === 2 && T.mail.skip.has(T.mail.list.rows[2]) && T.mail.skip.size === 1 && $('mailno').value === '3', [T.mail.at, $('mailno').value]); await tap('mailskip');
    await typed(2); await tap('mailnext'); await wait(150); check('Next goes on from it', T.mail.at === 2 && $('mailno').value === '3', [T.mail.at, $('mailno').value]);
    await typed(1); await tap('mailprev'); await wait(150); check('Preview still turns the preview off', T.mail.at == null && $('mailno').value === '', [T.mail.at, $('mailno').value]); await typed(3); await tap('mailprev'); await wait(150); check('with the preview off, Preview starts at the number typed', T.mail.at === 2 && $('mailno').value === '3', [T.mail.at, $('mailno').value]); T.showPerson(null);
  }],
  ['the list again', async () => {
    const twice = 'First name\tSurname\nBo\tLee\nAda\tKhan\nBo\tLee'; T.mail.skip.clear(); await load(twice); T.showPerson(2); await tap('mailskip'); await load(twice); check('one of two the same: one is left out', T.mail.skip.size === 1, T.mail.skip.size);
    T.mail.skip.clear(); T.mail.skip.add(T.mail.list.rows[1]); await load('Table\tSurname\tFirst name\n5\tLee\tBo\n6\tKhan\tAda'); check('a column more, and in another order', T.mail.skip.size === 1 && T.mail.skip.has(T.mail.list.rows[1]), T.mail.skip.size);
    await load('Table\tSurname\tFirst name\n5\tLee\tBo\n6\tKhan\tAdah'); check('somebody who is not there as before is said', T.mail.skip.size === 0 && /left out before is not on this list/.test($('notes').textContent), $('notes').textContent);
    { // words that fit two people don't say which of them was left out
      await load('First name\tSurname\tClass\nBo\tLee\t5A\nAda\tKhan\t5A\nSian\tJones\t5B'); T.mail.skip.clear(); T.mail.skip.add(T.mail.list.rows[1]); await load('Name\tClass\tTable\nBo Lee\t5A\t1\nAda Khan\t5A\t2\nSian Jones\t5B\t3');
      check('nobody else is left out in their place', T.mail.skip.size === 0 && /left out before is not on this list/.test($('notes').textContent), [T.mail.skip.size, $('notes').textContent]);
    }
    { // both of two who share their words, and somebody from another list altogether
      await load('Pupil\tClass\nBo Lee\t5A\nBo Lee\t5A\nSian Jones\t5B'); T.mail.skip.clear(); T.mail.skip.add(T.mail.list.rows[0]); T.mail.skip.add(T.mail.list.rows[1]); await load('Pupil\tClass\tEmail\nBo Lee\t5A\ta@x\nBo Lee\t5A\tb@x\nSian Jones\t5B\tc@x');
      check('two who are both left out stay so', T.mail.skip.size === 2 && !T.mail.skip.has(T.mail.list.rows[2]), T.mail.skip.size);
      await load('First name\tClass\nSian\t5B\nBo\t5A'); T.mail.skip.clear(); T.mail.skip.add(T.mail.list.rows[0]); await load('Name\tClass\nTom Fox\t5B\nBo Lee\t5A');
      check('a class alone does not say who somebody is', T.mail.skip.size === 0 && /left out before is not/.test($('notes').textContent), [T.mail.skip.size, $('notes').textContent]);
    }
    { // the warning stays when the program has read the pictures again
      T.mail.lost = 'One of those left out before is not on this list as they were.'; T.mail.asking = { names: ['a.png'], list: T.mail.list }; OpenPubApp.mergePictures({ folder: 'pictures', list: [null] }); await wait(100);
      check('the pictures do not hide the warning', /left out before/.test($('notes').textContent) && /None of the pictures/.test($('notes').textContent) && !T.mail.lost, $('notes').textContent); T.mail.folder = null; T.mail.pics = null;
    }
  }],
  ['addresses of every kind', async () => {
    const of = (h) => { T.mail.list = OpenPubMerge.parse(h.join('\t') + '\n' + h.map(() => 'x').join('\t')); return (T.addressLines() || []).map((l) => l.join('+')).join('/'); };
    for (const [h, want] of [[['Surname', 'Forename', 'Address 1', 'Town', 'Postcode'], 'Forename+Surname/Address 1/Town/Postcode'], [['First name', 'Surname', 'Parent name', 'Address 1', 'Postcode'], 'First name+Surname/Address 1/Postcode'], [['Name', 'First name', 'Surname', 'Address', 'Postcode'], 'First name+Surname/Address/Postcode'], [['Parent name', 'Address', 'Postcode'], 'Parent name/Address/Postcode'], [['Surname', 'Name', 'Address 1', 'Postcode'], 'Name+Surname/Address 1/Postcode'], [['Enw', 'Cyfenw', 'Cyfeiriad 1', 'Cod post'], 'Enw+Cyfenw/Cyfeiriad 1/Cod post'], [['Full name', 'Surname', 'Address', 'Postcode'], 'Full name/Address/Postcode'],
      [['Name', 'Address 1', 'Address 2', 'Address 3', 'Address 4', 'Address 5', 'Postcode'], 'Name/Address 1/Address 2/Address 3/Address 4/Address 5/Postcode'], [['Name', 'Street', 'House number', 'Town', 'House name'], 'Name/House name/House number+Street/Town'], [['Enw', 'Cyfeiriad 1', 'Tref', 'Cod post'], 'Enw/Cyfeiriad 1/Tref/Cod post'], [['Name', 'Marks'], '']]) check('address from ' + h.join(', '), of(h) === want, of(h));
    T.mail.list = OpenPubMerge.parse('Name\tSurname\tAddress\tPostcode\nBo Lee\tLee\t1 High Street\tCF42 1AA\nAda Khan\tKhan\t2 Mill Lane\tCF10 1AA'); check('a whole name does not get its surname twice', JSON.stringify(T.addressLines()) === '[["Name"],["Address"],["Postcode"]]', T.addressLines());
  }],
  ['lines that stay', async () => {
    T.addText(); await wait(100); await type('x'); T.commitEdit();
    const p0 = shapes()[shapes().length - 1].text.paras[0], run = (o) => Object.assign({}, p0.runs[0], { text: '', field: undefined }, o), P = (r) => Object.assign({}, p0, { runs: r }), E = OpenPub.emptyLine, v = (n) => ({ a: '', b: 'x' }[n]);
    check('words, or something there, keep a line', !E(P([run({ text: 'Dear ' }), run({ field: 'merge:a' })]), v) && !E(P([run({ field: 'merge:a' }), run({ field: 'merge:b' })]), v) && E(P([run({ field: 'merge:a' }), run({ text: ', ' })]), v));
    check('so does an ordinary empty line, and a name the list has not got', !E(P([run({ text: '' })]), v) && !E(P([run({ field: 'merge:zz' })]), v));
  }],
]);
