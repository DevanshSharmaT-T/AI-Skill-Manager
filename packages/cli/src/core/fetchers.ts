import fs from 'node:fs';
import path from 'node:path';
import type { LoadedSkill, SkillSource } from '../types.ts';
import { unpackSkill } from './archive.ts';
import { UserError } from './errors.ts';
import { sha256 } from './fsutil.ts';
import { checkoutSparse, cloneSnapshot } from './git.ts';
import { loadSkillDir } from './manifest.ts';
import { displayPath } from './paths.ts';
import { download, DownloadError, type IndexVersion, registryGitUrl } from './registry.ts';
import { skillTag } from './version.ts';

/** A skill that has been fetched and is ready to install. */
export interface Candidate {
  skill: LoadedSkill;
  source: SkillSource;
  version: string | null;
  package?: { url: string; sha256: string };
  /** Where it came from, for display. */
  origin: string;
  /** From the official registry. */
  official: boolean;
  /** The package checksum matched the registry index. */
  verified: boolean;
}

export type Cleanups = Array<() => void>;

function expectSkill(skill: LoadedSkill, slug: string, version?: string): LoadedSkill {
  if (skill.meta.slug !== slug || (version && skill.meta.version !== version)) {
    throw new UserError(`Expected ${slug}${version ? `@${version}` : ''} but got ${skill.meta.slug}@${skill.meta.version ?? '?'}.`);
  }
  return skill;
}

/** Downloads a released version, checking its checksum; falls back to git if the package file is missing. */
export async function fetchRegistrySkill(
  repo: string,
  slug: string,
  version: string,
  pkg: Pick<IndexVersion['package'], 'url' | 'sha256'> | undefined,
  cleanups: Cleanups,
): Promise<Candidate> {
  const base = { source: { type: 'registry', registry: repo } as SkillSource, version, origin: `registry (${repo})`, official: true };
  if (pkg) {
    try {
      const data = await download(pkg.url);
      if (sha256(data) !== pkg.sha256) {
        throw new UserError(`Checksum mismatch for ${slug}@${version}: the download is corrupted or was tampered with.`);
      }
      const skill = expectSkill(unpackSkill(data).skill, slug, version);
      return { ...base, skill, package: { url: pkg.url, sha256: pkg.sha256 }, verified: true };
    } catch (e) {
      if (!(e instanceof DownloadError && e.status === 404)) throw e;
    }
  }
  const snap = await cloneSnapshot(registryGitUrl(repo), skillTag(slug, version));
  cleanups.push(snap.dispose);
  await checkoutSparse(snap.dir, snap.commit, [`/skills/${slug}/`]);
  const skill = expectSkill(await loadSkillDir(path.join(snap.dir, 'skills', slug), { requireSkillYaml: true }), slug, version);
  return { ...base, skill, verified: false };
}

/** Loads one skill folder from a git repo at a branch, tag or commit. */
export async function fetchGitSkill(
  url: string,
  ref: string | undefined,
  subpath: string,
  cleanups: Cleanups,
): Promise<{ skill: LoadedSkill; commit: string }> {
  const snap = await cloneSnapshot(url, ref);
  cleanups.push(snap.dispose);
  await checkoutSparse(snap.dir, snap.commit, [subpath ? `/${subpath}/` : '/*']);
  const skill = await loadSkillDir(path.join(snap.dir, subpath), { requireSkillYaml: false });
  return { skill, commit: snap.commit };
}

export function fetchPackageFile(file: string): Candidate {
  if (!fs.existsSync(file)) throw new UserError(`No such file: ${file}`);
  const data = new Uint8Array(fs.readFileSync(file));
  const { skill } = unpackSkill(data);
  return {
    skill,
    source: { type: 'file', path: file, sha256: sha256(data) },
    version: skill.meta.version ?? null,
    origin: displayPath(file),
    official: false,
    verified: false,
  };
}

export async function fetchPackageUrl(url: string): Promise<Candidate> {
  const data = await download(url);
  const { skill } = unpackSkill(data);
  return {
    skill,
    source: { type: 'url', url, sha256: sha256(data) },
    version: skill.meta.version ?? null,
    origin: url,
    official: false,
    verified: false,
  };
}

export async function fetchFolder(dir: string): Promise<Candidate> {
  const skill = await loadSkillDir(dir, { requireSkillYaml: false });
  return {
    skill,
    source: { type: 'folder', path: dir },
    version: skill.meta.version ?? null,
    origin: displayPath(dir),
    official: false,
    verified: false,
  };
}
