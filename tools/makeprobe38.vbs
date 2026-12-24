' Thirty-eighth Publisher test publication: WordArt letter spacing and line alignment, WordArt
' standing upright, and which side of an object the words go (0.4.13).
'   cscript //nologo tools\makeprobe38.vbs samples\probe
Option Explicit
Dim app, d, p, s, i, dir, fso, names, t, v
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
d.Pages.Add 1, 1
Set p = d.Pages(1)
v = Array(0.8, 0.9, 1, 1.2, 1.5, 2.5)
For i = 0 To 5
  Set s = p.Shapes.AddTextEffect(0, "Spacing AVA", "Arial Black", 36, 0, 0, 40 + (i Mod 2) * 270, 40 + (i \ 2) * 70)
  s.Width = 240 : s.Height = 45
  s.TextEffect.Tracking = v(i)
  s.AlternativeText = "track " & v(i)
Next
For i = 1 To 6
  Set s = p.Shapes.AddTextEffect(0, "Wide first line" & vbCr & "ab cd" & vbCr & "one two three", "Arial", 36, 0, 0, 40 + ((i - 1) Mod 2) * 270, 270 + ((i - 1) \ 2) * 130)
  s.Width = 240 : s.Height = 110
  On Error Resume Next
  s.TextEffect.Alignment = i
  If Err.Number <> 0 Then WScript.Echo "align " & i & ": " & Err.Description : Err.Clear
  On Error GoTo 0
  s.AlternativeText = "align " & s.TextEffect.Alignment
Next
Set p = d.Pages(2)
t = ""
For i = 1 To 60 : t = t & "Words that go round the shape on one side or the other. " : Next
For i = 0 To 3
  Set s = p.Shapes.AddTextbox(1, 40, 40 + i * 175, 500, 160)
  s.TextFrame.TextRange.Text = Left(t, 1100)
  s.TextFrame.TextRange.Font.Size = 10
  Set s = p.Shapes.AddShape(1, 200, 80 + i * 175, 90, 60)
  s.TextWrap.Type = 0
  On Error Resume Next
  s.TextWrap.Type = 1
  s.TextWrap.Side = i
  If Err.Number <> 0 Then WScript.Echo "side " & i & ": " & Err.Description : Err.Clear
  On Error GoTo 0
  s.AlternativeText = "side " & s.TextWrap.Side & " type " & s.TextWrap.Type
Next
d.SaveAs dir & "\probe-waspace.pub"
d.ExportAsFixedFormat 2, dir & "\probe-waspace.pdf"
d.Close
app.Quit
