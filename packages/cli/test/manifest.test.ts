import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { parseFrontmatter, readSkillMeta, writeSkillYamlVersion } from '../src/core/manifest.ts';
import { validateSkillDir } from '../src/core/validate.ts';
import { GREETER, tmpDir, writeSkill } from './helpers.ts';

describe('parseFrontmatter', () => {
  test('reads the header and body', () => {
    expect(parseFrontmatter('---\nname: a\ndescription: b\n---\nbody\n')).toEqual({ data: { name: 'a', description: 'b' }, body: 'body\n' });
  });
  test('handles CRLF line endings', () => {
    expect(parseFrontmatter('---\r\nname: a\r\n---\r\nbody')?.data).toEqual({ name: 'a' });
  });
  test('returns null without a header', () => expect(parseFrontmatter('# Just markdown')).toBeNull());
});

describe('readSkillMeta', () => {
  test('merges SKILL.md and skill.yaml', () => {
    const { meta, errors } = readSkillMeta(GREETER, { requireSkillYaml: true });
    expect(errors).toEqual([]);
    expect(meta).toMatchObject({ slug: 'greeter', version: '1.0.0', displayName: 'Greeter', tags: ['example'] });
  });

  test('skill.yaml is optional for installing but required for publishing', () => {
    const dir = writeSkill(path.join(tmpDir(), 'plain'), 'plain', { version: null });
    expect(readSkillMeta(dir, { requireSkillYaml: false }).meta?.slug).toBe('plain');
    expect(readSkillMeta(dir, { requireSkillYaml: true }).errors[0]).toContain('skill-manager init');
  });

  test('reports a bad name and a typo in skill.yaml together', () => {
    const dir = path.join(tmpDir(), 'Bad_Name');
    writeSkill(dir, 'Bad_Name');
    fs.writeFileSync(path.join(dir, 'skill.yaml'), 'version: 1.0.0\nagent: [cursor]\n');
    const { meta, errors } = readSkillMeta(dir, { requireSkillYaml: true });
    expect(meta).toBeUndefined();
    expect(errors.join('\n')).toContain('SKILL.md: name');
    expect(errors.join('\n')).toContain('agent');
  });

  test('rejects versions that are not exact semver', () => {
    const dir = writeSkill(path.join(tmpDir(), 'v'), 'v', { version: 'v1.0' });
    expect(readSkillMeta(dir, { requireSkillYaml: true }).errors.join()).toContain('version');
  });
});

describe('validateSkillDir', () => {
  test('accepts the fixture', async () => {
    const result = await validateSkillDir(GREETER);
    expect(result.errors).toEqual([]);
    expect(result.files.map((f) => f.path)).toEqual(['SKILL.md', 'scripts/greet.sh', 'skill.yaml']);
  });

  test('requires the folder name to match the skill name', async () => {
    const dir = writeSkill(path.join(tmpDir(), 'folder'), 'other');
    expect((await validateSkillDir(dir)).errors.join()).toContain('must match');
  });

  test('rejects assets patterns that leave the folder', async () => {
    const dir = writeSkill(path.join(tmpDir(), 'esc'), 'esc');
    fs.appendFileSync(path.join(dir, 'skill.yaml'), 'assets: ["../outside/**"]\n');
    expect((await validateSkillDir(dir)).errors.join()).toContain('must stay inside');
  });

  test('rejects symlinks', async () => {
    const dir = writeSkill(path.join(tmpDir(), 'link'), 'link');
    fs.symlinkSync('/etc/passwd', path.join(dir, 'passwd'));
    expect((await validateSkillDir(dir)).errors.join()).toContain('Symlinks');
  });

  test('rejects skills over 10 MB', async () => {
    const dir = writeSkill(path.join(tmpDir(), 'big'), 'big');
    fs.writeFileSync(path.join(dir, 'blob.bin'), Buffer.alloc(11 * 1024 * 1024));
    expect((await validateSkillDir(dir)).errors.join()).toContain('the limit is');
  });

  test('only ships SKILL.md, skill.yaml and the assets globs when assets is set', async () => {
    const dir = writeSkill(path.join(tmpDir(), 'picky'), 'picky', { files: { 'scripts/a.sh': 'a', 'notes/draft.md': 'x' } });
    fs.appendFileSync(path.join(dir, 'skill.yaml'), 'assets: ["scripts"]\n');
    expect((await validateSkillDir(dir)).files.map((f) => f.path)).toEqual(['SKILL.md', 'scripts/a.sh', 'skill.yaml']);
  });
});

test('writeSkillYamlVersion keeps comments', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'skill.yaml'), '# keep me\nversion: 1.0.0 # and me\ntags: []\n');
  writeSkillYamlVersion(dir, '1.1.0');
  expect(fs.readFileSync(path.join(dir, 'skill.yaml'), 'utf8')).toBe('# keep me\nversion: 1.1.0 # and me\ntags: []\n');
});
