import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { addCommand } from '../src/commands/add.ts';
import { listCommand } from '../src/commands/list.ts';
import { packSkill } from '../src/core/archive.ts';
import { buildIndex } from '../src/core/indexer.ts';
import { loadSkillDir } from '../src/core/manifest.ts';
import { DEFAULT_REGISTRY, indexUrl, type RegistryIndex } from '../src/core/registry.ts';
import { GREETER, readJson, tmpDir } from './helpers.ts';

const realFetch = globalThis.fetch;
let routes: Record<string, () => Response> = {};
let index: RegistryIndex;
let pkg: Uint8Array;

beforeAll(async () => {
  pkg = packSkill(await loadSkillDir(GREETER, { requireSkillYaml: true }), { tag: 'greeter@1.0.0' }, '2026-12-04T00:00:00Z');
  const skillsDir = tmpDir();
  fs.cpSync(GREETER, path.join(skillsDir, 'greeter'), { recursive: true });
  index = buildIndex({ repo: DEFAULT_REGISTRY, skillsDir, packages: [pkg] });
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    return routes[url]?.() ?? new Response('Not Found', { status: 404 });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

let proj: string;
beforeEach(() => {
  process.env.HOME = tmpDir();
  process.env.XDG_CACHE_HOME = '';
  process.env.XDG_CONFIG_HOME = '';
  proj = tmpDir();
  routes = {
    [indexUrl(DEFAULT_REGISTRY)]: () => Response.json(index),
    [index.skills.greeter!.versions['1.0.0']!.package.url]: () => new Response(pkg),
  };
});

describe('installing from the registry', () => {
  test('finds a skill by name in any case and verifies its checksum', async () => {
    await addCommand('Greeter', { yes: true, agent: ['claude-code'], dir: proj });
    expect(fs.existsSync(path.join(proj, '.claude/skills/greeter/scripts/greet.sh'))).toBe(true);
    const entry = readJson(path.join(proj, '.athenaeum/skills-lock.json')).skills.greeter;
    expect(entry).toMatchObject({ source: { type: 'registry', registry: DEFAULT_REGISTRY }, version: '1.0.0' });
    expect(entry.package.sha256).toBe(index.skills.greeter!.versions['1.0.0']!.package.sha256);
  });

  test('refuses a package whose checksum does not match the index', async () => {
    routes[index.skills.greeter!.versions['1.0.0']!.package.url] = () => new Response(packSkill({ meta: { ...index.skills.greeter!, slug: 'greeter', version: '1.0.0', tags: [], dependencies: {} }, files: [] }));
    expect(addCommand('greeter', { yes: true, agent: ['claude-code'], dir: proj })).rejects.toThrow('Checksum mismatch');
  });

  test('explains unknown names and versions', async () => {
    expect(addCommand('nope', { yes: true, agent: ['claude-code'], dir: proj })).rejects.toThrow('No skill called "nope"');
    expect(addCommand('greeter@^2', { yes: true, agent: ['claude-code'], dir: proj })).rejects.toThrow('no version matching "^2"');
  });

  test('says so when nothing has been published yet', async () => {
    routes = {};
    expect(addCommand('greeter', { yes: true, agent: ['claude-code'], dir: proj })).rejects.toThrow('has no published skills yet');
  });

  test('falls back to the cached index when GitHub is unreachable', async () => {
    await addCommand('greeter', { yes: true, agent: ['claude-code'], dir: proj });
    routes[indexUrl(DEFAULT_REGISTRY)] = () => {
      throw new TypeError('fetch failed');
    };
    const log = spyOn(console, 'log');
    await listCommand({ available: true, refresh: true });
    expect(log.mock.calls.flat().join('\n')).toContain('cached');
    log.mockRestore();
  });
});
