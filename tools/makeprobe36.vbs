' Thirty-sixth Publisher test publication: shadows on words (0.4.3), in the colours, sizes,
' blurs and offsets that text can have.
' Run: cscript //nologo tools\makeprobe36.vbs <out folder>
Option Explicit
Dim app, d, fso, out, s, i, f
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
For i = 0 To 7
  Set s = d.Pages(1).Shapes.AddTextbox(1, 40, 30 + i * 70, 400, 60)
  s.TextFrame.TextRange.Text = "Shadow on this line " & i
  Set f = s.TextFrame.TextRange.Font
  f.Name = "Arial" : f.Size = Array(28, 28, 28, 28, 28, 14, 40, 28)(i)
  If i = 0 Then
    f.Shadow = -1 : Told "plain shadow"
  Else
    f.TextShadow.Visible = -1 : Told "visible"
    f.TextShadow.ForeColor.RGB = Array(0, &H0, &H808080, &H0000FF, &H0, &H0, &H0, &H0)(i) : Told "colour"
    f.TextShadow.Transparency = Array(0, 0.6, 0, 0.5, 0.3, 0.6, 0.6, 0.6)(i) : Told "transparency"
    f.TextShadow.Blur = Array(0, 4, 0, 0, 10, 4, 4, 0)(i) : Told "blur"
    f.TextShadow.OffsetX = Array(0, 2, 3, -3, 0, 2, 2, 2)(i) : Told "x"
    f.TextShadow.OffsetY = Array(0, 2, 3, 3, 0, 2, 2, 2)(i) : Told "y"
  End If
Next
d.SaveAs out & "\probe-textshadow.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-textshadow.pdf" : Told "pdf"
d.Pages(1).SaveAsPicture out & "\probe-textshadow.png", 2 : Told "picture"
d.Close
app.Quit
