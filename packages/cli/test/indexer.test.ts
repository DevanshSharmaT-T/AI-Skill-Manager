import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { packSkill } from '../src/core/archive.ts';
import { sha256 } from '../src/core/fsutil.ts';
import { buildIndex } from '../src/core/indexer.ts';
import { loadSkillDir } from '../src/core/manifest.ts';
import { tmpDir, writeSkill } from './helpers.ts';

async function pkg(dir: string) {
  return packSkill(await loadSkillDir(dir, { requireSkillYaml: true }), { commit: 'c0ffee' }, '2026-12-04T00:00:00Z');
}

test('adds new versions to the previous index and refreshes details from the branch', async () => {
  const skills = tmpDir();
  const dir = writeSkill(path.join(skills, 'greeter'), 'greeter', { version: '1.0.0' });
  const v1 = await pkg(dir);
  const first = buildIndex({ repo: 'me/reg', skillsDir: skills, packages: [v1] });
  expect(first.skills.greeter).toMatchObject({ latest: '1.0.0', description: 'The greeter skill.' });
  expect(first.skills.greeter!.versions['1.0.0']!.package).toEqual({
    url: 'https://github.com/me/reg/releases/download/greeter%401.0.0/greeter-1.0.0.skillpkg',
    sha256: sha256(v1),
    size: v1.byteLength,
  });

  writeSkill(dir, 'greeter', { version: '1.1.0', description: 'Now friendlier.' });
  const second = buildIndex({ repo: 'me/reg', skillsDir: skills, previous: first, packages: [await pkg(dir)] });
  expect(Object.keys(second.skills.greeter!.versions)).toEqual(['1.1.0', '1.0.0']);
  expect(second.skills.greeter).toMatchObject({ latest: '1.1.0', description: 'Now friendlier.' });
});

test('drops skills that left the branch or were never released', async () => {
  const skills = tmpDir();
  const dir = writeSkill(path.join(skills, 'gone'), 'gone');
  const index = buildIndex({ repo: 'me/reg', skillsDir: skills, packages: [await pkg(dir)] });
  writeSkill(path.join(skills, 'unreleased'), 'unreleased');
  fs.rmSync(dir, { recursive: true });
  expect(buildIndex({ repo: 'me/reg', skillsDir: skills, previous: index, packages: [] }).skills).toEqual({});
});
