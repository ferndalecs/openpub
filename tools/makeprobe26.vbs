' Twenty-sixth Publisher test publication: sections with page numbers of their own (0.3.94).
' Eight pages: 1-2 i ii (from 1), 3-5 1 2 3 (from 1), 6 goes on from the one before, 7-8 A from 5.
' Run: cscript //nologo tools\makeprobe26.vbs <probe-headers.pub> <out folder>
Option Explicit
Dim app, d, fso, f, s, i
Set fso = CreateObject("Scripting.FileSystemObject")
f = fso.GetAbsolutePathName(WScript.Arguments(1)) & "\probe-sections.pub"
fso.CopyFile fso.GetAbsolutePathName(WScript.Arguments(0)), f, True
Set app = CreateObject("Publisher.Application")
Set d = app.Open(f, False, False)
On Error Resume Next
Sub Oops(what) : If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
Do While d.Pages.Count < 8 : d.Pages.Add 1, d.Pages.Count : If Err.Number <> 0 Then Oops "add" : Exit Do
Loop
For Each i In Array(3, 6, 7) : d.Sections.Add i : Oops "section " & i : Next
Set s = d.Sections(1) : s.PageNumberFormat = 2 : Oops "f1"
Set s = d.Sections(2) : s.ContinueNumbersFromPreviousSection = False : s.PageNumberFormat = 0 : s.PageNumberStart = 1 : Oops "s2"
Set s = d.Sections(3) : s.ContinueNumbersFromPreviousSection = True : Oops "s3"
Set s = d.Sections(4) : s.ContinueNumbersFromPreviousSection = False : s.PageNumberFormat = 3 : s.PageNumberStart = 5 : Oops "s4"
s.ShowHeaderFooterOnFirstPage = False : Oops "s4 first page"
For i = 1 To d.Sections.Count
  Set s = d.Sections(i) : WScript.Echo "section " & i & " from page index " & s.StartPageIndex & " format " & s.PageNumberFormat & " start " & s.PageNumberStart & " continue " & s.ContinueNumbersFromPreviousSection & " first " & s.ShowHeaderFooterOnFirstPage : Oops "tell"
Next
For i = 1 To d.Pages.Count : WScript.Echo "page " & i & " number " & d.Pages(i).PageNumber & " id " & d.Pages(i).PageID : Oops "page" : Next
d.Save : Oops "save"
d.ExportAsFixedFormat 2, fso.GetAbsolutePathName(WScript.Arguments(1)) & "\probe-sections.pdf" : Oops "pdf"
d.Close : app.Quit
