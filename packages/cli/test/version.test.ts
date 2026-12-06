import { expect, test } from 'bun:test';
import { newestStable, parseSkillTag, pickVersion, versionsFromTags } from '../src/core/version.ts';

test('per-skill tags are matched exactly and sorted newest first', () => {
  const tags = ['greeter@1.0.0', 'greeter@1.10.0', 'greeter@1.2.0', 'greeter-extra@9.0.0', 'v3.0.0', 'greeter@bad'];
  expect(versionsFromTags(tags, 'greeter').map((t) => t.version)).toEqual(['1.10.0', '1.2.0', '1.0.0']);
});

test('plain semver tags are used without a slug', () => {
  expect(versionsFromTags(['v1.0.0', '2.0.0', 'latest', 'greeter@5.0.0'])).toEqual([
    { tag: '2.0.0', version: '2.0.0' },
    { tag: 'v1.0.0', version: '1.0.0' },
  ]);
});

test('newestStable skips pre-releases unless that is all there is', () => {
  expect(newestStable(['1.0.0', '2.0.0-beta.1', '1.5.0'])).toBe('1.5.0');
  expect(newestStable(['2.0.0-beta.1'])).toBe('2.0.0-beta.1');
});

test('pickVersion prefers an exact match, then a range', () => {
  expect(pickVersion(['1.0.0', '1.2.3', '2.0.0'], '1.2.3')).toBe('1.2.3');
  expect(pickVersion(['1.0.0', '1.2.3', '2.0.0'], '^1')).toBe('1.2.3');
  expect(pickVersion(['1.0.0'], '^3')).toBeUndefined();
});

test('parseSkillTag needs a valid slug and an exact version', () => {
  expect(parseSkillTag('my-skill@1.2.0')).toEqual({ slug: 'my-skill', version: '1.2.0' });
  expect(parseSkillTag('My_Skill@1.2.0')).toBeNull();
  expect(parseSkillTag('my-skill@v1.2.0')).toBeNull();
});
