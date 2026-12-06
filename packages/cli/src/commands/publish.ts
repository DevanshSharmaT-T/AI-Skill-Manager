import path from 'node:path';
import pc from 'picocolors';
import semver from 'semver';
import { CLI_VERSION } from '../version.ts';
import { commitSkill, pushBranch, syncAthenaeum } from '../core/athenaeum.ts';
import { CancelledError, UserError } from '../core/errors.ts';
import { formatBytes, totalSize } from '../core/fsutil.ts';
import { ensureGit, lsRemoteTags } from '../core/git.ts';
import { compareUrl, ghCanPush, ghCreatePr, ghFindPr, ghFork, ghReady, ownerFromGitUrl } from '../core/github.ts';
import { writeSkillYamlVersion } from '../core/manifest.ts';
import { cacheDir, displayPath } from '../core/paths.ts';
import { REGISTRY_BRANCH, registryGitUrl, registryRepo } from '../core/registry.ts';
import { decide, task, ui } from '../core/ui.ts';
import { validateSkillDir } from '../core/validate.ts';
import { versionsFromTags } from '../core/version.ts';
import { ensureSkillYaml, pickSkillDirs } from './pick.ts';
import { printProblems } from './shared.ts';

type Bump = 'patch' | 'minor' | 'major';

export interface PublishOptions {
  bump?: Bump;
  fork?: string;
  yes?: boolean;
  dryRun?: boolean;
  agent?: string[];
  skill?: string[];
  version?: string;
}

export async function publishCommand(dirArg: string | undefined, opts: PublishOptions): Promise<void> {
  ui.intro();
  const [dir] = (await pickSkillDirs(dirArg, opts, 'publish', false)) as [string];
  await ensureSkillYaml(dir, { version: opts.version, yes: opts.yes });
  let result = await validateSkillDir(dir);
  if (!result.ok || !result.meta) {
    printProblems(result);
    throw new UserError(`Can't publish ${displayPath(dir)} until the problems above are fixed.`);
  }
  await ensureGit();
  const repo = registryRepo();
  const gitUrl = registryGitUrl(repo);
  const slug = result.meta.slug;

  const tags = await task(`Checking ${repo} for earlier releases of ${slug}`, () => lsRemoteTags(gitUrl));
  const latest = versionsFromTags(tags, slug)[0]?.version;
  if (latest && !semver.gt(result.meta.version!, latest)) {
    const bump = await decide<Bump>(opts.bump, {
      flag: '--bump patch|minor|major',
      what: `a new version (${slug} ${latest} is already published)`,
      ask: () =>
        ui.select<Bump>(
          `${slug} ${latest} is already published. Pick the new version:`,
          (['patch', 'minor', 'major'] as const).map((b) => ({ value: b, label: semver.inc(latest, b)!, hint: b })),
          'patch',
        ),
    });
    const next = semver.inc(latest, bump)!;
    writeSkillYamlVersion(dir, next);
    ui.info(`Set version: ${next} in ${displayPath(path.join(dir, 'skill.yaml'))}`);
    result = await validateSkillDir(dir);
    if (!result.ok || !result.meta) {
      printProblems(result);
      throw new UserError('The skill is invalid after the version bump.');
    }
  }
  const meta = result.meta;
  const version = meta.version!;
  ui.info(`${pc.bold(`${slug}@${version}`)}: ${result.files.length} files, ${formatBytes(totalSize(result.files))}${latest ? pc.dim(` (published: ${latest})`) : pc.dim(' (new skill)')}`);

  const branch = `publish/${slug}-${version}`;
  const workdir = path.join(cacheDir(), 'athenaeum', repo.replace('/', '__'));
  await task(`Updating the local copy of ${REGISTRY_BRANCH}`, () => syncAthenaeum(gitUrl, workdir));
  const changed = await commitSkill(workdir, { meta, files: result.files }, branch, `skill(${slug}): publish ${version}`);
  if (!changed) throw new UserError(`Nothing to publish: skills/${slug} on ${REGISTRY_BRANCH} already matches this folder.`);
  ui.step(`Committed skills/${slug} on branch ${branch}`);
  if (opts.dryRun) {
    ui.outro(`Dry run: the commit is in ${displayPath(workdir)}; nothing was pushed.`);
    return;
  }

  const go = await decide<boolean>(opts.yes ? true : undefined, {
    flag: '--yes',
    what: 'confirmation',
    ask: () => ui.confirm(`Push ${branch} and open a pull request into ${REGISTRY_BRANCH}?`),
  });
  if (!go) throw new CancelledError();

  const [owner] = repo.split('/') as [string, string];
  const title = `skill(${slug}): publish ${version}`;
  const body = [
    `Publishes **${slug}** ${version}${latest ? ` (was ${latest})` : ' (new skill)'}.`,
    '',
    `> ${meta.description}`,
    '',
    `- Files: ${result.files.length} (${formatBytes(totalSize(result.files))})`,
    `- Agents: ${meta.agents?.join(', ') ?? 'all'}`,
    '',
    `Opened with skill-manager ${CLI_VERSION}.`,
  ].join('\n');

  if (await ghReady()) {
    const canPush = await ghCanPush(repo);
    const target = canPush ? repo : await task(`Forking ${repo}`, () => ghFork(repo));
    const replaced = await task(`Pushing ${branch}`, () => pushBranch(workdir, `https://github.com/${target}.git`, branch, true)).catch(pushFailed(branch));
    const open = replaced ? await ghFindPr(repo, branch) : undefined;
    if (open) {
      ui.outro(`Pull request updated with the new commit: ${pc.cyan(open)}`);
      return;
    }
    const url = await task('Opening the pull request', () =>
      ghCreatePr({ repo, base: REGISTRY_BRANCH, head: `${target.split('/')[0]}:${branch}`, title, body }),
    );
    ui.outro(`Pull request opened: ${pc.cyan(url)}`);
    return;
  }

  const pushUrl = opts.fork ?? `git@github.com:${repo}.git`;
  const headOwner = opts.fork ? ownerFromGitUrl(opts.fork) : owner;
  if (!headOwner) throw new UserError(`Can't tell the GitHub owner from --fork ${opts.fork}.`, 'Use a URL like https://github.com/you/AI-Skill-Manager.git');
  const replaced = await task(`Pushing ${branch}`, () => pushBranch(workdir, pushUrl, branch, false)).catch(pushFailed(branch));
  const link = pc.cyan(compareUrl(repo, REGISTRY_BRANCH, headOwner, branch));
  ui.outro(
    replaced
      ? `Pushed a new commit to ${branch}. If its pull request is open, it's updated; if not, open one here:\n${link}`
      : `Pushed. Open the pull request here:\n${link}`,
  );
}

function pushFailed(branch: string) {
  return (e: unknown): never => {
    const message = (e as Error).message;
    if (/stale info|rejected/i.test(message)) {
      throw new UserError(`Someone else pushed to ${branch} while you were publishing.`, 'Run publish again to replace it with your version.');
    }
    throw new UserError(
      `Couldn't push ${branch}: ${message}`,
      'Install GitHub CLI and run "gh auth login", or fork the repo on GitHub and pass --fork <your-fork-url>.',
    );
  };
}
