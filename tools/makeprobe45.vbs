' Forty-fifth Publisher test publication: pictures that fill shapes, table cells and the page, of
' other proportions than what they fill. Run with 32-bit or 64-bit cscript:
'   cscript //nologo tools\makeprobe45.vbs samples\probe
' (needs samples\probe\pics\wide.png, tall.png and square.png: ten by ten squares of colour, red
' growing to the right and green downwards)
Option Explicit
Dim app, d, p, s, t, i, j, fso, out, pics, names, x, y, c
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
names = Array("wide.png", "tall.png", "square.png")
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
Set p = d.Pages(1)
For i = 0 To 2
  pics = out & "\pics\" & names(i)
  For j = 0 To 3
    x = 40 + j * 130: y = 40 + i * 120
    Set s = p.Shapes.AddShape(1, x, y, Array(120, 60, 100, 100)(j), Array(60, 100, 100, 60)(j))
    s.Line.Visible = 0
    s.Fill.UserPicture pics
    If j = 3 Then s.Rotation = 90
  Next
Next
Set t = p.Shapes.AddTable(2, 3, 40, 420, 360, 160)
t.Table.Rows(1).Height = 100
t.Table.Rows(2).Height = 40
For j = 1 To 3
  For i = 1 To 2
    t.Table.Rows(i).Cells(j).Fill.UserPicture out & "\pics\" & names(j - 1)
  Next
Next
' an oval, a star and a flipped shape
Set s = p.Shapes.AddShape(9, 40, 620, 120, 60): s.Line.Visible = 0: s.Fill.UserPicture out & "\pics\square.png"
Set s = p.Shapes.AddShape(1, 180, 620, 120, 60): s.Line.Visible = 0: s.Fill.UserPicture out & "\pics\square.png": s.Flip 0
Set s = p.Shapes.AddShape(1, 320, 620, 100, 100): s.Line.Visible = 0: s.Fill.UserPicture out & "\pics\wide.png": s.Rotation = 30
If fso.FileExists(out & "\probe-picfill.pub") Then fso.DeleteFile out & "\probe-picfill.pub"
d.SaveAs out & "\probe-picfill.pub"
d.ExportAsFixedFormat 2, out & "\probe-picfill.pdf"
d.Close
app.Quit
WScript.Echo "done"
