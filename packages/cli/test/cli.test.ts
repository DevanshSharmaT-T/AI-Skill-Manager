import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { cli, git, GREETER, readJson, tmpDir, writeSkill } from './helpers.ts';

function project(...markers: string[]): string {
  const dir = tmpDir();
  for (const m of markers) fs.mkdirSync(path.join(dir, m), { recursive: true });
  git(dir, 'init', '-q');
  return dir;
}

const lockOf = (proj: string) => readJson(path.join(proj, '.athenaeum', 'skills-lock.json'));

describe('local folders', () => {
  test('installs for the detected agents and records it in the lockfile', () => {
    const proj = project('.claude', '.cursor');
    const r = cli(['add', GREETER, '--yes'], { cwd: proj, home: tmpDir() });
    expect(r.code).toBe(0);
    expect(r.out).toContain('Installation complete');
    expect(r.out).toContain('Low risk');
    // One copy in the shared folder; Claude Code gets a symlink to it.
    expect(fs.lstatSync(path.join(proj, '.agents/skills/greeter')).isSymbolicLink()).toBe(false);
    expect(fs.realpathSync(path.join(proj, '.claude/skills/greeter'))).toBe(path.join(proj, '.agents/skills/greeter'));
    const installs = lockOf(proj).skills.greeter.installs;
    expect(installs.map((i: { agent: string; linkTo?: string }) => [i.agent, i.linkTo])).toEqual([
      ['claude-code', '.agents/skills/greeter'],
      ['cursor', undefined],
    ]);
  });

  test('--copy puts a separate copy in each agent folder', () => {
    const proj = project('.claude', '.cursor');
    expect(cli(['add', GREETER, '--yes', '--copy'], { cwd: proj, home: tmpDir() }).code).toBe(0);
    expect(fs.lstatSync(path.join(proj, '.claude/skills/greeter')).isSymbolicLink()).toBe(false);
    expect(fs.lstatSync(path.join(proj, '.agents/skills/greeter')).isSymbolicLink()).toBe(false);
  });

  test("won't overwrite a folder it didn't install unless --force", () => {
    const proj = project('.claude');
    fs.mkdirSync(path.join(proj, '.claude/skills/greeter'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.claude/skills/greeter/SKILL.md'), 'hand-written');
    const home = tmpDir();
    const refused = cli(['add', GREETER, '--yes'], { cwd: proj, home });
    expect(refused.code).toBe(1);
    expect(refused.out).toContain('This would overwrite files');
    expect(fs.readFileSync(path.join(proj, '.claude/skills/greeter/SKILL.md'), 'utf8')).toBe('hand-written');
    expect(cli(['add', GREETER, '--yes', '--force'], { cwd: proj, home }).code).toBe(0);
  });

  test('remove keeps a shared folder until no agent uses it', () => {
    const proj = project();
    const home = tmpDir();
    expect(cli(['add', GREETER, '--yes', '--agent', 'cursor,zed'], { cwd: proj, home }).code).toBe(0);
    expect(cli(['remove', 'greeter', '--agent', 'cursor', '--yes'], { cwd: proj, home }).code).toBe(0);
    expect(fs.existsSync(path.join(proj, '.agents/skills/greeter'))).toBe(true);
    expect(lockOf(proj).skills.greeter.installs.map((i: { agent: string }) => i.agent)).toEqual(['zed']);
    expect(cli(['rm', 'GREETER', '--yes'], { cwd: proj, home }).code).toBe(0);
    expect(fs.existsSync(path.join(proj, '.agents/skills/greeter'))).toBe(false);
    expect(lockOf(proj).skills).toEqual({});
  });

  test('sync restores deleted folders from the lockfile', () => {
    const proj = project('.claude');
    const home = tmpDir();
    const local = writeSkill(path.join(proj, 'skills-src', 'notes'), 'notes');
    expect(cli(['add', './skills-src/notes', '--yes'], { cwd: proj, home }).code).toBe(0);
    expect(lockOf(proj).skills.notes.source).toEqual({ type: 'folder', path: 'skills-src/notes' });
    fs.rmSync(path.join(proj, '.claude'), { recursive: true });
    const r = cli(['sync', '--yes'], { cwd: proj, home });
    expect(r.out).toContain('Restored 1 skill');
    expect(fs.readFileSync(path.join(proj, '.claude/skills/notes/SKILL.md'), 'utf8')).toContain('name: notes');
    expect(local).toBeTruthy();
  });

  test('without a terminal, a missing answer names the flag to pass', () => {
    const proj = project();
    const noAgents = cli(['add', GREETER, '--yes'], { cwd: proj, home: tmpDir() });
    expect(noAgents.code).toBe(1);
    expect(noAgents.out).toContain('--agent <id>');
    const noYes = cli(['add', GREETER, '--agent', 'claude-code'], { cwd: proj, home: tmpDir() });
    expect(noYes.code).toBe(1);
    expect(noYes.out).toContain('--scope project|global');
  });

  test('a folder holding several skills needs --skill', () => {
    const proj = project('.claude');
    const home = tmpDir();
    const collection = tmpDir();
    writeSkill(path.join(collection, 'alpha'), 'alpha');
    writeSkill(path.join(collection, 'beta'), 'beta');
    const r = cli(['add', collection, '--yes'], { cwd: proj, home });
    expect(r.code).toBe(1);
    expect(r.out).toContain('--skill <name> (one of: alpha, beta)');
    expect(cli(['add', collection, '--yes', '--skill', 'beta'], { cwd: proj, home }).code).toBe(0);
    expect(Object.keys(lockOf(proj).skills)).toEqual(['beta']);
  });
});

describe('export and .skillpkg files', () => {
  test('an exported package installs in another project', () => {
    const home = tmpDir();
    const out = path.join(tmpDir(), 'greeter.skillpkg');
    const exported = cli(['export', GREETER, '--out', out], { cwd: tmpDir(), home });
    expect(exported.code).toBe(0);
    expect(exported.out).toContain('Exported greeter@1.0.0');

    const proj = project('.gemini');
    const r = cli(['add', out, '--yes'], { cwd: proj, home });
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(proj, '.agents/skills/greeter/SKILL.md'))).toBe(true);
    expect(lockOf(proj).skills.greeter.source).toMatchObject({ type: 'file', path: out });
  });

  test('export refuses an invalid skill', () => {
    const dir = writeSkill(path.join(tmpDir(), 'wrong-folder'), 'right-name');
    const r = cli(['export', dir], { cwd: tmpDir(), home: tmpDir() });
    expect(r.code).toBe(1);
    expect(r.out).toContain('must match');
  });
});

