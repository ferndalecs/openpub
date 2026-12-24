' Thirty-third Publisher test publication: the finer looks (0.4.2). Raised and lowered letters,
' bold set again on bold text, tab dots, glows, bevels, blends, arrowheads, compound and dashed
' lines, print (CMYK) colours, and tables with fills, rules and text at each height.
' Run: cscript //nologo tools\makeprobe33.vbs <out folder>
Option Explicit
Dim app, d, fso, out, s, t, i, j, k, r, p, c
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
d.Pages.Add 4, 1
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
Function Box(pg, txt, x, y, w, h)
  Set Box = d.Pages(pg).Shapes.AddTextbox(1, x, y, w, h)
  Box.TextFrame.TextRange.Text = txt
  Box.TextFrame.TextRange.Font.Name = "Arial"
End Function
' page 1: letters
k = 0
For Each i In Array(10, 14, 24, 48)
  For j = 0 To 1
    Set s = Box(1, "Hx2x H", 40 + j * 250, 40 + k, 240, i * 1.6 + 10)
    If j = 1 Then s.TextFrame.TextRange.Font.Name = "Georgia"
    s.TextFrame.TextRange.Font.Size = i
    s.TextFrame.TextRange.Characters(3, 1).Font.SuperScript = -1 : Told "super"
    s.TextFrame.TextRange.Characters(4, 1).Font.SubScript = -1 : Told "sub"
  Next
  k = k + i * 1.6 + 16
Next
' a style that is bold, with bold set again on some words
Set t = d.TextStyles.Add("Probe Bold") : Told "style"
t.Font.Name = "Arial" : t.Font.Size = 14 : t.Font.Bold = -1 : Told "style font"
Set s = Box(1, "All of this style is bold, middle words again", 40, 260, 400, 30)
s.TextFrame.TextRange.ParagraphFormat.TextStyle = "Probe Bold" : Told "apply"
s.TextFrame.TextRange.Characters(13, 5).Font.Bold = -1 : Told "bold again"
s.TextFrame.TextRange.Characters(28, 6).Font.Bold = 0 : Told "not bold"
WScript.Echo "bold: " & s.TextFrame.TextRange.Characters(2, 1).Font.Bold & " " & s.TextFrame.TextRange.Characters(14, 1).Font.Bold & " " & s.TextFrame.TextRange.Characters(29, 1).Font.Bold
Set s = Box(1, "One" & vbTab & "12" & vbCr & "Another line" & vbTab & "345" & vbCr & "Price" & vbTab & "12.50", 40, 310, 400, 80)
s.TextFrame.TextRange.Font.Size = 12
For i = 1 To 3
  s.TextFrame.TextRange.Paragraphs(i, 1).ParagraphFormat.Tabs.Add 300, Array(0, 2, 2, 3)(i), Array(0, 1, 1, 1)(i) : Told "tab"
Next
' page 2: glows, bevels, blends
k = 0
For Each i In Array(4, 11, 18, 30)
  Set s = d.Pages(2).Shapes.AddShape(Array(1, 9, 5, 92)(k), 60 + k * 130, 50, 80, 60)
  s.Fill.ForeColor.RGB = &HC07000 : s.Line.Visible = 0
  s.Glow.Color.RGB = &H0080FF : s.Glow.Radius = i : s.Glow.Transparency = Array(0, 0.6, 0.4, 0.3)(k) : Told "glow"
  k = k + 1
Next
For i = 0 To 11
  Set s = d.Pages(2).Shapes.AddShape(1, 50 + (i Mod 6) * 88, 160 + (i \ 6) * 80, 70, 60)
  s.Fill.ForeColor.RGB = &HC07000 : s.Line.Visible = 0
  s.ThreeD.BevelTopType = i + 2 : Told "bevel " & (i + 2)
  s.ThreeD.BevelTopInset = 12 : s.ThreeD.BevelTopDepth = 12 : Told "bevel size"
Next
For i = 0 To 3
  Set s = d.Pages(2).Shapes.AddShape(Array(9, 5, 1, 1)(i), 50 + i * 130, 330, 90, 70)
  s.Fill.ForeColor.RGB = Array(&H50B000, &H50B000, &HFFFFFF, &H202020)(i) : s.Line.Visible = 0
  s.ThreeD.BevelTopType = 3 : s.ThreeD.BevelTopInset = Array(6, 12, 12, 12)(i) : s.ThreeD.BevelTopDepth = Array(6, 6, 12, 12)(i)
Next
For i = 0 To 3
  Set s = d.Pages(2).Shapes.AddShape(1, 50, 420 + i * 40, 500, 30)
  s.Line.Visible = 0
  s.Fill.TwoColorGradient 2, 1
  s.Fill.ForeColor.RGB = Array(&H0000FF, &H000000, &HFF0000, &H00C0FF)(i)
  s.Fill.BackColor.RGB = Array(&H00FFFF, &HFFFFFF, &H0000FF, &H2B2B9B)(i) : Told "blend"
