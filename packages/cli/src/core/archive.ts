import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import semver from 'semver';
import { z } from 'zod';
import type { LoadedSkill, SkillFile, SkillMeta } from '../types.ts';
import { UserError } from './errors.ts';
import { isSafeRelativePath, sha256 } from './fsutil.ts';
import { FrontmatterSchema, parseFrontmatter, SKILL_FILE, SLUG_RE } from './manifest.ts';

const MANIFEST = 'manifest.json';
const SUMS = 'SHA256SUMS';
const MAX_ENTRIES = 5000;
const MAX_UNPACKED_BYTES = 50 * 1024 * 1024;
// Fixed timestamps make the same files produce the same package bytes.
const MTIME = new Date('1980-01-02T00:00:00Z');

export interface PackageSource {
  repo?: string;
  tag?: string;
  commit?: string;
}

const PackageManifestSchema = z.object({
  schemaVersion: z.literal(1),
  slug: z.string().regex(SLUG_RE),
  version: z.string().refine((v) => semver.valid(v) === v),
  description: z.string(),
  displayName: z.string().optional(),
  author: z.string().optional(),
  license: z.string().optional(),
  agents: z.array(z.string()).optional(),
  tags: z.array(z.string()).default([]),
  dependencies: z.record(z.string(), z.string()).default({}),
  minCliVersion: z.string().optional(),
  source: z.object({ repo: z.string().optional(), tag: z.string().optional(), commit: z.string().optional() }).optional(),
  builtAt: z.string(),
});

export type PackageManifest = z.infer<typeof PackageManifestSchema>;

export function packSkill(skill: LoadedSkill, source?: PackageSource, builtAt = new Date().toISOString()): Uint8Array {
  const { meta } = skill;
  if (!meta.version) throw new UserError(`${meta.slug} has no version; add one to skill.yaml ("skill-manager init" creates it).`);
  const manifest: PackageManifest = {
    schemaVersion: 1,
    slug: meta.slug,
    version: meta.version,
    description: meta.description,
    displayName: meta.displayName,
    author: meta.author,
    license: meta.license,
    agents: meta.agents,
    tags: meta.tags,
    dependencies: meta.dependencies,
    minCliVersion: meta.minCliVersion,
    source,
    builtAt,
  };
  const entries: Zippable = {
    [MANIFEST]: [strToU8(JSON.stringify(manifest, null, 2) + '\n'), { mtime: MTIME }],
    [SUMS]: [strToU8(skill.files.map((f) => `${sha256(f.data)}  ${f.path}`).join('\n') + '\n'), { mtime: MTIME }],
  };
  for (const file of skill.files) {
    if (file.path === MANIFEST || file.path === SUMS) throw new UserError(`A skill can't contain a file named ${file.path}.`);
    entries[file.path] = [file.data, { mtime: MTIME }];
  }
  return zipSync(entries, { level: 9 });
}

/** Opens a .skillpkg, rejecting unsafe paths, oversized archives and checksum mismatches. */
export function unpackSkill(data: Uint8Array): { skill: LoadedSkill; manifest: PackageManifest } {
  let count = 0;
  let unpacked = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(data, {
      filter(file) {
        count += 1;
        unpacked += file.originalSize;
        if (count > MAX_ENTRIES) throw new UserError(`The package has more than ${MAX_ENTRIES} files.`);
        if (unpacked > MAX_UNPACKED_BYTES) throw new UserError('The package unpacks to more than 50 MB.');
        if (file.name.endsWith('/')) return false;
        if (!isSafeRelativePath(file.name)) throw new UserError(`Unsafe path in package: ${file.name}`);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError(`Not a valid .skillpkg file (${(e as Error).message}).`);
  }

  const manifestBytes = entries[MANIFEST];
  const sumsBytes = entries[SUMS];
  if (!manifestBytes || !sumsBytes) throw new UserError(`Not a valid .skillpkg file: ${MANIFEST} or ${SUMS} is missing.`);
  let manifest: PackageManifest;
  try {
    const parsed = PackageManifestSchema.safeParse(JSON.parse(strFromU8(manifestBytes)));
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; '));
    manifest = parsed.data;
  } catch (e) {
    throw new UserError(`The package's ${MANIFEST} is invalid (${(e as Error).message}).`);
  }

  const sums = new Map<string, string>();
  for (const line of strFromU8(sumsBytes).split('\n')) {
    const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line.trim());
    if (m) sums.set(m[2]!, m[1]!);
  }
  const files: SkillFile[] = [];
  for (const [name, bytes] of Object.entries(entries)) {
    if (name === MANIFEST || name === SUMS) continue;
    const expected = sums.get(name);
    if (!expected) throw new UserError(`${name} isn't listed in the package's ${SUMS}.`);
    if (sha256(bytes) !== expected) throw new UserError(`Checksum mismatch for ${name}: the package is corrupted or was modified.`);
    files.push({ path: name, data: bytes });
  }
  for (const name of sums.keys()) {
    if (!(name in entries)) throw new UserError(`${name} is listed in ${SUMS} but missing from the package.`);
  }

  const skillMd = files.find((f) => f.path === SKILL_FILE);
  if (!skillMd) throw new UserError(`The package has no ${SKILL_FILE}.`);
  const header = FrontmatterSchema.safeParse(parseFrontmatter(strFromU8(skillMd.data))?.data);
  if (!header.success || header.data.name !== manifest.slug) {
    throw new UserError(`The package's ${SKILL_FILE} header doesn't match its manifest (${manifest.slug}).`);
  }

  const meta: SkillMeta = {
    slug: manifest.slug,
    description: header.data.description,
    version: manifest.version,
    displayName: manifest.displayName,
    author: manifest.author,
    license: manifest.license,
    agents: manifest.agents,
    tags: manifest.tags,
    dependencies: manifest.dependencies,
    minCliVersion: manifest.minCliVersion,
  };
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { skill: { meta, files }, manifest };
}