describe('git sources', () => {
  /** A repo with skills/greeter tagged v1.0.0 and v1.1.0. */
  function tagged(): string {
    const repo = tmpDir();
    git(repo, 'init', '-q', '-b', 'main');
    writeSkill(path.join(repo, 'skills/greeter'), 'greeter', { version: '1.0.0' });
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'v1');
    git(repo, 'tag', 'v1.0.0');
    writeSkill(path.join(repo, 'skills/greeter'), 'greeter', { version: '1.1.0', description: 'Second version.' });
    git(repo, 'commit', '-q', '-am', 'v1.1');
    git(repo, 'tag', '-a', 'v1.1.0', '-m', 'v1.1.0');
    return `file://${repo}`;
  }

  test('installs the newest tag by default, an older one with --version, and updates', () => {
    const url = tagged();
    const proj = project('.claude');
    const home = tmpDir();
    expect(cli(['add', url, '--yes', '--version', '1.0.0'], { cwd: proj, home }).code).toBe(0);
    expect(lockOf(proj).skills.greeter).toMatchObject({ version: '1.0.0', source: { type: 'git', ref: 'v1.0.0', subpath: 'skills/greeter' } });

    const update = cli(['update', '--yes'], { cwd: proj, home });
    expect(update.code).toBe(0);
    expect(update.out).toContain('greeter 1.0.0 → 1.1.0');
    expect(fs.readFileSync(path.join(proj, '.claude/skills/greeter/SKILL.md'), 'utf8')).toContain('Second version.');
    expect(cli(['update', '--yes'], { cwd: proj, home }).out).toContain('Everything is up to date');
  });

  test('a repo without tags installs its latest commit and updates by commit', () => {
    const repo = tmpDir();
    git(repo, 'init', '-q', '-b', 'main');
    writeSkill(repo, 'rooted', { version: null });
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'one');
    const proj = project('.claude');
    const home = tmpDir();
    expect(cli(['add', `file://${repo}`, '--yes'], { cwd: proj, home }).code).toBe(0);
    const first = lockOf(proj).skills.rooted;
    expect(first).toMatchObject({ version: null, source: { subpath: '' } });

    fs.appendFileSync(path.join(repo, 'SKILL.md'), '\nMore.\n');
    git(repo, 'commit', '-q', '-am', 'two');
    expect(cli(['update', 'rooted', '--yes'], { cwd: proj, home }).code).toBe(0);
    expect(lockOf(proj).skills.rooted.source.commit).not.toBe(first.source.commit);
  });
});

