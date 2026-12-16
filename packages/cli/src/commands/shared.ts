import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import semver from 'semver';
import type { Scope } from '../types.ts';
import { CLI_VERSION } from '../version.ts';
import { CancelledError, UserError } from '../core/errors.ts';
import type { Candidate } from '../core/fetchers.ts';
import { formatBytes, totalSize } from '../core/fsutil.ts';
import { checkSafety, type Risk } from '../core/safety.ts';
import type { Conflict, InstallPlan } from '../core/install.ts';
import { describeSource } from '../core/lockfile.ts';
import { displayPath, expandHome, findProjectRoot, homeDir, toPosix } from '../core/paths.ts';
import { decide, ui } from '../core/ui.ts';
import type { ValidationResult } from '../core/validate.ts';

export interface ScopeOptions {
  scope?: Scope;
  dir?: string;
}

export function resolveDir(dir: string): string {
  const abs = path.resolve(expandHome(dir.trim()));
  if (!fs.existsSync(abs)) throw new UserError(`No such folder: ${abs}`);
  return abs;
}

/** Project root for project scope (from --dir or the current folder), the home folder for global scope. */
export function scopeRoot(scope: Scope, opts: ScopeOptions): string {
  if (scope === 'global') return homeDir();
  return opts.dir ? resolveDir(opts.dir) : findProjectRoot(process.cwd());
}

/** How to show an install folder: relative to the project, or ~/… for global installs. */
export function showDir(dir: string, scope: Scope, projectDir: string): string {
  return scope === 'global' ? displayPath(dir) : toPosix(path.relative(projectDir, dir)) || '.';
}

export function checkCliVersion(c: Candidate): void {
  const min = c.skill.meta.minCliVersion;
  if (min && semver.gt(min, CLI_VERSION)) {
    throw new UserError(`${c.skill.meta.slug} needs skill-manager ${min} or newer (you have ${CLI_VERSION}).`, 'Update with: npm i -g athenaeum-cli@latest');
  }
}

const CONFLICT_NOTES: Record<Conflict, string> = {
  none: '',
  managed: pc.dim(' (update)'),
  edited: pc.yellow(' (overwrites your local edits)'),
  untracked: pc.yellow(" (replaces a folder skill-manager didn't install)"),
};

const agentNames = (agents: { displayName: string }[]) => agents.map((a) => a.displayName).join(', ');

/** "Installation Summary": where each skill goes and how (files, symlinks, used in place). */
export function showPlans(plans: InstallPlan[], candidates: Candidate[]): void {
  plans.forEach((plan, i) => {
    const c = candidates[i]!;
    const { meta, files } = plan.skill;
    const version = c.version ?? meta.version;
    const show = (dir: string) => showDir(dir, plan.scope, plan.projectDir);
    const lines = [
      `${pc.bold(pc.cyan(meta.slug))}${version ? pc.dim(`@${version}`) : ''}  ${pc.dim(c.origin)}${c.verified ? pc.green('  ✓ checksum verified') : ''}`,
      '',
    ];
    for (const d of plan.dirs.filter((d) => d.kind !== 'link')) {
      const how = d.kind === 'self' ? pc.dim('your skill folder, used in place') : pc.dim(`${files.length} file${files.length === 1 ? '' : 's'}, ${formatBytes(totalSize(files))}`);
      lines.push(`${pc.green(d.kind === 'self' ? '●' : '+')} ${show(d.dir)}/  ${how}${CONFLICT_NOTES[d.conflict]}`);
      lines.push(`    ${pc.dim('read by')} ${agentNames(d.agents)}`);
      for (const link of plan.dirs.filter((l) => l.kind === 'link' && l.linkTo === d.dir)) {
        lines.push(`    ${pc.magenta('symlink')} → ${agentNames(link.agents)} ${pc.dim(`(${show(link.dir)}/)`)}${CONFLICT_NOTES[link.conflict]}`);
      }
    }
    for (const d of plan.removeDirs) lines.push(`${pc.red('-')} ${show(d)}/  ${pc.dim('(previous install)')}`);
    if (plan.carriedAgents.length) lines.push('', pc.dim(`Also updates ${agentNames(plan.carriedAgents)}, which already had this skill.`));
    if (plan.replaces) lines.push('', pc.yellow(`Replaces ${meta.slug} from ${describeSource(plan.replaces.source)}.`));
    const deps = Object.entries(meta.dependencies);
    if (deps.length) lines.push('', `Also recommends: ${deps.map(([n, r]) => `${n}@${r}`).join(', ')}`);
    ui.note(lines.join('\n'), plans.length > 1 ? `Installation Summary ${i + 1}/${plans.length}` : 'Installation Summary');
  });
}

