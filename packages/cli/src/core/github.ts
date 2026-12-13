import fs from 'node:fs';
import { UserError } from './errors.ts';
import { commandExists, run, runInteractive } from './git.ts';
import { installGh, privateGhPath } from './ghinstall.ts';
import { displayPath } from './paths.ts';
import { canPrompt, decide, task, ui } from './ui.ts';

/** The gh program publish uses: the one on PATH, or skill-manager's own copy. */
let gh = 'gh';

/**
 * Makes sure GitHub CLI is ready: uses gh from PATH or skill-manager's own copy, offers to download it
 * when there's neither, and runs the browser login when it isn't logged in.
 */
export async function ensureGh(yes?: boolean): Promise<void> {
  const own = privateGhPath();
  if (await commandExists('gh')) gh = 'gh';
  else if (fs.existsSync(own) && (await commandExists(own))) gh = own;
  else {
    const install = await decide<boolean>(yes ? true : undefined, {
      flag: '--yes',
      what: 'permission to download GitHub CLI',
      ask: () => ui.confirm("Publishing needs GitHub CLI (gh), which isn't installed. Download it from github.com/cli/cli? (No admin rights needed; only skill-manager uses this copy.)"),
    });
    if (!install) throw new UserError("Publishing needs GitHub CLI (gh), but it isn't installed.", 'Install it from https://cli.github.com, then run: gh auth login');
    gh = await task('Downloading GitHub CLI', installGh, (p) => `Installed GitHub CLI: ${displayPath(p)}`);
  }

  const status = await run(gh, ['auth', 'status'], { allowFail: true });
  if (status.code === 0) return;
  if (!canPrompt()) throw new UserError("GitHub CLI isn't logged in.", `Run: ${gh} auth login (or set GH_TOKEN)`);
  ui.info('Log in to GitHub: copy the one-time code shown below, then paste it in the browser page that opens.');
  const code = await runInteractive(gh, ['auth', 'login', '--web', '--git-protocol', 'https', '--hostname', 'github.com']);
  if (code !== 0 || (await run(gh, ['auth', 'status'], { allowFail: true })).code !== 0) {
    throw new UserError("The GitHub login didn't finish.", `Run publish again, or log in with: ${gh} auth login`);
  }
}

export async function ghCanPush(repo: string): Promise<boolean> {
  const r = await run(gh, ['api', `repos/${repo}`, '--jq', '.permissions.push'], { allowFail: true });
  return r.code === 0 && r.stdout.trim() === 'true';
}

/** Forks `repo` into the logged-in account (no-op if the fork exists) and returns "owner/name". */
export async function ghFork(repo: string): Promise<string> {
  await run(gh, ['repo', 'fork', repo, '--clone=false']);
  const login = (await run(gh, ['api', 'user', '--jq', '.login'])).stdout.trim();
  const fork = `${login}/${repo.split('/')[1]}`;
  const check = await run(gh, ['api', `repos/${fork}`, '--jq', '.full_name'], { allowFail: true });
  if (check.code !== 0) throw new UserError(`Forked ${repo}, but couldn't find the fork at ${fork}.`, `Check https://github.com/${fork}, then run publish again.`);
  return check.stdout.trim();
}

export async function ghCreatePr(args: { repo: string; base: string; head: string; title: string; body: string }): Promise<string> {
  const { stdout } = await run(gh, [
    'pr', 'create', '--repo', args.repo, '--base', args.base, '--head', args.head, '--title', args.title, '--body', args.body,
  ]);
  return stdout.trim().split('\n').pop() ?? '';
}

/** Git options that make HTTPS pushes use the GitHub CLI's login. */
export function ghCredentials(): string[] {
  return ['-c', 'credential.helper=', '-c', `credential.helper=!"${gh.replaceAll('\\', '/')}" auth git-credential`];
}
