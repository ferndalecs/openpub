' Thirtieth Publisher test publication: 3-D effects on ordinary shapes (0.3.99).
' Page 1: Publisher's twenty ready-made 3-D styles on a rectangle; 2: the same on an ellipse, a star
' and a text box; 3: depths and turns; 4: a picture, bevels and materials.
' Run: cscript //nologo tools\makeprobe30.vbs <picture> <out folder>
Option Explicit
Dim app, d, fso, src, out, i, s, x, y, kinds
Set fso = CreateObject("Scripting.FileSystemObject")
src = fso.GetAbsolutePathName(WScript.Arguments(0))
out = fso.GetAbsolutePathName(WScript.Arguments(1))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
d.Pages.Add 3, 1
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
Function Box(page, kind, x, y, w, h)
  On Error Resume Next
  Dim s
  Set s = d.Pages(page).Shapes.AddShape(kind, x, y, w, h)
  s.Fill.Solid : s.Fill.ForeColor.RGB = &HD08030 : s.Line.Weight = 1 : s.Line.ForeColor.RGB = 0
  Told "shape"
  Set Box = s
End Function
Sub Tell(name, s)
  On Error Resume Next
  WScript.Echo name & ": preset " & s.ThreeD.PresetThreeDFormat & " depth " & s.ThreeD.Depth & " dir " & s.ThreeD.PresetExtrusionDirection & " persp " & s.ThreeD.Perspective & " rx " & s.ThreeD.RotationX & " ry " & s.ThreeD.RotationY & " light " & s.ThreeD.PresetLightingDirection & "/" & s.ThreeD.PresetLightingSoftness & " mat " & s.ThreeD.PresetMaterial & " visible " & s.ThreeD.Visible
  Err.Clear
End Sub
For i = 1 To 20
  x = 60 + ((i - 1) Mod 4) * 130 : y = 70 + ((i - 1) \ 4) * 140
  Set s = Box(1, 1, x, y, 70, 60)
  s.ThreeD.SetThreeDFormat i : Told "3-D style " & i
  Tell "style " & i, s
Next
kinds = Array(9, 92, 5) ' ellipse, five-pointed star, rounded rectangle
For i = 0 To 2
  Set s = Box(2, kinds(i), 60 + i * 170, 70, 100, 90) : s.ThreeD.SetThreeDFormat 1 : Told "kind"
  Set s = Box(2, kinds(i), 60 + i * 170, 230, 100, 90) : s.ThreeD.SetThreeDFormat 12 : Told "kind"
  Set s = Box(2, kinds(i), 60 + i * 170, 390, 100, 90) : s.Line.Visible = 0 : s.ThreeD.SetThreeDFormat 3 : Told "kind"
Next
Set s = d.Pages(2).Shapes.AddTextbox(1, 60, 560, 160, 70) : s.TextFrame.TextRange.Text = "Words in a box" : s.TextFrame.TextRange.Font.Size = 20
s.Fill.Solid : s.Fill.ForeColor.RGB = &HA0E0FF : s.ThreeD.SetThreeDFormat 1 : Told "text box" : Tell "text box", s
Set s = d.Pages(2).Shapes.AddTextbox(1, 300, 560, 160, 70) : s.TextFrame.TextRange.Text = "No fill" : s.TextFrame.TextRange.Font.Size = 20
s.ThreeD.SetThreeDFormat 1 : Told "bare text box"
For i = 0 To 3
  Set s = Box(3, 1, 60 + i * 130, 70, 70, 60) : s.ThreeD.SetThreeDFormat 1 : s.ThreeD.Depth = Array(8, 18, 72, 144)(i) : Told "depth"
  Set s = Box(3, 1, 60 + i * 130, 230, 70, 60) : s.ThreeD.SetThreeDFormat 1 : s.ThreeD.SetExtrusionDirection Array(1, 3, 7, 9)(i) : Told "direction"
  Set s = Box(3, 1, 60 + i * 130, 390, 70, 60) : s.ThreeD.SetThreeDFormat 11 : s.ThreeD.RotationX = Array(0, 20, 0, 30)(i) : s.ThreeD.RotationY = Array(30, 0, -30, 40)(i) : Told "turn" : Tell "turn " & i, s
  Set s = Box(3, 1, 60 + i * 130, 550, 70, 60) : s.ThreeD.SetThreeDFormat 1 : s.ThreeD.ExtrusionColorType = 2 : s.ThreeD.ExtrusionColor.RGB = &H2020E0 : s.Rotation = Array(0, 30, 90, 0)(i) : Told "side colour"
  If i = 3 Then s.Fill.ForeColor.RGB = &HFFFFFF
Next
Set s = d.Pages(4).Shapes.AddPicture(src, 0, -1, 60, 70, 120, 100) : s.ThreeD.SetThreeDFormat 1 : Told "picture" : Tell "picture", s
Set s = Box(4, 1, 300, 70, 120, 90) : s.ThreeD.BevelTopType = 3 : Told "bevel" : Tell "bevel", s
For i = 1 To 4
  Set s = Box(4, 1, 60 + (i - 1) * 130, 240, 70, 60) : s.ThreeD.SetThreeDFormat 1 : s.ThreeD.PresetMaterial = i : Told "material " & i
  Set s = Box(4, 1, 60 + (i - 1) * 130, 380, 70, 60) : s.ThreeD.SetThreeDFormat 1 : s.ThreeD.PresetLightingDirection = Array(1, 3, 5, 9)(i - 1) : Told "light " & i
Next
d.SaveAs out & "\probe-solid.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-solid.pdf" : Told "pdf"
d.Close
app.Quit
WScript.Echo "done"
