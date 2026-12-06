import fs from 'node:fs';
import path from 'node:path';
import type { LoadedSkill, LockEntry, Scope } from '../types.ts';
import { UserError } from '../core/errors.ts';
import { type Cleanups, fetchFolder, fetchGitSkill, fetchPackageFile, fetchPackageUrl, fetchRegistrySkill } from '../core/fetchers.ts';
import { hashDir, linkDir, writeSkillFiles } from '../core/fsutil.ts';
import { installStatus, isSourceFolder } from '../core/install.ts';
import { installDir, lockFilePath, readLock, writeLock } from '../core/lockfile.ts';
import { decide, task, ui } from '../core/ui.ts';
import { scopeRoot, showDir } from './shared.ts';

export interface SyncOptions {
  scope?: Scope;
  dir?: string;
  yes?: boolean;
  force?: boolean;
  dryRun?: boolean;
}

/** Makes the installed folders match the lockfile exactly. */
export async function syncCommand(opts: SyncOptions): Promise<void> {
  ui.intro();
  const scope = opts.scope ?? 'project';
  const root = scopeRoot(scope, opts);
  const lockFile = lockFilePath(scope, root);
  const lock = readLock(lockFile);
  const entries = Object.entries(lock.skills);
  if (!entries.length) {
    ui.outro('The lockfile has no skills.');
    return;
  }

  const cleanups: Cleanups = [];
  const problems: string[] = [];
  let restored = 0;
  try {
    for (const [key, entry] of entries) {
      const states = entry.installs.map((inst) => ({ inst, dir: installDir(inst, scope, root), status: installStatus(entry, inst, scope, root) }));
      const stale = states.filter((s) => s.status !== 'ok');
      if (!stale.length) continue;
      const where = [...new Set(stale.map((s) => showDir(s.dir, scope, root)))].join(', ');
      if (opts.dryRun) {
        ui.info(`${key}: would restore ${where}`);
        continue;
      }

      const edited = stale.some((s) => s.status === 'edited');
      if (edited) {
        if (opts.yes && !opts.force) {
          problems.push(`${key}: ${where} has local edits; rerun with --force to overwrite them`);
          continue;
        }
        if (!opts.yes) {
          const ok = await decide<boolean>(undefined, {
            flag: '--yes --force',
            what: 'confirmation',
            ask: () => ui.confirm(`${key} was edited in ${where}. Replace it with the locked version?`, false),
          });
          if (!ok) {
            problems.push(`${key}: kept your local edits`);
            continue;
          }
        }
      }

      // The skill's own folder can't be restored from anywhere: it is the source.
      const lostSource = stale.find((s) => isSourceFolder(entry, s.inst, scope, root));
      if (lostSource) {
        problems.push(`${key}: its skill folder ${showDir(lostSource.dir, scope, root)} is gone`);
        continue;
      }
      // Copies first (they may be what the symlinks point at), then symlinks.
      const copies = stale.filter((s) => !s.inst.linkTo);
      if (copies.length) {
        let skill: LoadedSkill;
        try {
          skill = await task(`Restoring ${key}`, () => loadLocked(key, entry, root, cleanups), `Restored ${key}`);
        } catch (e) {
          problems.push(`${key}: ${(e as Error).message}`);
          continue;
        }
        for (const dir of new Set(copies.map((s) => s.dir))) {
          fs.rmSync(dir, { recursive: true, force: true });
          writeSkillFiles(dir, skill.files);
          const filesHash = hashDir(dir)!;
          for (const s of copies) if (s.dir === dir) s.inst.filesHash = filesHash;
        }
      }
      for (const s of stale.filter((s) => s.inst.linkTo)) {
        const target = path.resolve(root, s.inst.linkTo!);
        if (!fs.existsSync(target)) {
          problems.push(`${key}: ${showDir(s.dir, scope, root)} should link to ${s.inst.linkTo}, which is missing`);
          continue;
        }
        fs.rmSync(s.dir, { recursive: true, force: true });
        linkDir(target, s.dir);
      }
      restored += 1;
    }
    if (!opts.dryRun) writeLock(lockFile, lock);
  } finally {
    for (const dispose of cleanups) dispose();
  }
  for (const problem of problems) ui.warn(problem);
  ui.outro(
    opts.dryRun
      ? 'Dry run: nothing was written.'
      : restored
        ? `Restored ${restored} skill${restored === 1 ? '' : 's'} from the lockfile.`
        : problems.length
          ? 'Nothing was restored.'
          : 'Every installed skill matches the lockfile.',
  );
}

/** Fetches exactly the content the lockfile recorded. */
async function loadLocked(key: string, entry: LockEntry, root: string, cleanups: Cleanups): Promise<LoadedSkill> {
  const src = entry.source;
  // Folder and file paths may be relative to the project root.
  const local = 'path' in src ? path.resolve(root, src.path) : '';
  switch (src.type) {
    case 'registry':
      if (!entry.version) throw new UserError('the lockfile entry has no version');
      return (await fetchRegistrySkill(src.registry, key, entry.version, entry.package, cleanups)).skill;
    case 'git':
      return (await fetchGitSkill(src.url, src.commit, src.subpath, cleanups)).skill;
    case 'file': {
      if (!fs.existsSync(local)) throw new UserError(`the package ${src.path} isn't on this machine (commit it, or publish the skill)`);
      const c = fetchPackageFile(local);
      if (c.source.type === 'file' && c.source.sha256 !== src.sha256) throw new UserError(`${src.path} changed since it was installed`);
      return c.skill;
    }
    case 'url': {
      const c = await fetchPackageUrl(src.url);
      if (c.source.type === 'url' && c.source.sha256 !== src.sha256) throw new UserError(`${src.url} changed since it was installed`);
      return c.skill;
    }
    case 'folder':
      if (!fs.existsSync(local)) throw new UserError(`the folder ${src.path} isn't on this machine`);
      return (await fetchFolder(local)).skill;
  }
}
