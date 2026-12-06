import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { packSkill, type PackageSource } from '../core/archive.ts';
import { UserError } from '../core/errors.ts';
import { formatBytes, sha256 } from '../core/fsutil.ts';
import { gitInfo } from '../core/git.ts';
import { displayPath, expandHome } from '../core/paths.ts';
import { validateSkillDir } from '../core/validate.ts';
import { ensureSkillYaml, pickSkillDirs } from './pick.ts';
import { printProblems } from './shared.ts';

export interface ExportOptions {
  out?: string;
  tag?: string;
  json?: boolean;
  agent?: string[];
  skill?: string[];
  version?: string;
  yes?: boolean;
}

export async function exportCommand(dirArg: string | undefined, opts: ExportOptions): Promise<void> {
  const dirs = await pickSkillDirs(dirArg, opts, 'export', true);
  if (opts.out && dirs.length > 1) throw new UserError('--out names a single file; export one skill at a time to use it.');
  const results: { file: string; slug: string; version: string; sha256: string; size: number }[] = [];
  for (const dir of dirs) {
    await ensureSkillYaml(dir, opts);
    const result = await validateSkillDir(dir);
    if (!result.ok || !result.meta) {
      printProblems(result);
      throw new UserError(`Can't export ${displayPath(dir)} until the problems above are fixed.`);
    }
    const { meta, files } = result;
    let source: PackageSource = {};
    try {
      source = await gitInfo(dir);
    } catch {
      // Not a git checkout, or git isn't installed: the package just won't record where it came from.
    }
    if (opts.tag) source.tag = opts.tag;

    const data = packSkill({ meta, files }, Object.keys(source).length ? source : undefined);
    const out = path.resolve(expandHome(opts.out ?? `${meta.slug}-${meta.version}.skillpkg`));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data);
    results.push({ file: out, slug: meta.slug, version: meta.version!, sha256: sha256(data), size: data.byteLength });
    if (!opts.json) {
      printProblems({ errors: [], warnings: result.warnings });
      console.log(`${pc.green('✔')} Exported ${meta.slug}@${meta.version} to ${displayPath(out)} (${formatBytes(data.byteLength)}, ${files.length} files)`);
      console.log(pc.dim(`  Install it anywhere with: skill-manager add ${path.relative(process.cwd(), out).startsWith('..') ? displayPath(out) : `./${path.relative(process.cwd(), out)}`}`));
    }
  }
  if (opts.json) console.log(JSON.stringify(results.length === 1 ? results[0] : results));
}
