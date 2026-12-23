' Twenty-second Publisher test publication: empty picture frames (Insert > Picture placeholder), one
' plain, one with a line and a fill, one turned, beside a picture and a plain rectangle.
'   cscript //nologo tools\makeprobe22.vbs samples\Worksheet_8.pub samples\probe out\qr-page.png
Option Explicit
Dim app, d, p, s, fso, src, dir, pic
Set fso = CreateObject("Scripting.FileSystemObject")
src = fso.GetAbsolutePathName(WScript.Arguments(0)): dir = fso.GetAbsolutePathName(WScript.Arguments(1)): pic = fso.GetAbsolutePathName(WScript.Arguments(2))
fso.CopyFile src, dir & "\probe-frames.pub", True
Set app = CreateObject("Publisher.Application")
Set d = app.Open(dir & "\probe-frames.pub", False, False, 3)
On Error Resume Next
Set p = d.Pages.Add(1, 0)
If Err.Number Then WScript.Echo "page " & Err.Description: Err.Clear: Set p = d.Pages(1)
Set p = d.Pages(1)
Do While p.Shapes.Count > 0: p.Shapes(1).Delete: If Err.Number Then Err.Clear: Exit Do
Loop
Set s = p.Shapes.AddEmptyPictureFrame(72, 72, 200, 150)
If Err.Number Then WScript.Echo "frame " & Err.Description: Err.Clear
WScript.Echo "type " & s.Type & " name " & s.Name & " empty " & s.PictureFormat.IsEmpty
If Err.Number Then WScript.Echo "read " & Err.Description: Err.Clear
Set s = p.Shapes.AddEmptyPictureFrame(320, 72, 150, 150)
s.Line.Visible = True: s.Line.Weight = 3: s.Line.ForeColor.RGB = RGB(200, 0, 0)
s.Fill.Visible = True: s.Fill.ForeColor.RGB = RGB(255, 240, 200)
If Err.Number Then WScript.Echo "look " & Err.Description: Err.Clear
Set s = p.Shapes.AddEmptyPictureFrame(72, 300, 200, 100)
s.Rotation = 20
Set s = p.Shapes.AddPicture(pic, False, True, 320, 300, 100, 140)
If Err.Number Then WScript.Echo "pic " & Err.Description: Err.Clear
Set s = p.Shapes.AddShape(1, 72, 480, 200, 100)
Dim i
For i = 1 To p.Shapes.Count: WScript.Echo i & " type " & p.Shapes(i).Type & " id " & p.Shapes(i).ID & " " & p.Shapes(i).Name: Next
d.Save
If Err.Number Then WScript.Echo "save " & Err.Description: Err.Clear
d.ExportAsFixedFormat 2, dir & "\probe-frames.pdf"
If Err.Number Then WScript.Echo "pdf " & Err.Description: Err.Clear
d.Close
app.Quit
