// Automated check of page parts of one's own (0.3.84: Save as a page part), run inside a debug build:
//   tools\suites.ps1 ownparttest
// (the runner empties out\parts-test, where test runs keep the person's parts, and gives a school
// template folder). Objects with words and a picture are saved from the dialog, shown in the menu,
// put on another page, replaced, shared with the school and deleted. Prints OK / FAIL lines and a SUMMARY.
const T = OpenPubApp.test;
const send = (o) => window.ipc.postMessage(JSON.stringify(o));
const log = (t) => send({ cmd: 'log', text: String(t) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { for (let i = 0; i < (ms || 4000) / 50; i++) { if (f()) return true; await wait(50); } return !!f(); };
const $ = (id) => document.getElementById(id);
const key = (el, k, o) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
let okN = 0, failN = 0;
const check = (name, cond, detail) => {
  if (cond) okN++; else failN++;
  log((cond ? 'OK   ' : 'FAIL ') + name + (!cond && detail !== undefined ? ' -- ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
};
const words = (s) => [s, ...(s.children || [])].map((x) => (x.text ? x.text.paras.map((p) => p.runs.map((r) => r.text).join('')).join('|') : '')).join('');
(async () => {
  try {
    await wait(1200);
    const doc = T.doc(), shapes = (i) => doc.pages[i].shapes;
    T.addPage(); await wait(200);
    const page = T.state().current;
    const openMenu = async () => { T.showTab('insert'); await wait(60); if ($('partpop').hidden) $('partsbtn').click(); await wait(500); };
    const mine = () => [...$('partpop').querySelectorAll('[data-own]')];

    // ---- nothing saved yet
    T.select(page, null);
    await openMenu();
    check('the menu starts with "Your own", and says how to add one', $('partpop').querySelector('h3').textContent === 'Your own' && !mine().length && $('partsave').disabled && /select/.test($('partsave').textContent), $('partpop').textContent.slice(0, 80));
    $('partsbtn').click();

    // ---- an address box and a logo, saved from the dialog
    T.addText(); await wait(80);
    const box = shapes(page).slice(-1)[0];
    Object.assign(box, { x: 60, y: 80, w: 200, h: 60, fill: { color: '#e3edf6', opacity: 1 } });
    box.text.paras = [{ align: 'left', left: 0, right: 0, first: 0, before: 0, after: 0, spacing: 1, runs: [{ text: 'Ysgol Ŵyl, Main Road', font: 'Georgia', size: 14, color: '#1f4e79', bold: true }] }];
    T.addQr('https://www.example.org/part');
    await until(() => shapes(page).length === 2);
    const pic = shapes(page).slice(-1)[0];
    Object.assign(pic, { x: 280, y: 80, w: 60, h: 60, locked: true, link: 'page:next' });
    box.link = 'page:123';
    T.rerender(page);
    T.select(page, box); T.selection().shapes = [box, pic]; T.selection().shape = pic; await wait(50);
    const el = document.querySelectorAll('.sheet')[page] || document.querySelector('.sheet');
    T.partAsk(); await until(() => T.own.school);
    await wait(100);
    check('it asks for a name, and offers the first words', !$('partask').hidden && $('partname').value === 'Ysgol Ŵyl, Main Road' && document.activeElement === $('partname'), $('partname').value);
    check('...staff can share it with the school', !$('partschoolrow').hidden && !$('partschool').checked);
    send({ cmd: 'uiPicture', name: 'ownpart-ask' }); await wait(500);
    $('partname').value = '  '; $('partname').dispatchEvent(new Event('input'));
    check('a part must have a name', $('partok').disabled);
    $('partname').value = 'School: address?'; $('partname').dispatchEvent(new Event('input'));
    key($('partname'), 'Enter');
    check('Enter saves', $('partask').hidden);
    check('it is saved, under a name Windows allows', await until(() => T.own.parts.length === 1) && T.own.parts[0].name === 'School address' && !T.own.parts[0].school, T.own.parts.map((p) => p.name));
    check('...and says where to find it', /School address.*Page parts/.test($('notes').textContent), $('notes').textContent);

    // ---- in the menu, and on another page
    await openMenu();
    const card = mine()[0], img = card && [...card.querySelectorAll('img, image, canvas')], bg = card && card.querySelector('.op-page');
    const loaded = card && (img.length ? await until(() => img.every((i) => i.tagName !== 'IMG' || (i.complete && i.naturalWidth > 0)), 3000) : false);
    check('the menu shows it at the top, with its words and its picture', mine().length === 1 && /Ysgol/.test(card.querySelector('.partpic').textContent.replace(/\u00ad/g, '')) && !!bg && loaded, [mine().length, img && img.length, loaded]);
    check('...and can now save what is selected', !$('partsave').disabled);
    send({ cmd: 'uiPicture', name: 'ownpart-menu' }); await wait(500);
    T.addPage(); await wait(200);
    const p2 = T.state().current, images = T.own.parts[0].shapes.length;
    await openMenu();
    mine()[0].click();
    check('a click puts it on the page', $('partpop').hidden && await until(() => shapes(p2).length === 1));
    const g = shapes(p2)[0];
    check('...as one object, selected and in view, not locked', g.kind === 'group' && g.children.length === 2 && images === 2 && T.selection().shape === g && !g.children[1].locked && Math.abs(g.w - 280) < 1, [g.kind, g.w, g.children && g.children.length]);
    check('...a link to the next page stays; one to a page of another publication doesn\'t', g.children[1].link === 'page:next' && !g.children[0].link, g.children.map((c) => c.link));
    check('...with its words, look and picture', /Ysgol Ŵyl, Main Road/.test(words(g)) && g.children[0].text.paras[0].runs[0].font === 'Georgia' && g.children[0].fill.color === '#e3edf6' && g.children[1].image != null && g.children[1].image !== pic.image);
    const r = await fetch('img/' + g.children[1].image + '?v=t'), r0 = await fetch('img/' + pic.image + '?v=t');
    check('...and the picture is the same one', r.ok && (await r.arrayBuffer()).byteLength === (await r0.arrayBuffer()).byteLength);
    const seqs = doc.pages.flatMap((p) => p.shapes.flatMap((s) => [s, ...(s.children || [])]).map((s) => s.seq));
    check('...every object with a number of its own', new Set(seqs).size === seqs.length);
    T.undo(); await wait(100);
    check('Undo takes it off again', shapes(p2).length === 0);

    // ---- replaced, shared, deleted
    T.goTo(page); await wait(100);
    T.select(page, shapes(page)[0]); await wait(50);
    T.partAsk(); await wait(300);
    $('partname').value = 'school address'; $('partname').dispatchEvent(new Event('input'));
    check('a name that is taken is noticed', $('partok').textContent === 'Replace' && /already/.test($('partsay').textContent));
    $('partschool').checked = true; $('partschool').dispatchEvent(new Event('change'));
    check('...but not across to the school\'s parts', $('partok').textContent === 'Save' && !$('partsay').textContent);
    key($('partname'), 'Escape');
    check('Esc saves nothing', $('partask').hidden && T.own.parts.length === 1);
    T.savePart('School address', false);
    check('saving under the same name replaces it', await until(() => T.own.parts.length === 1 && T.own.parts[0].shapes.length === 1));
    T.savePart('Logo', true);
    check('one for the school is listed as the school\'s', await until(() => T.own.parts.some((p) => p.school && p.name === 'Logo')));
    await openMenu();
    const heads = [...$('partpop').querySelectorAll('h3')].map((h) => h.textContent);
    check('...in a list of its own', heads[0] === 'Your own' && heads[1] === 'From your school' && mine().length === 2, heads);
    // ---- renamed (0.3.95)
    const ren = () => [...$('partpop').querySelectorAll('.partren')], field = () => $('partrename');
    const typeIn = (t) => { field().value = t; field().dispatchEvent(new Event('input', { bubbles: true })); };
    check('each can be renamed', ren().length === 2 && ren()[0].getAttribute('aria-label') === 'Rename School address');
    ren()[0].click(); await wait(80);
    check('...in the menu, with the old name in the box', !$('partpop').hidden && document.activeElement === field() && field().value === 'School address' && field().selectionEnd === 14);
    send({ cmd: 'uiPicture', name: 'ownpart-rename' }); await wait(500);
    typeIn('Office'); T.ownAsk(); await wait(400);
    check('...the list coming again keeps what was typed', !!field() && field().value === 'Office');
    key(field(), 'Escape'); await wait(80);
    check('Esc keeps the name, and the menu open', !$('partpop').hidden && !field() && T.own.parts.some((p) => p.name === 'School address') && document.activeElement.dataset.own === T.own.parts[0].id);
    ren()[0].click(); await wait(60);
    typeIn('  '); key(field(), 'Enter'); await wait(60);
    check('it must have a name', !!field() && /Type a name/.test($('partpop').querySelector('[role=alert]').textContent));
    typeIn('Office: "front" desk'); $('partpop').querySelector('[data-ren="yes"]').click();
    check('it is renamed, with a name Windows allows', await until(() => T.own.parts.some((p) => p.name === 'Office front desk')) && T.own.parts.length === 2 && !T.own.parts.some((p) => p.name === 'School address'), T.own.parts.map((p) => p.name));
    check('...the menu shows it, and says so', !$('partpop').hidden && !field() && /Office front desk/.test(mine()[0].textContent) && document.activeElement === mine()[0] && /now called "Office front desk"/.test($('notes').textContent), $('notes').textContent);
    // with a real mouse and real keys: what is under the pointer gets them
    const cdp = (method, params) => send({ cmd: 'cdp', method, params });
    const press = async (el) => {
      el.scrollIntoView({ block: 'nearest' }); await wait(40);
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      for (const type of ['mousePressed', 'mouseReleased']) cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await wait(200);
    };
    const realKey = async (k, vk, text) => {
      cdp('Input.dispatchKeyEvent', Object.assign({ type: text ? 'keyDown' : 'rawKeyDown', key: k, windowsVirtualKeyCode: vk }, text ? { text } : {}));
      cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: vk });
      await wait(60);
    };
    await press(ren()[0]);
    check('a real click on the pencil opens the box', !!field() && document.activeElement === field() && shapes(page).length > 0);
    const objects = shapes(page).length;
    await realKey('Delete', 46); await realKey('a', 65, 'a'); await realKey('b', 66, 'b'); await realKey('Backspace', 8);
    check('...and real keys go in it, not to the page', !!field() && field().value === 'a' && shapes(page).length === objects, field() && field().value);
    await realKey('Escape', 27);
    check('...Esc closes only the box', !field() && !$('partpop').hidden);
    await press(ren()[0]); await realKey('Z', 90, 'Z'); await press($('partpop').querySelector('[data-ren="yes"]'));
    check('...Rename renames', await until(() => T.own.parts.some((p) => p.name === 'Z')) && !$('partpop').hidden);
    await press(ren()[0]); await realKey('O', 79, 'O'); await realKey('Enter', 13, '\r');
    check('...and so does Enter', await until(() => T.own.parts.some((p) => p.name === 'O')) && !$('partpop').hidden && !field());
    T.savePart('Second', false);
    await until(() => T.own.parts.length === 3);
    ren()[0].click(); await wait(60);
    typeIn('second'); key(field(), 'Enter'); await wait(60);
    check('...never over another', !!field() && /already a page part called "Second"/.test($('partpop').querySelector('[role=alert]').textContent));
    $('partpop').querySelector('[data-ren="no"]').click(); await wait(60);
    const second = T.own.parts.find((p) => p.name === 'Second');
    send({ cmd: 'partRename', id: second.id, name: 'o' }); // (as from a list that is out of date)
    check('...nor when the page didn\'t know', await until(() => /already a page part called/.test($('notes').textContent)) && T.own.parts.filter((p) => !p.school).length === 2, $('notes').textContent);
    send({ cmd: 'partDelete', id: second.id });
    await until(() => T.own.parts.length === 2);
    ren()[1].click(); await wait(60);
    typeIn('School logo'); key(field(), 'Enter');
    check('the school\'s can be renamed by staff', await until(() => T.own.parts.some((p) => p.school && p.name === 'School logo')), T.own.parts.map((p) => p.name));
    ren()[1].click(); await wait(60); typeIn('Logo'); key(field(), 'Enter');
    await until(() => T.own.parts.some((p) => p.school && p.name === 'Logo'));
    ren()[0].click(); await wait(60); typeIn('School address'); key(field(), 'Enter');
    await until(() => T.own.parts.some((p) => p.name === 'School address'));

    const del = () => [...$('partpop').querySelectorAll('.partdel')];
    del()[0].click(); await wait(80);
    check('deleting asks first, with the menu still open', !$('partpop').hidden && /Delete "School address"\?/.test($('partpop').textContent) && document.activeElement.dataset.sure === 'no');
    send({ cmd: 'uiPicture', name: 'ownpart-delete' }); await wait(500);
    $('partpop').querySelector('[data-sure="no"]').click(); await wait(80);
    check('...Keep it keeps it', mine().length === 2);
    del()[0].click(); await wait(60);
    $('partpop').querySelector('[data-sure="yes"]').click();
    check('...Delete deletes it, and the menu shows it gone', await until(() => T.own.parts.length === 1 && mine().length === 1) && T.own.parts[0].name === 'Logo');
    const n = shapes(page).length;
    T.insertOwn('u-' + '00'.repeat(4));
    check('a part that is not there any more says so', await until(() => /can't be read/.test($('notes').textContent)) && shapes(page).length === n, $('notes').textContent);
    T.insertOwn('u-../../x'); await wait(300);
    check('...whatever is asked for', shapes(page).length === n && (await fetch('partimg/u-2e2e/0')).status === 404 && (await fetch('partimg/x')).status === 404);

    // ---- from the right-click menu
    T.select(page, shapes(page)[0]); await wait(50);
    const sh = document.querySelector(`.sheet .op-shape[data-seq="${shapes(page)[0].seq}"]`) || el;
    const q = sh.getBoundingClientRect();
    sh.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: q.left + 5, clientY: q.top + 5 }));
    await wait(80);
    const item = [...$('ctxmenu').querySelectorAll('button')].find((b) => /Save as a page part/.test(b.textContent));
    check('it is on the right-click menu of an object', !!item, $('ctxmenu').textContent.slice(0, 80));
    if (item) { item.click(); await wait(100); check('...and asks for the name', !$('partask').hidden); $('partcancel').click(); }
  } catch (e) {
    failN++;
    log('FAIL threw ' + e + ' ' + String(e.stack || '').split('\n').slice(0, 4).join(' | '));
  }
  log(`SUMMARY ${okN} OK, ${failN} FAIL`);
  send({ cmd: 'dirty', value: false });
  send({ cmd: 'quit' });
})();
