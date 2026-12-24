' Thirty-seventh Publisher test publication: web form boxes of every kind (empty, with words,
' ticked), descriptions of objects (alternative text), textures and a picture as a fill.
'   cscript //nologo tools\makeprobe37.vbs <folder for the results> <a picture>
Option Explicit
Dim app, d, p, s, dir, pic, fso, i, y
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetAbsolutePathName(WScript.Arguments(0)): pic = fso.GetAbsolutePathName(WScript.Arguments(1))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
Set p = d.Pages(1)
Sub Say(what)
  If Err.Number <> 0 Then
    WScript.Echo "no " & what & ": " & Err.Description
    Err.Clear
  Else
    WScript.Echo "ok " & what
  End If
End Sub
On Error Resume Next
' kinds: 100 check box, 101 command button, 102 multi-line, 103 list box, 104 option, 105 single-line (Publisher leaves them all out of its PDF)
Set s = p.Shapes.AddWebControl(105, 60, 60, 200, 20): s.Name = "single empty": Say "single"
Set s = p.Shapes.AddWebControl(105, 300, 60, 200, 20): s.WebTextBox.DefaultText = "Your name here": Say "single words"
Set s = p.Shapes.AddWebControl(102, 60, 100, 200, 60): Say "area"
Set s = p.Shapes.AddWebControl(102, 300, 100, 200, 60): s.WebTextBox.DefaultText = "Words in the area that go on over more than one line of it": Say "area words"
Set s = p.Shapes.AddWebControl(100, 60, 180, 20, 20): Say "check"
Set s = p.Shapes.AddWebControl(100, 120, 180, 20, 20): s.WebCheckBox.Selected = -1: Say "check ticked"
Set s = p.Shapes.AddWebControl(104, 180, 180, 20, 20): Say "option"
Set s = p.Shapes.AddWebControl(104, 240, 180, 20, 20): s.WebOptionButton.Selected = -1: Say "option on"
Set s = p.Shapes.AddWebControl(103, 60, 220, 120, 70): s.WebListBox.ListBoxItems.AddItem "Fourth", 4: Say "list"
Set s = p.Shapes.AddWebControl(103, 300, 220, 120, 70): s.WebListBox.MultiSelect = -1: Say "list many"
Set s = p.Shapes.AddWebControl(101, 60, 310, 80, 24): Say "button send"
Set s = p.Shapes.AddWebControl(101, 300, 310, 80, 24): s.WebCommandButton.ButtonText = "Clear it": Say "button words"
' descriptions
Set s = p.Shapes.AddPicture(pic, 0, -1, 60, 360, 120, 90): s.AlternativeText = "Hills with a red sun, " & ChrW(&H175) & " and " & ChrW(&H20AC): Say "alt picture"
Set s = p.Shapes.AddShape(5, 200, 360, 100, 60): s.AlternativeText = "A rounded box": Say "alt shape"
Set s = p.Shapes.AddTextbox(1, 320, 360, 120, 40): s.TextFrame.TextRange.Text = "A text box": s.AlternativeText = "Described box": Say "alt text"
' fills
y = 480
For i = 1 To 24
  Set s = p.Shapes.AddShape(1, 60 + ((i - 1) Mod 8) * 58, y + ((i - 1) \ 8) * 58, 50, 50)
  s.Fill.PresetTextured i
Next
Say "textures"
Set s = p.Shapes.AddShape(9, 60, 660, 150, 80): s.Fill.UserPicture pic: Say "picture fill"
Set s = p.Shapes.AddShape(1, 240, 660, 150, 80): s.Fill.UserTextured pic: Say "picture tiles"
d.SaveAs dir & "\probe-forms.pub"
Say "save"
d.ExportAsFixedFormat 2, dir & "\probe-forms.pdf": Say "pdf"
d.Close
Set d = app.Open(fso.GetAbsolutePathName("out\guide\webcopy.pub"), True, False)
d.ExportAsFixedFormat 2, fso.GetAbsolutePathName("out\guide\web.pdf"): Say "web pdf"
d.Close
app.Quit
