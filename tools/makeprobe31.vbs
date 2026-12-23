' Thirty-first Publisher test publication: 3-D effects on lines, open curves and tables (0.4.0).
' Page 1: straight lines, by style, weight and direction; 2: dashes, arrowheads, elbows, curves,
' arcs and open freeforms; 3: tables (words only, lines, filled cells, both).
' Run: cscript //nologo tools\makeprobe31.vbs <out folder>
Option Explicit
Dim app, d, fso, out, i, j, s, t, f, st
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
d.Pages.Add 2, 1
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
Function Ln(page, x1, y1, x2, y2, w, style)
  On Error Resume Next
  Dim s
  Set s = d.Pages(page).Shapes.AddLine(x1, y1, x2, y2)
  s.Line.Weight = w : s.Line.ForeColor.RGB = &HD08030
  If style > 0 Then s.ThreeD.SetThreeDFormat style
  Told "line style " & style
  Set Ln = s
End Function
Sub Tell(name, s)
  On Error Resume Next
  WScript.Echo name & ": 3-D on " & s.ThreeD.Visible & " preset " & s.ThreeD.PresetThreeDFormat & " depth " & s.ThreeD.Depth
  Err.Clear
End Sub
st = Array(0, 1, 3, 11, 13)
For i = 0 To 4
  Set s = Ln(1, 50, 60 + i * 90, 150, 60 + i * 90, 6, st(i)) : Tell "line " & st(i), s
  Set s = Ln(1, 190, 40 + i * 90, 190, 100 + i * 90, 6, st(i))
  Set s = Ln(1, 240, 40 + i * 90, 330, 100 + i * 90, 6, st(i))
  Set s = Ln(1, 460, 40 + i * 90, 370, 100 + i * 90, 1, st(i))
  Set s = Ln(1, 490, 100 + i * 90, 550, 40 + i * 90, 20, st(i))
Next
For i = 0 To 3
  Set s = Ln(1, 50 + i * 130, 560, 130 + i * 130, 600, 6, 1) : s.ThreeD.Depth = Array(8, 18, 72, 144)(i) : Told "depth"
  Set s = Ln(1, 50 + i * 130, 660, 130 + i * 130, 700, 6, 1) : s.ThreeD.ExtrusionColorType = 2 : s.ThreeD.ExtrusionColor.RGB = &H2020E0 : s.ThreeD.SetExtrusionDirection Array(1, 3, 7, 9)(i) : Told "colour"
Next
For j = 0 To 1
  Set s = Ln(2, 50 + j * 270, 50, 150 + j * 270, 90, 6, j) : s.Line.DashStyle = 4 : Told "dash"
  Set s = Ln(2, 190 + j * 270, 50, 280 + j * 270, 90, 4, j) : s.Line.EndArrowheadStyle = 2 : Told "arrow"
  For i = 1 To 3
    Set s = d.Pages(2).Shapes.AddConnector(i, 50 + j * 270 + (i - 1) * 80, 140, 110 + j * 270 + (i - 1) * 80, 200)
    s.Line.Weight = 5 : s.Line.ForeColor.RGB = &HD08030 : If j = 1 Then s.ThreeD.SetThreeDFormat 1
    Told "connector " & i
  Next
  Set s = d.Pages(2).Shapes.AddShape(25, 50 + j * 270, 250, 90, 80) ' arc
  s.Line.Weight = 5 : s.Line.ForeColor.RGB = &HD08030 : If j = 1 Then s.ThreeD.SetThreeDFormat 1
  Told "arc"
  Set f = d.Pages(2).Shapes.BuildFreeform(0, 180 + j * 270, 250)
  f.AddNodes 0, 0, 240 + j * 270, 330 : f.AddNodes 0, 0, 290 + j * 270, 260 : Set s = f.ConvertToShape
  s.Fill.Visible = 0 : s.Line.Weight = 5 : s.Line.ForeColor.RGB = &HD08030 : If j = 1 Then s.ThreeD.SetThreeDFormat 1
  Told "open freeform"
  Set f = d.Pages(2).Shapes.BuildFreeform(0, 50 + j * 270, 400)
  f.AddNodes 0, 0, 110 + j * 270, 480 : f.AddNodes 0, 0, 160 + j * 270, 410 : Set s = f.ConvertToShape
  s.Fill.Visible = -1 : s.Fill.Solid : s.Fill.ForeColor.RGB = &H40C0F0 : s.Line.Weight = 5 : s.Line.ForeColor.RGB = &HD08030 : If j = 1 Then s.ThreeD.SetThreeDFormat 1
  Told "filled open freeform"
  Set s = Ln(2, 190 + j * 270, 400, 290 + j * 270, 460, 6, j) : s.Rotation = 30 : Told "turned"
  Set s = Ln(2, 190 + j * 270, 500, 290 + j * 270, 500, 9, j) : s.Line.Style = 2 : Told "double"
Next
Function Grid(x, y, kind)
  On Error Resume Next
  Dim s, r, c, k
  Set s = d.Pages(3).Shapes.AddTable(3, 3, x, y, 200, 90) : Told "table"
  For r = 1 To 3
    For c = 1 To 3
      Set k = s.Table.Rows(r).Cells(c)
      k.TextRange.Text = Chr(64 + (r - 1) * 3 + c) & "bc" : k.TextRange.Font.Size = 12
      If kind >= 2 Then k.Fill.Visible = -1 : k.Fill.Solid : k.Fill.ForeColor.RGB = RGB(40 + 60 * r, 200 - 50 * c, 90 * c - 40)
      If kind = 1 Or kind = 3 Then
        k.BorderTop.Weight = 2 : k.BorderLeft.Weight = 2 : k.BorderBottom.Weight = 2 : k.BorderRight.Weight = 2
      End If
      Told "cell"
    Next
  Next
  Set Grid = s
End Function
For i = 0 To 3
  Set t = Grid(50, 50 + i * 170, i) : t.ThreeD.SetThreeDFormat 1 : Told "3-D 1 on table " & i : Tell "table " & i, t
  Set t = Grid(320, 50 + i * 170, i) : t.ThreeD.Visible = -1 : t.ThreeD.SetThreeDFormat 11 : t.ThreeD.Depth = 50 : Told "3-D 11 on table " & i : Tell "table b" & i, t
Next
d.SaveAs out & "\probe-solidline.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-solidline.pdf" : Told "pdf"
d.Close
app.Quit
WScript.Echo "done"
