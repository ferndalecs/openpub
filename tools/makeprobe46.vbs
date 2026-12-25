' Forty-sixth Publisher test publication: gradients, textures, patterns and pictures in shapes that
' are turned and flipped: which of them turn with the shape? Run with cscript:
'   cscript //nologo tools\makeprobe46.vbs samples\probe
' (needs samples\probe\pics\wide.png, see makeprobe45.vbs)
Option Explicit
Dim app, d, p, s, i, j, fso, out
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
Set p = d.Pages(1)
For i = 0 To 5
  For j = 0 To 5
    Set s = p.Shapes.AddShape(Array(1, 1, 1, 1, 1, 33)(j), 30 + j * 92, 40 + i * 110, 80, 50)
    s.Line.Visible = 0
    s.Fill.ForeColor.RGB = RGB(200, 0, 0)
    s.Fill.BackColor.RGB = RGB(255, 230, 0)
    Select Case i
      Case 0: s.Fill.TwoColorGradient 1, 1
      Case 1: s.Fill.TwoColorGradient 2, 1
      Case 2: s.Fill.TwoColorGradient 3, 1
      Case 3: s.Fill.PresetTextured 7
      Case 4: s.Fill.Patterned 22
      Case 5: s.Fill.UserPicture out & "\pics\wide.png"
    End Select
    Select Case j
      Case 1: s.Rotation = 90
      Case 2: s.Rotation = 180
      Case 3: s.Rotation = 30
      Case 4: s.Flip 0
      Case 5: s.Rotation = 90
    End Select
  Next
Next
If fso.FileExists(out & "\probe-turnfill.pub") Then fso.DeleteFile out & "\probe-turnfill.pub"
d.SaveAs out & "\probe-turnfill.pub"
d.ExportAsFixedFormat 2, out & "\probe-turnfill.pdf"
d.Close
app.Quit
WScript.Echo "done"
