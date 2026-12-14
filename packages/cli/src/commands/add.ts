import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import semver from 'semver';
import type { Scope } from '../types.ts';
import { agentIds, builtInAdapters, requireAdapter } from '../core/agents/registry.ts';
import type { AgentAdapter } from '../core/agents/types.ts';
import { UserError } from '../core/errors.ts';
import {
  type Candidate,
  type Cleanups,
  fetchFolder,
  fetchPackageFile,
  fetchPackageUrl,
  fetchRegistrySkill,
} from '../core/fetchers.ts';
import { checkoutSparse, cloneSnapshot, ensureGit, listTree, lsRemoteTags, skillDirsFromTree } from '../core/git.ts';
import { applyInstall, type InstallMethod, type InstallPlan, planInstall } from '../core/install.ts';
import { lockFilePath, readLock, writeLock } from '../core/lockfile.ts';
import { loadSkillDir, SKILL_FILE } from '../core/manifest.ts';
import { displayPath, expandHome, findProjectRoot, homeDir, toPosix } from '../core/paths.ts';
import { fetchIndex, findSkill, registryRepo } from '../core/registry.ts';
import { findSkillDirsBelow, readHeader } from '../core/scan.ts';
import { type ResolvedInput, resolveInput } from '../core/source.ts';
import { canPrompt, decide, task, truncate, ui } from '../core/ui.ts';
import { newestStable, pickVersion, versionsFromTags } from '../core/version.ts';
import { checkCliVersion, confirmPlans, resolveDir, showDir, showInstalled, showPlans, showSafety } from './shared.ts';

export interface AddOptions {
  version?: string;
  scope?: Scope;
  dir?: string;
  agent?: string[];
  skill?: string[];
  copy?: boolean;
  yes?: boolean;
  force?: boolean;
  dryRun?: boolean;
  refresh?: boolean;
}

export async function addCommand(input: string | undefined, opts: AddOptions): Promise<void> {
  ui.intro();
  const cleanups: Cleanups = [];
  try {
    let candidates: Candidate[];
    if (input === undefined) {
      // No source: ask the scope first, then pick from the registry (or type another source).
      if (!canPrompt()) throw new UserError('Say what to add.', 'skill-manager add <name | owner/repo | git URL | ./folder | file.skillpkg>');
      opts = { ...opts, scope: await chooseScope(opts) };
      candidates = await browse(opts, cleanups);
    } else {
      const resolved = resolveInput(input, process.cwd());
      ui.step(`Source: ${pc.cyan(describeInput(resolved))}`);
      candidates = await loadCandidates(resolved, opts, cleanups);
    }
    for (const c of candidates) {
      const version = c.version ?? c.skill.meta.version;
      ui.info(`Skill: ${pc.bold(pc.cyan(c.skill.meta.slug))}${version ? pc.dim(` ${version}`) : ''}\n${pc.dim(c.skill.meta.description)}`);
      checkCliVersion(c);
    }

    const scope = await chooseScope(opts);
    const projectDir = scope === 'global' ? homeDir() : await chooseProjectDir(opts);
    const agents = await chooseAgents(scope, projectDir, opts);

    const lockFile = lockFilePath(scope, projectDir);
    const lock = readLock(lockFile);
    const prepared = candidates.map((candidate) => {
      const c = portableSource(candidate, scope, projectDir);
      const supported = c.skill.meta.agents;
      const usable = agents.filter((a) => !supported || supported.includes(a.id));
      const skipped = agents.filter((a) => !usable.includes(a));
      if (skipped.length) ui.warn(`${c.skill.meta.slug} doesn't list ${skipped.map((a) => a.displayName).join(', ')} as supported, so it skips them.`);
      if (!usable.length) throw new UserError(`${c.skill.meta.slug} supports none of the chosen agents.`, `It supports: ${supported!.join(', ')}`);
      return { c, usable, sourceDir: localSourceDir(c, scope, projectDir, usable) };
    });
    const folders = (p: (typeof prepared)[number]) => new Set(p.usable.map((a) => a.skillsDir(scope, projectDir))).size;
    const method = await chooseMethod(prepared.some((p) => !p.sourceDir && folders(p) > 1), opts);

    const plans: InstallPlan[] = prepared.map(({ c, usable, sourceDir }) =>
      planInstall({ skill: c.skill, source: c.source, version: c.version, package: c.package, agents: usable, scope, projectDir, lock, method, sourceDir }),
    );
    const finalCandidates = prepared.map((p) => p.c);
    showPlans(plans, finalCandidates);
    const risk = showSafety(finalCandidates);
    if (opts.dryRun) {
      ui.outro('Dry run: nothing was written.');
      return;
    }
    await confirmPlans(plans, opts, 'Proceed with installation', risk);

    await task('Installing', async () => {
      for (const plan of plans) lock.skills[plan.skill.meta.slug] = applyInstall(plan);
      writeLock(lockFile, lock);
    }, `Installation complete ${pc.dim(`· recorded in ${showDir(lockFile, scope, projectDir)}`)}`);
    showInstalled(plans);
    if (agents.some((a) => a.id === 'claude-code')) {
      ui.message(pc.dim(`Tip: type /${plans[0]!.skill.meta.slug} in Claude Code. Already in a session? Start a new one if it doesn't appear.`));
    }
    ui.outro(`${pc.green('Done!')} ${pc.dim("Review skills before use; they run with your agents' permissions.")}`);
  } finally {
    for (const dispose of cleanups) dispose();
  }
}

