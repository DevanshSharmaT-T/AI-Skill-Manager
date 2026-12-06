import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { commitSkill, pushBranch, syncAthenaeum } from '../src/core/athenaeum.ts';
import { loadSkillDir } from '../src/core/manifest.ts';
import { git, GREETER, setGitIdentity, tmpDir } from './helpers.ts';

function registry(withAthenaeum = true): { root: string; remote: string; seed: string } {
  setGitIdentity();
  const root = tmpDir();
  const remote = path.join(root, 'registry.git');
  git(root, 'init', '-q', '--bare', remote);
  const seed = path.join(root, 'seed');
  git(root, 'init', '-q', '-b', 'main', seed);
  fs.writeFileSync(path.join(seed, 'README.md'), 'tool code');
  git(seed, 'add', '.');
  git(seed, 'commit', '-q', '-m', 'main');
  git(seed, 'push', '-q', remote, 'main');
  if (withAthenaeum) {
    git(seed, 'checkout', '-q', '--orphan', 'Athenaeum');
    git(seed, 'rm', '-q', '-rf', '.');
    fs.writeFileSync(path.join(seed, 'README.md'), 'skills only');
    git(seed, 'add', '.');
    git(seed, 'commit', '-q', '-m', 'Athenaeum');
    git(seed, 'push', '-q', remote, 'Athenaeum');
  }
  return { root, remote, seed };
}

test('publishing commits the skill on a branch off Athenaeum and pushes it', async () => {
  const { root, remote, seed } = registry();
  const workdir = path.join(root, 'cache');
  const skill = await loadSkillDir(GREETER, { requireSkillYaml: true });
  const branch = 'publish/greeter-1.0.0';

  await syncAthenaeum(remote, workdir);
  expect(await commitSkill(workdir, skill, branch, 'skill(greeter): publish 1.0.0')).toBe(true);
  await pushBranch(workdir, remote, branch, false);
  expect(git(root, '--git-dir', remote, 'ls-tree', '-r', '--name-only', branch).split('\n')).toEqual([
    'README.md',
    'skills/greeter/SKILL.md',
    'skills/greeter/scripts/greet.sh',
    'skills/greeter/skill.yaml',
  ]);
  expect(git(root, '--git-dir', remote, 'log', '-1', '--format=%s', branch)).toBe('skill(greeter): publish 1.0.0');

  // Simulate the PR being merged, then publish the same files again: nothing to do.
  git(seed, 'pull', '-q', remote, branch);
  git(seed, 'push', '-q', remote, 'Athenaeum');
  await syncAthenaeum(remote, workdir);
  expect(await commitSkill(workdir, skill, 'publish/greeter-again', 'again')).toBe(false);
});

test('publishing again after a fix replaces the publish branch, so the open PR updates', async () => {
  const { root, remote } = registry();
  const workdir = path.join(root, 'cache');
  const branch = 'publish/greeter-1.0.0';
  const skill = await loadSkillDir(GREETER, { requireSkillYaml: true });

  await syncAthenaeum(remote, workdir);
  await commitSkill(workdir, skill, branch, 'first try');
  expect(await pushBranch(workdir, remote, branch, false)).toBe(false);

  // Fix the skill without changing its version, then publish again.
  const fixed = { ...skill, files: skill.files.map((f) => (f.path === 'SKILL.md' ? { ...f, data: new TextEncoder().encode(new TextDecoder().decode(f.data) + '\nFixed.\n') } : f)) };
  await syncAthenaeum(remote, workdir);
  await commitSkill(workdir, fixed, branch, 'second try');
  expect(await pushBranch(workdir, remote, branch, false)).toBe(true);
  expect(git(root, '--git-dir', remote, 'log', '-1', '--format=%s', branch)).toBe('second try');
  expect(git(root, '--git-dir', remote, 'show', `${branch}:skills/greeter/SKILL.md`)).toContain('Fixed.');
});

test('a registry without an Athenaeum branch gets a clear error', async () => {
  const { root, remote } = registry(false);
  expect(syncAthenaeum(remote, path.join(root, 'cache'))).rejects.toThrow('has no Athenaeum branch');
});