describe('init and validate', () => {
  test('init creates a skill that validates and exports', () => {
    const cwd = tmpDir();
    const home = tmpDir();
    const r = cli(['init', 'my-skill', '--description', 'Does a thing. Use when asked.'], { cwd, home });
    expect(r.code).toBe(0);
    expect(fs.readFileSync(path.join(cwd, 'my-skill/skill.yaml'), 'utf8')).toContain('version: 1.0.0');
    expect(cli(['validate', 'my-skill'], { cwd, home }).out).toContain('my-skill@1.0.0 is valid');
    expect(cli(['export', 'my-skill'], { cwd, home }).code).toBe(0);
    expect(fs.existsSync(path.join(cwd, 'my-skill-1.0.0.skillpkg'))).toBe(true);
  });

  test('init adopts a folder that already has a SKILL.md', () => {
    const cwd = tmpDir();
    writeSkill(path.join(cwd, 'legacy'), 'legacy', { version: null });
    expect(cli(['init', 'legacy'], { cwd, home: tmpDir() }).code).toBe(0);
    expect(fs.readFileSync(path.join(cwd, 'legacy/skill.yaml'), 'utf8')).toContain('displayName: Legacy');
  });

  test('validate lists every problem and exits 1', () => {
    const dir = path.join(tmpDir(), 'Bad');
    writeSkill(dir, 'Bad', { version: '1' });
    const r = cli(['validate', dir, '--json'], { cwd: tmpDir(), home: tmpDir() });
    expect(r.code).toBe(1);
    const report = JSON.parse(r.out);
    expect(report.ok).toBe(false);
    expect(report.errors.length).toBeGreaterThanOrEqual(2);
  });

  test('validate --against requires a version above the published tags', () => {
    const repo = tmpDir();
    git(repo, 'init', '-q');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'x');
    git(repo, 'tag', 'greeter@1.0.0');
    const r = cli(['validate', GREETER, '--against', repo], { cwd: tmpDir(), home: tmpDir() });
    expect(r.code).toBe(1);
    expect(r.out).toContain('must be higher than the latest release (1.0.0)');
  });
});

describe('add without a source, upgrade vs update', () => {
  test('add with no source and no terminal says what to pass', () => {
    const r = cli(['add'], { cwd: tmpDir(), home: tmpDir() });
    expect(r.code).toBe(1);
    expect(r.out).toContain('Say what to add');
  });

  test('a skill reachable through a symlink is listed once', () => {
    const proj = project('.claude');
    writeSkill(path.join(proj, '.agents/skills/solo'), 'solo');
    fs.mkdirSync(path.join(proj, '.claude/skills'), { recursive: true });
    fs.symlinkSync('../../.agents/skills/solo', path.join(proj, '.claude/skills/solo'));
    const r = cli(['add', '.', '--yes', '--dry-run'], { cwd: proj, home: tmpDir() });
    expect(r.out).toContain('Found 1 skill');
  });

  test('upgrade is for the tool, update is for skills', () => {
    const help = cli(['--help'], { cwd: tmpDir(), home: tmpDir() }).out;
    expect(help).toMatch(/upgrade \[options\]\s+upgrade skill-manager itself/);
    expect(help).toMatch(/update \[options\] \[name\]\s+update installed skills/);
    expect(help).not.toContain('update|upgrade');
  });
});
