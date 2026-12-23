// Captions for a picture (0.3.85): Picture tab > Caption, like Publisher's. A caption is a text
// box that goes with its picture as one group (and, for the card, a rectangle behind both).
// This file says what each looks like for a picture's frame; app.js puts them on the page.
(function () {
  'use strict';
  const INK = '#23211d', WORDS = 'Say what the picture shows';
  // each: (the picture's frame, a palette { d, m, p }, the size of the words) => { text, back }
  const LIST = [
    { id: 'under', name: 'Under the picture', make: (b, C, z) => ({ text: { x: b.x, y: b.y + b.h, w: b.w, h: z * 3.1, margins: [2, 4, 2, 0] }, look: { italic: true, color: INK, align: 'left' } }) },
    { id: 'centre', name: 'Centred', make: (b, C, z) => ({ text: { x: b.x, y: b.y + b.h, w: b.w, h: z * 3.1, margins: [2, 4, 2, 0] }, look: { bold: true, color: C.d, align: 'center' } }) },
    { id: 'bar', name: 'Coloured bar', make: (b, C, z) => ({ text: { x: b.x, y: b.y + b.h, w: b.w, h: z * 3.1, margins: [6, 3, 6, 3], valign: 'middle', fill: { color: C.d, opacity: 1 } }, look: { bold: true, color: '#ffffff', align: 'center' } }) },
    { id: 'foot', name: 'Over the foot', make: (b, C, z) => { const h = Math.min(z * 3.1, b.h * 0.6); return { text: { x: b.x, y: b.y + b.h - h, w: b.w, h, margins: [8, 3, 8, 3], valign: 'middle', fill: { color: '#000000', opacity: 0.65 } }, look: { color: '#ffffff', align: 'left' } }; } },
    { id: 'card', name: 'Card', make: (b, C, z) => { const g = z * 0.75, h = z * 3.1; return { back: { x: b.x - g, y: b.y - g, w: b.w + 2 * g, h: b.h + h + 1.6 * g, fill: { color: '#ffffff', opacity: 1 }, line: { color: C.m, width: 1.5 } }, text: { x: b.x, y: b.y + b.h + g * 0.3, w: b.w, h, margins: [2, 2, 2, 2], valign: 'middle' }, look: { italic: true, color: INK, align: 'center' } }; } },
    { id: 'beside', name: 'Beside the picture', make: (b, C, z) => ({ text: { x: b.x + b.w, y: b.y, w: Math.max(z * 8, Math.min(b.w * 0.6, z * 16)), h: b.h, margins: [8, 0, 0, 0], valign: 'bottom' }, look: { italic: true, color: INK, align: 'left' } }) },
  ];
  /** The size of the words for a picture this wide. */
  const sizeFor = (w) => Math.round(Math.max(9, Math.min(16, 7 + w / 50)) * 2) / 2;
  const find = (id) => LIST.find((c) => c.id === id) || null;
  window.OpenPubCaptions = { LIST, WORDS, sizeFor, find };
})();
