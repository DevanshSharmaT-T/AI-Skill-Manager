import path from 'node:path';
import pc from 'picocolors';
import semver from 'semver';
import { formatBytes, totalSize } from '../core/fsutil.ts';
import { lsRemoteTags } from '../core/git.ts';
import { expandHome } from '../core/paths.ts';
import { validateSkillDir } from '../core/validate.ts';
import { versionsFromTags } from '../core/version.ts';
import { printProblems } from './shared.ts';

export interface ValidateOptions {
  json?: boolean;
  /** A git URL or path whose "<slug>@x.y.z" tags the version must be newer than. */
  against?: string;
}

export async function validateCommand(dirArg: string | undefined, opts: ValidateOptions): Promise<void> {
  const dir = path.resolve(expandHome(dirArg ?? '.'));
  const result = await validateSkillDir(dir);
  const { meta } = result;
  if (opts.against && meta?.version) {
    const latest = versionsFromTags(await lsRemoteTags(opts.against), meta.slug)[0];
    if (latest && !semver.gt(meta.version, latest.version)) {
      result.errors.push(`Version ${meta.version} must be higher than the latest release (${latest.version}). Bump it in skill.yaml.`);
    }
  }
  const ok = result.errors.length === 0;

  if (opts.json) {
    console.log(JSON.stringify({ ok, meta: meta ?? null, files: result.files.map((f) => f.path), errors: result.errors, warnings: result.warnings }, null, 2));
  } else {
    printProblems(result);
    if (ok && meta) {
      console.log(`${pc.green('✔')} ${meta.slug}@${meta.version} is valid (${result.files.length} files, ${formatBytes(totalSize(result.files))})`);
    }
  }
  if (!ok) process.exitCode = 1;
}
