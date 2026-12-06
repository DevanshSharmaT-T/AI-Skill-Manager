import fs from 'node:fs';
import pc from 'picocolors';
import type { Scope } from '../types.ts';
import { requireAdapter } from '../core/agents/registry.ts';
import { CancelledError, UserError } from '../core/errors.ts';
import { installStatus, isSourceFolder } from '../core/install.ts';
import path from 'node:path';
import { findLockKey, installDir, lockFilePath, readLock, writeLock } from '../core/lockfile.ts';
import { displayPath } from '../core/paths.ts';
import { decide, ui } from '../core/ui.ts';
import { scopeRoot, showDir } from './shared.ts';

export interface RemoveOptions {
  agent?: string[];
  scope?: Scope;
  dir?: string;
  yes?: boolean;
  force?: boolean;
}

export async function removeCommand(name: string, opts: RemoveOptions): Promise<void> {
  ui.intro();
  const scope = opts.scope ?? 'project';
  const root = scopeRoot(scope, opts);
  const lockFile = lockFilePath(scope, root);
  const lock = readLock(lockFile);
  const key = findLockKey(lock, name);
  if (!key) {
    throw new UserError(
      `${name} isn't installed ${scope === 'global' ? 'globally' : `in ${displayPath(root)}`}.`,
      scope === 'project' ? 'For a global install, add --scope global.' : undefined,
    );
  }
  const entry = lock.skills[key]!;
  const ids = opts.agent?.map((a) => requireAdapter(a).id);
  const removing = ids ? entry.installs.filter((i) => ids.includes(i.agent)) : entry.installs;
  if (!removing.length) throw new UserError(`${key} isn't installed for ${ids!.join(', ')}.`);
  const keeping = entry.installs.filter((i) => !removing.includes(i));

  // A folder is only deleted once no remaining agent uses it, directly or through a symlink.
  const keptDirs = new Set(keeping.flatMap((i) => [installDir(i, scope, root), ...(i.linkTo ? [path.resolve(root, i.linkTo)] : [])]));
  const kept: string[] = [];
  const lines: string[] = [];
  const deleteDirs: string[] = [];
  let edited = false;
  for (const dir of new Set(removing.map((i) => installDir(i, scope, root)))) {
    const agents = removing.filter((i) => installDir(i, scope, root) === dir).map((i) => i.agent);
    if (keptDirs.has(dir)) {
      lines.push(`  ${showDir(dir, scope, root)}/  ${pc.dim(`${agents.join(', ')} (folder kept: other agents still use it)`)}`);
      continue;
    }
    const inst = removing.find((i) => installDir(i, scope, root) === dir)!;
    if (isSourceFolder(entry, inst, scope, root)) {
      kept.push(dir);
      lines.push(`  ${showDir(dir, scope, root)}/  ${pc.dim(`${agents.join(', ')} (your skill folder: kept)`)}`);
      continue;
    }
    const wasEdited = installStatus(entry, inst, scope, root) === 'edited';
    edited ||= wasEdited;
    deleteDirs.push(dir);
    lines.push(`${pc.red('-')} ${showDir(dir, scope, root)}/  ${pc.dim(agents.join(', '))}${inst.linkTo ? pc.dim(' (symlink only)') : ''}${wasEdited ? pc.yellow(' (has your local edits)') : ''}`);
  }
  ui.note(lines.join('\n'), `Remove ${key}`);

  if (opts.yes) {
    if (edited && !opts.force) throw new UserError('Some of these folders have local edits.', 'Rerun with --force to delete them anyway.');
  } else {
    const ok = await decide<boolean>(undefined, {
      flag: '--yes',
      what: 'confirmation',
      ask: () => ui.confirm(edited ? 'Delete these folders, including your edits?' : 'Remove?', !edited),
    });
    if (!ok) throw new CancelledError();
  }

  for (const dir of deleteDirs) fs.rmSync(dir, { recursive: true, force: true });
  if (keeping.length) entry.installs = keeping;
  else delete lock.skills[key];
  writeLock(lockFile, lock);
  ui.outro(
    `Removed ${key}${ids ? ` for ${ids.join(', ')}` : ''}.${kept.length ? ` Your skill folder stays in ${kept.map((d) => showDir(d, scope, root)).join(', ')}/; delete it yourself if you don't need it.` : ''}`,
  );
}
