' 电小樱 · SakuraEDA MCP - 后台启动控制台（无黑窗口）
' 双击运行；服务在后台常驻，关闭：任务管理器结束 node.exe，或运行 停止控制台.bat
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = root
sh.Run "cmd /c node ""bin\lceda-mcp.js"" hub --port 7357 > ""%TEMP%\sakura-hub.log"" 2>&1", 0, False
WScript.Sleep 3000
sh.Run "http://127.0.0.1:7357/", 1, False
