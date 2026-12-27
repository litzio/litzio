import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { browserProfileHash } from '../../apps/editor/test/browser/profile-path.ts';
import { brand } from '../../brand.ts';

const script = path.join(import.meta.dirname, 'remove-worktree.ps1');
const scratch = path.resolve(import.meta.dirname, '../../tmp');

for (const scenario of ['unregistered', 'bad index', 'bad main index', 'locked', 'tracked edit', 'clean', 'absent']) {
  test(`worktree cleanup on Windows: ${scenario}`, { skip: process.platform !== 'win32' }, t => {
    mkdirSync(scratch, { recursive: true });
    const root = mkdtempSync(path.join(scratch, 'worktree-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const env = { ...process.env, TMP: root, TEMP: root, GIT_CEILING_DIRECTORIES: root };
    const repo = path.join(root, 'repo');
    const target = path.join(root, 'work tree');
    const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim();
    mkdirSync(repo);
    git('init', '-q');
    writeFileSync(path.join(repo, 'package.json'), '{}');
    git('add', 'package.json');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Fixture');
    const mainOnly = git('worktree', 'list', '--porcelain');

    const hash = browserProfileHash(path.join(target, path.sep));
    const profile = path.join(root, `${brand.appName}-browser-profile`, hash);
    mkdirSync(profile, { recursive: true });
    const outside = path.join(repo, 'package.json');
    const link = path.join(target, 'dependency');
    const capture = path.join(target, 'capture.txt');
    if (scenario !== 'absent') {
      if (scenario === 'unregistered') mkdirSync(target);
      else git('worktree', 'add', '-q', '--detach', target);
      symlinkSync(repo, link, 'junction');
      writeFileSync(capture, 'capture');
    }
    if (scenario === 'locked') git('worktree', 'lock', target);
    if (scenario === 'tracked edit') writeFileSync(path.join(target, 'package.json'), 'edited');
    if (scenario === 'bad index' || scenario === 'bad main index') {
      const dir = scenario === 'bad index' ? target : repo;
      writeFileSync(path.join(git('-C', dir, 'rev-parse', '--absolute-git-dir'), 'index'), 'bad');
    }

    const registrations = git('worktree', 'list', '--porcelain');
    const result = spawnSync('pwsh', ['-NoProfile', '-File', script, '-Repo', repo, '-Path', target],
      { cwd: repo, env, encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(readFileSync(outside, 'utf8'), '{}');
    if (scenario === 'clean' || scenario === 'absent') {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(existsSync(target), false);
      assert.equal(existsSync(profile), false);
      assert.equal(git('worktree', 'list', '--porcelain'), mainOnly);
    } else {
      assert.ok(result.status > 0, result.stdout);
      assert.ok(result.stderr.trim());
      assert.equal(readFileSync(capture, 'utf8'), 'capture');
      assert.ok(lstatSync(link).isSymbolicLink());
      assert.ok(existsSync(profile));
      assert.equal(git('worktree', 'list', '--porcelain'), registrations);
    }
  });
}
