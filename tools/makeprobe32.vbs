' Thirty-second Publisher test publication: cells with diagonals and every kind of fill, and
' pictures cropped to shapes (0.4.1).
' Run: cscript //nologo tools\makeprobe32.vbs <out folder> <a picture file>
Option Explicit
Dim app, d, fso, out, pic, s, t, i, k, kinds
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
pic = fso.GetAbsolutePathName(WScript.Arguments(1))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
Set s = d.Pages(1).Shapes.AddTable(4, 4, 50, 50, 400, 200)
Set t = s.Table
' row 1: diagonals: none, down, up, down with a thick red line
For i = 1 To 4
  t.Rows(1).Cells(i).TextRange.Text = "d" & (i - 1)
  t.Rows(1).Cells(i).Diagonal = Array(0, 2, 1, 2)(i - 1) : Told "diagonal " & i
  WScript.Echo "cell " & i & " diagonal " & t.Rows(1).Cells(i).Diagonal
Next
t.Rows(1).Cells(4).BorderDiagonal.Weight = 3 : Told "weight"
t.Rows(1).Cells(4).BorderDiagonal.Color.RGB = &H0000FF : Told "colour"
t.Rows(1).Cells(3).BorderDiagonal.Weight = 2 : t.Rows(1).Cells(3).BorderDiagonal.Color.RGB = &H008000 : Told "up"
' row 2: fills: gradient, pattern, texture, picture
t.Rows(2).Cells(1).Fill.TwoColorGradient 1, 1 : Told "gradient"
t.Rows(2).Cells(1).Fill.ForeColor.RGB = &H0080FF : t.Rows(2).Cells(1).Fill.BackColor.RGB = &HFFFFFF
t.Rows(2).Cells(2).Fill.Patterned 22 : Told "pattern"
t.Rows(2).Cells(2).Fill.ForeColor.RGB = &H008000
t.Rows(2).Cells(3).Fill.PresetTextured 5 : Told "texture"
t.Rows(2).Cells(4).Fill.UserPicture pic : Told "picture"
' row 3: a sideways gradient, a preset one, a see-through colour, a see-through picture
t.Rows(3).Cells(1).Fill.TwoColorGradient 2, 1 : Told "gradient 2"
t.Rows(3).Cells(1).Fill.ForeColor.RGB = &H800000
t.Rows(3).Cells(2).Fill.PresetGradient 1, 1, 6 : Told "preset"
t.Rows(3).Cells(3).Fill.ForeColor.RGB = &H0000FF : t.Rows(3).Cells(3).Fill.Transparency = 0.6 : Told "see-through"
t.Rows(3).Cells(4).Fill.UserPicture pic : t.Rows(3).Cells(4).Fill.Transparency = 0.6 : Told "see-through picture"
' row 4: two cells joined, with a diagonal and a picture
t.Rows(4).Cells(1).Merge t.Rows(4).Cells(2) : Told "merge"
t.Rows(4).Cells(1).Fill.UserPicture pic
t.Rows(4).Cells(1).Diagonal = 1 : Told "diagonal merged"
t.Rows(4).Cells(1).BorderDiagonal.Weight = 2 : t.Rows(4).Cells(1).BorderDiagonal.Color.RGB = &HFF0000
' pictures cut to shapes, one of them turned, one with a border, one flipped
kinds = Array(9, 10, 92, 12, 5, 8, 21, 33, 54, 61)
For i = 0 To 9
  Set s = d.Pages(1).Shapes.AddPicture(pic, 0, -1, 50 + (i Mod 5) * 100, 300 + (i \ 5) * 90, 90, 70)
  s.AutoShapeType = kinds(i) : Told "shape " & kinds(i)
  If i = 3 Then s.Rotation = 20
  If i = 4 Then s.Line.Visible = -1 : s.Line.Weight = 3 : s.Line.ForeColor.RGB = &H0000FF
  If i = 8 Then s.Flip 0
Next
Told "end"
d.SaveAs fso.BuildPath(out, "probe-cells.pub")
Told "save"
d.ExportAsFixedFormat 2, fso.BuildPath(out, "probe-cells.pdf")
Told "pdf"
d.Close
app.Quit
