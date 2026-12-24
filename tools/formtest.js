// with: realinput.js
// Web form boxes and descriptions read from a Publisher file (0.4.5; tools\makeprobe37.vbs):
//   tools\runtest.ps1 -File samples\probe\probe-forms.pub -Script tools\formtest.js
suite([
  ['form boxes', async () => {
    const first = T.doc().pages[0].shapes, w = (s) => (s.text ? s.text.paras.map((p) => p.runs.map((r) => r.text).join('')).join('|') : '');
    T.goTo(0); await wait(300);
    const boxes = first.filter((s) => s.y < 340 && s.kind === 'shape');
    check('all twelve are there', boxes.length === 12, boxes.length);
    check('...as boxes with a line and white inside', boxes.every((s) => s.line && s.line.width > 0 && s.fill) && boxes.every((s) => T.shapeEl(0, s).getBoundingClientRect().width > 3));
    check('words typed in one', boxes.some((s) => w(s) === 'Your name here'));
    check('a list with its lines, the chosen one marked', boxes.filter((s) => w(s) === 'Item One|Item Two|Item Three' && s.text.paras[0].runs[0].highlight && !s.text.paras[1].runs[0].highlight).length === 2, boxes.map(w));
    check('a tick in the box that is ticked, none in the other', boxes.filter((s) => w(s) === '\u2713').length === 1 && boxes.filter((s) => s.shape_type === 1 && near(s.w, s.h, 0.1)).length === 2);
    check('two round options, one of them chosen', boxes.filter((s) => s.shape_type === 3).length === 2 && boxes.filter((s) => s.shape_type === 3 && s.fill.radial).length === 1);
    check('buttons with their words', boxes.some((s) => w(s) === 'Submit') && boxes.some((s) => w(s) === 'Clear it'));
    const over = [...document.querySelectorAll('.op-text')].filter((b) => b.opOverflow).map((b) => b.textContent); check('the words fit their boxes', !over.length, over);
    check('descriptions come from the file', first.filter((s) => s.alt).map((s) => s.alt).join('|') === 'Hills with a red sun, \u0175 and \u20ac|A rounded box|Described box', first.map((s) => s.alt));
    check('Check has nothing to say about them', T.undescribed().length === 0);
  }],
]);
