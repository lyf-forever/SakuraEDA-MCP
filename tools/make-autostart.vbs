' SakuraEDA MCP - create autostart shortcut (run by install-autostart.bat)
' Uses WScript.Shell shortcut API directly - no PowerShell quoting issues.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

' This script lives in <project>/tools/, launcher is in <project>/
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(scriptDir)
launcher = root & "\" & ChrW(21518) & ChrW(21488) & ChrW(21551) & ChrW(21160) & ChrW(25511) & ChrW(21046) & ChrW(21488) & ".vbs"

' Fallback: pick the first .vbs in project root (skip anything in tools/)
If Not fso.FileExists(launcher) Then
  For Each f In fso.GetFolder(root).Files
    If LCase(fso.GetExtensionName(f.Name)) = "vbs" Then
      launcher = f.Path
      Exit For
    End If
  Next
End If

startup = sh.SpecialFolders("Startup")
target = startup & "\SakuraEDA-Hub.lnk"

Set sc = sh.CreateShortcut(target)
sc.TargetPath = launcher
sc.Arguments = "/autostart"
sc.WorkingDirectory = root
sc.WindowStyle = 7
sc.Description = "SakuraEDA MCP Hub (auto-start)"
sc.Save

WScript.Echo "[OK] Auto-start installed"
WScript.Echo "     Shortcut: " & target
WScript.Echo "     Launcher: " & launcher
