' Fortieth Publisher test publication: drop caps on centred, right-aligned and justified words, on
' paragraphs of one line, after another paragraph, and in boxes too small for them (0.4.21).
' Run: cscript //nologo tools\makeprobe40.vbs <out folder>
Option Explicit
Dim app, d, fso, out, a, i, w, s, r, n, lt, pg, txt
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
d.Pages.Add 1, 1
lt = " upon a time the quick brown fox jumps over the lazy dog while the band plays on and the crowd in the hall sings along with every word"
' words | align (1 left 2 centre 3 right) | size | lines | up | letters | paragraph | height | valign | spacing
a = Array( _
 "Summer Fair 2027:/Cracker Races|2|28|3|0|1|2|110|1|1.19", "Summer Fair 2027:/Cracker Races|1|28|3|0|1|2|110|1|1.19", _
 "Summer Fair 2027:/Cracker Races|3|28|3|0|1|2|110|1|1.19", "Summer Fair 2027:/Cracker Races|2|28|3|0|1|1|110|1|1.19", _
 "Once@|2|12|3|0|1|1|110|0|1", "Once@|3|12|3|0|1|1|110|0|1", _
 "Cracker Races|2|20|2|0|1|1|110|0|1", "Cracker Races/Second line/Third line|2|16|3|0|1|1|110|0|1", _
 "Cracker Races|2|20|3|2|1|1|110|0|1", "Cracker Races|2|20|3|0|3|1|110|0|1", _
 "First/Cracker@|2|14|3|0|1|2|60|1|1", "First/Cracker Races|1|14|4|0|1|2|60|2|1")
For i = 0 To UBound(a)
  w = Split(a(i), "|")
  Set s = d.Pages(1 + i \ 8).Shapes.AddTextbox(1, 40 + 265 * (i Mod 2), 45 + 175 * ((i Mod 8) \ 2), 250, CDbl(w(7)))
  s.Line.Visible = True : s.Line.Weight = 0.5 : Told "line"
  Set r = s.TextFrame.TextRange
  txt = Replace(Replace(w(0), "@", lt), "/", vbCr)
  r.Text = txt : r.Font.Name = "Calibri" : r.Font.Size = CDbl(w(2)) : Told "words"
  r.ParagraphFormat.Alignment = CLng(w(1)) - 1 : Told "align " & i
  WScript.Echo i & " align reads " & r.ParagraphFormat.Alignment
  s.TextFrame.VerticalTextAlignment = CLng(w(8)) : Told "valign"
  If w(9) <> "1" Then r.ParagraphFormat.LineSpacingRule = 5 : r.ParagraphFormat.LineSpacing = CDbl(w(9)) * 12 : Told "spacing"
  r.Paragraphs(CLng(w(6))).DropCap.ApplyCustomDropCap CLng(w(4)), CLng(w(3)), CLng(w(5)) : Told "drop " & i
Next
d.SaveAs out & "\probe-dropalign.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-dropalign.pdf" : Told "pdf"
d.Close
app.Quit
