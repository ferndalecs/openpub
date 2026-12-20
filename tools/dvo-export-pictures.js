// Exports the publication that is open as a PDF and as a Word document of pages as pictures,
// for tools/docx-vs-openpub.py to compare: out/dvo-export.pdf and out/dvo-export.docx.
//   openpub.exe <file.pub or .opub> --eval=tools/dvo-export-pictures.js   (docx-vs-openpub.py --pictures)
const T = OpenPubApp.test;
const log = (t) => window.ipc.postMessage(JSON.stringify({ cmd: 'log', text: String(t) }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  try {
    await wait(1200);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const notes = document.getElementById('notes');
    // the Word document whose pages are pictures (File > Export > Word document, pages as pictures)
    T.exportPages.path = OPENPUB_OUT + 'dvo-export.docx';
    T.exportPages('auto', true);
    for (let i = 0; i < 9000 && !/(Exported|Couldn't export|could not be made)/.test(notes.textContent); i++) await wait(100);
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
