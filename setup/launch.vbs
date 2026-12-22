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
' Window style 0 = hidden (no black console window), wait = False (do not block launcher)
shell.Run cmd, 0, False

Function QuoteArg(ByVal s)
  If InStr(s, " ") > 0 Or InStr(s, vbTab) > 0 Or Len(s) = 0 Then
    QuoteArg = """" & Replace(s, """", """""") & """"
  Else
    QuoteArg = s
  End If
End Function
