# Remove a finished Litzio worktree folder that Paseo archive left behind.
# Links are detached first so deletion never follows a junction into the main checkout or Node.
# Usage: pwsh -File remove-worktree.ps1 -Path <worktree folder> [-Branch <merged local branch>] [-Repo <main checkout>]
param(
  [Parameter(Mandatory = $true)][string]$Path,
  [string]$Branch,
  # The main checkout owns the common .git directory, even when this runs from another worktree.
  [string]$Repo = (Split-Path (git rev-parse --path-format=absolute --git-common-dir))
)
$ErrorActionPreference = 'Stop'

$target = [IO.Path]::GetFullPath($Path).TrimEnd('\')
$main = [IO.Path]::GetFullPath($Repo).TrimEnd('\')
if (-not (Test-Path -LiteralPath $target -PathType Container)) { "absent: $target"; return }
if ($main.StartsWith("$target\", [StringComparison]::OrdinalIgnoreCase) -or $target -ieq $main) { throw "Refusing to remove the main checkout or its parent: $target" }

git -C $main worktree prune
$registered = @(git -C $main worktree list --porcelain | Where-Object { $_ -like 'worktree *' } | ForEach-Object { [IO.Path]::GetFullPath($_.Substring(9)).TrimEnd('\') }) -icontains $target
# Untracked leftovers (captures, tmp) are disposable; tracked edits are not.
if ($registered -and (git -C $target status --porcelain --untracked-files=no)) { throw "Worktree has uncommitted changes to tracked files: $target" }

$before = @(git -C $main status --porcelain).Count
# Get-ChildItem -Recurse does not descend into links, so only the link entries are listed.
$links = @(Get-ChildItem -LiteralPath $target -Recurse -Force -Attributes ReparsePoint -ErrorAction SilentlyContinue | Sort-Object { $_.FullName.Length } -Descending)
$outward = @($links | Where-Object { $_.Target -and -not ([string]$_.Target).StartsWith("$target\", [StringComparison]::OrdinalIgnoreCase) })
"links: $($links.Count), pointing outside: $($outward.Count)"
$outward | Select-Object -First 10 | ForEach-Object { "  $($_.FullName) -> $($_.Target)" }
foreach ($link in $links) {
  if ($link.PSIsContainer) { [IO.Directory]::Delete($link.FullName, $false) } else { [IO.File]::Delete($link.FullName) }
}
$left = @(Get-ChildItem -LiteralPath $target -Recurse -Force -Attributes ReparsePoint -ErrorAction SilentlyContinue)
if ($left.Count) { throw "Links remain; not deleting: $($left[0].FullName)" }

if ($registered) { git -C $main worktree remove --force $target }
if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
"removed: $(-not (Test-Path -LiteralPath $target))"
if ($Branch) { git -C $main branch -d $Branch }

$after = @(git -C $main status --porcelain).Count
if (-not (Test-Path -LiteralPath (Join-Path $main 'package.json')) -or $after -ne $before) { throw "Main checkout changed: status lines $before -> $after" }
foreach ($link in $outward) {
  if (-not (Test-Path -LiteralPath $link.Target)) { throw "A former link target is gone: $($link.Target)" }
}
"main checkout ok"
