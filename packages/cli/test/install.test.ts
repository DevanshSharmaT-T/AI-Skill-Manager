import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import type { Lockfile, SkillSource } from '../src/types.ts';
import { requireAdapter } from '../src/core/agents/registry.ts';
import { applyInstall, planInstall } from '../src/core/install.ts';
import { loadSkillDir } from '../src/core/manifest.ts';
import { GREETER, tmpDir } from './helpers.ts';

const skill = await loadSkillDir(GREETER, { requireSkillYaml: true });
const folder: SkillSource = { type: 'folder', path: GREETER };
const emptyLock = (): Lockfile => ({ lockfileVersion: 1, skills: {} });
const plan = (projectDir: string, agents: string[], lock = emptyLock(), source: SkillSource = folder, method: 'copy' | 'symlink' = 'copy') =>
  planInstall({ skill, source, version: '1.0.0', agents: agents.map(requireAdapter), scope: 'project', projectDir, lock, method });

describe('planInstall / applyInstall', () => {
  test('agents that read .agents/skills share one folder', () => {
    const p = plan(tmpDir(), ['claude-code', 'cursor', 'gemini-cli']);
    expect(p.dirs.map((d) => [path.basename(path.dirname(path.dirname(d.dir))), d.agents.map((a) => a.id)])).toEqual([
      ['.claude', ['claude-code']],
      ['.agents', ['cursor', 'gemini-cli']],
    ]);
  });

  test('writes files and records one install per agent', () => {
    const dir = tmpDir();
    const entry = applyInstall(plan(dir, ['claude-code', 'cursor', 'zed']));
    expect(fs.readFileSync(path.join(dir, '.claude/skills/greeter/SKILL.md'), 'utf8')).toContain('name: greeter');
    expect(fs.statSync(path.join(dir, '.agents/skills/greeter/scripts/greet.sh')).mode & 0o111).toBeTruthy();
    expect(entry.installs.map((i) => [i.agent, i.path])).toEqual([
      ['claude-code', '.claude/skills/greeter'],
      ['cursor', '.agents/skills/greeter'],
      ['zed', '.agents/skills/greeter'],
    ]);
  });

  test('symlink method: one copy in .agents/skills, symlinks for the rest', () => {
    const dir = tmpDir();
    const entry = applyInstall(plan(dir, ['claude-code', 'copilot', 'cursor'], emptyLock(), folder, 'symlink'));
    expect(fs.lstatSync(path.join(dir, '.agents/skills/greeter')).isSymbolicLink()).toBe(false);
    for (const link of ['.claude/skills/greeter', '.github/skills/greeter']) {
      expect(fs.realpathSync(path.join(dir, link))).toBe(path.join(dir, '.agents/skills/greeter'));
    }
    expect(entry.installs.filter((i) => i.linkTo).map((i) => i.agent).sort()).toEqual(['claude-code', 'copilot']);
  });

  test('symlink method without a shared-folder agent keeps the first agent folder as the copy', () => {
    const p = plan(tmpDir(), ['claude-code', 'copilot'], emptyLock(), folder, 'symlink');
    expect(p.dirs.map((d) => d.kind)).toEqual(['copy', 'link']);
  });

  test('tells apart untracked, unchanged and edited folders', () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, '.claude/skills/greeter'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude/skills/greeter/SKILL.md'), 'my own skill');
    expect(plan(dir, ['claude-code']).dirs[0]!.conflict).toBe('untracked');

    const lock = emptyLock();
    lock.skills.greeter = applyInstall(plan(dir, ['claude-code']));
    expect(plan(dir, ['claude-code'], lock).dirs[0]!.conflict).toBe('managed');

    fs.appendFileSync(path.join(dir, '.claude/skills/greeter/SKILL.md'), '\nlocal edit');
    expect(plan(dir, ['claude-code'], lock).dirs[0]!.conflict).toBe('edited');
  });

  test('keeps every agent on one version', () => {
    const dir = tmpDir();
    const lock = emptyLock();
    lock.skills.greeter = applyInstall(plan(dir, ['claude-code']));
    const next = plan(dir, ['cursor'], lock);
    expect(next.carriedAgents.map((a) => a.id)).toEqual(['claude-code']);
    expect(next.dirs.flatMap((d) => d.agents.map((a) => a.id)).sort()).toEqual(['claude-code', 'cursor']);
  });

  test('a different source replaces the old install and removes its unused folders', () => {
    const dir = tmpDir();
    const lock = emptyLock();
    lock.skills.greeter = applyInstall(plan(dir, ['claude-code', 'cursor']));
    const git: SkillSource = { type: 'git', url: 'https://example.com/r.git', subpath: '', commit: 'abc' };
    const next = plan(dir, ['claude-code'], lock, git);
    expect(next.replaces).toBeDefined();
    expect(next.removeDirs).toEqual([path.join(dir, '.agents/skills/greeter')]);
    applyInstall(next);
    expect(fs.existsSync(path.join(dir, '.agents/skills/greeter'))).toBe(false);
  });

  test('global scope writes under the home folder', () => {
    const home = tmpDir();
    const before = process.env.HOME;
    process.env.HOME = home;
    try {
      const p = planInstall({ skill, source: folder, version: null, agents: [requireAdapter('copilot')], scope: 'global', projectDir: home, lock: emptyLock() });
      expect(p.dirs[0]!.dir).toBe(path.join(home, '.copilot/skills/greeter'));
      expect(applyInstall(p).installs[0]!.path).toBe(path.join(home, '.copilot/skills/greeter'));
    } finally {
      process.env.HOME = before;
    }
  });
});
