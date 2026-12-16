import path from 'node:path';
import pc from 'picocolors';
import semver from 'semver';
import type { LoadedSkill, Scope } from '../types.ts';
import { agentIds, builtInAdapters } from '../core/agents/registry.ts';
import { UserError } from '../core/errors.ts';
import { type Cleanups, fetchRegistrySkill } from '../core/fetchers.ts';
import { formatBytes, isScript, listFiles, readSkillFiles, totalSize } from '../core/fsutil.ts';
import { findLockKey, lockFilePath, readLock } from '../core/lockfile.ts';
import { parseFrontmatter, SKILL_FILE, loadSkillDir } from '../core/manifest.ts';
import { renderMarkdown } from '../core/markdown.ts';
import { displayPath, findProjectRoot, toPosix } from '../core/paths.ts';
import { fetchIndex, findSkill, type IndexSkill, registryRepo } from '../core/registry.ts';
import { checkSafety } from '../core/safety.ts';
import { type FoundSkill, scanSkills, skillRoots } from '../core/scan.ts';
import { task } from '../core/ui.ts';
import { resolveDir, RISK_LABEL } from './shared.ts';

export interface InfoOptions {
  version?: string;
  registry?: boolean;
  scope?: Scope;
  dir?: string;
  json?: boolean;
  refresh?: boolean;
}

/** What `info` shows: the skill's files plus where they came from. */
interface View {
  skill: LoadedSkill;
  version?: string;
  /** Set when the skill was read from an agent folder on this machine. */
  local?: FoundSkill;
  /** The registry's entry for this skill, when it has one. */
  registry?: { repo: string; slug: string; entry: IndexSkill; verified?: boolean };
  /** False when the registry couldn't be reached, so its absence means nothing. */
  registryChecked: boolean;
  root: string;
}

const MAX_FILES = 20;

export async function infoCommand(name: string, opts: InfoOptions): Promise<void> {
  const root = opts.dir ? resolveDir(opts.dir) : findProjectRoot(process.cwd());
  const scopes: Scope[] = opts.scope ? [opts.scope] : ['project', 'global'];
  const wanted = name.toLowerCase();
  const localSkills = scanSkills(skillRoots(agentIds(), root, scopes));
  const local = opts.registry || opts.version ? undefined : localSkills.find((s) => s.name.toLowerCase() === wanted);

  const repo = registryRepo();
  // A local skill doesn't need the registry, so a registry that can't be reached only hides the "latest" line.
  const index = await fetchIndex(repo, { refresh: opts.refresh }).then(
    (r) => r.index,
    (e: unknown) => {
      if (local) return undefined;
      throw e;
    },
  );
  const found = index && findSkill(index, name);
  const registry = found ? { repo, slug: found[0], entry: found[1] } : undefined;

  let view: View;
  if (local) {
    view = { skill: await readLocal(local), local, registry, registryChecked: Boolean(index), root };
    view.version = view.skill.meta.version ?? installedVersion(local.name, root, scopes);
  } else if (registry) {
    const versions = Object.keys(registry.entry.versions);
    const version = opts.version ? semver.maxSatisfying(versions, opts.version) ?? undefined : registry.entry.latest;
    if (!version) throw new UserError(`${registry.slug} has no version matching "${opts.version}".`, `Available: ${versions.sort(semver.rcompare).join(', ')}`);
    const cleanups: Cleanups = [];
    try {
      const c = await quietTask(opts.json, `Downloading ${registry.slug}@${version}`, () =>
        fetchRegistrySkill(repo, registry.slug, version, registry.entry.versions[version]?.package, cleanups),
      );
      view = { skill: c.skill, version, registry: { ...registry, verified: c.verified }, local: localSkills.find((s) => s.name === registry.slug), registryChecked: true, root };
    } finally {
      for (const fn of cleanups) fn();
    }
  } else {
    const names = [...new Set([...localSkills.map((s) => s.name), ...Object.keys(index?.skills ?? {})])];
    const close = names.filter((n) => n.includes(wanted) || wanted.includes(n) || distance(n, wanted) <= 2).slice(0, 5);
    throw new UserError(
      `No skill called "${name}" in your agent folders or the registry (${repo}).`,
      close.length ? `Did you mean: ${close.join(', ')}?` : 'See what is available: skill-manager list --available',
    );
  }

  if (opts.json) console.log(JSON.stringify(toJson(view), null, 2));
  else console.log(render(view).join('\n'));
}

/** Edit distance, to suggest the skill a typo meant. */
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]!;
}

/** Reads a skill from an agent folder, even a hand-written one that wouldn't pass `validate`. */
async function readLocal(found: FoundSkill): Promise<LoadedSkill> {
  try {
    return await loadSkillDir(found.dir, { requireSkillYaml: false });
  } catch {
    return {
      meta: { slug: found.name, description: found.description ?? '', tags: [], dependencies: {} },
      files: readSkillFiles(found.dir, listFiles(found.dir)),
    };
  }
}

function installedVersion(name: string, root: string, scopes: Scope[]): string | undefined {
  for (const scope of scopes) {
    const lock = readLock(lockFilePath(scope, root));
    const key = findLockKey(lock, name);
    if (key && lock.skills[key]?.version) return lock.skills[key].version ?? undefined;
  }
  return undefined;
}

async function quietTask<T>(quiet: boolean | undefined, message: string, fn: () => Promise<T>): Promise<T> {
  return quiet ? fn() : task(message, fn);
}

