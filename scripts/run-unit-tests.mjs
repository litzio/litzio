import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeTestDirectory } from '../test/helpers/test-directory.ts';

const directories = [];
function useShortTemp() {
  const base = tmpdir();
  // Keep an existing 8.3 path (including Windows CI) as-is.
  if (/~\d+(?:\\|$)/.test(base) && realpathSync.native(base).toLowerCase() !== base.toLowerCase()) return;

  const directory = mkdtempSync(path.join(base, 'litzio-unit-'));
  directories.push(directory);
  // Use the working directory so the shell never parses the user's path as input.
  const short = execFileSync('cmd.exe', ['/d', '/u', '/c', 'for %I in (.) do @echo %~fsI'], {
    cwd: directory, windowsVerbatimArguments: true, encoding: 'utf16le', stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
  if (path.basename(short).length > 8 || realpathSync.native(short) !== realpathSync.native(directory)) {
    throw new Error('No short name');
  }
  process.env.TMP = process.env.TEMP = short;
}

/** Windows PowerShell's Add-Type cannot compile under a TEMP outside the ANSI code page (#2708). */
function ansiHasHangul() {
  try {
    return /\sACP\s+REG_SZ\s+949\s*$/m.test(execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe'),
      ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'], { encoding: 'latin1', stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch { return false; }
}

/** A space and Hangul stand for a user folder named that way; they sit under the 8.3 alias when there is one. */
function useNamedTemp() {
  const directory = mkdtempSync(path.join(tmpdir(), ansiHasHangul() ? '리치오 시험 ' : 'litzio unit '));
  directories.push(directory);
  process.env.TMP = process.env.TEMP = directory;
}

try {
  if (process.platform === 'win32') {
    try { useShortTemp(); }
    catch { console.warn('Windows 8.3 temporary directory unavailable. Using the original test environment.'); }
    try { useNamedTemp(); }
    catch { console.warn('Windows temporary directory with a space unavailable. Continuing without it.'); }
  }
  const result = spawnSync(process.env.npm_execpath, ['run', ...process.argv.slice(2)], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  for (const directory of directories.reverse()) removeTestDirectory(directory);
}
