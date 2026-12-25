' Thirty-fourth Publisher test publication (0.4.15): numbered lists that start again, bullets of
' their own size, and exact indents.   cscript //nologo tools\makeprobe34.vbs <folder>
Option Explicit
Dim app, d, folder, p, box, i, t
folder = CreateObject("Scripting.FileSystemObject").GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument
Set p = d.Pages(1)
Function Lines(n, word)
  Dim k, s
  s = ""
  For k = 1 To n
    s = s & word & " " & k
    If k < n Then s = s & vbCr
  Next
  Lines = s
End Function
Function Box1(x, y, w, h, s)
  Set Box1 = p.Shapes.AddTextbox(1, x, y, w, h)
  Box1.TextFrame.TextRange.Text = s
  Box1.TextFrame.TextRange.Font.Size = 14
End Function
On Error Resume Next
' 1: six numbered lines, the fourth starting again at 1
Set box = Box1(50, 50, 220, 160, Lines(6, "one"))
box.TextFrame.TextRange.ParagraphFormat.SetListType 0
For i = 1 To 6
  WScript.Echo "a" & i & " start " & box.TextFrame.TextRange.Paragraphs(i).ParagraphFormat.ListNumberStart
Next
box.TextFrame.TextRange.Paragraphs(4).ParagraphFormat.ListNumberStart = 1
If Err.Number Then WScript.Echo "start: " & Err.Description : Err.Clear
' 2: six, untouched
Set box = Box1(300, 50, 220, 160, Lines(6, "two"))
box.TextFrame.TextRange.ParagraphFormat.SetListType 0
' 3: six, the fourth starting at 7
Set box = Box1(50, 230, 220, 160, Lines(6, "three"))
box.TextFrame.TextRange.ParagraphFormat.SetListType 0
box.TextFrame.TextRange.Paragraphs(4).ParagraphFormat.ListNumberStart = 7
' 4: bullets of other sizes
Set box = Box1(300, 230, 220, 160, Lines(5, "four"))
box.TextFrame.TextRange.ParagraphFormat.SetListType 23, ChrW(8226)
If Err.Number Then WScript.Echo "bullet: " & Err.Description : Err.Clear
For i = 2 To 5
  box.TextFrame.TextRange.Paragraphs(i).ParagraphFormat.ListBulletFontSize = Array(0, 0, 8, 20, 28, 14)(i)
  If Err.Number Then WScript.Echo "size " & i & ": " & Err.Description : Err.Clear
Next
' 5: a wide and a narrow list indent; 6: two restarts, three lists
Set box = Box1(50, 410, 220, 160, Lines(4, "five"))
box.TextFrame.TextRange.ParagraphFormat.SetListType 23, ChrW(8226)
box.TextFrame.TextRange.Paragraphs(2).ParagraphFormat.ListIndent = 12
box.TextFrame.TextRange.Paragraphs(3).ParagraphFormat.ListIndent = 60
Set box = Box1(300, 410, 220, 200, Lines(6, "six"))
box.TextFrame.TextRange.ParagraphFormat.SetListType 0
box.TextFrame.TextRange.Paragraphs(3).ParagraphFormat.ListNumberStart = 1
box.TextFrame.TextRange.Paragraphs(5).ParagraphFormat.ListNumberStart = 1
For i = 1 To 6
  WScript.Echo "f" & i & " start " & box.TextFrame.TextRange.Paragraphs(i).ParagraphFormat.ListNumberStart
Next
' 7: numbers, an ordinary line between, numbers again
Set box = Box1(50, 620, 220, 160, Lines(5, "seven"))
box.TextFrame.TextRange.ParagraphFormat.SetListType 0
box.TextFrame.TextRange.Paragraphs(3).ParagraphFormat.SetListType 24
If Err.Number Then WScript.Echo "none: " & Err.Description : Err.Clear
d.SaveAs folder & "\probe-lists4.pub"
d.ExportAsFixedFormat 2, folder & "\probe-lists4.pdf"
If Err.Number Then WScript.Echo "save: " & Err.Description : Err.Clear
d.Close
app.Quit
