# OpenPub: things to test at school

Version to test: **the latest release** (0.3.43 or newer):
https://github.com/ferndalecs/openpub/releases (or `openpub\installer\dist\` on the development PC).

The items marked ★ could only be tested on the development PC, so they matter most. The rest
worked there but haven't been tried on the school network, school printers or pupil accounts.

Tick each item, and note anything odd: what you did, what you expected, what happened. A
photo of the screen is fine.

---

## 1. Installing with SCCM (test PC)

- [ ] ★ Install silently, as SYSTEM, with a log:
      `msiexec /i "OpenPub.msi" /qn /norestart /l*v "C:\Windows\Temp\OpenPub-install.log"`
      Return code 0 (or 3010). OpenPub is in the Start menu.
      On PCs that keep Microsoft Publisher, add `ASSOCIATEPUB=0`.
- [ ] ★ Install a newer version over an older one with the same command: only one OpenPub is
      left in *Apps & features*, with the new version number.
- [ ] ★ Uninstall: `msiexec /x "OpenPub.msi" /qn /norestart` removes it, including the Start menu entry.
- [ ] Double-clicking a `.pub` file opens it in OpenPub, unless `ASSOCIATEPUB=0` was used.
      Double-clicking a `.opub` file always opens OpenPub.
- [ ] If something fails, keep the log file (`/l*v` above) and send it to me.

## 2. First start on a pupil login

- [ ] ★ OpenPub starts for a **pupil** (not an administrator) with no error.
      If it says the "WebView2 Runtime" is missing, the PC needs the Microsoft Edge WebView2 Runtime.
- [ ] A pupil who hasn't opened anything yet sees **New** (blank sizes and designs).
- [ ] **F1** (or the **?** button, top right) opens Help.

## 3. Not losing work ★ (the most important)

On a **pupil login**, with a publication saved in the pupil's **home drive**:

- [ ] ★ Open it, change something, **wait 30 seconds**.
- [ ] ★ End OpenPub in **Task Manager** (as if the PC crashed).
- [ ] ★ Open the same publication again. OpenPub should ask *"OpenPub closed before the changes
      … were saved … Recover the changes?"*. Choose **Yes**: the change is back, marked unsaved.
- [ ] ★ Note where the hidden copy was while OpenPub was open. In File Explorer, turn on *Hidden
      items*: next to the publication there should be `~$<name>.recovery.opub` and a `.lock` file.
      Are they a problem on the home drive or shared areas?
- [ ] Save, then close normally: the hidden `~$…` files are gone.
- [ ] Same test with a **new publication that was never saved**. Its copy is kept in the pupil's
      profile, so after a crash it is offered back when OpenPub starts again on the **same PC**.
      Does it survive logging off and on again, or are profiles wiped?
- [ ] Close the window with unsaved changes: it asks *"Save the changes …?"*.
- [ ] Press **F5**: nothing happens (it used to reload and lose the work).

## 4. Pictures

- [ ] ★ Drag a **photo from File Explorer** onto a page: it lands where it was dropped.
- [ ] ★ Drag **two or three** photos at once.
- [ ] Take a screenshot (**Windows + Shift + S**), then **Ctrl+V** in OpenPub: the picture is added.
- [ ] Copy a picture from a web page (right-click > Copy image), then **Ctrl+V**.
- [ ] Insert > Picture still works, including from the network drive.

## 5. Text, fonts and WordArt

- [ ] The **font list** shows the school's fonts, each in its own lettering, and isn't slow to open.
- [ ] Click the **arrow** on the font and size boxes: the list opens.
- [ ] Spelling: a misspelt English word gets a red underline while typing.
      What happens with **Welsh** words? (They'll probably be underlined, because the checker is English.)
- [ ] (0.3.27) **Welsh letters**: while typing, Insert > *Symbol* > ŵ goes in at the cursor. Also
      **Ctrl+Shift+6** then **w** gives ŵ (then **y**: ŷ). Do the keys clash with anything on
      the school PCs (e.g. a Welsh keyboard layout)? Would pupils rather have another way?
- [ ] (0.3.27) Insert > *Page number* on the master page (Page > Master page): every page shows
      its own number, also when printed.
- [ ] Insert > WordArt: type the words in the box under it, press Esc. Double-click it to change them.
- [ ] A text box with too much text shows a red **!**; *Make box fit text* and *Shrink text to fit*
      fix it.
- [ ] (0.3.26) **Linked text boxes**: in a box with too much text, Text Box > *Link to text box*,
      then click an empty part of page 2: a new box appears and the rest of the text carries on
      in it. Type more in the first box: the text moves on. *Break link* puts it back. Do pupils
      find it without being shown?

## 6. Opening and saving school files

- [ ] Open a few real `.pub` files from the **network drive**, especially large ones. How long do they take?
      (0.3.16 reads them in one go: even a 30 MB booklet should open in about a second.)
- [ ] Do any look clearly different from Publisher? Note the file and page.
- [ ] (0.3.35) **Text hidden under the edge of a box**: open a few worksheets in Publisher and
      OpenPub side by side. Is any text missing in OpenPub that Publisher shows (a heading, the
      last words of a line, the end of a box)? File > Print > *Check first* lists boxes where text
      doesn't fit - does Publisher hide the end of those too? (It should: OpenPub now leaves out
      only what Publisher leaves out, and shows a line whole or not at all.)
