import pc from 'picocolors';
import type { LoadedSkill } from '../types.ts';
import { UserError } from '../core/errors.ts';
import { type Cleanups, fetchRegistrySkill } from '../core/fetchers.ts';
import { parseFrontmatter, SKILL_FILE } from '../core/manifest.ts';
import { renderMarkdown } from '../core/markdown.ts';
import { fetchIndex, findSkill, type IndexSkill, registryRepo } from '../core/registry.ts';
import { task } from '../core/ui.ts';

export interface InfoOptions {
  refresh?: boolean;
}

/** What `info` shows: the skill's files plus where they came from. */
interface View {
  skill: LoadedSkill;
  version?: string;
  /** The registry's entry for this skill, when it has one. */
  registry?: { repo: string; slug: string; entry: IndexSkill };
}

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
    view = { skill: c.skill, version, registry: { repo, slug, entry } };
  } finally {
    for (const fn of cleanups) fn();
  }

  console.log(render(view).join('\n'));
}

function bodyOf(skill: LoadedSkill): string {
  const md = skill.files.find((f) => f.path === SKILL_FILE);
  return md ? (parseFrontmatter(new TextDecoder().decode(md.data))?.body ?? '') : '';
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
  out.push('', ...renderMarkdown(meta.description, width));

  const body = renderMarkdown(bodyOf(view.skill), width);
  if (body.length) out.push('', section('What it does', width), '', ...body);

  while (out[out.length - 1] === '') out.pop();
  return out;
}
