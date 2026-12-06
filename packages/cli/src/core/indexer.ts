import fs from 'node:fs';
import path from 'node:path';
import { unpackSkill } from './archive.ts';
import { sha256 } from './fsutil.ts';
import { readSkillMeta, SKILL_FILE } from './manifest.ts';
import { type IndexSkill, packageUrl, type RegistryIndex } from './registry.ts';
import { newestStable, skillTag } from './version.ts';
import semver from 'semver';

/**
 * Builds registry.json for CI: versions are carried over from the previous index plus the newly released
 * packages; descriptions, tags and agents come from the skills currently on the branch. Skills that are
 * no longer on the branch, or have no released version, are left out.
 */
export function buildIndex(opts: {
  repo: string;
  skillsDir: string;
  previous?: RegistryIndex;
  packages: Uint8Array[];
  now?: string;
}): RegistryIndex {
  const skills: Record<string, IndexSkill> = structuredClone(opts.previous?.skills ?? {});

  for (const data of opts.packages) {
    const { manifest } = unpackSkill(data);
    const entry = (skills[manifest.slug] ??= {
      description: manifest.description,
      tags: manifest.tags,
      agents: manifest.agents,
      displayName: manifest.displayName,
      latest: manifest.version,
      versions: {},
    });
    entry.versions[manifest.version] = {
      tag: skillTag(manifest.slug, manifest.version),
      commit: manifest.source?.commit,
      publishedAt: manifest.builtAt,
      minCliVersion: manifest.minCliVersion,
      package: { url: packageUrl(opts.repo, manifest.slug, manifest.version), sha256: sha256(data), size: data.byteLength },
    };
  }

  const present = new Set<string>();
  for (const name of fs.existsSync(opts.skillsDir) ? fs.readdirSync(opts.skillsDir) : []) {
    const dir = path.join(opts.skillsDir, name);
    if (!fs.existsSync(path.join(dir, SKILL_FILE))) continue;
    const { meta } = readSkillMeta(dir, { requireSkillYaml: false });
    if (!meta) continue;
    present.add(meta.slug);
    const entry = skills[meta.slug];
    if (entry) {
      entry.displayName = meta.displayName;
      entry.description = meta.description;
      entry.tags = meta.tags;
      entry.agents = meta.agents;
    }
  }

  const sorted: Record<string, IndexSkill> = {};
  for (const slug of Object.keys(skills).sort()) {
    const entry = skills[slug]!;
    const versions = Object.keys(entry.versions).sort(semver.rcompare);
    if (!present.has(slug) || !versions.length) continue;
    sorted[slug] = {
      ...entry,
      latest: newestStable(versions)!,
      versions: Object.fromEntries(versions.map((v) => [v, entry.versions[v]!])),
    };
  }
  return { schemaVersion: 1, generatedAt: opts.now ?? new Date().toISOString(), registry: opts.repo, skills: sorted };
}
