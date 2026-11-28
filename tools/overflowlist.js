// Lists the text boxes OpenPub finds overflowing in a publication, for overflow-vs-publisher.py.
// Run inside a debug build:
//   openpub.exe <file.pub> --eval=tools/overflowlist.js
// Prints one line: OVER {"name": ..., "list": [{page, x, y, w, h, seq, master, text}]}
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
(async () => {
  try {
    const found = await T.checkPublication();
    const list = found.filter((f) => f.what === "Text doesn't fit").map((f) => ({ page: f.page + 1, x: f.shape.x, y: f.shape.y, w: f.shape.w, h: f.shape.h, seq: f.shape.seq, master: !!f.shape.from_master, text: f.detail.slice(0, 50) }));
    log('OVER ' + JSON.stringify({ name: T.doc().name, list }));
  } catch (e) {
    log('ERROR ' + e + ' ' + e.stack);
  }
  T.send({ cmd: 'quit' });
})();
