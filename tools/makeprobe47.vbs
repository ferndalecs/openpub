' Forty-seventh Publisher test publication: how far a fill reaches past its shape (with outlines of
' several widths), and fills in turned WordArt and turned groups. Run with cscript:
'   cscript //nologo tools\makeprobe47.vbs samples\probe
' (needs samples\probe\pics\wide.png, see makeprobe45.vbs)
Option Explicit
Dim app, d, p, s, i, j, fso, out, g, a, b
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
Set p = d.Pages(1)
For i = 0 To 3
  Set s = p.Shapes.AddShape(1, 40 + i * 130, 40, 100, 100)
  If i = 0 Then s.Line.Visible = 0 Else s.Line.Weight = Array(0, 1, 6, 12)(i)
  s.Fill.UserPicture out & "\pics\wide.png"
Next
' WordArt with a gradient, turned
For i = 0 To 3
  Set s = p.Shapes.AddTextEffect(0, "HEAD", "Arial Black", 36, 0, 0, 40 + i * 130, 200)
  s.Width = 110: s.Height = 40
  s.Line.Visible = 0
  s.Fill.ForeColor.RGB = RGB(200, 0, 0): s.Fill.BackColor.RGB = RGB(255, 230, 0)
  s.Fill.TwoColorGradient 1, 1
  If i = 1 Then s.Rotation = 90
  If i = 2 Then s.Rotation = 180
  If i = 3 Then s.Flip 1
Next
' groups, turned as one
For i = 0 To 3
  Set a = p.Shapes.AddShape(1, 40 + i * 130, 320, 50, 40): a.Line.Visible = 0
  a.Fill.ForeColor.RGB = RGB(200, 0, 0): a.Fill.BackColor.RGB = RGB(255, 230, 0): a.Fill.TwoColorGradient 1, 1
  Set b = p.Shapes.AddShape(1, 95 + i * 130, 320, 25, 40): b.Line.Visible = 0
  b.Fill.UserPicture out & "\pics\wide.png"
  Set g = p.Shapes.Range(Array(a.Name, b.Name)).Group
  If i = 1 Then g.Rotation = 90
  If i = 2 Then g.Rotation = 180
  If i = 3 Then g.Flip 1
Next
' a wide gradient to measure, and one in a table
Set s = p.Shapes.AddShape(1, 40, 440, 400, 60): s.Line.Visible = 0
s.Fill.ForeColor.RGB = RGB(255, 0, 0): s.Fill.BackColor.RGB = RGB(0, 0, 255): s.Fill.TwoColorGradient 2, 1
Set s = p.Shapes.AddTable(1, 2, 40, 520, 200, 60)
s.Table.Rows(1).Height = 60
s.Table.Rows(1).Cells(1).Fill.ForeColor.RGB = RGB(200, 0, 0): s.Table.Rows(1).Cells(1).Fill.BackColor.RGB = RGB(255, 230, 0)
s.Table.Rows(1).Cells(1).Fill.TwoColorGradient 1, 1
If fso.FileExists(out & "\probe-fillbox.pub") Then fso.DeleteFile out & "\probe-fillbox.pub"
d.SaveAs out & "\probe-fillbox.pub"
d.ExportAsFixedFormat 2, out & "\probe-fillbox.pdf"
d.Close
app.Quit
WScript.Echo "done"
