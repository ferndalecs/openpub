// with: realinput.js
// Fills that stay the right way up in a turned shape, as Publisher's do (0.4.22: `upright`).
//   tools\suites.ps1 glitchtest6
const half = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#0000ff'; g.fillRect(0, h / 2, w, h / 2); return c.toDataURL('image/png').split(',')[1]; };
const put = async (o) => { T.commitEdit(); T.select(page(), null); T.addShape(Object.assign({ kind: 'shape', shape_type: 1, x: 150, y: 200, w: 160, h: 80 }, o), false); await wait(120); return S().sel.shape; };
/** How the fill of a shape lies on the screen: turned (degrees), and whether left and right, up and down are changed over. */
const lies = (s, node) => {
  const n = node || [...el(s).querySelectorAll('[fill^="url"]')][0]; if (!n) return null;
  const d = el(s).querySelector(n.getAttribute('fill').replace(/^url\(["']?|["']?\)$/g, '')); if (!d) return null;
  const box = n.getScreenCTM(), t = new DOMMatrix((d.getAttribute('patternTransform') || d.getAttribute('gradientTransform') || 'matrix(1 0 0 1 0 0)').replace(/[\s,]+/g, ', ').replace('matrix, (', 'matrix(')), m = new DOMMatrix([box.a, box.b, box.c, box.d, 0, 0]).multiply(t);
  return { turn: Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI), over: m.a * m.d - m.b * m.c < 0, w: +d.getAttribute('width'), units: d.getAttribute('patternUnits') || d.getAttribute('gradientUnits') };
};
let pid;
suite([
  ['a picture', async () => {
    T.commitEdit(); T.addPage(); await wait(200); pid = (await T.addImages([half(200, 100)]))[0];
    for (const [name, o] of [['turned', { rotation: 35 }], ['turned the other way', { rotation: 200 }], ['flipped', { flip_h: true }], ['flipped and turned', { flip_v: true, rotation: 60 }]]) {
      const a = await put(Object.assign({ fill: { image: pid, upright: true } }, o)), q = lies(a); check(`${name}: the picture is the right way up`, q && q.turn === 0 && !q.over, q); check(`${name}: and covers the shape`, q && q.w >= Math.min(160, 80), q && q.w); T.removeSelected(); await wait(60);
    }
    const b = await put({ fill: { image: pid }, rotation: 35 }), q = lies(b); check('one made in OpenPub turns with its shape, as before', q && q.turn === 35, q); T.removeSelected();
  }],
  ['a blend and a texture', async () => {
    const a = await put({ fill: { color: '#ff0000', color2: '#0000ff', grad_angle: 90, upright: true }, rotation: 40 }), n = [...el(a).querySelectorAll('[fill^="url"]')][0]; check('a blend is drawn', !!n, el(a).innerHTML.slice(0, 200)); T.removeSelected();
    const t = await put({ fill: { image: pid, tile: [32, 32], upright: true }, rotation: 40 }), q = lies(t); check('a texture is the right way up', q && q.turn === 0, q);
    T.setRotation(75); await wait(150); check('and stays so when the shape is turned on', lies(t) && lies(t).turn === 0 && live(t).fill.upright === true, lies(t)); T.removeSelected();
  }],
  ['in a turned group', async () => {
    const a = await put({ fill: { image: pid, upright: true } }), b = await put({ x: 340, fill: { color: '#00aa00' } }); T.selectMany(page(), [live(a), live(b)]); T.groupSel(); await wait(120); const g = S().sel.shape; T.setRotation(30); await wait(200);
    const q = lies(g); check('the picture is the right way up', q && q.turn === 0, q); T.removeSelected();
  }],
  ['with the pictures made smaller', async () => {
    const a = await put({ fill: { image: pid, upright: true }, rotation: 45 }), u = T.pictureUses().get(pid); check('it is known to be spread over more than the shape', u && u.w > 165 && u.h > 165, u && [u.w, u.h]); live(a).rotation = 0; const v = T.pictureUses().get(pid); check('and not when it is straight', v.w < 170 && v.h < 90, [v.w, v.h]); T.removeSelected();
  }],
]);
