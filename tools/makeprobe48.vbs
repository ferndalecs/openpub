' Forty-eighth Publisher test publication: how words typed in a new shape are lined up.
'   cscript //nologo tools\makeprobe48.vbs samples\probe
Option Explicit
Dim app, d, fso, out, s, i, types
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument
types = Array(1, 9, 5, 92, 61)
For i = 0 To 4
  Set s = d.Pages(1).Shapes.AddShape(types(i), 60, 60 + i * 110, 120, 80)
  s.TextFrame.TextRange.Text = "Ab" & i
  WScript.Echo "type " & types(i) & " align " & s.TextFrame.TextRange.ParagraphFormat.Alignment & " valign " & s.TextFrame.VerticalTextAlignment & " size " & s.TextFrame.TextRange.Font.Size & " colour " & s.TextFrame.TextRange.Font.Color.RGB & " fill " & s.Fill.Visible & " " & s.Fill.ForeColor.RGB & " margins " & s.TextFrame.MarginLeft & " " & s.TextFrame.MarginTop
Next
Set s = d.Pages(1).Shapes.AddTextbox(1, 300, 60, 120, 80)
s.TextFrame.TextRange.Text = "Box"
WScript.Echo "textbox align " & s.TextFrame.TextRange.ParagraphFormat.Alignment & " valign " & s.TextFrame.VerticalTextAlignment
d.SaveAs out & "\probe-shapewords.pub"
d.ExportAsFixedFormat 2, out & "\probe-shapewords.pdf"
d.Close
app.Quit
