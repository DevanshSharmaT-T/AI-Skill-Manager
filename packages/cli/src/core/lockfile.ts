import fs from 'node:fs';
import path from 'node:path';
import type { LockEntry, LockInstall, Lockfile, Scope, SkillSource } from '../types.ts';
import { UserError } from './errors.ts';
import { configDir, WORKSPACE_DIR } from './paths.ts';

export function lockFilePath(scope: Scope, projectDir: string): string {
  return scope === 'global' ? path.join(configDir(), 'global-lock.json') : path.join(projectDir, WORKSPACE_DIR, 'skills-lock.json');
}

export function readLock(file: string): Lockfile {
  if (!fs.existsSync(file)) return { lockfileVersion: 1, skills: {} };
  let data: unknown;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new UserError(`Can't read ${file}: it isn't valid JSON.`);
  }
  const lock = data as Partial<Lockfile> | null;
  if (lock?.lockfileVersion !== 1 || typeof lock.skills !== 'object' || lock.skills === null) {
    throw new UserError(`${file} isn't a skill-manager lockfile, or was written by a newer version.`);
  }
  return lock as Lockfile;
}

/** Writes with sorted keys so the file diffs cleanly in git. */
export function writeLock(file: string, lock: Lockfile): void {
  const skills: Record<string, LockEntry> = {};
  for (const name of Object.keys(lock.skills).sort()) {
    const e = lock.skills[name]!;
    skills[name] = {
      source: e.source,
      version: e.version,
      ...(e.package ? { package: e.package } : {}),
      scope: e.scope,
      installs: [...e.installs].sort((a, b) => a.agent.localeCompare(b.agent)),
    };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ lockfileVersion: 1, skills }, null, 2) + '\n');
}

export function installDir(install: LockInstall, scope: Scope, projectDir: string): string {
  return scope === 'global' ? install.path : path.resolve(projectDir, install.path);
}

export function findLockKey(lock: Lockfile, name: string): string | undefined {
  const wanted = name.toLowerCase();
  return Object.keys(lock.skills).find((k) => k.toLowerCase() === wanted);
}

function normalizeGitUrl(url: string): string {
  return url
    .trim()
    .replace(/^[a-z+]+:\/\/(?:[^@/]+@)?/i, '')
    .replace(/^[^@/]+@([^:]+):/, '$1/')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

/** Whether two sources are the same place, so reinstalling is an update rather than a replacement. */
export function sameSource(a: SkillSource, b: SkillSource): boolean {
  switch (a.type) {
    case 'registry':
      return b.type === 'registry' && a.registry === b.registry;
    case 'git':
      return b.type === 'git' && normalizeGitUrl(a.url) === normalizeGitUrl(b.url) && a.subpath === b.subpath;
    case 'folder':
      return b.type === 'folder' && path.normalize(a.path) === path.normalize(b.path);
    case 'file':
    case 'url':
      return b.type === 'file' || b.type === 'url';
  }
}

export function describeSource(source: SkillSource): string {
  switch (source.type) {
    case 'registry':
      return `registry ${source.registry}`;
    case 'git':
      return `${source.url}${source.subpath ? ` (${source.subpath})` : ''}`;
    case 'file':
      return source.path;
    case 'url':
      return source.url;
    case 'folder':
      return source.path;
  }
}
