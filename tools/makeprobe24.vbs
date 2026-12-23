' Twenty-fourth Publisher test publication: a picture recoloured in Publisher in every way its
' automation offers (0.3.90). Run: cscript //nologo tools\makeprobe24.vbs <picture> <out folder>
Option Explicit
Dim app, d, pg, fso, src, i, s, cols, keep, ink
Set fso = CreateObject("Scripting.FileSystemObject")
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
Set pg = d.Pages(1)
src = fso.GetAbsolutePathName(WScript.Arguments(0))
cols = Array(-1, RGB(192, 0, 0), RGB(192, 0, 0), RGB(0, 102, 153), RGB(0, 102, 153), RGB(255, 200, 0), RGB(255, 200, 0), RGB(0, 0, 0))
keep = Array(0, 0, -1, 0, -1, 0, -1, 0)
On Error Resume Next
' (Recolor takes one of Publisher's colour objects: the fill of a shape kept for it)
Set ink = pg.Shapes.AddShape(1, 560, 800, 10, 10)
For i = 0 To 7
  Set s = pg.Shapes.AddPicture(src, 0, -1, 40 + 260 * (i Mod 2), 40 + 150 * (i \ 2), 240, 120)
  If Err.Number <> 0 Then WScript.Echo "add " & i & ": " & Err.Description : Err.Clear
  ink.Fill.ForeColor.RGB = CLng(Abs(cols(i)))
  If i > 0 Then s.PictureFormat.Recolor ink.Fill.ForeColor, CLng(keep(i))
  If Err.Number <> 0 Then WScript.Echo "recolor " & i & ": " & Err.Description : Err.Clear
Next
' the last one: Publisher's own greyscale / black and white / washout
Dim k
For k = 2 To 4
  Set s = pg.Shapes.AddPicture(src, 0, -1, 40 + 180 * (k - 2), 650, 160, 80)
  s.PictureFormat.ColorType = k
  If Err.Number <> 0 Then WScript.Echo "type " & k & ": " & Err.Description : Err.Clear
Next
d.SaveAs fso.GetAbsolutePathName(WScript.Arguments(1)) & "\probe-recolour.pub"
d.ExportAsFixedFormat 2, fso.GetAbsolutePathName(WScript.Arguments(1)) & "\probe-recolour.pdf"
If Err.Number <> 0 Then WScript.Echo "save: " & Err.Description
d.Close
app.Quit
