import path from 'node:path';
import semver from 'semver';
import type { SkillFile, SkillMeta } from '../types.ts';
import { CLI_VERSION } from '../version.ts';
import { builtInAdapters } from './agents/registry.ts';
import { formatBytes, totalSize } from './fsutil.ts';
import { collectSkillFiles, isSafeGlob, readSkillMeta, SKILL_YAML } from './manifest.ts';

export const WARN_SIZE = 1024 * 1024;
export const MAX_SIZE = 10 * 1024 * 1024;

export interface ValidationResult {
  ok: boolean;
  meta?: SkillMeta;
  files: SkillFile[];
  errors: string[];
  warnings: string[];
}

/** Every rule a skill must pass to be exported or published. */
export async function validateSkillDir(dir: string): Promise<ValidationResult> {
  const { meta, errors, warnings } = readSkillMeta(dir, { requireSkillYaml: true });
  let files: SkillFile[] = [];
  if (meta) {
    const folder = path.basename(path.resolve(dir));
    if (folder !== meta.slug) {
      errors.push(`The folder is named "${folder}" but SKILL.md says name: ${meta.slug}. They must match.`);
    }
    for (const pattern of meta.assets ?? []) {
      if (!isSafeGlob(pattern)) errors.push(`${SKILL_YAML}: assets pattern "${pattern}" must stay inside the skill folder`);
    }
    try {
      files = await collectSkillFiles(dir, meta);
    } catch (e) {
      errors.push((e as Error).message);
    }
    const size = totalSize(files);
    if (size > MAX_SIZE) errors.push(`The skill is ${formatBytes(size)}; the limit is ${formatBytes(MAX_SIZE)}.`);
    else if (size > WARN_SIZE) warnings.push(`The skill is ${formatBytes(size)}; skills over ${formatBytes(WARN_SIZE)} are slow to install.`);

    const known = builtInAdapters.map((a) => a.id);
    const unknown = (meta.agents ?? []).filter((a) => !known.includes(a));
    if (unknown.length) warnings.push(`${SKILL_YAML}: unknown agents: ${unknown.join(', ')} (known: ${known.join(', ')})`);
    if (meta.minCliVersion && semver.gt(meta.minCliVersion, CLI_VERSION)) {
      warnings.push(`${SKILL_YAML}: minCliVersion ${meta.minCliVersion} is newer than this skill-manager (${CLI_VERSION})`);
    }
  }
  return { ok: errors.length === 0, meta, files, errors, warnings };
}