function chooseScope(opts: AddOptions): Promise<Scope> {
  return decide<Scope>(opts.scope, {
    yes: opts.yes,
    fallback: 'project',
    flag: '--scope project|global',
    what: 'an installation scope',
    ask: () =>
      ui.select<Scope>(
        'Installation scope',
        [
          { value: 'project', label: 'Project', hint: 'only this project' },
          { value: 'global', label: 'Global', hint: 'every project on this machine' },
        ],
        'project',
      ),
  });
}

const OTHER = '\u0000other';

/** `add` with no source: choose skills from the registry, or type any other source. */
async function browse(opts: AddOptions, cleanups: Cleanups): Promise<Candidate[]> {
  const repo = registryRepo();
  let names: string[] = [];
  try {
    const { index, stale } = await task('Fetching the skill index', () => fetchIndex(repo, { refresh: opts.refresh }), 'Skill index loaded');
    if (stale) ui.warn("Couldn't reach the registry, so this uses the cached skill list.");
    const skills = Object.entries(index.skills);
    if (skills.length) {
      names = await ui.searchMultiselect(
        `Which skills do you want to install? ${pc.dim(`(${skills.length} in ${repo})`)}`,
        [
          ...skills.map(([slug, s]) => ({
            value: slug,
            label: `${slug} ${pc.dim(s.latest)}`,
            hint: truncate(s.description, 60),
            search: [slug, s.displayName, s.description, ...s.tags].filter(Boolean).join(' '),
          })),
          { value: OTHER, label: 'Another source…', hint: 'git URL, owner/repo, folder or .skillpkg' },
        ],
      );
    }
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    ui.warn(`${e.message} ${pc.dim('You can still add from any other source.')}`);
  }
  const fromIndex = names.filter((n) => n !== OTHER);
  if (fromIndex.length && fromIndex.length === names.length) {
    ui.step(`Selected ${fromIndex.length} skill${fromIndex.length === 1 ? '' : 's'}: ${pc.cyan(fromIndex.join(', '))}`);
    const out: Candidate[] = [];
    for (const name of fromIndex) out.push(await fromRegistry(name, undefined, opts, cleanups));
    return out;
  }
  if (fromIndex.length) ui.warn('Pick registry skills or another source, not both: using the other source.');
  const source = await ui.text('Where from?', {
    placeholder: 'owner/repo, https://github.com/…, ./folder or file.skillpkg',
    validate: (v) => (v.trim() ? undefined : 'Type a source'),
  });
  const resolved = resolveInput(source, process.cwd());
  ui.step(`Source: ${pc.cyan(describeInput(resolved))}`);
  return loadCandidates(resolved, opts, cleanups);
}

