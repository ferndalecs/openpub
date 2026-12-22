' Twenty-first Publisher test publication: text that keeps fitting its box (AutoFitText).
'   cscript //nologo tools\makeprobe21.vbs samples\Worksheet_8.pub samples\probe
Option Explicit
Dim fso, app, d, p, s, i, dir, lt, sh
Set fso = CreateObject("Scripting.FileSystemObject")
Set app = CreateObject("Publisher.Application")
dir = fso.GetAbsolutePathName(WScript.Arguments(1))
On Error Resume Next
Sub Oops(what)
  If Err.Number Then WScript.Echo what & ": " & Err.Description: Err.Clear
End Sub
lt = "Once upon a time the quick brown fox jumps over the lazy dog while the band plays on and the crowd in the hall sings along with every single word of the old song that they all know and love. "
sh = "Sports Day on Friday"
fso.CopyFile WScript.Arguments(0), dir & "\probe-fit.pub", True
Set d = app.Open(dir & "\probe-fit.pub", False, False, 3)
Set p = d.Pages(1)
For i = p.Shapes.Count To 1 Step -1: p.Shapes(i).Delete: Next: Err.Clear
Function Box(x, y, w, h, t, sz, fit)
  Set Box = p.Shapes.AddTextbox(1, x, y, w, h)
  Box.TextFrame.TextRange.Text = t
  Box.TextFrame.TextRange.Font.Name = "Arial"
  Box.TextFrame.TextRange.Font.Size = sz
  Box.TextFrame.AutoFitText = fit
  Oops "fit " & fit
End Function
Set s = Box(40, 40, 240, 90, lt & lt, 14, 0)
Set s = Box(310, 40, 240, 90, lt & lt, 14, 1)
Set s = Box(40, 150, 240, 90, lt & lt, 14, 2)
Set s = Box(310, 150, 240, 60, lt & lt, 14, 3)
Set s = Box(40, 260, 240, 90, sh, 14, 1)
Set s = Box(310, 260, 240, 90, sh, 14, 2)
Set s = Box(40, 370, 240, 110, "Big heading" & vbCr & lt, 12, 1)
s.TextFrame.TextRange.Paragraphs(1).Font.Size = 30
Set s = Box(310, 370, 240, 110, "Big heading" & vbCr & lt, 12, 2)
s.TextFrame.TextRange.Paragraphs(1).Font.Size = 30
Set s = Box(40, 500, 240, 80, "Big heading" & vbCr & lt & lt, 12, 1)
s.TextFrame.TextRange.Paragraphs(1).Font.Size = 30
s.TextFrame.TextRange.ParagraphFormat.SpaceAfter = 6
Set s = Box(310, 500, 240, 60, lt & lt & lt & lt & lt & lt, 12, 1)
Set s = Box(40, 600, 240, 150, lt, 20, 2)
s.TextFrame.TextRange.ParagraphFormat.LineSpacingRule = 4
s.TextFrame.TextRange.ParagraphFormat.LineSpacing = 30
Set s = Box(310, 600, 240, 150, lt & vbCr & lt & vbCr & lt, 20, 1)
Oops "boxes"
d.Save
For i = 1 To p.Shapes.Count
  Set s = p.Shapes(i)
  WScript.Echo i & " fit " & s.TextFrame.AutoFitText & " size " & s.TextFrame.TextRange.Font.Size & " first " & s.TextFrame.TextRange.Paragraphs(1).Font.Size & " last " & s.TextFrame.TextRange.Paragraphs(s.TextFrame.TextRange.ParagraphsCount).Font.Size & " h " & s.Height & " over " & s.TextFrame.Overflowing
  Oops "echo " & i
Next
d.ExportAsFixedFormat 2, fso.GetAbsolutePathName("out\p3") & "\probe-fit.pdf"
d.Close
app.Quit
