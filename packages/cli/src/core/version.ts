import semver from 'semver';
import { SLUG_RE } from './manifest.ts';

export interface TagVersion {
  tag: string;
  version: string;
}

export function skillTag(slug: string, version: string): string {
  return `${slug}@${version}`;
}

export function parseSkillTag(tag: string): { slug: string; version: string } | null {
  const at = tag.lastIndexOf('@');
  if (at <= 0) return null;
  const slug = tag.slice(0, at);
  const version = tag.slice(at + 1);
  return SLUG_RE.test(slug) && semver.valid(version) === version ? { slug, version } : null;
}

/** Versions found in tags, newest first: "<slug>@x.y.z" when a slug is given, else plain "vX.Y.Z" / "X.Y.Z". */
export function versionsFromTags(tags: string[], slug?: string): TagVersion[] {
  const out: TagVersion[] = [];
  for (const tag of tags) {
    if (slug) {
      const parsed = parseSkillTag(tag);
      if (parsed?.slug === slug) out.push({ tag, version: parsed.version });
    } else {
      const v = tag.startsWith('v') ? tag.slice(1) : tag;
      if (semver.valid(v) === v) out.push({ tag, version: v });
    }
  }
  return out.sort((a, b) => semver.rcompare(a.version, b.version));
}

/** Newest version that isn't a pre-release; falls back to the newest of all. */
export function newestStable(versions: string[]): string | undefined {
  const sorted = [...versions].sort(semver.rcompare);
  return sorted.find((v) => !semver.prerelease(v)) ?? sorted[0];
}

/** Exact match first, then the highest version satisfying a range like ^1.2. */
export function pickVersion(available: string[], requested: string): string | undefined {
  if (available.includes(requested)) return requested;
  return semver.maxSatisfying(available, requested) ?? undefined;
}
