' Has Publisher make its own ready-made designs, as .pub and .pdf, to compare OpenPub with
' (tools\designcmp.py). The files are Microsoft's designs: keep them out of the repository.
'   cscript //nologo tools\makedesigns.vbs <folder> <wizard,wizard,...> <design,design,...>
' Cards, labels and the like print several to a sheet, so their pages are saved as pictures too
' (<name>-p1.png ...). Files already made are kept; missing pictures are added.
' Wizards (PbWizard): 3 6 7 8 9 10 12 13 (calendars) 16 17 18 19 20 21 22 23.
Option Explicit
Dim app, d, w, j, fso, dir, n, i
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
On Error Resume Next
For Each w In Split(WScript.Arguments(1), ",")
  For Each j In Split(WScript.Arguments(2), ",")
    n = dir & "\w" & w & "-" & j
    Set d = Nothing: Err.Clear
    If Not fso.FileExists(n & ".pdf") Then
      Set d = app.NewDocument(CLng(w), CLng(j))
      If Not d Is Nothing Then
        d.SaveAs n & ".pub"
        d.ExportAsFixedFormat 2, n & ".pdf"
      End If
    ElseIf InStr(",3,7,10,12,19,", "," & w & ",") > 0 And Not fso.FileExists(n & "-p1.png") Then
      Set d = app.Open(n & ".pub", True, False, 3)
    End If
    If Not d Is Nothing Then
      If InStr(",3,7,10,12,19,", "," & w & ",") > 0 Then
        For i = 1 To d.Pages.Count
          d.Pages(i).SaveAsPicture n & "-p" & i & ".png", 3
        Next
      End If
      d.Close
    End If
  Next
Next
app.Quit
