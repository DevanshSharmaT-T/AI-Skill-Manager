import fs from 'node:fs';
import pc from 'picocolors';
import type { Scope } from '../types.ts';
import { agentIds } from '../core/agents/registry.ts';
import { installStatus } from '../core/install.ts';
import { describeSource, installDir, lockFilePath, readLock } from '../core/lockfile.ts';
import { displayPath } from '../core/paths.ts';
import { fetchIndex, registryRepo } from '../core/registry.ts';
import { type FoundSkill, scanSkills, skillRoots } from '../core/scan.ts';
import { printTable } from '../core/ui.ts';

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
import { scopeRoot } from './shared.ts';

export interface ListOptions {
  available?: boolean;
  scope?: Scope;
  dir?: string;
  json?: boolean;
  refresh?: boolean;
}

const realpath = (p: string) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};

export async function listCommand(opts: ListOptions): Promise<void> {
  if (opts.available) return listAvailable(opts);

  const scopes: Scope[] = opts.scope ? [opts.scope] : ['project', 'global'];
  const json: Record<string, unknown> = {};
  let printed = false;
  for (const scope of scopes) {
    const root = scopeRoot(scope, opts);
    const lock = readLock(lockFilePath(scope, root));
    const entries = Object.entries(lock.skills);

    // Skills sitting in agent folders that skill-manager didn't install (hand-written, or created by `init` for one agent).
    const tracked = new Set(entries.flatMap(([, e]) => e.installs.map((i) => realpath(installDir(i, scope, root)))));
    entries.forEach(([name]) => tracked.add(name));
    const unmanaged = scanSkills(skillRoots(agentIds(), root, [scope])).filter((f: FoundSkill) => !tracked.has(f.dir) && !tracked.has(f.name));

    if (opts.json) {
      json[scope] = { installed: lock.skills, unmanaged: unmanaged.map((f) => ({ name: f.name, dir: f.dir, places: f.places })) };
      continue;
    }
    if (!entries.length && !unmanaged.length) continue;
    if (printed) console.log();
    printed = true;
    console.log(`${pc.bold(pc.yellow(scope === 'global' ? 'Global' : 'Project'))} ${pc.dim(scope === 'global' ? '~' : displayPath(root))}\n`);
    if (entries.length) {
      printTable(
        ['NAME', 'VERSION', 'AGENTS', 'SOURCE'],
        entries.map(([name, e]) => [
          pc.bold(pc.cyan(name)),
          pc.green(e.version ?? (e.source.type === 'git' ? e.source.commit.slice(0, 7) : '-')),
          e.installs
            .map((i) => {
              const status = installStatus(e, i, scope, root);
              return pc.magenta(i.agent) + (status === 'missing' ? pc.red(' (missing)') : status === 'edited' ? pc.yellow(' (edited)') : i.linkTo ? pc.dim(' (linked)') : '');
            })
            .join(', '),
          pc.gray(describeSource(e.source)),
        ]),
      );
    }
    if (unmanaged.length) {
      if (entries.length) console.log();
      console.log(`${pc.bold('Also in your agent folders')} ${pc.dim('(not managed by skill-manager)')}\n`);
      printTable(
        ['NAME', 'WHERE', 'DESCRIPTION'],
        unmanaged.map((f) => [pc.bold(pc.cyan(f.name)), pc.magenta(f.places.join(', ')), pc.gray(oneLine(f.description ?? ''))]),
      );
    }
  }
  if (opts.json) console.log(JSON.stringify(json, null, 2));
  else if (!printed) console.log('No skills here yet. Browse the registry with: skill-manager list --available');
}

async function listAvailable(opts: ListOptions): Promise<void> {
  const repo = registryRepo();
  const { index, stale } = await fetchIndex(repo, { refresh: opts.refresh });
  if (opts.json) {
    console.log(JSON.stringify(index.skills, null, 2));
    return;
  }
  const rows = Object.entries(index.skills).map(([slug, s]) => [pc.bold(pc.cyan(slug)), pc.green(s.latest), pc.gray(oneLine(s.description))]);
  if (!rows.length) {
    console.log(`No skills published in ${repo} yet.`);
    return;
  }
  console.log(pc.bold(`Skills in ${repo}`) + (stale ? pc.dim(' (cached: the registry is unreachable)') : ''));
  printTable(['NAME', 'LATEST', 'DESCRIPTION'], rows);
  console.log(pc.dim('\nInstall one with: skill-manager add <name>'));
}
