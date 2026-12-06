import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import semver from 'semver';
import { CancelledError, UserError } from '../core/errors.ts';
import { decide, task, ui } from '../core/ui.ts';
import { CLI_VERSION } from '../version.ts';

const PACKAGE = 'athenaeum-cli';

export interface UpgradeOptions {
  check?: boolean;
  yes?: boolean;
}

/** Newest version on npm, or undefined when the package isn't published yet. */
async function latestRelease(): Promise<string | undefined> {
  let res: Response;
  try {
    res = await fetch(`https://registry.npmjs.org/${PACKAGE}/latest`, { signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw new UserError(`Couldn't reach npm (${(e as Error).message}).`, 'Check your internet connection and try again.');
  }
  if (res.status === 404) return undefined;
  if (!res.ok) throw new UserError(`npm answered HTTP ${res.status}.`);
  return ((await res.json()) as { version: string }).version;
}

/** How this copy of skill-manager was installed, and the command that upgrades it. */
function installMethod(): { kind: 'npm' | 'bun' | 'pnpm' | 'npx' | 'source'; command?: string[]; root?: string } {
  const script = fs.realpathSync(process.argv[1] ?? '');
  if (/[\\/]_npx[\\/]/.test(script)) return { kind: 'npx' };
  if (!script.includes(`${path.sep}node_modules${path.sep}${PACKAGE}${path.sep}`)) {
    // A source checkout (npm link, or a symlink to dist/index.js).
    return { kind: 'source', root: path.resolve(path.dirname(script), '..', '..', '..') };
  }
  if (/[\\/]\.bun[\\/]/.test(script)) return { kind: 'bun', command: ['bun', 'add', '-g', `${PACKAGE}@latest`] };
  if (/[\\/]pnpm[\\/]/.test(script)) return { kind: 'pnpm', command: ['pnpm', 'add', '-g', `${PACKAGE}@latest`] };
  return { kind: 'npm', command: ['npm', 'install', '-g', `${PACKAGE}@latest`] };
}

function runVisible(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? 1));
  });
}

/** `skill-manager upgrade`: replaces this tool with the newest release. (`update` is for skills.) */
export async function upgradeCommand(opts: UpgradeOptions): Promise<void> {
  ui.intro();
  const latest = await task('Checking npm for the newest release', latestRelease, (v) => (v ? `Newest release: ${pc.green(v)}` : 'Not published on npm yet'));
  const method = installMethod();
  if (!latest) {
    throw new UserError(
      `${PACKAGE} isn't published on npm yet, so there is nothing to upgrade to.`,
      method.kind === 'source' ? `From the source checkout: cd ${method.root} && git pull && bun install && bun run build` : undefined,
    );
  }
  if (!semver.gt(latest, CLI_VERSION)) {
    ui.outro(`${pc.green('✓')} You have the newest version (${CLI_VERSION}).`);
    return;
  }
  ui.info(`Upgrade available: ${pc.dim(CLI_VERSION)} → ${pc.green(pc.bold(latest))}`);
  if (opts.check) {
    ui.outro(`Run ${pc.cyan('skill-manager upgrade')} to install it.`);
    return;
  }
  if (method.kind === 'npx') {
    ui.outro(`npx runs the newest release by itself: ${pc.cyan(`npx ${PACKAGE}@latest`)}`);
    return;
  }
  if (method.kind === 'source') {
    ui.outro(`This copy runs from source. Upgrade it with:\n${pc.cyan(`cd ${method.root} && git pull && bun install && bun run build`)}`);
    return;
  }

  const command = method.command!;
  const go = await decide<boolean>(opts.yes ? true : undefined, {
    flag: '--yes',
    what: 'confirmation',
    ask: () => ui.confirm(`Run ${pc.cyan(command.join(' '))}?`),
  });
  if (!go) throw new CancelledError();
  const code = await runVisible(command[0]!, command.slice(1));
  if (code !== 0) {
    throw new UserError(`${command.join(' ')} failed.`, `If it was a permissions error, try: sudo ${command.join(' ')}`);
  }
  ui.outro(`${pc.green('✓')} Upgraded skill-manager to ${latest}. Update your skills with ${pc.cyan('skill-manager update')}.`);
}
