import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { readLock, sameSource, writeLock } from '../src/core/lockfile.ts';
import { tmpDir } from './helpers.ts';

test('a missing lockfile is empty', () => {
  expect(readLock(path.join(tmpDir(), 'nope.json'))).toEqual({ lockfileVersion: 1, skills: {} });
});

test('writes skills in name order for clean diffs', () => {
  const file = path.join(tmpDir(), '.athenaeum', 'skills-lock.json');
  const entry = { source: { type: 'folder' as const, path: '.' }, version: null, scope: 'project' as const, installs: [] };
  writeLock(file, { lockfileVersion: 1, skills: { zeta: entry, alpha: entry } });
  expect(Object.keys(readLock(file).skills)).toEqual(['alpha', 'zeta']);
});

test('rejects files that are not lockfiles', () => {
  const file = path.join(tmpDir(), 'bad.json');
  fs.writeFileSync(file, '{"lockfileVersion": 7}');
  expect(() => readLock(file)).toThrow("isn't a skill-manager lockfile");
});

test('the same repo over HTTPS and SSH is the same source', () => {
  const https = { type: 'git' as const, url: 'https://github.com/Owner/Repo.git', subpath: 'skills/a', commit: '1' };
  const ssh = { type: 'git' as const, url: 'git@github.com:owner/repo', subpath: 'skills/a', commit: '2' };
  expect(sameSource(https, ssh)).toBe(true);
  expect(sameSource(https, { ...ssh, subpath: 'skills/b' })).toBe(false);
});
