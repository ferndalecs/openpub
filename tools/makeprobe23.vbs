' Twenty-third Publisher test publication: how narrow a gap beside a shape Publisher still runs
' text through, at two text sizes. Text boxes 200 pt wide without margins, each with a rectangle
' over its left part that leaves a gap of 8 to 40 pt at the right.
'   cscript //nologo tools\makeprobe23.vbs <any .pub> <folder>   -> probe-gaps.pub and .pdf
Option Explicit
Dim app, d, s, r, fso, dir, g, i, z
On Error Resume Next
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetAbsolutePathName(WScript.Arguments(1)) & "\"
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument(0, 0)
i = 0
For Each z In Array(6, 10, 20)
  For Each g In Array(8, 11, 13, 15, 17, 19, 22, 26, 30, 36)
    Set s = d.Pages(1).Shapes.AddTextbox(1, 10 + (i Mod 2) * 260, 10 + Int(i / 2) * 50, 200, 45)
    s.TextFrame.MarginLeft = 0: s.TextFrame.MarginRight = 0: s.TextFrame.MarginTop = 0: s.TextFrame.MarginBottom = 0
    s.TextFrame.TextRange.Text = "a b c d e f g h i j k l m n o p q r s t u v w x y z"
    s.TextFrame.TextRange.Font.Name = "Times New Roman"
    s.TextFrame.TextRange.Font.Size = z
    Set r = d.Pages(1).Shapes.AddShape(1, 10 + (i Mod 2) * 260 - 5, 10 + Int(i / 2) * 50 - 3, 205 - g, 30)
    r.TextWrap.Type = 1
    r.TextWrap.DistanceAuto = 0
    r.TextWrap.DistanceRight = 0: r.TextWrap.DistanceTop = 0: r.TextWrap.DistanceBottom = 0: r.TextWrap.DistanceLeft = 0
    r.Line.Visible = 0
    i = i + 1
  Next
Next
WScript.Echo "page " & d.PageSetup.PageWidth & " x " & d.PageSetup.PageHeight & " boxes " & i & " wrap " & r.TextWrap.Type & " err " & Err.Number
d.SaveAs dir & "probe-gaps.pub"
d.ExportAsFixedFormat 2, dir & "probe-gaps.pdf"
d.Close
app.Quit
