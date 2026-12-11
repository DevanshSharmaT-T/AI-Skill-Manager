import fs from 'node:fs';
import path from 'node:path';

export const PATH_MARKER = '# added by athenaeum-cli';

export interface PathSetup {
  /** The npm global bin folder that holds the skill-manager command. */
  binDir: string;
  /** The shell startup file that now adds binDir to PATH. */
  rcFile: string;
  /** False when rcFile already had the line. */
  written: boolean;
}

/**
 * After `npm install -g`, makes sure new terminals find skill-manager: if npm's global bin folder isn't on
 * PATH, adds one line to the user's shell startup file. Returns undefined when there's nothing to do.
 */
export function setupPath(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string): PathSetup | undefined {
  if (env.npm_config_global !== 'true' && env.npm_config_location !== 'global') return undefined;
  if (env.CI || env.SKILL_MANAGER_NO_PATH_SETUP) return undefined;
  // npm's Windows installer already puts the global folder on PATH.
  if (platform === 'win32' || !env.npm_config_prefix || !home) return undefined;

  const binDir = path.join(env.npm_config_prefix, 'bin');
  if (onPath(binDir, env.PATH ?? '')) return undefined;

  const shell = path.basename(env.SHELL ?? '');
  const shown = binDir.startsWith(home + path.sep) ? `$HOME${binDir.slice(home.length)}` : binDir;
  let rcFile: string;
  let line: string;
  if (shell === 'fish') {
    rcFile = path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'fish', 'conf.d', 'skill-manager.fish');
    line = `fish_add_path "${shown}" ${PATH_MARKER}`;
  } else {
    if (shell === 'zsh') rcFile = path.join(env.ZDOTDIR || home, '.zshrc');
    else if (shell === 'bash') rcFile = path.join(home, platform === 'darwin' ? '.bash_profile' : '.bashrc');
    else rcFile = path.join(home, '.profile');
    line = `export PATH="${shown}:$PATH" ${PATH_MARKER}`;
  }

  const current = fs.existsSync(rcFile) ? fs.readFileSync(rcFile, 'utf8') : '';
  if (current.includes(shown) || current.includes(binDir)) return { binDir, rcFile, written: false };
  fs.mkdirSync(path.dirname(rcFile), { recursive: true });
  fs.appendFileSync(rcFile, `${current && !current.endsWith('\n') ? '\n' : ''}\n${line}\n`);
  return { binDir, rcFile, written: true };
}

function onPath(dir: string, pathVar: string): boolean {
  const target = real(dir);
  return pathVar.split(path.delimiter).some((entry) => entry && real(entry) === target);
}

function real(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}