Next
Set s = d.Pages(2).Shapes.AddTextEffect(0, "Glow", "Arial Black", 40, -1, 0, 60, 600) : Told "wordart"
s.Glow.Color.RGB = &H0080FF : s.Glow.Radius = 11 : s.Glow.Transparency = 0.6 : Told "wordart glow"
Set s = Box(2, "Words in a box with a glow", 300, 610, 200, 40)
s.Glow.Color.RGB = &H0080FF : s.Glow.Radius = 11 : s.Glow.Transparency = 0.6
' page 3: lines
For i = 2 To 6
  For j = 0 To 2
    Set s = d.Pages(3).Shapes.AddLine(60 + j * 170, 40 + (i - 2) * 30, 180 + j * 170, 40 + (i - 2) * 30)
    s.Line.Weight = Array(1, 3, 6)(j) : s.Line.EndArrowheadStyle = i : s.Line.BeginArrowheadStyle = i : Told "arrow"
  Next
Next
For i = 2 To 5
  Set s = d.Pages(3).Shapes.AddShape(1, 50 + (i - 2) * 130, 210, 100, 60)
  s.Line.Weight = 12 : s.Line.Style = i : s.Fill.Visible = 0 : Told "compound"
  Set s = d.Pages(3).Shapes.AddLine(50 + (i - 2) * 130, 300, 150 + (i - 2) * 130, 300)
  s.Line.Weight = 12 : s.Line.Style = i
  Set s = d.Pages(3).Shapes.AddLine(150 + (i - 2) * 130, 330, 50 + (i - 2) * 130, 330)
  s.Line.Weight = 12 : s.Line.Style = i
  Set s = d.Pages(3).Shapes.AddLine(100 + (i - 2) * 130, 350, 100 + (i - 2) * 130, 420)
  s.Line.Weight = 12 : s.Line.Style = i
Next
For i = 1 To 12
  Set s = d.Pages(3).Shapes.AddShape(1, 50 + ((i - 1) Mod 4) * 130, 440 + ((i - 1) \ 4) * 80, 110, 60)
  s.Line.Weight = 2 : s.Line.DashStyle = i : s.Fill.Visible = 0 : Told "dash " & i
Next
' page 4: print colours, and the colour each one is on the screen
k = 0
For Each c In Array("100,0,0,0", "0,100,0,0", "0,0,100,0", "0,0,0,100", "100,100,0,0", "0,100,100,0", "100,0,100,0", "50,0,0,0", "0,50,0,0", "0,0,50,0", "0,0,0,50", "100,70,0,30", "20,80,40,10", "60,40,40,100", "0,35,85,0", "75,5,100,25")
  p = Split(c, ",")
  Set s = d.Pages(4).Shapes.AddShape(1, 40 + (k Mod 4) * 130, 40 + (k \ 4) * 70, 110, 55)
  s.Line.Visible = 0
  s.Fill.ForeColor.CMYK.SetCMYK CInt(p(0) * 2.55), CInt(p(1) * 2.55), CInt(p(2) * 2.55), CInt(p(3) * 2.55) : Told "cmyk"
  WScript.Echo "cmyk " & c & " = " & Right("000000" & Hex(s.Fill.ForeColor.RGB), 6) & " (bgr)"
  k = k + 1
Next
' page 5: tables
For k = 0 To 1
  Set s = d.Pages(5).Shapes.AddTable(4, 4, 50, 50 + k * 220, 480, 180)
  Set t = s.Table
  For i = 1 To 4
    For j = 1 To 4
      Set c = t.Rows(i).Cells(j)
      c.TextRange.Text = "Cell " & i & j : c.TextRange.Font.Name = "Arial" : c.TextRange.Font.Size = 10
      c.VerticalTextAlignment = i - 1 : If i = 4 Then c.VerticalTextAlignment = 1
      Told "valign"
      If i < 3 Then c.Fill.ForeColor.RGB = Array(0, &H8B4513, &HE0C0A0)(i)
      If k = 1 Then
        For Each p In Array(c.BorderTop, c.BorderLeft, c.BorderRight, c.BorderBottom)
          p.Weight = Array(0, 0.5, 1, 2)(i Mod 4) : p.Color.RGB = &HFFFFFF
          If i > 2 Then p.Color.RGB = &H0000FF
        Next
        Told "border"
      End If
    Next
  Next
Next
d.SaveAs fso.BuildPath(out, "probe-finer.pub") : Told "save"
d.ExportAsFixedFormat 2, fso.BuildPath(out, "probe-finer.pdf") : Told "pdf"
For i = 2 To 4
  d.Pages(i).SaveAsPicture fso.BuildPath(out, "probe-finer-" & i & ".png") : Told "picture"
Next
d.Close
app.Quit
