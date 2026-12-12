# Creates a "Reload Log" shortcut on your Desktop that opens the app window.
# Right-click this file and choose "Run with PowerShell".
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Reload Log.lnk'))
$link.TargetPath = Join-Path $here 'start-app-window.bat'
$link.WorkingDirectory = $here
$link.WindowStyle = 7
$link.Description = 'Reload Log'
$link.Save()
Write-Host 'Shortcut created on your Desktop.'
