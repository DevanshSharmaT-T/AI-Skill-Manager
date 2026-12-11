import { commandExists, run } from './git.ts';
import { UserError } from './errors.ts';

/** Stops unless GitHub CLI is installed and logged in. */
export async function ensureGh(): Promise<void> {
  if (!(await commandExists('gh'))) {
    throw new UserError('Publishing needs GitHub CLI (gh), but it isn\'t installed.', 'Install it from https://cli.github.com, then run: gh auth login');
  }
  const status = await run('gh', ['auth', 'status'], { allowFail: true });
  if (status.code !== 0) throw new UserError('GitHub CLI isn\'t logged in.', 'Run: gh auth login');
}

export async function ghCanPush(repo: string): Promise<boolean> {
  const r = await run('gh', ['api', `repos/${repo}`, '--jq', '.permissions.push'], { allowFail: true });
  return r.code === 0 && r.stdout.trim() === 'true';
}

/** Forks `repo` into the logged-in account (no-op if the fork exists) and returns "owner/name". */
export async function ghFork(repo: string): Promise<string> {
  await run('gh', ['repo', 'fork', repo, '--clone=false']);
  const login = (await run('gh', ['api', 'user', '--jq', '.login'])).stdout.trim();
  const fork = `${login}/${repo.split('/')[1]}`;
  const check = await run('gh', ['api', `repos/${fork}`, '--jq', '.full_name'], { allowFail: true });
  if (check.code !== 0) throw new UserError(`Forked ${repo}, but couldn't find the fork at ${fork}.`, `Check https://github.com/${fork}, then run publish again.`);
  return check.stdout.trim();
}

export async function ghCreatePr(args: { repo: string; base: string; head: string; title: string; body: string }): Promise<string> {
  const { stdout } = await run('gh', [
    'pr', 'create', '--repo', args.repo, '--base', args.base, '--head', args.head, '--title', args.title, '--body', args.body,
  ]);
  return stdout.trim().split('\n').pop() ?? '';
}

/** URL of the open pull request whose head is `branch`, if there is one. */
export async function ghFindPr(repo: string, branch: string): Promise<string | undefined> {
  const r = await run('gh', ['pr', 'list', '--repo', repo, '--head', branch, '--state', 'open', '--json', 'url', '--jq', '.[0].url'], { allowFail: true });
  return (r.code === 0 && r.stdout.trim()) || undefined;
}

/** Git options that make HTTPS pushes use the GitHub CLI's login. */
export const GH_CREDENTIALS = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'];