function bodyOf(skill: LoadedSkill): string {
  const md = skill.files.find((f) => f.path === SKILL_FILE);
  return md ? (parseFrontmatter(new TextDecoder().decode(md.data))?.body ?? '') : '';
}

function agentList(ids: string[] | undefined): string {
  if (!ids?.length) return 'all';
  return ids.map((id) => builtInAdapters.find((a) => a.id === id)?.displayName ?? id).join(', ');
}

function section(title: string, width: number): string {
  return `${pc.bold(pc.yellow(title))} ${pc.dim('─'.repeat(Math.max(0, Math.min(width, 72) - title.length - 1)))}`;
}

function render(view: View): string[] {
  const { meta, files } = view.skill;
  const width = Math.min(Math.max((process.stdout.columns ?? 80) - 2, 40), 100);
  const out: string[] = [];
  const title = meta.displayName ?? meta.slug;
  const byline = [title !== meta.slug ? meta.slug : '', meta.author ? `by ${meta.author}` : '', meta.license ?? ''].filter(Boolean).join(' · ');

  out.push(`${pc.bold(pc.cyan(title))}${view.version ? `  ${pc.green(`v${view.version}`)}` : ''}`);
  if (byline) out.push(pc.dim(byline));
  out.push('', ...renderMarkdown(meta.description, width), '');

  const rows: [string, string][] = [];
  if (view.local) rows.push(['Installed', `${pc.magenta(view.local.places.join(', '))} ${pc.dim(view.root && view.local.dir.startsWith(view.root + path.sep) ? toPosix(path.relative(view.root, view.local.dir)) : displayPath(view.local.dir))}`]);
  if (view.registry) {
    const { entry } = view.registry;
    const versions = Object.keys(entry.versions).sort(semver.rcompare);
    const shown = versions.slice(0, 5).map((v) => (v === entry.latest ? `${pc.green(v)} ${pc.dim(`(latest, ${entry.versions[v]!.publishedAt.slice(0, 10)})`)}` : v));
    rows.push(['Registry', `Athenaeum ${pc.dim(view.registry.repo)}`]);
    rows.push(['Versions', shown.join(pc.dim(' · ')) + (versions.length > 5 ? pc.dim(` · ${versions.length - 5} more`) : '')]);
  } else if (view.local) {
    rows.push(['Registry', pc.dim(view.registryChecked ? 'not in the registry' : "couldn't reach the registry")]);
  }
  if (meta.tags.length) rows.push(['Tags', meta.tags.join(', ')]);
  rows.push(['Agents', agentList(meta.agents)]);
  if (meta.minCliVersion) rows.push(['Requires', `skill-manager ≥ ${meta.minCliVersion}`]);
  const deps = Object.entries(meta.dependencies);
  if (deps.length) rows.push(['Depends on', deps.map(([n, r]) => `${n} ${pc.dim(r)}`).join(', ')]);
  const labelWidth = Math.max(...rows.map(([k]) => k.length));
  for (const [k, v] of rows) out.push(`${pc.bold(k.padEnd(labelWidth))}  ${v}`);

  // Most SKILL.md files open with "# <name>", which the title above already shows.
  const body = renderMarkdown(bodyOf(view.skill).replace(/^\s*#\s+(.+)\n/, (line, h: string) => ([title, meta.slug].some((t) => t.toLowerCase() === h.trim().toLowerCase()) ? '' : line)), width);
  if (body.length) out.push('', section('What it does', width), '', ...body);

  out.push('', section(`Files (${files.length}, ${formatBytes(totalSize(files))})`, width));
  const pathWidth = Math.max(...files.slice(0, MAX_FILES).map((f) => f.path.length));
  for (const f of files.slice(0, MAX_FILES)) {
    out.push(`  ${f.path.padEnd(pathWidth)}  ${pc.dim(formatBytes(f.data.byteLength).padStart(8))}${isScript(f) ? pc.yellow('  script') : ''}`);
  }
  if (files.length > MAX_FILES) out.push(pc.dim(`  … ${files.length - MAX_FILES} more`));

  const safety = checkSafety(files);
  const verified = view.registry?.verified ? pc.dim(' · checksum verified') : '';
  out.push('', `${pc.bold('Safety')}  ${RISK_LABEL[safety.risk]}${verified}`);
  for (const f of safety.findings) out.push(`  ${pc.yellow('!')} ${f.file}: ${f.issue}`);
  out.push(pc.dim('  A quick local scan, not a security audit.'), '');

  const latest = view.registry?.entry.latest;
  if (!view.local) out.push(`Install: ${pc.cyan(`skill-manager add ${meta.slug}`)}`);
  else if (latest && view.version && semver.valid(view.version) && semver.gt(latest, view.version)) {
    out.push(`Update available: ${view.version} → ${pc.green(latest)}  ${pc.cyan(`skill-manager update ${meta.slug}`)}`);
  }
  while (out[out.length - 1] === '') out.pop();
  return out;
}

function toJson(view: View) {
  const { meta, files } = view.skill;
  return {
    ...meta,
    version: view.version ?? null,
    installed: view.local ? { dir: view.local.dir, places: view.local.places } : null,
    registry: view.registry
      ? { repo: view.registry.repo, latest: view.registry.entry.latest, versions: Object.keys(view.registry.entry.versions).sort(semver.rcompare) }
      : null,
    instructions: bodyOf(view.skill),
    files: files.map((f) => ({ path: f.path, size: f.data.byteLength, script: isScript(f) })),
    safety: checkSafety(files),
  };
}