function describeInput(input: ResolvedInput): string {
  switch (input.kind) {
    case 'registry':
      return `${input.name}${input.version ? `@${input.version}` : ''} from the registry (${registryRepo()})`;
    case 'git':
      return `${input.url}${input.ref ? `#${input.ref}` : ''}${input.subpath ? ` (${input.subpath})` : ''}`;
    case 'folder':
    case 'package-file':
      return displayPath(input.path);
    case 'package-url':
      return input.url;
  }
}

/** A skill folder inside the project (or already in an agent folder) is used in place: agents link to it. */
function localSourceDir(c: Candidate, scope: Scope, projectDir: string, agents: AgentAdapter[]): string | undefined {
  if (c.source.type !== 'folder') return undefined;
  const dir = path.resolve(projectDir, c.source.path);
  if (agents.some((a) => path.join(a.skillsDir(scope, projectDir), c.skill.meta.slug) === dir)) return dir;
  const rel = path.relative(projectDir, dir);
  return scope === 'project' && !rel.startsWith('..') && !path.isAbsolute(rel) ? dir : undefined;
}

/** Folders and package files inside the project are recorded relative to it, so teammates can `sync`. */
function portableSource(c: Candidate, scope: Scope, projectDir: string): Candidate {
  if (scope !== 'project' || (c.source.type !== 'folder' && c.source.type !== 'file')) return c;
  const rel = path.relative(projectDir, c.source.path);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return c;
  return { ...c, source: { ...c.source, path: toPosix(rel) || '.' } };
}

async function chooseMethod(needed: boolean, opts: AddOptions): Promise<InstallMethod> {
  if (opts.copy) return 'copy';
  if (!needed) return 'symlink';
  return decide<InstallMethod>(undefined, {
    yes: opts.yes,
    fallback: 'symlink',
    flag: '--copy, or --yes for symlinks',
    what: 'an installation method',
    ask: () =>
      ui.select<InstallMethod>(
        'Installation method',
        [
          { value: 'symlink', label: 'Symlink (Recommended)', hint: 'one copy in .agents/skills, linked into the other agents' },
          { value: 'copy', label: 'Copy', hint: 'a separate copy in each agent folder' },
        ],
        'symlink',
      ),
  });
}

async function loadCandidates(input: ResolvedInput, opts: AddOptions, cleanups: Cleanups): Promise<Candidate[]> {
  switch (input.kind) {
    case 'registry':
      return [await fromRegistry(input.name, input.version ?? opts.version, opts, cleanups)];
    case 'package-file':
      return [checkPackageVersion(fetchPackageFile(input.path), opts.version)];
    case 'package-url':
      return [checkPackageVersion(await task('Downloading the package', () => fetchPackageUrl(input.url), 'Package downloaded'), opts.version)];
    case 'folder':
      return fromFolder(input.path, opts);
    case 'git':
      return fromGit(input, opts, cleanups);
  }
}

async function fromRegistry(name: string, requested: string | undefined, opts: AddOptions, cleanups: Cleanups): Promise<Candidate> {
  const repo = registryRepo();
  const { index, stale } = await task('Fetching the skill index', () => fetchIndex(repo, { refresh: opts.refresh }), 'Skill index loaded');
  if (stale) ui.warn("Couldn't reach the registry, so this uses the cached skill list.");
  const found = findSkill(index, name);
  if (!found) {
    throw new UserError(`No skill called "${name}" in the registry (${repo}).`, 'See what is available: skill-manager list --available');
  }
  const [slug, entry] = found;
  const versions = Object.keys(entry.versions).sort(semver.rcompare);
  const version = await chooseVersion(slug, versions, entry.latest, requested, opts);
  const pkg = entry.versions[version]?.package;
  return task(`Downloading ${slug}@${version}`, () => fetchRegistrySkill(repo, slug, version, pkg, cleanups), `Downloaded ${slug}@${version}`);
}

