// OpenPub shell: ribbon, page list, zoom, and editing. The page drawing itself is in render.js.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const view = $('view'), pagesEl = $('pages'), thumbsEl = $('thumbs');
  const PX = 96 / 72; // css px per point
  const CM = 72 / 2.54; // points per centimetre
  let prefs = OpenPubOptions.from(); // File > Options (0.4.8); sizes are shown in prefs.unit
  const LIST_INDENT = 72 / 2.54; // hanging indent of bulleted/numbered paragraphs, as Publisher uses

  let doc = null;
  let version = 0;
  let zoomMode = 'fit-width';
  let scale = 1;
  let current = 0;
  let sheets = [];   // { el, clip, index, rendered, visible }
  let thumbs = [];
  let observer = null;
  let thumbObserver = null;

  let sel = null;       // { page, shape, shapes }  selected shapes of one page (`shape`: the one picked last)
  let cellSel = null;   // { page, shape, anchor, r0, r1, c0, c1 }  selected cells of the selected table
  let editing = null;   // { flow, owner, shape, page, before }  text being typed into
  let textSel = null;   // { owner, shape, page, a:{p,o}, b:{p,o} }  last text selection
  let undoStack = [], redoStack = [];
  let dirty = false;
  let nextSeq = 1000000;
  let busy = false;     // printing / exporting
  let masterMode = false;   // only master-page items can be picked; changes reach every page using the master
  let masterBase = null;    // { page, peers }  the pages a master-page change has to be copied to
  let cropMode = false;
  let pubMark = '';         // changes with every publication opened: what is copied in one says where from
  let clip = null;          // { shapes, page, text, n, cut, time }  shapes copied with Ctrl+C / Ctrl+X
  let extClipTime = 0;      // when the system clipboard may last have changed outside the shape clipboard
  let replaceTarget = null; // { page, shape }  picture waiting for its replacement
  let quiet = false;        // automated checks: don't open file dialogs
  const pen = { color: '#000000', width: 1 }; // table borders

  let heldSends = null; // (automated checks: saving, opening and printing are noted, not done)
  function send(msg) {
    if (heldSends && ['save', 'saveAs', 'open', 'print'].includes(msg.cmd)) { heldSends.push(msg.cmd); return; }
    if (window.ipc) window.ipc.postMessage(JSON.stringify(msg));
  }
  // (while a PDF is made: each picture asked for only as large as it is shown - picturePixels)
  let pdfMax = null;
  // (and the see-through pictures sent as a JPEG with a mask, which a PDF stores far smaller -
  // see split.json)
  let pdfSplit = null;
  const split = (i) => !!(pdfMax && pdfSplit && pdfSplit.has(i) && pdfMax.get(i));
  const imageUrl = (i) => 'img/' + i + '?v=' + version + (pdfMax && pdfMax.get(i) ? '&max=' + pdfMax.get(i) : '') + (split(i) ? '&part=color' : '');
  const imageMask = (i) => (split(i) ? 'img/' + i + '?v=' + version + '&max=' + pdfMax.get(i) + '&part=mask' : null);
  /** Before printing or a PDF: how large each picture is sent, and which go as a JPEG and a mask
   * (their masks loaded first: a mask still loading when the page is printed would be left out). */
  async function preparePictures(dpi) {
    pdfMax = picturePixels(dpi);
    pdfSplit = null;
    try {
      const q = [...pdfMax].filter(([, m]) => m > 0).map(([i, m]) => i + ':' + m).join(',');
      const list = q ? await (await fetch('split.json?q=' + q)).json() : [];
      // (one behind a page or filling a shape has no mask to go with it: it goes whole, 0.4.10)
      pdfSplit = new Set((Array.isArray(list) ? list : []).filter((i) => !pdfMax.fills.has(i)));
      await Promise.all([...pdfSplit].map((i) => {
        const im = new Image();
        im.src = imageMask(i);
        return im.decode().catch(() => { pdfSplit.delete(i); });
      }));
    } catch (e) {
      pdfSplit = null;
    }
  }
  const k = () => PX * scale; // screen px per point
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const rad = (d) => d * Math.PI / 180;
  const normDeg = (a) => ((a % 360) + 360) % 360;

  // ---- layout ------------------------------------------------------------------------------

  const spreadOn = () => $('spread').checked;

  /** The rows of the two-page view, as [left, right] page indexes (-1 = no page there). Like a
   * printed booklet (and Publisher's two-page view): page 1 on its own on the right, then
   * even | odd pairs. A two-page publication (a sheet's front and back) shows as one pair. */
  function spreadRows(n) {
    if (n <= 2) return [[0, n > 1 ? 1 : -1]];
    const rows = [[-1, 0]];
    for (let i = 1; i < n; i += 2) rows.push([i, i + 1 < n ? i + 1 : -1]);
    return rows;
  }
  /** The first page of the spread before / after the one showing page `i`. */
  function spreadStep(i, dir) {
    const rows = spreadRows(doc.pages.length);
    const r = rows.findIndex((row) => row.includes(i));
    const to = rows[Math.max(0, Math.min(rows.length - 1, r + dir))];
    return to[0] >= 0 ? to[0] : to[1];
  }

  function computeScale() {
    if (!doc) return 1;
    if (zoomMode !== 'fit-width' && zoomMode !== 'fit-page') return parseFloat(zoomMode) || 1;
    const across = spreadOn() ? 2 : 1;
    const availW = Math.max(100, view.clientWidth - 44);
    const availH = Math.max(100, view.clientHeight - 44);
    const sw = availW / (doc.width * PX * across);
    if (zoomMode === 'fit-width') return sw;
    return Math.min(sw, availH / (doc.height * PX));
  }

  function renderSheet(s, force) {
    if (s.rendered === scale && !force) return;
    s.clip.textContent = '';
    let wrap;
    try {
      wrap = OpenPub.renderPage(doc, s.index, { scale, imageUrl, imageMask, editable: true, allNumbers: masterMode && document.body.classList.contains('master-mode') }); // (not on paper)
      s.clip.appendChild(wrap);
      wrap.opFinish();
    } catch (e) {
      // (something in the page OpenPub can't draw: say so, and carry on with the other pages)
      s.clip.textContent = '';
      s.rendered = scale;
      showNotes([`Page ${s.index + 1} couldn't be drawn: ${e && e.message ? e.message : e}`]);
      return;
    }
    markOverflow(s, wrap);
    openHollow(wrap);
    drawFrames(wrap, scale);
    if (!isPark(s.index)) drawGuides(s);
    // page items fade out while the master page is edited
    const pg = wrap.querySelector('.op-page');
    if (pg) for (const e of pg.children) if (e.opShape && !e.opShape.from_master) e.classList.add('op-own');
    // (words with nothing behind them can't be read on the grey beside the pages)
    if (pg && isPark(s.index)) for (const e of pg.children) { const o = e.opShape; if (o && bareWords(o)) e.classList.add('op-onwhite'); }
    for (const e of [...s.el.children]) if (e.opUnder) e.remove();
    if (!isPark(s.index)) for (const o of doc.pages[s.index].shapes) if (hangsOver(o)) underlay(s, o);
    s.rendered = scale;
    wrap.style.setProperty('--hair', 1 / scale + 'px');
    if (VIEW_OWN.marks) queueMarks(s);
    if (sel && sel.page === s.index) showSel();
  }

  function build() {
    if (observer) observer.disconnect();
    pagesEl.textContent = '';
    sheets = [];
    if (!doc) return;
    scale = computeScale();
    updateZoomUi();
    const w = doc.width * PX * scale, h = doc.height * PX * scale;
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const s = e.target.opSheet;
        s.visible = e.isIntersecting;
        // (pages scrolled past stay drawn: letting go of them was measured to save no memory -
        // what grows is WebView2's own picture caches, 0.3.22)
        if (e.isIntersecting) renderSheet(s);
      }
    }, { root: view, rootMargin: '150% 0px' });

    const mk = (index) => {
      const el = document.createElement('div');
      el.className = 'sheet';
      el.style.width = w + 'px';
      el.style.height = h + 'px';
      if (index < 0) {
        el.classList.add('blank');
        return el;
      }
      const clip = document.createElement('div');
      clip.className = 'clip';
      el.appendChild(clip);
      const s = { el, clip, index, rendered: 0, visible: false };
      el.opSheet = s;
      sheets[index] = s;
      observer.observe(el);
      return el;
    };
    const n = doc.pages.length;
    if (spreadOn()) {
      for (const [a, b] of spreadRows(n)) {
        const row = document.createElement('div');
        row.className = 'row';
        // (a page with no partner - the first, and the last of an even number - is on its own
        // in the middle, as Publisher shows it; an empty place beside it looked like a fault)
        if (a >= 0) row.appendChild(mk(a));
        if (b >= 0) row.appendChild(mk(b));
        pagesEl.appendChild(row);
      }
    } else {
      for (let i = 0; i < n; i++) pagesEl.appendChild(mk(i));
    }
    // (over the first and under the last there is only grey: app.css .clip)
    pagesEl.firstElementChild.classList.add('first');
    pagesEl.lastElementChild.classList.add('last');
    // what is beside the pages (always drawn: it goes along from page to page)
    if (!doc.pages[PARK_L]) setParks([]);
    for (const i of PARKS) {
      const el = document.createElement('div'), clip = document.createElement('div');
      el.className = 'sheet park';
      el.style.width = w + 'px';
      el.style.height = h + 'px';
      clip.className = 'clip';
      el.appendChild(clip);
      sheets[i] = el.opSheet = { el, clip, index: i, rendered: 0, visible: true };
      pagesEl.prepend(el); // (before the pages: the last page has to be the last thing printed)
      renderSheet(sheets[i], true);
    }
    placeParks();
  }

  // ---- beside the pages (0.3.92): Publisher's scratch area ----------------------------------
  // The grey beside the pages holds objects too. As in Publisher there is one such area for the
  // whole publication: what is parked there stays beside whichever page is being worked on, and is
  // never printed or exported. It is kept as two more "pages" that no list of pages shows - what
  // is to the left, and what is to the right, so that both stay clear of two pages side by side -
  // under numbers no page has, so whatever works on `doc.pages[i]` and `sheets[i]` works on them.
  // `doc.scratch` is how they are saved (one list).
  const PARK_L = -100, PARK_R = -101, PARKS = [PARK_L, PARK_R], PARK_GAP = 14;
  const isPark = (i) => i === PARK_L || i === PARK_R;
  const parkOf = (s) => { const b = aabb(s); return b.x + b.w / 2 < doc.width / 2 ? PARK_L : PARK_R; };
  /** The pages, and what is beside them. */
  const everyPage = () => doc.pages.concat(PARKS.map((i) => doc.pages[i]).filter(Boolean));
  const redrawParks = () => { for (const i of PARKS) if (sheets[i]) renderSheet(sheets[i], true); };
  function setParks(lists) {
    PARKS.forEach((i, n) => { doc.pages[i] = { number: 0, shapes: lists[n] || [] }; });
    const d = doc;
    d.scratch = { toJSON: () => PARKS.flatMap((i) => (d.pages[i] ? d.pages[i].shapes : [])) };
  }
  /** Whether an object is words with nothing behind them, which can't be read on the grey. */
  const bareWords = (o) => !o.fill && !!(o.text || o.wordart || o.kind === 'table' || (o.children || []).some(bareWords));
  /** White behind the words of an object where it hangs over the edge of its page: it lies behind
   * every page, so only the grey part of it shows. Null when the object needs none. */
  function underlay(s, o) {
    if (o.hidden || !bareWords(o)) return null;
    let el = [...s.el.children].find((e) => e.opUnder === o);
    if (el) return el;
    el = document.createElement('div');
    el.className = 'op-under';
    el.opUnder = o;
    el.style.cssText = `left:${o.x * k()}px;top:${o.y * k()}px;width:${o.w * k()}px;height:${o.h * k()}px;${o.rotation ? `transform:rotate(${o.rotation}deg)` : ''}`;
    s.el.appendChild(el);
    return el;
  }
  const hangsOver = (o) => { const b = aabb(o); return b.x < -0.5 || b.y < -0.5 || b.x + b.w > doc.width + 0.5 || b.y + b.h > doc.height + 0.5; };
  /** Clear of the page, to the left or right of it: how far across a box has to go for that (0:
   * it is). `others`: what is there already, not to be covered. */
  function clearOfPage(b, others) {
    const W = doc.width, left = b.x + b.w / 2 < W / 2;
    let x = b.x;
    if (left && x + b.w > 0) x = -PARK_GAP - b.w;
    if (!left && x < W) x = W + PARK_GAP;
    for (let n = 0; others && n < 200; n++) {
      const hit = others.find((o) => x < o.x + o.w && x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
      if (!hit) break;
      x = left ? hit.x - 6 - b.w : hit.x + hit.w + 6;
    }
    return x - b.x;
  }
  /** After opening: what the file has beside its pages, with anything that lies wholly off its own
   * page (it could not be seen or reached there; Publisher keeps such things beside the pages). */
  /* `sized`: the page has just been made smaller. What came off one page stays together then, clear of the rest. */
  function openParks(sized) {
    const list = Array.isArray(doc.scratch) ? doc.scratch : [], lists = [[], []], bunches = [];
    for (const pg of doc.pages) {
      const off = pg.shapes.filter((s) => {
        if (s.from_master || s.hidden) return false;
        const b = aabb(s);
        return [b.x, b.y, b.w, b.h].every(isFinite) && (b.x + b.w < -0.5 || b.y + b.h < -0.5 || b.x > doc.width + 0.5 || b.y > doc.height + 0.5);
      });
      if (!off.length) continue;
      pg.shapes = pg.shapes.filter((s) => !off.includes(s));
      if (sized) bunches.push(...PARKS.map((i) => off.filter((s) => parkOf(s) === i)).filter((l) => l.length)); else list.push(...off);
    }
    const taken = list.filter((s) => !clearOfPage(aabb(s))).map(aabb);
    for (const s of list) {
      const b = aabb(s);
      if (clearOfPage(b)) {
        // (above or below the page: here that is where the next page is, so it goes to the side)
        const y = Math.max(0, Math.min(b.y, Math.max(0, doc.height - b.h)));
        shift(s, clearOfPage({ x: b.x, y, w: b.w, h: b.h }, taken), y - b.y);
        taken.push(aabb(s));
      }
      lists[PARKS.indexOf(parkOf(s))].push(s);
    }
    for (const bunch of bunches) {
      const u = union(bunch.map(aabb)), y = Math.max(0, Math.min(u.y, Math.max(0, doc.height - u.h)));
      const box = { x: u.x, y, w: u.w, h: u.h };
      box.x += clearOfPage(box, taken);
      for (const s of bunch) shift(s, box.x - u.x, y - u.y);
      taken.push(box);
      lists[box.x < 0 ? 0 : 1].push(...bunch);
    }
    setParks(lists);
  }
  /** The pages in the same row as page i, from left to right. */
  function rowOf(i) {
    const row = sheets[i].el.parentNode;
    return row.classList.contains('row') ? [...row.children].filter((e) => e.opSheet).map((e) => e.opSheet.index) : [i];
  }
  /** Puts what is parked beside the page being worked on, and leaves room to scroll to it.
   * (Not in the middle of a drag: what is dragged may be one of them.) */
  function placeParks() {
    if (!doc || drag || !sheets[current] || !sheets[PARK_L] || !doc.pages[PARK_L]) return;
    const row = rowOf(current), base = pagesEl.getBoundingClientRect();
    let need = 0;
    PARKS.forEach((p, n) => {
      const s = sheets[p], r = sheets[n ? row[row.length - 1] : row[0]].el.getBoundingClientRect();
      s.el.style.left = r.left - base.left + 'px';
      s.el.style.top = r.top - base.top + 'px';
      // (and what hangs over the left edge of the page)
      const all = n ? doc.pages[p].shapes : doc.pages[p].shapes.concat(doc.pages[row[0]].shapes.filter((x) => !x.from_master && hangsOver(x)));
      for (const x of all) if (!x.hidden) need = Math.max(need, 16 - (r.left - base.left) - aabb(x).x * k());
    });
    leaveRoom(masterMode || document.body.classList.contains('noscratch') ? 0 : Math.ceil(need), 0);
  }
  /** Room for things beside the pages: `left` px more than the pages take at that side, and at
   * the right (what lies there already makes its own). What is in view stays where it is. */
  let roomLeft = 0;
  function leaveRoom(left, right) {
    if (left !== roomLeft) {
      const by = left - roomLeft, at = view.scrollLeft;
      roomLeft = left;
      pagesEl.style.marginLeft = left ? left + 'px' : '';
      pagesEl.style.width = left ? '100%' : '';
      view.scrollLeft = at + by;
    }
    let r = pagesEl.querySelector('.parkroom');
    if (right && !r) { r = document.createElement('div'); r.className = 'parkroom'; pagesEl.appendChild(r); }
    if (r && !right) r.remove(); else if (r) r.style.width = right + 'px';
  }
  /** Moves what is selected to the grey area to the right of the page (right-click). */
  function parkSelected() {
    if (!sel || masterMode || isPark(sel.page) || lockedSel()) return;
    const page = sel.page, u = union(sel.shapes.map(aabb)), row = rowOf(page);
    const y = Math.max(0, Math.min(u.y, Math.max(0, doc.height - u.h)));
    const dx = clearOfPage({ x: doc.width, y, w: u.w, h: u.h }, doc.pages[PARK_R].shapes.map(aabb));
    carryToPage(PARK_R, [doc.width + dx - u.x, y - u.y], false, row[row.length - 1]);
    revealSel();
  }
  /** Brings what is selected beside the page onto the page being worked on. */
  function unparkSelected() {
    if (!sel || !isPark(sel.page) || lockedSel()) return;
    const u = union(sel.shapes.map(aabb));
    carryToPage(current, ontoPage(u), false);
    revealSel();
  }
  /** How far a box has to go to lie on the page. */
  const ontoPage = (u) => { const f = (lo, size, room) => Math.max(0, Math.min(lo, room - size)) - lo; return [f(u.x, u.w, doc.width), f(u.y, u.h, doc.height)]; };
  function revealSel() {
    const b = selBoxes[selBoxes.length - 1];
    if (!b) return;
    const r = b.getBoundingClientRect(), v = view.getBoundingClientRect(), right = v.left + view.clientWidth;
    if (r.right > right - 8) view.scrollLeft += Math.min(r.right - right + 24, r.left - v.left - 8);
    else if (r.left < v.left + 8) view.scrollLeft -= v.left - r.left + 24;
  }

  let thumbScale = 1;
  function drawThumb(t) {
    t.frame.textContent = '';
    const wrap = OpenPub.renderPage(doc, t.index, { scale: thumbScale, imageUrl });
    drawFrames(wrap, 0);
    t.frame.appendChild(wrap);
    wrap.opFinish();
    t.done = true;
  }

  function buildThumbs() {
    if (thumbObserver) thumbObserver.disconnect();
    thumbsEl.textContent = '';
    thumbs = [];
    if (!doc) return;
    const tw = 112;
    thumbScale = tw / (doc.width * PX);
    thumbObserver = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const t = e.target.opThumb;
        t.visible = e.isIntersecting;
        if (e.isIntersecting && !t.done) drawThumb(t);
      }
    }, { root: thumbsEl, rootMargin: '100% 0px' });
    doc.pages.forEach((p, i) => {
      const b = document.createElement('button');
      b.className = 'thumb';
      b.title = 'Page ' + (i + 1) + ' (drag to move it)';
      const frame = document.createElement('div');
      frame.className = 'frame';
      frame.style.width = tw + 'px';
      frame.style.height = doc.height * PX * thumbScale + 'px';
      const label = document.createElement('span');
      label.textContent = String(i + 1);
      b.appendChild(frame);
      b.appendChild(label);
      b.addEventListener('click', () => { if (!thumbMoved) turnTo(i); });
      const t = { el: b, frame, index: i, done: false, visible: false };
      b.opThumb = t;
      thumbs.push(t);
      thumbsEl.appendChild(b);
      thumbObserver.observe(b);
    });
    labelSections();
    setCurrent(current);
  }

  const staleThumbs = new Set();
  let thumbTimer = 0;
  function refreshThumb(i) {
    staleThumbs.add(i);
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => {
      for (const j of staleThumbs) {
        const t = thumbs[j];
        if (!t) continue;
        if (t.visible) drawThumb(t); else t.done = false;
      }
      staleThumbs.clear();
    }, 500);
  }

  // dragging a page in the page list moves it
  let thumbDrag = null, thumbMoved = false;
  thumbsEl.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.thumb');
    if (!b || e.button !== 0 || !doc || busy) return;
    thumbMoved = false;
    thumbDrag = { from: b.opThumb.index, y0: e.clientY, el: b, line: null, ins: null, id: e.pointerId };
  });
  thumbsEl.addEventListener('pointermove', (e) => {
    const d = thumbDrag;
    if (!d) return;
    if (!d.line) {
      if (Math.abs(e.clientY - d.y0) < 8) return;
      d.el.classList.add('dragging');
      d.line = document.createElement('div');
      d.line.className = 'dropline';
      thumbsEl.appendChild(d.line);
      try { thumbsEl.setPointerCapture(d.id); } catch (_) { /* synthetic events */ }
    }
    const r = thumbsEl.getBoundingClientRect();
    if (e.clientY < r.top + 30) thumbsEl.scrollTop -= 14;
    else if (e.clientY > r.bottom - 30) thumbsEl.scrollTop += 14;
    let ins = thumbs.length;
    for (const t of thumbs) {
      const tr = t.el.getBoundingClientRect();
      if (e.clientY < tr.top + tr.height / 2) { ins = t.index; break; }
    }
    d.ins = ins;
    const ref = thumbs[Math.min(ins, thumbs.length - 1)].el;
    d.line.style.top = (ins < thumbs.length ? ref.offsetTop : ref.offsetTop + ref.offsetHeight) - 2 + 'px';
  });
  function endThumbDrag() {
    const d = thumbDrag;
    thumbDrag = null;
    if (!d || !d.line) return;
    thumbMoved = true; // the click that follows is not a page change
    setTimeout(() => { thumbMoved = false; }, 0);
    d.el.classList.remove('dragging');
    d.line.remove();
    if (d.ins == null) return;
    const to = d.ins > d.from ? d.ins - 1 : d.ins;
    if (to !== d.from) movePage(d.from, to);
  }
  thumbsEl.addEventListener('pointerup', endThumbDrag);
  thumbsEl.addEventListener('pointercancel', endThumbDrag);

  function setCurrent(i, fromScroll) {
    if (!doc || isPark(i)) return;
    const was = current;
    current = Math.max(0, Math.min(doc.pages.length - 1, i));
    $('pageno').value = String(current + 1);
    $('prev').disabled = current <= 0;
    $('next').disabled = current >= doc.pages.length - 1;
    $('pageup').disabled = busy || current <= 0;
    $('pagedown').disabled = busy || current >= doc.pages.length - 1;
    thumbs.forEach((t, j) => t.el.classList.toggle('current', j === current));
    const t = thumbs[current];
    if (t && fromScroll) t.el.scrollIntoView({ block: 'nearest' });
    if (masterMode) updateMasterBar();
    placeParks();
    drawRulers();
    drawObjects();
    if (current !== was) syncPageUi();
  }

  function goTo(i) {
    if (!doc) return;
    if (isPark(i)) i = current;
    i = Math.max(0, Math.min(doc.pages.length - 1, i));
    const s = sheets[i];
    if (s) {
      const top = s.el.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop;
      view.scrollTop = top - 14;
    }
    setCurrent(i, true);
  }

  /** Going to a page the person chose: an object selected on a page that isn't shown with it is let
   * go of (0.4.12: Delete took it away unseen). */
  function turnTo(i) {
    if (!doc) return;
    goTo(i);
    if (sel && !isPark(sel.page) && !rowOf(current).includes(sel.page)) { commitEdit(); select(0, null); }
  }
  let droppedAt = null; // where the view was when something was dropped on another page
  function onScroll() {
    if (!doc) return;
    // (the last of the scrolling of that drag, told only now: the page it went to stays current)
    if (droppedAt != null && view.scrollTop === droppedAt) return;
    droppedAt = null;
    const vr = view.getBoundingClientRect();
    const mid = vr.top + vr.height * 0.35;
    const off = (s) => { const r = s.el.getBoundingClientRect(); return mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0; };
    // (of two pages side by side the current one stays current, 0.4.10: it was always the left one)
    let best = current, bd = sheets[current] ? off(sheets[current]) : Infinity;
    for (const s of sheets) {
      if (!s) continue;
      const d = off(s);
      if (d < bd) { bd = d; best = s.index; }
    }
    if (best !== current) setCurrent(best, true);
  }

  /** What to keep in the middle of the window when the zoom changes: what is selected, as in
   * Publisher, or else the part of the page that is there now. */
  function zoomAnchor() {
    if (!doc) return null;
    if (sel && !isPark(sel.page) && sel.shapes.length) {
      // (not something left selected on a page that was scrolled past long ago)
      const u = union(sel.shapes.map(aabb)), q = sheets[sel.page] && sheets[sel.page].el.getBoundingClientRect(), w = view.getBoundingClientRect();
      const seen = q && q.left + (u.x + u.w) * k() > w.left && q.left + u.x * k() < w.right && q.top + (u.y + u.h) * k() > w.top && q.top + u.y * k() < w.bottom;
      if (seen || (sheets[current] && rowOf(current).includes(sel.page))) return { page: sel.page, x: u.x + u.w / 2, y: u.y + u.h / 2 };
    }
    const s = sheets[current];
    if (!s) return null;
    const r = s.el.getBoundingClientRect(), v = view.getBoundingClientRect();
    return { page: current, x: (v.left + view.clientWidth / 2 - r.left) / k(), y: Math.max(0, Math.min(doc.height, (v.top + view.clientHeight / 2 - r.top) / k())) };
  }
  function centreOn(at) {
    const s = sheets[at.page];
    if (!s) return;
    const r = s.el.getBoundingClientRect(), v = view.getBoundingClientRect();
    view.scrollTop += r.top + at.y * k() - (v.top + view.clientHeight / 2);
    view.scrollLeft += r.left + at.x * k() - (v.left + view.clientWidth / 2);
    // (the page stays the current one, also when its neighbour has more room in the window)
    droppedAt = view.scrollTop;
    if (!isPark(at.page)) setCurrent(at.page, true);
  }
  function relayout(keepPage, at) {
    const page = current;
    build();
    // (a page that is seen whole is shown from its top)
    if (at && sheets[at.page] && doc.height * k() + 26 > view.clientHeight) centreOn(at);
    else if (keepPage) goTo(page);
    // (a zoom that fits the page to the window shows all of its width, whatever lies beside it)
    if (String(zoomMode).startsWith('fit') && sheets[current]) {
      const row = rowOf(current), v = view.getBoundingClientRect();
      const l = sheets[row[0]].el.getBoundingClientRect().left, r = sheets[row[row.length - 1]].el.getBoundingClientRect().right;
      view.scrollLeft += (l + r) / 2 - (v.left + view.clientWidth / 2);
    }
    $('zoom').value = zoomMode;
    updateZoomUi();
    drawRulers();
  }

  /** Does what draws all the pages again, and takes the typing up where it was. (It used to end
   * without a word, with the box still selected: the next Backspace then deleted the box.) */
  function keepTyping(fn) {
    const stay = (go) => { const at = [view.scrollLeft, view.scrollTop]; go(); view.scrollLeft = at[0]; view.scrollTop = at[1]; };
    if (waEdit) {
      // (the box WordArt is typed in is on the page, and goes with it)
      const { page, shape, ta } = waEdit, a = ta.selectionStart, b = ta.selectionEnd;
      endWordArt();
      fn();
      stay(() => { editWordArt(page, shape); if (waEdit) waEdit.ta.setSelectionRange(a, b); });
      return;
    }
    const ed = editing;
    let t = null, story = null;
    if (ed) {
      captureSelection();
      if (textSel && textSel.owner === ed.owner) t = textSel;
      if (t && ed.owner._range) {
        // (a linked box: its last words may be in the next box once the pages are laid out again)
        const r = ed.owner._range[0], g = (q) => (q.p === 0 ? { p: r.p, o: r.o + q.o } : { p: r.p + q.p, o: q.o });
        story = { a: g(t.a), b: g(t.b) };
      }
      commitEdit();
    }
    fn();
    if (!ed) {
      // (a list or the slider has the keyboard: what takes the typing up after it needs the page)
      if (typingAway && sheets[typingAway.page]) renderSheet(sheets[typingAway.page]);
      return;
    }
    if (!t) return;
    if (story) { stay(() => resumeStory(t, story)); return; }
    if (sheets[t.page]) renderSheet(sheets[t.page]);
    textSel = typingAway = t;
    stay(resumeTyping);
  }
  /** Takes the typing up in the linked box that has a place of the story now (`at`: from a to b). */
  function resumeStory(t, at) {
    if (!sel || sel.shape !== t.shape) return;
    // (the start of a box is the end of the one before too: the cursor stays in its own)
    if (sheets[t.page]) renderSheet(sheets[t.page]);
    const own = chainFlow(t.page, t.shape), r0 = own && own.opOwner._range && own.opOwner._range[0], atStart = !!r0 && r0.p === at.b.p && r0.o === at.b.o;
    for (const f of chainOf(t.shape) || []) {
      if (!sheets[f.page]) continue;
      renderSheet(sheets[f.page]);
      const flow = chainFlow(f.page, f.shape), r = flow && flow.opOwner._range;
      if (!r || (r[1] && (at.b.p > r[1].p || (at.b.p === r[1].p && (at.b.o > r[1].o || (at.b.o === r[1].o && (r[1].o === 0 || atStart))))))) continue;
      const here = (q) => (q.p < r[0].p || (q.p === r[0].p && q.o < r[0].o) ? { p: 0, o: 0 } : { p: q.p - r[0].p, o: q.p === r[0].p ? q.o - r[0].o : q.o });
      if (f.shape !== t.shape) select(f.page, f.shape);
      startEdit(f.page, f.shape, flow, null, { a: here(at.a), b: here(at.b) });
      return;
    }
    select(0, null); // (its place is in no box: nothing is left selected for Backspace to delete)
  }

  // The slider runs from 10% to 800% on a logarithmic scale (the middle is about 90%).
  const ZMIN = 0.1, ZMAX = 8;
  const sliderToScale = (v) => ZMIN * Math.pow(ZMAX / ZMIN, v / 100);
  const scaleToSlider = (z) => Math.round(100 * Math.log(Math.max(ZMIN, Math.min(ZMAX, z)) / ZMIN) / Math.log(ZMAX / ZMIN));
  function updateZoomUi() {
    $('zoompct').textContent = Math.round(scale * 100) + '%';
    if (document.activeElement !== $('zoomslider')) $('zoomslider').value = scaleToSlider(scale);
    syncView();
  }

  // ---- the View tab (0.4.9) ------------------------------------------------------------------
  // The same switches as on the bottom bar, the Page Design tab and the Home tab, in Publisher's
  // place for them, and a few of its own. It keeps nothing itself: syncView shows how things are.
  const VIEW_OWN = { bounds: false, fields: false, marks: false };
  function syncView() {
    const press = (id, on) => { $(id).setAttribute('aria-pressed', String(!!on)); $(id).classList.toggle('on', !!on); };
    const tick = (id, on) => { $(id).checked = !!on; };
    const body = document.body.classList;
    press('vnormal', !masterMode); press('vmaster', masterMode);
    press('vsingle', !spreadOn()); press('vtwo', spreadOn());
    tick('sh-bounds', VIEW_OWN.bounds); tick('sh-fields', VIEW_OWN.fields); tick('sh-marks', VIEW_OWN.marks);
    tick('sh-guides', $('guides').checked); tick('sh-rulers', $('rulers').checked);
    tick('sh-pages', !body.contains('nopages')); tick('sh-scratch', !body.contains('noscratch'));
    tick('sh-objects', !$('objpane').hidden);
    press('marks', VIEW_OWN.marks);
    if (dropList.sel !== $('vzoom')) { $('vzoom').innerHTML = $('zoom').innerHTML; $('vzoom').value = zoomMode; }
  }
  const remember = (key, on) => { try { localStorage.setItem('openpub.' + key, on ? '1' : '0'); } catch (e) { /* not remembered */ } };
  function setSpread(on) {
    if (!doc || on === spreadOn()) { syncView(); return; }
    $('spread').checked = on;
    $('spread').dispatchEvent(new Event('change'));
  }
  /** Boundaries, Fields: drawn by the style sheet (and only on the screen). */
  function setShown(what, on) {
    VIEW_OWN[what] = !!on;
    if (what !== 'marks') { document.body.classList.toggle(what, !!on); remember(what, on); } else for (const s of sheets.concat(PARKS.map((i) => sheets[i]))) queueMarks(s);
    syncView();
  }
  function setPageList(on) {
    document.body.classList.toggle('nopages', !on);
    remember('pagelist', on);
    // (the page area changes size: a zoom that fits the window is worked out again)
    if (doc && String(zoomMode).startsWith('fit')) keepTyping(() => relayout(true)); else syncView();
    drawRulers();
  }
  /** The grey beside the pages, with what is parked there. Never remembered: a pupil who hid it
   * would look for a picture that seems to have gone. */
  function setScratch(on) {
    if (!on && sel && isPark(sel.page)) { commitEdit(); select(0, null); }
    document.body.classList.toggle('noscratch', !on);
    if (on && doc) redrawParks(); // (drawn while it was hidden, nothing in it could be measured)
    placeParks();
    syncView();
  }
  /** What is selected, as large as the window has room for. */
  function zoomToSel() {
    if (!sel || !doc) return;
    keepTyping(() => {
      const page = sel.page, u = union(sel.shapes.map(aabb));
      const z = Math.min((view.clientWidth - 60) / (Math.max(6, u.w) * PX), (view.clientHeight - 60) / (Math.max(6, u.h) * PX));
      zoomTo(Math.round(Math.max(0.25, Math.min(4, z)) * 100) / 100);
      centreOn({ page, x: u.x + u.w / 2, y: u.y + u.h / 2 });
    });
  }
  /** F9, as in Publisher: the real size, and back to the zoom there was. */
  let zoomBefore = null;
  function flipZoom() {
    if (zoomMode === '1' && zoomBefore) { const z = zoomBefore; zoomBefore = null; setZoom(z); } else if (zoomMode !== '1') { zoomBefore = zoomMode; setZoom(1); }
  }

  // Where paragraphs end, spaces and tabs (Home > the paragraph sign, Ctrl+Shift+8): drawn over
  // the text, never in it, from where the letters are now.
  const marksDue = new Set();
  function queueMarks(s) {
    if (!s || marksDue.has(s)) return;
    marksDue.add(s);
    requestAnimationFrame(() => { marksDue.delete(s); drawMarks(s); });
  }
  /** While something is dragged its marks would stay behind: drawn again when it is let go. */
  function dropMarks(i) { const m = sheets[i] && sheets[i].el.querySelector(':scope > .marks'); if (m) m.remove(); }
  function drawMarks(s) {
    const old = [...s.el.children].find((e) => e.classList.contains('marks'));
    if (old) old.remove();
    if (!VIEW_OWN.marks || !s.rendered || !s.el.isConnected) return;
    const base = s.el.getBoundingClientRect(), NS = 'http://www.w3.org/2000/svg', r = document.createRange();
    let dots = '', arrows = '';
    const ends = [];
    const n1 = (v) => Math.round(v * 10) / 10;
    for (const flow of s.clip.querySelectorAll('.op-flow')) {
      // (words that don't fit their box are cut off there: so are their marks)
      const room = (flow.closest('.op-text, td') || flow).getBoundingClientRect(), typing = editing && editing.flow === flow;
      const inside = (x, y) => typing || (x >= room.left - 2 && x <= room.right + 12 && y >= room.top - 2 && y <= room.bottom + 2);
      for (const para of flow.querySelectorAll('.op-para')) {
        let last = null;
        const walk = document.createTreeWalker(para, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          if (t.nodeType === 1) {
            // (a tab is an empty box standing on the line)
            if (!t.classList.contains('op-tab') || t.closest('.op-bullet, .op-obj')) continue;
            const q = t.getBoundingClientRect(), high = (parseFloat(getComputedStyle(t).fontSize) || 14) * scale, y = q.bottom - 0.3 * high;
            if (q.width > 5 && inside(q.left, y)) arrows += `M${n1(q.left - base.left + 1)} ${n1(y - base.top)}H${n1(q.right - base.left - 1)}m-3 -2.5l3 2.5l-3 2.5`;
            last = { right: q.right, top: q.bottom - 0.8 * high, height: high };
            continue;
          }
          const el = t.parentElement, text = t.nodeValue;
          if (!text || el.closest('.op-bullet, .op-obj, .op-tab')) continue;
          for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) {
            r.setStart(t, i); r.setEnd(t, i + 1);
            const q = r.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2;
            if (q.width > 0.5 && inside(x, y)) dots += `M${n1(x - base.left)} ${n1(y - base.top)}h.01`;
          }
          let e = text.length;
          while (e > 0 && /[\u200b\u2060\u00ad]/.test(text[e - 1])) e--;
          if (e) { r.setStart(t, e - 1); r.setEnd(t, e); const l = r.getClientRects(); if (l.length) last = l[l.length - 1]; }
        }
        if (!last) { const e = para.querySelector('.op-empty, br') || para, q = e.getBoundingClientRect(); last = { right: q.left, top: q.top, height: q.height || 14 * scale }; }
        // (a paragraph that goes on in the next linked box has its end there)
        if (!para.classList.contains('op-goeson') && inside(last.right, last.top + last.height / 2)) ends.push([last.right - base.left + 1, last.top - base.top + last.height / 2, Math.max(8, Math.min(40, last.height * 0.6))]);
      }
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'marks');
    svg.setAttribute('aria-hidden', 'true');
    const add = (tag, o, words) => { const e = document.createElementNS(NS, tag); for (const k2 in o) e.setAttribute(k2, o[k2]); if (words) e.textContent = words; svg.appendChild(e); };
    if (dots) add('path', { d: dots, stroke: '#3b6fb5', 'stroke-width': Math.max(1.6, 1.8 * scale), 'stroke-linecap': 'round', fill: 'none' });
    if (arrows) add('path', { d: arrows, stroke: '#3b6fb5', 'stroke-width': 1, fill: 'none' });
    for (const [x, y, size] of ends) add('text', { x: n1(x), y: n1(y + size * 0.35), 'font-size': n1(size), fill: '#3b6fb5', 'font-family': 'Segoe UI, sans-serif' }, '\u00b6');
    s.el.appendChild(svg);
  }

  function setZoom(mode) { keepTyping(() => zoomTo(mode)); }
  function zoomTo(mode) {
    hideMini();
    const at = zoomAnchor();
    zoomMode = String(mode);
    const selEl = $('zoom');
    if (![...selEl.options].some((o) => o.value === zoomMode)) {
      [...selEl.querySelectorAll('option[data-custom]')].forEach((x) => x.remove());
      const o = document.createElement('option');
      o.value = zoomMode;
      o.textContent = Math.round(parseFloat(zoomMode) * 100) + '%';
      o.dataset.custom = '1';
      selEl.appendChild(o);
    }
    relayout(true, at);
  }

  const STEPS = [0.25, 0.33, 0.5, 0.66, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
  function stepZoom(dir) {
    const next = dir > 0 ? STEPS.find((s) => s > scale * 1.02) || STEPS[STEPS.length - 1] : [...STEPS].reverse().find((s) => s < scale * 0.98) || STEPS[0];
    setZoom(next);
  }

  // ---- rulers --------------------------------------------------------------------------------
  // As in Publisher: centimetres (or the unit chosen) from the top-left corner of the page being worked on, that page
  // white on the ruler, the selected objects' extent shaded, and a mark where the pointer is.
  let rulerQueued = false, rulerPtr = null;
  function drawRulers() {
    if (rulerQueued) return;
    rulerQueued = true;
    requestAnimationFrame(() => { rulerQueued = false; paintRulers(); });
  }
  /** The page the rulers measure: the one with what is selected, if it is one of those worked on. */
  const rulerPage = () => (sel && sheets[sel.page] && !isPark(sel.page) && rowOf(current).includes(sel.page) ? sel.page : current);
  function paintRulers() {
    const hc = $('hruler'), vc = $('vruler');
    if (!doc || !document.body.classList.contains('rulers') || !hc.offsetParent) return;
    const page = rulerPage();
    const s = sheets[page];
    if (!s) return;
    const pr = s.el.getBoundingClientRect(), hr = hc.getBoundingClientRect(), vr = vc.getBoundingClientRect();
    let span = null;
    if (sel && sel.page === page && sel.shapes.length) {
      let u = union(sel.shapes.map(aabb));
      // (following a drag that is moving or resizing)
      if (drag && drag.kind === 'move' && drag.moved) u = { x: u.x + drag.dx, y: u.y + drag.dy, w: u.w, h: u.h };
      else if (drag && drag.kind === 'size' && drag.n) u = aabb(Object.assign({}, sel.shape, drag.n));
      span = [pr.left + u.x * k(), pr.left + (u.x + u.w) * k(), pr.top + u.y * k(), pr.top + (u.y + u.h) * k()];
    }
    const perCm = k() * OpenPubOptions.UNITS[prefs.unit].ruler[0];
    paintRuler(hc, true, pr.left - hr.left, pr.width, perCm, span && [span[0] - hr.left, span[1] - hr.left], rulerPtr ? rulerPtr.x - hr.left : null);
    paintRuler(vc, false, pr.top - vr.top, pr.height, perCm, span && [span[2] - vr.top, span[3] - vr.top], rulerPtr ? rulerPtr.y - vr.top : null);
  }
  /** One ruler: `o` where the page starts on it and `len` its length (screen px), `perCm` screen
   * px per centimetre (inch, 10 points), `span` the selection's extent, `ptr` the pointer (or null). */
  function paintRuler(c, horiz, o, len, perCm, span, ptr) {
    const dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const along = horiz ? W : H, across = horiz ? H : W;
    const band = (a, b, color) => {
      g.fillStyle = color;
      if (horiz) g.fillRect(a, 0, b - a, H); else g.fillRect(0, a, W, b - a);
    };
    band(0, along, '#e4e1db'); // off the page
    band(o, o + len, '#ffffff'); // the page
    if (span) band(Math.min(span[0], span[1]), Math.max(span[0], span[1]), 'rgba(26,115,232,.2)');
    // numbers every 1, 2, 5... cm (whatever is far enough apart to read); millimetres, half and
    // quarter centimetres as the zoom allows
    const [, worth, parts] = OpenPubOptions.UNITS[prefs.unit].ruler;
    const label = [1, 2, 5, 10, 20, 50].find((n) => n * perCm >= 30) || 100;
    const minor = parts.find((n) => perCm / n >= 5) || 1;
    const first = Math.floor(-o / perCm) - 1, last = Math.ceil((along - o) / perCm) + 1;
    g.strokeStyle = '#8a857b';
    g.lineWidth = 1;
    g.beginPath();
    for (let cm = first; cm <= last; cm++) {
      for (let d = 0; d < minor; d++) {
        const p = Math.round(o + (cm + d / minor) * perCm) + 0.5;
        if (p < -1 || p > along + 1) continue;
        const t = d === 0 ? (cm % label === 0 ? across : across * 0.42) : d * 2 === minor ? across * 0.3 : across * 0.18;
        if (horiz) { g.moveTo(p, H); g.lineTo(p, H - t); } else { g.moveTo(W, p); g.lineTo(W - t, p); }
      }
    }
    g.stroke();
    g.fillStyle = '#4a463f';
    g.font = '10px "Segoe UI", system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (let cm = first; cm <= last; cm++) {
      if (cm % label) continue;
      const p = o + cm * perCm, txt = String(Math.abs(cm) * worth);
      if (horiz) {
        g.textAlign = 'left';
        g.fillText(txt, p + 3, H * 0.36);
      } else {
        // (read from the bottom up, as on Publisher's ruler)
        g.save();
        g.translate(W * 0.36, p + 3);
        g.rotate(-Math.PI / 2);
        g.textAlign = 'right';
        g.fillText(txt, 0, 0);
        g.restore();
      }
    }
    // the edge next to the pages, and where the pointer is
    g.fillStyle = '#c9c4ba';
    if (horiz) g.fillRect(0, H - 1, W, 1); else g.fillRect(W - 1, 0, 1, H);
    if (ptr != null && ptr >= 0 && ptr <= along) {
      g.fillStyle = 'rgba(26,115,232,.9)';
      if (horiz) g.fillRect(Math.round(ptr), 0, 1, H); else g.fillRect(0, Math.round(ptr), W, 1);
    }
  }
  // ---- guides (0.3.66) ---------------------------------------------------------------------
  // The margins objects snap to are drawn on every page, and guides can be dragged out of the
  // rulers: lines that objects snap to. As in Publisher (0.3.79) a guide belongs to the page it
  // was put on; one put on the master page is on every page that uses it, and is moved there. A
  // guide is moved by dragging it and removed by dragging it off the page. None of this is ever
  // printed or exported (the lines are laid over the sheets, not put in the pages).
  const guidesOn = () => document.body.classList.contains('guides');
  const guideList = (g) => {
    const list = (a, max) => (Array.isArray(a) ? a.filter((v) => typeof v === 'number' && isFinite(v) && v >= 0 && v <= max).slice(0, 100) : []);
    return { h: list(g && g.h, doc.height), v: list(g && g.v, doc.width) };
  };
  /** The guides of page `i` itself, or (`master`) of its master page: { h: [points from the
   * top], v: [from the left] }. */
  function guidesOf(i, master) {
    if (!doc || !doc.pages[i]) return { h: [], v: [] };
    return guideList(master ? (masterEntry(masterOf(i)) || {}).guides : doc.pages[i].guides);
  }
  /** Every guide that shows on page `i`. */
  function shownGuides(i) {
    const m = guidesOf(i, true), p = masterMode ? { h: [], v: [] } : guidesOf(i);
    return { h: p.h.concat(m.h), v: p.v.concat(m.v) };
  }
  function setGuideList(i, master, g) {
    const o = master ? masterEntry(masterOf(i), true) : doc.pages[i];
    if (!o) return false;
    pushUndo(master ? null : i);
    masterBase = null;
    if (g.h.length || g.v.length) o.guides = g; else delete o.guides;
    sheets.forEach((s, q) => { if (s && s.rendered && (master || q === i)) drawGuides(s); });
    return true;
  }
  /** Adds a guide (`axis` 'h' or 'v') `pos` points down or across the current page - the master
   * page, while it is open; says whether it did. */
  function addGuide(axis, pos) {
    if (!doc || (axis !== 'h' && axis !== 'v') || !(pos >= 0) || pos > (axis === 'h' ? doc.height : doc.width)) return false;
    const g = guidesOf(current, masterMode);
    if (g[axis].length >= 100) return false;
    g[axis].push(Math.round(pos * 100) / 100);
    return setGuideList(current, masterMode, g);
  }
  function removeGuide(axis, i) {
    const g = guidesOf(current, masterMode);
    if (!(i >= 0 && i < g[axis].length)) return false;
    g[axis].splice(i, 1);
    return setGuideList(current, masterMode, g);
  }
  /** Takes every guide off the current page (or off the master page, while it is open). */
  // Guides ▾ > Ready-made guides (0.4.10): columns between the margins, a line under a heading
  const GUIDE_LAYOUTS = [['two', 'Two columns', 2, 0], ['three', 'Three columns', 3, 0], ['thirds', 'Thirds', 0, 0], ['head2', 'Heading, two columns', 2, 1], ['head3', 'Heading, three columns', 3, 1], ['centre', 'Centre lines', 0, 0]];
  function guideLayout(id, L, W, H) {
    const g = { h: [], v: [] }, [, , n, head] = GUIDE_LAYOUTS.find((x) => x[0] === id) || ['', '', 0, 0], GAP = 0.5 * CM;
    if (id === 'thirds') return { h: [H / 3, H * 2 / 3], v: [W / 3, W * 2 / 3] };
    if (id === 'centre') return { h: [H / 2], v: [W / 2] };
    const one = (W - L.left - L.right - GAP * (n - 1)) / n;
    for (let i = 1; i < n; i++) { const x = L.left + i * one + (i - 1) * GAP; g.v.push(x, x + GAP); }
    if (head) g.h.push(L.top + (H - L.top - L.bottom) * 0.18);
    return g;
  }
  function applyGuideLayout(id) {
    if (!doc || !GUIDE_LAYOUTS.some((x) => x[0] === id)) return;
    commitEdit();
    if (!guidesOn()) setGuidesShown(true);
    const g = guideLayout(id, layoutOf(current), doc.width, doc.height);
    for (const q of ['h', 'v']) g[q] = g[q].map((v) => Math.round(v * 100) / 100);
    setGuideList(current, masterMode, g);
  }
  function fillGuideLayouts() {
    const box = $('glayouts');
    if (box.firstChild) return;
    for (const [id, name] of GUIDE_LAYOUTS) {
      const b = mk('button', ''), g = guideLayout(id, { left: 3, right: 3, top: 4, bottom: 4 }, 30, 40);
      if (g.v.length > 2 || (g.v.length === 2 && id !== 'thirds')) { g.v = g.v.filter((_, i) => i % 2 === 0).map((x, i, l) => 3 + 24 * (i + 1) / (l.length + 1)); }
      b.dataset.guides = id;
      b.title = name + ": in place of the guides on this page now. They are never printed";
      b.innerHTML = `<svg viewBox="0 0 30 40" aria-hidden="true"><rect x=".5" y=".5" width="29" height="39"/><path d="${g.v.map((x) => `M${x.toFixed(1)} 1v38`).join('')}${g.h.map((y) => `M1 ${y.toFixed(1)}h28`).join('')}"/></svg>`;
      b.appendChild(mk('span', '', name));
      b.addEventListener('click', () => { closeMenus(); applyGuideLayout(id); });
      box.appendChild(b);
    }
  }
  function removeAllGuides() {
    const g = guidesOf(current, masterMode);
    if (!g.h.length && !g.v.length) return false;
    return setGuideList(current, masterMode, { h: [], v: [] });
  }

  // ---- margins and column guides (0.3.79) --------------------------------------------------
  // Page Design > Margins, with Publisher's choices. The margins of a Publisher file are read with it.
  const LAYOUT = { left: 36, top: 36, right: 36, bottom: 36, columns: 1, rows: 1, column_gap: 5.67, row_gap: 5.67 };
  /** The margins, columns and rows of page `i`, made to fit the page. */
  function layoutOf(i) {
    const pg = doc && doc.pages[i], from = (pg && pg.layout) || (doc && doc.layout) || {}, o = {};
    for (const key of Object.keys(LAYOUT)) {
      const v = from[key];
      o[key] = typeof v === 'number' && isFinite(v) && v >= 0 ? v : LAYOUT[key];
    }
    o.columns = Math.max(1, Math.min(20, Math.round(o.columns)));
    o.rows = Math.max(1, Math.min(20, Math.round(o.rows)));
    if (doc && o.left + o.right > doc.width * 0.9) o.left = o.right = Math.min(o.left, doc.width * 0.1);
    if (doc && o.top + o.bottom > doc.height * 0.9) o.top = o.bottom = Math.min(o.top, doc.height * 0.1);
    return o;
  }
  /** Where the column guides (`v`) and row guides (`h`) of page `i` are: both edges of each gap. */
  function columnGuides(i) {
    const L = layoutOf(i), out = { h: [], v: [] };
    for (const [axis, a, size, n, gap] of [['v', L.left, doc.width - L.left - L.right, L.columns, L.column_gap], ['h', L.top, doc.height - L.top - L.bottom, L.rows, L.row_gap]]) {
      const one = (size - gap * (n - 1)) / n;
      if (n < 2 || !(one > 4)) continue;
      for (let c = 1; c < n; c++) out[axis].push(a + c * one + (c - 1) * gap, a + c * (one + gap));
    }
    return out;
  }
  /** Changes the margins or column guides of every page; says whether they can be that. */
  function setLayout(change) {
    if (!doc) return false;
    const o = Object.assign(layoutOf(current), change);
    if (Object.keys(LAYOUT).some((key) => typeof o[key] !== 'number' || !isFinite(o[key]) || o[key] < 0)) return false;
    if (o.left + o.right > doc.width * 0.9 || o.top + o.bottom > doc.height * 0.9) return false;
    if (o.columns < 1 || o.columns > 20 || o.rows < 1 || o.rows > 20 || o.column_gap > 200 || o.row_gap > 200) return false;
    commitEdit();
    pushUndo(null);
    masterBase = null;
    for (const p of doc.pages) delete p.layout;
    if (Object.keys(LAYOUT).every((key) => Math.abs(o[key] - LAYOUT[key]) < 0.01)) delete doc.layout; else doc.layout = o;
    for (const s of sheets) if (s && s.rendered) drawGuides(s);
    return true;
  }
  const MARGINS = { wide: 72, moderate: 36, narrow: 18, none: 0 };
  function fillMargins() {
    if (!doc) return;
    const L = layoutOf(current), same = [L.top, L.right, L.bottom].every((v) => Math.abs(v - L.left) < 0.5);
    for (const b of document.querySelectorAll('#marginpop [data-margin]')) b.setAttribute('aria-pressed', String(same && Math.abs(L.left - MARGINS[b.dataset.margin]) < 0.5));
    for (const [id, key] of [['mgl', 'left'], ['mgt', 'top'], ['mgr', 'right'], ['mgb', 'bottom'], ['mggap', 'column_gap']]) $(id).value = fmtLen(L[key]);
    $('mgcols').value = String(L.columns);
    $('mgrows').value = String(L.rows);
  }
  /** Lays the margins and the guides over a sheet (or takes them off, when guides are hidden). */
  function drawGuides(s) {
    if (!s || !s.el) return;
    for (const e of s.el.querySelectorAll(':scope > .guideline, :scope > .marginbox, :scope > .colguide')) e.remove();
    if (!doc || !guidesOn() || !doc.pages[s.index]) return;
    const L = layoutOf(s.index), m = document.createElement('div');
    m.className = 'marginbox';
    m.style.cssText = `left:${L.left * k()}px;top:${L.top * k()}px;right:${L.right * k()}px;bottom:${L.bottom * k()}px`;
    s.el.appendChild(m);
    const cg = columnGuides(s.index);
    for (const axis of ['h', 'v']) {
      for (const pos of cg[axis]) {
        const e = document.createElement('div');
        e.className = 'colguide ' + axis;
        e.style.cssText = axis === 'v' ? `left:${pos * k()}px;top:${L.top * k()}px;bottom:${L.bottom * k()}px` : `top:${pos * k()}px;left:${L.left * k()}px;right:${L.right * k()}px`;
        s.el.appendChild(e);
      }
    }
    for (const master of masterMode ? [true] : [true, false]) {
      const g = guidesOf(s.index, master), fixed = master && !masterMode;
      for (const axis of ['h', 'v']) {
        g[axis].forEach((pos, i) => {
          const e = document.createElement('div');
          e.className = 'guideline ' + axis + (fixed ? ' fixed' : '');
          e.dataset.i = i;
          e.dataset.axis = axis;
          if (!fixed) e.title = 'A guide: drag it to move it, drag it off the page to remove it. Right-click it for its exact position';
          e.style[axis === 'h' ? 'top' : 'left'] = pos * k() + 'px';
          // (one on the master page is moved there: here the pointer goes through it)
          if (!fixed) e.addEventListener('pointerdown', (ev) => { if (ev.button === 0) { ev.preventDefault(); ev.stopPropagation(); dragGuide(axis, i, s, ev); } });
          s.el.appendChild(e);
        });
      }
    }
  }
  /** Dragging a guide: one being moved (`i`) or a new one out of a ruler (`i` null), over sheet `s`. */
  function dragGuide(axis, i, s, ev) {
    commitEdit();
    const live = document.createElement('div');
    live.className = 'guideline live ' + axis;
    live.style.pointerEvents = 'none';
    live.style.display = 'none'; // (until it is moved: the guide itself shows till then)
    s.el.appendChild(live);
    const old = i != null ? s.el.querySelector(`:scope > .guideline.${axis}:not(.fixed)[data-i="${i}"]`) : null;
    const max = axis === 'h' ? doc.height : doc.width;
    const at = (e) => { const p = sheetPoint(s.el, e.clientX, e.clientY); return axis === 'h' ? p.y : p.x; };
    // (let go over the rulers, the ribbon or the page list, it is off the page, 0.4.16)
    const inView = (e) => { const b = view.getBoundingClientRect(); return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom; };
    let moved = false;
    const move = (e) => {
      if (!moved && Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) < 3) return;
      moved = true;
      if (old) old.style.visibility = 'hidden';
      // (dragging one out of a ruler shows the guides again, when they were hidden, 0.4.16)
      if (!guidesOn()) setGuidesShown(true);
      // (a new one is for the page it is brought to, not the one worked on last, 0.4.12)
      const over = i == null && sheets.find((t) => { if (!t || t === s || !t.rendered || isPark(t.index)) return false; const b = t.el.getBoundingClientRect(); return e.clientX >= b.left && e.clientX < b.right && e.clientY >= b.top && e.clientY < b.bottom; });
      if (over) s = over;
      if (live.parentNode !== s.el) s.el.appendChild(live);
      const pos = at(e), on = inView(e) && pos >= 0 && pos <= max;
      live.style.display = on ? '' : 'none';
      live.style[axis === 'h' ? 'top' : 'left'] = pos * k() + 'px';
    };
    const stop = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', leave, true);
      window.removeEventListener('keydown', esc, true);
      live.remove();
      if (old) old.style.visibility = '';
    };
    const leave = () => stop();
    const esc = (e) => { if (e.key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); stop(); };
    const up = (e) => {
      stop();
      if (!moved) return; // (only clicked)
      const pos = at(e), on = inView(e) && pos >= 0 && pos <= max;
      const g = guidesOf(s.index, masterMode);
      if (i == null && !on) return; // (let go before it reached the page)
      if (i != null) g[axis].splice(i, 1);
      if (on && g[axis].length < 100) g[axis].push(Math.round(pos * 100) / 100);
      setGuideList(s.index, masterMode, g);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', leave, true);
    window.addEventListener('keydown', esc, true);
    move(ev);
  }
  // The exact place of a guide (0.4.16): right-click it > Position
  let guideAt = null; // { axis, i }: the one asked about
  const gposAskOpen = () => !$('gposask').hidden;
  function askGuidePos(axis, i) {
    const g = guidesOf(current, masterMode);
    if (!(i >= 0 && i < g[axis].length)) return;
    commitEdit();
    guideAt = { axis, i };
    $('gposd').textContent = axis === 'h' ? 'How far down the page the guide is.' : 'How far across the page the guide is, from its left edge.';
    $('gposl').textContent = axis === 'h' ? 'From the top' : 'From the left';
    $('gpos').value = fmtLen(g[axis][i]);
    $('gposwhy').hidden = true;
    $('gposask').hidden = false;
    $('gpos').focus();
    $('gpos').select();
  }
  function answerGuidePos(what) {
    if (!guideAt) return;
    const { axis, i } = guideAt, max = axis === 'h' ? doc.height : doc.width;
    if (what === 'ok') {
      const v = parseLen($('gpos').value);
      if (v === null || v < 0 || v > max + 0.05) {
        $('gposwhy').textContent = `Type a distance from 0 to ${fmtLen(max)}.`;
        $('gposwhy').hidden = false;
        $('gpos').focus();
        $('gpos').select();
        return;
      }
      const g = guidesOf(current, masterMode);
      if (Math.abs(g[axis][i] - v) > 0.004) { g[axis][i] = Math.min(max, Math.round(v * 100) / 100); setGuideList(current, masterMode, g); }
    }
    guideAt = null;
    $('gposask').hidden = true;
    view.focus({ preventScroll: true });
  }
  function showGuideCtx(x, y, axis, i) {
    const m = $('ctxmenu'), add = (...q) => m.appendChild(ctxItem(...q));
    m.textContent = '';
    add('Position of this guide\u2026', '', () => askGuidePos(axis, i));
    add('Delete this guide', '', () => removeGuide(axis, i));
    add(masterMode ? 'Clear guides on this master page' : 'Clear guides on this page', '', removeAllGuides);
    openCtx(x, y);
  }
  function setGuidesShown(on) {
    document.body.classList.toggle('guides', on);
    $('guides').checked = on;
    try { localStorage.setItem('openpub.guides', on ? '1' : '0'); } catch (e) { /* not remembered */ }
    for (const s of sheets) if (s && s.rendered) drawGuides(s);
    syncView();
  }
  {
    let on = true;
    try { on = localStorage.getItem('openpub.guides') !== '0'; } catch (e) { /* shown */ }
    document.body.classList.toggle('guides', on);
    $('guides').checked = on;
    $('guides').addEventListener('change', (e) => setGuidesShown(e.target.checked));
    // a guide is dragged out of a ruler: the top one gives a line across, the left one a line down
    for (const [id, axis] of [['hruler', 'h'], ['vruler', 'v']]) {
      $(id).addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !doc) return;
        const s = sheets[rulerPage()];
        if (!s || !s.rendered) return;
        e.preventDefault();
        dragGuide(axis, null, s, e);
      });
    }
  }

  function setRulers(on) {
    document.body.classList.toggle('rulers', on);
    $('rulers').checked = on;
    try { localStorage.setItem('openpub.rulers', on ? '1' : '0'); } catch (e) { /* not remembered */ }
    // (the page area changes size: a zoom that fits the window is worked out again)
    if (doc && String(zoomMode).startsWith('fit')) keepTyping(() => relayout(true)); else syncView();
    drawRulers();
  }
  {
    let on = true;
    try { on = localStorage.getItem('openpub.rulers') !== '0'; } catch (e) { /* shown */ }
    document.body.classList.toggle('rulers', on);
    $('rulers').checked = on;
    $('rulers').addEventListener('change', (e) => setRulers(e.target.checked));
    view.addEventListener('scroll', drawRulers, { passive: true });
    window.addEventListener('resize', drawRulers);
    if (window.ResizeObserver) new ResizeObserver(drawRulers).observe(view);
  }

  // ---- undo --------------------------------------------------------------------------------

  // ---- recovery copies -----------------------------------------------------------------------------
  // While there are unsaved changes the publication is sent for a recovery copy (recovery.rs):
  // 5 seconds after the first change, then at most every 30 seconds
  // (or the time chosen under File > Options).
  let autosaveTimer = 0, lastAutosave = 0;
  function scheduleAutosave() {
    if (autosaveTimer || !doc) return;
    const wait = lastAutosave ? Math.max(5000, prefs.recovery * 1000 - (Date.now() - lastAutosave)) : 5000;
    autosaveTimer = setTimeout(autosaveNow, wait);
  }
  function autosaveNow() {
    clearTimeout(autosaveTimer);
    autosaveTimer = 0;
    if (!doc || !dirty) return;
    if (drag || busy) { scheduleAutosave(); return; }
    lastAutosave = Date.now();
    send({ cmd: 'autosave', doc: docJsonLive() });
  }
  /** The publication as JSON with the text being typed in it, without ending the typing. */
  function docJsonLive() {
    if (!editing || editing.owner._commit) return JSON.stringify(doc);
    const o = editing.owner, keep = o.paras;
    try {
      o.paras = readFlow(editing.flow, keep);
      return JSON.stringify(doc);
    } finally {
      o.paras = keep;
    }
  }
  // A new publication not saved after 5 minutes of work: a reminder (once, or again after "later").
  let unsavedSince = 0, remindAfter = 5 * 60000;
  function checkUnsaved() {
    const show = prefs.remind && !!doc && !doc.path && dirty && unsavedSince && Date.now() - unsavedSince > remindAfter && $('file').hidden;
    $('savebar').hidden = !show;
  }
  setInterval(checkUnsaved, 20000);

  // (counted, so that what is typed while the program writes the file isn't taken for saved, 0.4.12)
  let edits = 0, savedAt = null;
  const docToSave = () => { const j = docJson(); savedAt = edits; return j; };
  function setDirty(v) {
    if (v) {
      edits++;
      scheduleAutosave();
      if (!unsavedSince) unsavedSince = Date.now();
    } else {
      unsavedSince = 0;
      remindAfter = 5 * 60000;
      $('savebar').hidden = true;
    }
    if (dirty === v) return;
    dirty = v;
    send({ cmd: 'dirty', value: v });
    $('docname').textContent = (doc && doc.name ? doc.name : '') + (v ? ' •' : '');
  }

  function snapshot(page) {
    const s = snapshotOf(page);
    // (the cells selected then are selected again when the step is undone)
    if (cellSel && sel && sel.page === cellSel.page) { const g = (x) => ({ r0: x.r0, r1: x.r1, c0: x.c0, c1: x.c1 }); s.cells = { seq: cellSel.shape.seq, range: g(cellSel), anchor: g(cellSel.anchor) }; }
    return s;
  }
  function snapshotOf(page) {
    // (two pages at once: something went from one to the other)
    if (Array.isArray(page)) return Object.assign(snapshot(page[0]), { more: snapshot(page[1]) });
    // (with every page go the publication's text styles: changing a style changes pages and style)
    return page == null ? { all: JSON.stringify(doc.pages), parks: JSON.stringify(PARKS.map((i) => (doc.pages[i] ? doc.pages[i].shapes : []))), w: doc.width, h: doc.height, styles: JSON.stringify(doc.styles || {}), masters: JSON.stringify(doc.masters || []), layout: JSON.stringify(doc.layout || null), noFirst: !!doc.hide_first_number, numFormat: doc.number_format || '', numStart: doc.number_start || 0, schemes: JSON.stringify([doc.scheme || null, doc.font_scheme || null]) } : { page, json: JSON.stringify(doc.pages[page]) };
  }
  /** Call before changing a page (or, with no argument, the list of pages). */
  function pushUndo(page) {
    if (masterMode && page != null) {
      // a master-page item is about to change: every page that shows it changes too
      masterBase = { page, peers: masterPeers(page) };
      page = null;
    }
    undoStack.push(snapshot(page));
    noteFits(page);
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0; // (in place: restore() may be holding it)
    setDirty(true);
    updateButtons();
  }
  function restore(from, to) {
    if (busy) { stillBusy(); return; } // (pictures, a PDF or a printout are being made of the pages as they are)
    // text being typed is committed first, as its own step: Undo then takes back the typing
    const here = editMark(); // (the cursor in it: the typing carries on afterwards)
    commitEdit();
    const e = from.pop();
    if (!e) { if (here) resumeEdit(here); return; }
    const now = snapshot(e.all ? null : e.more ? [e.page, e.more.page] : e.page);
    if (here && !e.all && here.page === e.page) now.edit = here;
    to.push(now);
    // (what was selected stays selected, if it is still there: its tab doesn't go from the ribbon)
    const kept = sel ? { page: sel.page, seqs: sel.shapes.map((s) => s.seq) } : null;
    sel = null;
    textSel = null;
    cellSel = null;
    cropMode = false;
    masterBase = null;
    if (e.all) {
      doc.pages = JSON.parse(e.all);
      setParks(JSON.parse(e.parks || '[]'));
      if (e.w && e.h) { doc.width = e.w; doc.height = e.h; }
      if (e.numFormat) doc.number_format = e.numFormat; else delete doc.number_format;
      if (e.numStart) doc.number_start = e.numStart; else delete doc.number_start;
      if (e.noFirst) doc.hide_first_number = true; else delete doc.hide_first_number;
      if (e.masters) { const ms = JSON.parse(e.masters); if (ms.length) doc.masters = ms; else delete doc.masters; }
      if (e.layout) { const ly = JSON.parse(e.layout); if (ly) doc.layout = ly; else delete doc.layout; }
      if (e.schemes) {
        const [c, f] = JSON.parse(e.schemes);
        if (c) doc.scheme = c; else delete doc.scheme;
        if (f) doc.font_scheme = f; else delete doc.font_scheme;
      }
      if (e.styles) { const st = JSON.parse(e.styles); if (Object.keys(st).length) doc.styles = st; else delete doc.styles; }
      renumberLabels();
      buildThumbs();
      relayout(true);
    } else {
      doc.pages[e.page] = JSON.parse(e.json);
      if (e.more) doc.pages[e.more.page] = JSON.parse(e.more.json);
      // (what was selected may be on the other page now: that is the page to show)
      if (e.more && kept) {
        const on = [e.page, e.more.page].find((p) => kept.seqs.every((q) => doc.pages[p].shapes.some((s) => s.seq === q)));
        if (on != null) kept.page = on;
      }
      for (const p of e.more ? [e.page, e.more.page] : [e.page]) rerender(p);
      goToIfHidden(e.more && kept ? kept.page : e.page);
    }
    hideSel();
    const again = kept && kept.seqs[0] != null && doc.pages[kept.page] ? doc.pages[kept.page].shapes.filter((s) => kept.seqs.includes(s.seq) && inMode(s)) : [];
    if (again.length && again.length === kept.seqs.length) {
      sel = { page: kept.page, shape: again[again.length - 1], shapes: again };
      const g = e.cells, t = g && again.length === 1 && again[0].seq === g.seq && again[0].table;
      if (t && g.range.r1 < t.rows.length && g.range.c1 < t.cols.length) cellSel = Object.assign({ page: kept.page, shape: again[0], anchor: Object.assign({}, g.anchor) }, normRange(t, g.range));
      showSel();
    }
    setDirty(true);
    updateButtons();
    syncToolbar();
    updateSelInfo();
    // a step of typing, undone or redone while typing: the cursor goes back to where it was
    if (here && e.edit && !e.all && !masterMode) resumeEdit(e.edit);
  }
  function goToIfHidden(i) {
    const s = sheets[i];
    if (!s) return;
    const r = s.el.getBoundingClientRect(), v = view.getBoundingClientRect();
    if (r.bottom < v.top + 40 || r.top > v.bottom - 40) goTo(i);
  }

  /** Redraws a page after a change (and copies master-page changes to the other pages). */
  function rerender(i) {
    if (masterBase && masterBase.page === i) {
      const peers = masterBase.peers;
      masterBase = null;
      spreadMaster(i, peers);
    }
    const s = sheets[i];
    if (s) renderSheet(s, true);
    keepFits(i);
    refreshThumb(i);
    drawObjects();
  }
  /** Redraws a page that isn't being edited: now if it is near the view, otherwise when it comes into view. */
  function redraw(i) {
    const s = sheets[i];
    if (s) {
      if (s.visible) renderSheet(s, true);
      else s.rendered = 0;
    }
    refreshThumb(i);
  }

  // ---- master pages ------------------------------------------------------------------------

  function masterSeqs(i) {
    return new Set(doc.pages[i].shapes.filter((s) => s.from_master).map((s) => s.seq));
  }
  // Which master page each page uses is kept in it (`page.master`, 0.3.79; 0: none, Publisher's
  // "Ignore master page"). What is on a master page is on the pages that use it, marked
  // `from_master`; while no page uses it, `doc.masters` holds it.
  const isMasterId = (v) => Number.isInteger(v) && v >= 0;
  const usedMasters = () => [...new Set(doc.pages.map((p) => p.master).filter((id) => id > 0))];
  const freshMasterId = () => Math.max(0, ...doc.pages.map((p) => (isMasterId(p.master) ? p.master : 0)), ...(doc.masters || []).map((m) => m.id || 0)) + 1;
  /** Pages from before 0.3.79 don't say which master page they use: those with a master item in
   * common share one, and so do those with none. */
  function settleMasters() {
    if (doc.pages.every((p) => isMasterId(p.master))) return;
    const bySeq = new Map();
    let empty = 0;
    doc.pages.forEach((p, i) => { if (p.master > 0) for (const x of masterSeqs(i)) bySeq.set(x, p.master); });
    doc.pages.forEach((p, i) => {
      if (isMasterId(p.master)) return;
      const mine = [...masterSeqs(i)];
      const hit = mine.find((x) => bySeq.has(x));
      if (hit !== undefined) p.master = bySeq.get(hit);
      else if (mine.length) p.master = freshMasterId();
      else p.master = empty || (empty = freshMasterId());
      for (const x of mine) bySeq.set(x, p.master);
    });
  }
  /** The master page that page i uses (its number; 0: none). */
  function masterOf(i) {
    settleMasters();
    return doc.pages[i] ? doc.pages[i].master : 0;
  }
  /** What is kept about a master page (`make`: made if there is nothing yet). */
  function masterEntry(id, make) {
    if (!(id > 0)) return null;
    let e = (doc.masters || []).find((m) => m && m.id === id);
    if (!e && make) {
      e = { id, name: masterName(id) };
      (doc.masters || (doc.masters = [])).push(e);
    }
    return e || null;
  }
  /** The master pages, each { id, name, pages: [the pages that use it] }. */
  function masterList() {
    if (!doc) return [];
    settleMasters();
    const ids = usedMasters();
    for (const m of doc.masters || []) if (m && m.id > 0 && !ids.includes(m.id)) ids.push(m.id);
    ids.sort((a, b) => a - b);
    const named = new Map(ids.map((id) => [id, ((doc.masters || []).find((m) => m.id === id) || {}).name || '']));
    const taken = new Set(named.values());
    let n = 0;
    return ids.map((id) => {
      let name = named.get(id);
      while (!name) {
        const letters = OpenPub.pageText({ number_format: 'A' }, ++n);
        if (!taken.has('Master Page ' + letters)) name = 'Master Page ' + letters;
      }
      return { id, name, pages: doc.pages.map((p, i) => (p.master === id ? i : -1)).filter((i) => i >= 0) };
    });
  }
  const masterName = (id) => { const m = masterList().find((x) => x.id === id); return m ? m.name : 'Master Page'; };
  /** What is on a master page. */
  function masterItems(id) {
    const pg = doc.pages.find((p) => p.master === id);
    if (pg) return pg.shapes.filter((s) => s.from_master);
    const e = masterEntry(id);
    return (e && e.shapes) || [];
  }
  /** Before `pages` stop using their master pages (or go): one that is left with no page keeps its things. */
  function keepMasters(pages) {
    for (const id of new Set(pages.map((i) => doc.pages[i].master))) {
      if (!(id > 0) || doc.pages.some((p, i) => p.master === id && !pages.includes(i))) continue;
      const items = masterItems(id);
      if (items.length || masterEntry(id)) masterEntry(id, true).shapes = clone(items);
    }
  }
  // The background of a master page (0.4.16) is kept with it, for the pages that come to use it;
  // each page has its own copy, so that a page can also have another.
  const BG = ['background', 'background_sc', 'background_fill'];
  const bgOf = (o) => (o && (o.background || o.background_fill) ? BG.map((key) => (o[key] == null ? null : o[key])) : null);
  const sameBg = (p, q) => JSON.stringify(bgOf(p)) === JSON.stringify(bgOf(q));
  function giveBg(to, from) {
    const b = bgOf(from);
    BG.forEach((key, i) => { if (b && b[i] != null) to[key] = clone(b[i]); else delete to[key]; });
  }
  function useMaster(pages, id) {
    const items = id > 0 ? clone(masterItems(id)) : [], to = masterEntry(id);
    keepMasters(pages.filter((i) => doc.pages[i].master !== id));
    for (const i of pages) {
      const pg = doc.pages[i], from = masterEntry(pg.master);
      // (a page with a background of its own, or without the one its master page has, stays like that)
      if (pg.master !== id && sameBg(pg, from)) giveBg(pg, to);
      pg.master = id;
      pg.shapes = clone(items).concat(pg.shapes.filter((s) => !s.from_master));
    }
    const e = masterEntry(id);
    if (e) delete e.shapes; // (the pages have them now)
  }
  function afterMasters(pages) {
    sel = null;
    textSel = null;
    hideSel();
    for (const i of pages) redraw(i);
    if (sheets[current]) renderSheet(sheets[current], true);
    setDirty(true);
    if (masterMode) updateMasterBar();
    updateButtons();
    drawObjects();
  }
  /** Page Design > Master pages: `pages` use master page `id` (0: none). */
  function applyMaster(pages, id) {
    if (!doc || busy) return false;
    commitEdit();
    if (id !== 0 && !masterList().some((m) => m.id === id)) return false;
    pages = pages.filter((i) => doc.pages[i] && masterOf(i) !== id);
    if (!pages.length) return true;
    pushUndo(null);
    masterBase = null;
    useMaster(pages, id);
    if (masterPair() && !sidesKept()) clearSides();
    afterMasters(pages);
    return true;
  }
  // A master page for right-hand pages (1, 3, 5...) and one for left-hand pages, as in Publisher's
  // two-page master (0.4.16): they are marked, and pages that change sides, because one is added
  // or taken out before them, change master pages too.
  const sideOf = (i) => (i % 2 ? 'left' : 'right');
  function masterPair() {
    const find = (side) => (doc.masters || []).find((m) => m && m.id > 0 && m.side === side);
    const l = find('left'), r = find('right');
    return l && r ? { left: l.id, right: r.id } : null;
  }
  function clearSides() { for (const m of doc.masters || []) delete m.side; }
  function setSides(right, left) {
    clearSides();
    masterEntry(right, true).side = 'right';
    masterEntry(left, true).side = 'left';
  }
  /** The two master pages, when every page that uses one of them is on its side. */
  function sidesKept() {
    settleMasters();
    const pair = masterPair();
    return pair && doc.pages.every((p, i) => (p.master !== pair.left && p.master !== pair.right) || p.master === pair[sideOf(i)]) ? pair : null;
  }
  /** After pages were added, moved or taken out: each has the master page of its side again. */
  function settleSides(pair) {
    if (!pair) return;
    const wrong = { left: [], right: [] };
    doc.pages.forEach((p, i) => { const side = sideOf(i); if ((p.master === pair.left || p.master === pair.right) && p.master !== pair[side]) wrong[side].push(i); });
    if (wrong.right.length) useMaster(wrong.right, pair.right);
    if (wrong.left.length) useMaster(wrong.left, pair.left);
  }
  /** Master pages > Use this one for > Right-hand (left-hand) pages. */
  function applySide(side) {
    if (!doc || busy) return false;
    commitEdit();
    const id = masterOf(current), e = masterEntry(id);
    if (!(id > 0) || (side !== 'left' && side !== 'right')) return false;
    // (a first page that is different stays so)
    const front = firstIsDifferent() && masterOf(0) !== id && (masterEntry(masterOf(0)) || {}).first ? 0 : -1;
    const here = doc.pages.map((p, i) => i).filter((i) => i !== front && sideOf(i) === side);
    const others = doc.pages.map((p, i) => i).filter((i) => i !== front && sideOf(i) !== side);
    const todo = here.filter((i) => doc.pages[i].master !== id);
    const over = [...new Set(others.map((i) => doc.pages[i].master))];
    const other = over.length === 1 && over[0] !== id && over[0] > 0 ? over[0] : 0;
    const known = other && e && e.side === side && (masterEntry(other) || {}).side;
    if (!todo.length && (known || !other)) {
      showNotes([over.includes(id) ? `Every page uses this master page. For the ${side === 'left' ? 'right' : 'left'}-hand pages to have another: go to one, choose Master pages > Make a copy or New master page, and then ${side === 'left' ? 'Right' : 'Left'}-hand pages.` : `The ${side}-hand pages use this master page already.`], 9000);
      return false;
    }
    pushUndo(null);
    masterBase = null;
    if (todo.length) useMaster(todo, id);
    if (other) { if (side === 'right') setSides(id, other); else setSides(other, id); } else if (!sidesKept()) clearSides();
    afterMasters(todo);
    showNotes([other ? `${masterName(id)} is for the ${side}-hand pages now, and ${masterName(other)} for the ${side === 'left' ? 'right' : 'left'}-hand pages. Pages you add get the one for their side.` : `The ${side}-hand pages use ${masterName(id)} now.`], 7000);
    return true;
  }
  /** "2-5, 8" as places in the list of pages; null when it isn't pages of this publication. */
  function readPages(text) {
    const parts = String(text).replace(/\s*(?:-|\u2013|\u2014|\bto\b)\s*/gi, '-').split(/[,;\s]+/).filter(Boolean), out = new Set();
    for (const p of parts) {
      const m = p.match(/^(\d+)(?:-(\d+))?$/);
      if (!m) return null;
      let x = +m[1], y = m[2] ? +m[2] : x;
      if (x > y) [x, y] = [y, x];
      if (x < 1 || y > doc.pages.length) return null;
      for (let i = x; i <= y; i++) out.add(i - 1);
    }
    return out.size ? [...out].sort((x, y) => x - y) : null;
  }
  const badPages = () => (doc.pages.length === 1 ? 'There is only page 1.' : `Type pages from 1 to ${doc.pages.length}, such as 2-4, 7.`);
  function applyMasterToPages() {
    const list = readPages($('masterpages').value), why = $('masterpageswhy');
    if (!list) { why.textContent = badPages(); why.hidden = false; $('masterpages').focus(); $('masterpages').select(); return; }
    closeMenus();
    const id = masterOf(current);
    if (applyMaster(list, id)) showNotes([`${list.length === 1 ? 'Page' : 'Pages'} ${pageRange(list).replace(/^pages? /, '')} use${list.length === 1 ? 's' : ''} ${id ? masterName(id) : 'no master page'} now.`], 4000);
  }
  /** Gives a master page another name; says what is wrong with it, or ''. */
  function renameMaster(id, name) {
    name = String(name || '').trim().slice(0, 40);
    if (!name) return 'Type a name.';
    const now = masterList().find((m) => m.id === id);
    if (!now) return 'There is no such master page.';
    if (now.name === name) return '';
    if (masterList().some((m) => m.id !== id && m.name.toLowerCase() === name.toLowerCase())) return 'Another master page has that name.';
    commitEdit();
    pushUndo(null);
    masterBase = null;
    for (const m of masterList()) masterEntry(m.id, true); // (the others keep the names they show)
    masterEntry(id).name = name;
    if (masterMode) updateMasterBar();
    announce('Renamed');
    return '';
  }
  /** A new master page like `id`, with things of its own; not used by any page yet. */
  function likeMaster(id, name) {
    for (const m of masterList()) masterEntry(m.id, true);
    const old = masterEntry(id), e = clone(old), names = new Set(masterList().map((m) => m.name.toLowerCase()));
    e.id = freshMasterId();
    delete e.side;
    delete e.first;
    let q = name;
    for (let n = 2; names.has(q.toLowerCase()); n++) q = name + ' ' + n;
    e.name = q;
    e.shapes = clone(masterItems(id));
    // (seq numbers of their own: older versions tell master pages apart by them)
    for (const s of e.shapes) reseq(s);
    doc.masters.push(e);
    return e.id;
  }
  /** Master pages > Make a copy for this page. */
  function copyMaster() {
    const id = masterOf(current);
    if (!doc || busy || !(id > 0)) return false;
    commitEdit();
    pushUndo(null);
    masterBase = null;
    const made = likeMaster(id, masterName(id) + ' copy');
    useMaster([current], made);
    if (masterPair() && !sidesKept()) clearSides();
    afterMasters([current]);
    showNotes([`Page ${current + 1} uses ${masterName(made)} now. What you change on it shows on this page only.`], 6000);
    return true;
  }
  /** Takes a master page out; the pages that use it get another. */
  function deleteMaster(id) {
    if (!doc || busy) return false;
    commitEdit();
    const list = masterList(), it = list.find((m) => m.id === id);
    if (!it || list.length < 2) return false;
    const pair = masterPair(), used = list.filter((m) => m.id !== id && m.pages.length);
    const to = pair && pair.left === id ? pair.right : pair && pair.right === id ? pair.left : (used[0] || list.find((m) => m.id !== id)).id;
    const sides = sidesKept();
    pushUndo(null);
    masterBase = null;
    for (const m of list) masterEntry(m.id, true);
    if (it.pages.length) useMaster(it.pages, to);
    if (sides && sides.left !== id && sides.right !== id) settleSides(sides);
    doc.masters = doc.masters.filter((m) => m.id !== id);
    if (pair && (pair.left === id || pair.right === id)) clearSides();
    afterMasters(it.pages);
    showNotes([it.pages.length ? `${it.name} is gone. ${pageRange(it.pages).replace(/^p/, 'P')} use${it.pages.length === 1 ? 's' : ''} ${[...new Set(it.pages.map((i) => doc.pages[i].master))].map(masterName).join(' and ')} now.` : `${it.name} is gone.`], 6000);
    return true;
  }
  function showMasterRename(on) {
    $('masterrenbox').hidden = !on;
    $('masterren').setAttribute('aria-expanded', String(on));
    $('masterrenwhy').hidden = true;
    if (!on) return;
    $('masterrenname').value = masterName(masterOf(current));
    $('masterrenname').focus();
    $('masterrenname').select();
  }
  function renameMasterFromMenu() {
    const why = renameMaster(masterOf(current), $('masterrenname').value);
    if (!why) { closeMenus(); return; }
    $('masterrenwhy').textContent = why;
    $('masterrenwhy').hidden = false;
    $('masterrenname').focus();
  }
  /** Page Design > Master pages > New: a blank master page for the current page, opened to work on. */
  function newMaster() {
    if (!doc || busy) return false;
    commitEdit();
    settleMasters();
    if (masterMode) setMasterMode(false);
    pushUndo(null);
    masterBase = null;
    const id = freshMasterId();
    for (const m of masterList()) if (m.pages.length) masterEntry(m.id, true); // (names stay as they are)
    useMaster([current], id);
    masterEntry(id, true);
    afterMasters([current]);
    setMasterMode(true);
    return true;
  }
  /** "Different first page": page 1 has a master page to itself. */
  // (not when it is the only right-hand page of a left and a right master page)
  const firstIsDifferent = () => !!doc && doc.pages.length > 1 && masterOf(0) > 0 && doc.pages.slice(1).every((p) => p.master !== doc.pages[0].master) && (sidesKept() || {}).right !== doc.pages[0].master;
  /** On: page 1 gets a master page of its own, with what is on it now but without the header and
   * footer. Off: page 1 uses the second page's master page again. */
  function setDifferentFirst(on) {
    if (!doc || busy || doc.pages.length < 2 || on === firstIsDifferent()) return false;
    commitEdit();
    pushUndo(null);
    masterBase = null;
    if (on) {
      const was = findHeaderFooter(0, 'header'), foot = findHeaderFooter(0, 'footer');
      const kept = (doc.masters || []).find((m) => m.first && !doc.pages.some((p) => p.master === m.id));
      const id = kept ? kept.id : freshMasterId();
      if (masterOf(0) > 0) masterEntry(masterOf(0), true);
      // (the background stays: only the header and footer go)
      if (!kept) giveBg(masterEntry(id, true), masterEntry(masterOf(0)));
      const items = clone(doc.pages[0].shapes.filter((s) => s.from_master && s !== was && s !== foot));
      useMaster([0], id);
      if (!kept) {
        // (items of their own: seq numbers are what older versions tell master pages apart by)
        for (const s of items) reseq(s);
        doc.pages[0].shapes = items.concat(doc.pages[0].shapes);
        masterEntry(id, true).name = 'First page';
        masterEntry(id).first = true;
      }
    } else {
      // (with a left and a right one, the first page is a right-hand page)
      const next = masterOf(1), pair = masterPair();
      useMaster([0], pair && next === pair.left ? pair.right : next);
    }
    if (masterPair() && !sidesKept()) clearSides();
    afterMasters([0]);
    return true;
  }
  /** A page to work on the master page from: the current one, or the first that uses one. */
  function masterPage() {
    if (masterOf(current) > 0) return current;
    const i = doc.pages.findIndex((p) => p.master > 0);
    return i;
  }
  /** The Master pages menu. */
  function fillMasters() {
    const box = $('masterlist');
    box.textContent = '';
    if (!doc) return;
    const mine = masterOf(current);
    const row = (id, name, note) => {
      const b = mk('button', '', name);
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(id === mine));
      b.dataset.master = id;
      b.title = id ? 'This page uses ' + name : 'Nothing from a master page on this page';
      if (note) b.appendChild(mk('span', 'note', note));
      b.addEventListener('click', () => { closeMenus(); applyMaster([current], id); });
      box.appendChild(b);
    };
    const pair = masterPair(), all = masterList();
    for (const m of all) row(m.id, m.name, (pair && m.id === pair.left ? 'left-hand, ' : pair && m.id === pair.right ? 'right-hand, ' : '') + (m.pages.length ? pageRange(m.pages) : 'not used'));
    row(0, 'None');
    const now = all.find((m) => m.id === mine);
    $('masterfor').textContent = `Use ${now ? now.name : 'no master page'} for`;
    $('masterright').disabled = $('masterleft').disabled = !now || doc.pages.length < 2;
    $('masterpages').value = '';
    $('masterpages').disabled = $('masterpagesgo').disabled = doc.pages.length < 2;
    $('masterpages').placeholder = doc.pages.length > 2 ? `2-${doc.pages.length}` : '2';
    $('masterpageswhy').hidden = true;
    $('mastercopy').disabled = $('masterren').disabled = !now;
    // (the last one stays: there is always a master page to go back to)
    $('masterdel').disabled = !now || all.length < 2;
    $('masterdel').textContent = now ? `Delete ${now.name}` : 'Delete the master page';
    showMasterRename(false);
    $('masterfirst').setAttribute('aria-checked', String(firstIsDifferent()));
    $('masterfirst').disabled = doc.pages.length < 2;
    $('masterall').disabled = doc.pages.every((p) => p.master === mine);
  }
  /** [0, 1, 2, 5] as "pages 1-3, 6". */
  function pageRange(list) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      let j = i;
      while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
      out.push(j > i ? `${list[i] + 1}\u2013${list[j] + 1}` : String(list[i] + 1));
      i = j;
    }
    return (list.length === 1 ? 'page ' : 'pages ') + (out.length > 6 ? out.slice(0, 5).join(', ') + '\u2026' : out.join(', '));
  }
  /** The pages that use the same master page as page i (including i). */
  function masterPeers(i) {
    const id = masterOf(i);
    return id > 0 ? doc.pages.map((p, q) => (p.master === id ? q : -1)).filter((q) => q >= 0) : [i];
  }
  /** Gives every peer page the master items of page i. */
  function spreadMaster(i, peers) {
    const items = doc.pages[i].shapes.filter((s) => s.from_master);
    for (const q of peers) {
      if (q === i || !doc.pages[q]) continue;
      const pg = doc.pages[q];
      pg.shapes = clone(items).concat(pg.shapes.filter((s) => !s.from_master));
      redraw(q);
    }
  }
  function setMasterMode(on) {
    commitEdit();
    if (on && !masterMode && doc && !(masterOf(current) > 0)) {
      // this page uses no master page: the first one that does shows it, or else it gets one
      const i = masterPage();
      if (i < 0) { newMaster(); return; }
      goTo(i);
    }
    select(0, null);
    const was = masterMode;
    masterMode = !!on;
    masterBase = null;
    if (was && !masterMode) tidyHeaderFooter();
    document.body.classList.toggle('master-mode', masterMode);
    // (a page number hidden on the first page shows while the master page is edited)
    if (was !== masterMode && doc && doc.hide_first_number) redraw(0);
    if (was && !masterMode && doc) redrawParks();
    $('masterbar').hidden = !masterMode;
    $('mastermode').setAttribute('aria-pressed', String(masterMode));
    if (masterMode) updateMasterBar();
    if (was !== masterMode && doc) for (const s of sheets) if (s && s.rendered) drawGuides(s);
    syncView();
    updateButtons();
    updateSelInfo();
  }
  function updateMasterBar() {
    if (!doc) return;
    const peers = masterPeers(current);
    if (!(masterOf(current) > 0)) {
      setMasterMode(false);
      showNotes([`Page ${current + 1} doesn't use a master page (Page Design > Master pages).`], 5000);
      return;
    }
    $('mfirst').checked = firstIsDifferent();
    $('mfirst').disabled = doc.pages.length < 2;
    const entry = masterEntry(masterOf(current)), several = masterList().length > 1;
    const where = peers.length === doc.pages.length ? (peers.length === 1 ? 'the page' : `all ${peers.length} pages`) : pageRange(peers);
    $('masterinfo').textContent = `${several && entry && entry.name ? entry.name : 'Master page'}: what you put here shows on ${where}.`;
  }

  // ---- geometry ----------------------------------------------------------------------------

  /** The page-aligned box around a (possibly rotated) shape. */
  function aabb(s) {
    const r = rad(s.rotation || 0);
    if (!r) return { x: s.x, y: s.y, w: s.w, h: s.h };
    const c = Math.abs(Math.cos(r)), n = Math.abs(Math.sin(r));
    const w = s.w * c + s.h * n, h = s.w * n + s.h * c;
    return { x: s.x + s.w / 2 - w / 2, y: s.y + s.h / 2 - h / 2, w, h };
  }
  function union(list) {
    const x0 = Math.min(...list.map((b) => b.x)), y0 = Math.min(...list.map((b) => b.y));
    const x1 = Math.max(...list.map((b) => b.x + b.w)), y1 = Math.max(...list.map((b) => b.y + b.h));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  /** Moves the edges of a rotated frame: d = [left, top, right, bottom] in the frame's own axes. */
  function reframe(o, d, rot) {
    const L = -o.w / 2 + d[0], T = -o.h / 2 + d[1], R = o.w / 2 + d[2], B = o.h / 2 + d[3];
    const w = R - L, h = B - T, lx = (L + R) / 2, ly = (T + B) / 2;
    const a = rad(rot || 0);
    const cx = o.x + o.w / 2 + lx * Math.cos(a) - ly * Math.sin(a);
    const cy = o.y + o.h / 2 + lx * Math.sin(a) + ly * Math.cos(a);
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }
  /** A point on the page in a shape's own (unrotated) axes, from its top-left corner. */
  function toLocal(sh, p) {
    const a = rad(-seenTurn(sh));
    const dx = p.x - (sh.x + sh.w / 2), dy = p.y - (sh.y + sh.h / 2);
    return { x: dx * Math.cos(a) - dy * Math.sin(a) + sh.w / 2, y: dx * Math.sin(a) + dy * Math.cos(a) + sh.h / 2 };
  }
  function shift(shape, dx, dy) {
    shape.x += dx;
    shape.y += dy;
    for (const c of shape.children || []) shift(c, dx, dy);
  }
  /** Gives a shape a new frame; groups scale their members, tables their rows and columns. */
  function setFrame(sh, n) {
    const o = { x: sh.x, y: sh.y, w: sh.w, h: sh.h };
    const sx = o.w > 0 ? n.w / o.w : 1, sy = o.h > 0 ? n.h / o.h : 1;
    // (each by its own old and new frame: one lying on its side is turned in there, 0.4.13)
    if (sh.kind === 'group') for (const c of sh.children || []) setFrame(c, scaledFrame(c, o, n));
    if (sh.table) scaleTable(sh.table, sx, sy);
    Object.assign(sh, n);
  }
  /** Where object `s` goes, and how big it is, when the box `o` round it and others becomes `n`. */
  function scaledFrame(s, o, n) {
    const sx = o.w > 0 ? n.w / o.w : 1, sy = o.h > 0 ? n.h / o.h : 1, on = Math.abs(Math.sin(rad(s.rotation || 0))) > 0.7;
    // (one lying on its side gets wider as the box gets taller)
    const w = s.w * (on ? sy : sx), h = s.h * (on ? sx : sy);
    return { x: n.x + (s.x + s.w / 2 - o.x) * sx - w / 2, y: n.y + (s.y + s.h / 2 - o.y) * sy - h / 2, w, h };
  }
  function scaleTable(t, sx, sy) {
    t.cols = t.cols.map((v) => v * sx);
    t.rows = t.rows.map((v) => v * sy);
  }
  /** How far a shape is turned as it is seen: a line flipped once is drawn turned the other way
   * (render.js drawnTurn). The box, its frame and the mouse go by this (0.4.12). */
  const seenTurn = (s) => normDeg(OpenPub.drawnTurn(s) || 0);
  const setSeenTurn = (s, a) => setRot(s, s.kind === 'line' && !!s.flip_h !== !!s.flip_v ? -a : a);
  function setRot(sh, a) {
    a = Math.round(normDeg(a) * 100) / 100;
    if (a === 0 || a === 360) delete sh.rotation;
    else sh.rotation = a;
  }
  function previewRotate(el, sh, a) {
    if (!el) return;
    if (sh.kind === 'group') {
      el.style.transformOrigin = `${sh.x + sh.w / 2}pt ${sh.y + sh.h / 2}pt`;
      const f = sh.flip_h || sh.flip_v ? ` scale(${sh.flip_h ? -1 : 1}, ${sh.flip_v ? -1 : 1})` : '';
      el.style.transform = `rotate(${a}deg)${f}`;
    } else {
      el.style.transform = a ? `rotate(${a}deg)` : '';
    }
  }

  // ---- selection ---------------------------------------------------------------------------

  function shapeEl(page, shape) {
    const s = sheets[page];
    if (!s) return null;
    for (const e of s.clip.querySelectorAll('.op-shape')) if (e.opShape === shape) return e;
    return null;
  }

  /** Master-page items can only be picked in master-page mode, page items only outside it. */
  const inMode = (s) => !!s.from_master === masterMode && !s.hidden;

  /** A shape with nothing in it: only an outline. */
  function isHollow(s) {
    if (!s || s.kind !== 'shape' || s.wordart || s.placeholder || s.image != null || (s.fill && s.fill.opacity !== 0)) return false;
    return !(s.text && s.text.paras.some((p) => p.runs.some((r) => r.object || r.field || (r.text || '').trim())));
  }
  /** Clicks inside an outline go to what is under it, as in Publisher (0.3.82): a border round the
   * page would otherwise take every click on the page. Only a strip along its line takes them. */
  function openHollow(wrap) {
    const NS = 'http://www.w3.org/2000/svg';
    for (const el of wrap.querySelectorAll('.op-shape')) {
      const s = el.opShape;
      if (!isHollow(s)) continue;
      const W = Math.max(s.w, 1), H = Math.max(s.h, 1), svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'op-hit');
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const drawn = s.border_art ? [] : [...(el.querySelector(':scope > .op-look') || el).querySelectorAll(':scope > .op-svg path, :scope > .op-svg rect, :scope > .op-svg ellipse')].filter((p) => !p.closest('defs, clipPath, mask, pattern'));
      const z = s.border_art ? Math.min(s.border_art.size || 12, W / 2, H / 2) : 0; // (its pictures lie inside the frame)
      if (!drawn.length) { const r = document.createElementNS(NS, 'rect'); for (const [at, v] of [['x', z / 2], ['y', z / 2], ['width', W - z], ['height', H - z]]) r.setAttribute(at, v); drawn.push(r); }
      else if (s.flip_h || s.flip_v) svg.style.transform = `scale(${s.flip_h ? -1 : 1}, ${s.flip_v ? -1 : 1})`;
      const wide = s.border_art ? z * k() - 4 : s.line ? s.line.width * k() : 0;
      for (const p of drawn) {
        const c = p.cloneNode(false);
        for (const at of ['style', 'filter', 'mask', 'clip-path', 'stroke-dasharray', 'marker-start', 'marker-end']) c.removeAttribute(at);
        for (const [at, v] of [['fill', 'none'], ['stroke', 'transparent'], ['stroke-width', Math.max(10, wide + 4)], ['vector-effect', 'non-scaling-stroke']]) c.setAttribute(at, v);
        svg.appendChild(c);
      }
      el.appendChild(svg);
      el.classList.add('op-hollow');
    }
  }
  /** What was clicked. A click inside an outline with nothing under it still finds the outline
   * (to move it, or to type in it) - but not a border round most of the page. */
  function clicked(e, sheetEl) {
    const t = e.target;
    if (topShape(t, sheetEl) || !t.closest || t.closest('.selbox, .guideline')) return t;
    const all = [...sheetEl.querySelectorAll('.op-hollow')].reverse();
    for (const el of all) {
      const s = el.opShape, r = el.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom || s.w * s.h > doc.width * doc.height * 0.6 || !topShape(el, sheetEl)) continue;
      return el.querySelector('.op-flow') || el;
    }
    return t;
  }

  /** The top-level shape of a page under a DOM node (null if it can't be picked now). */
  function topShape(node, sheetEl) {
    let top = null;
    for (let n = node; n && n !== sheetEl; n = n.parentElement) if (n.opShape) top = n;
    if (!top || !inMode(top.opShape)) return null;
    return top.opShape;
  }

  const single = () => (sel && sel.shapes.length === 1 ? sel.shape : null);
  const selTable = () => { const s = single(); return s && s.kind === 'table' && s.table ? s : null; };
  const selPicture = () => { const s = single(); return s && s.image != null && s.kind !== 'group' ? s : null; };
  /** The picture (or empty picture frame) a selected thing is, or the only one in a group: a
   * picture with its caption is a group, and its picture can still be changed. */
  function picIn(s) {
    if (!s) return null;
    const is = (x) => !x.wordart && (x.image != null || !!x.placeholder);
    if (s.kind !== 'group') return is(s) ? s : null;
    const l = leaves([s]).filter(is);
    return l.length === 1 ? l[0] : null;
  }
  const selFrame = () => picIn(single());
  /** The selected picture, also one in a group with its caption. */
  const selAnyPicture = () => { const p = selFrame(); return p && p.image != null ? p : null; };
  /** All the pictures selected, also those in groups (0.4.14). */
  const selPics = () => (sel ? leaves(sel.shapes).filter((s) => s.image != null && !s.wordart && s.kind !== 'table') : []);
  /** The picture Crop works on: the selected one, or the one in a group with its caption. (Not in
   * a group that is turned or flipped: the picture isn't where its own numbers say.) */
  const straight = (s) => groupsRound(s).every((g) => !g.rotation && !g.flip_h && !g.flip_v);
  const cropPic = () => { const p = selAnyPicture(); return p && (p === single() || straight(p)) ? p : null; };
  /** A picture in a group has another frame (it was `o`): the words that go with it keep their
   * places by it, and the group is as big as what is in it. */
  function groupFollows(pic, o) {
    const groups = groupsRound(pic);
    if (!groups.length) return;
    const axis = (s, at, len, span) => {
      const p0 = o[at], p1 = o[at] + o[len], d0 = pic[at] - p0, d1 = pic[at] + pic[len] - p1, c0 = s[at], c1 = s[at] + s[len];
      if (c0 <= p0 + 1 && c1 >= p1 - 1) return span ? [d0, d1] : [d1, d1]; // (as wide as the picture: it stays so)
      const off = (c0 + c1 - p0 - p1) / 2, d = Math.abs(off) < 1 ? (d0 + d1) / 2 : off > 0 ? d1 : d0;
      return [d, d];
    };
    for (const g of groups) {
      for (const s of (g.children || []).filter(isCaption)) {
        // (words over the picture keep their height, at its foot; the card behind it, and words beside it, don't)
        const x = axis(s, 'x', 'w', true), y = axis(s, 'y', 'h', !s.text || s.x >= o.x + o.w - 1 || s.x + s.w <= o.x + 1);
        setFrame(s, { x: s.x + x[0], y: s.y + y[0], w: Math.max(1, s.w + x[1] - x[0]), h: Math.max(1, s.h + y[1] - y[0]) });
      }
    }
    // (from the innermost out)
    for (const g of groups) { const u = union(g.children.map(aabb)); Object.assign(g, { x: u.x, y: u.y, w: u.w, h: u.h }); }
  }
  /** Shapes with groups opened up. */
  function leaves(list) {
    const out = [];
    const walk = (s) => { if (s.kind === 'group') (s.children || []).forEach(walk); else out.push(s); };
    list.forEach(walk);
    return out;
  }
  /** The selected shapes in stacking order. */
  function selOrdered() {
    if (!sel) return [];
    const ps = doc.pages[sel.page].shapes;
    return sel.shapes.slice().sort((a, b) => ps.indexOf(a) - ps.indexOf(b));
  }

  let selBoxes = [];
  function hideSel() {
    for (const b of selBoxes) b.remove();
    selBoxes = [];
  }
  function showSel() {
    hideSel();
    if (cropMode && !cropPic()) cropMode = false; // (its group was turned or flipped)
    updateSelInfo();
    drawRulers();
    if (!sel) return;
    const s = sheets[sel.page];
    if (!s || !s.rendered) return;
    const multi = sel.shapes.length > 1;
    for (const sh of sel.shapes) {
      const b = document.createElement('div');
      b.className = 'selbox' + (multi ? ' multi' : '') + (sh.from_master ? ' master' : '') + (sh.kind === 'line' && !multi ? ' line' : '');
      if (editing && editing.shape === sh) b.classList.add('editing');
      if (sh.locked) b.classList.add('locked');
      // (cropping a picture that has a caption: the box is the picture's own, 0.4.14)
      const cut = cropMode && !multi ? cropPic() : null, box = cut || sh;
      placeBox(b, box.x, box.y, box.w, box.h, seenTurn(box));
      b.opShape = sh;
      if (!multi) {
        if (cut) addCropBits(b, cut);
        else addHandles(b, sh);
        if (cellSel && cellSel.shape === sh && !editing) addCellMarks(b, sh);
      }
      s.el.appendChild(b);
      selBoxes.push(b);
    }
    if (multi) {
      const u = union(sel.shapes.map(aabb));
      const b = document.createElement('div');
      b.className = 'selbox union';
      placeBox(b, u.x, u.y, u.w, u.h, 0);
      // (dragged by its corners all of them change size together, 0.4.13)
      if (!editing && !sel.shapes.some((x) => x.locked)) for (const h of SIDES) b.appendChild(handle(h));
      s.el.appendChild(b);
      selBoxes.push(b);
    }
  }
  function handle(h, title) {
    const d = document.createElement('div');
    d.className = 'h ' + h;
    d.dataset.h = h;
    if (title) d.title = title;
    return d;
  }
  const SIDES = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'];
  function addHandles(b, sh) {
    if (sh.kind === 'line') { addLineEnds(b, sh); addYellow(b, sh); return; }
    for (const h of SIDES) b.appendChild(handle(h));
    addYellow(b, sh);
    const stem = document.createElement('div');
    stem.className = 'stem';
    b.appendChild(stem);
    b.appendChild(handle('rot', 'Drag to rotate (hold Shift for 15° steps)'));
    if (sh.kind === 'table') {
      const g = handle('grip', 'Drag to move the table; click to select all of it (Delete then takes it off the page)');
      g.textContent = '✥';
      b.appendChild(g);
    }
  }
  // ---- the ends of a line, and the yellow handles (0.4.13) ------------------------------------
  /** Where a line starts and ends, on the page. */
  function lineEnds(s) {
    const a = rad(seenTurn(s)), cx = s.x + s.w / 2, cy = s.y + s.h / 2;
    const at = (x, y) => ({ x: cx + (x - s.w / 2) * Math.cos(a) - (y - s.h / 2) * Math.sin(a), y: cy + (x - s.w / 2) * Math.sin(a) + (y - s.h / 2) * Math.cos(a) });
    return [at(s.flip_h ? s.w : 0, s.flip_v ? s.h : 0), at(s.flip_h ? 0 : s.w, s.flip_v ? 0 : s.h)];
  }
  /** The frame of line `s` going from p to q. (A straight one is no longer turned: its ends say it all.) */
  function frameOfEnds(s, p, q) {
    const turn = s.shape_type === 20 ? 0 : seenTurn(s), a = rad(-turn), dx = q.x - p.x, dy = q.y - p.y;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a), w = Math.abs(lx) < 1e-6 ? 0 : Math.abs(lx), h = Math.abs(ly) < 1e-6 ? 0 : Math.abs(ly);
    return { x: (p.x + q.x) / 2 - w / 2, y: (p.y + q.y) / 2 - h / 2, w, h, flip_h: lx < -1e-6, flip_v: ly < -1e-6, turn };
  }
  /** Point p level with, upright from or at 45 degrees to `from` (Shift held). */
  function straightTo(p, from) {
    const dx = p.x - from.x, dy = p.y - from.y, a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = dx * Math.cos(a) + dy * Math.sin(a);
    return { x: from.x + Math.round(Math.cos(a) * len * 1000) / 1000, y: from.y + Math.round(Math.sin(a) * len * 1000) / 1000 };
  }
  function addLineEnds(b, sh) {
    const at = (e, x, y) => { e.style.left = x * k() + 'px'; e.style.top = y * k() + 'px'; b.appendChild(e); };
    // (its turning handle beside the middle, clear of the line)
    let nx = sh.h * (sh.flip_v ? -1 : 1), ny = -sh.w * (sh.flip_h ? -1 : 1);
    const n = Math.hypot(nx, ny) || 1;
    if (ny > 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; }
    const r = handle('rot', 'Drag to turn the line (hold Shift for 15° steps)');
    at(r, sh.w / 2 + nx / n * 26 / k(), sh.h / 2 + ny / n * 26 / k());
    ['start', 'end'].forEach((name, i) => {
      const e = handle('tip' + i, `Drag this end of the line (hold Shift to keep it level, upright or at 45°)`);
      e.classList.add('tip');
      at(e, (i === 0) === !!sh.flip_h ? sh.w : 0, (i === 0) === !!sh.flip_v ? sh.h : 0);
    });
  }
  /** A yellow handle's place in the box, and back: a flipped shape has them on the other side. */
  const flipPoint = (sh, p) => ({ x: sh.flip_h ? sh.w - p.x : p.x, y: sh.flip_v ? sh.h - p.y : p.y });
  const yellowOf = (sh) => (window.OpenPubGeometry && !sh.wordart && sh.kind !== 'table' && sh.kind !== 'group' ? OpenPubGeometry.handles(sh) || [] : []);
  /** Where yellow handle `p` is shown: one on top of a white handle is moved a little into the
   * shape, so that both can be taken hold of (the top of a triangle). */
  function yellowAt(sh, p) {
    const q = flipPoint(sh, p), z = k();
    const at = [0, sh.w / 2, sh.w].flatMap((x, i) => [0, sh.h / 2, sh.h].map((y, j) => [x, y, 1 - i, 1 - j])).find(([x, y, i, j]) => (i || j) && Math.hypot(q.x - x, q.y - y) * z < 8);
    return at && sh.kind !== 'line' ? { x: q.x + at[2] * 14 / z, y: q.y + at[3] * 14 / z } : q;
  }
  function addYellow(b, sh) {
    yellowOf(sh).forEach((p, i) => {
      const e = handle('adj' + i, 'Drag to change the shape: the point of a bubble, how round the corners are, how thick an arrow is...'), q = yellowAt(sh, p);
      e.classList.add('adj');
      e.style.left = q.x * k() + 'px';
      e.style.top = q.y * k() + 'px';
      b.appendChild(e);
    });
  }
  /** The outline `sh` would have, drawn thinly in the selection box `b` while it is changed. */
  function showOutline(b, sh) {
    let svg = b.querySelector('.outline'), g = null;
    if (!svg) {
      svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'outline');
      b.appendChild(svg);
    }
    if (sh.shape_type !== 20) try { g = OpenPubGeometry(sh); } catch (e) { g = null; }
    svg.textContent = '';
    for (const p of g ? g.paths : [{ d: `M0 0L${sh.w} ${sh.h}` }]) {
      const n = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      n.setAttribute('d', p.d);
      n.setAttribute('transform', `translate(${sh.flip_h ? sh.w * k() : 0} ${sh.flip_v ? sh.h * k() : 0}) scale(${sh.flip_h ? -k() : k()} ${sh.flip_v ? -k() : k()})`);
      svg.appendChild(n);
    }
  }
  function placeBox(b, x, y, w, h, rot) {
    b.style.left = x * k() + 'px';
    b.style.top = y * k() + 'px';
    b.style.width = Math.max(1, w * k()) + 'px';
    b.style.height = Math.max(1, h * k()) + 'px';
    b.style.transform = rot ? `rotate(${rot}deg)` : '';
  }

  /** Crop fractions as seen on the page (a flipped picture shows its right edge on the left). */
  function visCrop(sh, c) {
    c = (c || sh.crop || [0, 0, 0, 0]).slice();
    if (sh.flip_h) [c[0], c[2]] = [c[2], c[0]];
    if (sh.flip_v) [c[1], c[3]] = [c[3], c[1]];
    return c;
  }
  function setCropArr(sh, c) {
    c = c.map((v) => Math.max(0, Math.round(v * 1e6) / 1e6));
    if (c.every((v) => v === 0)) delete sh.crop;
    else sh.crop = c;
  }
  function addCropBits(b, sh) {
    b.classList.add('crop');
    const g = document.createElement('div');
    g.className = 'ghost';
    const img = document.createElement('img');
    img.src = imageUrl(sh.image);
    img.draggable = false;
    if (sh.flip_h || sh.flip_v) img.style.transform = `scale(${sh.flip_h ? -1 : 1}, ${sh.flip_v ? -1 : 1})`;
    g.appendChild(img);
    b.appendChild(g);
    placeGhost(b, sh.w, sh.h, visCrop(sh));
    for (const h of SIDES) b.appendChild(handle(h, 'Drag to crop'));
  }
  function placeGhost(b, w, h, vc) {
    const g = b && b.querySelector('.ghost');
    if (!g) return;
    const iw = w / Math.max(0.01, 1 - vc[0] - vc[2]), ih = h / Math.max(0.01, 1 - vc[1] - vc[3]);
    g.style.left = -vc[0] * iw * k() + 'px';
    g.style.top = -vc[1] * ih * k() + 'px';
    g.style.width = iw * k() + 'px';
    g.style.height = ih * k() + 'px';
  }
  function addCellMarks(b, sh) {
    const el = shapeEl(cellSel.page, sh);
    if (!el) return;
    const inRange = new Set(rangeCells(cellSel));
    const f = 0.75 * k(); // layout px -> pt -> screen px
    for (const td of el.querySelectorAll('td')) {
      if (!td.opCell || !inRange.has(td.opCell)) continue;
      const m = document.createElement('div');
      m.className = 'cell';
      m.style.left = td.offsetLeft * f + 'px';
      m.style.top = td.offsetTop * f + 'px';
      m.style.width = td.offsetWidth * f + 'px';
      m.style.height = td.offsetHeight * f + 'px';
      b.appendChild(m);
    }
  }

  /** Says something to screen readers (a polite live region; nothing on the screen changes). */
  let tabOut = false; // Esc let go of an object: the next Tab leaves the page area
  function announce(text) {
    const live = $('srlive');
    if (!live) return;
    // (the same words twice are still read out: clear first, then set)
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 30);
  }
  /** An object as a screen reader should hear it: its kind and the start of its words. */
  function describeShape(s) {
    const words = s.wordart ? s.wordart.text : s.text && s.text.paras ? s.text.paras.map((p) => p.runs.map((r) => r.text || '').join('')).join(' ') : '';
    const w = words.replace(/\s+/g, ' ').trim();
    if (s.alt && !w) return kindName(s) + ': ' + s.alt;
    return kindName(s) + (w ? ': ' + (w.length > 60 ? w.slice(0, 57) + '…' : w) : '');
  }

  const plainBox = (s) => !s.shape_type || s.shape_type === 1 || s.shape_type === 202;
  function kindName(s) {
    if (s.kind === 'table') return `Table (${s.table.rows.length} × ${s.table.cols.length})`;
    if (s.kind === 'group' && (s.children || []).some((c) => c.role === 'caption') && picIn(s)) return picIn(s).image != null ? 'Picture with a caption' : 'Picture placeholder with a caption';
    if (s.kind === 'group') return `Group of ${(s.children || []).length}`;
    if (s.wordart) return 'WordArt';
    if (s.merge_picture) return 'Picture from the list: ' + s.merge_picture;
    if (s.placeholder && s.image == null) return 'Picture placeholder';
    if (s.qr) return 'QR code';
    if (s.kind === 'picture' || s.image != null) return 'Picture';
    if (s.kind === 'line') return 'Line';
    if (s.kind === 'text') return plainBox(s) ? 'Text box' : 'Shape'; // (one given another shape: Change shape)
    return 'Shape';
  }
  /** The picture that stands for an object in the Objects list. */
  function kindIcon(s) {
    if (s.kind === 'table') return 'i-table';
    if (s.kind === 'group') return 'i-group';
    if (s.wordart) return 'i-wa';
    if (s.placeholder && s.image == null) return 'i-frame';
    if (s.kind === 'picture' || s.image != null || s.merge_picture) return 'i-pic';
    return s.kind === 'line' ? 'i-line' : s.kind === 'text' && plainBox(s) ? 'i-text' : 'i-shapes';
  }
  function updateSelInfo(text) {
    let t = text || '';
    if (!t && sel) {
      if (cellSel && cellSel.shape === sel.shape) {
        const n = rangeCells(cellSel).length;
        t = n === 1 ? '1 cell selected' : n + ' cells selected';
      } else if (sel.shapes.length > 1) t = sel.shapes.length + ' objects selected';
      else if (cropMode) t = 'Cropping – drag a black handle to cut, or the picture to move it (Esc when done)';
      else if (editing && editing.shape === sel.shape) t = kindName(sel.shape) + ' – typing (Esc when done)';
      else if (typesOnClick(sel.page, sel.shape)) t = kindName(sel.shape) + ' – click in it or start typing';
      else if (sel.shape.merge_picture) t = `Picture frame \u2013 each copy gets the picture named in the list's "${sel.shape.merge_picture}" column`;
      else if (sel.shape.placeholder) t = 'Picture placeholder – press Enter to put a picture in it';
      else if (sel.shape.qr) t = 'QR code – double-click to change it';
      else t = kindName(sel.shape) + (sel.shape.kind === 'group' && leaves([sel.shape]).some((s) => s.kind === 'table') ? ' – ungroup it first to change its table' : '');
    }
    if (!text && waEdit) t = 'WordArt – type the words, then press Esc or click away';
    if (masterMode) t = 'Master page' + (t ? ' · ' + t : '');
    $('selinfo').textContent = t;
    if (!text && sel && !cellSel && sel.shapes.some((s) => overflowing(sel.page, s))) {
      const w = document.createElement('span');
      w.className = 'warn';
      w.textContent = " · Text doesn't fit";
      $('selinfo').appendChild(w);
    }
    updateSelGeom();
  }
  /** Where the selection is and how big, for the status bar. */
  function updateSelGeom() {
    let g = '';
    if (sel && sel.shapes.length) {
      const u = prefs.unit, cm = (v) => (u === 'cm' ? (v / CM).toFixed(2) : fmtLen(v));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const s of sel.shapes) { x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x + s.w); y1 = Math.max(y1, s.y + s.h); }
      g = `${cm(x0)}, ${cm(y0)} ${u}  ·  ${cm(x1 - x0)} × ${cm(y1 - y0)} ${u}`;
      if (sel.shapes.length === 1 && sel.shape.rotation) g += `  ·  ${Math.round(seenTurn(sel.shape) * 10) / 10}°`;
    }
    $('selgeom').textContent = g;
  }

  /** Selects one shape; mode 'toggle' adds or removes it from the selection instead. */
  function select(page, shape, mode) {
    if (!mode && shape && sel && sel.page === page && sel.shapes.length === 1 && sel.shape === shape) return;
    commitEdit();
    cropMode = false;
    if (!shape) sel = null;
    else if (mode && sel && sel.page === page) {
      const i = sel.shapes.indexOf(shape);
      if (i < 0) {
        sel.shapes.push(shape);
        sel.shape = shape;
      } else if (mode === 'toggle') {
        sel.shapes.splice(i, 1);
        sel.shape = sel.shapes[sel.shapes.length - 1];
        if (!sel.shapes.length) sel = null;
      }
    } else sel = { page, shape, shapes: [shape] };
    textSel = null;
    cellSel = null;
    afterSelect();
  }
  function selectMany(page, list) {
    commitEdit();
    cropMode = false;
    sel = list.length ? { page, shape: list[list.length - 1], shapes: list.slice() } : null;
    textSel = null;
    cellSel = null;
    afterSelect();
  }
  function afterSelect() {
    keepShape = null;
    showSel();
    updateButtons();
    syncToolbar();
  }
  /** Home > Select all: the words while typing (as Ctrl+A), and pressed again everything on the page. */
  function selectAllButton() {
    if (!editing) resumeTyping();
    if (editing) {
      const flow = editing.flow, was = caretNow(), same = (a, b) => !!a && !!b && a.a.p === b.a.p && a.a.o === b.a.o && a.b.p === b.b.p && a.b.o === b.b.o;
      flow.focus({ preventScroll: true });
      window.getSelection().selectAllChildren(flow);
      if (!same(was, caretNow())) return;
      commitEdit();
      view.focus({ preventScroll: true });
    }
    selectAll();
  }
  function selectAll() {
    if (!doc) return;
    selectMany(current, doc.pages[current].shapes.filter(inMode));
  }

  /** Other text frames keep flowing around a shape that moved, went away or changed size. */
  function fixWraps(page, shape, dx, dy, remove) {
    const walk = (list) => {
      for (const s of list) {
        if (s.children) walk(s.children);
        const t = s.text;
        if (s === shape) {
          // the frame itself moved: the shapes it avoids stay where they are
          if (t && t.wrap) for (const r of t.wrap) { r[0] -= dx; r[2] -= dx; r[1] -= dy; r[3] -= dy; }
          continue;
        }
        if (!t || !t.wrap || !t.wrap_seq) continue;
        for (let i = t.wrap.length - 1; i >= 0; i--) {
          if (t.wrap_seq[i] !== shape.seq) continue;
          if (remove) { t.wrap.splice(i, 1); t.wrap_seq.splice(i, 1); }
          else { const r = t.wrap[i]; r[0] += dx; r[2] += dx; r[1] += dy; r[3] += dy; }
        }
      }
    };
    walk(doc.pages[page].shapes);
  }

  // ---- pointer: select, move, resize, rotate, crop, cells ----------------------------------

  let drag = null;
  const capture = (e) => { try { pagesEl.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events have no pointer to capture */ } };
  function sheetPoint(sheetEl, x, y) {
    const r = sheetEl.getBoundingClientRect();
    return { x: (x - r.left) / k(), y: (y - r.top) / k() };
  }

  // the format painter: text selected on the page takes the look when the button comes up
  document.addEventListener('pointerup', () => {
    if (tool && tool.kind === 'paint' && tool.down && editing) setTimeout(paintSelection, 0);
  });
  pagesEl.addEventListener('pointerdown', (e) => {
    if (!doc || busy || e.button !== 0) return;
    showHoverBox(null);
    closeMenus();
    const sheetEl = e.target.closest('.sheet');
    if (!sheetEl || !sheetEl.opSheet) { select(0, null); return; }
    const page = sheetEl.opSheet.index;
    if (tool && tool.kind === 'paint') {
      tool.down = true;
      const flowEl = e.target.closest('.op-flow');
      // selecting in the text being typed: painted when the button comes up
      if (editing && flowEl === editing.flow) return;
      if (current !== page) setCurrent(page, true);
      const hit = topShape(e.target, sheetEl);
      // other text, with a text look: typing starts there, the drag selects (painted on release)
      const owner = flowEl && flowEl.opOwner && flowEl.closest('.op-shape');
      if (tool.text && !tool.look && owner && owner.opShape) {
        // (finishing the typing elsewhere redraws the page: the box's text is found again after)
        const shape = owner.opShape, at = [...owner.querySelectorAll('.op-flow')].indexOf(flowEl);
        commitEdit();
        const el = shapeEl(page, shape);
        const fresh = (el && [...el.querySelectorAll('.op-flow')][at]) || flowEl;
        if (fresh.isConnected) startEdit(page, shape, fresh, e);
        return;
      }
      e.preventDefault();
      if (hit) paintShape(page, hit);
      else cancelTool();
      return;
    }
    if (tool && tool.kind === 'link') {
      e.preventDefault();
      if (current !== page) setCurrent(page, true);
      const hit = e.target.closest('.op-shape');
      const why = linkTo(page, hit && hit.opShape ? hit.opShape : null, sheetPoint(sheetEl, e.clientX, e.clientY));
      if (why) showNotes([why], 6000);
      return;
    }
    if (tool && tool.kind === 'clear') {
      e.preventDefault();
      if (page !== tool.page) showNotes(['Click on the picture that is selected.'], 4000); else clearAt(sheetPoint(sheetEl, e.clientX, e.clientY));
      return;
    }
    if (tool) {
      e.preventDefault();
      commitEdit();
      if (current !== page) setCurrent(page, true);
      drag = { kind: 'draw', line: tool.kind === 'line' ? tool.type || 20 : 0, page, sheetEl, p0: sheetPoint(sheetEl, e.clientX, e.clientY), p: null, box: null, targets: snapTargets(page, null) };
      if (!e.altKey) {
        const sx = snap1([drag.p0.x], drag.targets.xs, snapTol()), sy = snap1([drag.p0.y], drag.targets.ys, snapTol());
        if (sx) drag.p0.x += sx.d;
        if (sy) drag.p0.y += sy.d;
      }
      capture(e);
      return;
    }
    const hd = e.target.classList.contains('h') && e.target.dataset.h;
    if (hd && sel) { e.preventDefault(); startHandle(e, hd); return; }
    // cropping: the picture itself is dragged about behind its frame (0.4.14)
    const cut = cropMode && sel && sel.page === page ? cropPic() : null;
    if (cut && overWhole(cut, sheetPoint(sheetEl, e.clientX, e.clientY))) {
      e.preventDefault();
      view.focus({ preventScroll: true });
      if (lockedSel()) return;
      drag = { kind: 'pan', page, pic: cut, vc0: visCrop(cut), vc: visCrop(cut), x0: e.clientX, y0: e.clientY, moved: false };
      capture(e);
      return;
    }
    const wordLink = (e.ctrlKey || e.metaKey) && !e.shiftKey && e.button === 0 ? linkAt(e.target) : null;
    if (wordLink) {
      e.preventDefault();
      followLink(wordLink, page);
      return;
    }
    if (editing && e.target.closest('.op-flow') === editing.flow) return; // typing: let the caret move
    const target = clicked(e, sheetEl), shape = topShape(target, sheetEl);
    const ask = e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.metaKey && !!e.target.closest('.op-ask') ? frameAt(e.target) : null;
    if (current !== page) setCurrent(page, true);
    const ctrl = e.ctrlKey || e.metaKey, add = e.shiftKey || ctrl;
    const link = ctrl && !e.shiftKey && shape ? objectLinkAt(target, shape) : null;
    if (link) { e.preventDefault(); followLink(link, page); return; }
    const tsh = selTable();
    if (tsh && shape === tsh && sel.page === page && !ctrl) { tableDown(e, page, tsh, sheetEl); return; }
    const lines = ctrl ? null : linesAt(page, shape, sheetEl, e);
    if (lines) {
      // (just left of a row, or just above a column: all of it, and on over others with the button down)
      e.preventDefault();
      const c = e.shiftKey && cellsHere(), from = c ? (lines.axis === 'row' ? c.anchor.r0 : c.anchor.c0) : lines.i;
      selectLines(lines.axis, from, lines.i);
      drag = { kind: 'lines', page, sheetEl, axis: lines.axis, from, i: lines.i, x0: e.clientX, y0: e.clientY };
      capture(e);
      return;
    }
    e.preventDefault();
    view.focus({ preventScroll: true });
    if (!shape) {
      // empty part of the page: drag out a box to select what's inside
      if (!add) select(page, null);
      drag = { kind: 'band', page, sheetEl, p0: sheetPoint(sheetEl, e.clientX, e.clientY), add, box: null, r: null };
      capture(e);
      return;
    }
    let collapse = false, typeAt = null, off = null;
    if (add) {
      // (on something selected: a click takes it out of the selection; dragged with Ctrl it is
      // copied, and with Shift it moves straight across or straight down, 0.4.13)
      if (sel && sel.page === page && sel.shapes.includes(shape)) {
        off = shape;
        if (editing) commitEdit();
      } else if (sel && sel.page === page) select(page, shape, 'toggle'); else select(page, shape);
      if (!sel || !sel.shapes.includes(shape)) return;
    } else if (sel && sel.page === page && sel.shapes.includes(shape)) {
      // a click (not a drag) on a text box that is already selected types in it, where clicked
      if (typesOnClick(page, shape)) {
        const f = target.closest('.op-flow');
        typeAt = { at: f ? flowsOf(page, shape).indexOf(f) : -1 };
      }
      if (editing) commitEdit();
      collapse = sel.shapes.length > 1;
    } else {
      select(page, shape);
      // (a table: the first click already puts the cursor in the cell; a drag moves the table)
      const td = shape.kind === 'table' && e.button === 0 && target.closest('td');
      const f = td && td.querySelector('.op-flow');
      if (f) typeAt = { at: flowsOf(page, shape).indexOf(f) };
    }
    drag = { kind: 'move', page, shape, collapse, typeAt, ask, off, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, els: sel.shapes.map((s) => shapeEl(page, s)) };
    capture(e);
  });

  function startHandle(e, hd) {
    if (lockedSel()) return;
    const sh = sel.shape;
    if (hd === 'grip') {
      commitEdit();
      if (cellSel) { cellSel = null; showSel(); updateButtons(); syncToolbar(); }
      drag = { kind: 'move', page: sel.page, shape: sh, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, els: [shapeEl(sel.page, sh)] };
      capture(e);
      return;
    }
    if (hd === 'rot') {
      commitEdit();
      const box = selBoxes[0];
      if (!box) return;
      const r = box.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      drag = { kind: 'rot', page: sel.page, shape: sh, cx, cy, x0: e.clientX, y0: e.clientY, a: seenTurn(sh), moved: false, el: shapeEl(sel.page, sh) };
      // (from where the handle was taken hold of: a press a little beside its middle turns nothing)
      drag.off = seenTurn(sh) - (Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI + 90);
      if (sh.kind === 'line') {
        // (its handle is beside the line, wherever that is; steps of 15° are of the line itself)
        const [p, q] = lineEnds(sh);
        drag.lies = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI - seenTurn(sh);
      }
      capture(e);
      return;
    }
    const sheetEl = sheets[sel.page].el, at = sheetPoint(sheetEl, e.clientX, e.clientY);
    if (/^tip/.test(hd)) {
      commitEdit();
      const which = +hd.slice(3), ends = lineEnds(sh);
      drag = { kind: 'tip', page: sel.page, sheetEl, which, ends, grab: { x: ends[which].x - at.x, y: ends[which].y - at.y }, x0: e.clientX, y0: e.clientY, targets: snapTargets(sel.page, sel.shapes), f: null };
      capture(e);
      return;
    }
    if (/^adj/.test(hd)) {
      commitEdit();
      const which = +hd.slice(3), p = yellowOf(sh)[which], l = flipPoint(sh, toLocal(sh, at));
      if (p) drag = { kind: 'adjust', page: sel.page, sheetEl, which, grab: { x: p.x - l.x, y: p.y - l.y }, x0: e.clientX, y0: e.clientY, adjust: null };
      if (p) capture(e);
      return;
    }
    const several = sel.shapes.length > 1, o = several ? union(sel.shapes.map(aabb)) : { x: sh.x, y: sh.y, w: sh.w, h: sh.h };
    drag = { kind: cropMode ? 'crop' : 'size', h: hd, x0: e.clientX, y0: e.clientY, o, n: null, several };
    if (cropMode) {
      const pic = cropPic();
      if (!pic) { drag = null; return; }
      Object.assign(o, { x: pic.x, y: pic.y, w: pic.w, h: pic.h });
      const vc = visCrop(pic);
      Object.assign(drag, { pic, vc0: vc, vc, iw: o.w / Math.max(0.01, 1 - vc[0] - vc[2]), ih: o.h / Math.max(0.01, 1 - vc[1] - vc[3]) });
    }
    capture(e);
  }

  function tableDown(e, page, tsh, sheetEl) {
    e.preventDefault();
    const line = gridHit(page, tsh, toLocal(tsh, sheetPoint(sheetEl, e.clientX, e.clientY)));
    const td = e.target.closest('td');
    const cell = td && td.opCell;
    if (line && tsh.locked) lockedSel();
    if (line && !tsh.locked) {
      commitEdit();
      drag = Object.assign({ kind: 'grid', page, shape: tsh, x0: e.clientX, y0: e.clientY, d: 0, click: e.button === 0 && !e.shiftKey && cell }, line);
      capture(e);
      return;
    }
    if (editing) commitEdit();
    view.focus({ preventScroll: true });
    if (!cell) {
      drag = { kind: 'move', page, shape: tsh, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, els: [shapeEl(page, tsh)] };
      capture(e);
      return;
    }
    if (e.shiftKey && cellSel && cellSel.shape === tsh) extendCells(cell);
    else setCells(page, tsh, cell);
    // (a click, not a drag over several cells, puts the cursor in the cell, as in Publisher)
    drag = { kind: 'cells', page, shape: tsh, last: cell, x0: e.clientX, y0: e.clientY, click: e.button === 0 && !e.shiftKey && cell };
    capture(e);
  }

  // ---- dragging objects, also onto another page (0.3.91) -------------------------------------
  // As in Publisher an object can be dragged from any page to any other: the page most of it is
  // over takes it. The view scrolls while the pointer is held at its edge, and a page of the page
  // list takes an object too (at the same place on that page). Nothing can be dropped where no
  // page is: it would be out of sight, so it goes back where it was.
  const DRAG_EDGE = 24; // px from the edge of the view where it starts to scroll
  /** The page of the page list under the pointer (or null). */
  function thumbAt(e) {
    const r = thumbsEl.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) return null;
    for (const t of thumbs) {
      const b = t.el.getBoundingClientRect();
      if (e.clientX >= b.left && e.clientX < b.right && e.clientY >= b.top && e.clientY < b.bottom) return t;
    }
    return null;
  }
  /** How far page `i` is from the page the drag began on, in points. */
  function pageOffset(d, i) {
    const a = sheets[d.page].el.getBoundingClientRect(), b = sheets[i].el.getBoundingClientRect();
    return { x: (b.left - a.left) / k(), y: (b.top - a.top) / k() };
  }
  /** The page most of a box is over (`u`: in points, on the page the drag began on), or null. */
  function pageUnder(d, u) {
    let best = null, most = 0;
    const w = Math.max(u.w, 1), h = Math.max(u.h, 1); // (a line has no height or width)
    const over = (i) => {
      const o = pageOffset(d, i);
      return Math.max(0, Math.min(u.x + w, o.x + doc.width) - Math.max(u.x, o.x)) * Math.max(0, Math.min(u.y + h, o.y + doc.height) - Math.max(u.y, o.y));
    };
    // (the page it is on first, so that it stays there when the two are even; a master-page item
    // is on every page already)
    for (const i of masterMode ? [d.page] : [d.page, ...sheets.keys()]) {
      if (!sheets[i] || isPark(i)) continue;
      const a = over(i);
      if (a > most + 0.01) { most = a; best = i; }
    }
    d.share = most / (w * h);
    return best;
  }
  /** With the pointer over the grey beside the pages: which side of the nearest page it is. */
  function parkUnder(d, e, u) {
    const v = view.getBoundingClientRect();
    if (e.clientX < v.left || e.clientX >= v.left + view.clientWidth || e.clientY < v.top || e.clientY >= v.top + view.clientHeight) return;
    let near = null, least = Infinity;
    for (const i of sheets.keys()) {
      if (!sheets[i]) continue;
      const r = sheets[i].el.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom) return; // over a page
      const away = Math.max(0, r.top - e.clientY, e.clientY - r.bottom);
      if (away < least) { least = away; near = i; }
    }
    if (near == null) return;
    const row = rowOf(near), a = pageOffset(d, row[0]), b = pageOffset(d, row[row.length - 1]);
    const left = u.x + u.w / 2 < (a.x + b.x + doc.width) / 2;
    d.to = left ? PARK_L : PARK_R;
    d.at = left ? row[0] : row[row.length - 1];
  }
  /** Takes what is dragged out of its page, which would cut it off at the edge, and lays it over
   * all of them (`on` false: puts it back). */
  function liftDragged(d, on) {
    if (on === !!d.lifted) return;
    if (!on) {
      for (const [el, parent, next] of d.lifted.from.reverse()) parent.insertBefore(el, next);
      d.lifted.layer.remove();
      d.lifted = null;
      return;
    }
    const wrap = sheets[d.page].clip.querySelector('.op-page-wrap'), pg = wrap && wrap.querySelector('.op-page');
    if (!pg) return;
    const layer = wrap.cloneNode(false), inner = pg.cloneNode(false), from = [];
    layer.classList.add('dragged');
    layer.appendChild(inner);
    for (const el of d.els) if (el) { from.push([el, el.parentNode, el.nextSibling]); inner.appendChild(el); }
    sheets[d.page].el.appendChild(layer);
    d.lifted = { layer, from };
  }
  function markDropPage(i) {
    for (const t of thumbs) t.el.classList.toggle('dropin', t.index === i);
  }
  /** What is dragged follows the pointer (`e`: where it is, and Ctrl and Alt). */
  function dragObjects(d, e) {
    if (!sel || !sheets[d.page]) return;
    if (!d.scroll0) d.scroll0 = [view.scrollLeft, view.scrollTop];
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return;
    if (lockedSel(d.told)) { d.told = true; return; }
    if (!d.moved) dropMarks(d.page);
    d.moved = true;
    d.last = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey };
    document.body.classList.toggle('copying', e.ctrlKey || e.metaKey);
    if (!d.u0) { d.u0 = union(sel.shapes.map(aabb)); d.targets = new Map(); }
    const u = d.u0, thumb = masterMode ? null : thumbAt(e);
    // (what was scrolled meanwhile counts as well)
    let mx = (e.clientX - d.x0 + view.scrollLeft - d.scroll0[0]) / k(), my = (e.clientY - d.y0 + view.scrollTop - d.scroll0[1]) / k(), gx = null, gy = null;
    const flat = e.shiftKey && Math.abs(mx) >= Math.abs(my), upright = e.shiftKey && !flat;
    if (flat) my = 0; else if (upright) mx = 0;
    d.to = d.at = thumb ? thumb.index : pageUnder(d, { x: u.x + mx, y: u.y + my, w: u.w, h: u.h });
    // clear of the pages, with the pointer over the grey: beside them. (As in Publisher, what is
    // still partly on a page is on that page; a hair's breadth doesn't count.)
    if (!thumb && !masterMode && (d.to == null || d.share < 0.03)) parkUnder(d, e, { x: u.x + mx, y: u.y + my, w: u.w, h: u.h });
    const o = d.at == null ? null : pageOffset(d, d.at);
    if (!thumb && o && !e.altKey && !isPark(d.to)) {
      if (!d.targets.has(d.to)) d.targets.set(d.to, snapTargets(d.to, sel.shapes));
      const t = d.targets.get(d.to), tol = snapTol(), x = u.x + mx - o.x, y = u.y + my - o.y;
      const sx = snap1([x, x + u.w / 2, x + u.w], t.xs, tol), sy = snap1([y, y + u.h / 2, y + u.h], t.ys, tol);
      if (sx && !upright) { mx += sx.d; gx = sx.at; }
      if (sy && !flat) { my += sy.d; gy = sy.at; }
    }
    clearGuides();
    if (o && !thumb && !isPark(d.to)) showGuides(sheets[d.to].el, gx, gy);
    d.dx = mx;
    d.dy = my;
    // where it lands on that page, from where it was on its own (in the page list: the same place)
    d.on = !o ? null : thumb ? (isPark(d.page) ? ontoPage(u) : [0, 0]) : [mx - o.x, my - o.y];
    // (seen whole all the way: over the grey and over other pages it isn't cut off by its own page)
    const lx = u.x + mx, ly = u.y + my, off = lx < 0 || ly < 0 || lx + u.w > doc.width || ly + u.h > doc.height;
    liftDragged(d, off || d.to !== d.page);
    if (!d.under) d.under = isPark(d.page) ? [] : sel.shapes.map((s) => underlay(sheets[d.page], s)).filter(Boolean);
    for (const el of d.under) el.style.translate = `${mx * k()}px ${my * k()}px`;
    markDropPage(thumb ? thumb.index : -1);
    for (const el of d.els) if (el) el.style.translate = `${mx}pt ${my}pt`;
    for (const b of selBoxes) b.style.translate = `${mx * k()}px ${my * k()}px`;
    updateSelInfo(d.to == null ? 'Not on a page' : isPark(d.to) ? 'Beside the page (not printed)' : d.to !== d.page ? 'To page ' + (d.to + 1) : d.share < 0.99 && !thumb ? 'Partly off the page (that part is not printed)' : '');
    if (!d.scrolling) { d.scrolling = true; d.tick = performance.now(); requestAnimationFrame(() => scrollForDrag(d)); }
  }
  /** Scrolls the pages while something is held at the edge of the view (or beyond it). */
  function scrollForDrag(d) {
    if (drag !== d) return;
    const r = view.getBoundingClientRect(), e = d.last, now = performance.now(), dt = Math.min(0.05, (now - d.tick) / 1000);
    d.tick = now;
    const past = (p, lo, hi) => (p < lo + DRAG_EDGE ? p - lo - DRAG_EDGE : p > hi - DRAG_EDGE ? p - hi + DRAG_EDGE : 0);
    const x = past(e.clientX, r.left, r.left + view.clientWidth), y = past(e.clientY, r.top, r.top + view.clientHeight);
    // (picked up close to the edge: nothing scrolls until the pointer has been away from it)
    if (!x && !y) d.free = true;
    const go = (v) => Math.sign(v) * Math.min(1500, 160 + Math.abs(v) * 18) * dt;
    if (!thumbAt(e) && (d.free || Math.max(Math.abs(x), Math.abs(y)) > DRAG_EDGE)) {
      // held at the side: there is room for it beside the pages, though none was to be seen
      d.side = x ? d.side || now : 0;
      if (x && !masterMode && now - d.side > 400 && !(d.room || (d.room = {}))[x < 0 ? 'l' : 'r']) {
        if (x < 0 && view.scrollLeft <= 0) { d.room.l = 1; d.scroll0[0] += 400; leaveRoom(roomLeft + 400, d.room.r ? 400 : 0); }
        if (x > 0 && view.scrollLeft + view.clientWidth >= view.scrollWidth - 1) { d.room.r = 1; leaveRoom(roomLeft, 400); }
      }
      const left = view.scrollLeft, top = view.scrollTop;
      d.rest = [(d.rest ? d.rest[0] : 0) + (x ? go(x) : 0), (d.rest ? d.rest[1] : 0) + (y ? go(y) : 0)];
      const whole = d.rest.map(Math.trunc);
      d.rest = d.rest.map((v, i) => v - whole[i]);
      if (whole[0]) view.scrollLeft += whole[0];
      if (whole[1]) view.scrollTop += whole[1];
      if (view.scrollLeft !== left || view.scrollTop !== top) dragObjects(d, d.last);
    }
    requestAnimationFrame(() => scrollForDrag(d));
  }
  // (the wheel turned in the middle of a drag: what is dragged stays under the pointer)
  view.addEventListener('scroll', () => { if (drag && drag.kind === 'move' && drag.moved && drag.last) dragObjects(drag, drag.last); }, { passive: true });
  /** Puts the selected objects (or copies of them) on another page, `on` points away from where
   * they are on their own. One step to undo. */
  function carryToPage(to, on, copy, at) {
    commitEdit();
    const from = sel.page, origs = selOrdered();
    if (isPark(to)) {
      if (document.body.classList.contains('noscratch')) setScratch(true); // (it must not seem to vanish)
      // (clear of the page: what is half on it would be cut off by it)
      const u = union(origs.map(aabb)), x = clearOfPage({ x: u.x + on[0], y: u.y + on[1], w: u.w, h: u.h });
      on = [on[0] + x, on[1]];
    }
    pushUndo(copy || from === to ? to : [from, to]);
    let list = origs;
    if (copy) {
      list = origs.map((s) => { const c = clone(s); reseq(c); return c; });
      unlinkCopies(origs, list, from);
    } else {
      for (const s of origs) fixWraps(from, s, 0, 0, true);
      if (from !== to) doc.pages[from].shapes = doc.pages[from].shapes.filter((s) => !origs.includes(s));
    }
    const apart = (s) => { // (what the text went round stays on the old page)
      if (s.text) { delete s.text.wrap; delete s.text.wrap_seq; }
      (s.children || []).forEach(apart);
    };
    for (const s of list) { apart(s); shift(s, on[0], on[1]); delete s.home; }
    if (copy || from !== to) insertShapes(to, list);
    sel = { page: to, shape: list[list.length - 1], shapes: list };
    textSel = null;
    cellSel = null;
    cropMode = false;
    // (linked boxes: their text may run on differently on the other pages as well)
    const redraw = new Set([from, to]);
    const linked = (s) => { for (const f of chainOf(s) || []) redraw.add(f.page); (s.children || []).forEach(linked); };
    list.forEach(linked);
    for (const p of redraw) rerender(p);
    setCurrent(isPark(to) ? at : to, true);
    if (!isPark(to)) goToIfHidden(to);
    droppedAt = view.scrollTop;
    showSel();
    updateButtons();
    announce((copy ? 'Copied ' : 'Moved ') + (isPark(to) ? 'beside the page' : 'to page ' + (to + 1)));
  }

  pagesEl.addEventListener('pointermove', (e) => {
    rulerPtr = { x: e.clientX, y: e.clientY };
    drawRulers();
    const d = drag;
    if (!d) { hover(e); return; }
    const dx = (e.clientX - d.x0) / k(), dy = (e.clientY - d.y0) / k();
    if (d.kind === 'move') {
      dragObjects(d, e);
    } else if (d.kind === 'size' || d.kind === 'crop') {
      if (!sel) return;
      const sh = d.pic || sel.shape, o = d.o, h = d.h, rot = d.several ? 0 : seenTurn(sh), a = rad(rot);
      const lx = dx * Math.cos(a) + dy * Math.sin(a), ly = -dx * Math.sin(a) + dy * Math.cos(a);
      // (Ctrl: the middle stays where it is, 0.4.13)
      const middle = d.kind === 'size' && (e.ctrlKey || e.metaKey);
      let dd = [h.includes('w') ? lx : 0, h.includes('n') ? ly : 0, h.includes('e') ? lx : 0, h.includes('s') ? ly : 0];
      if (d.kind === 'crop') {
        const vc = d.vc0;
        dd[0] = Math.max(dd[0], -vc[0] * d.iw);
        dd[2] = Math.min(dd[2], vc[2] * d.iw);
        dd[1] = Math.max(dd[1], -vc[1] * d.ih);
        dd[3] = Math.min(dd[3], vc[3] * d.ih);
        if (o.w - dd[0] + dd[2] < 6) { if (h.includes('w')) dd[0] = o.w + dd[2] - 6; else dd[2] = 6 - o.w + dd[0]; }
        if (o.h - dd[1] + dd[3] < 6) { if (h.includes('n')) dd[1] = o.h + dd[3] - 6; else dd[3] = 6 - o.h + dd[1]; }
        d.vc = [vc[0] + dd[0] / d.iw, vc[1] + dd[1] / d.ih, vc[2] - dd[2] / d.iw, vc[3] - dd[3] / d.ih];
      } else {
        const min = d.several ? [Math.min(6, o.w), Math.min(6, o.h)] : [6, 6], both = middle ? 2 : 1;
        let w = o.w + (dd[2] - dd[0]) * both, ht = o.h + (dd[3] - dd[1]) * both;
        // Shift on a corner keeps the proportions; a picture's corner always does, as in Publisher
        const photo = d.several ? sel.shapes.some((s) => picIn(s)) : sh.kind === 'picture' && sh.image != null;
        d.keep = h.length === 2 && o.w > 0 && o.h > 0 && (e.shiftKey || photo);
        if (d.keep) {
          const f = Math.max(w / o.w, ht / o.h);
          w = o.w * f;
          ht = o.h * f;
        }
        w = Math.max(min[0], w);
        ht = Math.max(min[1], ht);
        if (middle) dd = [(o.w - w) / 2, (o.h - ht) / 2, (w - o.w) / 2, (ht - o.h) / 2];
        else if (h.includes('w')) dd[0] = o.w - w; else if (h.includes('e')) dd[2] = w - o.w;
        if (middle) { /* (both sides are set) */ } else if (h.includes('n')) dd[1] = o.h - ht; else if (h.includes('s')) dd[3] = ht - o.h;
      }
      d.n = reframe(o, dd, rot);
      if (d.kind === 'size' && !rot && !middle && !e.shiftKey && !e.altKey) {
        if (!d.targets) d.targets = snapTargets(sel.page, sel.shapes);
        const t = d.targets, tol = snapTol(), n = d.n;
        let gx = null, gy = null;
        if (h.includes('w')) { const s = snap1([n.x], t.xs, tol); if (s && n.w - s.d >= 6) { n.x += s.d; n.w -= s.d; gx = s.at; } }
        else if (h.includes('e')) { const s = snap1([n.x + n.w], t.xs, tol); if (s && n.w + s.d >= 6) { n.w += s.d; gx = s.at; } }
        if (h.includes('n')) { const s = snap1([n.y], t.ys, tol); if (s && n.h - s.d >= 6) { n.y += s.d; n.h -= s.d; gy = s.at; } }
        else if (h.includes('s')) { const s = snap1([n.y + n.h], t.ys, tol); if (s && n.h + s.d >= 6) { n.h += s.d; gy = s.at; } }
        if (d.keep && (gx != null || gy != null)) {
          // (one side at a guide: the other follows it)
          if (gx != null) { const b = n.y + n.h; n.h = n.w * o.h / o.w; if (h.includes('n')) n.y = b - n.h; gy = null; }
          else { const r = n.x + n.w; n.w = n.h * o.w / o.h; if (h.includes('w')) n.x = r - n.w; }
        }
        if (sheets[sel.page]) showGuides(sheets[sel.page].el, gx, gy);
      } else if (d.kind === 'size') clearGuides();
      const box = d.several ? selBoxes[selBoxes.length - 1] : selBoxes[0];
      if (box) placeBox(box, d.n.x, d.n.y, d.n.w, d.n.h, rot);
      if (d.several) { d.frames = sel.shapes.map((s) => scaledFrame(s, o, d.n)); d.frames.forEach((q, i) => placeBox(selBoxes[i], q.x, q.y, q.w, q.h, seenTurn(sel.shapes[i]))); }
      if (d.kind === 'crop') placeGhost(box, d.n.w, d.n.h, d.vc);
      updateSelInfo(`${fmtLen(d.n.w)} × ${fmtLen(d.n.h)} ${prefs.unit}`);
    } else if (d.kind === 'pan') {
      if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 3) return;
      d.moved = true;
      const a = rad(seenTurn(d.pic));
      d.vc = pannedCrop(d.pic, d.vc0, dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a));
      placeGhost(selBoxes[0], d.pic.w, d.pic.h, d.vc);
      const el = shapeEl(d.page, d.pic), held = el && el.querySelector('.op-pic > div'), c = visCrop(d.pic, d.vc);
      if (held) { held.style.left = -c[0] / Math.max(0.01, 1 - c[0] - c[2]) * 100 + '%'; held.style.top = -c[1] / Math.max(0.01, 1 - c[1] - c[3]) * 100 + '%'; }
    } else if (d.kind === 'tip') {
      if (!sel || (!d.f && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 2)) return;
      const q = sheetPoint(d.sheetEl, e.clientX, e.clientY), other = d.ends[1 - d.which];
      let p = { x: q.x + d.grab.x, y: q.y + d.grab.y }, gx = null, gy = null;
      if (e.shiftKey) p = straightTo(p, other);
      else if (!e.altKey) {
        let sx = snap1([p.x], d.targets.xs.concat(other.x), snapTol()), sy = snap1([p.y], d.targets.ys.concat(other.y), snapTol());
        // (level with the other end or upright from it, but not on top of it)
        if (sx && sy && sx.at === other.x && sy.at === other.y) { if (Math.abs(sx.d) > Math.abs(sy.d)) sx = null; else sy = null; }
        if (sx) { p.x += sx.d; gx = sx.at; }
        if (sy) { p.y += sy.d; gy = sy.at; }
      }
      showGuides(d.sheetEl, gx, gy);
      const f = d.f = frameOfEnds(sel.shape, d.which ? other : p, d.which ? p : other), box = selBoxes[0];
      if (box) {
        placeBox(box, f.x, f.y, f.w, f.h, f.turn);
        const now = Object.assign({}, sel.shape, f);
        for (const [i, n] of [...box.querySelectorAll('.h.tip')].entries()) { n.style.left = ((i === 0) === f.flip_h ? f.w : 0) * k() + 'px'; n.style.top = ((i === 0) === f.flip_v ? f.h : 0) * k() + 'px'; }
        for (const n of box.querySelectorAll('.h.rot, .h.adj')) n.style.display = 'none';
        showOutline(box, now);
      }
      updateSelInfo(`${fmtLen(Math.hypot(f.w, f.h))} ${prefs.unit} long`);
    } else if (d.kind === 'adjust') {
      if (!sel || (!d.adjust && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 2)) return;
      const sh = sel.shape, l = flipPoint(sh, toLocal(sh, sheetPoint(d.sheetEl, e.clientX, e.clientY)));
      const adjust = OpenPubGeometry.handles(sh, [d.which, l.x + d.grab.x, l.y + d.grab.y]), box = selBoxes[0];
      if (!adjust) return;
      d.adjust = adjust;
      const now = Object.assign({}, sh, { adjust });
      if (box) {
        const at = yellowOf(now).map((p) => yellowAt(sh, p));
        box.querySelectorAll('.h.adj').forEach((n, i) => { if (at[i]) { n.style.left = at[i].x * k() + 'px'; n.style.top = at[i].y * k() + 'px'; } });
        showOutline(box, now);
      }
    } else if (d.kind === 'rot') {
      if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 2) return;
      let a = Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180 / Math.PI + 90 + (d.off || 0);
      if (e.shiftKey) a = Math.round((a + (d.lies || 0)) / 15) * 15 - (d.lies || 0);
      a = normDeg(a);
      d.a = a;
      if (!d.moved && sel) dropMarks(sel.page);
      d.moved = true;
      previewRotate(d.el, d.shape, a);
      const sh = d.shape;
      if (selBoxes[0]) placeBox(selBoxes[0], sh.x, sh.y, sh.w, sh.h, a);
      updateSelInfo('Rotation ' + Math.round(a) + '°');
    } else if (d.kind === 'draw') {
      const p = sheetPoint(d.sheetEl, e.clientX, e.clientY);
      if (!d.box) {
        if (Math.hypot(p.x - d.p0.x, p.y - d.p0.y) * k() < 4) return;
        d.box = document.createElement('div');
        d.box.className = d.line ? 'selbox line' : 'band draw';
        d.sheetEl.appendChild(d.box);
      }
      let gx = null, gy = null;
      if (!e.altKey) {
        const sx = snap1([p.x], d.targets.xs, snapTol()), sy = snap1([p.y], d.targets.ys, snapTol());
        if (sx) { p.x += sx.d; gx = sx.at; }
        if (sy) { p.y += sy.d; gy = sy.at; }
      }
      if (e.shiftKey) {
        const ddx = p.x - d.p0.x, ddy = p.y - d.p0.y;
        if (tool && tool.kind === 'line') {
          // lines at 45° steps
          Object.assign(p, straightTo(p, d.p0));
          gx = gy = null;
        } else {
          // squares and circles
          const m = Math.max(Math.abs(ddx), Math.abs(ddy));
          p.x = d.p0.x + Math.sign(ddx || 1) * m;
          p.y = d.p0.y + Math.sign(ddy || 1) * m;
        }
      }
      d.p = p;
      showGuides(d.sheetEl, gx, gy);
      placeBox(d.box, Math.min(p.x, d.p0.x), Math.min(p.y, d.p0.y), Math.abs(p.x - d.p0.x), Math.max(Math.abs(p.y - d.p0.y), 1 / k()), 0);
      if (d.line) showOutline(d.box, { kind: 'line', shape_type: d.line, x: 0, y: 0, w: Math.abs(p.x - d.p0.x), h: Math.abs(p.y - d.p0.y), flip_h: p.x < d.p0.x, flip_v: p.y < d.p0.y });
      updateSelInfo(`${fmtLen(Math.abs(p.x - d.p0.x))} × ${fmtLen(Math.abs(p.y - d.p0.y))} ${prefs.unit}`);
    } else if (d.kind === 'band') {
      const p = sheetPoint(d.sheetEl, e.clientX, e.clientY);
      if (!d.box) {
        if (Math.hypot(p.x - d.p0.x, p.y - d.p0.y) * k() < 4) return;
        d.box = document.createElement('div');
        d.box.className = 'band';
        d.sheetEl.appendChild(d.box);
      }
      d.r = { x: Math.min(p.x, d.p0.x), y: Math.min(p.y, d.p0.y), w: Math.abs(p.x - d.p0.x), h: Math.abs(p.y - d.p0.y) };
      placeBox(d.box, d.r.x, d.r.y, d.r.w, d.r.h, 0);
    } else if (d.kind === 'lines') {
      const t = selTable(), at = t && besideTable(d.page, t, toLocal(t, sheetPoint(d.sheetEl, e.clientX, e.clientY)), d.axis);
      if (at && at.i !== d.i) { d.i = at.i; selectLines(d.axis, d.from, d.i); }
    } else if (d.kind === 'cells') {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const td = t && t.closest && t.closest('td');
      const c = td && td.opCell;
      if (c && c !== d.last && d.shape.table.cells.includes(c)) {
        d.last = c;
        d.click = null;
        extendCells(c);
      }
    } else if (d.kind === 'grid') {
      const sh = d.shape, a = rad(sh.rotation || 0);
      const l = d.axis === 'col' ? dx * Math.cos(a) + dy * Math.sin(a) : -dx * Math.sin(a) + dy * Math.cos(a);
      d.d = Math.max(l, 4 - d.size);
      const box = selBoxes[0];
      if (!box) return;
      if (!d.guide) {
        d.guide = document.createElement('div');
        d.guide.className = 'guide';
        box.appendChild(d.guide);
      }
      const at = (d.pos + d.d) * k();
      d.guide.style.cssText = d.axis === 'col' ? `left:${at - 1}px;top:0;width:2px;height:100%` : `top:${at - 1}px;left:0;height:2px;width:100%`;
      updateSelInfo((d.axis === 'col' ? 'Column ' : 'Row ') + fmtLen(d.size + d.d) + ' ' + prefs.unit);
    }
  });

  /** Esc in the middle of a drag: everything stays as it was. */
  function cancelDrag() {
    const d = drag;
    drag = null;
    clearGuides();
    document.body.classList.remove('copying');
    if (d.lifted) d.lifted.layer.remove(); // (its page is drawn again)
    markDropPage(-1);
    for (const x of [d.box, d.guide]) if (x && x.remove) x.remove();
    if (d.kind === 'draw') cancelTool();
    else if (d.kind !== 'band') { rerender(d.page != null ? d.page : sel ? sel.page : current); showSel(); }
    placeParks();
    updateSelInfo();
    syncToolbar();
  }
  function endDrag(e) {
    const d = drag;
    drag = null;
    if (!d) return;
    clearGuides();
    if (!d.room) placeParks(); // (the page clicked on may be another one than before)
    document.body.classList.remove('copying');
    if (d.lifted) d.lifted.layer.remove(); // (its page is drawn again)
    markDropPage(-1);
    if (d.kind === 'draw') {
      if (d.box) d.box.remove();
      if (!tool) return;
      if (d.p && (Math.abs(d.p.x - d.p0.x) > 1 || Math.abs(d.p.y - d.p0.y) > 1)) {
        const p = d.p, p0 = d.p0;
        const f = { x: Math.min(p.x, p0.x), y: Math.min(p.y, p0.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) };
        if (tool.kind !== 'line') { f.w = Math.max(f.w, 6); f.h = Math.max(f.h, 6); }
        placeTool(d.page, f, { h: p.x < p0.x, v: p.y < p0.y });
      } else {
        // a click: the usual size, centred where it was clicked (a line goes to the right)
        const [w, h] = toolSize(tool);
        const x = tool.kind === 'line' ? d.p0.x : d.p0.x - w / 2, y = tool.kind === 'line' ? d.p0.y : d.p0.y - h / 2;
        placeTool(d.page, { x: Math.max(0, Math.min(doc.width - w, x)), y: Math.max(0, Math.min(doc.height - h, y)), w, h });
      }
      return;
    }
    if (d.kind === 'band') {
      if (d.box) d.box.remove();
      if (d.r) {
        const r = d.r;
        const hits = doc.pages[d.page].shapes.filter((s) => {
          if (!inMode(s)) return false;
          const b = aabb(s);
          return b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
        });
        if (d.add && sel && sel.page === d.page) selectMany(d.page, sel.shapes.concat(hits.filter((s) => !sel.shapes.includes(s))));
        else selectMany(d.page, hits);
      }
      return;
    }
    if (!sel) return;
    const page = sel.page;
    if (d.click && (d.kind === 'cells' || (d.kind === 'grid' && !d.d)) && single() === d.shape) {
      if (d.guide) d.guide.remove();
      if (editCell(page, d.shape, d.click, { clientX: d.x0, clientY: d.y0 })) return;
    }
    if (d.kind === 'move') {
      const copy = e && e.type === 'pointerup' && (e.ctrlKey || e.metaKey) && !d.nocopy;
      if (d.moved && !d.on) {
        rerender(page);
        showNotes([masterMode ? 'That was not on the page, so it is back where it was.' : 'That was not on a page, so it is back where it was. Let go of it over a page, or over the grey beside one.'], 6000);
      } else if (d.moved && (d.to !== page || isPark(page))) {
        if (copy) rerender(page);
        carryToPage(d.to, d.on, copy, d.at);
      } else if (d.moved && copy) {
        // Ctrl held when the button comes up: a copy goes there, as in Publisher
        rerender(page);
        duplicate(d.on);
      } else if (d.moved) {
        pushUndo(page);
        for (const sh of sel.shapes) {
          shift(sh, d.on[0], d.on[1]);
          fixWraps(page, sh, d.on[0], d.on[1], false);
        }
        rerender(page);
      } else if (d.ask) { if (sel.shapes.length > 1) select(page, d.shape); pickPicture(page, d.ask); }
      else if (d.off) select(page, d.off, 'toggle');
      else if (d.collapse) select(page, d.shape);
      else if (d.typeAt && sel && sel.page === page && single() === d.shape) {
        editAt(page, d.shape, d.typeAt.at, { clientX: d.x0, clientY: d.y0 });
        return;
      }
    } else if ((d.kind === 'size' || d.kind === 'crop') && d.n) {
      const sh = sel.shape;
      pushUndo(page);
      if (d.kind === 'crop') {
        const o = { x: d.pic.x, y: d.pic.y, w: d.pic.w, h: d.pic.h };
        Object.assign(d.pic, d.n);
        setCropArr(d.pic, visCrop(d.pic, d.vc));
        groupFollows(d.pic, o);
      } else {
        (d.several ? sel.shapes : [sh]).forEach((s, i) => {
          const n = d.several ? d.frames[i] : d.n, ddx = n.x - s.x, ddy = n.y - s.y;
          setFrame(s, n);
          fixWraps(page, s, ddx, ddy, false);
        });
      }
      rerender(page);
      if (d.kind === 'size') settlePlace();
    } else if (d.kind === 'pan') {
      if (d.moved) panTo(d.pic, d.vc);
    } else if (d.kind === 'tip' && d.f) {
      const s = sel.shape, f = d.f, ddx = f.x - s.x, ddy = f.y - s.y;
      // (its ends on top of each other: a line of no length could not be seen or picked again)
      if (Math.hypot(f.w, f.h) < 1) { rerender(page); showSel(); placeParks(); updateSelInfo(); syncToolbar(); return; }
      pushUndo(page);
      Object.assign(s, { x: f.x, y: f.y, w: f.w, h: f.h });
      for (const key of ['flip_h', 'flip_v']) if (f[key]) s[key] = true; else delete s[key];
      setSeenTurn(s, f.turn);
      fixWraps(page, s, ddx, ddy, false);
      rerender(page);
      settlePlace();
    } else if (d.kind === 'adjust' && d.adjust) {
      pushUndo(page);
      sel.shape.adjust = d.adjust;
      rerender(page);
    } else if (d.kind === 'rot' && d.moved) {
      pushUndo(page);
      setSeenTurn(d.shape, d.a);
      rerender(page);
      settlePlace();
    } else if (d.kind === 'grid' && d.d) {
      pushUndo(page);
      const t = d.shape.table;
      if (d.axis === 'col') t.cols[d.i] = Math.max(4, t.cols[d.i] + d.d);
      else t.rows[d.i] = Math.max(4, d.size + d.d);
      fitTable(d.shape);
      rerender(page);
    } else if (d.kind === 'grid' && d.guide) {
      d.guide.remove();
    }
    placeParks();
    updateSelInfo();
    syncToolbar();
  }
  pagesEl.addEventListener('pointerup', endDrag);
  pagesEl.addEventListener('pointercancel', endDrag);

  // grid lines of the selected table show a resize pointer
  let hoverSheet = null;
  // the pointer says what a click will do: an I-beam over a text box that types where clicked,
  // the four arrows over other objects (they move), resize arrows on a selected table's lines
  // an object pointed at shows its edges (as in Publisher), so boxes without a border can be found
  let hoverBox = null;
  function showHoverBox(sheetEl, shape) {
    if (!sheetEl || !shape) {
      if (hoverBox) hoverBox.remove();
      return;
    }
    if (!hoverBox) {
      hoverBox = document.createElement('div');
      hoverBox.className = 'hoverbox';
    }
    hoverBox.classList.toggle('master', !!shape.from_master);
    placeBox(hoverBox, shape.x, shape.y, shape.w, shape.h, seenTurn(shape));
    if (hoverBox.parentNode !== sheetEl) sheetEl.appendChild(hoverBox);
  }
  function hover(e) {
    const sheetEl = e.target.closest ? e.target.closest('.sheet') : null;
    const live = sheetEl && sheetEl.opSheet && doc ? sheetEl : null;
    let cur = '';
    let outline = null;
    if (live && !tool) {
      const page = live.opSheet.index, shape = topShape(clicked(e, live), live);
      if (shape && !(sel && sel.page === page && sel.shapes.includes(shape)) && !(editing && editing.shape === shape)) outline = shape;
      const tsh = selTable(), cut = cropMode && sel && sel.page === page && !e.target.closest('.h') ? cropPic() : null;
      if (cut && overWhole(cut, sheetPoint(live, e.clientX, e.clientY))) { cur = 'move'; outline = null; }
      else if (shape && shape === tsh && sel.page === page) {
        const g = !editing && gridHit(page, tsh, toLocal(tsh, sheetPoint(live, e.clientX, e.clientY)));
        if (g) cur = g.axis === 'col' ? 'col-resize' : 'row-resize';
        else if (e.target.closest('td')) cur = 'text';
      } else if (!editing && !e.ctrlKey && linesAt(page, shape, live, e)) { cur = LINE_POINTER[linesAt(page, shape, live, e).axis]; outline = null; }
      else if (shape && (typesOnClick(page, shape) || (editing && editing.shape === shape))) cur = 'text';
      else if (shape) cur = e.target.closest('.op-ask') ? 'pointer' : 'move';
    }
    if (hoverSheet && hoverSheet !== live) hoverSheet.style.cursor = '';
    hoverSheet = live;
    if (hoverSheet && hoverSheet.style.cursor !== cur) hoverSheet.style.cursor = cur;
    showHoverBox(live, outline);
  }
  pagesEl.addEventListener('pointerleave', () => {
    showHoverBox(null);
    rulerPtr = null;
    drawRulers();
  });

  pagesEl.addEventListener('dblclick', (e) => {
    if (!doc || busy) return;
    // (0.3.86) the mouse is held by the pages area while its button is down, and the browser then
    // gives the double-click to that and not to what is under the pointer: look for it there
    const hit = e.target.closest('.sheet') ? e.target : document.elementFromPoint(e.clientX, e.clientY);
    const sheetEl = hit && hit.closest && hit.closest('.sheet');
    if (!sheetEl || !sheetEl.opSheet) return;
    const target = clicked({ target: hit, clientX: e.clientX, clientY: e.clientY }, sheetEl), shape = topShape(target, sheetEl);
    if (!shape) return;
    const page = sheetEl.opSheet.index;
    if (cropMode) { setCropMode(false); return; }
    if (shape.wordart) { editWordArt(page, shape); return; }
    const frame = frameAt(target);
    if (frame) { select(page, shape); if (!frame.merge_picture) pickPicture(page, frame); return; }
    const td = target.closest('td');
    const flow = target.closest('.op-flow') || (td && td.querySelector('.op-flow')), code = !flow && picIn(shape);
    if (code && code.qr) { select(page, shape); qrCommand(true); return; }
    // already typing in this text: the second click put the cursor there, or the browser has just
    // selected the word that was double-clicked (as in Word). Starting again would finish the
    // typing, redraw the page and leave the cursor in text that is no longer on it.
    if (editing && flow && flow === editing.flow) return;
    if (editing && !flow && editing.shape === shape) return; // (in the margin of the box being typed in)
    if (!flow && shape.kind === 'table') return;
    // (which text box: selecting finishes any other typing, and that redraws the page)
    const at = flow ? flowsOf(page, shape).indexOf(flow) : -1;
    select(page, shape);
    editAt(page, shape, at, e);
  });

  // ---- text editing ------------------------------------------------------------------------

  const SYMBOL = /^(symbol|wingdings|wingdings 2|wingdings 3|webdings)$/i;
  const DEFAULT_RUN = { font: 'Calibri', size: 11, bold: false, italic: false, underline: false, color: '#000000', script: 0 };
  /** The look of new text: in the publication's font scheme, if it has one, and in the language
   * chosen under File > Options (English isn't written down: it is what text without one is). */
  const newRun = (more) => Object.assign({}, DEFAULT_RUN, prefs.lang !== 0x809 ? { lang: prefs.lang } : {}, doc && doc.font_scheme && doc.font_scheme.body ? { font: doc.font_scheme.body } : {}, more);
  const DEFAULT_PARA = { align: 'left', left: 0, right: 0, first: 0, before: 0, after: 0, spacing: 1 };

  function newTextBody(text) {
    const lines = text == null ? [''] : text.split('\n');
    return { margins: [2.88, 2.88, 2.88, 2.88], valign: 'top', columns: 1, column_gap: 0, story: 0, ...(prefs.hyphenate ? {} : { no_hyphen: true }), paras: lines.map((l) => Object.assign({}, DEFAULT_PARA, { runs: [Object.assign({ text: l }, newRun({ size: 12 }))] })) };
  }

  function cleanRun(r) {
    const o = { text: r.text, font: r.font, size: r.size, color: r.color };
    if (r.bold) o.bold = true;
    if (r.italic) o.italic = true;
    if (r.underline) o.underline = true;
    if (r.script) o.script = r.script;
    if (r.strike) o.strike = true;
    if (r.effect) o.effect = r.effect;
    if (r.caps) o.caps = r.caps;
    if (r.tracking) o.tracking = r.tracking;
    if (r.scale) o.scale = r.scale;
    if (r.kerning) o.kerning = r.kerning;
    if (r.kern_from) o.kern_from = r.kern_from;
    if (r.field) o.field = r.field;
    if (r.lang) o.lang = r.lang;
    if (r.sc) o.sc = r.sc;
    if (r.highlight) o.highlight = r.highlight;
    if (r.link) o.link = r.link;
    if (r.underline && r.underline_style) o.underline_style = r.underline_style;
    if (r.letters) o.letters = r.letters;
    if (r.guide && r.guide.text) o.guide = r.guide;
    if (r.object) o.object = r.object;
    return o;
  }
  const guideOf = (r) => (r.guide && r.guide.text ? JSON.stringify(r.guide) : '');
  const sameStyle = (a, b) => (a.letters || '') === (b.letters || '') && guideOf(a) === guideOf(b) && a.font === b.font && a.size === b.size && !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.underline === !!b.underline && a.color === b.color && (a.script || 0) === (b.script || 0) && !!a.strike === !!b.strike && (a.effect || 0) === (b.effect || 0) && (a.caps || 0) === (b.caps || 0) && (a.tracking || 0) === (b.tracking || 0) && (a.kerning || 0) === (b.kerning || 0) && (a.kern_from || 0) === (b.kern_from || 0) && (a.scale || 0) === (b.scale || 0) && (a.lang || 0) === (b.lang || 0) && (a.highlight || '') === (b.highlight || '') && (a.link || '') === (b.link || '') && ((a.underline && a.underline_style) || '') === ((b.underline && b.underline_style) || '');

  /** Reads the runs of one paragraph element (or a fragment of one). */
  function readRuns(node, fallback) {
    const runs = [];
    const push = (style, text) => {
      const st = style ? JSON.parse(style) : fallback;
      if (SYMBOL.test(st.font)) text = text.replace(/[-]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xf000));
      const last = runs[runs.length - 1];
      if (last && !last.object && !last.field && sameStyle(last, st)) last.text += text;
      else { // (words never are a field: one can come from the line before, when a line was emptied)
        const run = Object.assign({}, st, { text });
        delete run.field;
        runs.push(run);
      }
    };
    const walk = (n, style) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) {
          const t = c.nodeValue.replace(/[­\u200B]/g, '');
          if (t) push(style, t);
        } else if (c.nodeType === 1) {
          if (c.classList.contains('op-bullet') || c.classList.contains('op-wrap')) continue;
          if (c.classList.contains('op-obj')) {
            runs.push(c.opRun || Object.assign({}, fallback, { text: '￼' }));
            continue;
          }
          const st = (c.dataset && c.dataset.r) || style;
          if (c.classList.contains('op-tab')) push(st, '\t');
          else if (c.tagName === 'BR') push(st, '\n');
          else if (c.dataset && c.dataset.field) runs.push(Object.assign({}, st ? JSON.parse(st) : fallback, { text: '#', field: c.dataset.field }));
          else walk(c, st);
        }
      }
    };
    walk(node, null);
    return runs;
  }
  const runsLength = (runs) => runs.reduce((n, r) => n + (r.object ? 1 : r.text.length), 0);
  /** A run's length as the editor counts characters (the page shows a field as one, and optional
   * hyphens aren't counted): positions in the page and in the model agree. */
  const visLen = (r) => (r.object || r.field ? 1 : r.text.length - (r.text.match(/\u00AD/g) || []).length);
  /** Where in `t` the text after its first `n` counted characters starts. */
  function textIndex(t, n) {
    let i = 0, k = 0;
    while (i < t.length && k < n) {
      if (t[i] !== '\u00AD') k++;
      i++;
    }
    return i;
  }
  /** Text with the characters OpenPub adds for laying it out (hyphenation points, the joiners in
   * the spacers beside shapes) taken out. */
  const plainOf = (t) => t.replace(/[\u00AD\u2060\u200B]/g, '');

  function paraDivs(flow) {
    return [...flow.children].filter((c) => !c.classList.contains('op-wrap'));
  }

  /** Reads edited text back into paragraphs. */
  function readFlow(flow, old) {
    const paras = [];
    let lastStyle = Object.assign({}, DEFAULT_PARA);
    let lastRun = (old[0] && old[0].runs[0]) || DEFAULT_RUN;
    for (const div of paraDivs(flow)) {
      if (div.dataset && div.dataset.p) lastStyle = JSON.parse(div.dataset.p);
      const first = div.querySelector('[data-r]');
      if (first) lastRun = JSON.parse(first.dataset.r);
      let runs = readRuns(div, lastRun);
      // the browser keeps a line break at the end of a paragraph so the caret has somewhere to sit
      const tail = runs[runs.length - 1];
      if (tail && !tail.object && tail.text.endsWith('\n')) {
        tail.text = tail.text.slice(0, -1);
        if (!tail.text && runs.length > 1) runs.pop();
      }
      if (!runs.length) runs = [Object.assign({}, lastRun, { text: '', field: undefined })]; // (not a second name or page number, 0.4.10)
      lastRun = runs[runs.length - 1];
      paras.push(Object.assign({}, lastStyle, { runs: runs.map(cleanRun) }));
    }
    if (!paras.length) paras.push(Object.assign({}, lastStyle, { runs: [cleanRun(Object.assign({}, lastRun, { text: '', field: undefined }))] }));
    return paras;
  }

  /** A DOM position inside a flow as { p: paragraph index, o: character offset }. */
  function toOffset(flow, node, offset) {
    const divs = paraDivs(flow);
    for (let p = 0; p < divs.length; p++) {
      if (!divs[p].contains(node) && divs[p] !== node) continue;
      const r = document.createRange();
      r.setStart(divs[p], 0);
      r.setEnd(node, offset);
      return { p, o: runsLength(readRuns(r.cloneContents(), DEFAULT_RUN)) };
    }
    return { p: Math.max(0, divs.length - 1), o: 1e9 };
  }

  function fromOffset(flow, pos) {
    const divs = paraDivs(flow);
    const div = divs[Math.min(pos.p, divs.length - 1)];
    if (!div) return null;
    let left = pos.o, last = null;
    // inline objects and fields (page numbers) count as one character, as in toOffset
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) {
          const v = c.nodeValue;
          last = { node: c, offset: v.length };
          for (let i = 0; i <= v.length; i++) {
            if (left === 0 && (i === v.length || (v[i] !== '­' && v[i] !== '\u200B'))) return { node: c, offset: i };
            if (i < v.length && (v[i] !== '­' && v[i] !== '\u200B')) left--;
          }
        } else if (c.nodeType === 1) {
          if (c.classList.contains('op-bullet') || c.classList.contains('op-wrap')) continue;
          if (c.classList.contains('op-obj') || (c.dataset && c.dataset.field) || c.classList.contains('op-tab') || c.tagName === 'BR') {
            const i = [...n.childNodes].indexOf(c);
            if (left === 0) return { node: n, offset: i };
            left--;
            last = { node: n, offset: i + 1 };
            continue;
          }
          const r = walk(c);
          if (r) return r;
        }
      }
      return null;
    };
    return walk(div) || last || { node: div, offset: 0 };
  }

  function captureSelection() {
    if (!editing) return;
    const s = window.getSelection();
    if (!s.rangeCount || !editing.flow.contains(s.anchorNode)) return;
    const r = s.getRangeAt(0);
    textSel = { owner: editing.owner, shape: editing.shape, page: editing.page, a: toOffset(editing.flow, r.startContainer, r.startOffset), b: toOffset(editing.flow, r.endContainer, r.endOffset) };
  }

  function findFlow(page, shape, owner) {
    const el = shapeEl(page, shape);
    if (!el) return null;
    for (const f of el.querySelectorAll('.op-flow')) if (f.opOwner === owner) return f;
    return null;
  }

  /** Where the cursor goes for a click at a point on the screen: that place in the text, or, for a
   * point beside or under the text (the box's margins, the empty space under the last line), the
   * nearest place on the nearest line - as in Publisher, a click anywhere in a text box puts the
   * cursor in its text. Null if the text has nowhere to put it. */
  function caretInFlow(flow, x, y) {
    if (!document.caretRangeFromPoint) return null;
    // (the handles of the box lie over small words in its corners: the words under them count, 0.4.10)
    const at = (cx, cy) => {
      const over = [...document.querySelectorAll('.selbox .h')];
      for (const h of over) h.style.pointerEvents = 'none';
      const r = document.caretRangeFromPoint(cx, cy);
      for (const h of over) h.style.pointerEvents = '';
      return r && flow.contains(r.startContainer) ? r : null;
    };
    const hit = at(x, y);
    if (hit) return hit;
    // (a point off the screen - only a script sends one - is left to the browser)
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
    // the lines of the text, as boxes on the screen: the nearest one, then the nearest point on it
    const all = document.createRange();
    all.selectNodeContents(flow);
    let best = null, bd = Infinity;
    for (const rc of all.getClientRects()) {
      if (rc.width <= 0 || rc.height <= 0) continue;
      const dy = y < rc.top ? rc.top - y : y > rc.bottom ? y - rc.bottom : 0;
      const dx = x < rc.left ? rc.left - x : x > rc.right ? x - rc.right : 0;
      const d = dy * 1000 + dx; // the nearest line first, then the nearest end of it
      if (d < bd) { bd = d; best = rc; }
    }
    if (best) {
      const r = at(Math.min(Math.max(x, best.left + 1), best.right - 1), best.top + best.height / 2);
      if (r) return r;
    }
    // (no lines drawn yet: an empty box) the end of the text
    const end = fromOffset(flow, { p: 1e6, o: 1e9 });
    if (!end) return null;
    const r = document.createRange();
    r.setStart(end.node, end.offset);
    r.collapse(true);
    return r;
  }

  /** The text boxes of a shape on the page (several for a table or a group). */
  function flowsOf(page, shape) {
    const el = shapeEl(page, shape);
    return el ? [...el.querySelectorAll('.op-flow')].filter((f) => f.opOwner) : [];
  }

  /** Starts typing in a shape at a point on the screen. `at` is which of its text boxes (from
   * flowsOf, found again because finishing other typing redraws the page); -1 for its first. A
   * shape or text box with no text yet is given some. */
  function editAt(page, shape, at, ev) {
    if (shape.placeholder) return false; // (a picture frame holds no words)
    if (!shape.text && (shape.kind === 'shape' || shape.kind === 'text')) {
      pushUndo(page);
      shape.text = newTextBody();
      rerender(page);
    }
    const flows = flowsOf(page, shape);
    const flow = flows[at] || flows[0];
    if (flow) startEdit(page, shape, flow, ev);
    return !!flow;
  }

  /** A click on this shape starts typing in it: a text box, or a shape with words, that is
   * already selected on its own (a first click selects it; dragging still moves it). */
  /** Puts the cursor in a cell of a table on the page: where it was clicked, or (no `ev`) at the end of its words. */
  function editCell(page, shape, cell, ev) {
    const flow = findFlow(page, shape, cell);
    if (flow) startEdit(page, shape, flow, ev, ev ? null : { a: { p: 1e6, o: 1e9 }, b: { p: 1e6, o: 1e9 } });
    return !!flow;
  }
  const typesOnClick = (page, shape) => !!sel && sel.page === page && single() === shape && !cropMode && !shape.wordart
    && (shape.kind === 'text' || (shape.kind === 'shape' && !!shape.text));

  /** Gives the cursor an empty piece of text to stand in after a tab or a field that has no words
   * straight after it; says which piece of text that is (null: there are words). */
  function holdAfter(t) {
    while (t.nextSibling && t.nextSibling.nodeType === 3 && !t.nextSibling.nodeValue) t.nextSibling.remove();
    const nx = t.nextSibling;
    if (nx && nx.nodeType === 1 && nx.classList.contains('op-hold')) return nx.firstChild;
    if (nx && !(nx.nodeType === 1 && (nx.tagName === 'BR' || nx.classList.contains('op-tab') || nx.dataset.field || nx.querySelector('br')))) return null;
    const hold = document.createElement('span');
    hold.className = 'op-hold';
    hold.style.cssText = t.style.cssText;
    hold.style.width = '';
    if (t.dataset.r) hold.dataset.r = JSON.stringify(Object.assign(JSON.parse(t.dataset.r), { field: undefined }));
    hold.textContent = '\u200B';
    t.after(hold);
    return hold.firstChild;
  }
  /** The tab or field straight before the cursor, with only such an empty piece between them. */
  function heldBefore() {
    const s = window.getSelection(), n = s.anchorNode;
    if (!s.isCollapsed || !n || n.nodeType !== 3 || /[^\u200b]/.test(n.nodeValue.slice(0, s.anchorOffset))) return null;
    const hold = n.parentElement.closest('.op-hold'), t = hold && !n.previousSibling && hold.previousSibling;
    return t && t.nodeType === 1 && (t.dataset.field || t.classList.contains('op-tab')) ? t : null;
  }
  function startEdit(page, shape, flow, ev, restoreSel) {
    const owner = flow.opOwner;
    commitEdit();
    loadSystemFonts(); // (pasted text keeps its font when that font is installed here)
    // (finishing other typing redraws its page: the text box is found again on the page)
    if (!flow.isConnected) flow = findFlow(page, shape, owner);
    if (!flow) return;
    cropMode = false; // (typing in a caption, or anywhere else: cropping is over)
    editing = { flow, owner: flow.opOwner, shape, page, before: JSON.stringify(flow.opOwner.paras), wasClean: !dirty };
    for (const e of flow.querySelectorAll('.op-empty')) {
      e.textContent = '';
      e.appendChild(document.createElement('br'));
      if (e.opInk != null) { e.style.color = e.opInk; e.opInk = null; } // (render.js: symbol fonts)
    }
    // a page number is one unit: text typed next to it must not go inside it
    for (const f of flow.querySelectorAll('[data-field]')) f.contentEditable = 'false';
    // a tab with no words after it (the end of a paragraph, another tab) leaves the cursor
    // nowhere to sit behind it - the browser puts it in front, and what is typed goes there.
    // It is given an empty piece of text of its own (in the tab's look) to type into.
    // (0.4.10: a field the same. Enter straight after a name at the end of a line did nothing.)
    for (const t of flow.querySelectorAll('.op-tab, [data-field]')) holdAfter(t);
    flow.contentEditable = 'true';
    flow.spellcheck = prefs.spelltype;
    const box = flow.closest('.op-text');
    if (box) box.classList.add('editing');
    flow.focus({ preventScroll: true });
    const s = window.getSelection();
    if (restoreSel) {
      const a = fromOffset(flow, restoreSel.a), b = fromOffset(flow, restoreSel.b);
      if (a && b) s.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
    } else if (ev) {
      const r = caretInFlow(flow, ev.clientX, ev.clientY);
      if (r) {
        s.removeAllRanges();
        s.addRange(r);
      }
    }
    // (a line hidden in the preview, as this person has nothing for it, is there while typing: Backspace
    // in the line after it would take it out unseen)
    for (const p of paraDivs(flow)) if (p.style.display === 'none') p.style.display = '';
    // what reading the text back gives before anything is typed: the test for "was it changed?"
    editing.read = JSON.stringify(readFlow(flow, flow.opOwner.paras));
    editing.sel0 = caretNow();
    flow.addEventListener('beforeinput', onEditBefore);
    flow.addEventListener('mousedown', onEditMouse);
    flow.addEventListener('mouseup', onEditUp);
    flow.addEventListener('blur', onEditBlur);
    flow.addEventListener('keydown', onEditKey);
    flow.addEventListener('paste', onEditPaste);
    flow.addEventListener('input', onEditInput);
    flow.addEventListener('copy', onEditCopy);
    flow.addEventListener('cut', onEditCopy);
    // (the Table tab works on the cell the cursor is in)
    if (shape.kind === 'table' && shape.table && shape.table.cells.includes(flow.opOwner)) {
      const c = flow.opOwner, a = { r0: c.r0, r1: c.r1, c0: c.c0, c1: c.c1 };
      cellSel = Object.assign({ page, shape, anchor: a }, normRange(shape.table, a));
    }
    showSel();
    updateButtons();
    syncToolbar();
  }

  // text being typed counts as an unsaved change straight away (the window may be closed before
  // the typing is committed)
  function onEditMouse() {
    if (editing) editing.moved = true;
  }
  /** Three clicks select a paragraph up to the start of the next one. When that is an empty last
   * line it looks just like Ctrl+A, which means that line too: so the selection ends with the words. */
  function onEditUp(e) {
    if (!editing || e.detail < 3) return;
    const c = caretNow(), ds = paraDivs(editing.flow);
    if (!c || c.b.p <= c.a.p || c.b.o !== 0 || c.b.p !== ds.length - 1 || plainOf(ds[c.b.p].textContent)) return;
    const a = fromOffset(editing.flow, c.a), b = fromOffset(editing.flow, { p: c.b.p - 1, o: 1e9 });
    if (a && b) window.getSelection().setBaseAndExtent(a.node, a.offset, b.node, b.offset);
  }
  function onEditInput(e) {
    if (editing) editing.changed = true;
    if (editing && e && e.inputType === 'insertParagraph') {
      oneDrop();
      oneStart();
      const ps = [...editing.flow.querySelectorAll('.op-goeson')]; // (Enter copies the class: only the last goes on)
      ps.slice(0, -1).forEach((p) => p.classList.remove('op-goeson'));
    }
    if (VIEW_OWN.marks) { for (const s of sheets) if (s && s.visible) queueMarks(s); if (editing) queueMarks(sheets[editing.page]); }
    // (once the browser has finished with this key: a correction is an edit of its own)
    if (editing && e && !e.isComposing && !editing.piece && ((e.inputType === 'insertText' && e.data && e.data.length === 1 && /[^\p{L}\p{N}]/u.test(e.data)) || e.inputType === 'insertParagraph')) {
      const ed = editing, typed = e.inputType === 'insertText' ? e.data : '\n';
      queueMicrotask(() => { if (editing === ed) autoCorrect(typed); });
    }
    // (something new typed: what was undone can't be redone any more)
    if (redoStack.length) { redoStack.length = 0; updateButtons(); }
    setDirty(true);
    // an empty line held beside a shape (render.js keepEmptyLines) flows normally once typed in
    if (editing) for (const p of editing.flow.querySelectorAll('.op-kept')) if (p.textContent.trim()) OpenPub.releaseEmpty(p);
    // (typed in or beside a drop cap: the letters that are large may be others now)
    if (editing && !editing.piece && !(e && e.isComposing) && staleDrop()) refreshEdit();
  }
  const hasDrop = (d) => !!(d.dataset && d.dataset.p && d.dataset.p.includes('"drop"') && JSON.parse(d.dataset.p).drop);
  /** Enter in a paragraph with a drop cap: only the part with the words' start keeps it. */
  function oneDrop() {
    const c = caretNow();
    const divs = paraDivs(editing.flow), now = c && divs[c.a.p], before = c && divs[c.a.p - 1];
    if (!now || !before || !hasDrop(now) || !hasDrop(before)) return;
    const d = plainOf(before.textContent).trim() ? now : before;
    const p = JSON.parse(d.dataset.p);
    delete p.drop;
    d.dataset.p = JSON.stringify(p);
    d.style.paddingTop = '';
  }
  /** Enter in a line that a list starts again at: only the first of the two does (0.4.15). */
  function oneStart() {
    const c = caretNow(), divs = paraDivs(editing.flow), now = c && divs[c.a.p], before = c && divs[c.a.p - 1];
    if (!now || !before || !now.dataset.p || !before.dataset.p) return;
    const p = JSON.parse(now.dataset.p), q = JSON.parse(before.dataset.p);
    if (!p.bullet || p.bullet.start == null || !q.bullet || q.bullet.start !== p.bullet.start) return;
    delete p.bullet.start;
    now.dataset.p = JSON.stringify(p);
  }
  /** Whether a drop cap being typed at doesn't show the letters it should. */
  function staleDrop() {
    const divs = paraDivs(editing.flow);
    if (!divs.some(hasDrop)) return false;
    const paras = readFlow(editing.flow, editing.owner.paras);
    return divs.some((d, i) => {
      if (!hasDrop(d) || !paras[i]) return false;
      const cap = d.querySelector('.op-drop');
      return OpenPub.dropText(paras[i]) !== (cap ? plainOf(cap.textContent) : '');
    });
  }
  // (the copy is plain text: the hyphenation points and joiners added for layout are left out)
  function onEditCopy(e) {
    const s = window.getSelection();
    if (!s.rangeCount || !e.clipboardData) return;
    // (nothing selected: what was copied before stays, and Cut takes nothing away)
    if (s.isCollapsed) { e.stopPropagation(); return; }
    const real = caretNow();
    if (real && real.a.p === real.b.p && real.a.o === real.b.o) { e.stopPropagation(); e.preventDefault(); return; }
    e.preventDefault();
    e.clipboardData.setData('text/plain', plainOf(String(s)));
    // with its look: for OpenPub itself (this window or another) and, as HTML, for Word
    try {
      const cut = copiedParas();
      if (cut) {
        e.clipboardData.setData('text/html', OpenPubPaste.toHtml(cut.map((p) => Object.assign({}, p, { runs: p.runs.map((r) => (r.field ? Object.assign({}, r, { field: undefined, text: OpenPub.fieldText(r, OpenPub.pageText(doc, doc.pages[editing.page].number)) || r.text }) : r)) }))));
        const own = JSON.stringify({ v: 1, pub: pubMark, paras: cut });
        e.clipboardData.setData(TEXT_CLIP, own);
        textClip = { plain: plainOf(String(s)), own };
      }
    } catch (err) { /* the plain text is copied all the same */ }
    if (e.type === 'cut') deletePiece();
  }
  const TEXT_CLIP = 'application/x-openpub-text';
  /** The words last copied here, exactly: the Paste button can't read OpenPub's own kind of
   * clipboard data, only Ctrl+V can. */
  let textClip = null;
  const styleOf = (p) => { const o = Object.assign({}, p); delete o.runs; return o; };
  /** A paragraph of a linked box as it is in the story: the part a box shows has no bullet or
   * space of its own where it was cut (`_cut`, from sliceStory; 0.4.15). */
  const wholePara = (p) => { if (!p || !p._cut) return p; const o = Object.assign({}, p, p._cut); delete o._cut; return o; };
  /** ...and as lines put in beside it are: a list doesn't start again there. */
  const besidePara = (p) => {
    const o = wholePara(p);
    if (!p || !p._cut || !('first' in p._cut)) return o;
    delete o.drop;
    if (o.bullet && o.bullet.start != null) { o.bullet = Object.assign({}, o.bullet); delete o.bullet.start; }
    return o;
  };
  /** Before a paragraph's settings are changed: the part of it shown has its own back. */
  const uncut = (p) => { if (p._cut) { Object.assign(p, p._cut); delete p._cut; } };
  /** A paragraph's runs split at a character offset (as the editor counts): [before, after]. */
  function splitRuns(runs, o) {
    const left = [], right = [];
    let pos = 0;
    for (const r of runs) {
      const n = visLen(r);
      if (pos + n <= o) left.push(r);
      else if (pos >= o) right.push(r);
      else {
        const i = textIndex(r.text, o - pos);
        left.push(Object.assign({}, r, { text: r.text.slice(0, i) }));
        right.push(Object.assign({}, r, { text: r.text.slice(i) }));
      }
      pos += n;
    }
    return [left, right];
  }
  const fullRuns = (runs) => runs.filter((r) => r.object || r.field || r.text);
  /** The selected part of the text being typed, as paragraphs (pictures in the line left out). */
  function copiedParas() {
    const c = caretNow();
    if (!c || (c.a.p === c.b.p && c.a.o === c.b.o)) return null;
    const all = readFlow(editing.flow, editing.owner.paras);
    const out = [];
    for (let p = c.a.p; p <= Math.min(c.b.p, all.length - 1); p++) {
      let runs = all[p].runs;
      if (p === c.b.p) runs = splitRuns(runs, c.b.o)[0];
      if (p === c.a.p) runs = splitRuns(runs, c.a.o)[1];
      runs = fullRuns(runs).filter((r) => !r.object);
      out.push(Object.assign(styleOf(besidePara(all[p])), { runs: runs.length ? runs : [Object.assign({}, all[p].runs[0], { text: '' })] }));
    }
    return out;
  }
  function onEditBlur() {
    captureSelection();
    // toolbar fields take the focus; the selection is remembered so formatting can apply to it
    setTimeout(() => {
      if (!editing || document.activeElement === editing.flow) return;
      const a = document.activeElement, there = a && a.closest && a.closest('#bar, #status');
      commitEdit();
      typingAway = there ? textSel : null;
    }, 0);
  }
  const ALIGN_KEYS = { l: 'left', e: 'center', r: 'right', j: 'justify' };
  // ---- accents, symbols and page numbers --------------------------------------------------------
  // Word's keys for accented letters work while typing: Ctrl+Shift+6 (^) then a letter gives
  // â ê î ô û ŵ ŷ; Ctrl+' acute (é), Ctrl+` grave (è), Ctrl+Shift+; (:) diaeresis (ë).
  const ACCENTS = { Digit6: ['̂', true], Quote: ['́', false], Backquote: ['̀', false], Semicolon: ['̈', true] };
  let accentNext = null;
  /** For a keydown while typing: true if it was an accent key, or the letter after one (put in
   * with `insert`). */
  function accentKey(e, insert) {
    const ctrl = e.ctrlKey || e.metaKey;
    const a = ctrl && !e.altKey && ACCENTS[e.code];
    if (a && a[1] === e.shiftKey) {
      e.preventDefault();
      accentNext = a[0];
      return true;
    }
    if (!accentNext || ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return false;
    const mark = accentNext;
    accentNext = null;
    if (e.key.length !== 1 || ctrl || e.altKey) return false;
    const ch = (e.key + mark).normalize('NFC');
    e.preventDefault();
    insert(ch.length === 1 ? ch : e.key);
    return true;
  }
  const SYMBOLS = [
    ['Welsh letters', 'â ê î ô û ŵ ŷ Â Ê Î Ô Û Ŵ Ŷ á é í ó ú ẃ ý à è ì ò ù ẁ ỳ ä ë ï ö ü ẅ ÿ Á É Í Ó Ú Ẃ Ý À È Ì Ò Ù Ẁ Ỳ Ä Ë Ï Ö Ü Ẅ Ÿ'],
    ['Other letters', 'ç ñ ß æ ø å œ Ç Ñ Æ Ø Å'],
    ['Punctuation', '‘ ’ “ ” – — … • · « » ¡ ¿'],
    ['Money and maths', '£ € $ ¢ ¥ ° ± × ÷ ≈ ≠ ≤ ≥ ½ ¼ ¾ ² ³ √ ∞ π µ'],
    ['More maths', '₅ ₆ ₇ ₈ ₉ ₊ ₋ ⁵ ⁶ ⁷ ⁸ ⁹ ∑ ∫ ≡ ∩ ∪ ⊂ ⊆ ∈ ∉ ∅ ⅛ ⅜ ⅝ ⅞ ∛ ∆ ∇ ∂ ∀ ∃ ⇒ ⇔'],
    ['Greek and science', 'α β γ δ ε θ λ σ φ ω Δ Σ Ω ₀ ₁ ₂ ₃ ₄ ⁰ ⁴ ⁻ ⁺ ⇌ ∝ ∴ ∠ ∥ ⅓ ⅔'],
    ['Signs', '© ® ™ § ¶ † ✓ ✗ ★ ☆ ♥ ☺ ☹ ♪ ☀ ☂ ✈ ☎ ✉ ← → ↑ ↓ ↔'],
  ];
  let recentSymbols = [];
  try { recentSymbols = JSON.parse(localStorage.getItem('openpub.symbols') || '[]').filter((s) => typeof s === 'string' && s.length <= 2).slice(0, 16); } catch (e) { recentSymbols = []; }
  function buildSymbolPop() {
    const pop = $('sympop');
    pop.textContent = '';
    const group = (title, list) => {
      if (!list.length) return;
      pop.appendChild(mk('h3', '', title));
      const cells = mk('div', 'cells');
      for (const ch of list) {
        const b = mk('button', 'sym', ch);
        b.title = ch + '  (U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + ')';
        b.setAttribute('aria-label', ch);
        b.addEventListener('mousedown', (e) => e.preventDefault());
        // (the list stays open for another one)
        b.addEventListener('click', (e) => { e.stopPropagation(); insertSymbol(ch); });
        cells.appendChild(b);
      }
      pop.appendChild(cells);
    };
    group('Recently used', recentSymbols);
    for (const [title, s] of SYMBOLS) group(title, s.split(' '));
    // (0.4.15) any other sign there is
    const other = mk('label', 'popfield', 'Any other sign '), sign = mk('input', '');
    Object.assign(sign, { type: 'text', id: 'symother', maxLength: 12, autocomplete: 'off', spellcheck: false });
    sign.setAttribute('aria-label', 'Any other sign, or its code');
    other.title = 'Type or paste a sign and press Enter, or type its code: 221B is the cube root sign';
    sign.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      const ch = signOf(sign.value);
      if (!ch) { showNotes(['That isn\u2019t a sign or the code of one. Paste the sign itself, or type a code such as 221B.'], 6000); return; }
      closeMenus();
      resumeTyping();
      insertSymbol(ch);
    });
    sign.addEventListener('blur', () => { const ed = waEdit; if (ed) setTimeout(() => { if (waEdit === ed && document.activeElement !== ed.ta && document.activeElement !== $('symother')) endWordArt(); }, 0); });
    other.appendChild(sign);
    pop.appendChild(other);
    pop.appendChild(mk('p', 'symtip', 'While typing: Ctrl+Shift+6 then a letter for ŵ, ŷ, â...; Ctrl+\' then a letter for é.'));
  }
  /** The sign typed or pasted in a box, or the one a code (221B, U+221B) stands for; '' for neither. */
  function signOf(v) {
    v = String(v || '').trim();
    const code = v.match(/^(?:U\+|0x|&#x)?([0-9a-f]{4,6});?$/i);
    if (code) {
      const n = parseInt(code[1], 16);
      if (n < 0xa1 || n > 0x10ffff || (n >= 0xd800 && n < 0xe000)) return '';
      const ch = String.fromCodePoint(n);
      return /[\p{C}\p{Z}]/u.test(ch) && !/\p{Co}/u.test(ch) ? '' : ch;
    }
    const all = [...v.replace(/[\ufe0e\ufe0f]/g, '')];
    return all.length === 1 && !/[\p{C}\p{Z}]/u.test(all[0]) ? all[0] : '';
  }
  /** Puts a symbol where the cursor is (in text on the page, or WordArt's words); with a text box
   * or WordArt selected but not being typed in, at the end of its text. */
  function insertSymbol(ch) {
    if (!doc) return false;
    const done = putSymbol(ch);
    if (done) {
      recentSymbols = [ch, ...recentSymbols.filter((s) => s !== ch)].slice(0, 16);
      try { localStorage.setItem('openpub.symbols', JSON.stringify(recentSymbols)); } catch (e) { /* not kept */ }
    }
    return done;
  }
  /** Starts typing at the end of the words that are selected: the first of the cells, or a text box
   * or shape with words (0.4.12). Says whether it could. */
  function typeAtEnd() {
    const s = single();
    if (editing || !s) return false;
    if (cellsHere()) return editCell(sel.page, s, rangeCells(cellSel)[0], null);
    if (s.wordart || !s.text || (s.kind !== 'text' && s.kind !== 'shape')) return false;
    const el = shapeEl(sel.page, s), flow = el && el.querySelector('.op-flow');
    if (!flow || !flow.opOwner) return false;
    startEdit(sel.page, s, flow, null, { a: { p: 1e6, o: 1e9 }, b: { p: 1e6, o: 1e9 } });
    return !!editing;
  }
  /** A whole table or a group: the person has to say which of its texts is meant. */
  function whichCell() {
    const s = single();
    if (!s || (s.kind !== 'table' && s.kind !== 'group')) return false;
    showNotes([s.kind === 'table' ? 'Click in the cell it should go in first.' : 'Click in the words it should go in first.'], 5000);
    return true;
  }
  function putSymbol(ch) {
    if (waEdit) {
      const ta = waEdit.ta;
      ta.focus({ preventScroll: true });
      ta.setRangeText(ch, ta.selectionStart, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input'));
      return true;
    }
    if (editing) {
      editing.flow.focus({ preventScroll: true });
      document.execCommand('insertText', false, ch);
      return true;
    }
    if (sel && sel.shapes.length === 1 && sel.shape.wordart) {
      editWordArt(sel.page, sel.shape, sel.shape.wordart.text + ch);
      return true;
    }
    if (typeAtEnd()) {
      document.execCommand('insertText', false, ch);
      return true;
    }
    if (whichCell()) return false;
    showNotes(['Click in some text first: the symbol goes where the cursor is.'], 5000);
    return false;
  }
  /** Puts a field (a page number, a date) where the cursor is, shown as `shown`; false when no
   * text is being typed. It is read back as a field when the typing is finished. */
  // A field («First name», a page number, a date) is one unit: a click on one leaves the cursor
  // on its nearer side, and a selection takes all of it or none, as in Word (0.4.10: the cursor
  // could stand inside it, where nothing that was typed went in).
  let pointerIsDown = false;
  function keepOutOfFields() {
    if (!editing || pointerIsDown) return;
    const s = window.getSelection(), flow = editing.flow;
    if (!s.rangeCount) return;
    const around = (n) => { const e = n && (n.nodeType === 1 ? n : n.parentElement), f = e && e.closest('[data-field]'); return f && flow.contains(f) ? f : null; };
    const from = around(s.anchorNode), to = around(s.focusNode);
    if (!from && !to) {
      // (the empty piece after a field or tab is one place for the cursor, not two)
      const n = s.anchorNode;
      if (s.isCollapsed && n && n.nodeType === 3 && !s.anchorOffset && n.nodeValue[0] === '\u200b' && flow.contains(n) && n.parentElement.closest('.op-hold')) s.collapse(n, 1);
      return;
    }
    const side = (f, after) => {
      const n = f.nextSibling;
      if (after && n && n.nodeType === 1 && n.classList.contains('op-hold') && n.firstChild) return [n.firstChild, Math.min(1, n.firstChild.length || 0)];
      return [f.parentNode, [...f.parentNode.childNodes].indexOf(f) + (after ? 1 : 0)];
    };
    if (s.isCollapsed) {
      const r = document.createRange();
      r.selectNodeContents(from);
      r.setEnd(s.anchorNode, s.anchorOffset);
      s.collapse(...side(from, String(r).length * 2 >= from.textContent.length));
      return;
    }
    const r = s.getRangeAt(0), forward = r.startContainer === s.anchorNode && r.startOffset === s.anchorOffset;
    s.setBaseAndExtent(...(from ? side(from, !forward) : [s.anchorNode, s.anchorOffset]), ...(to ? side(to, forward) : [s.focusNode, s.focusOffset]));
  }
  document.addEventListener('selectionchange', keepOutOfFields);
  document.addEventListener('pointerdown', () => { pointerIsDown = true; }, true);
  for (const e of ['pointerup', 'pointercancel']) document.addEventListener(e, () => { pointerIsDown = false; setTimeout(keepOutOfFields, 0); }, true);
  function insertField(field, shown) {
    if (!editing) return false;
    const flow = editing.flow;
    flow.focus({ preventScroll: true });
    const s = window.getSelection();
    if (!s.rangeCount || !flow.contains(s.anchorNode)) return false;
    const r = s.getRangeAt(0);
    r.deleteContents();
    // (an empty line holds a line break, so that the cursor can stand in it: the field goes in
    // its place, not on a line under it)
    let line = r.startContainer;
    while (line !== flow && line.parentNode !== flow) line = line.parentNode;
    const br = line !== flow && !line.textContent.replace(/[\u200b\u00ad]/g, '') && !line.querySelector('[data-field], [data-obj], .op-inline, img') ? line.querySelectorAll('br') : [];
    if (br.length === 1) { r.setStartBefore(br[0]); r.collapse(true); br[0].remove(); }
    const span = document.createElement('span');
    span.dataset.field = field;
    span.contentEditable = 'false';
    span.textContent = shown;
    r.insertNode(span);
    const hold = holdAfter(span);
    if (hold) r.setStart(hold, hold.nodeValue.length); else r.setStartAfter(span);
    r.collapse(true);
    s.removeAllRanges();
    s.addRange(r);
    flow.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  // ---- dates (0.3.74): Insert > Date & time, as Publisher's list of formats with "Update
  // automatically". One that updates is a field, "date:<pattern>": today's date whenever the
  // page is drawn or printed. One that doesn't is typed in as words.
  const DATE_FORMATS = ['dddd, d MMMM yyyy', 'd MMMM yyyy', 'dd/MM/yyyy', 'd MMM yyyy', 'dd.MM.yy', 'yyyy-MM-dd', 'MMMM yyyy', 'dddd', 'HH:mm', 'h:mm tt'];
  let dateUpdates = true;
  function insertDate(pattern, updates) {
    if (!doc || !OpenPub.DATE_FIELD.test('date:' + pattern)) return false;
    const st = currentStyle(), shown = OpenPub.dateText(pattern, st && st.lang);
    return putInText(() => { if (updates) return insertField('date:' + pattern, shown); editing.flow.focus({ preventScroll: true }); return document.execCommand('insertText', false, shown); });
  }
  /** Runs `put` with the cursor in text: where it is, at the end of the selected box, or in a new box. */
  function putInText(put) {
    if (editing) return put();
    // (what is selected: at the end of its text)
    if (!typeAtEnd()) { if (whichCell()) return false; addText(); }
    if (!editing) return false;
    put();
    commitEdit();
    return true;
  }
  /** The Date & time menu: every format showing today, in the language of the text. */
  function fillDates() {
    const box = $('dtlist'), st = currentStyle();
    box.textContent = '';
    for (const f of DATE_FORMATS) {
      const b = document.createElement('button');
      b.dataset.date = f;
      b.textContent = OpenPub.dateText(f, st && st.lang);
      b.addEventListener('click', () => { closeMenus(); insertDate(f, dateUpdates); });
      box.appendChild(b);
    }
    $('dtauto').checked = dateUpdates;
  }

  /** Insert > Page number: at the cursor while typing, or at the end of a selected text box;
   * otherwise in the footer of every page (setPageNumber). */
  function insertPageNumber() {
    if (!doc) return;
    if (editing) {
      const n = doc.pages[editing.page] ? doc.pages[editing.page].number : editing.page + 1;
      insertField('page', OpenPub.pageText(doc, Number(n) || 1));
      return;
    }
    // what is selected: at the end of its text
    if (typeAtEnd()) { insertPageNumber(); commitEdit(); return; }
    if (whichCell()) return;
    // nothing to put it in: at the foot of every page, in the middle
    setPageNumber('bc');
  }

  function onEditKey(e) {
    if (accentKey(e, (ch) => document.execCommand('insertText', false, ch))) { e.stopPropagation(); return; }
    if (e.key === 'Escape' && document.querySelector('.pop:not([hidden])')) {
      // (a menu open over the text: only that closes, and the typing goes on)
      e.preventDefault();
      e.stopPropagation();
      closeMenus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (cancelTool()) return; // (the format painter put down; the typing goes on)
      commitEdit();
      // (out of the text: what is chosen next is for the whole box, not the words picked before)
      textSel = null;
      typingAway = null;
      updateButtons();
      syncToolbar();
      view.focus();
    }
    // help, files, zooms and the Objects list are the same keys while typing (0.4.12)
    if (['F1', 'F9'].includes(e.key) || (e.key === 'F10' && e.altKey) || ((e.ctrlKey || e.metaKey) && !e.altKey && (['n', 'o', '0', '-'].includes(e.key.toLowerCase()) || e.code === 'NumpadAdd'))) return;
    e.stopPropagation();
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (!editing) return;
    if (MOVE_KEYS.includes(e.key)) editing.moved = true; // (the next thing typed is a new piece for Undo)
    const altGr = !!(e.getModifierState && e.getModifierState('AltGraph'));
    if (pasteChip.plain != null && !['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
      if (ctrl && e.altKey && !altGr && key === 'v') { e.preventDefault(); keepTextOnly(); return; }
      hidePasteChip();
    }
    if (e.key === 'ArrowLeft' && !e.altKey) {
      // (past that empty piece first, so that one press takes or passes the field)
      const s = window.getSelection(), n = s.focusNode;
      if (n && n.nodeType === 3 && s.focusOffset && n.parentElement.closest('.op-hold') && !plainOf(n.nodeValue.slice(0, s.focusOffset))) { if (e.shiftKey) s.extend(n, 0); else if (s.isCollapsed) s.collapse(n, 0); }
    }
    if (e.key === 'Tab' && !e.altKey) {
      // Tab types a tab, as in Word, instead of leaving the text (Esc leaves it). In a table it
      // goes to the next cell, Shift+Tab to the one before; Ctrl+Tab types a tab there.
      e.preventDefault();
      const table = !ctrl && tableOfOwner(editing.shape, editing.owner);
      if (table) nextCell(table, e.shiftKey ? -1 : 1);
      else if (!e.shiftKey || ctrl) typeTab();
    } else if (ctrl && !e.altKey && (key === 'z' || key === 'y') && ((!editing.owner._commit && !masterMode) || (!editing.changed && key === 'z' && !e.shiftKey))) {
      // Undo and Redo take the typing back and bring it on a piece at a time, and carry on typing
      // (in linked boxes and on the master page the browser's own undo of the typing is used, while
      // there is any: after a zoom the words typed before it are a step of OpenPub's)
      e.preventDefault();
      const redo = key === 'y' || e.shiftKey;
      restore(redo ? redoStack : undoStack, redo ? undoStack : redoStack);
    } else if (ctrl && e.shiftKey && !e.altKey && (key === 'c' || key === 'v')) {
      e.preventDefault();
      if (key === 'c') copyLook(); else pasteLook();
    } else if (ctrl && !e.altKey && !e.shiftKey && key === 'k') {
      e.preventDefault();
      linkCommand();
    } else if (ctrl && e.altKey && !altGr && !e.shiftKey && key === 'h') {
      e.preventDefault();
      toggleHighlight();
    } else if (ctrl && !e.altKey && !e.shiftKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
      // (Word) one point bigger or smaller
      e.preventDefault();
      const by = e.code === 'BracketRight' ? 1 : -1;
      format({ size: (v) => Math.max(1, Math.min(999, (v || 10) + by)) });
    } else if (ctrl && !e.altKey && !e.shiftKey && ['1', '2', '5'].includes(e.key)) {
      // (Word) single, double and one-and-a-half line spacing
      e.preventDefault();
      setSpacing(e.key === '5' ? 1.5 : +e.key);
    } else if (ctrl && !e.altKey && e.code === 'Space') {
      e.preventDefault();
      clearLook();
    } else if (ctrl && !e.altKey && e.code === 'Equal') {
      // (Word) Ctrl+= subscript, Ctrl+Shift+= superscript
      e.preventDefault();
      toggleScript(e.shiftKey ? 1 : 2);
    } else if (ctrl && !e.altKey && key === 'm') {
      e.preventDefault();
      indent(e.shiftKey ? -1 : 1);
    } else if (ctrl && 'biu'.includes(key) && key.length === 1) {
      e.preventDefault();
      (key === 'u' ? toggleUnderline() : format({ [key === 'b' ? 'bold' : 'italic']: 'toggle' }));
    } else if (e.key === 'F3' && e.shiftKey) {
      e.preventDefault();
      cycleCase();
    } else if (e.key === 'F7') {
      e.preventDefault();
      showSpelling();
    } else if (ctrl && (key === 'f' || key === 'h')) {
      e.preventDefault();
      showFind(key === 'h');
    } else if (ctrl && e.shiftKey && (e.key === '>' || e.key === '<')) {
      e.preventDefault();
      stepSize(e.key === '>' ? 1 : -1);
    } else if (ctrl && key in ALIGN_KEYS && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      format({ align: ALIGN_KEYS[key] });
    } else if (ctrl && key === 's') {
      e.preventDefault();
      save(e.shiftKey);
    } else if (ctrl && key === 'p') {
      e.preventDefault();
      commitEdit();
      printAll();
    } else if (ctrl && (key === 'c' || key === 'x')) {
      if (!window.getSelection().isCollapsed) extClipTime = Date.now(); // copied text: a paste outside the text makes a text box from it
    }
  }
  function onEditPaste(e) {
    e.preventDefault();
    pasteTyped(e.clipboardData || window.clipboardData);
  }
  /** Puts what is on the clipboard (`cd`: getData) where the typing is. */
  function pasteTyped(cd, plainOnly) {
    hidePasteChip();
    const plain = (cd.getData('text/plain') || '').replace(/\r\n?/g, '\n');
    if (plainOnly) { if (plain) insertPiece(plain); else showNotes(['There are no words in what was copied.'], 5000); return; }
    // (cells copied here: from the cell with the cursor on, not all in that one)
    if (clip && clip.cells && clip.shapes[0].table.cells.length > 1 && cellsHere() && (cd.getData(SHAPE_CLIP) === clip.id || clip.time > extClipTime)) { commitEdit(); pasteCells(); return; }
    // with its look where the clipboard has one (text copied in OpenPub, Word, a web page)
    let got = null;
    try { got = pastedLook(cd); } catch (err) { got = null; }
    if (got && pasteFormatted(got, plain || got.plain)) return;
    if (plain) insertPiece(plain);
    else showNotes([cd.files && cd.files.length ? 'That is a picture. Press Esc to leave the text, then paste it.' : 'There are no words in what was copied.'], 6000);
  }

  // ---- pasting text with its look -----------------------------------------------------------------
  // Text copied in OpenPub comes back exactly as it was (its paragraphs travel on the clipboard,
  // and are checked again on the way in). Text from Word, a web page or Google Docs comes as
  // HTML, which web/paste.js reads without ever putting it into the page: bold, italic, sizes,
  // colours, highlighting, links, lists and alignment are kept and everything else is left
  // behind. A small button offers "Keep text only" straight after.
  const numIn = (v, lo, hi, or) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
  const cleanText = (t, max) => String(t).slice(0, max).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029\ufeff]/g, '');
  /** Small text above words, made of known things only (null if it isn't that). */
  function safeGuide(g) {
    if (!g || typeof g !== 'object' || typeof g.text !== 'string') return null;
    const text = cleanText(g.text, 200).replace(/\s+/g, ' ').trim();
    if (!text) return null;
    const o = { text, font: typeof g.font === 'string' ? g.font.slice(0, 64) : '', size: numIn(g.size, 1, 200, 6), raise: numIn(g.raise, -50, 500, 0), align: [0, 1, 2, 4, 5].includes(g.align) ? g.align : 0 };
    if (isHex(g.color)) o.color = g.color;
    return o;
  }
  /** A run from the clipboard, made of known things only (null if it isn't one). */
  function safeRun(r) {
    if (!r || typeof r !== 'object' || typeof r.text !== 'string') return null;
    const o = { text: cleanText(r.text, 200000), font: typeof r.font === 'string' && r.font.trim() ? r.font.slice(0, 64) : DEFAULT_RUN.font, size: numIn(r.size, 1, 999, 11), color: isHex(r.color) ? r.color : '#000000' };
    for (const k of ['bold', 'italic', 'underline', 'strike']) if (r[k] === true) o[k] = true;
    if (o.underline && typeof r.underline_style === 'string' && /^[A-Za-z]{1,20}$/.test(r.underline_style)) o.underline_style = r.underline_style;
    if (r.script === 1 || r.script === 2) o.script = r.script;
    if ([1, 2, 3, 4].includes(r.effect)) o.effect = r.effect;
    const shapes = OpenPub.lettersOf(r.letters).join(',');
    if (shapes) o.letters = shapes;
    const guide = safeGuide(r.guide);
    if (guide) o.guide = guide;
    if (r.caps === 1 || r.caps === 2) o.caps = r.caps;
    if (numIn(r.tracking, 0.1, 6, 0)) o.tracking = numIn(r.tracking, 0.1, 6, 0);
    if (numIn(r.kerning, -200, 200, 0)) o.kerning = numIn(r.kerning, -200, 200, 0);
    if (numIn(r.kern_from, 0, 2000, 0)) o.kern_from = numIn(r.kern_from, 0, 2000, 0);
    if (numIn(r.scale, 0.01, 6, 0)) o.scale = numIn(r.scale, 0.01, 6, 0);
    if (Number.isInteger(r.lang) && r.lang > 0 && r.lang < 65536) o.lang = r.lang;
    if (isHex(r.highlight)) o.highlight = r.highlight.toLowerCase();
    const link = OpenPubPaste.linkOf(r.link) || (isPageLink(r.link) ? r.link : null);
    if (link) o.link = link;
    if (r.field === 'page' || OpenPubMerge.nameOf(r.field) != null || (typeof r.field === 'string' && OpenPub.DATE_FIELD.test(r.field))) { o.field = r.field; o.text = '#'; }
    return o;
  }
  /** A paragraph from the clipboard, likewise. */
  function safePara(p) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.runs)) return null;
    const o = Object.assign({}, DEFAULT_PARA);
    if (['left', 'center', 'right', 'justify'].includes(p.align)) o.align = p.align;
    for (const k of ['left', 'right', 'first', 'before', 'after']) o[k] = numIn(p[k], -2000, 2000, 0);
    o.spacing = numIn(p.spacing, 0.1, 1600, 1);
    if (p.spacing_exact === true) o.spacing_exact = true;
    const b = p.bullet;
    if (b && typeof b === 'object') {
      o.bullet = { text: typeof b.text === 'string' ? b.text.slice(0, 4) : '' };
      if (typeof b.font === 'string') o.bullet.font = b.font.slice(0, 64);
      if (Number.isInteger(b.number) && b.number >= 0 && b.number <= 20) o.bullet.number = b.number;
      if (Number.isInteger(b.start) && b.start >= 1 && b.start <= 32767) o.bullet.start = b.start;
      if (b.size > 0) o.bullet.size = numIn(b.size, 1, 999, 11);
      if (['.', ')', '()', ':', ''].includes(b.separator)) o.bullet.separator = b.separator;
    }
    if (Array.isArray(p.tabs)) {
      o.tabs = p.tabs.slice(0, 50).filter((t) => t && typeof t === 'object').map((t) => ({ pos: numIn(t.pos, 0, 14400, 0), align: ['left', 'center', 'right', 'decimal'].includes(t.align) ? t.align : 'left', ...(typeof t.leader === 'string' && /^[.\-_\u00b7]$/.test(t.leader) ? { leader: t.leader } : {}) }));
      if (!o.tabs.length) delete o.tabs;
    }
    o.runs = p.runs.slice(0, 5000).map(safeRun).filter(Boolean);
    return o;
  }
  /**
   * What the clipboard holds as text with a look: { build(baseRun, basePara) -> paragraphs,
   * plain, styled } - or null when it has only plain text (or more than is read).
   */
  function pastedLook(cd) {
    let own = null;
    try { own = JSON.parse(cd.getData(TEXT_CLIP) || 'null'); } catch (e) { own = null; }
    if (own && own.v === 1 && Array.isArray(own.paras) && own.paras.length && own.paras.length <= 5000) {
      const paras = own.paras.map(safePara).filter(Boolean);
      // (from another publication: the pages its words link to aren't here)
      if (own.pub !== pubMark) for (const p of paras) for (const r of p.runs) if (/^page:\d/.test(r.link || '')) delete r.link;
      if (paras.length) return { build: () => clone(paras), plain: paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n'), styled: true };
    }
    const html = cd.getData('text/html');
    const got = html ? OpenPubPaste.fromHtml(html, { fonts: systemFonts || [] }) : null;
    if (!got) return null;
    const styled = got.paras.some((p) => p.align || p.list || p.runs.some((r) => Object.keys(r.look).length));
    return { build: (baseRun, basePara) => pastedParas(got.paras, baseRun, basePara), plain: got.plain, styled };
  }
  /** What web/paste.js read, as OpenPub's own paragraphs. */
  function pastedParas(list, baseRun, basePara) {
    return list.map((p) => {
      const st = Object.assign({}, DEFAULT_PARA, styleOf(besidePara(basePara) || {}));
      if (p.align) st.align = p.align;
      if (p.list) {
        const had = !!st.bullet;
        st.bullet = p.list === 'number' ? { text: '', number: lastNumber || 0 } : { text: lastBullet || '\u2022' };
        if (p.start > 1) st.bullet.start = p.start;
        if (!had) listIndent(st);
      }
      const base = Object.assign({}, DEFAULT_RUN, baseRun);
      for (const k of ['text', 'object', 'field', 'link', 'highlight', 'inline', 'underline_style']) delete base[k];
      const runs = p.runs.map((r) => safeRun(Object.assign({}, base, r.look, { text: r.text }))).filter(Boolean);
      return Object.assign(st, { runs: runs.length ? runs : [safeRun(Object.assign({}, base, { text: '' }))] });
    });
  }
  /** The run at (or just before) a place in a text body: its look is what typing there would get. */
  function runAt(owner, pos) {
    const para = owner.paras[Math.min(pos.p, owner.paras.length - 1)];
    if (!para) return null;
    let at = 0, run = para.runs.find((r) => !r.object) || null;
    for (const r of para.runs) {
      const n = visLen(r);
      if (at >= pos.o && n > 0) break;
      if (!r.object) run = r;
      at += n;
    }
    return run;
  }
  /** Puts paragraphs in place of a range of a text body; returns where they end. */
  function insertParas(owner, a, b, add) {
    const ps = owner.paras;
    const pa = Math.min(a.p, ps.length - 1), pb = Math.min(Math.max(b.p, pa), ps.length - 1);
    const first = ps[pa], last = ps[pb];
    // (lines put into a list that starts again here go on counting: only its first line starts it)
    const goesOn = (p) => (p.bullet && p.bullet.start != null ? Object.assign({}, p, { bullet: Object.assign({}, p.bullet, { start: undefined }) }) : p);
    if (first.bullet) add = add.map((p, i) => (i && p.bullet === first.bullet ? goesOn(p) : p));
    const head = fullRuns(splitRuns(first.runs, a.o)[0]), tail = fullRuns(splitRuns(last.runs, pb === pa && b.o < a.o ? a.o : b.o)[1]);
    const blank = Object.assign({}, runAt(owner, a) || first.runs[0] || DEFAULT_RUN, { text: '' });
    delete blank.object;
    delete blank.field;
    const fill = (runs) => (runs.length ? runs : [blank]);
    const len = (runs) => runs.reduce((n, r) => n + visLen(r), 0);
    let out, end;
    if (add.length === 1) {
      // (one line, pasted into an empty paragraph: the paragraph takes its look - a bullet, centring)
      const style = !head.length && !tail.length ? styleOf(add[0]) : styleOf(first);
      out = [Object.assign(style, { runs: fill(fullRuns([...head, ...add[0].runs, ...tail])) })];
      end = { p: pa, o: len(head) + len(add[0].runs) };
    } else {
      out = add.map((p) => Object.assign({}, p, { runs: p.runs.slice() }));
      const L = out.length - 1;
      // the first joins what stood before the cursor, the last what stood after (whose
      // paragraph it stays, as in Word)
      if (head.length) out[0] = Object.assign(styleOf(first), { runs: [...head, ...out[0].runs] });
      end = { p: pa + L, o: len(fullRuns(out[L].runs)) };
      // (put in before the line's words, they may have taken its place: it still starts the list)
      const kept = first.bullet && out[0].bullet && out[0].bullet.start === first.bullet.start;
      if (tail.length) out[L] = Object.assign(pa === pb && kept ? goesOn(styleOf(last)) : styleOf(last), { runs: [...out[L].runs, ...tail] });
      // (only one has the large first letter: the first, or the rest when others came before it)
      for (let i = 1; i <= L; i++) if (!(i === L && tail.length) || (pa === pb && out[0].drop)) delete out[i].drop;
      for (const p of out) p.runs = fill(fullRuns(p.runs));
    }
    ps.splice(pa, pb - pa + 1, ...out);
    return end;
  }
  /** Pastes text with its look at the cursor (over the selection), as one step for Undo. Says
   * whether it did: not in linked boxes or on the master page, where plain text is typed in. */
  function pasteFormatted(got, plain) {
    if (!editing || editing.owner._commit || masterMode) return false;
    const m = editMark();
    if (!m || !m.sel) return false;
    commitEdit(); // (what was typed so far is its own step)
    const shape = doc.pages[m.page].shapes[m.i], owner = shape && owners(shape)[m.n];
    if (!owner) return false;
    const add = got.build(runAt(owner, m.sel.a), owner.paras[Math.min(m.sel.a.p, owner.paras.length - 1)]);
    if (!add.length) return false;
    pushUndo(m.page);
    undoStack[undoStack.length - 1].edit = m;
    const end = insertParas(owner, m.sel.a, m.sel.b, add);
    rerender(m.page);
    resumeEdit({ page: m.page, i: m.i, n: m.n, sel: { a: end, b: end } });
    if (got.styled && plain && prefs.pastechip) showPasteChip(plain);
    return true;
  }
  // "Keep text only": shown by the cursor after a paste that brought a look with it
  const pasteChip = { plain: null, timer: 0 };
  function showPasteChip(plain) {
    const c = $('pastechip');
    hideMini();
    pasteChip.plain = plain;
    c.hidden = false;
    const s = window.getSelection();
    let r = s.rangeCount ? s.getRangeAt(0).getClientRects()[0] : null;
    if (!r && editing) r = editing.flow.getBoundingClientRect();
    const w = c.offsetWidth, h = c.offsetHeight;
    const x = r ? r.left + 8 : 100, y = r ? r.bottom + 8 : 100;
    c.style.left = Math.max(6, Math.min(x, window.innerWidth - w - 8)) + 'px';
    c.style.top = (y + h > window.innerHeight - 8 && r ? Math.max(6, r.top - h - 8) : y) + 'px';
    clearTimeout(pasteChip.timer);
    pasteChip.timer = setTimeout(hidePasteChip, 12000);
  }
  function hidePasteChip() {
    clearTimeout(pasteChip.timer);
    pasteChip.plain = null;
    if ($('pastechip')) $('pastechip').hidden = true;
  }
  /** Takes the last paste back and puts its words in without their look. */
  function keepTextOnly() {
    const plain = pasteChip.plain;
    if (busy) { stillBusy(); return false; }
    hidePasteChip();
    if (plain == null || !editing) return false;
    restore(undoStack, redoStack); // (the paste was one step: the cursor and selection come back)
    if (!editing) return false;
    insertPiece(plain);
    return true;
  }

  // ---- text from a file (0.3.81) ---------------------------------------------------------------
  // Insert > Word file, as Publisher's Insert File: the text of a Word document (web/wordfile.js
  // reads it) or a text file goes where the cursor is, at the end of the selected text box, or
  // into a new box. Text too long for its box can go on in linked boxes on new pages.
  const MAX_FLOW = 100;
  const fileAskOpen = () => !$('flowask').hidden;
  let fileMark = null; // where the cursor was when the file was asked for
  let flowFrom = null; // the box whose text is waiting for an answer: { page, shape }
  /** What read() gave as paragraphs, checked like pasted ones; `room` is the width of a line. */
  function fileParas(got, base, para, room) {
    if (got.text) {
      const r = Object.assign({}, DEFAULT_RUN, base);
      for (const k of ['object', 'field', 'link', 'inline']) delete r[k];
      return got.text.map((t) => Object.assign({}, DEFAULT_PARA, styleOf(besidePara(para) || {}), { runs: [safeRun(Object.assign({}, r, { text: t }))] }));
    }
    return got.paras.map((p) => {
      // (a table wider than the box: its columns are drawn in)
      const fit = p.wide > room && room > 0 ? room / p.wide : 1;
      const o = safePara(Object.assign({}, p, { tabs: p.tabs && p.tabs.map((t) => Object.assign({}, t, { pos: t.pos * fit, leader: { dot: '.', hyphen: '-', underscore: '_', heavy: '_', middleDot: '\u00b7' }[t.leader] })) }));
      if (p.style && styleNames().includes(p.style)) o.style = p.style;
      return o;
    });
  }
  const lineRoom = (sh) => { const t = sh.text, m = (t && t.margins) || [0, 0, 0, 0], n = Math.max(1, (t && t.columns) || 1); return (sh.w - m[0] - m[2] - (n - 1) * ((t && t.column_gap) || 0)) / n; };
  const takesFile = (sh) => !!sh && !!sh.text && (sh.kind === 'text' || sh.kind === 'shape') && !sh.wordart;
  /** Puts the text of a file (from OpenPubWord.read) on the page. Says whether it did. */
  function putFile(got, name) {
    if (!doc || busy) return false;
    if (got.error) { showNotes([got.error], 0, true); return false; }
    if (masterMode) { showNotes(['Text from a file goes on a page, not on the master page. Choose Close master page first.'], 8000); return false; }
    if (!(got.text || got.paras).some((p) => (typeof p === 'string' ? p : p.runs.map((r) => r.text).join('')).trim())) {
      showNotes([got.pictures ? 'There is no text in that document, only pictures. Add pictures with Insert > Picture.' : 'There is no text in that file.'], 8000);
      return false;
    }
    // where: the cursor, or the end of the selected box, or a new box
    let place = null, own = false;
    if (editing) {
      const at = caretNow(), linked = !!editing.owner._commit, shape = editing.shape, page = editing.page;
      const mark = linked ? null : editMark();
      commitEdit();
      const sh = mark ? doc.pages[mark.page].shapes[mark.i] : shape;
      const owner = mark ? sh && owners(sh)[mark.n] : liveOwner(page, shape, { _commit: true });
      if (at && owner && owner.paras) place = { page, shape: sh, owner, a: at.a, b: at.b, linked };
    } else if (sel && sel.shapes.length === 1 && takesFile(sel.shape) && !lockedSel()) {
      const chain = chainOf(sel.shape), owner = (chain ? chain[0].shape : sel.shape).text, end = { p: owner.paras.length - 1, o: 1e9 };
      place = { page: sel.page, shape: sel.shape, owner, a: end, b: end, after: !emptyText(owner), whole: !!chain };
      if (!place.after) place.a = { p: 0, o: 0 };
    }
    commitEdit();
    if (!place) {
      own = true;
      const L = layoutOf(current), w = doc.width - L.left - L.right, h = doc.height - L.top - L.bottom;
      const bare = !doc.pages[current].shapes.some((s) => !s.from_master && !s.hidden);
      const p = bare ? { x: L.left, y: L.top } : visibleSpot(Math.min(w, 300), Math.min(h, 200));
      const shape = { kind: 'text', shape_type: 202, seq: nextSeq++, x: p.x, y: p.y, w: bare ? w : Math.min(w, 300), h: Math.max(36, bare ? h : doc.height - L.bottom - p.y), text: newTextBody() };
      pushUndo(current);
      insertShapes(current, [shape]);
      place = { page: current, shape, owner: shape.text, a: { p: 0, o: 0 }, b: { p: 0, o: 0 } };
    } else pushUndo(place.linked || place.whole ? null : place.page);
    const { page, shape, owner } = place;
    let add = fileParas(got, runAt(owner, place.a), owner.paras[Math.min(place.a.p, owner.paras.length - 1)], shape.text ? lineRoom(shape) : 0);
    if (place.after) add = [Object.assign({}, DEFAULT_PARA, { runs: [Object.assign({}, runAt(owner, place.a) || DEFAULT_RUN, { text: '' })] }), ...add];
    // (a paragraph that began in the box before, or goes on in the next, keeps its own settings)
    const cut = place.linked && owner._range, was = cut ? owner.paras.map(styleOf) : [];
    insertParas(owner, place.a, place.b, add);
    if (was.length) {
      const ps = owner.paras, keep = (i, st) => { ps[i] = Object.assign({}, st, { runs: ps[i].runs }); }, top = cut[0].o > 0;
      if (top && place.a.p === 0) keep(0, was[0]);
      if (cut[1] && cut[1].o > 0 && place.b.p >= was.length - 1 && !(ps.length === 1 && top)) keep(ps.length - 1, was[was.length - 1]);
    }
    if (place.linked) commitViews([owner]);
    const pages = storyPagesOf([shape]) || [page];
    for (const i of pages) if (i !== page) redraw(i);
    rerender(page);
    if (own) {
      // (a new box is no taller than its text)
      const end = overflowing(page, shape) ? null : textBottom(page, shape);
      if (end != null) { shape.h = Math.min(shape.h, Math.max(18, Math.ceil(end + shape.text.margins[3] + 2))); rerender(page); }
    }
    goToIfHidden(page);
    select(page, shape);
    updateButtons();
    syncToolbar();
    const say = [`The text of ${name ? '\u201c' + name + '\u201d' : 'the file'} is in.`];
    if (got.pictures) say.push(`${got.pictures === 1 ? 'A picture in it was' : got.pictures + ' pictures in it were'} left out: copy a picture in Word and paste it on the page.`);
    if (got.tables) say.push(`${got.tables === 1 ? 'A table in it came' : got.tables + ' tables in it came'} as lines with tabs. For one with borders, use Insert > Table.`);
    if (got.more) say.push('Only the first part is in: the document is very long.');
    showNotes(say, say.length > 1 ? 0 : 5000);
    // too long for its box (or the last of its linked boxes)?
    const chain = chainOf(shape), last = chain ? chain[chain.length - 1] : { page, shape };
    if (linkable(last.shape) && !last.shape.text.fit && doc.pages[last.page].shapes.includes(last.shape) && spills(last)) {
      flowFrom = last;
      $('flowask').hidden = false;
      $('flowyes').focus();
    }
    return true;
  }
  /** Whether the text runs over the end of a box (drawn or not: its page may be far from view). */
  function spills(f) {
    const s = sheets[f.page];
    if (s && (!s.rendered || !shapeEl(f.page, f.shape))) renderSheet(s, true);
    return overflowing(f.page, f.shape);
  }
  function answerFlow(yes) {
    if (!fileAskOpen()) return;
    $('flowask').hidden = true;
    const f = flowFrom;
    flowFrom = null;
    view.focus();
    if (yes && f) flowOnPages(f);
    else showNotes(["The rest of the text is kept, but doesn't show: the box has a red mark. Make the box bigger, or carry the text on with Text Box > Link to text box."], 9000);
  }
  /** Carries the text of a box on into linked boxes on new pages, as many as it needs. */
  function flowOnPages(from) {
    commitEdit();
    const sides = sidesKept();
    pushUndo(null);
    const src = from.shape.text;
    let chain = chainOf(from.shape);
    if (!chain && (!src.story || countStory(src.story) > 1)) src.story = freshStory();
    let n = chain ? Math.max(...chain.map((c) => c.shape.text.chain || 0)) : (src.chain = 1);
    let at = from.page;
    const box = () => {
      at++;
      doc.pages.splice(at, 0, pageAfter(at - 1));
      const L = layoutOf(at);
      const text = Object.assign({}, src, { story: src.story, chain: ++n, paras: [], valign: 'top' });
      for (const k of ['fit', 'wrap_with']) delete text[k];
      const shape = { kind: 'text', shape_type: 202, seq: nextSeq++, x: L.left, y: L.top, w: doc.width - L.left - L.right, h: doc.height - L.top - L.bottom, text };
      doc.pages[at].shapes.push(shape);
      return { shape, page: at };
    };
    // (the first new box makes the two a chain; then only as many more as are needed)
    const first = box();
    OpenPub.flowOn(doc, src.story, () => (at - from.page < MAX_FLOW ? box() : null));
    const made = at - from.page;
    settleSides(sides);
    afterPages(first.page);
    select(first.page, first.shape);
    const over = made >= MAX_FLOW && spills({ page: at, shape: doc.pages[at].shapes[doc.pages[at].shapes.length - 1] });
    showNotes([`${made} page${made === 1 ? ' was' : 's were'} added for the rest of the text. Undo takes ${made === 1 ? 'it' : 'them'} out again.`, ...(over ? ['There is still more text than that: put the rest in another publication.'] : [])], 8000);
    return made;
  }
  function flowKey(e) {
    const btns = ['flowyes', 'flowno'].map($);
    if (e.key === 'Escape') { e.preventDefault(); answerFlow(false); }
    else if (e.key === 'Tab' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); btns[document.activeElement === btns[0] ? 1 : 0].focus(); }
    else if (e.key !== 'Enter' && e.key !== ' ') e.preventDefault();
  }
  /** A file was chosen: reads it and puts its text in. */
  async function insertFile(file) {
    if (!file || !doc) return false;
    const was = doc, mark = fileMark;
    fileMark = null;
    const got = await OpenPubWord.read(file);
    if (got.paras) {
      const fonts = [...new Set(got.paras.flatMap((p) => p.runs.map((r) => r.font)))].filter(Boolean);
      await Promise.all([OpenPub.prepareFonts(null, fonts), meetFonts(fonts)]);
    }
    if (doc !== was) return false; // (another publication was opened meanwhile)
    // (choosing the file can end the typing: back to where the cursor was)
    if (mark && !editing && !got.error && !masterMode) resumeEdit(mark);
    return putFile(got, String(file.name || '').slice(0, 80));
  }

  // ---- Undo while typing ---------------------------------------------------------------------
  // Typing is recorded for Undo a piece at a time, as in Word: a word, a run of deleting, a new
  // paragraph, something pasted. A piece ends when the kind of change changes, a new word starts
  // or the cursor is moved. Each piece remembers where the cursor was, so Undo and Redo put it
  // back and the typing carries on. (Text in linked boxes and on the master page is still one
  // step for each visit: it shows on several pages, which all change together.)
  const MOVE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];
  const TEXT_END = { a: { p: 1e6, o: 1e9 }, b: { p: 1e6, o: 1e9 } };
  /** Where a text body is on its page, for finding it again after the page's objects have been
   * replaced by copies (Undo does that), with a selection in it. */
  function ownerMark(page, owner, range) {
    const list = (doc.pages[page] || {}).shapes || [];
    for (let i = 0; i < list.length; i++) {
      const n = owners(list[i]).indexOf(owner);
      if (n >= 0) return { page, i, n, sel: range || null };
    }
    return null;
  }
  /** The selection in the text being typed, as { a, b } offsets. */
  function caretNow() {
    const s = window.getSelection();
    if (!editing || !s.rangeCount || !editing.flow.contains(s.anchorNode)) return null;
    const r = s.getRangeAt(0);
    return { a: toOffset(editing.flow, r.startContainer, r.startOffset), b: toOffset(editing.flow, r.endContainer, r.endOffset) };
  }
  /** The mark of the text being typed and its cursor (null for linked boxes). */
  function editMark() {
    if (!editing || editing.owner._commit) return null;
    return ownerMark(editing.page, editing.owner, caretNow());
  }
  /** Starts typing at a mark; says whether it could. */
  function resumeEdit(m) {
    const shape = m && doc.pages[m.page] && doc.pages[m.page].shapes[m.i];
    const owner = shape && owners(shape)[m.n];
    if (!owner) return false;
    goToIfHidden(m.page);
    select(m.page, shape);
    const flow = findFlow(m.page, shape, owner);
    if (!flow) return false;
    startEdit(m.page, shape, flow, null, m.sel || TEXT_END);
    return !!editing;
  }
  function onEditBefore(e) {
    const ed = editing;
    if (!ed || ed.piece || e.isComposing) return;
    const t = e.inputType || '';
    const kind = t === 'insertText' ? 'type' : t.startsWith('delete') ? 'del' : 'other';
    const word = kind === 'type' && /\S/.test(e.data || '');
    // (small text above a word ends where the word ends: what is typed after it has none)
    if (kind === 'type' && e.data && pastGuide()) {
      e.preventDefault();
      nextLook({ guide: null });
      document.execCommand('insertText', false, e.data);
      return;
    }
    // (a new word starts a piece once the piece has a word in it: spaces go with the word before)
    if (ed.changed && (ed.moved || kind === 'other' || kind !== ed.kind || (word && ed.gap && ed.worded))) stepEdit();
    if (!ed.changed) { ed.sel0 = caretNow(); ed.worded = false; }
    if (word) ed.worded = true;
    ed.kind = kind;
    ed.moved = false;
    ed.gap = kind === 'type' && !word;
    // (one Backspace takes the tab or field, not the empty piece of text behind it)
    const held = t === 'deleteContentBackward' && heldBefore();
    if (held) {
      e.preventDefault();
      const s = window.getSelection();
      s.setBaseAndExtent(held.parentNode, [...held.parentNode.childNodes].indexOf(held), s.anchorNode, s.anchorOffset);
      document.execCommand('delete');
    }
  }
  /** Whether the cursor is at the very end of words with small text above them. */
  function pastGuide() {
    const at = lookAtCaret();
    if (!at || !/"guide":\{/.test(at.dataset.r || '')) return false;
    const s = window.getSelection(), r = document.createRange();
    r.selectNodeContents(at);
    r.setStart(s.anchorNode, s.anchorOffset);
    if (plainOf(r.toString())) return false;
    const next = at.nextElementSibling;
    return !(next && next.dataset.r && guideOf(JSON.parse(next.dataset.r)) === guideOf(JSON.parse(at.dataset.r)));
  }
  /** Ends a piece of typing: it becomes a step for Undo, and the typing goes on. */
  function stepEdit() {
    const ed = editing;
    if (!ed || ed.owner._commit || masterMode) return;
    ed.changed = false;
    const paras = readFlow(ed.flow, ed.owner.paras);
    const after = JSON.stringify(paras);
    if (after === ed.read) return;
    ed.owner.paras = JSON.parse(ed.before);
    pushUndo(ed.page);
    undoStack[undoStack.length - 1].edit = ownerMark(ed.page, ed.owner, ed.sel0);
    ed.owner.paras = paras;
    ed.before = ed.read = after;
    ed.wasClean = false;
    ed.sel0 = caretNow();
  }
  /** Puts text in at the cursor as a piece of its own (something pasted, a symbol). */
  function insertPiece(text) {
    const from = editing && caretNow();
    pieceOf(() => {
      document.execCommand('insertText', false, text);
      const to = from && /\n/.test(text) && caretNow();
      if (!to) return;
      // (the lines after the first copy its settings: the list doesn't start again at each, and
      // they have no large first letter)
      const divs = paraDivs(editing.flow), at = Math.min(from.a.p, from.b.p), set = (d) => (d && d.dataset.p ? JSON.parse(d.dataset.p) : {}), own = set(divs[at]);
      const start = own.bullet ? own.bullet.start : null;
      if (start == null && !own.drop) return;
      for (let i = at + 1; i <= to.b.p && i < divs.length; i++) {
        const p = divs[i].dataset.p ? set(divs[i]) : clone(own);
        if (start != null && p.bullet && p.bullet.start === start) delete p.bullet.start;
        if (own.drop && p.drop) { delete p.drop; divs[i].style.paddingTop = ''; }
        divs[i].dataset.p = JSON.stringify(p);
      }
    });
  }
  /** Takes the selected words out, as a step of its own (what was typed just before stays). */
  function deletePiece() { pieceOf(() => document.execCommand('delete')); }
  function pieceOf(change) {
    const ed = editing;
    if (!ed) return;
    if (ed.changed) stepEdit();
    if (!ed.changed) ed.sel0 = caretNow();
    ed.piece = true;
    try { change(); } finally { ed.piece = false; }
    ed.kind = 'piece';
    ed.gap = false;
    ed.moved = false;
    if (editing === ed && staleDrop()) refreshEdit();
  }
  /** Corrects what was just typed, as Publisher's AutoCorrect does (0.4.8; the rules are in
   * options.js, each can be turned off under File > Options). A correction is a step of its own:
   * Undo straight after it gives back what was typed. */
  function autoCorrect(typed) {
    const ed = editing, c = caretNow();
    if (!c || c.a.p !== c.b.p || c.a.o !== c.b.o) return;
    const enter = typed === '\n', p = enter ? c.a.p - 1 : c.a.p;
    if (p < 0 || (enter && c.a.o)) return;
    const div = paraDivs(ed.flow)[p];
    if (!div) return;
    const range = document.createRange();
    range.selectNodeContents(div);
    const end = enter ? null : fromOffset(ed.flow, c.a);
    if (end) range.setEnd(end.node, end.offset);
    const runs = readRuns(range.cloneContents(), DEFAULT_RUN);
    // (a picture, a page number or a tab stop's mark counts as one, as the cursor counts them)
    const text = runs.map((r) => (r.object || r.field ? '\uFFFC' : plainOf(r.text || ''))).join('');
    if (!enter && (text.length !== c.a.o || !text.endsWith(typed))) return;
    const last = runs.filter((r) => !r.object && !r.field && r.text).pop();
    if (!last || OpenPubOptions.isCode(last.font) || SYMBOL.test(last.font || '')) return;
    const tag = OpenPub.langTag(last.lang) || 'en-GB', before = enter ? text : text.slice(0, -1);
    const put = (at, len, words, step) => {
      const was = text.substr(at, len);
      let i = 0, j = 0;
      while (i < was.length && i < words.length && was[i] === words[i]) i++;
      while (j < was.length - i && j < words.length - i && was[was.length - 1 - j] === words[words.length - 1 - j]) j++;
      const a = fromOffset(ed.flow, { p, o: at + i }), b = fromOffset(ed.flow, { p, o: at + was.length - j });
      if (!a || !b) return;
      const kept = [ed.kind, ed.gap, ed.worded];
      if (step) { stepEdit(); ed.sel0 = c; }
      const s = window.getSelection();
      s.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
      const fresh = words.slice(i, words.length - j);
      ed.piece = true;
      try { document.execCommand(fresh ? 'insertText' : 'delete', false, fresh); } finally { ed.piece = false; }
      if (step) { ed.kind = 'piece'; ed.gap = false; ed.moved = false; } else [ed.kind, ed.gap, ed.worded] = kept;
      const to = fromOffset(ed.flow, enter ? c.a : { p, o: c.a.o + words.length - was.length });
      if (to) s.collapse(to.node, to.offset);
    };
    if (prefs.quotes && (typed === '"' || typed === "'")) {
      const q = OpenPubOptions.quote(before, typed, tag);
      // (an apostrophe isn't worth a step of its own)
      if (q !== typed) put(before.length, 1, q, typed === '"');
      return;
    }
    const fix = before.includes('\uFFFC') && /\uFFFC\S*$/.test(before) ? null : OpenPubOptions.correct(before, typed, prefs, tag, !tableOfOwner(ed.shape, ed.owner));
    if (fix) put(fix.at, fix.len, fix.text, true);
  }
  /** Redraws the text being typed and carries on typing where the cursor was (or at `at`). */
  function refreshEdit(at) {
    const m = editMark();
    if (!m) return;
    commitEdit();
    if (at) m.sel = at;
    resumeEdit(m);
  }
  /** A tab at the cursor. The text is drawn again straight away so the tab lands on its stop. */
  function typeTab() {
    insertPiece('\t');
    refreshEdit();
  }

  /** The table (among a shape and its members) that has this cell. */
  function tableOfOwner(shape, owner) {
    if (!shape || !owner) return null;
    if (shape.table && shape.table.cells.includes(owner)) return shape;
    for (const c of shape.children || []) {
      const t = tableOfOwner(c, owner);
      if (t) return t;
    }
    return null;
  }
  /** Tab in a table: on to the next cell (back for -1) with its words selected, as in Word. Tab
   * in the last cell adds a row. */
  function nextCell(sh, dir) {
    const ed = editing, page = ed.page, top = ed.shape, t = sh.table;
    const inOrder = () => t.cells.slice().sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0);
    const at = inOrder().indexOf(ed.owner) + dir;
    if (at < 0) return;
    commitEdit();
    let cell = inOrder()[at];
    if (!cell) {
      if (top !== sh) return; // (a table inside a group: no row is added)
      const last = t.rows.length - 1;
      select(page, sh);
      const end = cellAt(t, last, 0);
      if (!end) return;
      setCells(page, sh, end);
      insertRows(true);
      cell = cellAt(t, last + 1, 0);
      if (!cell) return;
    }
    const flow = findFlow(page, top, cell);
    if (flow) startEdit(page, top, flow, null, { a: { p: 0, o: 0 }, b: { p: 1e6, o: 1e9 } });
  }

  function commitEdit() {
    if (!editing) return;
    const ed = editing;
    // (formatting ends the typing and takes it up again: the Mini Toolbar only goes if it doesn't)
    if (!mini.el.hidden) setTimeout(() => { if (!editing && !miniBusy()) hideMini(); }, 0);
    editing = null;
    ed.flow.removeEventListener('beforeinput', onEditBefore);
    ed.flow.removeEventListener('mousedown', onEditMouse);
    ed.flow.removeEventListener('mouseup', onEditUp);
    ed.flow.removeEventListener('blur', onEditBlur);
    ed.flow.removeEventListener('keydown', onEditKey);
    ed.flow.removeEventListener('paste', onEditPaste);
    ed.flow.removeEventListener('input', onEditInput);
    ed.flow.removeEventListener('copy', onEditCopy);
    ed.flow.removeEventListener('cut', onEditCopy);
    ed.flow.contentEditable = 'false';
    const paras = readFlow(ed.flow, ed.owner.paras);
    const after = JSON.stringify(paras);
    // (the text of linked boxes on other pages changes too)
    const many = ed.owner._commit ? storyPagesOf([ed.shape]) : null;
    if (after !== ed.read) {
      // record the page as it was before typing started
      ed.owner.paras = JSON.parse(ed.before);
      if (many) pushUndo(); else pushUndo(ed.page);
      if (!many && !masterMode) undoStack[undoStack.length - 1].edit = ownerMark(ed.page, ed.owner, ed.sel0);
      ed.owner.paras = paras;
    } else if (ed.wasClean) {
      setDirty(false); // typed and taken out again
    }
    if (many) many.forEach(rerender); else rerender(ed.page);
  }

  // ---- formatting --------------------------------------------------------------------------

  /** Everything in a shape that holds paragraphs (text bodies and table cells). */
  function owners(shape) {
    const out = [];
    const walk = (s) => {
      if (s.text) out.push(s.text);
      if (s.table) for (const c of s.table.cells) out.push(c);
      for (const c of s.children || []) walk(c);
    };
    walk(shape);
    return out;
  }
  /** What formatting applies to when no text is selected: the selected cells, or the selected shapes. */
  function targetOwners() {
    if (!sel) return [];
    if (cellSel && cellSel.shape === sel.shape) return rangeCells(cellSel);
    const out = [];
    for (const s of sel.shapes) {
      const f = s.text && chainFlow(sel.page, s);
      out.push(...owners(s).map((o) => (f && o === s.text ? f.opOwner : o)));
    }
    return out;
  }

  // what the text buttons show, and so compare: of a run, and (as "p.align"...) of a paragraph
  const RUN_KEYS = ['font', 'size', 'bold', 'italic', 'underline', 'underline_style', 'strike', 'script', 'color', 'caps', 'effect', 'tracking', 'highlight', 'letters', 'lang'];
  const PARA_KEYS = ['align', 'left', 'right', 'first', 'before', 'after', 'spacing', 'spacing_exact'];
  /** What isn't the same all through the words that are selected (0.4.15): Publisher leaves the
   * font and the size empty then, and the first press of Bold makes all of it bold. */
  function differing() {
    const out = new Set();
    let r0 = null, p0 = null, any = false;
    const val = (r, k) => (k === 'lang' ? r.lang || 0x809 : r[k] || 0);
    const kind = (b) => (!b ? '' : b.number != null ? 'n' + b.number : 'b' + b.text);
    const one = (p, a, b, line) => {
      let pos = 0, seen = false;
      p = wholePara(p);
      for (const r of p.runs) {
        const n = visLen(r), here = Math.min(b, pos + n) > Math.max(a, pos);
        pos += n;
        if (r.object || !here) continue;
        seen = true;
        if (!r0) r0 = r; else for (const k of RUN_KEYS) if (val(r, k) !== val(r0, k)) out.add(k);
      }
      if (!seen) return; // (an empty line doesn't count)
      any = true;
      if (!p0) { p0 = p; out.para = p; out.run = r0; out.line = line; return; }
      for (const k of PARA_KEYS) if ((p[k] || 0) !== (p0[k] || 0)) out.add('p.' + k);
      if (kind(p.bullet) !== kind(p0.bullet)) out.add('p.bullet');
      if (((p.bullet && p.bullet.size) || 0) !== ((p0.bullet && p0.bullet.size) || 0)) out.add('p.bsize');
    };
    if (textSel) {
      if (noRange(textSel)) return out;
      const ps = editing ? readFlow(editing.flow, editing.owner.paras) : textSel.owner.paras, { a, b } = textSel;
      for (let i = a.p; i <= Math.min(b.p, ps.length - 1); i++) one(ps[i], i === a.p ? a.o : 0, i === b.p ? b.o : 1e9, i);
    } else for (const o of targetOwners()) for (const p of o.paras) { one(p, 0, 1e9); if (out.para && !out.lead) out.lead = p; }
    let w0 = any ? r0 : null;
    for (const s of lettering()) {
      const w = s.wordart;
      if (w0) for (const k of ['font', 'bold', 'italic']) if (val(w, k) !== val(w0, k)) out.add(k);
      if (any) out.add('size');
      w0 = w0 || w;
    }
    return out;
  }

  /** The WordArt that is selected: the text buttons can give it a font, bold and italic (0.4.12). */
  const lettering = () => (sel && !textSel && !cellSel ? leaves(sel.shapes).filter((s) => s.wordart) : []);

  function applyRuns(para, s, e, fn) {
    const out = [];
    let pos = 0;
    for (const r of para.runs) {
      const len = visLen(r);
      const a = Math.max(s, pos), b = Math.min(e, pos + len);
      if (b <= a) {
        // an empty paragraph still takes the formatting so typing into it uses it
        if (!r.object && !r.field && len === 0 && s <= pos && e >= pos) fn(r);
        out.push(r);
      } else if (r.object) {
        out.push(r);
      } else if (r.field) {
        // (a field - a page number - is formatted whole)
        const f = Object.assign({}, r);
        fn(f);
        out.push(f);
      } else {
        const ia = textIndex(r.text, a - pos), ib = textIndex(r.text, b - pos);
        if (ia > 0) out.push(Object.assign({}, r, { text: r.text.slice(0, ia) }));
        const mid = Object.assign({}, r, { text: r.text.slice(ia, ib) });
        fn(mid);
        out.push(mid);
        if (ib < r.text.length) out.push(Object.assign({}, r, { text: r.text.slice(ib) }));
      }
      pos += len;
    }
    para.runs = out;
  }

  /**
   * Applies formatting to the text selection, or to all the text of the selected cells/shapes.
   * Character formatting: { bold: true | 'toggle', size: 12, ... }. Paragraph formatting:
   * { align: 'center' } or { para: (para, index, list, first) => ... }.
   */
  function format(change) {
    if (!doc) return;
    let resume = null, word = null;
    const looks = !change.para && !('align' in change) && !change.wholeParas && !('lang' in change);
    if (looks && textSel && !editing && typingAway === textSel && noRange(textSel)) {
      if (pickLeft) { syncToolbar(); return; } // (the box was left by clicking somewhere else)
      resumeTyping();
    }
    if (looks && editing) {
      captureSelection();
      if (change.recase && textSel && noRange(textSel)) {
        // (the word the cursor is in or beside; its sentence for Sentence case)
        const para = readFlow(editing.flow, editing.owner.paras)[textSel.a.p];
        word = para ? OpenPubCase.around(paraText(para), textSel.a.o, change.recase) : null;
        if (!word) { showNotes(['Click in a word, or select some words, and then choose the capitals.'], 6000); return; }
      } else if (textSel && noRange(textSel)) {
        // only a cursor, nothing selected: as in Publisher, the word it is in takes the look, or
        // else what is typed next does (0.3.87; before, the whole box did)
        const para = readFlow(editing.flow, editing.owner.paras)[textSel.a.p], t = para ? paraText(para) : '', o = textSel.a.o;
        const L = /[\p{L}\p{N}'\u2019]/u;
        if (o > 0 && o < t.length && L.test(t[o - 1]) && L.test(t[o])) {
          let a = o, b = o;
          while (a > 0 && L.test(t[a - 1])) a--;
          while (b < t.length && L.test(t[b])) b++;
          word = [a, b];
        } else if (!t) word = [0, 0]; // (an empty paragraph keeps the look)
        else { nextLook(change); return; }
      }
    }
    if (editing) {
      captureSelection();
      resume = { page: editing.page, shape: editing.shape, owner: editing.owner, sel: textSel && { a: textSel.a, b: textSel.b } };
      commitEdit();
    }
    if (textSel) textSel.owner = liveOwner(textSel.page, textSel.shape, textSel.owner);
    if (word && textSel) textSel = Object.assign({}, textSel, { a: { p: textSel.a.p, o: word[0] }, b: { p: textSel.a.p, o: word[1] } });
    const target = textSel || (sel && { page: sel.page });
    if (!target) return;
    const paraFn = change.para || ('align' in change ? (p) => { p.align = change.align; } : null);
    const whole = !!change.wholeParas;
    const runKeys = Object.keys(change).filter((key) => key !== 'para' && key !== 'align' && key !== 'wholeParas' && key !== 'recase');
    const art = lettering().filter(() => change.recase || ['font', 'bold', 'italic'].some((key) => key in change));
    if (!textSel && !art.length && !targetOwners().length) { syncToolbar(); return; } // (no words: nothing to change)
    const many = storyPagesOf(textSel ? [textSel.shape] : sel.shapes);
    if (many) pushUndo(); else pushUndo(target.page);
    const touched = [];
    const ranged = textSel && (textSel.a.p !== textSel.b.p || textSel.a.o !== textSel.b.o);
    const toggleState = Object.assign({}, currentStyle()), mixed = differing();
    for (const key of runKeys) if (mixed.has(key)) toggleState[key] = false; // (some of it isn't: all of it is made so)
    // (a bullet with a size of its own grows with the words of its line; not one that has just
    // come with a style or a copied look, which has the size it should)
    const grow = 'size' in change ? (p, whole) => {
      const r = p.bullet && p.bullet.size && whole ? p.runs.find((x) => !x.object) : null, was = r && r.size;
      return () => { const now = p.runs.find((x) => !x.object); if (was && now && now.size !== was) p.bullet = Object.assign({}, p.bullet, { size: Math.max(1, Math.min(999, Math.round(p.bullet.size * now.size / was * 2) / 2)) }); };
    } : null;
    const apply = (r) => {
      for (const key of runKeys) r[key] = change[key] === 'toggle' ? !toggleState[key] : typeof change[key] === 'function' ? change[key](r[key], r) : change[key];
    };
    if (textSel && (ranged || paraFn || word)) {
      const ps = textSel.owner.paras;
      touched.push(textSel.owner);
      // (a whole paragraph selected, as three clicks do it, ends at the start of the next one:
      // that one isn't meant - but an empty last line is, or Ctrl+A would leave it as it was)
      const end = Math.min(textSel.b.p, ps.length - 1);
      const last = end - (textSel.b.p > textSel.a.p && textSel.b.o === 0 && (end < ps.length - 1 || !!paraText(ps[end])) ? 1 : 0);
      // (the first line with words selected: not one the selection only touches the end of)
      const lead = mixed.line != null ? mixed.line : textSel.a.p;
      for (let p = textSel.a.p; p <= last; p++) {
        if (paraFn) uncut(ps[p]);
        const dot = ps[p].bullet;
        if (paraFn) paraFn(ps[p], p, ps, p === lead);
        const from = whole || p !== textSel.a.p ? 0 : textSel.a.o, to = whole || p !== textSel.b.p ? 1e9 : textSel.b.o;
        const after = grow && ps[p].bullet === dot && grow(ps[p], from === 0 && to >= paraText(ps[p]).length);
        if (runKeys.length) applyRuns(ps[p], from, to, apply);
        if (after) after();
        if (change.recase) recase(ps[p], p !== textSel.a.p ? 0 : textSel.a.o, p !== textSel.b.p ? 1e9 : textSel.b.o, change.recase);
      }
    } else {
      const list = textSel ? [textSel.owner] : targetOwners();
      touched.push(...list);
      list.forEach((o, n) => o.paras.forEach((p, i) => {
        if (paraFn) uncut(p);
        const dot = p.bullet;
        if (paraFn) paraFn(p, i, o.paras, mixed.lead ? p === mixed.lead : n === 0 && i === 0);
        const after = grow && p.bullet === dot && grow(p, true);
        if (runKeys.length) applyRuns(p, 0, 1e9, apply);
        if (after) after();
        if (change.recase) recase(p, 0, 1e9, change.recase);
      }));
      const lead = list.length ? toggleState : art.length ? Object.assign({}, art[0].wordart) : {};
      for (const key of ['bold', 'italic']) if (mixed.has(key)) lead[key] = false;
      for (const s of art) {
        const w = s.wordart;
        if (change.recase) w.text = OpenPubCase.change(String(w.text || ''), 0, 1e9, change.recase);
        if (change.font) w.font = change.font;
        for (const key of ['bold', 'italic']) if (key in change) { if (change[key] === 'toggle' ? !lead[key] : change[key]) w[key] = true; else delete w[key]; }
      }
    }
    commitViews(touched);
    if (many) many.forEach(rerender); else rerender(target.page);
    if (resume) {
      const flow = findFlow(resume.page, resume.shape, resume.owner) || (resume.owner._commit && chainFlow(resume.page, resume.shape));
      if (flow) startEdit(resume.page, resume.shape, flow, null, resume.sel);
    }
    syncToolbar();
  }

  /** Capitals or small letters for the text of a paragraph from character a to b. */
  function recase(p, a, b, kind) {
    const raw = p.runs.map((r) => (r.object || r.field ? '\uFFFC' : r.text));
    const flat = raw.join(''), out = OpenPubCase.change(flat, textIndex(flat, a), b >= 1e9 ? flat.length : textIndex(flat, b), kind);
    let at = 0;
    p.runs.forEach((r, i) => {
      if (!r.object && !r.field) r.text = out.substr(at, raw[i].length);
      at += raw[i].length;
    });
    // (text shown in capitals by its look would stay in capitals)
    if (kind !== 'upper') applyRuns(p, a, b, (r) => { if (r.caps === 2) delete r.caps; });
  }
  function changeCase(kind) {
    if (doc && !busy && (sel || textSel)) format({ recase: kind });
  }
  /** Shift+F3: small letters, Each Word, CAPITALS and round again, going by the first words. */
  function cycleCase() {
    if (!doc || busy || (!sel && !textSel)) return;
    let t = '';
    if (editing) {
      captureSelection();
      const ps = readFlow(editing.flow, editing.owner.paras), s = textSel;
      if (!s || !ps[s.a.p]) return;
      const line = paraText(ps[s.a.p]), w = noRange(s) ? OpenPubCase.around(line, s.a.o, 'word') : [s.a.o, s.a.p === s.b.p ? s.b.o : line.length];
      t = w ? line.slice(w[0], w[1]) : '';
    } else t = targetOwners().map((o) => o.paras.map(paraText).join(' ')).concat(sel ? leaves(sel.shapes).map((s) => (s.wordart ? String(s.wordart.text || '') : '')) : []).join(' ');
    changeCase(OpenPubCase.next(t));
  }

  // ---- text effects (0.4.3) ----------------------------------------------------------------
  // Home > Text effects: small capitals, outline, shadow..., letter spacing, and the shapes the
  // font itself has: joined letters, number styles and stylistic sets, shown in the font.
  const LETTER_KINDS = { joined: /^(-liga|dlig|hlig|-calt)$/, numbers: /^[lopt]num$/, set: /^(ss\d\d|swsh|salt)$/ };
  /** The letter shapes of one kind changed to `list`; the other kinds stay. */
  function setLetters(kind, list) {
    format({ letters: (v) => OpenPub.lettersOf(OpenPub.lettersOf(v).filter((k) => !LETTER_KINDS[kind].test(k)).concat(list).join(',')).join(',') || null });
  }
  function textEffect(what) {
    const st = currentStyle() || {}, n = +what.slice(-1), mixed = differing();
    if (what.startsWith('caps')) format({ caps: st.caps === n && !mixed.has('caps') ? 0 : n });
    else format({ effect: st.effect === n && !mixed.has('effect') ? 0 : n });
  }
  function fillTextFx() {
    const st = currentStyle(), mixed = differing();
    if (!st) return;
    for (const b of document.querySelectorAll('#textfxpop [data-tfx]')) {
      const n = +b.dataset.tfx.slice(-1), k = b.dataset.tfx.startsWith('caps') ? 'caps' : 'effect';
      b.setAttribute('aria-pressed', String(st[k] === n && !mixed.has(k)));
    }
    const track = st.tracking && st.tracking !== 1 ? st.tracking : 0;
    if (document.activeElement !== $('trackpct')) $('trackpct').value = mixed.has('tracking') ? '' : String(Math.round((track || 1) * 1000) / 10);
    for (const b of document.querySelectorAll('#textfxpop [data-track]')) b.setAttribute('aria-pressed', String(!mixed.has('tracking') && Math.abs(+b.dataset.track - track) < 0.01));
    const box = $('tfshapes'), font = doc.fonts && doc.fonts[st.font], feat = (font && font.feat) || [], on = OpenPub.lettersOf(st.letters);
    box.textContent = '';
    $('tfshapesq').textContent = 'Letter shapes in ' + st.font;
    const has = (k) => feat.includes(k);
    const group = (kind, cols, label, choices) => {
      const g = document.createElement('div'), now = on.filter((k) => LETTER_KINDS[kind].test(k)).join(',');
      g.className = 'tfgrid ' + cols;
      g.setAttribute('role', 'group');
      g.setAttribute('aria-label', label);
      for (const [list, title, words] of choices) {
        const b = document.createElement('button'), t = document.createElement('span');
        b.dataset.letters = kind + ':' + list.join(',');
        b.title = title;
        b.setAttribute('aria-label', `${label}: ${title}`);
        b.setAttribute('aria-pressed', String(!mixed.has('letters') && now === list.join(',')));
        t.textContent = words;
        t.style.fontFamily = `"${st.font.replace(/["\\]/g, '')}"`;
        t.style.fontFeatureSettings = OpenPub.featureCss(list.join(','));
        b.appendChild(t);
        b.addEventListener('click', () => { closeMenus(); setLetters(kind, list); });
        g.appendChild(b);
      }
      box.appendChild(g);
    };
    if (has('-liga') || has('dlig') || has('hlig')) {
      const extra = ['dlig', 'hlig'].filter(has);
      group('joined', 'three', 'Joined letters', [[[], 'As usual', 'first Th'], [['-liga'], 'None joined', 'first Th']].concat(extra.length ? [[extra, 'All that can be', 'first Th']] : []));
    }
    if (has('onum') || has('lnum') || has('pnum') || has('tnum')) {
      const all = [[[], 'As usual'], [['lnum'], 'All one height'], [['onum'], 'Old style: some hang below the line'], [['tnum'], 'All one width, for columns of numbers'], [['pnum'], 'Each its own width']];
      group('numbers', 'three', 'Numbers', all.filter(([l]) => !l.length || has(l[0])).map(([l, t]) => [l, t, '1723469']));
    }
    const sets = feat.filter((k) => /^ss\d\d$/.test(k));
    if (sets.length) {
      const words = sampleWords() || 'Sample';
      group('set', 'two', 'Stylistic set', [[[], 'None', words]].concat(sets.map((k) => [[k], 'Set ' + +k.slice(2), words])));
    }
    if (!box.firstChild) {
      const p = document.createElement('p');
      p.textContent = 'This font has no extra shapes. Try Gabriola, Calibri or Constantia.';
      box.appendChild(p);
    }
  }
  /** A few of the words the look is for, to show a choice on. */
  function sampleWords() {
    const o = textSel ? textSel.owner : targetOwners()[0];
    const p = o && o.paras[textSel ? Math.min(textSel.a.p, o.paras.length - 1) : 0];
    const t = p ? paraText(p).slice(textSel && !noRange(textSel) ? textSel.a.o : 0).replace(/[^\p{L}\p{N} ',.!?-]/gu, '').trim() : '';
    return t.length > 13 ? (t.slice(0, 13).replace(/\s+\S*$/, '') || t.slice(0, 13)) : t;
  }

  /** A box that asks for something: Tab stays in it, Esc leaves it, Enter is its main button. */
  function askBoxKey(id, answer, e) {
    const stops = [...$(id).querySelectorAll('input, select, button')].filter((b) => b.offsetParent && !b.disabled);
    if (e.key === 'Escape') { e.preventDefault(); answer('cancel'); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'SELECT') { e.preventDefault(); answer('ok'); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const at = stops.indexOf(document.activeElement);
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else if ((e.ctrlKey || e.metaKey) && !['a', 'c', 'v', 'x', 'z', 'y'].includes(e.key.toLowerCase())) e.preventDefault();
  }
  /** Leaves the text for such a box: where the cursor was, to go back to. */
  function leaveText() {
    let resume = null;
    if (editing) {
      captureSelection();
      resume = editMark();
      commitEdit();
    }
    const at = textSel && { owner: liveOwner(textSel.page, textSel.shape, textSel.owner), shape: textSel.shape, page: textSel.page, a: textSel.a, b: textSel.b };
    closeMenus();
    hideCtx();
    return { resume, at };
  }
  function backToText(f) {
    if (f.resume) resumeEdit(f.resume);
    else view.focus();
  }

  // ---- small text above a word (0.4.3): Publisher's phonetic guide ----------------------------
  let guideFor = null;
  const guideAskOpen = () => !$('guideask').hidden;
  function guideCommand() {
    if (!doc || busy) return;
    const f = leaveText(), t = f.at;
    let range = null, was = null, run = null;
    const p = t && t.a.p === t.b.p ? t.owner.paras[t.a.p] : null;
    if (p) {
      const text = paraText(p), ranged = t.b.o > t.a.o;
      let at = 0;
      const spots = p.runs.map((r) => { const a = at; at += visLen(r); return { r, a, b: at }; });
      const here = spots.find((s) => s.b > t.a.o && s.a <= t.a.o && s.r.guide) || (!ranged && spots.find((s) => s.b === t.a.o && s.r.guide));
      if (here && (!ranged || t.b.o <= here.b)) {
        // (all the words under the same text)
        const key = guideOf(here.r), i = spots.indexOf(here);
        let i0 = i, i1 = i;
        while (i0 > 0 && guideOf(spots[i0 - 1].r) === key) i0--;
        while (i1 + 1 < spots.length && guideOf(spots[i1 + 1].r) === key) i1++;
        range = [spots[i0].a, spots[i1].b];
        was = here.r.guide;
      } else if (ranged) {
        let a = t.a.o, b = t.b.o;
        while (b > a && /\s/.test(text[b - 1])) b--;
        while (a < b && /\s/.test(text[a])) a++;
        if (b > a) range = [a, b];
      } else range = OpenPubCase.around(text, t.a.o, 'word');
      const first = range && spots.find((s) => s.b > range[0] && !s.r.object);
      run = first && first.r;
    }
    if (!range || !run || range[1] <= range[0]) {
      showNotes(['Click in a word, or select a few words on one line, and then choose the small text to go above.'], 7000);
      backToText(f);
      return;
    }
    guideFor = Object.assign(f, { range, was, run });
    $('guidetext').value = was ? was.text : '';
    $('guidesize').value = fmtPt(was ? was.size : Math.max(5, Math.round(run.size) / 2));
    $('guidedel').hidden = !was;
    $('guideask').hidden = false;
    $('guidetext').focus();
    $('guidetext').select();
  }
  function answerGuide(what) {
    const f = guideFor;
    if (!f) return;
    const text = $('guidetext').value.replace(/\s+/g, ' ').trim(), size = parseLen($('guidesize').value, 'pt');
    if (what === 'ok' && !text && !f.was) { $('guidetext').focus(); return; }
    if (what === 'ok' && !(size >= 1 && size <= 200)) { $('guidesize').focus(); $('guidesize').select(); return; }
    guideFor = null;
    $('guideask').hidden = true;
    if (what !== 'cancel') {
      const t = f.at, guide = what === 'ok' && text ? safeGuide(Object.assign({ font: f.run.font, raise: 0, align: 0 }, f.was || {}, { text, size })) : null;
      textSel = { owner: liveOwner(t.page, t.shape, t.owner), shape: t.shape, page: t.page, a: { p: t.a.p, o: f.range[0] }, b: { p: t.a.p, o: f.range[1] } };
      format({ guide });
      if (f.resume) f.resume.sel = { a: { p: t.a.p, o: f.range[1] }, b: { p: t.a.p, o: f.range[1] } };
    }
    backToText(f);
  }

  // ---- tab stops (0.4.3) -----------------------------------------------------------------------
  let tabsFor = null;
  const tabAskOpen = () => !$('tabask').hidden;
  const TAB_ALIGNS = [['left', 'Text starts here'], ['center', 'Text centred here'], ['right', 'Text ends here'], ['decimal', 'Decimal points line up here']];
  const TAB_LEADERS = [['', 'Nothing before it'], ['.', 'Dots ......'], ['-', 'Dashes ------'], ['_', 'Line ______'], ['\u00b7', 'Raised dots \u00b7\u00b7\u00b7\u00b7\u00b7']];
  function tabRow(t) {
    const row = document.createElement('div');
    row.className = 'tabrow';
    const pos = document.createElement('input');
    pos.type = 'text';
    pos.inputMode = 'decimal';
    pos.autocomplete = 'off';
    pos.value = t && t.pos != null ? fmtLen(t.pos) : '';
    const list = (choices, value, name) => {
      const s = document.createElement('select');
      for (const [v, words] of choices) s.appendChild(new Option(words, v));
      s.value = value;
      s.dataset.name = name;
      return s;
    };
    const align = list(TAB_ALIGNS, (t && t.align) || 'left', 'What happens there'), lead = list(TAB_LEADERS, (t && t.leader) || '', 'What fills the gap');
    const del = document.createElement('button');
    del.textContent = '\u00d7';
    del.title = 'Take this stop away';
    del.addEventListener('click', () => { const next = row.nextElementSibling || row.previousElementSibling; row.remove(); nameTabRows(); (next ? next.querySelector('input') : $('tabadd')).focus(); });
    row.append(pos, prefs.unit, align, lead, del);
    row.opWas = t ? { shown: pos.value, pos: t.pos } : null;
    $('tabrows').appendChild(row);
    nameTabRows();
    return pos;
  }
  function nameTabRows() {
    [...$('tabrows').children].forEach((row, i) => {
      const [pos, align, lead, del] = row.querySelectorAll('input, select, button');
      pos.setAttribute('aria-label', `Stop ${i + 1}: how far from the left, in ${OpenPubOptions.UNITS[prefs.unit].name}`);
      align.setAttribute('aria-label', `Stop ${i + 1}: what happens there`);
      lead.setAttribute('aria-label', `Stop ${i + 1}: what fills the gap before it`);
      del.setAttribute('aria-label', `Take stop ${i + 1} away`);
    });
  }
  function tabsCommand() {
    if (!doc || busy || (!sel && !textSel)) return;
    const st = currentStyle();
    if (!st) return;
    const f = leaveText(), page = f.at ? f.at.page : sel.page, shape = f.at ? f.at.shape : single();
    const owner = f.at ? f.at.owner : targetOwners()[0], flow = shape && owner && findFlow(page, shape, owner);
    const wide = flow ? (flow.opCols ? flow.opCols.w : Math.floor(parseFloat(getComputedStyle(flow).width) * 72 / 96 * 20) / 20) - (st.para.right || 0) : 0;
    tabsFor = Object.assign(f, { wide });
    $('tabrows').textContent = '';
    $('tabsay').textContent = '';
    for (const t of st.para.tabs || []) tabRow(t);
    if (!$('tabrows').children.length) tabRow(null);
    $('tabd').textContent = 'Press Tab in the text to jump to the next stop. ' + (wide > 0 ? `The text here is ${fmtLen(wide, true)} ${prefs.unit} wide.` : 'Stops are measured from the left of the text.');
    $('tabedge').disabled = !(wide > 0);
    $('tabask').hidden = false;
    const first = $('tabrows').querySelector('input');
    first.focus();
    first.select();
  }
  function answerTabs(what) {
    const f = tabsFor;
    if (!f) return;
    const tabs = [];
    if (what === 'ok') {
      for (const row of $('tabrows').children) {
        const [pos, align, lead] = row.querySelectorAll('input, select');
        if (!pos.value.trim()) continue;
        const v = row.opWas && row.opWas.shown === pos.value ? row.opWas.pos : parseLen(pos.value);
        if (!(v > 0 && v <= 1600)) {
          $('tabsay').textContent = `How far from the left is a number of ${OpenPubOptions.UNITS[prefs.unit].name}, such as ${{ cm: '5 or 12.5', mm: '50 or 125', in: '2 or 4.5', pt: '144 or 350' }[prefs.unit]}.`;
          pos.focus();
          pos.select();
          return;
        }
        if (!tabs.some((t) => Math.abs(t.pos - v) < 0.05)) tabs.push(Object.assign({ pos: v, align: align.value }, lead.value ? { leader: lead.value } : {}));
      }
      tabs.sort((a, b) => a.pos - b.pos);
    }
    tabsFor = null;
    $('tabask').hidden = true;
    if (what === 'ok') {
      if (f.at) textSel = Object.assign({}, f.at, { owner: liveOwner(f.at.page, f.at.shape, f.at.owner) });
      format({ para: (p) => { if (tabs.length) p.tabs = tabs.map((t) => Object.assign({}, t)); else delete p.tabs; } });
    }
    backToText(f);
  }

  // ---- another month for a calendar on the page (0.3.88) -------------------------------------------
  // web/calendar.js knows a calendar by what it says: OpenPub's own and Publisher's.
  function calendarHere(shape, page) {
    const s = shape || single(), at = page == null ? sel && sel.page : page;
    if (!s || at == null || !doc.pages[at] || !inMode(s) || s.locked) return null;
    return OpenPubCalendar.read(doc.pages[at].shapes.filter((x) => inMode(x) && !x.hidden), s);
  }
  /** The calendar to change: the selected one, or else the first on this page. */
  function anyCalendar() {
    const c = sel && calendarHere();
    if (c) return { page: sel.page, shape: sel.shape };
    for (const s of doc.pages[current].shapes) if (inMode(s) && !s.hidden && (s.kind === 'table' || s.kind === 'group' || s.kind === 'text') && calendarHere(s, current)) return { page: current, shape: s };
    return null;
  }
  function changeCalendar(o) {
    commitEdit();
    const { page, shape } = sel || {}, cal = calendarHere();
    if (!cal) return false;
    const n = o.step ? cal.year * 12 + cal.month + o.step * (cal.yearOnly ? 12 : 1) : 0;
    const want = o.step ? { year: Math.floor(n / 12), month: n % 12 } : o;
    if (n && (want.year < 1900 || want.year > 2200)) return false;
    pushUndo(page);
    const { notes } = OpenPubCalendar.change(cal, want);
    for (const b of cal.blocks) if (b.kind === 'table') fitTable(b.shape);
    cellSel = null;
    textSel = null;
    rerender(page);
    select(page, shape);
    const now = calendarHere(), T = now && now.cy ? OpenPubParts.CY : OpenPubParts.EN;
    if (now) announce(now.yearOnly ? String(now.year) : T.months[now.month] + ' ' + now.year);
    if (notes.length) showNotes([`What was typed in the days went with them (${notes.length} ${notes.length > 1 ? 'days' : 'day'}). Undo (Ctrl+Z) brings it back.`], 9000);
    else if (!cal.named) showNotes(['The days are changed. The month\u2019s name wasn\u2019t found on this page: please change it by hand.'], 9000);
    return true;
  }
  const calAskOpen = () => !$('calask').hidden;
  function calAsk() {
    if (!doc || busy) return;
    commitEdit();
    const at = anyCalendar();
    if (!at) return;
    select(at.page, at.shape);
    const cal = calendarHere();
    const names = () => { const v = $('cam').value; $('cam').textContent = ''; (+$('cal').value ? OpenPubParts.CY : OpenPubParts.EN).months.forEach((m, i) => { const o = mk('option', '', m); o.value = String(i); $('cam').appendChild(o); }); $('cam').value = v || '0'; };
    $('cal').value = cal.cy ? '1' : '0';
    names();
    $('cal').onchange = names;
    $('cam').value = String(cal.month);
    $('cam').disabled = cal.yearOnly;
    $('cay').value = String(cal.year);
    $('cas').value = cal.sunday ? '1' : '0';
    $('calq').textContent = cal.yearOnly ? 'Change the year' : cal.count > 1 ? 'Change the first month' : 'Change the month';
    $('calask').hidden = false;
    (cal.yearOnly ? $('cay') : $('cam')).focus();
  }
  function answerCal(ok) {
    const y = Math.round(+$('cay').value);
    if (ok && !(y >= 1900 && y <= 2200)) { $('cay').focus(); $('cay').select(); return; }
    $('calask').hidden = true;
    if (ok) changeCalendar({ year: y, month: +$('cam').value, sunday: $('cas').value === '1', cy: $('cal').value === '1' });
    view.focus({ preventScroll: true });
  }
  function calKey(e) {
    if (!listEl.hidden) return; // (a list is open: its own keys)
    const stops = ['cam', 'cay', 'cas', 'cal', 'caok', 'cacancel'].map($).filter((x) => !x.disabled);
    if (e.key === 'Escape') { e.preventDefault(); answerCal(false); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); answerCal(true); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const at = stops.indexOf(document.activeElement);
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else if ((e.ctrlKey || e.metaKey) && !['a', 'c', 'v', 'x', 'z', 'y'].includes(e.key.toLowerCase())) e.preventDefault();
  }

  const noRange = (t) => t.a.p === t.b.p && t.a.o === t.b.o;
  /** The piece of text (with its look) that typing at the cursor goes on with. */
  function lookAtCaret() {
    const s = window.getSelection();
    if (!editing || !s.rangeCount || !s.isCollapsed || !editing.flow.contains(s.anchorNode)) return null;
    let n = s.anchorNode;
    if (n.nodeType === 1) n = n.childNodes[s.anchorOffset - 1] || n.childNodes[s.anchorOffset] || n;
    const e = (n.nodeType === 1 ? (n.matches('[data-r]') ? n : n.querySelector('[data-r]') || n) : n.parentElement).closest('[data-r]');
    return e && editing.flow.contains(e) ? e : null;
  }
  /** Gives what is typed next at the cursor a look of its own: an empty piece of text there. */
  function nextLook(change) {
    const flow = editing.flow, s = window.getSelection(), at = lookAtCaret();
    const div = at && at.closest('.op-para');
    const base = at ? JSON.parse(at.dataset.r) : Object.assign({}, DEFAULT_RUN), run = Object.assign({}, base);
    for (const key of Object.keys(change)) run[key] = change[key] === 'toggle' ? !base[key] : typeof change[key] === 'function' ? change[key](base[key], base) : change[key];
    delete run.link; // (a link ends where its words end)
    const span = OpenPub.runSpan(run, div && div.dataset.p ? JSON.parse(div.dataset.p) : DEFAULT_PARA);
    const plain = at && !at.classList.contains('op-tab') && !at.dataset.field && at.childNodes.length === 1 && at.firstChild.nodeType === 3 && at.contains(s.anchorNode);
    if (plain && !plainOf(at.textContent)) { if (at.classList.contains('op-hold')) span.classList.add('op-hold'); at.replaceWith(span); }
    else if (plain) {
      const cut = s.anchorNode === at ? (s.anchorOffset ? at.textContent.length : 0) : s.anchorOffset, rest = at.textContent.slice(cut);
      if (rest) {
        const tail = at.cloneNode(false);
        tail.textContent = rest;
        at.after(tail);
        at.firstChild.nodeValue = at.textContent.slice(0, cut);
      }
      at.after(span);
      if (!at.textContent) at.remove();
    } else {
      const r = s.getRangeAt(0);
      r.insertNode(span);
    }
    flow.focus({ preventScroll: true });
    s.collapse(span.firstChild, 1);
    editing.next = span;
    editing.moved = true; // (typing in it is a step of its own for Undo)
    captureSelection();
    syncToolbar();
  }
  /** A look chosen and not typed in goes when the cursor is moved away. */
  function dropNext() {
    const n = editing && editing.next;
    if (!n || (n.isConnected && n.contains(window.getSelection().anchorNode))) return;
    editing.next = null;
    if (!n.isConnected || plainOf(n.textContent)) return;
    const t = n.previousSibling;
    n.remove();
    if (t && t.nodeType === 1 && (t.dataset.field || t.classList.contains('op-tab'))) holdAfter(t);
  }
  // A list or a box on the ribbon takes the keyboard, and that ends the typing. `typingAway` is the
  // selection it had then; once the choice is made the typing goes on there, as in Publisher.
  let typingAway = null, pickLeft = false;
  function resumeTyping() {
    const t = typingAway;
    typingAway = null;
    if (!t || t !== textSel || editing || !doc || busy || !sel || sel.shape !== t.shape || sel.page !== t.page) return false;
    const flow = findFlow(t.page, t.shape, liveOwner(t.page, t.shape, t.owner));
    if (!flow) return false;
    startEdit(t.page, t.shape, flow, null, { a: t.a, b: t.b });
    return !!editing;
  }

  function toggleScript(v) {
    const st = currentStyle();
    format({ script: st && st.script === v && !differing().has('script') ? 0 : v });
  }
  /** Highlighting behind the selected words ("#rrggbb"; nothing takes it off). */
  let lastHighlight = '#ffff00';
  /** Underline: a single line, or a kind from the menu ('none' takes it off). */
  function setUnderline(kind) {
    format({ underline: kind !== 'none', underline_style: kind === 'none' || kind === 'single' ? null : kind });
  }
  // (on again, it is a single line, whatever it was before)
  const toggleUnderline = () => format({ underline: 'toggle', underline_style: null });
  function setHighlight(c) {
    c = isHex(c) ? c.toLowerCase() : null;
    if (c) lastHighlight = c;
    format({ highlight: c });
  }
  function toggleHighlight() {
    const st = currentStyle();
    setHighlight(st && st.highlight && !differing().has('highlight') ? null : lastHighlight);
  }
  /** (Ctrl+Space, as in Word) the plain look: the font and size stay, everything else goes. */
  function clearLook() {
    format({ bold: false, italic: false, underline: false, strike: false, script: 0, effect: 0, caps: 0, tracking: 0, kerning: 0, scale: 0, highlight: null, link: null, underline_style: null, letters: null, guide: null, color: '#000000' });
  }

  // ---- links on words ----------------------------------------------------------------------------
  // Ctrl+K (or Insert > Link) turns the selected words into a link to a web or e-mail address:
  // they are underlined in blue, Ctrl+click opens the address (after asking), and PDFs and Word
  // documents keep the link. With an object selected instead, the link goes on the object.
  const LINK_BLUE = '#0563c1';
  const LINK_HELP = 'Type or paste a web address or an e-mail address, or choose a page of this publication. Ctrl+click follows a link.';
  let linkFor = null;
  const linkAskOpen = () => !$('linkask').hidden;

  // ---- QR code (0.3.70) --------------------------------------------------------------------
  // Insert > QR code asks for a web address; the program makes the code (app/src/main.rs
  // "addQr") and it arrives as a picture, as a pasted one does.
  const qrAskOpen = () => !$('qrask').hidden;
  let qrFor = null; // (the code being changed, 0.4.14)
  const MAIL = /^[^\s@:/]+@[^\s@/]+\.[^\s@/]+$/;
  /** `change`: the code selected is changed; otherwise it is a new one. */
  function qrCommand(change) {
    if (!doc || busy) return;
    commitEdit();
    const p = change === true ? selAnyPicture() : null, old = p && p.qr ? p : null;
    if (old && lockedSel()) return;
    qrFor = old && { page: sel.page, shape: old };
    $('qrq').textContent = old ? 'Change the QR code' : 'QR code';
    $('qrok').textContent = old ? 'Change' : 'Add';
    $('qrok').title = old ? 'Make the code again with this address (Enter)' : 'Add the code to the page (Enter)';
    $('qrcancel').title = old ? 'Leave the code as it is (Esc)' : 'Add nothing (Esc)';
    $('qrtext').value = old ? qrWords(old.qr) : '';
    $('qrask').hidden = false;
    $('qrtext').focus();
    $('qrtext').select();
  }
  // (without its "mailto:" only if that is put back on)
  const qrWords = (t) => { const w = String(t).replace(/^mailto:/i, ''); return MAIL.test(w) ? w : String(t); };
  const qrAlt = (t) => 'QR code: ' + qrWords(t);
  /** Gives picture `s` the code in picture `index`, which says `text`. */
  function giveQr(s, index, text) {
    if (s.alt == null || (s.qr && s.alt === qrAlt(s.qr))) s.alt = qrAlt(text);
    s.image = index;
    s.qr = text;
    delete s.crop;
  }
  /** Asks the program for a QR code of `text`; says whether there was anything to ask for. */
  let qrPending = null; // (a QR code is a new object: it doesn't fill the picture frame that is selected, 0.4.12)
  function addQr(text, change) {
    const t = String(text == null ? '' : text).trim();
    if (!doc || !t) return false;
    if (t.length > 600) { showNotes(['That is too long for a QR code: 600 letters at most.'], 6000); return false; }
    qrPending = { text: t, change: change || null };
    send({ cmd: 'addQr', text: t });
    return true;
  }
  function answerQr(what) {
    const t = $('qrtext').value.trim();
    if (what === 'add' && !t) { $('qrtext').focus(); return; }
    $('qrask').hidden = true;
    // (a bare "www.school.wales" is made a web address, as for links)
    const change = qrFor;
    qrFor = null;
    const site = /^[^\s@:/?#]+\.[^\s@:/?#]+(:\d+)?([/?#]\S*)?$/;
    if (what === 'add') addQr(MAIL.test(t) ? 'mailto:' + t : site.test(t) ? 'https://' + t : t, change);
    view.focus();
  }
  function qrKey(e) {
    const stops = ['qrtext', 'qrok', 'qrcancel'].map($);
    if (e.key === 'Escape') { e.preventDefault(); answerQr('cancel'); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); answerQr('add'); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const at = stops.indexOf(document.activeElement);
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else if ((e.ctrlKey || e.metaKey) && !['a', 'c', 'v', 'x', 'z', 'y'].includes(e.key.toLowerCase())) e.preventDefault();
  }

  // ---- making pictures smaller (0.4.17) ------------------------------------------------------
  // Publisher's Compress Pictures. A photo from a phone has many times the dots a page can show; the
  // program makes copies with as many as are needed (core/src/images.rs `shrink`), and says how
  // much room they take before anything changes. The old ones stay in memory until OpenPub closes,
  // so that Undo works; a saved file holds only the pictures that are used.
  const SHRINK_FOR = { best: [300, 92], usual: [220, 88], small: [150, 80] }; // dots an inch, JPEG quality
  let shrinkNow = null; // { token, uses, from, made, go, asked }: what the box is showing
  let shrinkCount = 0;
  const smallTold = new WeakSet(); // (publications whose size has been mentioned)
  const shrinkAskOpen = () => !$('shrinkask').hidden;
  const roomOf = (n) => (n >= 1e6 ? (n >= 1e7 ? Math.round(n / 1e6) : (n / 1e6).toFixed(1)) + ' MB' : Math.max(1, Math.round(n / 1000)) + ' KB');

  /** Every picture the publication uses: Map of its number -> { w, h: the size of the whole picture where
   * it is largest (points), cut: what is hidden everywhere it is shown, shapes: the pictures on the
   * pages, fills: what else shows it, keep: it must stay as it is }. */
  function pictureUses() {
    const uses = new Map();
    const of = (i) => { if (!uses.has(i)) uses.set(i, { w: 0, h: 0, cut: null, shapes: [], fills: [], keep: false, seen: 0 }); const u = uses.get(i); u.seen++; return u; };
    const shown = (u, w, h, c) => {
      u.w = Math.max(u.w, w / Math.max(0.01, 1 - c[0] - c[2]));
      u.h = Math.max(u.h, h / Math.max(0.01, 1 - c[1] - c[3]));
    };
    const NONE = [0, 0, 0, 0];
    const fill = (f, w, h) => {
      if (!f || !Number.isInteger(f.image)) return;
      const u = of(f.image);
      u.fills.push(f);
      u.cut = NONE; // (not cut: a background is cut to another page again from the whole of it)
      if (f.tile) u.keep = true; else shown(u, w, h, f.crop || NONE); // (a tile is as large as its dots say)
    };
    const paras = (list) => { for (const p of list || []) for (const r of p.runs || []) if (r.object) walk([r.object]); };
    const walk = (list) => {
      for (const s of list || []) {
        if (Number.isInteger(s.image)) {
          const u = of(s.image), c = s.crop || NONE;
          u.shapes.push(s);
          shown(u, s.w, s.h, c);
          u.cut = c.map((v, n) => Math.max(0, Math.min(v, u.cut ? u.cut[n] : 1)));
          if (s.qr) u.keep = true;
        }
        fill(s.fill, s.w, s.h);
        walk(s.children);
        if (s.text) paras(s.text.paras);
        if (s.table) for (const c of s.table.cells) { fill(c.fill, s.w, s.h); paras(c.paras); }
      }
    };
    for (const p of everyPage().concat(doc.masters || [])) {
      walk(p.shapes);
      fill(p.background_fill, doc.width, doc.height);
    }
    // whatever this doesn't know of (the pictures of a border, say) keeps its picture as it is
    const all = new Map();
    const count = (x) => {
      if (Array.isArray(x)) { for (const y of x) if (y && typeof y === 'object') count(y); return; }
      for (const key in x) {
        const v = x[key];
        if (key === 'image' && Number.isInteger(v)) all.set(v, (all.get(v) || 0) + 1);
        else if (key === 'tiles' && Array.isArray(v)) { for (const t of v) if (Number.isInteger(t)) all.set(t, Infinity); }
        else if (v && typeof v === 'object') count(v);
      }
    };
    count(everyPage());
    count(doc.masters || []);
    for (const [i, n] of all) { const u = uses.get(i) || of(i); if (u.seen !== n) u.keep = true; }
    return uses;
  }

  function shrinkCommand() {
    if (!doc) return;
    if (busy) { stillBusy(); return; }
    commitEdit();
    closeMenus();
    hideCtx();
    cropMode = false;
    showSel();
    const uses = pictureUses();
    if (!uses.size) { showNotes(['There are no pictures in this publication.'], 5000); return; }
    const chosen = fileOpen() ? [] : [...new Set(selPics().map((s) => s.image))];
    shrinkNow = { uses, chosen, from: document.activeElement };
    $('shronlybox').hidden = !chosen.length || uses.size < 2;
    $('shronly').checked = false;
    $('shronlysay').textContent = chosen.length > 1 ? `Only the ${chosen.length} pictures selected` : 'Only the picture selected';
    $('shrcut').checked = true;
    $('shrfor').value = 'usual';
    $('shrinkask').hidden = false;
    $('shrfor').focus();
    shrinkAsk();
  }
  /** Has the program make them as the box says, to see how much room they take. */
  function shrinkAsk() {
    const n = shrinkNow, [dpi, quality] = SHRINK_FOR[$('shrfor').value], cut = $('shrcut').checked, only = !$('shronlybox').hidden && $('shronly').checked;
    const jobs = [];
    for (const [i, u] of n.uses) {
      if (u.keep || !(u.w > 0 && u.h > 0) || (only && !n.chosen.includes(i))) continue;
      jobs.push([i, u.w / 72 * dpi, u.h / 72 * dpi, cut && u.cut ? u.cut : [0, 0, 0, 0]]);
    }
    n.token = 's' + (++shrinkCount);
    n.made = null;
    n.go = false;
    $('shrok').disabled = false;
    $('shrsay').textContent = 'Working out how small they can be…';
    send({ cmd: 'shrink', token: n.token, quality, jobs, used: [...n.uses.keys()] });
  }
  function shrinkAt(token, done, all) {
    if (shrinkNow && shrinkNow.token === token && !shrinkNow.asked && all > 3) $('shrsay').textContent = `${shrinkNow.go ? 'Making them smaller' : 'Working out how small they can be'}: ${done} of ${all}…`;
  }
  /** `now`, `then`: the room all the pictures take in the file; `count`: how many there are copies of. */
  function shrunk(token, now, then, count) {
    if (infoRoom && infoRoom.token === token) { infoRoom.say(now); infoRoom = null; return; }
    const n = shrinkNow;
    if (!n || n.token !== token) return;
    n.made = { now, then };
    if (!count || then >= now) {
      $('shrsay').textContent = `The pictures take ${roomOf(now)}. They can't be made much smaller this way.`;
      $('shrok').disabled = true;
      if (document.activeElement === document.body || document.activeElement === $('shrok')) $('shrcancel').focus();
      n.go = false;
      return;
    }
    $('shrsay').textContent = `The pictures take ${roomOf(now)} now. They will take ${roomOf(then)}.`;
    if (n.go) answerShrink('ok');
  }
  function answerShrink(what) {
    const n = shrinkNow;
    if (!n || n.asked) return;
    if (what === 'ok') {
      if ($('shrok').disabled) return;
      if (!n.made) { n.go = true; $('shrsay').textContent = 'Making them smaller…'; return; }
      n.asked = true;
      send({ cmd: 'useShrunk', token: n.token, wanted: true });
      return;
    }
    send({ cmd: 'useShrunk', token: n.token, wanted: false });
    closeShrink();
  }
  function closeShrink() {
    const from = shrinkNow && shrinkNow.from;
    shrinkNow = null;
    $('shrinkask').hidden = true;
    if (fileOpen()) { if (from && from.isConnected) from.focus(); } else view.focus();
  }
  /** The smaller ones are there: [which, its new number, what it is, the parts really cut away]. */
  function smaller(token, list) {
    const n = shrinkNow;
    if (!n || n.token !== token || !doc) return;
    closeShrink();
    if (!list.length) return;
    pushUndo(null);
    for (const [old, now, mime, cut] of list) {
      for (let i = 0; i < now; i++) if (!doc.images[i]) doc.images[i] = { mime: 'image/png', orientation: 1 };
      doc.images[now] = { mime, orientation: 1 };
      const u = n.uses.get(old), [l, t, r, b] = cut, w = 1 - l - r, h = 1 - t - b;
      for (const f of u.fills) f.image = now;
      for (const s of u.shapes) {
        s.image = now;
        if (!(l || t || r || b) || !s.crop) continue;
        const c = [(s.crop[0] - l) / w, (s.crop[1] - t) / h, (s.crop[2] - r) / w, (s.crop[3] - b) / h];
        // (what is left of a crop is less than a dot: none)
        const pw = s.w / Math.max(0.01, 1 - c[0] - c[2]), ph = s.h / Math.max(0.01, 1 - c[1] - c[3]);
        if (Math.max(Math.abs(c[0] * pw), Math.abs(c[2] * pw), Math.abs(c[1] * ph), Math.abs(c[3] * ph)) < 0.2) delete s.crop; else s.crop = c;
      }
    }
    smallTold.add(doc);
    version++;
    buildThumbs();
    relayout(true);
    showSel();
    syncToolbar();
    updateSelInfo();
    if (fileOpen()) fillInfo();
    const { now, then } = n.made;
    showNotes([`The pictures take ${roomOf(then)} now, instead of ${roomOf(now)}. If you don't like how they look, press Undo before you close the publication.`], 9000);
  }
  /** File > Info: how much room the pictures take. */
  let infoRoom = null;
  function pictureRoom(say) {
    const used = [...pictureUses().keys()];
    if (!used.length || shrinkNow) return;
    infoRoom = { token: 'r' + (++shrinkCount), say };
    send({ cmd: 'shrink', token: infoRoom.token, quality: 88, jobs: [], used });
  }

  // ---- mail merge (0.3.80) -------------------------------------------------------------------
  // The Mailings tab: a list of people (web/merge.js reads it), fields in the text that take
  // words from it, a preview of each person's page, and the finished copies, which open in a
  // window of their own (app/src/merge.rs) - so they can be printed, saved as a PDF or changed like
  // any publication. The list is kept in this window only.
  // (0.4.4) The list can be an Excel workbook (web/excelfile.js); a picture frame can take its
  // picture from a column, out of a folder the user picks (app/src/merge.rs); and a block can be
  // repeated down the page for each row, as Publisher's catalogue merge does.
  // `pics`: what the list calls a picture -> [number, width, height], or why there is none.
  // `skip`: the rows left out of the copies (0.4.10).
  const mail = { list: null, text: '', at: null, pics: null, folder: '', asking: null, skip: new Set(), sort: null, order: null };
  const mailRows = () => (mail.list ? mail.list.rows.filter((r) => !mail.skip.has(r)) : []);
  /** The columns the publication uses: for words, and for pictures. */
  function mergeNames() {
    const words = new Set(), pics = new Set();
    for (const p of doc.pages) {
      OpenPubMerge.eachField(p.shapes, owners, (r, name) => words.add(name));
      OpenPubMerge.eachPicture(p.shapes, (s, name) => pics.add(name));
    }
    return { words, pics };
  }
  /** Which column of the list a field means (-1: the list has none): "first name" is "First Name". */
  function mergeColumn(name) {
    const f = mail.list ? mail.list.fields : [], at = f.indexOf(name), low = String(name).toLowerCase();
    return at >= 0 ? at : f.findIndex((x) => x.toLowerCase() === low);
  }
  const mergeValue = (row, name) => { const at = mergeColumn(name); return row && at >= 0 ? row[at] : ''; };
  const listAskOpen = () => !$('listask').hidden;
  function listCommand() {
    if (!doc || busy) return;
    commitEdit();
    $('listtext').value = mail.text;
    $('sheetbox').hidden = true;
    mail.book = null;
    // (a publication with fields already on it - from Publisher, or a template - says which)
    const { words, pics } = mergeNames();
    $('listtext').placeholder = [...new Set([...words, ...pics])].join('\t');
    sayList();
    $('listoff').hidden = !mail.list;
    $('listask').hidden = false;
    $('listtext').focus();
  }
  function sayList() {
    const l = OpenPubMerge.parse($('listtext').value), n = l.rows ? l.rows.length : 0;
    $('listok').disabled = !l.rows;
    let say = l.rows ? `${n} ${n === 1 ? 'row' : 'rows'}. Fields: ${l.fields.join(', ')}.` : l.error;
    if (l.rows) {
      const { words, pics } = mergeNames(), has = new Set(l.fields.map((f) => f.toLowerCase())), not = [...new Set([...words, ...pics])].filter((f) => !has.has(f.toLowerCase()));
      if (not.length) say += ` The publication also uses ${not.map((f) => '\u00ab' + f + '\u00bb').join(', ')}, which this list doesn't have.`;
    }
    $('listsay').textContent = say;
    return l;
  }
  /** Reads a chosen file into the dialog: an Excel workbook, or a CSV file. */
  async function listFile(f) {
    if (!f) return;
    $('sheetbox').hidden = true;
    mail.book = null;
    const excel = /\.xl/i.test(f.name);
    if (f.size > (excel ? 50e6 : 5e6)) { $('listsay').textContent = 'That file is too big for a list.'; return; }
    if (!excel) { $('listtext').value = OpenPubMerge.decode(new Uint8Array(await f.arrayBuffer())); sayList(); return; }
    $('listsay').textContent = 'Reading the workbook\u2026';
    const b = await OpenPubExcel.open(f);
    if (b.error) { $('listsay').textContent = b.error; return; }
    // (the first sheet with a list on it)
    let at = 0, text = '';
    for (let i = 0; i < Math.min(b.sheets.length, 30); i++) { const t = await b.read(i); if (!i) text = t; if (OpenPubMerge.parse(t).rows) { at = i; text = t; break; } }
    mail.book = b;
    const box = $('listsheet');
    box.textContent = '';
    b.sheets.forEach((name, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = name; box.appendChild(o); });
    box.value = String(at);
    $('sheetbox').hidden = b.sheets.length < 2;
    $('listtext').value = text;
    if (!text) $('listsay').textContent = 'There is nothing on the sheets of this workbook.'; else sayList();
  }
  async function listSheet() {
    if (!mail.book) return;
    $('listtext').value = await mail.book.read(+$('listsheet').value);
    sayList();
  }
  /** The same list again, with a change or two: whoever was left out still is, as long as what both
   * lists have about them is the same and fits nobody else. Says how many of them weren't found. */
  function keepSkipped(l) {
    const was = [...mail.skip], key = (f) => f.trim().toLowerCase(), now = l.fields.map(key);
    mail.skip = new Set();
    if (!was.length) return 0;
    const both = (mail.list ? mail.list.fields : []).map((f, i) => [i, now.indexOf(key(f))]).filter(([, j]) => j >= 0);
    if (!both.length) return was.length;
    // (what they share has to say who somebody is: a class or a town fits anybody)
    const who = /^((first|last|given|family|full|middle) ?names?|forenames?|surname|name|enw( llawn| cyntaf)?|cyfenw|pupil|student|child|disgybl|(pupil|student|child|parent|carer)('?s)? name|e-?mail( address)?|upn)$/;
    const named = both.filter(([i]) => who.test(key(mail.list.fields[i])));
    if (!named.length && mail.list.fields.some((f) => who.test(key(f)))) return was.length;
    const said = (r, k) => JSON.stringify(both.map((b) => String(r[b[k]] == null ? '' : r[b[k]]).trim()));
    const group = (rows, k) => { const m = new Map(); for (const r of rows) { const s = said(r, k); if (m.has(s)) m.get(s).push(r); else m.set(s, [r]); } return m; };
    const same = (g) => g.every((r) => JSON.stringify(r) === JSON.stringify(g[0]));
    const before = group(mail.list.rows, 0), after = group(l.rows, 1);
    for (const [s, g] of group(was, 0)) {
      const found = after.get(s) || [], all = before.get(s) || g;
      if (named.length && !named.some(([i]) => String(g[0][i] == null ? '' : g[0][i]).trim())) continue;
      // (words that fit two different people don't say which of them it was, unless both were left out.
      // Of rows that are the same throughout, as many as were left out)
      if ((g.length === all.length && found.length <= g.length) || (same(all) && same(found))) for (const r of found.slice(0, g.length)) mail.skip.add(r);
    }
    return was.length - mail.skip.size;
  }
  function answerList(use) {
    if (use) {
      const l = sayList();
      if (!l.rows) { $('listtext').focus(); return; }
      const notes = [], lost = keepSkipped(l);
      if (lost) notes.push(`${lost === 1 ? 'One of those left out before is' : lost + ' of those left out before are'} not on this list as they were. Check that nobody gets a copy who shouldn't.`);
      mail.list = l;
      mail.order = l.rows.slice();
      // (in the order it was in, if it still has that column)
      if (mail.sort != null && !l.fields.includes(mail.sort)) mail.sort = null;
      sortRows();
      mail.text = $('listtext').value;
      mail.pics = null;
      mail.lost = '';
      showPerson(mail.at == null ? null : 0);
      if (mergeNames().pics.size) {
        // (what the program says about the pictures comes later, and would take the place of the warning)
        if (mail.folder) { askPictures(true); if (mail.asking) mail.lost = notes[0] || ''; }
        else notes.push('The pictures are named in the list. Now choose Pictures folder, to say where they are.');
      }
      if (notes.length) showNotes(notes, 9000);
    }
    $('listask').hidden = true;
    mail.book = null;
    view.focus();
  }
  /** "Take the list away" (0.4.16): the fields stay where they are, and show their names. */
  function removeList() {
    $('listask').hidden = true;
    const n = mergeNames(), left = n.words.size + n.pics.size;
    Object.assign(mail, { text: '', pics: null, folder: '', book: null, sort: null, order: null, lost: '', skip: new Set() });
    mail.list = null;
    showPerson(null);
    view.focus();
    showNotes([left ? 'The list is gone from here. The fields are still on the page: Choose list gives them another list.' : 'The list is gone from here.'], 6000);
  }
  /** The rows in the order of `mail.sort` (a column; null: as they are on the list). */
  function sortRows() {
    const l = mail.list, at = mail.sort == null ? -1 : l.fields.indexOf(mail.sort), who = mail.at == null ? null : l.rows[mail.at];
    if (!mail.order || mail.order.length !== l.rows.length) mail.order = l.rows.slice();
    l.rows = mail.order.slice();
    if (at >= 0) {
      const say = (r) => String(r[at] == null ? '' : r[at]).trim();
      // (numbers by their size, an accent makes no difference, and those without one last)
      l.rows.sort((p, q) => (!say(p) - !say(q)) || say(p).localeCompare(say(q), undefined, { numeric: true, sensitivity: 'base' }));
    }
    if (who) mail.at = l.rows.indexOf(who);
  }
  function sortList(field) {
    if (!mail.list) return;
    mail.sort = field || null;
    sortRows();
    syncMail();
    fillFound();
    announce(mail.sort ? 'In order of ' + mail.sort : 'In the order of the list');
  }
  /** Leaves out (or keeps only) everybody the words in Find person fit, however many. */
  function leaveMany(what) {
    if (!mail.list) return;
    const found = new Set(foundRows());
    const back = what === 'others' ? [...found].filter((r) => mail.skip.has(r)).length : 0, some = back > 0 && back < found.size;
    if (what === 'back') mail.skip.clear();
    else for (const r of mail.list.rows) if (what === 'these' ? found.has(r) : !found.has(r)) mail.skip.add(r); else if (what === 'others') mail.skip.delete(r);
    syncMail();
    fillFound();
    const n = mailRows().length, all = mail.list.rows.length;
    showNotes([n === all ? `Everybody is in: ${all} ${all === 1 ? 'row' : 'rows'}.` : n ? `${n} of ${all} ${all === 1 ? 'row' : 'rows'} will get a copy.` : 'Everybody is left out now. Put everybody back puts them in again.',
      ...(some ? [`${back} of them had been left out before and ${back === 1 ? 'is' : 'are'} in again: check that nobody gets a copy who shouldn't.`] : [])], some ? 9000 : 5000);
  }
  function listKey(e) {
    const stops = ['listtext', 'listsheet', 'listok', 'listfile', 'listoff', 'listcancel'].map($).filter((b) => !b.disabled && b.getClientRects().length);
    if (e.key === 'Escape') { e.preventDefault(); answerList(false); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const at = stops.indexOf(document.activeElement);
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else if ((e.ctrlKey || e.metaKey) && !['a', 'c', 'v', 'x', 'z', 'y'].includes(e.key.toLowerCase())) e.preventDefault();
  }
  /** Previews a person's page (null: the fields show their names again). */
  function showPerson(at) {
    commitEdit();
    const l = mail.list;
    mail.at = l && at != null ? at : null;
    const row = mail.at == null ? null : l.rows[mail.at];
    OpenPub.mergeRow = row && Object.fromEntries([...l.fields, ...[...mergeNames().words].filter((f) => mergeColumn(f) >= 0)].map((f) => [f, mergeValue(row, f)]));
    OpenPub.mergePicture = row ? (s) => { const c = Object.assign({}, s); return putMerged(c, mergeValue(row, s.merge_picture)) ? c : null; } : null;
    doc.pages.forEach((p, i) => { if (mergeOn(p.shapes)) redraw(i); });
    syncMail();
    if (sel) showSel();
  }
  function syncMail() {
    const l = mail.list, n = l ? l.rows.length : 0;
    const out = l ? n - mailRows().length : 0, off = !!l && mail.at != null && mail.skip.has(l.rows[mail.at]);
    $('mailcount').textContent = l ? `${n} ${n === 1 ? 'row' : 'rows'}${out ? `, ${out} left out` : ''}` : 'No list yet';
    for (const id of ['fieldbtn', 'mailprev', 'mailgo', 'mailfolder', 'mailfind', 'mailno']) $(id).disabled = !l || busy;
    $('mailprev').classList.toggle('on', mail.at != null);
    $('mailprev').setAttribute('aria-pressed', String(mail.at != null));
    $('mailback').disabled = mail.at == null || mail.at < 1;
    $('mailnext').disabled = mail.at == null || mail.at >= n - 1;
    $('mailfirst').disabled = !l || busy || mail.at === 0;
    $('mailend').disabled = !l || busy || mail.at === n - 1;
    $('mailskip').disabled = mail.at == null || busy;
    $('mailskip').classList.toggle('on', off);
    $('mailskip').setAttribute('aria-pressed', String(off));
    if (document.activeElement !== $('mailno')) $('mailno').value = mail.at == null ? '' : String(mail.at + 1);
    $('mailwho').textContent = l ? `of ${n}` : '';
  }
  /** Goes to the person whose number was typed. */
  function goPerson(v) {
    const n = parseInt(v, 10);
    if (mail.list && n >= 1) showPerson(Math.min(mail.list.rows.length, n) - 1);
    $('mailno').value = mail.at == null ? '' : String(mail.at + 1);
  }
  function leaveOut() {
    if (!mail.list || mail.at == null) return;
    const row = mail.list.rows[mail.at];
    if (!mail.skip.delete(row)) mail.skip.add(row);
    syncMail();
  }
  /** The rows with the words typed in Find person in any of their cells. One with a number in it
   * that is a word of its own somewhere on the list has to be a whole word: the form 8C isn't in
   * the postcode LL11 8CB. */
  function foundRows() {
    const plain = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' '), whole = plain($('mailfindq').value), want = whole.split(' ').filter(Boolean);
    const rows = mail.list ? mail.list.rows : [], cells = rows.map((r) => r.map(plain));
    if (/\d/.test(whole) && cells.some((c) => c.includes(whole))) {
      const spaced = (t) => ' ' + t.split(/[\s,;()]+/).filter(Boolean).join(' ') + ' ';
      return rows.filter((r, i) => cells[i].some((c) => spaced(c).includes(spaced(whole))));
    }
    const all = cells.map((c) => c.join(' ')), parts = all.map((t) => new Set(t.split(/[\s,;()]+/)));
    const exact = new Set(want.filter((w) => /\d/.test(w) && parts.some((s) => s.has(w))));
    return rows.filter((r, i) => want.every((w) => (exact.has(w) ? parts[i].has(w) : all[i].includes(w))));
  }
  /** Find person ▾: those rows, 30 at most, and what can be done with all of them (0.4.16). */
  function fillFound() {
    const box = $('mailfindlist'), rows = mail.list ? mail.list.rows : [], found = foundRows(), n = found.length, some = $('mailfindq').value.trim() !== '';
    const by = $('mailsort'), place = new Map(rows.map((r, i) => [r, i]));
    by.textContent = '';
    for (const f of [null, ...(mail.list ? mail.list.fields : [])]) { const o = mk('option', '', f == null ? 'As on the list' : f); o.value = f == null ? '' : f; by.appendChild(o); }
    by.value = mail.sort || '';
    $('mailonly').disabled = !some || !n || n === rows.length;
    $('mailnone').disabled = !some || !n;
    $('mailonly').textContent = some && n ? `Copies for ${n === 1 ? 'this one' : 'these ' + n} only` : 'Copies for these only';
    $('mailnone').textContent = some && n ? `Leave ${n === 1 ? 'this one' : 'these ' + n} out` : 'Leave these out';
    $('mailall').disabled = !mail.skip.size;
    box.textContent = '';
    found.slice(0, 30).forEach((row) => {
      const at = place.get(row);
      const b = mk('button', '', row.filter(Boolean).slice(0, 4).join(', ') + (mail.skip.has(row) ? ' (left out)' : ''));
      b.title = 'Show the page for row ' + (at + 1);
      b.dataset.row = at;
      b.addEventListener('click', () => { closeMenus(); showPerson(at); });
      box.appendChild(b);
    });
    if (!n) box.appendChild(mk('p', '', 'Nobody on the list has those words.'));
    else if (n > 30) box.appendChild(mk('p', '', `...and ${n - 30} more: type more of the name.`));
  }
  /** The columns that make up an address, a list for each line of it; null when the list has none. */
  const ADDRESS = [[/^(title|teitl)$/, 0, 0], [/^(first ?names?|forenames?|given ?names?|enw cyntaf)$/, 0, 1], [/^(surname|last ?name|family ?name|cyfenw)$/, 0, 2], [/^((full )?name|enw( llawn)?)$/, 0, 3], [/^(parent'?s?|parents'|carer'?s?) name$/, 0, 4],
    [/^(company|organi[sz]ation|cwmni|sefydliad)$/, 1], [/^(house|building) ?name$|^enw'?r? t[yŷ]$/, 2], [/^(house|building) ?(no\.?|number)$|^rhif( y)? t[yŷ]$/, 3, 0], [/^(home |postal )?address( line)? ?1?$|^(street|stryd|cyfeiriad( ?1)?)$/, 3, 1],
    ...[2, 3, 4, 5].map((n) => [new RegExp(`^(address( line)?|cyfeiriad) ?${n}$`), n + 2]),
    [/^(village|pentref)$/, 8], [/^(town|city|town or city|town\/city|tref|dinas)$/, 9], [/^(county|sir)$/, 10], [/^(post ?code|postal code|zip( code)?|cod post)$/, 11], [/^(country|gwlad)$/, 12]];
  function addressLines() {
    const lines = [];
    for (const f of mail.list ? mail.list.fields : []) { const k = ADDRESS.find(([re]) => re.test(f.trim().toLowerCase())); if (k) (lines[k[1]] = lines[k[1]] || []).push([k[2] || 0, f]); }
    for (const l of lines) if (l) l.sort((a, b) => a[0] - b[0]);
    // (one name: title, first name, surname; else a whole name; else a parent's)
    if (lines[0]) {
      const kinds = lines[0].filter(([k], i, all) => all.findIndex((x) => x[0] === k) === i), has = (k) => kinds.some((x) => x[0] === k);
      // ("Name" beside a surname is the first name; "Full name" has the surname in it)
      const whole = kinds.find(([k]) => k === 3), last = kinds.find(([k]) => k === 2);
      let given = !!whole && !!last && /^(name|enw)$/.test(whole[1].trim().toLowerCase());
      if (given) {
        // (a list can have the whole name in "Name" and the surname once more, to sort by)
        const [n, s] = [whole, last].map((x) => mail.list.fields.indexOf(x[1])), parts = (t) => String(t || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
        const rows = mail.list.rows.filter((r) => parts(r[n]).length && parts(r[s]).length);
        if (rows.filter((r) => { const w = parts(r[n]); return w.length > 1 && parts(r[s]).every((x) => w.includes(x)); }).length * 2 > rows.length) given = false;
      }
      const pick = has(2) && !has(1) && given ? [0, 3, 2] : (has(1) && has(2)) || ((has(1) || has(2)) && !has(3)) ? [0, 1, 2] : has(3) ? [0, 3] : [4];
      lines[0] = kinds.filter(([k]) => pick.includes(k)).sort((x, y) => pick.indexOf(x[0]) - pick.indexOf(y[0]));
      if (!lines[0].length) delete lines[0];
    }
    if (!(lines.filter((_, i) => i > 0).length > 1 || (lines[0] && lines[3]))) return null;
    return lines.filter(Boolean).map((l) => l.map((x) => x[1]));
  }
  function insertAddress() {
    const lines = addressLines();
    if (!doc || !lines) return false;
    const build = (run, para) => {
      const base = Object.assign(newRun(), run);
      for (const k of ['object', 'field', 'link', 'guide', 'inline']) delete base[k];
      return lines.map((cols) => Object.assign({}, DEFAULT_PARA, styleOf(besidePara(para) || {}), {
        runs: cols.flatMap((f, j) => [...(j ? [Object.assign({}, base, { text: ' ' })] : []), Object.assign({}, base, { text: '#', field: 'merge:' + f })]),
      }));
    };
    let ok = false;
    putInText(() => { ok = pasteFormatted({ build }, null); });
    if (!ok) showNotes(['An address needs a text box of its own: not one that is linked to another, and not on the master page.'], 7000);
    return ok;
  }
  function fillFields() {
    for (const [id, say, go] of [['fieldlist', (f) => `Each copy gets its own "${f}" here`, insertMergeField], ['fieldpics', (f) => `Each copy gets the picture whose name is in "${f}": in the picture frame that is selected, or a new one`, insertMergePicture]]) {
      const box = $(id);
      box.textContent = '';
      for (const f of mail.list ? mail.list.fields : []) {
        const b = document.createElement('button');
        b.textContent = f;
        b.title = say(f);
        b.addEventListener('mousedown', (e) => e.preventDefault()); // (the cursor stays in the text)
        b.addEventListener('click', () => { closeMenus(); go(f); });
        box.appendChild(b);
      }
    }
    if (addressLines()) {
      const b = mk('button', 'sep', 'Address, a line for each part');
      b.id = 'fieldaddr';
      b.title = 'The name and address, each part on a line of its own. A line that somebody has nothing for is left out of their copy';
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => { closeMenus(); insertAddress(); });
      $('fieldlist').appendChild(b);
    }
  }
  // ---- pictures from the list
  /** Whether these shapes have anything from the list on them. */
  const mergeOn = (shapes) => OpenPubMerge.eachField(shapes, owners, () => {}) + OpenPubMerge.eachPicture(shapes, () => {}) > 0;
  /** Puts the picture the list calls `value` in a frame, if it was found. */
  function putMerged(s, value) {
    const p = value && mail.pics && mail.pics.get(value);
    if (!Array.isArray(p)) return false;
    putInFrame(s, p[0], p[1], p[2]);
    return true;
  }
  /** The selected picture frame (or picture), or a new frame, gets its picture from a column. */
  function insertMergePicture(name) {
    if (!doc || !OpenPubMerge.FIELD.test('merge:' + name)) return;
    commitEdit();
    const f = selFrame();
    if (f) {
      cropMode = false;
      pushUndo(sel.page);
      emptyFrame(f);
      f.merge_picture = name;
      rerender(sel.page);
      updateButtons();
      syncToolbar();
    } else {
      const w = Math.min(150, doc.width * 0.4), h = w * 0.75, p = visibleSpot(w, h);
      addShape({ kind: 'shape', shape_type: 1, x: p.x, y: p.y, w, h, placeholder: true, merge_picture: name }, false);
    }
    askPictures(!!mail.folder);
  }
  /** Fetches the pictures the list names, from a folder the user picks (`again`: the same one). */
  function askPictures(again) {
    if (!doc || !mail.list || mail.asking) return;
    commitEdit();
    const { pics } = mergeNames();
    if (!pics.size) { showNotes(['No picture on the page comes from the list yet. Choose Insert field, then the column with the names of the pictures.'], 8000); return; }
    const names = [...new Set([...pics].flatMap((f) => mail.list.rows.map((r) => mergeValue(r, f))).filter(Boolean))];
    if (!names.length) { showNotes(['The list has no names of pictures in that column.'], 7000); return; }
    let side = 0;
    for (const p of doc.pages) OpenPubMerge.eachPicture(p.shapes, (s) => { side = Math.max(side, s.w, s.h); });
    mail.asking = { names, list: mail.list };
    const msg = { cmd: 'mergePictures', names, again: !!again, max: Math.round(Math.max(400, Math.min(3000, side / 72 * 450))) };
    if (mail.testFolder) msg.folder = mail.testFolder;
    send(msg);
  }
  /** The program's answer: { folder, list: [number, width, height] | null | what is wrong }. */
  function mergePictures(got) {
    const ask = mail.asking;
    mail.asking = null;
    if (!got || !ask || !doc) return;
    if (mail.list !== ask.list) { if (mail.list && mergeNames().pics.size) askPictures(true); return; }
    mail.folder = got.folder || 'the folder';
    mail.pics = new Map(ask.names.map((n, i) => [n, got.list[i]]));
    version++;
    doc.pages.forEach((p, i) => { if (OpenPubMerge.eachPicture(p.shapes, () => {})) redraw(i); });
    if (sel) showSel();
    const n = ask.names.length, not = ask.names.filter((x) => got.list[ask.names.indexOf(x)] == null), bad = got.list.filter((x) => typeof x === 'string');
    const some = (l) => l.slice(0, 5).join(', ') + (l.length > 5 ? ` and ${l.length - 5} more` : '');
    const notes = [];
    if (not.length === n) notes.push(`None of the pictures were found in "${mail.folder}". The names in the list must be the names of the files, for example ${not[0]}.`);
    else if (not.length) notes.push(`${n - not.length} of ${n} pictures found in "${mail.folder}". Not there: ${some(not)}.`);
    else if (!bad.length) notes.push(`${n === 1 ? 'The picture was' : `All ${n} pictures were`} found. Choose Preview to see ${n === 1 ? 'it' : 'them'}.`);
    if (bad.length) notes.push(...[...new Set(bad)].slice(0, 3));
    const lost = mail.lost;
    mail.lost = '';
    if (lost) notes.unshift(lost);
    showNotes(notes, lost || not.length || bad.length ? 12000 : 6000);
  }
  const insertMergeField = (name) => !!doc && OpenPubMerge.FIELD.test('merge:' + name) && putInText(() => insertField('merge:' + name, OpenPub.fieldText({ field: 'merge:' + name })));
  /** The most places one field has on a page: how many people a page can hold. */
  const placesOn = (shapes) => Math.max(OpenPubMerge.eachField(shapes, owners, () => {}), OpenPubMerge.eachPicture(shapes, () => {}));
  const mergePlaces = () => { commitEdit(); return Math.max(0, ...doc.pages.map((p) => placesOn(p.shapes))); };
  /** What a catalogue repeats on page pi: the block a Publisher file says; else the selected
   * objects, if there is a field on them; else everything around the fields. With it, how many
   * go across and down: as far as the margins, or the first object in the way. */
  function catalogueBlock(pi) {
    const own = doc.pages[pi].shapes.filter((s) => !s.from_master && !s.hidden), on = (s) => mergeOn([s]);
    const edges = (s) => { const r = aabb(s); return { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h }; };
    const marked = own.find((s) => s.merge_area && on(s));
    let list = marked ? [marked] : null;
    if (!list && sel && sel.page === pi && sel.shapes.some(on)) list = own.filter((s) => sel.shapes.includes(s));
    if (!list) list = own.filter(on);
    if (!list.length) return null;
    const box = (l) => { const b = l.map(edges); return { x0: Math.min(...b.map((r) => r.x0)), y0: Math.min(...b.map((r) => r.y0)), x1: Math.max(...b.map((r) => r.x1)), y1: Math.max(...b.map((r) => r.y1)) }; };
    const b = marked ? { x0: marked.x, y0: marked.y, x1: marked.x + marked.w, y1: marked.y + marked.h } : box(list);
    // (a frame, a picture or a line among the fields belongs to the block too)
    if (!marked) list = own.filter((s) => { if (list.includes(s)) return true; const r = edges(s); return r.x0 >= b.x0 - 1 && r.y0 >= b.y0 - 1 && r.x1 <= b.x1 + 1 && r.y1 <= b.y1 + 1; });
    const L = layoutOf(pi), gap = marked ? 0 : 12, w = b.x1 - b.x0, h = b.y1 - b.y0;
    let right = Math.max(doc.width - L.right, doc.width - b.x0, b.x1), bottom = Math.max(doc.height - L.bottom, b.y1);
    const others = doc.pages[pi].shapes.filter((s) => !list.includes(s) && !s.hidden).map(edges).filter((r) => r.x1 > 0 && r.y1 > 0 && r.x0 < doc.width && r.y0 < doc.height);
    for (const r of others) if (r.x0 >= b.x1 - 1 && r.y0 < b.y1 - 1 && r.y1 > b.y0 + 1) right = Math.min(right, r.x0);
    for (const r of others) if (r.y0 >= b.y1 - 1 && r.x0 < right - 1 && r.x1 > b.x0 + 1) bottom = Math.min(bottom, r.y0);
    const fits = (room, size) => Math.max(1, Math.floor((room + gap + 1) / Math.max(1, size + gap)));
    return { list, dx: w + gap, dy: h + gap, across: fits(right - b.x0, w), down: fits(bottom - b.y0, h) };
  }
  const inTree = (list) => list.flatMap((s) => [s, ...inTree(s.children || [])]);
  /** The pages of the finished copies: the whole publication for each person, or (`fill`) each
   * page over and over, every place on it taking the next person. */
  function mergedPages(how) {
    const rows = mailRows(), out = [], fill = how === true;
    const ids = new Map(), firstOf = new Map(), made = [], coverSeqs = new Map();
    settleMasters();
    const live = OpenPub.storyChains(doc);
    // copies of objects of page pi, with the words and pictures of the list in their places
    // (person: which row a field's nth place takes)
    const filled = (pi, list, person) => {
      const src = doc.pages[pi], shapes = clone(list), hit = new Set();
      for (const s of shapes) OpenPubMerge.eachField([s], owners, () => hit.add(s.seq));
      // (lines of nothing but words from the list: gone from a copy that has none of them)
      const lines = [], there = (name) => (mergeColumn(name) >= 0 ? '' : undefined);
      for (const s of inTree(shapes)) for (const o of owners(s)) for (const p of o.paras) if (OpenPub.emptyLine(p, there)) lines.push([o, p, p.runs.filter((r) => OpenPubMerge.nameOf(r.field) != null)]);
      OpenPubMerge.eachField(shapes, owners, (r, name, nth) => {
        r.text = mergeValue(rows[person(nth)], name);
        delete r.field;
      });
      for (const [o, p, from] of lines) {
        if (!from.every((r) => !String(r.text).trim())) continue;
        const at = o.paras.indexOf(p), next = o.paras[at + 1], b = p.bullet;
        // (a box or cell keeps one line, with nothing on it)
        if (o.paras.length === 1) { for (const r of p.runs) r.text = ''; delete p.bullet; continue; }
        if (b && b.start != null && next && next.bullet && next.bullet.number === b.number && next.bullet.start == null) next.bullet.start = b.start;
        o.paras.splice(at, 1);
      }
      OpenPubMerge.eachPicture(shapes, (s, name, nth) => {
        const row = rows[person(nth)];
        // (a picture that wasn't found leaves an empty frame to put one in; a place left over, nothing)
        if (!putMerged(s, mergeValue(row, name)) && !row) delete s.placeholder;
        delete s.merge_picture;
      });
      // boxes whose text keeps fitting are fitted to the person's own words
      for (const s of shapes) {
        if (!hit.has(s.seq) || !s.text || !s.text.fit || s.wordart || s.kind === 'table' || live.has(s.text.story)) continue;
        const at = src.shapes.findIndex((x) => x.seq === s.seq), keep = src.shapes[at];
        src.shapes[at] = s;
        fitting = true;
        try { layoutAgain(pi); fitOne(pi, s); } finally { src.shapes[at] = keep; fitting = false; fitExact.delete(s.seq); }
        layoutAgain(pi);
      }
      return shapes;
    };
    const add = (pi, shapes, stories) => {
      const src = doc.pages[pi], pg = clone(Object.assign({}, src, { shapes: [] }));
      pg.shapes = shapes;
      // each copy's text is its own (linked boxes stay linked within a copy)
      const walk = (s) => {
        if (s.text && s.text.story && !s.from_master) { if (!stories.has(s.text.story)) stories.set(s.text.story, freshStory()); s.text.story = stories.get(s.text.story); }
        for (const c of s.children || []) walk(c);
      };
      pg.shapes.forEach(walk);
      pg.number = out.length + 1;
      pg.name = 'Page ' + pg.number;
      // (a link to a page goes to that person's copy of it)
      if (src.id) {
        pg.id = pg.number;
        if (!ids.has(stories)) ids.set(stories, new Map());
        ids.get(stories).set(src.id, pg.id);
        if (!firstOf.has(src.id)) firstOf.set(src.id, pg.id);
      }
      made.push([pg, stories]);
      out.push(pg);
    };
    const copy = (pi, person, stories) => add(pi, filled(pi, doc.pages[pi].shapes, person), stories);
    if (how === 'catalogue') {
      doc.pages.forEach((p, pi) => {
        const b = catalogueBlock(pi);
        if (!b) { copy(pi, () => 0, new Map()); return; }
        const before = p.shapes.slice(0, p.shapes.indexOf(b.list[0])), after = p.shapes.filter((s) => !b.list.includes(s) && !before.includes(s));
        for (let at = 0; at < rows.length; at += b.across * b.down) {
          const items = [];
          for (let k = 0; k < b.across * b.down && at + k < rows.length; k++) {
            const one = filled(pi, b.list, () => at + k);
            for (const s of one) { reseq(s); delete s.merge_area; shift(s, (k % b.across) * b.dx, Math.floor(k / b.across) * b.dy); }
            restory(one);
            items.push(...one);
          }
          add(pi, [...filled(pi, before, () => at), ...items, ...filled(pi, after, () => at)], new Map());
          if (at) delete out[out.length - 1].section;
        }
      });
    } else if (fill) {
      doc.pages.forEach((p, pi) => {
        const n = placesOn(p.shapes);
        for (let at = 0; at === 0 || (n && at < rows.length); at += n || 1) { copy(pi, (nth) => at + nth, new Map()); if (at) delete out[out.length - 1].section; }
      });
    } else {
      rows.forEach((_, at) => { const stories = new Map(); doc.pages.forEach((p, pi) => {
        copy(pi, () => at, stories);
        // (each person's copy of several pages is numbered as the original is, and a first page
        // without a number is one in every copy, 0.4.12)
        const pg = out[out.length - 1];
        if (at && !pi && (doc.pages.length > 1 || hasSections())) pg.section = { format: doc.number_format, start: doc.number_start || 1 };
        if (at && !pi && doc.hide_first_number) {
          let hid = false;
          for (const s of inTree(pg.shapes.filter((x) => x.from_master))) for (const o of owners(s)) for (const p of o.paras) for (const r of p.runs) if (r.field === 'page') { r.text = ''; delete r.field; hid = true; }
          // (these covers aren't as the other pages of that master page any more: one of their own)
          if (hid && pg.master > 0) {
            pg.master = out.covers || (out.covers = freshMasterId());
            for (const s of inTree(pg.shapes.filter((x) => x.from_master))) { if (s.seq < 1000000) continue; if (!coverSeqs.has(s.seq)) coverSeqs.set(s.seq, nextSeq++); s.seq = coverSeqs.get(s.seq); }
            // (a box with nothing left in it goes, as it does on leaving the master page)
            pg.shapes = pg.shapes.filter((s) => !(s.from_master && ['header', 'footer'].includes(s.role) && s.text && noWords(s)));
          }
        }
      }); });
    }
    for (const [pg, stories] of made) eachLinked(pg.shapes, (x) => {
      const was = /^page:(\d+)$/.exec(x.link), mine = was && ids.get(stories), to = was && ((mine && mine.get(+was[1])) || firstOf.get(+was[1]));
      if (to) x.link = 'page:' + to;
    });
    return out;
  }
  function makeCopies(fill) {
    if (!doc || busy || !mail.list) return;
    const places = mergePlaces();
    if (mergeNames().pics.size && !mail.pics) { showNotes(['Some pictures come from the list. Choose Pictures folder first, to say where they are.'], 8000); return; }
    if (!places) { showNotes(['There is no field on the page yet. Click in some text, then choose Insert field.'], 7000); return; }
    // (a field that isn't a heading of this list would be left empty in every copy, 0.4.12)
    const names = mergeNames(), gone = [...names.words, ...names.pics].filter((n) => mergeColumn(n) < 0);
    if (gone.length) { showNotes([`${gone.length === 1 ? 'This field is' : 'These fields are'} not in the list: ${gone.join(', ')}. The list has: ${mail.list.fields.join(', ')}.`, 'Take the field out and put in one from the list, or choose a list that has it.'], 12000); return; }
    const people = mailRows().length, left = mail.list.rows.length - people;
    if (!people) { showNotes(['Everybody on the list is left out. Choose Preview, then Leave out, to put somebody back.'], 8000); return; }
    const total = fill === 'catalogue' ? 0 : fill ? doc.pages.reduce((n, p) => { const k = placesOn(p.shapes); return n + (k ? Math.ceil(people / k) : 1); }, 0) : doc.pages.length * people;
    if (total > 1000) { showNotes([`That would make ${total} pages: 1000 at most in one go. Use a shorter list.`], 8000); return; }
    if (masterMode) setMasterMode(false);
    const pages = mergedPages(fill);
    if (sel) showSel();
    const masters = pages.covers ? { masters: [...(doc.masters || []), Object.assign({ id: pages.covers, name: 'First page' }, (masterEntry(doc.pages[0].master) || {}).guides ? { guides: clone(masterEntry(doc.pages[0].master).guides) } : {})] } : {};
    send({ cmd: 'merged', doc: JSON.stringify(Object.assign({}, doc, { pages }, masters)) });
    const b = sheetsPlan('a4'), many = b.cols * b.rows; // small pages: badges, tickets
    showNotes([`${pages.length} ${pages.length === 1 ? 'page' : 'pages'} made. They open in a new window, ready to print or save.${left ? ` ${left} ${left === 1 ? 'row was' : 'rows were'} left out.` : ''}`]
      .concat(pages.length > 1 && many > 1 ? [`To save paper, use File > Print > Print several to a sheet there: ${many} of these fit on a sheet of A4.`] : []), many > 1 ? 12000 : 7000);
  }

  // ---- header, footer and page numbers, as in Publisher (0.3.71) -----------------------------
  // Insert > Header (Footer) opens the master page with the cursor in the header (footer) of the
  // page: a box in the margin with a stop in the middle and one at the right, so that Tab goes
  // to the centre and then to the right. Insert > Page number puts the number at the top or the
  // foot, left, centre or right, of every page using this master: into the same boxes. Measured
  // on what Publisher makes (tools/makeprobe12.ps1): the box is 21.6 pt high, 14.4 pt from the
  // edge of a page with 36 pt margins, 10 pt text, the stops at the middle and a point short of
  // the right. The boxes are master-page items marked with their role; a header or footer read
  // from a Publisher file is known by its place.
  const HF_H = 21.6;
  const hfTabs = () => { const L = layoutOf(current), w = doc.width - L.left - L.right - 5.76; return [{ pos: w / 2, align: 'center' }, { pos: w - 1, align: 'right' }]; };
  function newHeaderFooter(role) {
    const L = layoutOf(current);
    const body = newTextBody('');
    body.paras = [Object.assign({}, DEFAULT_PARA, { tabs: hfTabs(), runs: [newRun({ size: 10, text: '' })] })];
    return { kind: 'text', shape_type: 202, from_master: true, role, wrap: 'through', x: L.left, y: role === 'header' ? Math.max(0, L.top - HF_H) : Math.min(doc.height - L.bottom, doc.height - HF_H), w: doc.width - L.left - L.right, h: HF_H, text: body };
  }
  /** The header or footer on a page, if it has one. */
  const findHeaderFooter = (page, role) => headerFooterIn(doc.pages[page].shapes, layoutOf(page), role);
  function headerFooterIn(shapes, L, role) {
    const list = shapes.filter((s) => s.from_master && s.kind === 'text' && s.text && !s.rotation);
    return list.find((s) => s.role === role)
      || list.find((s) => !s.role && s.w > doc.width / 2 && (role === 'header' ? s.y > -2 && s.y + s.h <= Math.max(L.top, 36) + 2 : s.y >= doc.height - Math.max(L.bottom, 36) - 2 && s.y + s.h <= doc.height + 2)) || null;
  }
  const noWords = (s) => s.text.paras.every((p) => p.runs.every((r) => !r.field && !r.object && !/\S/.test(r.text || '')));
  let hfMade = null; // the box just made for typing in: gone again if nothing is typed
  /** Insert > Header / Footer: the master page, with the cursor in the header or footer. */
  function editHeaderFooter(role) {
    if (!doc || busy) return false;
    commitEdit();
    if (!masterMode) setMasterMode(true);
    const page = current;
    let s = findHeaderFooter(page, role);
    if (s) {
      s.role = role;
      sel = { page, shape: s, shapes: [s] };
    } else {
      const clean = !dirty;
      s = newHeaderFooter(role);
      addShape(s, false);
      hfMade = { seq: s.seq, undo: undoStack.length, clean };
    }
    if (sheets[page]) renderSheet(sheets[page]);
    const el = shapeEl(page, s), flow = el && el.querySelector('.op-flow');
    if (!flow) return false;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    startEdit(page, s, flow, null, { a: { p: 1e6, o: 1e9 }, b: { p: 1e6, o: 1e9 } });
    return true;
  }
  /** Leaving the master page: a header or footer with nothing in it goes (one that was only
   * looked at leaves no trace, not even an undo step). */
  function tidyHeaderFooter() {
    if (!doc) return;
    const made = hfMade;
    hfMade = null;
    let gone = false;
    doc.pages.forEach((pg, i) => {
      const keep = pg.shapes.filter((s) => !(s.from_master && ['header', 'footer'].includes(s.role) && s.text && noWords(s)));
      if (keep.length === pg.shapes.length) return;
      pg.shapes = keep;
      gone = true;
      redraw(i);
    });
    if (gone && made && undoStack.length === made.undo) {
      undoStack.pop();
      if (made.clean) setDirty(false);
      updateButtons();
    }
  }
  /** A line of a header or footer as its three parts: before, between and after its tabs. */
  function hfParts(p) {
    const parts = [[]];
    for (const r of p.runs) {
      if (r.field || r.object) { parts[parts.length - 1].push(r); continue; }
      String(r.text || '').split('\t').forEach((t, i) => {
        if (i && parts.length < 3) parts.push([]);
        else if (i) t = '\t' + t; // (a third tab stays in the last part)
        if (t) parts[parts.length - 1].push(Object.assign({}, r, { text: t }));
      });
    }
    // a line that is centred or on the right without tabs is one with its words in that part
    if (parts.length === 1 && (p.align === 'center' || p.align === 'right')) parts.unshift(...(p.align === 'center' ? [[]] : [[], []]));
    while (parts.length < 3) parts.push([]);
    return parts;
  }
  function setHfParts(p, parts, look) {
    const runs = [];
    let last = 2;
    while (last > 0 && !parts[last].length) last--;
    for (let i = 0; i <= last; i++) {
      if (i) runs.push(Object.assign({}, look, { text: '\t' }));
      runs.push(...parts[i]);
    }
    p.runs = runs.length ? runs : [Object.assign({}, look, { text: '' })];
    p.align = 'left';
    if (!(p.tabs && p.tabs.length >= 2)) p.tabs = hfTabs();
  }
  const plainLook = (r) => { const o = cleanRun(Object.assign({}, r, { text: '' })); delete o.field; delete o.object; delete o.link; return o; };
  /** Takes the page number out of a header or footer (and the dash 0.3.68 put before it). */
  function takeNumber(s) {
    let had = false;
    for (const p of s.text.paras) {
      if (!p.runs.some((r) => r.field === 'page')) continue;
      had = true;
      const look = plainLook(p.runs[0]);
      const parts = hfParts(p).map((part) => {
        if (!part.some((r) => r.field === 'page')) return part;
        const left = part.filter((r) => r.field !== 'page');
        const end = left[left.length - 1];
        if (end && !end.object) end.text = end.text.replace(/\s+\u2013\s+$|\s+$/, '');
        return left.filter((r) => r.object || r.text);
      });
      setHfParts(p, parts, look);
    }
    return had;
  }
  const NUMBER_PLACES = { tl: ['header', 0], tc: ['header', 1], tr: ['header', 2], bl: ['footer', 0], bc: ['footer', 1], br: ['footer', 2] };
  /** The master pages a page number goes on: the one of page i, and with a left and a right one,
   * both. Each { id, page (one that uses it, or -1), shapes, L }. */
  function numberHomes(i) {
    const id = masterOf(i), pair = masterPair();
    const ids = pair && (id === pair.left || id === pair.right) ? [pair.right, pair.left] : [id];
    return ids.map((m) => {
      const page = m === id ? i : doc.pages.findIndex((p) => p.master === m);
      if (page < 0) { const e = masterEntry(m, true); if (!e.shapes) e.shapes = []; }
      return { id: m, page, shapes: page < 0 ? masterEntry(m).shapes : doc.pages[page].shapes, L: layoutOf(page < 0 ? i : page) };
    });
  }
  const isNumber = (r) => r.field === 'page';
  /** The paragraphs of an object (a table's: those of its cells). */
  const wordsOf = (s) => (s.table ? s.table.cells.flatMap((c) => c.paras || []) : s.text && !s.wordart ? s.text.paras : []);
  /** The page numbers of a master page that are in boxes of their own, not in its header or footer. */
  function otherNumbers(home) {
    const hf = ['header', 'footer'].map((role) => headerFooterIn(home.shapes, home.L, role));
    return leaves(home.shapes.filter((s) => s.from_master)).filter((s) => !hf.includes(s) && wordsOf(s).some((p) => p.runs.some(isNumber)));
  }
  const placeIn = (home) => {
    for (const [at, [role, n]] of Object.entries(NUMBER_PLACES)) {
      const s = headerFooterIn(home.shapes, home.L, role);
      if (s && s.text.paras.some((p) => hfParts(p)[n].some(isNumber))) return at;
    }
    return null;
  };
  /** Where the page number is on the current page: 'tl'...'br', 'bo' (at the bottom, on the outside
   * edge of left and right pages), 'own' (in a box somewhere else), or null. */
  function pageNumberPlace() {
    if (!doc || !(masterOf(current) > 0)) return null;
    const pair = masterPair(), id = masterOf(current), here = { id, page: current, shapes: doc.pages[current].shapes, L: layoutOf(current) }, at = placeIn(here);
    if (at && pair && (id === pair.left || id === pair.right)) {
      const o = id === pair.left ? pair.right : pair.left, other = placeIn({ id: o, shapes: masterItems(o), L: here.L });
      if ((id === pair.right ? at + other : other + at) === 'brbl') return 'bo';
    }
    return at || (otherNumbers(here).length ? 'own' : null);
  }
  /** Takes the page number off a master page, wherever it is. */
  function takeNumbers(home) {
    const drop = (s) => { const i = home.shapes.indexOf(s); if (i >= 0) home.shapes.splice(i, 1); };
    for (const role of ['header', 'footer']) {
      const s = headerFooterIn(home.shapes, home.L, role);
      if (s && takeNumber(s) && noWords(s)) drop(s);
    }
    for (const s of otherNumbers(home)) { // (0.4.16: boxes made on the master page, or in Publisher)
      for (const p of wordsOf(s)) {
        if (!p.runs.some(isNumber)) continue;
        const look = plainLook(p.runs[0]);
        p.runs = p.runs.filter((r) => !isNumber(r));
        // ("Page", "- -" and "of" say nothing without their number)
        if (p.runs.every((r) => !r.field && !r.object) && /^[\s\-\u2013\u2014|/().,:]*(?:(?:page|tudalen|p|t|tud|of|o)\b[\s\-\u2013\u2014|/().,:]*)*$/i.test(p.runs.map((r) => r.text || '').join(''))) p.runs = [];
        if (!p.runs.length) p.runs = [Object.assign({}, look, { text: '' })];
      }
      if (s.kind === 'text' && !s.fill && !s.line && !s.border_art && noWords(s)) drop(s);
    }
  }
  function putNumber(home, at) {
    const [role, n] = NUMBER_PLACES[at];
    let s = headerFooterIn(home.shapes, home.L, role);
    if (!s) {
      s = newHeaderFooter(role);
      s.seq = nextSeq++;
      let j = 0;
      home.shapes.forEach((x, i) => { if (x.from_master) j = i + 1; });
      home.shapes.splice(j, 0, s);
    }
    s.role = role;
    const p = s.text.paras[0], look = plainLook(p.runs[0] || DEFAULT_RUN), parts = hfParts(p);
    const beside = parts[n][parts[n].length - 1];
    if (beside) parts[n].push(Object.assign({}, plainLook(beside), { text: ' ' }));
    parts[n].push(Object.assign({}, beside ? plainLook(beside) : look, { text: '#', field: 'page' }));
    setHfParts(p, parts, look);
  }
  /** Insert > Page number: puts it at a place ('tl' top left ... 'br' bottom right, 'bo' bottom,
   * on the outside edge) on every page that uses this page's master, instead of where it was;
   * null takes it off. */
  function setPageNumber(at) {
    if (!doc || (at != null && at !== 'bo' && !Object.prototype.hasOwnProperty.call(NUMBER_PLACES, at))) return false;
    commitEdit();
    const page = masterPage();
    if (page < 0) { showNotes(['No page uses a master page, so there is nowhere to put the page number. Choose one in Page Design > Master pages first.'], 7000); return false; }
    pushUndo(null);
    masterBase = null;
    if (at === 'bo' && !sidesKept()) clearSides(); // (left over: the pages don't follow it)
    const id = masterOf(page), side = sideOf(page), was = masterPair(), mine = masterPeers(page);
    let made = at === 'bo' && !(was && (id === was.left || id === was.right)), oneSide = false;
    const front = firstIsDifferent() && (masterEntry(masterOf(0)) || {}).first ? 0 : -1;
    // (only one left and right pair can be marked: the one in use stays that)
    const taken = was && doc.pages.some((p) => p.master === was.left || p.master === was.right);
    if (made && !taken) {
      // a left and a right master page that are there already, but aren't marked (a Publisher file's)
      const over = [...new Set(doc.pages.filter((p, i) => i !== front && sideOf(i) !== side).map((p) => p.master))], other = over.length === 1 && over[0] > 0 && over[0] !== id ? over[0] : 0;
      if (page !== front && other && doc.pages.every((p, i) => (p.master !== id || sideOf(i) === side) && (p.master !== other || sideOf(i) !== side))) {
        if (side === 'right') setSides(id, other); else setSides(other, id);
        made = false;
      }
    }
    // (a cover, or pages on one side only beside others with a master page of their own: the number
    // goes on that edge, and there is nothing for a master page of the other side to be used by)
    if (made && mine.length < doc.pages.length && mine.every((i) => sideOf(i) === side) && (page === front || doc.pages.some((p, i) => i !== front && p.master > 0 && p.master !== id))) { made = false; oneSide = true; }
    let extra = 0;
    if (made) {
      // a master page for each side: this one for the right-hand pages, one like it for the left
      const left = likeMaster(id, masterName(id) + ', left-hand'), flip = masterPeers(page).filter((i) => sideOf(i) === 'left');
      if (taken) extra = left; else setSides(id, left);
      if (flip.length) useMaster(flip, left);
    }
    const homes = extra ? [id, extra].map((m) => numberHomes(doc.pages.findIndex((p) => p.master === m))[0]) : numberHomes(page);
    for (const home of homes) {
      takeNumbers(home);
      if (at != null) putNumber(home, at !== 'bo' ? at : (extra ? home.id === id : oneSide ? side === 'right' : home.id === masterPair().right) ? 'br' : 'bl');
    }
    sel = null;
    textSel = null;
    hideSel();
    let used = 0;
    for (const home of homes) {
      if (home.page < 0) continue;
      const peers = masterPeers(home.page);
      used += peers.length;
      spreadMaster(home.page, peers);
      redraw(home.page);
    }
    setDirty(true);
    if (masterMode) updateMasterBar();
    updateButtons();
    syncToolbar();
    const notes = [];
    if (extra) notes.push(`${masterName(id)} is for its right-hand pages now, and ${masterName(extra)} for its left-hand ones. If you add pages before them, choose their master pages again.`);
    else if (made) notes.push('Left-hand and right-hand pages have a master page each now, so that the number can be on the outside edge. A header or footer is typed on each of them.');
    if (at != null && used < doc.pages.length) notes.push(`Page numbers added to the ${used} page${used === 1 ? '' : 's'} that use the same master page as this one. For the others, go to one of them and choose Page number again.`);
    if (notes.length) showNotes(notes, 9000);
    return true;
  }
  /** "Show page number on first page": off for a cover. */
  function setFirstNumber(show) {
    if (!doc) return;
    commitEdit();
    pushUndo(null);
    if (show) delete doc.hide_first_number; else doc.hide_first_number = true;
    setDirty(true);
    redraw(0);
  }
  // ---- sections (0.3.94): pages with numbers of their own, as in Publisher
  // A page may start a section (page.section: { format, start }); it goes on to the page before
  // the next one that does. The first page's numbering is the publication's own.
  /** The first and last page of the section page i is in. */
  function sectionOf(i) {
    let a = i, b = i;
    while (a > 0 && !doc.pages[a].section) a--;
    while (b + 1 < doc.pages.length && !doc.pages[b + 1].section) b++;
    return [a, b];
  }
  const hasSections = () => !!doc && doc.pages.some((p, i) => i > 0 && p.section);
  /** How the numbers are written in a section that starts with page a: { format, start } (start 0:
   * it carries on from the page before). */
  function numbersOf(a) {
    const s = a > 0 && doc.pages[a].section;
    return s ? { format: s.format || '', start: s.start || 0 } : { format: doc.number_format || '', start: doc.number_start || 1 };
  }
  function setSection(a, format, start) {
    if (a > 0) {
      const s = {};
      if (format) s.format = format;
      if (start) s.start = start;
      doc.pages[a].section = s;
      return;
    }
    if (format) doc.number_format = format; else delete doc.number_format;
    if (start > 1) doc.number_start = start; else delete doc.number_start;
  }
  function renumbered() {
    setDirty(true);
    labelSections();
    doc.pages.forEach((p, i) => redraw(i));
  }
  /** How page numbers are written ('' 1 2 3, 'i', 'I', 'a', 'A') and the first one, in the section
   * of the page being worked on (start 0: carries on from the page before). */
  function setNumberStyle(change) {
    if (!doc) return false;
    const [a] = sectionOf(current), now = numbersOf(a);
    const f = 'format' in change ? change.format : now.format;
    const n = 'start' in change ? Math.round(change.start) : now.start;
    if (!['', 'i', 'I', 'a', 'A'].includes(f) || !(n >= (a > 0 ? 0 : 1) && n <= 9999)) return false;
    if (f === now.format && n === now.start) return true;
    commitEdit();
    pushUndo(null);
    setSection(a, f, n);
    renumbered();
    return true;
  }
  /** Page i starts a section, or no longer does. A new one looks the same until its numbers are
   * changed: written alike, and carrying on. */
  function toggleSection(i) {
    if (!doc || !(i > 0) || i >= doc.pages.length) return;
    commitEdit();
    const on = !doc.pages[i].section, was = numbersOf(sectionOf(i)[0]).format;
    pushUndo(null);
    if (on) setSection(i, was, 0); else delete doc.pages[i].section;
    renumbered();
    announce(on ? `A new section starts on page ${i + 1}` : `Page ${i + 1} is in the section before it again`);
  }
  /** Page i is going (deleted, or moved away): the section it starts starts with the next page. */
  function passSection(i) {
    const s = i > 0 && doc.pages[i].section, next = doc.pages[i + 1];
    if (!s) return;
    delete doc.pages[i].section;
    if (next && !next.section) next.section = s;
  }
  /** The list of pages: a line where a section starts, and what a page's number is. */
  function labelSections() {
    const any = hasSections();
    for (const t of thumbs) {
      const starts = t.index > 0 && !!(doc.pages[t.index] && doc.pages[t.index].section);
      t.el.classList.toggle('section', starts);
      t.el.title = `Page ${t.index + 1}${any ? `, numbered ${OpenPub.pageText(doc, t.index + 1)}` : ''}${starts ? ' (a new section starts here)' : ''} (drag to move it)`;
    }
  }
  /** The Page number menu: what is chosen now. */
  function fillPageNumbers() {
    const at = pageNumberPlace();
    for (const b of document.querySelectorAll('#pnpop [data-pn]')) b.setAttribute('aria-pressed', String(b.dataset.pn === at));
    $('pnhere').disabled = !(editing || cellsHere() || (single() && sel.shape.text && !sel.shape.wordart && (sel.shape.kind === 'text' || sel.shape.kind === 'shape')));
    $('pnfirst').setAttribute('aria-checked', String(!(doc && doc.hide_first_number)));
    $('pnoff').disabled = !at;
    if (!doc) return;
    const [a, b] = sectionOf(current), now = numbersOf(a);
    for (const e of document.querySelectorAll('#pnpop [data-pf]')) e.setAttribute('aria-pressed', String(e.dataset.pf === now.format));
    $('pnstart').value = String(now.start || OpenPub.numbering(doc, a + 1).n);
    $('pnwhich').hidden = !hasSections();
    $('pnwhich').textContent = a === b ? `Numbers on page ${a + 1}` : `Numbers on pages ${a + 1} to ${b + 1}`;
    $('pnsection').disabled = !(current > 0);
    $('pnsection').setAttribute('aria-checked', String(current > 0 && !!doc.pages[current].section));
    $('pncarry').hidden = !(a > 0);
    $('pncarry').setAttribute('aria-checked', String(!now.start));
  }
  /** The stretch of a paragraph around `pos` that has the link `link`. */
  function linkExtent(owner, pos, link) {
    const para = owner.paras[Math.min(pos.p, owner.paras.length - 1)];
    let at = 0, a = null, b = null;
    for (const r of para.runs) {
      const n = visLen(r);
      if (r.link === link) {
        if (a == null) a = at;
        b = at + n;
      } else if (a != null) {
        if (b >= pos.o) break;
        a = null;
        b = null;
      }
      at += n;
    }
    return a == null || b < pos.o ? null : { a: { p: pos.p, o: a }, b: { p: pos.p, o: b } };
  }
  function linkCommand() {
    if (!doc || busy) return;
    let resume = null;
    if (editing) {
      captureSelection();
      // (a linked box has no mark: its text is found again by the box, 0.4.15)
      resume = editMark() || (editing.owner._commit ? { linked: true, page: editing.page, shape: editing.shape, sel: caretNow(), from: editing.owner._range && editing.owner._range[0] } : null);
      commitEdit();
    }
    let text = null, was = '';
    if (textSel) {
      const owner = liveOwner(textSel.page, textSel.shape, textSel.owner);
      let a = textSel.a, b = textSel.b;
      const ranged = a.p !== b.p || b.o > a.o;
      const cur = runAt(owner, { p: a.p, o: a.o + (ranged ? 1 : 0) });
      was = (cur && cur.link) || '';
      if (!ranged) {
        const ext = was ? linkExtent(owner, a, was) : null;
        // (0.4.15) only a cursor: the words to show are asked for as well
        if (ext) { a = ext.a; b = ext.b; } else was = '';
      }
      const line = a.p === b.p && owner.paras[a.p] ? paraText(owner.paras[a.p]).slice(a.o, b.o) : null;
      text = { owner, shape: textSel.shape, page: textSel.page, a, b, cursor: a.p === b.p && a.o === b.o, words: line != null && !/[\uFFFC\n]/.test(line) ? line : null };
    } else if (sel) {
      const linked = sel.shapes.find((s) => s.link);
      was = linked ? linked.link : '';
    } else {
      showNotes(['Select some words or an object first, then press Ctrl+K to link them to a web page.'], 7000);
      return;
    }
    closeMenus();
    hideCtx();
    linkFor = { text, resume, back: document.activeElement };
    $('linkq').textContent = !text ? 'Link this object' : text.cursor ? 'Put in a link' : 'Link these words';
    $('linkwordsrow').hidden = !text || text.words == null;
    $('linkwords').value = (text && text.words) || '';
    $('linkwords').placeholder = text && text.cursor ? 'the address, if you leave this empty' : '';
    $('linkd').textContent = LINK_HELP;
    $('linkd').classList.remove('bad');
    showLinkIn('linkaddr', was);
    $('linkaskdel').hidden = !was;
    $('linkask').hidden = false;
    if ($('linkaddrto').value !== 'web') { $('linkaddrto').focus(); return; }
    $('linkaddr').focus();
    $('linkaddr').select();
  }
  function answerLink(kind) {
    const f = linkFor;
    if (!f || !linkAskOpen()) return;
    const u = kind === 'set' ? linkIn('linkaddr') : null;
    if (kind === 'set' && !u) {
      // (it stays open: the address can be put right)
      $('linkd').textContent = 'That isn\u2019t a web address or an e-mail address. Try one like https://www.bbc.co.uk or name@school.org.';
      $('linkd').classList.add('bad');
      $('linkaddr').focus();
      return;
    }
    let end = null;
    linkFor = null;
    $('linkask').hidden = true;
    if (kind !== 'cancel') {
      if (f.text) {
        textSel = { owner: liveOwner(f.text.page, f.text.shape, f.text.owner), shape: f.text.shape, page: f.text.page, a: f.text.a, b: f.text.b };
        const flat = (x) => x.replace(/\s+/g, ' ').trim(), typed = flat($('linkwords').value);
        // (the words are new or others: they go in, in the look of the place)
        if (u && f.text.words != null && (f.text.cursor || (typed && typed !== flat(f.text.words)))) {
          // (spaces selected with the words stay where they are)
          const w = f.text.words, t = Object.assign({}, f.text);
          if (w.trim()) {
            t.a = { p: t.a.p, o: t.a.o + w.length - w.trimStart().length };
            t.b = { p: t.b.p, o: t.b.o - (w.length - w.trimEnd().length) };
          }
          end = putLinked(t, typed || linkWords(), u);
        }
        else if (u) format({ link: u, underline: true, color: LINK_BLUE });
        else format({ link: null, underline: false, color: (c) => (String(c).toLowerCase() === LINK_BLUE ? '#000000' : c) });
      } else setLink(u);
    }
    if (f.resume) {
      const at = end || (f.text && f.text.b);
      if (f.resume.linked) {
        // (the words put in may have gone on into the next box: found by their place in the story)
        const m = f.resume, r = m.from, s = at ? { a: at, b: at } : m.sel, g = (q) => (q.p === 0 ? { p: r.p, o: r.o + q.o } : { p: r.p + q.p, o: q.o });
        if (s && r && chainOf(m.shape)) resumeStory(m, { a: g(s.a), b: g(s.b) });
        else {
          const flow = chainFlow(m.page, m.shape);
          if (flow) startEdit(m.page, m.shape, flow, null, s || TEXT_END);
        }
      } else resumeEdit(Object.assign({}, f.resume, at ? { sel: { a: at, b: at } } : {}));
      // (what is typed after a link that was put in isn't part of it)
      if (end && f.text.cursor && editing) nextLook(end.look);
    }
    else if (f.back && f.back.isConnected && f.back !== document.body) f.back.focus();
    else view.focus();
  }
  /** What to show for a link without words of its own: the address as typed, or the page. */
  function linkWords() {
    const l = $('linkaddrto');
    return l.value === 'web' ? $('linkaddr').value.trim() : (l.selectedOptions[0] || {}).textContent || 'Link';
  }
  /** Puts linked words in place of `t.a` to `t.b` of a paragraph, as one step. Where they end. */
  function putLinked(t, words, link) {
    const many = storyPagesOf([t.shape]);
    if (many) pushUndo(); else pushUndo(t.page);
    const owner = textSel.owner, para = owner.paras[t.a.p], from = runAt(owner, { p: t.a.p, o: t.a.o + (t.cursor ? 0 : 1) }) || para.runs.find((r) => !r.object) || newRun();
    const run = Object.assign({}, from, { text: words, link, underline: true, color: LINK_BLUE });
    for (const k of ['sc', 'field', 'object', 'guide', 'underline_style']) delete run[k];
    const [left, rest] = splitRuns(para.runs, t.a.o), right = splitRuns(rest, t.b.o - t.a.o)[1];
    para.runs = [...left, run, ...right].filter((r) => r.object || r.field || r.text);
    commitViews([owner]);
    if (many) many.forEach(rerender); else rerender(t.page);
    const own = String(from.color).toLowerCase() === LINK_BLUE && from.link;
    return { p: t.a.p, o: t.a.o + words.length, look: { link: null, underline: own ? false : !!from.underline, color: own ? '#000000' : from.color } };
  }
  function linkKey(e) {
    const stops = ['linkwords', 'linkaddrto', 'linkaddr', 'linkaskok', 'linkaskdel', 'linkaskcancel'].map($).filter((b) => b.offsetParent);
    if (e.key === 'Escape') { e.preventDefault(); answerLink('cancel'); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); answerLink('set'); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const at = stops.indexOf(document.activeElement);
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else if ((e.ctrlKey || e.metaKey) && !['a', 'c', 'v', 'x', 'z', 'y'].includes(e.key.toLowerCase())) e.preventDefault();
  }
  // Links to a page of the publication (0.3.64; on objects and to the first, last, next and
  // previous page since 0.3.96), as Publisher has them: "page:<id>" stays with its page when pages
  // are moved, "page:next" is counted from the page the link is on. After the last page comes the first.
  const LINK_TO = [['page:first', 'First page'], ['page:last', 'Last page'], ['page:next', 'Next page'], ['page:back', 'Page before']];
  const isPageLink = (link) => /^page:(\d{1,9}|first|last|next|back)$/.test(link || '');
  /** The page such a link goes to from page `from` (its place among the pages now), or -1. */
  function pageOfLink(link, from) {
    if (!doc || !isPageLink(link)) return -1;
    const to = link.slice(5), n = doc.pages.length, at = from >= 0 && from < n ? from : current;
    if (/\d/.test(to)) return +to ? doc.pages.findIndex((p) => p.id === +to) : -1;
    return { first: 0, last: n - 1, next: (at + 1) % n, back: (at + n - 1) % n }[to];
  }
  /** Goes where a link on page `from` goes: to the page, or the program opens the address (after asking). */
  function followLink(link, from) {
    const to = pageOfLink(link, from);
    if (to >= 0) goTo(to);
    else if (!/^page:/.test(link)) send({ cmd: 'openLink', url: link });
    else showNotes(['The page this links to is no longer in the publication.'], 5000);
  }
  /** The link of the object under a point: its own, or that of a group it is in. */
  function objectLinkAt(t, shape) {
    for (let n = t; n && n.nodeType === 1 && !n.classList.contains('sheet'); n = n.parentElement) if (n.opShape && n.opShape.link) return n.opShape.link;
    return shape.link || null;
  }
  /** The number that stands for a page in a link: a page made here gets one when it is first linked to. */
  function pageId(i) {
    const p = doc.pages[i];
    if (!p.id) p.id = 1 + Math.max(0, ...everyPage().map((x) => x.id || 0));
    return p.id;
  }
  /** Fills a "Link to" list (`id` + 'to') and the address box under it for a link ('' for none yet). */
  function showLinkIn(id, link) {
    const list = $(id + 'to'), at = pageOfLink(link, current), rows = [['web', 'A web page or e-mail address'], ...LINK_TO];
    doc.pages.forEach((p, i) => rows.push(['at:' + i, 'Page ' + (i + 1)]));
    const own = LINK_TO.some(([v]) => v === link) ? link : at >= 0 ? 'at:' + at : 'web';
    // (a page that has been deleted: said so, and kept until something else is chosen)
    if (isPageLink(link) && at < 0) rows.push([link, 'A page that was deleted']);
    list.textContent = '';
    for (const [v, t] of rows) list.appendChild(new Option(t, v));
    list.value = isPageLink(link) && at < 0 ? link : own;
    $(id).value = isPageLink(link) ? '' : link;
    linkRow(id);
  }
  /** Shows the address box when it is an address that is linked to. */
  function linkRow(id) {
    $(id).closest('label').hidden = $(id + 'to').value !== 'web';
  }
  /** The link chosen there (null: the address isn't one). */
  function linkIn(id) {
    const v = $(id + 'to').value;
    return v === 'web' ? normalLink($(id).value) : v.startsWith('at:') ? (doc.pages[+v.slice(3)] ? 'page:' + pageId(+v.slice(3)) : null) : v;
  }
  /** Calls `fn` with every object and every run of words that has a link. */
  function eachLinked(shapes, fn) {
    for (const s of shapes || []) {
      if (s.link) fn(s);
      for (const o of [s.text, ...(s.table ? s.table.cells : [])]) for (const p of (o && o.paras) || []) for (const r of p.runs || []) {
        if (r.link) fn(r);
        if (r.object) eachLinked([r.object], fn);
      }
      eachLinked(s.children, fn);
    }
  }
  /** Objects from another publication: a link to one of ITS pages would go to some page of this one. */
  function dropPageLinks(shapes) {
    eachLinked(shapes, (x) => { if (/^page:\d/.test(x.link)) delete x.link; });
  }
  /** The address of the linked words under a point of the page, if any. */
  function linkAt(t) {
    for (let n = t; n && n.nodeType === 1 && !n.classList.contains('op-flow'); n = n.parentElement) if (n.opLink) return n.opLink;
    return null;
  }
  // the sizes of Publisher's font size list
  const SIZES = [6, 7, 8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72, 96, 144];
  function stepSize(dir) {
    format({
      size: (v) => {
        const cur = v || 10;
        if (dir > 0) return SIZES.find((s) => s > cur + 0.01) || Math.min(999, cur + 12);
        return [...SIZES].reverse().find((s) => s < cur - 0.01) || Math.max(1, cur - 1);
      },
    });
  }

  // ---- format painter ---------------------------------------------------------------------------
  // Copies a look: the text's (font, size, bold, italic, underline, strikethrough, raised or
  // lowered, colour) and, from a selected object, its fill, outline and shadow. Then selecting
  // text (or clicking a word) gives it the text's look; clicking an object gives it all of it.
  const TEXT_LOOK = ['font', 'size', 'bold', 'italic', 'underline', 'underline_style', 'strike', 'script', 'color', 'caps', 'effect', 'tracking', 'highlight', 'letters'];
  const shapeLook = (s) => ({ fill: s.fill ? clone(s.fill) : null, line: s.line ? clone(s.line) : null, shadow: s.shadow ? clone(s.shadow) : null, soft_edge: s.soft_edge || null, soft_fit: !!s.soft_fit, glow: s.glow ? clone(s.glow) : null, bevel: s.bevel ? clone(s.bevel) : null, reflection: s.reflection ? clone(s.reflection) : null, extrude: s.extrude ? clone(s.extrude) : null, kind: s.kind });
  /** Gives a paragraph the look of another: its lines, indents, list and style. */
  function paraLook(p, q) {
    for (const k of PARA_KEYS) if (q[k] != null) p[k] = q[k]; else delete p[k];
    const start = p.bullet && q.bullet && p.bullet.number === q.bullet.number ? p.bullet.start : null;
    if (q.bullet) { p.bullet = clone(q.bullet); if (start != null) p.bullet.start = start; delete p.drop; } else delete p.bullet;
    if (q.style) p.style = q.style; else delete p.style;
  }
  /** Whether a captured look has anything for an object. */
  function takesLook(shape, t) {
    return leaves([shape]).some((s) => (t.text && (s.wordart || owners(s).length)) || (t.look && s.kind !== 'table' && !s.wordart === (t.look.kind !== 'wordart')));
  }
  /** The look of the text at the cursor and (with one object selected, not typing) the object's:
   * { text, look }, or null when there's nothing to copy. */
  function captureLook() {
    if (editing) captureSelection();
    const st = currentStyle();
    let text = st ? Object.fromEntries(TEXT_LOOK.filter((k) => st[k] !== undefined).map((k) => [k, st[k]])) : null;
    // (0.4.15) and its paragraph's: bullets, indents and spacing
    const para = st ? Object.fromEntries([...PARA_KEYS, 'bullet', 'style'].filter((k) => st.para[k] != null).map((k) => [k, clone(st.para[k])])) : null;
    if (para && para.bullet) delete para.bullet.start;
    let look = null;
    if (!editing && single() && sel.shape.wordart) {
      const s = sel.shape, w = s.wordart;
      text = { font: w.font, bold: !!w.bold, italic: !!w.italic };
      look = Object.assign(shapeLook(s), { kind: 'wordart' });
    } else if (!editing && sel && sel.shapes.length === 1 && sel.shape.kind !== 'table' && sel.shape.kind !== 'group') {
      look = shapeLook(sel.shape);
    }
    return text || look ? { text, look, para } : null;
  }
  /** Gives `shape`, on `page`, a captured look (no undo step, no redraw). */
  function applyLook(shape, t, page) {
    if (shape.kind === 'group') { for (const s of shape.children || []) applyLook(s, t); return; }
    // (letters of WordArt take the look of other WordArt; an object, that of an object)
    if (t.look && shape.kind !== 'table' && !shape.wordart === (t.look.kind !== 'wordart')) {
      // (a picture or line has no fill of its own to take)
      if (shape.kind !== 'picture' && shape.kind !== 'line' && t.look.kind !== 'line') {
        if (t.look.fill) shape.fill = clone(t.look.fill); else delete shape.fill;
      }
      if (t.look.line) shape.line = clone(t.look.line); else if (shape.kind !== 'line') delete shape.line;
      if (t.look.shadow) shape.shadow = clone(t.look.shadow); else delete shape.shadow;
      if (t.look.soft_edge) shape.soft_edge = t.look.soft_edge; else delete shape.soft_edge;
      // (on letters or a box thinner than the one it was copied from)
      if (t.look.soft_edge) shape.soft_fit = true; else delete shape.soft_fit;
      if (t.look.reflection) shape.reflection = clone(t.look.reflection); else delete shape.reflection;
      if (t.look.glow) shape.glow = clone(t.look.glow); else delete shape.glow;
      if (t.look.bevel && OpenPub.canBeBevelled(shape)) shape.bevel = clone(t.look.bevel); else delete shape.bevel;
      if (t.look.extrude && OpenPub.canBeSolid(shape)) shape.extrude = clone(t.look.extrude); else delete shape.extrude;
    }
    // (a linked box: the words that are in it)
    const f = page != null && shape.text && chainFlow(page, shape), bodies = owners(shape).map((o) => (f && o === shape.text ? f.opOwner : o));
    if (t.text && !shape.wordart) for (const o of bodies) for (const p of o.paras) {
      applyRuns(p, 0, 1e9, (r) => { Object.assign(r, t.text); if (t.text.color) delete r.sc; });
      if (t.para) { uncut(p); paraLook(p, t.para); }
    }
    commitViews(bodies);
    if (t.text && shape.wordart) {
      if (t.text.font) shape.wordart.font = t.text.font;
      shape.wordart.bold = !!t.text.bold;
      shape.wordart.italic = !!t.text.italic;
    }
  }
  /** Gives objects of a page a look, as one step; the pages their text goes on to are redrawn too. */
  function lookOn(page, shapes, t) {
    const many = storyPagesOf(shapes);
    if (many) pushUndo(); else pushUndo(page);
    for (const s of shapes) applyLook(s, t, page);
    for (const i of new Set([page, ...(many || [])])) rerender(i);
  }
  // Word's keys: Ctrl+Shift+C copies the look, Ctrl+Shift+V gives it to the selected text or objects
  let copiedLook = null;
  function copyLook() {
    const t = captureLook();
    if (!t) { showNotes(['Click in some text or select an object first, then Ctrl+Shift+C copies its look.'], 5000); return false; }
    copiedLook = t;
    showNotes(['Look copied: select text or objects, then Ctrl+Shift+V.'], 3000);
    return true;
  }
  function pasteLook() {
    if (!copiedLook) { showNotes(['Copy a look first: Ctrl+Shift+C (or use the Format painter).'], 4000); return false; }
    if (editing) {
      captureSelection();
      if (!textSel || (textSel.a.p === textSel.b.p && textSel.a.o === textSel.b.o)) { showNotes(['Select the text to give the look to first.'], 4000); return false; }
      if (copiedLook.text) giveLook(copiedLook);
      return true;
    }
    if (!sel) return false;
    if (cellsHere() && copiedLook.text) { giveLook(copiedLook); return true; } // (only the cells that are selected)
    if (!sel.shapes.some((s) => takesLook(s, copiedLook))) { showNotes([NO_LOOK], 5000); return false; }
    lookOn(sel.page, sel.shapes, copiedLook);
    syncToolbar();
    return true;
  }
  const NO_LOOK = 'There is nothing in that look for this object to take.';
  /** Gives the words that are selected a look; and their paragraphs, where all of one is selected
   * or more than one is (as in Word: part of a line keeps its line as it is). */
  function giveLook(t) {
    let whole = !textSel;
    if (textSel) {
      const { a, b } = textSel, ps = editing ? readFlow(editing.flow, editing.owner.paras) : textSel.owner.paras;
      whole = a.p !== b.p || (a.o === 0 && !!ps[a.p] && b.o >= paraText(ps[a.p]).length);
    }
    format(Object.assign({}, t.text, t.para && whole ? { para: (p) => paraLook(p, t.para) } : {}));
  }
  /** `keep` (a double-click on the button, as in Office): it stays in the hand until Esc. */
  function armPainter(keep) {
    if (!doc) return;
    keep = keep === true;
    if (tool && tool.kind === 'paint') { cancelTool(); if (!keep) return; }
    const got = captureLook();
    if (!got) { showNotes(['Click in some text or select an object first: the painter copies its look.'], 5000); return; }
    closeMenus();
    cancelTool();
    holdPainter(got, keep);
  }
  function holdPainter({ text, look, para }, keep) {
    tool = { kind: 'paint', text, look, para, down: false, keep };
    document.body.classList.add('painting');
    $('painter').classList.add('on');
    $('painter').setAttribute('aria-pressed', 'true');
    $('toolhint').firstChild.textContent = text ? 'Select the text to give this look (or click a word), or click an object. Esc to cancel.' : 'Click an object to give it this look. Esc to cancel.';
    $('toolhint').hidden = false;
    updateSelInfo('Format painter – Esc to cancel');
  }
  /** The painter's click on an object: its look (fill, outline, shadow; its text's look too). */
  function paintShape(page, shape) {
    const t = tool;
    cancelTool();
    if (!t || !doc.pages[page]) return;
    commitEdit();
    if (!takesLook(shape, t)) { showNotes([NO_LOOK], 5000); if (t.keep) holdPainter(t, true); return; }
    lookOn(page, [shape], t);
    select(page, shape);
    if (t.keep) holdPainter(t, true);
  }
  /** The painter on text being typed: the selected text (or the word at the cursor) takes the look. */
  function paintSelection() {
    if (!tool || tool.kind !== 'paint' || !tool.text || !editing) return false;
    const s = window.getSelection();
    if (!s.rangeCount || !editing.flow.contains(s.anchorNode)) return false;
    if (s.isCollapsed) wordAtCaret(s);
    if (s.isCollapsed) return false;
    const t = tool;
    cancelTool();
    captureSelection();
    giveLook(t);
    if (t.keep) holdPainter(t, true);
    return true;
  }
  /** Selects the word around a collapsed selection (letters, digits, apostrophes and hyphens). */
  function wordAtCaret(s) {
    const node = s.anchorNode;
    if (!node || node.nodeType !== 3) return;
    const t = node.nodeValue, inWord = (c) => /[\p{L}\p{N}'’­-]/u.test(c || '');
    let a = s.anchorOffset, b = s.anchorOffset;
    while (a > 0 && inWord(t[a - 1])) a--;
    while (b < t.length && inWord(t[b])) b++;
    if (b > a) s.setBaseAndExtent(node, a, node, b);
  }

  // ---- shapes gallery, align and flip, page setup ----------------------------------------------

  // Office shape types (the numbers of the drawing format), by family
  const GALLERY = [
    // (a line's third is its arrowheads: at the end, or at both; its name says which way to draw it)
    ['Lines', [[20, 'Line'], [20, 'Arrow', 'end'], [20, 'Double arrow', 'both'], [34, 'Elbow connector'], [34, 'Elbow arrow', 'end'], [38, 'Curved connector'], [38, 'Curved arrow', 'end']]],
    ['Basic shapes', [[1, 'Rectangle'], [2, 'Rounded rectangle'], [3, 'Ellipse'], [5, 'Triangle'], [6, 'Right-angled triangle'], [4, 'Diamond'], [7, 'Parallelogram'], [8, 'Trapezoid'], [56, 'Pentagon'], [9, 'Hexagon'], [10, 'Octagon'], [11, 'Cross'], [16, 'Cube'], [22, 'Cylinder'], [84, 'Bevel'], [23, 'Ring'], [65, 'Folded corner'], [96, 'Smiley face'], [74, 'Heart'], [73, 'Lightning bolt'], [183, 'Sun'], [184, 'Moon'], [57, 'No symbol'], [19, 'Arc'], [185, 'Square brackets'], [186, 'Curly brackets']]],
    ['Block arrows', [[13, 'Right arrow'], [66, 'Left arrow'], [68, 'Up arrow'], [67, 'Down arrow'], [69, 'Left-right arrow'], [70, 'Up-down arrow'], [76, 'Four-way arrow'], [91, 'Bent arrow'], [101, 'U-turn arrow'], [102, 'Curved right arrow'], [103, 'Curved left arrow'], [104, 'Curved up arrow'], [105, 'Curved down arrow'], [15, 'Pentagon arrow'], [55, 'Chevron'], [78, 'Right arrow callout']]],
    ['Flowchart', [[109, 'Process'], [116, 'Terminator'], [110, 'Decision'], [111, 'Data'], [114, 'Document'], [117, 'Preparation'], [118, 'Manual input'], [119, 'Manual operation'], [120, 'Connector']]],
    ['Stars and banners', [[187, '4-point star'], [12, '5-point star'], [58, '8-point star'], [59, '16-point star'], [92, '24-point star'], [60, '32-point star'], [71, 'Explosion 1'], [72, 'Explosion 2'], [53, 'Ribbon down'], [54, 'Ribbon up'], [64, 'Wave'], [98, 'Horizontal scroll'], [97, 'Vertical scroll']]],
    ['Callouts', [[61, 'Rectangular callout'], [62, 'Rounded callout'], [63, 'Oval callout'], [106, 'Cloud callout'], [47, 'Line callout'], [48, 'Bent line callout'], [50, 'Line callout with a bar']]],
  ];
  const LINE_NAMES = { Line: 'line', Arrow: 'arrow', 'Double arrow': 'arrow' };
  /** The shapes, as buttons in `pop`. `only`: which families; `pick(type, name, arrows)`: what one does. */
  function buildShapeGallery(pop, only, pick) {
    const NS = 'http://www.w3.org/2000/svg';
    for (const [title, items] of GALLERY) {
      if (only && !only(title)) continue;
      const cells = mk('div', 'cells');
      for (const [type, name, arrows] of items) {
        let geo = null;
        const probe = { kind: title === 'Lines' ? 'line' : 'shape', shape_type: type, x: 0, y: 0, w: 24, h: type === 20 ? 0 : 20 };
        // (a line callout's line runs outside its box: the box is drawn smaller)
        if ([47, 48, 50].includes(type)) Object.assign(probe, { w: 15, h: 12 });
        try { geo = window.OpenPubGeometry ? window.OpenPubGeometry(probe) : null; } catch (e) { geo = null; }
        if (type === 20) geo = { paths: [{ d: 'M2 18L22 2', fill: false }] };
        // (its arrowheads: along a slanting line, or along the level ends of a bent one)
        if (geo && arrows) {
          const tip = (x, y, a) => `M${x - 6 * Math.cos(a - 0.5)} ${y - 6 * Math.sin(a - 0.5)}L${x} ${y}L${x - 6 * Math.cos(a + 0.5)} ${y - 6 * Math.sin(a + 0.5)}`, a = Math.atan2(-16, 20);
          geo = { paths: geo.paths.concat(type === 20 ? [{ d: tip(22, 2, a), fill: false }] : [{ d: tip(24, 20, 0), fill: false }], arrows === 'both' ? [{ d: tip(2, 18, a + Math.PI), fill: false }] : []) };
        }
        if (!geo || !geo.paths || !geo.paths.length) continue; // only shapes that can be drawn
        const b = mk('button');
        b.title = name;
        b.setAttribute('aria-label', name);
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', type === 20 ? '0 0 24 20' : probe.w === 15 ? '-9 -3 26 22' : '-1 -1 26 22');
        for (const p of geo.paths) {
          const node = document.createElementNS(NS, 'path');
          node.setAttribute('d', p.d);
          node.setAttribute('fill', p.fill === false ? 'none' : '#fff');
          node.setAttribute('stroke', p.stroke === false ? 'none' : '#23211d');
          node.setAttribute('stroke-width', '1.1');
          node.setAttribute('stroke-linejoin', 'round');
          svg.appendChild(node);
        }
        b.appendChild(svg);
        b.dataset.shape = type + (arrows ? '-' + arrows : '');
        b.addEventListener('click', () => pick(type, name, arrows, title === 'Lines'));
        cells.appendChild(b);
      }
      if (!cells.children.length) continue;
      pop.appendChild(mk('h3', '', title));
      pop.appendChild(cells);
    }
  }

  const drawFromGallery = (type, name, arrows, line) => {
    const say = LINE_NAMES[name] || name.toLowerCase();
    armTool(line ? 'line' : 'shape', type, (/^[aeiou]/.test(say) && !/^u-/.test(say) ? 'an ' : 'a ') + say, arrows);
  };
  // ---- another shape for what is on the page (0.4.13; Publisher's Change Shape) -----------------
  /** Those of the selected objects that can be another shape: shapes and text boxes. */
  const reshapable = () => (sel ? leaves(sel.shapes).filter((s) => (s.kind === 'shape' || s.kind === 'text') && !s.wordart && s.image == null && !s.placeholder && !s.merge_picture) : []);
  function changeShape(type) {
    const list = reshapable();
    if (!list.length) return;
    editShapes((s) => {
      if (!list.includes(s)) return;
      s.shape_type = type;
      delete s.adjust; // (the new shape's own proportions)
      delete s.path;
    });
    // (a text box has neither line nor colour to begin with: nothing would seem to happen)
    if (list.every((s) => !s.fill && !s.line && !s.border_art)) showNotes(['It is that shape now, but it has no colour and no line to show it. Choose a Fill or a Line beside this button.'], 7000);
  }

  // The looks of Insert > WordArt (0.4.10): name, shape, height, font, and the rest made from the
  // dark, middle and pale colour chosen. The first is what the button used to make.
  const blendOf = (a, b, angle) => ({ color: a, color2: b, angle, blend: 'soft' });
  const deep = (i, depth) => ({ dx: 0, dy: 0, set_off: true, view: Object.assign(clone(SOLIDS[i].view), { depth, light_face: false }) });
  const WA_LOOKS = [
    ['Plain', 136, 70, 'Arial Black', () => ({ fill: { color: '#0f6e5f' } })],
    ['Two colours', 136, 70, 'Arial Black', (C) => ({ fill: blendOf(C.m, C.d, 180) })],
    ['Outline', 136, 70, 'Arial Black', (C) => ({ fill: { color: '#ffffff' }, line: { color: C.d, width: 1.5 } })],
    ['Pale, outlined', 136, 70, 'Impact', (C) => ({ fill: { color: C.p }, line: { color: C.m, width: 1.5 } })],
    ['Shadow', 136, 70, 'Arial Black', (C) => ({ fill: { color: C.m }, shadow: { color: '#808080', opacity: 0.6, dx: 3, dy: 3 } })],
    ['Bright shadow', 136, 70, 'Impact', (C) => ({ fill: { color: C.d }, shadow: { color: C.m, opacity: 1, dx: 2.5, dy: 2.5 } })],
    ['Arch', 144, 120, 'Arial Black', (C) => ({ fill: { color: C.d } })],
    ['Bent arch', 148, 130, 'Impact', (C) => ({ fill: blendOf(C.m, C.d, 180), line: { color: C.d, width: 0.75 } })],
    ['Wave', 156, 90, 'Impact', (C) => ({ fill: blendOf(C.d, C.m, 90) })],
    ['Slant', 172, 100, 'Arial Black', (C) => ({ fill: { color: C.m }, line: { color: C.d, width: 1 } })],
    ['Inflated', 160, 90, 'Impact', (C) => ({ fill: blendOf(C.m, C.d, 180), line: { color: C.d, width: 1 } })],
    ['Fading away', 168, 90, 'Arial Black', (C) => ({ fill: blendOf(C.d, C.m, 90) })],
    ['Deep letters', 136, 70, 'Arial Black', (C) => ({ fill: { color: C.m }, extrude: deep(0, 24) })],
    ['Turned block', 136, 80, 'Impact', (C) => ({ fill: { color: C.m }, extrude: deep(5, 30) })],
    ['Rainbow', 136, 70, 'Arial Black', () => ({ fill: { color: '#d62839', color2: '#6a3fb5', angle: 90, stops: [['#d62839', 0], ['#f28c1b', 0.2], ['#e0b400', 0.4], ['#3f9d3a', 0.6], ['#1f78c8', 0.8], ['#6a3fb5', 1]] } })],
    ['Handwritten', 136, 80, 'Segoe Print', (C) => ({ fill: { color: C.d }, bold: true })],
  ];
  /** One of the looks as a shape: 'Your text', or the words given. */
  function wordArtOf(i, look, words) {
    const [, type, h, font, make] = WA_LOOKS[i], C = look.palette || OpenPubParts.COLORS[look.color] || OpenPubParts.COLORS[0], m = make(C);
    const s = { kind: 'shape', shape_type: type, x: 0, y: 0, w: 320, h, fill: Object.assign({ opacity: 1 }, m.fill), wordart: { text: words || 'Your text', font, size: 36, stretch: true } };
    for (const key of ['line', 'shadow']) if (m[key]) s[key] = m[key];
    if (m.bold) s.wordart.bold = true;
    if (m.extrude) s.wordart.extrude = m.extrude;
    if (i) dressPart([s], look);
    return s;
  }
  function fillWordArt() {
    const pop = $('wapop'), look = partLook();
    pop.textContent = '';
    pop.appendChild(colourRow(pop, look, fillWordArt));
    const grid = mk('div', 'partcells');
    pop.appendChild(grid);
    WA_LOOKS.forEach(([name], i) => {
      const b = mk('button', 'part'), pic = mk('span', 'partpic');
      b.dataset.wa = i;
      b.title = 'WordArt: ' + name;
      b.append(pic, mk('span', '', name));
      b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); addWordArt(i); });
      grid.appendChild(b);
      // (room round it for what stands out of its box: the letters of an arch, depth, a shadow)
      const s = wordArtOf(i, look, 'Abc'), up = [144, 148].includes(s.shape_type) ? 46 : 8, out = s.shape_type === 144 ? 30 : 12;
      s.w = s.h * 1.9;
      drawPart(pic, [{ kind: 'shape', shape_type: 1, x: -out, y: -up, w: s.w + 2 * out, h: s.h + up + 10 }, s], false);
    });
  }
  function addWordArt(i) {
    if (!doc) return;
    const s = wordArtOf(Number.isInteger(i) && WA_LOOKS[i] ? i : 0, partLook()), f = Math.min(1, doc.width * 0.6 / s.w);
    if (f < 1) { s.w *= f; if (s.h > 70) s.h *= f; }
    Object.assign(s, visibleSpot(s.w, s.h));
    addShape(s, false);
    showTab('shape');
    syncToolbar();
    editWordArt(current, sel.shape);
  }
  function setWordArt(change, type) {
    editShapes((s) => {
      if (!s.wordart) return;
      if (change) Object.assign(s.wordart, change);
      // (another style: its own default shape, not the old style's adjustment)
      if (type && type !== s.shape_type) { s.shape_type = type; delete s.adjust; }
    }, true);
  }
  /** Letters one above the other: the shape is turned a quarter, as Publisher keeps it (0.4.13). */
  function setUpright() {
    if (lockedSel()) { syncToolbar(); return; }
    const on = !(single() && sel.shape.wordart && sel.shape.wordart.vertical);
    editShapes((s) => {
      if (!s.wordart || !!s.wordart.vertical === on) return;
      if (on) s.wordart.vertical = true; else delete s.wordart.vertical;
      setSeenTurn(s, seenTurn(s) + (on ? 90 : -90));
      // (it must not stick out of the page because of it)
      if (isPark(sel.page)) return;
      const b = aabb(s), into = (at, size, room) => (size <= room ? Math.max(0, Math.min(room - size, at)) : (room - size) / 2) - at;
      if (b.y < 0 || b.y + b.h > doc.height) shift(s, 0, into(b.y, b.h, doc.height));
      if (b.x < 0 || b.x + b.w > doc.width) shift(s, into(b.x, b.w, doc.width), 0);
    }, true);
  }
  function setArtLetters(change) {
    editShapes((s) => {
      if (!s.wordart) return;
      if ('spacing' in change) { if (Math.abs(change.spacing - 1) < 0.005) delete s.wordart.spacing; else s.wordart.spacing = change.spacing; }
      if ('align' in change) { if (change.align) s.wordart.align = change.align; else delete s.wordart.align; }
    }, true);
  }
  /** A pattern (16 hex digits, see model.rs) in the fill colour on white; '' for none. */
  function setPattern(bits) {
    editShapes((s) => {
      if (s.kind === 'line' || (s.fill && s.fill.image != null)) return;
      if (!bits) { if (s.fill) { delete s.fill.pattern; delete s.fill.back; } return; }
      if (!/^[0-9a-f]{16}$/i.test(bits)) return;
      if (!s.fill || (s.fill.color || '').toLowerCase() === '#ffffff') s.fill = { color: '#1e88e5', opacity: s.fill ? s.fill.opacity : 1 };
      delete s.fill.color2;
      delete s.fill.angle;
      for (const k of ['stops', 'radial', 'blend', 'rect', 'shaped']) delete s.fill[k];
      s.fill.pattern = bits.toLowerCase();
      s.fill.back = s.fill.back || '#ffffff';
    });
  }
  /** dir: null = no gradient, a number = its angle, 'middle' = from the edges in; color2: the second
   * colour (of a pattern too). What isn't given stays as it is, a file's own gradient as well (0.4.13). */
  function blendIn(g, dir, color2, second) {
    if (dir === null) { for (const k of ['stops', 'radial', 'blend', 'rect', 'shaped', 'color2', 'angle']) delete g[k]; return; }
    if (color2 && g.pattern) { g.back = color2; return; }
    const fresh = !g.color2;
    for (const k of ['pattern', 'back']) delete g[k];
    if (fresh || color2) {
      // (two colours: what a file had between them goes, its direction stays)
      delete g.stops;
      g.color2 = color2 || second;
      if (g.color2 === g.color) g.color2 = g.color === '#ffffff' ? '#1e88e5' : '#ffffff'; // (else nothing would be seen)
    }
    if (fresh || dir !== undefined) {
      for (const k of ['radial', 'rect', 'shaped', 'angle']) delete g[k];
      if (dir === 'middle') g.radial = true; else g.angle = dir === undefined ? 180 : dir;
      g.blend = 'soft'; // (as Publisher blends the gradients made in it: 0.4.2)
    }
  }
  function setGradient(dir, color2) {
    editShapes((s) => {
      // (a box with no fill, or a picture in it: the gradient starts from the colour of the Fill box)
      if (dir !== null && (!s.fill || s.fill.image != null) && s.image == null && (s.kind === 'shape' || s.kind === 'text')) s.fill = { color: $('fill').value, opacity: 1 };
      if (!s.fill || s.fill.image != null || s.kind === 'line') return;
      blendIn(s.fill, dir, color2, $('fill2').value);
    });
  }
  const noDepth = (s) => { delete s.extrude; if (s.wordart) delete s.wordart.extrude; };
  /** A shadow is kept in its object's own directions and turns with it; the menu speaks of the
   * page's. (x, y) of object `s` as it is seen on the page, and back (0.4.13). */
  const spin = ([x, y], a) => [x * Math.cos(rad(a)) - y * Math.sin(rad(a)), x * Math.sin(rad(a)) + y * Math.cos(rad(a))];
  const mirrored = ([x, y], g) => [g.flip_h ? -x : x, g.flip_v ? -y : y];
  function groupsRound(s) {
    const out = [], find = (list) => list.some((x) => x === s || (!!x.children && find(x.children) && !!out.push(x)));
    if (sel) find(sel.shapes);
    return out; // (the nearest first)
  }
  const onPage = (s, x, y) => groupsRound(s).reduce((v, g) => spin(mirrored(v, g), g.rotation || 0), spin([x || 0, y || 0], seenTurn(s)));
  function inShape(s, x, y) {
    const v = spin(groupsRound(s).reverse().reduce((q, g) => mirrored(spin(q, -(g.rotation || 0)), g), [x, y]), -seenTurn(s)).map((n) => Math.round(n * 100) / 100 || 0);
    return { dx: v[0], dy: v[1] };
  }
  function setShadow(on, color) {
    editShapes((s) => {
      if (!on) { delete s.shadow; return; }
      noDepth(s); // (a shape has a shadow or depth, as in Publisher)
      s.shadow = Object.assign({ color: $('shadowcolor').value, opacity: 1 }, inShape(s, 3, 3), s.shadow, color ? { color } : {});
    });
  }
  // ---- the kinds of shadow in the Effects menu (0.4.13): soft and hard, which way, all round
  const SHADOW_WAYS = [['Down, right', 1, 1], ['Down, left', -1, 1], ['Up, right', 1, -1], ['Up, left', -1, -1]];
  const SHADOWS = SHADOW_WAYS.map(([name, x, y]) => ({ name, title: `Soft shadow going ${name.toLowerCase()}`, look: { dx: 3 * x, dy: 3 * y, blur: 6, opacity: 0.6 } }))
    .concat([{ name: 'All round', title: 'A soft shadow all round', look: { dx: 0, dy: 0, blur: 10, opacity: 0.7 } }])
    .concat(SHADOW_WAYS.map(([name, x, y]) => ({ name: 'Hard ' + (y > 0 ? (x > 0 ? '↘' : '↙') : x > 0 ? '↗' : '↖'), title: `Hard shadow going ${name.toLowerCase()}`, look: { dx: 4 * x, dy: 4 * y, blur: 0, opacity: 1 } })));
  const SHADOW_DIRS = [['0', 'Right'], ['45', 'Down, right'], ['90', 'Down'], ['135', 'Down, left'], ['180', 'Left'], ['225', 'Up, left'], ['270', 'Up'], ['315', 'Up, right']];
  function setShadowLook(look) {
    editShapes((s) => {
      if (!look) { delete s.shadow; return; }
      noDepth(s);
      const was = s.shadow;
      s.shadow = Object.assign({ color: $('shadowcolor').value }, was && !was.matrix ? was : was ? Object.assign({ color: was.color }, was.sc ? { sc: was.sc } : {}) : {}, look, inShape(s, look.dx, look.dy));
      if (!(s.shadow.blur > 0)) delete s.shadow.blur;
    });
  }
  /** How soft or see-through the shadows there are; where they lie, and a slant, stay. */
  function setShadowValue(key, v) {
    editShapes((s) => {
      if (!s.shadow) return;
      if (key === 'blur' && !(v > 0)) delete s.shadow.blur; else s.shadow[key] = v;
    });
  }
  /** Its distance and direction (degrees clockwise from the right), changed one at a time. */
  function setShadowPlace(change) {
    editShapes((s) => {
      const q = s.shadow;
      if (!q) return;
      const [x, y] = onPage(s, q.dx, q.dy), far = Math.hypot(x, y);
      const d = change.distance != null ? change.distance : far || (change.angle != null ? 4 : 0);
      const a = rad(change.angle != null ? change.angle : far ? Math.atan2(y, x) * 180 / Math.PI : 45);
      Object.assign(q, inShape(s, d * Math.cos(a), d * Math.sin(a)));
      delete q.matrix;
      delete q.origin;
    });
  }
  // ---- soft edges and reflections (0.3.97; Publisher's own choices, with its numbers)
  const SOFT_EDGES = [1, 2.5, 5, 10, 25, 50];
  const REFLECTIONS = [[0, [0.35, 0.55, 0.9]], [4, [0.385, 0.555, 0.9]], [8, [0.4, 0.555, 0.92]]].flatMap(([gap, sizes]) => sizes.map((size, i) => ({
    name: ['Short', 'Half', 'Full'][i] + (gap ? `, ${gap} pt` : ''), title: ['Short', 'Half', 'Full'][i] + ' reflection, ' + (gap ? `${gap} pt below` : 'touching'),
    look: { opacity: !gap && !i ? 0.52 : 0.5, size, distance: gap, blur: 0.5 } })));
  // ---- 3-D (0.3.99): Publisher's own styles that show depth, with its numbers. Which way the sides
  // go (seen from a corner), or how the shape is turned
  const SOLIDS = [['Up, right', 'Sides going up and to the right', { ox: 0.5, oy: -0.5, vx: 98.43, vy: -98.43, key: [50000, 0] }],
    ['Up', 'Sides going up', { ox: 0, oy: -0.5, vx: 0, vy: -98.43, key: [50000, 0] }],
    ['Down, left', 'Sides going down and to the left', { ox: -0.5, oy: 0.5, vx: -98.43, vy: 98.43, key: [-50000, 0] }],
    ['Down', 'Sides going down', { ox: 0, oy: 0.5, vx: 0, vy: 98.43, key: [-50000, 0] }],
    ['Turned 1', 'Turned, showing its right side and its foot', { rot_x: 25, rot_y: 25, key: [50000, -50000] }],
    ['Turned 2', 'Turned, showing its left side and its foot', { rot_x: 25, rot_y: -25, key: [-50000, -50000] }],
    ['Turned 3', 'Turned, showing its right side and its top', { rot_x: -25, rot_y: 25, key: [50000, 50000] }],
    ['Turned 4', 'Turned, showing its left side and its top', { rot_x: -25, rot_y: -25, key: [-50000, 50000] }],
  ].map(([name, title, q]) => ({ name, title, view: Object.assign({ depth: 36, rot_x: 0, rot_y: 0, parallel: false, skew_angle: 225, skew_amount: 0.5, vx: 0, vy: 0, vz: 708.66, ox: 0, oy: 0, ambient: 0.3384, light_face: true, metallic: false }, q,
    { key: [q.key[0], q.key[1], 10000, 0.667], fill: [-q.key[0], 0, 10000, 0.667] }) }));
  /** A shape's depth, or WordArt's, which is kept with its words. */
  const depthOf = (s) => (s.wordart ? s.wordart.extrude : s.extrude) || null;
  function setSolid(view) {
    editShapes((s) => {
      if (!view) { noDepth(s); return; }
      if (s.wordart) {
        // (its letters keep their own colour in front: `deep`)
        const v = depthOf(s) && depthOf(s).view, d = v && v.depth;
        // (0.4.17: as deep as suits the letters, and sides they stand out from)
        const rows = String(s.wordart.text || '').split(/\r?\n/).filter((t) => t.trim()), lines = Math.max(1, rows.length);
        // (upright letters stand one above the other along the width)
        const tall = s.wordart.vertical ? Math.min(s.w / Math.max(1, ...rows.map((t) => [...t].length)), s.h / lines) : s.h / lines;
        s.wordart.extrude = { dx: 0, dy: 0, set_off: true, view: Object.assign(clone(view), { light_face: false, depth: d > 0 && d <= 400 ? d : Math.round(Math.max(3, Math.min(36, tall * 0.3))) }) };
        delete s.shadow;
        delete s.extrude;
        return;
      }
      if (!OpenPub.canBeSolid(s)) return;
      const was = s.extrude && s.extrude.view && s.extrude.view.depth;
      s.extrude = Object.assign({ dx: 0, dy: 0 }, s.extrude, { view: Object.assign(clone(view), was > 0 && was <= 400 ? { depth: was } : {}) });
      delete s.shadow;
      delete s.bevel; // (its edges are the solid's now)
    });
  }
  function setDepth(v) {
    const d = Math.max(1, Math.min(400, Number(v) || 0));
    editShapes((s) => { const x = depthOf(s); if (x && x.view) x.view.depth = d; });
  }
  /** The objects the Effects menu is for: not tables, nor the empty box round a group. */
  const fxShapes = () => (sel ? leaves(sel.shapes).filter((s) => s.kind !== 'table') : []);
  /** The most soft edges an object can have, in points to a tenth. */
  const softMost = (s) => (nothingToSoften(s) ? 100 : Math.floor(OpenPub.softLimit(s) * 10 + 0.001) / 10);
  /** (a plain text box: its words stay sharp, and it has nothing else until it is given a colour) */
  const nothingToSoften = (s) => !s.wordart && !s.border_art && s.image == null && s.kind !== 'line' && !s.fill && !s.line;
  /** Why an object can't have softer edges. */
  const softWhy = (s) => (OpenPub.wordLimit(s) <= OpenPub.softLimit(s) + 0.01 ? 'the words would be hard to read' : 'too little of it would be left');
  /** The soft edges on offer for an object: Publisher's, and where those are too much, smaller ones. */
  function softChoices(p) {
    const most = softMost(p), list = SOFT_EDGES.filter((v) => v <= most + 0.05);
    if (list.length >= 3 || most < 0.1) return list;
    const tenth = (v) => Math.max(0.1, Math.round(v * 10) / 10);
    return [...new Set([tenth(most / 3), tenth(most * 2 / 3), most])];
  }
  function setSoftEdge(r) {
    const v = Math.max(0, Math.min(100, Number(r) || 0));
    let least = null, why = '', given = 0, held = 0;
    editShapes((s) => {
      delete s.soft_edge;
      delete s.soft_fit;
      if (!(v > 0.05)) return;
      // (0.4.17: no more than leaves the words readable; and never more than that later, if they change)
      const most = softMost(s);
      given++;
      if (most < v - 0.05) { held++; if (least == null || most < least) { least = most; why = softWhy(s); } }
      if (most < 0.1) return;
      s.soft_edge = Math.min(v, most);
      s.soft_fit = true;
    });
    if (least == null) return;
    const some = held < given;
    showNotes([least < 0.1 ? (some ? `Some of the objects are too thin for soft edges: ${why}.` : `Soft edges can't be used here: ${why}. Make it larger or bolder first.`)
      : some ? `Some of the objects have softer edges than others (${least} pt at least). With more than that, ${why}.` : `The soft edges are ${least} pt. With more than that, ${why}.`], 7000);
  }
  function setReflection(look) {
    editShapes((s) => { if (look) s.reflection = clone(look); else delete s.reflection; });
  }
  // ---- glow and bevelled edges (0.4.2): Publisher's sizes and kinds, under its names
  const GLOWS = [5, 8, 11, 18];
  const BEVELS = [['circle', 'Circle'], ['relaxedInset', 'Relaxed inset'], ['cross', 'Cross'], ['coolSlant', 'Cool slant'], ['angle', 'Angle'], ['softRound', 'Soft round'],
    ['convex', 'Convex'], ['slope', 'Slope'], ['divot', 'Divot'], ['riblet', 'Riblet'], ['hardEdge', 'Hard edge'], ['artDeco', 'Art deco']];
  /** The colour a new glow gets: the first of the publication's scheme that is a colour. */
  function glowColour() {
    const S = OpenPubSchemes, colors = doc && doc.scheme && doc.scheme.colors;
    const vivid = (c) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) > 60 && Math.max(...v) > 120; };
    if (colors && colors.length >= 8 && colors.every(isHex)) for (const i of S.ACCENTS) if (vivid(colors[i])) return colors[i].toLowerCase();
    return '#f9a825';
  }
  function setGlow(size, color) {
    editShapes((s) => {
      if (!(size > 0)) { delete s.glow; return; }
      s.glow = Object.assign({ color: glowColour(), opacity: 0.6 }, s.glow, { size: Math.min(100, size) }, isHex(color) ? { color } : {});
    });
  }
  function setBevel(kind) {
    editShapes((s) => {
      if (!kind) { delete s.bevel; return; }
      if (!OpenPub.canBeBevelled(s)) return;
      s.bevel = Object.assign({ w: 6, h: 6 }, s.bevel, { kind });
      delete s.extrude; // (edges or depth: OpenPub draws one of them)
    });
  }
  /** Which of the menu's shadows object `p` has (0: none, -1: another). */
  function shadowNow(p) {
    const q = p.shadow, near = (a, b, d) => Math.abs((a || 0) - (b || 0)) <= d;
    if (!q) return 0;
    const [x, y] = onPage(p, q.dx, q.dy);
    return (!q.matrix && 1 + SHADOWS.findIndex(({ look: l }) => near(l.dx, x, 0.1) && near(l.dy, y, 0.1) && near(l.blur, q.blur, 0.1) && near(l.opacity, q.opacity == null ? 1 : q.opacity, 0.02))) || -1;
  }
  /** Its numbers in the open menu. (The menu is not made again: whatever is being clicked or
   * tabbed to in it must stay.) */
  function syncShadow() {
    const p = fxShapes()[0], q = p && p.shadow;
    if (!q || !$('fxshdir')) return;
    const [x, y] = onPage(p, q.dx, q.dy), away = Math.hypot(x, y), turn = (Math.round(Math.atan2(y, x) * 180 / Math.PI) + 360) % 360, now = shadowNow(p);
    $('fxshblur').value = Math.round((q.blur || 0) * 10) / 10;
    $('fxshclear').value = Math.round((1 - (q.opacity == null ? 1 : q.opacity)) * 100);
    $('fxshaway').value = Math.round(away * 10) / 10;
    $('fxshdir').querySelector('[value=asis]').textContent = away >= 0.05 ? turn + '°' : 'All round';
    $('fxshdir').value = away >= 0.05 && SHADOW_DIRS.some(([v]) => +v === turn) ? String(turn) : 'asis';
    for (const b of document.querySelectorAll('#fxpop [data-fx^=h]')) b.setAttribute('aria-checked', String(b.dataset.fx === 'h' + now));
  }
  /** The shadows in the Effects menu, and the boxes that change the one there is. */
  function fillShadows(pop, p, group) {
    const q = p.shadow, at = shadowNow(p);
    group('Shadow', 34, [{ key: 'h0', name: 'None', title: 'No shadow', value: null, show: () => ({}) }].concat(SHADOWS.map((c, i) => (
      { key: 'h' + (i + 1), name: c.name, title: c.title, value: c.look, show: () => ({ shadow: Object.assign({ color: q && isHex(q.color) ? q.color : $('shadowcolor').value }, c.look, { dx: c.look.dx * 0.8, dy: c.look.dy * 0.8, blur: c.look.blur * 0.7 }) }) }))), q && !at ? -1 : at, setShadowLook);
    if (!q) return;
    const box = mk('div', 'shade'), field = (id, name, max, say, set) => {
      const l = mk('label', 'popfield', name + ' '), n = mk('input', '');
      Object.assign(n, { type: 'number', min: 0, max, id });
      n.setAttribute('aria-label', say);
      // (the menu stays open: the others are often changed too)
      n.addEventListener('change', () => { const v = Math.max(0, Math.min(max, parseFloat(n.value))); if (isFinite(v)) set(v); syncShadow(); });
      l.appendChild(n);
      box.appendChild(l);
    };
    field('fxshblur', 'Softness (pt)', 100, 'How soft the shadow is, in points', (v) => setShadowValue('blur', v));
    field('fxshclear', 'See-through (%)', 100, 'How see-through the shadow is, in percent', (v) => setShadowValue('opacity', Math.round(100 - v) / 100));
    field('fxshaway', 'Distance (pt)', 200, 'How far away the shadow is, in points', (v) => setShadowPlace({ distance: v }));
    const l = mk('label', 'popfield', 'Going '), d = mk('select', '');
    d.id = 'fxshdir';
    d.setAttribute('aria-label', 'Which way the shadow goes');
    for (const [v, name] of SHADOW_DIRS) { const o = mk('option', '', name); o.value = v; d.appendChild(o); }
    const o = mk('option', '', '');
    o.value = 'asis';
    o.hidden = true;
    d.appendChild(o);
    d.addEventListener('change', () => { if (d.value !== 'asis') setShadowPlace({ angle: +d.value }); syncShadow(); });
    l.appendChild(d);
    box.appendChild(l);
    pop.appendChild(box);
    syncShadow();
  }
  /** Fills the Effects menu: the selected object itself with each choice. */
  function fillEffects() {
    const pop = $('fxpop'), p = fxShapes()[0];
    pop.textContent = '';
    if (!p) return;
    const bare = !p.wordart && !p.border_art && p.image == null && p.kind !== 'line' && !p.fill && !p.line;
    if (bare) pop.appendChild(mk('p', 'popnote', "These change the box, not its words. Give it a fill colour or an outline to see them."));
    const group = (title, tall, list, now, pick) => {
      pop.appendChild(mk('h3', '', title));
      const cells = mk('div', 'partcells');
      cells.setAttribute('role', 'radiogroup');
      cells.setAttribute('aria-label', title);
      const z = Math.min(48 / Math.max(1, p.w), tall / Math.max(1, p.h)), least = p.kind === 'line' ? [0, 0] : [6, 4], w = Math.max(least[0], p.w * z), h = Math.max(least[1], p.h * z);
      list.forEach((c, i) => {
        const b = mk('button', 'part'), pic = mk('span', 'partpic');
        b.dataset.fx = c.key;
        b.title = c.title;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-label', c.title);
        b.setAttribute('aria-checked', String(i === now));
        b.append(pic, mk('span', '', c.name));
        b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); pick(c.value); });
        cells.appendChild(b);
        const s = JSON.parse(JSON.stringify(p));
        if (s.wordart) delete s.wordart.extrude;
        for (const k of ['shadow', 'rotation', 'hidden', 'link', 'text', 'soft_edge', 'soft_fit', 'reflection', 'border_art', 'extrude', 'glow', 'bevel']) delete s[k];
        Object.assign(s, { x: 4, y: 4, w, h, seq: 1, rotation: 0 }, c.show(z, s));
        if (bare || p.border_art) s.fill = { color: '#9aa5b1', opacity: 1 };
        if (s.line && s.line.width) s.line.width = Math.max(0.5, s.line.width * z);
        const high = c.key.startsWith('r') ? h * 2 + 6 : h + 8;
        const wrap = OpenPub.renderPage({ width: w + 8, height: high, pages: [{ name: '', number: 1, shapes: [s] }], images: doc.images, fonts: {}, default_tab: 36 }, 0, { scale: 1, imageUrl });
        wrap.setAttribute('aria-hidden', 'true');
        for (const e of wrap.querySelectorAll('.op-page')) { e.style.background = 'transparent'; e.style.boxShadow = 'none'; }
        pic.appendChild(wrap);
        wrap.opFinish();
      });
      pop.appendChild(cells);
    };
    fillShadows(pop, p, group);
    const soft = p.soft_edge ? (p.soft_fit ? Math.min(p.soft_edge, softMost(p)) : p.soft_edge) : 0, r = p.reflection, softs = softChoices(p);
    group('Soft edges', 34, [{ key: 's0', name: 'None', title: 'No soft edges', value: 0, show: () => ({}) }].concat(softs.map((v) => (
      { key: 's' + v, name: v + ' pt', title: `Soft edges, ${v} pt`, value: v, show: (z) => ({ soft_edge: v * z }) }))), [0, ...softs].findIndex((v) => Math.abs(v - soft) < 0.06), setSoftEdge);
    if (softs.length < SOFT_EDGES.length) pop.appendChild(mk('p', 'popnote', softs.length ? (softWhy(p).startsWith('the') ? 'With more than this, the words would be hard to read.' : 'With more than this, too little of it would be left.') : 'These are too thin for soft edges: they would disappear.'));
    const l = mk('label', 'popfield', 'Another amount (pt) '), n = mk('input', '');
    Object.assign(n, { type: 'number', min: 0, max: 100, step: 0.5, id: 'fxsoft', value: soft ? Math.round(soft * 10) / 10 : 0 });
    n.setAttribute('aria-label', 'Soft edges in points');
    n.addEventListener('change', () => { closeMenus(); setSoftEdge(n.value); });
    l.appendChild(n);
    pop.appendChild(l);
    group('Reflection', 20, [{ key: 'r0', name: 'None', title: 'No reflection', value: null, show: () => ({}) }].concat(REFLECTIONS.map((q, i) => (
      { key: 'r' + (i + 1), name: q.name, title: q.title, value: q.look, show: (z) => ({ reflection: Object.assign({}, q.look, { distance: q.look.distance * z, blur: 0 }) }) }))),
    r ? 1 + REFLECTIONS.findIndex((q) => Math.abs(q.look.size - r.size) < 0.02 && Math.abs(q.look.distance - (r.distance || 0)) < 0.5) || -1 : 0, setReflection);
    const g = p.glow && p.glow.size > 0 ? p.glow : null, gc = g && isHex(g.color) ? g.color : glowColour();
    group('Glow', 34, [{ key: 'g0', name: 'None', title: 'No glow', value: 0, show: () => ({}) }].concat(GLOWS.map((v) => (
      { key: 'g' + v, name: v + ' pt', title: `Glow, ${v} pt`, value: v, show: () => ({ glow: { color: gc, opacity: g && g.opacity > 0 ? g.opacity : 0.6, size: v * 0.4 } }) }))),
    g ? 1 + GLOWS.findIndex((v) => Math.abs(v - g.size) < 0.3) || -1 : 0, setGlow);
    const gl = mk('label', 'popfield', 'Glow colour '), gi = mk('input', '');
    Object.assign(gi, { type: 'color', id: 'fxglow', value: gc, title: 'The colour of the glow' });
    gi.setAttribute('aria-label', 'Glow colour');
    wireColourBox(gi);
    gi.addEventListener('change', () => { closeMenus(); setGlow(g ? g.size : 8, gi.value); });
    gl.appendChild(gi);
    pop.appendChild(gl);
    if (OpenPub.canBeBevelled(p)) {
      group('Bevel (edges that catch the light)', 34, [{ key: 'b0', name: 'None', title: 'Plain edges', value: null, show: () => ({}) }].concat(BEVELS.map(([k, name]) => (
        { key: 'b-' + k, name, title: `Bevel: ${name.toLowerCase()}`, value: k, show: () => ({ bevel: { kind: k, w: 5, h: 5 } }) }))),
      p.bevel ? 1 + BEVELS.findIndex((q) => q[0] === p.bevel.kind) || -1 : 0, setBevel);
    }
    if (!OpenPub.canBeSolid(p) && !p.wordart) return;
    const x = depthOf(p) && depthOf(p).view, off = (a, b) => ['ox', 'oy', 'rot_x', 'rot_y'].reduce((t, k) => t + Math.abs((a[k] || 0) - (b[k] || 0)), 0);
    // (WordArt from older files has depth with no view of its own: none of these is it)
    const plain = !x && depthOf(p), thick = (z, q) => ({ dx: 0, dy: 0, set_off: !!p.wordart, view: Object.assign({}, q.view, { depth: 14, vx: q.view.vx * z, vy: q.view.vy * z, vz: 180, light_face: !p.wordart }) });
    group('3-D', 34, [{ key: 'd0', name: 'None', title: 'Flat', value: null, show: () => ({}) }].concat(SOLIDS.map((q, i) => (
      { key: 'd' + (i + 1), name: q.name, title: q.title, value: q.view, show: (z, s) => (p.wordart ? { wordart: Object.assign({}, s.wordart, { extrude: thick(z, q) }) } : { extrude: thick(z, q) }) }))),
    plain ? -1 : x ? (x.parallel ? -1 : 1 + SOLIDS.findIndex((q) => off(q.view, x) < 0.5) || -1) : 0, setSolid);
    if (!x || x.parallel) return;
    const dl = mk('label', 'popfield', 'Depth (pt) '), dn = mk('input', '');
    Object.assign(dn, { type: 'number', min: 1, max: 400, step: 6, id: 'fxdepth', value: Math.round(Math.min(400, x.depth) * 10) / 10 });
    dn.setAttribute('aria-label', '3-D depth in points');
    dn.addEventListener('change', () => { closeMenus(); setDepth(dn.value); });
    dl.appendChild(dn);
    pop.appendChild(dl);
  }
  /** A typed address as a link: web and e-mail addresses only. */
  function normalLink(v) {
    let u = String(v || '').trim();
    if (!u) return null;
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) u = 'mailto:' + u;
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
    if (!/^(https?:\/\/|mailto:)/i.test(u) || /[\s"<>^`|]/.test(u) || u.length > 2000) return null;
    return u;
  }
  function setLink(v) {
    if (!sel) return;
    const u = v == null ? null : isPageLink(v) ? v : normalLink(v);
    if (v != null && String(v).trim() && !u) { showNotes(['Only web addresses (http or https) and e-mail addresses can be used as links.'], 6000); return; }
    editShapes((s) => { if (u) s.link = u; else delete s.link; }, true);
  }
  /** Colours a table: { head } the first row, { band } every other row below it, { plain } none. */
  function setTableStyle(st) {
    const sh = selTable();
    if (!sh) return;
    commitEdit();
    pushUndo(sel.page);
    for (const c of sh.table.cells) {
      if (st.plain) {
        // (words made white for a dark cell could not be read on the white page, 0.4.12)
        const lit = (h) => { const n = parseInt(String(h || '').slice(1), 16); return isHex(h) ? (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 : 1; };
        const dark = c.fill && lit(c.fill.color) < 0.55;
        for (const p of c.paras) for (const r of p.runs) {
          if (dark && isHex(r.color) && lit(r.color) > 0.8) { r.color = '#000000'; delete r.sc; }
          if (c.fill && c.r0 === 0) delete r.bold;
        }
        delete c.fill;
      }
      if (st.head && c.r0 === 0) {
        c.fill = { color: st.head, opacity: 1 };
        // text that reads on the colour, in bold
        const n = parseInt(st.head.slice(1), 16), lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
        for (const p of c.paras) for (const r of p.runs) { r.bold = true; r.color = lum < 0.55 ? '#ffffff' : '#000000'; }
      }
      if (st.band && c.r0 > 0) {
        if (c.r0 % 2 === 0) c.fill = { color: st.band, opacity: 1 }; else delete c.fill;
      }
    }
    rerender(sel.page);
    syncToolbar();
  }
  /** Changes the pictures among what is selected, and nothing else (not their captions). */
  function editPics(fn) {
    const l = new Set(selPics());
    if (l.size) editShapes((s) => { if (l.has(s)) fn(s); });
  }
  /** The shape a picture shows in (1: its own rectangle). */
  const picShapeOf = (p) => ([0, 1, 75, 201, 202].includes(p.shape_type || 0) && !p.path ? 1 : p.shape_type);
  function setPicture(wanted) {
    editPics((s) => {
      let change = wanted;
      // (adjusted in Publisher: the value typed takes the place of Publisher's own, 0.4.12)
      if (!('lum_bright' in change) && (s.lum_bright || s.lum_contrast)) {
        const more = change;
        change = Object.assign({}, change);
        if ('brightness' in more) { if (more.brightness) s.lum_bright = more.brightness / 200; else delete s.lum_bright; change.brightness = 0; }
        if ('contrast' in more) { const c = Math.max(-0.999, Math.min(0.99, more.contrast / 100)); if (c) s.lum_contrast = c < 0 ? 1 + c : 1 / (1 - c); else delete s.lum_contrast; change.contrast = 0; }
      }
      for (const k of ['brightness', 'contrast', 'lum_contrast', 'lum_bright', 'recolor']) if (k in change) { if (change[k]) s[k] = change[k]; else delete s[k]; }
      if ('gray' in change) { if (change.gray) s.gray = true; else delete s.gray; }
      if ('transparency' in change) {
        const t = Math.max(0, Math.min(0.95, +change.transparency || 0));
        if (t > 0) s.transparency = Math.round(t * 100) / 100; else delete s.transparency;
      }
      if (change.shape_type) {
        s.shape_type = change.shape_type === 1 ? 75 : change.shape_type;
        delete s.adjust; // (the new shape's own proportions)
        delete s.path;
      }
    });
  }
  /** How see-through a watermark is. */
  const WATERMARK = 0.8;
  /** Makes the selected picture a watermark (faint, for putting behind text) - or, if it is one, solid again. */
  function toggleWatermark() {
    const l = selPics();
    if (l.length) setPicture({ transparency: l.every((p) => p.transparency >= 0.5) ? 0 : WATERMARK });
  }
  /** The line round the pictures: { color, width, dash }, or null for none. */
  function setPicBorder(change) {
    if (change && 'width' in change && !(change.width > 0)) change = null;
    editPics((s) => {
      if (!change) { delete s.line; delete s.border_art; return; }
      delete s.border_art;
      s.line = Object.assign({ color: '#000000', width: 2.25 }, s.line, change);
      if (change.color) delete s.line.sc;
      if (!s.line.dash) delete s.line.dash;
    });
  }
  // ---- picture styles (0.4.14; Publisher's gallery of the same name): [name, what it looks like]
  const LOOK_KEYS = ['line', 'shadow', 'soft_edge', 'soft_fit', 'reflection', 'glow', 'bevel', 'extrude', 'border_art', 'adjust', 'path'];
  const DROP = { color: '#808080', dx: 3, dy: 3, blur: 6, opacity: 0.6 }, ROUND = { color: '#808080', dx: 0, dy: 0, blur: 10, opacity: 0.7 };
  const PIC_LOOKS = [
    ['Plain', () => ({})],
    ['Photo print', () => ({ line: { color: '#ffffff', width: 7 }, shadow: DROP })],
    ['Thin line', () => ({ line: { color: '#000000', width: 1 } })],
    ['Thick black', () => ({ line: { color: '#1a1a1a', width: 6 } })],
    ['Double line', () => ({ line: { color: '#1a1a1a', width: 6, compound: 1 } })],
    ['Colour frame', (C) => ({ line: { color: C.m, width: 5 } })],
    ['Rounded', () => ({ shape: 2 })],
    ['Rounded, shadow', () => ({ shape: 2, shadow: DROP })],
    ['Rounded, colour', (C) => ({ shape: 2, line: { color: C.m, width: 4 } })],
    ['Shadow', () => ({ shadow: ROUND })],
    ['Soft edges', () => ({ soft_edge: 10, soft_fit: true })],
    ['Oval', () => ({ shape: 3 })],
    ['Soft oval', () => ({ shape: 3, soft_edge: 10, soft_fit: true })],
    ['Oval, colour', (C) => ({ shape: 3, line: { color: C.m, width: 4 } })],
    ['Reflection', () => ({ reflection: REFLECTIONS[0].look })],
    ['Raised edges', () => ({ bevel: { kind: 'circle', w: 6, h: 6 } })],
  ];
  function dressPicture(s, i, C) {
    const look = clone(PIC_LOOKS[i][1](C));
    for (const key of LOOK_KEYS) delete s[key];
    s.shape_type = look.shape || 75;
    delete look.shape;
    Object.assign(s, look);
    if (s.bevel && !OpenPub.canBeBevelled(s)) delete s.bevel;
  }
  const lookColours = () => { const look = partLook(); return look.palette || OpenPubParts.COLORS[look.color] || OpenPubParts.COLORS[0]; };
  function setPicStyle(i) {
    const C = lookColours();
    // (the shadow falls the same way on the page however the picture is turned)
    if (PIC_LOOKS[i]) editPics((s) => { dressPicture(s, i, C); if (C.refs && s.line && C.refs.has(s.line.color)) s.line.sc = C.refs.get(s.line.color); if (s.shadow) Object.assign(s.shadow, inShape(s, s.shadow.dx, s.shadow.dy)); });
  }
  /** Fills the Styles menu of the Picture tab: the selected picture itself in each. */
  function fillPicStyles() {
    const pop = $('picstylepop'), p = selPics()[0];
    pop.textContent = '';
    if (!p) return;
    pop.appendChild(colourRow(pop, partLook(), fillPicStyles));
    const C = lookColours(), cells = mk('div', 'partcells'), z = Math.min(57 / Math.max(1, p.w), 38 / Math.max(1, p.h)), w = Math.max(12, p.w * z), h = Math.max(8, p.h * z);
    // (thinner lines and smaller shadows on a small picture, but not so small that they are lost)
    const f = Math.min(1, Math.max(0.3, z));
    PIC_LOOKS.forEach(([name], i) => {
      const b = mk('button', 'part'), pic = mk('span', 'partpic');
      b.dataset.picstyle = i;
      b.title = 'Picture style: ' + name;
      b.append(pic, mk('span', '', name));
      b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); setPicStyle(i); });
      cells.appendChild(b);
      const s = clone(p);
      for (const key of ['rotation', 'hidden', 'link', 'text']) delete s[key];
      dressPicture(s, i, C);
      Object.assign(s, { x: 6, y: 5, w, h, seq: 1 });
      if (s.line) s.line.width = Math.max(0.75, s.line.width * f);
      if (s.shadow) for (const key of ['dx', 'dy', 'blur']) s.shadow[key] *= f;
      if (s.soft_edge) s.soft_edge *= Math.min(f, 0.5);
      if (s.bevel) { s.bevel.w *= f; s.bevel.h *= f; }
      const wrap = OpenPub.renderPage({ width: w + 12, height: h + (s.reflection ? 20 : 10), pages: [{ name: '', number: 1, shapes: [s] }], images: doc.images, fonts: {}, default_tab: 36 }, 0, { scale: 1, imageUrl });
      wrap.setAttribute('aria-hidden', 'true');
      for (const e of wrap.querySelectorAll('.op-page')) { e.style.background = 'transparent'; e.style.boxShadow = 'none'; }
      pic.appendChild(wrap);
      wrap.opFinish();
    });
    pop.appendChild(cells);
  }
  // ---- making one colour of a picture see-through (0.4.14; Publisher's Set Transparent Color) ----
  /** A picture as it is stored (the browser turns a photo as the camera said), on a canvas of cw by ch. */
  function drawStored(g, img, info) {
    const [deg, sx, sy] = { 2: [0, -1, 1], 3: [180, 1, 1], 4: [0, 1, -1], 5: [90, 1, -1], 6: [270, 1, 1], 7: [90, -1, 1], 8: [90, 1, 1] }[info.orientation] || [0, 1, 1];
    g.rotate(deg * Math.PI / 180);
    g.scale(sx, sy);
    g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2, img.naturalWidth, img.naturalHeight);
  }
  function armClear() {
    const p = selAnyPicture();
    closeMenus();
    if (!p) { showNotes(['Select one picture first.'], 5000); return; }
    if (lockedSel()) return;
    if (p !== single() && !straight(p)) { showNotes(['This picture is in a group that is turned or flipped. Ungroup it first.'], 6000); return; }
    commitEdit();
    cancelTool();
    if (cropMode) setCropMode(false);
    tool = { kind: 'clear', page: sel.page, shape: p };
    document.body.classList.add('drawing');
    $('toolhint').firstChild.textContent = 'Click the colour in the picture that should become see-through, such as a white background. (Enter takes the colour at its top left corner.)';
    $('toolhint').hidden = false;
    updateSelInfo('Choosing a colour – Esc to cancel');
    view.focus({ preventScroll: true });
  }
  const CLEAR_NEAR = 24, CLEAR_EDGE = 64;
  /** Pixels like (r, g, b) go clear; those nearly like it, at the edges of what is drawn, partly so.
   * Returns how many changed. */
  function clearColour(d, [r, g, b]) {
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const off = Math.max(Math.abs(d[i] - r), Math.abs(d[i + 1] - g), Math.abs(d[i + 2] - b));
      if (off >= CLEAR_EDGE || !d[i + 3]) continue;
      n++;
      if (off <= CLEAR_NEAR) { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 0; continue; }
      const a = (off - CLEAR_NEAR) / (CLEAR_EDGE - CLEAR_NEAR);
      // (what is left of the colour once the see-through one is taken out of it)
      d[i] = (d[i] - r * (1 - a)) / a;
      d[i + 1] = (d[i + 1] - g * (1 - a)) / a;
      d[i + 2] = (d[i + 2] - b * (1 - a)) / a;
      d[i + 3] *= a;
    }
    return n;
  }
  /** `at`: the point of the page clicked, or null for the picture's top left corner. */
  async function clearAt(at) {
    const t = tool;
    if (!t || t.kind !== 'clear') return false;
    const { page, shape: p } = t, el = shapeEl(page, p), img = el && el.querySelector('.op-pic img'), info = (doc.images || [])[p.image] || {};
    let q = { x: 0, y: 0 };
    if (at) {
      q = flipPoint(p, toLocal(p, at));
      if (q.x < 0 || q.y < 0 || q.x > p.w || q.y > p.h) { showNotes(['Click on the picture that is selected.'], 4000); return false; }
    }
    if (!img || !img.naturalWidth) { showNotes(['The picture is still being read. Try again in a moment.'], 5000); return false; }
    const odd = (info.orientation || 1) >= 5, w = odd ? img.naturalHeight : img.naturalWidth, h = odd ? img.naturalWidth : img.naturalHeight, z = Math.min(1, 2600 / Math.max(w, h));
    const cv = document.createElement('canvas'), c = p.crop || [0, 0, 0, 0];
    cv.width = Math.max(1, Math.round(w * z));
    cv.height = Math.max(1, Math.round(h * z));
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.translate(cv.width / 2, cv.height / 2);
    g.scale(z, z);
    drawStored(g, img, info);
    const all = g.getImageData(0, 0, cv.width, cv.height), d = all.data;
    const px = Math.min(cv.width - 1, Math.max(0, Math.floor((c[0] + q.x / p.w * (1 - c[0] - c[2])) * cv.width))), py = Math.min(cv.height - 1, Math.max(0, Math.floor((c[1] + q.y / p.h * (1 - c[1] - c[3])) * cv.height)));
    const i = (py * cv.width + px) * 4;
    if (d[i + 3] < 16) { showNotes([at ? 'That part of the picture is see-through already.' : 'The corner of the picture is see-through already. Click the colour instead.'], 5000); return false; }
    cancelTool();
    // (a colour behind the picture that was hidden until now - an empty frame's own - would show in
    // place of the one taken away)
    let hid = !c.some((v) => v < 0);
    for (let j = 3; hid && j < d.length; j += 4) if (d[j] < 255) hid = false;
    clearColour(d, [d[i], d[i + 1], d[i + 2]]);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.putImageData(all, 0, 0);
    const was = doc, url = cv.toDataURL('image/png'), got = await addImages([url.slice(url.indexOf(',') + 1)]);
    if (doc !== was || !doc.pages[page] || !leaves(doc.pages[page].shapes).includes(p)) return false;
    if (!got || !Number.isInteger(got[0])) { showNotes(["The colour couldn't be made see-through in this picture."], 6000); return false; }
    commitEdit();
    pushUndo(page);
    p.image = got[0];
    if (hid) delete p.fill;
    rerender(page);
    showSel();
    updateButtons();
    syncToolbar();
    announce('That colour is see-through now.');
    return true;
  }
  /** The pictures Fit can put right: those selected, and one in a group with its caption. */
  const fitable = () => (sel ? sel.shapes.map((t) => { const p = picIn(t); return p && p.image != null && (p === t || straight(p)) ? p : null; }).filter(Boolean) : []);
  /**
   * Puts a squashed or stretched picture right, without redrawing it: 'fit' shows the whole
   * picture inside its frame (the frame gets the picture's proportions), 'fill' keeps the
   * frame and cuts off what sticks out of it. Says how many pictures were changed.
   */
  function fitPicture(mode) {
    if (!sel) return 0;
    const jobs = new Map();
    for (const s of mode === 'fill' ? selPics() : fitable()) {
      const el = shapeEl(sel.page, s), img = el && el.querySelector('.op-pic img');
      if (!img || !img.naturalWidth || !img.naturalHeight || !(s.w > 0) || !(s.h > 0)) continue;
      // (a photo taken with the camera on its side is stored turned: render.js)
      const info = (doc.images || [])[s.image] || {};
      const turned = (info.orientation || 1) >= 5;
      jobs.set(s, (turned ? img.naturalHeight / img.naturalWidth : img.naturalWidth / img.naturalHeight));
    }
    if (!jobs.size) {
      showNotes(['Select a picture first.'], 5000);
      return 0;
    }
    if (mode !== 'fill' && lockedSel()) return 0;
    editShapes((s) => {
      const a = jobs.get(s);
      if (!a) return;
      const f = s.w / s.h;
      if (mode === 'fill') {
        // the middle of the picture, in the frame's proportions
        fillCrop(s, a);
      } else {
        const o = { x: s.x, y: s.y, w: s.w, h: s.h };
        delete s.crop;
        const w = f > a ? s.h * a : s.w, h = f > a ? s.h : s.w / a;
        s.x += (s.w - w) / 2;
        s.y += (s.h - h) / 2;
        s.w = w;
        s.h = h;
        groupFollows(s, o);
      }
    });
    showSel();
    // (which part shows is for the one who made the poster to say)
    if (mode === 'fill' && !cropMode && cropPic() && [...jobs.keys()].some((s) => s.crop)) showNotes(['To show another part of the picture, click Crop and drag the picture.'], 6000);
    return jobs.size;
  }
  /** Cuts off what sticks out of a picture's frame (`a`: the picture's width over its height), in the middle. */
  function fillCrop(s, a) {
    const f = s.w / s.h, cut = f > a ? [0, (1 - a / f) / 2, 0, (1 - a / f) / 2] : [(1 - f / a) / 2, 0, (1 - f / a) / 2, 0];
    if (cut.some((v) => v > 0.0005)) s.crop = cut.map((v) => Math.round(v * 10000) / 10000); else delete s.crop;
  }

  // ---- swapping two pictures (0.4.5; Publisher's Swap) -------------------------------------------
  /** The two picture frames selected, if that is what is selected (one may be empty). */
  function swapPair() {
    if (!sel || sel.shapes.length !== 2) return null;
    const l = sel.shapes.map(picIn);
    return l[0] && l[1] && !l.some((s) => s.merge_picture) && l.some((s) => s.image != null) ? l : null;
  }
  /** Each picture goes into the other's frame, cut to fill it. The frames, with their lines and
   * effects, stay; what belongs to the picture (its colours, its words) goes with it. */
  function swapPictures() {
    const l = swapPair();
    if (!l) return false;
    const shape = l.map((s) => {
      const el = s.image != null && shapeEl(sel.page, s), img = el && el.querySelector('.op-pic img'), info = (doc.images || [])[s.image] || {};
      if (!img || !img.naturalWidth) return 0;
      return (info.orientation || 1) >= 5 ? [img.naturalHeight, img.naturalWidth] : [img.naturalWidth, img.naturalHeight];
    });
    const OWN = ['image', 'brightness', 'contrast', 'lum_contrast', 'lum_bright', 'recolor', 'gray', 'transparency', 'alt', 'qr'];
    commitEdit();
    pushUndo(sel.page);
    const had = l.map((s) => Object.fromEntries(OWN.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])));
    l.forEach((s, i) => {
      const from = had[1 - i], [w, h] = shape[1 - i] || [0, 0];
      for (const k of OWN) delete s[k];
      if (from.image == null) { emptyFrame(s); return; }
      putInFrame(s, from.image, w, h);
      Object.assign(s, from);
    });
    cropMode = false;
    rerender(sel.page);
    showSel();
    updateButtons();
    syncToolbar();
    return true;
  }

  // ---- alternative text (0.4.5) ------------------------------------------------------------------
  // What an object shows, in words: `alt` of the shape ('' : decoration only). Kept in Word files,
  // and read from Publisher's.
  let altFor = null; // { page, shape }
  const altAskOpen = () => !$('altask').hidden;
  // (Publisher and Word put a picture's web address there when it was copied from a page: no help)
  const described = (s) => s.alt === '' || (!!s.alt && !/^(https?:|file:|data:|cid:)\S*$/i.test(s.alt.trim()));
  /** The pictures with nothing said about them, in reading order: [{ page, shape }]. */
  function undescribed() {
    const out = [];
    doc.pages.forEach((p, page) => { for (const s of leaves(p.shapes)) if (s.kind === 'picture' && s.image != null && !s.hidden && !s.from_master && !described(s)) out.push({ page, shape: s }); });
    return out;
  }
  function altCommand() {
    const s = single();
    if (!s || busy) return;
    commitEdit();
    altOpen({ page: sel.page, shape: picIn(s) || s });
  }
  /** Goes to a picture and asks for its words. */
  function describeAt(at) {
    if (masterMode) setMasterMode(false);
    goTo(at.page);
    const top = doc.pages[at.page].shapes.find((t) => leaves([t]).includes(at.shape));
    if (top) select(at.page, top);
    altOpen(at);
  }
  function altOpen(at) {
    altFor = at;
    const s = at.shape, pic = $('altpic');
    pic.textContent = '';
    if (s.image != null) pic.appendChild(smallPicture(s, 260, 110));
    $('altq').textContent = s.image != null ? 'Alternative text for the picture' : 'Alternative text';
    $('alttext').value = s.alt || '';
    $('altdeco').checked = s.alt === '';
    $('alttext').disabled = s.alt === '';
    $('altnext').hidden = !undescribed().some((x) => x.shape !== s);
    $('altask').hidden = false;
    (s.alt === '' ? $('altdeco') : $('alttext')).focus();
    $('alttext').select();
  }
  /** A small drawing of a picture as it stands on the page, upright and without its frame. */
  function smallPicture(p, most, tall) {
    const z = Math.min((most * 0.75) / Math.max(1, p.w), (tall * 0.75) / Math.max(1, p.h)), w = Math.max(12, p.w * z), h = Math.max(8, p.h * z), s = clone(p);
    for (const k of ['line', 'shadow', 'border_art', 'rotation', 'hidden', 'link', 'soft_edge', 'soft_fit', 'reflection', 'extrude', 'glow', 'bevel', 'text']) delete s[k];
    Object.assign(s, { x: 0, y: 0, w, h, seq: 1 });
    const wrap = OpenPub.renderPage({ width: w, height: h, pages: [{ name: '', number: 1, shapes: [s] }], images: doc.images, fonts: {}, default_tab: 36 }, 0, { scale: 1, imageUrl });
    for (const e of wrap.querySelectorAll('.op-page')) { e.style.background = 'transparent'; e.style.boxShadow = 'none'; }
    return wrap;
  }
  function answerAlt(what) {
    const at = altFor;
    if (!at) return;
    $('altask').hidden = true;
    altFor = null;
    if (what !== 'cancel' && doc.pages[at.page] && leaves(doc.pages[at.page].shapes).includes(at.shape)) {
      const words = $('alttext').value.replace(/\s+/g, ' ').trim(), now = $('altdeco').checked ? '' : words || undefined;
      if (now !== at.shape.alt) {
        pushUndo(at.page);
        if (now === undefined) delete at.shape.alt; else at.shape.alt = now;
        rerender(at.page);
        updateButtons();
      }
      // (on from here, and round to the start again)
      if (what === 'next') {
        const all = undescribed().filter((x) => x.shape !== at.shape), order = (x) => x.page * 1e5 + leaves(doc.pages[x.page].shapes).indexOf(x.shape), next = all.find((x) => order(x) > order(at)) || all[0];
        if (next) { describeAt(next); return; }
      }
    }
    $('altpic').textContent = '';
    view.focus();
  }
  function altKey(e) {
    if (e.key === ' ' || (e.key === 'Enter' && e.shiftKey)) return;
    const stops = [...$('altask').querySelectorAll('textarea, input, button')].filter((b) => b.offsetParent && !b.disabled);
    if (e.key === 'Tab') {
      e.preventDefault();
      stops[(stops.indexOf(document.activeElement) + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else askBoxKey('altask', answerAlt, e);
  }

  // ---- filling with a texture or a picture (0.4.5; looks.js) ----------------------------------------
  const textureImages = new Map(); // texture -> picture number (for this publication)
  /** Fills the Texture menu: for the selected shapes, or for the selected cells of a table. */
  function fillTextures(cells) {
    const pop = $('texpop'), L = OpenPubLooks;
    pop.textContent = '';
    pop.appendChild(mk('h3', '', cells ? 'Fill the selected cells with' : 'Fill with'));
    const grid = mk('div', 'partcells');
    for (const t of L.TEXTURES) {
      const b = mk('button', 'part'), pic = mk('span', 'partpic');
      b.dataset.texture = t.id;
      b.title = 'Texture: ' + t.name;
      pic.style.background = `url("${L.texture(t.id).url}") 0 0 / 72px 72px`;
      b.append(pic, mk('span', '', t.name));
      b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); setTexture(t.id, cells); });
      grid.appendChild(b);
    }
    pop.appendChild(grid);
    const f = mk('button', '', 'A picture from a file…');
    f.id = 'texfile';
    f.title = cells ? 'Each selected cell is filled with the picture' : 'The picture is cut to fill the shape';
    f.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); askFill(cells); });
    pop.appendChild(f);
  }
  /** Gives the selected shapes (or cells) a fill: fn(width, height) makes it, in points. */
  function fillWith(fn, cells) {
    if (cells) {
      tableEdit((t, rg) => {
        const long = (list, a, b) => list.slice(a, b + 1).reduce((n, v) => n + v, 0);
        for (const c of rangeCells(rg)) c.fill = Object.assign({ opacity: 1 }, fn(long(t.cols, c.c0, c.c1), long(t.rows, c.r0, c.r1)));
      });
      return;
    }
    editShapes((s) => {
      if (s.kind === 'line' || s.kind === 'table') return;
      s.fill = Object.assign({ opacity: s.fill && s.fill.opacity > 0 ? s.fill.opacity : 1 }, fn(s.w, s.h));
    });
  }
  /** The number of a texture's picture in this publication (put in when it is first used). */
  async function textureNumber(id) {
    const t = OpenPubLooks.texture(id), d = doc;
    if (!t || !doc) return null;
    if (!textureImages.has(id)) {
      const got = await addImages([t.url.slice(t.url.indexOf(',') + 1)]);
      if (!got || !Number.isInteger(got[0])) { showNotes(["The texture couldn't be made."]); return null; }
      if (doc !== d) return null;
      textureImages.set(id, got[0]);
    }
    return textureImages.get(id);
  }
  async function setTexture(id, cells) {
    const t = OpenPubLooks.texture(id);
    if (!t || !sel || !doc) return false;
    const was = sel, image = await textureNumber(id);
    if (image == null || sel !== was) return false; // (something else was selected meanwhile)
    fillWith(() => ({ color: t.color, image, tile: OpenPubLooks.TILE.slice() }), cells);
    return true;
  }
  /** Asks for a picture to fill the selection with. */
  function askFill(cells) {
    if (!sel) return;
    commitEdit();
    replaceTarget = { fill: true, sel, cells: !!cells };
    if (!quiet) send({ cmd: 'addPicture' });
  }
  function finishFill(t, index, w, h) {
    if (sel !== t.sel) { showNotes(['Select the shape again, then choose the picture.'], 5000); return; }
    fillWith((fw, fh) => {
      const cut = { w: fw, h: fh };
      if (w > 0 && h > 0 && fw > 0 && fh > 0) fillCrop(cut, w / h);
      return Object.assign({ color: '#ffffff', image: index }, cut.crop ? { crop: cut.crop } : {});
    }, t.cells);
  }

  // ---- table styles (0.4.5; looks.js) ---------------------------------------------------------------
  /** The colours at the top of a gallery: what is made from it takes the one chosen. */
  function colourRow(pop, look, again) {
    const mine = schemePart(), colors = mk('div', 'partcolors');
    colors.setAttribute('role', 'radiogroup');
    colors.setAttribute('aria-label', 'Colour');
    [...(mine ? [['scheme', mine]] : []), ...OpenPubParts.COLORS.entries()].forEach(([i, c]) => {
      const b = mk('button', '');
      b.title = c.name;
      b.dataset.color = i;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', c.name);
      b.setAttribute('aria-checked', String(i === look.color));
      b.style.background = `linear-gradient(135deg, ${c.d} 50%, ${c.m} 50%)`;
      b.addEventListener('click', (e) => { e.stopPropagation(); partOpts.color = i; again(); const f = pop.querySelector(`[data-color="${i}"]`); if (f) f.focus(); });
      colors.appendChild(b);
    });
    return colors;
  }
  function fillTableStyles() {
    const pop = $('tspop'), P = OpenPubParts, L = OpenPubLooks, look = partLook();
    pop.textContent = '';
    pop.appendChild(colourRow(pop, look, fillTableStyles));
    const C = look.palette || P.COLORS[look.color] || P.COLORS[0], grid = mk('div', 'partcells');
    for (const s of L.STYLES) {
      const b = mk('button', 'part'), pic = mk('span', 'partpic');
      b.dataset.look = s.id;
      b.title = 'Table style: ' + s.name;
      pic.appendChild(L.stylePicture(s.id, C));
      b.append(pic, mk('span', '', s.name));
      b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); setTableLook(s.id); });
      grid.appendChild(b);
    }
    pop.appendChild(grid);
  }
  /** Gives the table a style, in the colours chosen in the menu. */
  function setTableLook(id) {
    const look = partLook(), C = look.palette || OpenPubParts.COLORS[look.color] || OpenPubParts.COLORS[0];
    tableEdit((t, rg, sh) => {
      OpenPubLooks.styleTable(t, id, C);
      if (look.palette) OpenPubSchemes.eachIn([sh], 1, (c, ref) => (!ref && look.palette.refs.has(c) ? { color: c, ref: look.palette.refs.get(c) } : null));
    });
  }

  // ---- the language of text ----------------------------------------------------------------------
  // Words are marked with their language (a run's `lang`, Windows' number for it). Words in a
  // language Windows isn't set up to check here are not underlined as misspelt English
  // (render.js spellChecked); Publisher's rule that only English is hyphenated follows the same
  // mark; and Word checks an exported document's words in their own language.
  const TEXT_LANGS = [[0x809, 'English (UK)'], [0x452, 'Cymraeg (Welsh)'], [0x40c, 'Fran\u00e7ais (French)'], [0xc0a, 'Espa\u00f1ol (Spanish)'], [0x407, 'Deutsch (German)'],
    [0x415, 'Polski (Polish)'], [0x418, 'Rom\u00e2n\u0103 (Romanian)'], [0x422, '\u0423\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430 (Ukrainian)'], [0x816, 'Portugu\u00eas (Portuguese)'], [0x410, 'Italiano (Italian)'], [0x83c, 'Gaeilge (Irish)']];
  for (const list of [$('textlang'), $('splang'), document.querySelector('#fp-options [data-opt=lang]')]) for (const [n, name] of TEXT_LANGS) list.appendChild(new Option(name, String(n)));
  function setTextLang(lcid) {
    lcid = Math.round(+lcid) || 0;
    if (lcid <= 0 || lcid > 65535) return;
    format({ lang: lcid });
    // (the words found belong to the language they had)
    if (spellOpen()) spellAsk(spell.now ? { page: spell.now.page, key: spellKey(spell.now) } : { page: current });
  }
  /** Shows the language of the selected text in the status bar's list (there only for text). */
  function syncTextLang(st, shown) {
    const box = $('langbox'), list = $('textlang');
    box.hidden = !shown || !st;
    $('rv-lang').disabled = box.hidden || busy;
    if (box.hidden) return;
    // English (UK) for text that has no language stored; one that isn't in the list is added
    const cur = st.lang || 0x809;
    const known = TEXT_LANGS.some(([n]) => n === cur) || (cur === 0x40a && TEXT_LANGS.some(([n]) => n === 0xc0a));
    for (const o of [...list.options]) if (o.dataset.other) o.remove();
    if (!known) {
      const o = document.createElement('option');
      o.value = String(cur);
      o.dataset.other = '1';
      o.textContent = 'Another language' + (OpenPub.langTag(cur) ? ' (' + OpenPub.langTag(cur) + ')' : '');
      list.appendChild(o);
    }
    if (list !== document.activeElement) list.value = String(cur === 0x40a ? 0xc0a : cur);
  }

  /** What Align and Distribute line things up with ("Line up with" on Shape Format): 'auto' -
   * each other when several are selected, the page when one is - or 'page' or 'margins'. */
  let alignTo = 'auto';
  function setAlignTo(v) {
    alignTo = ['page', 'margins'].includes(v) ? v : 'auto';
    if ($('alnto')) $('alnto').value = alignTo;
    for (const b of document.querySelectorAll('#alignpop [data-alnto]')) b.setAttribute('aria-checked', String(b.dataset.alnto === alignTo));
  }
  /** The box to line up with, when it isn't the objects themselves. */
  function alignBox() {
    const L = alignTo === 'margins' ? layoutOf(sel ? sel.page : current) : { left: 0, top: 0, right: 0, bottom: 0 };
    return { x0: L.left, y0: L.top, x1: doc.width - L.right, y1: doc.height - L.bottom };
  }
  /** Lines objects up: with each other when several are selected, with the page when one is
   * (or with the page or its margins, whichever "Line up with" says). */
  function alignSel(mode) {
    if (!sel || !doc || lockedSel()) return;
    commitEdit();
    let { x0, y0, x1, y1 } = alignBox();
    if (sel.shapes.length > 1 && alignTo === 'auto') {
      const u = union(sel.shapes.map(aabb));
      x0 = u.x; y0 = u.y; x1 = u.x + u.w; y1 = u.y + u.h;
    }
    pushUndo(sel.page);
    for (const s of sel.shapes) {
      // (the edges of a turned object are those that are seen)
      const b = aabb(s);
      let dx = 0, dy = 0;
      if (mode === 'left') dx = x0 - b.x;
      else if (mode === 'center') dx = (x0 + x1) / 2 - (b.x + b.w / 2);
      else if (mode === 'right') dx = x1 - (b.x + b.w);
      else if (mode === 'top') dy = y0 - b.y;
      else if (mode === 'middle') dy = (y0 + y1) / 2 - (b.y + b.h / 2);
      else if (mode === 'bottom') dy = y1 - (b.y + b.h);
      if (!dx && !dy) continue;
      shift(s, dx, dy);
      fixWraps(sel.page, s, dx, dy, false);
    }
    rerender(sel.page);
    settlePlace(); // (one from beside the page is on it now)
    syncToolbar();
  }
  /** Spaces objects out evenly, across ('h') or down ('v'): the two at the ends stay where they
   * are and the gaps between become equal. With "Line up with" the page or the margins, they
   * are spread from one side to the other. Says whether anything could be done. */
  function distributeSel(axis) {
    if (!sel || !doc) return false;
    const wide = alignTo !== 'auto';
    if (sel.shapes.length < (wide ? 2 : 3)) {
      showNotes([wide ? 'Select two or more objects to space them out evenly.' : 'Select three or more objects to space them out evenly (hold Shift and click each one).'], 6000);
      return false;
    }
    if (lockedSel()) return false;
    commitEdit();
    const k = axis === 'h' ? 'x' : 'y', d = axis === 'h' ? 'w' : 'h';
    const items = sel.shapes.map((s) => ({ s, b: aabb(s) })).sort((a, b) => (a.b[k] + a.b[d] / 2) - (b.b[k] + b.b[d] / 2));
    const box = alignBox();
    const from = wide ? box[k + '0'] : items[0].b[k];
    const to = wide ? box[k + '1'] : items[items.length - 1].b[k] + items[items.length - 1].b[d];
    const gap = (to - from - items.reduce((n, o) => n + o.b[d], 0)) / (items.length - 1);
    pushUndo(sel.page);
    let at = from;
    for (const o of items) {
      const by = at - o.b[k];
      if (Math.abs(by) > 1e-6) {
        shift(o.s, axis === 'h' ? by : 0, axis === 'h' ? 0 : by);
        fixWraps(sel.page, o.s, axis === 'h' ? by : 0, axis === 'h' ? 0 : by, false);
      }
      at += o.b[d] + gap;
    }
    rerender(sel.page);
    settlePlace();
    syncToolbar();
    return true;
  }
  function flipSel(axis) {
    if (lockedSel()) return;
    const key = axis === 'h' ? 'flip_h' : 'flip_v';
    // (what is turned is mirrored as it is seen on the page, as in Publisher: it leans the other way
    // after; a line does so by itself - seenTurn)
    editShapes((s) => { if (s[key]) delete s[key]; else s[key] = true; if (s.kind !== 'line') setRot(s, -(s.rotation || 0)); }, true);
  }

  const PAGE_SIZES = { a4: [210 * 72 / 25.4, 297 * 72 / 25.4], a5: [148 * 72 / 25.4, 210 * 72 / 25.4], a3: [297 * 72 / 25.4, 420 * 72 / 25.4], letter: [612, 792], legal: [612, 1008], tabloid: [792, 1224], a2: [420 * 72 / 25.4, 594 * 72 / 25.4], a6: [105 * 72 / 25.4, 148 * 72 / 25.4], dl: [99 * 72 / 25.4, 210 * 72 / 25.4], bizcard: [55 * 72 / 25.4, 85 * 72 / 25.4] };
  /** Changes the size of every page; objects stay where they are, measured from the top left. */
  function setPageSize(w, h) {
    if (!doc || !(w >= 28 && h >= 28) || (Math.abs(w - doc.width) < 0.01 && Math.abs(h - doc.height) < 0.01)) { syncPageUi(); return; }
    commitEdit();
    const held = sel;
    select(0, null);
    pushUndo(); // the size is part of the whole-publication step
    const W0 = doc.width, H0 = doc.height, ends = new Map();
    // (headers and footers, and what else is on the master pages)
    doc.pages.forEach((p, i) => { for (const role of ['header', 'footer']) { const s = findHeaderFooter(i, role); if (s) ends.set(s, role); } });
    for (const m of doc.masters || []) for (const s of (m && m.shapes) || []) if (['header', 'footer'].includes(s.role) && s.text) ends.set(s, s.role);
    // (made narrow by an earlier size, a box of a Publisher file isn't known for a footer any more)
    for (const p of [...doc.pages, ...(doc.masters || [])]) for (const s of (p && p.shapes) || []) if (s.from_master && s.text && s.ref && s.ref.role) ends.set(s, s.ref.role);
    const always = [...doc.pages, ...(doc.masters || [])].flatMap((p) => ((p && p.shapes) || []).filter((s) => s.from_master && !ends.has(s)));
    const cut = [...doc.pages, ...(doc.masters || [])].map((p) => p && p.background_fill).filter((f) => f && f.image != null && !f.tile && Array.isArray(f.crop) && f.crop.length === 4)
      .map((f) => { const [l, t, r, b] = f.crop; return [f, (doc.width / Math.max(0.001, 1 - l - r)) / (doc.height / Math.max(0.001, 1 - t - b)), Math.abs(l - r) < 0.001 && Math.abs(t - b) < 0.001]; });
    const even = (s) => s.kind !== 'group' && isPageBorder(s) && s.x >= 0 && s.y >= 0 && Math.abs(2 * s.x + s.w - doc.width) < 6 && Math.abs(2 * s.y + s.h - doc.height) < 6;
    const framed0 = new Set();
    const framed = [...doc.pages, ...(doc.masters || [])].flatMap((p) => ((p && p.shapes) || []).filter(even)).map((s) => { framed0.add(s); return [s, s.x, s.y]; });
    doc.width = w;
    doc.height = h;
    // (a picture behind the page is cut to the new shape, not squashed into it, 0.4.10)
    // (always from the part the user had left of it: cut from the last cut, it would get smaller each time)
    for (const [f, ratio, middle] of cut) {
      if (!middle && !f.own) f.own = f.crop.slice();
      Object.assign(f, pageCrop(ratio, 1, f.own || null));
    }
    // (and a page border made here goes on lying as far inside the edge, 0.4.11)
    for (const [b, x, y] of framed) {
      const gx = Math.min(x, w / 4.2), gy = Math.min(y, h / 4.2);
      Object.assign(b, { x: gx, y: gy, w: w - 2 * gx, h: h - 2 * gy });
    }
    // (0.4.12) a header or footer is as wide as the new page, the footer as far from its foot, and
    // what else is on the master page stays where it can be seen
    // (a narrow one keeps its width: only its side of the page counts. Worked out from the size and
    // place each had at first, `ref`, while nobody has moved it: so any sizes and back is no change)
    const first = (s) => {
      const r = s.ref;
      return r && [[s.x, r.px], [s.y, r.py], [s.w, r.pw], [s.h, r.ph]].every(([p, q]) => Math.abs(p - q) < 0.01) ? r : { W: W0, H: H0, x: s.x, y: s.y, w: s.w, h: s.h };
    };
    const keep = (s, o, role) => { s.ref = { W: o.W, H: o.H, x: o.x, y: o.y, w: o.w, h: o.h, px: s.x, py: s.y, pw: s.w, ph: s.h, ...(role ? { role } : {}) }; };
    for (const [s, role] of ends) {
      const o = first(s), wide = o.w > o.W / 2, to = wide ? Math.max(36, o.w + w - o.W) : Math.min(o.w, w), d = to - s.w;
      if (wide && d) for (const p of s.text.paras) if (p.tabs) p.tabs = p.tabs.map((t) => (t.align === 'center' ? Object.assign({}, t, { pos: Math.max(1, t.pos + d / 2) }) : t.align === 'right' ? Object.assign({}, t, { pos: Math.max(2, t.pos + d) }) : t));
      s.w = to;
      s.x = Math.max(0, Math.min(o.x + (!wide && o.W - (o.x + o.w / 2) < Math.min(o.W, w) / 3 ? w - o.W : 0), Math.max(0, w - to)));
      s.y = role === 'footer' ? Math.max(0, o.y + h - o.H) : o.y;
      keep(s, o, role);
    }
    // (off the new page to the right or below)
    const lost = (s) => { const b = aabb(s); return b.x >= w - 0.5 || b.y >= h - 0.5; };
    // (what lies near the right or the foot stays as far from it; not a background)
    for (const s of new Set(always)) {
      if (framed0.has(s)) continue;
      const o = first(s);
      shift(s, o.x - s.x, o.y - s.y);
      const b = aabb(s), side = Math.min(o.W, w), up = Math.min(o.H, h);
      shift(s, b.w <= side / 2 && o.W - (b.x + b.w / 2) < side / 3 ? w - o.W : 0, b.h <= up / 2 && o.H - (b.y + b.h / 2) < up / 3 ? h - o.H : 0);
      if (lost(s)) { const c = aabb(s); shift(s, c.x >= w - 0.5 ? Math.max(-c.x, Math.min(0, w - o.W)) : 0, c.y >= h - 0.5 ? Math.max(-c.y, Math.min(0, h - o.H)) : 0); }
      keep(s, o);
    }
    // what an earlier change of size put beside the page goes back to its place, if there is room
    // for it again and nobody has moved it (`home`: where it was, `at`: its place among all the
    // page's own objects, those beside the page with them, and where it was put)
    const away = new Map(), stay = new Set();
    for (const i of PARKS) for (const s of (doc.pages[i] || {}).shapes || []) {
      const o = s.home;
      if (!o) continue;
      if (Math.abs(s.x - o.px) > 0.01 || Math.abs(s.y - o.py) > 0.01 || !doc.pages.some((p) => p.id === o.page)) { delete s.home; continue; }
      away.set(o.page, (away.get(o.page) || []).concat(s));
    }
    doc.pages.forEach((pg, i) => {
      const full = pg.shapes.filter((s) => !s.from_master), here = (pg.id && away.get(pg.id)) || [];
      for (const s of here.sort((p, q) => p.home.at - q.home.at)) full.splice(Math.min(s.home.at, full.length), 0, s);
      for (const s of here) {
        const o = s.home;
        shift(s, o.x - o.px, o.y - o.py);
        if (lost(s)) { shift(s, o.px - o.x, o.py - o.y); stay.add(s); continue; }
        delete s.home;
        for (const n of PARKS) doc.pages[n].shapes = doc.pages[n].shapes.filter((x) => x !== s);
      }
      if (here.length) pg.shapes = pg.shapes.filter((s) => s.from_master).concat(full.filter((s) => !stay.has(s)));
      full.forEach((s, at) => { if (stay.has(s)) s.home.at = at; else if (!s.hidden && lost(s)) s.home = { page: pageId(i), at, x: s.x, y: s.y }; });
    });
    // what is off the new page altogether goes beside it, where it can be seen
    const off = doc.pages.reduce((n, p) => n + p.shapes.filter((s) => !s.from_master && !s.hidden && lost(s)).length, 0);
    doc.scratch = PARKS.flatMap((i) => (doc.pages[i] ? doc.pages[i].shapes : []));
    openParks(true);
    for (const i of PARKS) for (const s of doc.pages[i].shapes) if (s.home) { s.home.px = s.x; s.home.py = s.y; }
    if (off && document.body.classList.contains('noscratch')) setScratch(true);
    const page = current;
    buildThumbs();
    relayout(false);
    goTo(page);
    // (what was selected still is, unless it has gone beside the page or come back)
    if (held && held.shapes.every((s) => ((doc.pages[held.page] || {}).shapes || []).includes(s))) { sel = held; showSel(); updateButtons(); }
    syncToolbar();
    if (off) showNotes([`${off === 1 ? '1 object was' : off + ' objects were'} outside the smaller page, and ${off === 1 ? 'is' : 'are'} beside it now, on the grey. Drag ${off === 1 ? 'it' : 'them'} back to where you want ${off === 1 ? 'it' : 'them'}.`], 9000);
  }
  function syncPageUi() {
    if (!doc) return;
    const active = document.activeElement;
    const a = Math.min(doc.width, doc.height), b = Math.max(doc.width, doc.height);
    let name = 'custom';
    for (const k in PAGE_SIZES) if (Math.abs(PAGE_SIZES[k][0] - a) < 1 && Math.abs(PAGE_SIZES[k][1] - b) < 1) name = k;
    if (active !== $('pgsize')) $('pgsize').value = name;
    if (active !== $('pgw')) $('pgw').value = fmtLen(doc.width);
    if (active !== $('pgh')) $('pgh').value = fmtLen(doc.height);
    $('pgport').classList.toggle('on', doc.height >= doc.width);
    $('pgland').classList.toggle('on', doc.width > doc.height);
    const pg = doc.pages[current] || {}, bg = pg.background_fill && pg.background_fill.image == null ? pg.background_fill.color : pg.background_fill ? null : pg.background;
    $('pgbg').value = isHex(bg) ? bg : '#ffffff';
    syncBackground();
    syncBorders();
  }
  // Page Design > Background ▾ (0.4.10): pale enough for black words to be read on them
  const PAGE_BLENDS = [['Morning', '#cfe6fa', '#ffffff', 180], ['Sunrise', '#ffd9b8', '#fff6d6', 180], ['Meadow', '#d3efcf', '#ffffff', 180], ['Lilac', '#e3d8f7', '#ffffff', 135], ['Rose', '#fbd6e2', '#fff5f8', 135], ['Lemon', '#fff2a8', '#ffffff', 135], ['Sea', '#c4ebe8', '#dcebfb', 90], ['Peach', '#ffd8cc', '#ffffff', 90], ['Mint', '#cdf1e1', '#ffffff', 90], ['Silver', '#dfe3e8', '#ffffff', 180], ['Party', '#fbd6ec', '#d5e6fc', 135], ['Autumn', '#f7d9b0', '#f3ead9', 135]];
  /** Whether there is a background to take off: this page's, or with the master page open, that
   * one's and its pages'. */
  const hasBackground = () => !!bgOf(doc.pages[current]) || (masterMode && (!!bgOf(masterEntry(masterOf(current))) || masterPeers(current).some((i) => bgOf(doc.pages[i]))));
  /** This page's background: `fill` as a shape has one (null: none). */
  function setPageFill(fill) {
    if (!doc || busy) return;
    if (!fill && !hasBackground()) return;
    const plain = fill && fill.image == null && !fill.color2 && !fill.pattern;
    setPageBackground(plain ? fill.color : null, false, plain ? null : fill, plain ? fill.sc : null);
  }
  function fillBackgrounds() {
    const box = $('bglist'), L = OpenPubLooks, S = OpenPubSchemes, colors = doc.scheme && doc.scheme.colors;
    box.textContent = '';
    const group = (title, list) => {
      box.appendChild(mk('h3', '', title));
      const grid = mk('div', 'partcells');
      for (const [key, name, css, pick, same] of list) {
        const b = mk('button', 'part'), pic = mk('span', 'partpic');
        b.dataset.bg = key;
        b.opSame = same;
        b.title = key === 'none' ? 'Takes the background off this page' : 'Page background: ' + name;
        pic.style.background = css;
        b.append(pic, mk('span', '', name));
        b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); pick(); });
        grid.appendChild(b);
      }
      box.appendChild(grid);
    };
    const plain = (c) => (pg) => !pg.background_fill && (pg.background || '').toLowerCase() === c.toLowerCase();
    group('This page', [
      ['none', 'None', 'linear-gradient(to top left, #fff 48%, #a4262c 48.5%, #a4262c 51.5%, #fff 52%)', () => setPageFill(null), (pg) => !pg.background_fill && !pg.background],
      ['white', 'White', '#ffffff', () => setPageFill({ color: '#ffffff' }), plain('#ffffff')],
    ]);
    // (the publication's own colours, much lighter, change with its scheme)
    const own = colors && colors.length >= 8 && colors.every(isHex) ? S.ACCENTS.flatMap((i) => ['+204', '+153'].map((q) => [i + q, S.compute(i + q, colors)])).filter(([, c], i, l) => c !== '#ffffff' && l.findIndex((x) => x[1] === c) === i).slice(0, 6) : [];
    const pale = own.length >= 3 ? own.map(([ref, c], i) => ['s' + i, 'Scheme ' + (i + 1), c, () => setPageFill({ color: c, sc: ref }), plain(c)])
      : OpenPubParts.COLORS.slice(0, 6).map((c, i) => ['c' + i, 'Pale ' + c.name.toLowerCase(), c.p, () => setPageFill({ color: c.p }), plain(c.p)]);
    group(own.length >= 3 ? "This publication's colours" : 'Pale colours', pale);
    group('Two colours', PAGE_BLENDS.map(([name, a, b, angle], i) => ['b' + i, name, `linear-gradient(${angle}deg, ${a}, ${b})`, () => setPageFill({ color: a, color2: b, angle, blend: 'soft', opacity: 1 }), ({ background_fill: f }) => !!f && f.image == null && !f.pattern && !f.radial && f.color === a && f.color2 === b && f.angle === angle]));
    group('Textures', L.TEXTURES.map((t) => ['t-' + t.id, t.name, `url("${L.texture(t.id).url}") 0 0 / 60px 60px`, () => textureBackground(t.id), ({ background_fill: f }) => !!f && f.image != null && !!f.tile && f.color === L.texture(t.id).color]));
    $('bgsel').disabled = !canBeBackground(selAnyPicture());
    syncBackground();
  }
  /** What the menu shows of this page's background. */
  function syncBackground() {
    const pg = doc && doc.pages[current];
    if (!pg) return;
    const f = pg.background_fill, picture = !!f && f.image != null;
    $('pgbgnone').disabled = !hasBackground();
    for (const b of $('bglist').querySelectorAll('[data-bg]')) b.setAttribute('aria-pressed', String(!!b.opSame && b.opSame(pg)));
    const c = f && !picture ? f.color : pg.background;
    if (isHex(c)) $('bgc1').value = c;
    if (f && !picture && isHex(f.pattern ? f.back : f.color2)) $('bgc2').value = f.pattern ? f.back : f.color2;
    $('bgdir').value = picture || !f || !f.color2 || f.pattern ? '' : f.radial ? 'middle' : String(f.angle || 0);
    // (a blend or a pattern from Publisher that isn't in the list)
    const blend = [...$('bgdir').options].some((o) => o.value === $('bgdir').value && o.value !== 'asis');
    if (!blend || $('bgdir').selectedIndex < 0) $('bgdir').value = 'asis';
    $('bgpat').value = (f && !picture && f.pattern) || '';
    if ($('bgpat').selectedIndex < 0) $('bgpat').value = 'asis';
    $('bgfaint').disabled = !picture;
    const o = picture && f.opacity != null ? f.opacity : 1;
    $('bgfaint').value = [...$('bgfaint').options].map((x) => x.value).sort((x, y) => Math.abs(x - o) - Math.abs(y - o))[0];
    $('pgbgoff').disabled = !doc.pages.some(bgOf) && !(doc.masters || []).some(bgOf);
    $('pgbgall').disabled = doc.pages.length < 2;
  }
  /** A background of one's own, from the boxes in the menu. */
  function ownBackground(from) {
    const now = doc && doc.pages[current] && doc.pages[current].background_fill;
    if ((from === 'bgc1' || from === 'bgc2') && now && now.image == null && (now.pattern || now.color2)) {
      // (only that colour changes: a blend from Publisher keeps its direction and what is between)
      const f = clone(now), c = $(from).value;
      if (from === 'bgc1') f.color = c; else f[f.pattern ? 'back' : 'color2'] = c;
      if (Array.isArray(f.stops) && f.stops.length) f.stops[from === 'bgc1' ? 0 : f.stops.length - 1][0] = c;
      delete f.sc;
      setPageFill(f);
      return;
    }
    // (two colours the same, as on a white page, would show nothing)
    if ((from === 'bgdir' || from === 'bgpat') && $(from).value && $('bgc1').value === $('bgc2').value) $('bgc2').value = $('bgc1').value === '#cfe6fa' ? '#ffffff' : '#cfe6fa';
    if (from === 'bgc2' && !$('bgdir').value && !$('bgpat').value) $('bgdir').value = '180'; // (else the second colour would show nowhere)
    if (from === 'bgdir' && $('bgdir').value) $('bgpat').value = '';
    if (from === 'bgpat' && $('bgpat').value) $('bgdir').value = '';
    const color = $('bgc1').value, back = $('bgc2').value, chosen = (id) => ($(id).value === 'asis' ? '' : $(id).value), dir = chosen('bgdir'), pattern = chosen('bgpat');
    setPageFill(pattern ? { color, back, pattern, opacity: 1 } : dir === 'middle' ? { color, color2: back, radial: true, blend: 'soft', opacity: 1 }
      : dir ? { color, color2: back, angle: +dir, blend: 'soft', opacity: 1 } : { color });
  }
  /** How strongly the picture behind the page shows (1: as it is). */
  function faintBackground(v) {
    const f = doc && doc.pages[current] && doc.pages[current].background_fill;
    if (f && f.image != null && v > 0 && v <= 1) setPageFill(Object.assign(clone(f), { opacity: v }));
  }
  async function textureBackground(id) {
    const t = OpenPubLooks.texture(id), d = doc, page = current, image = await textureNumber(id);
    if (image == null || doc !== d || !doc.pages[page]) return;
    if (current !== page) goTo(page);
    setPageFill({ color: t.color, image, tile: OpenPubLooks.TILE.slice(), opacity: 1 });
  }
  /** Cuts a picture (w by h, or the part of it left by `own`) to fill the page. */
  function pageCrop(w, h, own) {
    // (less than nothing cut off: a frame larger than its picture. The page is filled by the picture)
    const [l, t, r, b] = (own || [0, 0, 0, 0]).map((v) => Math.max(0, v)), cw = Math.max(0.001, 1 - l - r), ch = Math.max(0.001, 1 - t - b), cut = { w: doc.width, h: doc.height };
    fillCrop(cut, (w * cw) / (h * ch));
    const c = cut.crop || [0, 0, 0, 0], all = [l + cw * c[0], t + ch * c[1], r + cw * c[2], b + ch * c[3]];
    // (kept when nothing is cut off too: a page of another shape has to cut it)
    return { crop: all.map((v) => Math.max(0, Math.round(v * 10000) / 10000)) };
  }
  function askBackground() {
    if (!doc || busy) return;
    commitEdit();
    replaceTarget = { background: true, page: current, doc };
    if (!quiet) send({ cmd: 'addPicture' });
  }
  function finishBackground(t, index, w, h) {
    if (doc !== t.doc || !doc.pages[t.page]) return;
    if (current !== t.page) goTo(t.page);
    setPageFill(Object.assign({ color: '#ffffff', image: index, opacity: 1 }, w > 0 && h > 0 ? pageCrop(w, h, null) : {}));
  }
  const canBeBackground = (p) => !!p && !!sel && !isPark(sel.page) && !masterMode && !p.locked && !p.from_master && !p.merge_picture && doc.pages[sel.page].shapes.includes(p);
  /** The part of a picture (w by h as stored) that its frame shows, turned and flipped as it stands on
   * the page: { data, w, h }, or null. */
  function standingPicture(img, info, p, w, h, quarters) {
    const [l, t, r, b] = p.crop || [0, 0, 0, 0], cw = w * Math.max(0.01, 1 - l - r), ch = h * Math.max(0.01, 1 - t - b);
    const k = Math.min(1, 4000 / Math.max(cw, ch)), odd = quarters % 2 === 1, c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((odd ? ch : cw) * k));
    c.height = Math.max(1, Math.round((odd ? cw : ch) * k));
    const g = c.getContext('2d');
    if (!g) return null;
    const jpeg = /jpe?g/.test(info.mime || '');
    if (jpeg) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); }
    g.translate(c.width / 2, c.height / 2);
    g.rotate(quarters * Math.PI / 2);
    g.scale(p.flip_h ? -k : k, p.flip_v ? -k : k);
    g.translate(w / 2 - (l * w + cw / 2), h / 2 - (t * h + ch / 2));
    // (the browser has turned it as the camera said; Publisher shows it as stored: render.js)
    drawStored(g, img, info);
    const url = jpeg ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png');
    return { data: url.slice(url.indexOf(',') + 1), w: c.width, h: c.height };
  }
  /** The selected picture leaves the page and becomes its background. */
  async function pictureToBackground() {
    const p = selAnyPicture();
    if (!canBeBackground(p)) return false;
    const page = sel.page, el = shapeEl(page, p), img = el && el.querySelector('.op-pic img'), info = (doc.images || [])[p.image] || {};
    if (!img || !img.naturalWidth) { showNotes(['The picture is still being read. Try again in a moment.'], 5000); return false; }
    const turned = (info.orientation || 1) >= 5, quarters = ((Math.round((p.rotation || 0) / 90) % 4) + 4) % 4;
    let w = turned ? img.naturalHeight : img.naturalWidth, h = turned ? img.naturalWidth : img.naturalHeight, image = p.image, own = p.crop;
    commitEdit();
    // (a background has no turning or flipping of its own: a picture that has is made afresh as it stands)
    if (quarters || p.flip_h || p.flip_v || (info.orientation || 1) > 1) {
      const d = doc, made = standingPicture(img, info, p, w, h, quarters), got = made && await addImages([made.data]);
      if (doc !== d || !doc.pages[page] || !doc.pages[page].shapes.includes(p)) return false;
      if (!got || !Number.isInteger(got[0])) { showNotes(["The picture couldn't be made into a background."]); return false; }
      [image, w, h, own] = [got[0], made.w, made.h, null];
      if (current !== page) goTo(page);
    }
    pushUndo(page);
    const pg = doc.pages[page];
    pg.shapes.splice(pg.shapes.indexOf(p), 1);
    fixWraps(page, p, 0, 0, true);
    delete pg.background;
    delete pg.background_sc;
    pg.background_fill = Object.assign({ color: '#ffffff', image, opacity: 1 - (p.transparency || 0) }, pageCrop(w, h, own), own && own.some((v) => v > 0) ? { own: own.map((v) => Math.max(0, v)) } : {});
    sel = null;
    textSel = null;
    cellSel = null;
    cropMode = false;
    hideSel();
    rerender(page);
    updateButtons();
    syncToolbar();
    const lost = [p.recolor || p.gray ? 'its recolouring' : '', p.brightness || p.contrast || p.lum_bright || p.lum_contrast ? 'its brightness and contrast' : '', Math.abs((p.rotation || 0) - Math.round((p.rotation || 0) / 90) * 90) > 0.5 ? 'its slant' : ''].filter(Boolean);
    showNotes(['The picture is now the background of this page. Undo puts it back.'].concat(lost.length ? [`A background can't keep ${lost.join(' or ')}.`] : []), lost.length ? 8000 : 5000);
    return true;
  }
  function setPageBackground(color, all, fill, sc) {
    if (!doc) return;
    commitEdit();
    const set = (pg) => { delete pg.background_fill; delete pg.background_sc; if (color) pg.background = color; else delete pg.background; if (sc && color) pg.background_sc = sc; if (fill) pg.background_fill = clone(fill); };
    // (a master page keeps its background for the pages still to come, 0.4.16)
    if (all) {
      pushUndo(null);
      masterBase = null;
      settleMasters();
      for (const id of new Set([...usedMasters(), ...(doc.masters || []).map((m) => m.id)])) { const e = masterEntry(id, !!(color || fill)); if (e) set(e); }
      doc.pages.forEach((pg, i) => { set(pg); redraw(i); });
    } else if (masterMode) { // (the bar says: what you put here shows on all of its pages)
      pushUndo(null);
      masterBase = null;
      const peers = masterPeers(current), e = masterEntry(masterOf(current), !!(color || fill));
      if (e) set(e);
      for (const i of peers) set(doc.pages[i]);
      rerender(current);
      for (const i of peers) if (i !== current) redraw(i);
    } else {
      pushUndo(current);
      set(doc.pages[current]);
      rerender(current);
    }
    syncToolbar();
  }
  // ---- Page Design > Page border ▾ (0.4.11) ----------------------------------------------------
  // The border is an ordinary outline (role 'pageborder'), so Shape Format has everything else
  // for it. Borders made before, or in Publisher, are known by where they lie.
  const BORDER_LINES = [
    ['thin', 'Thin line', { width: 0.75 }], ['medium', 'Medium line', { width: 1.5 }], ['thick', 'Thick line', { width: 4.5 }],
    ['double', 'Double line', { width: 4.5, compound: 1 }], ['triple', 'Three lines', { width: 6, compound: 4 }],
    ['thickthin', 'Thick, thin', { width: 6, compound: 2 }], ['thinthick', 'Thin, thick', { width: 6, compound: 3 }],
    ['dash', 'Dashes', { width: 2.25, dash: 6 }], ['dot', 'Dots', { width: 3, dash: 5 }], ['dashdot', 'Dash, dot', { width: 2.25, dash: 8 }],
    ['round', 'Rounded', { width: 3 }],
  ];
  const BORDER_ART_NAMES = { stars: 'Stars', hearts: 'Hearts', dots: 'Big dots', flowers: 'Flowers', squares: 'Squares', checks: 'Checks', apples: 'Apples', smiles: 'Smiles', diamonds: 'Diamonds', snow: 'Snowflakes', holly: 'Holly', trees: 'Fir trees', balloons: 'Balloons', footballs: 'Footballs', books: 'Books', pencils: 'Pencils', leaves: 'Leaves', daffodils: 'Daffodils', music: 'Music', paws: 'Paw prints' };
  const borderPick = { color: '#000000', size: 16 }; // what the next border is made with
  const borderRoom = () => Math.min(doc.width, doc.height) / 4.2; // (the furthest in it can go: still round most of the page)
  const borderGap = () => Math.min(36, doc.width / 8, doc.height / 8);
  /** An outline round the page: one made here, or one that lies as they do. */
  function isPageBorder(s) {
    if (s.hidden || s.rotation) return false;
    if (s.role === 'pageborder') return (s.kind === 'group' || !!s.line || !!s.border_art) && s.w >= doc.width / 2 && s.h >= doc.height / 2;
    return !s.role && [1, 2].includes(s.shape_type) && isHollow(s) && !!(s.line || s.border_art) && s.w >= doc.width * 0.8 && s.h >= doc.height * 0.8
      && Math.abs(2 * s.x + s.w - doc.width) < 6 && Math.abs(2 * s.y + s.h - doc.height) < 6;
  }
  /** The borders round page `i`, of the page itself or, on the master page, of that. */
  const bordersOf = (i, master = masterMode) => (doc.pages[i] ? doc.pages[i].shapes.filter((s) => !!s.from_master === master && isPageBorder(s)) : []);
  /** Page borders whose line or pictures were taken off in Shape Format: nothing to be seen, and in
   * the way of the next one. */
  const spentBorders = (i, master = masterMode) => doc.pages[i].shapes.filter((s) => !!s.from_master === master && s.role === 'pageborder' && !s.line && !s.border_art && !s.locked && isHollow(s));
  let menuBorders = []; // the publication's own picture borders, as the menu lists them
  const theBorder = () => (doc ? bordersOf(current).pop() || null : null);
  /** Which of the menu's borders `s` is. */
  function borderKey(s) {
    if (!s) return 'none';
    if (s.kind === 'group') return '';
    if (s.border_art) {
      const t = s.border_art.tiles || [], own = designOf(s.border_art);
      return own ? 'a-' + artName(own) : 'doc:' + menuBorders.findIndex((d) => d.tiles.join(',') === t.join(','));
    }
    const l = s.line;
    if (!l) return '';
    if (l.compound) return { 1: 'double', 2: 'thickthin', 3: 'thinthick', 4: 'triple' }[l.compound] || '';
    if (l.dash) return { 6: 'dash', 5: 'dot', 8: 'dashdot' }[l.dash] || '';
    return s.shape_type === 2 ? 'round' : l.width <= 1 ? 'thin' : l.width < 3 ? 'medium' : 'thick';
  }
  /** Changes this page's border as one step: `change(borders)` alters them and gives back a new one
   * to put on the page, if there is one. False: it is locked. */
  function changeBorder(change) {
    commitEdit();
    const was = bordersOf(current);
    if (was.some((s) => s.locked)) { showNotes(["This page's border is locked in place. Right-click it and choose Unlock first."], 5000); return false; }
    pushUndo(current);
    const made = change(was);
    if (made) dropBorders(current, spentBorders(current));
    if (made) insertShapes(current, [Object.assign(made, { seq: nextSeq++ })]);
    borderDone();
    rerender(current);
    showSel();
    updateButtons();
    syncToolbar();
    return true;
  }
  /** What was selected may have gone with its border. */
  function borderDone() {
    if (!sel || !doc.pages[sel.page] || sel.shapes.every((s) => doc.pages[sel.page].shapes.includes(s))) return;
    sel = null;
    textSel = null;
    cellSel = null;
    cropMode = false;
  }
  /** Takes borders off page `i`. One that has been written in, or filled, only loses its line. */
  function dropBorders(i, list) {
    const pg = doc.pages[i], plain = (s) => s.kind === 'group' || isHollow(s);
    for (const s of list) if (!plain(s)) for (const key of ['line', 'border_art', 'role']) delete s[key];
    pg.shapes = pg.shapes.filter((s) => !list.includes(s) || !plain(s));
  }
  const sameArt = (s, art) => !!s.border_art && !s.line && (s.border_art.tiles || []).join(',') === art.tiles.join(',');
  /** Puts border `key` round this page ('none': takes it off): BORDER_LINES, 'a-' and a picture
   * border, or 'doc:' and the number of one already in the publication. `more(border)`: what else
   * to change about it, in the same step. */
  async function setPageBorder(key, more) {
    if (!doc || busy) return;
    const line = BORDER_LINES.find((b) => b[0] === key);
    let art = null;
    if (!line && key !== 'none') {
      const d = doc, page = current, master = masterMode;
      art = key.startsWith('doc:') ? menuBorders[+key.slice(4)] : await borderTiles(key.replace(/^a-/, ''));
      if (!art || doc !== d || current !== page || masterMode !== master) return;
    }
    const old = theBorder();
    if (key === 'none' && !old) return;
    // (the one there is chosen again: nothing to undo)
    if (!more && key !== 'none' && bordersOf(current).length === 1 && old.kind !== 'group' && (art ? sameArt(old, art) : borderKey(old) === key && Object.entries(line[2]).every(([n, v]) => old.line[n] === v))) return;
    changeBorder((was) => {
      // (one plain outline keeps its place and its colour; anything else makes way for a new one)
      const keep = key !== 'none' && was.length === 1 && was[0].kind !== 'group' ? was[0] : null;
      dropBorders(current, was.filter((s) => s !== keep));
      if (key === 'none') return null;
      const gap = borderGap(), s = keep || { kind: 'shape', x: gap, y: gap, w: doc.width - 2 * gap, h: doc.height - 2 * gap, wrap: 'none' };
      s.role = 'pageborder';
      s.shape_type = key === 'round' ? 2 : 1;
      if (key === 'round') s.adjust = [1100]; else delete s.adjust;
      if (art) {
        s.border_art = Object.assign(clone(art), { size: (s.border_art && s.border_art.size) || borderPick.size });
        delete s.line;
      } else {
        const l = s.line || {};
        s.line = Object.assign({ color: isHex(l.color) ? l.color : borderPick.color, inset: true }, l.sc ? { sc: l.sc } : {}, line[2]);
        delete s.border_art;
      }
      if (more) more(s);
      return keep ? null : s;
    });
  }
  /** Changes the look of the border there is (`all`: of each, where there are several; else of the
   * one the menu shows); without one, makes one. */
  function editPageBorder(fn, all) {
    const s = theBorder();
    if (!s) setPageBorder('medium', fn);
    else if (s.kind !== 'group') changeBorder((was) => { for (const b of all ? was.filter((x) => x.kind !== 'group') : [s]) { fn(b); b.role = 'pageborder'; } return null; });
  }
  function setBorderColor(c) {
    if (!doc || !isHex(c)) return;
    borderPick.color = c;
    recolourBorders(c.toLowerCase());
  }
  function ownBorderColors() {
    if (doc && bordersOf(current).some((b) => b.border_art && artColor(designOf(b.border_art)))) recolourBorders(null);
  }
  /** This page's borders in colour `c` (null: picture borders in their own), and nothing else
   * about them: each stays where it is and as big as it is. */
  async function recolourBorders(c) {
    const d = doc, page = current, master = masterMode, arts = new Map(), nameOf = (b) => (b.kind !== 'group' && b.border_art && designOf(b.border_art) ? artName(designOf(b.border_art)) : '');
    for (const name of new Set(bordersOf(page).map(nameOf).filter(Boolean))) {
      const art = await borderTiles(name + (c ? '|' + c : ''));
      if (!art || doc !== d || current !== page || masterMode !== master) return;
      arts.set(name, art);
    }
    editPageBorder((b) => {
      const art = arts.get(nameOf(b));
      if (art) Object.assign(b.border_art, clone(art));
      else if (c && b.line) { b.line.color = c; delete b.line.sc; }
    }, true);
  }
  function setBorderWidth(v) {
    if (!doc || !(v > 0)) { syncBorders(); return; }
    const now = theBorder();
    if (now && now.border_art) { v = Math.max(4, Math.min(72, v)); borderPick.size = v; } else v = Math.max(0.25, Math.min(40, v));
    editPageBorder((b) => { if (b.border_art) b.border_art.size = v; else if (b.line) b.line.width = v; });
  }
  function setBorderGap(v) {
    if (!doc || v === null || !(v >= 0)) { syncBorders(); return; }
    v = Math.min(v, borderRoom());
    editPageBorder((b) => { Object.assign(b, { x: v, y: v, w: doc.width - 2 * v, h: doc.height - 2 * v }); });
  }
  /** Every page gets this page's border (`off`: no page has one). */
  function borderEverywhere(off) {
    if (!doc || masterMode) return;
    commitEdit();
    const mine = off ? [] : bordersOf(current), pages = doc.pages.map((p, i) => i).filter((i) => (off || i !== current) && (mine.length || bordersOf(i).length));
    if (!pages.length || (!off && !mine.length)) return;
    if (pages.some((i) => bordersOf(i).some((s) => s.locked))) { showNotes(['A border on one of the pages is locked in place. Right-click it and choose Unlock first.'], 5000); return; }
    pushUndo();
    for (const i of pages) {
      dropBorders(i, bordersOf(i).concat(spentBorders(i)));
      const mark = (s) => { s.seq = nextSeq++; delete s.locked; (s.children || []).forEach(mark); };
      for (const s of mine) {
        // (the frame, not what has been written in it here; and one that is filled lies under
        // everything on the other pages, or it would cover it)
        const fresh = clone(s), to = doc.pages[i].shapes;
        if (s.kind !== 'group') for (const key of ['text', 'image', 'crop', 'link', 'alt', 'qr']) delete fresh[key];
        mark(fresh);
        if (s.kind === 'group' || isHollow(fresh)) to.push(fresh); else to.splice(to.filter((x) => x.from_master).length, 0, fresh);
      }
      if (i !== current) redraw(i);
    }
    borderDone();
    rerender(current);
    showSel();
    updateButtons();
    syncToolbar();
    showNotes([off ? 'No page has a border now. Undo puts them back.' : 'Every page has this border now.'], 4000);
  }
  /** A small picture of a border, in the colour chosen. */
  function borderPicture(key, color, list = menuBorders) {
    const c = isHex(color) ? color : '#000000', box = (at, w, more) => `<rect x="${at}" y="${at}" width="${44 - 2 * at}" height="${44 - 2 * at}" fill="none" stroke="${c}" stroke-width="${w}" ${more || ''}/>`;
    const lines = {
      thin: box(5, 0.8), medium: box(5, 1.6), thick: box(5, 4), double: box(4, 1.3) + box(8, 1.3), triple: box(3.5, 1.1) + box(6.7, 1.1) + box(9.9, 1.1),
      thickthin: box(4.5, 3) + box(9, 1), thinthick: box(3.5, 1) + box(8, 3), dash: box(5, 2, 'stroke-dasharray="5.4 3"'), dot: box(5, 2.2, 'stroke-dasharray="2.2 2.6"'),
      dashdot: box(5, 2, 'stroke-dasharray="6 2.4 2 2.4"'), round: box(5, 2.4, 'rx="7"'), none: '<path d="M10 34L34 10" stroke="#a4262c" stroke-width="1.5"/>',
    };
    let inner = lines[key];
    if (!inner) {
      const own = ownArt(key.slice(2)) && artSvg(key.slice(2) + (color ? '|' + color : '')), t = own ? null : (list[+key.slice(4)] || { tiles: [] }).tiles;
      const at = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [2, 3], [1, 3], [0, 3], [0, 2], [0, 1]], tile = [0, 1, 1, 2, 3, 3, 4, 5, 5, 6, 7, 7];
      inner = at.map(([x, y], i) => (own ? `<svg x="${x * 11 + 0.5}" y="${y * 11 + 0.5}" width="10" height="10" viewBox="0 0 64 64">${own}</svg>`
        : Number.isInteger(t[tile[i]]) ? `<image x="${x * 11 + 0.5}" y="${y * 11 + 0.5}" width="10" height="10" href="${imageUrl(t[tile[i]])}"/>` : '')).join('');
    }
    return `<svg viewBox="0 0 44 44" aria-hidden="true">${inner}</svg>`;
  }
  function fillBorders() {
    const box = $('pgblist');
    box.textContent = '';
    menuBorders = docBorderArt();
    const group = (title, list) => borderCells(box, title, list, 'border', (key, name) => (key === 'none' ? 'Takes the border off this page' : 'Page border: ' + name), (key) => {
      // (another design in the colour chosen for the last)
      const c = key.startsWith('a-') && theBorder() ? artColor(designOf(theBorder().border_art)) : null;
      setPageBorder(key + (c ? '|' + c : ''));
    });
    group('Lines', [['none', 'No border'], ...BORDER_LINES]);
    group('Pictures', Object.keys(BORDER_ART).map((k) => ['a-' + k, BORDER_ART_NAMES[k] || k]));
    group('In this publication', menuBorders.map((b, i) => ['doc:' + i, 'Border ' + (i + 1)]));
    syncBorders(true);
  }
  /** What the menu shows of this page's border. */
  function syncBorders(opening) {
    if (!doc || (!opening && $('pgborderpop').hidden)) return;
    const s = theBorder(), key = borderKey(s), art = !!(s && s.border_art), group = !!s && s.kind === 'group', color = s && s.line && isHex(s.line.color) ? s.line.color : borderPick.color;
    const design = art ? designOf(s.border_art) : null, tint = artColor(design);
    const active = document.activeElement, setv = (id, v) => { if ($(id) !== active) $(id).value = v; };
    for (const b of $('pgblist').querySelectorAll('[data-border]')) {
      b.setAttribute('aria-pressed', String(b.dataset.border === key));
      const pic = b.firstChild, own = b.dataset.border.startsWith('a-'), look = b.dataset.border + (own ? tint || '' : /^(doc:|none)/.test(b.dataset.border) ? '' : color);
      if (pic.opLook !== look) { pic.opLook = look; pic.innerHTML = borderPicture(b.dataset.border, own ? tint : color); }
    }
    $('pbcolor').value = design ? tint || BORDER_ART_COLORS[artName(design)][0] : color;
    $('pbcolor').disabled = (art && !design) || group;
    $('pbown').hidden = !tint;
    $('pbwidth').disabled = $('pbgap').disabled = group;
    $('pbwhat').textContent = art ? 'Size of the pictures' : 'Width';
    setv('pbwidth', group ? '' : fmtPt(art ? s.border_art.size : s && s.line ? s.line.width : 1.5));
    setv('pbgap', group ? '' : fmtLen(s ? s.x : borderGap()));
    $('pbsel').disabled = !s;
    $('pball').disabled = !s || masterMode || doc.pages.length < 2;
    $('pbnone').disabled = masterMode || !doc.pages.some((p, i) => bordersOf(i).length);
    $('pbnote').hidden = masterMode || !bordersOf(current, true).length;
  }

  // ---- drop-down lists ---------------------------------------------------------------------------
  // Every <select> opens a list OpenPub draws in its own page, not the one Windows draws: that
  // one is a window of its own, which the web view puts in the wrong place - 512 pixels to the
  // left on the PC it was found on - when OpenPub's window lies across two screens set to
  // different sizes of text (tools/screentest.js). The <select> stays the real control: what it
  // holds, its change event and what screen readers are told are as before.
  const listEl = document.createElement('div');
  listEl.className = 'pickpop listpop';
  listEl.id = 'listpop';
  listEl.setAttribute('role', 'listbox');
  listEl.hidden = true;
  document.body.appendChild(listEl);
  const dropList = { sel: null, rows: [], start: -1 };
  function openList(sel) {
    if (sel.disabled || sel.multiple || sel.size > 1) return;
    closeList(false);
    dropList.sel = sel;
    dropList.start = sel.selectedIndex;
    dropList.rows = [];
    listEl.textContent = '';
    listEl.setAttribute('aria-label', sel.getAttribute('aria-label') || sel.title || '');
    const add = (o) => {
      const d = mk('div', 'pr', o.label || o.textContent);
      d.setAttribute('role', 'option');
      d.opIndex = o.index;
      if (o.disabled) d.classList.add('off');
      else {
        // (mousedown: the list mustn't take the focus from the box it belongs to)
        d.addEventListener('mousedown', (e) => e.preventDefault());
        d.addEventListener('click', (e) => { e.stopPropagation(); sel.selectedIndex = o.index; closeList(true); });
        d.addEventListener('mousemove', () => markList(o.index, false));
      }
      listEl.appendChild(d);
      dropList.rows.push(d);
    };
    for (const c of sel.children) {
      if (c.tagName === 'OPTGROUP') {
        listEl.appendChild(mk('div', 'ph', c.label));
        for (const o of c.children) if (!o.hidden) add(o);
      } else if (c.tagName === 'OPTION' && !c.hidden) add(c);
    }
    listEl.hidden = false;
    const r = sel.getBoundingClientRect();
    listEl.style.minWidth = r.width + 'px';
    listEl.style.maxHeight = '';
    const h = listEl.offsetHeight, w = listEl.offsetWidth;
    // under its box; over it where there is more room (the zoom list at the bottom of the window)
    const below = window.innerHeight - r.bottom - 6, above = r.top - 6;
    const up = h > below && above > below;
    listEl.style.maxHeight = Math.max(80, Math.min(h, up ? above : below)) + 'px';
    listEl.style.top = (up ? Math.max(4, r.top - 2 - Math.min(h, above)) : r.bottom + 2) + 'px';
    listEl.style.left = Math.max(4, Math.min(r.left, window.innerWidth - w - 4)) + 'px';
    sel.setAttribute('aria-expanded', 'true');
    if (document.activeElement !== sel) sel.focus({ preventScroll: true });
    markList(sel.selectedIndex, true);
  }
  /** Shows which row is the chosen one (and, with the keyboard, chooses it as Windows' list does). */
  function markList(index, scroll) {
    for (const d of dropList.rows) {
      const on = d.opIndex === index;
      d.classList.toggle('at', on);
      d.setAttribute('aria-selected', String(on));
      if (on && scroll) d.scrollIntoView({ block: 'nearest' });
    }
  }
  /** `keep`: the row chosen stays chosen (and the box says it has changed); else as it was. */
  function closeList(keep) {
    const sel = dropList.sel;
    if (!sel) return;
    dropList.sel = null;
    listEl.hidden = true;
    sel.setAttribute('aria-expanded', 'false');
    if (!keep) sel.selectedIndex = dropList.start;
    // (Custom can be chosen again, to change the page's own size)
    else if (sel.selectedIndex !== dropList.start || (sel.id === 'pgsize' && sel.value === 'custom')) sel.dispatchEvent(new Event('change', { bubbles: true }));
    // the choice made, the keyboard goes back to the page (or the text), as in Publisher: else Esc,
    // Delete and the arrow keys would go on working in the list's box
    if (keep && sel.closest('#bar, #status') && !sel.closest('.pop') && !resumeTyping() && document.activeElement === sel) view.focus({ preventScroll: true });
    if (keep && doc && !busy && sel.closest('#bar')) syncToolbar(); // (a choice that couldn't be used isn't left standing)
  }
  document.addEventListener('mousedown', (e) => {
    const sel = e.target.closest && e.target.closest('select');
    if (sel && e.button === 0 && !sel.multiple && !(sel.size > 1)) {
      // (no list of Windows' own)
      e.preventDefault();
      if (dropList.sel === sel) closeList(false);
      else openList(sel);
    } else if (dropList.sel && !listEl.contains(e.target)) closeList(false);
  }, true);
  document.addEventListener('keydown', (e) => {
    const sel = dropList.sel;
    if (!sel) {
      // the keys that open Windows' list open this one
      const t = e.target;
      if (t && t.tagName === 'SELECT' && !t.multiple && !(t.size > 1) && (e.key === ' ' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')))) {
        e.preventDefault();
        e.stopPropagation();
        openList(t);
      }
      return;
    }
    const live = dropList.rows.filter((d) => !d.classList.contains('off')).map((d) => d.opIndex);
    const at = live.indexOf(sel.selectedIndex);
    const go = (i) => { sel.selectedIndex = live[Math.max(0, Math.min(live.length - 1, i))]; markList(sel.selectedIndex, true); };
    if (e.key === 'Escape') closeList(false);
    else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) closeList(true);
    else if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home' || e.key === 'PageUp') go(0);
    else if (e.key === 'End' || e.key === 'PageDown') go(live.length - 1);
    else if (e.key.length === 1 && !e.ctrlKey && !e.altKey) {
      // a letter: the next row that starts with it
      const k = e.key.toLowerCase();
      const starts = (i) => (sel.options[i].label || sel.options[i].textContent).trim().toLowerCase().startsWith(k);
      const next = live.slice(at + 1).concat(live.slice(0, at + 1)).find(starts);
      if (next != null) { sel.selectedIndex = next; markList(next, true); }
    } else return;
    // (Tab goes on to the next control as usual)
    if (e.key !== 'Tab') e.preventDefault();
    e.stopPropagation();
  }, true);
  window.addEventListener('blur', () => closeList(false));
  window.addEventListener('resize', () => closeList(false));
  document.addEventListener('wheel', (e) => { if (dropList.sel && !listEl.contains(e.target)) closeList(false); }, { capture: true, passive: true });

  // ---- the font and size lists ---------------------------------------------------------------------
  // A box to type in, with a list underneath: fonts each shown in their own lettering, sizes.
  const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 48, 54, 60, 72, 96];
  let systemFonts = null;
  const recentFonts = [];
  const pickEl = document.createElement('div');
  pickEl.className = 'pickpop';
  pickEl.id = 'pickpop';
  pickEl.setAttribute('role', 'listbox');
  pickEl.hidden = true;
  document.body.appendChild(pickEl);
  const pick = { input: null, rows: [], at: -1, start: '', applied: null, seen: null };
  const fontCss = (n) => '"' + String(n).replace(/["\\]/g, '') + '", "Segoe UI", sans-serif';

  async function loadSystemFonts() {
    if (systemFonts) return systemFonts;
    try {
      const list = await (await fetch('fonts.json')).json();
      systemFonts = Array.isArray(list) ? list.filter((n) => typeof n === 'string') : [];
    } catch (e) {
      systemFonts = [];
    }
    return systemFonts;
  }
  /** Learns how tall the lines of fonts are that this publication hasn't used yet, so that text in
   * them is laid out now as it will be when the publication is opened again. Says whether any were new. */
  async function meetFonts(names) {
    const d = doc;
    if (!d) return false;
    if (!d.fonts) d.fonts = {};
    let any = false;
    await Promise.all([...new Set(names)].filter((n) => typeof n === 'string' && n && n.length <= 64 && !(n in d.fonts)).slice(0, 60).map(async (n) => {
      try {
        const m = await (await fetch('fontinfo/' + [...new TextEncoder().encode(n)].map((b) => b.toString(16).padStart(2, '0')).join(''))).json();
        if (m && typeof m.ascent === 'number') { d.fonts[n] = m; any = true; }
      } catch (e) { /* (an estimate is used instead) */ }
    }));
    return any && d === doc;
  }
  /** The fonts the publication uses. */
  function docFonts() {
    const names = new Set();
    if (!doc) return [];
    const walk = (s) => {
      for (const o of owners(s)) for (const p of o.paras) for (const r of p.runs) if (r.font) names.add(r.font);
      if (s.wordart && s.wordart.font) names.add(s.wordart.font);
    };
    for (const p of everyPage()) for (const s of p.shapes) walk(s);
    return [...names].sort((a, b) => a.localeCompare(b));
  }
  function pickKind(input) {
    return /^(m-)?size$/.test(input.id) ? 'size' : 'font';
  }
  function openPick(input, filter) {
    pick.input = input;
    pickEl.textContent = '';
    pick.rows = [];
    pick.at = -1;
    if (pick.seen) pick.seen.disconnect();
    // (each font is drawn in its own lettering only when its row scrolls into view)
    pick.seen = new IntersectionObserver((list) => {
      for (const e of list) if (e.isIntersecting && e.target.opFont) { e.target.style.fontFamily = fontCss(e.target.opFont); pick.seen.unobserve(e.target); }
    }, { root: pickEl });
    const head = (t) => pickEl.appendChild(mk('div', 'ph', t));
    const row = (value, font) => {
      const d = mk('div', 'pr', value);
      d.dataset.v = value;
      d.setAttribute('role', 'option');
      if (font) { d.opFont = value; d.title = value; }
      d.addEventListener('mousedown', (e) => { e.preventDefault(); choosePick(value); });
      pickEl.appendChild(d);
      pick.rows.push(d);
      if (font) pick.seen.observe(d);
    };
    if (pickKind(input) === 'size') {
      for (const s of FONT_SIZES) row(String(s));
    } else {
      const q = String(filter || '').trim().toLowerCase();
      const match = (n) => !q || n.toLowerCase().includes(q);
      const inDoc = docFonts().filter(match), rec = recentFonts.filter(match);
      const all = (systemFonts || []).filter(match);
      if (inDoc.length) { head('In this publication'); inDoc.forEach((n) => row(n, true)); }
      if (rec.length) { head('Recently used'); rec.forEach((n) => row(n, true)); }
      if (all.length) { head(systemFonts.length ? 'All fonts' : 'Fonts'); all.forEach((n) => row(n, true)); }
      if (!pick.rows.length) pickEl.appendChild(mk('div', 'pe', q ? `No font called "${filter}" on this computer. Press Enter to use the name anyway.` : 'No fonts found.'));
    }
    const r = input.getBoundingClientRect();
    pickEl.style.left = Math.max(4, Math.min(r.left, window.innerWidth - 270)) + 'px';
    pickEl.style.top = r.bottom + 2 + 'px';
    pickEl.style.minWidth = Math.max(r.width, pickKind(input) === 'size' ? 64 : 230) + 'px';
    pickEl.hidden = false;
    // (low down, by the Mini Toolbar: over its box when there is more room there)
    pickEl.style.maxHeight = '';
    const below = window.innerHeight - r.bottom - 8, above = r.top - 8;
    if (pickEl.offsetHeight > below) {
      const up = above > below;
      pickEl.style.maxHeight = Math.max(90, up ? Math.min(420, above) : below) + 'px';
      if (up) pickEl.style.top = Math.max(4, r.top - 2 - pickEl.offsetHeight) + 'px';
    }
    input.setAttribute('aria-expanded', 'true');
    const cur = String(input.value).trim().toLowerCase();
    const i = pick.rows.findIndex((d) => d.dataset.v.toLowerCase() === cur);
    markPick(i >= 0 ? i : q0(filter) ? 0 : -1);
  }
  const q0 = (f) => !!String(f || '').trim();
  function markPick(i) {
    if (pick.rows[pick.at]) pick.rows[pick.at].classList.remove('at');
    pick.at = i;
    const d = pick.rows[i];
    if (d) { d.classList.add('at'); d.scrollIntoView({ block: 'nearest' }); }
  }
  function closePick() {
    if (pickEl.hidden) return;
    pickEl.hidden = true;
    if (pick.seen) pick.seen.disconnect();
    if (pick.input) pick.input.setAttribute('aria-expanded', 'false');
  }
  /** Applies a font or size from the list or typed in the box. */
  function applyPick(input, value) {
    const v = String(value).trim();
    if (!v) return;
    pick.applied = v;
    if (pickKind(input) === 'size') {
      const n = parseFloat(v.replace(',', '.'));
      if (n >= 1 && n <= 999) format({ size: Math.round(n * 10) / 10 });
      else { showNotes(['Choose a size from 1 to 999 points.'], 5000); settled(input); }
      return;
    }
    const i = recentFonts.indexOf(v);
    if (i >= 0) recentFonts.splice(i, 1);
    recentFonts.unshift(v);
    recentFonts.length = Math.min(recentFonts.length, 6);
    if (input.id === 'wafont') setWordArt({ font: v });
    else format({ font: v });
    // a font CSS only finds by its full name: drawn again once it is ready (render.js prepareFonts)
    Promise.all([OpenPub.prepareFonts(null, [v]), meetFonts([v])]).then(([added, met]) => {
      if ((added.length || (met && !editing)) && doc) { for (let i = 0; i < doc.pages.length; i++) redraw(i); if (!editing) redrawParks(); }
    });
  }
  function choosePick(value) {
    const input = pick.input;
    if (!input) return;
    input.value = value;
    closePick();
    pick.applied = String(value).trim();
    resumeTyping();
    applyPick(input, value);
    input.blur();
    if (!editing) view.focus({ preventScroll: true });
  }
  for (const input of document.querySelectorAll('input.picker')) {
    input.addEventListener('focus', () => {
      pick.start = input.value;
      pick.applied = null;
      input.select();
      loadSystemFonts().then(() => { if (document.activeElement === input) openPick(input, ''); });
    });
    input.addEventListener('mousedown', () => { if (document.activeElement === input && pickEl.hidden) openPick(input, ''); });
    input.addEventListener('click', () => {
      if (!pickEl.hidden && pick.input === input) return;
      pick.start = input.value;
      pick.applied = null;
      loadSystemFonts().then(() => openPick(input, ''));
    });
    input.addEventListener('input', () => { if (pickKind(input) === 'font') openPick(input, input.value); });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (pickEl.hidden || pick.input !== input) openPick(input, '');
        else markPick(Math.max(0, Math.min(pick.rows.length - 1, pick.at + (e.key === 'ArrowDown' ? 1 : -1))));
      } else if (e.key === 'Enter' || (e.key === 'Tab' && $('minibar').contains(input))) {
        e.preventDefault();
        const d = !pickEl.hidden && pick.input === input && pick.rows[pick.at];
        if (d && (pickKind(input) === 'font' || d.dataset.v === String(input.value).trim())) choosePick(d.dataset.v);
        else { const v = input.value; closePick(); pick.applied = String(v).trim(); resumeTyping(); applyPick(input, v); input.blur(); if (!editing) view.focus({ preventScroll: true }); }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        input.value = pick.start;
        closePick();
        if (!resumeTyping()) {
          input.blur();
          view.focus({ preventScroll: true });
        }
      } else if (e.key === 'Tab') closePick();
    });
    input.addEventListener('blur', () => {
      closePick();
      // a name or size typed and left: use it (unless it is already what the text has: the
      // window may report focus late, after the choice was applied)
      const v = String(input.value).trim();
      if (!v || v === pick.start || v === pick.applied) return;
      const st = currentStyle();
      const now = pickKind(input) === 'size' ? st && String(st.size) : input.id === 'wafont' ? sel && sel.shape && sel.shape.wordart && sel.shape.wordart.font : st && st.font;
      if (now != null && String(now).toLowerCase() === v.toLowerCase() && (input.id === 'wafont' || !differing().has(pickKind(input) === 'size' ? 'size' : 'font'))) return;
      pickLeft = true;
      try { applyPick(input, v); } finally { pickLeft = false; }
    });
  }
  window.addEventListener('resize', closePick);
  view.addEventListener('scroll', closePick);

  // ---- WordArt typed on the page ---------------------------------------------------------------
  // The words go in a box on the page next to the WordArt, which follows as they are typed.
  let waEdit = null;
  function editWordArt(page, shape, typed) {
    commitEdit();
    endWordArt();
    if (!shape || !shape.wordart || !sheets[page]) return;
    if (current !== page) goTo(page);
    select(page, shape);
    renderSheet(sheets[page]);
    const s = sheets[page];
    const ta = document.createElement('textarea');
    ta.className = 'waedit';
    ta.setAttribute('aria-label', 'WordArt words');
    ta.spellcheck = prefs.spelltype;
    ta.value = shape.wordart.text;
    // under the WordArt (above it near the bottom of the page), as wide as it
    const b = aabb(shape);
    const w = Math.max(b.w, 150 / k());
    const lines = Math.max(1, ta.value.split('\n').length);
    const h = (Math.min(4, lines) * 26 + 16) / k();
    const y = b.y + b.h + h + 6 / k() > doc.height ? b.y - h - 6 / k() : b.y + b.h + 6 / k();
    ta.style.left = Math.max(0, b.x) * k() + 'px';
    ta.style.top = Math.max(0, y) * k() + 'px';
    ta.style.width = w * k() + 'px';
    ta.style.height = h * k() + 'px';
    ta.style.fontFamily = fontCss(shape.wordart.font);
    ta.style.fontSize = '18px';
    if (shape.wordart.bold) ta.style.fontWeight = 'bold';
    if (shape.wordart.italic) ta.style.fontStyle = 'italic';
    s.el.appendChild(ta);
    const ed = { page, shape, ta, before: shape.wordart.text, timer: 0 };
    waEdit = ed;
    const changed = () => {
      setDirty(true);
      shape.wordart.text = ta.value.replace(/\r\n?/g, '\n') || ' ';
      clearTimeout(ed.timer);
      ed.timer = setTimeout(() => { if (waEdit === ed) { rerender(page); } }, 120);
    };
    ta.addEventListener('input', changed);
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (accentKey(e, (ch) => { ta.setRangeText(ch, ta.selectionStart, ta.selectionEnd, 'end'); changed(); })) return;
      if (e.key === 'Escape' || e.key === 'Tab' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        endWordArt();
        view.focus({ preventScroll: true });
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save(e.shiftKey);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && ta.value === ed.before) {
        e.preventDefault();
      }
    });
    // (the box for a sign, in the symbols list, puts one where the cursor is)
    ta.addEventListener('blur', () => setTimeout(() => { if (waEdit === ed && document.activeElement !== ta && document.activeElement !== $('symother')) endWordArt(); }, 0));
    // (and a click anywhere else, whether or not the window had the keyboard)
    const away = (e) => {
      if (waEdit !== ed) { document.removeEventListener('pointerdown', away, true); return; }
      // (the symbols list, and the tabs on the way to it, leave the words being typed open)
      if (e.target === ta || (e.target.closest && e.target.closest('#sympop, #addsym, #del, [role=tab]'))) return;
      document.removeEventListener('pointerdown', away, true);
      endWordArt();
    };
    document.addEventListener('pointerdown', away, true);
    ta.focus({ preventScroll: true });
    if (typed != null) {
      ta.value = typed;
      ta.setSelectionRange(typed.length, typed.length);
      changed();
    } else ta.select();
    updateSelInfo('WordArt – type the words, then press Esc or click away');
  }
  function endWordArt() {
    if (!waEdit) return;
    const { page, shape, ta, before, timer } = waEdit;
    waEdit = null;
    clearTimeout(timer);
    ta.remove();
    const now = shape.wordart.text;
    if (now !== before) {
      // one undo step for the whole edit
      shape.wordart.text = before;
      pushUndo(page);
      shape.wordart.text = now;
    }
    rerender(page);
    updateSelInfo();
    syncToolbar();
  }

  // ---- text that doesn't fit its box -------------------------------------------------------------
  /** Red markers on the boxes whose text doesn't all show (editor only: not printed or exported). */
  function markOverflow(s, wrap) {
    for (const m of s.el.querySelectorAll('.ovf')) m.remove();
    if (busy) return;
    for (const box of wrap.querySelectorAll('.op-text')) {
      if (!box.opOverflow) continue;
      const el = box.closest('.op-shape');
      const sh = el && el.opShape;
      if (!sh) continue;
      const m = document.createElement('button');
      m.className = 'ovf';
      m.textContent = '!';
      m.title = "Some of the text doesn't fit in this box. Click to choose how to fix it.";
      m.setAttribute('aria-label', "Text doesn't fit");
      // at the bottom right corner of the box (turned with it)
      const a = (sh.rotation || 0) * Math.PI / 180;
      const cx = sh.x + sh.w / 2 + (sh.w / 2) * Math.cos(a) - (sh.h / 2) * Math.sin(a);
      const cy = sh.y + sh.h / 2 + (sh.w / 2) * Math.sin(a) + (sh.h / 2) * Math.cos(a);
      m.style.left = cx * k() + 'px';
      m.style.top = cy * k() + 'px';
      m.addEventListener('pointerdown', (e) => e.stopPropagation());
      m.addEventListener('click', (e) => {
        e.stopPropagation();
        select(s.index, sh);
        showTab('textbox');
      });
      s.el.appendChild(m);
    }
  }
  function overflowing(page, sh) {
    const el = shapeEl(page, sh);
    return !!el && [...el.querySelectorAll('.op-text')].some((b) => b.opOverflow);
  }
  /** Shapes in the selection whose text can be fitted (not turned, not part of linked boxes). */
  function fitTargets() {
    if (!sel) return [];
    const chains = OpenPub.storyChains(doc);
    return sel.shapes.filter((s) => s.text && s.kind !== 'table' && !s.wordart && !chains.has(s.text.story));
  }
  /** The boxes whose words can be split at the end of a line or not (linked ones too). */
  const hyphenTargets = () => (sel ? sel.shapes.filter((s) => s.text && s.kind !== 'table' && !s.wordart) : []);
  /** Splits long words with a hyphen in the selected text, or stops doing so; in linked boxes, all through the story. */
  function toggleHyphens() {
    const list = hyphenTargets();
    if (!list.length) return;
    commitEdit();
    const off = !list.every((s) => s.text.no_hyphen), pages = new Set([sel.page]);
    const chains = list.map(chainOf);
    pushUndo(chains.some(Boolean) ? null : sel.page);
    const set = (s) => { if (off) s.text.no_hyphen = true; else delete s.text.no_hyphen; };
    list.forEach((s, i) => { set(s); for (const f of chains[i] || []) { set(f.shape); pages.add(f.page); } });
    for (const i of pages) rerender(i);
    showSel();
    syncToolbar();
  }
  /** Where the text of a box ends, in points below the top of the box (null if it has none). */
  function textBottom(page, sh) {
    const el = shapeEl(page, sh);
    const flow = el && el.querySelector('.op-flow');
    if (!flow) return null;
    // (text turned on its side has no bottom to grow the box to)
    if (el.querySelector(':scope > .op-turn')) return null;
    // (measured unturned)
    const turn = el.style.transform;
    if (turn) el.style.transform = 'none';
    const top = el.getBoundingClientRect().top;
    let bottom = null;
    for (const span of flow.querySelectorAll('span')) {
      if (span.classList.contains('op-wrap') || !/\S/.test(span.textContent.replace(/[\u00AD\u2060\u200B]/g, ''))) continue;
      for (const r of span.getClientRects()) if (r.height) bottom = Math.max(bottom == null ? -Infinity : bottom, r.bottom);
    }
    if (turn) el.style.transform = turn;
    return bottom == null ? null : (bottom - top) / k();
  }
  // ---- text that keeps fitting its box (Text fit, 0.3.80)
  // As Publisher's Text Fit: `text.fit` is "grow", "shrink" or "best". Every change to a page is
  // pushUndo(), the change, rerender(): the first notes what each such box was like, the last
  // fits those that have changed - as part of the same step, so Undo takes both back. Nothing
  // is fitted when a publication is opened, or by Undo.
  let fitWas = null;     // seq -> the box and its text before the change
  let fitting = false;
  const fitExact = new Map(); // seq -> { size shown: size before rounding }, so that a heading and its text keep their proportions
  const fitSig = (sh) => sh.text.fit + '|' + Math.round(sh.w * 100) + '|' + (sh.text.fit === 'grow' ? '' : Math.round(sh.h * 100)) + '|' + JSON.stringify([sh.text.paras, sh.text.margins, sh.text.columns, sh.text.column_gap, sh.text.rotate]);
  function noteFits(page) {
    fitWas = new Map();
    for (const p of page == null ? doc.pages : [].concat(page).map((i) => doc.pages[i])) for (const sh of p.shapes) if (sh.text && sh.text.fit) fitWas.set(sh.seq, fitSig(sh) + (sh.text.fit === 'grow' ? '|' + sh.h : ''));
  }
  function keepFits(i) {
    if (!fitWas || fitting || editing || masterMode) return;
    const chains = OpenPub.storyChains(doc);
    const list = doc.pages[i].shapes.filter((sh) => sh.text && sh.text.fit && sh.kind !== 'table' && !sh.wordart && !chains.has(sh.text.story)
      && fitWas.has(sh.seq) && fitWas.get(sh.seq) !== fitSig(sh) + (sh.text.fit === 'grow' ? '|' + sh.h : ''));
    if (!list.length) return;
    fitting = true;
    try { for (const sh of list) fitOne(i, sh); } finally { fitting = false; }
    // (what is known of the other pages stays: they may still have to be fitted)
    const was = fitWas;
    noteFits(i);
    for (const [q, v] of was) if (!fitWas.has(q)) fitWas.set(q, v);
    if (sel && sel.page === i) showSel();
  }
  /** Fits one box by its `text.fit`. */
  function fitOne(page, sh) {
    if (sh.text.fit === 'grow') growBox(page, sh);
    else if (sh.text.fit === 'shrink') { if (overflowing(page, sh)) shrinkOne(page, sh); }
    else bestFit(page, sh);
  }
  /** Chooses how the selected boxes keep fitting ('' - they don't), and fits them now. */
  function setFit(how) {
    const list = fitTargets();
    if (!list.length) return;
    commitEdit();
    const page = sel.page;
    pushUndo(page);
    fitting = true;
    try {
      for (const sh of list) {
        if (!how) { delete sh.text.fit; continue; }
        sh.text.fit = how;
        fitOne(page, sh);
      }
    } finally { fitting = false; }
    noteFits(page);
    rerender(page);
    showSel();
    syncToolbar();
    if (list.some((sh) => overflowing(page, sh))) showNotes(["Even at 6 pt the text doesn't fit: make the box bigger."], 7000);
  }
  const layoutAgain = (page) => { const s = sheets[page]; if (s) renderSheet(s, true); };
  /** Whether a word is wider than the lines of its box (it would be cut in two). */
  function wordTooWide(sh) {
    const t = sh.text, m = t.margins || [0, 0, 0, 0], n = Math.max(1, t.columns || 1);
    const across = t.rotate ? sh.h - m[1] - m[3] : sh.w - m[0] - m[2];
    const line = (across - (n - 1) * (t.column_gap || 0)) / n;
    return t.paras.some((p) => {
      const wide = line - Math.max(0, p.left || 0) - Math.max(0, p.right || 0);
      let w = 0, room = wide - Math.max(0, p.first || 0); // (the first word: beside its own indent)
      for (const r of p.runs) {
        if (r.object) { w = 0; continue; }
        const parts = String(r.text || '').split(/(\s+)/);
        for (const x of parts) {
          if (!x) continue;
          if (/^\s/.test(x)) { w = 0; room = wide; continue; }
          w += OpenPub.textWidth(r.size ? r : Object.assign({}, r, { size: 11 }), x);
          if (w > room) return true;
        }
      }
      return false;
    });
  }
  /** Makes the text of a box as large as fits, its sizes in proportion. */
  function bestFit(page, sh) {
    const runs = (ps) => ps.flatMap((p) => p.runs.filter((r) => !r.object));
    if (!runs(sh.text.paras).some((r) => /\S/.test(r.text || ''))) return;
    const orig = clone(sh.text.paras), was = fitExact.get(sh.seq) || {};
    const exact = runs(orig).map((r) => was[r.size || 11] || r.size || 11);
    const bullets = (ps, f) => { for (const p of ps) if (p.bullet && p.bullet.size) p.bullet.size = Math.max(1, Math.round(p.bullet.size * f * 2) / 2); };
    const max = Math.max(...exact);
    const apply = (n) => { // (the largest text at n half points)
      sh.text.paras = clone(orig);
      runs(sh.text.paras).forEach((r, j) => { r.size = Math.max(6, Math.round(exact[j] * n / max) / 2); });
      bullets(sh.text.paras, n / 2 / max);
      layoutAgain(page);
      return !overflowing(page, sh) && !wordTooWide(sh);
    };
    let lo = 12, hi = 2 * Math.max(6, Math.min(400, Math.ceil(sh.text.rotate ? sh.w : sh.h)));
    if (apply(lo)) while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (apply(mid)) lo = mid; else hi = mid - 1; }
    apply(lo);
    const now = {};
    runs(sh.text.paras).forEach((r, j) => { now[r.size] = Math.max(6, exact[j] * lo / max / 2); });
    fitExact.set(sh.seq, now);
  }
  /** Makes a box as tall as its text. */
  function growBox(page, sh) {
    const keep = { h: sh.h, valign: sh.text.valign };
    // (in a triangle or an oval the room for the words grows with the height: the least height at
    // which they all show, 0.4.13)
    if (!plainBox(sh)) {
      if (textBottom(page, sh) == null) return; // (no words, or turned on their side)
      // (the last words have to end inside the shape's own room: one line counts as showing as
      // long as half of it does)
      const under = (sh.text.margins ? sh.text.margins[3] : 0) + (sh.line ? (sh.line.width || 0) / 2 : 0);
      const fits = (h) => {
        sh.h = h;
        layoutAgain(page);
        let g = null;
        try { g = OpenPubGeometry(sh); } catch (e) { /* (drawn as a box) */ }
        const end = textBottom(page, sh);
        return !overflowing(page, sh) && end != null && end + under <= Math.min(h, !g || !g.text ? h : sh.flip_v ? h - g.text[1] : g.text[3]) + 0.5; // (upside down: so is its room)
      };
      let lo = 12, hi = Math.max(12, Math.ceil(keep.h)), room = true;
      sh.text.valign = 'top';
      // (most often it is right as it is: every try draws the page)
      if (fits(hi)) { if (hi > lo && !fits(hi - 1)) lo = hi; } else { lo = hi + 1; hi = Math.ceil(Math.max(lo, doc.height * 2)); room = fits(hi); }
      while (room && lo < hi) { const mid = (lo + hi) >> 1; if (fits(mid)) hi = mid; else lo = mid + 1; }
      if (keep.valign === undefined) delete sh.text.valign; else sh.text.valign = keep.valign;
      sh.h = room ? hi : keep.h;
      layoutAgain(page);
      return;
    }
    // laid out from the top in a very tall box, to see where the text ends
    sh.text.valign = 'top';
    sh.h = Math.max(sh.h, doc.height * 2);
    layoutAgain(page);
    const end = textBottom(page, sh);
    if (keep.valign === undefined) delete sh.text.valign; else sh.text.valign = keep.valign;
    sh.h = end == null ? keep.h : Math.max(12, Math.ceil(end + (sh.text.margins ? sh.text.margins[3] : 0) + 2));
    layoutAgain(page);
  }
  /** Makes each selected box as tall as its text. */
  function fitBoxToText() {
    const list = fitTargets();
    if (!list.length) return;
    commitEdit();
    const page = sel.page;
    pushUndo(page);
    let off = false;
    for (const sh of list) {
      growBox(page, sh);
      if (sh.y + sh.h > doc.height + 0.5) off = true;
    }
    rerender(page);
    showSel();
    syncToolbar();
    if (off) showNotes(['The box now runs past the bottom of the page: move it up, or make the text smaller.'], 6000);
  }
  /** Makes the text of a box smaller, in half-point steps, until it all shows (false: it can't). */
  function shrinkOne(page, sh) {
    const orig = clone(sh.text.paras);
    const sizes = orig.flatMap((p) => p.runs.filter((r) => !r.object).map((r) => r.size || 11));
    const max = Math.max(6.5, ...sizes);
    const steps = Math.ceil((max - 6) / 0.5);
    const apply = (n) => {
      const f = (max - 0.5 * n) / max;
      sh.text.paras = clone(orig);
      for (const p of sh.text.paras) {
        for (const r of p.runs) if (!r.object) r.size = Math.max(6, Math.round((r.size || 11) * f * 2) / 2);
        if (p.bullet && p.bullet.size) p.bullet.size = Math.max(1, Math.round(p.bullet.size * f * 2) / 2);
      }
      layoutAgain(page);
      return !overflowing(page, sh);
    };
    // the fewest steps that make it fit (none do: the text keeps its sizes)
    if (!apply(steps)) {
      sh.text.paras = orig;
      layoutAgain(page);
      return false;
    }
    let lo = 1, hi = steps;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (apply(mid)) hi = mid; else lo = mid + 1;
    }
    apply(hi);
    return true;
  }
  /** Makes the text of each selected box smaller, in half-point steps, until it all shows. */
  function shrinkTextToFit() {
    const list = fitTargets().filter((sh) => overflowing(sel.page, sh));
    if (!list.length) { showNotes(['The text already fits.'], 3000); return; }
    commitEdit();
    const page = sel.page;
    pushUndo(page);
    let stuck = false;
    for (const sh of list) if (!shrinkOne(page, sh)) stuck = true;
    rerender(page);
    showSel();
    syncToolbar();
    if (stuck) showNotes(["Even at 6 pt the text doesn't fit: make the box bigger, or use Make box fit text."], 7000);
  }


  // ---- linked text boxes -------------------------------------------------------------------------
  // Text can carry on from one box into others (a newsletter article continued on page 4): the
  // boxes share a story (text.story), the first holds its paragraphs and the others have
  // text.chain 1, 2, ... and no paragraphs of their own - as Publisher's files have them.

  /** The linked boxes `sh` is one of, in order, as { shape, page } (null if it isn't linked). */
  function chainOf(sh) {
    const story = sh && sh.text && sh.text.story;
    return (story && OpenPub.storyChains(doc).get(story)) || null;
  }
  /** A text box that can take part in linking (not a table, WordArt, or a shape's own text). */
  const linkable = (sh) => !!sh && !!sh.text && sh.kind === 'text' && !sh.wordart;
  /** Whether a box's text body has no text in it. */
  const emptyText = (t) => !t || !t.paras || t.paras.every((p) => p.runs.every((r) => !r.object && !/\S/.test(String(r.text || '').replace(/[­⁠\u200B]/g, ''))));
  /** The selected box, if text can be linked on from it (it isn't followed by another already). */
  function linkSource() {
    if (!sel || sel.shapes.length !== 1 || !linkable(sel.shape)) return null;
    const c = chainOf(sel.shape);
    if (c && c[c.length - 1].shape !== sel.shape) return null;
    return { page: sel.page, shape: sel.shape };
  }
  /** "Link to text box": the next click on an empty text box (or on an empty part of a page, for
   * a new box) carries the selected box's text on into it. */
  function armLink() {
    const from = linkSource();
    if (!from) return;
    commitEdit();
    closeMenus();
    cancelTool();
    tool = { kind: 'link', from };
    document.body.classList.add('drawing', 'linking');
    $('toolhint').firstChild.textContent = 'Click an empty text box to carry the text on into it (on any page), or click an empty part of a page for a new box.';
    $('toolhint').hidden = false;
    updateSelInfo('Linking a text box – Esc to cancel');
  }
  /** The click that chooses where the text goes on (`target`: a shape clicked, or null; `p`: the
   * point on page `page`). Returns a reason it can't be done, or '' when done. */
  function linkTo(page, target, p) {
    const from = tool && tool.kind === 'link' ? tool.from : null;
    cancelTool();
    if (!from || !doc.pages[from.page] || !doc.pages[from.page].shapes.includes(from.shape)) return 'The box to link from has gone.';
    if (target === from.shape) return "That's the box the text comes from: click another text box.";
    const inPage = (list) => list.some((s) => s === target || (s.children && inPage(s.children)));
    if (target && !inPage(doc.pages[page].shapes)) return 'That box is on the master page: choose a text box on the page itself.';
    if (target && !linkable(target)) return 'Text can only carry on into a text box.';
    if (target && chainOf(target)) return 'That text box is already linked to others. Choose an empty one that isn\'t, or break its link first (Text Box > Break link).';
    if (target && !emptyText(target.text)) return 'That text box already has text in it. Text can only carry on into an empty box.';
    pushUndo(null);
    const src = from.shape;
    // a new box where the page was clicked: as wide as the one the text comes from
    if (!target) {
      const w = Math.min(src.w, doc.width), h = Math.min(src.h, Math.max(36, doc.height - p.y));
      target = { kind: 'text', shape_type: 202, seq: nextSeq++, x: Math.max(0, Math.min(p.x, doc.width - w)), y: Math.max(0, Math.min(p.y, doc.height - h)), w, h, text: newTextBody() };
      insertShapes(page, [target]);
    }
    const chain = chainOf(src);
    let story = src.text.story;
    // (a box with a story number of its own keeps it; new boxes all have 0)
    if (!chain) {
      const used = story ? countStory(story) : 0;
      if (!story || used > 1) story = freshStory();
      src.text.story = story;
      delete src.text.chain;
    }
    const last = chain ? Math.max(...chain.map((f) => f.shape.text.chain || 0)) : 0;
    const t = target.text || newTextBody();
    target.text = Object.assign({}, t, { story, chain: last + 1, paras: [] });
    const pages = new Set([from.page, page, ...(chain || []).map((f) => f.page)]);
    for (const i of pages) redraw(i);
    rerender(page);
    goTo(page);
    select(page, target);
    return '';
  }
  /** How many text bodies in the publication have story number `id`. */
  function countStory(id) {
    let n = 0;
    const walk = (list) => { for (const s of list) { if (s.text && s.text.story === id) n++; if (s.children) walk(s.children); } };
    everyPage().forEach((pg) => walk(pg.shapes));
    return n;
  }
  /** "Break link": the text stops flowing on after the selected box; the boxes after it become
   * empty boxes of their own, and the text they showed goes back into the boxes before (as
   * Publisher does: it then doesn't fit, and shows the red marker). */
  function breakLink() {
    if (!sel || sel.shapes.length !== 1) return;
    const c = chainOf(sel.shape);
    const at = c ? c.findIndex((f) => f.shape === sel.shape) : -1;
    if (at < 0 || at === c.length - 1) return;
    commitEdit();
    pushUndo(null);
    for (const f of c.slice(at + 1)) {
      f.shape.text = Object.assign({}, f.shape.text, { story: freshStory(), paras: newTextBody().paras });
      delete f.shape.text.chain;
    }
    // (one box left: an ordinary text box again)
    if (at === 0) delete sel.shape.text.chain;
    for (const i of new Set(c.map((f) => f.page))) redraw(i);
    rerender(sel.page);
    showSel();
    syncToolbar();
  }
  /** The box before or after the selected one in its chain (`step` -1 / 1), shown and selected. */
  function stepLinked(step) {
    if (!sel || sel.shapes.length !== 1) return;
    const c = chainOf(sel.shape);
    const at = c ? c.findIndex((f) => f.shape === sel.shape) : -1;
    const f = at >= 0 && c[at + step];
    if (!f) return;
    commitEdit();
    goTo(f.page);
    select(f.page, f.shape);
  }

  // ---- drawing new boxes, shapes and lines with the mouse -----------------------------------------
  // A tool is chosen with a button; then a click on the page puts the thing there at its usual
  // size, or a drag draws it at the size wanted. Esc (or Cancel) puts the tool down.
  let tool = null;
  const TOOL_NAMES = { text: 'a text box', line: 'a line' };
  function armTool(kind, type, name, arrows) {
    if (!doc) return;
    commitEdit();
    closeMenus();
    tool = { kind, type, arrows };
    document.body.classList.add('drawing');
    const what = name || TOOL_NAMES[kind] || 'the shape';
    $('toolhint').firstChild.textContent = kind === 'line' ? `Drag on the page from one end of the line to the other${arrows === 'end' ? ', where the arrowhead goes' : ''}. Or press Enter.` : `Click on the page to add ${what}, or drag to draw it the size you want. Or press Enter.`;
    $('toolhint').hidden = false;
    updateSelInfo('Drawing ' + what + ' – Esc to cancel');
    announce('Press Enter to add ' + what + ', Escape to cancel.');
    view.focus({ preventScroll: true }); // (so that Enter reaches the page, 0.4.13)
  }
  function cancelTool() {
    if (!tool) return false;
    tool = null;
    document.body.classList.remove('drawing', 'linking', 'painting');
    $('painter').classList.remove('on');
    $('painter').setAttribute('aria-pressed', 'false');
    $('toolhint').hidden = true;
    updateSelInfo();
    return true;
  }
  /** Puts the chosen thing on the page: `f` its frame, `flip` for a line drawn right to left or upwards. */
  function placeTool(page, f, flip) {
    const t = tool;
    cancelTool();
    if (!t) return;
    if (current !== page) setCurrent(page, true);
    if (t.kind === 'text') addShape({ kind: 'text', shape_type: 202, x: f.x, y: f.y, w: f.w, h: f.h, text: newTextBody() }, true);
    else if (t.kind === 'line') {
      const s = { kind: 'line', shape_type: t.type || 20, x: f.x, y: f.y, w: f.w, h: f.h, line: { color: '#000000', width: 1 } };
      if (t.arrows) Object.assign(s.line, { start_arrow: t.arrows === 'both' ? 1 : 0, end_arrow: 1, start_arrow_w: 1, start_arrow_l: 1, end_arrow_w: 1, end_arrow_l: 1, width: 1.5 });
      if (flip && flip.h) s.flip_h = true;
      if (flip && flip.v) s.flip_v = true;
      addShape(s, false);
    } else {
      const s = { kind: 'shape', shape_type: t.type, x: f.x, y: f.y, w: f.w, h: f.h, line: { color: '#000000', width: 0.75 }, fill: { color: '#ffffff', opacity: 1 } };
      if (t.type === 19) delete s.fill; // (an arc is a line)
      addShape(s, false);
    }
  }
  /** Enter with a tool chosen: what it draws goes in the middle of what is seen of the page. */
  function placeByKey() {
    const [w, h] = toolSize(tool), p = visibleSpot(w, h);
    placeTool(current, { x: p.x, y: p.y, w, h });
    if (!editing) view.focus({ preventScroll: true });
  }
  /** The usual size of what a tool puts on the page with a click. */
  function toolSize(t) {
    return t.kind === 'text' ? [220, 60] : t.kind === 'line' ? [150, t.type && t.type !== 20 ? 60 : 0] : [140, 90];
  }

  // ---- lining things up while moving, sizing and drawing ------------------------------------------
  // Edges and centres snap to the page's edges, centre and margins (1.27 cm) and to other objects'
  // edges and centres when they come within a few pixels; a pink guide shows what lined up. Hold
  // Alt to place freely.
  /** Guides ▾ > Snap to guides, Snap to other objects (0.4.10), remembered on this computer. */
  const snapTo = { guides: true, objects: true };
  try { for (const q of ['guides', 'objects']) snapTo[q] = localStorage.getItem('openpub.snap.' + q) !== '0'; } catch (e) { /* both on */ }
  function setSnap(what, on) {
    snapTo[what] = !!on;
    try { localStorage.setItem('openpub.snap.' + what, on ? '1' : '0'); } catch (e) { /* not remembered */ }
  }
  function snapTargets(page, skip) {
    const W = doc.width, H = doc.height;
    const L = layoutOf(page);
    const xs = snapTo.guides ? [0, W / 2, W, L.left, W - L.right] : [], ys = snapTo.guides ? [0, H / 2, H, L.top, H - L.bottom] : [];
    // (the column guides and those dragged out of the rulers, while they are shown)
    if (guidesOn() && snapTo.guides) for (const g of [shownGuides(page), columnGuides(page)]) { xs.push(...g.v); ys.push(...g.h); }
    if (snapTo.objects) for (const s of doc.pages[page].shapes) {
      if ((skip && skip.includes(s)) || !inMode(s)) continue;
      const b = aabb(s);
      xs.push(b.x, b.x + b.w / 2, b.x + b.w);
      ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    }
    return { xs, ys };
  }
  /** The smallest move that puts one of `cands` on one of `targets` (within `tol`), or null. */
  function snap1(cands, targets, tol) {
    let best = null;
    for (const c of cands) for (const t of targets) {
      const d = t - c;
      if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: t };
    }
    return best;
  }
  function showGuides(sheetEl, gx, gy) {
    for (const g of sheetEl.querySelectorAll('.snapline')) g.remove();
    if (gx != null) { const g = document.createElement('div'); g.className = 'snapline v'; g.style.left = gx * k() + 'px'; sheetEl.appendChild(g); }
    if (gy != null) { const g = document.createElement('div'); g.className = 'snapline h'; g.style.top = gy * k() + 'px'; sheetEl.appendChild(g); }
  }
  function clearGuides() {
    for (const g of pagesEl.querySelectorAll('.snapline')) g.remove();
  }
  const snapTol = () => 6 / k();

  // ---- the right-click menu ---------------------------------------------------------------------
  function ctxItem(label, keys, fn, enabled) {
    const b = document.createElement('button');
    b.setAttribute('role', 'menuitem');
    b.appendChild(document.createTextNode(label));
    if (keys) b.appendChild(mk('kbd', '', keys));
    if (enabled === false) b.disabled = true;
    b.addEventListener('click', () => { hideCtx(); fn(); });
    return b;
  }
  function hideCtx() {
    $('ctxmenu').hidden = true;
  }
  /** Starts typing in a selected box (or WordArt's words), at the end of its text. */
  function editTextOf(page, shape) {
    if (shape.wordart) { editWordArt(page, shape); return; }
    if (shape.placeholder) return;
    if (!shape.text && (shape.kind === 'shape' || shape.kind === 'text')) {
      pushUndo(page);
      shape.text = newTextBody();
      rerender(page);
    }
    const el = shapeEl(page, shape);
    const flow = el && el.querySelector('.op-flow');
    if (flow && flow.opOwner) startEdit(page, shape, flow, null, { a: { p: 1e6, o: 1e9 }, b: { p: 1e6, o: 1e9 } });
  }
  function showCtx(x, y, page, shape, at, cell) {
    const m = $('ctxmenu');
    m.textContent = '';
    const add = (b) => m.appendChild(b);
    const sep = () => m.appendChild(document.createElement('hr'));
    if (shape) {
      const one = sel && sel.shapes.length === 1;
      add(ctxItem('Cut', 'Ctrl+X', () => copyButton(true)));
      add(ctxItem('Copy', 'Ctrl+C', () => copyButton(false)));
      // (in a cell that was being typed in: where the cursor was, not on the page, 0.4.14)
      add(ctxItem('Paste', 'Ctrl+V', () => {
        if (cell && !editing) {
          if (textSel && textSel.shape === shape && textSel.owner === cell) typingAway = textSel;
          else if (selTable() === shape && !cellsHere()) { const q = cellAt(shape.table, cell.r0, cell.c0); if (q) setCells(page, shape, q); }
        }
        pasteButton();
      }));
      add(ctxItem('Duplicate', '', duplicate));
      if (cellsHere()) {
        add(ctxItem('Empty the cells', 'Del', clearCells));
        add(ctxItem('Delete the whole table', '', removeSelected));
      } else add(ctxItem('Delete', 'Del', removeSelected));
      sep();
      if (one && selTable() === shape && !calendarHere()) {
        // (the cells selected, or else the one clicked: 0.4.14)
        const rg = cellsHere(), c = rg || cell, t = shape.table, g = rg || (cell && normRange(t, cell)), n = g ? [g.r1 - g.r0 + 1, g.c1 - g.c0 + 1] : [1, 1];
        const on = (fn) => () => { if (!cellsHere()) { const q = cell && cellAt(shape.table, cell.r0, cell.c0); if (q) setCells(page, shape, q); } fn(); };
        const item = (name, fn, yes) => add(ctxItem(name, '', on(fn), !!c && yes !== false)), many = (k2, s) => (n[k2] > 1 ? `${n[k2]} ${s}s` : s);
        item(`Insert ${many(0, 'row')} above`, () => insertRows(false));
        item(`Insert ${many(0, 'row')} below`, () => insertRows(true));
        item(`Insert ${many(1, 'column')} left`, () => insertCols(false));
        item(`Insert ${many(1, 'column')} right`, () => insertCols(true));
        item(`Delete ${many(0, 'row')}`, deleteRows, n[0] < t.rows.length);
        item(`Delete ${many(1, 'column')}`, deleteCols, n[1] < t.cols.length);
        if (rg && rangeCells(rg).length > 1) item('Merge cells', mergeCells);
        if (c && (rg ? rangeCells(rg) : [c]).some((q) => q.r1 > q.r0 || q.c1 > q.c0)) item('Split cells', splitCells);
        item('Select the row', () => selectFromMenu('row'));
        item('Select the column', () => selectFromMenu('col'));
        sep();
      }
      if (one && !shape.placeholder && (shape.wordart || shape.kind === 'text' || shape.kind === 'shape')) add(ctxItem(shape.wordart ? 'Edit the words' : 'Type text in it', 'Enter', () => editTextOf(page, shape)));
      const pic = one ? picIn(shape) : null;
      if (pic && pic.qr) add(ctxItem('Change the QR code…', '', () => qrCommand(true)));
      if (pic) add(ctxItem(pic.image == null ? 'Add a picture…' : 'Change picture…', pic === shape && pic.image == null ? 'Enter' : '', () => replacePicture(pic)));
      if (pic && pic.image != null) add(ctxItem('Take the picture out', '', takeOutPicture));
      if (pic && pic.merge_picture) add(ctxItem('No picture from the list', '', () => { commitEdit(); pushUndo(page); const f = selFrame(); if (f) delete f.merge_picture; rerender(page); updateButtons(); }));
      if (one && calendarHere()) {
        const y = calendarHere().yearOnly;
        add(ctxItem(y ? 'Next year' : 'Next month', '', () => changeCalendar({ step: 1 })));
        add(ctxItem(y ? 'Another year…' : 'Another month…', '', calAsk));
      }
      if (pic && canBeBackground(pic)) add(ctxItem('Make it the page background', '', pictureToBackground));
      if (pic && pic.image != null) add(ctxItem('Recolour…', '', () => { openRibbonMenu('picture', 'recbtn'); }));
      if (pic && pic.image != null) add(ctxItem('Make one colour see-through…', '', armClear));
      if (one && fxShapes().length) add(ctxItem('Soft edges, glow, bevel, 3-D…', '', () => { openRibbonMenu('shape', 'fxbtn'); }));
      if (one) add(ctxItem('Alternative text…', '', altCommand));
      if (swapPair()) add(ctxItem('Swap the two pictures', '', swapPictures));
      if (pic) add(ctxItem('Caption…', '', () => { openRibbonMenu('picture', 'capbtn'); }));
      if (one && (shape.kind === 'text' || shape.text) && !shape.wordart) add(ctxItem('Make box fit text', '', fitBoxToText, fitTargets().length > 0));
      // linked text boxes
      if (one && linkable(shape)) {
        const c = chainOf(shape), at = c ? c.findIndex((f) => f.shape === shape) : -1;
        if (linkSource()) add(ctxItem('Link to text box…', '', armLink));
        if (at >= 0 && at < c.length - 1) add(ctxItem('Break link', '', breakLink));
      }
      sep();
      add(ctxItem('Bring to front', 'Ctrl+Shift+]', () => reorder(true)));
      add(ctxItem('Bring forward', 'Ctrl+]', () => stepStack(true)));
      add(ctxItem('Send backward', 'Ctrl+[', () => stepStack(false)));
      add(ctxItem('Send to back', 'Ctrl+Shift+[', () => reorder(false)));
      // (the Wrap text list opens under its button on the Shape Format tab, after this click)
      add(ctxItem('Wrap text…', '', () => { openRibbonMenu('shape', 'wrapbtn'); }));
      if (reshapable().length) add(ctxItem('Change shape…', '', () => { openRibbonMenu('shape', 'chshbtn'); }));
      if (one) add(ctxItem('Format painter', '', () => armPainter()));
      if (sel && sel.shapes.length > 1) add(ctxItem('Group', '', groupSel));
      if (one && shape.kind === 'group') add(ctxItem('Ungroup', '', ungroupSel));
      add(ctxItem('Link…', 'Ctrl+K', linkCommand));
      add(ctxItem('Save as a page part…', '', partAsk));
      sep();
      if (sel && isPark(sel.page)) add(ctxItem('Put on this page', '', unparkSelected));
      else if (sel && !masterMode) add(ctxItem('Put beside the page', '', parkSelected));
      if (sel) {
        const n = sel.shapes.length, shut = sel.shapes.some((s) => s.locked);
        add(ctxItem((shut ? 'Unlock' : 'Lock in place') + (n > 1 ? ` (all ${n})` : ''), '', () => lockSelected(!shut)));
      }
      if (one) add(ctxItem('Hide', '', () => { hideObject(shape, true); if (!objOpen()) showObjects(true); }));
      add(ctxItem('Objects list', 'Alt+F10', () => showObjects(true)));
    } else {
      add(ctxItem('Paste', 'Ctrl+V', pasteButton));
      add(ctxItem('Select all', 'Ctrl+A', selectAll));
      sep();
      add(ctxItem('Check the publication…', '', () => { showFile('info'); showCheck(); }));
      sep();
      add(ctxItem('Add a text box here', '', () => {
        tool = { kind: 'text' };
        placeTool(page, { x: Math.max(0, Math.min(doc.width - 220, at.x)), y: Math.max(0, Math.min(doc.height - 60, at.y)), w: 220, h: 60 });
      }));
      add(ctxItem('Add a picture…', '', insertPicture));
    }
    openCtx(x, y);
  }
  /** The menu of a page in the page list. */
  function showPageCtx(x, y, i) {
    const m = $('ctxmenu'), add = (...a) => m.appendChild(ctxItem(...a));
    m.textContent = '';
    add('Add a page after this one', '', addPage);
    add('Add a page before this one', '', () => insertPages(1, true));
    add('Duplicate this page', '', duplicatePage);
    add('Delete this page', '', deletePage, doc.pages.length > 1);
    m.appendChild(document.createElement('hr'));
    add('Move this page earlier', '', () => movePage(i, i - 1), i > 0);
    add('Move this page later', '', () => movePage(i, i + 1), i < doc.pages.length - 1);
    m.appendChild(document.createElement('hr'));
    add(doc.pages[i].section && i > 0 ? 'Join to the section before' : 'Start a new section here', '', () => toggleSection(i), i > 0);
    add('Page numbers…', '', () => { openRibbonMenu('insert', 'pnbtn'); });
    openCtx(x, y);
  }
  let menuKey = -1e9; // when the Menu key last opened a menu: the event Windows sends after it is ignored
  function menuFromKeys() {
    const v = view.getBoundingClientRect(), into = (n, a, b) => Math.max(a, Math.min(b, n));
    const b = sel && selBoxes.length ? selBoxes[selBoxes.length - 1].getBoundingClientRect() : null;
    if (b) { showCtx(into(b.left + Math.min(40, b.width / 2), v.left, v.right - 40), into(b.top + Math.min(30, b.height / 2), v.top, v.bottom - 40), sel.page, sel.shape); return; }
    if (!sheets[current]) return;
    const s = sheets[current].el.getBoundingClientRect(), x = into(s.left + s.width / 3, v.left, v.right - 40), y = into(s.top + s.height / 4, v.top, v.bottom - 40);
    showCtx(x, y, current, null, { x: (x - s.left) / k(), y: (y - s.top) / k() });
  }
  function openCtx(x, y) {
    const m = $('ctxmenu');
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, window.innerWidth - r.width - 6) + 'px';
    m.style.top = Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) + 'px';
    m.scrollTop = 0;
    const first = m.querySelector('button:not(:disabled)');
    if (first) first.focus({ preventScroll: true });
  }
  /** A right-click in the cell being typed in, but not on any of its words. */
  function besideWords(e) {
    if (!editing || editing.shape.kind !== 'table' || !e.target.closest('td')) return false;
    const r = document.createRange();
    r.selectNodeContents(editing.flow);
    return ![...r.getClientRects()].some((q) => q.width > 1 && e.clientX >= q.left - 3 && e.clientX <= q.right + 3 && e.clientY >= q.top && e.clientY <= q.bottom) || !editing.flow.textContent.replace(/[\u200b\u00ad\s]/g, '');
  }
  document.addEventListener('contextmenu', (e) => {
    const t = e.target;
    // in text being typed, and in boxes to type in: Windows' own menu (spelling, cut, copy, paste)
    // (but not beside the words of a table's cell: there it is ours, with rows and columns, 0.4.14)
    if ((t.isContentEditable && !besideWords(e)) || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
    e.preventDefault();
    if ($('ctxmenu').contains(t)) return; // (the Menu key let go: the menu it opened stays)
    if (performance.now() - menuKey < 700) return;
    hideCtx();
    if (!doc || busy || drag) return;
    const thumb = t.closest && t.closest('.thumb');
    if (thumb && thumb.opThumb) { // (on the master page too, 0.4.16)
      cancelTool();
      closeMenus();
      goTo(thumb.opThumb.index);
      showPageCtx(e.clientX, e.clientY, thumb.opThumb.index);
      return;
    }
    const sheetEl = t.closest && t.closest('.sheet');
    if (!sheetEl || !sheetEl.opSheet) return;
    cancelTool();
    closeMenus();
    const page = sheetEl.opSheet.index;
    const line = t.closest('.guideline:not(.fixed):not(.live)');
    if (line) {
      commitEdit();
      if (current !== page) setCurrent(page, true);
      showGuideCtx(e.clientX, e.clientY, line.dataset.axis, +line.dataset.i);
      return;
    }
    const shape = topShape(clicked(e, sheetEl), sheetEl);
    if (current !== page) setCurrent(page, true);
    if (shape && !(sel && sel.page === page && sel.shapes.includes(shape))) select(page, shape);
    if (!shape) select(page, null);
    // (with cells selected, the one clicked, unless it is one of them; with none, it is the table)
    const td = shape && e.target.closest('td'), c = td && td.opCell, m = c && cellsHere();
    if (m && m.shape === shape && !(c.r0 >= m.r0 && c.r1 <= m.r1 && c.c0 >= m.c0 && c.c1 <= m.c1)) {
      commitEdit();
      const at = cellAt(shape.table, c.r0, c.c0);
      if (at) setCells(page, shape, at);
    }
    showCtx(e.clientX, e.clientY, page, shape, sheetPoint(sheetEl, e.clientX, e.clientY), c || null);
  });
  document.addEventListener('pointerdown', (e) => { if (!$('ctxmenu').contains(e.target)) hideCtx(); }, true);
  $('ctxmenu').addEventListener('keydown', (e) => {
    const items = [...$('ctxmenu').querySelectorAll('button:not(:disabled)')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); hideCtx(); view.focus({ preventScroll: true }); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]; if (n) n.focus(); }
    e.stopPropagation();
  });

  // ---- colour swatches --------------------------------------------------------------------------
  // The colour boxes open a palette (and the publication's own and recently used colours); "More
  // colours…" opens Windows' colour picker.
  const SWATCHES = [
    '#000000', '#262626', '#404040', '#595959', '#7f7f7f', '#a6a6a6', '#bfbfbf', '#d9d9d9', '#f2f2f2', '#ffffff',
    '#b71c1c', '#e65100', '#f9a825', '#1b5e20', '#00695c', '#01579b', '#0d47a1', '#1a237e', '#4a148c', '#880e4f',
    '#e53935', '#fb8c00', '#fdd835', '#43a047', '#00897b', '#039be5', '#1e88e5', '#3949ab', '#8e24aa', '#d81b60',
    '#e57373', '#ffb74d', '#fff176', '#81c784', '#4db6ac', '#4fc3f7', '#64b5f6', '#7986cb', '#ba68c8', '#f06292',
    '#ffcdd2', '#ffe0b2', '#fff9c4', '#c8e6c9', '#b2dfdb', '#b3e5fc', '#bbdefb', '#c5cae9', '#e1bee7', '#f8bbd0',
  ];
  const COLOUR_INPUTS = ['color', 'm-color', 'pgbg', 'fill', 'fill2', 'shadowcolor', 'linecolor', 'cellfill', 'cellfill2', 'tblhead', 'tblband', 'bcolor', 'bgc1', 'bgc2', 'pbcolor', 'artcolor', 'pcbcolor'];
  const recentColours = [];
  let swatchFor = null;
  /** The colours the publication uses most (up to 10). */
  function docColours() {
    const n = new Map();
    const count = (c) => { if (isHex(c)) { c = c.toLowerCase(); n.set(c, (n.get(c) || 0) + 1); } };
    const walk = (s) => {
      if (s.fill) { count(s.fill.color); count(s.fill.color2); }
      if (s.line) count(s.line.color);
      for (const o of owners(s)) for (const p of o.paras) for (const r of p.runs) count(r.color);
      for (const c of s.children || []) walk(c);
    };
    if (doc) for (const p of everyPage()) { count(p.background); for (const s of p.shapes) walk(s); }
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]).slice(0, 10);
  }
  /** The scheme's colours, each with its lighter and darker ones: colour -> what it is called.
   * What is given one of these changes with the scheme. */
  function schemeColours() {
    const S = OpenPubSchemes, out = new Map(), colors = doc && doc.scheme && doc.scheme.colors;
    if (!colors || colors.length < 8 || !colors.every(isHex)) return out;
    const names = { '-64': ', darker', '': '', '+102': ', lighter', '+153': ', much lighter', '+204': ', very light' };
    for (const i of S.ACCENTS) for (const shade of S.SHADES) { const c = S.compute(i + shade, colors); if (!out.has(c)) out.set(c, 'Scheme colour ' + i + names[shade]); }
    return out;
  }
  function addRecentColour(c) {
    if (!isHex(c)) return;
    c = c.toLowerCase();
    const i = recentColours.indexOf(c);
    if (i >= 0) recentColours.splice(i, 1);
    recentColours.unshift(c);
    recentColours.length = Math.min(recentColours.length, 10);
  }
  function chooseColour(input, c) {
    hideSwatches();
    input.value = c;
    addRecentColour(c);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function openSwatches(input) {
    const p = $('swatchpop');
    p.textContent = '';
    swatchFor = input;
    const group = (title, list, names) => {
      if (!list.length) return;
      p.appendChild(mk('h4', '', title));
      const g = mk('div', 'sw');
      for (const c of list) {
        const b = document.createElement('button');
        b.style.background = c;
        b.title = names ? names.get(c) + ' (' + c + ')' : c;
        b.setAttribute('aria-label', names ? names.get(c) : 'Colour ' + c);
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', (e) => {
          if (input.closest('#bgpop, #pgborderpop, #artpop, #picborderpop, #shadepop')) e.stopPropagation(); // (that menu stays open for more)
          chooseColour(input, c);
        });
        g.appendChild(b);
      }
      p.appendChild(g);
    };
    const own = schemeColours();
    group('Colour scheme', [...own.keys()], own);
    group('Colours', SWATCHES);
    group('In this publication', docColours());
    group('Recently used', recentColours);
    const more = mk('button', 'more', 'More colours…');
    more.addEventListener('click', (e) => {
      e.stopPropagation(); // a menu the box is in stays open while Windows' picker is up
      hideSwatches();
      mini.native = input.id === 'm-color'; // (Windows' picker goes when its box goes)
      try { input.showPicker(); } catch (_) { input.opNative = true; input.click(); }
    });
    more.addEventListener('mousedown', (e) => e.preventDefault()); // (the typing goes on, as with the colours above)
    p.appendChild(more);
    p.hidden = false;
    const r = input.closest('label') ? input.closest('label').getBoundingClientRect() : input.getBoundingClientRect();
    const pr = p.getBoundingClientRect();
    p.style.left = Math.max(4, Math.min(r.left, window.innerWidth - pr.width - 6)) + 'px';
    p.style.top = Math.min(r.bottom + 3, window.innerHeight - pr.height - 6) + 'px';
  }
  function hideSwatches() {
    $('swatchpop').hidden = true;
    swatchFor = null;
  }
  // A click on a colour box opens OpenPub's own colours, not Windows' picker. The box may be one
  // that a menu makes as it opens (Picture > Recolour): the menu then stays open behind the colours.
  function wireColourBox(input) {
    input.addEventListener('click', (e) => {
      if (input.opNative) { input.opNative = false; return; } // "More colours…": Windows' picker
      e.preventDefault();
      if (input.disabled) return;
      if (swatchFor === input) { hideSwatches(); return; }
      closeMenus(input);
      openSwatches(input);
    });
    input.addEventListener('change', () => addRecentColour(input.value));
  }
  for (const id of COLOUR_INPUTS) if ($(id)) wireColourBox($(id));
  document.addEventListener('pointerdown', (e) => {
    if ($('swatchpop').hidden || $('swatchpop').contains(e.target)) return;
    if (swatchFor && (e.target === swatchFor || (swatchFor.closest('label') && swatchFor.closest('label').contains(e.target)))) return;
    hideSwatches();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('swatchpop').hidden) { hideSwatches(); e.stopPropagation(); e.opDone = true; } }, true);

  // ---- arrowheads -------------------------------------------------------------------------------
  const TIPS = [['0', 'None'], ['1', 'Triangle'], ['2', 'Pointed'], ['5', 'Open'], ['3', 'Diamond'], ['4', 'Dot']], TIP_SIZES = [['0', 'Small'], ['1', 'Medium'], ['2', 'Large']];
  for (const [ids, list] of [[['tipstart', 'tipend'], TIPS], [['tipstartsize', 'tipendsize'], TIP_SIZES]]) for (const id of ids) for (const [v, name] of list) { const o = mk('option', '', name); o.value = v; $(id).appendChild(o); }
  /** One end's arrowhead (0.4.13): which end, its kind (or null: as it is), its size (or null). */
  function setTip(end, kind, size) {
    editShapes((s) => {
      if (s.kind !== 'line' || !s.line) return;
      const key = end + '_arrow';
      if (kind != null) s.line[key] = kind;
      for (const q of ['_w', '_l']) if (size != null) s.line[key + q] = size; else if (s.line[key + q] == null) s.line[key + q] = 1;
    });
  }
  function setArrows(v) {
    editShapes((s) => {
      if (s.kind !== 'line' || !s.line) return;
      const start = v === 'start' || v === 'both', end = v === 'end' || v === 'both';
      // (an end that has one keeps its kind; a new one is like the other end's)
      const kind = s.line.end_arrow || s.line.start_arrow || 1;
      s.line.start_arrow = start ? s.line.start_arrow || kind : 0;
      s.line.end_arrow = end ? s.line.end_arrow || kind : 0;
      for (const key of ['start_arrow_w', 'start_arrow_l', 'end_arrow_w', 'end_arrow_l']) if (s.line[key] == null) s.line[key] = 1;
    });
  }

  // ---- pictures dropped on the page or pasted ----------------------------------------------------
  function pastePicture(file) {
    replaceTarget = null; // (a file window closed without choosing)
    qrPending = null;
    if (file.size > 50 * 1024 * 1024) { showNotes(['The pasted picture is too large to add (the limit is 50 MB).']); return; }
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result);
      const data = s.slice(s.indexOf(',') + 1);
      send({ cmd: 'pastePicture', data });
    };
    fr.readAsDataURL(file);
  }
  /** Pictures read by the program (`list` of { index, w, h, mime }), put on the page where they
   * were dropped (`at`: a point of the window in device pixels) or in view. */
  function picturesAdded(list, at) {
    if (!doc || !list || !list.length) return;
    version++;
    commitEdit();
    cancelTool();
    let page = current, cx = null, cy = null, frame = null;
    const qr = qrPending;
    qrPending = null;
    if (qr && qr.change) {
      const { page: on, shape: s } = qr.change, it = list[0];
      if (doc.images && !doc.images[it.index]) doc.images[it.index] = { mime: it.mime || 'image/png', orientation: 1 };
      if (!doc.pages[on] || !leaves(doc.pages[on].shapes).includes(s)) return;
      if (current !== on) goTo(on);
      pushUndo(on);
      giveQr(s, it.index, qr.text);
      rerender(on);
      showSel();
      updateButtons();
      syncToolbar();
      announce('The QR code is changed.');
      return;
    }
    if (!at && !qr) { const f = selFrame(); if (f && f.placeholder) { frame = f; page = sel.page; } }
    if (at) {
      const dpr = window.devicePixelRatio || 1;
      const x = at[0] / dpr, y = at[1] / dpr;
      const t = document.elementFromPoint(x, y);
      const sh = t && t.closest && t.closest('.sheet');
      if (sh && sh.opSheet) {
        page = sh.opSheet.index;
        const p = sheetPoint(sh, x, y);
        cx = p.x;
        cy = p.y;
        frame = frameAt(t);
        if (frame && !!frame.from_master !== masterMode) frame = null;
      }
    }
    if (page !== current) setCurrent(page, true);
    pushUndo(page);
    // into an empty picture frame: the first picture goes in the one it was dropped on (or that
    // is selected), more of them in the page's other empty ones, from the top down
    if (frame) {
      const tops = doc.pages[page].shapes.filter(inMode), empty = leaves(tops).filter((s) => s.placeholder && !s.hidden && s !== frame).sort((a, b) => (Math.abs(a.y - b.y) > 12 ? a.y - b.y : a.x - b.x));
      let last = null;
      for (const f of [frame, ...empty]) {
        const it = list[0];
        if (!it) break;
        list = list.slice(1);
        if (doc.images && !doc.images[it.index]) doc.images[it.index] = { mime: it.mime || 'image/png', orientation: 1 };
        putInFrame(f, it.index, it.w, it.h);
        last = tops.find((t) => leaves([t]).includes(f)) || last;
      }
      if (!list.length) {
        sel = last ? { page, shape: last, shapes: [last] } : null;
        textSel = null;
        cellSel = null;
        cropMode = false;
        rerender(page);
        showSel();
        updateButtons();
        syncToolbar();
        return;
      }
    }
    const most = list.length > 1 ? 0.4 : 0.6;
    const added = list.map((it, n) => {
      if (doc.images && !doc.images[it.index]) doc.images[it.index] = { mime: it.mime || 'image/png', orientation: 1 };
      let pw = it.w * 0.75, ph = it.h * 0.75;
      const f = Math.min(1, (doc.width * most) / pw, (doc.height * most) / ph);
      pw *= f;
      ph *= f;
      let x, y;
      if (cx != null) { x = cx - pw / 2 + n * 12; y = cy - ph / 2 + n * 12; } else { const p = visibleSpot(pw, ph); x = p.x + n * 12; y = p.y + n * 12; }
      x = Math.max(0, Math.min(doc.width - pw, x));
      y = Math.max(0, Math.min(doc.height - ph, y));
      const made = { kind: 'picture', shape_type: 75, x, y, w: pw, h: ph, image: it.index, seq: nextSeq++ };
      if (qr) giveQr(made, it.index, qr.text);
      return made;
    });
    insertShapes(page, added);
    sel = { page, shape: added[added.length - 1], shapes: added };
    textSel = null;
    cellSel = null;
    cropMode = false;
    rerender(page);
    showSel();
    updateButtons();
    syncToolbar();
  }


  // ---- picture borders (BorderArt) -------------------------------------------------------------
  // Built-in borders are drawn here as small pictures (one picture for every position: they are
  // the same all round); borders already in the publication (from Publisher) can be chosen too.
  // {c} is a design's main colour and {d} its outline (BORDER_ART_COLORS), which can be changed.
  const BORDER_ART = {
    stars: '<path d="M32 4l8.2 17.6 19.3 2.3-14.2 13.2 3.7 19.1L32 46.8 15 56.2l3.7-19.1L4.5 23.9l19.3-2.3z" fill="{c}" stroke="{d}" stroke-width="2"/>',
    hearts: '<path d="M32 56S6 40 6 22c0-9 7-15 14-15 6 0 10 4 12 8 2-4 6-8 12-8 7 0 14 6 14 15 0 18-26 34-26 34z" fill="{c}" stroke="{d}" stroke-width="2"/>',
    dots: '<circle cx="32" cy="32" r="14" fill="{c}"/>',
    flowers: '<g fill="{c}"><circle cx="32" cy="16" r="11"/><circle cx="47" cy="27" r="11"/><circle cx="41" cy="45" r="11"/><circle cx="23" cy="45" r="11"/><circle cx="17" cy="27" r="11"/></g><circle cx="32" cy="32" r="8" fill="#fdd835"/>',
    squares: '<rect x="12" y="12" width="40" height="40" rx="4" fill="{c}" stroke="{d}" stroke-width="2"/>',
    checks: '<rect width="64" height="64" fill="#fff"/><rect width="32" height="32" fill="{c}"/><rect x="32" y="32" width="32" height="32" fill="{c}"/>',
    apples: '<path d="M32 18c-4-4-14-5-19 2-6 9-1 26 8 32 4 3 7 2 11 0 4 2 7 3 11 0 9-6 14-23 8-32-5-7-15-6-19-2z" fill="{c}" stroke="{d}" stroke-width="2"/><path d="M32 18c0-6 2-10 6-12" stroke="#5d4037" stroke-width="3" fill="none"/><path d="M34 12c6-6 14-4 16 0-6 4-12 4-16 0z" fill="#43a047"/>',
    smiles: '<circle cx="32" cy="32" r="26" fill="{c}" stroke="{d}" stroke-width="2"/><circle cx="23" cy="26" r="4" fill="#23211d"/><circle cx="41" cy="26" r="4" fill="#23211d"/><path d="M19 37q13 13 26 0" stroke="#23211d" stroke-width="3.5" fill="none" stroke-linecap="round"/>',
    diamonds: '<path d="M32 5L55 32 32 59 9 32z" fill="{c}" stroke="{d}" stroke-width="2"/>',
    snow: '<g stroke="{c}" stroke-width="4" stroke-linecap="round" fill="none"><path d="M32 5v54M8.600 18.500l46.800 27M8.600 45.500l46.800-27"/><path d="M25 10l7 7 7-7M25 54l7-7 7 7M9 28l9.500-3L16 15.500M55 36l-9.500 3L48 48.500M9 36l9.500 3L16 48.500M55 28l-9.500-3L48 15.500" stroke-width="3"/></g>',
    holly: '<g fill="{c}" stroke="{d}" stroke-width="2" stroke-linejoin="round"><path d="M32 40C26 42 24 36 20 40 18 34 12 36 12 30 7 28 8 22 4 18 11 19 14 14 19 18 24 15 26 22 31 22 30 28 36 32 32 40z"/><path d="M32 40C38 42 40 36 44 40 46 34 52 36 52 30 57 28 56 22 60 18 53 19 50 14 45 18 40 15 38 22 33 22 34 28 28 32 32 40z"/></g><g fill="#d32f2f" stroke="#8e1b1b" stroke-width="1.500"><circle cx="32" cy="38" r="6.500"/><circle cx="24" cy="48" r="6.500"/><circle cx="40" cy="48" r="6.500"/></g>',
    trees: '<path d="M27 50h10v10H27z" fill="#6d4c41"/><path d="M32 8l13 17h-6l10 13h-7l11 14H11l11-14h-7l10-13h-6z" fill="{c}" stroke="{d}" stroke-width="2" stroke-linejoin="round"/><g fill="#fdd835"><circle cx="32" cy="8" r="4.500"/><circle cx="27" cy="33" r="2.500"/><circle cx="38" cy="43" r="2.500"/><circle cx="23" cy="46" r="2.500"/></g>',
    balloons: '<path d="M32 44c-3 6 4 8 0 17" stroke="#5f6368" stroke-width="2" fill="none"/><path d="M32 3c11 0 18 8 18 18 0 11-10 21-18 21S14 32 14 21C14 11 21 3 32 3z" fill="{c}" stroke="{d}" stroke-width="2"/><path d="M28 47l4-6 4 6z" fill="{d}"/><path d="M22 20c0-5 3-9 7-10" stroke="#fff" stroke-width="3.500" stroke-linecap="round" fill="none"/>',
    footballs: '<circle cx="32" cy="32" r="26" fill="#fff" stroke="{c}" stroke-width="3"/><path d="M32 21l10.500 7.600-4 12.400h-13l-4-12.400z" fill="{c}"/><path d="M32 21V9M42.500 28.600l11-4M38.500 41l7 10M25.500 41l-7 10M21.500 28.600l-11-4" stroke="{c}" stroke-width="3"/><path d="M25 7l7 5 7-5zM57 20l-5 6 5 9zM50 50l-8 1 1 6zM14 50l8 1-1 6zM7 20l5 6-5 9z" fill="{c}"/>',
    books: '<path d="M32 16C25 10 14 9 5 12v38c9-3 20-2 27 4 7-6 18-7 27-4V12c-9-3-20-2-27 4z" fill="{c}" stroke="{d}" stroke-width="2" stroke-linejoin="round"/><path d="M29 18c-5-4-12-5-19-4v29c7-1 14 0 19 4zM35 18c5-4 12-5 19-4v29c-7-1-14 0-19 4z" fill="#fff"/><path d="M14 21c4 0 8 1 11 3M14 28c4 0 8 1 11 3M50 21c-4 0-8 1-11 3M50 28c-4 0-8 1-11 3" stroke="#9aa0a6" stroke-width="2" fill="none"/>',
    pencils: '<path d="M46 6l12 12-34 34-12-12z" fill="{c}" stroke="{d}" stroke-width="2" stroke-linejoin="round"/><path d="M46 6l12 12-6 6-12-12z" fill="#f48fb1" stroke="#ad5073" stroke-width="2" stroke-linejoin="round"/><path d="M12 40l12 12-18 6z" fill="#ffe0b2" stroke="#a1887f" stroke-width="2" stroke-linejoin="round"/><path d="M9 49l6 6-9 3z" fill="#23211d"/>',
    leaves: '<path d="M10 54C6 30 20 8 56 8c0 34-20 50-46 46z" fill="{c}" stroke="{d}" stroke-width="2"/><path d="M5 60L44 20M20 45V28M29 36V20M20 45h17M29 36h16" stroke="{d}" stroke-width="2.500" stroke-linecap="round" fill="none"/>',
    daffodils: '<g fill="{c}" stroke="{d}" stroke-width="1.500"><ellipse cx="32" cy="14" rx="8" ry="12"/><ellipse cx="32" cy="50" rx="8" ry="12"/><ellipse cx="32" cy="14" rx="8" ry="12" transform="rotate(60 32 32)"/><ellipse cx="32" cy="50" rx="8" ry="12" transform="rotate(60 32 32)"/><ellipse cx="32" cy="14" rx="8" ry="12" transform="rotate(-60 32 32)"/><ellipse cx="32" cy="50" rx="8" ry="12" transform="rotate(-60 32 32)"/></g><circle cx="32" cy="32" r="11" fill="#fb8c00" stroke="#c25e00" stroke-width="2"/><circle cx="32" cy="32" r="5" fill="#c25e00"/>',
    music: '<path d="M23 48V13l29-6v35" stroke="{c}" stroke-width="5" fill="none" stroke-linejoin="round"/><path d="M23 13l29-6v9l-29 6z" fill="{c}"/><ellipse cx="16" cy="49" rx="9.500" ry="7.500" fill="{c}" transform="rotate(-18 16 49)"/><ellipse cx="45" cy="43" rx="9.500" ry="7.500" fill="{c}" transform="rotate(-18 45 43)"/>',
    paws: '<g fill="{c}"><path d="M32 30c9 0 17 11 17 19 0 6-5 8-9 7-3-1-5-2-8-2s-5 1-8 2c-4 1-9-1-9-7 0-8 8-19 17-19z"/><ellipse cx="24" cy="15" rx="6" ry="9"/><ellipse cx="40" cy="15" rx="6" ry="9"/><ellipse cx="11" cy="28" rx="5.500" ry="8" transform="rotate(-20 11 28)"/><ellipse cx="53" cy="28" rx="5.500" ry="8" transform="rotate(20 53 28)"/></g>',
  };
  const BORDER_ART_COLORS = {
    stars: ['#f9c80e', '#c98a00'], hearts: ['#e53935', '#a31515'], dots: ['#23211d'], flowers: ['#ec407a'], squares: ['#1e88e5', '#0d47a1'], checks: ['#23211d'],
    apples: ['#d32f2f', '#8e1b1b'], smiles: ['#fdd835', '#c98a00'], diamonds: ['#00897b', '#00564d'], snow: ['#29a3dc'], holly: ['#2e7d32', '#174a1a'], trees: ['#2e7d32', '#174a1a'],
    balloons: ['#e53935', '#a31515'], footballs: ['#23211d'], books: ['#1565c0', '#0b3c78'], pencils: ['#fbc02d', '#b28500'], leaves: ['#ef6c00', '#9c4300'], daffodils: ['#fdd835', '#c9a000'],
    music: ['#23211d'], paws: ['#6d4c41'],
  };
  // A design as it is asked for and kept: its name, with "|" and a colour if it isn't its own.
  const artName = (design) => String(design || '').split('|')[0];
  const artColor = (design) => { const c = String(design || '').split('|')[1]; return isHex(c) ? c.toLowerCase() : null; };
  const ownArt = (design) => Object.prototype.hasOwnProperty.call(BORDER_ART, artName(design));
  function artSvg(design) {
    const own = BORDER_ART_COLORS[artName(design)], c = artColor(design);
    const dark = (x) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(x.substr(i, 2), 16) * 0.62).toString(16).padStart(2, '0')).join('');
    return BORDER_ART[artName(design)].split('{c}').join(c || own[0]).split('{d}').join(c ? dark(c) : own[1] || own[0]);
  }
  /** Which of OpenPub's own designs a shape's picture border is, or null. */
  function designOf(art) {
    if (!art) return null;
    if (art.design && ownArt(art.design)) return art.design;
    const t = art.tiles || [], own = [...borderImages.entries()].find(([, i]) => t.length && t.every((x) => x === i));
    return own ? own[0] : null;
  }
  const borderWait = new Map(); // design -> { doc, got: the promise of its picture }
  const borderImages = new Map(); // design -> picture number (for this publication)
  let imageWait = new Map(), imageToken = 0;
  function svgToPng(inner, px) {
    return new Promise((resolve, reject) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${inner}</svg>`;
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = px;
        c.height = px;
        c.getContext('2d').drawImage(img, 0, 0, px, px);
        const u = c.toDataURL('image/png');
        resolve(u.slice(u.indexOf(',') + 1));
      };
      img.onerror = reject;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }
  /** Stores pictures made here with the program; resolves to their numbers. */
  function addImages(list) {
    const token = 'i' + (++imageToken);
    return new Promise((resolve) => {
      imageWait.set(token, resolve);
      send({ cmd: 'addImages', token, list });
      setTimeout(() => { if (imageWait.has(token)) { imageWait.delete(token); resolve(null); } }, 10000);
    });
  }
  function imagesAdded(token, list) {
    const done = imageWait.get(token);
    if (!done) return;
    imageWait.delete(token);
    for (const i of list) if (Number.isInteger(i) && doc && doc.images && !doc.images[i]) doc.images[i] = { mime: 'image/png', orientation: 1 };
    version++;
    done(list);
  }
  /** A picture border's eight pictures (corners and sides): { tiles, long }, or null. */
  async function borderTiles(design) {
    if (design.startsWith('doc:')) return docBorderArt()[parseInt(design.slice(4), 10)] || null;
    if (!ownArt(design)) return null;
    design = artName(design) + (artColor(design) ? '|' + artColor(design) : '');
    if (!borderImages.has(design)) {
      // (asked for twice at once: made and stored once)
      const d = doc;
      if (!borderWait.has(design) || borderWait.get(design).doc !== d) borderWait.set(design, { doc: d, got: svgToPng(artSvg(design), 96).then((png) => addImages([png])) });
      const got = await borderWait.get(design).got;
      if (doc !== d) return null;
      borderWait.delete(design);
      if (!got || !Number.isInteger(got[0])) { showNotes(["The picture border couldn't be made."]); return null; }
      borderImages.set(design, got[0]);
    }
    return { tiles: new Array(8).fill(borderImages.get(design)), design };
  }
  /** Gives the selected shapes a picture border (`design`: a built-in name, or "doc:<n>" for the
   * n-th border already in the publication), or takes it off (''). */
  async function setBorderArt(design) {
    if (!sel || !doc) return;
    const shapes = artShapes();
    if (!shapes.length) return;
    if (!design) { if (shapes.some((s) => s.border_art)) editShapes((s) => { if (shapes.includes(s)) delete s.border_art; }, true); return; }
    const art = design.startsWith('doc:') && artMenu.length ? artMenu[+design.slice(4)] : await borderTiles(design);
    if (!art || !sel || shapes.some((s) => !sel.shapes.includes(s)) || shapes.every((s) => sameArt(s, art))) return;
    const size = Math.max(4, Math.min(72, num('bordersize') || 16));
    editShapes((s) => {
      if (!shapes.includes(s)) return;
      s.border_art = Object.assign(clone(art), { size: (s.border_art && s.border_art.size) || size });
      delete s.line;
    }, true);
  }
  function setBorderSize(v) {
    if (!(v > 0) || !sel || !sel.shapes.some((s) => s.border_art)) { syncToolbar(); return; }
    v = Math.max(4, Math.min(72, v));
    editShapes((s) => { if (s.border_art) s.border_art.size = v; }, true);
  }
  /** The picture borders already in the publication, but OpenPub's own designs: { tiles, long (edge pictures longer than wide) }. */
  function docBorderArt() {
    const seen = new Map();
    const walk = (s) => {
      const b = s.border_art;
      if (b && Array.isArray(b.tiles) && !designOf(b)) seen.set(b.tiles.join(','), Object.assign({ tiles: b.tiles.slice() }, b.long && b.long.length ? { long: b.long.slice() } : {}));
      (s.children || []).forEach(walk);
    };
    if (doc) for (const p of everyPage()) p.shapes.forEach(walk);
    return [...seen.values()];
  }
  const docBorders = () => docBorderArt().map((b) => b.tiles);
  // ---- Shape Format > Picture border (0.4.13): the designs, in a menu that stays open
  let artMenu = []; // the publication's own borders, as this menu lists them
  const artShapes = () => (sel ? sel.shapes.filter((s) => s.kind !== 'line' && s.kind !== 'group' && s.kind !== 'table') : []);
  function borderCells(box, title, list, attr, say, pick) {
    if (!list.length) return;
    box.appendChild(mk('h3', '', title));
    const grid = mk('div', 'partcells');
    for (const [key, name] of list) {
      const b = mk('button', 'part'), pic = mk('span', 'partpic');
      b.dataset[attr] = key;
      b.title = say(key, name);
      b.append(pic, mk('span', '', name));
      // (the menu stays open: the colour, the width and how far in are chosen beside it)
      b.addEventListener('click', (e) => { e.stopPropagation(); if (e.detail < 2) pick(key); }); // (a double-click is one choice)
      grid.appendChild(b);
    }
    box.appendChild(grid);
  }
  function fillArt() {
    const box = $('artlist');
    box.textContent = '';
    artMenu = docBorderArt();
    const add = (title, list) => borderCells(box, title, list, 'art', (key, name) => (key === 'none' ? 'Takes the picture border off' : 'Picture border: ' + name), (key) => {
      const now = artShapes().map((s) => designOf(s.border_art)).find(Boolean), c = artColor(now);
      // (another design in the colour chosen for the last)
      setBorderArt(key === 'none' ? '' : key.startsWith('doc:') ? key : key.slice(2) + (c ? '|' + c : ''));
    });
    add('Pictures', [['none', 'No border'], ...Object.keys(BORDER_ART).map((k) => ['a-' + k, BORDER_ART_NAMES[k] || k])]);
    add('In this publication', artMenu.map((b, i) => ['doc:' + i, 'Border ' + (i + 1)]));
    syncArt(true);
  }
  /** What that menu shows of the selected shape's border. */
  function syncArt(opening) {
    if (!doc || (!opening && $('artpop').hidden)) return;
    const s = artShapes().find((x) => x.border_art), d = s ? designOf(s.border_art) : null, c = artColor(d);
    const key = !s ? 'none' : d ? 'a-' + artName(d) : 'doc:' + artMenu.findIndex((b) => b.tiles.join(',') === s.border_art.tiles.join(','));
    for (const b of $('artlist').querySelectorAll('[data-art]')) {
      b.setAttribute('aria-pressed', String(b.dataset.art === key));
      const pic = b.firstChild, own = b.dataset.art.startsWith('a-'), look = b.dataset.art + (own ? c || '' : '');
      if (pic.opLook !== look) { pic.opLook = look; pic.innerHTML = borderPicture(b.dataset.art, c, artMenu); }
    }
    $('artcolor').disabled = !d;
    $('artown').disabled = !c;
    if (d) $('artcolor').value = c || BORDER_ART_COLORS[artName(d)][0];
  }
  /** The selected shapes' picture borders in another colour (null: their own colours). */
  async function setArtColor(c) {
    const page = sel && sel.page, shapes = artShapes().filter((s) => designOf(s.border_art)), arts = new Map();
    for (const s of shapes) { const n = artName(designOf(s.border_art)); if (!arts.has(n)) arts.set(n, await borderTiles(n + (c ? '|' + c : ''))); }
    if (!shapes.length || !sel || sel.page !== page || shapes.some((s) => !sel.shapes.includes(s)) || [...arts.values()].includes(null)) return;
    editShapes((s) => { if (shapes.includes(s) && s.border_art) Object.assign(s.border_art, clone(arts.get(artName(designOf(s.border_art))))); }, true);
  }

  // ---- linked text boxes ------------------------------------------------------------------------
  // A story can flow through several linked boxes, on several pages. The first box holds the
  // text; each box on the page shows a stand-in for its part ("view", render.js chainViews).

  /** The pages showing the stories of linked boxes among `shapes`, when a story runs over more
   * than one page (they all change together), else null. */
  function storyPagesOf(shapes) {
    const chains = OpenPub.storyChains(doc);
    const ids = new Set();
    const look = (s) => {
      if (s && s.text && chains.has(s.text.story)) ids.add(s.text.story);
      for (const c of (s && s.children) || []) look(c);
    };
    (shapes || []).forEach(look);
    if (!ids.size) return null;
    const pages = new Set();
    for (const id of ids) for (const f of chains.get(id)) pages.add(f.page);
    return pages.size > 1 ? [...pages].sort((a, b) => a - b) : null;
  }
  /** The flow showing a linked box's part of its story on the page (null for other boxes). */
  function chainFlow(page, shape) {
    const el = shapeEl(page, shape);
    return el ? [...el.querySelectorAll('.op-flow')].find((f) => f.opOwner && f.opOwner._commit) || null : null;
  }
  /** The text body to change for `owner` now: a linked box's stand-in is replaced each time the
   * page is drawn, so an old one is swapped for the current one. */
  function liveOwner(page, shape, owner) {
    if (!owner || !owner._commit) return owner;
    const f = chainFlow(page, shape);
    return f ? f.opOwner : owner;
  }
  /** Puts changes made to stand-ins back into their stories. */
  function commitViews(list) {
    for (const o of list) if (o && o._commit && JSON.stringify(o.paras) !== o._orig) o._commit(o.paras);
  }
  let lastStory = 0;
  /** A story number no text in the publication has (nor any handed out before). */
  function freshStory() {
    let n = lastStory;
    const walk = (list) => { for (const s of list) { if (s.text && s.text.story > n) n = s.text.story; if (s.children) walk(s.children); } };
    everyPage().forEach((pg) => walk(pg.shapes));
    lastStory = n + 1;
    return lastStory;
  }
  /** Copies of shapes (`copies`, made from `origs` on page `page`): copies of linked boxes from
   * one story become a chain of their own (or, alone, an ordinary text box) holding the text the
   * originals show, so they don't join the original story. Every copied text gets a new story. */
  function unlinkCopies(origs, copies, page) {
    const chains = OpenPub.storyChains(doc);
    const groups = new Map();
    const pair = (o, c) => {
      if (o.text && c.text) {
        if (chains.has(o.text.story)) {
          if (!groups.has(o.text.story)) groups.set(o.text.story, []);
          groups.get(o.text.story).push({ o, c });
        } else c.text.story = freshStory();
      }
      (o.children || []).forEach((oc, i) => c.children && c.children[i] && pair(oc, c.children[i]));
    };
    origs.forEach((o, i) => copies[i] && pair(o, copies[i]));
    for (const [id, list] of groups) {
      list.sort((x, y) => (x.o.text.chain || 0) - (y.o.text.chain || 0));
      const story = chains.get(id)[0].shape.text.paras;
      const first = chainFlow(page, list[0].o), last = chainFlow(page, list[list.length - 1].o);
      const from = first ? first.opOwner._range[0] : { p: 0, o: 0 };
      const to = last ? last.opOwner._range[1] : null;
      const text = clone(OpenPub.sliceStory(story, from, to));
      for (const p of text) delete p._cut;
      const sid = freshStory();
      list.forEach(({ c }, k) => {
        c.text.story = sid;
        c.text.paras = k === 0 ? text : [];
        if (list.length > 1 && k > 0) c.text.chain = k;
        else delete c.text.chain;
      });
    }
  }
  /** Pasted copies get stories of their own (each paste is a new copy). */
  function restory(copies) {
    const map = new Map();
    const walk = (s) => {
      if (s.text && s.text.story != null) {
        if (!map.has(s.text.story)) map.set(s.text.story, freshStory());
        s.text.story = map.get(s.text.story);
      }
      (s.children || []).forEach(walk);
    };
    copies.forEach(walk);
  }

  // ---- find and replace -----------------------------------------------------------------------

  /** The text of a paragraph as searched: one character per text character; objects and fields
   * can't match. */
  const paraText = (para) => para.runs.map((r) => (r.object || r.field ? '\uFFFC' : r.text.replace(/\u00AD/g, ''))).join('');
  /** Lower case, one character for one (a few letters, such as the Turkish İ, become two
   * characters in lower case: they're left as they are so positions stay right). */
  function lower(s) {
    let out = '';
    for (const ch of s) {
      const l = ch.toLowerCase();
      out += l.length === ch.length ? l : ch;
    }
    return out;
  }

  /** Every match in the publication, in reading order: { page, shape, oi, owner, p, o, len };
   * in WordArt `wa` is set, and `owner` the WordArt itself. `whole`: whole words only. `passed`:
   * those that are left out, for being on the master page (or not on it) or hidden (0.4.15). */
  function findMatches(q, matchCase, whole, passed) {
    const out = [];
    if (!q || !doc) return out;
    const needle = matchCase ? q : lower(q);
    doc.pages.forEach((pg, page) => {
      let oi = 0;
      for (const shape of pg.shapes) {
        // master-page items are edited on the master page
        const skip = !!shape.from_master !== !!masterMode || !!shape.hidden;
        const look = (owner, p, t, wa) => {
          const hay = matchCase ? t : lower(t);
          for (let o = hay.indexOf(needle); o >= 0;) {
            const hit = !whole || wholeWord(t, o, needle.length);
            if (hit) out.push({ page, shape, oi, owner, p, o, len: needle.length, wa: !!wa });
            o = hay.indexOf(needle, o + (hit ? needle.length : 1));
          }
        };
        const walk = (s) => {
          if (s.wordart) { look(s, 0, String(s.wordart.text || ''), true); oi++; }
          for (const owner of [...(s.text ? [s.text] : []), ...(s.table ? s.table.cells : [])]) { owner.paras.forEach((para, p) => look(owner, p, paraText(para))); oi++; }
          (s.children || []).forEach(walk);
        };
        if (skip === !!passed) walk(shape); else oi++;
      }
    });
    return out;
  }
  /** Whether what is at `o` in a text stands on its own, and isn't part of a longer word. */
  function wholeWord(t, o, len) {
    const L = /[\p{L}\p{N}\p{M}]/u, both = (i) => i > 0 && i < t.length && L.test(t[i - 1]) && L.test(t[i]);
    return !both(o) && !both(o + len);
  }
  const findKey = (m) => [m.page, m.oi, m.p, m.o];
  const keyLess = (a, b) => { for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

  let findLast = null; // the match shown
  function clearFindMark() {
    if (window.CSS && CSS.highlights) CSS.highlights.delete('op-find');
  }
  function showFind(replace) {
    if (!doc) return;
    // start from the text selected in the publication
    const s = window.getSelection();
    const picked = editing && s.rangeCount && editing.flow.contains(s.anchorNode) ? plainOf(String(s)).trim() : '';
    commitEdit();
    closeMenus();
    hideSpelling();
    $('findbar').hidden = false;
    $('findalso').hidden = true;
    if (picked && picked.length < 80 && !picked.includes('\n')) { $('findq').value = picked; findLast = null; }
    const f = replace && $('findq').value ? $('findr') : $('findq');
    f.focus();
    f.select();
  }
  function hideFind() {
    if ($('findbar').hidden) return;
    $('findbar').hidden = true;
    clearFindMark();
    findLast = null;
    view.focus({ preventScroll: true });
  }

  /** Shows a match: its page, its text box selected, the text marked. */
  /** Where a match in a story of linked boxes is shown: the box, page, stand-in and position. */
  function chainSpot(m) {
    const frames = m.shape.text && m.owner === m.shape.text ? OpenPub.storyChains(doc).get(m.shape.text.story) : null;
    if (!frames) return null;
    const before = (x, y) => x.p < y.p || (x.p === y.p && x.o <= y.o);
    for (const f of frames) {
      if (sheets[f.page]) renderSheet(sheets[f.page]);
      const flow = chainFlow(f.page, f.shape);
      if (!flow) continue;
      const [a, b] = flow.opOwner._range;
      if (before(a, m) && (!b || !before(b, { p: m.p, o: m.o + 1 }))) {
        return { page: f.page, shape: f.shape, owner: flow.opOwner, p: m.p - a.p, o: m.p === a.p ? m.o - a.o : m.o, len: m.len };
      }
    }
    return null;
  }
  /** Shows WordArt that something was found in: its page, and the object selected. */
  function showArt(m) {
    if (current !== m.page) goTo(m.page);
    clearFindMark();
    select(m.page, m.shape);
    const el = shapeEl(m.page, m.shape);
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function showMatch(match) {
    commitEdit();
    if (match.wa) { showArt(match); findLast = match; return; }
    const m = Object.assign({}, match, chainSpot(match) || {});
    if (current !== m.page) goTo(m.page);
    const sheet = sheets[m.page];
    if (sheet) renderSheet(sheet);
    select(m.page, m.shape);
    clearFindMark();
    const flow = findFlow(m.page, m.shape, m.owner);
    const a = flow && fromOffset(flow, { p: m.p, o: m.o }), b = flow && fromOffset(flow, { p: m.p, o: m.o + m.len });
    let target = shapeEl(m.page, m.shape);
    if (a && b && window.Highlight && CSS.highlights) {
      const r = document.createRange();
      try {
        r.setStart(a.node, a.offset);
        r.setEnd(b.node, b.offset);
        CSS.highlights.set('op-find', new Highlight(r));
        target = r;
      } catch (e) { /* the box is selected instead */ }
    }
    // bring it into view (below the find box)
    if (target) {
      const box = target.getBoundingClientRect(), v = view.getBoundingClientRect();
      if (box.top < v.top + 90 || box.bottom > v.bottom - 30) view.scrollTop += box.top - (v.top + Math.min(200, v.height / 3));
      if (box.left < v.left + 10 || box.right > v.right - 10) view.scrollLeft += box.left - (v.left + v.width / 3);
    }
    findLast = match;
  }

  /** The matches of what is typed in the box, as the ticks under it say. */
  const findNow = (passed) => findMatches($('findq').value, $('findcase').checked, $('findword').checked, passed);
  /** Says where else the words are: places that aren't searched from here (0.4.15). */
  function findElsewhere() {
    const line = $('findalso'), other = $('findq').value ? findNow(true) : [];
    const master = masterMode ? [] : other.filter((m) => m.shape.from_master && !m.shape.hidden), hid = other.filter((m) => m.shape.hidden && !!m.shape.from_master === !!masterMode);
    const said = [];
    if (master.length) said.push('Also on the master page, such as a header or footer.');
    if (hid.length) said.push('Also in a hidden object: View > Objects list shows it again.');
    if (masterMode && other.some((m) => !m.shape.from_master)) said.push('Also on the pages: close the master page to look there.');
    line.firstElementChild.textContent = said.join(' ');
    $('findmaster').hidden = !master.length;
    line.hidden = !said.length;
    return master;
  }
  function findOnMaster() {
    const m = findElsewhere()[0];
    if (!m) return;
    goTo(m.page);
    setMasterMode(true);
    findLast = null;
    findNext();
  }
  /** The next match, or with `back` the one before. */
  function findNext(quiet, back) {
    const q = $('findq').value;
    const all = findNow();
    const msg = $('findmsg');
    findElsewhere();
    if (!q) { msg.textContent = ''; return null; }
    if (!all.length) { clearFindMark(); findLast = null; msg.textContent = 'No matches'; return null; }
    // after (or before) the match shown, or from the top of the page in view
    const from = findLast ? findKey(findLast) : [current, -1, 0, -1];
    let i = back ? all.findLastIndex((m) => keyLess(findKey(m), from)) : all.findIndex((m) => keyLess(from, findKey(m)));
    const wrapped = i < 0;
    if (wrapped) i = back ? all.length - 1 : 0;
    const again = wrapped && findLast;
    showMatch(all[i]);
    if (!quiet) msg.textContent = `${i + 1} of ${all.length}` + (again ? (back ? ' \u00b7 from the end' : ' \u00b7 from the start') : '');
    $('findq').focus({ preventScroll: true });
    return all[i];
  }

  /** Puts `text` in place of `len` characters at `o`, in the formatting of the first of them. */
  function replaceRange(para, o, len, text) {
    const out = [];
    let pos = 0, put = false;
    for (const r of para.runs) {
      const n = visLen(r);
      const a = Math.max(o, pos), b = Math.min(o + len, pos + n);
      if (!r.object && !r.field && b > a) {
        out.push(Object.assign({}, r, { text: r.text.slice(0, textIndex(r.text, a - pos)) + (put ? '' : text) + r.text.slice(textIndex(r.text, b - pos)) }));
        put = true;
      } else out.push(r);
      pos += n;
    }
    const kept = out.filter((r) => r.object || r.field || r.text);
    para.runs = kept.length ? kept : [Object.assign({}, out[0], { text: '' })];
  }
  const stillThere = (m, q, matchCase, whole) => {
    if (!doc.pages[m.page] || !doc.pages[m.page].shapes.includes(m.shape)) return false;
    if (m.wa ? !leaves([m.shape]).includes(m.owner) : !m.owner.paras[m.p]) return false;
    const all = m.wa ? String(m.owner.wordart.text || '') : paraText(m.owner.paras[m.p]), t = all.substr(m.o, m.len);
    return (matchCase ? t === q : lower(t) === lower(q)) && (!whole || wholeWord(all, m.o, m.len));
  };
  /** Puts `text` in place of a match, in a text or in WordArt. */
  function putMatch(m, text) {
    if (!m.wa) { replaceRange(m.owner.paras[m.p], m.o, m.len, text); return; }
    const t = String(m.owner.wordart.text || '');
    m.owner.wordart.text = t.slice(0, m.o) + text + t.slice(m.o + m.len) || ' ';
  }

  let findDone = false; // something was replaced, and nothing typed in the boxes since
  function replaceOne() {
    const q = $('findq').value, matchCase = $('findcase').checked, whole = $('findword').checked;
    if (!q) return;
    if (!findLast || !stillThere(findLast, q, matchCase, whole)) { findLast = null; findNext(); return; }
    const m = findLast, text = $('findr').value;
    const many = storyPagesOf([m.shape]);
    if (many) pushUndo(); else pushUndo(m.page);
    putMatch(m, text);
    findDone = true;
    if (many) many.forEach(rerender); else rerender(m.page);
    // go on after the new text (it may contain the search text itself)
    findLast = Object.assign({}, m, { o: m.o + text.length - 1, len: 0 });
    const next = findNext();
    if (!next) { hideSel(); $('findmsg').textContent = 'Replaced · no more matches'; }
  }

  function replaceAll() {
    const q = $('findq').value;
    const all = findNow();
    if (!q) return;
    findElsewhere();
    if (!all.length) { $('findmsg').textContent = 'No matches'; return; }
    commitEdit();
    const text = $('findr').value;
    pushUndo(); // every page in one step
    findDone = true;
    // from the end of each paragraph, so earlier positions stay right
    for (let i = all.length - 1; i >= 0; i--) putMatch(all[i], text);
    clearFindMark();
    findLast = null;
    sel = null;
    textSel = null;
    cellSel = null;
    hideSel();
    const pages = new Set(all.map((m) => m.page));
    for (const pg of storyPagesOf(all.map((m) => m.shape)) || []) pages.add(pg);
    // (boxes whose text is made to fit are fitted again)
    for (const pg of pages) if (doc.pages[pg].shapes.some((s) => s.text && s.text.fit)) rerender(pg); else redraw(pg);
    updateButtons();
    syncToolbar();
    $('findmsg').textContent = `Replaced ${all.length} ${all.length === 1 ? 'match' : 'matches'}`;
  }

  // ---- spelling (0.3.86) --------------------------------------------------------------------------
  // F7 goes through the whole publication, as in Publisher: from the box selected (or the page in
  // view) to the end and round to where it began. Windows finds the words (app/src/spell.rs);
  // web/spelling.js says which text goes to it. A word found is { page, shape, owner, wa, n, p, o,
  // len, word, lang, text, twice, put }: `owner` holds the paragraphs, or is the WordArt itself.
  const spell = { token: 0, items: [], list: [], now: null, all: new Set(), once: new Set(), from: null, changed: 0, asked: null, missing: new Map() };
  const spellOpen = () => !$('spellpane').hidden;
  const spellText = (m) => (m.wa ? String(m.owner.wordart.text || '') : m.owner.paras[m.p] ? paraText(m.owner.paras[m.p]) : '');
  const spellKey = (m) => [m.page, m.n, m.p, m.o];
  const spellSame = (m) => m.lang + '|' + m.word;
  const spellOnce = (m) => [m.page, m.n, m.p, m.word, m.text.slice(Math.max(0, m.o - 20), m.o)].join('|');
  /** Everything to check: the text of every box, table and group, and the words of WordArt. (On the
   * master page, only what is on that one.) */
  function spellItems() {
    const out = [], letters = new Map();
    doc.pages.forEach((pg, page) => {
      if (masterMode && page !== current) return;
      let n = 0;
      for (const shape of pg.shapes) {
        const skip = !!shape.from_master !== !!masterMode || shape.hidden;
        const walk = (s) => {
          n++;
          if (skip) return;
          if (s.wordart) out.push({ page, shape, owner: s, wa: true, n, p: 0, at: 0, text: String(s.wordart.text || '') });
        };
        const all = (s) => { walk(s); (s.children || []).forEach(all); };
        all(shape);
        for (const owner of owners(shape)) {
          n++;
          if (skip) continue;
          owner.paras.forEach((para, p) => {
            for (const it of OpenPubSpelling.pieces(para, (l) => (l ? OpenPub.langTag(l) || 'x-none' : ''))) {
              if (!/\S/.test(it.text)) continue;
              out.push({ page, shape, owner, n, p, at: it.o, text: it.text, lang: it.lang });
              letters.set(it.lang, (letters.get(it.lang) || 0) + it.text.length);
            }
          });
        }
      }
    });
    // (WordArt has no language of its own: the one most of the text is in)
    const main = [...letters].filter(([l]) => l !== 'x-none').sort((a, b) => b[1] - a[1])[0];
    for (const it of out) if (it.wa) it.lang = main ? main[0] : 'en-GB';
    return out;
  }
  function showSpelling() {
    if (!doc || busy) return;
    const s = sel && sel.shape;
    commitEdit();
    endWordArt();
    closeMenus();
    hideFind();
    spell.changed = 0;
    spell.once.clear();
    spell.added = spell.back = null;
    $('spadded').hidden = true;
    $('spellpane').hidden = false;
    $('spellpane').classList.remove('left');
    spellAsk(s ? { page: sel ? sel.page : current, shape: s } : { page: current });
  }
  /** Has everything checked (again), to go on from a place: a box, a page or a word. */
  function spellAsk(from) {
    spell.from = from;
    spell.items = spellItems();
    spell.list = [];
    spell.now = null;
    spell.token++;
    spellMessage('Checking\u2026');
    send({ cmd: 'spell', token: spell.token, items: spell.items.map((it) => ({ lang: it.lang, text: it.text })) });
  }
  function spellMessage(text, done) {
    $('spword').hidden = true;
    $('spmsg').textContent = text;
    $('spdone').hidden = !done;
    $('sprecheck').hidden = !done || !(spell.all.size || spell.once.size);
    (done ? $('spdone') : $('spclose')).focus({ preventScroll: true });
  }
  /** What the program says: words found, suggestions for one, or that one is in the dictionary. */
  function spellAnswer(r) {
    if (!r) return;
    if (r.removed !== undefined) {
      if (r.error) showNotes([`"${r.removed}" couldn't be taken out of the dictionary. ${r.error}`]);
      if (spellOpen() && doc && spell.back) spellAsk(spell.back);
      spell.back = null;
      return;
    }
    if (r.added !== undefined) { if (r.error) showNotes([`"${r.added}" couldn't be added to the dictionary. ${r.error}`]); return; }
    if (!spellOpen() || !doc || r.token !== spell.token) return;
    if (Array.isArray(r.suggest)) { spellSuggested(r.suggest); return; }
    if (r.error) { spellMessage(r.error, true); return; }
    spell.missing = new Map();
    for (const it of spell.items) if (it.lang !== 'x-none' && r.used && r.used[it.lang] === null) spell.missing.set(it.lang, (spell.missing.get(it.lang) || 0) + 1);
    const found = [];
    for (const e of r.errors || []) {
      const it = spell.items[e.i];
      if (!it) continue;
      const word = it.text.substr(e.at, e.len);
      if (e.twice ? !prefs.repeats : !OpenPubSpelling.worth(it.text, e.at, e.len, prefs)) continue;
      if (e.twice && !/\p{L}/u.test(word)) continue;
      found.push({ page: it.page, shape: it.shape, owner: it.owner, wa: it.wa, n: it.n, p: it.p, o: it.at + e.at, len: e.len, word, lang: it.lang, text: it.text, at: e.at, twice: !!e.twice, put: e.put || null });
    }
    found.sort((a, b) => (keyLess(spellKey(a), spellKey(b)) ? -1 : 1));
    // from where the person is, round to it again
    const f = spell.from || { page: 0 };
    let k = found.findIndex((m) => (f.shape ? m.page === f.page && m.shape === f.shape : f.key ? !keyLess(spellKey(m), f.key) : m.page >= f.page));
    if (k < 0 && f.shape) k = found.findIndex((m) => m.page > f.page || (m.page === f.page && doc.pages[m.page].shapes.indexOf(m.shape) > doc.pages[m.page].shapes.indexOf(f.shape)));
    spell.list = k > 0 ? found.slice(k).concat(found.slice(0, k)) : found;
    spellNext();
  }
  /** Whether a word is still where it was found (the page may have been changed since). */
  function spellThere(m) {
    const pg = doc.pages[m.page];
    if (!pg || !pg.shapes.includes(m.shape)) return false;
    if (m.wa ? !leaves([m.shape]).includes(m.owner) : !owners(m.shape).includes(m.owner)) return false;
    return spellText(m).substr(m.o, m.len) === m.word;
  }
  function spellNext() {
    while (spell.list.length) {
      const m = spell.list[0];
      if (spell.all.has(spellSame(m)) || spell.once.has(spellOnce(m))) { spell.list.shift(); continue; }
      if (!spellThere(m)) { spellAsk({ page: m.page, key: spellKey(m) }); return; }
      spellShow(m);
      return;
    }
    spell.now = null;
    clearFindMark();
    const said = [spell.changed ? `The spelling check is finished. ${spell.changed === 1 ? '1 word was' : spell.changed + ' words were'} changed.` : 'The spelling check is finished.'];
    if (masterMode) said.push('This was the master page only. Close it and press F7 to check the pages.');
    else if (doc.pages.some((p) => p.shapes.some((s) => s.from_master && !s.hidden && /[\p{L}]{2}/u.test(textOfShape(s))))) said.push('Words on the master page, such as a header or footer, were not checked. Open it (Page Design > Edit master page) and press F7 there.');
    const names = [...spell.missing.keys()].map(spellLang);
    if (names.length) said.push(`Text in ${names.join(' and ')} was not checked, because ${names.length > 1 ? 'those languages are' : 'that language is'} not set up for spelling on this computer.`);
    spellMessage(said.join('\n\n'), true);
  }
  const spellLang = (tag) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag.split('-')[0]) || tag; } catch (e) { return tag; } };
  function spellShow(m) {
    spell.now = m;
    if (m.wa) showArt(m); else showMatch(m);
    const text = spellText(m), [a, b] = OpenPubSpelling.around(text, m.o, m.len);
    $('spctx').textContent = '';
    $('spctx').append(a.replace(/\uFFFC/g, ' '), mk('b', '', m.word), b.replace(/\uFFFC/g, ' '));
    $('spkind').textContent = m.twice ? 'The same word twice:' : 'Not in the dictionary:';
    $('spword').hidden = false;
    $('spmsg').textContent = '';
    $('spdone').hidden = $('sprecheck').hidden = true;
    const lang = m.wa ? 0 : langAt(m), known = [...$('splang').options].some((o) => o.value === String(lang));
    for (const id of ['splang', 'splanglab']) $(id).hidden = m.wa;
    $('splang').value = known ? String(lang) : '';
    for (const id of ['spto', 'sptolab', 'splist', 'splistlab', 'spall', 'spskipall', 'spadd']) $(id).hidden = m.twice;
    $('spchange').textContent = m.twice ? 'Delete one' : 'Change';
    $('spto').value = m.word;
    $('splist').textContent = '';
    // (pressing Enter before the suggestions are there would leave the word as it is)
    $('spchange').disabled = $('spall').disabled = !m.twice;
    if (!m.twice) {
      spell.asked = m;
      send({ cmd: 'spellSuggest', token: spell.token, lang: m.lang, word: m.word });
    }
    // not on top of the word
    const mark = window.CSS && CSS.highlights && CSS.highlights.get('op-find');
    const what = !m.wa && mark ? [...mark][0] : shapeEl(m.page, m.shape), pane = $('spellpane');
    pane.classList.remove('left');
    if (what) {
      const x = what.getBoundingClientRect(), y = pane.getBoundingClientRect();
      if (x.right > y.left - 8 && x.left < y.right && x.bottom > y.top && x.top < y.bottom && x.left > y.width + 60) pane.classList.add('left');
    }
    const f = m.twice ? $('spchange') : $('spto');
    f.focus({ preventScroll: true });
    if (!m.twice) f.select();
    announce(`${$('spkind').textContent} ${m.word}. ${$('spctx').textContent}`);
  }
  function spellSuggested(list) {
    const m = spell.now;
    if (!m || m !== spell.asked || m.twice) return;
    spell.asked = null;
    const all = [...new Set([...(m.put ? [m.put] : []), ...list.map(String)])];
    const box = $('splist');
    box.textContent = '';
    for (const w of all) { const o = mk('option', '', w); o.value = w; box.append(o); }
    box.disabled = !all.length;
    if (!all.length) box.append(mk('option', '', 'No suggestions: type the word above'));
    $('spchange').disabled = $('spall').disabled = false;
    if (all.length && $('spto').value === m.word) {
      box.selectedIndex = 0;
      $('spto').value = all[0];
      if (document.activeElement === $('spto')) $('spto').select();
    }
  }
  /** Puts `text` in place of a word, and moves the words found after it along. */
  function spellPut(m, text) {
    let { o, len } = m;
    if (m.twice) { const t = spellText(m); text = ''; while (o > 0 && /\s/.test(t[o - 1])) { o--; len++; } }
    if (m.wa) {
      const t = m.owner.wordart.text;
      m.owner.wordart.text = t.slice(0, o) + text + t.slice(o + len) || ' ';
    } else replaceRange(m.owner.paras[m.p], o, len, text);
    for (const x of spell.list) if (x !== m && x.owner === m.owner && x.p === m.p && x.o > o) x.o += text.length - len;
  }
  function spellChange(everywhere) {
    const m = spell.now, text = $('spto').value.trim();
    if (!m || $('spchange').disabled) return;
    commitEdit();
    if (!spellThere(m)) { spellAsk({ page: m.page, key: spellKey(m) }); return; }
    if (!m.twice && text === m.word) { spellSkip(everywhere); return; }
    if (!m.twice && !text) { $('spto').focus(); return; }
    const which = everywhere ? spell.list.filter((x) => !x.twice && spellSame(x) === spellSame(m) && spellThere(x)) : [m];
    const pages = new Set(which.map((x) => x.page));
    for (const pg of storyPagesOf(which.map((x) => x.shape)) || []) pages.add(pg);
    if (pages.size > 1) pushUndo(); else pushUndo(m.page);
    for (const x of which) spellPut(x, text);
    spell.list = spell.list.filter((x) => !which.includes(x));
    spell.changed += which.length;
    for (const pg of pages) rerender(pg);
    spellNext();
  }
  function spellSkip(everywhere) {
    const m = spell.now;
    if (!m) return;
    if (everywhere) spell.all.add(spellSame(m));
    else { spell.once.add(spellOnce(m)); if (spell.list[0] === m) spell.list.shift(); }
    commitEdit();
    spellNext();
  }
  /** The language of a word that was found, as Windows' number for it. */
  function langAt(m) {
    let pos = 0;
    for (const r of m.owner.paras[m.p].runs) { pos += visLen(r); if (pos > m.o) return r.lang === 0x40a ? 0xc0a : r.lang || 0x809; }
    return 0x809;
  }
  /** "Language of this paragraph": its words are checked in that language, or left alone if this
   * computer hasn't got it (0.4.15). */
  function spellSetLang(lcid) {
    const m = spell.now;
    if (!m || m.wa || !(lcid > 0)) return;
    commitEdit();
    if (!spellThere(m)) { spellAsk({ page: m.page, key: spellKey(m) }); return; }
    const many = storyPagesOf([m.shape]);
    if (many) pushUndo(); else pushUndo(m.page);
    for (const r of m.owner.paras[m.p].runs) if (!r.object) r.lang = lcid;
    if (many) many.forEach(rerender); else rerender(m.page);
    spellAsk({ page: m.page, key: spellKey(m) });
  }
  function spellAdd() {
    const m = spell.now;
    if (!m || m.twice) return;
    send({ cmd: 'spellAdd', lang: m.lang, word: m.word });
    spell.added = { lang: m.lang, word: m.word, key: spellSame(m), from: { page: m.page, key: spellKey(m) } };
    $('spadded').firstElementChild.textContent = `\u201c${m.word}\u201d is in the dictionary now.`;
    $('spadded').hidden = false;
    spellSkip(true);
  }
  /** Undo beside "is in the dictionary now": out again, and the word is asked about once more. */
  function spellUnadd() {
    const w = spell.added;
    if (!w) return;
    spell.added = null;
    $('spadded').hidden = true;
    spell.all.delete(w.key);
    spell.back = w.from;
    send({ cmd: 'spellRemove', lang: w.lang, word: w.word });
  }
  /** "Check ignored words again". */
  function spellRecheck() {
    spell.all.clear();
    spell.once.clear();
    spell.changed = 0;
    spellAsk({ page: current });
  }
  function hideSpelling() {
    if (!spellOpen()) return;
    $('spellpane').hidden = true;
    spell.token++;
    spell.now = null;
    spell.items = spell.list = [];
    clearFindMark();
    view.focus({ preventScroll: true });
  }

  // paragraph commands
  let lastBullet = '•', lastNumber = 0;
  function listIndent(p) {
    if (!(p.first < 0)) {
      p.left = (p.left || 0) + LIST_INDENT;
      p.first = -LIST_INDENT;
    }
  }
  function setBullet(ch) {
    if (!ch) { clearList(); return; }
    lastBullet = ch;
    format({ para: (p) => {
      const had = !!p.bullet, size = p.bullet && p.bullet.size;
      p.bullet = size ? { text: ch, size } : { text: ch };
      if (!had) listIndent(p);
    } });
  }
  /** `sep`: what stands round the numbers, for a list from a file whose style isn't in the menu. */
  function setNumbering(fmt, start, sep) {
    if (fmt == null || fmt < 0) { clearList(); return; }
    lastNumber = fmt;
    format({ para: (p, i, list, first) => {
      const had = !!p.bullet;
      p.bullet = sep != null ? { text: '', number: fmt, separator: sep } : { text: '', number: fmt };
      if (first && start >= 1) p.bullet.start = Math.min(32767, Math.round(start));
      if (!had) listIndent(p);
    } });
  }
  function clearList() {
    format({ para: (p) => {
      if (!p.bullet) return;
      delete p.bullet;
      if (p.first < 0) {
        p.left = Math.max(0, (p.left || 0) + p.first);
        p.first = 0;
      }
    } });
  }
  /** The number the line has that the cursor (or the start of the selection) is in; 0 for none. */
  function numberNow() {
    // (the first line with words, as the ribbon shows: its box, and its place there)
    const now = differing(), all = textSel ? [] : targetOwners();
    const owner = textSel ? textSel.owner : (now.lead && all.find((o) => o.paras.includes(now.lead))) || all[0];
    if (!owner) return 0;
    const ps = editing ? readFlow(editing.flow, editing.owner.paras) : owner.paras, from = editing ? editing.owner : owner;
    const line = textSel ? (now.line != null ? now.line : textSel.a.p) : now.lead ? ps.indexOf(now.lead) : 0, at = Math.max(0, Math.min(line, ps.length - 1));
    const lead = at === 0 && from._lead;
    if (lead && lead.cut) { // (it began in the box before, and was counted there)
      const c = OpenPubListCounter(null);
      lead.before.forEach(c);
      return c(lead.cut);
    }
    const count = OpenPubListCounter(from);
    let n = 0;
    for (let i = 0; i <= at; i++) n = count(ps[i]);
    return n;
  }
  /** "Start at": the line's number; empty, it goes on from the line before (0.4.15). */
  function setListStart(v) {
    const st = currentStyle(), b = st && st.para.bullet, n = Math.round(parseFloat(v));
    if (String(v).trim() === '') {
      if (b && b.start != null) format({ para: (p, i, list, first) => { if (first && p.bullet) delete p.bullet.start; } });
      return;
    }
    // (a list already: only the number it starts at changes, and lines without one stay so)
    if (n >= 1 && b && b.number != null) format({ para: (p, i, list, first) => { if (first && p.bullet) p.bullet = Object.assign({}, p.bullet, { start: Math.min(32767, n) }); } });
    else if (n >= 1) setNumbering(lastNumber, n); else syncToolbar();
  }
  /** The size of the bullets, in points (null: that of the words). */
  function setBulletSize(v) {
    format({ para: (p) => {
      if (!p.bullet || p.bullet.number != null) return;
      if (v) p.bullet.size = Math.max(1, Math.min(400, v)); else delete p.bullet.size;
    } });
  }
  /** The room from the bullets or numbers to the words; the bullets stay where they are. */
  function setListGap(v) {
    if (v == null || !(v >= 0) || v > 10 * CM) { syncToolbar(); return; }
    format({ para: (p) => {
      if (!p.bullet) return;
      p.left = Math.max(0, (p.left || 0) + (p.first || 0)) + v;
      p.first = -v;
    } });
  }
  /** How far paragraphs stand in from an edge of their box ('left' or 'right'). In a list the left
   * is where the bullets are. */
  function setIndent(side, v) {
    if (v == null || !(v >= 0) || v > 30 * CM) { syncToolbar(); return; }
    format({ para: (p) => {
      if (side === 'right') { p.right = v; return; }
      if (p.bullet && p.first < 0) p.left = v - p.first;
      else { p.left = v; if ((p.first || 0) < -v) p.first = -v; }
    } });
  }
  function toggleBullets() {
    const st = currentStyle();
    if (st && st.para.bullet && st.para.bullet.number == null && !differing().has('p.bullet')) clearList(); else setBullet(lastBullet);
  }
  function toggleNumbering() {
    const st = currentStyle();
    if (st && st.para.bullet && st.para.bullet.number != null && !differing().has('p.bullet')) clearList(); else setNumbering(lastNumber);
  }
  function indent(dir) {
    format({ para: (p) => {
      p.left = Math.max(0, (p.left || 0) + dir * LIST_INDENT);
      if ((p.first || 0) < -p.left) p.first = -p.left;
    } });
  }
  /** Line spacing: a multiple of single spacing, or exactly `v` points. */
  function setSpacing(v, exact) {
    if (!(v > 0)) return;
    v = Math.min(v, exact ? 1600 : 10);
    format({ para: (p) => {
      p.spacing = v;
      if (exact) p.spacing_exact = true; else delete p.spacing_exact;
    } });
  }
  function setParaSpace(key, v) {
    if (v == null || !(v >= 0)) return;
    v = Math.min(v, 1600);
    format({ para: (p) => { p[key] = v; } });
  }

  /** Text Box > Turn text: the words of the selected boxes on their side, as Publisher's Text
   * Direction button does; again puts them the right way up. */
  function turnText() {
    let on = null;
    editBodies((b) => {
      if (on == null) on = !b.rotate;
      if (on) b.rotate = 90; else delete b.rotate;
    });
  }

  // ---- drop caps and "Continued on page" (0.3.79) --------------------------------------------
  /** The drop cap of the paragraph the cursor is in, or of the selected box's first one. */
  function dropNow() {
    const owner = editing ? editing.owner : textSel ? textSel.owner : (targetOwners() || [])[0];
    const p = wholePara(owner && owner.paras[!editing && !textSel ? 0 : Math.min((editing ? (caretNow() || { a: { p: 0 } }).a.p : textSel.a.p), owner.paras.length - 1)]);
    return (p && p.drop) || null;
  }
  /** Makes the first letters of the paragraph large, `lines` lines tall (0 takes it off). A whole
   * text box: its first paragraph, as a newspaper does. */
  function setDrop(lines, up, letters) {
    letters = Math.max(1, Math.min(15, letters || 1));
    const caret = !!(editing || textSel);
    format({
      para: (p, i) => {
        if (!lines) { delete p.drop; return; }
        if (!caret && i > 0) return;
        if (p.bullet) p.bullet = null; // (a drop cap or a bullet: not both, as in Publisher)
        p.drop = Object.assign({}, p.drop, { lines, letters });
        if (up) p.drop.up = up; else delete p.drop.up;
      },
    });
  }
  /** "(Continued on page 2)" at the foot of each linked box whose text goes on on another page,
   * and "(Continued from page 1)" at the head of the one it goes on in; again takes them off. */
  function toggleContinued() {
    const c = sel && sel.shapes.length === 1 ? chainOf(sel.shape) : null;
    if (!c || busy) return;
    const on = c.some((f) => f.shape.text.continued_on || f.shape.text.continued_from);
    if (!on && !c.some((f, i) => i && f.page !== c[i - 1].page)) {
      showNotes(['The linked boxes are all on one page, so there is no other page to point to.'], 6000);
      return;
    }
    commitEdit();
    pushUndo();
    const story = c[0].shape.text.paras, r0 = (story.find((p) => p.runs.some((r) => !r.object && r.text)) || story[0] || {}).runs;
    const like = (r0 && r0.find((r) => !r.object)) || DEFAULT_RUN;
    const words = (before) => {
      const r = { text: before, font: like.font, size: 8, italic: true, color: like.color || '#000000' };
      const run = (o) => Object.assign({}, DEFAULT_RUN, r, o);
      return Object.assign({}, DEFAULT_PARA, { align: before.includes('from') ? 'left' : 'right', runs: [run({}), run({ text: '#', field: 'page' }), run({ text: ')' })] });
    };
    c.forEach((f, i) => {
      const t = f.shape.text, next = c[i + 1], prev = c[i - 1];
      delete t.continued_on;
      delete t.continued_from;
      if (on) return;
      if (next && next.page !== f.page) t.continued_on = words('(Continued on page ');
      if (prev && prev.page !== f.page) t.continued_from = words('(Continued from page ');
    });
    [...new Set(c.map((f) => f.page))].forEach(rerender);
    updateButtons();
  }

  // ---- objects list (0.3.72) ---------------------------------------------------------------
  // A panel beside the pages (Home > Objects list, Alt+F10) with every object of the page, the
  // front one first: click one to select it, also when it lies under another; the eye hides it
  // (it isn't printed or exported either), the padlock locks it: it can't be moved, sized,
  // turned or deleted until it is unlocked.
  let objSig = '', objQueued = false;
  const objOpen = () => !$('objpane').hidden;
  /** The objects of the current page the list shows, the front one first. */
  const objShapes = () => (doc && doc.pages[current] ? doc.pages[current].shapes.filter((s) => !!s.from_master === masterMode).reverse() : []);
  function objName(s) {
    let words = s.wordart ? s.wordart.text : s.kind === 'group' ? '' : textOfShape(s);
    words = snippet(String(words || '').replace(/\t/g, ' '));
    if (!words && s.kind !== 'group') words = snippet(s.alt || '');
    return words ? kindName(s) + ': ' + words : kindName(s);
  }
  function drawObjects() {
    if (!objOpen() || objQueued) return;
    objQueued = true;
    requestAnimationFrame(() => { objQueued = false; fillObjects(); });
  }
  function fillObjects() {
    if (!objOpen()) return;
    const list = objShapes(), on = new Set(sel && sel.page === current ? sel.shapes : []);
    const rows = list.map((s) => [s.seq, objName(s), !!s.hidden, !!s.locked, on.has(s)]);
    const sig = JSON.stringify([current, masterMode, rows]);
    $('objup').disabled = !stepPast(true);
    $('objdown').disabled = !stepPast(false);
    $('objall').disabled = !list.some((s) => s.hidden);
    if (sig === objSig) return;
    objSig = sig;
    const ul = $('objlist');
    // (the button that had the keyboard keeps it, though the list is made again)
    const had = ul.contains(document.activeElement) ? [document.activeElement.closest('li').dataset.seq, document.activeElement.dataset.do] : null;
    ul.textContent = '';
    $('objnote').textContent = !list.length ? (masterMode ? 'Nothing on the master page.' : 'Nothing on this page yet.') : masterMode ? 'Items of the master page, front first.' : 'Front of the page at the top.';
    list.forEach((s, i) => {
      const li = mk('li', (rows[i][4] ? 'on' : '') + (s.hidden ? ' away' : ''));
      li.dataset.seq = s.seq;
      // (its kind as a picture, to leave room for its words; the kind is still read out)
      const name = mk('button', 'nm'), kind = kindName(s), full = rows[i][1];
      name.innerHTML = `<svg class="i"><use href="#${kindIcon(s)}"/></svg>`;
      if (full.startsWith(kind + ': ')) name.append(mk('span', 'sr', kind + ': '), mk('span', 'w', full.slice(kind.length + 2)));
      else name.append(mk('span', 'w', full));
      name.dataset.do = 'name';
      name.title = s.hidden ? rows[i][1] + ' (hidden: click the eye to show it)' : rows[i][1];
      if (rows[i][4]) name.setAttribute('aria-current', 'true');
      const icon = (what, pressed, sym, label) => {
        const b = mk('button', 'ic');
        b.dataset.do = what;
        b.innerHTML = `<svg class="i"><use href="#${sym}"/></svg>`;
        b.setAttribute('aria-pressed', String(pressed));
        b.title = label;
        b.setAttribute('aria-label', label + ': ' + rows[i][1]);
        return b;
      };
      li.append(name, icon('hide', !!s.hidden, s.hidden ? 'i-noeye' : 'i-eye', s.hidden ? 'Show' : 'Hide'), icon('lock', !!s.locked, s.locked ? 'i-lock' : 'i-unlock', s.locked ? 'Unlock' : 'Lock in place'));
      ul.appendChild(li);
    });
    if (had) { const b = ul.querySelector(`li[data-seq="${had[0]}"] [data-do="${had[1]}"]`); if (b) b.focus({ preventScroll: true }); }
    const cur = ul.querySelector('li.on');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  function showObjects(on) {
    $('objpane').hidden = !on;
    $('objbtn').setAttribute('aria-pressed', String(!!on));
    $('objbtn').classList.toggle('on', !!on);
    objSig = '';
    fillObjects();
    // (the page area changes size: a zoom that fits the window is worked out again)
    if (doc && String(zoomMode).startsWith('fit')) keepTyping(() => relayout(true)); else syncView();
    drawRulers();
  }
  /** Changes one object from the list (`fn`), as an undo step of its own. */
  function changeObject(s, fn) {
    commitEdit();
    const page = current;
    pushUndo(page);
    fn(s);
    rerender(page);
    syncToolbar();
    updateButtons();
    showSel();
  }
  function hideObject(s, hide) {
    if (hide && sel && sel.shapes.includes(s)) select(0, null);
    changeObject(s, (o) => { if (hide) o.hidden = true; else delete o.hidden; });
  }
  function lockObject(s, lock) {
    changeObject(s, (o) => { if (lock) o.locked = true; else delete o.locked; });
  }
  function lockSelected(lock) {
    if (!sel) return;
    editShapes((s) => { if (lock) s.locked = true; else delete s.locked; }, true);
    showSel();
    updateButtons();
  }
  function showAllObjects() {
    const list = objShapes().filter((s) => s.hidden);
    if (list.length) changeObject(list, (l) => l.forEach((s) => { delete s.hidden; }));
  }
  /** Whether something selected is locked - and then says why nothing happens. */
  function lockedSel(quietly) {
    if (!sel || !sel.shapes.some((s) => s.locked)) return false;
    if (!quietly) showNotes([sel.shapes.length > 1 ? 'Something you selected is locked. Right-click it and choose Unlock first.' : 'This is locked in place. Right-click it and choose Unlock first.'], 5000);
    return true;
  }

  // ---- text styles (0.3.65) ----------------------------------------------------------------
  // A paragraph can carry a style's name (Para.style). The look itself is on its runs, as
  // always: picking a style gives the paragraph the style's look, and changing the style
  // ("Update the style to match this text") gives every paragraph of that name the new look.
  // A publication stores only the styles it has changed (doc.styles); these are the rest. What
  // a style leaves out (the font, the colour) stays as the text has it.
  const STYLES = [
    ['Title', { size: 28, bold: true, italic: false, after: 6 }],
    ['Heading', { size: 18, bold: true, italic: false, after: 4 }],
    ['Subheading', { size: 14, bold: true, italic: false, after: 2 }],
    ['Body', { size: 11, bold: false, italic: false, after: 6 }],
    ['Caption', { size: 9, bold: false, italic: true, after: 2 }],
  ];
  const isOwnStyle = (n) => !!(doc && doc.styles && typeof doc.styles === 'object' && Object.prototype.hasOwnProperty.call(doc.styles, n) && doc.styles[n] && typeof doc.styles[n] === 'object' && !STYLES.some(([s]) => s === n));
  /** OpenPub's styles, then the publication's own (0.3.77) in the order of the alphabet. */
  const styleNames = () => STYLES.map(([n]) => n).concat(Object.keys((doc && doc.styles) || {}).filter(isOwnStyle).sort((a, b) => a.localeCompare(b)));
  /** A style's look: OpenPub's own, with what the publication changed - known things only. */
  function styleLook(name) {
    const own = STYLES.find(([n]) => n === name);
    if (!own && !isOwnStyle(name)) return null;
    const o = own ? Object.assign({}, own[1]) : {};
    if (own && doc && doc.font_scheme && doc.font_scheme.heading && doc.font_scheme.body) o.font = ['Title', 'Heading', 'Subheading'].includes(name) ? doc.font_scheme.heading : doc.font_scheme.body;
    const d = doc && doc.styles && typeof doc.styles === 'object' ? doc.styles[name] : null;
    if (d && typeof d === 'object') {
      if (typeof d.font === 'string' && d.font.trim() && d.font.length <= 64) o.font = d.font;
      if (typeof d.size === 'number' && d.size >= 1 && d.size <= 999) o.size = d.size;
      if (typeof d.bold === 'boolean') o.bold = d.bold;
      if (typeof d.italic === 'boolean') o.italic = d.italic;
      if (isHex(d.color)) o.color = d.color;
      if (['left', 'center', 'right', 'justify'].includes(d.align)) o.align = d.align;
      if (typeof d.after === 'number' && d.after >= 0 && d.after <= 1600) o.after = d.after;
      // (0.4.15) the rest of the look: a style made before says nothing of it, and leaves it alone
      for (const k of ['underline', 'strike', 'spacing_exact']) if (typeof d[k] === 'boolean') o[k] = d[k];
      if (typeof d.underline_style === 'string') o.underline_style = d.underline_style;
      if ([0, 1, 2].includes(d.caps)) o.caps = d.caps;
      if (d.tracking === 0 || (d.tracking >= 0.1 && d.tracking <= 6)) o.tracking = d.tracking;
      for (const k of ['before', 'left', 'right']) if (typeof d[k] === 'number' && d[k] >= 0 && d[k] <= 1600) o[k] = d[k];
      if (typeof d.first === 'number' && Math.abs(d.first) <= 1600) o.first = d.first;
      if (typeof d.spacing === 'number' && d.spacing >= 0.1 && d.spacing <= 1600) o.spacing = d.spacing;
      if (d.bullet && typeof d.bullet === 'object') o.bullet = (safePara({ runs: [], bullet: d.bullet }) || {}).bullet || { text: '' };
    }
    return o;
  }
  const styleRunLook = (look) => { const o = {}; for (const k of ['font', 'size', 'bold', 'italic', 'color', 'underline', 'strike', 'caps', 'tracking']) if (look[k] != null) o[k] = look[k]; if (look.underline != null) o.underline_style = (look.underline && look.underline_style) || null; return o; };
  const styleParaLook = (p, look, name) => {
    p.style = name;
    if (look.align) p.align = look.align;
    for (const k of ['after', 'before', 'left', 'right', 'first']) if (look[k] != null) p[k] = look[k];
    if (look.spacing != null) { p.spacing = look.spacing; if (look.spacing_exact) p.spacing_exact = true; else delete p.spacing_exact; }
    if (look.bullet) {
      const start = p.bullet && p.bullet.number != null && p.bullet.number === look.bullet.number ? p.bullet.start : null;
      if (!look.bullet.text && look.bullet.number == null) delete p.bullet;
      else { p.bullet = clone(look.bullet); delete p.drop; if (start != null) p.bullet.start = start; }
    }
  };
  // What a paragraph has of its own when a style is updated stays (a list among the ordinary
  // paragraphs of "Body"): only what was as the style had it follows the style.
  const STYLE_USUAL = { underline: false, strike: false, caps: 0, tracking: 0, before: 0, left: 0, right: 0, first: 0, spacing: 1, bullet: { text: '' } };
  function styleChange(was, now, p) {
    const look = Object.assign({}, now), kind = (b) => (b ? [b.text || '', b.number == null ? '' : b.number, b.size || 0].join('|') : '||0'), has = (k) => (was[k] == null ? STYLE_USUAL[k] : was[k]);
    // (a list and its indents belong together)
    if (['left', 'first'].some((k) => Math.abs((p[k] || 0) - has(k)) > 0.05) || kind(p.bullet) !== kind(has('bullet'))) for (const k of ['left', 'first', 'bullet']) delete look[k];
    for (const k of ['before', 'right']) if (Math.abs((p[k] || 0) - has(k)) > 0.05) delete look[k];
    if (Math.abs((p.spacing || 1) - has('spacing')) > 0.005 || !!p.spacing_exact !== !!was.spacing_exact) delete look.spacing;
    return look;
  }
  /** The part of a style's look for one stretch of words: a link stays underlined, and (`was`: the
   * look it had) words that were underlined, crossed out... by hand stay so. */
  function runChange(look, was, r) {
    const o = styleRunLook(look);
    for (const k of ['underline', 'strike', 'caps', 'tracking']) if (o[k] != null && ((k === 'underline' && r.link) || (was && (r[k] || 0) !== ((was[k] == null ? STYLE_USUAL[k] : was[k]) || 0)))) {
      delete o[k];
      if (k === 'underline') delete o.underline_style;
    }
    return o;
  }
  /** Gives the paragraphs of the selection (the one the cursor is in; all of a selected box) a
   * style. `was` (a style made from the words there): what those words have by hand stays. */
  function applyStyle(name, was) {
    const look = styleLook(name);
    if (!look || !doc || !(textSel || sel)) return false;
    const plain = styleRunLook(look), run = {}, own = (k) => (v, r) => { const o = runChange(look, was, r); return k in o ? o[k] : v; };
    // (the kind of underline first: whether it stays goes by the underline that is there)
    for (const k of ['underline_style', ...Object.keys(plain)]) if (k in plain) run[k] = ['underline_style', 'underline', 'strike', 'caps', 'tracking'].includes(k) ? own(k) : plain[k];
    format(Object.assign(run, { wholeParas: true, para: (p) => styleParaLook(p, look, name) }));
    return true;
  }
  /** Takes the style's name off the selection's paragraphs (they keep their look). */
  function clearStyle() {
    if (!doc || !(textSel || sel)) return;
    format({ para: (p) => { delete p.style; } });
  }
  /** Every body of text in the publication (text boxes, table cells, text inside groups and in lines of text). */
  function allOwners() {
    const out = [];
    const inRuns = (o) => { for (const p of o.paras || []) for (const r of p.runs || []) if (r.object) for (const x of owners(r.object)) { out.push(x); inRuns(x); } };
    for (const pg of everyPage()) for (const s of pg.shapes) for (const o of owners(s)) { out.push(o); inRuns(o); }
    return out;
  }
  const lookOf = (st) => ({ font: st.font, size: st.size, bold: !!st.bold, italic: !!st.italic, color: st.color, align: st.para.align, after: st.para.after || 0,
    underline: !!st.underline, underline_style: st.underline_style || undefined, strike: !!st.strike, caps: st.caps || 0, tracking: st.tracking || 0,
    before: st.para.before || 0, left: st.para.left || 0, right: st.para.right || 0, first: st.para.first || 0, spacing: st.para.spacing || 1, spacing_exact: !!st.para.spacing_exact,
    bullet: st.para.bullet ? Object.assign(clone(st.para.bullet), { start: undefined }) : { text: '' } });
  /** What is wrong with a name for a style ('' for nothing). `self`: the style that is getting it. */
  function styleNameFault(name, self) {
    if (!name) return 'Type a name for the style first.';
    if (name.length > 40 || /[\u0000-\u001f\u007f\u2028\u2029]/.test(name) || /^__/.test(name)) return 'That can\'t be the name of a style.';
    const same = styleNames().find((n) => n !== self && n.toLocaleLowerCase() === name.toLocaleLowerCase());
    return same ? `There is already a style called ${same}.` : '';
  }
  /** A style of the user's own, from the look of the paragraph the cursor is in, which is given
   * it; says what is wrong instead ('' when it was made). */
  function addStyle(name) {
    name = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
    const fault = styleNameFault(name);
    if (fault) return fault;
    const st = currentStyle();
    if (!doc || !st || !st.para) return 'Click in some text first: the style is made from its look.';
    const look = lookOf(st);
    commitEdit();
    pushUndo();
    if (!doc.styles || typeof doc.styles !== 'object') doc.styles = {};
    doc.styles[name] = look;
    const undos = undoStack.length;
    applyStyle(name, look);
    // (one step to undo: the style and the text given it)
    undoStack.length = Math.min(undoStack.length, undos);
    setDirty(true);
    updateButtons();
    showNotes([`${name} is now one of this publication's styles: Home > Styles.`], 5000);
    return '';
  }
  /** Gives a style of the user's own another name; its text stays in it. Says what is wrong
   * instead ('' when it is done, or is called that already). */
  function renameStyle(old, name) {
    if (!isOwnStyle(old)) return 'This style can\'t be renamed.';
    name = String(name == null ? '' : name).trim().replace(/\s+/g, ' ');
    const fault = styleNameFault(name, old);
    if (fault || name === old) return fault;
    commitEdit();
    pushUndo();
    // (in the place of the old one, so that the publication lists them as before)
    doc.styles = Object.fromEntries(Object.entries(doc.styles).map(([n, look]) => [n === old ? name : n, look]));
    for (const o of allOwners()) for (const p of o.paras || []) if (p.style === old) p.style = name;
    setDirty(true);
    syncToolbar();
    showNotes([`The style ${old} is now called ${name}.`], 5000);
    return '';
  }
  /** Takes a style of the user's own out of the publication; its text keeps its look. */
  function deleteStyle(name) {
    if (!isOwnStyle(name)) return false;
    commitEdit();
    pushUndo();
    delete doc.styles[name];
    if (!Object.keys(doc.styles).length) delete doc.styles;
    for (const o of allOwners()) for (const p of o.paras || []) if (p.style === name) delete p.style;
    setDirty(true);
    syncToolbar();
    showNotes([`The style ${name} is gone. Its text keeps its look.`], 5000);
    return true;
  }
  /**
   * Makes the style of the paragraph the cursor is in look like that paragraph, and gives every
   * paragraph of that style in the publication the new look. Says how many paragraphs changed
   * (-1: there is no style to update).
   */
  function updateStyle() {
    const st = currentStyle();
    const name = st && st.para && st.para.style;
    if (!name || !styleNames().includes(name)) return -1;
    const look = lookOf(st), was = styleLook(name) || {};
    commitEdit();
    pushUndo();
    if (!doc.styles || typeof doc.styles !== 'object') doc.styles = {};
    doc.styles[name] = look;
    let n = 0;
    for (const o of allOwners()) {
      for (const p of o.paras || []) {
        if (p.style !== name) continue;
        n++;
        const own = styleChange(was, look, p);
        styleParaLook(p, own, name);
        for (const r of p.runs) if (!r.object) Object.assign(r, runChange(own, was, r));
      }
    }
    setDirty(true);
    for (let i = 0; i < doc.pages.length; i++) rerender(i);
    redrawParks();
    syncToolbar();
    showNotes([`${name} updated: ${n} paragraph${n === 1 ? '' : 's'} in this publication now look${n === 1 ? 's' : ''} like this.`], 5000);
    return n;
  }
  // ---- colour and font schemes (0.3.83: web/schemes.js) -------------------------------------
  /** Changes the publication's colours to a scheme's; with `all`, those that don't follow the
   * scheme too. Returns how many changed. */
  function setColours(scheme, all) {
    if (!doc) return 0;
    commitEdit();
    pushUndo();
    const n = OpenPubSchemes.recolour(doc, scheme, all);
    for (let i = 0; i < doc.pages.length; i++) redraw(i);
    redrawParks();
    drawObjects();
    updateButtons();
    syncToolbar();
    showNotes([n ? `The colours are now ${scheme.name}. Undo puts the old ones back.`
      : `The colour scheme is now ${scheme.name}, but nothing on the pages follows it yet.` + (all ? '' : ' To change the other colours too, tick "Change every colour" in the menu.')], 7000);
    return n;
  }
  /** Changes the publication's fonts to a pair: one for headings, one for the rest. */
  async function setFontScheme(pair) {
    const d = doc;
    if (!d) return 0;
    commitEdit();
    await meetFonts([pair.heading, pair.body]);
    if (d !== doc) return 0;
    commitEdit();
    // (which boxes were too full already)
    const full = () => {
      const out = new Set();
      doc.pages.forEach((pg, i) => { if (sheets[i] && !sheets[i].rendered) renderSheet(sheets[i], true); for (const s of leaves(pg.shapes)) if (s.text && overflowing(i, s)) out.add(s); });
      return out;
    };
    const before = full();
    pushUndo();
    const n = OpenPubSchemes.setFonts(doc, pair);
    for (let i = 0; i < doc.pages.length; i++) rerender(i);
    redrawParks();
    if (sel) showSel();
    syncToolbar();
    const over = [...full()].filter((s) => !before.has(s)).length;
    showNotes([`The fonts are now ${pair.heading}${pair.heading === pair.body ? '' : ' and ' + pair.body}. Undo puts the old ones back.`,
      ...(over ? [`${over === 1 ? 'One text box is' : over + ' text boxes are'} now too full. File > Info > Check the publication finds and fixes ${over === 1 ? 'it' : 'them'}.`] : [])], over ? 12000 : 7000);
    return n;
  }
  const chips = (colors) => { const c = mk('span', 'chips'); for (const i of OpenPubSchemes.ACCENTS) { const b = mk('i', ''); b.style.background = colors[i]; c.appendChild(b); } c.setAttribute('aria-hidden', 'true'); return c; };
  // Schemes of one's own are kept on this computer, by name (0.4.16)
  const OWN_MOST = 8;
  function ownSchemes(what) {
    let l = [];
    try { l = JSON.parse(localStorage.getItem('openpub.' + what) || '[]'); } catch (e) { /* none */ }
    if (!Array.isArray(l)) return [];
    const word = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;
    return l.filter((s) => s && word(s.name) && (what === 'schemes' ? Array.isArray(s.colors) && s.colors.length === 8 && s.colors.every(isHex) : word(s.heading) && word(s.body))).slice(0, OWN_MOST);
  }
  /** Keeps one, first on the list, in place of one of that name. The same one again under a name
   * OpenPub made up is the one there is already. When there are too many, the oldest goes: one
   * with a made-up name before one somebody named. Returns the one kept. */
  function keepOwn(what, one) {
    const auto = (s) => /^My (colours|fonts)( \d+)?$/i.test(s.name), key = (s) => (what === 'schemes' ? s.colors.join() : s.heading + '|' + s.body).toLowerCase();
    const had = ownSchemes(what), same = auto(one) && had.find((s) => key(s) === key(one));
    if (same) one = same;
    const l = [one, ...had.filter((s) => s !== same && s.name.toLowerCase() !== one.name.toLowerCase())];
    while (l.length > OWN_MOST) { let i = l.length - 1; while (i > 0 && !auto(l[i])) i--; l.splice(i || l.length - 1, 1); }
    try { localStorage.setItem('openpub.' + what, JSON.stringify(l)); } catch (e) { /* not kept */ }
    return one;
  }
  function dropOwn(what, name) {
    try { localStorage.setItem('openpub.' + what, JSON.stringify(ownSchemes(what).filter((s) => s.name !== name))); } catch (e) { /* stays */ }
  }
  /** The box for the name of one's own scheme, with a name nothing has yet in it. */
  function ownName(what, word) {
    const l = mk('label', 'ownname', 'Keep it as'), i = mk('input', ''), names = new Set(ownSchemes(what).map((s) => s.name.toLowerCase()));
    let name = word;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = word + ' ' + n;
    Object.assign(i, { type: 'text', id: what + 'name', maxLength: 30, value: name, autocomplete: 'off', spellcheck: false });
    l.appendChild(i);
    return l;
  }
  /** The part of a menu with one's own schemes, each with a button that forgets it. */
  function ownRows(pop, what, make, again) {
    const own = ownSchemes(what);
    if (!own.length) return;
    pop.appendChild(mk('h3', '', 'Yours'));
    const list = mk('div', 'schlist mine');
    for (const s of own) {
      const cell = mk('div', 'schmine'), b = make(s), x = mk('button', 'schx', '\u00d7');
      b.addEventListener('click', () => keepOwn(what, s)); // (one in use stays on the list)
      x.title = `Forget ${s.name}. Publications that use it stay as they are.`;
      x.setAttribute('aria-label', 'Forget ' + s.name);
      x.addEventListener('click', (e) => { e.stopPropagation(); dropOwn(what, s.name); again(); const f = pop.querySelector('.schx, button'); if (f) f.focus(); });
      cell.append(b, x);
      list.appendChild(cell);
    }
    pop.appendChild(list);
  }
  /** The Colours menu: the schemes, whether to change every colour, and four colours of one's own. */
  function fillColours() {
    const S = OpenPubSchemes, pop = $('colschpop'), now = doc && doc.scheme && doc.scheme.colors && doc.scheme.colors.length >= 8 && doc.scheme.colors.every(isHex) ? doc.scheme : null;
    pop.textContent = '';
    if (!doc) return;
    const same = (a) => !!now && S.ACCENTS.every((i) => a.colors[i] === now.colors[i].toLowerCase());
    if (now && !S.LIST.some(same)) { const r = mk('h3', '', 'Now: '); r.append(chips(now.colors), ' ' + (now.name || "this publication's own colours")); r.classList.add('schnow'); pop.appendChild(r); }
    pop.appendChild(mk('h3', '', 'Colour schemes'));
    const list = mk('div', 'schlist');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Colour schemes');
    const all = mk('input', '');
    all.type = 'checkbox';
    all.id = 'schall';
    // (a Publisher file whose colours follow its scheme changes as in Publisher; a design or a
    // page made without one would hardly change at all)
    all.checked = !S.following(doc);
    const choice = (s) => {
      const b = mk('button', '');
      b.dataset.scheme = s.name;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(same(s)));
      b.append(chips(s.colors), s.name);
      b.addEventListener('click', () => { closeMenus(); setColours(s, all.checked); });
      return b;
    };
    for (const s of S.LIST) list.appendChild(choice(s));
    pop.appendChild(list);
    ownRows(pop, 'schemes', choice, fillColours);
    const l = mk('label', 'popfield schall');
    l.title = 'Ticked: every colour changes, each staying as light or dark as it was. Not ticked: only what follows the colour scheme changes, as in Publisher. Black, white, greys and pictures stay as they are.';
    l.append(all, 'Change every colour, not just those that follow the scheme');
    pop.appendChild(l);
    pop.appendChild(mk('h3', '', 'Your own colours'));
    const row = mk('div', 'schown'), start = now || S.LIST[0];
    ['Main', 'Second', 'Third', 'Fourth'].forEach((t, i) => {
      const f = mk('label', '', t), c = mk('input', '');
      c.type = 'color';
      c.id = 'schown' + (i + 1);
      c.value = start.colors[i + 1];
      c.setAttribute('aria-label', t + ' colour');
      f.appendChild(c);
      row.appendChild(f);
    });
    row.appendChild(ownName('schemes', 'My colours'));
    const go = mk('button', 'primary', 'Use these');
    go.id = 'schownuse';
    go.title = "For example your school's colours";
    go.addEventListener('click', () => {
      const own = { name: $('schemesname').value.trim() || 'My colours', colors: S.LIST[0].colors.slice() };
      S.ACCENTS.forEach((i) => { own.colors[i] = $('schown' + i).value.toLowerCase(); });
      const kept = keepOwn('schemes', own);
      closeMenus();
      setColours(kept, all.checked);
    });
    row.appendChild(go);
    pop.appendChild(row);
  }
  /** The Fonts menu: pairs this computer has, and a pair of one's own. */
  function fillFontSchemes() {
    const pop = $('fontschpop'), now = doc && doc.font_scheme;
    pop.textContent = '';
    if (!doc) return;
    pop.appendChild(mk('h3', '', 'Font schemes: headings, then the rest'));
    const list = mk('div', 'schlist');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', 'Font schemes');
    const choice = (f) => {
      const b = mk('button', ''), h = mk('span', 'fh', f.heading), t = mk('span', 'fb', f.body);
      h.style.fontFamily = fontCss(f.heading);
      t.style.fontFamily = fontCss(f.body);
      b.dataset.fonts = f.name;
      b.title = `${f.heading} for headings, ${f.body} for the rest`;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `${f.name}: ${f.heading} for headings, ${f.body} for the rest`);
      b.setAttribute('aria-checked', String(!!now && now.heading === f.heading && now.body === f.body));
      b.append(h, t);
      b.addEventListener('click', () => { closeMenus(); setFontScheme(f); });
      return b;
    };
    for (const f of OpenPubSchemes.FONTS.filter((x) => fontInstalled(x.heading) && fontInstalled(x.body))) list.appendChild(choice(f));
    pop.appendChild(list);
    ownRows(pop, 'fontpairs', choice, fillFontSchemes);
    pop.appendChild(mk('h3', '', 'Your own pair'));
    const row = mk('div', 'schown'), start = now || { heading: 'Cambria', body: 'Calibri' };
    for (const [id, t, v] of [['schfonth', 'Headings', start.heading], ['schfontb', 'The rest', start.body]]) {
      const l = mk('label', '', t), s = mk('select', '');
      s.id = id;
      const fill = (names) => { s.textContent = ''; for (const n of [...new Set([v, ...names])].sort((a, b) => a.localeCompare(b))) { const o = mk('option', '', n); o.value = n; s.appendChild(o); } s.value = v; };
      fill([]);
      loadSystemFonts().then((names) => { if (s.isConnected && s.value === v) fill(names); });
      l.appendChild(s);
      row.appendChild(l);
    }
    row.appendChild(ownName('fontpairs', 'My fonts'));
    const go = mk('button', 'primary', 'Use these');
    go.id = 'schfontuse';
    go.addEventListener('click', () => { const own = { name: $('fontpairsname').value.trim() || 'My fonts', heading: $('schfonth').value, body: $('schfontb').value }; const kept = keepOwn('fontpairs', own); closeMenus(); setFontScheme(kept); });
    row.appendChild(go);
    pop.appendChild(row);
    const p = mk('p', 'note', 'Headings are text in a Title or Heading style, and text a good deal bigger than the rest. Symbols and WordArt keep their fonts.');
    pop.appendChild(p);
  }
  /** The Styles menu: each style's name in its look, the current paragraph's style marked. */
  function fillStyles() {
    const list = $('stylelist');
    list.textContent = '';
    const st = currentStyle();
    const cur = st && st.para ? st.para.style : null;
    for (const name of styleNames()) {
      const look = styleLook(name);
      const b = document.createElement('button');
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(cur === name));
      b.dataset.style = name;
      b.textContent = name;
      b.title = `${name}: ${look.font ? look.font + ', ' : ''}${look.size ? look.size + ' pt' : ''}${look.bold ? ', bold' : ''}${look.italic ? ', italic' : ''}`;
      b.style.fontSize = Math.max(11, Math.min(24, (look.size || 12) * 0.9)) + 'px';
      b.style.fontWeight = look.bold ? '700' : '400';
      b.style.fontStyle = look.italic ? 'italic' : 'normal';
      if (look.font) b.style.fontFamily = `"${look.font.replace(/["\\]/g, '')}", "Segoe UI", sans-serif`;
      // (a very light colour couldn't be read on the menu's white)
      const lum = look.color ? [1, 3, 5].reduce((a, i, n) => a + parseInt(look.color.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][n], 0) : 0;
      if (look.color && lum < 190) b.style.color = look.color;
      b.addEventListener('click', () => { closeMenus(); applyStyle(name); });
      list.appendChild(b);
    }
    $('styleupdate').disabled = !(cur && styleNames().includes(cur));
    $('styleupdate').textContent = cur && styleNames().includes(cur) ? `Update ${cur} to match this text` : 'Update the style to match this text';
    $('styleclear').disabled = !cur;
    const own = !!cur && isOwnStyle(cur);
    $('styledel').hidden = !own;
    $('styledel').textContent = own ? `Delete the style ${cur}` : 'Delete the style';
    $('styledel').dataset.style = own ? cur : '';
    $('stylerename').hidden = !own;
    $('stylerename').textContent = own ? `Rename the style ${cur}…` : 'Rename the style';
    showStyleRename(false);
    $('stylename').value = '';
    $('stylewhy').hidden = true;
  }
  /** The box for a style's new name, under "Rename the style". */
  function showStyleRename(on) {
    $('stylerenbox').hidden = !on;
    $('stylepop').classList.toggle('renaming', on);
    $('stylerename').setAttribute('aria-expanded', String(on));
    $('stylerenwhy').hidden = true;
    if (!on) return;
    $('stylerenname').value = $('styledel').dataset.style;
    $('stylerenname').focus();
    $('stylerenname').select();
  }
  function renameStyleFromMenu() {
    const why = renameStyle($('styledel').dataset.style, $('stylerenname').value);
    if (!why) { closeMenus(); return; }
    $('stylerenwhy').textContent = why;
    $('stylerenwhy').hidden = false;
    $('stylerenname').focus();
  }
  function addStyleFromMenu() {
    const why = addStyle($('stylename').value);
    if (!why) { closeMenus(); return; }
    $('stylewhy').textContent = why;
    $('stylewhy').hidden = false;
    $('stylename').focus();
  }

  /** The entry of the numbering menu a list is like (lists from files keep what stands round the
   * numbers apart), or null. */
  function numberCode(b) {
    const s = b.separator;
    if (s == null || (s === '.' && ![1, 3, 5, 8, 9].includes(b.number))) return b.number;
    const like = s === ')' ? { 0: 1, 2: 3, 4: 5 }[b.number] : s === '()' && b.number === 0 ? 8 : null;
    return like == null ? null : like;
  }
  /** Formatting at the start of the selection (for showing in the toolbar). */
  function currentStyle() {
    let para = null, run = null;
    // (the first words that are selected: an empty line, or a line the selection only touches, doesn't count)
    const words = (textSel && !noRange(textSel)) || (!textSel && sel) ? differing() : null;
    const typing = editing && textSel && textSel.a.p === textSel.b.p && textSel.a.o === textSel.b.o ? lookAtCaret() : null;
    if (typing) {
      // (only a cursor in the text: the look typing has there, which the page knows best)
      const div = typing.closest('.op-para');
      run = JSON.parse(typing.dataset.r);
      para = div && div.dataset.p ? JSON.parse(div.dataset.p) : textSel.owner.paras[0];
    } else if (words && words.run) {
      para = words.para;
      run = words.run;
    } else if (textSel) {
      para = textSel.owner.paras[Math.min(textSel.a.p, textSel.owner.paras.length - 1)];
      if (para) {
        let pos = 0;
        run = para.runs[0];
        for (const r of para.runs) {
          const len = r.object ? 1 : r.text.length;
          if (!r.object && textSel.a.o < pos + len) { run = r; break; }
          if (!r.object) run = r;
          pos += len;
        }
      }
    } else if (sel) {
      const o = targetOwners()[0];
      para = o && o.paras[0];
      run = para && para.runs.find((r) => !r.object);
    }
    if (!run) return null;
    para = wholePara(para);
    return { font: run.font, size: run.size, bold: !!run.bold, italic: !!run.italic, underline: !!run.underline, underline_style: (run.underline && run.underline_style) || null, strike: !!run.strike, script: run.script || 0, color: run.color, highlight: run.highlight || null, link: run.link || null, lang: run.lang || 0, caps: run.caps || 0, effect: run.effect || 0, tracking: run.tracking || 0, letters: run.letters || '', guide: run.guide || null, align: para.align, para };
  }

  /** A length in points as a number in the unit chosen under File > Options (`rough`: only to read). */
  const fmtLen = (v, rough) => OpenPubOptions.show(v, prefs.unit, rough);
  const fmtPt = (v) => String(Math.round(v * 100) / 100);
  /** A length typed by the user, in the unit chosen unless it says another ("2.5", "2,5 cm", "12pt", "1in", "20 mm") in points. */
  function parseLen(s, unit) {
    const m = String(s).trim().replace(',', '.').match(/^(-?\d*\.?\d+)\s*(cm|mm|pt|in|"|)$/i);
    if (!m) return null;
    const v = parseFloat(m[1]);
    const u = (m[2] || unit || prefs.unit).toLowerCase();
    return u === 'cm' ? v * CM : u === 'mm' ? v * CM / 10 : u === 'in' || u === '"' ? v * 72 : v;
  }
  const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');

  /** The box just typed in shows what there is now, though the cursor is still in it: a value that
   * couldn't be used isn't left standing there (0.4.12). */
  let putBack = null;
  function settled(box) {
    if (!doc || busy) return;
    putBack = box;
    try { syncToolbar(); } finally { putBack = null; }
  }
  /** Colour boxes with nothing in them (no fill, no line) are crossed out. */
  const bare = (id, on) => { const w = $(id).closest('.swatch, .popfield'); w.classList.toggle('none', !!on); $(id).setAttribute('aria-description', on ? 'None now' : ''); };
  /** Shows width `w` in a list of widths: its true width, also one that isn't in the list (0.4.13). */
  function ownWidth(list, w) {
    for (const o of [...list.querySelectorAll('[data-own]')]) o.remove();
    let opt = [...list.options].find((o) => Math.abs(o.value - w) < 0.01);
    if (!opt) {
      opt = mk('option', '', fmtPt(w) + ' pt');
      opt.value = String(w);
      opt.dataset.own = '1';
      list.insertBefore(opt, [...list.options].find((o) => +o.value > w) || null);
    }
    list.value = opt.value;
  }
  function syncToolbar() {
    updateSelGeom();
    syncPageUi();
    syncMail();
    fitRibbon(); // (groups come and go with what is selected)
    const st = currentStyle();
    const active = document.activeElement;
    // (not a box being typed in, nor a list while it is open)
    const setv = (id, v) => { const e = $(id); if (e && (e !== active || e === putBack || (e.tagName === 'SELECT' && dropList.sel !== e))) e.value = v; };
    const tog = (id, on) => { for (const e of [$(id), $('m-' + id)]) if (e) { e.classList.toggle('on', !!on); e.setAttribute('aria-pressed', String(!!on)); } };
    const mixed = st || lettering().length > 1 ? differing() : new Set(), same = (k, v) => (mixed.has(k) ? '' : v), all = (k, v) => !!v && !mixed.has(k);
    if (st) {
      for (const id of ['font', 'm-font']) setv(id, same('font', st.font));
      for (const id of ['size', 'm-size']) setv(id, same('size', st.size));
      $('color').value = $('m-color').value = isHex(st.color) ? st.color : '#000000';
    }
    const wa0 = !st && lettering()[0];
    if (wa0) { setv('font', same('font', wa0.wordart.font)); setv('size', ''); }
    tog('bold', all('bold', st ? st.bold : wa0 && wa0.wordart.bold));
    tog('italic', all('italic', st ? st.italic : wa0 && wa0.wordart.italic));
    tog('underline', all('underline', st && st.underline));
    tog('strike', all('strike', st && st.strike));
    tog('super', all('script', st && st.script === 1));
    tog('sub', all('script', st && st.script === 2));
    for (const [id, v] of [['al', 'left'], ['ac', 'center'], ['ar', 'right'], ['aj', 'justify']]) tog(id, all('p.align', st && st.align === v));
    const b = st && !mixed.has('p.bullet') ? st.para.bullet : null;
    tog('bul', b && b.number == null && b.text);
    tog('num', b && b.number != null);
    // (0.4.15) the menus mark what the words have now
    const mark = (q, how, now) => { for (const x of document.querySelectorAll(q)) x.setAttribute(how, String(!!st && now(x))); };
    mark('#ulpop [data-ul]', 'aria-checked', (x) => !mixed.has('underline') && !mixed.has('underline_style') && x.dataset.ul === (st.underline ? st.underline_style || 'single' : 'none'));
    mark('#bulpop [data-bullet]', 'aria-pressed', (x) => !mixed.has('p.bullet') && x.dataset.bullet === (b && b.number == null ? b.text : b ? null : ''));
    mark('#numpop [data-number]', 'aria-checked', (x) => !mixed.has('p.bullet') && +x.dataset.number === (b && b.number != null ? numberCode(b) : b ? null : -1));
    mark('#hilitepop [data-hl]', 'aria-pressed', (x) => !mixed.has('highlight') && x.dataset.hl === String(st.highlight || '').toLowerCase());
    mark('#sppop [data-spacing]', 'aria-checked', (x) => !mixed.has('p.spacing') && !mixed.has('p.spacing_exact') && !st.para.spacing_exact && Math.abs(+x.dataset.spacing - (st.para.spacing || 1)) < 0.005);
    tog('hilite', all('highlight', st && st.highlight));
    setv('numstart', b && b.start ? b.start : '');
    $('numstart').placeholder = b && b.number != null ? String(numberNow() || '') : '';
    const inList = !!(st && st.para.bullet), hang = st ? st.para.first || 0 : 0;
    for (const id of ['bulgap', 'numgap']) { $(id).disabled = !inList; setv(id, inList && !mixed.has('p.first') ? fmtLen(Math.max(0, -hang)) : ''); }
    $('bulsize').disabled = !(inList && st.para.bullet.number == null);
    setv('bulsize', inList && st.para.bullet.size && !mixed.has('p.bsize') ? fmtPt(st.para.bullet.size) : '');
    const paced = st && !mixed.has('p.spacing') && !mixed.has('p.spacing_exact');
    setv('spmult', paced && !st.para.spacing_exact ? fmtPt(st.para.spacing || 1) : '');
    setv('spexact', paced && st.para.spacing_exact ? fmtPt(st.para.spacing) : '');
    setv('spbefore', st && !mixed.has('p.before') ? fmtPt(st.para.before || 0) : '');
    setv('spafter', st && !mixed.has('p.after') ? fmtPt(st.para.after || 0) : '');
    setv('spleft', st && !mixed.has('p.left') ? fmtLen(Math.max(0, (st.para.left || 0) + (inList ? Math.min(0, hang) : 0))) : '');
    setv('spright', st && !mixed.has('p.right') ? fmtLen(st.para.right || 0) : '');
    setv('spfirst', st && !mixed.has('p.first') ? fmtLen(inList ? 0 : hang) : '');
    $('spfirst').disabled = inList;

    // shape format
    const lv = sel ? leaves(sel.shapes).filter((s) => s.kind !== 'table') : [];
    const f = lv.find((s) => s.fill) , l = lv.find((s) => s.line);
    const inked = lv.filter((s) => s.kind !== 'line');
    if (f && isHex(f.fill.color)) $('fill').value = f.fill.color;
    bare('fill', inked.length && !f);
    tog('nofill', inked.length && !f);
    bare('linecolor', lv.length && !l);
    setv('transp', f ? Math.round((1 - (f.fill.opacity == null ? 1 : f.fill.opacity)) * 100) : '');
    if (l && isHex(l.line.color)) $('linecolor').value = l.line.color;
    const ln = lv.find((s) => s.kind === 'line' && s.line);
    if (ln) setv('arrows', ln.line.start_arrow && ln.line.end_arrow ? 'both' : ln.line.start_arrow ? 'start' : ln.line.end_arrow ? 'end' : 'none');
    // gradient, shadow, link, WordArt
    const grad = f && f.fill.color2 ? f.fill : null;
    setv('graddir', !grad ? '' : grad.radial ? 'middle' : String(grad.angle || 0));
    setv('pattern', f && f.fill.pattern ? f.fill.pattern : '');
    const ba = sel && sel.shapes.find((s) => s.border_art);
    setv('bordersize', ba ? fmtPt(ba.border_art.size) : '');
    $('bordersize').disabled = !ba || busy;
    syncArt();
    if ($('pattern').selectedIndex < 0) $('pattern').selectedIndex = 0;
    if ($('graddir').selectedIndex < 0) $('graddir').value = 'asis'; // (one from a file, in another direction)
    const second = grad ? grad.color2 : f && f.fill.pattern ? f.fill.back || '#ffffff' : null;
    if (isHex(second)) $('fill2').value = second;
    bare('fill2', inked.length && !second);
    const shd = lv.find((s) => s.shadow);
    bare('shadowcolor', lv.length && !shd);
    tog('shadowbtn', !!shd);
    if (shd && isHex(shd.shadow.color)) $('shadowcolor').value = shd.shadow.color;
    const linked = sel && sel.shapes.find((s) => s.link);
    $('linkbtn').classList.toggle('has', !!linked);
    $('linkopen').disabled = $('linkdel').disabled = !linked;
    {
      // the wrapping of the selection, when it's all the same
      const modes = sel ? [...new Set(sel.shapes.map((x) => wrapModeOf(sel.page, x)))] : [];
      for (const b of document.querySelectorAll('#wrappop [data-wrap]')) {
        const on = modes.length === 1 && modes[0] === b.dataset.wrap;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      }
      const sides = sel ? [...new Set(sel.shapes.map((x) => x.wrap_side || ''))] : [], round = modes.length > 0 && modes.every((m) => m === 'square' || m === 'tight');
      for (const b of document.querySelectorAll('#wrappop [data-side]')) {
        const on = round && sides.length === 1 && sides[0] === b.dataset.side;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      }
      const gaps = sel ? sel.shapes.map((x) => x.wrap_dist || [9, 0, 9, 0]) : [], beside = modes.some((m) => m !== 'topbottom') ? 0 : 1;
      setv('wrapgap', gaps.length && gaps.every((g) => Math.abs(g[beside] - gaps[0][beside]) < 0.05 && Math.abs(g[beside + 2] - gaps[0][beside]) < 0.05) ? fmtLen(gaps[0][beside]) : '');
      $('wrapgap').disabled = !modes.some((m) => m !== 'front' && m !== 'behind');
    }
    if ($('linkpop').hidden) setv('linkurl', linked && !isPageLink(linked.link) ? linked.link : '');
    const wa = sel && sel.shapes.length === 1 && sel.shape.wordart ? sel.shape : null;
    $('wagrp').hidden = !wa;
    if (wa) {
      const q = wa.wordart;
      setv('wafont', q.font);
      setv('wastyle', String(wa.shape_type));
      tog('wabold', q.bold);
      tog('waital', q.italic);
      $('waupright').setAttribute('aria-checked', String(!!q.vertical));
      setv('waspace', Math.round((q.spacing || 1) * 100));
      for (const b of document.querySelectorAll('[data-wasp]')) b.setAttribute('aria-checked', String(Math.abs((q.spacing || 1) - +b.dataset.wasp) < 0.005));
      // (letters down the page are spread out as it is; one line has none shorter than it)
      for (const b of document.querySelectorAll('[data-wasp], [data-waal], #waspace')) b.disabled = !!q.vertical;
      for (const b of document.querySelectorAll('[data-waal]')) b.setAttribute('aria-checked', String((q.align || '') === b.dataset.waal));
    }
    // picture adjustments
    // (of several: blank where they differ, 0.4.14)
    const pics = selPics(), ofPics = (f) => { const v = pics.map(f); return v.length && v.every((x) => x === v[0]) ? v[0] : ''; };
    setv('picbri', ofPics((p) => Math.round((p.brightness || 0) + (p.lum_bright || 0) * 200)));
    setv('piccon', ofPics((p) => Math.round((p.contrast || 0) + (p.lum_contrast > 0 ? (p.lum_contrast <= 1 ? p.lum_contrast - 1 : 1 - 1 / p.lum_contrast) * 100 : 0))));
    setv('pictransp', ofPics((p) => Math.round((p.transparency || 0) * 100)));
    tog('picmark', pics.length > 0 && pics.every((p) => p.transparency >= 0.5));
    if (pics.length) {
      const now = ofPics((p) => String(picShapeOf(p)));
      for (const b of document.querySelectorAll('#picshapepop [data-shape]')) b.setAttribute('aria-checked', String(b.dataset.shape === now));
      const bc = ofPics((p) => (p.line && isHex(p.line.color) ? p.line.color : ''));
      if (bc) $('pcbcolor').value = bc;
      bare('pcbcolor', pics.every((p) => !p.line));
      setv('pcbwidth', ofPics((p) => (p.line ? Math.round((p.line.width || 0) * 100) / 100 : '')));
      $('pcbdash').value = String(ofPics((p) => (p.line && p.line.dash) || 0));
      $('pcbnone').disabled = pics.every((p) => !p.line && !p.border_art);
    }
    syncTextLang(st, !!editing || !!textSel || (!!sel && targetOwners().length > 0));
    if (sel) {
      const lw = l ? l.line.width : 0;
      ownWidth($('linewidth'), lw);
      setv('linew', l ? fmtPt(lw) : '');
      const kind = l ? l.line.compound || 0 : -1;
      const several = lv.some((s) => OpenPub.canBeDouble(s));
      for (const b of document.querySelectorAll('#linepop [data-compound]')) {
        b.setAttribute('aria-checked', String(+b.dataset.compound === kind));
        b.disabled = !several && +b.dataset.compound > 0;
      }
      for (const end of ['start', 'end']) {
        const q = ln ? ln.line : {}, size = q[end + '_arrow_w'] == null ? 1 : q[end + '_arrow_w'];
        setv('tip' + end, String(q[end + '_arrow'] || 0));
        setv('tip' + end + 'size', String(size));
        $('tip' + end).disabled = !ln;
        $('tip' + end + 'size').disabled = !ln || !q[end + '_arrow'];
      }
      $('dash').value = String(l && l.line.dash ? l.line.dash : 0);
      if (!$('dash').value) $('dash').value = '0';
    }
    const one = single();
    tog('gkeep', keepsShape());
    if (one) {
      setv('gx', fmtLen(one.x));
      setv('gy', fmtLen(one.y));
      setv('gw', fmtLen(one.w));
      setv('gh', fmtLen(one.h));
      setv('grot', fmtPt(seenTurn(one)));
    } else if (sel) {
      const u = union(sel.shapes.map(aabb));
      setv('gx', fmtLen(u.x));
      setv('gy', fmtLen(u.y));
      const same = (key) => (sel.shapes.every((s) => Math.abs(s[key] - sel.shape[key]) < 0.05) ? fmtLen(sel.shape[key]) : '');
      setv('gw', same('w'));
      setv('gh', same('h'));
      setv('grot', fmtPt(seenTurn(sel.shape)));
    } else for (const id of ['gx', 'gy', 'gw', 'gh', 'grot']) setv(id, '');

    // text box
    const tb = lv.find((s) => s.text);
    const body = tb && tb.text;
    const m = body ? body.margins : null;
    setv('ml', m ? fmtLen(m[0]) : '');
    setv('mt', m ? fmtLen(m[1]) : '');
    setv('mr', m ? fmtLen(m[2]) : '');
    setv('mb', m ? fmtLen(m[3]) : '');
    tog('vt', body && (body.valign || 'top') === 'top');
    tog('vm', body && body.valign === 'middle');
    tog('vb', body && body.valign === 'bottom');
    tog('turntext', !!(body && body.rotate));
    setv('ncols', body ? Math.max(1, body.columns || 1) : '');
    setv('colother', body ? Math.max(1, body.columns || 1) : '');
    for (const b of document.querySelectorAll('#colpop [data-cols]')) b.setAttribute('aria-checked', String(!!body && +b.dataset.cols === Math.max(1, body.columns || 1)));
    setv('colgap', body ? fmtLen(body.column_gap || 0) : '');

    // table
    const rg = tableRange();
    const cell = rg && rangeCells(rg)[0];
    if (cell && cell.fill && isHex(cell.fill.color)) $('cellfill').value = cell.fill.color;
    const inside = cell ? rangeCells(rg) : [], va = inside.length && inside.every((c) => (c.valign || 'top') === (cell.valign || 'top')) ? cell.valign || 'top' : '';
    bare('cellfill', cell && inside.every((c) => !c.fill));
    tog('cellnofill', cell && inside.every((c) => !c.fill));
    tog('cvt', va === 'top');
    tog('cvm', va === 'middle');
    tog('cvb', va === 'bottom');
    if (rg) {
      // (the colours of the first row and of every other one are the table's own)
      for (const [id, r] of [['tblhead', 0], ['tblband', 2]]) { const c = cellAt(rg.shape.table, r, 0); if (c && c.fill && isHex(c.fill.color)) $(id).value = c.fill.color; }
    }
    // (the pen is that of the cell selected, until one is chosen for this table: 0.4.14)
    if (rg && penFor !== rg.shape.seq) {
      penFor = null;
      const bl = cell && cell.borders.find((x) => x);
      if (bl) {
        pen.color = isHex(bl.color) ? bl.color : pen.color;
        pen.width = bl.width || pen.width;
      }
    }
    $('bcolor').value = pen.color;
    ownWidth($('bwidth'), pen.width);
    if (rg) {
      const t = rg.shape.table, agree = (list) => (list.every((v) => Math.abs(v - list[0]) < 0.3) ? fmtLen(list[0]) : '');
      setv('rowh', agree(lineSizes('row')));
      setv('colw', agree(lineSizes('col')));
      const m0 = cell ? cell.margins : [], like = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.05), oneM = inside.length > 0 && inside.every((c) => like(c.margins, m0));
      for (const b of document.querySelectorAll('#cellmarpop [data-cmar]')) b.setAttribute('aria-checked', String(oneM && like(m0, CELL_MARGINS[b.dataset.cmar])));
      setv('cellmarown', oneM && like(m0, new Array(4).fill(m0[0])) ? fmtLen(m0[0]) : '');
      for (const b of document.querySelectorAll('#bsidepop [data-bside]')) {
        const s = sidesOf(t, rg, b.dataset.bside).filter(([c, n]) => !goesPast(rg, c, n));
        b.disabled = !s.length;
        b.setAttribute('aria-checked', String(s.length > 0 && s.every(([c, n]) => c.borders[n])));
      }
      const fc = inside.filter((c) => c.fill), g = fc[0] && fc[0].fill;
      const op = fc.map((c) => (c.fill.opacity == null ? 1 : c.fill.opacity));
      setv('celltransp', op.length && op.every((v) => v === op[0]) ? Math.round((1 - op[0]) * 100) : '');
      $('celltransp').disabled = !fc.length;
      const kinds = inside.map(({ fill: f }) => (!f || !f.color2 ? '' : f.radial ? 'middle' : String(f.angle || 0)));
      setv('cellgrad', kinds.every((v) => v === kinds[0]) ? kinds[0] || '' : 'asis');
      if ($('cellgrad').selectedIndex < 0) $('cellgrad').value = 'asis';
      if (g && isHex(g.color2)) $('cellfill2').value = g.color2;
      bare('cellfill2', !(g && g.color2));
    }

    // picture
    const frame = selFrame(), empty = !!frame && frame.image == null, group = !!sel && sel.shape.kind === 'group';
    $('replacelab').textContent = empty ? 'Add a picture…' : 'Change picture…';
    en(['replacepic', 'capbtn'], !!frame && !busy);
    en(['altbtn'], !!frame && !empty && !busy);
    en(['swappic'], !!swapPair() && !busy);
    en(['takepic'], !!frame && !empty && !busy);
    en(['picfill', 'picbri', 'piccon', 'pictransp', 'recbtn', 'picmark', 'picshape', 'picstyle', 'picborder'], pics.length > 0 && !busy);
    en(['picsmall'], !busy);
    en(['picreset'], !busy && pics.some((p) => p.brightness || p.contrast || p.lum_contrast || p.lum_bright || p.recolor || p.gray || p.transparency || picShapeOf(p) !== 1));
    en(['picfit'], fitable().length > 0 && !busy);
    const pic = cropPic();
    en(['resetcrop'], !!pic && !busy && !!pic.crop);
    syncCrop(); // (its group may just have been turned)
    const c = pic ? visCrop(pic) : null;
    ['crl', 'crt', 'crr', 'crb'].forEach((id, i) => setv(id, c ? Math.round(c[i] * 1000) / 10 : ''));
    $('crop').setAttribute('aria-pressed', String(cropMode));
    $('mastermode').setAttribute('aria-pressed', String(masterMode));
  }

  function en(ids, on) {
    for (const id of ids) {
      const e = $(id);
      if (!e) continue;
      e.disabled = !on;
      const l = e.closest('label');
      if (l) l.classList.toggle('disabled', !on);
    }
  }
  function updateButtons() {
    // (undone, deleted or no longer selected: the picture whose colour was to be chosen)
    if (tool && tool.kind === 'clear' && (!sel || sel.page !== tool.page || selAnyPicture() !== tool.shape)) cancelTool();
    drawObjects();
    const has = !!doc && !busy;
    const s = !!sel && !busy;
    const n = sel ? sel.shapes.length : 0;
    en(['save', 'addtext', 'h-addtext', 'h-addpic', 'h-addtable', 'h-shapes', 'addpic', 'addtable', 'addrect', 'addellipse', 'addline', 'addframe', 'addpage', 'inspage', 'inspagemenu', 'bgbtn', 'duppage', 'selall', 'mastermode', 'paste', 'pastemenu', 'findbtn', 'spellbtn', 'rv-spell', 'rv-check', 'rv-under', 'marks', 'vnormal', 'vmaster', 'vsingle', 'vtwo', 'vz100', 'vzpage', 'vzwidth', 'vzoom', 'sh-bounds', 'sh-guides', 'sh-rulers', 'sh-fields', 'sh-pages', 'sh-scratch', 'sh-objects', 'sh-marks', 'shapesbtn', 'partsbtn', 'calbtn', 'borderbtn', 'advbtn', 'pgsize', 'pgport', 'pgland', 'pgw', 'pgh', 'pgbg', 'pgborder', 'colschbtn', 'fontschbtn'], has);
    en(['delpage'], has && doc.pages.length > 1);
    if (!has) en(['pgbgnone'], false); else syncBackground();
    en(['pageup'], has && current > 0);
    en(['pagedown'], has && current < doc.pages.length - 1);
    en(['front', 'back', 'fwd', 'bwd', 'fwd1', 'bwd1', 'fwdmenu', 'bwdmenu', 'dup', 'del', 'cut', 'copy', 'h-align', 'h-rot', 'vzsel'], s);
    en(['group'], s && n > 1);
    en(['ungroup'], s && sel.shapes.some((x) => x.kind === 'group'));
    const text = !busy && (!!textSel || (s && targetOwners().length > 0)), art = s && lettering().length > 0;
    en(['font', 'bold', 'italic', 'casebtn'], text || art);
    en(['size', 'grow', 'shrink', 'underline', 'strike', 'super', 'sub', 'color', 'clearfmt', 'textfx', 'al', 'ac', 'ar', 'aj', 'bul', 'bulmenu', 'num', 'nummenu', 'indl', 'indr', 'spbtn', 'dropbtn', 'stylebtn'], text);
    const lv = sel ? leaves(sel.shapes).filter((x) => x.kind !== 'table') : [];
    en(['fill', 'nofill', 'texbtn'], s && lv.some((x) => x.kind !== 'line'));
    en(['graddir', 'fill2', 'pattern'], s && lv.some((x) => x.kind !== 'line' && (x.image == null || (x.fill && x.fill.image == null))));
    en(['transp'], s && lv.some((x) => x.fill));
    en(['linkbtn', 'wrapbtn', 'h-wrap'], s);
    // (not for a table: Publisher draws no shadow, soft edges or reflection on one)
    en(['shadowbtn', 'shadowcolor', 'fxbtn', 'p-fxbtn'], s && lv.length > 0);
    en(['addwa'], has);
    en(['linecolor', 'linewidth', 'dash', 'linemore'], s && lv.length > 0);
    en(['chshbtn'], s && reshapable().length > 0);
    en(['wabold', 'waital', 'waletters'], s && n === 1 && !!sel.shape.wordart);
    en(['arrows'], s && lv.some((x) => x.kind === 'line'));
    en(['borderart'], s && sel.shapes.some((x) => x.kind !== 'line' && x.kind !== 'group' && x.kind !== 'table'));
    en(['bordersize'], s && sel.shapes.some((x) => x.border_art));
    en(['gx', 'gy', 'grot', 'rotl', 'rotr', 'rot0'], s);
    en(['gw', 'gh'], s);
    en(['gkeep'], s && canKeep());
    en(['ml', 'mt', 'mr', 'mb', 'vt', 'vm', 'vb', 'turntext', 'ncols', 'colgap', 'colbtn'], s && lv.some((x) => x.text));
    en(['fitbox', 'fittext'], s && !busy && fitTargets().length > 0);
    en(['fitbtn'], s && !busy && hyphenTargets().length > 0);
    {
      const c = s && n === 1 ? chainOf(sel.shape) : null;
      const at = c ? c.findIndex((f) => f.shape === sel.shape) : -1;
      en(['linkbox'], s && !busy && !!linkSource());
      en(['contbtn'], s && !busy && !!c);
      $('contbtn').classList.toggle('on', (!!c && c.some((f) => f.shape.text.continued_on || f.shape.text.continued_from)));
      en(['unlinkbox', 'nextbox'], s && !busy && at >= 0 && at < c.length - 1);
      en(['prevbox'], s && !busy && at > 0);
    }
    en(['waedit'], s && n === 1 && !!sel.shape.wordart);
    const ts = selTable();
    const cs = !!ts && !!cellSel && cellSel.shape === ts;
    const cal = ts && !busy ? calendarHere() : null, hid = $('calgrp').hidden;
    $('calgrp').hidden = !cal;
    if (cal) {
      const y = cal.yearOnly;
      $('calprev').textContent = y ? '\u2039 Year before' : '\u2039 Month before';
      $('calnext').textContent = y ? 'Next year \u203a' : 'Next month \u203a';
    }
    if (hid !== $('calgrp').hidden) fitRibbon();
    en(['rowabove', 'rowbelow', 'colleft', 'colright', 'cellfill', 'cellnofill', 'celltexbtn', 'cvt', 'cvm', 'cvb', 'ball', 'bout', 'bnone', 'bdiag', 'bcolor', 'bwidth', 'bsides', 'shadebtn', 'cellmarbtn', 'rowh', 'colw', 'evenrows', 'evencols', 'tselbtn'], !!ts && !busy);
    en(['tselrow', 'tselcol'], cs);
    en(['bin'], !!ts && !busy && (cs ? rangeCells(cellSel) : ts.table.cells).length > 1);
    en(['delrows', 'delcols'], cs);
    en(['merge'], cs && rangeCells(cellSel).length > 1);
    en(['split'], cs && rangeCells(cellSel).some((c) => c.r1 > c.r0 || c.c1 > c.c0));
    syncCrop();
    $('undo').disabled = busy || !undoStack.length;
    $('redo').disabled = busy || !redoStack.length;
    syncMail();
    updateTabs();
  }

  // ---- ribbon tabs -------------------------------------------------------------------------

  const TABS = ['home', 'insert', 'page', 'mail', 'review', 'view', 'shape', 'textbox', 'table', 'picture'];
  let activeTab = 'home';
  function showTab(name) {
    if ($('t-' + name).hidden) name = 'home';
    if (name !== activeTab) closeFolds();
    activeTab = name;
    for (const t of TABS) {
      const on = t === name;
      const b = $('t-' + t);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      $('p-' + t).hidden = !on;
    }
    fitRibbon();
  }
  /** When a tab's groups don't fit on one row in this window, groups take the compact look (their
   * small buttons show just their pictures) one at a time from the right, as Office does, until
   * they fit - rather than a second row that pushes the page down. If that isn't enough (Shape
   * Format, or a small school screen), whole groups fold into one button that opens the group
   * below it, the least used first (data-fold, then from the right), as Office does too. */
  let fitQueued = false;
  function fitRibbon() {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(() => {
      fitQueued = false;
      const p = $('p-' + activeTab);
      if (!p || p.hidden) return;
      const gs = [...p.children].filter((g) => g.classList.contains('grp'));
      // (an opened group is measured shut; it stays open if it is still folded afterwards)
      const opened = gs.find((g) => g.classList.contains('open'));
      if (opened) opened.classList.remove('open');
      for (const g of gs) g.classList.remove('compact', 'folded');
      const shown = gs.filter((g) => g.offsetParent);
      const wraps = () => shown.some((g) => g.offsetTop > shown[0].offsetTop + 4);
      for (let i = shown.length - 1; i >= 0 && wraps(); i--) shown[i].classList.add('compact');
      // (a group of one button is folded last of all: that would only put a click in the way)
      const one = (g) => g.querySelectorAll(':scope > .gb button, :scope > .gb input, :scope > .gb select').length - g.querySelectorAll(':scope > .gb .pop :is(button, input, select)').length < 2;
      const rank = (g) => (one(g) ? 5000 : 0) + (g.dataset.fold ? +g.dataset.fold : 1000 + shown.length - shown.indexOf(g));
      const order = [...shown].sort((a, b) => rank(a) - rank(b));
      let n = 0;
      for (; n < order.length && wraps(); n++) foldGroup(order[n]);
      // (folding a wide group can leave room to open again more-used ones folded before it)
      for (let i = n - 2; i >= 0; i--) {
        order[i].classList.remove('folded');
        if (wraps()) order[i].classList.add('folded');
      }
      if (opened && opened.classList.contains('folded') && opened.offsetParent) opened.classList.add('open');
      else if (opened && opened.querySelector(':scope > .gfold')) opened.querySelector(':scope > .gfold').setAttribute('aria-expanded', 'false');
    });
  }
  /** A group shown as one button; clicking it opens the group's controls below it. */
  function foldGroup(g) {
    let b = g.querySelector(':scope > .gfold');
    if (!b) {
      const name = (g.querySelector(':scope > .gl') || {}).textContent || g.getAttribute('aria-label') || '';
      b = document.createElement('button');
      b.className = 'gfold big';
      b.setAttribute('aria-haspopup', 'true');
      b.setAttribute('aria-expanded', 'false');
      b.title = (g.getAttribute('aria-label') || name) + ': click for its buttons';
      // (its picture: the one named for the group, or else that of its first button)
      const own = g.querySelector(':scope > .gb svg.i use');
      const icon = g.dataset.icon ? '#i-' + g.dataset.icon : own ? own.getAttribute('href') : '';
      b.innerHTML = (icon ? `<svg class="i"><use href="${icon}"/></svg>` : '') + '<span class="two"></span><span class="caret">▾</span>';
      b.querySelector('.two').textContent = name;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = !g.classList.contains('open');
        closeMenus();
        if (!open) return;
        g.classList.add('open');
        b.setAttribute('aria-expanded', 'true');
        syncToolbar();
        // (kept inside the window)
        const body = g.querySelector(':scope > .gb');
        body.style.left = '';
        const r = body.getBoundingClientRect();
        if (r.right > innerWidth - 4) body.style.left = Math.max(-g.getBoundingClientRect().left + 4, innerWidth - 4 - r.right) + 'px';
      });
      g.prepend(b);
    }
    g.classList.add('folded');
  }
  function closeFolds(keep) {
    for (const g of document.querySelectorAll('.grp.open')) {
      if (keep && g.contains(keep)) continue;
      g.classList.remove('open');
      const b = g.querySelector(':scope > .gfold');
      if (b) b.setAttribute('aria-expanded', 'false');
    }
  }
  /** Opens a ribbon button's menu from elsewhere (the right-click menu), once that click is over;
   * on a narrow window the button may be in a folded group, which is opened first. */
  function openRibbonMenu(tab, id) {
    showTab(tab);
    // (once the ribbon has been fitted, or a group could fold over the menu just opened: 0.4.13)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const g = $(id).closest('.grp');
      if (g && g.classList.contains('folded') && !g.classList.contains('open')) { const f = g.querySelector(':scope > .gfold'); if (f) f.click(); }
      $(id).click();
      // (and the keyboard is in it: the arrow keys would move the object instead)
      const m = $($(id).getAttribute('aria-controls')), first = m && !m.hidden && [...m.querySelectorAll('button, select, input')].find((x) => !x.disabled && x.offsetParent);
      if (first) first.focus({ preventScroll: true });
    }));
  }
  window.addEventListener('resize', fitRibbon);
  function updateTabs() {
    const lv = sel ? leaves(sel.shapes) : [];
    $('t-shape').hidden = !sel;
    $('t-textbox').hidden = !lv.some((x) => x.text && x.kind !== 'table');
    $('t-table').hidden = !selTable();
    $('t-picture').hidden = !selFrame() && !swapPair() && !selPics().length;
    if ($('t-' + activeTab).hidden) showTab('home');
  }
  for (const t of TABS) $('t-' + t).addEventListener('click', () => showTab(t));
  document.querySelector('.tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || !e.target.matches('[role=tab]')) return;
    const vis = TABS.filter((t) => !$('t-' + t).hidden);
    let i = vis.indexOf(activeTab);
    if (e.key === 'ArrowLeft') i = (i - 1 + vis.length) % vis.length;
    else if (e.key === 'ArrowRight') i = (i + 1) % vis.length;
    else if (e.key === 'Home') i = 0;
    else i = vis.length - 1;
    e.preventDefault();
    showTab(vis[i]);
    $('t-' + vis[i]).focus();
  });

  document.addEventListener('selectionchange', () => {
    if (!editing) return;
    dropNext();
    captureSelection();
    syncToolbar();
  });

  // ---- shape commands ----------------------------------------------------------------------

  /** Changes every selected shape (members of groups, not tables) with fn. */
  function editShapes(fn, top) {
    if (!sel) return;
    commitEdit();
    pushUndo(sel.page);
    for (const s of top ? sel.shapes : leaves(sel.shapes)) if (top || s.kind !== 'table') fn(s);
    rerender(sel.page);
    syncToolbar();
  }

  function insertShapes(page, list) {
    const shapes = doc.pages[page].shapes;
    for (const c of list) {
      if (masterMode) c.from_master = true;
      else delete c.from_master;
      delete c.locked; // (a copy can be moved to its place)
    }
    if (masterMode) {
      // master items sit under the page's own items
      let j = 0;
      shapes.forEach((s, i) => { if (s.from_master) j = i + 1; });
      shapes.splice(j, 0, ...list);
    } else shapes.push(...list);
  }

  /** Home > Delete: what is selected - words, cells or objects - as the Delete key does it (0.4.12:
   * with words selected the whole box went). */
  function deleteButton() {
    if (waEdit) {
      const ta = waEdit.ta, from = ta.selectionStart, to = ta.selectionEnd;
      if (to - from === ta.value.length) { endWordArt(); removeSelected(); }
      else if (from !== to) { ta.setRangeText('', from, to, 'end'); ta.dispatchEvent(new Event('input')); }
      else showNotes(['Select the letters to delete first. To delete the WordArt, press Esc and then Delete.'], 6000);
      return;
    }
    if (!editing) resumeTyping();
    if (editing) {
      const c = caretNow();
      if (c && (c.a.p !== c.b.p || c.a.o !== c.b.o)) deletePiece();
      else showNotes([`Select the words to delete first. To delete the whole ${editing.shape.kind === 'table' ? 'table, press Esc twice' : 'box, press Esc'} and then Delete.`], 6000);
      return;
    }
    if (cellsHere()) clearCells(); else removeSelected();
  }
  /** The cells selected in the one table that is, if any are. */
  const cellsHere = () => (cellSel && sel && single() === cellSel.shape ? cellSel : null);
  function removeSelected() {
    if (!sel || lockedSel()) return;
    commitEdit();
    const page = sel.page;
    pushUndo(page);
    const list = doc.pages[page].shapes;
    for (const sh of sel.shapes) {
      const i = list.indexOf(sh);
      if (i >= 0) list.splice(i, 1);
      fixWraps(page, sh, 0, 0, true);
    }
    sel = null;
    textSel = null;
    cellSel = null;
    cropMode = false;
    hideSel();
    rerender(page);
    updateButtons();
    syncToolbar();
  }

  function reseq(shape) {
    shape.seq = nextSeq++;
    delete shape.home;
    delete shape.ref;
    for (const c of shape.children || []) reseq(c);
  }

  /** Copies of the selected objects, a little down and to the right (or `by` points away). */
  function duplicate(by) {
    if (!sel) return;
    const [ox, oy] = Array.isArray(by) ? by : [12, 12];
    commitEdit();
    const page = sel.page;
    pushUndo(page);
    const origs = selOrdered();
    const copies = origs.map((s) => {
      const c = clone(s);
      reseq(c);
      shift(c, ox, oy);
      return c;
    });
    unlinkCopies(origs, copies, page);
    insertShapes(page, copies);
    sel = { page, shape: copies[copies.length - 1], shapes: copies };
    textSel = null;
    cellSel = null;
    rerender(page);
    updateButtons();
    syncToolbar();
  }

  function reorder(front) {
    if (!sel) return;
    commitEdit();
    const page = sel.page;
    pushUndo(page);
    stackSel(front);
    rerender(page);
  }
  /** The selected objects one step forward or backward: past the next object that they overlap
   * (so that something is seen to happen), or one place when they overlap nothing that way.
   * Says whether they moved. */
  function stepStack(up) {
    if (!sel) return false;
    commitEdit();
    const past = stepPast(up);
    if (!past) return false;
    const page = sel.page, list = doc.pages[page].shapes, items = selOrdered();
    pushUndo(page);
    for (const s of items) list.splice(list.indexOf(s), 1);
    list.splice(list.indexOf(past) + (up ? 1 : 0), 0, ...items);
    rerender(page);
    return true;
  }
  /** The object the selected ones would go past, or null when they are in front (or at the back) already. */
  function stepPast(up) {
    if (!sel || !doc.pages[sel.page]) return null;
    const list = doc.pages[sel.page].shapes;
    const items = selOrdered();
    const mine = new Set(items);
    const at = items.map((s) => list.indexOf(s));
    const others = [];
    for (let i = up ? Math.max(...at) + 1 : Math.min(...at) - 1; i >= 0 && i < list.length; i += up ? 1 : -1) {
      if (!mine.has(list[i]) && inMode(list[i])) others.push(list[i]);
    }
    if (!others.length) return null;
    const b = union(items.map(aabb));
    const touches = (o) => { const q = aabb(o); return q.x < b.x + b.w && q.x + q.w > b.x && q.y < b.y + b.h && q.y + q.h > b.y; };
    return others.find(touches) || others[0];
  }
  /** The selected objects to the front or the back of their page (no undo step, no redraw). */
  function stackSel(front) {
    const page = sel.page;
    const list = doc.pages[page].shapes;
    const items = selOrdered();
    for (const s of items) list.splice(list.indexOf(s), 1);
    let j = 0;
    if (masterMode) {
      // master items stay under the page's own items
      if (front) list.forEach((s, i) => { if (s.from_master) j = i + 1; });
    } else if (front) j = list.length;
    else {
      j = 0;
      while (j < list.length && list[j].from_master) j++;
    }
    list.splice(j, 0, ...items);
  }

  // ---- wrapping text around objects ------------------------------------------------------------
  // Text in a box flows around the objects above it (the model's `wrap`: square, tight,
  // topbottom, none). Publisher's "in front of text" and "behind text" both don't push text
  // away; they differ in whether the object is above or below the text.
  const WRAP_MODES = ['square', 'tight', 'topbottom', 'front', 'behind'];
  /** How text wraps around a shape on page `page`, as the menu names it. */
  function wrapModeOf(page, s) {
    const w = s.wrap || 'square';
    if (w === 'through') return 'tight';
    if (w !== 'none') return w;
    // behind: below every text box it overlaps
    const list = doc.pages[page].shapes, at = list.indexOf(s);
    const b = aabb(s);
    const over = list.filter((o) => o !== s && o.text && !o.wordart && o.kind !== 'table' && aabbOverlap(b, aabb(o)));
    return over.length && over.every((o) => list.indexOf(o) > at) ? 'behind' : 'front';
  }
  const aabbOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const isWords = (o) => o.text && !o.wordart && o.kind !== 'table';
  /** The text boxes on page `page` that `s` lies over or under. */
  const wordsAt = (page, s) => doc.pages[page].shapes.filter((o) => o !== s && !o.hidden && isWords(o) && !!o.from_master === !!s.from_master && aabbOverlap(aabb(s), aabb(o)));
  /** What is selected and lies under all the text boxes it meets, whatever its wrapping says. */
  const behindText = (page) => {
    const all = doc.pages[page].shapes;
    return sel.shapes.filter((s) => { const o = wordsAt(page, s); return o.length && o.every((x) => all.indexOf(x) > all.indexOf(s)); });
  };
  /** Whether `s` covers all the words of the text box `f`: they can't go round it (as computeWraps
   * in render.js has it, WordArt wrapped tightly included). */
  const coversWords = (s, f) => {
    const b = aabb(s), c = s.wordart && ['tight', 'through'].includes(s.wrap) ? b.h * 0.2 : 0;
    return OpenPub.coversFrame(f, [b.x, b.y + c, b.x + b.w, b.y + b.h - c], OpenPub.keptFrom(s));
  };
  /** Words only go round what lies above them: each of `list` goes just above the text boxes it
   * was behind, and they keep their order (0.4.13). What lies on it goes with it (a caption, a logo). It
   * doesn't pass only text boxes all of whose words it covers: they could not be read any more. */
  function overText(page, list) {
    const all = doc.pages[page].shapes, at = (s) => all.indexOf(s), moved = [];
    for (const s of all.filter((x) => list.includes(x))) {
      const met = wordsAt(page, s).filter((x) => !list.includes(x)), covered = met.filter((x) => coversWords(s, x));
      let top = met.filter((x) => !covered.includes(x)).sort((x, y) => at(y) - at(x))[0];
      if (!top || at(top) < at(s)) continue;
      for (const m of moved) if (at(m) > at(top) && aabbOverlap(aabb(m), aabb(s))) top = m;
      const on = all.slice(at(s) + 1, at(top)).filter((o) => !list.includes(o) && !moved.includes(o) && !!o.from_master === !!s.from_master && aabbOverlap(aabb(o), aabb(s)) && (!isWords(o) || covered.includes(o)));
      for (const o of [s, ...on]) all.splice(at(o), 1);
      all.splice(at(top) + 1, 0, s, ...on);
      moved.push(s, ...on);
    }
  }
  /** Says why nothing happens when words are to go round something that covers all of them. */
  function tellCovered(page) {
    const all = doc.pages[page].shapes;
    const stuck = (s) => {
      if (s.wrap === 'none') return false;
      const met = wordsAt(page, s), covered = met.filter((x) => coversWords(s, x));
      return covered.length && !met.some((x) => !covered.includes(x) && all.indexOf(x) < all.indexOf(s));
    };
    if (sel.shapes.some(stuck)) showNotes(['There is no room for the words to go round this: it covers the whole text box. Make it smaller first.'], 6000);
  }
  /** A Publisher file says for each text box which objects its words go round (`wrap_with`): those
   * of `list` are among them from now on (0.4.13). */
  function letWrap(page, list) {
    for (const s of list) {
      if (!(s.seq < 1000000) || s.wrap === 'none') continue;
      for (const f of doc.pages[page].shapes) {
        const names = f !== s && !!f.from_master === !!s.from_master && f.text && f.text.wrap_with;
        if (Array.isArray(names) && !names.includes(s.seq)) names.push(s.seq);
      }
    }
  }
  function setWrap(mode) {
    if (!sel || !WRAP_MODES.includes(mode)) return;
    commitEdit();
    const page = sel.page, plain = mode === 'front' || mode === 'behind', under = plain ? [] : behindText(page);
    pushUndo(page);
    for (const s of sel.shapes) s.wrap = plain ? 'none' : mode;
    // (in front: above the text; behind: under it)
    if (plain) stackSel(mode === 'front');
    overText(page, under);
    letWrap(page, sel.shapes);
    rerender(page);
    showSel();
    syncToolbar();
    tellCovered(page);
  }

  /** Which side of the object the words go: '' both, left, right, largest (0.4.13). */
  function setWrapSide(side) {
    if (!sel) return;
    commitEdit();
    const page = sel.page, under = behindText(page);
    pushUndo(page);
    for (const s of sel.shapes) {
      if (side) s.wrap_side = side; else delete s.wrap_side;
      // (chosen for something the words don't go round: they go round it from now on)
      if (['none', 'topbottom'].includes(s.wrap)) s.wrap = 'square';
    }
    overText(page, under);
    letWrap(page, sel.shapes);
    rerender(page);
    showSel();
    syncToolbar();
    tellCovered(page);
  }
  function setWrapGap(v) {
    if (!sel || v == null || !(v >= 0)) { syncToolbar(); return; }
    v = Math.min(v, 144);
    const page = sel.page, named = (s) => doc.pages[page].shapes.some((f) => f.text && (f.text.wrap_with || []).includes(s.seq));
    editShapes((s) => { s.wrap_dist = [v, v, v, v]; if (!named(s)) letWrap(page, [s]); }, true);
    showSel();
  }

  function groupSel() {
    if (!sel || sel.shapes.length < 2 || lockedSel()) return;
    commitEdit();
    const page = sel.page, list = doc.pages[page].shapes;
    pushUndo(page);
    const kids = selOrdered();
    const at = list.indexOf(kids[kids.length - 1]) - (kids.length - 1);
    for (const s of kids) list.splice(list.indexOf(s), 1);
    const u = union(kids.map(aabb));
    const g = { seq: nextSeq++, kind: 'group', shape_type: 0, x: u.x, y: u.y, w: u.w, h: u.h, children: kids };
    if (masterMode) g.from_master = true;
    list.splice(Math.max(0, at), 0, g);
    sel = { page, shape: g, shapes: [g] };
    textSel = null;
    cellSel = null;
    rerender(page);
    updateButtons();
    syncToolbar();
  }

  /** Bakes a group's rotation and flips into its members before they are let go. */
  function ungroupTransform(g) {
    const r = g.rotation || 0, fh = !!g.flip_h, fv = !!g.flip_v;
    if (!r && !fh && !fv) return;
    const gx = g.x + g.w / 2, gy = g.y + g.h / 2, a = rad(r);
    for (const c of g.children || []) {
      let dx = c.x + c.w / 2 - gx, dy = c.y + c.h / 2 - gy;
      if (fh) dx = -dx;
      if (fv) dy = -dy;
      const nx = gx + dx * Math.cos(a) - dy * Math.sin(a), ny = gy + dx * Math.sin(a) + dy * Math.cos(a);
      shift(c, nx - (c.x + c.w / 2), ny - (c.y + c.h / 2));
      const seen = seenTurn(c);
      if (fh) c.flip_h = !c.flip_h;
      if (fv) c.flip_v = !c.flip_v;
      if (!c.flip_h) delete c.flip_h;
      if (!c.flip_v) delete c.flip_v;
      setSeenTurn(c, fh !== fv ? r - seen : r + seen);
    }
  }
  function ungroupSel() {
    if (!sel) return;
    const groups = sel.shapes.filter((s) => s.kind === 'group');
    if (!groups.length) return;
    commitEdit();
    const page = sel.page, list = doc.pages[page].shapes;
    pushUndo(page);
    const out = sel.shapes.filter((s) => s.kind !== 'group');
    for (const g of groups) {
      ungroupTransform(g);
      const kids = g.children || [];
      for (const c of kids) { if (g.from_master) c.from_master = true; else delete c.from_master; }
      list.splice(list.indexOf(g), 1, ...kids);
      out.push(...kids);
    }
    sel = out.length ? { page, shape: out[out.length - 1], shapes: out } : null;
    cropMode = false;
    textSel = null;
    cellSel = null;
    rerender(page);
    updateButtons();
    syncToolbar();
  }

  let nudged = null; // the step the arrow key being held down made
  function nudge(dx, dy, held) {
    if (!sel || lockedSel(held)) return;
    commitEdit();
    const top = undoStack[undoStack.length - 1], on = held && nudged && nudged.step === top && !(top.more && !isPark(sel.page)) && nudged.page === sel.page && nudged.shapes === sel.shapes;
    pushUndo(sel.page);
    if (on) { undoStack.pop(); if (undoStack[undoStack.length - 1] !== top) undoStack.push(top); } // (a key held down is one step, 0.4.12)
    for (const sh of sel.shapes) {
      shift(sh, dx, dy);
      fixWraps(sel.page, sh, dx, dy, false);
    }
    rerender(sel.page);
    settlePlace();
    nudged = sel && { step: undoStack[undoStack.length - 1], page: sel.page, shapes: sel.shapes };
    syncToolbar();
  }
  /** What was moved off the page altogether by the arrow keys or a typed position goes to the grey
   * beside it, where it can be seen; and back. (One step to undo, with the move itself.) */
  function settlePlace() {
    if (!sel || masterMode || !undoStack.length) return;
    const page = sel.page, u = union(sel.shapes.map(aabb)), W = doc.width, H = doc.height;
    // (a line along the very edge of the page is on it; what comes from the grey has to reach over)
    const t = isPark(page) ? 0 : 0.5, off = u.x + u.w <= -t || u.x >= W + t || u.y + u.h <= -t || u.y >= H + t;
    if (off === isPark(page)) { if (off) placeParks(); return; }
    const was = undoStack[undoStack.length - 1];
    if (was.all || was.more || was.page !== page) return;
    // (of two pages side by side, the one next to the grey it goes to or comes from)
    const row = rowOf(off ? page : current), left = off ? u.x + u.w / 2 < W / 2 : page === PARK_L, side = left ? row[0] : row[row.length - 1];
    carryToPage(off ? (left ? PARK_L : PARK_R) : side, [0, 0], false, off ? side : undefined);
    // (the step just made has both pages as they were after the move: its own page is the one of before)
    const step = undoStack.pop();
    step.json = was.json;
    undoStack[undoStack.length - 1] = step;
  }

  /** Whether a typed width changes the height with it: for a picture, as in Publisher, unless the
   * button beside the boxes says otherwise for what is selected (0.4.12). */
  let keepShape = null;
  const canKeep = () => !!sel && sel.shapes.some((s) => s.w > 0 && s.h > 0);
  // (one picture among them keeps the shape of them all, as when a corner is dragged)
  const keepsShape = () => canKeep() && (keepShape == null ? sel.shapes.some((s) => !!picIn(s)) : keepShape);
  /** Exact position / size from the ribbon (points). */
  function setGeom(key, v) {
    if (!sel || v == null || !isFinite(v)) return;
    if (lockedSel()) { syncToolbar(); return; }
    v = Math.max(-14400, Math.min(14400, v)); // (200 inches either way)
    commitEdit();
    const page = sel.page, keep = keepsShape();
    pushUndo(page);
    if (key === 'x' || key === 'y') {
      const u = sel.shapes.length > 1 ? union(sel.shapes.map(aabb)) : sel.shape;
      for (const s of sel.shapes) shift(s, key === 'x' ? v - u.x : 0, key === 'y' ? v - u.y : 0);
    } else for (const sh of sel.shapes) {
      // (several: each gets this width or height, and stays where it is, 0.4.13)
      const to = Math.max(sh.kind === 'line' ? 0 : 1, v), o = { x: sh.x, y: sh.y, w: sh.w, h: sh.h };
      let nw = key === 'w' ? to : o.w, nh = key === 'h' ? to : o.h;
      if (o.w > 0 && o.h > 0 && keep) { if (key === 'w') nh = o.h * to / o.w; else nw = o.w * to / o.h; }
      setFrame(sh, reframe(o, [0, 0, nw - o.w, nh - o.h], seenTurn(sh)));
    }
    rerender(page);
    settlePlace();
    syncToolbar();
  }
  function setRotation(v) {
    if (v == null || !isFinite(v)) return;
    if (lockedSel()) { syncToolbar(); return; }
    editShapes((s) => setSeenTurn(s, v), true);
  }
  function rotateBy(d) {
    if (lockedSel()) return;
    editShapes((s) => setSeenTurn(s, seenTurn(s) + d), true);
  }
  /** Fill `was` in another colour: how see-through it is, its blend and its pattern stay. */
  function recoloured(was, color) {
    const old = was && was.image == null ? was : null, f = { color, opacity: old && old.opacity != null ? old.opacity : 1 };
    if (old && old.color2) for (const key of ['color2', 'angle', 'blend', 'radial', 'rect', 'shaped']) if (old[key]) f[key] = clone(old[key]); // (its direction stays)
    if (old && old.pattern) { f.pattern = old.pattern; f.back = old.back || '#ffffff'; }
    return f;
  }
  function setFill(color) {
    editShapes((s) => {
      if (s.kind === 'line') return;
      if (color) s.fill = recoloured(s.fill, color); else delete s.fill;
    });
  }
  function setTransparency(pct) {
    if (!isFinite(pct)) return;
    pct = Math.max(0, Math.min(100, pct));
    editShapes((s) => { if (s.fill) s.fill.opacity = Math.round((1 - pct / 100) * 1000) / 1000; });
  }
  function setLine(change) {
    editShapes((s) => {
      if ('width' in change && !change.width) { delete s.line; return; }
      if (change.compound && !OpenPub.canBeDouble(s)) return; // (a bent line, or letters)
      s.line = Object.assign({ color: '#000000', width: 0.75 }, s.line, change);
      if (!s.line.dash) delete s.line.dash;
      if (!s.line.compound) delete s.line.compound;
      // (two or three lines in one need room to be seen)
      else if ('compound' in change && s.line.width < 3) s.line.width = change.compound === 1 ? 3 : 4.5;
    });
  }

  // ---- text boxes ----------------------------------------------------------------------------

  function editBodies(fn) {
    if (!sel) return;
    commitEdit();
    pushUndo(sel.page);
    for (const s of leaves(sel.shapes)) if (s.text && s.kind !== 'table') fn(s.text);
    rerender(sel.page);
    syncToolbar();
  }
  function setMargin(i, v) {
    if (v == null || !(v >= 0)) return;
    v = Math.min(v, 720);
    editBodies((b) => { b.margins = (b.margins || [0, 0, 0, 0]).slice(); b.margins[i] = v; });
  }
  const setVAlign = (v) => editBodies((b) => { b.valign = v; });
  function setColumns(n) {
    if (!isFinite(n)) return;
    n = Math.max(1, Math.min(9, Math.round(n)));
    editBodies((b) => {
      b.columns = n;
      if (n > 1 && !(b.column_gap > 0)) b.column_gap = 0.5 * CM;
    });
  }
  function setColumnGap(v) {
    if (v == null || !(v >= 0)) return;
    v = Math.min(v, 720);
    editBodies((b) => { b.column_gap = v; });
  }

  // ---- tables ------------------------------------------------------------------------------

  function cellAt(t, r, c) {
    return t.cells.find((x) => x.r0 <= r && x.r1 >= r && x.c0 <= c && x.c1 >= c) || null;
  }
  /** Grows a range of the grid until no merged cell sticks out of it. */
  function normRange(t, g) {
    g = { r0: g.r0, r1: g.r1, c0: g.c0, c1: g.c1 };
    for (let changed = true; changed;) {
      changed = false;
      for (const c of t.cells) {
        if (c.r1 < g.r0 || c.r0 > g.r1 || c.c1 < g.c0 || c.c0 > g.c1) continue;
        if (c.r0 < g.r0) { g.r0 = c.r0; changed = true; }
        if (c.r1 > g.r1) { g.r1 = c.r1; changed = true; }
        if (c.c0 < g.c0) { g.c0 = c.c0; changed = true; }
        if (c.c1 > g.c1) { g.c1 = c.c1; changed = true; }
      }
    }
    return g;
  }
  function rangeCells(rg) {
    return rg.shape.table.cells.filter((c) => c.r0 >= rg.r0 && c.r1 <= rg.r1 && c.c0 >= rg.c0 && c.c1 <= rg.c1);
  }
  /** The selected cells of the selected table, or all of it. */
  function tableRange() {
    const sh = selTable();
    if (!sh) return null;
    if (cellSel && cellSel.shape === sh) return cellSel;
    return { page: sel.page, shape: sh, r0: 0, r1: sh.table.rows.length - 1, c0: 0, c1: sh.table.cols.length - 1 };
  }
  function setCells(page, sh, cell) {
    const a = { r0: cell.r0, r1: cell.r1, c0: cell.c0, c1: cell.c1 };
    cellSel = Object.assign({ page, shape: sh, anchor: a }, normRange(sh.table, a));
    textSel = null;
    showSel();
    updateButtons();
    syncToolbar();
  }
  function extendCells(cell) {
    if (!cellSel) return;
    const a = cellSel.anchor;
    Object.assign(cellSel, normRange(cellSel.shape.table, { r0: Math.min(a.r0, cell.r0), r1: Math.max(a.r1, cell.r1), c0: Math.min(a.c0, cell.c0), c1: Math.max(a.c1, cell.c1) }));
    showSel();
    updateButtons();
    syncToolbar();
  }
  /** Selects cells by grid position (r0..r1, c0..c1), as dragging over them would. */
  function selectCells(r0, c0, r1, c1) {
    const sh = selTable();
    if (!sh) return;
    const t = sh.table;
    const a = cellAt(t, r0, c0);
    if (!a) return;
    setCells(sel.page, sh, a);
    const b = cellAt(t, r1 == null ? r0 : r1, c1 == null ? c0 : c1);
    if (b && b !== a) extendCells(b);
  }
  function moveCellSel(dr, dc, extend) {
    const t = cellSel.shape.table;
    const r = Math.max(0, Math.min(t.rows.length - 1, dr > 0 ? cellSel.r1 + 1 : dr < 0 ? cellSel.r0 - 1 : cellSel.r0));
    const c = Math.max(0, Math.min(t.cols.length - 1, dc > 0 ? cellSel.c1 + 1 : dc < 0 ? cellSel.c0 - 1 : cellSel.c0));
    const cell = cellAt(t, r, c);
    if (!cell) return;
    if (extend) extendCells(cell); else setCells(cellSel.page, cellSel.shape, cell);
  }
  function colEdges(t) {
    const xs = [0];
    for (const w of t.cols) xs.push(xs[xs.length - 1] + w);
    return xs;
  }
  /** Bottom edges of the rows as laid out (rows grow to fit their text). */
  function rowEdges(page, sh) {
    const t = sh.table;
    const el = shapeEl(page, sh);
    const tb = el && el.querySelector('table');
    const ys = [0];
    if (tb && tb.rows.length === t.rows.length) for (const tr of tb.rows) ys.push((tr.offsetTop + tr.offsetHeight) * 0.75);
    else for (const h of t.rows) ys.push(ys[ys.length - 1] + h);
    return ys;
  }
  /** The grid line of a table near a point (in the table's own axes), if any. */
  function gridHit(page, sh, p) {
    const t = sh.table, tol = 4 / k();
    const xs = colEdges(t), ys = rowEdges(page, sh);
    const W = xs[xs.length - 1], H = ys[ys.length - 1];
    let best = null, bd = tol;
    if (p.y >= -tol && p.y <= H + tol) {
      for (let i = 1; i < xs.length; i++) {
        const d = Math.abs(p.x - xs[i]);
        if (d < bd) { bd = d; best = { axis: 'col', i: i - 1, pos: xs[i], size: t.cols[i - 1] }; }
      }
    }
    if (p.x >= -tol && p.x <= W + tol) {
      for (let i = 1; i < ys.length; i++) {
        const d = Math.abs(p.y - ys[i]);
        if (d < bd) { bd = d; best = { axis: 'row', i: i - 1, pos: ys[i], size: ys[i] - ys[i - 1] }; }
      }
    }
    return best;
  }
  function fitTable(sh) {
    const o = { x: sh.x, y: sh.y, w: sh.w, h: sh.h }, turn = seenTurn(sh);
    sh.w = sh.table.cols.reduce((a, b) => a + b, 0);
    sh.h = sh.table.rows.reduce((a, b) => a + b, 0);
    // (a turned one keeps its top left corner where it is, 0.4.14)
    if (turn) Object.assign(sh, reframe(o, [0, 0, sh.w - o.w, sh.h - o.h], turn));
  }
  function emptyPara(p) {
    const q = clone(p || DEFAULT_PARA);
    const r = ((p && p.runs) || []).find((x) => !x.object) || DEFAULT_RUN;
    const run = cleanRun(Object.assign({}, r, { text: '' }));
    delete run.field;
    q.runs = [run];
    if (q.bullet) delete q.bullet.start;
    return q;
  }
  const cloneLine = (b) => (b ? Object.assign({}, b) : null);
  function blankCell(ref, area) {
    const c = Object.assign({}, area, {
      margins: ref ? ref.margins.slice() : [5.4, 2.88, 5.4, 2.88],
      valign: ref ? ref.valign || 'top' : 'top',
      borders: ref ? ref.borders.map(cloneLine) : [null, null, null, null],
      paras: [emptyPara(ref && ref.paras[0])],
    });
    if (ref && ref.fill) c.fill = Object.assign({}, ref.fill);
    return c;
  }
  /** Grid positions no cell covers get an empty cell. */
  function fillHoles(t) {
    const tpl = t.cells[0] || null;
    for (let r = 0; r < t.rows.length; r++) {
      for (let c = 0; c < t.cols.length; c++) {
        if (!cellAt(t, r, c)) t.cells.push(blankCell(tpl, { r0: r, r1: r, c0: c, c1: c }));
      }
    }
  }
  /** Changes the selected table's structure or cells: fn(table, range). */
  function tableEdit(fn) {
    const sh = selTable();
    if (!sh) return;
    commitEdit();
    const page = sel.page;
    const rg = tableRange();
    pushUndo(page);
    fn(sh.table, rg, sh);
    fitTable(sh);
    rerender(page);
    updateButtons();
    syncToolbar();
  }
  function moveSel(dr, dc) {
    if (!cellSel) return;
    for (const o of [cellSel, cellSel.anchor]) { o.r0 += dr; o.r1 += dr; o.c0 += dc; o.c1 += dc; }
  }
  function insertRows(below) {
    tableEdit((t, rg) => {
      const n = cellSel ? rg.r1 - rg.r0 + 1 : 1; // (as many as are selected; one for a whole table)
      const at = below ? rg.r1 + 1 : rg.r0;
      const ref = below ? rg.r1 : rg.r0;
      const refCells = t.cells.filter((c) => c.r0 <= ref && c.r1 >= ref).sort((a, b) => a.c0 - b.c0);
      t.rows.splice(at, 0, ...new Array(n).fill(t.rows[ref]));
      for (const c of t.cells) {
        if (c.r0 >= at) { c.r0 += n; c.r1 += n; } else if (c.r1 >= at) c.r1 += n;
      }
      for (let r = at; r < at + n; r++) {
        for (const rc of refCells) {
          if (rc.r0 <= r && rc.r1 >= r) continue; // a merged cell now runs through the new row
          t.cells.push(blankCell(rc, { r0: r, r1: r, c0: rc.c0, c1: rc.c1 }));
        }
      }
      fillHoles(t);
      if (!below && cellSel) moveSel(n, 0);
    });
  }
  function insertCols(right) {
    tableEdit((t, rg) => {
      const n = cellSel ? rg.c1 - rg.c0 + 1 : 1;
      const at = right ? rg.c1 + 1 : rg.c0;
      const ref = right ? rg.c1 : rg.c0;
      const refCells = t.cells.filter((c) => c.c0 <= ref && c.c1 >= ref).sort((a, b) => a.r0 - b.r0);
      t.cols.splice(at, 0, ...new Array(n).fill(t.cols[ref]));
      for (const c of t.cells) {
        if (c.c0 >= at) { c.c0 += n; c.c1 += n; } else if (c.c1 >= at) c.c1 += n;
      }
      for (let k2 = at; k2 < at + n; k2++) {
        for (const rc of refCells) {
          if (rc.c0 <= k2 && rc.c1 >= k2) continue;
          t.cells.push(blankCell(rc, { r0: rc.r0, r1: rc.r1, c0: k2, c1: k2 }));
        }
      }
      fillHoles(t);
      if (!right && cellSel) moveSel(0, n);
    });
  }
  /** After rows or columns went: the cell now in their place is the one selected. */
  function markCell(t, r, c) {
    const x = cellAt(t, Math.min(r, t.rows.length - 1), Math.min(c, t.cols.length - 1));
    if (!x) { cellSel = null; return; }
    const a = { r0: x.r0, r1: x.r1, c0: x.c0, c1: x.c1 };
    cellSel = Object.assign({ page: sel.page, shape: sel.shape, anchor: a }, normRange(t, a));
  }
  function deleteRows() {
    const sh = selTable();
    if (!sh || !cellSel || cellSel.shape !== sh) return;
    const rg = cellSel;
    if (rg.r0 === 0 && rg.r1 >= sh.table.rows.length - 1) { cellSel = null; removeSelected(); return; }
    tableEdit((t) => {
      const a = rg.r0, b = rg.r1, n = b - a + 1;
      t.cells = t.cells.filter((c) => !(c.r0 >= a && c.r1 <= b));
      for (const c of t.cells) {
        const r0 = c.r0 < a ? c.r0 : c.r0 > b ? c.r0 - n : a;
        const r1 = c.r1 > b ? c.r1 - n : c.r1 >= a ? a - 1 : c.r1;
        c.r0 = r0;
        c.r1 = r1;
      }
      t.rows.splice(a, n);
      markCell(t, a, rg.c0);
    });
  }
  function deleteCols() {
    const sh = selTable();
    if (!sh || !cellSel || cellSel.shape !== sh) return;
    const rg = cellSel;
    if (rg.c0 === 0 && rg.c1 >= sh.table.cols.length - 1) { cellSel = null; removeSelected(); return; }
    tableEdit((t) => {
      const a = rg.c0, b = rg.c1, n = b - a + 1;
      t.cells = t.cells.filter((c) => !(c.c0 >= a && c.c1 <= b));
      for (const c of t.cells) {
        const c0 = c.c0 < a ? c.c0 : c.c0 > b ? c.c0 - n : a;
        const c1 = c.c1 > b ? c.c1 - n : c.c1 >= a ? a - 1 : c.c1;
        c.c0 = c0;
        c.c1 = c1;
      }
      t.cols.splice(a, n);
      markCell(t, rg.r0, a);
    });
  }
  const hasText = (c) => c.paras.some((p) => p.runs.some((r) => r.object || r.text));
  function mergeCells() {
    if (!cellSel || rangeCells(cellSel).length < 2) return;
    tableEdit((t, rg) => {
      const inside = rangeCells(rg).sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0);
      const keep = cellAt(t, rg.r0, rg.c0) || inside[0];
      const at = (r, c) => cellAt(t, r, c) || keep;
      const B = [at(rg.r0, rg.c0).borders[0], at(rg.r0, rg.c0).borders[1], at(rg.r0, rg.c1).borders[2], at(rg.r1, rg.c0).borders[3]].map(cloneLine);
      const withText = inside.filter(hasText);
      if (withText.length) keep.paras = withText.flatMap((c) => c.paras);
      keep.borders = B;
      Object.assign(keep, { r0: rg.r0, r1: rg.r1, c0: rg.c0, c1: rg.c1 });
      t.cells = t.cells.filter((c) => c === keep || !inside.includes(c));
    });
  }
  function splitCells() {
    if (!cellSel) return;
    tableEdit((t, rg) => {
      for (const c of rangeCells(rg)) {
        if (c.r0 === c.r1 && c.c0 === c.c1) continue;
        const B = c.borders, vIn = B[0] || B[2], hIn = B[1] || B[3];
        for (let r = c.r0; r <= c.r1; r++) {
          for (let q = c.c0; q <= c.c1; q++) {
            if (r === c.r0 && q === c.c0) continue;
            const n = blankCell(c, { r0: r, r1: r, c0: q, c1: q });
            n.borders = [q === c.c0 ? B[0] : vIn, r === c.r0 ? B[1] : hIn, q === c.c1 ? B[2] : vIn, r === c.r1 ? B[3] : hIn].map(cloneLine);
            t.cells.push(n);
          }
        }
        c.borders = [B[0], B[1], c.c1 === c.c0 ? B[2] : vIn, c.r1 === c.r0 ? B[3] : hIn].map(cloneLine);
        c.r1 = c.r0;
        c.c1 = c.c0;
      }
    });
  }
  function setCellFill(color) {
    tableEdit((t, rg) => {
      for (const c of rangeCells(rg)) if (color) c.fill = recoloured(c.fill, color); else delete c.fill;
    });
  }
  /** How see-through the colour of the selected cells is, in percent (0.4.14). */
  function setCellTransparency(pct) {
    if (!isFinite(pct)) { syncToolbar(); return; }
    const o = Math.round((1 - Math.max(0, Math.min(100, pct)) / 100) * 1000) / 1000;
    tableEdit((t, rg) => { for (const c of rangeCells(rg)) if (c.fill) c.fill.opacity = o; });
  }
  /** Two colours that blend in the selected cells, as setGradient does it in shapes (0.4.14). */
  function setCellBlend(dir, color2) {
    tableEdit((t, rg) => {
      for (const c of rangeCells(rg)) {
        if (dir !== null && (!c.fill || c.fill.image != null)) c.fill = { color: $('cellfill').value, opacity: 1 };
        if (c.fill && c.fill.image == null) blendIn(c.fill, dir, color2, $('cellfill2').value);
      }
    });
  }
  /** The room between a cell's lines and its words (0.4.14): left, top, right, bottom. */
  const CELL_MARGINS = { none: [0, 0, 0, 0], narrow: [2.88, 1.44, 2.88, 1.44], usual: [5.4, 2.88, 5.4, 2.88], wide: [10.8, 7.2, 10.8, 7.2] };
  function setCellMargins(m) {
    if (typeof m === 'string') m = CELL_MARGINS[m];
    else if (typeof m === 'number' && m >= 0) m = new Array(4).fill(Math.min(m, 144));
    if (!Array.isArray(m)) { syncToolbar(); return; }
    tableEdit((t, rg) => { for (const c of rangeCells(rg)) c.margins = m.slice(); });
  }
  // ---- exact and even sizes (0.4.14) -----------------------------------------------------------
  /** The sizes of the selected rows or columns ('row', 'col'; all of them with no cells selected),
   * as they stand: a row can be taller than it was made, for its words. */
  function lineSizes(axis) {
    const rg = tableRange(), t = rg.shape.table;
    if (axis === 'col') return t.cols.slice(rg.c0, rg.c1 + 1);
    const ys = rowEdges(rg.page, rg.shape);
    // (what is laid out is in whole pixels)
    return t.rows.slice(rg.r0, rg.r1 + 1).map((h, i) => { const seen = ys[rg.r0 + i + 1] - ys[rg.r0 + i]; return Math.abs(seen - h) < 1.1 ? h : seen; });
  }
  function giveSizes(axis, v, sure) {
    const put = (t, rg) => { const [list, a, b] = axis === 'col' ? [t.cols, rg.c0, rg.c1] : [t.rows, rg.r0, rg.r1]; for (let i = a; i <= b; i++) list[i] = v; };
    if (!sure) { tableEdit(put); return; }
    const rg = tableRange(); // (the same step to undo)
    put(rg.shape.table, rg);
    fitTable(rg.shape);
    if (masterMode) masterBase = { page: rg.page, peers: masterPeers(rg.page) }; // (the other pages get these too)
    rerender(rg.page);
    syncToolbar();
  }
  function setLineSize(axis, v) {
    if (!selTable()) return;
    if (v == null || !(v > 0) || lockedSel()) { syncToolbar(); return; }
    v = Math.max(4, Math.min(2000, v));
    giveSizes(axis, v);
    const most = axis === 'row' ? Math.max(...lineSizes('row')) : v;
    if (most > v + 1.1) showNotes([`The words need more room than that: ${fmtLen(most)} ${prefs.unit}. Use smaller words, or smaller margins (Table > Margins).`], 7000);
  }
  function evenOut(axis) {
    if (!selTable() || lockedSel()) return;
    const was = lineSizes(axis);
    if (was.length < 2) { showNotes([axis === 'row' ? 'Select two or more rows to make them even.' : 'Select two or more columns to make them even.'], 5000); return; }
    giveSizes(axis, was.reduce((x, y) => x + y, 0) / was.length);
    // (words that need a taller row than that: they all get the height of the tallest)
    const now = axis === 'row' ? lineSizes('row') : [], most = Math.max(0, ...now);
    if (now.some((v) => v < most - 1.1)) giveSizes('row', most, true);
  }
  // ---- whole rows and columns (0.4.14) ---------------------------------------------------------
  /** Selects rows a to b, or columns, of the selected table ('row', 'col', 'all'). */
  /** Whether Crop can be used, and if not, why. */
  function syncCrop() {
    const cut = cropPic(), many = selPics(), n = sel ? sel.shapes.length : 0;
    en(['crop', 'crl', 'crt', 'crr', 'crb'], !!cut && !busy);
    $('crop').title = cut || !many.length ? 'Crop: drag the black handles to cut off edges, or drag the picture to choose the part that shows (Esc to finish)'
      : n > 1 ? 'Crop works on one picture at a time: select just one' : many.length > 1 ? 'Crop works on one picture at a time: ungroup these first (Shape Format > Ungroup)'
        : 'This picture is in a group that is turned or flipped. Turn the group straight, or ungroup it, to crop the picture';
  }
  function selectLines(axis, a, b) {
    const sh = selTable();
    if (!sh) return;
    commitEdit();
    const t = sh.table, R = t.rows.length - 1, C = t.cols.length - 1, into = (n, m) => Math.max(0, Math.min(m, n));
    const rg = axis === 'row' ? { r0: into(Math.min(a, b), R), r1: into(Math.max(a, b), R), c0: 0, c1: C } : axis === 'col' ? { r0: 0, r1: R, c0: into(Math.min(a, b), C), c1: into(Math.max(a, b), C) } : { r0: 0, r1: R, c0: 0, c1: C };
    // (a title merged across the table is left out: with it, every column would be selected)
    if (axis === 'col' || axis === 'row') {
      const col = axis === 'col', n = col ? R : C;
      const fits = (i) => {
        const q = normRange(t, col ? { r0: i, r1: i, c0: rg.c0, c1: rg.c1 } : { r0: rg.r0, r1: rg.r1, c0: i, c1: i });
        return col ? q.c0 === rg.c0 && q.c1 === rg.c1 : q.r0 === rg.r0 && q.r1 === rg.r1;
      };
      // (cut in parts by such rows: the part with the cell the person is in, or else the longest)
      const now = cellsHere(), at = now ? (col ? now.r0 : now.c0) : -1;
      let best = null, mine = false;
      for (let i = 0, from = -1; i <= n + 1; i++) {
        if (i <= n && fits(i)) { if (from < 0) from = i; }
        else if (from >= 0) {
          const has = at >= from && at < i;
          if (!best || has || (!mine && i - from > best[1] - best[0] + 1)) best = [from, i - 1];
          mine = mine || has;
          from = -1;
        }
      }
      if (best && col) [rg.r0, rg.r1] = best;
      else if (best) [rg.c0, rg.c1] = best;
    }
    cellSel = Object.assign({ page: sel.page, shape: sh, anchor: rg }, normRange(t, rg));
    textSel = null;
    view.focus({ preventScroll: true });
    showSel();
    updateButtons();
    syncToolbar();
  }
  function selectFromMenu(axis) {
    const c = cellsHere();
    if (axis === 'all') selectLines('all');
    else if (c) selectLines(axis, axis === 'row' ? c.r0 : c.c0, axis === 'row' ? c.r1 : c.c1);
  }
  /** Just outside the selected table: beside which row or above which column point `p` is (in the
   * table's own axes), or null. */
  function besideTable(page, sh, p, far) {
    const xs = colEdges(sh.table), ys = rowEdges(page, sh), z = k(), W = xs[xs.length - 1], H = ys[ys.length - 1];
    const which = (list, v) => Math.max(0, Math.min(list.length - 2, list.findIndex((e, i) => i > 0 && v < e) - 1));
    if (far) return far === 'row' ? { axis: far, i: p.y >= H ? ys.length - 2 : which(ys, p.y) } : { axis: far, i: p.x >= W ? xs.length - 2 : which(xs, p.x) };
    const strip = (v) => v < -3 / z && v > -15 / z;
    if (strip(p.x) && p.y >= 0 && p.y < H) return { axis: 'row', i: which(ys, p.y) };
    if (strip(p.y) && p.x >= 0 && p.x < W) return { axis: 'col', i: which(xs, p.x) };
    return null;
  }
  /** The same for the pointer: with nothing there but the page, or what the table lies on. */
  function linesAt(page, shape, sheetEl, e) {
    const t = selTable();
    if (!t || sel.page !== page || shape === t) return null;
    if (shape) { const a = aabb(shape), b = aabb(t), list = doc.pages[page].shapes; if (!(a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h && list.indexOf(shape) < list.indexOf(t))) return null; }
    return besideTable(page, t, toLocal(t, sheetPoint(sheetEl, e.clientX, e.clientY)));
  }
  const arrowPointer = (d, x, y, or) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"><path d="${d}" fill="#000" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>`)}") ${x} ${y}, ${or}`;
  const LINE_POINTER = { row: arrowPointer('M1 7h8V3l8 6-8 6v-4H1z', 16, 9, 'e-resize'), col: arrowPointer('M7 1v8H3l6 8 6-8h-4V1z', 9, 16, 's-resize') };
  function setCellVAlign(v) {
    tableEdit((t, rg) => { for (const c of rangeCells(rg)) c.valign = v; });
  }
  /** Cells outside the range whose sides lie on the range's outline: [cell, side] pairs. */
  function facing(t, rg, inside) {
    const out = [];
    for (const c of t.cells) {
      if (inside.includes(c)) continue;
      const rows = c.r1 >= rg.r0 && c.r0 <= rg.r1, cols = c.c1 >= rg.c0 && c.c0 <= rg.c1;
      if (rows && c.c1 === rg.c0 - 1) out.push([c, 2]);
      if (rows && c.c0 === rg.c1 + 1) out.push([c, 0]);
      if (cols && c.r1 === rg.r0 - 1) out.push([c, 3]);
      if (cols && c.r0 === rg.r1 + 1) out.push([c, 1]);
    }
    return out;
  }
  /** The sides that borders `mode` means, as [cell, side] pairs. A shared edge is drawn by
   * whichever cell comes first, so the neighbours' sides belong to it as well (0.4.14). */
  function sidesOf(t, rg, mode) {
    const inside = rangeCells(rg), out = [], AT = { left: 0, top: 1, right: 2, bottom: 3 };
    for (const c of inside) {
      for (let s = 0; s < 4; s++) {
        const outer = s === 0 ? c.c0 === rg.c0 : s === 1 ? c.r0 === rg.r0 : s === 2 ? c.c1 === rg.c1 : c.r1 === rg.r1;
        if (mode === 'all' || mode === 'none' || (mode === 'outside' && outer) || (mode === 'inside' && !outer) || (AT[mode] === s && outer)
          || (mode === 'rows' && !outer && s % 2 === 1) || (mode === 'cols' && !outer && s % 2 === 0)) out.push([c, s]);
      }
    }
    // (the neighbour above has its bottom there, and so on round)
    if (mode in AT) out.push(...facing(t, rg, inside).filter(([, s]) => s === (AT[mode] + 2) % 4));
    else if (['all', 'outside', 'none'].includes(mode)) out.push(...facing(t, rg, inside));
    return out;
  }
  /** Does side `s` of cell `c` go on past the range (a title over the whole table)? */
  const goesPast = (rg, c, s) => (s % 2 ? c.c0 < rg.c0 || c.c1 > rg.c1 : c.r0 < rg.r0 || c.r1 > rg.r1);
  /** Such a side is handed over to the cells across from it, so that part of it can change. */
  function handOver(t, rg, c, s) {
    const inside = rangeCells(rg), line = c.borders[s], back = (s + 2) % 4;
    for (const q of t.cells) {
      const meets = s === 3 ? q.r0 === c.r1 + 1 : s === 1 ? q.r1 === c.r0 - 1 : s === 2 ? q.c0 === c.c1 + 1 : q.c1 === c.c0 - 1;
      const beside = s % 2 ? q.c0 <= c.c1 && q.c1 >= c.c0 : q.r0 <= c.r1 && q.r1 >= c.r0;
      if (meets && beside && line && !q.borders[back] && !inside.includes(q)) q.borders[back] = clone(line);
    }
    c.borders[s] = null;
  }
  const alike = (b) => !!b && b.color === pen.color && Math.abs((b.width || 0) - pen.width) < 0.01;
  /** Borders of the selected cells, drawn with the pen: 'all', 'outside', 'inside' or 'none', or
   * one side ('top', 'bottom', 'left', 'right', 'rows' and 'cols': between them), which a second
   * click takes off (0.4.14). */
  function setBorders(mode) {
    penUsed = true;
    tableEdit((t, rg) => {
      const all = sidesOf(t, rg, mode), sides = all.filter(([c, s]) => !goesPast(rg, c, s)), one = !['all', 'outside', 'inside', 'none'].includes(mode);
      const off = mode === 'none' || (one && sides.length > 0 && sides.every(([c, s]) => alike(c.borders[s])));
      for (const [c, s] of all) if (goesPast(rg, c, s)) handOver(t, rg, c, s);
      for (const [c, s] of sides) c.borders[s] = off ? null : { color: pen.color, width: pen.width };
      if (mode === 'none') for (const c of rangeCells(rg)) { delete c.diagonal; delete c.diagonal_up; }
    });
  }
  /** A line across the selected cells (0.4.1): down to the right, then up, then none, as they are now. */
  function turnDiagonal() {
    tableEdit((t, rg) => {
      const inside = rangeCells(rg), a = inside[0], next = !a.diagonal ? 'down' : a.diagonal_up ? 'none' : 'up';
      for (const c of inside) {
        if (next === 'none') delete c.diagonal;
        else c.diagonal = Object.assign({}, c.diagonal, { color: pen.color, width: pen.width });
        if (next === 'up') c.diagonal_up = true; else delete c.diagonal_up;
      }
    });
  }
  /** Sets the border pen: the lines chosen next are drawn with it. What is on the table stays as it
   * is (0.4.14: every line took it, so a thick outside with thin lines inside could not be made). */
  let penFor = null, penUsed = false; // the table the pen was chosen for; whether borders were ever chosen
  function setPen(change) {
    Object.assign(pen, change);
    const sh = selTable();
    if (sh) penFor = sh.seq;
    syncToolbar();
    if (sh && !penUsed) showNotes(['That is the pen for the next lines. Now choose where they go: all, outside, inside, or Sides for one side.'], 7000);
  }
  function clearCells() {
    tableEdit((t, rg) => { for (const c of rangeCells(rg)) c.paras = [emptyPara(c.paras[0])]; });
  }
  /** A cell of a new table: `more` says where it is and what is in it. */
  function newCell(more) {
    const line = () => ({ color: '#000000', width: 1 });
    return Object.assign({ margins: [5.4, 2.88, 5.4, 2.88], valign: 'top', borders: [line(), line(), line(), line()], paras: [Object.assign({}, DEFAULT_PARA, { runs: [Object.assign({ text: '' }, newRun({ size: 12 }))] })] }, more);
  }
  /** Cells copied in Excel (OpenPubPaste.tableOf) as a table of their own (0.4.10): its columns
   * between the margins, its rows as high as their words need. */
  function pasteTable(t) {
    const L = layoutOf(current), room = Math.max(72, doc.width - L.left - L.right);
    // (Excel's cells have less room beside their words than ours)
    let cols = t.widths ? t.widths.map((w) => Math.max(20, w + 8)) : new Array(t.cols).fill(Math.min(room / t.cols, 3 * CM));
    const wide = cols.reduce((a, b) => a + b, 0);
    if (wide > room) cols = cols.map((w) => w * room / wide);
    const base = newRun({ size: 11 }), fonts = new Set(), LOW = 15;
    const cells = t.cells.slice().sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0).map((c) => {
      const paras = pastedParas(c.paras, base, null), cell = newCell({ r0: c.r0, r1: c.r1, c0: c.c0, c1: c.c1, valign: c.valign });
      if (paras.length) cell.paras = paras; else for (const p of cell.paras) for (const r of p.runs) r.size = 11;
      if (isHex(c.fill)) cell.fill = { color: c.fill, opacity: 1 };
      for (const p of cell.paras) for (const r of p.runs) fonts.add(r.font);
      return cell;
    });
    const w = cols.reduce((a, b) => a + b, 0), page = current;
    const sh = { kind: 'table', shape_type: 201, x: 0, y: 0, w, h: t.rows * LOW, table: { cols, rows: new Array(t.rows).fill(LOW), cells } };
    addShape(sh, false);
    const settle = () => {
      const ys = rowEdges(page, sh);
      sh.table.rows = sh.table.rows.map((_, i) => Math.max(LOW, ys[i + 1] - ys[i]));
      fitTable(sh);
      const p = visibleSpot(sh.w, sh.h);
      sh.x = sh.w > room * 0.9 ? L.left + Math.max(0, room - sh.w) / 2 : p.x;
      sh.y = sh.h > doc.height - L.top - L.bottom ? L.top : Math.max(L.top, Math.min(p.y, doc.height - L.bottom - sh.h));
      rerender(page);
      if (sel) showSel();
    };
    settle();
    meetFonts([...fonts]).then((met) => { if (met && !editing && doc.pages[page] && doc.pages[page].shapes.includes(sh) && current === page) settle(); });
    showTab('table');
    syncToolbar();
    const notes = ['Pasted as a table. For plain lines: Undo, then Home > Paste \u25be > Paste text only.'];
    if (t.cut) notes.unshift('Only the first 60 rows and 30 columns were pasted: a table can hold no more.');
    if (sh.h > doc.height - L.top) notes.push('The table is longer than the page. Copy fewer rows, and put the rest on another page.');
    showNotes(notes, notes.length > 1 ? 11000 : 6000);
  }
  function addTable(rows, cols) {
    if (!doc) return;
    const notes = Math.round(rows) > 60 || Math.round(cols) > 30 ? ['A table can have at most 60 rows and 30 columns.'] : [];
    rows = Math.max(1, Math.min(60, Math.round(rows) || 3));
    cols = Math.max(1, Math.min(30, Math.round(cols) || 3));
    // (a long table: lower rows, with smaller letters, down to half a centimetre, 0.4.12)
    const L = layoutOf(current), room = Math.max(72, doc.height - L.top - L.bottom);
    const w = Math.min(doc.width * 0.7, cols * 3 * CM), cw = w / cols, rh = Math.min(0.8 * CM, Math.max(0.5 * CM, room / rows));
    const size = rh < 0.8 * CM ? Math.max(6, Math.floor((rh - 5.8) / 1.23)) : 0;
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push(newCell({ r0: r, r1: r, c0: c, c1: c }));
    if (size) for (const c of cells) for (const r of c.paras[0].runs) r.size = Math.min(r.size, size);
    const p = visibleSpot(w, rows * rh);
    p.y = Math.max(L.top, Math.min(p.y, doc.height - L.bottom - rows * rh));
    addShape({ kind: 'table', shape_type: 201, x: p.x, y: p.y, w, h: rows * rh, table: { cols: new Array(cols).fill(cw), rows: new Array(rows).fill(rh), cells } }, false);
    showTab('table');
    // ready to type in, the cursor in the first cell, as in Publisher
    if (sel) editCell(sel.page, sel.shape, cells[0], null);
    const fits = Math.floor((room + 1) / (0.5 * CM));
    if (rows > fits) notes.push(`${rows} rows don't fit on this page: it takes about ${fits}. Delete some rows, and put the rest in a table on another page.`);
    else if (size) notes.push(`The rows are lower and the letters smaller, so that all ${rows} rows fit on the page.`);
    if (notes.length) showNotes(notes, 9000);
  }

  // ---- pictures ----------------------------------------------------------------------------

  // Picture frames (0.3.85): Publisher's picture placeholders. An empty one offers to take a
  // picture; the picture fills it, cut to its shape, so a design keeps its layout.
  /** Draws the offer in the empty picture frames of a page just drawn: on the screen only, never
   * in what is printed or exported. `scale` 0: a small picture of the page, with just the sign. */
  function drawFrames(wrap, scale) {
    for (const el of wrap.querySelectorAll('.op-shape')) {
      const s = el.opShape;
      if (!s || !s.placeholder || s.image != null || !(s.w > 4) || !(s.h > 4) || el.querySelector(':scope > .op-pic')) continue;
      const named = s.merge_picture, live = scale > 0 && !named && !(s.from_master && !masterMode), least = Math.min(s.w, s.h);
      const f = mk('div', 'op-frame'), ask = mk('div', live ? 'op-ask' : 'op-sign');
      f.setAttribute('aria-hidden', 'true');
      if (scale > 0) f.style.outlineWidth = 1 / scale + 'px';
      // (the words stay readable when the page is shown small, as long as they fit the frame)
      const size = Math.max(9, 8.5 / Math.max(scale, 0.2)), sign = Math.min(least * 0.5, Math.max(22, size * 2.4));
      ask.innerHTML = '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="1"/><circle cx="5.5" cy="6" r="1.3"/><path d="M2 12l4-4 3 3 2-2 3.5 3.5"/></svg>';
      ask.firstChild.style.width = ask.firstChild.style.height = sign + 'pt';
      if (live && s.w > size * 11.5 && s.h > sign + size * 2.6) {
        ask.appendChild(mk('span', '', 'Click to add a picture'));
        ask.style.fontSize = size + 'pt';
      }
      if (named && scale > 0 && s.h > sign + size * 2.6) { // (its picture comes from a list)
        ask.classList.add('op-named');
        ask.appendChild(mk('span', '', '\u00ab' + named + '\u00bb'));
        ask.style.fontSize = size + 'pt';
      }
      f.appendChild(ask);
      el.appendChild(f);
    }
  }
  /** The empty picture frame a point of the page is in. */
  function frameAt(node) {
    const el = node && node.closest && node.closest('.op-frame') && node.closest('.op-shape');
    const s = el && el.opShape;
    return s && s.placeholder && !!node.closest('.sheet') ? s : null;
  }
  let asked = 0;
  /** Asks for a picture for a frame (a double-click asks once). */
  function pickPicture(page, frame) {
    if (performance.now() - asked < 900) return;
    asked = performance.now();
    commitEdit();
    replaceTarget = { page, shape: frame };
    if (!quiet) send({ cmd: 'addPicture' });
  }
  /** Puts picture `index` (w x h px) in a frame, cut to the frame's shape. */
  function putInFrame(s, index, w, h) {
    delete s.placeholder;
    delete s.merge_picture;
    delete s.qr;
    s.kind = 'picture';
    if (s.shape_type === 1) s.shape_type = 75;
    s.image = index;
    if (w > 0 && h > 0 && s.w > 0 && s.h > 0) fillCrop(s, w / h); else delete s.crop;
  }
  function addFrame() {
    if (!doc) return;
    const w = Math.min(200, doc.width * 0.5), h = w * 0.75, p = visibleSpot(w, h);
    addShape({ kind: 'shape', shape_type: 1, x: p.x, y: p.y, w, h, placeholder: true }, false);
  }
  /** Takes the picture out of its frame; the frame, its size and its line stay, to take another. */
  function takeOutPicture() {
    const s = selAnyPicture();
    if (!s) return;
    commitEdit();
    cropMode = false;
    pushUndo(sel.page);
    emptyFrame(s);
    rerender(sel.page);
    updateButtons();
    syncToolbar();
  }
  /** The alternative text says what the old picture showed: it goes with it (0.4.12). */
  function dropAlt(s) {
    if (s.alt && !s.qr) showNotes(['The alternative text went with the old picture. Write some for the new one: Picture > Alt text.'], 7000);
    delete s.alt;
    delete s.qr;
  }
  function emptyFrame(s) {
    dropAlt(s);
    for (const at of ['image', 'crop', 'brightness', 'contrast', 'lum_contrast', 'lum_bright', 'recolor', 'gray', 'transparency']) delete s[at];
    s.kind = 'shape';
    s.placeholder = true;
  }

  // ---- captions (0.3.85): web/captions.js says what each looks like
  const isCaption = (c) => c.role === 'caption';
  /** The colours captions are made in: the publication's, or the page parts' choice. */
  const captionLook = () => { const o = partLook(); return { o, C: o.palette || OpenPubParts.COLORS[o.color] || OpenPubParts.COLORS[0] }; };
  /** The shapes of a caption for a frame: { back, text }. `paras`: words to keep. */
  function captionShapes(id, box, paras) {
    const c = OpenPubCaptions.find(id);
    if (!c) return null;
    const { o, C } = captionLook(), z = OpenPubCaptions.sizeFor(box.w), m = c.make(box, C, z);
    const base = (r) => Object.assign({ role: 'caption', seq: nextSeq++, x: r.x, y: r.y, w: r.w, h: r.h, wrap: 'none' }, r.fill ? { fill: r.fill } : {}, r.line ? { line: r.line } : {});
    // (a publication that has changed its Caption style has it in its captions)
    const own = doc && doc.styles && doc.styles.Caption ? styleRunLook(styleLook('Caption')) : {};
    if (m.text.fill) delete own.color;
    const look = Object.assign({ size: z, bold: false, italic: false }, m.look, own);
    const align = look.align;
    delete look.align;
    const words = paras && paras.length ? JSON.parse(JSON.stringify(paras)) : [Object.assign({}, DEFAULT_PARA, { runs: [Object.assign(newRun(), { text: OpenPubCaptions.WORDS })] })];
    for (const p of words) {
      Object.assign(p, { align, after: 0, before: 0, style: 'Caption' });
      for (const r of p.runs) { delete r.sc; Object.assign(r, look); }
    }
    const text = Object.assign(base(m.text), { kind: 'text', shape_type: 202, text: { margins: m.text.margins, valign: m.text.valign || 'top', columns: 1, column_gap: 0, story: 0, paras: words } });
    const back = m.back ? Object.assign(base(m.back), { kind: 'shape', shape_type: 1 }) : null;
    dressPart(back ? [back, text] : [text], o);
    return { back, text };
  }
  /** Gives the selected picture a caption (a style of web/captions.js), changes the one it has,
   * or takes it off ('none'). The picture stays where it is. Returns what is then selected. */
  function setCaption(id) {
    const top = single(), pic = picIn(top);
    if (!pic || !doc || lockedSel() || (id !== 'none' && !OpenPubCaptions.find(id))) return null;
    const had = top.kind === 'group' ? (top.children || []).filter(isCaption) : [];
    if (id === 'none' && !had.length) return top;
    commitEdit();
    cropMode = false;
    const page = sel.page, list = doc.pages[page].shapes, at = list.indexOf(top);
    if (at < 0) return null;
    pushUndo(page);
    let g = top;
    if (top.kind !== 'group') {
      // (the group turns, not the picture in it, so that the caption turns with it)
      g = { seq: nextSeq++, kind: 'group', shape_type: 0, x: pic.x, y: pic.y, w: pic.w, h: pic.h, children: [pic] };
      if (pic.rotation) { g.rotation = pic.rotation; delete pic.rotation; }
      for (const k of ['wrap', 'wrap_side', 'wrap_dist', 'from_master']) if (pic[k] != null) g[k] = pic[k];
    }
    const old = had.find((c) => c.text);
    // where the picture is now, on the page
    const spin = (cx, cy) => { const a = rad(g.rotation || 0), dx = pic.x + pic.w / 2 - cx, dy = pic.y + pic.h / 2 - cy; return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) }; };
    const was = spin(g.x + g.w / 2, g.y + g.h / 2);
    let kids = g.children.filter((c) => !isCaption(c));
    if (id !== 'none') {
      const made = captionShapes(id, pic, old && old.text.paras), n = kids.findIndex((c) => leaves([c]).includes(pic));
      kids = [...kids.slice(0, n), ...(made.back ? [made.back] : []), kids[n], made.text, ...kids.slice(n + 1)];
      if (g.from_master) for (const c of kids) c.from_master = true;
    }
    g.children = kids;
    const u = union(kids.map(aabb));
    Object.assign(g, { x: u.x, y: u.y, w: u.w, h: u.h });
    const now = spin(u.x + u.w / 2, u.y + u.h / 2);
    shift(g, was.x - now.x, was.y - now.y);
    let out = g;
    if (kids.length === 1) {
      ungroupTransform(g);
      out = kids[0];
      for (const k of ['wrap', 'wrap_side', 'wrap_dist', 'from_master']) if (g[k] != null) out[k] = g[k];
    } else if (id !== 'none') {
      // a caption that would hang off the page takes the picture up (or along) with it
      const b = aabb(g);
      const over = (p, len, room) => (p < 0 && p + len <= room ? -p : p + len > room && len <= room ? room - p - len : 0);
      shift(g, over(b.x, b.w, doc.width), over(b.y, b.h, doc.height));
    }
    list.splice(at, 1, out);
    sel = { page, shape: out, shapes: [out] };
    textSel = null;
    cellSel = null;
    rerender(page);
    updateButtons();
    syncToolbar();
    return out;
  }
  /** Fills the Caption menu: a small picture of each. */
  function fillCaptions() {
    const pop = $('cappop'), top = single(), has = !!top && top.kind === 'group' && (top.children || []).some(isCaption);
    pop.textContent = '';
    pop.appendChild(mk('h3', '', 'Words that go with the picture'));
    const cells = mk('div', 'partcells');
    for (const c of OpenPubCaptions.LIST) {
      const b = mk('button', 'part'), pic = mk('span', 'partpic');
      b.dataset.caption = c.id;
      b.title = 'Caption: ' + c.name;
      b.append(pic, mk('span', '', c.name));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeMenus();
        const g = setCaption(c.id);
        // a new caption: its words are selected, so what is typed takes their place
        if (g && !has) typeCaption(g);
      });
      cells.appendChild(b);
      try {
        const box = { x: 0, y: 0, w: 130, h: 80 }, made = captionShapes(c.id, box, null);
        for (const r of made.text.text.paras[0].runs) r.text = 'A caption';
        const shown = { kind: 'shape', shape_type: 1, ...box, fill: { color: '#cfdbe6', opacity: 1 }, placeholder: true };
        drawPart(pic, [...(made.back ? [made.back] : []), shown, made.text], false);
      } catch (e) { /* (its name alone) */ }
    }
    pop.appendChild(cells);
    const none = mk('button', '', 'No caption');
    none.dataset.caption = 'none';
    none.disabled = !has;
    none.title = 'Take the caption off; the picture stays';
    none.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); setCaption('none'); });
    pop.appendChild(none);
  }
  // ---- recolouring a picture (0.3.90; Publisher's Recolor) -----------------------------------------
  const SEPIA = '#704214';
  const RECOLOURS = [['Red', '#b3202c'], ['Orange', '#c8640a'], ['Green', '#2d6b32'], ['Blue', '#1f5f9e'], ['Purple', '#5b3a8c'], ['Pink', '#b8336f']];
  /** Draws the selected pictures in shades of `c`, in greys ('gray') or in their own colours (null). */
  function recolourPicture(c) {
    const hex = isHex(c) ? c.toLowerCase() : null;
    setPicture({ gray: c === 'gray', recolor: hex ? { color: hex } : null });
  }
  /** Fills the Recolour menu: the selected picture itself in each colour. */
  function fillRecolour() {
    const pop = $('recpop'), all = selPics(), p = all[0];
    pop.textContent = '';
    if (!p) return;
    const shade = (q) => (q.gray ? 'gray' : q.recolor && isHex(q.recolor.color) ? q.recolor.color.toLowerCase() : 'none'), now = all.every((q) => shade(q) === shade(p)) ? shade(p) : '';
    // (as it stands on the page, cropped and all, but upright and without its border)
    // (points: 84 by 56 px at most)
    const z = Math.min(63 / Math.max(1, p.w), 42 / Math.max(1, p.h)), w = Math.max(12, p.w * z), h = Math.max(8, p.h * z);
    const group = (title, list) => {
      pop.appendChild(mk('h3', '', title));
      const cells = mk('div', 'partcells');
      cells.setAttribute('role', 'radiogroup');
      cells.setAttribute('aria-label', title);
      for (const [name, key] of list) {
        const b = mk('button', 'part'), pic = mk('span', 'partpic');
        b.dataset.rec = key;
        b.title = name;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(key === now));
        b.append(pic, mk('span', '', name));
        b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); recolourPicture(key === 'none' ? null : key); });
        cells.appendChild(b);
        const s = JSON.parse(JSON.stringify(p));
        for (const k of ['line', 'shadow', 'border', 'recolor', 'gray', 'rotation', 'hidden', 'link', 'transparency', 'soft_edge', 'soft_fit', 'reflection', 'extrude', 'glow', 'bevel']) delete s[k];
        Object.assign(s, { x: 0, y: 0, w, h, seq: 1, rotation: 0, line: null, gray: key === 'gray', recolor: isHex(key) ? { color: key } : undefined });
        const wrap = OpenPub.renderPage({ width: w, height: h, pages: [{ name: '', number: 1, shapes: [s] }], images: doc.images, fonts: {}, default_tab: 36 }, 0, { scale: 1, imageUrl });
        wrap.setAttribute('aria-hidden', 'true');
        for (const e of wrap.querySelectorAll('.op-page')) { e.style.background = 'transparent'; e.style.boxShadow = 'none'; }
        pic.appendChild(wrap);
        wrap.opFinish();
      }
      pop.appendChild(cells);
    };
    group('Recolour', [['No recolour', 'none'], ['Black and white', 'gray'], ['Sepia', SEPIA]]);
    const colors = doc.scheme && doc.scheme.colors, own = [];
    if (colors && colors.length >= 8 && colors.every(isHex)) {
      for (const i of OpenPubSchemes.ACCENTS) { const c = colors[i].toLowerCase(); if (c !== '#ffffff' && c !== '#000000' && !own.some((x) => x[1] === c)) own.push(['Scheme colour ' + i, c]); }
    }
    if (own.length) group("This publication's colours", own);
    group('Shades of', RECOLOURS);
    const l = mk('label', 'popfield', 'Another colour '), c = mk('input', '');
    c.type = 'color';
    c.id = 'reccolor';
    wireColourBox(c);
    c.value = isHex(now) ? now : '#1f5f9e';
    c.title = "Any colour, for example your school's";
    c.setAttribute('aria-label', 'Another colour for the picture');
    c.addEventListener('change', () => { closeMenus(); recolourPicture(c.value); });
    l.appendChild(c);
    pop.appendChild(l);
    const clear = mk('button', '', 'Make one colour see-through…');
    clear.id = 'recclear';
    clear.title = all.length > 1 ? 'Works on one picture at a time' : "Then click the colour in the picture, for example a logo's white background";
    clear.disabled = !selAnyPicture();
    clear.addEventListener('click', (e) => { e.stopPropagation(); armClear(); });
    pop.appendChild(clear);
  }
  /** Starts typing in a group's caption, with its words selected. */
  function typeCaption(g) {
    const c = (g.children || []).find((x) => isCaption(x) && x.text), el = c && shapeEl(sel.page, c), flow = el && el.querySelector('.op-flow');
    if (flow && flow.opOwner) startEdit(sel.page, g, flow, null, { a: { p: 0, o: 0 }, b: { p: 1e6, o: 1e9 } });
  }

  function replacePicture(which) {
    const sh = which || selFrame();
    if (!sh || !sel) return;
    replaceTarget = { page: sel.page, shape: sh };
    if (!quiet) send({ cmd: 'addPicture' });
  }
  /** Puts picture `index` (w × h px) into the frame of the picture being replaced, keeping its centre. */
  function finishReplace(t, index, w, h) {
    commitEdit();
    pushUndo(t.page);
    const sh = t.shape;
    dropAlt(sh);
    // an empty frame, or a picture that was cut to fill its frame (or has a caption): the frame
    // stays as it is, as in Publisher
    if (sh.placeholder || sh.crop || !doc.pages[t.page].shapes.includes(sh)) {
      putInFrame(sh, index, w, h);
      cropMode = false;
      rerender(t.page);
      updateButtons();
      syncToolbar();
      return;
    }
    const ar = w > 0 && h > 0 ? h / w : sh.h / Math.max(1, sh.w);
    let nw = sh.w, nh = sh.w * ar;
    if (nh > sh.h) { nh = sh.h; nw = sh.h / ar; }
    const cx = sh.x + sh.w / 2, cy = sh.y + sh.h / 2;
    Object.assign(sh, { x: cx - nw / 2, y: cy - nh / 2, w: nw, h: nh, image: index });
    delete sh.crop;
    if (sel && sel.page === t.page) sel = { page: t.page, shape: sh, shapes: [sh] };
    cropMode = false;
    rerender(t.page);
    updateButtons();
    syncToolbar();
  }
  function setCropMode(on) {
    if (on && (!cropPic() || lockedSel())) return;
    commitEdit();
    cropMode = !!on;
    if (cropMode) showTab('picture');
    showSel();
    syncToolbar();
  }
  /** Is `p`, a point of the page, on picture `pic`, with the parts of it that are cut off? */
  function overWhole(pic, p) {
    const q = toLocal(pic, p), c = visCrop(pic), iw = pic.w / Math.max(0.01, 1 - c[0] - c[2]), ih = pic.h / Math.max(0.01, 1 - c[1] - c[3]);
    return q.x >= -c[0] * iw && q.x <= pic.w + c[2] * iw && q.y >= -c[1] * ih && q.y <= pic.h + c[3] * ih;
  }
  /** What is cut off (as seen) once the picture has moved by dx, dy points behind its frame. */
  function pannedCrop(pic, vc, dx, dy) {
    // (Publisher's pictures can be smaller than their frame: less than nothing is cut off, and they
    // move about in it)
    const one = (from, to, by) => { const t = from + to, n = Math.max(Math.min(0, t, from), Math.min(Math.max(0, t, from), from - by)); return [n, t - n]; };
    const x = one(vc[0], vc[2], dx * Math.max(0.01, 1 - vc[0] - vc[2]) / pic.w), y = one(vc[1], vc[3], dy * Math.max(0.01, 1 - vc[1] - vc[3]) / pic.h);
    return [x[0], y[0], x[1], y[1]];
  }
  /** The picture shows another part of itself (`vc`: what is cut off, as seen). `held`: an arrow key held down. */
  function panTo(pic, vc, held) {
    const was = visCrop(pic);
    if (vc.every((v, i) => Math.abs(v - was[i]) < 1e-6)) {
      if (was.every((v) => v < 0.0005) && !held) showNotes(['All of the picture shows, so there is no other part to move into view. Drag a black handle to cut something off first.'], 6000);
      else { rerender(sel.page); showSel(); }
      return;
    }
    const top = undoStack[undoStack.length - 1], on = held && panned && panned.step === top && panned.pic === pic;
    pushUndo(sel.page);
    if (on) { undoStack.pop(); if (undoStack[undoStack.length - 1] !== top) undoStack.push(top); }
    const c = visCrop(pic, vc).map((v) => Math.round(v * 1e6) / 1e6);
    if (c.every((v) => v === 0)) delete pic.crop; else pic.crop = c;
    rerender(sel.page);
    showSel();
    panned = { step: undoStack[undoStack.length - 1], pic };
    updateButtons();
    syncToolbar();
  }
  let panned = null;
  /** An arrow key while cropping: the picture moves behind its frame, by dx, dy points of the page. */
  function panBy(dx, dy, held) {
    const pic = cropPic();
    if (!pic || lockedSel(held)) return;
    const a = rad(seenTurn(pic));
    panTo(pic, pannedCrop(pic, visCrop(pic), dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a)), held);
  }
  /** Moves the frame edges of the selected picture so `crop` (image sides) is cut off; the picture stays put. */
  function cropTo(c) {
    const sh = cropPic();
    if (!sh || lockedSel()) return;
    c = c.map((v) => Math.max(0, Math.min(0.95, v || 0)));
    for (const [a, b] of [[0, 2], [1, 3]]) if (c[a] + c[b] > 0.95) c[b] = 0.95 - c[a];
    commitEdit();
    pushUndo(sel.page);
    const o = { x: sh.x, y: sh.y, w: sh.w, h: sh.h };
    const v0 = visCrop(sh), v1 = visCrop(sh, c);
    const iw = o.w / Math.max(0.01, 1 - v0[0] - v0[2]), ih = o.h / Math.max(0.01, 1 - v0[1] - v0[3]);
    const d = [(v1[0] - v0[0]) * iw, (v1[1] - v0[1]) * ih, -(v1[2] - v0[2]) * iw, -(v1[3] - v0[3]) * ih];
    Object.assign(sh, reframe(o, d, seenTurn(sh)));
    setCropArr(sh, c);
    groupFollows(sh, o);
    rerender(sel.page);
    showSel();
    syncToolbar();
  }
  function setCropSide(i, frac) {
    const sh = cropPic();
    if (!sh || !(frac >= 0)) return;
    // (the sides as they are seen: a flipped picture's left is the right of the stored one)
    const c = visCrop(sh);
    c[i] = frac;
    cropTo(visCrop(sh, c));
  }

  // ---- adding things -----------------------------------------------------------------------

  function visibleSpot(w, h) {
    const s = sheets[current];
    let cx = doc.width / 2, cy = doc.height / 3;
    if (s) {
      const r = s.el.getBoundingClientRect(), v = view.getBoundingClientRect();
      const top = Math.max(r.top, v.top), bottom = Math.min(r.bottom, v.bottom);
      if (bottom > top) cy = ((top + bottom) / 2 - r.top) / k();
      // (across: the middle of the page, or of what is seen of it when that is out of sight)
      const left = Math.max(r.left, v.left), right = Math.min(r.right, v.right), mid = r.left + cx * k();
      if (right > left && (mid < left || mid > right)) cx = ((left + right) / 2 - r.left) / k();
    }
    return { x: Math.max(0, Math.min(doc.width - w, cx - w / 2)), y: Math.max(0, Math.min(doc.height - h, cy - h / 2)) };
  }

  function addShape(shape, thenEdit, before) {
    commitEdit();
    pushUndo(current);
    if (before) before(); // (what makes way for it)
    shape.seq = nextSeq++;
    insertShapes(current, [shape]);
    sel = { page: current, shape, shapes: [shape] };
    textSel = null;
    cellSel = null;
    cropMode = false;
    rerender(current);
    updateButtons();
    syncToolbar();
    if (thenEdit) {
      const el = shapeEl(current, shape);
      const flow = el && el.querySelector('.op-flow');
      if (flow) startEdit(current, shape, flow, null, { a: { p: 0, o: 0 }, b: { p: 0, o: 0 } });
    }
  }

  function addText() {
    const p = visibleSpot(220, 60);
    addShape({ kind: 'text', shape_type: 202, x: p.x, y: p.y, w: 220, h: 60, text: newTextBody() }, true);
  }
  function addBasic(type) {
    const line = type === 20;
    const w = line ? 150 : 140, h = line ? 0 : 90;
    const p = visibleSpot(w, h);
    const s = { kind: line ? 'line' : 'shape', shape_type: type, x: p.x, y: p.y, w, h, line: { color: '#000000', width: line ? 1 : 0.75 } };
    if (!line) s.fill = { color: '#ffffff', opacity: 1 };
    addShape(s, false);
  }
  // ---- ready-made parts (parts.js) ----------------------------------------------------------------

  /** The choices in the menus, kept until OpenPub is closed. */
  // (color: which of the parts' own colours; 'scheme': the publication's; null: the publication's if it has any)
  const partOpts = { color: null, month: null, year: null, sunday: false, cy: false };
  const partDate = () => { const t = new Date(); return { month: partOpts.month == null ? t.getMonth() : partOpts.month, year: partOpts.year == null ? t.getFullYear() : partOpts.year }; };
  /** Puts a ready-made part on the page: one group (or one shape), where the user is looking. */
  /** The publication's scheme as a set of colours for the parts: { d: dark enough for white words,
   * m, p: pale, refs: colour -> its mark }; null without one. */
  function schemePart() {
    const S = OpenPubSchemes, colors = doc && doc.scheme && doc.scheme.colors;
    if (!colors || colors.length < 8 || !colors.every(isHex)) return null;
    const use = S.ACCENTS.filter((i) => S.lum(colors[i]) < 0.8);
    if (!use.length) return null;
    const cap = (i, most) => (S.lum(colors[i]) > most ? i + 'y' + Math.round(most * 1000) : String(i));
    const d = cap(use[0], 0.17), m = cap(use[1] || use[0], 0.3), p = use[0] + 'y840', at = (r) => S.compute(r, colors);
    return { name: 'The colours of this publication', d: at(d), m: at(m), p: at(p), refs: new Map([[at(p), p], [at(m), m], [at(d), d]]) };
  }
  /** What the parts are made with now: partOpts, the date, and the scheme if that is the choice. */
  function partLook() {
    const o = Object.assign({}, partOpts, partDate()), mine = partOpts.color == null || partOpts.color === 'scheme' ? schemePart() : null;
    if (mine) o.palette = mine;
    o.color = mine ? 'scheme' : +partOpts.color || 0;
    return o;
  }
  /** Marks what follows the scheme in a part just made, and gives it the scheme's fonts. */
  function dressPart(shapes, look) {
    if (look.palette) OpenPubSchemes.eachIn(shapes, 1, (c, ref) => (!ref && look.palette.refs.has(c) ? { color: c, ref: look.palette.refs.get(c) } : null));
    const f = doc && doc.font_scheme;
    if (f && f.heading && f.body) for (const s of leaves(shapes)) for (const o of owners(s)) for (const p of o.paras) for (const r of p.runs) r.font = r.font === 'Georgia' ? f.heading : r.font === 'Calibri' ? f.body : r.font;
  }
  function insertPart(id) {
    if (!doc) return null;
    commitEdit();
    const L = layoutOf(current);
    const look = partLook(), made = OpenPubParts.build(id, { W: doc.width, H: doc.height, left: L.left, top: L.top, right: L.right, bottom: L.bottom }, look);
    if (!made) return null;
    const border = /^b-/.test(id) && !!made.page, was = border ? bordersOf(current).concat(spentBorders(current)) : [];
    if (was.some((s) => s.locked)) { showNotes(["This page's border is locked in place. Right-click it and choose Unlock first."], 5000); return null; }
    dressPart(made.shapes, look);
    for (const s of made.shapes) s.seq = nextSeq++;
    const u = union(made.shapes.map(aabb));
    const part = made.shapes.length === 1 ? made.shapes[0] : { kind: 'group', shape_type: 0, x: u.x, y: u.y, w: u.w, h: u.h, children: made.shapes };
    if (/^b-/.test(id) && made.page) part.role = 'pageborder'; // (Page Design > Page border knows it)
    if (made.wrap) part.wrap = made.wrap; else delete part.wrap; // (text makes way for it, as in Publisher)
    if (!made.page) {
      const p = visibleSpot(u.w, u.h), room = doc.width - L.left - L.right;
      // (a wide one goes between the margins; a tall one not over the foot of the page)
      if (u.w > room * 0.95) p.x = L.left + (room - u.w) / 2;
      if (made.foot) p.y = doc.height; // (its place is worked out below)
      p.y = Math.max(Math.min(L.top, doc.height - u.h), Math.min(p.y, doc.height - L.bottom - u.h));
      shift(part, p.x - u.x, p.y - u.y);
    }
    // (a page has one border: the new one takes the old one's place, in the same step to undo)
    addShape(part, false, was.length ? () => dropBorders(current, was) : null);
    const fonts = new Set(), page = current;
    for (const s of leaves([part])) for (const o of owners(s)) for (const pa of o.paras) for (const r of pa.runs) fonts.add(r.font);
    meetFonts([...fonts]).then((met) => { if (met && doc.pages[page] && !editing) rerender(page); });
    return part;
  }
  // ---- page parts of one's own (0.3.84) ------------------------------------------------------
  // The program keeps them (app/src/blocks.rs), one file each, and sends the list; one put on a
  // page comes back as objects pasted from another window do (clipAnswer).
  const own = { parts: [], school: false, deleting: null, renaming: null, typed: null };
  const ownAsk = () => { if (doc) send({ cmd: 'parts' }); };
  /** The list from the program, after it was asked for or after one was saved or deleted. */
  function ownParts(r) {
    if (!r || !Array.isArray(r.parts)) return;
    const was = JSON.stringify([own.parts.map((p) => [p.id, p.stamp]), own.school]);
    own.parts = r.parts.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.shapes) && p.shapes.length);
    own.school = !!r.school;
    if (r.saved) showNotes([`"${r.saved}" is saved. It is at the top of Insert > Page parts, in every publication.`], 6000);
    if (r.deleted) showNotes([`"${r.deleted}" is deleted from the page parts. Pages it is on keep it.`], 5000);
    if (r.renamed) showNotes([`"${r.renamed.from}" is now called "${r.renamed.to}".`], 5000);
    if (r.error) showNotes([r.error]);
    if (partAskOpen()) partCheck();
    const now = r.renamed && own.parts.find((p) => p.id === r.renamed.id);
    if (!$('partpop').hidden && $('partpop').dataset.kind === 'page' && (r.deleted || r.renamed || r.error || JSON.stringify([own.parts.map((p) => [p.id, p.stamp]), own.school]) !== was)) refillParts('page', now ? `[data-own="${now.id}"]` : own.renaming ? '#partrename' : null);
  }
  /** Puts one of them on the page: in view, all of it selected. */
  function insertOwn(id) {
    if (!doc || busy) return;
    commitEdit();
    if (clipAsk.pending) clearTimeout(clipAsk.pending.timer);
    const token = ++clipAsk.n, otherwise = () => { showNotes(["This page part can't be read. It may have been deleted."]); ownAsk(); };
    clipAsk.pending = { token, otherwise, place: true, timer: setTimeout(() => clipAnswer(token, null), 20000) };
    send({ cmd: 'partTake', token, id });
  }
  function placeOwn(res) {
    const page = current;
    if (res.fonts && typeof res.fonts === 'object' && doc.fonts) for (const f in res.fonts) if (!(f in doc.fonts)) doc.fonts[f] = res.fonts[f];
    const list = res.shapes.map(clone);
    dropPageLinks(list);
    for (const s of list) reseq(s);
    const u = union(list.map(aabb)), p = visibleSpot(u.w, u.h);
    // (one that is nearly as wide as the page keeps its place across it)
    if (u.w > doc.width * 0.7 && Math.abs(res.width - doc.width) < 1) p.x = u.x;
    for (const s of list) shift(s, p.x - u.x, p.y - u.y);
    restory(list);
    pushUndo(page);
    // (several objects are one part: they move together, and can be ungrouped)
    const one = list.length === 1 ? list[0] : { seq: nextSeq++, kind: 'group', shape_type: 0, x: p.x, y: p.y, w: u.w, h: u.h, children: list };
    for (const s of list) { delete s.from_master; delete s.locked; }
    insertShapes(page, [one]);
    sel = { page, shape: one, shapes: [one] };
    textSel = null;
    cellSel = null;
    cropMode = false;
    rerender(page);
    showSel();
    updateButtons();
    syncToolbar();
    if (u.w > doc.width + 1 || u.h > doc.height + 1) showNotes(['This part is bigger than the page. Drag a corner to make it smaller.'], 7000);
  }
  const partAskOpen = () => !$('partask').hidden;
  /** "Save as a page part": asks for a name for what is selected. */
  function partAsk() {
    if (!doc || busy || !sel) return;
    commitEdit();
    if (!sel) return;
    const words = sel.shapes.map((s) => s.wordart ? s.wordart.text : leaves([s]).map(textOfShape).find((t) => String(t || '').trim()) || '').find((t) => String(t || '').trim());
    $('partname').value = String(words || '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
    $('partschool').checked = false;
    $('partask').hidden = false;
    partCheck();
    ownAsk();
    $('partname').focus();
    $('partname').select();
  }
  const partFileName = (t) => t.replace(/[\\/:*?"<>|]/g, '').trim().replace(/^\.+|\.+$/g, '').trim();
  function partCheck() {
    $('partschoolrow').hidden = !own.school;
    if (!own.school) $('partschool').checked = false;
    const name = partFileName($('partname').value).toLowerCase(), school = $('partschool').checked;
    const taken = !!name && own.parts.some((p) => p.school === school && p.name.toLowerCase() === name);
    $('partsay').textContent = taken ? 'There is already a page part with this name. Saving replaces it.' : '';
    $('partok').textContent = taken ? 'Replace' : 'Save';
    $('partok').disabled = !name;
  }
  function answerPart(what) {
    const name = partFileName($('partname').value);
    if (what === 'save' && !name) { $('partname').focus(); return; }
    $('partask').hidden = true;
    if (what === 'save') savePart(name, $('partschool').checked);
    view.focus();
  }
  function savePart(name, school) {
    if (!doc || !sel) return false;
    const list = selOrdered(), shapes = clone(list);
    unlinkCopies(list, shapes, sel.page);
    for (const s of shapes) { delete s.from_master; delete s.locked; delete s.hidden; }
    send({ cmd: 'partSave', name, school: !!school, doc: JSON.stringify({ width: doc.width, height: doc.height, pages: [{ shapes }] }) });
    return true;
  }
  function partKey(e) {
    const stops = ['partname', 'partschool', 'partok', 'partcancel'].map($).filter((b) => !b.disabled && b.offsetParent);
    if (e.key === 'Escape') { e.preventDefault(); answerPart('cancel'); }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); answerPart('save'); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const at = stops.indexOf(document.activeElement);
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else if ((e.ctrlKey || e.metaKey) && !['a', 'c', 'v', 'x', 'z', 'y'].includes(e.key.toLowerCase())) e.preventDefault();
  }
  /** A part in the menu while it is being renamed: a box with its name. */
  function renameRow(part) {
    const row = mk('div', 'partsure ren'), box = mk('input'), ok = mk('button', '', 'Rename'), no = mk('button', '', 'Cancel'), why = mk('p');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', `Rename "${part.name}"${part.school ? ' for the whole school' : ''}`);
    box.id = 'partrename';
    box.dataset.esc = '1';
    box.type = 'text';
    box.maxLength = 60;
    box.autocomplete = 'off';
    box.spellcheck = false;
    box.value = own.typed == null ? part.name : own.typed;
    box.setAttribute('aria-label', 'New name of the page part');
    ok.dataset.ren = 'yes';
    no.dataset.ren = 'no';
    why.setAttribute('role', 'alert');
    const stop = () => { own.renaming = own.typed = null; refillParts('page', `[data-own="${part.id}"]`); };
    const go = () => {
      const name = partFileName(box.value);
      if (name === part.name) { stop(); return; }
      const same = own.parts.find((p) => p !== part && p.school === part.school && p.name.toLowerCase() === name.toLowerCase());
      if (!name || same) {
        why.textContent = same ? `There is already a page part called "${same.name}".` : 'Type a name first.';
        box.focus();
        return;
      }
      own.renaming = own.typed = null;
      ok.disabled = true;
      send({ cmd: 'partRename', id: part.id, name });
    };
    box.addEventListener('input', () => { own.typed = box.value; why.textContent = ''; });
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter') { if (!ok.disabled) go(); } else stop();
    });
    ok.addEventListener('click', (e) => { e.stopPropagation(); go(); });
    no.addEventListener('click', (e) => { e.stopPropagation(); stop(); });
    row.append(box, ok, no, why);
    return row;
  }
  /** The person's own parts and the school's, at the top of the Page parts menu. */
  function fillOwn(pop) {
    for (const [title, list] of [['Your own', own.parts.filter((p) => !p.school)], ['From your school', own.parts.filter((p) => p.school)]]) {
      const mine = title === 'Your own';
      if (!list.length && !mine) continue;
      pop.appendChild(mk('h3', '', title));
      const cells = mk('div', 'partcells');
      for (const part of list) {
        if (own.deleting === part.id) {
          const row = mk('div', 'partsure'), yes = mk('button', '', 'Delete'), no = mk('button', '', 'Keep it');
          row.setAttribute('role', 'group');
          row.append(mk('span', '', `Delete "${part.name}"${part.school ? ' for the whole school' : ''}?`), yes, no);
          yes.dataset.sure = 'yes';
          no.dataset.sure = 'no';
          yes.addEventListener('click', (e) => { e.stopPropagation(); own.deleting = null; send({ cmd: 'partDelete', id: part.id }); });
          no.addEventListener('click', (e) => { e.stopPropagation(); own.deleting = null; refillParts('page', `[data-own="${part.id}"]`); });
          cells.appendChild(row);
          continue;
        }
        if (own.renaming === part.id) { cells.appendChild(renameRow(part)); continue; }
        const cell = mk('div', 'partown'), b = mk('button', 'part'), pic = mk('span', 'partpic');
        b.dataset.own = part.id;
        b.title = 'Put this on the page: ' + part.name;
        b.append(pic, mk('span', '', part.name));
        b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); insertOwn(part.id); });
        cell.appendChild(b);
        if (mine || own.school) {
          cell.classList.add('mayedit');
          const r = mk('button', 'partren', '✎');
          r.title = `Rename "${part.name}"…`;
          r.setAttribute('aria-label', 'Rename ' + part.name);
          r.addEventListener('click', (e) => { e.stopPropagation(); own.deleting = null; own.renaming = part.id; own.typed = null; refillParts('page', '#partrename'); $('partrename').select(); });
          cell.appendChild(r);
          const x = mk('button', 'partdel', '×');
          x.title = `Delete "${part.name}"…`;
          x.setAttribute('aria-label', 'Delete ' + part.name);
          x.addEventListener('click', (e) => { e.stopPropagation(); own.renaming = null; own.deleting = part.id; refillParts('page', '[data-sure="no"]'); });
          cell.appendChild(x);
        }
        cells.appendChild(cell);
        try {
          const shapes = clone(part.shapes);
          drawPart(pic, shapes, false, { fonts: part.fonts, imageUrl: (i) => `partimg/${part.id}/${i}?v=${part.stamp}` });
        } catch (e) { /* (its name alone) */ }
      }
      if (list.length) pop.appendChild(cells);
      if (mine) {
        const save = mk('button', '', sel ? "Save what's selected as a page part…" : 'To add one, select something on the page first');
        save.id = 'partsave';
        save.disabled = !sel;
        save.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); partAsk(); });
        pop.appendChild(save);
      }
    }
  }
  /** Fills the menu again, where it was scrolled to. */
  function refillParts(kind, focus) {
    const pop = $('partpop'), y = pop.scrollTop;
    fillParts(kind);
    pop.scrollTop = y;
    const f = focus && pop.querySelector(focus);
    if (f) f.focus({ preventScroll: true });
  }
  /** Fills the menu under one of the four buttons: the colours, a calendar's month, and a
   * picture of each part in those colours. */
  function fillParts(kind) {
    const pop = $('partpop'), P = OpenPubParts, M = P.MENUS[kind], when = partDate(), T = partOpts.cy ? P.CY : P.EN;
    pop.textContent = '';
    pop.dataset.kind = kind;
    pop.setAttribute('aria-label', M.title);
    const again = (focus) => refillParts(kind, focus);
    if (kind === 'page') {
      fillOwn(pop);
      pop.appendChild(mk('h3', '', 'Ready made, in these colours'));
    }
    const colors = mk('div', 'partcolors');
    colors.setAttribute('role', 'radiogroup');
    colors.setAttribute('aria-label', 'Colour');
    const look = partLook(), mine = schemePart();
    [...(mine ? [['scheme', mine]] : []), ...P.COLORS.entries()].forEach(([i, c]) => {
      const b = mk('button', '');
      b.title = c.name;
      b.dataset.color = i;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', c.name);
      b.setAttribute('aria-checked', String(i === look.color));
      b.style.background = `linear-gradient(135deg, ${c.d} 50%, ${c.m} 50%)`;
      b.addEventListener('click', (e) => { e.stopPropagation(); partOpts.color = i; again(`[data-color="${i}"]`); });
      colors.appendChild(b);
    });
    pop.appendChild(colors);
    if (M.dates) {
      const row = mk('div', 'partwhen');
      const list = (id, label, items, value, set) => {
        const l = mk('label', '', label + ' '), s = mk('select', '');
        s.id = id;
        items.forEach((t, i) => { const o = mk('option', '', t); o.value = String(i); s.appendChild(o); });
        s.value = String(value);
        s.addEventListener('change', () => { set(+s.value); again('#' + id); });
        l.appendChild(s);
        row.appendChild(l);
      };
      list('calmonth', 'Month', T.months, when.month, (v) => { partOpts.month = v; });
      const l = mk('label', '', 'Year '), y = mk('input', '');
      Object.assign(y, { id: 'calyear', type: 'number', min: '1900', max: '2200', value: String(when.year) });
      y.addEventListener('change', () => { const v = Math.round(+y.value); partOpts.year = v >= 1900 && v <= 2200 ? v : when.year; again('#calyear'); });
      y.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); y.dispatchEvent(new Event('change')); } });
      l.appendChild(y);
      row.appendChild(l);
      list('calstart', 'Week starts', ['Monday', 'Sunday'], partOpts.sunday ? 1 : 0, (v) => { partOpts.sunday = v === 1; });
      list('callang', 'In', ['English', 'Welsh'], partOpts.cy ? 1 : 0, (v) => { partOpts.cy = v === 1; });
      pop.appendChild(row);
      if (anyCalendar()) {
        const b = mk('button', 'calthis', 'Change the calendar already on this page…');
        b.id = 'calthis';
        b.title = 'Another month or year for it, in its own colours';
        b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); calAsk(); });
        pop.insertBefore(b, pop.firstChild);
      }
    }
    for (const [title, parts] of M.groups) {
      pop.appendChild(mk('h3', '', title));
      const cells = mk('div', 'partcells');
      if (parts.some((p) => /^b-/.test(p.id))) {
        const b = mk('button', 'part'), pic = mk('span', 'partpic');
        b.dataset.part = 'none';
        b.title = 'Takes the border off this page';
        b.disabled = !doc || !bordersOf(current).length;
        pic.innerHTML = borderPicture('none');
        b.append(pic, mk('span', '', 'No border'));
        b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); setPageBorder('none'); });
        cells.appendChild(b);
      }
      for (const part of parts) {
        const b = mk('button', 'part'), pic = mk('span', 'partpic');
        b.dataset.part = part.id;
        b.title = 'Put this on the page: ' + part.name;
        b.append(pic, mk('span', '', part.name));
        b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); insertPart(part.id); });
        cells.appendChild(b);
        try { partPicture(pic, part, kind, look); } catch (e) { /* (its name alone) */ }
      }
      pop.appendChild(cells);
      if (parts.some((p) => /^b-/.test(p.id))) {
        const b = mk('button', '', 'More borders: lines, pictures, colour and width…');
        b.id = 'moreborders';
        b.title = 'Page Design > Page border';
        b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); openRibbonMenu('page', 'pgborder'); });
        pop.appendChild(b);
      }
    }
  }
  /** A small picture of a part, as it would come on an A4 page. */
  function partPicture(pic, part, kind, opts) {
    // (bars and headings as on a narrow page, or they would be too thin to make out)
    const side = kind === 'page' || (kind === 'border' && part.on !== 'page') ? 150 : 36, W = 595, H = 842;
    const { shapes, page } = OpenPubParts.build(part.id, { W, H, left: side, right: side, top: 36, bottom: 36 }, opts);
    dressPart(shapes, opts);
    drawPart(pic, shapes, page);
  }
  /** Draws objects small, in a menu (`from`: their fonts and pictures, when not this publication's). */
  function drawPart(pic, shapes, page, from) {
    const W = 595, H = 842;
    let seq = 1000000;
    const number = (s) => { s.seq = seq++; (s.children || []).forEach(number); };
    shapes.forEach(number);
    const u = page ? { x: 0, y: 0, w: W, h: H } : union(shapes.map(aabb)), pad = page ? 0 : 3;
    for (const s of shapes) shift(s, pad - u.x, pad - u.y);
    const w = u.w + 2 * pad, h = u.h + 2 * pad, z = Math.min(112 / w, 78 / h);
    // (hairlines would vanish at this size)
    for (const s of shapes) if (s.table) for (const c of s.table.cells) for (const b of c.borders) if (b) b.width = Math.max(b.width, 0.6 / z);
    const wrap = OpenPub.renderPage({ width: w, height: h, pages: [{ name: '', number: 1, shapes }], images: [], fonts: Object.assign({}, from && from.fonts, doc && doc.fonts), default_tab: 36 }, 0, { scale: z / PX, imageUrl: (from && from.imageUrl) || imageUrl });
    drawFrames(wrap, 0);
    wrap.setAttribute('aria-hidden', 'true');
    if (!page) for (const e of wrap.querySelectorAll('.op-page')) { e.style.background = 'transparent'; e.style.boxShadow = 'none'; }
    pic.classList.toggle('sheet1', page);
    pic.appendChild(wrap);
    wrap.opFinish();
  }

  function insertPicture() {
    replaceTarget = null;
    if (!quiet) send({ cmd: 'addPicture', many: true });
  }

  // ---- clipboard ---------------------------------------------------------------------------

  function plainText(list) {
    const out = [];
    for (const s of list) for (const o of owners(s)) for (const p of o.paras) out.push(p.runs.map((r) => (r.object ? '' : r.text)).join(''));
    return out.join('\n').trim();
  }
  /** Copies the selected shapes (and cuts them with `cut`). */
  /** The selected cells as a table of their own, where they are on the page. */
  function cellsTable(rg) {
    const sh = rg.shape, t = sh.table, sum = (l) => l.reduce((a, b) => a + b, 0);
    const cols = t.cols.slice(rg.c0, rg.c1 + 1), rows = t.rows.slice(rg.r0, rg.r1 + 1);
    const cells = clone(rangeCells(rg)).map((c) => Object.assign(c, { r0: Math.max(0, c.r0 - rg.r0), r1: Math.min(rows.length - 1, c.r1 - rg.r0), c0: Math.max(0, c.c0 - rg.c0), c1: Math.min(cols.length - 1, c.c1 - rg.c0) }));
    return { kind: 'table', shape_type: sh.shape_type, seq: nextSeq++, x: sh.x + sum(t.cols.slice(0, rg.c0)), y: sh.y + sum(t.rows.slice(0, rg.r0)), w: sum(cols), h: sum(rows), table: Object.assign(clone(Object.assign({}, t, { cells: [] })), { cols, rows, cells }) };
  }
  /** Copied cells put into the selected ones, from the first of them on: the words go, the look of
   * the cells stays. */
  function pasteCells() {
    const from = clip.shapes[0].table, at = { r: cellSel.r0, c: cellSel.c0 };
    let left = 0;
    tableEdit((t) => {
      const hit = new Set();
      for (const c of from.cells) {
        const to = cellAt(t, at.r + c.r0, at.c + c.c0);
        if (!to || hit.has(to)) { if (hasText(c)) left++; continue; }
        hit.add(to);
        to.paras = clone(c.paras);
      }
    });
    if (left) showNotes(['Some of the copied cells had no room here. Press Ctrl+Z, add rows or columns, and paste again.'], 8000);
  }
  function copySel(cut) {
    if (!sel) return false;
    commitEdit();
    if (cellsHere()) {
      // (cells: a small table of just those, and Cut empties them, 0.4.12)
      const part = cellsTable(cellSel);
      clip = { shapes: [part], cells: true, page: sel.page, text: plainText([part]), n: 0, cut: false, time: Date.now(), id: newClipId(), pub: pubMark };
      shareClip();
      if (cut) clearCells();
      return true;
    }
    const list = selOrdered();
    clip = { shapes: clone(list), page: sel.page, text: plainText(list), n: 0, cut: !!cut, time: Date.now(), id: newClipId(), pub: pubMark };
    unlinkCopies(list, clip.shapes, sel.page);
    shareClip();
    if (cut) removeSelected();
    return true;
  }

  // ---- copying between OpenPub windows ----------------------------------------------------------
  // What is copied stays in this window's memory, which is all a paste in the same window needs.
  // Another window is another program running, and a publication's pictures live in its program:
  // so the program also keeps the copy, with its pictures, in a file of its own (app/src/clip.rs),
  // and the window that pastes asks its program whether the clipboard still holds a copy of
  // objects from an OpenPub window (askClip) - its own, which it has, or another's, which the
  // program reads and hands over.
  const SHAPE_CLIP = 'application/x-openpub-shapes';
  const newClipId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  function shareClip() {
    if (!clip || !doc) return;
    try {
      send({ cmd: 'clipCopy', id: clip.id, doc: JSON.stringify({ width: doc.width, height: doc.height, pages: [{ shapes: clip.shapes }] }) });
    } catch (e) { /* the copy still works in this window */ }
  }
  /** Tells the program that the copy is on the clipboard now (a moment after the copy event,
   * when Windows has it). */
  function markClip() {
    const id = clip && clip.id;
    if (id) setTimeout(() => send({ cmd: 'clipMark', id }), 150);
  }
  const clipAsk = { n: 0, pending: null };
  /** Pastes the objects copied in an OpenPub window if that is what the clipboard holds - else
   * does `otherwise`. `mark`: the id a paste brought with it, if any. */
  function askClip(mark, otherwise) {
    if (!doc) { otherwise(); return; }
    if (mark && clip && clip.id === mark) { pasteClip(); return; } // (this window's own copy)
    if (clipAsk.pending) { clearTimeout(clipAsk.pending.timer); clipAsk.pending = null; }
    const token = ++clipAsk.n;
    // (the program answers at once; if it never does, the paste goes ahead without it)
    clipAsk.pending = { token, otherwise, timer: setTimeout(() => clipAnswer(token, null), 4000) };
    send({ cmd: 'clipPaste', token, have: clip ? clip.id : '', mark: mark || '' });
  }
  function clipAnswer(token, res) {
    const p = clipAsk.pending;
    if (!p || p.token !== token) return;
    clearTimeout(p.timer);
    clipAsk.pending = null;
    if (editing || !doc) return;
    // (which way up its pictures are: photos in a Publisher file are shown as they are stored, 0.4.17)
    if (res && Array.isArray(res.images) && doc.images) res.images.forEach((im, i) => { doc.images[res.offset + i] = im; });
    if (p.place && res && Array.isArray(res.shapes) && res.shapes.length) placeOwn(res);
    else if (res && res.local && clip) pasteClip();
    else if (res && Array.isArray(res.shapes) && res.shapes.length) pasteShapes(res);
    else p.otherwise();
  }
  /** Pastes objects copied in another OpenPub window: where they were on their own page, as far
   * as this page has room for them there (each further paste a little down and to the right). */
  let foreign = { id: '', n: 0 };
  function pasteShapes(res) {
    commitEdit();
    const page = current;
    // (the line heights of fonts this publication hasn't met yet)
    if (res.fonts && typeof res.fonts === 'object' && doc.fonts) for (const k in res.fonts) if (!(k in doc.fonts)) doc.fonts[k] = res.fonts[k];
    pushUndo(page);
    if (foreign.id !== res.id) foreign = { id: res.id, n: 0 };
    const copies = res.shapes.map((s) => {
      const c = clone(s);
      dropPageLinks([c]);
      reseq(c);
      return c;
    });
    const b = union(copies.map(aabb));
    const fit = (lo, size, room, by) => Math.max(0, Math.min(lo + by, room - size)) - lo;
    const dx = fit(b.x, b.w, doc.width, 12 * foreign.n), dy = fit(b.y, b.h, doc.height, 12 * foreign.n);
    if (dx || dy) for (const c of copies) shift(c, dx, dy);
    foreign.n++;
    restory(copies);
    insertShapes(page, copies);
    sel = { page, shape: copies[copies.length - 1], shapes: copies };
    textSel = null;
    cellSel = null;
    cropMode = false;
    rerender(page);
    updateButtons();
    syncToolbar();
  }
  /** Pastes the copied shapes onto the current page; they get new ids. */
  function pasteClip() {
    if (!clip || !doc) return;
    commitEdit();
    if (clip.cells && cellsHere()) { pasteCells(); return; }
    const page = current;
    pushUndo(page);
    clip.n++;
    const off = page === clip.page ? 12 * (clip.n - (clip.cut ? 1 : 0)) : 0;
    // (copied beside the page: onto the page it goes)
    const onto = isPark(clip.page) ? ontoPage(union(clip.shapes.map(aabb))) : [off, off];
    const copies = clip.shapes.map((s) => {
      const c = clone(s);
      reseq(c);
      if (clip.pub !== pubMark) dropPageLinks([c]);
      if (onto[0] || onto[1]) shift(c, onto[0], onto[1]);
      return c;
    });
    restory(copies);
    insertShapes(page, copies);
    sel = { page, shape: copies[copies.length - 1], shapes: copies };
    textSel = null;
    cellSel = null;
    cropMode = false;
    rerender(page);
    updateButtons();
    syncToolbar();
  }
  /** Text from another program becomes a new text box (`paras`: with its look, when it has one). */
  function pasteText(text, paras) {
    text = String(text).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (!text.trim() || !doc) return;
    const lines = text.split('\n');
    const longest = Math.max(...lines.map((l) => l.length));
    const w = Math.max(72, Math.min(doc.width * 0.6, longest * 6.4 + 12));
    const perLine = Math.max(1, Math.floor((w - 12) / 6.4));
    const n = lines.reduce((a, l) => a + Math.max(1, Math.ceil(l.length / perLine)), 0);
    const h = Math.min(doc.height * 0.8, n * 15 + 10);
    const p = visibleSpot(w, h);
    const body = newTextBody(text);
    if (paras && paras.length) body.paras = paras;
    addShape({ kind: 'text', shape_type: 202, x: p.x, y: p.y, w, h, text: body }, false);
  }
  /** Ctrl+V outside text: shapes copied in OpenPub since the clipboard last changed elsewhere, else
   * text (`look`: with its look, from pastedLook). */
  function handlePaste(text, look) {
    if (editing || !doc) return;
    if (clip && clip.time > extClipTime) pasteClip();
    else if (text && text.trim()) pasteText(text, look ? look.build(Object.assign({}, DEFAULT_RUN, { size: 12 }), null) : null);
    else if (clip) pasteClip();
  }
  let pasteTimer = 0;
  window.addEventListener('copy', (e) => {
    const t = e.target;
    if (editing || (t && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) { extClipTime = Date.now(); return; }
    if (clip && Date.now() - clip.time < 1000) {
      // other programs get the text of the copied shapes; OpenPub's windows, which copy it is
      e.clipboardData.setData('text/plain', clip.text);
      e.clipboardData.setData(SHAPE_CLIP, clip.id);
      e.preventDefault();
      markClip();
    }
  });
  window.addEventListener('cut', (e) => {
    const t = e.target;
    if (editing || (t && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) { extClipTime = Date.now(); return; }
    if (clip && Date.now() - clip.time < 1000) {
      e.clipboardData.setData('text/plain', clip.text);
      e.clipboardData.setData(SHAPE_CLIP, clip.id);
      e.preventDefault();
      markClip();
    }
  });
  window.addEventListener('paste', (e) => {
    const t = e.target;
    if (editing || (t && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'))) return;
    e.preventDefault();
    clearTimeout(pasteTimer);
    pasteTimer = 0;
    // (not on the page behind a box)
    if (document.querySelector('[aria-modal=true]:not([hidden], [hidden] *)')) return;
    if (busy) { stillBusy(); return; }
    pasteOnPage(e.clipboardData || window.clipboardData);
  });
  /** With cells selected and no cursor: puts the cursor in the first of them, for words to go there
   * (0.4.14: they came as a text box over the table). */
  function typeInCells() {
    const c = cellsHere();
    // (not cells left selected on a page that was scrolled past)
    if (editing || !c || !(isPark(c.page) || rowOf(current).includes(c.page))) return false;
    return editCell(c.page, c.shape, rangeCells(c)[0], null);
  }
  /** Pastes on the page (not in text) what is on the clipboard: { getData, files }. */
  function pasteOnPage(cd) {
    const text = cd.getData('text/plain');
    // a picture (a screenshot, a picture copied from a web page): when there's no text with it
    const pic = !text.trim() && doc && !(clip && clip.time > extClipTime) && [...(cd.files || [])].find((f) => /^image\//.test(f.type));
    let look = null;
    if (!pic) try { look = pastedLook(cd); } catch (err) { look = null; }
    // objects copied in an OpenPub window (this one or another) come first
    askClip(cd.getData(SHAPE_CLIP), () => {
      if (pic) { pastePicture(pic); return; }
      // (cells copied in Excel come as a table; not when something was copied here since)
      let cells = null;
      if (!editing && !(clip && clip.time > extClipTime)) try { cells = !cd.getData(TEXT_CLIP) && OpenPubPaste.tableOf(cd.getData('text/html') || '', { fonts: systemFonts || [] }, [60, 30]); } catch (err) { cells = null; }
      if (cells) pasteTable(cells);
      else if ((text || (look && look.plain) || '').trim() && !(clip && clip.time > extClipTime) && typeInCells()) pasteTyped(cd);
      else handlePaste(text || (look && look.plain) || '', look && look.styled ? look : null);
    });
  }
  window.addEventListener('blur', () => { extClipTime = Date.now(); });
  /** The clipboard as a paste event gives it, for the Paste button. (Test runs have one of their
   * own: they must not see, or change, what the person at the computer has copied.) */
  let testClip = null;
  async function readClipboard() {
    if (window.OPENPUB_OUT != null) return testClip || { getData: () => '', files: [] };
    const got = {}, files = [];
    for (const item of await navigator.clipboard.read()) {
      for (const t of item.types) {
        if (/^image\//.test(t)) files.push(await item.getType(t));
        else if (t === 'text/plain' || t === 'text/html') got[t] = await (await item.getType(t)).text();
      }
    }
    const flat = (t) => String(t || '').replace(/\r\n?/g, '\n');
    if (textClip && flat(got['text/plain']) === flat(textClip.plain)) got[TEXT_CLIP] = textClip.own;
    return { getData: (t) => got[t] || '', files };
  }
  /** The Paste button: as Ctrl+V does it. `plainOnly`: just the words, looking like those around. */
  async function pasteButton(plainOnly) {
    if (!doc || busy) return;
    plainOnly = plainOnly === true;
    if (!editing) resumeTyping();
    const typing = editing;
    const read = async () => {
      try { return await readClipboard(); } catch (_) { return null; }
    };
    const cant = () => showNotes(['OpenPub could not read what was copied. Press Ctrl+V to paste it.'], 6000);
    if (typing) {
      const cd = await read();
      if (!cd) { cant(); return; }
      // (the typing may have ended while Windows was answering)
      if (editing === typing) pasteTyped(cd, plainOnly);
      return;
    }
    if (plainOnly) {
      const cd = await read();
      if (cd && !editing) { if (cd.getData('text/plain').trim()) { if (typeInCells()) pasteTyped(cd, true); else pasteText(cd.getData('text/plain'), null); } else showNotes(['There are no words in what was copied.'], 5000); } else if (!cd) cant();
      return;
    }
    // objects copied in an OpenPub window come first (the program can tell: askClip)
    askClip('', async () => {
      // shapes copied here since the clipboard last changed elsewhere: no need to read it
      if (clip && clip.time > extClipTime) { pasteClip(); return; }
      const cd = await read();
      if (editing || !doc) return;
      if (cd && (cd.getData('text/plain').trim() || cd.getData('text/html') || cd.files.length)) pasteOnPage(cd);
      else if (clip) pasteClip();
      else if (!cd) cant();
      else showNotes(['There is nothing to paste yet: copy something first.'], 5000);
    });
  }
  /** Copy and Cut while typing: the selected words, as Ctrl+C and Ctrl+X do it (0.4.9: the buttons
   * took the whole text box). */
  function copyWords(cut) {
    const c = caretNow();
    if (!c || (c.a.p === c.b.p && c.a.o === c.b.o)) { showNotes([`Select the words to ${cut ? 'cut' : 'copy'} first.`], 4000); return; }
    extClipTime = Date.now();
    if (window.OPENPUB_OUT != null) {
      // (a test must not change what the person at the computer has on the clipboard)
      const dt = new DataTransfer();
      editing.flow.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
      const had = Object.fromEntries([...dt.types].map((t) => [t, dt.getData(t)]));
      testClip = { getData: (t) => had[t] || '', files: [] };
    } else if (!document.execCommand('copy')) {
      showNotes([`OpenPub could not copy the words. Press Ctrl+${cut ? 'X' : 'C'}.`], 6000);
      return;
    }
    if (cut) deletePiece();
  }
  function copyButton(cut) {
    if (!editing) resumeTyping();
    if (editing) { copyWords(cut); return; }
    if (!copySel(cut)) return;
    // (a test must not change what the person at the computer has on the clipboard)
    if (window.OPENPUB_OUT != null) return;
    // as Ctrl+C does it: the copy event puts the words, and which copy it is, on the clipboard
    let done = false;
    try { done = document.execCommand('copy'); } catch (_) { done = false; }
    if (done) return;
    try { if (navigator.clipboard && clip.text) navigator.clipboard.writeText(clip.text).then(markClip, () => {}); } catch (_) { /* not allowed */ }
  }

  // ---- pages -------------------------------------------------------------------------------

  function afterPages(to) {
    renumber();
    sel = null;
    textSel = null;
    cellSel = null;
    cropMode = false;
    hideSel();
    buildThumbs();
    build();
    goTo(to);
    updateButtons();
  }
  /** A new empty page to go after page `i`, with its master page. */
  function pageAfter(i) {
    const cur = doc.pages[i];
    const master = cur ? clone(cur.shapes.filter((s) => s.from_master)) : [];
    const page = { name: '', number: 0, master: masterOf(i), shapes: master };
    // (after a first page that is different, a new page is like the ones that follow)
    const next = i === 0 && firstIsDifferent() ? doc.pages[1] : null;
    if (next) { page.master = next.master; page.shapes = clone(next.shapes.filter((s) => s.from_master)); }
    giveBg(page, masterEntry(page.master));
    return page;
  }
  /** A copy of page `i`, with everything on it. */
  function copyOfPage(i) {
    const copy = clone(doc.pages[i]);
    delete copy.section;
    delete copy.id; // (a link to the page goes to the page itself)
    // master items stay the master's; the page's own items are new shapes
    for (const s of copy.shapes) if (!s.from_master) reseq(s);
    const own = (pg) => pg.shapes.filter((s) => !s.from_master);
    unlinkCopies(own(doc.pages[i]), own(copy), i);
    return copy;
  }
  /** Insert > Page ▾ (0.4.10): several pages at once, after this page or before it. */
  function insertPages(n, before, copies) {
    if (!doc || busy) return;
    n = Math.max(1, Math.min(50, Math.round(n) || 1));
    commitEdit();
    const sides = sidesKept();
    pushUndo(null);
    if (copies) { // (0.4.16: this page's things on each of them)
      const add = Array.from({ length: n }, () => copyOfPage(current)), to = before ? current : current + 1;
      doc.pages.splice(to, 0, ...add);
      settleSides(sides);
      afterPages(to);
      showNotes([n > 1 ? `${n} copies of the page added.` : 'A copy of the page added.'], 3000);
      return;
    }
    const at = before ? current : current + 1, cur = doc.pages[current];
    // (one put before a page has that page's master page; pages already there keep theirs)
    // ("Different first page": the first of them is the front page now, the rest and the old one follow it)
    // (only when that was chosen: a page 1 with a master page of its own for another reason keeps it)
    const front = before && current === 0 && firstIsDifferent() ? masterEntry(masterOf(0)) : null;
    const rest = front && front.first && masterOf(1) > 0 ? doc.pages[1] : null;
    const like = (_, i) => {
      if (!before) return pageAfter(current);
      const src = rest && i ? rest : cur, pg = { name: '', number: 0, master: src.master, shapes: clone(src.shapes.filter((s) => s.from_master)) };
      giveBg(pg, masterEntry(pg.master));
      return pg;
    };
    const add = Array.from({ length: n }, like);
    doc.pages.splice(at, 0, ...add);
    if (rest) useMaster([n], rest.master);
    settleSides(sides);
    afterPages(at);
    if (n > 1) showNotes([`${n} pages added.`], 3000);
  }
  function addPage() {
    commitEdit();
    const sides = sidesKept();
    pushUndo(null);
    doc.pages.splice(current + 1, 0, pageAfter(current));
    settleSides(sides);
    afterPages(current + 1);
  }
  function duplicatePage() {
    if (!doc) return;
    commitEdit();
    const sides = sidesKept();
    pushUndo(null);
    doc.pages.splice(current + 1, 0, copyOfPage(current));
    settleSides(sides);
    afterPages(current + 1);
  }
  function deletePage() {
    if (doc.pages.length <= 1) return;
    commitEdit();
    const sides = sidesKept();
    pushUndo(null);
    settleMasters();
    keepMasters([current]);
    passSection(current);
    doc.pages.splice(current, 1);
    settleSides(sides);
    afterPages(Math.min(current, doc.pages.length - 1));
  }
  function movePage(from, to) {
    if (!doc || from === to || to < 0 || to >= doc.pages.length || from < 0 || from >= doc.pages.length) return;
    commitEdit();
    const sides = sidesKept();
    pushUndo(null);
    passSection(from);
    const [p] = doc.pages.splice(from, 1);
    doc.pages.splice(to, 0, p);
    settleSides(sides);
    afterPages(to);
  }
  function renumber() {
    // (a section the publication now starts with is the publication's own numbering)
    const s = doc.pages[0] && doc.pages[0].section;
    if (s) { delete doc.pages[0].section; setSection(0, s.format, s.start); }
    doc.pages.forEach((p, i) => {
      p.number = i + 1;
      p.name = 'Page ' + (i + 1);
    });
    renumberLabels();
  }
  function renumberLabels() {
    $('pagecount').textContent = 'of ' + doc.pages.length;
  }

  // ---- document ----------------------------------------------------------------------------

  let noteTimer = 0;
  /** What to tell the user about how this publication opened: what couldn't be read, and whether
   * it comes from a newer OpenPub (its file format is one this version doesn't know). */
  /** What a Publisher file holds that OpenPub doesn't draw as Publisher does (doc.losses, counted
   * when the file was read), in words. */
  const LOSSES = {
    text: (n) => `The words of ${n} text box${n > 1 ? 'es' : ''} couldn't be read. Please keep the Publisher file.`,
    place: (n) => `${n} object${n > 1 ? 's' : ''} couldn't be placed on the page, and ${n > 1 ? 'are' : 'is'} missing. Please keep the Publisher file.`,
    picture: (n) => `${n} picture${n > 1 ? 's are' : ' is'} of a kind OpenPub can't draw, and ${n > 1 ? 'are' : 'is'} missing.`,
    picture_look: (n) => `${n} picture${n > 1 ? 's were' : ' was'} made lighter, darker or stronger in Publisher: ${n > 1 ? 'they are' : 'it is'} shown as the original picture.`,
    text_turned: (n) => `Text turned on its side in ${n} box${n > 1 ? 'es' : ''} is shown the right way up.`,
    // (told of in files saved before 0.3.97, which draws every WordArt shape)
    wordart_plain: () => null,
    wordart_near: () => null,
    // (since 0.3.99 only of lines and tables; in files saved before that, of any shape)
    shape_3d: (n) => `The 3-D effect on ${n} object${n > 1 ? "s isn't" : " isn't"} drawn. If this was saved in OpenPub 0.3.99 or older, open the Publisher file again to see ${n > 1 ? 'them' : 'it'} in 3-D.`,
    bevel: (n) => `The shaped edges (bevel) of ${n} WordArt, line or 3-D object${n > 1 ? "s aren't" : " isn't"} drawn.`,
    shadow_kind: (n) => `${n} shadow${n > 1 ? 's are' : ' is'} drawn as a plain shadow, not Publisher's soft or slanted one.`,
    // (files opened from Publisher and saved before 0.3.97, which reads them)
    effect: (n) => `Soft edges or a reflection on ${n} object${n > 1 ? 's were' : ' was'} left out when this was made from the Publisher file. Open the Publisher file again to have ${n > 1 ? 'them' : 'it'}.`,
    object: (n) => `${n} object${n > 1 ? 's' : ''} from another program (a chart or spreadsheet, for example) ${n > 1 ? 'are' : 'is'} shown as ${n > 1 ? 'pictures' : 'a picture'} and can't be edited.`,
    link: (n) => `${n} link${n > 1 ? 's' : ''} to a file or to a missing page ${n > 1 ? "aren't" : "isn't"} kept (links to web and e-mail addresses and to pages are).`,
  };
  function lossNotes() {
    const out = [];
    for (const [what, n] of Object.entries((doc && doc.losses) || {})) {
      if (!(n > 0)) continue;
      const said = LOSSES[what] ? LOSSES[what](n) : `${n} thing${n > 1 ? 's' : ''} OpenPub doesn't draw as Publisher does (${String(what).replace(/[^a-z_]/gi, '')}).`;
      if (said) out.push(said);
    }
    return out;
  }
  /** For the bar shown when a publication opens: the differences from Publisher as one line
   * (the list is under File > Info), anything else in full. */
  function shortOpenNotes() {
    const notes = openNotes(), losses = lossNotes();
    if (!losses.length) return notes;
    const rest = notes.filter((t) => !losses.includes(t));
    const n = losses.length;
    return rest.concat([`${n} thing${n > 1 ? 's look' : ' looks'} different here from Publisher: see File > Info.`]);
  }
  function openNotes() {
    const notes = [...((doc && doc.notes) || []), ...lossNotes()];
    if (doc && doc.newer != null) {
      notes.push(`This publication was saved by a newer OpenPub${doc.newer ? ' (' + doc.newer + ')' : ''} than this one. Parts of it may be missing or look different here. Save will ask for a new name, so the original stays as it is.`);
    }
    return notes;
  }
  /** Shows messages in the corner. They go away by themselves - except something that went
   * wrong (`failed`): that stays until it is closed or another message takes its place, says
   * what to do in plain words, and gives the reason the computer gave on a line of its own. */
  function showNotes(list, ms, failed) {
    const n = $('notes');
    clearTimeout(noteTimer);
    n.textContent = '';
    n.classList.toggle('failed', !!failed);
    n.setAttribute('role', failed ? 'alert' : 'status');
    if (!list || !list.length) { n.hidden = true; return; }
    if (failed) {
      const [say, why] = plainError(list.join(' '));
      n.appendChild(mk('div', 'nsay', say));
      if (why) n.appendChild(mk('div', 'nwhy', 'Details: ' + why));
      const x = mk('button', 'nclose', '\u00d7');
      x.title = 'Close this message';
      x.setAttribute('aria-label', 'Close this message');
      x.addEventListener('click', () => { n.hidden = true; });
      n.appendChild(x);
    } else n.textContent = list.join(' ');
    n.hidden = false;
    if (!failed) noteTimer = setTimeout(() => { n.hidden = true; }, ms || 12000);
  }
  /** A message with buttons on it: `buttons` are [words, hint, what it does]. */
  function noteWith(msg, buttons, ms) {
    showNotes([msg], ms);
    const n = $('notes'), row = mk('div', 'nbtns');
    n.textContent = '';
    n.appendChild(mk('div', 'nmsg', msg));
    for (const [say, hint, fn] of buttons) {
      const b = mk('button', '', say);
      b.title = hint;
      b.addEventListener('click', fn);
      row.appendChild(b);
    }
    n.appendChild(row);
  }
  /** Something was exported (0.4.16): said with buttons to open it and to see where it is. */
  function exported(msg, isFolder) {
    const go = (cmd) => () => { $('notes').hidden = true; send({ cmd }); };
    noteWith(msg, isFolder ? [['Open the folder', 'See the pictures in their folder', go('openExported')]]
      : [['Open', 'Open it in the program this computer uses for such files', go('openExported')], ['Show in folder', 'See where it is, to copy or send it', go('showExported')]], 20000);
  }
  // What to say for the things that can go wrong (the program's own words follow as "Details").
  const ERROR_WORDS = [
    [/^Couldn't save the picture: /, "The picture wasn't saved. Try saving it somewhere else, such as your Documents."],
    [/^Couldn't save: /, "Your work has NOT been saved. Use File > Save As and choose another place or name, such as your Documents."],
    [/^Couldn't open the link: /, "The link couldn't be opened."],
    [/^Couldn't open /, "That file couldn't be opened."],
    [/^Couldn't export: /, "The file wasn't made. Try again with another place or name."],
    [/^Couldn't (convert|start the conversion): /, "The conversion couldn't start."],
    [/^The copy couldn't be recovered: /, "The recovered copy couldn't be opened."],
  ];
  /** [what to say, the details] for an error message from the program. */
  function plainError(msg) {
    for (const [re, say] of ERROR_WORDS) {
      const m = re.exec(msg);
      if (m) return [say, msg.slice(m[0].length).trim() || ''];
    }
    return [msg, ''];
  }

  /** Windows' print window: the page stands still until it is closed, and the program is told, so
   * that it doesn't take that for a page that has stopped answering. */
  function printNow() {
    send({ cmd: 'printing', on: true });
    try { window.print(); } finally { send({ cmd: 'printing', on: false }); }
  }

  // ---- questions ------------------------------------------------------------------------------
  // One box for every question that has to be answered before going on (0.4.11: the ones the
  // program asks too; they were Windows' own boxes): up to three buttons, the first one ready to
  // press. "Save the changes first?" is asked before New or Open replaces a publication with
  // unsaved changes, and before the window closes (main.rs `Pending`).
  let askReturn = null, askDone = null;
  const askOpen = () => !$('ask').hidden;
  /** `q`: { title, text, yes, no, cancel (what the buttons say; none: no such button), yesHint... };
   * `done` gets 'yes', 'no' or 'cancel'. */
  function openAsk(q, done) {
    commitEdit();
    closeMenus();
    hideCtx();
    hideMini();
    const before = askDone;
    askDone = null;
    if (before) before('cancel'); // (one question at a time: the newest)
    $('askq').textContent = q.title;
    $('askd').textContent = q.text;
    for (const [id, k] of [['asksave', 'yes'], ['askdont', 'no'], ['askcancel', 'cancel']]) {
      $(id).hidden = !q[k];
      $(id).textContent = q[k] || '';
      $(id).title = q[k + 'Hint'] || '';
    }
    if (!askOpen()) askReturn = document.activeElement;
    askDone = done;
    $('ask').hidden = false;
    $('asksave').focus();
  }
  function answerAsk(answer) {
    if (!askOpen()) return;
    $('ask').hidden = true;
    const back = askReturn, done = askDone;
    askReturn = askDone = null;
    if (back && back.isConnected && back !== document.body) back.focus(); else view.focus();
    if (done) done(answer);
  }
  function unsavedAnswer(answer) {
    if (answer === 'yes') send({ cmd: 'save', doc: docToSave(), then: 'go' });
    else send({ cmd: answer === 'no' ? 'go' : 'stay' });
  }
  function askUnsaved(closing) {
    if (closing) send({ cmd: 'closeAsked' });
    // (asked again, about something else: what the program waits to do now is the new thing, so
    // the first question isn't answered)
    if (askDone === unsavedAnswer) askDone = null;
    openAsk({
      title: `Save the changes to ${doc && doc.name ? '\u201c' + doc.name + '\u201d' : 'this publication'} ${closing ? 'before closing' : 'first'}?`,
      text: "If you don't save, the changes you made since you last saved will be lost.",
      yes: 'Save', yesHint: closing ? 'Save the publication, then close (S)' : 'Save the publication, then carry on (S)',
      no: "Don't save", noHint: closing ? 'Close without saving: the changes are lost (N)' : 'Carry on without saving: the changes are lost (N)',
      cancel: 'Cancel', cancelHint: 'Go back to the publication (Esc)',
    }, unsavedAnswer);
  }
  /** A question of the program's own (main.rs `Question`). */
  const question = (id, q) => openAsk(q, (value) => send({ cmd: 'answer', id, value }));
  function askKey(e) {
    const btns = ['asksave', 'askdont', 'askcancel'].map($).filter((b) => !b.hidden);
    const key = e.key.toLowerCase(), plain = !e.ctrlKey && !e.altKey;
    // (the first letter of a button presses it, if no other starts with it; N is Don't save too)
    const same = plain && key.length === 1 ? btns.filter((b) => b.textContent[0].toLowerCase() === key) : [];
    const by = same.length === 1 ? same[0] : key === 'n' && plain ? btns.find((b) => /^Don't/.test(b.textContent)) : null;
    if (e.key === 'Escape') { e.preventDefault(); answerAsk('cancel'); }
    else if (e.key === 'Tab' || e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const back = e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey);
      btns[(btns.indexOf(document.activeElement) + (back ? btns.length - 1 : 1)) % btns.length].focus();
    } else if (by) { e.preventDefault(); by.click(); }
    else if ((e.key !== 'Enter' && e.key !== ' ') || !btns.includes(document.activeElement)) { e.preventDefault(); if (!btns.includes(document.activeElement)) btns[0].focus(); }
  }

  // ---- the File screen ----------------------------------------------------------------------

  const fileOpen = () => !$('file').hidden;
  let fileReturn = null;

  function showFile(pane) {
    const typing = !!editing;
    if (typing) captureSelection();
    commitEdit();
    if (typing && textSel) typingAway = textSel; // (taken up again by backToPage)
    hideMini();
    closeMenus();
    if (!fileOpen()) fileReturn = document.activeElement;
    for (const b of document.querySelectorAll('#filenav .needs-doc')) b.disabled = !doc;
    if (!doc && !['new', 'open', 'options', 'help'].includes(pane)) pane = 'open';
    $('fileback').hidden = !doc;
    for (const sec of document.querySelectorAll('#filebody > section')) sec.hidden = sec.id !== 'fp-' + pane;
    let cur = null;
    for (const b of document.querySelectorAll('#filenav [data-pane]')) {
      const on = b.dataset.pane === pane;
      b.setAttribute('aria-pressed', String(on));
      if (on) cur = b;
    }
    for (const el of document.querySelectorAll('#filebody .apart')) el.hidden = !doc;
    if (pane === 'open') { fillRecent(); fillUnsaved(); }
    if (pane === 'new') fillNew();
    if ((pane === 'open' || pane === 'new') && !doc) askAssoc(); else $('assocask').hidden = true;
    if (pane === 'info') { fillInfo(); fillTemplateSave(); }
    if (pane === 'print' || pane === 'export') bookletInfo();
    if (pane === 'print' && !$('posterbox').hidden) posterInfo(true);
    if (pane === 'print' && !$('sheetsbox').hidden) sheetsInfo(true);
    $('file').hidden = false;
    $('filebody').scrollTop = 0;
    if (pane === 'help') findHelp('');
    if (pane === 'options') { fillOptions(); readPrefs(); }
    if (cur && askOpen()) askReturn = cur; else if (cur) cur.focus();
  }

  /** Help > Search: only the tips and shortcuts with all of those words (or their beginnings),
   * under their headings. An accent makes no difference. */
  function findHelp(q) {
    const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (q === '') $('helpfind').value = '';
    const words = plain(q).split(/\s+/).filter(Boolean);
    let found = 0;
    for (const h of document.querySelectorAll('#fp-help h2')) {
      let n = 0;
      for (const el of h.nextElementSibling.querySelectorAll(h.nextElementSibling.matches('table') ? 'tr' : ':scope > div')) {
        const text = ' ' + plain(el.textContent + ' ' + h.textContent).replace(/[^a-z0-9+]+/g, ' ');
        el.hidden = !words.every((w) => text.includes(' ' + w.replace(/[^a-z0-9+]+/g, '')));
        if (!el.hidden) n++;
      }
      h.hidden = h.nextElementSibling.hidden = !n;
      found += n;
    }
    $('helpnone').textContent = !words.length ? '' : found ? '' : 'Nothing about that. Try one other word, such as "picture" or "print".';
  }
  $('helpfind').addEventListener('input', () => findHelp($('helpfind').value));
  $('helpfind').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('helpfind').value) { e.preventDefault(); e.stopPropagation(); findHelp(''); }
  });

  function hideFile() {
    if (!doc || !fileOpen()) return; // with nothing open it is the start screen
    $('file').hidden = true;
    if (fileReturn && fileReturn.isConnected && fileReturn !== document.body) fileReturn.focus(); else view.focus();
    fileReturn = null;
  }
  /** Back to the page as it was left: the typing goes on where it was (0.4.12). */
  function backToPage() {
    hideFile();
    if (!fileOpen()) resumeTyping();
  }

  function mk(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Open and New can leave this publication where it is (0.4.16)
  const apart = () => (doc && $('openapart').checked ? { window: true } : {});
  for (const id of ['openapart', 'newapart']) $(id).addEventListener('change', (e) => { $('openapart').checked = $('newapart').checked = e.target.checked; });
  function windowOpened() {
    $('openapart').checked = $('newapart').checked = false;
    backToPage();
    showNotes(['It is opening in another window. This publication stays open here.'], 5000);
  }
  /** File > Open: work that OpenPub kept when it stopped, or was closed without saving (0.4.16). */
  async function fillUnsaved() {
    let list = [];
    try { list = await (await fetch('unsaved.json?v=' + Date.now())).json(); } catch (e) { list = []; }
    const box = $('unsaved'), had = box.contains(document.activeElement);
    box.textContent = '';
    if (!Array.isArray(list)) list = [];
    $('unsavedbox').hidden = !list.length;
    for (const f of list) {
      const row = mk('div', 'recent');
      row.setAttribute('role', 'listitem');
      const open = mk('button', 'openit');
      open.title = 'Open it again, to look at it and save it';
      open.appendChild(mk('b', '', f.name));
      open.appendChild(mk('span', '', `Last changed ${f.when}${f.folder ? ', from ' + f.folder : ', never saved'}`));
      open.addEventListener('click', () => send({ cmd: 'openUnsaved', path: f.path }));
      const drop = mk('button', 'forget', '\u00d7');
      drop.title = 'Delete this work for good';
      drop.setAttribute('aria-label', `Delete the unsaved work on ${f.name}`);
      drop.addEventListener('click', () => openAsk({
        title: `Delete the unsaved work on \u201c${f.name}\u201d?`, text: `It was last changed ${f.when}. It can't be brought back. A saved publication stays as it is.`,
        yes: 'Delete', yesHint: 'Delete it for good', cancel: 'Cancel', cancelHint: 'Keep it (Esc)',
      }, (v) => { if (v === 'yes') send({ cmd: 'deleteUnsaved', path: f.path }); }));
      row.append(open, drop);
      box.appendChild(row);
    }
    if (had) $('open').focus();
  }
  async function fillRecent() {
    const box = $('recent');
    let list = [];
    try { list = await (await fetch('recent.json?v=' + Date.now())).json(); } catch (e) { list = []; }
    box.textContent = '';
    if (!list.length) {
      box.appendChild(mk('div', 'none', 'Files you open will be listed here.'));
      return;
    }
    for (const f of list) {
      const row = mk('div', 'recent' + (f.exists ? '' : ' gone') + (f.pinned ? ' pinned' : ''));
      row.setAttribute('role', 'listitem');
      const open = mk('button', 'openit');
      open.title = f.path;
      open.appendChild(mk('b', '', f.name));
      open.appendChild(mk('span', '', f.exists ? f.folder : f.folder + '  (not found)'));
      open.addEventListener('click', () => send(Object.assign({ cmd: 'openRecent', path: f.path }, apart())));
      const forget = mk('button', 'forget', '×');
      forget.title = 'Remove from this list';
      forget.setAttribute('aria-label', 'Remove ' + f.name + ' from this list');
      forget.addEventListener('click', () => { send({ cmd: 'forgetRecent', path: f.path }); row.remove(); if (!box.children.length) fillRecent(); });
      // (0.4.16: one that is pinned stays at the top of the list)
      const pin = mk('button', 'pin');
      pin.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-pin"/></svg>';
      pin.dataset.path = f.path;
      pin.title = f.pinned ? 'Pinned: it stays at the top. Click to unpin it' : 'Pin it to the top of this list';
      pin.setAttribute('aria-label', `Keep ${f.name} at the top of this list`);
      pin.setAttribute('aria-pressed', String(!!f.pinned));
      pin.addEventListener('click', () => { pinFocus = f.path; send({ cmd: 'pinRecent', path: f.path, on: !f.pinned }); });
      row.append(open, pin, forget);
      box.appendChild(row);
      if (pinFocus === f.path) pin.focus();
    }
    pinFocus = null;
  }
  let pinFocus = null; // the file whose pin was clicked: the keyboard stays on it when the list is made again

  const MM = 72 / 25.4;
  const NEW_SIZES = [
    ['A4', 'portrait · 21 × 29.7 cm', 210 * MM, 297 * MM],
    ['A4', 'landscape · 29.7 × 21 cm', 297 * MM, 210 * MM],
    ['A5', 'portrait · 14.8 × 21 cm', 148 * MM, 210 * MM],
    ['A5', 'landscape · 21 × 14.8 cm', 210 * MM, 148 * MM],
    ['A3', 'portrait · 29.7 × 42 cm', 297 * MM, 420 * MM],
    ['A3', 'landscape · 42 × 29.7 cm', 420 * MM, 297 * MM],
    ['Letter', 'portrait · 8.5 × 11 in', 612, 792],
    ['A2 poster', 'portrait · 42 × 59.4 cm', 420 * MM, 594 * MM],
    ['A6 postcard', 'landscape · 14.8 × 10.5 cm', 148 * MM, 105 * MM],
    ['DL leaflet', 'portrait · 9.9 × 21 cm', 99 * MM, 210 * MM],
    ['Business card', 'landscape · 8.5 × 5.5 cm', 85 * MM, 55 * MM],
  ];
  /** File > Info > Template (0.4.16: for oneself as well; in the school's folder for those who may
   * save there, staff). */
  let tplAgain = '', tplSent = '';
  async function fillTemplateSave() {
    if (!doc) return false;
    $('tplname').value = String(doc.name || 'Publication').replace(/\.[a-z]+$/i, '');
    $('tplsaved').textContent = '';
    tplAgain = '';
    let f = {};
    try { f = await (await fetch('templatefolder.json?v=' + Date.now())).json(); } catch (e) { f = {}; }
    const can = !!(f && f.folder && f.writable);
    $('tplwherebox').hidden = !can;
    if (!can) $('tplwhere').value = 'own';
    return true;
  }
  const listOf = async (file) => { try { const l = await (await fetch(file + '?v=' + Date.now())).json(); return Array.isArray(l) ? l : []; } catch (e) { return []; } };
  /** Saves a copy of the publication as a template under the name in the box. A name that is taken
   * is only replaced when asked a second time. */
  async function saveTemplate() {
    const name = $('tplname').value.trim(), school = !$('tplwherebox').hidden && $('tplwhere').value === 'school';
    if (!doc || !name) { $('tplname').focus(); return false; }
    const list = await listOf(school ? 'templates.json' : 'owntemplates.json');
    const taken = list.some((t) => t && typeof t.name === 'string' && t.name.toLowerCase() === name.toLowerCase()), key = school + name.toLowerCase();
    if (taken && tplAgain !== key) {
      tplAgain = key;
      $('tplsaved').textContent = `There is already a template called "${name}". Click the button again to replace it, or change the name.`;
      return false;
    }
    const replace = tplAgain === key;
    tplAgain = '';
    tplSent = key;
    $('tplsaved').textContent = 'Saving\u2026';
    send({ cmd: 'saveTemplate', name, school, replace, doc: docToSave() });
    return true;
  }
  /** The program's answer. `taken`: nothing was saved, as there is one of that name (a file's name
   * can't have every sign in it: "Quiz 1/2" is "Quiz 12"). */
  function templateSaved(name, school, error, taken) {
    if (taken) {
      tplAgain = tplSent;
      $('tplsaved').textContent = `There is already a template called "${name}". Click the button again to replace it, or change the name.`;
      return;
    }
    $('tplsaved').textContent = error ? `The template wasn't saved: ${error}.` : `Saved "${name}". It is under File > New > ${school ? 'From your school' : 'Your templates'}. This publication stays as it was: Save still saves the publication, not the template.`;
  }
  /** The school's template folder (set by IT: app/src/templates.rs) as cards on File > New. */
  async function fillSchool() {
    for (const [file, boxId, cards] of [['owntemplates.json', 'ownbox', 'owncards'], ['templates.json', 'schoolbox', 'schoolcards']]) {
      const list = await listOf(file), box = $(cards);
      box.textContent = '';
      $(boxId).hidden = !list.length;
      for (const f of list) {
        if (!f || typeof f.path !== 'string' || typeof f.name !== 'string') continue;
        const card = mk('button', 'card'), sheet = mk('div', 'sheetbox');
        sheet.appendChild(mk('div', 'mini', '\u270e'));
        card.appendChild(sheet);
        card.appendChild(mk('b', '', f.name));
        card.appendChild(mk('span', '', /\.pub$/i.test(f.path) ? 'Publisher file' : 'Template'));
        card.title = `Start from "${f.name}" (a copy: the template stays as it is)`;
        card.addEventListener('click', () => send(Object.assign({ cmd: 'openTemplate', path: f.path }, apart())));
        if (cards !== 'owncards') { box.appendChild(card); continue; }
        const cell = mk('div', 'owncard'), x = mk('button', 'owndel', '\u00d7');
        x.title = 'Delete this template';
        x.setAttribute('aria-label', 'Delete the template ' + f.name);
        x.addEventListener('click', () => openAsk({
          title: `Delete the template \u201c${f.name}\u201d?`, text: "Publications made from it stay as they are. It can't be brought back.",
          yes: 'Delete', yesHint: 'Delete the template', cancel: 'Cancel', cancelHint: 'Keep it (Esc)',
        }, (v) => { if (v === 'yes') send({ cmd: 'deleteTemplate', path: f.path }); }));
        cell.append(card, x);
        box.appendChild(cell);
      }
    }
  }
  function fillNew() {
    const box = $('newcards');
    fillTemplates();
    fillSchool();
    if (box.children.length) return;
    for (const [name, what, w, h] of NEW_SIZES) {
      const card = mk('button', 'card');
      const sheet = mk('div', 'sheetbox');
      const mini = mk('div', 'mini');
      const k = 66 / Math.max(420 * MM, w, h); // A3's long side fills the box (larger sizes are scaled down)
      mini.style.width = Math.round(w * k) + 'px';
      mini.style.height = Math.round(h * k) + 'px';
      sheet.appendChild(mini);
      card.appendChild(sheet);
      card.appendChild(mk('b', '', name));
      card.appendChild(mk('span', '', OpenPubOptions.words(what, prefs.unit).replace(' \u00b7 ', '\n')));
      card.addEventListener('click', () => send(Object.assign({ cmd: 'new', width: w, height: h }, apart())));
      box.appendChild(card);
    }
    // (0.4.16: any size)
    const own = mk('button', 'card'), sheet = mk('div', 'sheetbox');
    own.id = 'newother';
    own.setAttribute('aria-expanded', 'false');
    own.setAttribute('aria-controls', 'newown');
    sheet.appendChild(mk('div', 'mini other', '?'));
    own.append(sheet, mk('b', '', 'Another size'), mk('span', '', 'type the width\nand height'));
    own.addEventListener('click', () => {
      const show = $('newown').hidden;
      $('newown').hidden = !show;
      own.setAttribute('aria-expanded', String(show));
      if (!show) return;
      $('newwhy').hidden = true;
      if (!$('neww').value) { $('neww').value = fmtLen(210 * MM); $('newh').value = fmtLen(297 * MM); }
      $('neww').focus();
      $('neww').select();
    });
    box.appendChild(own);
    $('newown').hidden = true;
    $('neww').value = $('newh').value = '';
  }
  function newOwnSize() {
    const [w, h] = ['neww', 'newh'].map((id) => parseLen($(id).value)), bad = [w, h].findIndex((v) => v === null || v < CM * 0.99 || v > 500 * CM);
    if (bad >= 0) {
      $('newwhy').textContent = `A page can be from ${fmtLen(CM)} to ${fmtLen(500 * CM)} wide and high.`;
      $('newwhy').hidden = false;
      $(['neww', 'newh'][bad]).focus();
      $(['neww', 'newh'][bad]).select();
      return;
    }
    $('newwhy').hidden = true;
    send(Object.assign({ cmd: 'new', width: w, height: h }, apart()));
  }

  /** With nothing open: the Open page, or New for someone who hasn't opened anything yet. */
  async function startScreen() {
    await prefsRead;
    let pane = prefs.start === 'new' ? 'new' : 'open';
    if (prefs.start === 'auto') try {
      const list = await (await fetch('recent.json?v=' + Date.now())).json();
      if (Array.isArray(list) && !list.length) pane = 'new';
    } catch (e) { /* the Open page */ }
    if (!doc) showFile(pane);
  }

  // ---- File > Options (0.4.8) ----------------------------------------------------------------
  // What is chosen is kept at once by the program (options.rs) and used straight away; other
  // OpenPub windows take it over when they are clicked.
  /** Words on the screen that speak of centimetres, as they are in app.html. */
  const cmWords = [];
  {
    const says = /\bcm\b|centimetres/, walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.nodeType === 3 ? n.parentElement : n;
      if (!el || el.closest('#fp-help, #fp-options, script, style')) continue;
      if (n.nodeType === 3) { if (says.test(n.nodeValue)) cmWords.push([n, null, n.nodeValue]); continue; }
      for (const a of ['title', 'aria-label']) if (says.test(n.getAttribute(a) || '')) cmWords.push([n, a, n.getAttribute(a)]);
    }
  }
  function applyPrefs(stored) {
    const was = prefs;
    prefs = OpenPubOptions.from(stored);
    if (was.unit !== prefs.unit) {
      for (const [n, a, text] of cmWords) if (a) n.setAttribute(a, OpenPubOptions.words(text, prefs.unit)); else n.nodeValue = OpenPubOptions.words(text, prefs.unit);
      // (a folded group's button has its group's name)
      for (const b of document.querySelectorAll('.gfold')) {
        const g = b.parentElement, name = g.querySelector(':scope > .gl');
        b.title = (g.getAttribute('aria-label') || (name || {}).textContent) + ': click for its buttons';
        if (name) b.querySelector('.two').textContent = name.textContent;
      }
      $('newcards').textContent = '';
      if (!$('fp-new').hidden) fillNew();
      if (doc) { syncPageUi(); syncToolbar(); updateSelGeom(); drawRulers(); if (tabAskOpen()) answerTabs(false); }
    }
    if (editing) editing.flow.spellcheck = prefs.spelltype;
    $('rv-under').checked = prefs.spelltype;
    if (!prefs.minibar) hideMini();
    if (was.recovery !== prefs.recovery && autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = 0; scheduleAutosave(); }
    if (!prefs.remind) $('savebar').hidden = true;
    if (was.recent !== prefs.recent && !$('fp-open').hidden) fillRecent();
    fillOptions();
  }
  const readPrefs = () => fetch('options.json?v=' + Date.now()).then((r) => r.json()).then(applyPrefs).catch(() => { /* the usual settings */ });
  const prefsRead = readPrefs();
  window.addEventListener('focus', readPrefs);
  function fillOptions() {
    for (const el of document.querySelectorAll('#fp-options [data-opt]')) {
      const v = prefs[el.dataset.opt];
      if (el.type === 'checkbox') el.checked = v; else if (el !== document.activeElement || el.value !== String(v)) el.value = String(v);
    }
    $('optfolder').textContent = prefs.folder || 'The one used last';
    $('optfolderx').hidden = !prefs.folder;
  }
  for (const el of document.querySelectorAll('#fp-options [data-opt]')) {
    el.addEventListener('change', () => {
      const key = el.dataset.opt, usual = OpenPubOptions.USUAL[key];
      const v = el.type === 'checkbox' ? el.checked : typeof usual === 'number' ? parseInt(el.value, 10) : el.value;
      send({ cmd: 'option', key, value: v });
    });
  }

  /** The first-run question: shown once, on the start screen, when .pub files open elsewhere. */
  async function askAssoc() {
    try {
      const st = await (await fetch('start.json?v=' + Date.now())).json();
      $('assocask').hidden = !st.askAssoc;
    } catch (e) { $('assocask').hidden = true; }
  }

  // ---- ready-made designs ---------------------------------------------------------------------

  const A4W = 210 * MM, A4H = 297 * MM;
  /** Builders of the designs: each returns the pages (lists of shapes) for the given page size. */
  const TEMPLATES = {
    flyer: { name: 'Event flyer', what: 'A4 portrait', w: A4W, h: A4H, colors: ['#0f6e5f', '#f4a261', '#fff8ec'] },
    newsletter: { name: 'Newsletter', what: 'A4 portrait · 2 pages', w: A4W, h: A4H, colors: ['#1f4e79', '#e6eef5', '#ffffff'] },
    certificate: { name: 'Certificate', what: 'A4 landscape', w: A4H, h: A4W, colors: ['#8a6d1d', '#fbf6e6', '#ffffff'] },
    poster: { name: 'Notice or poster', what: 'A4 portrait', w: A4W, h: A4H, colors: ['#b3261e', '#ffffff', '#ffffff'] },
    leaflet: { name: 'Folded leaflet', what: 'A4 landscape · 2 pages · folds in three', w: A4H, h: A4W, colors: ['#0f6e5f', '#e3efec', '#ffffff'] },
    card: { name: 'Greeting card', what: 'A4 landscape · 2 pages · folds in half', w: A4H, h: A4W, colors: ['#c2185b', '#fdd835', '#fff3f7'] },
    cover: { name: 'Project cover', what: 'A4 portrait', w: A4W, h: A4H, colors: ['#3949ab', '#e8eaf6', '#ffffff'] },
  };
  // (more of them, each with its group, in designs.js; the first seven are placed among them)
  const DESIGN_GROUPS = [
    [OpenPubDesigns.POSTER, ['flyer', 'poster', 'show', 'sports', 'eisteddfod', 'facts', 'steps', 'timeline']],
    [OpenPubDesigns.SCHOOL, ['cover', 'newsletter', 'worksheet', 'factfile', 'storyboard', 'timetable', 'certificate']],
    [OpenPubDesigns.CUT, ['leaflet', 'programme', 'card', 'invitation', 'postcard', 'menu', 'tickets', 'badges', 'bookmarks']],
  ];
  TEMPLATES.leaflet.folds = [100 / 3, 200 / 3];
  TEMPLATES.card.folds = [50];
  for (const [id, t] of Object.entries(OpenPubDesigns.LIST)) TEMPLATES[id] = { name: t.name, what: t.what, w: t.size[0], h: t.size[1], folds: t.folds };
  function templatePages(id, W, H) {
    if (OpenPubDesigns.LIST[id]) return OpenPubDesigns.pages(id, W, H);
    let seq = 1000000;
    const run = (text, o) => ({ text, font: o.font || 'Calibri', size: o.size || 12, color: o.color || '#23211d', bold: !!o.bold, italic: !!o.italic });
    const para = (text, o) => Object.assign({}, DEFAULT_PARA, { align: o.align || 'left', after: o.after == null ? 6 : o.after, spacing: o.spacing || 1.1 }, o.bullet ? { bullet: { text: '•' }, left: 18, first: -18 } : {}, { runs: [run(text, o)] });
    // lines: [text, style] pairs, or one string with a style for all
    const text = (x, y, w, h, lines, o) => ({ seq: seq++, kind: 'text', shape_type: 202, x, y, w, h, text: { margins: [4, 4, 4, 4], valign: (o && o.valign) || 'top', columns: 1, column_gap: 0, story: 0, paras: (Array.isArray(lines) ? lines : [[lines, o || {}]]).map(([t, st]) => para(t, Object.assign({}, o, st))) } });
    const rect = (x, y, w, h, fill, line, type) => Object.assign({ seq: seq++, kind: 'shape', shape_type: type || 1, x, y, w, h, wrap: 'none' }, fill ? { fill: typeof fill === 'string' ? { color: fill, opacity: 1 } : fill } : {}, line ? { line } : {});
    const rule = (x, y, w, color, width) => ({ seq: seq++, kind: 'line', shape_type: 20, x, y, w, h: 0, line: { color, width: width || 1 }, wrap: 'none' });
    const m = 42;
    if (id === 'flyer') {
      const c = TEMPLATES.flyer.colors;
      return [[
        rect(0, 0, W, H, c[2]),
        rect(0, 0, W, H * 0.4, { color: c[0], opacity: 1, color2: '#14937f', angle: 135 }),
        text(m, 60, W - 2 * m, 30, 'COMMUNITY EVENT', { size: 14, color: '#d5ebe6', font: 'Calibri', bold: true }),
        text(m, 92, W - 2 * m - 120, 170, [['Summer', {}], ['Market Day', {}]], { size: 50, color: '#ffffff', font: 'Georgia', bold: true, after: 0, spacing: 1 }),
        Object.assign(rect(W - m - 150, H * 0.4 - 80, 150, 150, c[1], null, 3), { text: { margins: [6, 6, 6, 6], valign: 'middle', columns: 1, column_gap: 0, story: 0, paras: [para('SAT', { size: 20, bold: true, color: '#ffffff', align: 'center', after: 0 }), para('14 JUNE', { size: 24, bold: true, color: '#ffffff', align: 'center', after: 0 })] } }),
        text(m, H * 0.4 + 90, W - 2 * m, 90, [['Fresh food, local makers and live music.', {}], ['Bring the whole family for a day outdoors.', {}]], { size: 16 }),
        text(m, H * 0.4 + 190, W / 2 - m, 150, [['Farm stalls', { bullet: true }], ['Craft tables', { bullet: true }], ['Food trucks', { bullet: true }], ["Children's corner", { bullet: true }]], { size: 14, after: 4 }),
        Object.assign(rect(W / 2 + 10, H * 0.4 + 190, W / 2 - m - 10, 110, '#ffffff', { color: c[0], width: 1.5 }, 2), { text: { margins: [8, 8, 8, 8], valign: 'middle', columns: 1, column_gap: 0, story: 0, paras: [para('10 am – 4 pm', { size: 16, bold: true, color: c[0], align: 'center', after: 2 }), para('Riverside Park', { size: 16, bold: true, color: c[0], align: 'center', after: 2 }), para('Free entry', { size: 16, bold: true, color: c[0], align: 'center', after: 0 })] } }),
        rect(0, H - 70, W, 70, '#1c2541'),
        text(m, H - 50, W - 2 * m, 30, 'www.example.org  ·  01234 567890', { size: 12, color: '#ffffff', align: 'center' }),
      ]];
    }
    if (id === 'newsletter') {
      const c = TEMPLATES.newsletter.colors;
      const col = (W - 2 * m - 18) / 2;
      const story = (x, y, h, head, body) => [
        text(x, y, col, 30, head, { size: 17, bold: true, color: c[0], font: 'Georgia' }),
        text(x, y + 30, col, h - 30, body.map((t) => [t, {}]), { size: 11, spacing: 1.15 }),
      ];
      const lorem = ['Replace this text with your own news. Keep each story short: two or three paragraphs is plenty.', 'Say what happened, who was involved and what comes next. A quote from someone who was there brings a story to life.'];
      const photo = (x, y, w, h) => Object.assign(rect(x, y, w, h, c[1], { color: '#b7c7d6', width: 0.75 }), { placeholder: true });
      return [[
        rect(0, 0, W, 130, c[0]),
        text(m, 34, W - 2 * m, 56, 'School Newsletter', { size: 40, bold: true, color: '#ffffff', font: 'Georgia' }),
        text(m, 92, W - 2 * m, 24, 'Issue 1  ·  Autumn term', { size: 13, color: '#d7e3ee' }),
        ...story(m, 160, 250, 'Headline of the main story', lorem),
        photo(m + col + 18, 160, col, 170),
        text(m + col + 18, 334, col, 22, 'A caption for the picture', { size: 10, italic: true, color: '#6d685f' }),
        rule(m, 430, W - 2 * m, c[0], 1.5),
        ...story(m, 450, 300, 'Second story', lorem),
        ...story(m + col + 18, 450, 300, 'Dates for your diary', ['Monday 1st – Event name', 'Friday 12th – Event name', 'Wednesday 24th – Event name', 'Thursday 30th – Event name']),
        text(m, H - 50, W - 2 * m, 24, 'School name  ·  Address  ·  www.example.org', { size: 10, color: '#6d685f', align: 'center' }),
      ], [
        rect(0, 0, W, 50, c[0]),
        text(m, 14, W - 2 * m, 24, 'School Newsletter', { size: 14, bold: true, color: '#ffffff', font: 'Georgia' }),
        ...story(m, 80, 320, 'Another story', lorem.concat(lorem)),
        ...story(m + col + 18, 80, 320, 'From the classrooms', lorem.concat(lorem)),
        photo(m, 430, W - 2 * m, 210),
        text(m, 646, W - 2 * m, 22, 'A caption for the picture', { size: 10, italic: true, color: '#6d685f' }),
        Object.assign(rect(m, 690, W - 2 * m, 90, c[1], null, 2), { text: { margins: [10, 8, 10, 8], valign: 'middle', columns: 1, column_gap: 0, story: 0, paras: [para('Get in touch', { size: 15, bold: true, color: c[0], after: 3 }), para('office@example.org  ·  01234 567890', { size: 12, after: 0 })] } }),
      ]];
    }
    if (id === 'certificate') {
      const c = TEMPLATES.certificate.colors;
      return [[
        rect(0, 0, W, H, c[1]),
        rect(24, 24, W - 48, H - 48, null, { color: c[0], width: 4 }),
        rect(34, 34, W - 68, H - 68, null, { color: c[0], width: 1 }),
        text(60, 86, W - 120, 70, 'Certificate of Achievement', { size: 44, bold: true, color: c[0], font: 'Georgia', align: 'center' }),
        text(60, 176, W - 120, 30, 'This certificate is awarded to', { size: 16, align: 'center', italic: true }),
        text(60, 216, W - 120, 64, 'Name', { size: 40, bold: true, align: 'center', font: 'Georgia' }),
        rule(W / 2 - 190, 286, 380, c[0], 1),
        text(100, 304, W - 200, 60, 'for outstanding effort and achievement in ...', { size: 16, align: 'center' }),
        rule(110, H - 110, 200, '#23211d', 0.75),
        text(110, H - 104, 200, 24, 'Date', { size: 12, align: 'center', color: '#6d685f' }),
        rule(W - 310, H - 110, 200, '#23211d', 0.75),
        text(W - 310, H - 104, 200, 24, 'Signed', { size: 12, align: 'center', color: '#6d685f' }),
        Object.assign(rect(W / 2 - 38, H - 150, 76, 76, c[0], null, 59), {}),
      ]];
    }

    if (id === 'leaflet') {
      // folded in three: page 1 the outside (inside flap | back | front cover), page 2 the inside
      const c = TEMPLATES.leaflet.colors;
      const P = W / 3, g = 22;
      const box = (x, y, w, h, fill, lines) => Object.assign(rect(x, y, w, h, fill, null, 2), { text: { margins: [10, 8, 10, 8], valign: 'middle', columns: 1, column_gap: 0, story: 0, paras: lines } });
      const pic = (x, y, w, h) => Object.assign(rect(x, y, w, h, c[1], null, 2), { placeholder: true });
      const panel = (i, head, body) => [
        text(i * P + g, 40, P - 2 * g, 34, head, { size: 18, bold: true, color: c[0], font: 'Georgia' }),
        text(i * P + g, 80, P - 2 * g, H - 130, body.map((t) => [t, typeof t === 'string' && t.startsWith('•') ? {} : {}]), { size: 11, spacing: 1.15 }),
      ];
      return [[
        ...panel(0, 'About us', ['Say who you are and what this leaflet is about.', 'This panel is the flap that folds in: people see it when they open the front.']),
        text(P + g, H - 210, P - 2 * g, 30, 'Contact us', { size: 16, bold: true, color: c[0], align: 'center' }),
        text(P + g, H - 176, P - 2 * g, 110, [['Address line 1', {}], ['Address line 2', {}], ['01234 567890', {}], ['www.example.org', {}]], { size: 11, align: 'center', after: 2 }),
        rect(2 * P, 0, P, H, c[0]),
        text(2 * P + g, 60, P - 2 * g, 120, [['Leaflet', {}], ['title', {}]], { size: 34, bold: true, color: '#ffffff', font: 'Georgia', after: 0, spacing: 1 }),
        text(2 * P + g, 190, P - 2 * g, 40, 'A line about what is inside', { size: 13, color: '#e6f0ef', italic: true }),
        pic(2 * P + g, 250, P - 2 * g, 170),
      ], [
        ...panel(0, 'First heading', ['Write the first part of your information here.', 'Use short paragraphs and clear headings so it is easy to read.']),
        pic(g, H - 200, P - 2 * g, 150),
        ...panel(1, 'Second heading', ['• A key point', '• Another key point', '• One more', 'Add a sentence or two to explain them.']),
        ...panel(2, 'Third heading', ['Finish with what you want readers to do next, and how to find out more.']),
        box(2 * P + g, H - 150, P - 2 * g, 100, c[1], [para('Remember!', { size: 15, bold: true, color: c[0], align: 'center', after: 2 }), para('Something important', { size: 12, align: 'center', after: 0 })]),
      ]];
    }
    if (id === 'card') {
      // folded in half: page 1 the outside (back | front), page 2 the inside (left | right)
      const c = TEMPLATES.card.colors;
      const half = W / 2;
      return [[
        text(40, H - 80, half - 80, 24, 'Made by ...', { size: 11, color: '#6d685f', align: 'center', italic: true }),
        rect(half, 0, half, H, c[2]),
        rect(half + 18, 18, half - 36, H - 36, null, { color: c[0], width: 3 }, 2),
        Object.assign(rect(half + half / 2 - 60, 60, 120, 120, c[1], null, 12), {}),
        text(half + 30, 200, half - 60, 150, [['Happy', {}], ['Birthday!', {}]], { size: 44, bold: true, color: c[0], font: 'Georgia', align: 'center', after: 0, spacing: 1 }),
        text(half + 30, H - 110, half - 60, 40, 'to someone special', { size: 16, italic: true, align: 'center', color: '#6d685f' }),
      ], [
        Object.assign(rect(half / 2 - 50, H / 2 - 50, 100, 100, '#f8bbd0', null, 74), {}),
        text(half + 40, 70, half - 80, H - 140, [['Dear ...,', { after: 18 }], ['Write your message here.', { after: 18 }], ['Best wishes,', { after: 4 }], ['...', {}]], { size: 20, font: 'Georgia', color: '#23211d' }),
      ]];
    }
    if (id === 'cover') {
      const c = TEMPLATES.cover.colors;
      const pic = Object.assign(rect(m + 30, 300, W - 2 * m - 30, 230, c[1], { color: '#b7c7d6', width: 0.75 }), { placeholder: true });
      const line = (y, label) => [text(m + 30, y, 110, 26, label, { size: 14, bold: true, color: c[0] }), rule(m + 140, y + 22, W - 2 * m - 140, '#8a867d', 0.75)];
      return [[
        rect(0, 0, 26, H, c[0]),
        text(m + 30, 90, W - 2 * m - 30, 30, 'SUBJECT', { size: 14, bold: true, color: c[0] }),
        text(m + 30, 124, W - 2 * m - 30, 120, 'Project title', { size: 44, bold: true, font: 'Georgia', color: '#23211d', spacing: 1 }),
        text(m + 30, 230, W - 2 * m - 30, 40, 'A short line about the project', { size: 16, italic: true, color: '#6d685f' }),
        pic,
        ...line(580, 'Name'),
        ...line(630, 'Class'),
        ...line(680, 'Teacher'),
        ...line(730, 'Date'),
        text(m + 30, H - 50, W - 2 * m - 30, 24, 'School name', { size: 11, color: '#6d685f' }),
      ]];
    }
    const c = TEMPLATES.poster.colors;
    return [[
      rect(0, 0, W, 210, c[0]),
      text(m, 50, W - 2 * m, 120, 'NOTICE', { size: 96, bold: true, color: '#ffffff', align: 'center', font: 'Arial Black', spacing: 1 }),
      text(m, 250, W - 2 * m, 130, 'The main message goes here', { size: 40, bold: true, align: 'center', font: 'Georgia' }),
      text(m + 20, 400, W - 2 * m - 40, 160, [['Add the details people need: what is happening, where and when.', {}], ['Keep it short so it can be read from a distance.', {}]], { size: 20, align: 'center', spacing: 1.15 }),
      Object.assign(rect(m, 600, W - 2 * m, 120, null, { color: c[0], width: 3 }, 2), { text: { margins: [10, 10, 10, 10], valign: 'middle', columns: 1, column_gap: 0, story: 0, paras: [para('When:  day, date and time', { size: 20, bold: true, align: 'center', after: 4 }), para('Where:  place', { size: 20, bold: true, align: 'center', after: 0 })] } }),
      text(m, H - 80, W - 2 * m, 30, 'Questions? Contact name  ·  01234 567890', { size: 13, align: 'center', color: '#6d685f' }),
    ]];
  }
  function applyTemplate(id) {
    if (!TEMPLATES[id]) return;
    const pages = templatePages(id, doc.width, doc.height);
    doc.pages = pages.map((shapes, i) => ({ name: 'Page ' + (i + 1), number: i + 1, shapes }));
    setParks([]);
  }
  /** File > New: the designs in their groups, each card with a small picture of its first page. */
  function fillTemplates() {
    const box = $('tplcards');
    if (box.children.length) return;
    const later = [];
    for (const [group, ids] of DESIGN_GROUPS) {
      box.appendChild(mk('h3', '', group));
      const cards = mk('div', 'cards');
      box.appendChild(cards);
      for (const id of ids) {
        const t = TEMPLATES[id];
        const card = mk('button', 'card'), sheet = mk('div', 'sheetbox'), mini = mk('div', 'mini tpl');
        card.dataset.design = id;
        // (each as large as its place allows: a small picture of a poster says little)
        const z = 118 / Math.max(t.w, t.h);
        mini.style.width = Math.round(t.w * z) + 'px';
        mini.style.height = Math.round(t.h * z) + 'px';
        for (const f of t.folds || []) { const ln = mk('i', 'fold'); ln.style.left = f + '%'; mini.appendChild(ln); }
        later.push(() => {
          const pages = [{ name: '', number: 1, shapes: templatePages(id, t.w, t.h)[0] }];
          const wrap = OpenPub.renderPage({ width: t.w, height: t.h, pages, images: [], fonts: (doc && doc.fonts) || {}, default_tab: 36 }, 0, { scale: z / PX, imageUrl });
          drawFrames(wrap, 0);
          wrap.setAttribute('aria-hidden', 'true');
          mini.appendChild(wrap);
          wrap.opFinish();
        });
        sheet.appendChild(mini);
        card.appendChild(sheet);
        card.appendChild(mk('b', '', t.name));
        card.appendChild(mk('span', '', t.what));
        card.addEventListener('click', () => send(Object.assign({ cmd: 'new', width: t.w, height: t.h, template: id }, apart())));
        cards.appendChild(card);
      }
    }
    // (drawn a few at a time once the cards are there, so that the screen opens at once)
    const step = () => { for (let i = 0; i < 4 && later.length; i++) { try { later.shift()(); } catch (e) { /* (the card without its picture) */ } } if (later.length) setTimeout(step, 0); };
    setTimeout(step, 0);
  }

  // ---- save a page as a picture ---------------------------------------------------------------

  /** Draws a page into a PNG (base64), at `dpi` dots per inch. */
  const pagePng = (index, dpi) => pagePicture(index, dpi, 'png');
  /** Above this size (base64 characters, about 0.9 MB) a page's PNG is tried as a JPG too. */
  const AUTO_JPG = 1200000;
  /** A page as a picture (base64): 'png', or 'jpg' for a smaller file. */
  async function pagePicture(index, dpi, kind, part) {
    // (`part`: a piece of a page - { from: the publication to draw, crop: { x, y, w, h } in
    // points, clear: no white paper behind it } - for a picture of one shape: shapePictures)
    // (a poster at 300 dpi can be more than a picture can hold: as sharp as there is room for)
    if (!part) dpi = Math.min(dpi, 16000 * 72 / Math.max(doc.width, doc.height), Math.sqrt(60e6 / (doc.width * doc.height)) * 72);
    const scale = dpi / 96;
    const wrap = OpenPub.renderPage((part && part.from) || doc, index, { scale, imageUrl });
    if (part && part.clear) for (const pg of wrap.querySelectorAll('.op-page')) pg.style.background = 'transparent';
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-100000px;top:0;';
    document.body.appendChild(host);
    try {
      host.appendChild(wrap);
      wrap.opFinish();
      // the picture is drawn from a self-contained copy: pictures go in as data
      for (const img of wrap.querySelectorAll('img')) {
        const blob = await (await fetch(img.src)).blob();
        img.src = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
      }
      // (a picture page background too)
      const dataOf = async (url) => { const blob = await (await fetch(url)).blob(); return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); }); };
      // (and the pictures and textures shapes are filled with, 0.4.12: they came out white)
      for (const im of wrap.querySelectorAll('svg image')) {
        const at = im.getAttribute('href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        if (at && !at.startsWith('data:')) im.setAttribute('href', await dataOf(at));
      }
      for (const bg of wrap.querySelectorAll('.op-pagebg, .op-cellbg')) {
        const m = /url\("([^"]+)"\)/.exec(bg.style.backgroundImage || '');
        if (!m || m[1].startsWith('data:')) continue;
        const blob = await (await fetch(m[1])).blob();
        const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
        bg.style.backgroundImage = `url("${data}")`;
      }
      const w = Math.round(doc.width * PX * scale), h = Math.round(doc.height * PX * scale);
      const css = (document.getElementById('op-css') || {}).textContent || '';
      const xml = new XMLSerializer().serializeToString(wrap);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css.replace(/</g, '&lt;')}</style>${xml}</div></foreignObject></svg>`;
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const canvas = document.createElement('canvas');
      const crop = part && part.crop;
      canvas.width = crop ? Math.max(1, Math.round(crop.w * PX * scale)) : w;
      canvas.height = crop ? Math.max(1, Math.round(crop.h * PX * scale)) : h;
      const c2 = canvas.getContext('2d');
      if (!(part && part.clear)) {
        c2.fillStyle = '#ffffff';
        c2.fillRect(0, 0, canvas.width, canvas.height);
      }
      c2.drawImage(img, crop ? -Math.round(crop.x * PX * scale) : 0, crop ? -Math.round(crop.y * PX * scale) : 0, w, h);
      if (kind === 'jpg') return canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
      const png = canvas.toDataURL('image/png').split(',')[1];
      if (kind !== 'auto' || png.length < AUTO_JPG) return png;
      // 'auto': a page of photos is far smaller as a JPG; a page of text stays a sharp PNG
      const jpg = canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
      return jpg.length < png.length * 0.7 ? jpg : png;
    } finally {
      host.remove();
    }
  }
  // Every page as a picture: the program asks where, makes a folder there for them, and the
  // pages are drawn and handed over one at a time ("Poster - page 01.png", ...).
  // The same pictures can go into a Word document instead, a page each ("pages as pictures"):
  // it looks the same in Word, in Google Docs and on a phone, though its words can't be changed.
  let pagesJob = null;
  const pictureDpi = () => +$('picdpi').value || 150;
  /** Whether something is being made already; says so, with the pictures' count. */
  function stillBusy() {
    if (pagesJob && pagesJob.running) pagesNote(`Still making the pictures (${pagesJob.done} of ${pagesJob.total}). Wait for them, or press Stop.`);
    else if (busy) showNotes(['Still busy with the last one. Try again in a moment.'], 5000);
    return busy || !!pagesJob;
  }
  function pagesNote(say) {
    const at = $('notes').querySelector('.nmsg.pages');
    if (at && !$('notes').hidden) { at.textContent = say; return; } // (the Stop button stays where it is)
    noteWith(say, [['Stop', 'Make no more pictures', stopPages]], 3600000);
    $('notes').querySelector('.nmsg').classList.add('pages');
  }
  function stopPages() {
    const job = pagesJob;
    if (!job) return;
    pagesJob = null;
    send({ cmd: 'pagesStop' });
    showNotes([job.word ? 'Stopped. No Word document was made.' : job.done ? `Stopped. The first ${job.done === 1 ? 'picture is' : job.done + ' pictures are'} in the folder.` : 'Stopped.'], 7000);
  }
  function exportPages(kind, word) {
    if (!doc || stillBusy()) return;
    commitEdit();
    const base = String(doc.name || 'Publication').replace(/\.[a-z]+$/i, '');
    pagesJob = { kind: word ? 'auto' : kind === 'jpg' ? 'jpg' : 'png', dpi: word ? 200 : pictureDpi(), word: !!word, total: doc.pages.length, running: false, done: 0 };
    send({ cmd: 'pagesStart', name: base, total: pagesJob.total, kind: pagesJob.kind, word: !!word, width: doc.width, height: doc.height, path: exportPages.path });
  }
  /** The program's answer: go ahead (a folder is ready) - or stop (none chosen, or a file couldn't be written). */
  async function pagesGo(ok) {
    const job = pagesJob;
    if (!job) return;
    if (!ok) { pagesJob = null; return; }
    if (job.running) return;
    job.running = true;
    busy = true;
    updateButtons();
    try {
      for (let i = 0; i < job.total; i++) {
        if (pagesJob !== job) return; // (stopped)
        pagesNote(`Making picture ${i + 1} of ${job.total}\u2026`);
        const data = await pagePicture(i, job.dpi, job.kind);
        if (pagesJob !== job) return;
        // (a Word document keeps the page's words as its picture's description, for screen readers)
        send({ cmd: 'savePage', n: i + 1, data, words: job.word ? plainText(doc.pages[i].shapes).slice(0, 8000) : '' });
        job.done = i + 1;
        await new Promise((r) => setTimeout(r, 0));
      }
    } catch (e) {
      if (pagesJob !== job) return;
      send({ cmd: 'pagesStop' });
      showNotes(['The pictures could not be made: ' + e], 0, true);
    } finally {
      busy = false;
      if (pagesJob === job) pagesJob = null;
      updateButtons();
    }
  }
  async function exportPng(kind) {
    if (!doc || stillBusy()) return;
    commitEdit();
    const at = current, name = `${String(doc.name || 'Publication').replace(/\.[a-z]+$/i, '')} - page ${at + 1}`;
    busy = true;
    updateButtons();
    showNotes(['Making the picture\u2026'], 120000);
    try {
      const data = await pagePicture(at, pictureDpi(), kind === 'jpg' ? 'jpg' : 'png');
      showNotes([]);
      send({ cmd: 'savePng', data, name, path: exportPng.path });
    } catch (e) {
      showNotes(['The picture could not be made: ' + e]);
    } finally {
      busy = false;
      updateButtons();
    }
  }

  /** Whether the browser has a font of this name (text set in it measures differently from the
   * fallbacks). */
  let fontProbe = null;
  function fontInstalled(name) {
    if (!fontProbe) fontProbe = document.createElement('canvas').getContext('2d');
    const sample = 'mmmmmmmmmmlliWQ@ 0123456789';
    return ['monospace', 'serif', 'sans-serif'].some((base) => {
      fontProbe.font = `72px ${base}`;
      const a = fontProbe.measureText(sample).width;
      fontProbe.font = `72px "${name.replace(/"/g, '')}", ${base}`;
      return Math.abs(fontProbe.measureText(sample).width - a) > 0.01;
    });
  }

  function fillInfo() {
    if (!doc) return;
    const grid = $('infogrid');
    grid.textContent = '';
    // (an earlier check's list may be out of date)
    if (!$('checkpub').disabled) $('checklist').textContent = '';
    const row = (k, v) => { grid.appendChild(mk('dt', '', k)); grid.appendChild(mk('dd', '', v)); };
    const cm = (v) => (prefs.unit === 'cm' ? String(Math.round(v / CM * 10) / 10) : fmtLen(v, true));
    row('Name', (doc.name || 'Untitled') + (dirty ? '  (unsaved changes)' : ''));
    row('Location', doc.path || 'Not saved yet');
    const kind = /\.pub$/i.test(doc.path || '') ? 'Microsoft Publisher file. Saving makes an OpenPub (.opub) copy; the .pub file is never changed.' : 'OpenPub document';
    row('Type', kind);
    row('Pages', String(doc.pages.length));
    row('Page size', `${cm(doc.width)} × ${cm(doc.height)} ${prefs.unit}`);
    let pics = 0;
    const count = (list) => { for (const sh of list) { if (sh.image != null) pics++; if (sh.children) count(sh.children); } };
    for (const pg of doc.pages) count(pg.shapes);
    row('Pictures', String(pics));
    const picsAt = grid.lastChild;
    $('infosmallbox').hidden = !pictureUses().size;
    pictureRoom((n) => { picsAt.textContent = `${pics} (${roomOf(n)} in the file)`; });
    // fonts
    const names = new Set();
    const walk = (sh) => {
      for (const o of owners(sh)) for (const para of o.paras) for (const r of para.runs) if (r.font && (r.text || '').trim()) names.add(r.font);
      if (sh.wordart && sh.wordart.font) names.add(sh.wordart.font);
      for (const c of sh.children || []) walk(c);
    };
    for (const pg of doc.pages) for (const sh of pg.shapes) walk(sh);
    const fonts = $('infofonts');
    fonts.textContent = '';
    if (!names.size) fonts.appendChild(mk('span', 'ok', 'No text yet.'));
    for (const n of [...names].sort((a, b) => a.localeCompare(b))) {
      const ok = fontInstalled(n);
      fonts.appendChild(mk('span', '', n));
      fonts.appendChild(mk('span', ok ? 'ok' : 'bad', ok ? 'Installed on this computer' : 'Not installed · shown with a similar font'));
    }
    const notes = openNotes();
    $('infonotes').hidden = !notes.length;
    const ul = $('infonotelist');
    ul.textContent = '';
    for (const t of notes) ul.appendChild(mk('li', '', t));
  }

  // ---- check before printing ---------------------------------------------------------------------
  // Like Publisher's Design Checker: the things that spoil a printout or a piece of work handed
  // in, each with the page and object it's about.
  let placeholderTexts = null;
  /** The ready-made designs' own words (and new WordArt's), which mean a placeholder left in. */
  function placeholders() {
    if (placeholderTexts) return placeholderTexts;
    placeholderTexts = new Set(['Your text', 'Picture', OpenPubCaptions.WORDS]); // ("Picture": the picture boxes of designs before 0.3.85)
    const walk = (list) => {
      for (const s of list) {
        for (const p of (s.text && s.text.paras) || []) {
          const t = p.runs.map((r) => r.text || '').join('').trim();
          if (t.length >= 4 && !OpenPubDesigns.fixed.has(t) && !OpenPubParts.fixed.has(t)) placeholderTexts.add(t);
        }
        if (s.children) walk(s.children);
      }
    };
    // (the ready-made parts' words too, but a calendar's months and days are its own)
    OpenPubParts.each((p, m) => {
      if (m.dates) return;
      for (const s of OpenPubParts.build(p.id, { W: 595, H: 842, left: 36, top: 36, right: 36, bottom: 36 }, { color: 0 }).shapes) walk([s]);
    });
    for (const id of Object.keys(TEMPLATES)) {
      try { for (const pg of templatePages(id, TEMPLATES[id].w, TEMPLATES[id].h)) walk(pg); } catch (e) { /* (a design that can't be laid out adds nothing) */ }
    }
    return placeholderTexts;
  }
  const textOfShape = (s) => owners(s).map((o) => o.paras.map((p) => p.runs.map((r) => (r.object ? '' : (r.field && OpenPub.fieldText(r, '#')) || r.text || '')).join('')).join('\n')).join('\n');
  const snippet = (t) => { const s = t.replace(/[­⁠\u200B]/g, '').replace(/\s+/g, ' ').trim(); return s.length > 40 ? s.slice(0, 38) + '…' : s; };
  /** Everything worth fixing before printing: [{ page, shape, what, detail }], in page order. */
  /** The object of a page that `s` is, or is in. */
  const topOf = (page, s) => doc.pages[page] && doc.pages[page].shapes.find((t) => t === s || inTree(t.children || []).includes(s));
  async function checkPublication() {
    if (!doc) return [];
    commitEdit();
    const found = [];
    const seenMaster = new Set();
    const add = (page, shape, what, detail) => {
      // (a master-page item shows on many pages: once is enough)
      const master = !!(shape && (topOf(page, shape) || shape).from_master);
      if (master) { if (seenMaster.has(shape.seq + what)) return; seenMaster.add(shape.seq + what); }
      found.push({ page, shape, what, detail, master });
    };
    // every page drawn, to see which text doesn't fit and how big the pictures are
    for (const s of sheets) if (s) renderSheet(s);
    const imgs = [...pagesEl.querySelectorAll('.op-pic img')];
    await Promise.all(imgs.map((im) => (im.decode ? im.decode().catch(() => {}) : null)));
    const natural = new Map();
    for (const im of imgs) {
      const m = /img\/(\d+)/.exec(im.getAttribute('src') || '');
      if (m && im.naturalWidth) natural.set(+m[1], [im.naturalWidth, im.naturalHeight]);
    }
    const ph = placeholders();
    const chains = OpenPub.storyChains(doc);
    doc.pages.forEach((pg, page) => {
      const s = sheets[page];
      // text that doesn't fit
      const over = new Set();
      if (s && s.el) for (const box of s.el.querySelectorAll('.op-text')) {
        const el = box.opOverflow && box.closest('.op-shape');
        // (the words the box shows: a later box of linked text has none of its own)
        if (el && el.opShape && !over.has(el.opShape)) { over.add(el.opShape); add(page, el.opShape, "Text doesn't fit", (snippet(box.textContent) || 'A text box') + " – the end of it won't print"); }
      }
      const walk = (list, top) => {
        for (const sh of list) {
          if (sh.hidden) continue; // (not printed)
          if (sh.children) walk(sh.children, false);
          // off the page: text cut off at the edge, or an object mostly hanging off it (a background
          // or a banner running a little past the edge is how designs bleed to the edge: fine)
          if (top && sh.kind !== 'group') {
            const b = aabb(sh), tol = 2;
            const outside = b.x + b.w < 0 || b.y + b.h < 0 || b.x > doc.width || b.y > doc.height;
            const ix = Math.max(0, Math.min(b.x + b.w, doc.width) - Math.max(b.x, 0)), iy = Math.max(0, Math.min(b.y + b.h, doc.height) - Math.max(b.y, 0));
            const shown = b.w * b.h > 0 ? (ix * iy) / (b.w * b.h) : 1;
            const over = b.x < -tol || b.y < -tol || b.x + b.w > doc.width + tol || b.y + b.h > doc.height + tol;
            const words = (sh.wordart || (sh.text && textOfShape(sh).trim())) && sh.kind !== 'table';
            if (outside) add(page, sh, 'Off the page', "It won't print at all");
            else if (over && (words || shown < 0.75)) add(page, sh, 'Partly off the page', words ? 'Some of its words are outside the page and won\'t print' : "The part outside the page won't print");
          }
          // empty text boxes added here and never typed in (a publication's own empty boxes are
          // usually spaces left to write in; the later boxes of linked text fill as text flows)
          if (sh.kind === 'text' && plainBox(sh) && !sh.wordart && sh.text && sh.seq >= 1000000 && !chains.has(sh.text.story) && !textOfShape(sh).trim()) add(page, sh, 'Empty text box', 'Type in it or delete it');
          if (sh.placeholder && sh.image == null && !sh.merge_picture) add(page, sh, 'Empty picture frame', 'Click it to add a picture, or delete it');
          // a link to a page that has been deleted
          let dead = false;
          eachLinked([Object.assign({}, sh, { children: null })], (x) => { if (isPageLink(x.link) && pageOfLink(x.link, page) < 0) dead = true; });
          if (dead) add(page, sh, 'Link to a deleted page', 'Choose another page for it, or take the link off (Ctrl+K)');
          // placeholder words left in
          const words = sh.wordart ? [String(sh.wordart.text || '').trim()] : sh.text ? sh.text.paras.map((p) => p.runs.map((r) => r.text || '').join('').trim()) : [];
          const left = words.find((w) => w && ph.has(w));
          if (left) add(page, sh, 'Placeholder text', `"${snippet(left)}" – replace it with your own`);
          // words lost in soft edges (from a Publisher file, or an older OpenPub)
          if (sh.soft_edge > 0 && !sh.soft_fit && (sh.wordart || textOfShape(sh).trim() || (sh.text && sh.text.chain > 0)) && sh.soft_edge > OpenPub.wordLimit(sh) * 1.3) add(page, sh, 'Words hard to read', 'Their soft edges are too strong');
          // pictures too small for their printed size
          const nat = sh.image != null && natural.get(sh.image);
          if (nat && sh.w > 20 && sh.h > 20) {
            const c = sh.crop || [0, 0, 0, 0];
            const iw = sh.w / Math.max(0.01, 1 - c[0] - c[2]) / 72, ih = sh.h / Math.max(0.01, 1 - c[1] - c[3]) / 72;
            const info = doc.images && doc.images[sh.image];
            const turned = info && info.orientation >= 5;
            const dpi = Math.min((turned ? nat[1] : nat[0]) / iw, (turned ? nat[0] : nat[1]) / ih);
            // (96, a web picture's own, prints acceptably; much below that looks blurry)
            if (dpi < 75) add(page, sh, 'Blurry picture', `Only ${Math.round(dpi)} dots per inch at this size – make it smaller, or use a bigger picture`);
          }
        }
      };
      walk(pg.shapes, true);
    });
    // fonts this computer doesn't have
    const firstUse = new Map();
    doc.pages.forEach((pg, page) => {
      const walk = (list) => {
        for (const sh of list) {
          const fonts = sh.wordart ? [sh.wordart.font] : owners(sh).flatMap((o) => o.paras.flatMap((p) => p.runs.filter((r) => (r.text || '').trim()).map((r) => r.font)));
          for (const f of fonts) if (f && !firstUse.has(f)) firstUse.set(f, { page, shape: sh });
          if (sh.children) walk(sh.children);
        }
      };
      walk(pg.shapes);
    });
    for (const [f, at] of firstUse) {
      if (!fontInstalled(f)) add(at.page, at.shape, 'Font not installed', `${f} isn't on this computer: it prints with a similar font`);
      // (a font someone put on this computer: it prints and makes a PDF well - but a Word file
      // opened on another computer has to make do with another font)
      else if (!commonFont(f)) add(at.page, at.shape, 'Font other computers may not have', `${f} doesn't come with Windows or Word: a Word file opened on another computer may show another font there (a PDF, or a Word file of pages as pictures, always looks the same)`);
    }
    found.sort((a, b) => a.page - b.page);
    // what can be put right with one click (0.3.69) - not on a master-page item, which is on
    // many pages and is changed in the master-page view
    for (const f of found) {
      const sh = f.shape;
      if (!sh || sh.from_master || !doc.pages[f.page].shapes.includes(sh)) continue;
      if (f.what === "Text doesn't fit" && sh.kind === 'text' && sh.text && !sh.text.rotate && !chains.has(sh.text.story)) f.fix = { label: 'Make the box fit', title: 'Make the box as tall as its text', kind: 'fit' };
      else if (f.what === 'Off the page' || f.what === 'Partly off the page') {
        const b = aabb(sh);
        if (b.w <= doc.width + 0.5 && b.h <= doc.height + 0.5) f.fix = { label: 'Move onto the page', title: 'Move it just inside the edge of the page', kind: 'onpage' };
      } else if (f.what === 'Words hard to read') f.fix = { label: 'Make them clear', title: 'Soften the edges less, so that the words can be read', kind: 'soft' };
      else if (f.what === 'Empty text box' || f.what === 'Empty picture frame') f.fix = { label: 'Delete it', title: f.what === 'Empty text box' ? 'Take the empty box off the page' : 'Take the empty frame off the page', kind: 'delete' };
    }
    return found;
  }
  /** Puts right what a finding of checkPublication offers to (its `fix`); says whether it did. Undo takes it back. */
  function fixFinding(f) {
    if (!f || !f.fix || !doc || !doc.pages[f.page] || !doc.pages[f.page].shapes.includes(f.shape)) return false;
    commitEdit();
    if (masterMode) setMasterMode(false);
    if (current !== f.page) goTo(f.page);
    select(f.page, f.shape);
    if (!sel || sel.shape !== f.shape) return false;
    if (f.fix.kind === 'fit') fitBoxToText();
    else if (f.fix.kind === 'delete') removeSelected();
    else if (f.fix.kind === 'soft') setSoftEdge(f.shape.soft_edge);
    else if (f.fix.kind === 'onpage') {
      editShapes((s) => {
        const b = aabb(s);
        s.x += Math.max(0, -b.x) - Math.max(0, b.x + b.w - doc.width);
        s.y += Math.max(0, -b.y) - Math.max(0, b.y + b.h - doc.height);
      }, true);
      showSel();
    } else return false;
    return true;
  }
  /** File > Info > Check: runs the check and lists what it found. */
  /** Goes to something the check found: on the master page if it is there, and to the group it is in. */
  function showFound(it) {
    const there = !!it.master;
    goTo(it.page);
    if (there !== masterMode) setMasterMode(there);
    if (current !== it.page) goTo(it.page);
    const top = it.shape && topOf(it.page, it.shape);
    if (top) select(it.page, top);
  }
  async function showCheck() {
    const box = $('checklist');
    box.textContent = '';
    box.appendChild(mk('p', 'lead', 'Checking…'));
    $('checkpub').disabled = true;
    let list = [];
    try { list = await checkPublication(); } finally { $('checkpub').disabled = false; }
    box.textContent = '';
    // (not a fault, and nothing to do with printing: told apart from the list)
    const bare = undescribed(), note = () => {
      if (!bare.length) return;
      const n = mk('div', 'chknote'), b = mk('button', '', 'Describe them');
      n.id = 'checkalt';
      n.appendChild(mk('span', '', bare.length === 1 ? "1 picture has no alternative text: words for people who can't see it." : `${bare.length} pictures have no alternative text: words for people who can't see them.`));
      if (bare.length === 1) b.textContent = 'Describe it';
      b.title = 'Go to the first one and say what it shows';
      b.addEventListener('click', () => { hideFile(); describeAt(bare[0]); });
      n.appendChild(b);
      box.appendChild(n);
    };
    if (!list.length) {
      box.appendChild(mk('p', 'ok', 'Nothing found: the publication is ready to print.'));
      note();
      return list;
    }
    box.appendChild(mk('p', 'lead', list.length === 1 ? '1 thing to look at:' : `${list.length} things to look at:`));
    for (const it of list) {
      const row = mk('div', 'chk');
      row.setAttribute('role', 'listitem');
      row.appendChild(mk('span', 'pg', it.master ? 'Master page' : 'Page ' + (it.page + 1)));
      const t = mk('span', 'what');
      t.appendChild(mk('b', '', it.what));
      t.appendChild(document.createTextNode(' ' + it.detail));
      row.appendChild(t);
      const go = mk('button', '', 'Show');
      go.title = 'Go to it on the page';
      go.addEventListener('click', () => {
        hideFile();
        showFound(it);
      });
      const btns = mk('span', 'chkbtns');
      if (it.fix) {
        const fx = mk('button', 'fix', it.fix.label);
        fx.title = it.fix.title + ' (Undo takes it back)';
        fx.addEventListener('click', async () => {
          const top = $('file').scrollTop;
          if (fixFinding(it)) { await showCheck(); $('file').scrollTop = top; }
        });
        btns.appendChild(fx);
      }
      btns.appendChild(go);
      row.appendChild(btns);
      box.appendChild(row);
    }
    note();
    return list;
  }

  function fillFonts() {
    loadSystemFonts();
  }

  function maxSeq(d) {
    let m = 0;
    const walk = (s) => {
      if (s.seq > m) m = s.seq;
      (s.children || []).forEach(walk);
    };
    for (const p of d.pages) p.shapes.forEach(walk);
    if (Array.isArray(d.scratch)) d.scratch.forEach(walk);
    return m;
  }

  async function load() {
    hideSpelling();
    spell.all.clear();
    let data;
    try {
      const r = await fetch('doc.json?v=' + Date.now());
      data = await r.json();
    } catch (e) {
      data = { error: 'Could not read the document: ' + e };
    }
    if (!data.error && pagesJob) { pagesJob = null; send({ cmd: 'pagesStop' }); $('notes').hidden = true; }
    version++;
    if (data.error) {
      showNotes([data.error]);
      return;
    }
    // (the box was about the publication before)
    shrinkNow = infoRoom = null;
    $('shrinkask').hidden = true;
    if (!data.pages) {
      doc = null;
      document.body.classList.remove('has-doc');
      build();
      buildThumbs();
      updateButtons();
      startScreen();
      return;
    }
    // (which pages go in a PDF was chosen for the publication before)
    $('pdfwhich').value = 'all';
    $('pdfpages').value = '';
    $('pdfpages').hidden = $('pdfwhy').hidden = true;
    // (installed fonts CSS can't find by the publication's name, before anything is measured)
    try { await OpenPub.prepareFonts(data); } catch (e) { /* drawn with a stand-in, as before */ }
    doc = data;
    pubMark = newClipId();
    if (typeof data.template === 'string' && !doc.path) applyTemplate(data.template);
    delete doc.template;
    settleMasters();
    if (doc.guides) {
      // (guides of 0.3.66 to 0.3.78 were on every page: they are the master pages' now)
      const g = guideList(doc.guides);
      delete doc.guides;
      if (g.h.length || g.v.length) for (const id of usedMasters()) masterEntry(id, true).guides = clone(g);
    }
    sel = null;
    editing = null;
    textSel = null;
    cellSel = null;
    cropMode = false;
    clip = null;
    undoStack.length = 0;
    redoStack.length = 0;
    dirty = false;
    clearTimeout(autosaveTimer);
    autosaveTimer = 0;
    lastAutosave = 0;
    cancelTool();
    hideCtx();
    hideSwatches();
    borderImages.clear();
    textureImages.clear();
    unsavedSince = 0;
    // (the list of a mail merge stays for the next publication; its preview and its pictures,
    // which were put with the last one, don't, 0.4.16)
    mail.at = null;
    mail.pics = null;
    OpenPub.mergeRow = OpenPub.mergePicture = null;
    $('savebar').hidden = true;
    if (masterMode) setMasterMode(false);
    nextSeq = Math.max(1000000, maxSeq(doc) + 1);
    openParks();
    hideSel();
    document.body.classList.add('has-doc');
    $('file').hidden = true;
    fileReturn = null;
    $('docname').textContent = data.name || '';
    $('pagecount').textContent = 'of ' + doc.pages.length;
    current = 0;
    fillFonts();
    buildThumbs(); // first: the page list takes width away from the view
    build();
    view.scrollTop = 0;
    setCurrent(0, true);
    if (data.recovered) {
      delete doc.recovered;
      dirty = false;
      setDirty(true);
      showNotes([`Your unsaved changes to ${data.name} were recovered. Save them to keep them.`].concat(shortOpenNotes()), doc.newer != null ? 30000 : 10000);
    } else showNotes(shortOpenNotes(), doc.newer != null ? 30000 : 0);
    updateButtons();
    syncToolbar();
    if (askOpen()) askReturn = view; else view.focus(); // (a question may be waiting already)
  }

  function docJson() {
    commitEdit();
    return JSON.stringify(doc);
  }
  let pubSaveNoted = false;
  function save(as) {
    if (!doc) return;
    if (!pubSaveNoted && /\.pub$/i.test(doc.path || '')) {
      pubSaveNoted = true;
      showNotes(['OpenPub saves your work as a new OpenPub (.opub) file. Your Publisher file is left as it was.'], 9000);
    }
    // (docJson ends the typing; it goes on where it was, 0.4.12)
    keepTyping(() => send({ cmd: as ? 'saveAs' : 'save', doc: docToSave() }));
  }

  // Printing and PDF export draw every page at its real size, one per sheet of paper.
  let printRestore = null;
  function preparePrint(noPictures) {
    commitEdit();
    select(0, null);
    busy = true;
    document.body.classList.remove('master-mode');
    const style = document.createElement('style');
    style.textContent = `@page { size: ${doc.width}pt ${doc.height}pt; margin: 0; }`;
    document.head.appendChild(style);
    const prevMode = zoomMode, prevSpread = $('spread').checked, page = current;
    $('spread').checked = false;
    zoomMode = '1';
    build();
    for (const s of sheets) if (s) renderSheet(s);
    addPrintLinks(pagesEl);
    printRestore = () => {
      printRestore = null;
      busy = false;
      pdfMax = null;
      pdfSplit = null;
      style.remove();
      document.body.classList.toggle('master-mode', masterMode);
      $('spread').checked = prevSpread;
      zoomMode = prevMode;
      build();
      goTo(page);
      $('zoom').value = zoomMode;
      updateButtons();
    };
    // (laying the pages out is all the Word export that measures the text needs)
    if (noPictures) return Promise.resolve();
    return loadPictures(pagesEl).then(notePictures);
  }

  // ---- the Word export that looks the same -------------------------------------------------------
  // Word lays text out itself, and never quite as OpenPub does. So for this export the pages are
  // laid out here (as for printing) and every line of every text box is measured - which words
  // are on it, where it starts, how wide it is and where its baseline is - and handed to the
  // program with the publication (a text body's `exact`), which writes each line into the Word
  // document just there (core/src/docx.rs exact_text). Tables, text on its side and text with
  // pictures in its lines are left to the ordinary export.
  const installedFont = new Map();
  /** The font a run is really drawn in: its own, or Calibri when that isn't installed (render.js fontFamily). */
  function drawnFont(name) {
    if (!installedFont.has(name)) installedFont.set(name, fontInstalled(name) ? name : 'Calibri');
    return installedFont.get(name);
  }
  /**
   * The lines of a text flow as laid out: { styles: [look], lines: [{ y, col, pieces: [{ s, t, x,
   * w }] }] }, in points from the top left of the shape's own box (`box`: its element), `y` the
   * baseline. Null if the flow holds something this can't describe (a picture in a line).
   */
  function flowLines(flow, box, shape, cellK, cellLeft) {
    let origin = box.getBoundingClientRect();
    // (a cell's lines are measured across from where the table's columns say the cell starts:
    // the browser puts cell edges on whole pixels, Word where the widths add up to)
    if (cellLeft != null) origin = { left: cellLeft, top: origin.top, width: origin.width, height: origin.height };
    // objects that sit in the lines: where each is drawn (they become objects of their own)
    const objects = [];
    for (const ob of flow.querySelectorAll('.op-obj')) {
      const outer = ob.parentElement.closest('.op-obj');
      if (outer && flow.contains(outer)) continue; // (an object inside an object in the line)
      const run = ob.opRun, owner = flow.opOwner;
      let at = null;
      if (run && run.object && owner && !owner._commit) owner.paras.forEach((p, pi) => p.runs.forEach((r, ri) => { if (r === run) at = [pi, ri]; }));
      if (!at) return null; // (text carried on from another box with a picture in it: the ordinary export)
      const rc = (ob.querySelector('.op-shape') || ob).getBoundingClientRect();
      objects.push({ p: at[0], r: at[1], rc });
    }
    // (`cellK`: the flow of a table's cell, `box` the cell: screen pixels to a point, from its table)
    const k = cellK || (shape.w > 0 ? origin.width / shape.w : 0);
    if (!(k > 0)) return null;
    // only the lines the frame shows (as tools/linecount.js); a cell shows all its text
    const frame = flow.parentElement;
    const shownTo = cellK ? Infinity : flow.classList.contains('op-cut') ? flow.getBoundingClientRect().bottom
      : frame && frame.classList.contains('op-whole') ? Infinity : (frame || box).getBoundingClientRect().bottom;
    const cols = flow.opCols, flowLeft = flow.getBoundingClientRect().left;
    // (a drop cap, and a "Continued on page" notice, stand beside or under the lines: a frame of
    // their own in Word, as a column is)
    let apart = 0;
    const colOf = (rc) => (apart ? apart : cols ? Math.max(0, Math.floor(((rc.left - flowLeft) / k + 0.5) / (cols.w + cols.gap))) : 0);
    const styles = [], styleKeys = new Map();
    const styleOfRun = (run) => {
      const st = cleanRun(Object.assign({}, run, { text: '' }));
      delete st.object;
      delete st.field;
      st.font = drawnFont(st.font);
      const key = JSON.stringify(st);
      if (!styleKeys.has(key)) { styleKeys.set(key, styles.length); styles.push(st); }
      return styleKeys.get(key);
    };
    const lines = []; // { base, t, b, col, items: [{ left, right, text, s }] }
    // Which line a box of text is on: the one with its baseline (words and spaces alike). Text
    // with no baseline to go by (raised or lowered) goes to the line whose baseline runs through
    // it, or else the line it overlaps most. `probe`: only asking (the line's box isn't grown).
    const lineOf = (rc, base, size, probe) => {
      const col = colOf(rc);
      const over = (l) => Math.min(l.b, rc.bottom) - Math.max(l.t, rc.top);
      let line = base == null ? null : lines.find((l) => l.col === col && l.base != null && Math.abs(l.base - base) <= Math.max(1, 0.15 * size));
      if (!line && base == null) {
        const mine = lines.filter((l) => l.col === col && l.base != null);
        const through = mine.filter((l) => l.base > rc.top && l.base < rc.bottom + 1);
        const want = rc.top + 0.8 * rc.height;
        if (through.length) line = through.reduce((a, b) => (Math.abs(a.base - want) <= Math.abs(b.base - want) ? a : b));
        else line = mine.filter((l) => over(l) > 0.3 * rc.height).sort((a, b) => over(b) - over(a))[0] || null;
      }
      // (a line that so far holds only such text is taken over by the first text with a baseline)
      if (!line) line = lines.find((l) => l.col === col && l.base == null && over(l) > 0.5 * Math.min(l.b - l.t, rc.height)) || null;
      if (!line) { line = { base, t: rc.top, b: rc.bottom, col, items: [] }; lines.push(line); }
      else if (line.base == null && base != null) line.base = base;
      if (!probe) {
        line.t = Math.min(line.t, rc.top);
        line.b = Math.max(line.b, rc.bottom);
      }
      return line;
    };
    const range = document.createRange();
    const rectsOf = (node, a, b) => { range.setStart(node, a); range.setEnd(node, b); return [...range.getClientRects()].filter((r) => r.height > 0.5); };
    const symbolFont = (f) => SYMBOL.test(f || '');
    const shownText = (t, font) => {
      t = t.replace(/[\u00ad\u200b\u2060\ufeff]/g, '');
      return symbolFont(font) ? t.replace(/[\uf020-\uf0ff]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xf000)) : t;
    };
    let aparts = 1000;
    const besides = frame ? [...frame.querySelectorAll(':scope > .op-notice > .op-para')] : [];
    for (const para of [...flow.children, ...besides]) {
      if (!para.classList.contains('op-para') || para.style.visibility === 'hidden') continue;
      apart = besides.includes(para) ? ++aparts : 0;
      const paraApart = apart, capApart = para.opCapText ? ++aparts : 0;
      let pending = null; // a space waiting to see whether a word follows it on its line
      const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        let owner = node.parentElement;
        while (owner && owner !== para && !owner.opRun) owner = owner.parentElement;
        // (not the words of an object in the line - a table, a text box: those are its own)
        const inside = node.parentElement.closest('.op-obj, .op-wrap');
        if (!owner || owner === para || !owner.opRun || (inside && flow.contains(inside))) continue;
        const run = owner.opRun, s = styleOfRun(run);
        const now = owner.opCap != null ? capApart : paraApart;
        if (now !== apart) { apart = now; pending = null; }
        // the baseline: the CSS baseline of the run's letters (render.js styleRun) - not for raised or lowered text
        const asc = owner.opCap != null ? owner.opCap * k : owner.opLine && !run.script ? (owner.opLine.base + owner.opLine.shift) * k : null;
        const sizePx = (run.size || 10) * k;
        const text = node.nodeValue;
        const put = (rc, t) => {
          if ((rc.top + rc.bottom) / 2 > shownTo) return;
          const line = lineOf(rc, asc == null ? null : rc.top + asc, sizePx);
          if (pending && pending.line === line) line.items.push(pending.item);
          pending = null;
          line.items.push({ left: rc.left, right: rc.right, text: shownText(t, run.font), s });
        };
        const re = /\s+|\S+/g;
        for (let m = re.exec(text); m; m = re.exec(text)) {
          const a = m.index, b = a + m[0].length;
          const rects = rectsOf(node, a, b);
          if (!rects.length) continue;
          if (/^\s/.test(m[0])) {
            // a space belongs to its line only if a word follows it there (at the end of a line it hangs)
            const rc = rects[0];
            if (rc.width > 0.01 && (rc.top + rc.bottom) / 2 <= shownTo) {
              const probe = lineOf(rc, asc == null ? null : rc.top + asc, sizePx, true);
              pending = { line: probe, item: { left: rc.left, right: rects[rects.length - 1].top === rc.top ? rects[rects.length - 1].right : rc.right, text: m[0].replace(/[\n\r\t]/g, ''), s } };
              if (!pending.item.text) pending = null;
            }
            continue;
          }
          // (a word that goes on in the next linked box ends in a hyphen: render.js op-split)
          const split = b === text.length && node.parentNode.classList.contains('op-split') ? '-' : '';
          const edge = split ? [...node.parentNode.getClientRects()].pop().right : -Infinity;
          const oneLine = rects.every((r) => Math.abs(r.top - rects[0].top) < 1);
          if (oneLine) {
            put({ left: Math.min(...rects.map((r) => r.left)), right: Math.max(edge, ...rects.map((r) => r.right)), top: rects[0].top, bottom: rects[0].bottom }, m[0] + split);
            continue;
          }
          // a word broken over two lines (at a hyphenation point): letter by letter
          let part = null;
          const flush = () => { if (part && part.text) put(part, part.text); part = null; };
          for (let i = a; i < b; i++) {
            // (a letter at the start of a line may also have a box at the end of the line before:
            // its last box with any width; an optional hyphen shows at the end of its line: its first)
            const ch = text[i];
            const wide = rectsOf(node, i, i + 1).filter((r) => r.width > 0.05);
            const rc = ch === '\u00ad' ? wide[0] : wide[wide.length - 1];
            if (!rc) continue; // (an optional hyphen the line wasn't broken at)
            if (part && Math.abs(rc.top - part.top) >= 1) flush();
            if (!part) part = { left: rc.left, right: rc.right, top: rc.top, bottom: rc.bottom, text: '' };
            part.right = Math.max(part.right, rc.right);
            part.left = Math.min(part.left, rc.left);
            // (an optional hyphen with a width is one the line was broken at: it shows as a hyphen)
            part.text += ch === '\u00ad' ? (rc.width > 0.5 ? '-' : '') : ch;
          }
          if (part && split) { part.text += split; part.right = Math.max(part.right, edge); }
          flush();
        }
      }
    }
    apart = 0;
    // the dots, dashes or line that lead to a tab stop (render.js leadTab) are a word of their own
    for (const tab of flow.querySelectorAll('.op-tab[data-lead]')) {
      const inside = tab.closest('.op-obj, .op-wrap');
      if (!tab.opRun || !tab.opLead || !tab.dataset.lead || (inside && flow.contains(inside))) continue;
      const rc = tab.getBoundingClientRect();
      if (rc.width < 0.5 || (rc.top + rc.bottom) / 2 > shownTo) continue;
      const line = lines.filter((l) => l.col === colOf(rc) && l.base != null && l.base > rc.top && l.base < rc.bottom + 1)
        .sort((a, b) => Math.abs(a.base - (rc.top + 0.8 * rc.height)) - Math.abs(b.base - (rc.top + 0.8 * rc.height)))[0];
      if (!line) continue;
      const right = rc.right - tab.opLead.pad * k;
      line.items.push({ left: right - tab.opLead.w * k, right, text: tab.dataset.lead, s: styleOfRun(tab.opRun) });
    }
    const out = [];
    for (const l of lines) {
      if (!l.items.length || l.base == null) continue;
      l.items.sort((x, y) => x.left - y.left);
      // (every word and every run of spaces is a piece of its own: the Word export starts each
      // word where it starts here)
      const pieces = l.items.filter((it) => it.text).map((it) => ({ s: it.s, t: it.text, left: it.left, right: it.right }));
      if (!pieces.length) continue;
      const r4 = (v) => Math.round(v * 1000) / 1000;
      out.push({ y: r4((l.base - origin.top) / k), col: l.col, pieces: pieces.map((p) => ({ s: p.s, t: p.t, x: r4((p.left - origin.left) / k), w: r4((p.right - p.left) / k) })) });
    }
    const r3 = (v) => Math.round(v * 1000) / 1000;
    return { styles, lines: out, objects: objects.map((o) => ({ p: o.p, r: o.r, x: r3((o.rc.left - origin.left) / k), y: r3((o.rc.top - origin.top) / k), w: r3(o.rc.width / k), h: r3(o.rc.height / k) })) };
  }
  /** Measures every text box of the pages as laid out now (all of them, at their real size: after
   * preparePrint). The text bodies given their lines (`exact`) are added to `touched`. */
  function measureExact(touched) {
    const jobs = [];
    const upright = (flow) => {
      // (a turned or flipped shape is measured as if it weren't: its text is laid out upright in it)
      for (let n = flow.parentElement; n && !n.classList.contains('op-page'); n = n.parentElement) if (n.style.transform && n.style.transform !== 'none') n.style.transform = 'none';
    };
    const tables = new Map();
    for (const flow of pagesEl.querySelectorAll('.op-flow')) {
      if (!flow.opOwner) continue;
      const box = flow.closest('.op-shape');
      const shape = box && box.opShape;
      if (!shape) continue;
      const td = flow.closest('td');
      if (td) {
        // a table that stands on the page by itself (not one in a line of text): its cells
        if (shape.kind !== 'table' || !shape.table || !shape.table.cells.includes(flow.opOwner)) continue;
        upright(flow);
        if (!tables.has(shape)) tables.set(shape, { box, cells: [] });
        tables.get(shape).cells.push({ flow, td, cell: flow.opOwner });
        continue;
      }
      if (!shape.text || shape.wordart || shape.text.rotate || shape.kind === 'table') continue;
      upright(flow);
      jobs.push({ flow, box, shape });
    }
    // tables: every cell's lines from the cell's corner, and the rows as tall as they are drawn
    for (const [shape, t] of tables) {
      const table = t.box.querySelector('table');
      const k = shape.w > 0 ? t.box.getBoundingClientRect().width / shape.w : 0;
      const rows = table ? [...table.rows] : [];
      if (!(k > 0) || rows.length !== shape.table.rows.length) continue;
      const got = [];
      let sound = true;
      const tableLeft = table.getBoundingClientRect().left;
      for (const c of t.cells) {
        let lines = null;
        const before = shape.table.cols.slice(0, c.cell.c0).reduce((a, b) => a + b, 0);
        try { lines = flowLines(c.flow, c.td, shape, k, tableLeft + before * k); } catch (e) { lines = null; }
        if (!lines) { sound = false; break; }
        got.push([c.cell, lines]);
      }
      // (a table with something in a cell that can't be described is left to the ordinary export, whole)
      if (!sound) continue;
      for (const [cell, lines] of got) { cell.exact = lines; touched.push(cell); }
      shape.table.exact_rows = rows.map((r) => Math.round(r.getBoundingClientRect().height / k * 1000) / 1000);
      touched.push({ table: shape.table });
    }
    for (const j of jobs) {
      let got = null;
      try { got = flowLines(j.flow, j.box, j.shape); } catch (e) { got = null; }
      if (!got) continue;
      if (j.shape.text.exact) {
        // (a second flow of the same shape: its lines join the first's)
        const base = j.shape.text.exact.styles.length;
        j.shape.text.exact.styles.push(...got.styles);
        j.shape.text.exact.lines.push(...got.lines.map((l) => ({ y: l.y, col: l.col + 100, pieces: l.pieces.map((p) => Object.assign({}, p, { s: p.s + base })) })));
      } else {
        j.shape.text.exact = got;
        touched.push(j.shape.text);
      }
    }
  }
  /** A shape Word can't draw as OpenPub does: WordArt (Word has its own, flatter, kind), a shape
   * filled with a pattern (Word gets a plain colour), and a 3-D one (its words turn with it). */
  const needsPicture = (s) => !!s.wordart || !!(s.fill && s.fill.pattern) || !!(s.extrude && OpenPub.solidBox(s));
  /**
   * For the Word export that looks the same: a picture of each such shape as the page draws
   * it - without its text, which is placed line by line over it - on clear paper. Returns the
   * pictures (PNG, base64); each shape is given `as_picture` (which picture, and the box it
   * covers on the page) and noted in `touched` for taking it off again.
   */
  async function shapePictures(touched) {
    const pics = [];
    for (let i = 0; i < doc.pages.length; i++) {
      const list = [];
      const walk = (s) => {
        // (the members of a turned or flipped group are left to the ordinary export)
        if (s.kind === 'group') { if (!s.rotation && !s.flip_h && !s.flip_v) (s.children || []).forEach(walk); return; }
        if (needsPicture(s) && ((s.w > 0 && s.h > 0) || s.kind === 'line')) list.push(s);
      };
      doc.pages[i].shapes.forEach(walk);
      for (const s of list) {
        if (pics.length >= 300) break;
        const copy = clone(s);
        if (!copy.wordart) delete copy.text;
        delete copy.link;
        delete copy.as_picture;
        const b = aabb(s), solid = s.extrude && OpenPub.solidBox(s);
        // room around it: a shadow, an outline, the depth of letters turned in space
        const shadow = s.shadow ? Math.max(Math.abs(s.shadow.dx || 0), Math.abs(s.shadow.dy || 0)) + (s.shadow.blur > 0 && s.shadow.blur <= 200 ? s.shadow.blur / 2 : 0) + 6 : 0;
        // (the lines of words round a circle lie outside and inside it; a reflection hangs below)
        const round = s.wordart && s.shape_type >= 144 && s.shape_type <= 147 && /\n/.test(String(s.wordart.text || '').trim());
        const mirror = s.reflection ? (s.reflection.size || 0) * b.h + (s.reflection.distance || 0) + 4 : 0;
        const m = Math.ceil(Math.max(6, shadow, mirror, s.glow && s.glow.size > 0 ? Math.min(400, s.glow.size) + 4 : 0, s.wordart ? Math.min(round ? 300 : 160, (round ? 0.6 : 0.35) * Math.max(b.w, b.h)) : (s.line ? s.line.width || 0 : 0) + 2,
          ...(solid ? [b.x - solid[0], b.y - solid[1], solid[2] - b.x - b.w, solid[3] - b.y - b.h].map((v) => Math.min(1000, v + 2)) : [])));
        const crop = { x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m };
        const dpi = Math.max(72, Math.min(200, 4000 * 72 / Math.max(crop.w, crop.h)));
        const alone = Object.assign({}, doc, { pages: [Object.assign({}, doc.pages[i], { shapes: [copy], background: null, background_fill: null })] });
        let data = null;
        try { data = await pagePicture(0, dpi, 'png', { from: alone, crop, clear: true }); } catch (e) { data = null; }
        if (!data) continue;
        s.as_picture = { image: pics.length, x: crop.x, y: crop.y, w: crop.w, h: crop.h, words: s.wordart ? String(s.wordart.text || '').replace(/\s+/g, ' ').trim().slice(0, 300) : '' };
        pics.push(data);
        touched.push({ picture: s });
      }
    }
    return pics;
  }
  /** Takes off what measureExact and shapePictures put on the publication. */
  function clearExact(touched) {
    for (const t of touched) {
      if (t.table) delete t.table.exact_rows;
      else if (t.picture) delete t.picture.as_picture;
      else delete t.exact;
    }
  }
  // The fonts that come with Windows 10 and 11 and with Microsoft Office: text in any other font
  // may be shown in a different one when a Word file is opened on another computer. (Names in
  // lower case; a family's other weights and widths begin with its name.)
  const COMMON_FONTS = ('arial|arial black|arial narrow|arial rounded mt bold|aptos|bahnschrift|calibri|calibri light|cambria|cambria math|candara|comic sans ms|consolas|constantia|corbel|courier new|ebrima|'
    + 'franklin gothic|gabriola|gadugi|georgia|impact|ink free|javanese text|leelawadee ui|lucida console|lucida sans unicode|malgun gothic|microsoft sans serif|mongolian baiti|ms gothic|mv boli|myanmar text|'
    + 'nirmala ui|palatino linotype|segoe print|segoe script|segoe ui|simsun|sitka|sylfaen|symbol|tahoma|times new roman|trebuchet ms|verdana|webdings|wingdings|wingdings 2|wingdings 3|'
    + 'algerian|baskerville old face|bauhaus 93|bell mt|berlin sans fb|bernard mt condensed|blackadder itc|bodoni mt|book antiqua|bookman old style|bookshelf symbol 7|bradley hand itc|britannic bold|broadway|'
    + 'brush script mt|californian fb|calisto mt|castellar|centaur|century|century gothic|century schoolbook|chiller|colonna mt|cooper black|copperplate gothic|curlz mt|edwardian script itc|elephant|engravers mt|'
    + 'eras bold itc|eras demi itc|eras light itc|eras medium itc|felix titling|footlight mt light|forte|freestyle script|french script mt|garamond|gigi|gill sans mt|gill sans ultra bold|gloucester mt extra condensed|'
    + 'goudy old style|goudy stout|haettenschweiler|harlow solid italic|harrington|high tower text|imprint mt shadow|informal roman|jokerman|juice itc|kristen itc|kunstler script|lucida bright|lucida calligraphy|'
    + 'lucida fax|lucida handwriting|lucida sans|lucida sans typewriter|magneto|maiandra gd|matura mt script capitals|mistral|modern no. 20|monotype corsiva|ms outlook|ms reference sans serif|ms reference specialty|'
    + 'mt extra|niagara engraved|niagara solid|ocr a extended|old english text mt|onyx|palace script mt|papyrus|parchment|perpetua|perpetua titling mt|playbill|poor richard|pristina|rage italic|ravie|rockwell|'
    + 'script mt bold|showcard gothic|snap itc|stencil|tempus sans itc|tw cen mt|viner hand itc|vivaldi|vladimir script|wide latin').split('|');
  /** Whether a font comes with Windows or Microsoft Office (so another computer will have it too). */
  function commonFont(name) {
    const n = String(name || '').trim().toLowerCase();
    return !n || COMMON_FONTS.some((f) => n === f || n.startsWith(f + ' '));
  }
  // Word knows most shapes by name, and what their yellow handles changed; of these only the name.
  const NO_WORD_HANDLES = new Set([17, 19, 76, 77, 78, 79, 80, 81, 82, 83, 89, 90, 91, 95, 99, 100, 101, 102, 103, 104, 105, 107, 108, 182]); // (action buttons lose their shading as an outline: those keep the name)
  /** The publication for the Word export: such a shape with its handles moved goes as its outline (0.4.13). */
  function forWord(json) {
    const d = JSON.parse(json);
    let some = false;
    const walk = (s) => {
      (s.children || []).forEach(walk);
      if (s.soft_edge && s.soft_fit) { s.soft_edge = Math.min(s.soft_edge, OpenPub.softLimit(s)); some = true; }
      if (s.path || s.wordart || !NO_WORD_HANDLES.has(s.shape_type) || !(s.adjust || []).some((v) => v != null)) return;
      let g = null;
      try { g = OpenPubGeometry(s); } catch (e) { g = null; }
      if (!g || !g.paths.length || !(s.w > 0) || !(s.h > 0)) return;
      s.path = { d: g.paths.map((p) => p.d).join(''), geo: [0, 0, s.w, s.h],
        parts: g.paths.map((p) => ({ d: p.d, fill: p.fill !== false, stroke: p.stroke !== false, shade: p.shade || 0 })) };
      if (g.text && g.text.length === 4 && g.text.every(isFinite)) s.path.text = g.text;
      some = true;
    };
    for (const p of (d.pages || []).concat(d.masters || [])) (p.shapes || []).forEach(walk);
    return some ? JSON.stringify(d) : json;
  }
  /** File > Export > Word document: `same` for the one whose pages look as they do here. */
  async function exportDocx(same) {
    if (!doc || stillBusy()) return;
    if (!same) { send({ cmd: 'docx', doc: forWord(docJson()), path: exportDocx.path }); return; }
    commitEdit();
    showNotes(['Making the Word document\u2026'], 120000);
    const touched = [];
    let json = null, pictures = [];
    try {
      await preparePrint(true);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await new Promise((r) => setTimeout(r, 30));
      measureExact(touched);
      pictures = await shapePictures(touched);
      json = JSON.stringify(doc);
    } catch (e) {
      json = null;
      showNotes(['The Word document could not be made: ' + e], 0, true);
    } finally {
      clearExact(touched);
      if (printRestore) printRestore();
    }
    if (json) send({ cmd: 'docx', doc: forWord(json), extra: pictures, path: exportDocx.path });
  }
  /**
   * Before printing or making a PDF: waits until every picture in `root` has loaded - pictures,
   * the masks of see-through pictures sent as a JPEG and a mask, WordArt picture fills and page
   * backgrounds. One that doesn't load at its print size is asked for again whole; the pages of
   * any still missing are returned (a gap on paper must never go unexplained).
   */
  async function loadPictures(root) {
    const whole = (url) => {
      const m = /(?:^|\/)img\/(\d+)\?/.exec(url || '');
      return m ? `img/${m[1]}?v=${version}` : null;
    };
    const fetched = (url) => new Promise((ok) => {
      const im = new Image();
      im.onload = () => ok(im.naturalWidth > 0);
      im.onerror = () => ok(false);
      im.src = url;
    });
    const decoded = (im) => (im.decode ? im.decode().then(() => true, () => false) : Promise.resolve(true)).then((d) => d && im.naturalWidth > 0);
    const pageOf = (e) => {
      const slot = e.closest('.bslot');
      if (slot) return Number(slot.dataset.page) || 0;
      const sh = e.closest('.sheet');
      return sh && sh.opSheet ? sh.opSheet.index + 1 : 0;
    };
    const missing = new Set();
    const jobs = [];
    for (const im of root.querySelectorAll('img')) {
      if (im.closest('.sheet.park')) continue; // (not printed)
      jobs.push((async () => {
        let ok = await decoded(im);
        if (ok && im.opMask && !(await fetched(im.opMask))) ok = false;
        if (ok) return;
        // the whole picture instead (see-through parts and all, no mask)
        const w = whole(im.getAttribute('src'));
        im.style.webkitMask = '';
        im.style.mask = '';
        im.opMask = null;
        if (w) { im.src = w; ok = await decoded(im); }
        if (!ok) missing.add(pageOf(im));
      })());
    }
    for (const im of root.querySelectorAll('image')) {
      jobs.push((async () => {
        const url = im.getAttribute('href');
        if (!url || await fetched(url)) return;
        const w = whole(url);
        if (w && await fetched(w)) im.setAttribute('href', w); else missing.add(pageOf(im));
      })());
    }
    for (const bg of root.querySelectorAll('.op-pagebg, .op-cellbg')) {
      if (bg.closest('.sheet.park')) continue; // (not printed)
      const m = /url\("([^"]+)"\)/.exec(bg.style.background || '');
      if (!m || m[1].startsWith('data:')) continue;
      jobs.push((async () => {
        if (await fetched(m[1])) return;
        const w = whole(m[1]);
        if (w && await fetched(w)) bg.style.background = bg.style.background.replace(m[1], w); else missing.add(pageOf(bg));
      })());
    }
    await Promise.all(jobs);
    return [...missing].sort((a, b) => a - b);
  }
  /** Says which pages lost a picture (loadPictures) or couldn't be drawn (`more`); the note stays
   * up after printing. */
  function notePictures(pages, more) {
    lastMissing = pages;
    const notes = [...(more || [])];
    const where = pages.filter((p) => p > 0);
    const list = where.length > 1 ? where.slice(0, -1).join(', ') + ' and ' + where[where.length - 1] : String(where[0] || '');
    if (pages.length) notes.push(`A picture ${where.length ? `on page${where.length > 1 ? 's' : ''} ${list} ` : ''}couldn't be loaded, so it is left out of the printout. Try again, or insert the picture again.`);
    if (notes.length) showNotes(notes, 20000);
  }
  let lastMissing = [];
  /** Links on objects become real links while printing, so a PDF keeps them clickable. */
  function addPrintLinks(root) {
    // (a link to a page is one inside the PDF: to the page's sheet, which is given a name)
    const place = (el, link) => {
      const sheet = el.closest('.sheet'), slot = el.closest('[data-page]');
      const to = pageOfLink(link, sheet ? sheets.findIndex((s) => s && s.el === sheet) : slot ? slot.dataset.page - 1 : current);
      // (in a booklet: the page's place on its sheet of paper)
      if (to >= 0 && slot && !sheet) { const t = root.querySelector(`.bslot[data-page="${to + 1}"]`); if (!t) return null; t.id = 'op-sheet-b' + (to + 1); return '#' + t.id; }
      if (to < 0 || !sheets[to] || !sheets[to].el) return null;
      if (!sheets[to].el.id) sheets[to].el.id = 'op-sheet-' + (doc.pages[to].id || 'at' + to);
      return '#' + sheets[to].el.id;
    };
    for (const el of root.querySelectorAll('.op-shape')) {
      const url = el.opShape && el.opShape.link, href = isPageLink(url) ? place(el, url) : url;
      if (!href || !/^(https?:\/\/|mailto:|#op-sheet-)\S+$/i.test(href)) continue;
      const a = document.createElement('a'), g = el.opShape;
      a.href = href;
      a.className = 'op-printlink';
      // (a group's element has no size of its own: its objects are placed on the page)
      a.style.cssText = `position:absolute;z-index:5;${g.kind === 'group' ? `left:${g.x}pt;top:${g.y}pt;width:${g.w}pt;height:${g.h}pt` : 'left:0;top:0;width:100%;height:100%'}`;
      a.addEventListener('click', (e) => e.preventDefault());
      el.appendChild(a);
    }
    // linked words: each run's letters go inside a link of their own (the look doesn't change)
    for (const sp of root.querySelectorAll('.op-flow span')) {
      if (!sp.opLink || sp.querySelector('a')) continue;
      const href = isPageLink(sp.opLink) ? place(sp, sp.opLink) : sp.opLink;
      if (!href) continue;
      const a = document.createElement('a');
      a.href = href;
      a.className = 'op-printlink';
      a.style.cssText = 'color:inherit;text-decoration:inherit';
      a.addEventListener('click', (e) => e.preventDefault());
      while (sp.firstChild) a.appendChild(sp.firstChild);
      sp.appendChild(a);
    }
  }
  function printAll() {
    if (!doc || stillBusy()) return;
    // (photos at 300 dpi for the size they're printed, not the camera's: a smaller, quicker job
    // for the printer)
    busy = true;
    preparePictures(PRINT_DPI).then(preparePrint).then(() => {
      window.addEventListener('afterprint', () => printRestore && printRestore(), { once: true });
      printNow();
    });
  }
  /** Has the laid-out pages made into a PDF, of sheets this size in points. `box` holds the pages;
      they are marked for a screen reader first (pdftags.js; not a poster's, which are pieces of
      one page). The PDF takes its title and language from the page they are printed from. */
  function sendPdf(width, height, path, box) {
    try {
      document.title = String(doc.name || '').replace(/\.(pub|opub)$/i, '') || 'OpenPub';
      if (box) {
        const n = new Map();
        for (const e of box.querySelectorAll('.op-para [lang]')) if (e.lang !== 'x-none') n.set(e.lang, (n.get(e.lang) || 0) + e.textContent.length);
        const main = [...n].sort((a, b) => b[1] - a[1])[0];
        document.documentElement.lang = main ? main[0] : 'en-GB';
        OpenPubTags.tag(box, described);
      }
    } catch (e) { console.error(e); /* (a PDF without them is better than none) */ }
    send({ cmd: 'pdf', width, height, path });
  }
  const PDF_PICTURES = { small: 110, usual: 220, best: 350 };
  /** What is chosen under PDF: { pages (null: all of them), dpi }, or null when the pages typed
   * aren't pages of this publication. */
  function pdfChoice() {
    const which = $('pdfwhich').value, why = $('pdfwhy');
    const pages = which === 'some' ? readPages($('pdfpages').value) : which === 'this' ? [current] : null;
    why.hidden = !(which === 'some' && !pages);
    if (!why.hidden) { why.textContent = badPages(); $('pdfpages').focus(); $('pdfpages').select(); return null; }
    return { pages, dpi: PDF_PICTURES[$('pdfpics').value] || PDF_DPI };
  }
  /** Only these of the pages laid out for printing (0.4.16): the others take no paper, and what
   * was linked to them is no link. */
  function printOnly(pages) {
    const keep = new Set(pages), real = sheets.filter((s) => s && doc.pages[s.index] && !isPark(s.index));
    let last = null;
    for (const s of real) if (keep.has(s.index)) last = s; else s.el.classList.add('leftout');
    if (last) last.el.classList.add('lastout');
    const gone = new Set(real.filter((s) => !keep.has(s.index) && s.el.id).map((s) => '#' + s.el.id));
    for (const link of pagesEl.querySelectorAll('a.op-printlink')) if (gone.has(link.getAttribute('href'))) link.replaceWith(...link.childNodes);
  }
  function exportPdf(what) {
    if (!doc || stillBusy()) return;
    const o = Object.assign({ pages: null, dpi: PDF_DPI }, what);
    // a PDF to send or hand in: pictures at 220 dpi for the size they are shown at, not the
    // camera's full size (a booklet of photos was 40 MB)
    busy = true;
    preparePictures(o.dpi).then(preparePrint).then(() => {
      if (o.pages && o.pages.length < doc.pages.length) printOnly(o.pages);
      sendPdf(doc.width, doc.height, exportPdf.path, pagesEl);
    });
  }
  const PDF_DPI = 220;
  const PRINT_DPI = 300;
  /** The most pixels each picture needs on its longer side at `dpi`, for the largest size it is
   * shown at in the publication (a cropped picture: the size of the whole picture). */
  function picturePixels(dpi) {
    const need = new Map();
    need.fills = new Set(); // (the ones that fill something)
    const add = (i, wPt, hPt) => {
      if (!Number.isInteger(i) || !(wPt > 0 && hPt > 0)) return;
      const px = Math.ceil(Math.max(wPt, hPt) / 72 * dpi);
      need.set(i, Math.max(need.get(i) || 0, px));
    };
    const inText = (paras) => { for (const p of paras || []) for (const r of p.runs || []) if (r.object) walk([r.object]); };
    // (one that is cut to its place is shown larger than the place: 0.4.10)
    const behind = (f, w, h) => { const c = (!f.tile && f.crop) || [0, 0, 0, 0]; need.fills.add(f.image); add(f.image, w / Math.max(0.01, 1 - c[0] - c[2]), h / Math.max(0.01, 1 - c[1] - c[3])); };
    const walk = (shapes) => {
      for (const s of shapes || []) {
        if (s.image != null) {
          const c = s.crop || [0, 0, 0, 0];
          add(s.image, s.w / Math.max(0.01, 1 - c[0] - c[2]), s.h / Math.max(0.01, 1 - c[1] - c[3]));
        }
        if (s.fill && s.fill.image != null) behind(s.fill, s.w, s.h);
        walk(s.children);
        if (s.text) inText(s.text.paras);
        if (s.table) for (const c of s.table.cells) { if (c.fill && c.fill.image != null) behind(c.fill, s.w, s.h); inText(c.paras); }
      }
    };
    for (const p of doc.pages) {
      walk(p.shapes);
      if (p.background_fill && p.background_fill.image != null) behind(p.background_fill, doc.width, doc.height);
    }
    return need;
  }


  // ---- booklets ---------------------------------------------------------------------------------
  // Pages two to a side of a sheet, in the order for folding the printed stack in half: sheet i has
  // pages n-1-2i and 2i on its front and 2i+1 and n-2-2i on its back (n: the pages, made up to a
  // multiple of 4 with blanks). The paper is chosen (0.4.16): pages that are too big for it are
  // printed smaller, and round smaller ones there are marks to cut along.
  const BOOK_PAPERS = [['a4', 'A4', 841.89, 595.28], ['a3', 'A3', 1190.55, 841.89], ['cut', 'Two pages wide', 0, 0]];
  let bookPaper = 'a4';
  try { const v = localStorage.getItem('openpub.bookpaper'); if (BOOK_PAPERS.some((p) => p[0] === v)) bookPaper = v; } catch (e) { /* A4 */ }
  function setBookPaper(v) {
    if (!BOOK_PAPERS.some((p) => p[0] === v)) return;
    bookPaper = v;
    try { localStorage.setItem('openpub.bookpaper', v); } catch (e) { /* not remembered */ }
    bookletInfo();
  }
  function bookletPlan(on) {
    const n = Math.ceil(doc.pages.length / 4) * 4;
    const sides = [];
    for (let i = 0; i < n / 4; i++) {
      sides.push([n - 1 - 2 * i, 2 * i]);
      sides.push([2 * i + 1, n - 2 - 2 * i]);
    }
    const two = [2 * doc.width, doc.height], id = on || bookPaper, p = BOOK_PAPERS.find((x) => x[0] === id) || BOOK_PAPERS[0];
    // (the same size, give or take a hair: the paper is the pages', so nothing is scaled)
    const same = p[2] && Math.abs(two[0] - p[2]) <= 2 && Math.abs(two[1] - p[3]) <= 2;
    const paper = !p[2] || same ? two : [p[2], p[3]];
    const k = Math.min(1, paper[0] / two[0], paper[1] / two[1]);
    return { n, sides, paper, k, on: p[1], marks: paper[0] - two[0] * k > 30 || paper[1] - two[1] * k > 30 };
  }
  /** File > Print and Export: what a booklet of this publication takes, which of its pages are
   * blank (the pages are made up to a multiple of 4 at the end, as Publisher does) and a map of
   * the sheets, so the blank halves are expected rather than a surprise. */
  function bookletInfo() {
    if (!doc) return;
    const b = bookletPlan();
    const pages = doc.pages.length;
    const blanks = b.n - pages;
    const sized = (x) => `${fmtLen(x.paper[0], true)} × ${fmtLen(x.paper[1], true)} ${prefs.unit}`;
    const how = (x) => (x.k < 1 ? `each page printed smaller, at ${Math.round(x.k * 100)}%` : x.marks ? 'each page at its real size, with marks to cut along' : 'each page at its real size');
    for (const id of ['bookpaper', 'pdfbookpaper']) {
      const list = $(id);
      list.textContent = '';
      for (const p of BOOK_PAPERS) {
        const x = bookletPlan(p[0]), o = mk('option', '', p[0] === 'cut' ? `Paper ${sized(x)}: two pages exactly` : `${p[1]}: ${how(x)}`);
        o.value = p[0];
        list.appendChild(o);
      }
      list.value = bookPaper;
    }
    const paper = bookPaper === 'cut' ? `paper ${sized(b)}, ${how(b)}` : `${b.on} paper (landscape), ${how(b)}`;
    const s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    $('bookinfo').textContent = `${s(pages, 'page')} on ${s(b.n / 4, 'sheet')} of ${paper}${blanks ? `; ${s(blanks, 'blank page')} at the end (see below)` : ''}.`;
    $('pdfbookinfo').textContent = `The pages two to a side, ready to print on both sides and fold (see File > Print).${blanks ? ` ${s(blanks, 'blank page')} at the end.` : ''}`;
    const nums = [];
    for (let i = pages; i < b.n; i++) nums.push(i + 1);
    const list = nums.length > 1 ? nums.slice(0, -1).join(', ') + ' and ' + nums[nums.length - 1] : String(nums[0]);
    const which = ['the back cover', 'the inside of the back cover and the back cover', 'the last page inside, the inside of the back cover and the back cover'][blanks - 1];
    $('bookblanks').textContent = blanks
      ? `A folded booklet needs a multiple of 4 pages, so this one has ${b.n}: ${blanks > 1 ? 'pages' : 'page'} ${list} (${which}) ${blanks > 1 ? 'are' : 'is'} left blank, shaded below. To use ${blanks > 1 ? 'them' : 'it'}, add ${s(blanks, 'page')} with Page Design > Add page.`
      : `${s(pages, 'page')} fill the sheets exactly: no blank pages are added.`;
    // the map: one card per sheet, its front and back, each half with its page
    const map = $('bookmap');
    map.textContent = '';
    const hh = 40, hw = Math.max(20, Math.min(64, Math.round(hh * doc.width / doc.height)));
    const name = (i) => (i < pages ? String(i + 1) : 'blank');
    for (let i = 0; i < b.sides.length; i += 2) {
      const card = mk('div', 'bsheet');
      card.setAttribute('role', 'listitem');
      const [f, bk] = [b.sides[i], b.sides[i + 1]];
      card.setAttribute('aria-label', `Sheet ${i / 2 + 1}: front ${name(f[0])} and ${name(f[1])}, back ${name(bk[0])} and ${name(bk[1])}`);
      card.appendChild(mk('b', null, `Sheet ${i / 2 + 1}`));
      const faces = mk('div', 'bfaces');
      for (const [side, label] of [[f, 'front'], [bk, 'back']]) {
        const face = mk('div', 'bface');
        const two = mk('div', 'bpair');
        two.setAttribute('aria-hidden', 'true');
        for (const p of side) {
          const half = mk('span', p < pages ? 'bhalf' : 'bhalf blank', name(p));
          half.style.width = hw + 'px';
          half.style.height = hh + 'px';
          two.appendChild(half);
        }
        face.appendChild(two);
        face.appendChild(mk('span', 'blab', label));
        faces.appendChild(face);
      }
      card.appendChild(faces);
      map.appendChild(card);
    }
  }
  /** Lays the booklet out for printing (off screen until printed); `printRestore` takes it away. */
  function prepareBooklet() {
    commitEdit();
    select(0, null);
    busy = true;
    const b = bookletPlan();
    const style = document.createElement('style');
    style.textContent = `@page { size: ${b.paper[0]}pt ${b.paper[1]}pt; margin: 0; }`;
    document.head.appendChild(style);
    const box = document.createElement('div');
    box.id = 'printbook-out';
    document.body.appendChild(box);
    const finish = [];
    const failed = [];
    const why = (e) => (e && e.message ? e.message : String(e));
    for (const pair of b.sides) {
      const side = document.createElement('div');
      side.className = 'bside';
      side.style.width = b.paper[0] + 'pt';
      side.style.height = b.paper[1] + 'pt';
      side.dataset.pages = pair.map((i) => i + 1).join(',');
      for (const i of pair) {
        const slot = document.createElement('div');
        slot.className = 'bslot';
        slot.style.width = doc.width * b.k + 'pt';
        slot.style.height = doc.height * b.k + 'pt';
        if (i < doc.pages.length) {
          slot.dataset.page = i + 1;
          // (a page OpenPub can't draw is left blank and said so, as on screen: the others print)
          try {
            const wrap = OpenPub.renderPage(doc, i, { scale: b.k, imageUrl, imageMask });
            wrap.opIndex = i;
            slot.appendChild(wrap);
            finish.push(wrap);
          } catch (e) {
            slot.textContent = '';
            failed.push(`Page ${i + 1} couldn't be drawn: ${why(e)}`);
          }
        } else {
          slot.classList.add('bblank');
        }
        side.appendChild(slot);
      }
      if (b.marks) {
        // where to cut: a short line at the ends of every edge
        side.style.position = 'relative';
        const w = 2 * doc.width * b.k, h = doc.height * b.k, x = (b.paper[0] - w) / 2, y = (b.paper[1] - h) / 2, long = 10;
        const mark = (l, t, mw, mh) => { if (l < 0 || t < 0 || l + mw > b.paper[0] || t + mh > b.paper[1]) return; const d = mk('div', 'cutmark'); d.style.cssText = `left:${l}pt;top:${t}pt;width:${mw}pt;height:${mh}pt`; side.appendChild(d); };
        for (const cx of [x, x + w]) for (const cy of [y - long - 3, y + h + 3]) mark(cx - 0.25, cy, 0.5, long);
        for (const cy of [y, y + h]) for (const cx of [x - long - 3, x + w + 3]) mark(cx, cy - 0.25, long, 0.5);
      }
      box.appendChild(side);
    }
    for (const w of finish) {
      try { w.opFinish(); } catch (e) { failed.push(`Page ${w.opIndex + 1} may not be drawn completely: ${why(e)}`); }
    }
    addPrintLinks(box);
    document.body.classList.add('bookprint');
    printRestore = () => {
      printRestore = null;
      busy = false;
      pdfMax = null;
      pdfSplit = null;
      style.remove();
      box.remove();
      document.body.classList.remove('bookprint');
      updateButtons();
    };
    return loadPictures(box).then((pages) => notePictures(pages, failed)).then(() => b);
  }
  function printBooklet() {
    if (!doc || stillBusy()) return;
    busy = true;
    preparePictures(PRINT_DPI).then(prepareBooklet).then(() => {
      window.addEventListener('afterprint', () => printRestore && printRestore(), { once: true });
      printNow();
    });
  }
  function exportBookletPdf() {
    if (!doc || stillBusy()) return;
    busy = true;
    preparePictures(PDF_DPI).then(prepareBooklet).then((b) => sendPdf(b.paper[0], b.paper[1], exportBookletPdf.path, document.querySelector('.bside').parentElement));
  }

  // ---- large posters (0.3.73) ----------------------------------------------------------------
  // One page over several sheets of paper. A printer can't reach the edge of the paper, so each
  // sheet keeps a white edge of 1 cm; the parts overlap by 1 cm. A sheet with a neighbour on its
  // left (or above it) has a dashed line where its white edge ends: cut there, it is glued over
  // the neighbour's last centimetre.
  const POSTER = { edge: 10 * MM, over: 10 * MM, most: 80 };
  const PAPERS = { a4: [210 * MM, 297 * MM], a3: [297 * MM, 420 * MM] };
  /** How a page goes over sheets of `paper` ('a4', 'a3'): `across` sheets side by side, or
   * 'real' for its own size. { paper: [w, h], cols, rows, k (how much bigger), w, h (the
   * finished poster), part: [w, h] (what fits a sheet), step: [x, y] } in points. */
  function posterPlan(paper, across) {
    const lay = (wide) => {
      const p = PAPERS[paper] || PAPERS.a4, size = wide ? [p[1], p[0]] : [p[0], p[1]];
      const part = [size[0] - 2 * POSTER.edge, size[1] - 2 * POSTER.edge];
      const step = [part[0] - POSTER.over, part[1] - POSTER.over];
      let k = across === 'real' ? 1 : (across * step[0] + POSTER.over) / doc.width;
      // (a last row that would be only a strip: the poster a little smaller instead)
      const down = (doc.height * k - POSTER.over) / step[1], full = Math.floor(down);
      if (across !== 'real' && full >= 1 && down - full < 0.2) k = (full * step[1] + POSTER.over) / doc.height;
      const count = (len, i) => Math.max(1, Math.ceil((len - POSTER.over) / step[i] - 1e-6));
      const w = doc.width * k, h = doc.height * k;
      return { paper: size, cols: count(w, 0), rows: count(h, 1), k, w, h, part, step };
    };
    // the sheets the way round of the page; at its own size, the way round that takes fewer
    const same = lay(doc.width > doc.height);
    if (across !== 'real') return same;
    const other = lay(doc.width <= doc.height);
    return other.cols * other.rows < same.cols * same.rows ? other : same;
  }
  const cmOf = (v) => (prefs.unit === 'in' ? Math.round(v / 7.2) / 10 : Math.round(v / OpenPubOptions.UNITS[prefs.unit].pt));
  /** The sizes offered: the page's own if it is bigger than the paper, then 2 to 6 sheets across. */
  function posterSizes(paper) {
    const p = PAPERS[paper] || PAPERS.a4, out = [];
    const long = Math.max(doc.width, doc.height), short = Math.min(doc.width, doc.height);
    if (long > p[1] + 1 || short > p[0] + 1) out.push('real');
    for (let n = 2; n <= 6; n++) out.push(n);
    return out.filter((n) => { const b = posterPlan(paper, n); return b.cols * b.rows <= POSTER.most && b.cols * b.rows > 1; });
  }
  const posterChoice = () => ({ page: Math.max(1, Math.min(doc.pages.length, Math.round(num('posterpage')) || 1)) - 1, paper: $('posterpaper').value, across: $('postersize').value === 'real' ? 'real' : parseInt($('postersize').value, 10) });
  /** File > Print: the sizes for this paper, what the one chosen takes, and a map of the sheets. */
  function posterInfo(fresh) {
    if (!doc) return;
    if (fresh) $('posterpage').value = String(current + 1);
    $('posterpage').max = String(doc.pages.length);
    const paper = $('posterpaper').value, list = $('postersize'), was = list.value;
    const sizes = posterSizes(paper);
    list.textContent = '';
    for (const n of sizes) {
      const b = posterPlan(paper, n), o = document.createElement('option');
      o.value = String(n);
      o.textContent = `${cmOf(b.w)} × ${cmOf(b.h)} ${prefs.unit}: ${b.cols * b.rows} sheets${n === 'real' ? ' (real size)' : ''}`;
      list.appendChild(o);
    }
    if (sizes.map(String).includes(was)) list.value = was;
    const c = posterChoice(), b = posterPlan(c.paper, c.across);
    $('posterpage').value = String(c.page + 1); // (a page there isn't: the nearest one, 0.4.16)
    $('posterinfo').textContent = `${b.cols * b.rows} sheets of ${c.paper.toUpperCase()}, ${b.cols} across and ${b.rows} down${b.paper[0] > b.paper[1] ? ', landscape' : ''}. The finished poster is ${cmOf(b.w)} × ${cmOf(b.h)} ${prefs.unit}.`;
    const map = $('postermap'), ks = Math.min(260 / doc.width, 260 / doc.height), z = ks / b.k;
    map.textContent = '';
    map.style.width = doc.width * ks + 'px';
    map.style.height = doc.height * ks + 'px';
    try {
      const wrap = OpenPub.renderPage(doc, c.page, { scale: ks / PX, imageUrl, imageMask });
      map.appendChild(wrap);
      wrap.opFinish();
    } catch (e) { /* (the map alone) */ }
    const cut = (css) => { const d = mk('div', 'pcut'); d.style.cssText = css; map.appendChild(d); };
    for (let i = 1; i < b.cols; i++) cut(`left:${i * b.step[0] * z}px;top:0;bottom:0;width:1.5px`);
    for (let i = 1; i < b.rows; i++) cut(`top:${i * b.step[1] * z}px;left:0;right:0;height:1.5px`);
    for (let r = 0; r < b.rows; r++) for (let i = 0; i < b.cols; i++) {
      const n = mk('span', 'pno', String(r * b.cols + i + 1));
      n.style.left = i * b.step[0] * z + 4 + 'px';
      n.style.top = r * b.step[1] * z + 4 + 'px';
      map.appendChild(n);
    }
  }
  /** Lays the sheets out for printing (off screen until printed); `printRestore` takes them away. */
  function preparePoster(c) {
    commitEdit();
    select(0, null);
    busy = true;
    const b = posterPlan(c.paper, c.across);
    const style = document.createElement('style');
    style.textContent = `@page { size: ${b.paper[0]}pt ${b.paper[1]}pt; margin: 0; }`;
    document.head.appendChild(style);
    const box = document.createElement('div');
    box.id = 'printbook-out';
    document.body.appendChild(box);
    const wraps = [], failed = [];
    const E = POSTER.edge;
    for (let r = 0; r < b.rows; r++) {
      for (let i = 0; i < b.cols; i++) {
        const side = mk('div', 'bside pside');
        side.style.width = b.paper[0] + 'pt';
        side.style.height = b.paper[1] + 'pt';
        const x = i * b.step[0], y = r * b.step[1], w = Math.min(b.part[0], b.w - x), h = Math.min(b.part[1], b.h - y);
        const slot = mk('div', 'bslot');
        slot.dataset.page = c.page + 1;
        slot.style.cssText = `left:${E}pt;top:${E}pt;width:${w}pt;height:${h}pt`;
        side.appendChild(slot);
        try {
          const wrap = OpenPub.renderPage(doc, c.page, { scale: b.k, imageUrl, imageMask });
          wrap.style.left = -x + 'pt';
          wrap.style.top = -y + 'pt';
          slot.appendChild(wrap);
          wraps.push(wrap);
        } catch (e) {
          failed.push(`The page couldn't be drawn: ${e && e.message ? e.message : e}`);
        }
        // where to cut: along the whole sheet, just outside the picture
        const line = (cls, css) => { const d = mk('div', 'cut ' + cls); d.style.cssText = css; side.appendChild(d); };
        if (i) line('v', `left:${E - 0.5}pt;height:${b.paper[1]}pt`);
        if (r) line('h', `top:${E - 0.5}pt;width:${b.paper[0]}pt`);
        const name = mk('div', 'pname', `Row ${r + 1}, sheet ${i + 1}  (${r * b.cols + i + 1} of ${b.cols * b.rows})`);
        name.style.cssText = `left:${E + 4}pt;top:${E + b.part[1] + 3}pt`;
        side.appendChild(name);
        box.appendChild(side);
      }
    }
    for (const w of wraps) { try { w.opFinish(); } catch (e) { failed.push(`The page may not be drawn completely: ${e && e.message ? e.message : e}`); } }
    document.body.classList.add('bookprint');
    printRestore = () => {
      printRestore = null;
      busy = false;
      pdfMax = null;
      pdfSplit = null;
      style.remove();
      box.remove();
      document.body.classList.remove('bookprint');
      updateButtons();
    };
    return loadPictures(box).then((pages) => notePictures(pages, [...new Set(failed)])).then(() => b);
  }
  /** Prints the poster chosen, or saves it as a PDF. Pictures are sent for their size on the poster. */
  function doPoster(pdf) {
    if (!doc || stillBusy()) return;
    const c = posterChoice(), b = posterPlan(c.paper, c.across);
    hideFile();
    busy = true;
    preparePictures((pdf ? PDF_DPI : PRINT_DPI) * Math.min(4, Math.max(1, b.k))).then(() => preparePoster(c)).then(() => {
      if (pdf) { sendPdf(b.paper[0], b.paper[1], doPoster.path, null); return; }
      window.addEventListener('afterprint', () => printRestore && printRestore(), { once: true });
      printNow();
    });
  }

  // ---- several to a sheet (0.4.4) -------------------------------------------------------------
  // Small pages (badges, tickets, postcards) side by side on each sheet, at their real size, as
  // Publisher prints them; short lines round the edge show where to cut.
  /** How the pages go on sheets of `paper`: { paper: [w, h], cols, rows, x, y (the first one) }. */
  function sheetsPlan(paper, full) {
    const p = PAPERS[paper] || PAPERS.a4, lay = (w, h, edge) => {
      const cols = Math.floor((w - 2 * edge + 1) / doc.width), rows = Math.floor((h - 2 * edge + 1) / doc.height);
      return { paper: [w, h], cols, rows, x: (w - cols * doc.width) / 2, y: (h - rows * doc.height) / 2, tight: !edge };
    };
    const best = (edge) => { const tall = lay(p[0], p[1], edge), wide = lay(p[1], p[0], edge); return wide.cols * wide.rows > tall.cols * tall.rows ? wide : tall; };
    // (with a white edge a printer can manage; if fewer than two fit so, up to the edge of the
    // paper: two A5 pages are an A4, 0.4.12)
    const usual = best(POSTER.edge);
    const whole = best(0), more = whole.cols * whole.rows;
    // (`more`: how many there would be with the pages up to the edge, when that is more)
    return usual.cols * usual.rows > 1 && !(full && more > usual.cols * usual.rows) ? Object.assign(usual, { more: more > usual.cols * usual.rows ? more : 0 }) : whole;
  }
  /** The pages (from 0) on each sheet. */
  function sheetsPages(b, same) {
    const n = b.cols * b.rows, all = doc.pages.map((p, i) => i), out = [];
    if (n < 1) return out;
    if (same) for (const i of all) out.push(new Array(n).fill(i));
    else for (let i = 0; i < all.length; i += n) out.push(all.slice(i, i + n));
    return out;
  }
  function sheetsInfo(fresh) {
    if (!doc) return;
    if (fresh) $('sheetswhat').value = doc.pages.length > 1 ? 'once' : 'same';
    const paper = $('sheetspaper').value, more = sheetsPlan(paper).more, b = sheetsPlan(paper, $('sheetsfull').checked), n = b.cols * b.rows, s = sheetsPages(b, $('sheetswhat').value === 'same').length;
    $('sheetsinfo').textContent = n < 2 ? `These pages are too big to go side by side on ${paper.toUpperCase()}.` : `${b.cols} across and ${b.rows} down: ${n} to a sheet${b.paper[0] > b.paper[1] ? ', landscape' : ''}. ${s === 1 ? '1 sheet' : s + ' sheets'} of ${paper.toUpperCase()}.${b.tight ? ' The pages go up to the edge of the paper, where most printers leave a thin white strip.' : ''}${(b.cols > 1 && b.y < 15) || (b.rows > 1 && b.x < 15) ? ' There is no room for cutting marks: cut between the pages.' : ''}`;
    $('sheetsfulllab').hidden = !more;
    if (more) $('sheetsfulln').textContent = `Use the whole sheet: ${more} to a sheet`;
    $('sheetsgo').disabled = $('sheetspdf').disabled = n < 2;
  }
  function prepareSheets(b, pages) {
    commitEdit();
    select(0, null);
    busy = true;
    const style = document.createElement('style');
    style.textContent = `@page { size: ${b.paper[0]}pt ${b.paper[1]}pt; margin: 0; }`;
    document.head.appendChild(style);
    const box = document.createElement('div');
    box.id = 'printbook-out';
    document.body.appendChild(box);
    const wraps = [], failed = [], W = doc.width, H = doc.height;
    for (const list of pages) {
      const side = mk('div', 'bside pside');
      side.style.width = b.paper[0] + 'pt';
      side.style.height = b.paper[1] + 'pt';
      list.forEach((page, k) => {
        const slot = mk('div', 'bslot');
        slot.dataset.page = page + 1;
        slot.style.cssText = `left:${b.x + (k % b.cols) * W}pt;top:${b.y + Math.floor(k / b.cols) * H}pt;width:${W}pt;height:${H}pt`;
        side.appendChild(slot);
        try {
          const wrap = OpenPub.renderPage(doc, page, { scale: 1, imageUrl, imageMask });
          wrap.style.left = wrap.style.top = '0';
          slot.appendChild(wrap);
          wraps.push(wrap);
        } catch (e) {
          failed.push(`Page ${page + 1} couldn't be drawn: ${e && e.message ? e.message : e}`);
        }
      });
      // where to cut: a short line at both ends of every edge
      const cols = Math.min(b.cols, list.length), rows = Math.ceil(list.length / b.cols), long = 12;
      // (none where the pages fill the paper: it would be off the sheet)
      const mark = (x, y, w, h) => {
        if (x < 0 || y < 0 || x + w > b.paper[0] || y + h > b.paper[1]) return;
        const d = mk('div', 'cutmark');
        d.style.cssText = `left:${x}pt;top:${y}pt;width:${w}pt;height:${h}pt`;
        side.appendChild(d);
      };
      for (let i = 0; i <= cols; i++) for (const y of [b.y - long - 3, b.y + rows * H + 3]) mark(b.x + i * W - 0.25, y, 0.5, long);
      for (let i = 0; i <= rows; i++) for (const x of [b.x - long - 3, b.x + cols * W + 3]) mark(x, b.y + i * H - 0.25, long, 0.5);
      box.appendChild(side);
    }
    for (const w of wraps) { try { w.opFinish(); } catch (e) { failed.push(`A page may not be drawn completely: ${e && e.message ? e.message : e}`); } }
    document.body.classList.add('bookprint');
    printRestore = () => {
      printRestore = null;
      busy = false;
      pdfMax = null;
      pdfSplit = null;
      style.remove();
      box.remove();
      document.body.classList.remove('bookprint');
      updateButtons();
    };
    return loadPictures(box).then((p) => notePictures(p, [...new Set(failed)]));
  }
  function doSheets(pdf) {
    if (!doc || stillBusy()) return;
    const b = sheetsPlan($('sheetspaper').value, $('sheetsfull').checked), pages = sheetsPages(b, $('sheetswhat').value === 'same');
    if (b.cols * b.rows < 2) return;
    hideFile();
    busy = true;
    preparePictures(pdf ? PDF_DPI : PRINT_DPI).then(() => prepareSheets(b, pages)).then(() => {
      if (pdf) { sendPdf(b.paper[0], b.paper[1], doSheets.path, document.querySelector('.bside').parentElement); return; }
      window.addEventListener('afterprint', () => printRestore && printRestore(), { once: true });
      printNow();
    });
  }

  // ---- events ------------------------------------------------------------------------------

  const on = (id, fn) => $(id).addEventListener('click', fn);
  const num = (id) => parseFloat(String($(id).value).replace(',', '.'));
  const onChange = (id, fn) => $(id).addEventListener('change', (e) => { fn(e.target.value, e); if (e.target.type === 'text' && e.target.closest('#bar')) settled(e.target); });
  on('open', () => send(Object.assign({ cmd: 'open' }, apart())));
  on('save', () => save(false));
  on('fsave', () => { backToPage(); save(false); });
  on('saveas', () => { backToPage(); save(true); });
  on('pdf', () => { const what = pdfChoice(); if (!what) return; hideFile(); exportPdf(what); });
  onChange('pdfwhich', (v) => { $('pdfpages').hidden = v !== 'some'; $('pdfwhy').hidden = true; if (v === 'some') $('pdfpages').focus(); });
  $('pdfpages').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); $('pdf').click(); } });
  on('png', () => { hideFile(); exportPng(); });
  on('jpg', () => { hideFile(); exportPng('jpg'); });
  on('assocyes', () => { $('assocask').hidden = true; send({ cmd: 'assocAnswer', yes: true }); });
  on('assocno', () => { $('assocask').hidden = true; send({ cmd: 'assocAnswer', yes: false }); });
  on('docx', () => { if (!doc) return; hideFile(); exportDocx(false); });
  on('docxsame', () => { if (!doc) return; hideFile(); exportDocx(true); });
  on('print', () => { hideFile(); printAll(); });
  on('printbook', () => { hideFile(); printBooklet(); });
  on('printposter', () => {
    const open = $('posterbox').hidden;
    $('posterbox').hidden = !open;
    $('printposter').setAttribute('aria-expanded', String(open));
    if (open) { posterInfo(true); $('posterbox').scrollIntoView({ block: 'nearest' }); }
  });
  on('printsheet', () => {
    const open = $('sheetsbox').hidden;
    $('sheetsbox').hidden = !open;
    $('printsheet').setAttribute('aria-expanded', String(open));
    if (open) { sheetsInfo(true); $('sheetsbox').scrollIntoView({ block: 'nearest' }); }
  });
  onChange('sheetspaper', () => sheetsInfo(false));
  $('sheetsfull').addEventListener('change', () => sheetsInfo(false));
  onChange('sheetswhat', () => sheetsInfo(false));
  on('sheetsgo', () => doSheets(false));
  on('sheetspdf', () => doSheets(true));
  onChange('posterpage', () => posterInfo(false));
  onChange('posterpaper', () => posterInfo(false));
  onChange('postersize', () => posterInfo(false));
  on('postergo', () => doPoster(false));
  on('posterpdf', () => doPoster(true));
  onChange('bookpaper', setBookPaper);
  onChange('pdfbookpaper', setBookPaper);
  on('pdfbook', () => { hideFile(); exportBookletPdf(); });
  on('assoc', () => send({ cmd: 'associate' }));
  on('optfolderset', () => send({ cmd: 'optionFolder' }));
  on('optfolderx', () => { send({ cmd: 'option', key: 'folder', value: null }); $('optfolderset').focus(); });
  on('optreset', () => openAsk({
    title: 'Put the usual settings back?', text: "Every choice on this page goes back to how it was when OpenPub was new. Your publications aren't changed.",
    yes: 'Put them back', yesHint: 'All of the settings on this page', cancel: 'Cancel', cancelHint: 'Leave them as they are (Esc)',
  }, (v) => { if (v === 'yes') { send({ cmd: 'option', reset: true }); showNotes(['The usual settings are back.'], 4000); } }));
  on('newgo', newOwnSize);
  for (const id of ['neww', 'newh']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); newOwnSize(); } });
  // File > Options: which OpenPub this is, and the licences (asked for only when wanted: long)
  fetch('about.json').then((r) => r.json()).then((a) => {
    $('about').textContent = `OpenPub ${a.version} opens Microsoft Publisher files and makes publications of its own. It is free software under the MIT licence: anyone may use it, copy it and change it.`;
  }).catch(() => {});
  on('licences', async () => {
    const box = $('licencetext');
    if (!box.textContent) box.textContent = await fetch('licences.txt').then((r) => r.text()).catch(() => 'The licences couldn\'t be shown.');
    box.hidden = !box.hidden;
    $('licences').setAttribute('aria-expanded', String(!box.hidden));
  });
  // (the folder is chosen in a Windows folder window; the files are made by another OpenPub in the background)
  for (const to of ['pdf', 'docx', 'opub']) on('conv' + to, () => send({ cmd: 'convertFolder', to }));
  on('filebtn', () => showFile(doc ? 'info' : 'open'));
  on('fileback', backToPage);
  on('helpbtn', () => showFile('help'));
  for (const b of document.querySelectorAll('#filenav [data-pane]')) b.addEventListener('click', () => showFile(b.dataset.pane));
  on('undo', () => restore(undoStack, redoStack));
  on('redo', () => restore(redoStack, undoStack));
  on('prev', () => doc && turnTo(spreadOn() ? spreadStep(current, -1) : current - 1));
  on('next', () => doc && turnTo(spreadOn() ? spreadStep(current, 1) : current + 1));
  on('zoomin', () => stepZoom(1));
  on('zoomout', () => stepZoom(-1));
  // Home
  on('paste', pasteButton);
  on('cut', () => copyButton(true));
  on('copy', () => copyButton(false));
  on('bold', () => format({ bold: 'toggle' }));
  on('italic', () => format({ italic: 'toggle' }));
  on('underline', () => toggleUnderline());
  on('strike', () => format({ strike: 'toggle' }));
  on('super', () => toggleScript(1));
  on('sub', () => toggleScript(2));
  on('grow', () => stepSize(1));
  on('shrink', () => stepSize(-1));
  on('findbtn', () => showFind());
  on('spellbtn', showSpelling);
  // stage 5: WordArt, gradient, shadow, link, table style, picture adjustments
  on('waedit', () => sel && sel.shape && sel.shape.wordart && editWordArt(sel.page, sel.shape));
  on('fitbox', fitBoxToText);
  on('savebarsave', () => { $('savebar').hidden = true; save(false); });
  on('savebarx', () => { $('savebar').hidden = true; remindAfter += 10 * 60000; });
  on('fittext', shrinkTextToFit);
  $('fitbtn').addEventListener('click', () => {
    const l = fitTargets(), how = l.length && l.every((s) => (s.text.fit || '') === (l[0].text.fit || '')) ? l[0].text.fit || '' : null;
    for (const b of document.querySelectorAll('#fitpop [data-fit]')) {
      b.setAttribute('aria-checked', String(b.dataset.fit === how));
      b.disabled = !l.length; // (linked boxes keep their sizes)
    }
    const h = hyphenTargets();
    $('hyphtext').setAttribute('aria-checked', String(h.length > 0 && !h.every((s) => s.text.no_hyphen)));
  }, true);
  for (const b of document.querySelectorAll('#fitpop [data-fit]')) b.addEventListener('click', () => { closeMenus(); setFit(b.dataset.fit); });
  $('hyphtext').addEventListener('click', () => { closeMenus(); toggleHyphens(); });
  on('linkbox', armLink);
  on('unlinkbox', breakLink);
  on('contbtn', toggleContinued);
  on('prevbox', () => stepLinked(-1));
  on('nextbox', () => stepLinked(1));
  onChange('wastyle', (v) => setWordArt(null, parseInt(v, 10)));
  on('wabold', () => format({ bold: 'toggle' }));
  on('waital', () => format({ italic: 'toggle' }));
  on('waupright', () => { closeMenus(); setUpright(); });
  for (const b of document.querySelectorAll('[data-wasp]')) b.addEventListener('click', () => { closeMenus(); setArtLetters({ spacing: +b.dataset.wasp }); });
  for (const b of document.querySelectorAll('[data-waal]')) b.addEventListener('click', () => { closeMenus(); setArtLetters({ align: b.dataset.waal }); });
  onChange('waspace', (v) => { const n = parseFloat(v); if (isFinite(n)) setArtLetters({ spacing: Math.max(50, Math.min(500, n)) / 100 }); else syncToolbar(); });
  onChange('graddir', (v) => { if (v !== 'asis') setGradient(v === '' ? null : v === 'middle' ? v : parseFloat(v)); });
  onChange('pattern', (v) => setPattern(v));
  $('borderart').addEventListener('click', () => { if (doc && $('artpop').hidden) fillArt(); }, true);
  onChange('artcolor', (c) => { if (isHex(c)) setArtColor(c); });
  $('artown').addEventListener('click', (e) => { e.stopPropagation(); setArtColor(null); }); // (the menus stay open)
  $('pbown').addEventListener('click', (e) => { e.stopPropagation(); ownBorderColors(); });
  onChange('bordersize', () => setBorderSize(num('bordersize')));
  onChange('fill2', (v) => setGradient(undefined, v));
  on('shadowbtn', () => setShadow(!$('shadowbtn').classList.contains('on')));
  onChange('shadowcolor', (v) => setShadow(true, v));
  // (it stays open when there is no address, or a wrong one, and says so: 0.4.15)
  const linkWhy = (text) => { $('linkurlwhy').textContent = text || ''; $('linkurlwhy').hidden = !text; };
  const linkFromMenu = (e) => {
    const u = linkIn('linkurl');
    if (!u) {
      if (e) e.stopPropagation(); // (or the click closes the menu)
      linkWhy($('linkurl').value.trim() ? 'That isn\u2019t a web address or an e-mail address. Try one like https://www.bbc.co.uk or name@school.org.' : 'Type or paste an address first.');
      $('linkurl').focus();
      return;
    }
    setLink(u);
    closeMenus();
  };
  $('linkurl').addEventListener('input', () => linkWhy());
  on('linkset', linkFromMenu);
  $('linkbtn').addEventListener('click', () => { linkWhy(); if ($('linkpop').hidden && doc && sel) showLinkIn('linkurl', (sel.shapes.find((s) => s.link) || {}).link || ''); }, true);
  onChange('linkurlto', () => { linkWhy(); linkRow('linkurl'); if ($('linkurlto').value === 'web') $('linkurl').focus(); });
  onChange('linkaddrto', () => { linkRow('linkaddr'); if ($('linkaddrto').value === 'web') $('linkaddr').focus(); });
  on('linkdel', () => { setLink(null); closeMenus(); });
  on('linkopen', () => { const u = linkIn('linkurl'); if (!u) return; if (isPageLink(u)) closeMenus(); followLink(u, sel ? sel.page : current); });
  $('linkurl').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); linkFromMenu(); } });
  onChange('tblhead', (v) => setTableStyle({ head: v }));
  onChange('tblband', (v) => setTableStyle({ band: v }));
  on('tblplain', () => setTableStyle({ plain: true }));
  onChange('picbri', (v) => setPicture({ brightness: Math.max(-100, Math.min(100, parseFloat(v) || 0)) }));
  onChange('piccon', (v) => setPicture({ contrast: Math.max(-100, Math.min(100, parseFloat(v) || 0)) }));
  $('recbtn').addEventListener('click', () => { if ($('recpop').hidden) fillRecolour(); }, true);
  for (const id of ['texbtn', 'celltexbtn']) $(id).addEventListener('click', () => fillTextures(id === 'celltexbtn'), true);
  $('addwa').addEventListener('click', () => { if ($('wapop').hidden) fillWordArt(); }, true);
  $('bgbtn').addEventListener('click', () => { if ($('bgpop').hidden) fillBackgrounds(); }, true);
  for (const id of ['bgc1', 'bgc2', 'bgdir', 'bgpat']) onChange(id, () => ownBackground(id));
  onChange('bgfaint', (v) => faintBackground(parseFloat(v)));
  $('pgbgoff').addEventListener('click', () => { closeMenus(); setPageBackground(null, true); });
  $('pgborder').addEventListener('click', () => { if (doc && $('pgborderpop').hidden) fillBorders(); }, true);
  onChange('pbcolor', setBorderColor);
  onChange('pbwidth', (v) => setBorderWidth(parseLen(v, 'pt')));
  onChange('pbgap', (v) => setBorderGap(parseLen(v)));
  on('pball', () => borderEverywhere(false));
  on('pbnone', () => borderEverywhere(true));
  on('pbsel', () => { const s = theBorder(); closeMenus(); if (s) select(current, s); });
  on('bgfile', () => { closeMenus(); askBackground(); });
  on('bgsel', () => { closeMenus(); pictureToBackground(); });
  $('tsbtn').addEventListener('click', () => { if ($('tspop').hidden) fillTableStyles(); }, true);
  on('swappic', swapPictures);
  on('altbtn', altCommand);
  on('altok', () => answerAlt('ok'));
  on('altnext', () => answerAlt('next'));
  on('altcancel', () => answerAlt('cancel'));
  $('altdeco').addEventListener('change', () => { $('alttext').disabled = $('altdeco').checked; if (!$('altdeco').checked) $('alttext').focus(); });
  for (const id of ['fxbtn', 'p-fxbtn']) $(id).addEventListener('click', () => { if ($('fxpop').hidden || $('fxpop').parentNode !== $(id).parentNode) fillEffects(); }, true);
  $('picstyle').addEventListener('click', () => { if ($('picstylepop').hidden) fillPicStyles(); }, true);
  for (const o of $('dash').options) $('pcbdash').add(new Option(o.text, o.value));
  onChange('pcbcolor', (v) => setPicBorder({ color: v }));
  onChange('pcbwidth', (v) => { const w = parseLen(v, 'pt'); if (w != null) setPicBorder({ width: Math.min(100, w) }); });
  onChange('pcbdash', (v) => setPicBorder({ dash: parseInt(v, 10) || 0 }));
  on('pcbnone', () => { closeMenus(); setPicBorder(null); });
  on('addqr', qrCommand);
  on('objbtn', () => showObjects(!objOpen()));
  on('objclose', () => { showObjects(false); view.focus(); });
  on('objup', () => stepStack(true));
  on('objdown', () => stepStack(false));
  on('objall', showAllObjects);
  $('objlist').addEventListener('click', (e) => {
    const b = e.target.closest('button'), li = b && b.closest('li');
    const s = li && objShapes().find((x) => String(x.seq) === li.dataset.seq);
    if (!s || busy) return;
    if (b.dataset.do === 'hide') hideObject(s, !s.hidden);
    else if (b.dataset.do === 'lock') lockObject(s, !s.locked);
    else if (!s.hidden) {
      select(current, s, e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'add' : undefined);
      const el = shapeEl(current, s);
      if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else showNotes(['This is hidden. Click the eye beside it to show it.'], 5000);
  });
  on('caok', () => answerCal(true));
  on('cacancel', () => answerCal(false));
  on('calprev', () => changeCalendar({ step: -1 }));
  on('calnext', () => changeCalendar({ step: 1 }));
  on('calmore', calAsk);
  for (const b of document.querySelectorAll('#casepop [data-case]')) b.addEventListener('click', () => { closeMenus(); changeCase(b.dataset.case); });
  on('qrok', () => answerQr('add'));
  on('partok', () => answerPart('save'));
  on('partcancel', () => answerPart('cancel'));
  $('partname').addEventListener('input', partCheck);
  $('partschool').addEventListener('change', partCheck);
  on('maillist', listCommand);
  on('listok', () => answerList(true));
  on('listcancel', () => answerList(false));
  on('listoff', removeList);
  on('listfile', () => $('listpick').click());
  $('listtext').addEventListener('input', sayList);
  $('listpick').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    await listFile(f);
  });
  $('listsheet').addEventListener('change', listSheet);
  on('mailfolder', () => askPictures(false));
  on('mailcat', () => { closeMenus(); makeCopies('catalogue'); });
  on('addfile', () => {
    if (!doc || busy) return;
    fileMark = editMark();
    $('filepick').click();
  });
  $('filepick').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    insertFile(f);
  });
  on('flowyes', () => answerFlow(true));
  on('flowno', () => answerFlow(false));
  on('mailprev', () => showPerson(mail.at == null ? 0 : null));
  on('mailfirst', () => showPerson(0));
  on('mailend', () => showPerson(mail.list.rows.length - 1));
  onChange('mailno', goPerson);
  // (a button clicked with a number just typed: that person first. The box would keep the keyboard, and
  // Leave out was for the person before)
  $('p-mail').addEventListener('click', (e) => {
    const b = e.target.closest('button'), box = $('mailno'), off = mail.at == null;
    if (!b || document.activeElement !== box) return;
    if (b.id === 'mailprev' && !off) box.value = String(mail.at + 1);
    box.blur();
    syncMail();
    // (the number has turned the preview on already: the button would turn it off again)
    if (b.id === 'mailprev' && off && mail.at != null) e.stopPropagation();
  }, true);
  on('mailskip', leaveOut);
  $('mailfind').addEventListener('click', () => { if ($('mailfindpop').hidden) { $('mailfindq').value = ''; fillFound(); setTimeout(() => $('mailfindq').focus(), 0); } }, true);
  $('mailfindq').addEventListener('input', fillFound);
  for (const [id, what] of [['mailonly', 'others'], ['mailnone', 'these'], ['mailall', 'back']]) $(id).addEventListener('click', (e) => { e.stopPropagation(); leaveMany(what); if ($(id).disabled) $('mailfindq').focus(); });
  $('mailsort').addEventListener('change', (e) => sortList(e.target.value));
  on('mailback', () => showPerson(Math.max(0, (mail.at || 0) - 1)));
  on('mailnext', () => showPerson(Math.min(mail.list.rows.length - 1, (mail.at || 0) + 1)));
  $('fieldbtn').addEventListener('click', fillFields, true);
  $('mailgo').addEventListener('click', () => { $('mailfill').disabled = mergePlaces() < 2; $('mailcat').disabled = !doc.pages.some((p, i) => catalogueBlock(i)); }, true);
  on('mailone', () => { closeMenus(); makeCopies(false); });
  on('mailfill', () => { closeMenus(); makeCopies(true); });
  on('qrcancel', () => answerQr('cancel'));
  on('tplsavebtn', saveTemplate);
  for (const [id, role] of [['addheader', 'header'], ['addfooter', 'footer'], ['mheader', 'header'], ['mfooter', 'footer']]) on(id, () => editHeaderFooter(role));
  on('mnumber', insertPageNumber);
  $('pnbtn').addEventListener('click', fillPageNumbers, true);
  for (const b of document.querySelectorAll('#pnpop [data-pn]')) b.addEventListener('click', () => { closeMenus(); setPageNumber(b.dataset.pn); });
  on('pnhere', () => { closeMenus(); insertPageNumber(); });
  on('pnfirst', () => { closeMenus(); setFirstNumber(!!doc.hide_first_number); });
  for (const b of document.querySelectorAll('#pnpop [data-pf]')) b.addEventListener('click', (e) => { e.stopPropagation(); setNumberStyle({ format: b.dataset.pf }); fillPageNumbers(); });
  onChange('pnstart', (v) => { const n = parseFloat(v); if (n >= 1) setNumberStyle({ start: n }); fillPageNumbers(); });
  $('pnsection').addEventListener('click', (e) => { e.stopPropagation(); toggleSection(current); fillPageNumbers(); });
  $('pncarry').addEventListener('click', (e) => { e.stopPropagation(); setNumberStyle({ start: numbersOf(sectionOf(current)[0]).start ? 0 : 1 }); fillPageNumbers(); });
  $('dtbtn').addEventListener('click', fillDates, true);
  $('colschbtn').addEventListener('click', () => { if ($('colschpop').hidden) fillColours(); }, true);
  $('fontschbtn').addEventListener('click', () => { if ($('fontschpop').hidden) fillFontSchemes(); }, true);
  for (const [id, kind] of [['partsbtn', 'page'], ['calbtn', 'calendar'], ['borderbtn', 'border'], ['advbtn', 'advert']]) {
    // (the one menu opens under whichever button was clicked)
    $(id).addEventListener('click', () => { if ($('partpop').hidden || $('partpop').dataset.kind !== kind) { own.deleting = own.renaming = own.typed = null; fillParts(kind); if (kind === 'page') ownAsk(); } }, true);
  }
  onChange('dtauto', () => { dateUpdates = $('dtauto').checked; });
  on('mdate', () => insertDate(DATE_FORMATS[0], true));
  on('pnoff', () => { closeMenus(); setPageNumber(null); });
  for (const id of ['stylebtn', 'm-style']) $(id).addEventListener('click', fillStyles, true);
  on('styleupdate', () => { closeMenus(); updateStyle(); });
  on('styledel', () => { closeMenus(); deleteStyle($('styledel').dataset.style); });
  $('stylerename').addEventListener('click', (e) => { e.stopPropagation(); showStyleRename($('stylerenbox').hidden); });
  $('stylerenok').addEventListener('click', (e) => { e.stopPropagation(); renameStyleFromMenu(); });
  $('stylerenname').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); renameStyleFromMenu(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); showStyleRename(false); $('stylerename').focus(); }
  });
  $('styleadd').addEventListener('click', (e) => { e.stopPropagation(); addStyleFromMenu(); });
  $('stylename').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); addStyleFromMenu(); } });
  on('styleclear', () => { closeMenus(); clearStyle(); });
  on('picreset', () => setPicture({ brightness: 0, contrast: 0, lum_contrast: 0, lum_bright: 0, recolor: null, gray: false, transparency: 0, shape_type: 1 }));
  onChange('pictransp', (v) => setPicture({ transparency: Math.max(0, Math.min(95, parseFloat(v) || 0)) / 100 }));
  on('picmark', toggleWatermark);
  on('picsmall', shrinkCommand);
  on('infosmall', shrinkCommand);
  on('shrok', () => answerShrink('ok'));
  on('shrcancel', () => answerShrink('cancel'));
  for (const id of ['shrfor', 'shrcut', 'shronly']) $(id).addEventListener('change', () => { if (shrinkNow && !shrinkNow.asked) shrinkAsk(); });
  on('picfit', () => fitPicture('fit'));
  on('picfill', () => fitPicture('fill'));
  onChange('textlang', (v) => setTextLang(v));
  on('pngall', () => { hideFile(); exportPages('png'); });
  on('jpgall', () => { hideFile(); exportPages('jpg'); });
  on('docxpics', () => { hideFile(); exportPages('auto', true); });
  // Shape Format: align and flip
  for (const [id, mode] of [['alnl', 'left'], ['alnc', 'center'], ['alnr', 'right'], ['alnt', 'top'], ['alnm', 'middle'], ['alnb', 'bottom']]) on(id, () => alignSel(mode));
  on('fliph', () => flipSel('h'));
  on('flipv', () => flipSel('v'));
  // Page: setup, background, border
  onChange('pgsize', (v) => {
    if (!doc) return;
    if (v !== 'custom') { const [a, b] = PAGE_SIZES[v], land = doc.width > doc.height; setPageSize(land ? b : a, land ? a : b); return; }
    // (0.4.16: it did nothing: the two boxes beside it are the ones to type in - and what is typed
    // must not go into the text that was being typed before)
    typingAway = null;
    syncPageUi();
    $('pgw').focus();
    $('pgw').select();
    showNotes(['Type the width, press Tab, type the height and press Enter.'], 6000);
  });
  on('pgport', () => doc && doc.width > doc.height && setPageSize(doc.height, doc.width));
  on('pgland', () => doc && doc.height > doc.width && setPageSize(doc.height, doc.width));
  const pageLen = (id) => { const v = parseLen($(id).value); return v !== null && v >= CM * 0.99 && v <= 500 * CM ? v : null; };
  const badSize = () => { syncPageUi(); if (doc) showNotes([`A page can be from ${fmtLen(CM)} to ${fmtLen(500 * CM)} wide and high.`], 6000, true); };
  onChange('pgw', () => { const v = pageLen('pgw'); if (doc && v) setPageSize(v, doc.height); else badSize(); });
  onChange('pgh', () => { const v = pageLen('pgh'); if (doc && v) setPageSize(doc.width, v); else badSize(); });
  $('pgbg').addEventListener('change', (e) => setPageBackground(e.target.value));
  on('pgbgnone', () => setPageFill(null));
  // (a gradient or a picture behind the page goes with it)
  on('pgbgall', () => { const pg = doc && doc.pages[current]; if (pg) setPageBackground(pg.background || null, true, pg.background_fill && clone(pg.background_fill), pg.background_sc); });
  buildShapeGallery($('shapepop'), null, drawFromGallery);
  buildShapeGallery($('chshpop'), (title) => title !== 'Lines', (type) => { closeMenus(); changeShape(type); });
  buildShapeGallery($('picshapepop'), (title) => title !== 'Lines', (type) => { closeMenus(); setPicture({ shape_type: type }); });
  // (an arc, brackets and the callouts on a line have nothing to show a picture in; the tails of the
  // others would be empty, and a bevel's pieces are the whole rectangle)
  for (const type of [19, 185, 186, 47, 48, 50, 61, 62, 63, 84]) { const b = $('picshapepop').querySelector(`[data-shape="${type}"]`); if (b) b.remove(); }
  for (const b of $('picshapepop').querySelectorAll('[data-shape]')) b.setAttribute('role', 'radio');
  on('findnext', () => findNext());
  on('findprev', () => findNext(false, true));
  on('findmaster', findOnMaster);
  for (const id of ['findcase', 'findword']) $(id).addEventListener('change', () => { findDone = false; findLast = null; clearFindMark(); $('findmsg').textContent = ''; $('findalso').hidden = true; });
  on('findclose', hideFind);
  on('replone', replaceOne);
  on('replall', replaceAll);
  for (const id of ['spclose', 'spdone']) on(id, hideSpelling);
  on('spchange', () => spellChange(false));
  on('spall', () => spellChange(true));
  on('spskip', () => spellSkip(false));
  on('spskipall', () => spellSkip(true));
  on('spadd', spellAdd);
  on('spunadd', spellUnadd);
  on('sprecheck', spellRecheck);
  $('splang').addEventListener('change', () => spellSetLang(+$('splang').value));
  $('splist').addEventListener('change', () => { if ($('splist').value) $('spto').value = $('splist').value; });
  $('splist').addEventListener('dblclick', () => { if ($('splist').value) spellChange(false); });
  $('spellpane').addEventListener('keydown', (e) => {
    if (e.key === 'F6') return;
    e.stopPropagation(); // typing here is not a command for the page
    if (e.key === 'Escape') { e.preventDefault(); hideSpelling(); }
    else if (e.key === 'F7') e.preventDefault();
    else if (e.key === 'Enter' && (e.target.id === 'spto' || e.target.id === 'splist')) { e.preventDefault(); spellChange(false); }
  });
  $('findq').addEventListener('input', () => { findDone = false; findLast = null; clearFindMark(); $('findmsg').textContent = ''; $('findalso').hidden = true; });
  $('findbar').addEventListener('keydown', (e) => {
    e.stopPropagation(); // typing here is not a command for the page
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') { e.preventDefault(); hideFind(); }
    else if (e.key === 'Enter' && e.target.id === 'findr') { e.preventDefault(); replaceOne(); }
    else if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); findNext(false, e.shiftKey); }
    else if (ctrl && (e.key === 'f' || e.key === 'h')) { e.preventDefault(); showFind(e.key === 'h'); }
    else if (ctrl && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); }
    else if (ctrl && !e.altKey && /^[zy]$/i.test(e.key) && (findDone || e.target.type !== 'text')) {
      // (straight after replacing, Undo is for what was replaced; while typing here, for the typing)
      e.preventDefault();
      const redo = e.key.toLowerCase() === 'y' || e.shiftKey;
      clearFindMark();
      findLast = null;
      restore(redo ? redoStack : undoStack, redo ? undoStack : redoStack);
      $('findmsg').textContent = '';
    }
  });
  $('findr').addEventListener('input', () => { findDone = false; });
  on('al', () => format({ align: 'left' }));
  on('ac', () => format({ align: 'center' }));
  on('ar', () => format({ align: 'right' }));
  on('aj', () => format({ align: 'justify' }));
  on('bul', toggleBullets);
  on('num', toggleNumbering);
  on('indl', () => indent(-1));
  on('indr', () => indent(1));
  for (const b of document.querySelectorAll('[data-bullet]')) b.addEventListener('click', () => setBullet(b.dataset.bullet));
  for (const b of document.querySelectorAll('[data-number]')) b.addEventListener('click', () => setNumbering(parseInt(b.dataset.number, 10), parseInt($('numstart').value, 10) || 0));
  for (const b of document.querySelectorAll('#droppop [data-drop]')) b.addEventListener('click', () => setDrop(+b.dataset.drop, +(b.dataset.up || 0), Math.round(+$('dropn').value) || 1));
  $('dropn').addEventListener('change', () => {
    const d = dropNow();
    if (d) setDrop(d.lines, d.up || 0, Math.round(+$('dropn').value) || 1);
  });
  $('dropbtn').addEventListener('click', () => {
    const d = dropNow(), now = d ? [d.lines, d.up || 0].join() : '0,0';
    $('dropn').value = d ? d.letters || 1 : 1;
    for (const b of document.querySelectorAll('#droppop [data-drop]')) b.setAttribute('aria-checked', String([+b.dataset.drop, +(b.dataset.up || 0)].join() === now));
  }, true);
  for (const b of document.querySelectorAll('[data-spacing]')) b.addEventListener('click', () => setSpacing(parseFloat(b.dataset.spacing), false));
  onChange('numstart', setListStart);
  for (const id of ['bulgap', 'numgap']) onChange(id, (v) => setListGap(parseLen(v)));
  onChange('bulsize', (v) => { const x = parseLen(v, 'pt'); if (x > 0 || !String(v).trim()) setBulletSize(x); else syncToolbar(); });
  onChange('bulother', (v) => {
    const ch = signOf(v);
    $('bulother').value = '';
    if (ch) setBullet(ch); else if (String(v).trim()) showNotes(['That isn\u2019t a sign or the code of one. Paste the sign itself, or type a code such as 2744.'], 6000);
  });
  onChange('spmult', (v) => { const x = parseFloat(String(v).replace(',', '.')); if (x >= 0.1 && x <= 10) setSpacing(x, false); else syncToolbar(); });
  onChange('spleft', (v) => setIndent('left', parseLen(v)));
  onChange('spright', (v) => setIndent('right', parseLen(v)));
  for (const b of document.querySelectorAll('[data-ul]')) b.addEventListener('click', () => setUnderline(b.dataset.ul));
  onChange('spexact', (v) => { const x = parseLen(v, 'pt'); if (x > 0) setSpacing(x, true); });
  onChange('spbefore', (v) => setParaSpace('before', parseLen(v, 'pt')));
  onChange('spafter', (v) => setParaSpace('after', parseLen(v, 'pt')));
  // (a list's own first line stands out by its bullet: left as it is)
  onChange('spfirst', (v) => {
    const x = parseLen(v);
    if (x == null || Math.abs(x) > 20 * CM) { syncToolbar(); return; }
    format({ para: (p) => { if (p.bullet) return; p.first = x; if (x < 0) p.left = Math.max(p.left || 0, -x); } });
  });
  onChange('trackpct', (v) => {
    const n = parseFloat(String(v).replace(',', '.'));
    if (n >= 10 && n <= 600) format({ tracking: Math.abs(n - 100) < 0.05 ? 0 : n / 100 }); else fillTextFx();
  });
  on('clearfmt', clearLook);
  on('pasteall', () => { closeMenus(); pasteButton(); });
  on('pasteplain', () => { closeMenus(); pasteButton(true); });
  /** Columns from the Home tab: the typing goes on where it was. */
  const homeColumns = (n) => keepTyping(() => setColumns(n));
  for (const b of document.querySelectorAll('#colpop [data-cols]')) b.addEventListener('click', () => { closeMenus(); homeColumns(+b.dataset.cols); });
  onChange('colother', (v) => { const n = parseInt(v, 10); closeMenus(); if (n >= 1 && n <= 9) homeColumns(n); else syncToolbar(); });
  on('fwd1', () => { closeMenus(); stepStack(true); });
  on('bwd1', () => { closeMenus(); stepStack(false); });
  for (const b of document.querySelectorAll('#alignpop [data-align]')) b.addEventListener('click', () => { closeMenus(); alignSel(b.dataset.align); });
  for (const b of document.querySelectorAll('#alignpop [data-dist]')) b.addEventListener('click', () => { closeMenus(); distributeSel(b.dataset.dist); });
  for (const b of document.querySelectorAll('#alignpop [data-alnto]')) b.addEventListener('click', () => { closeMenus(); setAlignTo(b.dataset.alnto); });
  for (const b of document.querySelectorAll('#rotpop [data-rot]')) b.addEventListener('click', () => { closeMenus(); if (+b.dataset.rot) rotateBy(+b.dataset.rot); else setRotation(0); });
  for (const b of document.querySelectorAll('#rotpop [data-flip]')) b.addEventListener('click', () => { closeMenus(); flipSel(b.dataset.flip); });
  on('front', () => reorder(true));
  on('fwd', () => stepStack(true));
  on('bwd', () => stepStack(false));
  on('disth', () => distributeSel('h'));
  on('distv', () => distributeSel('v'));
  $('alnto').addEventListener('change', (e) => setAlignTo(e.target.value));
  on('back', () => reorder(false));
  on('group', groupSel);
  on('ungroup', ungroupSel);
  on('dup', duplicate);
  on('del', deleteButton);
  on('selall', selectAllButton);
  // Insert
  on('inspage', addPage);
  on('insblank', () => { closeMenus(); addPage(); });
  on('insdup', () => { closeMenus(); duplicatePage(); });
  on('insmany', () => { closeMenus(); insertPages(num('inscount'), $('inswhere').value === 'before', $('inswith').value === 'copy'); });
  on('tblinsert', () => { closeMenus(); addTable(num('tblrows'), num('tblcols')); });
  // point at the size of the table, then click
  (function tableGrid() {
    const grid = $('tblgrid'), ROWS = 8, COLS = 10;
    const cells = [];
    const mark = (r, c) => {
      for (const b of cells) b.classList.toggle('on', b.opR <= r && b.opC <= c);
      $('tblgridlabel').textContent = r < 0 ? 'Choose the size of the table' : `${r + 1} × ${c + 1} table (rows × columns)`;
    };
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const b = document.createElement('button');
      b.opR = r;
      b.opC = c;
      b.setAttribute('aria-label', `${r + 1} rows, ${c + 1} columns`);
      b.addEventListener('mouseenter', () => mark(r, c));
      b.addEventListener('focus', () => mark(r, c));
      b.addEventListener('click', () => { closeMenus(); mark(-1, -1); addTable(r + 1, c + 1); });
      grid.appendChild(b);
      cells.push(b);
    }
    grid.addEventListener('mouseleave', () => mark(-1, -1));
  })();
  on('addpic', insertPicture);
  on('addframe', addFrame);
  on('addrect', () => armTool('shape', 1, 'a rectangle'));
  on('addellipse', () => armTool('shape', 3, 'an ellipse'));
  on('addline', () => armTool('line', 20));
  on('addtext', () => armTool('text'));
  // Home > Objects (as in Publisher): the same as on the Insert tab; the table and shape lists
  // open there (after this click has finished, or closing menus on the click would shut them)
  on('h-addtext', () => armTool('text'));
  on('h-addpic', insertPicture);
  on('toolcancel', () => { cancelTool(); view.focus({ preventScroll: true }); });
  onChange('arrows', setArrows);
  // Page
  on('addpage', addPage);
  on('duppage', duplicatePage);
  on('delpage', deletePage);
  on('pageup', () => movePage(current, current - 1));
  on('pagedown', () => movePage(current, current + 1));
  on('mastermode', () => setMasterMode(!masterMode));
  $('mastersbtn').addEventListener('click', fillMasters, true);
  on('masternew', () => { closeMenus(); newMaster(); });
  on('masterall', () => { closeMenus(); applyMaster(doc.pages.map((p, i) => i), masterOf(current)); });
  on('masterright', () => { closeMenus(); applySide('right'); });
  on('masterleft', () => { closeMenus(); applySide('left'); });
  $('masterpagesgo').addEventListener('click', (e) => { e.stopPropagation(); applyMasterToPages(); });
  $('masterpages').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); applyMasterToPages(); } });
  on('mastercopy', () => { closeMenus(); copyMaster(); });
  on('masterdel', () => { closeMenus(); deleteMaster(masterOf(current)); });
  $('masterren').addEventListener('click', (e) => { e.stopPropagation(); showMasterRename($('masterrenbox').hidden); });
  $('masterrenok').addEventListener('click', (e) => { e.stopPropagation(); renameMasterFromMenu(); });
  $('masterrenname').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); renameMasterFromMenu(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); showMasterRename(false); $('masterren').focus(); }
  });
  on('masterfirst', () => { closeMenus(); setDifferentFirst(!firstIsDifferent()); });
  $('mfirst').addEventListener('change', () => {
    setDifferentFirst($('mfirst').checked);
    if (masterMode) { goTo(0); updateMasterBar(); }
  });
  $('marginbtn').addEventListener('click', fillMargins, true);
  for (const b of document.querySelectorAll('#marginpop [data-margin]')) b.addEventListener('click', () => { const m = MARGINS[b.dataset.margin]; closeMenus(); setLayout({ left: m, top: m, right: m, bottom: m }); });
  for (const [id, key] of [['mgl', 'left'], ['mgt', 'top'], ['mgr', 'right'], ['mgb', 'bottom'], ['mggap', 'column_gap'], ['mgcols', 'columns'], ['mgrows', 'rows']]) {
    onChange(id, (v) => {
      const n = key === 'columns' || key === 'rows' ? Math.round(parseFloat(v)) : parseLen(v);
      if (n === null) { fillMargins(); return; }
      const change = { [key]: n };
      if (key === 'column_gap') change.row_gap = n;
      if (!setLayout(change)) showNotes(['The margins and columns have to leave room on the page.'], 5000);
      fillMargins();
    });
  }
  on('guideh', () => { closeMenus(); if (!guidesOn()) setGuidesShown(true); addGuide('h', doc.height / 2); });
  on('guidev', () => { closeMenus(); if (!guidesOn()) setGuidesShown(true); addGuide('v', doc.width / 2); });
  on('guideclear', () => { closeMenus(); removeAllGuides(); });
  on('guideshow', () => { closeMenus(); setGuidesShown(!guidesOn()); });
  $('guidebtn').addEventListener('click', () => {
    const g = guidesOf(current, masterMode);
    $('guideclear').disabled = !g.h.length && !g.v.length;
    $('guideclear').firstChild.textContent = masterMode ? 'Clear guides on the master page' : 'Clear guides on this page';
    $('guideshow').setAttribute('aria-checked', String(guidesOn()));
    $('snapguides').setAttribute('aria-checked', String(snapTo.guides));
    $('snapobjects').setAttribute('aria-checked', String(snapTo.objects));
    fillGuideLayouts();
  }, true);
  on('snapguides', () => { closeMenus(); setSnap('guides', !snapTo.guides); });
  on('snapobjects', () => { closeMenus(); setSnap('objects', !snapTo.objects); });
  on('mastershut', () => setMasterMode(false));
  // Shape format
  onChange('fill', (v) => setFill(v));
  on('nofill', () => setFill(null));
  onChange('transp', (v) => setTransparency(parseFloat(v)));
  onChange('linecolor', (v) => setLine({ color: v }));
  onChange('linewidth', (v) => setLine({ width: parseFloat(v) }));
  onChange('dash', (v) => setLine({ dash: parseInt(v, 10) }));
  onChange('linew', (v) => { const n = parseLen(v, 'pt'); if (n == null || n < 0) syncToolbar(); else setLine({ width: Math.min(n, 144) }); });
  for (const b of document.querySelectorAll('#linepop [data-compound]')) b.addEventListener('click', () => { closeMenus(); setLine({ compound: +b.dataset.compound }); });
  for (const end of ['start', 'end']) {
    onChange('tip' + end, (v) => setTip(end, +v, null));
    onChange('tip' + end + 'size', (v) => setTip(end, null, +v));
  }
  for (const [id, key] of [['gx', 'x'], ['gy', 'y'], ['gw', 'w'], ['gh', 'h']]) onChange(id, (v) => setGeom(key, parseLen(v)));
  on('gkeep', () => { keepShape = !keepsShape(); syncToolbar(); });
  onChange('grot', (v) => setRotation(parseFloat(String(v).replace(',', '.'))));
  on('rotl', () => rotateBy(-90));
  on('rotr', () => rotateBy(90));
  on('rot0', () => setRotation(0));
  // Text box
  ['ml', 'mt', 'mr', 'mb'].forEach((id, i) => onChange(id, (v) => setMargin(i, parseLen(v))));
  on('vt', () => setVAlign('top'));
  on('vm', () => setVAlign('middle'));
  on('vb', () => setVAlign('bottom'));
  on('turntext', turnText);
  onChange('ncols', (v) => setColumns(parseFloat(v)));
  onChange('colgap', (v) => setColumnGap(parseLen(v)));
  // Table
  on('rowabove', () => insertRows(false));
  on('rowbelow', () => insertRows(true));
  on('colleft', () => insertCols(false));
  on('colright', () => insertCols(true));
  on('delrows', deleteRows);
  on('delcols', deleteCols);
  on('merge', mergeCells);
  on('split', splitCells);
  onChange('cellfill', (v) => setCellFill(v));
  on('cellnofill', () => setCellFill(null));
  on('cvt', () => setCellVAlign('top'));
  on('cvm', () => setCellVAlign('middle'));
  on('cvb', () => setCellVAlign('bottom'));
  on('ball', () => setBorders('all'));
  on('bout', () => setBorders('outside'));
  on('bin', () => setBorders('inside'));
  on('bnone', () => setBorders('none'));
  on('bdiag', turnDiagonal);
  onChange('bcolor', (v) => setPen({ color: v }));
  onChange('bwidth', (v) => setPen({ width: parseFloat(v) }));
  for (const b of document.querySelectorAll('#bsidepop [data-bside]')) b.addEventListener('click', () => setBorders(b.dataset.bside));
  for (const b of document.querySelectorAll('#cellmarpop [data-cmar]')) b.addEventListener('click', () => setCellMargins(b.dataset.cmar));
  onChange('cellmarown', (v) => setCellMargins(parseLen(v)));
  onChange('celltransp', (v) => setCellTransparency(parseFloat(v)));
  onChange('cellgrad', (v) => { if (v !== 'asis') setCellBlend(v === '' ? null : v === 'middle' ? v : parseFloat(v)); });
  onChange('cellfill2', (v) => setCellBlend(undefined, v));
  onChange('rowh', (v) => setLineSize('row', parseLen(v)));
  onChange('colw', (v) => setLineSize('col', parseLen(v)));
  on('evenrows', () => evenOut('row'));
  on('evencols', () => evenOut('col'));
  on('tselrow', () => selectFromMenu('row'));
  on('tselcol', () => selectFromMenu('col'));
  on('tselall', () => selectFromMenu('all'));
  // Picture
  on('replacepic', () => replacePicture());
  on('takepic', takeOutPicture);
  $('capbtn').addEventListener('click', () => { if ($('cappop').hidden) fillCaptions(); }, true);
  on('crop', () => setCropMode(!cropMode));
  on('resetcrop', () => cropTo([0, 0, 0, 0]));
  ['crl', 'crt', 'crr', 'crb'].forEach((id, i) => onChange(id, (v) => setCropSide(i, parseFloat(String(v).replace(',', '.')) / 100)));

  $('zoom').addEventListener('change', (e) => setZoom(e.target.value));
  // dragging the slider zooms as it goes (not on every pixel: pages are redrawn)
  let sliderTimer = 0;
  const sliderZoom = () => {
    const z = Math.round(sliderToScale(parseFloat($('zoomslider').value)) * 100) / 100;
    if (Math.abs(z - scale) > 0.004) setZoom(z);
  };
  $('zoomslider').addEventListener('input', () => {
    $('zoompct').textContent = Math.round(sliderToScale(parseFloat($('zoomslider').value)) * 100) + '%';
    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(sliderZoom, 90);
  });
  $('zoomslider').addEventListener('change', () => { clearTimeout(sliderTimer); sliderZoom(); $('zoomslider').blur(); if (!resumeTyping()) view.focus({ preventScroll: true }); });
  $('zoompct').addEventListener('dblclick', () => setZoom(1));
  // Two pages side by side are only useful when the whole spread is on screen: "Fit width" turns
  // into "Whole page" while the two-page view is on (and back again after)
  let spreadZoomed = false;
  $('spread').addEventListener('change', () => keepTyping(() => {
    if (spreadOn() && zoomMode === 'fit-width') { zoomMode = 'fit-page'; spreadZoomed = true; }
    else if (!spreadOn() && spreadZoomed && zoomMode === 'fit-page') zoomMode = 'fit-width';
    if (!spreadOn()) spreadZoomed = false;
    relayout(true);
  }));
  // View
  on('vnormal', () => setMasterMode(false));
  on('vmaster', () => setMasterMode(true));
  on('vsingle', () => setSpread(false));
  on('vtwo', () => setSpread(true));
  on('vz100', () => setZoom(1));
  on('vzpage', () => setZoom('fit-page'));
  on('vzwidth', () => setZoom('fit-width'));
  on('vzsel', zoomToSel);
  $('vzoom').addEventListener('change', (e) => setZoom(e.target.value));
  const onTick = (id, fn) => $(id).addEventListener('change', (e) => fn(e.target.checked));
  onTick('sh-bounds', (v) => setShown('bounds', v));
  onTick('sh-fields', (v) => setShown('fields', v));
  onTick('sh-marks', (v) => setShown('marks', v));
  onTick('sh-guides', setGuidesShown);
  onTick('sh-rulers', setRulers);
  onTick('sh-pages', setPageList);
  onTick('sh-scratch', setScratch);
  onTick('sh-objects', showObjects);
  on('marks', () => setShown('marks', !VIEW_OWN.marks));
  for (const what of ['bounds', 'fields']) { let v = null; try { v = localStorage.getItem('openpub.' + what); } catch (e) { /* off */ } if (v === '1') setShown(what, true); }
  { let v = null; try { v = localStorage.getItem('openpub.pagelist'); } catch (e) { /* shown */ } if (v === '0') setPageList(false); }
  // Review
  on('rv-spell', showSpelling);
  on('rv-check', () => { showFile('info'); showCheck(); });
  onTick('rv-under', (v) => send({ cmd: 'option', key: 'spelltype', value: v }));
  $('rv-lang').addEventListener('click', () => {
    const st = currentStyle(), cur = (st && st.lang) || 0x809, box = $('langlist');
    box.textContent = '';
    for (const [n, name] of TEXT_LANGS) {
      const b = mk('button', '', name);
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(n === cur || (n === 0xc0a && cur === 0x40a)));
      b.title = 'The selected text is in this language';
      b.addEventListener('click', () => { closeMenus(); setTextLang(n); });
      box.appendChild(b);
    }
  }, true);
  on('langnew', () => { closeMenus(); showFile('options'); });

  for (const id of ['color', 'm-color']) $(id).addEventListener('change', (e) => { resumeTyping(); format({ color: e.target.value }); });
  for (const b of document.querySelectorAll('#hilitepop [data-hl]')) b.addEventListener('click', () => { closeMenus(); setHighlight(b.dataset.hl || null); });
  on('addlink', linkCommand);
  for (const b of document.querySelectorAll('#textfxpop [data-tfx]')) b.addEventListener('click', () => { closeMenus(); textEffect(b.dataset.tfx); });
  for (const b of document.querySelectorAll('#textfxpop [data-track]')) b.addEventListener('click', () => { closeMenus(); format({ tracking: +b.dataset.track }); });
  on('wordguide', guideCommand);
  on('gposok', () => answerGuidePos('ok'));
  on('gposcancel', () => answerGuidePos('cancel'));
  on('guideok', () => answerGuide('ok'));
  on('guidedel', () => answerGuide('remove'));
  on('guidecancel', () => answerGuide('cancel'));
  on('tabstops', tabsCommand);
  on('tabadd', () => { $('tabsay').textContent = ''; tabRow(null).focus(); });
  on('tabedge', () => {
    // (a row left empty is used)
    const spare = [...$('tabrows').children].find((r) => !r.querySelector('input').value.trim());
    if (spare) spare.remove();
    $('tabsay').textContent = '';
    tabRow({ pos: tabsFor.wide, align: 'right', leader: '.' });
    $('tabok').focus();
  });
  on('tabok', () => answerTabs('ok'));
  on('tabcancel', () => answerTabs('cancel'));
  on('linkaskok', () => answerLink('set'));
  on('linkaskdel', () => answerLink('remove'));
  on('linkaskcancel', () => answerLink('cancel'));
  on('pastechipplain', keepTextOnly);
  on('pastechipx', hidePasteChip);
  $('pastechip').addEventListener('mousedown', (e) => e.preventDefault()); // (the typing keeps the cursor)
  document.addEventListener('mousedown', (e) => { if (pasteChip.plain != null && !$('pastechip').contains(e.target)) hidePasteChip(); }, true);
  window.addEventListener('wheel', () => { if (pasteChip.plain != null) hidePasteChip(); }, { passive: true, capture: true });
  $('pageno').addEventListener('change', (e) => {
    const v = parseInt(e.target.value, 10);
    if (v >= 1) turnTo(v - 1); else setCurrent(current);
  });
  $('pageno').addEventListener('focus', (e) => e.target.select());
  view.addEventListener('scroll', onScroll, { passive: true });
  // a value typed in a menu's box counts before the button clicked after it does its work, whether
  // that button closes the menu first or not (0.4.13; a box with data-esc sees to itself)
  $('bar').addEventListener('click', (e) => {
    const f = document.activeElement, own = f && f.tagName === 'INPUT' && !f.dataset.esc && f.closest('.pop');
    if (!own || own.hidden || !e.target.closest('button')) return;
    const carry = e.target.closest('#pncarry'), was = carry && carry.getAttribute('aria-checked');
    f.blur();
    // (a first page number just typed has taken this tick off already: the click would put it back)
    if (was === 'true' && carry.getAttribute('aria-checked') === 'false') e.stopPropagation();
  }, true);
  // Enter in a ribbon field applies it (the field's change event) and goes back to the page
  $('bar').addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.key !== 'Enter' || t.tagName !== 'INPUT' || !t.closest('.ribbon')) return;
    // (the typing is taken up again at once: the key itself must not get there too - it made a new
    // paragraph at the cursor)
    if (t.type !== 'checkbox') e.preventDefault();
    if (t.id === 'tblrows' || t.id === 'tblcols') { $('tblinsert').click(); return; }
    if (t.id === 'inscount') { $('insmany').click(); return; }
    if (t.id === 'schemesname') { $('schownuse').click(); return; }
    if (t.id === 'fontpairsname') { $('schfontuse').click(); return; }
    if (t.id === 'mailfindq') { const b = $('mailfindlist').querySelector('button'); if (b) b.click(); return; }
    if (t.closest('.pop')) t.blur();
    else view.focus({ preventScroll: true });
    if (!t.classList.contains('picker')) resumeTyping();
  });

  // toolbar buttons must not take the focus away from text being edited
  for (const id of ['bar', 'status']) {
    $(id).addEventListener('mousedown', (e) => {
      // (a colour opens OpenPub's own palette: its box doesn't need the keyboard either)
      const lab = e.target.closest('label');
      if (e.target.closest('button, input[type=color], input[type=checkbox]') || (lab && lab.querySelector('input[type=color], input[type=checkbox]'))) e.preventDefault();
    });
  }
  // a value typed in a ribbon box belongs to what is selected now, not to what is clicked next
  document.addEventListener('pointerdown', (e) => {
    const a = document.activeElement;
    if (a && a.tagName === 'INPUT' && a.closest('#bar') && view.contains(e.target)) a.blur();
  }, true);
  // Enter in the page number box goes to the page and back to the publication
  $('pageno').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); view.focus({ preventScroll: true }); } });

  // drop-down menus
  for (const b of document.querySelectorAll('#wrappop [data-wrap]')) b.addEventListener('click', () => setWrap(b.dataset.wrap));
  for (const b of document.querySelectorAll('#wrappop [data-side]')) b.addEventListener('click', () => setWrapSide(b.dataset.side));
  onChange('wrapgap', (v) => setWrapGap(parseLen(v)));
  on('painter', () => armPainter());
  $('painter').addEventListener('dblclick', () => armPainter(true));
  on('checkpub', showCheck);
  on('printcheck', () => { showFile('info'); showCheck(); });
  // (the symbols list shows the recently used ones as of now)
  $('addsym').addEventListener('click', buildSymbolPop);
  // (Table and Shapes are on the Home tab as well as Insert: the one menu opens under whichever
  // button was clicked - it is moved there - so Home doesn't have to switch to the Insert tab)
  for (const [btn, menu] of [['chshbtn', 'chshpop'], ['picstyle', 'picstylepop'], ['picshape', 'picshapepop'], ['picborder', 'picborderpop'], ['linemore', 'linepop'], ['waletters', 'waletpop'], ['borderart', 'artpop'], ['linkbtn', 'linkpop'], ['shapesbtn', 'shapepop'], ['h-shapes', 'shapepop'], ['bulmenu', 'bulpop'], ['ulmenu', 'ulpop'], ['nummenu', 'numpop'], ['spbtn', 'sppop'], ['textfx', 'textfxpop'], ['capbtn', 'cappop'], ['texbtn', 'texpop'], ['celltexbtn', 'texpop'], ['shadebtn', 'shadepop'], ['cellmarbtn', 'cellmarpop'], ['bsides', 'bsidepop'], ['tselbtn', 'tselpop'], ['tsbtn', 'tspop'], ['recbtn', 'recpop'], ['fxbtn', 'fxpop'], ['p-fxbtn', 'fxpop'], ['dropbtn', 'droppop'], ['fitbtn', 'fitpop'], ['fieldbtn', 'fieldpop'], ['mailgo', 'mailpop'], ['stylebtn', 'stylepop'], ['pnbtn', 'pnpop'], ['partsbtn', 'partpop'], ['calbtn', 'partpop'], ['borderbtn', 'partpop'], ['advbtn', 'partpop'], ['dtbtn', 'dtpop'], ['addtable', 'tblpop'], ['h-addtable', 'tblpop'], ['addsym', 'sympop'], ['mastersbtn', 'masterpop'], ['marginbtn', 'marginpop'], ['colschbtn', 'colschpop'], ['fontschbtn', 'fontschpop'], ['guidebtn', 'guidepop'], ['wrapbtn', 'wrappop'], ['hilite', 'hilitepop'], ['casebtn', 'casepop'],
    ['pastemenu', 'pastepop'], ['inspagemenu', 'inspagepop'], ['addwa', 'wapop'], ['bgbtn', 'bgpop'], ['pgborder', 'pgborderpop'], ['mailfind', 'mailfindpop'], ['colbtn', 'colpop'], ['fwdmenu', 'fwdpop'], ['bwdmenu', 'bwdpop'], ['h-wrap', 'wrappop'], ['h-align', 'alignpop'], ['h-rot', 'rotpop'], ['rv-lang', 'langpop'], ['m-hilite', 'hilitepop'], ['m-style', 'stylepop']]) {
    $(btn).addEventListener('click', (e) => {
      e.stopPropagation();
      const m = $(menu), home = $(btn).parentNode;
      const open = m.hidden || m.parentNode !== home;
      closeMenus($(btn));
      if (m.parentNode !== home) home.appendChild(m);
      m.hidden = !open;
      $(btn).setAttribute('aria-expanded', String(open));
      if (open) { m.scrollTop = 0; syncToolbar(); if (menu === 'textfxpop') fillTextFx(); keepMenuInWindow(m); }
    });
  }
  /** A menu opens with its left edge under its button; one that would stick out of the window
   * on the right (a wide menu under a button near the edge) is moved left to fit, and a tall
   * one that scrolls ends at the bottom of the window (0.3.99: low down in a folded group). */
  function keepMenuInWindow(m) {
    m.style.top = m.style.bottom = m.style.maxHeight = m.style.overflowY = '';
    if ($('minibar').contains(m)) {
      // (under its button, or over it where there is more room)
      const b = m.parentNode.getBoundingClientRect(), below = window.innerHeight - b.bottom - 9, above = b.top - 9, h = m.offsetHeight, up = h > below && above > below;
      if (up) { m.style.top = 'auto'; m.style.bottom = 'calc(100% + 3px)'; }
      if (h > (up ? above : below)) { m.style.maxHeight = Math.max(100, up ? above : below) + 'px'; m.style.overflowY = 'auto'; }
    }
    if (m.classList.contains('right')) return;
    m.style.left = '';
    const over = m.getBoundingClientRect().right - (window.innerWidth - 6);
    if (over > 0) m.style.left = -Math.min(over, Math.max(0, m.getBoundingClientRect().left - 6)) + 'px';
    if ($('minibar').contains(m) || (!m.classList.contains('parts') && !m.classList.contains('tall'))) return;
    m.style.maxHeight = '';
    const r = m.getBoundingClientRect(), room = window.innerHeight - 6 - r.top;
    if (r.height > room) m.style.maxHeight = Math.max(160, room) + 'px';
  }
  /** Closes the drop-down menus and folded ribbon groups (but not the folded group holding `keep`). */
  function closeMenus(keep) {
    const inside = keep && keep.closest('.pop'); // a colour box in a menu: that menu stays
    // (a value typed in a menu's box counts from now on: before what was clicked, not after it, 0.4.13)
    const f = document.activeElement, own = f && f.tagName === 'INPUT' && f.closest('.pop');
    if (own && own !== inside && !own.hidden) f.blur();
    for (const m of document.querySelectorAll('.pop')) if (m !== inside) m.hidden = true;
    for (const b of document.querySelectorAll('[aria-haspopup]:not(.gfold)')) if (!inside || !inside.parentElement.contains(b)) b.setAttribute('aria-expanded', 'false');
    closeFolds(keep);
  }
  document.addEventListener('click', (e) => {
    const t = e.target;
    // fields inside a menu keep it open
    if (t.closest && t.closest('.pop') && t.closest('label, input, select')) return;
    // and inside an opened ribbon group: its fields and lists keep it open (a button closes it)
    if (t.closest && t.closest('.grp.open > .gb') && t.closest('label, input, select')) {
      for (const m of document.querySelectorAll('.pop')) if (!m.contains(t)) m.hidden = true;
      return;
    }
    closeMenus();
  });
  document.addEventListener('keydown', (e) => {
    // (a box in a menu that closes by itself has data-esc)
    const g = e.key === 'Escape' && !e.opDone && !(e.target.dataset && e.target.dataset.esc) && document.querySelector('.grp.open');
    if (!g) return;
    e.stopPropagation();
    // (a menu open in it goes first, 0.4.13: left as it was, it came up again with the group)
    const m = g.querySelector('.pop:not([hidden])'), b = m && g.querySelector(`[aria-controls="${m.id}"]`);
    if (m) {
      m.hidden = true;
      if (b) { b.setAttribute('aria-expanded', 'false'); b.focus(); }
      return;
    }
    closeFolds();
    g.querySelector(':scope > .gfold').focus();
  }, true);

  // ---- Mini Toolbar (0.4.9) ------------------------------------------------------------------
  // As in Publisher and Word: words selected with the mouse get a small toolbar beside them, with
  // what is wanted most. It never takes the keyboard, and goes away as soon as anything else is
  // done. (File > Options turns it off.)
  const mini = { el: $('minibar'), timer: 0, from: false, scroll: 0, far: 0, native: false };
  /** Something of the toolbar's own is open or being typed in. */
  function miniBusy() {
    const el = mini.el;
    return el.contains(document.activeElement) || !!el.querySelector('.pop:not([hidden])') || (!pickEl.hidden && el.contains(pick.input)) || (!!swatchFor && el.contains(swatchFor));
  }
  function hideMini() {
    clearTimeout(mini.timer);
    mini.native = false;
    if (mini.el.hidden) return;
    if (swatchFor && mini.el.contains(swatchFor)) hideSwatches();
    if (mini.el.querySelector('.pop:not([hidden])')) closeMenus();
    if (pick.input && mini.el.contains(pick.input)) closePick();
    mini.el.hidden = true;
  }
  /** Shows it for the selected words, with the pointer at x, y (`menu`: Windows' menu opens there,
   * so it goes above the pointer). */
  function offerMini(x, y, menu) {
    const s = window.getSelection();
    if (!prefs.minibar || !editing || busy || drag || tool || fileOpen() || !s.rangeCount || !editing.flow.contains(s.anchorNode)) return;
    if (!menu && (s.isCollapsed || !plainOf(String(s)).trim())) return;
    syncToolbar();
    const el = mini.el, v = view.getBoundingClientRect();
    el.hidden = false;
    const w = el.offsetWidth, h = el.offsetHeight;
    let top = y - 12 - h;
    if (!menu) {
      const rects = [...s.getRangeAt(0).getClientRects()].filter((q) => q.width > 0.5 && q.bottom > v.top && q.top < v.bottom);
      const a = rects.length ? Math.min(...rects.map((q) => q.top)) : y, b = rects.length ? Math.max(...rects.map((q) => q.bottom)) : y;
      const line = rects.find((q) => y >= q.top - 2 && y <= q.bottom + 2);
      // over the words; under them when there is no room; else over the line the pointer is on
      if (a - h - 10 >= v.top && y - a < 170) top = a - h - 10;
      else if (b + 14 + h <= v.bottom && b - y < 170) top = b + 14;
      else top = (line ? line.top : y) - h - 10;
    }
    el.style.left = Math.round(Math.max(v.left + 4, Math.min(x - 24, v.right - w - 20))) + 'px';
    el.style.top = Math.round(Math.max(v.top + 4, Math.min(top, v.bottom - h - 4))) + 'px';
    mini.scroll = view.scrollTop;
    mini.far = Math.max(150, awayFromMini(x, y) + 70);
  }
  function awayFromMini(x, y) {
    const r = mini.el.getBoundingClientRect();
    return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
  }
  document.addEventListener('pointerdown', (e) => {
    clearTimeout(mini.timer);
    mini.from = mini.native = false;
    const t = e.target;
    if (!t.closest || t.closest('#minibar') || (miniBusy() && t.closest('.pickpop, #swatchpop, #listpop'))) return;
    hideMini();
    mini.from = e.button === 0 && e.pointerType !== 'touch' && !!t.closest('.sheet');
  }, true);
  document.addEventListener('pointerup', (e) => {
    if (!mini.from) return;
    mini.from = false;
    const x = e.clientX, y = e.clientY;
    // (a moment later: the second and third click of a double or triple click come first)
    mini.timer = setTimeout(() => offerMini(x, y), 230);
  });
  document.addEventListener('contextmenu', (e) => {
    if (e.button === 2 && editing && editing.flow.contains(e.target)) offerMini(e.clientX, e.clientY, true);
  });
  document.addEventListener('pointermove', (e) => {
    if (mini.el.hidden || e.buttons || mini.native || miniBusy()) return;
    if (awayFromMini(e.clientX, e.clientY) > mini.far) hideMini();
  }, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (['Shift', 'Control', 'Alt', 'AltGraph'].includes(e.key)) return;
    clearTimeout(mini.timer);
    // (typing goes on in the words, unless a box of its own has the keyboard; Esc closes its menu first)
    if (!mini.el.hidden && !mini.el.contains(document.activeElement) && !(e.key === 'Escape' && miniBusy())) hideMini();
  }, true);
  // (the wheel over a list of its own turns that list)
  window.addEventListener('wheel', (e) => { if (!(e.target.closest && e.target.closest('#minibar, .pickpop'))) hideMini(); }, { passive: true, capture: true });
  view.addEventListener('scroll', () => { if (!mini.el.hidden && Math.abs(view.scrollTop - mini.scroll) > 3) hideMini(); });
  window.addEventListener('resize', hideMini);
  // (its buttons, and the space between them, must not take the keyboard from the words)
  mini.el.addEventListener('mousedown', (e) => { if (!e.target.closest('input:not([type=color])')) e.preventDefault(); });
  on('m-grow', () => stepSize(1));
  on('m-shrink', () => stepSize(-1));
  on('m-bold', () => format({ bold: 'toggle' }));
  on('m-italic', () => format({ italic: 'toggle' }));
  on('m-underline', () => toggleUnderline());
  on('m-bul', () => toggleBullets());
  on('m-num', () => toggleNumbering());
  // (it stays where it is: a double click has to find the button a second time)
  on('m-painter', () => armPainter());
  $('m-painter').addEventListener('dblclick', () => armPainter(true));

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    if (!doc || busy || (zoomMode !== 'fit-width' && zoomMode !== 'fit-page')) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => keepTyping(() => relayout(true)), 120);
  });

  for (const [id, answer] of [['asksave', 'yes'], ['askdont', 'no'], ['askcancel', 'cancel']]) on(id, () => answerAsk(answer));
  // (Ctrl+Shift+8 as in Word, Ctrl+Shift+Y as in Publisher; before the text being typed has them)
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || !e.shiftKey || e.altKey || !doc || fileOpen() || (e.code !== 'Digit8' && e.key.toLowerCase() !== 'y') || document.querySelector('[aria-modal=true]:not([hidden], [hidden] *)')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    setShown('marks', !VIEW_OWN.marks);
  }, true);
  window.addEventListener('keydown', (e) => {
    if (drag && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelDrag(); }
  }, true);
  window.addEventListener('keydown', (e) => {
    if (askOpen()) { askKey(e); return; } // the question is in front: only its own keys work
    if (linkAskOpen()) { linkKey(e); return; }
    if (guideAskOpen()) { askBoxKey('guideask', answerGuide, e); return; }
    if (tabAskOpen()) { askBoxKey('tabask', answerTabs, e); return; }
    if (gposAskOpen()) { askBoxKey('gposask', answerGuidePos, e); return; }
    if (altAskOpen()) { altKey(e); return; }
    if (qrAskOpen()) { qrKey(e); return; }
    if (shrinkAskOpen()) { askBoxKey('shrinkask', answerShrink, e); return; }
    if (calAskOpen()) { calKey(e); return; }
    if (partAskOpen()) { partKey(e); return; }
    if (listAskOpen()) { listKey(e); return; }
    if (fileAskOpen()) { flowKey(e); return; }
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (e.key === 'F1') { e.preventDefault(); showFile('help'); return; }
    if (e.key === 'F3' && e.shiftKey) { e.preventDefault(); if (doc && !fileOpen() && !editing) cycleCase(); return; }
    if (e.key === 'F7') { e.preventDefault(); if (doc && !fileOpen() && !busy) showSpelling(); return; }
    if (e.key === 'Escape' && document.querySelector('.pop:not([hidden])')) { closeMenus(); return; }
    // (the tick for a new window counts while it can be seen)
    if (ctrl && key === 'o') { e.preventDefault(); send(Object.assign({ cmd: 'open' }, fileOpen() && (!$('fp-open').hidden || !$('fp-new').hidden) ? apart() : {})); return; }
    if (ctrl && key === 'n') { e.preventDefault(); showFile('new'); return; }
    if (ctrl && (key === 'f' || key === 'h') && doc && !fileOpen()) { e.preventDefault(); showFind(key === 'h'); return; }
    if (ctrl && e.shiftKey && (e.key === '>' || e.key === '<') && doc && !fileOpen()) { e.preventDefault(); if (busy) stillBusy(); else stepSize(e.key === '>' ? 1 : -1); return; }
    if (fileOpen()) {
      // the File screen is in front: only its own keys work
      if (e.key === 'Escape' && doc) { e.preventDefault(); backToPage(); }
      if (ctrl && (key === 's' || key === 'p' || key === 'z' || key === 'y')) e.preventDefault();
      if (ctrl && !e.altKey && doc && !busy && key === 's') { backToPage(); save(e.shiftKey); }
      else if (ctrl && !e.altKey && doc && !busy && key === 'p') { hideFile(); printAll(); }
      return;
    }
    if (ctrl && key === 's') { e.preventDefault(); save(e.shiftKey); return; }
    if (ctrl && key === 'p') { e.preventDefault(); printAll(); return; }
    if (e.key === 'F9' && doc && !busy) { e.preventDefault(); flipZoom(); return; }
    if (ctrl && (e.key === '+' || e.key === '=')) { e.preventDefault(); stepZoom(1); return; }
    if (ctrl && e.key === '-') { e.preventDefault(); stepZoom(-1); return; }
    if (ctrl && e.key === '0') { e.preventDefault(); setZoom('fit-width'); return; }
    if (ctrl && key === 'r') e.preventDefault(); // not "reload"
    if (e.key === 'F10' && e.altKey && !ctrl) { e.preventDefault(); if (doc) showObjects(!objOpen()); return; }
    const t = e.target;
    if (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || (t.tagName === 'SELECT' && !((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)))) return;
    if (e.key === 'Enter' && !ctrl && tool && tool.kind === 'clear' && (t === document.body || view.contains(t))) { e.preventDefault(); if (!e.repeat) { if (busy) stillBusy(); else clearAt(null); } return; }
    if (e.key === 'Enter' && !ctrl && tool && ['text', 'line', 'shape'].includes(tool.kind) && !drag && (t === document.body || view.contains(t))) { e.preventDefault(); if (!e.repeat) { if (busy) stillBusy(); else placeByKey(); } return; }
    // the Menu key, or Shift+F10: the menu of what is selected, beside it; else the page's (0.4.13)
    if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !ctrl && !e.altKey)) && doc && !busy && !drag) {
      if (t.closest && t.closest('#ctxmenu, .thumb')) return;
      e.preventDefault();
      menuKey = performance.now();
      cancelTool();
      closeMenus();
      menuFromKeys();
      return;
    }
    // keys typed on a ribbon button (reached with Tab) are for the ribbon, not the page
    if (!ctrl && t.closest && t.closest('#bar')) return;
    // (Enter and Space on any other button press it: they are not for what is selected on the page)
    if (!ctrl && (e.key === 'Enter' || e.key === ' ') && t.closest && t.closest('button, [role=button]')) return;
    // (Delete in the list of pages: the page, as in Publisher)
    if (!ctrl && e.key === 'Delete' && !sel && t.closest && t.closest('.thumb') && !masterMode && !busy) {
      e.preventDefault();
      if (e.repeat) return; // (one press, one page)
      if (doc.pages.length < 2) { showNotes(['This is the only page: a publication has at least one.'], 5000); return; }
      const n = t.closest('.thumb').opThumb.index;
      if (n !== current) goTo(n);
      deletePage();
      showNotes([`Page ${n + 1} is deleted. Ctrl+Z puts it back.`], 6000);
      if (thumbs[current]) thumbs[current].el.focus({ preventScroll: true });
      return;
    }
    // nothing changes while pictures, a PDF or a printout are being made of the pages (0.4.16)
    if (busy && doc && ((ctrl && (/^[zydgxvbiu]$/.test(key) || key in ALIGN_KEYS || e.code === 'BracketRight' || e.code === 'BracketLeft'))
      || (!!sel && (['Delete', 'Backspace', 'F2', 'Enter'].includes(e.key) || e.key.startsWith('Arrow') || (!ctrl && e.key.length === 1 && e.key !== ' '))))) { e.preventDefault(); stillBusy(); return; }
    if (ctrl && key === 'z') { e.preventDefault(); restore(e.shiftKey ? redoStack : undoStack, e.shiftKey ? undoStack : redoStack); return; }
    if (ctrl && key === 'y') { e.preventDefault(); restore(redoStack, undoStack); return; }
    if (ctrl && key === 'd') { e.preventDefault(); duplicate(); return; }
    if (ctrl && !e.altKey && !e.shiftKey && key === 'k') { e.preventDefault(); linkCommand(); return; }
    // (as in PowerPoint) Ctrl+] forward, Ctrl+[ backward; with Shift, to the front or the back
    if (ctrl && !e.altKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
      e.preventDefault();
      if (sel) { if (e.shiftKey) reorder(e.code === 'BracketRight'); else stepStack(e.code === 'BracketRight'); }
      return;
    }
    if (ctrl && key === 'g') { e.preventDefault(); if (e.shiftKey) ungroupSel(); else groupSel(); return; }
    if (ctrl && key === 'a') { e.preventDefault(); selectAll(); return; }
    // (copy and paste a look, as in Word)
    if (ctrl && e.shiftKey && !e.altKey && (key === 'c' || key === 'v')) { e.preventDefault(); if (key === 'c') copyLook(); else pasteLook(); return; }
    if (ctrl && key === 'c') { if (sel) copySel(false); return; } // the copy event that follows fills the system clipboard
    if (ctrl && key === 'x') { if (sel) copySel(true); return; }
    if (ctrl && key === 'v') {
      // the paste event normally follows; without one, paste the copied shapes
      clearTimeout(pasteTimer);
      pasteTimer = setTimeout(() => { pasteTimer = 0; handlePaste(''); }, 150);
      return;
    }
    if (ctrl && 'biu'.includes(key) && key.length === 1) { e.preventDefault(); (key === 'u' ? toggleUnderline() : format({ [key === 'b' ? 'bold' : 'italic']: 'toggle' })); return; }
    if (ctrl && key in ALIGN_KEYS && key.length === 1 && !e.shiftKey) { e.preventDefault(); if (sel) format({ align: ALIGN_KEYS[key] }); return; }
    // Tab steps through the objects on the page, Shift+Tab back (as in Publisher), so a page can
    // be worked with the keyboard alone: Enter then types in the object, the arrows move it.
    // From the page area with nothing selected Tab selects the first object; after Esc has let
    // go of an object, the next Tab leaves the page area as usual.
    if (e.key === 'Tab' && !ctrl && !e.altKey && doc && (t === view || t === document.body) && !(tabOut && !sel)) {
      const page = sel ? sel.page : current;
      const list = (doc.pages[page] ? doc.pages[page].shapes : []).filter(inMode);
      if (list.length) {
        e.preventDefault();
        const i = sel ? list.indexOf(sel.shape) : -1;
        const n = list.length;
        const next = list[i < 0 ? (e.shiftKey ? n - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + n) % n];
        select(page, next);
        view.focus({ preventScroll: true });
        announce(`${describeShape(next)}. ${list.indexOf(next) + 1} of ${n} ${isPark(page) ? 'beside the page' : 'on page ' + (page + 1)}.`);
        return;
      }
    }
    if (e.key === 'Tab') tabOut = false;
    const arrow = e.key.startsWith('Arrow');
    const adx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    const ady = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (e.key === 'PageDown') { e.preventDefault(); turnTo(current + 1); }
    else if (e.key === 'PageUp') { e.preventDefault(); turnTo(current - 1); }
    else if (e.key === 'Home' && ctrl) { e.preventDefault(); turnTo(0); }
    else if (e.key === 'End' && ctrl && doc) { e.preventDefault(); turnTo(doc.pages.length - 1); }
    else if (e.key === 'Escape') {
      if (cancelTool()) return;
      if (cropMode) setCropMode(false);
      else if (cellSel) { cellSel = null; showSel(); updateButtons(); syncToolbar(); }
      else if (sel) { select(0, null); tabOut = true; announce('Nothing selected.'); }
      else if (masterMode) setMasterMode(false);
    } else if (cropMode && (e.key === 'Enter' || e.key === 'F2')) { e.preventDefault(); setCropMode(false);
    } else if (cellSel && sel && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); clearCells(); }
    else if (sel && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); removeSelected(); }
    else if (sel && (e.key === 'Enter' || e.key === 'F2') && single() && sel.shape.wordart) { e.preventDefault(); editWordArt(sel.page, sel.shape); }
    else if (sel && e.key === 'F2' && single() && !cellSel) {
      // F2 (as in Office): type in the selected object, the cursor at the end of its text
      e.preventDefault();
      editAt(sel.page, sel.shape, -1, null);
      if (editing) {
        const end = fromOffset(editing.flow, { p: 1e6, o: 1e9 });
        if (end) window.getSelection().setBaseAndExtent(end.node, end.offset, end.node, end.offset);
      }
    }
    else if (cellSel && sel && single() === cellSel.shape && !ctrl && !e.altKey && e.key.length === 1 && e.key !== ' ') {
      // a letter typed with a cell selected goes at the end of its words
      e.preventDefault();
      if (editCell(cellSel.page, cellSel.shape, rangeCells(cellSel)[0], null)) document.execCommand('insertText', false, e.key);
    }
    else if (sel && single() && !cellSel && !ctrl && !e.altKey && e.key.length === 1 && e.key !== ' ' && (sel.shape.wordart || sel.shape.kind === 'text' || sel.shape.kind === 'shape')) {
      // a letter typed with a box selected goes into it (WordArt: its words are replaced)
      e.preventDefault();
      if (sel.shape.wordart) { editWordArt(sel.page, sel.shape, e.key); return; }
      const page = sel.page, shape = sel.shape;
      if (!shape.text) {
        pushUndo(page);
        shape.text = newTextBody();
        rerender(page);
      }
      const el = shapeEl(page, shape);
      const flow = el && el.querySelector('.op-flow');
      if (flow && flow.opOwner) {
        startEdit(page, shape, flow, null, { a: { p: 1e6, o: 1e9 }, b: { p: 1e6, o: 1e9 } });
        document.execCommand('insertText', false, e.key);
      }
    }
    else if (sel && e.key === 'Enter' && single() && sel.shape.placeholder && !sel.shape.merge_picture) { e.preventDefault(); pickPicture(sel.page, sel.shape); }
    else if (sel && e.key === 'Enter' && single()) {
      const target = cellSel ? rangeCells(cellSel)[0] : null;
      const el = shapeEl(sel.page, sel.shape);
      let flow = el && el.querySelector('.op-flow');
      if (target) flow = findFlow(sel.page, sel.shape, target) || flow;
      if (flow && flow.opOwner) { e.preventDefault(); startEdit(sel.page, sel.shape, flow, null, { a: { p: 0, o: 0 }, b: { p: 1e6, o: 1e9 } }); }
    } else if (cellSel && sel && arrow) { e.preventDefault(); moveCellSel(ady, adx, e.shiftKey); }
    else if (sel && arrow) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      if (cropMode && cropPic()) panBy(adx * step, ady * step, e.repeat); else nudge(adx * step, ady * step, e.repeat);
    }
  });

  view.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    stepZoom(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  window.OpenPubApp = {
    // (what the key tips need: web/keytips.js)
    keys: { showTab, tab: () => activeTab, announce, closeMenus, blocked: () => busy || !!waEdit || askOpen() || linkAskOpen() || guideAskOpen() || gposAskOpen() || tabAskOpen() || altAskOpen() || calAskOpen() || qrAskOpen() || shrinkAskOpen() || partAskOpen() || listAskOpen() || fileAskOpen() || !!drag },
    reload: load,
    merged: (path) => { mail.made = path; },
    mergePictures,
    drag: (v) => {
      document.body.classList.toggle('drag', !!v);
      document.body.classList.toggle('dragpics', v === 2 && !!doc);
    },
    picturesAdded,
    imagesAdded,
    shrinkAt, shrunk, smaller,
    error: (msg) => showNotes([msg], 0, true),
    clipAnswer,
    ownParts,
    spellAnswer,
    options: applyPrefs,
    pagesGo,
    askUnsaved,
    question,
    note: (msg, ms) => showNotes([msg], ms || 6000),
    exported,
    windowOpened,
    unsavedList: fillUnsaved,
    templateSaved,
    templatesChanged: fillSchool,
    recentChanged: fillRecent,
    saved: (name, path, size) => {
      if (doc) { doc.name = name; if (path) doc.path = path; delete doc.newer; }
      dirty = true; // force the title refresh below
      setDirty(false);
      if (savedAt != null && edits !== savedAt) { setDirty(true); edits--; }
      // (a file that is slow to open and too big to send: said once)
      const big = size > 20e6 && doc && !smallTold.has(doc) && pictureUses().size > 0;
      if (big) smallTold.add(doc);
      showNotes([big ? `Saved ${name}. It is a big file (${roomOf(size)}). File > Info > Make pictures smaller can help.` : 'Saved ' + name], big ? 10000 : 3000);
    },
    printDone: (msg) => {
      if (printRestore) printRestore();
      document.title = 'OpenPub';
      document.documentElement.lang = 'en';
      if (msg) showNotes([msg], 6000);
    },
    /** Converting a folder to PDF (a hidden window): the publication just loaded, as a PDF. */
    convertPdf: async () => {
      try {
        if (!doc) throw new Error('the publication has no pages OpenPub can show');
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        if (printRestore) printRestore();
        exportPdf();
      } catch (e) {
        send({ cmd: 'convertError', text: String((e && e.message) || e) });
      }
    },
    pictureAdded: (index, w, h) => {
      if (!doc) return;
      version++;
      if (doc.images && !doc.images[index]) doc.images[index] = { mime: 'image/png', orientation: 1 };
      if (replaceTarget) {
        const t = replaceTarget;
        replaceTarget = null;
        if (t.fill) { finishFill(t, index, w, h); return; }
        if (t.background) { finishBackground(t, index, w, h); return; }
        if (doc.pages[t.page] && leaves(doc.pages[t.page].shapes).includes(t.shape)) { finishReplace(t, index, w, h); return; }
      }
      // (Insert > Picture with an empty frame selected: it goes in the frame)
      const empty = selFrame();
      if (empty && empty.placeholder) { finishReplace({ page: sel.page, shape: empty }, index, w, h); return; }
      let pw = w * 0.75, ph = h * 0.75;
      const f = Math.min(1, (doc.width * 0.6) / pw, (doc.height * 0.6) / ph);
      pw *= f;
      ph *= f;
      const p = visibleSpot(pw, ph);
      addShape({ kind: 'picture', shape_type: 75, x: p.x, y: p.y, w: pw, h: ph, image: index }, false);
    },
    /** Asked by the window before closing or opening another file. */
    isDirty: () => dirty,
    docJson,
    /** Internals for automated checks (see tools/apptest.js and tools/edittest.js). */
    test: {
      addImages, newTextBody, pictureUses, shrinkCommand, softMost,
      askNow: (q) => openAsk(q, (v) => { OpenPubApp.test.asked = v; }),
      doc: () => doc, sheets: () => sheets, select, selectMany, selectAll, startEdit, commitEdit, format, addText, addBasic, addTable, addPage, deletePage, duplicatePage, movePage, duplicate, removeSelected,
      showSpelling, hideSpelling, spell: () => spell, turnText, setDrop, dropNow, toggleContinued,
      shapeEl, goTo, undo: () => restore(undoStack, redoStack), redo: () => restore(redoStack, undoStack), send, exportPdf,
      state: () => ({ sel, editing: !!editing, textSel, cellSel, dirty, undo: undoStack.length, masterMode, cropMode, tab: activeTab, current, busy }),
      reorder, groupSel, ungroupSel, nudge, setGeom, setRotation, rotateBy, setFill, setTransparency, setLine,
      setMargin, setVAlign, setColumns, setColumnGap,
      setBullet, setNumbering, clearList, toggleBullets, toggleNumbering, indent, setSpacing, setParaSpace,
      selectCells, insertRows, insertCols, deleteRows, deleteCols, mergeCells, splitCells, setCellFill, setCellVAlign, setBorders, setPen, clearCells, selectLines, setLineSize, lineSizes, evenOut, setCellMargins, setCellTransparency, setCellBlend, pen: () => pen,
      addWordArt, setWordArt, setGradient, setShadow, setLink, pageOfLink, linkCommand, normalLink, setTableStyle, setPicture, pagePng, exportPng, applyTemplate, templatePages, TEMPLATES, DESIGN_GROUPS, tryDesign: (id) => { const t = TEMPLATES[id]; commitEdit(); select(0, null); doc.width = t.w; doc.height = t.h; applyTemplate(id); current = 0; buildThumbs(); relayout(false); },
      alignSel, setAlignTo, distributeSel, stepStack, flipSel, setPageSize,
      swapPictures, undescribed, setTexture, setTableLook, altOpen: altCommand, askFill, exportDocx, flowLines, measureExact, shapePictures, clearExact, commonFont, checkFindings: checkPublication,
      fitPicture, toggleWatermark, setTextLang, exportPages, pagePicture, pagesBusy: () => !!pagesJob,
      forgetClip: () => { clip = null; }, clipId: () => (clip ? clip.id : null), askClip, copyButton, pasteButton, prefsNow: () => prefs, offerMini, hideMini, miniBusy, syncView, setShown, shown: VIEW_OWN, setSpread, setPageList, setScratch, zoomToSel, flipZoom, drawMarks, setTestClip: (o) => { testClip = o && { getData: (t) => o[t] || '', files: o.files || [] }; }, testClip: () => testClip, zoomAnchor, setZoom, setPageBackground,
      insertDate, fillDates, setNumberStyle,
      posterPlan, posterSizes, posterInfo, preparePoster, doPoster,
      showObjects, fillObjects, objShapes, objName, hideObject, lockObject, showAllObjects,
      cropPic, selPics, setPicStyle, setPicBorder, armClear, clearAt, clearColour, panBy,
      fixFinding, addQr, qrCommand, answerQr, fillTemplateSave, saveTemplate, setBookPaper, stopPages, sortList, leaveMany, removeList, pdfChoice,
      fillSchool, editHeaderFooter, findHeaderFooter, setPageNumber, pageNumberPlace, setFirstNumber,
      insertPages, picturePixels, wordArtOf, WA_LOOKS, fillWordArt, pasteTable, setPageFill, textureBackground, pictureToBackground, askBackground, applyGuideLayout, setSnap, snapTo, insertAddress, addressLines, mailRows, goPerson, leaveOut, pasteOnPage,
      addShape, current: () => current, masterOf, masterList, masterItems, applyMaster, applySide, masterPair, sidesKept, readPages, renameMaster, copyMaster, deleteMaster, masterEntry, ownSchemes, askGuidePos, answerGuidePos, newMaster, setDifferentFirst, firstIsDifferent, layoutOf, setLayout, columnGuides, addGuide, removeGuide, removeAllGuides, guidesOf, setGuidesShown, drawGuides,
      addStyle, renameStyle, deleteStyle, applyStyle, clearStyle, updateStyle, styleNow: currentStyle, styleLook, styleNames, fillStyles,
      setHighlight, toggleHighlight, clearLook, linkCommand, answerLink, linkAt, keepTextOnly, pasteChip: () => pasteChip.plain, pastedLook, insertParas, caretNow, setPageBorder, bordersOf, borderKey, borderEverywhere,
      findMatches, findNext, findElsewhere, differing, setUnderline, setBulletSize, setListGap, setListStart, setIndent, numberNow, setTextLang, signOf, replaceOne, replaceAll, showFind, hideFind, stepSize, toggleScript, replaceRange,
      replacePicture, setCropMode, cropTo, setCropSide, copySel, pasteClip, handlePaste, setMasterMode, showTab, syncToolbar,
      quiet: (v) => { quiet = !!v; }, holdSends: (on) => { heldSends = on ? [] : null; }, sent: () => heldSends, toLocal, gridHit, rowEdges,
      clean: () => setDirty(false),
      setBorderArt, setBorderSize, docBorders,
      flowOnPages, foundRows, keepOwn, preparePrint, bookletPlan, prepareBooklet, exportBookletPdf, printRestore: () => printRestore && printRestore(), loadPictures, lastMissing: () => lastMissing,
      // (printing as printAll does it, without the print dialog)
      preparePrintPictures: () => preparePictures(PRINT_DPI).then(preparePrint),
      preparePdfPictures: () => preparePictures(PDF_DPI).then(preparePrint), pdfSplit: () => pdfSplit,
      setPattern,
      armTool, cancelTool, tool: () => tool, snapTargets, snap1, showCtx, hideCtx, openSwatches, hideSwatches, setArrows, picturesAdded,
      autosaveNow, docJsonLive, checkUnsaved, setUnsavedSince: (t) => { unsavedSince = t; },
      editWordArt, endWordArt, setFit, showFound, textBottom, pushUndo, rerender, mail, sheetsPlan, doSheets, listFile, askPictures, insertMergePicture, catalogueBlock, build, selection: () => sel, insertFile, own, ownAsk, insertOwn, savePart, partAsk, addFrame, takeOutPicture, setCaption, picIn, pickPicture, setColours, setFontScheme, schemeColours, schemePart, insertPart, partOpts, partDate, fillParts, isHollow, meetFonts, chainOf, insertMergeField, showPerson, makeCopies, mergedPages, fitBoxToText, shrinkTextToFit, overflowing, openPick, closePick, applyPick,
      armLink, linkTo, breakLink, stepLinked, chainOf, linkSource, insertSymbol, insertPageNumber, waEditing: () => !!waEdit, setWrap, wrapModeOf, armPainter, paintSelection, paintShape, checkPublication, showCheck, copyLook, pasteLook,
      pickRows: () => pick.rows.map((d) => d.dataset.v), systemFonts: () => systemFonts, loadSystemFonts,
    },
  };

  updateButtons();
  load();
  send({ cmd: 'ready' });
})();
