' Inicia o servidor da Groselheira sem abrir janela. Usado pela tarefa agendada no logon do Windows.
' A saída do servidor vai para server.log, nesta mesma pasta.
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = pasta
sh.Run "cmd /c ""node server.js > server.log 2>&1""", 0, False