async function chooseVersion(label: string, versions: string[], latest: string, requested: string | undefined, opts: AddOptions): Promise<string> {
  if (requested) {
    const v = pickVersion(versions, requested);
    if (!v) throw new UserError(`${label} has no version matching "${requested}".`, `Available: ${versions.join(', ')}`);
    return v;
  }
  if (versions.length === 1) return versions[0]!;
  return decide(undefined, {
    yes: opts.yes,
    fallback: latest,
    flag: '--version <version>',
    what: `a version of ${label}`,
    ask: () =>
      ui.select(
        'Version',
        versions.map((v) => ({ value: v, label: v, hint: v === latest ? 'latest' : semver.prerelease(v) ? 'pre-release' : undefined })),
        latest,
      ),
  });
}

function checkPackageVersion(c: Candidate, requested?: string): Candidate {
  if (requested && c.version && !semver.satisfies(c.version, requested)) {
    throw new UserError(`This package contains ${c.skill.meta.slug}@${c.version}, which doesn't match --version ${requested}.`);
  }
  return c;
}

interface ListedSkill {
  /** Folder relative to the source root; "" is the root itself. */
  key: string;
  name: string;
  description?: string;
}

function describeSkillDir(abs: string, key: string, fallbackName: string): ListedSkill {
  const header = readHeader(abs);
  return { key, name: header?.name ?? (key ? path.posix.basename(key) : fallbackName), description: header?.description };
}

async function chooseSkills(listed: ListedSkill[], opts: AddOptions): Promise<ListedSkill[]> {
  ui.step(`Found ${pc.green(String(listed.length))} skill${listed.length === 1 ? '' : 's'}`);
  if (opts.skill?.length) {
    const picked = opts.skill.map((wanted) => {
      const w = wanted.toLowerCase();
      const hit = listed.find((l) => l.name.toLowerCase() === w || path.posix.basename(l.key).toLowerCase() === w);
      if (!hit) throw new UserError(`No skill called "${wanted}" here.`, `Found: ${listed.map((l) => l.name).join(', ')}`);
      return hit;
    });
    ui.step(`Selected ${picked.length} skill${picked.length === 1 ? '' : 's'}: ${pc.cyan(picked.map((p) => p.name).join(', '))}`);
    return picked;
  }
  if (listed.length === 1) return listed;
  const values = await decide<string[]>(undefined, {
    flag: `--skill <name> (one of: ${listed.map((l) => l.name).join(', ')})`,
    what: 'which skills to install',
    ask: () =>
      ui.multiselect(
        'Which skills do you want to install?',
        listed.map((l) => ({ value: l.key || '.', label: l.name, hint: l.description ? truncate(l.description, 60) : undefined })),
      ),
  });
  return listed.filter((l) => values.includes(l.key || '.'));
}

async function fromFolder(dir: string, opts: AddOptions): Promise<Candidate[]> {
  if (!fs.existsSync(dir)) throw new UserError(`No such folder: ${dir}`);
  if (fs.existsSync(path.join(dir, SKILL_FILE))) return [await fetchFolder(dir)];
  // The same skill is often reachable twice (e.g. .claude/skills/x symlinked to .agents/skills/x): list it once.
  const seen = new Set<string>();
  const keys = findSkillDirsBelow(dir).filter((k) => {
    const real = fs.realpathSync(path.join(dir, k));
    return !seen.has(real) && !!seen.add(real);
  });
  if (!keys.length) throw new UserError(`No ${SKILL_FILE} found in ${displayPath(dir)}.`);
  const chosen = await chooseSkills(
    keys.map((k) => describeSkillDir(path.join(dir, k), k, k)),
    opts,
  );
  return Promise.all(chosen.map((c) => fetchFolder(path.join(dir, c.key))));
}

const repoName = (url: string) => url.replace(/\.git$/, '').replace(/\/+$/, '').split(/[/:]/).pop() ?? url;

