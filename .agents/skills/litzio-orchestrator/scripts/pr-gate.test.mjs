import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as gate from './pr-gate.mjs';

test('distinguishes conflicting heads, independent edits, and Git errors', t => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'pr-gate-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const file = 'shared file.txt';
  const commit = (name, content) => {
    writeFileSync(path.join(cwd, name), content);
    git('add', '--', name);
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Fixture');
    return git('rev-parse', 'HEAD');
  };
  const compare = (left, right) => gate.mergeConflictFiles(
    spawnSync('git', ['merge-tree', '--write-tree', '--name-only', '-z', left, right], { cwd, encoding: 'utf8' }),
  );

  git('init', '-q');
  const base = commit(file, 'base\n');
  const queued = commit(file, 'queued\n');
  git('checkout', '-q', '--detach', base);
  const conflicting = commit(file, 'candidate\n');
  git('checkout', '-q', '--detach', base);
  const independent = commit('other.txt', 'candidate\n');

  assert.deepEqual(compare(queued, conflicting), [file]);
  assert.deepEqual(compare(queued, independent), []);
  assert.throws(() => compare(queued, 'missing-head'), /merge-tree/);
});

test('accepts only CONTRIBUTING approval blocks for the current PR head', () => {
  const head = 'a'.repeat(40);
  const reviewer = ['Reviewer agent: reviewer-1', 'Verdict: APPROVE', 'Head SHA: ' + head,
    'Required CI: PASSED', 'Unresolved review threads: NONE'].join('\n');
  const integrator = 'Integrator check: agent-2 (no independent review: 문서만)\nHead SHA: ' + head;
  for (const record of [reviewer, integrator]) {
    assert.equal(gate.reviewDecision(record + '\n작업자: model high / 리뷰어: 없음', head), true);
    assert.equal(gate.reviewDecision(record.replace('\nHead SHA: ' + head, ''), head), false);
    assert.equal(gate.reviewDecision(record, 'b'.repeat(40)), false);
  }
  assert.equal(gate.reviewDecision(reviewer.replace('APPROVE', 'REQUEST_CHANGES'), head), false);
  assert.equal(gate.reviewDecision(reviewer.replace('PASSED', 'FAILED'), head), false);
  assert.equal(gate.reviewDecision(integrator.replace('문서만', ' '), head), false);
  assert.equal(gate.reviewDecision('독립 리뷰: APPROVE ' + head, head), false);
  assert.equal(gate.reviewDecision('독립 리뷰: 생략 — 문서만', head), false);
});
