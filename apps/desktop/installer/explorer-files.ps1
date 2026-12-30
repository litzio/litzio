param([string]$AppId, [switch]$Remove, [string]$LogFolder)
$ErrorActionPreference = 'Stop'

# User and Machine are injected roots. Only User's Classes subtree is ever opened for writing.
function Sync-ExplorerFiles($User, $Machine, $Icons, $Data) {
  if ([IO.Directory]::Exists($Icons) -and ([IO.File]::GetAttributes($Icons) -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Unexpected icon directory'
  }
  $classes = $User.OpenSubKey('Software\Classes', $true)
  $prefix = "$AppId.File."
  $owned = '^' + [regex]::Escape($prefix) + '[a-z][a-z0-9.-]*_[a-z][a-z0-9.-]*_(\.[a-z0-9]+)$'
  $keep = @{}
  $used = @{}
  $script:changed = $false
  function Read-Text($root, $key, $name = '') {
    $k = $root.OpenSubKey($key)
    if ($k) {
      try { return $k.GetValue($name, $null, 'DoNotExpandEnvironmentNames') }
      finally { $k.Dispose() }
    }
  }
  function Set-Text($key, $name, $value) {
    if ((Read-Text $classes $key $name) -ceq $value) { return }
    $k = $classes.CreateSubKey($key)
    try { $k.SetValue($name, $value, 'String'); $script:changed = $true }
    finally { $k.Dispose() }
  }
  function Test-Owned($key) {
    return (Read-Text $classes $key 'Owner') -ceq $AppId
  }
  function Mark-Owned($key) {
    $existing = $classes.OpenSubKey($key)
    if ($existing) {
      $existing.Dispose()
      if (!(Test-Owned $key)) { throw 'Occupied registry key' }
    } else { Set-Text $key 'Owner' $AppId }
    $keep[$key] = $true
  }
  function Test-Other($value, $extension) {
    # Explorer history can outlive our ProgID key. Mutations still require the Owner check.
    return $value -and !($value -match $owned -and $Matches[1] -eq $extension)
  }
  function Test-Associated($ext) {
    $choice = "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\$ext"
    if (Test-Other (Read-Text $User "$choice\UserChoice" 'ProgId') $ext) { return $true }
    foreach ($root in $User, $Machine) {
      $key = "Software\Classes\$ext"
      if (Test-Other (Read-Text $root $key) $ext) { return $true }
      if (Read-Text $root "$key\shell\open\command") { return $true }
      foreach ($location in $key, $choice) {
        $list = $root.OpenSubKey("$location\OpenWithProgids")
        if (!$list) { continue }
        try {
          foreach ($name in $list.GetValueNames()) {
            if (Test-Other $name $ext) { return $true }
          }
        } finally { $list.Dispose() }
      }
    }
    return $false
  }
  function Get-Icon($item) {
    $icon = $Data.icons.($item.icon)
    if ($icon) {
      try {
        $name = "file-$($icon.hash).ico"
        if ($name -cnotmatch '^file-[a-f0-9]{64}\.ico$') { throw 'Invalid icon' }
        $file = [IO.Path]::Combine($Icons, $name)
        if (![IO.File]::Exists($file)) {
          [void][IO.Directory]::CreateDirectory($Icons)
          $stream = [IO.File]::Open($file, 'CreateNew', 'Write')
          try {
            $bytes = [Convert]::FromBase64String($icon.bytes)
            $stream.Write($bytes, 0, $bytes.Length)
          } finally { $stream.Dispose() }
        }
        $used[$name] = $true
        return $file
      } catch { [Console]::Error.WriteLine('icon') }
    }
    return $Data.exe
  }

  foreach ($item in $Data.actions) {
    $ext = $item.extension
    $id = "$prefix$($item.plugin)_$($item.actionId)_$ext"
    if ($id -cnotmatch $owned) { throw 'Invalid key' }
    $menu = "SystemFileAssociations\$ext\shell\$id"
    Mark-Owned $menu
    $command = '"{0}" "--open-plugin-file={1}:{2}:%1"' -f $Data.exe, $item.plugin, $item.actionId
    $label = $item.label.Replace('&', '&&')
    # A zero-width prefix keeps a literal @ from becoming an indirect resource reference.
    if ($label.StartsWith('@')) { $label = [string][char]0x200b + $label }
    Set-Text $menu '' $label
    Set-Text $menu 'Icon' $Data.exe
    Set-Text $menu 'NeverDefault' ''
    Set-Text $menu 'MultiSelectModel' 'Document'
    Set-Text "$menu\command" '' $command
    if ($item.suffixes -notcontains $ext) {
      $conditions = foreach ($suffix in $item.suffixes) { 'System.FileName:~>"' + $suffix + '"' }
      Set-Text $menu 'AppliesTo' ($conditions -join ' OR ')
    } elseif ($null -ne (Read-Text $classes $menu 'AppliesTo')) {
      $k = $classes.OpenSubKey($menu, $true)
      try { $k.DeleteValue('AppliesTo'); $script:changed = $true } finally { $k.Dispose() }
    }
    if (!$item.associate -or (Test-Associated $ext)) { continue }
    $icon = Get-Icon $item
    Mark-Owned $id
    Set-Text "$id\DefaultIcon" '' ('"{0}",0' -f $icon)
    Set-Text "$id\shell\open" 'MultiSelectModel' 'Document'
    Set-Text "$id\shell\open\command" '' $command
    if (!(Test-Associated $ext)) { Set-Text $ext '' $id }
  }

  # Enumerate our verbs and ProgIDs, including after an interrupted write or profile reset.
  $types = $classes.OpenSubKey('SystemFileAssociations')
  if ($types) {
    foreach ($ext in $types.GetSubKeyNames()) {
      if ($ext -notmatch '^\.[a-z0-9]+$') { continue }
      $verbs = $types.OpenSubKey("$ext\shell")
      if (!$verbs) { continue }
      foreach ($id in $verbs.GetSubKeyNames()) {
        $key = "SystemFileAssociations\$ext\shell\$id"
        if (!$keep[$key] -and $id -match $owned -and $Matches[1] -eq $ext -and (Test-Owned $key)) {
          $classes.DeleteSubKeyTree($key)
          $script:changed = $true
        }
      }
      $verbs.Dispose()
    }
    $types.Dispose()
  }
  foreach ($id in $classes.GetSubKeyNames()) {
    if ($keep[$id] -or $id -notmatch $owned) { continue }
    $ext = $Matches[1]
    if (!(Test-Owned $id)) { continue }
    $k = $classes.OpenSubKey($ext, $true)
    if ($k) {
      try { if ($k.GetValue('') -eq $id) { $k.DeleteValue('') } }
      finally { $k.Dispose() }
    }
    $classes.DeleteSubKeyTree($id)
    $script:changed = $true
  }
  $classes.Dispose()
  if ([IO.Directory]::Exists($Icons)) {
    foreach ($file in [IO.Directory]::GetFiles($Icons, 'file-*.ico')) {
      $name = [IO.Path]::GetFileName($file)
      if ($name -cmatch '^file-[a-f0-9]{64}\.ico$' -and !$used[$name]) { [IO.File]::Delete($file) }
    }
    if (![IO.Directory]::GetFileSystemEntries($Icons).Length) { [IO.Directory]::Delete($Icons) }
  }
}

if ($MyInvocation.InvocationName -eq '.') { return }
try {
  $inputData = if (!$Remove) {
    [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
  }
  if (!$Remove -and ($inputData.actions -isnot [array] -or !$inputData.exe)) { throw 'Invalid snapshot' }
  # A PowerShell child can outlive the app. Serialize it with the uninstaller and
  # never publish a stale snapshot after the executable has been removed.
  $mutex = [Threading.Mutex]::new($false, "Local\$AppId.FileActions")
  try { $locked = $mutex.WaitOne(10000) } catch [Threading.AbandonedMutexException] { $locked = $true }
  if (!$locked) { throw 'FileActions mutex wait timed out' }
  if (!$Remove -and ![IO.File]::Exists($inputData.exe)) { throw 'Installation unavailable' }
  Sync-ExplorerFiles ([Microsoft.Win32.Registry]::CurrentUser) ([Microsoft.Win32.Registry]::LocalMachine) "$env:LOCALAPPDATA\$AppId\FileIcons" $inputData
  if ($script:changed) {
    Add-Type -Name Shell -Namespace Explorer -MemberDefinition '[System.Runtime.InteropServices.DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, int f, System.IntPtr a, System.IntPtr b);'
    [Explorer.Shell]::SHChangeNotify(0x8000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
  }
  if ($Remove) { [Console]::Write("ok ($([IntPtr]::Size * 8)-bit)") } else { 'ok' }
} catch {
  if ($Remove) {
    $reason = "File Explorer cleanup failed at line $($_.InvocationInfo.ScriptLineNumber): $($_.Exception.Message)"
    try {
      [void][IO.Directory]::CreateDirectory($LogFolder)
      [IO.File]::AppendAllText("$LogFolder\desktop.log", $reason + [Environment]::NewLine)
    } catch { } # NSIS also records the result if the script cannot write its diagnostic.
    if ($locked -eq $false) { exit 2 }
  }
  exit 1
} finally {
  if ($locked) { $mutex.ReleaseMutex() }
  if ($mutex) { $mutex.Dispose() }
}
