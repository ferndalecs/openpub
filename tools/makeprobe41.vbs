' Forty-first Publisher test publication: drop caps again (0.4.21): a title box like a worksheet's, the
' last lines of justified words, exact line spacing, and boxes whose last words don't fit.
' Run: cscript //nologo tools\makeprobe41.vbs <out folder>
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
 "Summer Fair 2027:/Cracker Races|1|28|3|0|1|2|143|1|0", "Summer Fair 2027:/Cracker Races|1|28|3|0|1|2|170|1|0", _
 "Summer Fair 2027:/Cracker Races|1|28|3|2|1|2|170|1|0", "Summer Fair 2027:/Cracker Races|1|28|2|0|1|2|143|1|0", _
 "Once#|3|12|3|0|1|1|120|0|0", "Tall@|3|12|3|0|1|1|120|0|0", "Tall#|3|12|3|0|1|1|120|0|0", "Once@|0|12|3|0|1|1|120|0|0", _
 "Tall@|0|12|3|0|1|1|120|0|8", "Tall@|0|12|3|0|1|1|120|0|11", "Tall@|0|28|3|0|1|1|140|0|14.28", "Tall@|0|28|3|0|1|1|140|0|24", _
 "Tall@|0|28|2|0|1|1|140|0|32", "Tall@|0|20|4|0|1|1|140|0|12", "First/Tall@|0|28|3|0|1|2|140|0|14.28", "Tall@|1|12|3|0|1|1|120|0|0", _
 "One/Two/Three/Four/Five|0|20|0|0|0|0|80|1|0", "One/Two/Three/Four/Five|0|20|0|0|0|0|80|2|0", _
 "One/Tall@|0|20|3|0|1|2|90|1|0", "One/Tall@|0|20|3|0|1|2|90|2|0", "Tall@|0|20|4|0|1|1|90|1|0", "One/Two/Tall|0|20|2|0|1|3|90|1|0")
For i = 0 To UBound(a)
  w = Split(a(i), "|")
  Set s = d.Pages(1 + i \ 8).Shapes.AddTextbox(1, 40 + 265 * (i Mod 2), 45 + 185 * ((i Mod 8) \ 2), 250, CDbl(w(7)))
  s.Line.Visible = True : s.Line.Weight = 0.5 : Told "line"
  Set r = s.TextFrame.TextRange
  r.Text = Replace(Replace(Replace(w(0), "@", lt), "#", sh), "/", vbCr)
  r.Font.Name = "Calibri" : r.Font.Size = CDbl(w(2)) : Told "words"
  r.ParagraphFormat.Alignment = CLng(w(1)) : Told "align " & i
  s.TextFrame.VerticalTextAlignment = CLng(w(8)) : Told "valign"
  If w(9) <> "0" Then r.ParagraphFormat.LineSpacingRule = 4 : r.ParagraphFormat.LineSpacing = CDbl(w(9)) : Told "spacing"
  If w(6) <> "0" Then r.Paragraphs(CLng(w(6))).DropCap.ApplyCustomDropCap CLng(w(4)), CLng(w(3)), CLng(w(5)) : Told "drop " & i
Next
d.SaveAs out & "\probe-dropmore.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-dropmore.pdf" : Told "pdf"
d.Close
app.Quit
