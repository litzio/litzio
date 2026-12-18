import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeTestDirectory } from '../test/helpers/test-directory.ts';

let directory;
function useShortTemp() {
  const base = tmpdir();
  // Keep an existing 8.3 path (including Windows CI) as-is.
  if (/~\d+(?:\\|$)/.test(base) && realpathSync.native(base).toLowerCase() !== base.toLowerCase()) return;

  directory = mkdtempSync(path.join(base, 'litzio-unit-'));
  // Use the working directory so the shell never parses the user's path as input.
  const short = execFileSync('cmd.exe', ['/d', '/u', '/c', 'for %I in (.) do @echo %~fsI'], {
    cwd: directory, windowsVerbatimArguments: true, encoding: 'utf16le', stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
  if (path.basename(short).length > 8 || realpathSync.native(short) !== realpathSync.native(directory)) {
    throw new Error('No short name');
  }
  process.env.TMP = process.env.TEMP = short;
}

try {
  if (process.platform === 'win32') {
    try { useShortTemp(); }
    catch { console.warn('Windows 8.3 temporary directory unavailable. Using the original test environment.'); }
  }
  const result = spawnSync(process.env.npm_execpath, ['run', ...process.argv.slice(2)], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (directory) removeTestDirectory(directory);
}