async function fromGit(input: Extract<ResolvedInput, { kind: 'git' }>, opts: AddOptions, cleanups: Cleanups): Promise<Candidate[]> {
  await ensureGit();
  const { url } = input;
  let ref = input.ref;
  let version: string | null = null;
  if (!ref) {
    const tags = await task('Checking for versions', () => lsRemoteTags(url), (t) => (t.length ? `Found ${t.length} tag${t.length === 1 ? '' : 's'}` : 'No version tags: using the latest commit'));
    const single = opts.skill?.length === 1 ? opts.skill[0]!.toLowerCase() : undefined;
    let found = single ? versionsFromTags(tags, single) : [];
    if (!found.length) found = versionsFromTags(tags);
    if (found.length) {
      const versions = found.map((f) => f.version);
      version = await chooseVersion(single ?? repoName(url), versions, newestStable(versions)!, opts.version, opts);
      ref = found.find((f) => f.version === version)!.tag;
    } else if (opts.version) {
      throw new UserError(`${url} has no version tags, so --version can't be used.`, 'Pick a revision with <url>#<branch|tag|commit>.');
    }
  }

  const snap = await task(`Cloning ${url}${ref ? `#${ref}` : ''}`, () => cloneSnapshot(url, ref), 'Repository cloned');
  cleanups.push(snap.dispose);
  let dirs = skillDirsFromTree(await listTree(snap.dir, snap.commit));
  if (input.subpath) {
    const sub = input.subpath.replace(/\/+$/, '');
    dirs = dirs.filter((d) => d === sub || d.startsWith(`${sub}/`));
  }
  if (!dirs.length) throw new UserError(`No ${SKILL_FILE} found in ${url}${input.subpath ? ` under ${input.subpath}` : ''}.`);

  await checkoutSparse(snap.dir, snap.commit, [SKILL_FILE]);
  const chosen = await chooseSkills(
    dirs.map((d) => describeSkillDir(path.join(snap.dir, d), d, repoName(url))),
    opts,
  );
  await checkoutSparse(snap.dir, snap.commit, chosen.map((c) => (c.key ? `/${c.key}/` : '/*')));

  return Promise.all(
    chosen.map(async (c): Promise<Candidate> => ({
      skill: await loadSkillDir(path.join(snap.dir, c.key), { requireSkillYaml: false }),
      source: { type: 'git', url, ...(ref ? { ref } : {}), subpath: c.key, commit: snap.commit },
      version,
      origin: `${url}${ref ? `#${ref}` : ''}`,
      official: false,
      verified: false,
    })),
  );
}

async function chooseProjectDir(opts: AddOptions): Promise<string> {
  if (opts.dir) return resolveDir(opts.dir);
  const fallback = findProjectRoot(process.cwd());
  return decide<string>(undefined, {
    yes: opts.yes,
    fallback,
    flag: '--dir <path>',
    what: 'the project folder',
    ask: async () =>
      resolveDir(
        await ui.text('Project directory', {
          initialValue: displayPath(fallback),
          validate: (v) => (fs.existsSync(path.resolve(expandHome(v.trim()))) ? undefined : "That folder doesn't exist"),
        }),
      ),
  });
}

async function chooseAgents(scope: Scope, projectDir: string, opts: AddOptions): Promise<AgentAdapter[]> {
  if (opts.agent?.length) return [...new Set(opts.agent.map(requireAdapter))];
  const detected = builtInAdapters.filter((a) => a.detect(scope, projectDir));
  const where = scope === 'global' ? 'on this machine' : `in ${displayPath(projectDir)}`;
  ui.step(
    detected.length
      ? `Detected ${pc.green(String(detected.length))} of ${builtInAdapters.length} supported agents ${where}: ${detected.map((a) => a.displayName).join(', ')}`
      : `No agents detected ${where}`,
  );
  const ids = await decide<string[]>(undefined, {
    yes: opts.yes,
    fallback: detected.length ? detected.map((a) => a.id) : undefined,
    flag: `--agent <id> (one of: ${agentIds().join(', ')})`,
    what: `which agents to install for (none detected ${where})`,
    ask: () =>
      ui.multiselect(
        'Which agents do you want to install to?',
        builtInAdapters.map((a) => ({ value: a.id, label: a.displayName, hint: showDir(a.skillsDir(scope, projectDir), scope, projectDir) })),
        detected.map((a) => a.id),
      ),
  });
  return ids.map(requireAdapter);
}
