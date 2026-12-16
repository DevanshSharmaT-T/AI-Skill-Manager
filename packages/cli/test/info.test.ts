import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { addCommand } from '../src/commands/add.ts';
import { infoCommand } from '../src/commands/info.ts';
import { packSkill } from '../src/core/archive.ts';
import { buildIndex } from '../src/core/indexer.ts';
import { loadSkillDir } from '../src/core/manifest.ts';
import { DEFAULT_REGISTRY, indexUrl, type RegistryIndex } from '../src/core/registry.ts';
import { GREETER, tmpDir, writeSkill } from './helpers.ts';

// eslint-disable-next-line no-control-regex
const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');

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

async function output(fn: () => Promise<void>): Promise<string> {
  const log = spyOn(console, 'log');
  try {
    await fn();
    return plain(log.mock.calls.flat().join('\n'));
  } finally {
    log.mockRestore();
  }
}

describe('info', () => {
  test('shows a registry skill with its instructions, files and safety check', async () => {
    const out = await output(() => infoCommand('Greeter', { dir: proj }));
    expect(out).toContain('Greeter  v1.0.0');
    expect(out).toContain('greeter · by Test Author');
    expect(out).toContain('Greets the user in the style they ask for.');
    expect(out).toContain('What it does');
    expect(out).toContain('run scripts/greet.sh <name> and show its');
    expect(out).toContain('scripts/greet.sh');
    expect(out).toContain('checksum verified');
    expect(out).toContain('Install: skill-manager add greeter');
    // The "# Greeter" heading repeats the title, so it's left out.
    expect(out.match(/Greeter/g)).toHaveLength(1);
  });

  test('prefers the installed copy and says where it is', async () => {
    await addCommand('greeter', { yes: true, agent: ['claude-code'], dir: proj });
    const out = await output(() => infoCommand('greeter', { dir: proj }));
    expect(out).toMatch(/Installed\s+Claude Code\s+\.claude\/skills\/greeter/);
    expect(out).toContain('Versions');
    expect(out).not.toContain('Install: skill-manager add');
  });

  test('shows a hand-written skill even when the registry is unreachable', async () => {
    writeSkill(path.join(proj, '.claude/skills/notes'), 'notes', { version: null, description: 'Takes notes.' });
    routes[indexUrl(DEFAULT_REGISTRY)] = () => {
      throw new TypeError('fetch failed');
    };
    const out = await output(() => infoCommand('notes', { dir: proj }));
    expect(out).toContain('notes');
    expect(out).toContain('Takes notes.');
    expect(out).toContain("couldn't reach the registry");
  });

  test('--json has the metadata, instructions and file list', async () => {
    const json = JSON.parse(await output(() => infoCommand('greeter', { dir: proj, json: true })));
    expect(json).toMatchObject({ slug: 'greeter', version: '1.0.0', installed: null, registry: { latest: '1.0.0' } });
    expect(json.instructions).toContain('scripts/greet.sh');
    expect(json.files.map((f: { path: string }) => f.path)).toContain('scripts/greet.sh');
  });

  test('suggests the skill a typo meant', async () => {
    expect(infoCommand('greter', { dir: proj })).rejects.toMatchObject({ hint: 'Did you mean: greeter?' });
  });
});
