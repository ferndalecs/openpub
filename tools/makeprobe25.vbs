' Twenty-fifth Publisher test publication: objects on the scratch area (the grey area beside the
' pages), some made there, some moved there from a page (0.3.92).
' Run: cscript //nologo tools\makeprobe25.vbs <picture> <out folder>
Option Explicit
Dim app, d, fso, src, s, i, W
Set fso = CreateObject("Scripting.FileSystemObject")
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
src = fso.GetAbsolutePathName(WScript.Arguments(0))
On Error Resume Next
d.Pages.Add 2, 1
W = d.Pages(1).Width
WScript.Echo "page " & W & " x " & d.Pages(1).Height
Set s = d.Pages(1).Shapes.AddTextbox(1, 60, 60, 200, 40) : s.TextFrame.TextRange.Text = "On page one" : s.Name = "on1"
Set s = d.Pages(1).Shapes.AddTextbox(1, W + 40, 100, 150, 40) : s.TextFrame.TextRange.Text = "Right of page one" : s.Name = "right1"
Set s = d.Pages(1).Shapes.AddShape(1, -160, 200, 100, 60) : s.Name = "left1"
Set s = d.Pages(1).Shapes.AddShape(1, W - 50, 400, 100, 60) : s.Name = "over1"
Set s = d.Pages(2).Shapes.AddShape(9, W + 60, 300, 90, 90) : s.Name = "right2"
Set s = d.Pages(2).Shapes.AddTextbox(1, 60, 60, 200, 40) : s.TextFrame.TextRange.Text = "On page two" : s.Name = "on2"
Set s = d.Pages(3).Shapes.AddTextbox(1, 60, 60, 200, 40) : s.TextFrame.TextRange.Text = "On page three" : s.Name = "on3"
Set s = d.ScratchArea.Shapes.AddTextbox(1, W + 40, 500, 150, 40) : s.TextFrame.TextRange.Text = "Made on the scratch area" : s.Name = "scratch"
If Err.Number <> 0 Then WScript.Echo "scratch text: " & Err.Description : Err.Clear
Set s = d.ScratchArea.Shapes.AddPicture(src, 0, -1, -200, 500, 120, 60) : s.Name = "scratchpic"
If Err.Number <> 0 Then WScript.Echo "scratch pic: " & Err.Description : Err.Clear
Sub Tell(when_)
  Dim p, q
  For p = 1 To d.Pages.Count
    For Each q In d.Pages(p).Shapes : WScript.Echo when_ & " page " & p & ": " & q.Name & " " & Round(q.Left) & "," & Round(q.Top) : Next
  Next
  For Each q In d.ScratchArea.Shapes : WScript.Echo when_ & " scratch: " & q.Name & " " & Round(q.Left) & "," & Round(q.Top) : Next
  If Err.Number <> 0 Then WScript.Echo "list: " & Err.Description : Err.Clear
End Sub
Tell "before"
Dim f : f = fso.GetAbsolutePathName(WScript.Arguments(1)) & "\probe-scratch.pub"
d.SaveAs f
d.ExportAsFixedFormat 2, fso.GetAbsolutePathName(WScript.Arguments(1)) & "\probe-scratch.pdf"
If Err.Number <> 0 Then WScript.Echo "save: " & Err.Description : Err.Clear
d.Close
Set d = app.Open(f, True, False)
Tell "reopened"
d.Close
app.Quit
