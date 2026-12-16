import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { complete } from '../src/commands/completion.ts';
import { buildProgram } from '../src/cli.ts';
import { packSkill } from '../src/core/archive.ts';
import { installCompletion, skillCandidates } from '../src/core/completion.ts';
import { buildIndex } from '../src/core/indexer.ts';
import { loadSkillDir } from '../src/core/manifest.ts';
import { DEFAULT_REGISTRY, indexUrl, type RegistryIndex } from '../src/core/registry.ts';
import { PATH_MARKER } from '../src/core/shellpath.ts';
import { GREETER, tmpDir, writeSkill } from './helpers.ts';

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

describe('tab completion', () => {
  test('lists local skills and registry skills for info', async () => {
    writeSkill(path.join(proj, '.claude/skills/notes'), 'notes', { version: null, description: 'Takes notes.' });
    const items = await skillCandidates(proj, { local: true, registry: true });
    expect(items).toEqual([
      { value: 'greeter', description: expect.stringContaining('Athenaeum: Greets the user') },
      { value: 'notes', description: 'local: Takes notes.' },
    ]);
  });

  test('answers the shell with commands, then skill names', async () => {
    const write = spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      await complete(buildProgram(), ['in']);
      expect(String(write.mock.calls.at(-1)?.[0])).toContain('info\tshow everything about a skill');
      const cwd = process.cwd();
      process.chdir(proj);
      try {
        await complete(buildProgram(), ['info', '']);
      } finally {
        process.chdir(cwd);
      }
      expect(String(write.mock.calls.at(-1)?.[0])).toContain('greeter\tAthenaeum: ');
    } finally {
      write.mockRestore();
    }
  });

  test('installs into .zshrc once, and fish without touching a startup file', () => {
    const home = tmpDir();
    const data = path.join(home, '.local/share/skill-manager');
    const first = installCompletion('zsh', {}, 'linux', home, data);
    expect(first).toEqual({ scriptFile: path.join(data, 'completion.zsh'), rcFile: path.join(home, '.zshrc'), written: true });
    expect(fs.readFileSync(path.join(home, '.zshrc'), 'utf8')).toContain(`. "$HOME/.local/share/skill-manager/completion.zsh" ${PATH_MARKER}`);
    expect(installCompletion('zsh', {}, 'linux', home, data).written).toBe(false);
    expect(fs.readFileSync(path.join(home, '.zshrc'), 'utf8').split(PATH_MARKER)).toHaveLength(2);

    const fish = installCompletion('fish', {}, 'linux', home, data);
    expect(fish.scriptFile).toBe(path.join(home, '.config/fish/completions/skill-manager.fish'));
    expect(fish.rcFile).toBeUndefined();
  });
});
