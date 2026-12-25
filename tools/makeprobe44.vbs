' Forty-fourth Publisher test publication: drop caps beside a picture that has words on both sides,
' standing letters under a bar, words too long for the room beside a letter, and what
' "Grow Text Box to Fit" does with columns (0.4.21).
' Run: cscript //nologo tools\makeprobe44.vbs <out folder>
Option Explicit
Dim app, d, fso, out, a, i, w, s, r, lt, lw, b, x, y, k
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
lt = "Once upon a time the quick brown fox jumps over the lazy dog while the band plays on and the crowd in the hall sings along with every word of the old song that they all know and love so well from the days of long ago when the hall was new and the town was small."
lw = "Oh Bryngwynmawrddu a Llanfairpwllgwyn are two of the names in the old song that they all know and love so well from the days of long ago when the hall was new."
' align | lines | up | paragraph | text | block x, y, w, h (in the box)
a = Array("0|3|0|1|0|22|0|80|60", "0|3|0|1|0|45|0|80|60", "0|3|0|1|0|72|0|80|60", "0|3|0|1|0|115|0|60|60", _
 "0|3|2|1|0|-10|-10|270|60", "0|3|2|1|0|150|0|100|60", "0|3|0|1|1|100|0|150|90", "0|3|0|2|2|110|10|50|70")
For i = 0 To UBound(a)
  w = Split(a(i), "|")
  x = 40 + 265 * (i Mod 2) : y = 45 + 185 * (i \ 2)
  Set s = d.Pages(1).Shapes.AddTextbox(1, x, y, 250, 170)
  s.Line.Visible = True : s.Line.Weight = 0.5 : Told "line"
  Set r = s.TextFrame.TextRange
  If w(4) = "2" Then r.Text = "A heading" & vbCr & lt
  If w(4) = "1" Then r.Text = lw
  If w(4) = "0" Then r.Text = lt
  s.TextFrame.AutomaticHyphenation = False
  r.Font.Name = "Calibri" : r.Font.Size = 12 : r.ParagraphFormat.Alignment = CLng(w(0)) : Told "words"
  If w(4) = "2" Then r.Paragraphs(1).ParagraphFormat.Alignment = 1
  r.Paragraphs(CLng(w(3))).DropCap.ApplyCustomDropCap CLng(w(2)), CLng(w(1)), 1 : Told "drop " & i
  Set s = d.Pages(1).Shapes.AddShape(1, x + CDbl(w(5)), y + CDbl(w(6)), CDbl(w(7)), CDbl(w(8)))
  s.Fill.ForeColor.RGB = RGB(200, 220, 255) : s.TextWrap.Type = 1 : Told "wrap"
Next
d.Pages.Add 1, 1 : Told "page"
For i = 0 To 1
  Set s = d.Pages(2).Shapes.AddTextbox(1, 40, 60 + 300 * i, 300, 60)
  s.Line.Visible = True : s.TextFrame.Columns = 2 : Told "columns"
  Set r = s.TextFrame.TextRange : r.Text = lt & " " & lt : r.Font.Name = "Calibri" : r.Font.Size = 12
  For k = 1 To 3 + i * 0
    If i = 0 Then s.TextFrame.AutoFitText = k : Told "fit " & k : WScript.Echo "columns fit " & k & " height " & s.Height & " size " & r.Font.Size
  Next
Next
d.SaveAs out & "\probe-drophole.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-drophole.pdf" : Told "pdf"
d.Close
app.Quit
