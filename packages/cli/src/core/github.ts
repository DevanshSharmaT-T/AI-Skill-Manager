import { run } from './git.ts';
import { UserError } from './errors.ts';

/** GitHub CLI installed and logged in. */
export async function ghReady(): Promise<boolean> {
  try {
    await run('gh', ['auth', 'status']);
    return true;
  } catch {
    return false;
  }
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
  if (check.code !== 0) throw new UserError(`Forked ${repo}, but couldn't find the fork at ${fork}.`, 'Fork it on GitHub and pass --fork <your-fork-url>.');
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

export function compareUrl(repo: string, base: string, headOwner: string, branch: string): string {
  return `https://github.com/${repo}/compare/${base}...${headOwner}:${branch}?expand=1`;
}

/** "owner" from https://github.com/owner/repo(.git) or git@github.com:owner/repo(.git). */
export function ownerFromGitUrl(url: string): string | undefined {
  return /github\.com[/:]([\w.-]+)\/[\w.-]+?(?:\.git)?\/?$/.exec(url)?.[1];
}
