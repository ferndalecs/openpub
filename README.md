# OpenPub

A viewer and editor for Microsoft Publisher (`.pub`) files that does not need Publisher.
Open a publication, edit it, and export it to PDF or Word - on any Windows PC, with no Office
licence. With Microsoft retiring Publisher, OpenPub keeps existing publications readable and
usable.

**Download:** the MSI and setup program are on the
[Releases page](https://github.com/ferndalecs/openpub/releases). Windows 10/11, 64-bit; uses the
Microsoft Edge WebView2 runtime that comes with Windows.

For IT: the MSI installs per machine and silently
(`msiexec /i OpenPub.msi /qn`), registers `.pub` and `.opub`, and suits SCCM / Intune / GPO -
see [installer/README.md](installer/README.md) for the options.

```
openpub/
  core/       Rust library: reads .pub files into a document model (core/src/model.rs),
              Word export (docx.rs), HTML export, and `pubdump`, a developer tool
  web/        The page renderer (render.js), hyphenation (hyphen.js, generated) and the
              app's user interface (app.html / app.css / app.js)
  app/        The desktop program: a WebView2 window that hosts web/ and does the file work
  installer/  MSI and EXE installers (WiX) - see installer/README.md
  tools/      Scripts for checking the rendering against Microsoft Publisher itself
  samples/    Your test documents (not in the repository - see below)
```

## Run and build

Needs Rust 1.85 or later (edition 2024) on Windows; the installers also need WiX Toolset 5
(see [installer/README.md](installer/README.md)).

```
cargo run -p openpub -- samples/year7-booklet.pub      # or start without a file and use Open…
cargo build --release -p openpub                       # target/release/openpub.exe
powershell -File installer/build.ps1 -BuildApp         # installer/dist/OpenPub.msi + OpenPubSetup.exe
```

## What it does

* **File screen** (the File button; also the start screen, which opens on New for someone who
  hasn't opened anything yet): New (a blank publication in A4, A5, A3, Letter, A2 poster, A6
  postcard, DL leaflet or business card size, or a ready-made flyer, newsletter, certificate,
  notice, folded leaflet, greeting card or project cover - Ctrl+N), Open with the list of recent
  files, Save, Save As, Export (PDF, PDF booklet, a picture of the page, pictures of every page as PNG or JPG in a folder of their own, and three kinds of Word document: one that looks the same, one to edit, one of pages as pictures), Print, Info (location, pages, page size, which of the
  publication's fonts are installed, and Check before printing: text that doesn't fit, objects
  off the page or with words cut off at the edge, pictures under 75 dpi at their printed size,
  empty boxes added and never typed in, placeholder text left from a design, missing fonts -
  each with a Show button) and Help (how to do the common things, and the keyboard
  shortcuts - F1 or the ? button).
* **Status bar**: page navigation, the selected object with its position and size (and how to
  type in it), rulers on or off, the two-page view (pages paired as in Publisher - 1, 2 and 3, 4 and 5... - a pair drawn as one spread with a line down the fold, a page with no partner on its own in the middle, 0.3.61) and a zoom slider (10% to 800%).
* **Rulers** along the top and left of the pages, as in Publisher: centimetres (or the unit chosen under File > Options) from the corner of
  the page being worked on, the selected objects' extent shaded and the pointer marked.
* **Accessibility**: every control has a name for screen readers and a visible focus outline,
  text meets WCAG AA contrast, the page can be worked with the keyboard (Tab / Shift+Tab select
  the objects one by one and a screen reader hears which, Enter types in one, the arrow keys
  move it, Esc then Tab leaves the page), and in Windows high contrast the publication and the
  colour swatches keep their colours while the selection is drawn in the highlight colour.
* **Open** `.pub` (Publisher 2003 and later) and `.opub` files: File > Open, Ctrl+O, drag and
  drop, or a path on the command line.
* **Edit** (ribbon with Home / Insert / Page / Shape / Table / Picture tabs; Home has
  Publisher's Objects group - Draw text box, Picture, Table, Shapes - and in a narrow window the
  groups on the right shrink to their icons rather than wrapping onto a second row; if that
  isn't enough - Shape Format, or a 1024x768 school screen - the least used groups fold into one
  button each that opens the group below it, as in Office - and open again when the window is
  made wider, 0.3.58: until then the button stayed beside the opened group, so the group was
  there twice and its controls hung below the ribbon; and "Line up with" is the Align group's
  small last line, 0.3.59: as a third row of full-size controls it was lower than the ribbon):
  * Shapes: select (click, Shift+click or drag a box for several, Ctrl+A for all), move, resize,
    rotate (handle, exact angle, ±90°), nudge with the arrow keys, duplicate, delete, cut/copy/
    paste, group/ungroup, bring to front/send to back, forward/backward one step (past the next
    object it overlaps; Ctrl+] and Ctrl+[, with Shift all the way), align and space evenly
    (with each other, the page or the margins), exact position and size in cm. Text boxes,
    shapes and lines are drawn with the mouse (choose the tool, then click on the page or drag);
    while moving, sizing or drawing, edges and centres line up with the page edges, centre and
    margins and with other objects, shown by pink guides (Alt to place freely). A right-click
    menu has the common commands. Wrap text (Shape Format): Square, Tight, Top and bottom, In
    front of text or Behind text. Format painter (Home): copies the look of text (font, size,
    bold, italic, underline, strikethrough, raised/lowered, colour; and of whole paragraphs) or of an object (fill,
    outline, shadow) to selected text, a clicked word or a clicked object.
  * Text: double-click where to type, or click a selected text box again (a drag still moves it),
    or press F2, or select a box and just start typing - a click beside or under the text goes
    to the nearest line; the pointer is an I-beam where a click will type, and the object under
    the pointer shows its edges (also in table cells and
    linked text boxes, where the text flows on through the chain); spelling checked as you type;
    font (a list of the computer's fonts, each shown in its own lettering, with the
    publication's and recently used fonts first) and size (a list, or type any size), larger/smaller
    steps, bold/italic/underline,
    strikethrough, superscript/subscript, colour, alignment, bullets and numbering, indents,
    line and paragraph spacing; text-box margins, vertical alignment and columns. A red marker
    shows a box whose text doesn't all fit; Make box fit text and Shrink text to fit fix it, or
    Link to text box carries the text on into another box (an empty one on any page, or a new
    one where the page is clicked) as Publisher's linked boxes do; Break link and the arrows
    between linked boxes too. Insert > Symbol (Welsh letters first: ŵ ŷ â ê î ô û and their
    acute, grave and diaeresis forms, then other letters, punctuation, maths and signs, with the
    recently used ones) and Word's accent keys while typing (Ctrl+Shift+6 then a letter for ŵ,
    Ctrl+' for é, Ctrl+` for è, Ctrl+Shift+; for ë); Insert > Page number at the cursor, or in a
    box at the foot of the page (of the master page, to number every page).
  * Find & Replace (Ctrl+F / Ctrl+H) across the whole publication, with Match case, Replace and
    Replace All (one undo step).
  * Shapes and pictures: a gallery of about 60 shapes (basic shapes, block arrows, flowchart,
    stars and banners, callouts); WordArt (words typed on the page - double-click it - font,
    straight/arched/wavy/slanted); fill colour,
    two-colour gradient and transparency, outline colour/width/dash, arrowheads on lines,
    shadow; a picture border (stars, hearts, dots, flowers, squares, checks, apples, smiley faces,
    or one from the publication); colours from a palette with the publication's own and recently used colours; align objects with
    each other or the page, flip; a link to a web or e-mail address (Ctrl+click opens it, after
    asking); add pictures with Insert > Picture, by dropping picture files on the page or by
    pasting (a screenshot, a picture copied from a web page); replace a picture, crop it with handles or by percentages and drag it about in its frame, brightness, contrast,
    recolour, make one colour see-through, borders and ready-made styles, show it inside a shape.
  * Tables: insert (point at the size on a grid, or type it); add/delete rows and columns, merge/split cells, cell fill, vertical
    alignment and margins, borders (all, outside, inside or single sides) and diagonal lines (0.4.1), exact sizes; header-row and banded-row colours.
  * Pages: add, duplicate, delete, reorder (buttons or drag in the page list); page size (A2, A6, DL, business card, A4,
    A5, A3, Letter, Legal, Tabloid or custom) and orientation; page background colour (a
    publication's own background colour, gradient or picture is shown); page
    border; edit the master page items (headers, footers, page numbers), and choose each page's master
    page.
  * Undo/redo with Ctrl+Z / Ctrl+Y. Typing is undone a piece at a time, as in Word (a word, a
    run of deleting, a new paragraph, something pasted), and the typing carries on with the
    cursor back where it was.
  * Tab while typing makes a tab (Esc leaves the text); in a table it goes to the next cell,
    Shift+Tab to the one before, and Tab in the last cell adds a row (Ctrl+Tab types a tab).
  * Check the publication also names fonts that don't come with Windows or Word (0.3.56): a
    Word file opened on another computer may show another font there.
  * **QR code** (0.3.70): Insert > QR code asks for a web address and adds the code to the page
    as a picture (made by the `qrcode` crate, MIT or Apache-2.0; medium error correction, an
    empty edge of four squares, a see-through background since 0.3.71). `tools/qrtest.js` puts one on a page and `tools/qrread.py`
    reads it back from a picture of the page.
  * **Save as a school template** (0.3.70): where the school's template folder is set and the
    person may save into it (staff), File > Info has a name box and *Save as a school
    template*. A name that is taken is replaced only when the button is clicked a second
    time. Afterwards Save in that window changes the template.
  * **Fixes in Check the publication** (0.3.69): beside Show, three findings have a button that
    puts them right - *Make the box fit* for text that doesn't fit its box, *Move onto the
    page* for an object off the page or hanging over its edge, *Delete it* for an empty text
    box. The list is made again afterwards, and Undo takes a fix back. Findings with no safe
    fix (a blurry picture, placeholder words, a font that isn't installed) and master-page
    items have only Show.
  * **Large posters** (0.3.73): File > Print > Print as a large poster prints one page over
    several sheets of A4 or A3: 2 to 6 sheets across, or its own size when the page is bigger
    than the paper, with a map of where it is cut. Every sheet keeps a white edge of 1 cm (a
    printer can't reach the edge), neighbours overlap by 1 cm, dashed lines show where to cut
    and each sheet says its row and number. It can be saved as a PDF instead. Pictures are
    sent for their size on the poster. `tools/posterpdf.py` puts the PDF's sheets together as
    they would be glued and compares the result with the page.
  * **Objects list** (0.3.72): Home > Objects list (Alt+F10, as Office's Selection pane) opens a
    panel with every object of the page, the front one first, named by its kind and its words.
    A click selects one, also when it lies under another (Ctrl or Shift for more); the eye
    hides it - not drawn, printed or exported, and text no longer goes round it; the padlock
    locks it in place, so it can't be moved, sized, turned, flipped, grouped or deleted (its
    colours and words can still be changed). *Forward* and *Backward* change the order, *Show
    all* brings back what is hidden. Hide and Lock are on the right-click menu too. The list
    follows the page, and shows the master page's items while that is open. A group is one row.
  * **Header, footer and page numbers** work as in Publisher (0.3.71; 0.3.68 to 0.3.70 had a
    question instead). Insert > *Header* or *Footer* opens the master page with the cursor in a
    box in the margin - 21.6 pt high, 10 pt text, a centre and a right tab stop, as measured on
    Publisher's own (`tools/makeprobe12.ps1`) - so Tab goes to the centre and then the right;
    *Close master page* goes back, and one left empty goes. Insert > *Page number* puts the
    number top or bottom, left, centre or right, of every page that uses the same master,
    beside what is in that place already; choosing another place moves it. *Show page number
    on first page* can be unticked (`hide_first_number`, format 7); *Insert in current text
    box* puts it where the cursor is. A header or footer from a Publisher file is found by its
    place. The same menu has the style (1, i, I, a, A) and the first page's number (0.3.74,
    `number_format`, `number_start`; format 9), both read from Publisher files too.
    **Sections** (0.3.94, `Page::section`, format 13) are numbered on their own, as Publisher's:
    *Start a new section on this page* there, or a right-click in the page list; each has its
    style, and carries on from the page before or starts at a number. They become Word's own
    sections in the Word exports.
  * **Master pages** (0.3.79): every page says which master page it uses, or none, as in
    Publisher. Page Design > *Master pages* chooses one for the page, makes a new one, uses one for
    every page, or gives page 1 a master page of its own (*Different first page*: another
    header and footer, or none). The masters of a Publisher file and its *Ignore master page*
    are read (`tools/makeprobe15.vbs`). Not yet: separate left and right masters.
  * **Ready-made designs**: 24 of them since 0.3.76 (File > New), in three groups - posters and
    flyers; school work; cards, leaflets and things to cut out - each card showing a small
    picture of the design itself. The seventeen new ones are in `web/designs.js`: school show,
    sports day, eisteddfod (in Welsh), fact poster, five steps, timeline, worksheet, fact file,
    storyboard, timetable, folded programme, invitation, postcard, menu, tickets, name badges
    and bookmarks. They use fonts that come with Windows and Office, shapes and tables, no
    pictures. `tools/designtest.js` lays out every design and checks that its text fits and
    nothing is off the page.
  * **Key tips** (0.3.75, `web/keytips.js`): a tap of Alt (or F10) puts letters on the tabs, as in
    Office; a tab's letter opens it with letters on its controls, and a button that opens a menu
    goes on to letters in the menu. Alt+H at once works too. Home has Word's letters where it
    has the same command (Alt, H, 1 is bold; Alt, H, A, C centres). The rest are made from each
    control's name and never depend on the window or the selection; a folded group is Z1, Z2...
    and what is in it can be reached directly. Esc goes back a step. F6 and Shift+F6 go round
    the page, the ribbon, the Objects list, the page list and the bottom bar.
  * **Dates** (0.3.74): Insert > Date & time lists formats showing today, in the language of the
    text (Welsh names are OpenPub's own). With *Update automatically* the date is a field,
    `date:<pattern>`: today's whenever the page is drawn, printed or exported, and Word's own
    date field in the document to edit. Without it, it is typed in as words. Dates that
    Publisher keeps up to date are read as such fields.
  * **The school's template folder** (0.3.67): IT names a folder - `TEMPLATEFOLDER="..."` when
    installing, or the policy value `TemplateFolder` under `HKLM\Software\Policies\OpenPub`,
    which wins - and File > New lists the publications in it (`.opub` and `.pub`) under "From
    your school". One opens as an untitled copy under the template's name: Save asks for a name
    and a place, and the template is never saved over, however it was opened. Staff add a
    template by saving a publication into the folder. See `installer/README.md`.
  * **Guides** (0.3.66): the margins objects snap to (1.27 cm) are drawn on every page, and a
    guide can be dragged out of a ruler - the top one gives a line across, the left one a line
    down - that objects snap to. A guide is on every page of the publication, is moved by
    dragging it and removed by dragging it off the page; the *Guides* box in the status bar
    hides them and the margins (and switches snapping to guides off). They are kept in the
    publication and never printed or exported.
  * **Page guides, margins and columns** (0.3.79): a guide belongs to the page it is put on; one
    put on the master page is on every page that uses it, as in Publisher. Page Design > *Margins* has
    Wide, Moderate, Narrow, None or any size, and column and row guides; Page Design > *Guides* adds
    and clears guides without the rulers. All are read from Publisher files.
  * **Drop caps, continued notices and turned text** (0.3.79): Home > *Drop cap* makes the first
    letter (or letters) of a paragraph two to four lines tall, or standing up from the line;
    Text Box > *Continued...* puts "Continued on page 3" and "Continued from page 1" on linked
    boxes, keeping the page number right; Text Box > *Turn text* turns the words on their side.
    All three are read from Publisher files. *Word document (to edit)* leaves out the large
    letter's size and the notices, as Word has neither inside a text box.
  * **Drag objects to another page** (0.3.91): the page most of the object is over takes it, as in
    Publisher. The pages scroll while it is held at the edge of the view, a page in the page list
    takes it too, Ctrl leaves the original and takes a copy, and one Undo puts it back. Let go
    where there is no page, it goes back where it was.
  * **The grey beside the pages** (0.3.92) holds objects for later, as Publisher's scratch area does:
    drag something there, or right-click > *Put beside the page*. It stays beside every page, is
    saved with the publication and read from Publisher files, and is never printed or exported.
    What hangs over the edge of a page is seen whole, on the grey (0.3.93); only the part on the
    page prints.
  * **Soft edges and reflections** (0.3.97): Shape Format > *Effects* or Picture > *Effects*
    (also on a right-click) fades the edges of a picture, shape or WordArt, or mirrors it below
    itself, with Publisher's own choices, each shown on the object itself. Those in a Publisher
    file are read, and *Word document* exports keep them as Word's own effects. *WordArt shape*
    also has the circle, button and rings now. Kept in format 14.
  * **3-D shapes** (0.3.99): the same *Effects* menu makes a picture, shape or text box solid, in
    eight styles shown on the object itself, with a box for the depth. Those in a Publisher file
    are drawn from Publisher's own settings (depth, turn, viewpoint, lights, wireframe), and
    *Word document* exports keep them as Word's own 3-D. Kept in format 15. Lines, straight or
    bent, can be 3-D too (0.4.0): as in Publisher, a plain bar without dashes or arrowheads.
  * **Nothing left out of files made by a program or a merge** (0.4.1, found with guides that use
    nearly every feature Publisher has): pages without Publisher's own "laid out" mark are shown (a
    booklet opened with 5 of its 8 pages); a story of text goes on into linked boxes with columns;
    pictures keep the shape they are cropped to; table cells keep their diagonal, the words of both
    its halves, and a picture, texture, pattern or gradient (`tools/makeprobe32.vbs`; format 16);
    freeform outlines whose list is stored a few bytes short (Publisher's ribbon banner) are read.
    Suites `celltest` and `losttest`.
  * **Glow, bevelled edges and Publisher's blends** (0.4.2): the *Effects* menu has a glow in
    Publisher's four sizes and any colour, and Publisher's twelve bevels, each shown on the object
    itself. Those in a Publisher file are drawn as measured in its own PDF (`tools/makeprobe34.vbs`,
    `tools/patchglow.py`), and *Word document* exports keep them as Word's own. Format 17. Gradients
    are blended as Publisher blends them: from corner to corner, from any point, or following the
    shape's outline. Suite `glowtest`.
  * **Lettering** (0.4.3, `tools/makeprobe35.vbs`): joined letters, number styles and stylistic sets
    from a Publisher file are drawn with the font's own shapes, and so is the small text above words
    (Publisher's phonetic guide), which used to come out in the middle of the sentence. *Home* > *Text
    effects* has small capitals, capitals, outline, shadow, raised and pressed letters, letter
    spacing, the shapes the font has - each shown in the font, on the words selected - and *Small
    text above a word*. Line spacing > *Tab stops* sets where Tab goes and what fills the gap, with
    one button for dots to the right edge. Word documents keep all of it as Word's own. Format 18.
    Suite `lettertest`.
  * **Merges as in Publisher** (0.4.4): *Choose list* opens an Excel workbook (`.xlsx`) as well as a
    CSV file or pasted cells, and asks which sheet when there are several; it is read in the page
    (`web/excelfile.js`, no library), dates and prices as Excel shows them. The «fields» of a
    Publisher file are real fields again, told apart from « » quotation marks by the file's own list
    of columns; the list it names is never followed or opened. *Insert field* > *A picture for each*
    puts in a frame that takes its picture from a folder you choose, by the file name in that column.
    *Make copies* > *Repeat the block for each row* is Publisher's catalogue merge. The finished
    copies hold only the pictures they use (`app/src/merge.rs`). *File* > *Print* > *Print several to
    a sheet* lays small pages side by side with cut marks. Suites `mergetest` and `mergepubtest`.
  * **Textures, table styles and alternative text** (0.4.5): *Texture* fills a shape or table cells with
    one of twelve textures (made by `web/looks.js`, not Publisher's pictures) or with a picture from
    a file, cut to the shape and not squashed. *Table* > *Styles* has twelve looks in the
    publication's scheme colours or eight others. *Picture* > *Swap* puts two pictures in each other's
    places. *Alt text* describes a picture for somebody who can't see it: read from Publisher files
    (complex property 0x381), kept in Word (`descr`, and Word's own mark for "only decoration"), and
    *Check the publication* counts the pictures without it. The boxes, lists, ticks and buttons of a
    Publisher web form are drawn as ordinary shapes (`tools/makeprobe37.vbs`); Publisher shows them on
    the screen but leaves them out of its own PDFs. Format 19, for a picture cut to the shape it
    fills. Suites `filltest` and `formtest`.
  * **PDFs a screen reader can read** (0.4.6): exported PDFs are tagged. They carry the descriptions of
    pictures, the words of WordArt, headings (text in a heading style), paragraphs, tables, links, the
    language of each paragraph and the publication's name, in the order of the page rather than the
    order things were made in (`web/pdftags.js`). `app/src/pdf.rs` asks the browser's own
    `Page.printToPDF` for them, and falls back to WebView2's plain PDF where that isn't available. The
    sheets of a large poster are not marked: they are pieces of one page. Suite `tagtest`, with
    `tools/pdftags.py`, which prints what a PDF tells a screen reader.
  * **A tidier window** (0.4.7): every small button of the ribbon has a picture, shown alone when the
    window is narrow; a folded group shows one too (`data-icon` on the group, or that of its first
    button), and a group of one button is folded last of all. No two buttons of a tab have the same
    words. Menus with ticks (`.pop.ticks`) keep one place for the tick, every drop-down list has the
    same arrow, Help has sections and a search (`findHelp` in `web/app.js`), and Export is in groups.
    Suite `tidytest`.
  * **Options** (0.4.8, File > Options), those of Publisher's that matter here: what shows at the start,
    the unit of measurement (cm, mm, inches, points), the language and hyphenation of new text, what
    the spelling check skips, corrections while typing, how often a recovery copy is made, the reminder
    to save, the list of recent files and the folder to open and save in. They are kept per Windows
    account in `%LOCALAPPDATA%\OpenPub\settings.json` (`app/src/options.rs`; only what differs from the
    usual is written) and used at once, by other open windows when they are next clicked.
    `web/options.js` has the usual values, the units and the correction rules. A correction is a step of
    its own for Undo; text in a monospaced font, web addresses and file names are never corrected.
    Suites `optiontest` and `correcttest`; a test run has settings of its own, with corrections off.
  * **Mini Toolbar** (0.4.9): words selected with the mouse get a small toolbar beside them with the font,
    size, bold, italic, underline, colour, highlighting, bullets, numbering, styles and the format
    painter. It never takes the keyboard, and goes as soon as anything else is done
    (`offerMini` in `web/app.js`; off in File > Options). Suite `minitest`.
  * **Review and View tabs, and a fuller Home tab** (0.4.9), as in Publisher. *Review*: spelling, the
    language of the text (11 of them) and Check the publication. *View*: master page, two-page spread,
    boundaries, guides, rulers, fields, page list, scratch area, paragraph marks and the zooms (F9 for
    the real size and back). *Home*: paste text only, clear formatting, columns, first-line indent,
    exact letter spacing, and menus for order, alignment and turning. Cut, Copy and Paste on the
    ribbon work on the words while typing. Suites `hometest` and `viewtest`.
  * **Insert, Page Design and Mailings filled out** (0.4.10), as in Publisher. *Insert*: several blank pages
    at once, before or after this one; several pictures at once, WebP pictures too; a gallery of 16
    WordArt looks; Greek and science symbols; cells copied from Excel pasted as a table (`tableOf` in
    `web/paste.js`). *Page Design*: a Background menu (pale colours, blends, textures, a picture cut to
    the page; `fillBackgrounds`), ready-made guides (`GUIDE_LAYOUTS`) and switches for snapping.
    *Mailings*: find a person, leave one out, first and last, and the address put in all at once; a line
    with nothing in it is left out of that person's copy (`emptyLine` in `web/render.js`). A page
    background with a texture, or a picture cut to the page or seen through, needs file format 20.
    Suites `inserttest`, `backtest` and `mail2test`.
  * **Page border and Background menus** (0.4.11). *Page border*: eleven kinds of line and eight picture
    borders (`BORDER_LINES`, `setPageBorder` in `web/app.js`), with colour, width and distance from the
    edge, on this page or all of them, and *None* to take it off. The border is an ordinary outline
    with the role `pageborder`; one drawn before, or in Publisher, is known by where it lies
    (`bordersOf`). *Background*: none, white, and one of your own from two colours, a blend or a
    pattern; a picture's strength; off this page or every page. Suite `pgbordertest`.
  * **One look for every question** (0.4.11): closing with unsaved changes, recovering a copy, a file
    somebody else has saved and opening a link ask in OpenPub's own box, as New and Open did
    (`openAsk` in `web/app.js`, `Question` in `app/src/main.rs`). Windows' box is only used when the
    page has stopped answering, or WebView2 is missing.
  * **Every control checked, part 1** (0.4.12): all 587 controls were compared with Publisher's, and the
    46 faults that lost work or did the wrong thing are put right. *Delete*, *Cut* and *Copy* act on
    the selected words or cells (`deleteButton`, `cellsHere`, `pasteCells`); choosing a page lets go of
    what was selected on another (`turnTo`); a smaller page size keeps headers, footers and page
    numbers on the page and puts what no longer fits beside it, and back when there is room again (`setPageSize`); turned and flipped
    objects line up by what is seen (`seenTurn`, `settlePlace`); a typed width keeps a picture's shape
    (`keepsShape`, the *Keep* button); the text buttons change WordArt too (`lettering`); typing goes
    on after saving. Suites `controltest`, `controltest2` and `controltest3`.
  * **Every control checked, part 2: lines, shapes and WordArt** (0.4.13). *Handles*: a line has one at
    each end; speech bubbles, rounded corners, block arrows, stars and some sixty other shapes have
    Publisher's yellow ones (`OpenPubGeometry.handles`); several objects are sized together; Ctrl
    sizes from the centre, Shift moves straight. *Shape Format*: *Change shape*; any width, double
    and triple outlines and six kinds of arrowhead in three sizes; more gradient directions; ten
    shadows with softness, strength, distance and direction; WordArt bold, italic, letter spacing,
    line alignment, upright letters and depth; which side words go round, and how much space.
    *Borders*: twenty picture designs, in any colour; a border from Insert takes the old one's place.
    *Keyboard*: Enter places a shape, the Menu key and Shift+F10 open the right-click menu. WordArt
    spacing and alignment and the side for words are read from Publisher files too (format 21). Moved
    handles are kept in Word. Suites `controltest4`, `controltest5`, `controltest6`, `handletest`.
  * **Every control checked, part 3: tables and pictures** (0.4.14). *Table*: the pen is for the lines
    chosen next, so a thick outside with thin lines inside works (`setPen`, `setBorders`), and single
    sides can be drawn; a click just left of a row or above a column selects it (`linesAt`,
    `selectLines`); exact and even sizes; cell margins; see-through cells and blends; rows and columns
    on the right-click menu. *Picture*: in *Crop* the picture itself can be dragged behind its frame
    (`panTo`), with a caption too (`groupFollows`); the tab works on several pictures at once
    (`selPics`, `editPics`); *Styles* (`PIC_LOOKS`), *Border* and all the filled shapes; *Make one
    colour see-through* (`clearColour`). *QR codes* remember what they say (`Shape::qr`) and can be
    changed. In Word a picture's border lies along its edge, as on the page (`inside_border`).
    The file format stays at 21. Suites `controltest7` (tables) and `controltest8` (pictures).
  * **Every control checked, part 4: words, lists, Find and spelling** (0.4.15). *Ribbon*: a box is
    empty, and a button not pressed, where the selected words differ (`differing`), and menus tick
    what is in use. *Lists*: fifteen bullets or any sign, their own size (format 22), the room to the
    words, *Start at* (also 1 again); any line spacing, indents from both sides. *Underline*: six
    kinds. *Find*: whole words, *Back*, WordArt, and a note of what is on the master page or hidden
    (`findMatches`, `findElsewhere`). *Format painter*: paragraphs, tables, groups and WordArt
    (`paraLook`, `applyLook`). *Styles* keep underline, spacing, indents and bullets
    (`styleParaLook`); updating one leaves what a paragraph has of its own (`styleChange`). *Links*:
    the words to show can be typed. *Spelling*: the language of a paragraph, and *Undo* for a word
    added to the dictionary. From `.pub` files: the size of bullets, and lists that start at another
    number count on as in Publisher (`count_lists`). Suites `controltest9` to `controltest11`.
  * **Every control checked, part 5: pages, files, printing and mailings** (0.4.16). *Master pages* can
    be copied, renamed and deleted, and used on chosen pages, or on right-hand and left-hand pages,
    where pages added later follow (`setSides`, `settleSides`); a master page's background is kept
    with it (`Master::background`). *Page numbers* at the bottom, outside edge. *Guides* have a
    right-click menu and an exact position. *PDF*: chosen pages, three picture qualities.
    *Pictures of pages*: three sharpnesses, and *Stop*. After an export, the file or its folder can
    be opened. *Booklet*: the paper can be chosen, so A4 pages print on A3 (`BOOK_PAPERS`). *Files*:
    open in a new window, *Your templates* (`%APPDATA%\OpenPub\Templates`), pinned recent files, and a
    list of work that wasn't saved. *Mailings*: sort, keep only or leave out the rows found, and
    take the list away. The file format stays at 22. Suites `controltest12` and `controltest13`.
  * **Pictures made smaller, and words that stay readable** (0.4.17). *Picture > Make smaller* (also
    *File > Info > Make pictures smaller*), as Publisher's Compress Pictures: copies with only the dots
    the page needs (300, 220 or 150 to the inch), without the parts hidden by cropping. It says how much
    room the pictures take before and after, for all of them or only those selected, and is one step for
    Undo. Colour profiles, see-through parts and the way up are kept; moving GIFs, QR codes, press (CMYK)
    photos and drawings kept as EMF/WMF are left alone. A saved file now holds only the pictures it uses:
    one that was deleted used to stay inside. Soft edges on WordArt and words are never stronger than the
    letters can take, and 3-D letters have sides that stand out from their front. Publications from
    Publisher keep their own effects; *Check the publication* finds words made hard to read and puts them
    right. The file format stays at 22. Suites `shrinktest` and `wordfxtest`.
  * **Saving and recovery** (0.4.23). If another copy is due while the last one is still
    being written, OpenPub takes a fresh copy of the latest work as soon as it can. It warns
    and retries after a failure. The first change after saving gets a copy after about five
    seconds. Recovered WordArt keeps its fade shape, and a publication from a newer OpenPub
    keeps its warning. Saves, recovery copies and Word exports each use a separate temporary
    file. The publication format stays at 25.
  * **A scan for glitches** (0.4.22). Publisher's guide, booklet, trifold, badge and catalogue test
    files were made again from a blank page with OpenPub's own buttons, and unusual combinations of
    features were tried. Fixed: bullets and numbers follow the lines while they are typed (`relabel`
    in `web/render.js`); typing at the end of a link is no longer part of it; changing a style keeps
    single bold or coloured words; a table's box is as tall as its rows are drawn; words keep going
    round a group as they went round its parts; a new month keeps a calendar's coloured bands; a key
    pressed with the selected object out of sight only shows it; typing in linked boxes and on master
    pages reaches recovery copies whole; a mail merge repeats all of a catalogue's block, and fields
    on a master page give each copy its own name. A merge's finished copies now count as unsaved, so
    closing asks, and a recovery copy of them holds the names too. The colour palette works with the
    keyboard. An arrow key, Backspace or Delete no longer spends a press on the unseen marks where a word
    may be divided (`pastHidden` in `web/app.js`). Blends, pictures, textures and patterns in a turned shape from Publisher stay upright,
    as Publisher draws them (`Fill::upright`, file format 25; `tools/makeprobe45.vbs` to `47`); those
    made in OpenPub turn with their shape. Suites `glitchtest` to `glitchtest9`.
  * **Large first letters beside their words** (0.4.21). A drop cap chosen for centred or
    right-aligned words stands next to them; Publisher leaves it at the edge of the box, and files
    from Publisher keep it there. A box too small for the letter is made taller, or the letter is as
    tall as there is room for (Publisher hides the words). In text that flows round a picture the
    letter stays at the start of its paragraph; before, it dropped below the picture. Also fixed:
    words hidden behind a picture with words on both sides, words lost between linked boxes when a
    drop cap didn't fit, and Fit box to text in a box with columns.
  * **Words on their side in table cells** (0.4.20). Table > *Turn text*, or a right-click, turns the
    words of the selected cells: reading down, as Publisher's Text Direction, or up, which Publisher
    can't do (`Cell::rotate`; `renderTable` and `layTurned` in `web/render.js`). The row grows so that
    no word is cut in two, and the column when it is too narrow for the lines; both are kept in the
    same Undo step as the change (`keepSides` in `web/app.js`). Turned cells in a .pub file are read,
    with the sizes Publisher noted for them (`tools/makeprobe39.vbs`). Word documents keep the
    direction; copied tables keep it in Word and PowerPoint, and turned cells pasted from Word or Excel
    come in turned. Such a publication is file format 23. Suite `cellturntest`.
  * **Copies for Word, PowerPoint and other programs** (0.4.19). A plain text box is copied as words with
    their look and a table as a table (`toHtml`, `tableHtml` in `web/paste.js`; `clipHtml` in
    `web/app.js` decides); anything else, or several objects together, as a picture that looks as on the
    page, at up to 300 dots per inch and see-through where the page would show (`clipPicture`). The
    page draws it just after the copy, and the program adds it (as HTML, PNG and a bitmap) to what is on
    the clipboard, if that is still the same copy (`give` in `app/src/clip.rs`). OpenPub's own paste
    still takes the objects themselves. Desktop Word leaves out the picture's description.
    `tools/copyouttest.js` checks what is made; `tools/givetest.ps1` pastes real copies into the real
    Word and PowerPoint, in a window station of its own (`tools/clipstation.ps1`), so that the clipboard
    of the person at the computer isn't touched. It isn't part of `suites.ps1`, as it needs Office.
  * **Working inside a group** (0.4.18). As in Publisher, the first click selects the group and the
    next one the object in it: its Picture, Table, Text and Shape tools work as usual, and it can be
    moved, sized, turned or deleted by itself, also in a group that is turned or flipped (`seenAs`,
    `inGroups`). The group stays as big as what is in it (`fitRound`). Esc goes back to the group,
    Enter goes into it, Tab goes round it. Wrap, lock and hide are for the whole group. A line is now
    clicked on the line itself: a level one couldn't be clicked again, and a sloping one took the
    clicks beside it. Linked text is no longer lost with its first box (`passStories`) or by typing on
    another page after an Undo. The file format stays at 22. Suite `membertest`.
  * **Finer details** (0.4.2, `tools/makeprobe33.vbs`): raised and lowered letters at the height the
    font asks for; letter spacing as a share of the font's average width; dots before a tab on
    Publisher's grid; arrowheads that end where the line ends; lines at their full length; double
    and triple outlines the right way round; table rules drawn in one piece, inside the table, with
    no pale lines between coloured cells; decorative borders in their own colour and proportions;
    "Continued from page 1" at the top of the first column only; bold on words whose style is bold
    already turns it off. Suite `finetest`.
  * **Recolour a picture** (0.3.90): Picture > *Recolour* (also on a right-click) draws the picture
    in black and white, sepia, one of the publication's scheme colours or any other colour, as
    Publisher's *Recolor* does. The menu shows the picture itself in each. A scheme colour changes
    with the scheme. *Word document* exports keep it, as Word's own recolouring.
  * **Closer to Publisher's own designs** (0.3.89): compared with some 90 pages of newsletters,
    flyers, brochures and cards made by Publisher itself. Small text (under 14 pt) is no longer
    kerned, as in Publisher; long words are split where Publisher splits them, and only when at
    least 18 pt of the line would be left empty; text goes round a picture grouped with its
    caption; pictures recoloured in Publisher are drawn in that colour; frames drawn inside
    their edge are as thick as they say; cut circles and other shapes with rounded parts are
    drawn; and the empty page some designs had at the end is gone.
  * **Hyphenate this text** (0.3.89): Text Box > *Text fit* > *Hyphenate this text*. Unticked, no
    word of the box (or of a whole linked story) is split at the end of a line. The setting is
    read from Publisher files, as is their *Text fit* (Best Fit and Shrink Text On Overflow), and
    goes into *Word document (to edit)*.
  * **Another month for a calendar** (0.3.88): *Table* > *Month before* / *Next month* / *Another
    month...*, a right-click, or Insert > *Calendar*. It works on OpenPub's calendars and on the ones
    in Publisher files (the month's name in a box of its own, or twelve months round a year), and keeps
    their colours, fonts and size (`web/calendar.js`, checked by `tools/calcheck.js` and `caltest.js`).
  * **Change case** (0.3.88): the *Aa* button on Home, or Shift+F3 as in Word (`web/textcase.js`).
  * **Two faults in reading Publisher files put right** (0.3.88), found by opening Publisher's own
    designs: every word was lost when a table was the third text of the publication, and an object
    with an edge exactly on the middle line of the page was left out. Should a box's words or an
    object's place ever not be read, File > *Info* now says so.
  * **Working by hand as in Publisher** (0.3.87): Ctrl and drag copies an object; a photo's corner
    keeps its shape without Shift; Esc stops a drag halfway; with only a cursor in the text, bold, a
    colour or a size goes on the word it is in, or on what is typed next; and after choosing a font,
    size or zoom the keyboard is back in the text or on the page. Three suites (`tools/realtext.js`,
    `realobj.js`, `realui.js`) work the program with a real mouse and keys, not simulated events.
  * **Spelling** (0.3.86): Home > *Spelling* or F7 goes through the whole publication as Publisher
    does (text boxes, tables, groups, WordArt), with suggestions, *Change all*, *Ignore all* and *Add
    to dictionary*. Windows' own spelling service does it (`app/src/spell.rs`), without the internet,
    each piece of text in its own language; a language this computer has no spelling for is named at
    the end instead of being marked wrong.
  * **Picture placeholders and captions** (0.3.85), as in Publisher: Insert > *Placeholder* puts an
    empty picture frame on the page, and the designs have them where a picture goes. A click on one
    chooses a picture (or drop or paste one), which fills the frame, cut to its shape; several dropped
    together fill the page's empty frames in turn. The offer to add a picture is never printed.
    Publisher's own empty frames are read from the file (`tools/makeprobe22.vbs`). Picture > *Caption*
    gives a picture words in one of six looks, grouped with it; *Take out* leaves the empty frame.
  * **Page parts of your own** (0.3.84), like Publisher's *Save as Building Block*: right-click what is
    selected (a logo, an address block) > *Save as a page part*, and it is at the top of Insert >
    *Page parts* in every publication. They are kept in `%APPDATA%\OpenPub\Page parts`. Staff who may write to the
    school's template folder can share one with everybody: it goes in `Page parts` in that folder.
    The pencil beside a part in the menu renames it (0.3.95), the × deletes it.
  * **Colour and font schemes** (0.3.83), as in Publisher: Page Design > *Colours* gives the whole publication
    one of 16 sets of colours, or four of your own (a school's colours), and Page Design > *Fonts* a pair of fonts,
    one for headings and one for the rest. What follows a Publisher file's own scheme is read from
    the file and changes as it does in Publisher; other colours can change too, each staying as light
    or dark as it was. The colour boxes, page parts and new text use the publication's scheme.
  * **Ready-made parts** (0.3.82), like Publisher's Building Blocks: Insert > *Page parts* (headings,
    quotations, sidebars, lists), *Calendar*, *Borders* (round the page, bars, accents) and *Adverts*
    (starbursts, coupons, tear-off strips, reply slips), each shown as a picture, in eight colours.
    A part is one group of ordinary shapes and text; on a small card or a large poster it is made
    smaller or bigger. A calendar is a table: any month, or twelve months from a chosen one, the week
    starting on Monday or Sunday, in English or Welsh (`web/parts.js`).
  * **Clicks go through an empty outline** (0.3.82), as in Publisher: with a border round the page, what
    is inside it can still be clicked. The outline itself is picked up by its line.
  * **Text from a Word file** (0.3.81): Insert > *Word file*, as Publisher's Insert File. The text of
    a `.docx` (or a `.txt`) goes where the cursor is, at the end of the selected text box or into
    a new box, as one step for Undo. Kept: fonts, sizes, colours, highlighting, headings, lists
    and their numbers, alignment, spacing, tab stops, links, the text of footnotes and text
    boxes. A table comes as lines with tabs, and pictures are left out; OpenPub says so when
    there were any. Text too long for its box can go on in linked boxes on as many new pages as
    it needs. The file is read in the page (`web/wordfile.js`, no library): nothing in it is run
    or fetched. Older `.doc`, `.rtf` and `.odt` files have to be saved as `.docx` first.
  * **Mail merge** (0.3.80): the *Mailings* tab. *Choose list* takes a list of people pasted from
    Excel (headings in the first row) or a CSV file; *Insert field* puts a column's word in the
    text; *Preview* steps through the people; *Make copies* makes a copy of the publication for
    each person, or fills each page with people (badges, tickets) when a field is on the page
    several times. The copies open untitled in a window of their own, like Publisher's "Merge to
    New Publication", and the original stays as it is. The list is kept in memory only: it is
    never saved in the publication, and the file that hands the copies to the new window is
    deleted once read (`app/src/merge.rs`, `web/merge.js`).
  * **Text fit** (0.3.80): Text Box > *Text fit*, as in Publisher. *Best fit* keeps the text as
    large as the box has room for, *Shrink text on overflow* only makes it smaller, *Grow text
    box to fit* keeps the box as tall as its text. It is worked out after each change to the box
    or its text (not while typing), in the same undo step. Not for linked boxes, tables or the
    master page. Best Fit and Shrink Text On Overflow are read from Publisher files (0.3.89);
    how one stores Grow Text Box to Fit isn't known.
  * **Text styles** (0.3.65): Home > Styles lists Title, Heading, Subheading, Body and Caption,
    each in its look. Picking one gives the paragraph the cursor is in (or every paragraph of a
    selected box) the style's size, weight and spacing, and its name; the font and colour stay
    the text's own unless the style has been given one. *Update the style to match this text*
    makes the style look like the paragraph the cursor is in, and every paragraph of that style
    in the publication follows; *No style* takes the name off and leaves the look. In a Word
    document, Title, Heading and Subheading are Word's Title, Heading 1 and Heading 2, so
    Word's navigation pane, contents list and screen readers see them. A publication stores
    the styles it has changed (`styles` in `document.json`); an older OpenPub keeps the look
    and drops the names. **Styles with your own names** (0.3.77): *New style from this text* in
    the same menu takes a name and makes a style of the look of the paragraph the cursor is in
    (font, size, bold, italic, colour, alignment, space after). It is listed after the others,
    updated the same way, can be renamed (0.3.95; its text stays in it) or deleted (its text keeps its look), and is a style of that name
    in the Word document to edit. A style belongs to its publication. **Styles from
    Publisher files** (0.3.78): text in a named style keeps the name, and the styles that text
    uses, and any the user made, are in the menu with their look. Publisher's Heading 1 and
    Heading 2 are Heading and Subheading here. A list style brings its
    bullets too (0.4.15). Not yet: taking styles from another publication.
  * **Links to pages** (0.3.96), on words and on objects: Ctrl+K or Shape Format > *Link* > *Link to* a page of
    the publication, or the first, last, next or previous one, as in Publisher's own dialog. Ctrl+click
    goes there; in a PDF and in Word documents (a bookmark on each page) they work with a click. A link
    stays with its page when pages are moved. Read from Publisher files, on objects as well as on words
    (`tools/makeprobe27.vbs`; the PDF's links are compared with Publisher's own by `tools/pdfpagelinks.py`).
    *Check the publication* lists links to a page that was deleted.
  * From Publisher files (0.3.57): **links** on words and on objects to web and e-mail
    addresses are kept (Ctrl+click opens one, after asking; they are real links in exported
    PDFs and Word documents); **tab stops** work as in Publisher - text after a tab to a right,
    centre or decimal stop ends at the stop, is centred on it or has its decimal point there -
    and a stop's **leader** (the dots, dashes or line up to a page number in a contents list)
    is drawn, the dots of one text box standing under each other; and the **kind of
    underline** is kept (double, thick, dotted, dashed, wavy...).
  * Text language (0.3.53): a **Language** list in the status bar (English, Cymraeg, Français,
    Español, Deutsch) marks the selected text with its language. Words in a language Windows
    isn't set up to check are then no longer underlined as misspelt English, Welsh and other
    non-English text is not hyphenated (as in Publisher), screen readers are told the
    language, and Word checks an exported document's words in their own language.
  * Picture tools (0.3.53): **Fit** and **Fill** put a squashed or stretched picture right
    (the frame takes the picture's proportions, or keeps its own and the picture's edges are
    cut off); **See-through** (0 to 95%) and **Watermark** (faint, in one click) for a picture
    behind text - kept in PDFs and Word documents.
  * Copy and paste objects between OpenPub windows (0.3.52): Ctrl+C in one publication and
    Ctrl+V in another brings shapes, text boxes, tables, groups and pictures across, where
    they were on their page (moved in from the edge on a smaller page). Before, only their
    words arrived.
  * Paste with its look (0.3.51): text from Word, a web page or Google Docs keeps bold, italic,
    underline, sizes, colours, highlighting, links, bullets, numbers and alignment, and its font
    when that font is installed; a table comes as lines with tabs. A "Keep text only" button
    appears by the cursor straight after (Ctrl+Alt+V). Text copied in OpenPub is pasted back
    exactly as it was, in the same window or another, and goes to other programs as HTML.
  * Highlighting (Home > the "ab" highlighter, Ctrl+Alt+H) and links on words (Ctrl+K or
    Insert > Link: the words turn blue and underlined, Ctrl+click opens the address after
    asking, and PDFs and Word documents keep the link).
  * Word's keys while typing: Ctrl+] / Ctrl+[ a point bigger or smaller, Ctrl+1 / 5 / 2 line
    spacing, Ctrl+= and Ctrl+Shift+= subscript and superscript, Ctrl+M / Ctrl+Shift+M indent,
    Ctrl+Space the plain look.
* **Unsaved changes**: New and Open ask "Save the changes first?" with Save, Don't save and
  Cancel. Something that went wrong (a save that failed) stays on the screen until it is
  closed, says what to do in plain words and gives the computer's reason as Details.
* **Save** to OpenPub's own format, `.opub` (a zip with `document.json` and the pictures).
  OpenPub does not write `.pub` files: the original is never modified. A publication carries
  a format number, the lowest that holds what is in it (2 when it has highlighting or links
  on words, from 0.3.51; 3 when it has a see-through picture, from 0.3.53; otherwise 1). An OpenPub that doesn't know the number (0.3.47 or
  later) opens the publication with a warning and saves under a new name, so that what it
  can't read isn't lost from the original.
* **Shared folders**: saving over a publication that someone else (or another OpenPub window)
  saved after it was opened asks first: keep both (yours is saved as "name (2).opub" next to
  it) or replace theirs - nobody's changes disappear without a word.
* **Recovery copies** are made about five seconds after the first change, including the first
  change after a save. Further changes are copied every 30 seconds by default. Choose a different
  interval in File > Options. If a copy fails, OpenPub warns you and tries again even if you
  stop typing. The hidden copy is `~$<name>.recovery.opub` next to the publication, or in
  `%LOCALAPPDATA%\OpenPub\recovery` for a new or read-only one. If OpenPub or the computer stops before the work is saved, the
  next time the publication (or OpenPub) is opened it offers the changes back. Saving or closing
  normally removes the copy. A new publication not saved after 5 minutes gets a reminder.
* **Export** to PDF (real text, the publication's page size, fonts embedded, pictures at 220 dpi
  for the size they are shown at and photos as JPEG - a 32 MB booklet of photos gives a 1.5 MB
  PDF; a painting or photo cut out from its background goes in as a JPEG with a see-through mask
  rather than stored without loss, which took an 83-page textbook of watercolours from 16.5 to
  13 MB; drawings and screenshots stay sharp; shadows are drawn as a copy of the shape behind
  it, so they stay real drawing and text in the PDF), a PNG picture of a page, to a Word document that
  looks the same (0.3.55: every line of every text box and table is put where it is in OpenPub,
  see "Known gaps" for how close that is), to a Word document to edit (`.docx`:
  editable text boxes - linked where Publisher links them -, real Word numbering, tables,
  pictures with their adjustments, Office shapes, WordArt as Word text effects, shadows, links
  on objects, page backgrounds; pictures sized like the PDF's: the same booklet gives a 1.4 MB
  Word document) and print (pictures sent at 300 dpi for the size they're printed, not the
  camera's size) - every page, or as a folded booklet (pages two to a
  side in folding order, on A4 for pages bigger than A5; also as a PDF booklet). Blank pages
  make a booklet up to a multiple of 4 at the end, as in Publisher; File > Print shows a map of
  the sheets with the blank halves shaded, and says how many pages would fill them. Before
  printing or a PDF, every picture is loaded first; one that can't be is asked for again whole,
  and a picture that still can't be loaded is named with its page instead of leaving an
  unexplained gap. Page colours and table shading print even when the print window's
  "Background graphics" is off.
* **Convert many files at once**: File > Open > Convert a whole folder turns every Publisher file
  in a folder and its subfolders into PDFs, Word documents or `.opub` files, saved next to the
  originals (which aren't changed); files already converted are skipped, and the work carries on
  in the background. For IT, the same from a script:

  ```
  openpub.exe --convert <folder or .pub file> --to pdf|docx|opub [--out <folder>] [--overwrite]
  ```

  `--out` puts the new files in another folder, with the same subfolders; existing files are only
  replaced with `--overwrite`. Each file gets a line (converted, not converted and why, already
  there) in `openpub-convert.log` in the output folder; the exit code is 0 when everything was
  converted, 1 when some files couldn't be, 2 for a mistake in the command. OpenPub is a Windows
  program, so wait for it to finish: `start /wait openpub.exe --convert …` in a batch file,
  `Start-Process openpub.exe -ArgumentList … -Wait -PassThru` in PowerShell. Word and `.opub`
  conversion needs no window; PDFs are drawn by OpenPub in a hidden window (about 8 seconds for
  an 83-page textbook), so run PDF conversions as a logged-on user rather than as SYSTEM.
* **Survey a folder of Publisher files** (0.3.47), to see what moving off Publisher will take:

  ```
  openpub.exe --survey <folder or .pub file> [--out <report.csv>]
  ```

  Every `.pub` file under the folder is opened (never changed) and gets a line in the report
  (`openpub-survey.csv` unless `--out` names another): whether it opened and how long that took,
  its pages, text boxes, pictures, tables and WordArt, the fonts it uses that this computer
  doesn't have, and how many of its objects OpenPub doesn't draw as Publisher does (pictures it
  can't draw, slanted shadows, objects from other
  programs, links to a file). Beside it, `<report>-summary.txt` has the totals with no file
  names - which fonts are missing from the most files, for one - so it can be passed on.
  Nothing of what the publications say is written. Exit code 0 when the survey was made.
  (Links to web and e-mail addresses, tab leaders and kinds of underline are read since 0.3.57,
  so they are no longer something to count.) The same counts are listed for an open publication under File > Info
  ("Opened with some differences").
* **File association**: the installers register OpenPub for `.pub` and `.opub`; File > Options
  does the same for the current user. `openpub.exe --register` / `--unregister` do it from a
  script.

## How it works

A `.pub` file is an OLE compound file with three parts, all read in `core/src/pubfile.rs`:

* `Contents` – pages, master pages, page size, colour scheme, table grids, which shapes text
  flows around, default tab stops.
* `Escher/EscherStm` – Office drawing records: every shape's position, fill, outline, picture.
  Table cell fills and border segments are hidden shapes in the first drawing.
* `Quill/QuillSub/CONTENTS` – the text stories with character/paragraph formatting, table cell
  boundaries (`TCD`), and inline objects (`EOBJ`).

`core/src/builder.rs` combines them into the model, which is serialised to JSON;
`core/src/fonts.rs` adds the vertical metrics of the installed fonts, which Publisher uses to
space lines. `web/render.js` draws a page from that JSON with HTML/CSS/SVG (`web/shapes.js` has
the outlines of the ~150 Office autoshapes), so text shaping, fonts and printing come from the
browser engine. Text wrapping around shapes is done with CSS floats, one pair per horizontal
slab of the frame, and then corrected after layout: lines keep to Publisher's line grid, and
where a shape sits in the middle of a frame each line gets an invisible spacer at a word
boundary so the text carries on at the shape's far side. The editor (`web/app.js`) changes the same JSON model
and redraws the page; text typed into the page is read back from the DOM into paragraphs and
runs.

`web/hyphen.js` is generated: `cd tools/hyphen && npm install`, then
`node tools/build-hyphen.js` (Hypher + en-GB and en-US patterns).

## Security

OpenPub opens files other people made, so it treats them as untrusted:

* The file readers are written in Rust (memory-safe); a damaged file gives an error message.
  Compressed parts have size limits.
* The window is a WebView2 page that only ever shows the program's own files. A content security
  policy allows nothing from the network, no scripts but the program's own, no frames and no
  form posts; navigation to other sites, new windows and downloads are refused. OpenPub itself
  makes no network connections.
* Text from a document is put on the page as text, never as HTML. Colours read from `.opub`
  files must be plain `#rrggbb` values.
* Pasted text: the clipboard's HTML is never put into the page either. `web/paste.js` reads it
  into a document of its own that is not shown - its scripts don't run and its pictures and
  style sheets aren't fetched - and takes from it only words and a short list of looks (bold,
  italic, underline, strikethrough, super- and subscript, size, colour, an installed font,
  highlighting, alignment, lists, and links to `http`, `https` and `mailto` addresses). Text
  that says it was copied in OpenPub is cut down to the same list. `tools/pastetest.js` pastes
  HTML with scripts, pictures, frames, forms and `javascript:` links and checks that nothing
  runs, nothing is fetched and nothing but text reaches the page.
* Links on objects and on words open only after a question, and only `http`, `https` and
  `mailto` addresses: a link in a Publisher file to anything else (a file, a script) is not kept.
  Nothing embedded in a document is ever run.
* WebView2 keeps its working files in `%LOCALAPPDATA%\OpenPub\WebView2`, the recent-files list
  and settings in `%LOCALAPPDATA%\OpenPub` - or, on an account whose profile can't be written to
  (a broken or redirected profile), in `%TEMP%\OpenPub` (the recovery copies too). Apart from
  the recovery copies described above and the newest copy of objects made with Ctrl+C (kept
  in `clipboard` there for pasting into another OpenPub window, and read back through the same
  reader as any publication), the program writes nowhere else unless asked to save,
  export or convert. A conversion writes only the converted files and its log, in the folders it
  was given; the page never chooses where.
* `python tools/fuzz.py [runs] [seed] [slug,slug]` damages copies of sample files in thousands
  of ways and checks the reader never crashes or hangs on them (by default the smaller samples
  and the shapes probe; name samples to include the large ones). The reader's unit tests feed
  damaged freeform outlines to it directly.
* `cargo audit` checks the Rust dependencies against the RustSec advisory database;
  `tools/sectest.js` checks the page's restrictions against a hostile file made by
  `tools/make-hostile-opub.py`.

The web engine is Microsoft's **WebView2 Runtime**, which is updated by Microsoft (Edge Update,
or WSUS / Configuration Manager), not by OpenPub: keep it current - see
[installer/README.md](installer/README.md). The installers are not code-signed.

## Checking against Publisher

The test documents aren't in the repository (they are other people's publications): put your
own `.pub` files in `samples/`. With Microsoft Publisher installed:

```
powershell -File tools/truth-all.ps1                 # Publisher's page PNGs + shape dump, every sample
python tools/check.py all                            # render every sample, score each page against
                                                     # Publisher's (0 = identical), out/shots-<slug>/
python tools/check.py <slug> 3 4                     # one sample, some pages
python tools/sheet.py out/shots-<slug> out/sheet.png 3 4   # side-by-side sheet (ours | Publisher)
python tools/inkrows.py <slug> <page> x0 y0 x1 y1    # where text lines start, ours vs Publisher
powershell -File tools/pubprobe.ps1 -Pub x.pub -Pages 2 -Expr '$s.TextWrap.Type'   # ask Publisher
python tools/overflow-vs-publisher.py over.jsonl    # boxes OpenPub says don't fit (tools/overflowlist.js):
                                                     # does Publisher's frame show all their text?
python tools/linecount-vs-publisher.py lines.jsonl --list   # lines per paragraph (tools/linecount.js)
                                                     # against Publisher's: 98% agree on the samples
powershell -File tools/showntext.ps1                 # per box: the letters shown vs Publisher's
python tools/linefit-vs-publisher.py fit.jsonl --list   # which "line fits" rule agrees with
                                                     # Publisher (tools/linefit.js)
python tools/paratops-vs-publisher.py tops.jsonl --list   # where each paragraph starts in its
                                                     # box (tools/paratops.js) against Publisher
python tools/rowheights-vs-publisher.py rows.jsonl --list   # table row heights (tools/rowheights.js)
python tools/celltext.py rows.jsonl                  # where text sits in each table row, from
                                                     # the pictures check.py made
```

`tools/makeprobe*.ps1` build test publications in Publisher through automation (wrapping, lists,
shapes and WordArt, vertical alignment, columns, page backgrounds, BorderArt) - see `samples/probe/`. `tools/samples.py` lists the
samples and their slugs.

The editor has automated checks that run inside a debug build. `powershell -File
tools/suites.ps1` runs all of them (or `tools/suites.ps1 booktest pdftest` some), each through
`tools/runtest.ps1`, which opens its window on a second monitor without taking the keyboard;
logs go to `out/log-<suite>.txt`. One by one:
`target/debug/openpub.exe samples/year7-booklet.pub --eval=tools/edittest.js` (and
`tools/apptest.js`, `tools/filetest.js` for the File screen and status bar, `tools/findtest.js` for Find &
Replace and the text buttons, `tools/pagetest.js` for the shapes gallery, align/flip and page
setup, `tools/extratest.js` for WordArt, effects, links, table styles, picture adjustments,
the page picture and the designs, `tools/wraptest.js` for editing text that flows round a
shape, `tools/safetytest.js` for not losing unsaved work, `tools/objlinktest.js` for links to pages, `tools/linktest.js` for linked text boxes
and text positions, `tools/texttest.js` for the font and size lists, WordArt typed on the page and
text that doesn't fit). `tools/booktest.js` covers pattern fills and booklets; `tools/bordertest.js` picture borders and 3-D WordArt; `tools/likepubtest.js` the text and line rules measured on Publisher's own designs; `tools/glowtest.js` glows, bevels and blends; `tools/lettertest.js` letter shapes, small text above words, text effects and tab stops; `tools/mergetest.js` Excel lists, a picture for each row, catalogues and several pages to a sheet; `tools/mergepubtest.js` the fields, pictures and repeated block of a Publisher catalogue; `tools/finetest.js` small raised letters, letter spacing, line ends and table rules; `tools/gaptest.js` the marker on turned boxes, PDF links and pictures in shapes in Word; `tools/holetest.js` (on the Cymru textbook) text carried on past boxes in the middle of a line, freeform shapes and unhyphenated Welsh text; `tools/a11ytest.js` accessibility: names for screen readers, WCAG AA contrast and focus styles on every ribbon tab, the File screen and Help, and working the page with the keyboard (Tab / Shift+Tab step through the objects, Esc then Tab leaves the page); `tools/pdftest.js` (Year 7 booklet) pictures asked for at the size they are shown while a PDF is made (the PDF must come out under 5 MB), and a PDF booklet that `tools/bookpdf.py` checks half by half against the plain PDF (every page where it belongs and drawn the same, only the padding pages blank); `tools/sharetest.js` saving over a publication someone else has saved since (keep both / replace). `tools/screentest.js` checks that every drop-down list, ribbon menu and folded group opens at its button, with real clicks and key presses (debug builds can send them through the web view, and say where the program's windows are: `app/src/testaid.rs`). The suites run it where the test window is; on a PC with two screens set to different sizes of text, `OPENPUB_TEST_SCREENS="100,100;2300,100;1900,150;2580,60;max"` (places in screen pixels) moves the window to each screen, across both, and maximises it - which is how the drop-down lists were found opening 512 pixels to the left (0.3.48). `tools/oldfilestest.js` opens the publications in `app/fixtures/` - saved by OpenPub 0.2.3, 0.3.14, 0.3.43 and 0.3.47 with `tools/fixture.js`, from OpenPub's own designs and one of each thing the editor adds - and checks that every page and object is still drawn, and that a publication made to look as if a newer OpenPub saved it opens with the warning and is saved under a new name; `cargo test -p openpub` compares what is read from each fixture with a stored copy of its model (`app/fixtures/<release>.json`). `python tools/modelsnap.py` does the same for the model read from each sample `.pub` (copies in `out/modelsnap/`, stored with `--bless`), so a change to the reader that alters what a Publisher file opens as is seen at once. `tools/compattest.js` opens a publication made in Publisher by `tools/makeprobe10.ps1` - every kind of underline, tab stops with leaders, links on words and objects - and checks what is read and drawn, that editing keeps it, and (the runner) that the links, leaders and underlines are in the exported Word documents and PDF; since 0.3.60 also text turned on its side (where its words are, typing in it) and pictures made lighter or stronger in Publisher. `tools/docx-inside.py` checks what is inside the Word documents `gaptest` and `wrapuitest` export. `python tools/licences.py` checks that every crate built in has a permissive licence and, with `--notices`, gathers their licence texts into `THIRD-PARTY-LICENSES.txt` (shown under File > Options > Licences); the PDF checks read PDFs with pypdfium2 (`tools/pdfpages.py`). `cargo test -p openpub-core` exports a small document both ways and looks inside (the stand-in font and kerning of the one to edit; the lines and the picture of the one that looks the same). `tools/sametest.js` measures a page of text boxes as the Word export that looks the same does (lines, words, widths, baselines; a hyphen at a broken word, a bullet, a tab, centred and turned text, a missing font, a table) and exports it for the runner to look into (`tools/docx-inside.py same`); `cargo test -p openpub-core` checks the arithmetic that puts lines on their baselines. `cargo test -p openpub` builds a Word document of page pictures and reads it back (`app/src/wordpics.rs`), and `tools/pictest.js` exports one through File > Export for the runner to look into (`tools/docx-inside.py pagepics`: a picture and a paragraph for each page, A4 with no margins, the page's words as the description). `tools/pictest.js` also squashes a picture and puts it right with Fit and Fill, makes it see-through and a watermark, and saves every page as PNG and as JPG; the runner then checks the Word document it exported for the see-through picture (`tools/docx-inside.py piclook`) and the two folders of page pictures for one sound picture per page (`tools/pagepics.py`). `tools/cliptest.js` copies a picture, a text box and a linked shape, forgets the copy as another window would and gets it back from the program (the picture renumbered after the publication's own, drawn, and saved with it), and `tools/cliptest2.js`, run straight after in a second window on another publication, pastes what the first left; `cargo test -p openpub` covers the copy's file (`app/src/clip.rs`). `tools/pastetest.js` reads Word, web and Google Docs clipboard HTML, pastes it into text (and hostile HTML: see Security), copies and pastes inside OpenPub, highlights, links words with Ctrl+K and tries Word's keys; the runner then looks into the Word document and the PDF it exported (`tools/docx-inside.py textlook`, `tools/pdflinks.py`) for the links and the highlighting. `tools/easetest.js` (also: Table and Shapes on the Home tab open their menus there, 0.3.50) types with real key presses: Tab in text and from cell to cell, Undo and Redo of typing a piece at a time, forward and backward, spacing evenly, lining up with the margins, error messages that stay, and Save / Don't save / Cancel before New and Open. `tools/smalltest.js` (run in a 1024x700 window: debug builds take OPENPUB_TEST_SIZE=w,h) every ribbon tab on one row inside the window, and folded groups opening, staying open while their lists and menus are used, and closing. `tools/helptest.js` covers the help page, the table grid, the designs (all their text must
fit), the page sizes and the tooltips. `tools/drawtest.js` covers drawing with the mouse, snapping,
the right-click menu, colour swatches, arrowheads and pictures by paste and drop.
`tools/rectest.ps1` checks recovery copies, including overlapping writes, a failed copy, the
automatic retry and the first edit after saving. A window is killed mid-work
and the next one must offer the changes back, and a publication in a folder the person can only
read keeps its copy in their own folder without writing anything beside it (its windows open on
another monitor, without a console); results are printed as `[page] …` lines. `tools/docx-feat.sh` exports the
feature samples to Word, opens each in Word and compares them with Publisher's pages;
`tools/docx-open.ps1` checks that Word accepts an exported document and lists its links.

## Known gaps

* Rendering:
  * Text flows on both sides of a shape in the middle of a frame, as in Publisher - also in
    centred, right-aligned and justified text and inside columns - except in frames holding an
    inline table or picture, frames whose paragraphs are aligned differently, and centred or
    right-aligned text with more than one shape beside a line, where it keeps to the wider
    side. Line breaks beside a shape can differ a little.
  * WordArt: plain, arched, wavy and vertical (stacked) styles are drawn, and the styles that
    fit the words between two edges (slant, cascade, inflate, deflate, fade, triangle, can) by
    scaling and shearing each letter (fade up/down approximated). 3-D WordArt (0.3.45) is
    drawn from Office's own 3-D settings: turned in space, seen in perspective (or parallel)
    from its viewpoint, its sides stepping back in the side colour, face and sides darkened by
    its lights as in Publisher. Approximated: each side is lit as one colour (Publisher shades
    every edge on its own), no shine on metallic styles; publications saved as .opub before
    0.3.45 keep the older flat depth until reopened from the .pub. Gradients of several
    colours, gradients from the middle out and texture fills are drawn (a texture is spread
    over the letters rather than repeated at its own size). The curved
    shapes (arches, circle, button, the two rings, and the ones with bent letters) and the
    deflate-inflate pair follow Publisher's own outlines since 0.3.97 (`tools/makeprobe28.vbs`),
    several lines too, as do the outline and spacing of straight WordArt.
  * Shapes filled with a picture or a texture, double lines and soft shadows are drawn since
    0.3.79, soft edges and reflections since 0.3.97 (the words in a text box
    stay sharp and aren't mirrored, as in Publisher). A table has none of these, nor a shadow:
    Publisher keeps them in the file but doesn't draw them (`tools/makeprobe29.vbs`).
  * BorderArt (picture borders) is drawn from the tiles stored in the file, on Windows. In the
    editor a picture border can be added (eight built-in designs, or one already in the
    publication), resized or taken off. In the Word export it becomes a picture of the border
    over its shape. A gradient made in OpenPub has two colours. Pattern fills (shapes
    and page backgrounds) are drawn; in the Word export they become the colour they look like
    from a distance.
  * Strikethrough, small caps, all caps, outline, emboss, engrave, tracking, kerning and
    character width scaling are drawn (scaled words aren't hyphenated).
  * Hyphenation uses English (UK) and (US) patterns together, which comes closest to where
    Publisher splits words (0.3.89: 270 of 291 splits, the UK ones alone 217). Text marked as another language (e.g. Welsh) isn't
    hyphenated, as in Publisher, but Welsh text marked as English is, so its line breaks can
    differ from Publisher's; in English too, Publisher's own hyphenation sometimes breaks a word
    elsewhere.
    Words joined by a slash ("weights/quantities", Year 7 booklet p12; "bore/prynhawn/nos",
    Cymru p62) Publisher doesn't hyphenate: it breaks the line after the slash. OpenPub does
    the same (0.3.41): an invisible break point (U+200B) is drawn after each such slash, in any
    language, and is dropped wherever text is read back from the page, like the soft hyphens.
  * Runs of different faces or sizes in one paragraph stand on one baseline, and such a line is
    as tall as in Publisher (0.3.43): the browser places each run's box by its font's ascent
    and descent rounded to whole pixels at that size, which left bold beside regular Century
    Gothic half a point out of step and the line that much taller (Year 7 booklet p18).
    Paragraphs in one face and size, and bullets, are placed as before. Still open on p18:
    the table in the text sits 2pt lower than Publisher's (one case, no rule found).
    Tried and dropped: keeping a full stop from starting a line (Cymru p62 "en-joyed . . .").
  * Default tab stops on a line that starts beside a shape are counted from where the line
    starts, as in Publisher (0.3.42; Cymru p62, p80), like those after a shape in mid-line.
    Still different on Cymru p62: Publisher hyphenates "ba-pur" and "en-joyed" there, so
    its first paragraph is a line shorter and everything under it 12pt higher.
  * A text line that has to move below a shape is moved down in steps of its line height, as
    Publisher does; a table in the text can still land a point or two away from where
    Publisher puts it.
  * Text that doesn't fit its frame is left out as in Publisher: a line fits when the top of
    its line plus a single line's height is inside the text area (measured with
    `tools/linefit.js` + `tools/linefit-vs-publisher.py`: as many lines as Publisher in 364 of
    366 boxes of the samples), and shows whole or not at all (the lines that fit may reach past
    the frame's edge with their letters); centred and bottom-aligned frames align only the lines
    they show. In frames with columns, with a table or picture in the text, or with centred
    text flowing round shapes, lines are still cut off at the frame's edge; turned shapes keep
    the looser rule from before (their text areas aren't always Publisher's).
    `tools/showntext.js` + `tools/showntext-vs-publisher.py` (`tools/showntext.ps1` runs both)
    compare, box by box, the letters OpenPub shows with the letters Publisher's frame shows.
  * A word that doesn't fit the line beside a shape moves down until it fits whole, as in
    Publisher (rows of underscores to write on: Cymru textbook p52), and a word wider than a
    whole line is broken on whole lines only (p6). Not in frames with columns.
  * A frame whose top lies under another shape, with no room for its first line a whole step
    further down, starts that line straight under the shape (Cymru p27).
  * Paragraphs take what they don't set themselves (space before and after, font, size) from
    their own text style where they name one, otherwise from the first style.
  * Spaces set in a larger size than the words on their line don't make the line taller, as
    in Publisher (Year 7 booklet p18, Worksheet 5 p2).
  * Differences left in the samples: a line after a bordered text box sits 25pt higher than in
    Publisher (Year 7 booklet p12), and an empty line under a table 3pt higher (p10) - neither
    follows from stepping whole lines or from the box's edge.
  * Fonts Publisher uses but this computer doesn't have are drawn with Calibri, so their
    lines can break differently (in the samples: Aharoni, which Office keeps in its own
    folder, and Gecko, Techno, Architects Daughter). Installed fonts whose name ends in a
    weight (Gill Sans Ultra Bold, Rockwell Extra Bold) are found by that name.
  * Some tables that Publisher shows with white cells (no fill stored for them in the file)
    are see-through in OpenPub; what tells Publisher to fill them isn't known yet.
  * Table rows are as tall as Publisher makes them: a row that has to grow for its text is its
    text, the cell's margins and half its top and bottom borders (the whole border at the
    table's top and bottom edge) - all 342 rows of the samples within 0.3pt
    (`tools/rowheights.js` + `tools/rowheights-vs-publisher.py`). Where the text sits in its row
    (`tools/celltext.py`, on the pictures check.py makes) agrees to about half a point on most
    tables; on one (Cymru textbook p43: bold Comic Sans, 2.25pt borders, no cell margins)
    Publisher's text is a point higher, for a reason not found.
  * Not drawn as in Publisher, and counted for each file (File > Info, `--survey`): double shadows, and slanted ones on anything but WordArt, are drawn as a plain
    offset shadow (the stretched and slanted shadows of Publisher's WordArt gallery are drawn
    since 0.3.63: the copy of the letters is put through the four numbers Publisher stores,
    about its fixed point; format 6); a bevel on WordArt, a line or a 3-D object isn't drawn; 3-D effects are drawn on shapes, pictures and text
    boxes since 0.3.99 (`tools/makeprobe30.vbs`) and on lines since 0.4.0
    (`tools/makeprobe31.vbs`; Publisher's own drawing leaves a gap or a clipped corner at the
    start of a 3-D line, which OpenPub doesn't copy, and it won't make a table or an arc 3-D). A
    corner view turned further by hand can be 2-3 points out, and in the Word document to edit
    the words turn with their box; objects from other
    programs (an Excel chart) are shown as their picture; links to a file aren't kept (links
    to web and e-mail addresses are, and links to pages of the publication).
    System colours (Windows' own "window text" and the like) come out black.
  * Text turned on its side in a text box or shape (0.3.60, Publisher's "text direction") is
    drawn turned, as in Publisher (`tools/makeprobe10.ps1`, page 3), and can be typed in. Such
    text doesn't make way for other objects, *Fit the box to its text* leaves the box alone,
    and in the Word document that looks the same it is placed by Word, not line by line. Text
    Box > *Turn text* turns it (0.3.79), and Table > *Turn text* the words of a cell (0.4.20).
  * A picture made lighter, darker or stronger in Publisher (0.3.60) - a watermark, most often -
    is drawn with Publisher's own arithmetic, fitted to the colours in its picture of
    `tools/makeprobe10.ps1`'s page 4 (every colour value v becomes c v + (1 - c) / 2 +
    (1 + c) b for contrast c and brightness b), and is the same setting in Word. Picture tools
    > Reset puts the picture back as it was stored. "Greyscale" and "black and white" set in
    Publisher are not applied: Publisher's own exported picture shows such pictures in colour
    (the Year 7 booklet's photos), so they are left as stored. Saved as format 5.
  * Kinds of underline (0.3.57, measured with `tools/makeprobe10.ps1`): double, thick, dotted,
    dashed and wavy underlines are drawn as such, with what CSS has. Dot-dash underlines are
    drawn dashed and dot-dot-dash dotted; a double wavy line is drawn as one wavy line;
    "words only" underlines the spaces between the words too. The Word export gives each its
    exact kind. There is no button for them: the kind is kept, and stays while the text is
    edited. A publication that has one is saved as format 4.
  * Tab leaders (0.3.57): the leader's characters are set on a grid counted from the left of
    the text box, so the dots of its lines stand under each other; Publisher's grid is the
    page's, so the dots can stand up to one dot to the side of Publisher's. Only the dot, dash
    and line leaders could be made in Publisher to measure; another character is used as it is.
    Dates and times that Publisher keeps up to date
    are read as dates that update (0.3.74).
* Drop-down lists are drawn by OpenPub in its own page (0.3.48), not by Windows: with the
  window lying across two screens set to different sizes of text (125% and 100%), the web view
  opened Windows' lists 512 pixels to the left of any box on the part over the other screen.
  The lists work as before (click, arrow keys, a letter, Enter, Esc, Space / F4 / Alt+Down to
  open). The small tips that appear when the pointer rests on a button are still drawn by the
  web view; whether they are misplaced the same way couldn't be measured.
* Spelling is checked by the web view with Windows' own languages: OpenPub can't add a
  dictionary. Whether Welsh words are checked (rather than just left alone) depends on Welsh
  being among the account's preferred languages in Windows with its typing features installed;
  that has not been tried on a school PC. The Language list has eleven languages; text in
  another language read from a `.pub` keeps its mark and shows as "Another language".
* Pictures can be made black and white, lighter, darker, see-through or a watermark. They
  can be recoloured (0.3.90) in one colour from dark to white; Publisher's light variations and
  two-level "black and white" aren't there. Pages are saved as pictures at 150 dots per inch.
* Copying between windows is checked with stand-ins for the clipboard (the tests must not
  change what the person at the computer has copied): `tools/cliptest.js` and
  `tools/cliptest2.js` run the program's side for real, in two windows, but not Windows'
  clipboard itself. A copy made in one window is kept in `%LOCALAPPDATA%\OpenPub\clipboard`
  (the newest only, thrown away after a day), so that its pictures can reach the other
  window; it can be pasted while nothing else has been copied since.
* Pasting: in linked text boxes and on the master page pasted text comes as plain text.
  Pictures in what is pasted are left out, and a table becomes lines with tabs between the
  cells. With only a cursor in the text (nothing selected), bold, a colour or another look goes on the
  word the cursor is in, or else on what is typed next, as in Publisher (0.3.87; the whole box
  before that); a link needs words selected.
* Editing: text in linked text boxes and on the master page is still undone a whole visit at
  a time (it shows on several pages, which change together). The margins that Align and Space
  evenly use are the page's own (Page Design > *Margins*, 0.3.79). When a shape that text flows around is
  moved in a document saved by Publisher, the text follows Publisher's saved list of what it
  flows around (shapes added in OpenPub always count). Editing a text box removes any optional
  hyphens the author put in it (OpenPub hyphenates by itself). Copying a linked text box gives a
  box of its own holding the text the original shows; deleting the page with the first box of a
  linked story empties the rest of the story (Undo brings it back).
* Word document of pages as pictures (0.3.54): every page is a picture (200 dots per inch; a
  PNG, or a JPG where that is much smaller), so it looks the same in Word, in Google Docs and
  on a phone - measured in Word, each page is within 1 pt of OpenPub's own
  (`python tools/docx-vs-openpub.py --pictures`). Its words can't be changed or searched; each
  picture carries its page's words as its description, for screen readers. A page larger than
  Word allows (22 inches) is made smaller in proportion.
* Word export, measured against OpenPub's own page (`python tools/docx-vs-openpub.py`: OpenPub
  exports each publication as a PDF and as a Word document, Word turns the document into a PDF,
  and the two are compared word by word, by where each word's first letter is drawn). Of the
  22,879 words of the 12 sample publications and OpenPub's own designs, within 1.5 pt of where
  OpenPub has them:
  * **Word document (looks the same)**, 0.3.55 (`--same`): 98.8%, none further off; the 1.2% not
    found are words the comparison can't read alike in the two PDFs (text in a turned box, which
    is in its place to the eye; outlined text, which OpenPub's PDF holds twice) and WordArt.
    Eight of the eleven that have words are at 99.8% or 100%, the 30-page booklet with its
    tables among them; the Welsh textbook, with the turned box, is at 98.3%.
  * **Word document (to edit)**: 56% since 0.3.56 (35% before). Three things did that,
    each kept because the figure rose: Word is told to stand in Calibri, as OpenPub does, for a
    font the computer hasn't got (a font's "alternate name"; Worksheets 5, 7 and 8 went from
    8% to about 70%); kerning is on, as OpenPub kerns (from 14 pt up since 0.3.89); and the frame's top margin and the space
    between paragraphs allow for Word standing a line's text lower in the line than Publisher
    does (the leading and ascent Windows gives the font, against the font's own ascent and
    most of its line gap: 1 pt for 12 pt Arial - the article went from 12% to 99%). What is
    left is lines that break elsewhere, mostly in the Welsh textbook: Word's hyphenation and
    its handling of text beside shapes are its own.
  * **Word document (pages as pictures)** (`--pictures`): each page within 1 pt.

  Every document opens in Word without repair. (The first figures given for the export to
  edit, in 0.3.48 - "2% in place, text 3 to 6 pt low in every text box" - were wrong: they
  compared the boxes the two PDFs give each letter's *font*, which differ between OpenPub's PDF
  and Word's for the same font in the same place.) Run it before and after any change to an
  export (`--save NAME`, then `--against NAME`).
* How the Word document that looks the same is made: the pages are laid out as for printing and
  every line is measured (`web/app.js` flowLines: its words, where each starts, how wide it is,
  its baseline); each line becomes a paragraph of one line in a frame with no outline over its
  shape (`core/src/docx.rs` exact_text). Word's rules were measured with `tools/wordprobe.py`:
  with "exactly" line spacing it puts the baseline 80% of the way down the line whatever the
  font, so a line height and a space before each line put every baseline where it was; a
  table's cell starts its text inside its left and top borders by their full width. Each word is
  set as wide as OpenPub drew it (OpenPub kerns, Word doesn't) and each space as wide as takes
  the next word to its place, which also spreads a justified line as it was spread. What that
  costs: the words can be corrected in Word, but a line doesn't re-flow into the next when words
  are added, lists aren't Word's lists, and words in a font that isn't installed are written in
  the font they were drawn in (Calibri). WordArt, and a shape filled with a pattern, go in as
  a picture of themselves (0.3.56: Word's own WordArt is flatter, and it has no such patterns);
  a WordArt's words are the picture's description. Left to the ordinary export, object by
  object: text on its side, and text carried on from another box with a picture in its lines. On a
  computer without the publication's fonts Word draws other letters in the same places. Not
  tried: Word for the web, Google Docs and phones, which place floating text boxes their own
  way - "pages as pictures" is the export for those. `--convert --to docx` makes the document
  to edit.
* Word export: Word lays text out itself, so line breaks can differ from Publisher's; wrapping
  around shapes is approximated per paragraph, on one side of a shape (Word can't make text in a
  text box flow round another object). Links on objects are clickable in exported PDFs.
* The `.opub` format has a number (`format` in `document.json`, 1 since 0.3.47; `OPUB_FORMAT`
  in `core/src/model.rs`), raised when a change means an older OpenPub would draw a publication
  wrongly or lose part of it. A publication with a higher number than this OpenPub knows opens
  with a warning, and Save asks for a new name, offering one, so the original isn't saved over.
  A publication is written with the lowest number that holds what is in it: 2 with highlighting
  or links on words (so also a Publisher file that has such links, once saved as `.opub`), 3
  with a see-through picture, 4 with a kind of underline other than a single line, 5 with a
  picture made lighter, darker or stronger in Publisher, 6 with a stretched or slanted shadow,
  7 with the page number left off the first page, 8 with a hidden object, 9
  with page numbers in another style or from another number, or a date that updates.
  OpenPub 0.3.46 and older can't give that warning: they open such a file and drop what they
  don't know when saving.
* Saving back to `.pub` is not supported.

## Contributing

Issues and pull requests are welcome. A `.pub` file that renders wrongly is the most useful bug
report - only attach files you are allowed to share. Before sending a change to the renderer,
run `python tools/check.py all` on your samples to make sure the scores don't get worse.

## Licence

MIT - see [LICENSE](LICENSE). Anyone may use, copy, change and redistribute OpenPub, including
commercially. Third-party parts are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

OpenPub is an independent project, not made or endorsed by Microsoft. Microsoft Publisher,
Word and Windows are trademarks of Microsoft Corporation.
