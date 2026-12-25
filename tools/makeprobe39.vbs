' Thirty-ninth Publisher test publication: words turned on their side in table cells (0.4.20).
' Run: cscript //nologo tools\makeprobe39.vbs <out folder>
Option Explicit
Dim app, d, fso, out, i, j, t, k, s, names
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
d.Pages.Add 3, 1
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
Sub Lines(k, w)
  On Error Resume Next
  k.BorderTop.Weight = w : k.BorderLeft.Weight = w : k.BorderBottom.Weight = w : k.BorderRight.Weight = w
  k.BorderTop.Color.RGB = 0 : k.BorderLeft.Color.RGB = 0 : k.BorderBottom.Color.RGB = 0 : k.BorderRight.Color.RGB = 0
End Sub
Sub Put(k, words, how, size)
  On Error Resume Next
  k.TextRange.Text = words : k.TextRange.Font.Name = "Calibri" : k.TextRange.Font.Size = size : Told "words"
  If how <> 1 Then k.CellTextOrientation = how : Told "turn " & how
End Sub
' page 1: a tick chart: turned headings, tall row; every upright place (columns) and every alignment (rows)
Set s = d.Pages(1).Shapes.AddTable(4, 6, 50, 50, 420, 330) : Told "table 1"
s.Table.Rows(1).Height = 110 : s.Table.Rows(2).Height = 90 : s.Table.Rows(3).Height = 90 : Told "heights"
For i = 1 To 4
  For j = 1 To 6
    Set k = s.Table.Rows(i).Cells(j) : Lines k, 1
    If i <= 3 Then
      Put k, Array("Name", "Monday", "Swimming club", "Football and netball", "Art", "Choir")(j - 1), 2, 12
      k.VerticalTextAlignment = (j - 1) Mod 3 : Told "valign"
      k.TextRange.ParagraphFormat.Alignment = Array(0, 1, 3, 2)(i) : Told "align"
    Else
      Put k, "Upright", 1, 12
    End If
  Next
Next
WScript.Echo "reads (2 is the only turn it takes; 256 is ignored) " & s.Table.Rows(1).Cells(2).CellTextOrientation & " " & s.Table.Rows(4).Cells(2).CellTextOrientation
' page 1 below: the other direction (East Asian upright)
Set s = d.Pages(1).Shapes.AddTable(2, 4, 50, 480, 300, 160) : Told "table 2"
s.Table.Rows(1).Height = 110
For j = 1 To 4
  Set k = s.Table.Rows(1).Cells(j) : Lines k, 1 : Put k, "Monday club", 2, 12 : k.VerticalTextAlignment = (j - 1) Mod 3
  WScript.Echo "reads back " & k.CellTextOrientation : Told "read"
  Lines s.Table.Rows(2).Cells(j), 1
Next
' page 2: rows that must grow, margins, thick borders, fills, two paragraphs, big words
Set s = d.Pages(2).Shapes.AddTable(3, 5, 50, 50, 400, 90) : Told "table 3"
For i = 1 To 3
  For j = 1 To 5
    Set k = s.Table.Rows(i).Cells(j) : Lines k, 1 : Put k, "abc", 1, 12
  Next
Next
Put s.Table.Rows(1).Cells(1), "A long heading that needs several words", 2, 12
Put s.Table.Rows(1).Cells(2), "Two" & vbCr & "paragraphs", 2, 12
Put s.Table.Rows(1).Cells(3), "Incomprehensibility", 2, 14
Put s.Table.Rows(1).Cells(4), "Big", 2, 36
Put s.Table.Rows(2).Cells(2), "Wednesday", 2, 12
' ... each alone in its own table: which height does the row take?
For i = 0 To 5
  Set s = d.Pages(2).Shapes.AddTable(1, 2, 50 + (i Mod 3) * 170, 260 + (i \ 3) * 200, 140, 24) : Told "small table"
  Lines s.Table.Rows(1).Cells(1), 1 : Lines s.Table.Rows(1).Cells(2), 1
  Put s.Table.Rows(1).Cells(1), Array("Monday", "Two words", "One and two and three and four", "Incomprehensibility", "a", "First line" & vbCr & "Second")(i), 2, 12
  Put s.Table.Rows(1).Cells(2), "up", 1, 12
  WScript.Echo i & " height " & s.Height & " row " & s.Table.Rows(1).Height : Told "height"
Next
' page 3: margins of four sizes and thick borders; a merged cell; a table fixed by hand
Set s = d.Pages(3).Shapes.AddTable(2, 4, 50, 50, 440, 260) : Told "table m"
s.Table.Rows(1).Height = 130
For i = 1 To 2
  For j = 1 To 4
    Set k = s.Table.Rows(i).Cells(j) : Lines k, 1 : Put k, "Margins here and words that go on for lines", 2, 12
    k.VerticalTextAlignment = (j - 1) Mod 3
    If i = 2 Then k.MarginLeft = 20 : k.MarginTop = 12 : k.MarginRight = 6 : k.MarginBottom = 2 : Told "margin"
    If j = 4 Then Lines k, 6
  Next
Next
Set s = d.Pages(3).Shapes.AddTable(3, 3, 50, 360, 300, 240) : Told "table merged"
For i = 1 To 3
  For j = 1 To 3
    Set k = s.Table.Rows(i).Cells(j) : Lines k, 1 : Put k, "c" & i & j, 1, 12
  Next
Next
s.Table.Rows(1).Cells(1).Merge s.Table.Rows(3).Cells(1) : Told "merge"
Put s.Table.Rows(1).Cells(1), "Period one", 2, 20
s.Table.Rows(1).Cells(1).VerticalTextAlignment = 1
s.Table.Rows(1).Cells(1).TextRange.ParagraphFormat.Alignment = 2 : Told "merged align"
s.Table.Rows(1).Cells(1).Fill.Solid : s.Table.Rows(1).Cells(1).Fill.ForeColor.RGB = RGB(255, 220, 120)
d.SaveAs out & "\probe-cellturn.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-cellturn.pdf" : Told "pdf"
d.Close
app.Quit
WScript.Echo "done"
