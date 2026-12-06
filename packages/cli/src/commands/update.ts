import semver from 'semver';
import type { LockEntry, Scope } from '../types.ts';
import { getAdapter } from '../core/agents/registry.ts';
import type { AgentAdapter } from '../core/agents/types.ts';
import { UserError } from '../core/errors.ts';
import { type Candidate, type Cleanups, fetchGitSkill, fetchRegistrySkill } from '../core/fetchers.ts';
import { lsRemoteCommit, lsRemoteTags } from '../core/git.ts';
import { applyInstall, type InstallPlan, methodOf, planInstall } from '../core/install.ts';
import { findLockKey, lockFilePath, readLock, writeLock } from '../core/lockfile.ts';
import { fetchIndex, type RegistryIndex } from '../core/registry.ts';
import { decide, task, ui } from '../core/ui.ts';
import { newestStable, versionsFromTags } from '../core/version.ts';
import { checkCliVersion, confirmPlans, scopeRoot, showInstalled, showPlans, showSafety } from './shared.ts';

export interface UpdateOptions {
  all?: boolean;
  scope?: Scope;
  dir?: string;
  yes?: boolean;
  force?: boolean;
  dryRun?: boolean;
  refresh?: boolean;
}

interface Pending {
  key: string;
  entry: LockEntry;
  from: string;
  to: string;
  load: (cleanups: Cleanups) => Promise<Candidate>;
}

const isSha = (ref: string) => /^[0-9a-f]{40}$/i.test(ref);

export async function updateCommand(name: string | undefined, opts: UpdateOptions): Promise<void> {
  ui.intro();
  const scope = opts.scope ?? 'project';
  const root = scopeRoot(scope, opts);
  const lockFile = lockFilePath(scope, root);
  const lock = readLock(lockFile);
  const keys = name ? [findLockKey(lock, name) ?? missing(name)] : Object.keys(lock.skills);
  if (!keys.length) {
    ui.outro('No skills installed here.');
    return;
  }

  const notes: string[] = [];
  const pending: Pending[] = [];
  const indexes = new Map<string, RegistryIndex>();
  await task('Checking for updates', async () => {
    for (const key of keys) {
      const entry = lock.skills[key]!;
      const src = entry.source;
      if (src.type === 'registry') {
        if (!indexes.has(src.registry)) indexes.set(src.registry, (await fetchIndex(src.registry, { refresh: opts.refresh })).index);
        const latest = indexes.get(src.registry)!.skills[key];
        if (!latest) notes.push(`${key}: no longer in the registry`);
        else if (entry.version && semver.gt(latest.latest, entry.version)) {
          const pkg = latest.versions[latest.latest]?.package;
          pending.push({ key, entry, from: entry.version, to: latest.latest, load: (c) => fetchRegistrySkill(src.registry, key, latest.latest, pkg, c) });
        }
      } else if (src.type === 'git') {
        if (entry.version) {
          const tags = await lsRemoteTags(src.url);
          let found = versionsFromTags(tags, key);
          if (!found.length) found = versionsFromTags(tags);
          const newest = newestStable(found.map((f) => f.version));
          if (newest && semver.gt(newest, entry.version)) {
            const tag = found.find((f) => f.version === newest)!.tag;
            pending.push({
              key,
              entry,
              from: entry.version,
              to: newest,
              load: async (c) => {
                const { skill, commit } = await fetchGitSkill(src.url, tag, src.subpath, c);
                return { skill, source: { ...src, ref: tag, commit }, version: newest, origin: `${src.url}#${tag}`, official: false, verified: false };
              },
            });
          }
        } else if (src.ref && isSha(src.ref)) {
          notes.push(`${key}: pinned to commit ${src.ref.slice(0, 7)}`);
        } else {
          const head = await lsRemoteCommit(src.url, src.ref);
          if (head !== src.commit) {
            pending.push({
              key,
              entry,
              from: src.commit.slice(0, 7),
              to: head.slice(0, 7),
              load: async (c) => {
                const { skill, commit } = await fetchGitSkill(src.url, src.ref, src.subpath, c);
                return { skill, source: { ...src, commit }, version: null, origin: src.url, official: false, verified: false };
              },
            });
          }
        }
      } else {
        notes.push(`${key}: installed from a ${src.type}; run "skill-manager add" again to change it`);
      }
    }
  });
  for (const note of notes) ui.info(note);
  if (!pending.length) {
    ui.outro('Everything is up to date.');
    return;
  }

  let chosen = pending;
  if (!name && !opts.all && !opts.yes) {
    const picked = await decide<string[]>(undefined, {
      flag: '--all',
      what: 'which skills to update',
      ask: () =>
        ui.multiselect(
          'Update which skills?',
          pending.map((p) => ({ value: p.key, label: p.key, hint: `${p.from} → ${p.to}` })),
          pending.map((p) => p.key),
        ),
    });
    chosen = pending.filter((p) => picked.includes(p.key));
  }

  const cleanups: Cleanups = [];
  try {
    const candidates: Candidate[] = [];
    const plans: InstallPlan[] = [];
    for (const p of chosen) {
      const c = await task(`Fetching ${p.key} ${p.to}`, () => p.load(cleanups));
      checkCliVersion(c);
      const agents = p.entry.installs.map((i) => getAdapter(i.agent)).filter((a): a is AgentAdapter => !!a);
      plans.push(planInstall({ skill: c.skill, source: c.source, version: c.version, package: c.package, agents, scope, projectDir: root, lock, method: methodOf(p.entry) }));
      candidates.push(c);
    }
    showPlans(plans, candidates);
    const risk = showSafety(candidates);
    if (opts.dryRun) {
      ui.outro('Dry run: nothing was written.');
      return;
    }
    await confirmPlans(plans, opts, 'Update', risk);
    for (const plan of plans) lock.skills[plan.skill.meta.slug] = applyInstall(plan);
    writeLock(lockFile, lock);
    showInstalled(plans);
    ui.outro(`Updated ${chosen.map((p) => `${p.key} ${p.from} → ${p.to}`).join(', ')}`);
  } finally {
    for (const dispose of cleanups) dispose();
  }
}

function missing(name: string): never {
  throw new UserError(`${name} isn't installed here.`, 'See what is installed: skill-manager list');
}
