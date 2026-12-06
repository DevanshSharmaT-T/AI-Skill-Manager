import fs from 'node:fs';
import path from 'node:path';
import type { LoadedSkill, LockEntry, LockInstall, Lockfile, Scope, SkillSource } from '../types.ts';
import { getAdapter, sharedSkillsDir } from './agents/registry.ts';
import type { AgentAdapter } from './agents/types.ts';
import { assertInside, hashDir, isLinkTo, linkDir, pathExists, writeSkillFiles } from './fsutil.ts';
import { findLockKey, installDir, sameSource } from './lockfile.ts';
import { toPosix } from './paths.ts';

/** What is already in a target folder: nothing, our own unchanged install, our install with local edits, or a folder we never installed. */
export type Conflict = 'none' | 'managed' | 'edited' | 'untracked';

/** copy: files written here. link: a symlink to `linkTo`. self: this folder is the skill's own source; nothing is written. */
export type InstallKind = 'copy' | 'link' | 'self';

export type InstallMethod = 'symlink' | 'copy';

export interface PlannedDir {
  dir: string;
  agents: AgentAdapter[];
  conflict: Conflict;
  kind: InstallKind;
  linkTo?: string;
}

export interface InstallPlan {
  skill: LoadedSkill;
  source: SkillSource;
  version: string | null;
  package?: { url: string; sha256: string };
  scope: Scope;
  projectDir: string;
  dirs: PlannedDir[];
  /** Agents that were already installed and are updated along with the requested ones. */
  carriedAgents: AgentAdapter[];
  /** The existing lock entry when it came from a different source. */
  replaces?: LockEntry;
  /** Folders of the replaced install that the new install doesn't reuse. */
  removeDirs: string[];
}

/**
 * Decides where a skill goes. With the symlink method, one folder gets the files (the shared
 * .agents/skills when a chosen agent reads it) and the other agents' folders link to it. A skill
 * whose source folder is in the project (`sourceDir`) isn't copied at all: agents link to it.
 */
export function planInstall(args: {
  skill: LoadedSkill;
  source: SkillSource;
  version: string | null;
  package?: { url: string; sha256: string };
  agents: AgentAdapter[];
  scope: Scope;
  projectDir: string;
  lock: Lockfile;
  method?: InstallMethod;
  sourceDir?: string;
}): InstallPlan {
  const { skill, scope, projectDir, lock } = args;
  const key = findLockKey(lock, skill.meta.slug);
  const existing = key ? lock.skills[key] : undefined;
  const replaces = existing && !sameSource(existing.source, args.source) ? existing : undefined;

  // One version per skill per project: agents that already have this skill get the same version.
  const agents = [...args.agents];
  const carriedAgents: AgentAdapter[] = [];
  if (existing && !replaces) {
    for (const inst of existing.installs) {
      const adapter = getAdapter(inst.agent);
      if (adapter && !agents.includes(adapter)) {
        agents.push(adapter);
        carriedAgents.push(adapter);
      }
    }
  }

  const byDir = new Map<string, AgentAdapter[]>();
  for (const adapter of agents) {
    const root = adapter.skillsDir(scope, projectDir);
    const dir = path.join(root, skill.meta.slug);
    assertInside(root, dir);
    byDir.set(dir, [...(byDir.get(dir) ?? []), adapter]);
  }

  const shared = path.join(sharedSkillsDir(scope, projectDir), skill.meta.slug);
  let target: string | undefined = args.sourceDir;
  if (!target && args.method !== 'copy' && byDir.size > 1) target = byDir.has(shared) ? shared : [...byDir.keys()][0];

  const tracked = new Map<string, string>();
  for (const inst of existing?.installs ?? []) tracked.set(installDir(inst, scope, projectDir), inst.filesHash);

  const dirs: PlannedDir[] = [...byDir].map(([dir, dirAgents]) => {
    const kind: InstallKind = dir === args.sourceDir ? 'self' : target && dir !== target ? 'link' : 'copy';
    if (kind === 'self') return { dir, agents: dirAgents, conflict: 'none', kind };
    if (kind === 'link' && isLinkTo(dir, target!)) return { dir, agents: dirAgents, conflict: 'managed', kind, linkTo: target };
    const onDisk = hashDir(dir);
    const expected = tracked.get(dir);
    const conflict: Conflict = onDisk === null ? 'none' : expected === undefined ? 'untracked' : expected === onDisk ? 'managed' : 'edited';
    return { dir, agents: dirAgents, conflict, kind, ...(kind === 'link' ? { linkTo: target } : {}) };
  });

  const removeDirs = replaces
    ? [...new Set(replaces.installs.map((i) => installDir(i, scope, projectDir)))].filter((d) => !byDir.has(d))
    : [];

  return {
    skill,
    source: args.source,
    version: args.version,
    ...(args.package ? { package: args.package } : {}),
    scope,
    projectDir,
    dirs,
    carriedAgents,
    replaces,
    removeDirs,
  };
}

export function applyInstall(plan: InstallPlan): LockEntry {
  const lockPath = (dir: string) => (plan.scope === 'global' ? dir : toPosix(path.relative(plan.projectDir, dir)));
  for (const dir of plan.removeDirs) fs.rmSync(dir, { recursive: true, force: true });
  // Copies first, so links never point at a folder that doesn't exist yet.
  const ordered = [...plan.dirs].sort((a, b) => Number(a.kind === 'link') - Number(b.kind === 'link'));
  const installs: LockInstall[] = [];
  for (const { dir, agents, kind, linkTo } of ordered) {
    if (kind !== 'self') {
      // rmSync on a symlink removes only the link, never the folder it points to.
      fs.rmSync(dir, { recursive: true, force: true });
      if (kind === 'link') linkDir(linkTo!, dir);
      else writeSkillFiles(dir, plan.skill.files);
    }
    const filesHash = hashDir(dir)!;
    for (const agent of agents) {
      installs.push({ agent: agent.id, path: lockPath(dir), filesHash, ...(linkTo ? { linkTo: lockPath(linkTo) } : {}) });
    }
  }
  return {
    source: plan.source,
    version: plan.version,
    ...(plan.package ? { package: plan.package } : {}),
    scope: plan.scope,
    installs,
  };
}

export type InstallStatus = 'ok' | 'missing' | 'edited';

/** The folder of a skill whose source is a local folder, if this install is that folder itself. */
export function isSourceFolder(entry: LockEntry, inst: LockInstall, scope: Scope, projectDir: string): boolean {
  return entry.source.type === 'folder' && path.resolve(projectDir, entry.source.path) === installDir(inst, scope, projectDir);
}

/** Whether an install still matches the lockfile. Links only need to point at their target. */
export function installStatus(entry: LockEntry, inst: LockInstall, scope: Scope, projectDir: string): InstallStatus {
  const dir = installDir(inst, scope, projectDir);
  if (isSourceFolder(entry, inst, scope, projectDir)) return fs.existsSync(dir) ? 'ok' : 'missing';
  if (inst.linkTo) {
    if (isLinkTo(dir, path.resolve(projectDir, inst.linkTo))) return 'ok';
    return pathExists(dir) && fs.existsSync(dir) ? 'edited' : 'missing';
  }
  const onDisk = hashDir(dir);
  return onDisk === null ? 'missing' : onDisk === inst.filesHash ? 'ok' : 'edited';
}

/** The method an existing install used, so updates keep it. */
export function methodOf(entry: LockEntry): InstallMethod {
  return entry.installs.some((i) => i.linkTo) ? 'symlink' : 'copy';
}
