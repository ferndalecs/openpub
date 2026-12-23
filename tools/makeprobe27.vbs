' Twenty-seventh Publisher test publication: links on objects and on words to another page of the
' publication, to the first, last, next and previous page, and to a file (0.3.96).
' Run: cscript //nologo tools\makeprobe27.vbs <picture> <out folder>
Option Explicit
Dim app, d, fso, src, s, i, k, t, f
Set fso = CreateObject("Scripting.FileSystemObject")
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
src = fso.GetAbsolutePathName(WScript.Arguments(0))
On Error Resume Next
d.Pages.Add 3, 1
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
For i = 1 To 4 : WScript.Echo "page " & i & " id " & d.Pages(i).PageID : Next
' page 1: a shape for each kind; the names say what is asked for
Set s = d.Pages(1).Shapes.AddShape(1, 60, 60, 100, 50) : s.Name = "web" : s.Hyperlink.Address = "https://www.example.org/shape" : Told "web"
Set s = d.Pages(1).Shapes.AddShape(1, 200, 60, 100, 50) : s.Name = "page3" : s.Hyperlink.PageID = d.Pages(3).PageID : Told "page3"
Set s = d.Pages(1).Shapes.AddShape(9, 340, 60, 100, 50) : s.Name = "page4" : s.Hyperlink.PageID = d.Pages(4).PageID : Told "page4"
For i = 3 To 6
  Set s = d.Pages(1).Shapes.AddShape(1, 60 + (i - 3) * 120, 140, 100, 50) : s.Name = "relative" & i : s.Hyperlink.SetPageRelative i : Told "relative" & i
Next
Set s = d.Pages(1).Shapes.AddPicture(src, 0, -1, 60, 220, 120, 60) : s.Name = "picture2" : s.Hyperlink.PageID = d.Pages(2).PageID : Told "picture2"
Set s = d.Pages(1).Shapes.AddTextbox(1, 200, 220, 160, 40) : s.TextFrame.TextRange.Text = "A box that links" : s.Name = "box3" : s.Hyperlink.PageID = d.Pages(3).PageID : Told "box3"
Set s = d.Pages(1).Shapes.AddShape(1, 380, 220, 100, 50) : s.Name = "file" : s.Hyperlink.Address = "C:\Files\notes.docx" : Told "file"
' page 2: words, one box for each
For i = 3 To 6
  Set s = d.Pages(2).Shapes.AddTextbox(1, 60, 60 + (i - 3) * 50, 300, 40) : s.Name = "words" & i
  s.TextFrame.TextRange.Text = "Words kind " & i
  s.TextFrame.TextRange.Hyperlinks.Add s.TextFrame.TextRange, "", i : Told "words" & i
Next
Set s = d.Pages(2).Shapes.AddTextbox(1, 60, 300, 300, 40) : s.Name = "words-page4" : s.TextFrame.TextRange.Text = "Words to page 4"
s.TextFrame.TextRange.Hyperlinks.Add s.TextFrame.TextRange, "", 7, d.Pages(4).PageID : Told "words-page4"
Set s = d.Pages(2).Shapes.AddTextbox(1, 60, 360, 300, 40) : s.Name = "words-file" : s.TextFrame.TextRange.Text = "Words to a file"
s.TextFrame.TextRange.Hyperlinks.Add s.TextFrame.TextRange, "C:\Files\notes.docx" : Told "words-file"
' page 4 (the last): where its next page is
Set s = d.Pages(4).Shapes.AddShape(1, 60, 60, 100, 50) : s.Name = "last-next" : s.Hyperlink.SetPageRelative 5 : Told "last-next"
' page 3: a group with a linked member
Set s = d.Pages(3).Shapes.AddShape(1, 60, 60, 100, 50) : s.Name = "g1" : s.Hyperlink.PageID = d.Pages(1).PageID
Set s = d.Pages(3).Shapes.AddShape(1, 200, 60, 100, 50) : s.Name = "g2"
Set s = d.Pages(3).Shapes.Range(Array("g1", "g2")).Group() : s.Name = "group" : Told "group"
Sub Tell(p, q)
  On Error Resume Next
  Dim h : Set h = Nothing
  Set h = q.Hyperlink
  If Err.Number = 0 Then WScript.Echo "page " & p & " " & q.Name & ": kind " & h.TargetType & " page " & h.PageID & " address " & h.Address
  Err.Clear
  If q.HasTextFrame Then
    For Each h In q.TextFrame.TextRange.Hyperlinks
      WScript.Echo "page " & p & " " & q.Name & " words: kind " & h.TargetType & " page " & h.PageID & " address " & h.Address & " shown " & h.TextToDisplay
      Err.Clear
    Next
  End If
  Err.Clear
End Sub
Sub TellAll()
  On Error Resume Next
  Dim p, q
  For p = 1 To d.Pages.Count
    For Each q In d.Pages(p).Shapes : Tell p, q : Next
  Next
End Sub
f = fso.GetAbsolutePathName(WScript.Arguments(1)) & "\probe-links.pub"
d.SaveAs f : Told "save"
d.ExportAsFixedFormat 2, fso.GetAbsolutePathName(WScript.Arguments(1)) & "\probe-links.pdf" : Told "pdf"
d.Close
Set d = app.Open(f, True, False)
TellAll
d.Close
app.Quit
