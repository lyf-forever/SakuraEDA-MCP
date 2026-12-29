' SakuraEDA MCP - Start Hub console in background (daemon mode)
'
' Double-click         : normal mode - opens browser, shows an error box if startup fails
' Called with /autostart: quiet mode - no browser, no popups, failures only go to the log
'
' Stop: double-click the stop .bat, or run: node bin\sakura-hubd.js --stop
Option Explicit

Dim fso, sh, root, quiet, nodeExe, cmdArgs, i, ok, c, candidates

Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = root

quiet = False
For i = 0 To WScript.Arguments.Count - 1
  If LCase(WScript.Arguments(i)) = "/autostart" Then quiet = True
Next

' --- Resolve node.exe ---
' Prefer the path saved by a previous successful run (survives PATH changes at boot).
Dim savedFile, ts
savedFile = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\SakuraEDA\node-path.txt"

nodeExe = ""
If fso.FileExists(savedFile) Then
  On Error Resume Next
  Set ts = fso.OpenTextFile(savedFile, 1)
  nodeExe = Trim(ts.ReadLine)
  ts.Close
  On Error Goto 0
End If

If nodeExe = "" Or Not fso.FileExists(nodeExe) Then
  candidates = Array( _
    "D:\software\NodeJS\node.exe", _
    "C:\Program Files\nodejs\node.exe", _
    "C:\Program Files (x86)\nodejs\node.exe", _
    sh.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe"), _
    sh.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe"))
  nodeExe = ""
  For Each c In candidates
    If fso.FileExists(c) Then
      nodeExe = c
      Exit For
    End If
  Next
End If

If nodeExe = "" Or Not fso.FileExists(nodeExe) Then
  If Not quiet Then
    MsgBox "Node.js not found." & vbCrLf & vbCrLf & _
           "Install Node.js LTS: https://nodejs.org", 16, "SakuraEDA"
  End If
  WScript.Quit 1
End If

' Remember it for next boot
On Error Resume Next
Dim saveDir, out
saveDir = fso.GetParentFolderName(savedFile)
If Not fso.FolderExists(saveDir) Then fso.CreateFolder(saveDir)
Set out = fso.CreateTextFile(savedFile, True)
out.WriteLine nodeExe
out.Close
On Error Goto 0

' --- Launch supervisor ---
' IMPORTANT: call node.exe directly. Do NOT wrap in "cmd /c ..." with quotes:
' nested quoting silently swallows the command and nothing runs.
cmdArgs = """" & root & "\bin\sakura-hubd.js"""
If Not quiet Then cmdArgs = cmdArgs & " --open"

sh.CurrentDirectory = root
sh.Run """" & nodeExe & """ " & cmdArgs, 0, False

' --- Wait for health (retry up to ~40s; startup on login can be slow) ---
ok = False
For i = 1 To 20
  WScript.Sleep 2000
  On Error Resume Next
  Dim http
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.open "GET", "http://127.0.0.1:7357/api/health", False
  http.setTimeouts 2000, 2000, 2000, 2000
  http.send
  If Err.Number = 0 And http.status = 200 Then ok = True
  Err.Clear
  On Error Goto 0
  If ok Then Exit For
Next

If Not ok And Not quiet Then
  MsgBox "Hub did not start." & vbCrLf & vbCrLf & _
         "Log: %USERPROFILE%\.lceda-mcp\logs\hub.log" & vbCrLf & _
         "Status: node bin\sakura-hubd.js --status", 48, "SakuraEDA"
End If

If Not ok Then WScript.Quit 1
WScript.Quit 0