- [ ] (0.3.43) **Bold words inside a sentence** sit on the same line as the words around them
      (not a hair higher or lower), and such lines are no further apart than the others: Year 7
      booklet p18, "1. Is the packed lunch **balanced** overall?" and the lines under it.
- [ ] (0.3.42) **Tabbed lists beside a picture** line up as in Publisher: Cymru textbook p62,
      the dashes and English meanings beside the canoe photo ("Aethon ni  -  we went") are in
      one column, the same distance from the words as on the lines under the photo.
- [ ] (0.3.41) **Words joined by a slash** ("weights/quantities") break after the slash at a
      line end and aren't hyphenated, as in Publisher: Year 7 booklet p12, the "Remember:" lines.
      Click into that text and use the arrow keys, type and delete around a slash: it should
      behave like ordinary text (no extra character appears, nothing is lost on saving).
- [ ] (0.3.40) **Headings typed with big spaces in front** (a larger space before smaller
      words) are no taller than in Publisher: Year 7 booklet p18 "Task: Answer the following
      questions" and the lines under it sit where Publisher has them.
- [ ] (0.3.39) **Spacing between paragraphs** matches Publisher where a publication uses text
      styles: in the Cymru textbook p56 the lines "in Wales", "in Patagonia?" sit as close under
      their Welsh lines as in Publisher, and p27/p28 word lists are in the same font (Cambria).
- [ ] (0.3.38) **Writing lines beside a picture** (rows of underscores): a row that doesn't fit
      beside the picture starts under it, whole, as in Publisher - not split with its end on the
      next line. Compare a worksheet with answer lines next to a picture.
- [ ] (0.3.37) **Tables** are as tall as in Publisher: compare a worksheet whose table rows hold
      several lines of text or empty lines to write on (Year 7 booklet p17 "Eatwell Guide": the
      table ends where Publisher's does, and what is under it isn't overlapped or left with a gap).
- [ ] (0.3.36) A box that is **too full** ends at the same line as in Publisher (compare a few
      worksheets with writing lines or long answers at the bottom of a box), also when the box's
      text is centred.
- [ ] (0.3.35) Headings in **fonts like Gill Sans Ultra Bold or Rockwell Extra Bold** (e.g. the
      Cymru textbook p9) show in their own heavy lettering, if the school PCs have those fonts.
- [ ] (0.3.12) A worksheet with **answer boxes inside a line of text** (e.g. "Llafar [box] Darllen [box]"):
      the words sit between the boxes as in Publisher. A picture whose white background
      Publisher shows see-through (e.g. a grid on a coloured page) shows the colour behind it.
