' Thirty-fourth Publisher test publication: glows, bevels, open arrowheads of every size, blends
' of every kind, and text heights in table cells (0.4.2).
' Run in two steps, with tools\patchglow.py between them (Publisher lets a program set how big a
' glow is, but not its colour, and doesn't draw one without):
'   cscript //nologo tools\makeprobe34.vbs <out folder> make <picture>
'   python tools\patchglow.py <out folder>\probe-glow.pub
'   cscript //nologo tools\makeprobe34.vbs <out folder> print
Option Explicit
Dim app, d, fso, out, s, t, i, j, k, c, n
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
If WScript.Arguments(1) = "print" Then
  For Each n In Array("probe-glow", "probe-finer")
    Set d = app.Open(fso.BuildPath(out, n & ".pub")) : Told "open"
    d.ExportAsFixedFormat 2, fso.BuildPath(out, n & ".pdf") : Told "pdf"
    d.Close
  Next
  app.Quit
  WScript.Quit
End If
Set d = app.NewDocument()
d.Pages.Add 2, 1
Sub Glow(s, r, tr)
  s.Glow.Radius = r : s.Glow.Transparency = tr : Told "glow"
End Sub
' page 1: glows
For i = 0 To 7
  Set s = d.Pages(1).Shapes.AddShape(Array(1, 9, 5, 92, 1, 1, 1, 1)(i), 60 + (i Mod 4) * 130, 50 + (i \ 4) * 110, 80, 60)
  s.Fill.ForeColor.RGB = &HC07000 : s.Line.Visible = 0
  If i = 5 Then s.Fill.Visible = 0 : s.Line.Visible = -1 : s.Line.Weight = 3
  If i = 6 Then s.Rotation = 30
  If i = 7 Then s.Line.Visible = -1 : s.Line.Weight = 6
  Glow s, Array(5, 11, 18, 11, 30, 11, 11, 11)(i), Array(0, 0.6, 0.4, 0.3, 0, 0, 0, 0)(i)
Next
Set s = d.Pages(1).Shapes.AddPicture(fso.GetAbsolutePathName(WScript.Arguments(2)), 0, -1, 60, 290, 120, 90) : Glow s, 11, 0
Set s = d.Pages(1).Shapes.AddTextEffect(0, "Glow", "Arial Black", 40, -1, 0, 240, 290)
s.Fill.ForeColor.RGB = &HC07000 : s.Line.Visible = 0 : Glow s, 11, 0.3
Set s = d.Pages(1).Shapes.AddTextbox(1, 60, 420, 200, 40)
s.TextFrame.TextRange.Text = "Words in a box with a glow" : Glow s, 11, 0
Set s = d.Pages(1).Shapes.AddTextbox(1, 320, 420, 200, 40)
s.TextFrame.TextRange.Text = "Words in a filled box" : s.Fill.ForeColor.RGB = &HFFFFFF : Glow s, 11, 0
Set s = d.Pages(1).Shapes.AddLine(60, 500, 260, 500) : s.Line.Weight = 4 : Glow s, 8, 0
' page 2: bevels
Sub Bevel(s, kind, w, h)
  s.ThreeD.Visible = -1 : s.ThreeD.BevelTopType = kind : s.ThreeD.BevelTopInset = w : s.ThreeD.BevelTopDepth = h : s.ThreeD.Depth = 0 : Told "bevel"
End Sub
For i = 0 To 11
  Set s = d.Pages(2).Shapes.AddShape(1, 50 + (i Mod 4) * 130, 40 + (i \ 4) * 90, 100, 70)
  s.Fill.ForeColor.RGB = &HC0C0C0 : s.Line.Visible = 0 : Bevel s, i + 2, 12, 12
Next
For i = 0 To 7
  Set s = d.Pages(2).Shapes.AddShape(Array(9, 9, 5, 1, 1, 1, 1, 92)(i), 50 + (i Mod 4) * 130, 330 + (i \ 4) * 90, 100, 70)
  s.Fill.ForeColor.RGB = Array(&HC0C0C0, &HC07000, &H50B000, &HFFFFFF, &H202020, &HC0C0C0, &HC0C0C0, &H00C0FF)(i) : s.Line.Visible = 0
  Bevel s, 3, Array(12, 6, 6, 12, 12, 6, 12, 6)(i), Array(12, 6, 6, 12, 12, 12, 6, 6)(i)
Next
Set s = d.Pages(2).Shapes.AddPicture(fso.GetAbsolutePathName(WScript.Arguments(2)), 0, -1, 50, 530, 120, 90) : Bevel s, 3, 6, 6
Set s = d.Pages(2).Shapes.AddTextbox(1, 220, 530, 200, 60)
s.TextFrame.TextRange.Text = "Words in a box with a bevel" : s.Fill.ForeColor.RGB = &HC07000 : Bevel s, 3, 6, 6
Set s = d.Pages(2).Shapes.AddTextEffect(0, "Bevel", "Arial Black", 40, -1, 0, 50, 650)
s.Fill.ForeColor.RGB = &HC07000 : s.Line.Visible = 0 : Bevel s, 3, 3, 3
' page 3: open arrowheads by length and width, on thin lines too; blends
For i = 1 To 3
  For j = 1 To 3
    Set s = d.Pages(3).Shapes.AddLine(60 + (j - 1) * 170, 40 + (i - 1) * 40, 180 + (j - 1) * 170, 40 + (i - 1) * 40)
    s.Line.Weight = 4 : s.Line.EndArrowheadStyle = 3 : s.Line.EndArrowheadLength = i : s.Line.EndArrowheadWidth = j : Told "arrow"
  Next
Next
Set s = d.Pages(3).Shapes.AddLine(60, 170, 180, 170) : s.Line.Weight = 0.5 : s.Line.EndArrowheadStyle = 3
Set s = d.Pages(3).Shapes.AddLine(230, 170, 350, 170) : s.Line.Weight = 0.5 : s.Line.EndArrowheadStyle = 2
For i = 1 To 7
  For j = 1 To 4
    Set s = d.Pages(3).Shapes.AddShape(1, 50 + (i - 1) * 72, 200 + (j - 1) * 62, 64, 54)
    s.Line.Visible = 0 : s.Fill.ForeColor.RGB = &H0000FF : s.Fill.TwoColorGradient i, j : s.Fill.BackColor.RGB = &H00FFFF : Err.Clear
  Next
Next
For i = 0 To 5
  Set s = d.Pages(3).Shapes.AddShape(1, 50 + (i Mod 3) * 170, 460 + (i \ 3) * 60, 160, 50)
  s.Line.Visible = 0 : s.Fill.PresetGradient 2, 1, Array(1, 4, 9, 13, 18, 22)(i) : Told "preset"
Next
Set s = d.Pages(3).Shapes.AddShape(1, 50, 600, 160, 50) : s.Line.Visible = 0 : s.Fill.ForeColor.RGB = &HC07000 : s.Fill.OneColorGradient 2, 1, 0.2 : Told "one"
d.SaveAs fso.BuildPath(out, "probe-glow.pub") : Told "save"
d.Close
app.Quit
