import { describe, expect, test } from 'bun:test';
import { resolveInput } from '../src/core/source.ts';

describe('resolveInput', () => {
  const cases: [string, object][] = [
    ['caveman', { kind: 'registry', name: 'caveman' }],
    ['Caveman', { kind: 'registry', name: 'caveman' }],
    ['caveman@1.2.0', { kind: 'registry', name: 'caveman', version: '1.2.0' }],
    ['./skills/foo', { kind: 'folder', path: '/work/skills/foo' }],
    ['../foo', { kind: 'folder', path: '/foo' }],
    ['/abs/foo', { kind: 'folder', path: '/abs/foo' }],
    ['foo-1.0.0.skillpkg', { kind: 'package-file', path: '/work/foo-1.0.0.skillpkg' }],
    ['https://example.com/foo-1.0.0.skillpkg', { kind: 'package-url', url: 'https://example.com/foo-1.0.0.skillpkg' }],
    ['owner/repo', { kind: 'git', url: 'https://github.com/owner/repo.git', ref: undefined }],
    ['owner/repo#v1.0.0', { kind: 'git', url: 'https://github.com/owner/repo.git', ref: 'v1.0.0' }],
    ['https://github.com/o/r', { kind: 'git', url: 'https://github.com/o/r', ref: undefined }],
    ['https://github.com/o/r/tree/main/skills/foo', { kind: 'git', url: 'https://github.com/o/r.git', ref: 'main', subpath: 'skills/foo' }],
    ['https://github.com/o/r/blob/dev/skills/foo/SKILL.md', { kind: 'git', url: 'https://github.com/o/r.git', ref: 'dev', subpath: 'skills/foo' }],
    ['git@github.com:o/r.git', { kind: 'git', url: 'git@github.com:o/r.git', ref: undefined }],
    ['file:///tmp/repo.git#v1.0.0', { kind: 'git', url: 'file:///tmp/repo.git', ref: 'v1.0.0' }],
  ];
  for (const [input, expected] of cases) {
    test(input, () => expect(resolveInput(input, '/work')).toEqual(expected as never));
  }

  test('rejects empty input', () => expect(() => resolveInput('  ', '/work')).toThrow('Say what to add'));
});