- [ ] (0.3.13) A publication with a **freehand drawing or curve** (Publisher's Freeform/Scribble tools)
      shows the drawing, not a box. Welsh text that Publisher doesn't hyphenate isn't hyphenated
      in OpenPub either.
- [ ] (0.3.14) **WordArt** with rainbow, chrome or gold colours, or a marble/wood texture, looks like
      it does in Publisher (pupils' own WordArt is a good test).
- [ ] (0.3.15) WordArt in **slanted, inflated, cascading or triangle** shapes looks like Publisher's.
      In OpenPub: select a WordArt, WordArt tab, try each entry in the shape list.
- [ ] Save (Ctrl+S) to the home drive: the first time with a `.pub`, it explains that it saves a
      new `.opub` file. Reopen the `.opub`: everything is there.
- [ ] Two pupils open the **same** file from a shared area at the same time: anything odd?
      (0.3.21: both change it, A saves, then B saves: B is asked "keep both" (B's goes to
      "name (2).opub") or "replace". Check A's work is still there after B chooses keep both.)
- [ ] (0.3.20) A pupil opens a worksheet from a **read-only** share and changes it: no error, and
      nothing new appears in the share (File Explorer, hidden items on). Save As to their own drive works.
- [ ] (0.3.23) **Convert a whole folder** (staff login): File > Open > *Folder to PDF*, choose a
      copy of a department folder on the network. The PDFs appear next to the `.pub` files, with
      `openpub-convert.log` listing each one; OpenPub says "Done: N files converted" at the end.
      Try *Folder to Word* too. A read-only folder asks where to put the files instead.
- [ ] ★ (0.3.23) The same from a script, as IT would (on a test PC, logged on, not as SYSTEM):
      `Start-Process "C:\Program Files\OpenPub\openpub.exe" -ArgumentList '--convert "<folder>" --to pdf --out "<other folder>"' -Wait -PassThru`
      Exit code 0, the files are under the other folder with the same subfolders. Running it
      again changes nothing ("already there" in the log).

## 7. Printing and PDF (school printers)

- [ ] (0.3.30) File > Print > **Check first** on a few real worksheets and pupils' work: is the
      list useful, or does it flag things that are fine? (Note which ones.) *Show* goes to each.
- [ ] File > Print > **Print every page**: correct size, nothing cut off. (0.3.22: a publication full
      of photos should reach the printer quickly, with sharp photos.)
- [ ] ★ File > Print > **Print as a folded booklet** on a **double-sided** printer: choose *Print on
      both sides* and *Flip on short edge*. Fold and check the pages are in order (1 on the front,
      the last page on the back).
- [ ] (0.3.34) File > Print now shows a **map of the sheets** under *Printing a booklet*. With a
      30-page publication, sheet 1 has a shaded *blank* half beside page 1 and beside page 2: those
      are the 2 pages added to make 32 (a folded booklet needs a multiple of 4), the back cover and
      the inside of it, as Publisher does. Do the blank halves in the print preview match the map?
      Is the map clear to pupils? Are any halves blank that the map doesn't shade? (Note the page.)
- [ ] A page with a **patterned** background or shape, and a **picture border**, prints clearly.
- [ ] (0.3.34) A table with **grey or coloured cells** (e.g. the Year 7 *Spelling Log*) prints with
      its shading, also when *Background graphics* is off in the print window's *More settings*.
- [ ] (0.3.34) If a picture can't be loaded when printing, a note names its page (instead of a gap
      on the paper). Did you ever see that note? Which publication?
- [ ] File > Export > **PDF**: opens correctly, text can be selected.
- [ ] (0.3.18) The PDF of a publication full of photos is **small enough to email** (the Year 7
      booklet: 1.5 MB), and the photos still look sharp when printed.
- [ ] (0.3.24) A publication with **cut-out pictures** (a drawing or photo with no background, e.g.
      the Cymru textbook): File > Export > PDF. The pictures' edges look clean on screen and when
      printed (no dark or white fringe, no box around them), and the PDF is smaller than before.
- [ ] (0.3.25) A page with **shadows** (WordArt with a grey shadow, a text box or picture frame
      with a shadow): the shadows are there when printed and in the PDF, as on screen.
- [ ] A shape with a **link** (Shape Format > Link): in the exported PDF, clicking it opens the web page.
- [ ] File > Export > **Word document** of a page with a picture border: the border is there in Word.
- [ ] (0.3.19) The Word document of a publication with many photos is small (Year 7 booklet: 1.4 MB)
      and the photos look right in Word.

## 8. Accessibility (0.3.17, if you have pupils who need it)

- [ ] Without the mouse: click once on the page area (or Tab to it), then **Tab** selects the objects
      one by one, **Enter** types in one, the arrow keys move it, **Esc** then **Tab** goes back to
      the buttons.
- [ ] With **Narrator** (Windows + Ctrl + Enter): selecting objects with Tab reads out what they are.
- [ ] **High contrast** (Windows Settings > Accessibility > Contrast themes): the page keeps its
      colours, the selection box is still visible, colour swatches still show their colours.

## 9. Drawing and the menus (quick look)

- [ ] Insert > Rectangle, then **drag** on the page: it draws at that size. A single **click** gives
      the usual size.
- [ ] (0.3.28) Drop a photo onto a page of text: the text moves round it. Shape Format >
      *Wrap text* > *Behind text*: the photo goes behind the text; *Top and bottom*: no text beside it.
- [ ] (0.3.29) **Format painter** (Home): click in bold red text, Format painter, then drag over
      other words: they turn bold red. With a coloured shape selected, Format painter, then click
      another shape: it takes the colour, outline and shadow.
- [ ] Moving a shape near the page edge, the middle or another shape shows **pink lines** and snaps to them.
- [ ] **Right-click** a shape: the menu appears and its items work.
- [ ] Colour boxes open the palette. **More colours…** opens Windows' picker.

---

## To report back

For anything that went wrong:
1. Which item (the number above)
2. Pupil or staff login, and which PC
3. What happened (a photo of the screen helps)
4. The publication, if it's one you can share
