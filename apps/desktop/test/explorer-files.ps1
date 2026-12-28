param([string]$Directory)
. "$PSScriptRoot\..\installer\explorer-files.ps1" -AppId "org.test.fixture"
$data = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
$icons = [IO.Path]::Combine($Directory, 'icons')
$root = [Microsoft.Win32.Registry]::CurrentUser
$name = 'Software\ExplorerTest-' + [Guid]::NewGuid().ToString('N')
if ($root.OpenSubKey($name)) { throw 'Occupied fixture root' }
$fixture = $root.CreateSubKey($name)
try {
  $user = $fixture.CreateSubKey('user')
  $machine = $fixture.CreateSubKey('machine')
  $classes = $user.CreateSubKey('Software\Classes')
  $fileExts = 'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts'
  $user.CreateSubKey("$fileExts\.choice\UserChoice").SetValue('ProgId','Chosen')
  $classes.CreateSubKey('.user').SetValue('','UserDefault')
  $machine.CreateSubKey('Software\Classes\.machine').SetValue('','SystemDefault')
  $classes.CreateSubKey('.other\OpenWithProgids').SetValue('Another','')
  $classes.CreateSubKey('.sim').SetValue('Other','kept')
  $shell = 'SystemFileAssociations\.sim\shell'
  $classes.CreateSubKey("$shell\org.test.fixture.alt.File.fixture.sim_open_.sim").SetValue('','Another')
  $id = "$AppId.File.fixture.sim_open_.sim"
  $menu = "$shell\$id"
  function Assert-Value($path, $key, $expected) {
    $value = $classes.OpenSubKey($path).GetValue($key)
    if ($value -cne $expected) { throw "Wrong value at $path ($key): $value" }
  }
  Sync-ExplorerFiles $user $machine $icons $data
  Assert-Value '.sim' '' $id
  Assert-Value "$menu\command" '' '"C:\Program Files\Fixture.exe" "--open-plugin-file=fixture.sim:open:%1"'
  Assert-Value $menu '' ([string][char]0x200b + $data.actions[0].label.Replace('&','&&'))
  Assert-Value '.user' '' 'UserDefault'
  Assert-Value '.other' '' $null
  Assert-Value '.other\OpenWithProgids' 'Another' ''
  foreach ($ext in '.machine','.choice','.pdf','.docx','.svg','.md') {
    if ($classes.OpenSubKey($ext)) { throw "Unexpected association: $ext" }
  }
  if (!$classes.OpenSubKey("SystemFileAssociations\.docx\shell\$AppId.File.fixture.sim_open_.docx")) { throw 'Missing common verb' }
  if ([IO.Directory]::GetFiles($icons).Length -ne 1) { throw 'Missing icon' }
  Sync-ExplorerFiles $user $machine $icons $data
  if ($script:changed) { throw 'Repeated registration' }
  $data.icons.CircuitBoard.hash = 'b' * 64
  Sync-ExplorerFiles $user $machine $icons $data
  if ([IO.Directory]::GetFiles($icons).Length -ne 1 -or ![IO.File]::Exists("$icons\file-$('b' * 64).ico")) { throw 'Stale icon' }
  # Explorer retains the ProgID in its history after the handler is disabled.
  $history = $user.CreateSubKey("$fileExts\.sim\OpenWithProgids")
  $history.SetValue($id, '')
  Sync-ExplorerFiles $user $machine $icons $null
  Assert-Value '.sim' '' $null
  if ($classes.OpenSubKey($id) -or [IO.Directory]::Exists($icons)) { throw 'Disable did not retire handler' }
  Sync-ExplorerFiles $user $machine $icons $data
  Assert-Value '.sim' '' $id
  $restored = "$icons\file-$('b' * 64).ico"
  Assert-Value "$id\DefaultIcon" '' ('"{0}",0' -f $restored)
  if (![IO.File]::Exists($restored)) { throw 'Icon was not restored' }
  if ($history.GetValue($id) -cne '') { throw 'Explorer history changed' }
  $history.Dispose()
  $classes.OpenSubKey('.sim',$true).SetValue('','Replacement')
  Sync-ExplorerFiles $user $machine $icons $null
  Assert-Value '.sim' '' 'Replacement'
  Assert-Value '.sim' 'Other' 'kept'
  Assert-Value "$shell\org.test.fixture.alt.File.fixture.sim_open_.sim" '' 'Another'
  if ($classes.OpenSubKey($id) -or $classes.OpenSubKey($menu) -or [IO.Directory]::Exists($icons)) { throw 'Incomplete cleanup' }
} finally {
  $fixture.Dispose()
  $root.DeleteSubKeyTree($name)
}
