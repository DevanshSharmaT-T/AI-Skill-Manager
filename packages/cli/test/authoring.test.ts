import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { cli, git, readJson, tmpDir, writeSkill } from './helpers.ts';

function project(...markers: string[]): string {
  const dir = tmpDir();
  for (const m of markers) fs.mkdirSync(path.join(dir, m), { recursive: true });
  git(dir, 'init', '-q');
  return dir;
}
const isLink = (p: string) => fs.lstatSync(p).isSymbolicLink();
const lockOf = (proj: string) => readJson(path.join(proj, '.athenaeum', 'skills-lock.json'));

describe('init for agents', () => {
  test('one agent: the skill is written straight into its folder', () => {
    const proj = project('.gemini');
    const r = cli(['init', '--name', 'solo', '--description', 'Solo skill.', '--agent', 'gemini-cli'], { cwd: proj, home: tmpDir() });
    expect(r.code).toBe(0);
    expect(r.out).toContain('/solo');
    expect(isLink(path.join(proj, '.agents/skills/solo'))).toBe(false);
    expect(fs.existsSync(path.join(proj, '.agents/skills/solo/skill.yaml'))).toBe(true);
    expect(fs.existsSync(path.join(proj, '.athenaeum'))).toBe(false); // nothing to track: no symlinks
  });

  test('several agents: the files go in .agents/skills and Claude Code gets a symlink', () => {
    const proj = project('.claude', '.gemini');
    const home = tmpDir();
    const r = cli(['init', '--name', 'shared', '--description', 'Shared skill.', '--agent', 'claude-code,gemini-cli'], { cwd: proj, home });
    expect(r.code).toBe(0);
    const master = path.join(proj, '.agents/skills/shared');
    expect(isLink(master)).toBe(false);
    expect(isLink(path.join(proj, '.claude/skills/shared'))).toBe(true);
    expect(fs.realpathSync(path.join(proj, '.claude/skills/shared'))).toBe(master);
    expect(lockOf(proj).skills.shared).toMatchObject({ source: { type: 'folder', path: '.agents/skills/shared' } });

    // Editing the master is what every agent sees; list doesn't call that an edit.
    fs.appendFileSync(path.join(master, 'SKILL.md'), '\nNew rule.\n');
    expect(fs.readFileSync(path.join(proj, '.claude/skills/shared/SKILL.md'), 'utf8')).toContain('New rule.');
    const list = cli(['list', '--scope', 'project'], { cwd: proj, home }).out;
    expect(list).toContain('claude-code (linked)');
    expect(list).not.toContain('edited');

    // A deleted link comes back with sync.
    fs.rmSync(path.join(proj, '.claude/skills/shared'));
    expect(cli(['sync', '--yes'], { cwd: proj, home }).out).toContain('Restored 1 skill');
    expect(isLink(path.join(proj, '.claude/skills/shared'))).toBe(true);

    // Removing deletes the symlink and keeps your skill folder.
    const rm = cli(['remove', 'shared', '--yes'], { cwd: proj, home });
    expect(rm.out).toContain('Your skill folder stays in .agents/skills/shared/');
    expect(fs.existsSync(path.join(proj, '.claude/skills/shared'))).toBe(false);
    expect(fs.existsSync(path.join(master, 'SKILL.md'))).toBe(true);
  });

  test('adding a skill folder from inside the project links agents to it instead of copying', () => {
    const proj = project('.claude', '.cursor');
    const home = tmpDir();
    writeSkill(path.join(proj, 'my-skills/later'), 'later');
    expect(cli(['add', './my-skills/later', '--yes'], { cwd: proj, home }).code).toBe(0);
    for (const link of ['.claude/skills/later', '.agents/skills/later']) {
      expect(fs.realpathSync(path.join(proj, link))).toBe(path.join(proj, 'my-skills/later'));
    }
  });

  test("refuses to replace a skill folder that's already there", () => {
    const proj = project();
    writeSkill(path.join(proj, '.claude/skills/taken'), 'taken');
    const r = cli(['init', '--name', 'taken', '--description', 'x', '--agent', 'claude-code'], { cwd: proj, home: tmpDir() });
    expect(r.code).toBe(1);
    expect(r.out).toContain('already exists');
  });
});

describe('export from agent folders', () => {
  test('finds a hand-written skill in .claude/skills and gives it a skill.yaml', () => {
    const proj = project('.claude');
    writeSkill(path.join(proj, '.claude/skills/handmade'), 'handmade', { version: null });
    const r = cli(['export', '--agent', 'claude-code', '--version', '2.0.0'], { cwd: proj, home: tmpDir() });
    expect(r.code).toBe(0);
    expect(fs.readFileSync(path.join(proj, '.claude/skills/handmade/skill.yaml'), 'utf8')).toContain('version: 2.0.0');
    expect(fs.existsSync(path.join(proj, 'handmade-2.0.0.skillpkg'))).toBe(true);
  });

  test('a folder holding several skills asks which (or takes --skill)', () => {
    const proj = project();
    writeSkill(path.join(proj, '.claude/skills/one'), 'one');
    writeSkill(path.join(proj, '.claude/skills/two'), 'two');
    const ask = cli(['export', '.claude/skills'], { cwd: proj, home: tmpDir() });
    expect(ask.code).toBe(1);
    expect(ask.out).toContain('--skill <name> (one of: one, two)');
    expect(cli(['export', '.claude/skills', '--skill', 'two'], { cwd: proj, home: tmpDir() }).code).toBe(0);
    expect(fs.existsSync(path.join(proj, 'two-1.0.0.skillpkg'))).toBe(true);
  });

  test('a skill linked into several agents is offered once', () => {
    const proj = project('.claude', '.gemini');
    const home = tmpDir();
    cli(['init', '--name', 'once', '--description', 'Once.', '--agent', 'claude-code,gemini-cli'], { cwd: proj, home });
    const r = cli(['export', '--yes'], { cwd: proj, home });
    expect(r.code).toBe(0);
    expect(r.out.match(/Found once \(/g)?.length).toBe(1);
    expect(r.out).toMatch(/Found once \(Claude Code, .*Gemini CLI/);
  });

  test('list shows skills it does not manage', () => {
    const proj = project('.claude');
    writeSkill(path.join(proj, '.claude/skills/mine'), 'mine', { version: null, description: 'My own.' });
    const out = cli(['list', '--scope', 'project'], { cwd: proj, home: tmpDir() }).out;
    expect(out).toContain('not managed by skill-manager');
    expect(out).toContain('mine');
  });
});
