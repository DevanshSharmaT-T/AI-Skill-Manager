import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APP = 'skill-manager';

/** skill-manager's own folder in a project: it holds the lockfile. */
export const WORKSPACE_DIR = '.athenaeum';

/** The home folder, read from the environment on every call (Bun caches os.homedir()). */
export function homeDir(): string {
  return (process.platform === 'win32' ? process.env.USERPROFILE : process.env.HOME) || os.homedir();
}

export function expandHome(p: string): string {
  if (p === '~') return homeDir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(homeDir(), p.slice(2));
  return p;
}

export function configDir(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA ?? path.join(homeDir(), 'AppData', 'Roaming'), APP);
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(homeDir(), '.config'), APP);
}

export function cacheDir(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA ?? path.join(homeDir(), 'AppData', 'Local'), APP, 'cache');
  }
  return path.join(process.env.XDG_CACHE_HOME || path.join(homeDir(), '.cache'), APP);
}

/** Programs skill-manager downloads for its own use, such as GitHub CLI. */
export function dataDir(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA ?? path.join(homeDir(), 'AppData', 'Local'), APP);
  }
  if (process.platform === 'darwin') return path.join(homeDir(), 'Library', 'Application Support', APP);
  return path.join(process.env.XDG_DATA_HOME || path.join(homeDir(), '.local', 'share'), APP);
}

/** Nearest ancestor that has a skills lockfile or is a git work tree; falls back to `start`. */
export function findProjectRoot(start: string): string {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, WORKSPACE_DIR)) || fs.existsSync(path.join(dir, '.git'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

export function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

/** Shortens absolute paths under the home directory to `~/…` for display. */
export function displayPath(p: string): string {
  const home = homeDir();
  return p === home ? '~' : p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p;
}
