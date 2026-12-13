import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UserError } from './errors.ts';

export interface RunResult {
  stdout: string;
  stderr: string;
  code: number;
}

export class CommandError extends UserError {
  constructor(
    cmd: string,
    args: string[],
    readonly result: RunResult,
  ) {
    const detail = (result.stderr || result.stdout).trim().split('\n').filter(Boolean).slice(-3).join(' | ');
    super(`${cmd} ${args[0] ?? ''} failed${detail ? `: ${detail}` : ''}`);
  }
}

export function run(
  cmd: string,
  args: string[],
  opts: { cwd?: string; env?: Record<string, string>; allowFail?: boolean } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      // Never block on a credential prompt; fail fast instead.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes', ...opts.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.on('error', (e: NodeJS.ErrnoException) =>
      reject(e.code === 'ENOENT' ? new UserError(`"${cmd}" isn't installed or isn't on your PATH.`) : e),
    );
    child.on('close', (code) => {
      const result = { stdout, stderr, code: code ?? 1 };
      if (result.code !== 0 && !opts.allowFail) reject(new CommandError(cmd, args, result));
      else resolve(result);
    });
  });
}

export const git = (args: string[], opts?: Parameters<typeof run>[2]) => run('git', args, opts);

/** Runs a command attached to this terminal, so it can prompt the user; resolves with its exit code. */
export function runInteractive(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? 1));
  });
}

export async function commandExists(cmd: string): Promise<boolean> {
  try {
    await run(cmd, ['--version']);
    return true;
  } catch {
    return false;
  }
}

export async function ensureGit(): Promise<void> {
  if (!(await commandExists('git'))) throw new UserError('git is needed for this, but it isn\'t installed.', 'Install it from https://git-scm.com');
}

export async function lsRemoteTags(url: string): Promise<string[]> {
  const { stdout } = await git(['ls-remote', '--tags', '--refs', url]);
  return stdout
    .split('\n')
    .map((line) => line.split('\t')[1])
    .filter((ref): ref is string => !!ref)
    .map((ref) => ref.replace(/^refs\/tags\//, ''));
}

/** Commit that `ref` (or the default branch) points to on the remote. */
export async function lsRemoteCommit(url: string, ref?: string): Promise<string> {
  const { stdout } = await git(['ls-remote', url, ref ?? 'HEAD']);
  const lines = stdout.split('\n').filter(Boolean).map((l) => l.split('\t') as [string, string]);
  // Annotated tags list the tag object first and the commit it points to as "<tag>^{}".
  const sha = (lines.find(([, name]) => name.endsWith('^{}')) ?? lines[0])?.[0];
  if (!sha) throw new UserError(`${url} has no ${ref ?? 'default branch'}.`);
  return sha;
}

export interface Snapshot {
  dir: string;
  commit: string;
  dispose(): void;
}

const isSha = (ref: string) => /^[0-9a-f]{40}$/i.test(ref);

/** Shallow, blob-less clone with nothing checked out; call `checkout` to materialise only what's needed. */
export async function cloneSnapshot(url: string, ref?: string): Promise<Snapshot> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-manager-'));
  const dispose = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    if (ref && isSha(ref)) {
      await git(['init', '-q', dir]);
      await git(['remote', 'add', 'origin', url], { cwd: dir });
      await git(['fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', ref], { cwd: dir });
    } else {
      await git(['clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', ...(ref ? ['--branch', ref] : []), url, dir]);
    }
    const commit = (await git(['rev-parse', ref && isSha(ref) ? 'FETCH_HEAD' : 'HEAD'], { cwd: dir })).stdout.trim();
    return { dir, commit, dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}

export async function listTree(dir: string, commit: string): Promise<string[]> {
  const { stdout } = await git(['ls-tree', '-r', '--name-only', commit], { cwd: dir });
  return stdout.split('\n').filter(Boolean);
}

/** Checks out only paths matching the gitignore-style patterns (e.g. "SKILL.md", "/skills/foo/", "/*"). */
export async function checkoutSparse(dir: string, commit: string, patterns: string[]): Promise<void> {
  await git(['sparse-checkout', 'set', '--no-cone', ...patterns], { cwd: dir });
  await git(['checkout', '-q', commit], { cwd: dir });
}

/** Folders (relative POSIX paths, "" for the root) that contain a SKILL.md. */
export function skillDirsFromTree(paths: string[]): string[] {
  return paths
    .filter((p) => p === 'SKILL.md' || p.endsWith('/SKILL.md'))
    .map((p) => (p === 'SKILL.md' ? '' : p.slice(0, -'/SKILL.md'.length)))
    .filter((d) => !d.split('/').includes('node_modules') && d.split('/').length <= 6)
    .sort();
}

/** Repo URL and commit for a folder inside a git work tree, if any. */
export async function gitInfo(dir: string): Promise<{ repo?: string; commit?: string }> {
  const commit = await git(['rev-parse', 'HEAD'], { cwd: dir, allowFail: true });
  if (commit.code !== 0) return {};
  const remote = await git(['remote', 'get-url', 'origin'], { cwd: dir, allowFail: true });
  const repo = remote.code === 0 ? remote.stdout.trim().replace(/\/\/[^@/]+@/, '//') : undefined;
  return { repo: repo || undefined, commit: commit.stdout.trim() };
}