export const RISK_LABEL: Record<Risk, string> = {
  low: pc.green('✓ Low risk'),
  review: pc.yellow('▲ Review before use'),
  high: pc.red('✖ High risk'),
};

/** "Safety Check": a quick local scan of each skill's files. Returns the highest risk found. */
export function showSafety(candidates: Candidate[]): Risk {
  let worst: Risk = 'low';
  const rank: Record<Risk, number> = { low: 0, review: 1, high: 2 };
  const lines: string[] = [];
  for (const c of candidates) {
    const report = checkSafety(c.skill.files);
    if (rank[report.risk] > rank[worst]) worst = report.risk;
    const row = (label: string, value: string) => lines.push(`  ${pc.dim(label.padEnd(9))}${value}`);
    lines.push(`${pc.bold(c.skill.meta.slug)}  ${RISK_LABEL[report.risk]}`);
    row('Source', c.official ? `official registry${c.verified ? pc.green(' · checksum verified') : ''}` : pc.yellow('not from the official registry: nobody reviewed it'));
    row('Scripts', report.scripts.length ? pc.yellow(`${report.scripts.length}: ${report.scripts.join(', ')}`) : pc.green('none'));
    if (report.binaries.length) row('Binaries', pc.yellow(report.binaries.join(', ')));
    row('Findings', report.findings.length ? '' : pc.green('none'));
    for (const f of report.findings) lines.push(`    ${f.risk === 'high' ? pc.red('✖') : pc.yellow('▲')} ${f.file}: ${f.issue}`);
    lines.push('');
  }
  lines.push(pc.dim('A quick local scan, not a security audit. Skills run with your agents\' permissions.'));
  ui.note(lines.join('\n'), 'Safety Check');
  return worst;
}

/** "Installed" box after writing. */
export function showInstalled(plans: InstallPlan[]): void {
  const lines: string[] = [];
  for (const plan of plans) {
    const show = (dir: string) => showDir(dir, plan.scope, plan.projectDir);
    for (const d of plan.dirs.filter((d) => d.kind !== 'link')) {
      const how = d.kind === 'self' ? 'in place' : 'copied';
      lines.push(`${pc.green('✓')} ${pc.cyan(plan.skill.meta.slug)} ${pc.dim(`(${how})`)} → ${show(d.dir)}/  ${pc.dim(agentNames(d.agents))}`);
      for (const link of plan.dirs.filter((l) => l.kind === 'link' && l.linkTo === d.dir)) {
        lines.push(`  ${pc.green('✓')} ${pc.dim('symlinked')} → ${show(link.dir)}/  ${pc.dim(agentNames(link.agents))}`);
      }
    }
  }
  ui.note(lines.join('\n'), `Installed ${plans.length} skill${plans.length === 1 ? '' : 's'}`);
}

/** Asks before writing. With --yes, overwriting edited or unknown folders (or a high-risk skill) also needs --force. */
export async function confirmPlans(plans: InstallPlan[], opts: { yes?: boolean; force?: boolean }, verb: string, risk: Risk = 'low'): Promise<void> {
  const overwrites = plans.some((p) => p.replaces || p.dirs.some((d) => d.conflict === 'edited' || d.conflict === 'untracked'));
  if (opts.yes) {
    if (overwrites && !opts.force) {
      throw new UserError("This would overwrite files you edited or that skill-manager didn't install.", 'Check the summary above, then rerun with --force.');
    }
    if (risk === 'high' && !opts.force) throw new UserError('The safety check flagged this skill as high risk.', 'Read its files, then rerun with --force if you trust it.');
    return;
  }
  const careful = overwrites || risk !== 'low';
  const ok = await decide<boolean>(undefined, {
    flag: '--yes',
    what: 'confirmation',
    ask: () => ui.confirm(overwrites ? `${verb} and overwrite the folders marked above?` : `${verb}?`, !careful),
  });
  if (!ok) throw new CancelledError();
}

export function printProblems(result: Pick<ValidationResult, 'errors' | 'warnings'>): void {
  for (const e of result.errors) console.log(`${pc.red('✖')} ${e}`);
  for (const w of result.warnings) console.log(`${pc.yellow('▲')} ${w}`);
}
