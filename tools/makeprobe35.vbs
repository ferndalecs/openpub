' Thirty-fifth Publisher test publication: lettering (0.4.3). Joined letters, number styles,
' swashes, alternates, stylistic sets, guide text above words (phonetic guide) and the round
' tab leader.
' Run: cscript //nologo tools\makeprobe35.vbs <out folder>
Option Explicit
Dim app, d, fso, out, s, i, j, f, v, r, fl
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
d.Pages.Add 4, 1
On Error Resume Next
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
Function Box(pg, txt, x, y, w, h, font, size)
  Set Box = d.Pages(pg).Shapes.AddTextbox(1, x, y, w, h)
  Box.TextFrame.TextRange.Text = txt
  Box.TextFrame.TextRange.Font.Name = font
  Box.TextFrame.TextRange.Font.Size = size
End Function
' page 1: ligatures 0 to 4 in five fonts, tight and loose too
j = 0
For Each f In Array("Calibri", "Gabriola", "Constantia", "Corbel", "Palatino Linotype", "Arial")
  For i = 0 To 4
    Set s = Box(1, "affix Th first ct st tt fj", 30 + (i Mod 3) * 180, 30 + j * 120 + (i \ 3) * 48, 176, 44, f, 14)
    s.TextFrame.TextRange.Font.Ligature = i : Told "ligature " & f & i
  Next
  j = j + 1
Next
Set s = Box(1, "affix first office", 390, 78, 176, 40, "Calibri", 14)
s.TextFrame.TextRange.Font.Tracking = 120 : Told "tracking"
' page 2: number styles, swash, alternates
j = 0
For Each f In Array("Calibri", "Constantia", "Corbel", "Candara", "Georgia", "Gabriola")
  For i = 0 To 4
    Set s = Box(2, "0123456789 1111", 30 + (i Mod 3) * 180, 30 + j * 90 + (i \ 3) * 40, 176, 38, f, 14)
    s.TextFrame.TextRange.Font.NumberStyle = i : Told "number " & f & i
  Next
  j = j + 1
Next
For i = 0 To 1
  Set s = Box(2, "Quick Brown Than", 30 + i * 270, 600, 260, 44, "Gabriola", 18)
  s.TextFrame.TextRange.Font.Swash = -i : Told "swash"
  Set s = Box(2, "Quick Brown Than", 30 + i * 270, 650, 260, 44, "Gabriola", 18)
  s.TextFrame.TextRange.Font.StylisticAlternates = -i : Told "salt"
  Set s = Box(2, "Quick Brown Than", 30 + i * 270, 700, 260, 44, "Gabriola", 18)
  s.TextFrame.TextRange.Font.ContextualAlternates = -i : Told "calt"
Next
' page 3: stylistic sets 0 to 20
For i = 0 To 20
  Set s = Box(3, "Quick Than gy " & i, 30 + (i Mod 3) * 180, 30 + (i \ 3) * 60, 176, 56, "Gabriola", 18)
  s.TextFrame.TextRange.Font.StylisticSets = i : Told "set " & i
Next
For i = 0 To 5
  Set s = Box(3, "Quick Than gy agy " & i, 30 + (i Mod 3) * 180, 480 + (i \ 3) * 40, 176, 36, "Calibri", 14)
  s.TextFrame.TextRange.Font.StylisticSets = i : Told "cset " & i
Next
' page 4: guide text
For i = 0 To 5
  Set s = Box(4, "before quoin after", 30 + (i Mod 2) * 270, 30 + (i \ 2) * 60, 250, 50, "Arial", 16)
  Set r = s.TextFrame.TextRange.Characters(8, 5)
  Set fl = s.TextFrame.TextRange.Fields.AddPhoneticGuide(r, "koyn", i, 14, "Arial", 8) : Told "guide " & i
Next
For i = 0 To 3
  Set s = Box(4, "before it after", 30 + (i Mod 2) * 270, 220 + (i \ 2) * 60, 250, 50, "Arial", 16)
  Set r = s.TextFrame.TextRange.Characters(8, 2)
  Set fl = s.TextFrame.TextRange.Fields.AddPhoneticGuide(r, "a long guide", Array(1, 2, 3, 4)(i), Array(10, 14, 20, 14)(i), "Georgia", 9) : Told "wide guide " & i
Next
Set s = Box(4, "This paragraph is long enough to go over several lines so that the guide text above a word such as Eisteddfod can be seen to push its line down, or not, and the lines after it carry on as they would.", 30, 350, 250, 150, "Arial", 12)
Set r = s.TextFrame.TextRange.Characters(100, 10)
WScript.Echo "guided word: " & r.Text
Set fl = s.TextFrame.TextRange.Fields.AddPhoneticGuide(r, "eye-steth-vod", 3, 12, "Arial", 7) : Told "guide in para"
Set s = Box(4, "One" & vbTab & "12", 30, 520, 400, 30, "Arial", 12)
s.TextFrame.TextRange.ParagraphFormat.Tabs.Add 300, 2, 5 : Told "bullet leader"
Set s = Box(4, "One" & vbTab & "12", 30, 550, 400, 30, "Georgia", 18)
s.TextFrame.TextRange.ParagraphFormat.Tabs.Add 300, 2, 5 : Told "bullet leader"
d.SaveAs out & "\probe-letters.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-letters.pdf" : Told "pdf"
WScript.Echo "pages " & d.Pages.Count
d.Close
app.Quit
