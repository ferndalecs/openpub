' Twenty-eighth Publisher test publication: every curved WordArt style (rings, arches, circles,
' buttons and the "pour" ones) in a wide, a square and a tall box, with one line and with three,
' and soft edges and reflections (0.3.97).
' Run: cscript //nologo tools\makeprobe28.vbs <picture> <out folder>
Option Explicit
Dim app, d, fso, src, out, s, i, k, x, y, n
Set fso = CreateObject("Scripting.FileSystemObject")
src = fso.GetAbsolutePathName(WScript.Arguments(0))
out = fso.GetAbsolutePathName(WScript.Arguments(1))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
d.Pages.Add 5, 1
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
Sub Art(page, kind, words, x, y, w, h)
  On Error Resume Next
  Dim a
  Set a = d.Pages(page).Shapes.AddTextEffect(0, words, "Arial", 36, 0, 0, x, y) : Told "add " & kind
  a.TextEffect.PresetShape = kind : Told "kind " & kind
  a.LockAspectRatio = 0
  a.Width = w : a.Height = h : a.Left = x : a.Top = y
  a.Fill.Solid : a.Fill.ForeColor.RGB = 0 : a.Line.Visible = 0
  a.Name = "p" & page & "k" & kind
  Told "size " & kind
  WScript.Echo page & " kind " & kind & " type " & a.TextEffect.PresetShape & " at " & a.Left & "," & a.Top & " " & a.Width & "x" & a.Height & " adj " & a.Adjustments.Count & " " & a.Adjustments(1) & " " & a.Adjustments(2)
  Err.Clear
End Sub
' (msoTextEffectShape: 7 ring inside, 8 outside, 9 arch up curve, 10 arch down, 11 circle, 12 button,
' 13 arch up pour, 14 arch down pour, 15 circle pour, 16 button pour)
For k = 7 To 16
  i = k - 7
  x = 50 + (i Mod 3) * 170 : y = 50 + (i \ 3) * 180
  Art 1, k, "Hillside School", x, y, 150, 150
  Art 2, k, "One line" & vbLf & "Second line" & vbLf & "Three", x, y, 150, 150
  x = 50 + (i Mod 2) * 260 : y = 50 + (i \ 2) * 135
  Art 3, k, "Hillside School", x, y, 230, 100
Next
' page 4: soft edges, page 5: reflections, on a picture, a shape and a round shape
For i = 1 To 6
  x = 50 + ((i - 1) Mod 2) * 260 : y = 50 + ((i - 1) \ 2) * 160
  Set s = d.Pages(4).Shapes.AddShape(1, x, y, 100, 120) : s.Fill.ForeColor.RGB = &H803010 : s.Line.Visible = 0
  s.SoftEdge.Type = i : Told "soft " & i
  WScript.Echo "soft " & i & " type " & s.SoftEdge.Type & " radius " & s.SoftEdge.Radius : Err.Clear
  Set s = d.Pages(4).Shapes.AddPicture(src, 0, -1, x + 120, y, 120, 120) : s.SoftEdge.Type = i : Told "soft picture " & i
Next
Set s = d.Pages(4).Shapes.AddShape(9, 50, 540, 200, 120) : s.Fill.ForeColor.RGB = &H803010 : s.Line.Weight = 6 : s.Line.ForeColor.RGB = &H20C0F0 : s.SoftEdge.Radius = 12 : Told "soft round"
For i = 1 To 9
  x = 50 + ((i - 1) Mod 3) * 170 : y = 50 + ((i - 1) \ 3) * 230
  Set s = d.Pages(5).Shapes.AddShape(1, x, y, 60, 90) : s.Fill.ForeColor.RGB = &H803010 : s.Line.Visible = 0
  s.Reflection.Type = i : Told "reflection " & i
  WScript.Echo "reflection " & i & " type " & s.Reflection.Type & " blur " & s.Reflection.Blur & " offset " & s.Reflection.Offset & " size " & s.Reflection.Size & " tr " & s.Reflection.Transparency : Err.Clear
  Set s = d.Pages(5).Shapes.AddPicture(src, 0, -1, x + 70, y, 80, 90) : s.Reflection.Type = i : Told "reflection picture " & i
Next
' page 6: glow, which nothing has told of so far
For i = 1 To 3
  Set s = d.Pages(6).Shapes.AddShape(1, 60 + (i - 1) * 170, 80, 100, 80) : s.Fill.ForeColor.RGB = &H803010 : s.Line.Visible = 0
  s.Glow.Radius = 6 * i : Told "glow" : s.Glow.Color.RGB = &H20C0F0 : Told "glow colour" : s.Glow.Transparency = 0.4 : Told "glow see-through"
Next
d.SaveAs out & "\probe-curves.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-curves.pdf" : Told "pdf"
d.Close
app.Quit
WScript.Echo "done"
