import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { UserError } from './errors.ts';
import { cacheDir } from './paths.ts';
import { skillTag } from './version.ts';

export const DEFAULT_REGISTRY = 'DevanshSharmaT-T/AI-Skill-Manager';
export const REGISTRY_BRANCH = 'Athenaeum';
const INDEX_TTL_MS = 10 * 60 * 1000;

export function registryRepo(): string {
  const repo = process.env.SKILL_MANAGER_REGISTRY?.trim() || DEFAULT_REGISTRY;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new UserError(`SKILL_MANAGER_REGISTRY must look like owner/repo (got "${repo}").`);
  return repo;
}

export const registryGitUrl = (repo: string) => `https://github.com/${repo}.git`;
export const indexUrl = (repo: string) => `https://github.com/${repo}/releases/download/registry/registry.json`;
export const packageUrl = (repo: string, slug: string, version: string) =>
  `https://github.com/${repo}/releases/download/${encodeURIComponent(skillTag(slug, version))}/${slug}-${version}.skillpkg`;

const IndexVersionSchema = z.object({
  tag: z.string(),
  commit: z.string().optional(),
  publishedAt: z.string(),
  minCliVersion: z.string().optional(),
  package: z.object({ url: z.string(), sha256: z.string(), size: z.number() }),
});

const IndexSkillSchema = z.object({
  displayName: z.string().optional(),
  description: z.string(),
  tags: z.array(z.string()).default([]),
  agents: z.array(z.string()).optional(),
  latest: z.string(),
  versions: z.record(z.string(), IndexVersionSchema),
});

export const IndexSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  registry: z.string(),
  skills: z.record(z.string(), IndexSkillSchema),
});

export type RegistryIndex = z.infer<typeof IndexSchema>;
export type IndexSkill = z.infer<typeof IndexSkillSchema>;
export type IndexVersion = z.infer<typeof IndexVersionSchema>;

export class DownloadError extends UserError {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`Download failed (HTTP ${status}): ${url}`);
  }
}

export class NetworkError extends UserError {}

export async function download(url: string): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new NetworkError(`Couldn't download ${url} (${(e as Error).message}).`, 'Check your internet connection and try again.');
  }
  if (!res.ok) throw new DownloadError(url, res.status);
  return new Uint8Array(await res.arrayBuffer());
}

function cacheFile(repo: string): string {
  return path.join(cacheDir(), 'registry', `${repo.replace('/', '__')}.json`);
}

function readCache(file: string): { fetchedAt: number; index: RegistryIndex } | undefined {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { fetchedAt: number; index: unknown };
    const index = IndexSchema.safeParse(data.index);
    return index.success && typeof data.fetchedAt === 'number' ? { fetchedAt: data.fetchedAt, index: index.data } : undefined;
  } catch {
    return undefined;
  }
}

/** The cached registry index however old it is, without going online; for tab completion. */
export function cachedIndex(repo: string): RegistryIndex | undefined {
  return readCache(cacheFile(repo))?.index;
}

/** The registry index, from a 10-minute cache or GitHub; falls back to a stale cache when offline. */
export async function fetchIndex(repo: string, opts: { refresh?: boolean } = {}): Promise<{ index: RegistryIndex; stale: boolean }> {
  const file = cacheFile(repo);
  const cached = readCache(file);
  if (cached && !opts.refresh && Date.now() - cached.fetchedAt < INDEX_TTL_MS) return { index: cached.index, stale: false };
  try {
    const data = await download(indexUrl(repo));
    const parsed = IndexSchema.safeParse(JSON.parse(new TextDecoder().decode(data)));
    if (!parsed.success) {
      throw new UserError(`The registry index of ${repo} is invalid or newer than this skill-manager.`, 'Update with: npm i -g athenaeum-cli@latest');
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ fetchedAt: Date.now(), index: parsed.data }));
    return { index: parsed.data, stale: false };
  } catch (e) {
    if (e instanceof DownloadError && e.status === 404) {
      throw new UserError(`The registry ${repo} has no published skills yet.`, 'Skills appear after their first release from the Athenaeum branch.');
    }
    const unreachable = e instanceof NetworkError || (e instanceof DownloadError && e.status >= 500);
    if (cached && unreachable) return { index: cached.index, stale: true };
    throw e;
  }
}

/** Finds a skill by slug or display name, ignoring case. */
export function findSkill(index: RegistryIndex, name: string): [string, IndexSkill] | undefined {
  const wanted = name.toLowerCase();
  return Object.entries(index.skills).find(([slug, s]) => slug === wanted || s.displayName?.toLowerCase() === wanted);
}
