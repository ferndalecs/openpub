' Twenty-ninth Publisher test publication: soft edges, reflections and shadows on tables (0.3.98):
' with filled cells and lines, with words only, and turned; and the same on shapes beside them.
' Run: cscript //nologo tools\makeprobe29.vbs <out folder>
Option Explicit
Dim app, d, fso, out, i, t
Set fso = CreateObject("Scripting.FileSystemObject")
out = fso.GetAbsolutePathName(WScript.Arguments(0))
Set app = CreateObject("Publisher.Application")
Set d = app.NewDocument()
On Error Resume Next
d.Pages.Add 2, 1
Sub Told(what)
  If Err.Number <> 0 Then WScript.Echo what & ": " & Err.Description : Err.Clear
End Sub
' kind 0: words only, 1: lines, 2: filled cells, 3: filled cells and lines
Function Grid(page, x, y, kind)
  On Error Resume Next
  Dim s, r, c, k
  Set s = d.Pages(page).Shapes.AddTable(3, 3, x, y, 200, 90) : Told "table"
  For r = 1 To 3
    For c = 1 To 3
      Set k = s.Table.Rows(r).Cells(c)
      k.TextRange.Text = Chr(64 + (r - 1) * 3 + c) & "bc" : k.TextRange.Font.Size = 12
      If kind >= 2 Then k.Fill.Visible = -1 : k.Fill.Solid : k.Fill.ForeColor.RGB = RGB(40 + 60 * r, 200 - 50 * c, 90 * c - 40)
      If kind = 1 Or kind = 3 Then
        k.BorderTop.Weight = 2 : k.BorderLeft.Weight = 2 : k.BorderBottom.Weight = 2 : k.BorderRight.Weight = 2
        k.BorderTop.Color.RGB = &H803010 : k.BorderLeft.Color.RGB = &H803010 : k.BorderBottom.Color.RGB = &H803010 : k.BorderRight.Color.RGB = &H803010
      End If
      Told "cell"
    Next
  Next
  Set Grid = s
End Function
' page 1: soft edges 5 and 10 pt; page 2: reflections; page 3: shadows, turned, table fill
For i = 0 To 3
  Set t = Grid(1, 50, 50 + i * 150, i) : t.SoftEdge.Type = 3 : Told "soft on table"
  WScript.Echo "soft type " & t.SoftEdge.Type & " radius " & t.SoftEdge.Radius : Told "read soft"
  Set t = Grid(1, 310, 50 + i * 150, i) : t.SoftEdge.Radius = 10 : Told "soft radius on table"
  Set t = Grid(2, 50, 40 + i * 180, i) : t.Reflection.Type = 1 : Told "reflection on table"
  WScript.Echo "reflection type " & t.Reflection.Type & " size " & t.Reflection.Size : Told "read reflection"
  Set t = Grid(2, 310, 40 + i * 180, i) : t.Reflection.Type = 6 : Told "reflection 6 on table"
  Set t = Grid(3, 50, 40 + i * 150, i) : t.Shadow.Visible = -1 : t.Shadow.OffsetX = 6 : t.Shadow.OffsetY = 6 : Told "shadow on table"
Next
Set t = Grid(3, 310, 40, 3) : t.Rotation = 20 : t.Reflection.Type = 3 : Told "turned"
Set t = Grid(3, 310, 240, 3) : t.Shadow.Visible = -1 : t.Shadow.OffsetX = 6 : t.Shadow.OffsetY = 6 : t.Reflection.Type = 3 : Told "both"
Set t = Grid(3, 310, 460, 0) : t.Fill.Visible = -1 : t.Fill.Solid : t.Fill.ForeColor.RGB = &H50C0F0 : Told "table fill" : t.SoftEdge.Radius = 10 : t.Reflection.Type = 2 : Told "fill, both"
d.SaveAs out & "\probe-tablelooks.pub" : Told "save"
d.ExportAsFixedFormat 2, out & "\probe-tablelooks.pdf" : Told "pdf"
d.Close
app.Quit
WScript.Echo "done"
