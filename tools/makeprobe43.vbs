' Forty-third Publisher test publication: drop caps in words that flow round a picture (0.4.21).
' Run: cscript //nologo tools\makeprobe43.vbs <out folder>
Option Explicit
Dim app, d, fso, out, a, i, w, s, r, lt, b, x, y
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
lt = "Once upon a time the quick brown fox jumps over the lazy dog while the band plays on and the crowd in the hall sings along with every word of the old song that they all know and love so well from the days of long ago when the hall was new and the town was small."
' align | lines | up | paragraph | valign | block x, y, w, h (in the box) | second block x, y, w, h
a = Array("0|3|0|1|0|150|60|100|50|0|0|0|0", "0|3|0|1|0|0|70|80|50|0|0|0|0", _
 "0|3|0|1|0|0|0|60|60|0|0|0|0", "0|3|0|1|0|170|0|80|60|0|0|0|0", _
 "0|3|0|2|0|150|30|100|40|0|100|60|40", "1|3|0|1|0|150|80|100|40|0|0|0|0", _
 "3|4|0|1|0|90|90|70|40|0|0|0|0", "0|2|1|1|0|150|60|100|50|0|120|60|30")
For i = 0 To UBound(a)
  w = Split(a(i), "|")
  x = 40 + 265 * (i Mod 2) : y = 45 + 185 * (i \ 2)
  Set s = d.Pages(1).Shapes.AddTextbox(1, x, y, 250, 170)
  s.Line.Visible = True : s.Line.Weight = 0.5 : Told "line"
  Set r = s.TextFrame.TextRange
  If w(3) = "2" Then r.Text = "First line of it" & vbCr & lt Else r.Text = lt
  r.Font.Name = "Calibri" : r.Font.Size = 12 : r.ParagraphFormat.Alignment = CLng(w(0)) : Told "words"
  r.Paragraphs(CLng(w(3))).DropCap.ApplyCustomDropCap CLng(w(2)), CLng(w(1)), 1 : Told "drop " & i
  For b = 0 To 1
    If CDbl(w(7 + b * 4)) > 0 Then
      Set s = d.Pages(1).Shapes.AddShape(1, x + CDbl(w(5 + b * 4)), y + CDbl(w(6 + b * 4)), CDbl(w(7 + b * 4)), CDbl(w(8 + b * 4)))
      s.Fill.ForeColor.RGB = RGB(200, 220, 255) : s.TextWrap.Type = 1 : Told "wrap"
    End If
  Next
Next
d.SaveAs out & "\probe-dropwrap.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-dropwrap.pdf" : Told "pdf"
d.Close
app.Quit
