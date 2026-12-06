import fs from 'node:fs';
import path from 'node:path';
import type { LoadedSkill } from '../types.ts';
import { UserError } from './errors.ts';
import { writeSkillFiles } from './fsutil.ts';
import { CommandError, git } from './git.ts';
import { GH_CREDENTIALS } from './github.ts';
import { REGISTRY_BRANCH } from './registry.ts';

/** Clones the registry's Athenaeum branch into `workdir` (a folder skill-manager owns), or refreshes it. */
export async function syncAthenaeum(gitUrl: string, workdir: string): Promise<void> {
  try {
    if (fs.existsSync(path.join(workdir, '.git'))) {
      await git(['remote', 'set-url', 'origin', gitUrl], { cwd: workdir });
      await git(['fetch', '-q', 'origin', `+refs/heads/${REGISTRY_BRANCH}:refs/remotes/origin/${REGISTRY_BRANCH}`], { cwd: workdir });
    } else {
      fs.rmSync(workdir, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(workdir), { recursive: true });
      await git(['clone', '-q', '--single-branch', '--branch', REGISTRY_BRANCH, gitUrl, workdir]);
    }
  } catch (e) {
    if (e instanceof CommandError && /not found|couldn't find remote ref/i.test(e.message)) {
      throw new UserError(`${gitUrl} has no ${REGISTRY_BRANCH} branch yet.`);
    }
    throw e;
  }
}

/** Puts the skill at skills/<slug>/ on a fresh branch off Athenaeum and commits it. */
export async function commitSkill(workdir: string, skill: LoadedSkill, branch: string, message: string): Promise<boolean> {
  const base = `origin/${REGISTRY_BRANCH}`;
  await git(['checkout', '-q', '-B', branch, base], { cwd: workdir });
  await git(['reset', '-q', '--hard', base], { cwd: workdir });
  await git(['clean', '-q', '-f', '-d', '-x'], { cwd: workdir });

  const rel = `skills/${skill.meta.slug}`;
  const dest = path.join(workdir, 'skills', skill.meta.slug);
  fs.rmSync(dest, { recursive: true, force: true });
  writeSkillFiles(dest, skill.files);
  await git(['add', '-A', '--', rel], { cwd: workdir });
  const status = await git(['status', '--porcelain', '--', rel], { cwd: workdir });
  if (!status.stdout.trim()) return false;
  try {
    await git(['commit', '-q', '-m', message], { cwd: workdir });
  } catch (e) {
    if (e instanceof CommandError && /tell me who you are|user\.email|user\.name/i.test(e.message)) {
      throw new UserError('git needs your name and email to commit.', 'Run: git config --global user.name "Your Name" && git config --global user.email you@example.com');
    }
    throw e;
  }
  return true;
}

/**
 * Pushes the publish branch. publish/<name>-<version> belongs to skill-manager, so re-publishing replaces it
 * and an open pull request picks up the new commit. The lease refuses the push if someone else pushed to the
 * branch since we looked. Returns true when it replaced an existing branch.
 */
export async function pushBranch(workdir: string, remoteUrl: string, branch: string, useGhCredentials: boolean): Promise<boolean> {
  const creds = useGhCredentials ? GH_CREDENTIALS : [];
  const ref = `refs/heads/${branch}`;
  const { stdout } = await git([...creds, 'ls-remote', remoteUrl, ref], { cwd: workdir });
  const current = stdout.split('\t')[0]?.trim() ?? '';
  await git([...creds, 'push', '-q', `--force-with-lease=${ref}:${current}`, remoteUrl, `${branch}:${ref}`], { cwd: workdir });
  return current !== '';
}
