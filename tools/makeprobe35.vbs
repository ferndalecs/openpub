' Thirty-fifth Publisher test publication (0.4.15): how lists count when every line stores the
' number its list starts at.   cscript //nologo tools\makeprobe35.vbs <folder>
Option Explicit
Dim app, d, folder, p, box
folder = CreateObject("Scripting.FileSystemObject").GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument
Set p = d.Pages(1)
Function List(x, y, word, starts)
  Dim k, s, b
  s = ""
  For k = 0 To UBound(starts)
    s = s & word & " " & (k + 1)
    If k < UBound(starts) Then s = s & vbCr
  Next
  Set b = p.Shapes.AddTextbox(1, x, y, 220, 170)
  b.TextFrame.TextRange.Text = s
  b.TextFrame.TextRange.Font.Size = 14
  b.TextFrame.TextRange.ParagraphFormat.SetListType 0
  For k = 0 To UBound(starts)
    If starts(k) > 1 Then b.TextFrame.TextRange.Paragraphs(k + 1).ParagraphFormat.ListNumberStart = starts(k)
    If starts(k) = 0 Then b.TextFrame.TextRange.Paragraphs(k + 1).ParagraphFormat.SetListType 24
  Next
  Set List = b
End Function
On Error Resume Next
List 50, 50, "back", Array(1, 1, 7, 7, 1, 1)
List 300, 50, "gap", Array(3, 3, 0, 3, 3)
List 50, 240, "one", Array(1, 1, 1, 7, 1, 1)
' one line further in, and back again
Set box = List(300, 240, "deep", Array(1, 1, 1, 1, 1))
box.TextFrame.TextRange.Paragraphs(3).ParagraphFormat.LeftIndent = 60
' another kind in between
Set box = List(50, 430, "kind", Array(1, 1, 1, 1, 1))
box.TextFrame.TextRange.Paragraphs(3).ParagraphFormat.SetListType 4
If Err.Number Then WScript.Echo Err.Description : Err.Clear
' set back to 1 by hand
Set box = List(300, 430, "again", Array(1, 1, 7, 7, 1, 1))
box.TextFrame.TextRange.Paragraphs(5).ParagraphFormat.ListNumberStart = 1
' an ordinary line and an empty one in between
Set box = p.Shapes.AddTextbox(1, 50, 610, 220, 170)
box.TextFrame.TextRange.Text = "mid 1" & vbCr & "mid 2" & vbCr & "words" & vbCr & "mid 4" & vbCr & vbCr & "mid 6"
box.TextFrame.TextRange.Paragraphs(1).ParagraphFormat.SetListType 0
box.TextFrame.TextRange.Paragraphs(2).ParagraphFormat.SetListType 0
box.TextFrame.TextRange.Paragraphs(4).ParagraphFormat.SetListType 0
box.TextFrame.TextRange.Paragraphs(6).ParagraphFormat.SetListType 0
d.SaveAs folder & "\probe-starts.pub"
d.ExportAsFixedFormat 2, folder & "\probe-starts.pdf"
If Err.Number Then WScript.Echo "save: " & Err.Description : Err.Clear
d.Close
app.Quit
