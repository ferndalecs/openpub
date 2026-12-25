' Forty-second Publisher test publication: how much room a drop cap takes at the foot of a box whose
' words stand at the bottom or in the middle (0.4.21).
' Run: cscript //nologo tools\makeprobe42.vbs <out folder>
Option Explicit
Dim app, d, fso, out, a, i, w, s, r, lt, sh
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
d.Pages.Add 2, 1
sh = " upon a time the quick brown fox jumps over the lazy dog while the band plays on and the crowd in the hall sings along with every word"
lt = sh & " of the old song that they all know and love so well from the days of long ago when the hall was new"
' words | align (0 left 1 centre 2 right 3 justify) | size | lines | up | letters | paragraph (0 none) | height | valign | exact spacing
a = Array( _
 "One/Tall|0|12|2|0|1|2|160|2|0", _
 "One/Tall|0|12|3|0|1|2|160|2|0", _
 "One/Tall|0|12|4|0|1|2|160|2|0", _
 "One/Tall|0|20|2|0|1|2|160|2|0", _
 "One/Tall|0|20|3|0|1|2|160|2|0", _
 "One/Tall|0|20|4|0|1|2|160|2|0", _
 "One/Tall|0|28|2|0|1|2|160|2|0", _
 "One/Tall|0|28|3|0|1|2|160|2|0", _
 "One/Tall|0|28|4|0|1|2|190|2|0", _
 "Tall|0|20|3|0|1|1|160|2|0", _
 "Tall|0|20|3|2|1|1|160|2|0", _
 "One/Tall|0|20|3|1|1|2|160|2|0", _
 "One/Tall@|0|12|3|0|1|2|160|2|0", _
 "One/Tall#|0|20|5|0|1|2|180|2|0", _
 "One/Tall/Three|0|20|3|0|1|2|160|2|0", _
 "One/Tall|1|20|3|0|1|2|160|1|0")
For i = 0 To UBound(a)
  w = Split(a(i), "|")
  Set s = d.Pages(1 + i \ 8).Shapes.AddTextbox(1, 40 + 265 * (i Mod 2), 30 + 195 * ((i Mod 8) \ 2), 250, CDbl(w(7)))
  s.Line.Visible = True : s.Line.Weight = 0.5 : Told "line"
  Set r = s.TextFrame.TextRange
  r.Text = Replace(Replace(Replace(w(0), "@", lt), "#", sh), "/", vbCr)
  r.Font.Name = "Calibri" : r.Font.Size = CDbl(w(2)) : Told "words"
  r.ParagraphFormat.Alignment = CLng(w(1)) : Told "align " & i
  s.TextFrame.VerticalTextAlignment = CLng(w(8)) : Told "valign"
  If w(9) <> "0" Then r.ParagraphFormat.LineSpacingRule = 4 : r.ParagraphFormat.LineSpacing = CDbl(w(9)) : Told "spacing"
  If w(6) <> "0" Then r.Paragraphs(CLng(w(6))).DropCap.ApplyCustomDropCap CLng(w(4)), CLng(w(3)), CLng(w(5)) : Told "drop " & i
Next
d.SaveAs out & "\probe-droproom.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-droproom.pdf" : Told "pdf"
d.Close
app.Quit
