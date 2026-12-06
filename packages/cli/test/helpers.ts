import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CLI = path.join(import.meta.dir, '..', 'src', 'index.ts');
export const GREETER = path.join(import.meta.dir, 'fixtures', 'greeter');

const GIT_ID = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

const created: string[] = [];

/** Deletes every folder made by tmpDir(); test/setup.ts runs it after the whole test run. */
export function removeTmpDirs(): void {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
}

export function tmpDir(): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sm-test-')));
  created.push(dir);
  return dir;
}

/** Runs the CLI from source in a non-interactive environment with an isolated home folder. */
export function cli(args: string[], opts: { cwd: string; home: string; env?: Record<string, string> }) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: opts.cwd,
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ID, HOME: opts.home, XDG_CONFIG_HOME: '', XDG_CACHE_HOME: '', CI: '1', NO_COLOR: '1', ...opts.env },
  });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

export function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ID } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

export function setGitIdentity(): void {
  Object.assign(process.env, GIT_ID);
}

/** Writes a minimal skill folder. Pass `version: null` to leave out skill.yaml. */
export function writeSkill(dir: string, name: string, opts: { version?: string | null; description?: string; files?: Record<string, string> } = {}): string {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${opts.description ?? `The ${name} skill.`}\n---\n# ${name}\n`);
  if (opts.version !== null) fs.writeFileSync(path.join(dir, 'skill.yaml'), `version: ${opts.version ?? '1.0.0'}\n`);
  for (const [rel, content] of Object.entries(opts.files ?? {})) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

export function readJson<T = any>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}
