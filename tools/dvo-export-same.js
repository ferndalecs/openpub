// Exports the publication that is open as a PDF and as the Word document that looks the same,
// for tools/docx-vs-openpub.py to compare: out/dvo-export.pdf and out/dvo-export.docx.
//   openpub.exe <file.pub or .opub> --eval=tools/dvo-export-same.js   (docx-vs-openpub.py --same)
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  try {
    await wait(1200);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const notes = document.getElementById('notes');
    // the Word document that looks the same (File > Export > Word document, looks the same)
    T.exportDocx.path = OPENPUB_OUT + 'dvo-export.docx';
    T.exportDocx(true);
    await wait(500);
    for (let i = 0; i < 600 && !/^(Exported|Couldn't export)/.test(notes.textContent); i++) await wait(100);
    const word = notes.textContent;
    T.exportPdf.path = OPENPUB_OUT + 'dvo-export.pdf';
    T.exportPdf();
    await wait(500);
    for (let i = 0; i < 3000 && T.state().busy; i++) await wait(100);
    await wait(300);
    log(`SUMMARY ${T.doc().pages.length} pages; Word: ${word}; PDF: ${T.state().busy ? 'not finished' : 'done'}`);
  } catch (err) {
    log('SUMMARY failed: ' + err + ' ' + err.stack);
  }
  window.ipc.postMessage(JSON.stringify({ cmd: 'dirty', value: false }));
  window.ipc.postMessage(JSON.stringify({ cmd: 'quit' }));
})();
