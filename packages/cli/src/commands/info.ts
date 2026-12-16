import pc from 'picocolors';
import semver from 'semver';
import type { LoadedSkill } from '../types.ts';
import { builtInAdapters } from '../core/agents/registry.ts';
import { UserError } from '../core/errors.ts';
import { type Cleanups, fetchRegistrySkill } from '../core/fetchers.ts';
import { formatBytes, isScript, totalSize } from '../core/fsutil.ts';
import { parseFrontmatter, SKILL_FILE } from '../core/manifest.ts';
import { renderMarkdown } from '../core/markdown.ts';
import { fetchIndex, findSkill, type IndexSkill, registryRepo } from '../core/registry.ts';
import { checkSafety } from '../core/safety.ts';
import { task } from '../core/ui.ts';
import { RISK_LABEL } from './shared.ts';

export interface InfoOptions {
  refresh?: boolean;
}

/** What `info` shows: the skill's files plus where they came from. */
interface View {
  skill: LoadedSkill;
  version?: string;
  /** The registry's entry for this skill, when it has one. */
  registry?: { repo: string; slug: string; entry: IndexSkill; verified?: boolean };
}

const MAX_FILES = 20;

export async function infoCommand(name: string, opts: InfoOptions): Promise<void> {
  const repo = registryRepo();
  const { index } = await fetchIndex(repo, { refresh: opts.refresh });
  const found = findSkill(index, name);
  if (!found) throw new UserError(`No skill called "${name}" in the registry (${repo}).`, 'See what is available: skill-manager list --available');
  const [slug, entry] = found;
  const version = entry.latest;

  let view: View;
  const cleanups: Cleanups = [];
  try {
    const c = await task(`Downloading ${slug}@${version}`, () => fetchRegistrySkill(repo, slug, version, entry.versions[version]?.package, cleanups));
    view = { skill: c.skill, version, registry: { repo, slug, entry, verified: c.verified } };
  } finally {
    for (const fn of cleanups) fn();
  }

  console.log(render(view).join('\n'));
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
  if (view.registry) {
    const { entry } = view.registry;
    const versions = Object.keys(entry.versions).sort(semver.rcompare);
    const shown = versions.slice(0, 5).map((v) => (v === entry.latest ? `${pc.green(v)} ${pc.dim(`(latest, ${entry.versions[v]!.publishedAt.slice(0, 10)})`)}` : v));
    rows.push(['Registry', `Athenaeum ${pc.dim(view.registry.repo)}`]);
    rows.push(['Versions', shown.join(pc.dim(' · ')) + (versions.length > 5 ? pc.dim(` · ${versions.length - 5} more`) : '')]);
  }
  if (meta.tags.length) rows.push(['Tags', meta.tags.join(', ')]);
  rows.push(['Agents', agentList(meta.agents)]);
  if (meta.minCliVersion) rows.push(['Requires', `skill-manager ≥ ${meta.minCliVersion}`]);
  const deps = Object.entries(meta.dependencies);
  if (deps.length) rows.push(['Depends on', deps.map(([n, r]) => `${n} ${pc.dim(r)}`).join(', ')]);
  const labelWidth = Math.max(...rows.map(([k]) => k.length));
  for (const [k, v] of rows) out.push(`${pc.bold(k.padEnd(labelWidth))}  ${v}`);

  const body = renderMarkdown(bodyOf(view.skill), width);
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

  out.push(`Install: ${pc.cyan(`skill-manager add ${meta.slug}`)}`);
  while (out[out.length - 1] === '') out.pop();
  return out;
}
