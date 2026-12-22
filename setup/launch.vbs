' Launches Student Record Studio without a visible console window.
' Keep this file ASCII only: Windows Script Host reads it in the system code page.
Option Explicit

Dim fso, shell, appDir, nodeExe, serverJs, args, i, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
nodeExe = fso.BuildPath(appDir, "..\node\node.exe")
If Not fso.FileExists(nodeExe) Then nodeExe = "node"
serverJs = fso.BuildPath(appDir, "server.mjs")

shell.Environment("PROCESS")("NODE_USE_SYSTEM_CA") = "1"

args = ""
For i = 0 To WScript.Arguments.Count - 1
  args = args & " " & QuoteArg(WScript.Arguments(i))
Next

cmd = QuoteArg(nodeExe) & " " & QuoteArg(serverJs) & args
If Not fso.FileExists(serverJs) Then
  WriteLog "launch.vbs: server.mjs is missing. Run the installer again."
  WScript.Quit 1
End If

' Window style 0 = hidden (no black console window), wait = False (do not block launcher)
' If it cannot start (for example node was not found), leave one line in logs\studio.log. No window is shown.
On Error Resume Next
shell.Run cmd, 0, False
If Err.Number <> 0 Then
  Dim failNo
  failNo = Err.Number
  Err.Clear
  On Error GoTo 0
  WriteLog "launch.vbs: could not start node (error " & failNo & "). Run the installer again."
  WScript.Quit 1
End If
On Error GoTo 0

' Appends one line to ..\logs\studio.log (same file as the app log). Never shows a window; ignores its own errors.
Sub WriteLog(ByVal text)
  On Error Resume Next
  Dim logDir, f, t
  logDir = fso.BuildPath(fso.GetParentFolderName(appDir), "logs")
  If Not fso.FolderExists(logDir) Then fso.CreateFolder logDir
  t = Now
  Set f = fso.OpenTextFile(fso.BuildPath(logDir, "studio.log"), 8, True)
  f.WriteLine Year(t) & "-" & Right("0" & Month(t), 2) & "-" & Right("0" & Day(t), 2) & "T" & Right("0" & Hour(t), 2) & ":" & Right("0" & Minute(t), 2) & ":" & Right("0" & Second(t), 2) & " " & text
  f.Close
  On Error GoTo 0
End Sub

Function QuoteArg(ByVal s)
  If InStr(s, " ") > 0 Or InStr(s, vbTab) > 0 Or Len(s) = 0 Then
    QuoteArg = """" & Replace(s, """", """""") & """"
  Else
    QuoteArg = s
  End If
End Function
