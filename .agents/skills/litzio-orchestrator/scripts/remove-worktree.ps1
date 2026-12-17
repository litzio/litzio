# Clean up a finished Litzio worktree and its browser test profiles after Paseo archive.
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
if ($main.StartsWith("$target\", [StringComparison]::OrdinalIgnoreCase) -or $target -ieq $main) { throw "Refusing to remove the main checkout or its parent: $target" }

try { $worktree = Get-Item -LiteralPath $target -Force }
catch [System.Management.Automation.ItemNotFoundException] { $worktree = $null }
if ($worktree -and -not $worktree.PSIsContainer) { "absent: $target"; return }
$worktreeState = if ($worktree) { 'present' } else { 'absent' }

# REPOSITORY_ROOT in the browser fixtures is an absolute path ending with a separator.
$profileModule = Join-Path $PSScriptRoot '../../../../apps/editor/test/browser/profile-path.ts'
$profileJson = node --input-type=module -e '
  import { realpathSync } from "node:fs";
  import { join, sep } from "node:path";
  import { pathToFileURL } from "node:url";
  const { browserProfileRoot, browserProfilePath } = await import(pathToFileURL(process.argv[1]).href);
  const worktree = process.argv[3] === "absent" ? process.argv[2] : realpathSync.native(process.argv[2]);
  const checkout = join(worktree, sep);
  console.log(JSON.stringify({
    worktree,
    root: browserProfileRoot,
    defaultProfile: browserProfilePath(checkout),
    edgeProfile: browserProfilePath(checkout, "msedge"),
  }));
' -- $profileModule $target $worktreeState
if ($LASTEXITCODE -ne 0) { throw 'Could not calculate the checkout browser profile paths.' }
$profilePaths = $profileJson | ConvertFrom-Json
if ($profilePaths.worktree -ine $target) { throw "Refusing to remove a redirected worktree path: $target" }
$profileRoot = [IO.Path]::GetFullPath($profilePaths.root)

function Get-ProfileDirectory([string]$Profile) {
  # Do not enumerate a profile through a redirected root or profile directory.
  foreach ($directory in @($profileRoot, $Profile)) {
    try { $item = Get-Item -LiteralPath $directory -Force }
    catch [System.Management.Automation.ItemNotFoundException] { return }
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw "Refusing to use a non-directory or reparse point as a browser profile directory: $directory"
    }
  }
  $item
}

function Get-ProfileLinks([string]$Profile) {
  $profileLinks = @(Get-ChildItem -LiteralPath $Profile -Recurse -Force -Attributes ReparsePoint)
  foreach ($link in $profileLinks) {
    $linkTarget = $link.Target
    if ($linkTarget) { $linkTarget = [IO.Path]::GetFullPath($linkTarget, (Split-Path -Parent $link.FullName)) }
    if (-not $linkTarget -or -not $linkTarget.StartsWith("$Profile\", [StringComparison]::OrdinalIgnoreCase)) {
      throw "Browser profile link points outside or has no known target: $($link.FullName)"
    }
  }
  $profileLinks | Sort-Object { $_.FullName.Length } -Descending
}

$profileHash = Split-Path -Leaf $profilePaths.defaultProfile
if ($profileHash -cnotmatch '^[0-9a-f]{16}$') { throw "Unexpected browser profile hash: $profileHash" }
$profiles = @(
  foreach ($candidate in @($profilePaths.defaultProfile, $profilePaths.edgeProfile)) {
    $profile = [IO.Path]::GetFullPath($candidate)
    $name = Split-Path -Leaf $profile
    if ((Split-Path -Parent $profile) -ine $profileRoot -or $name -cnotmatch '^[0-9a-f]{16}(-edge)?$' -or
        ($name -cne $profileHash -and $name -cne "$profileHash-edge")) {
      throw "Unexpected browser profile path: $profile"
    }
    if (Get-ProfileDirectory $profile) {
      $null = Get-ProfileLinks $profile
      $profile
    }
  }
)

function Remove-BrowserProfiles {
  $removedProfiles = 0
  $remainingProfiles = @(
    foreach ($profile in $profiles) {
      if (-not (Get-ProfileDirectory $profile)) { continue }
      $profileLinks = @(Get-ProfileLinks $profile)
      try {
        foreach ($link in $profileLinks) {
          if ($link.PSIsContainer) { [IO.Directory]::Delete($link.FullName, $false) } else { [IO.File]::Delete($link.FullName) }
        }
        if (Get-ProfileLinks $profile) { throw "Links remain in browser profile: $profile" }
        Remove-Item -LiteralPath $profile -Recurse -Force
        $removedProfiles++
      } catch {
        $profile
      }
    }
  )
  $result = "profiles: removed $removedProfiles"
  if ($remainingProfiles.Count) { $result += ", remaining: $($remainingProfiles -join ', ')" }
  if ($removedProfiles -or $remainingProfiles.Count) { $result }
}

git -C $main worktree prune
if ($LASTEXITCODE -ne 0) { throw 'Could not prune stale worktree registrations.' }
$worktreeList = @(git -C $main worktree list --porcelain)
if ($LASTEXITCODE -ne 0) { throw 'Could not verify worktree registrations.' }
$registered = @($worktreeList | Where-Object { $_ -like 'worktree *' } | ForEach-Object { [IO.Path]::GetFullPath($_.Substring(9)).TrimEnd('\') }) -icontains $target

if (-not $worktree) {
  if ($registered -or (Test-Path -LiteralPath $target)) {
    throw "Refusing to clean profiles for a worktree that reappeared or still has an active registration: $target"
  }
  "absent: $target"
  Remove-BrowserProfiles
  if ($Branch) {
    git -C $main show-ref --verify --quiet "refs/heads/$Branch"
    if ($LASTEXITCODE -eq 0) { git -C $main branch -d $Branch }
  }
  return
}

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

if ($profiles.Count -and -not (Test-Path -LiteralPath $target)) { Remove-BrowserProfiles }
