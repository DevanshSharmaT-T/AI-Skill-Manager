import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SkillFile } from '../types.ts';
import { UserError } from './errors.ts';
import { toPosix } from './paths.ts';

const IGNORED_NAMES = new Set(['.git', 'node_modules', '.DS_Store', 'Thumbs.db']);
const SCRIPT_EXTENSIONS = new Set(['.sh', '.bash', '.zsh', '.fish', '.py', '.js', '.mjs', '.cjs', '.ts', '.rb', '.pl', '.php', '.ps1', '.bat', '.cmd', '.exe']);

export function sha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function isIgnoredName(name: string): boolean {
  return IGNORED_NAMES.has(name) || name.endsWith('.skillpkg');
}

/** Lists regular files under `dir` as sorted POSIX paths. Symlinks are rejected. */
export function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string) => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (isIgnoredName(entry.name)) continue;
      const childAbs = path.join(abs, entry.name);
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) throw new UserError(`Symlinks aren't allowed in skills: ${childRel}`);
      if (entry.isDirectory()) walk(childAbs, childRel);
      else if (entry.isFile()) out.push(childRel);
    }
  };
  walk(dir, '');
  return out.sort();
}

export function readSkillFiles(dir: string, relPaths: string[]): SkillFile[] {
  return relPaths
    .map((rel) => {
      const abs = path.join(dir, rel);
      if (fs.lstatSync(abs).isSymbolicLink()) throw new UserError(`Symlinks aren't allowed in skills: ${rel}`);
      return { path: toPosix(rel), data: new Uint8Array(fs.readFileSync(abs)) };
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Content hash of a file set: stable across machines and file order. */
export function hashFiles(files: SkillFile[]): string {
  const lines = [...files]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((f) => `${f.path}\0${sha256(f.data)}\n`)
    .join('');
  return `sha256:${sha256(lines)}`;
}

/** Hash of an installed skill folder, or null when the folder is missing. */
export function hashDir(dir: string): string | null {
  if (!fs.existsSync(dir)) return null;
  try {
    return hashFiles(readSkillFiles(dir, listFiles(dir)));
  } catch {
    return 'sha256:unreadable';
  }
}

/** Throws unless `target` resolves inside `root`. */
export function assertInside(root: string, target: string): void {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new UserError(`Refusing to write outside ${root}: ${target}`);
  }
}

/** A relative POSIX path with no `..`, `.`, empty segments, drive letters or backslashes. */
export function isSafeRelativePath(p: string): boolean {
  if (!p || p.startsWith('/') || p.includes('\\') || /^[A-Za-z]:/.test(p)) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

export function writeSkillFiles(dir: string, files: SkillFile[]): void {
  fs.mkdirSync(dir, { recursive: true });
  for (const file of files) {
    if (!isSafeRelativePath(file.path)) throw new UserError(`Unsafe path in skill: ${file.path}`);
    const dest = path.join(dir, ...file.path.split('/'));
    assertInside(dir, dest);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, file.data);
    if (file.data[0] === 0x23 && file.data[1] === 0x21) fs.chmodSync(dest, 0o755);
  }
}

/** Like fs.existsSync, but also true for a broken symlink. */
export function pathExists(p: string): boolean {
  try {
    fs.lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

/** Points `link` at the `target` folder (relative symlink; a junction on Windows when symlinks aren't allowed). */
export function linkDir(target: string, link: string): void {
  fs.mkdirSync(path.dirname(link), { recursive: true });
  try {
    fs.symlinkSync(path.relative(path.dirname(link), target), link, 'dir');
  } catch (e) {
    if (process.platform !== 'win32') throw e;
    fs.symlinkSync(target, link, 'junction');
  }
}

export function isLinkTo(link: string, target: string): boolean {
  try {
    return fs.lstatSync(link).isSymbolicLink() && fs.realpathSync(link) === fs.realpathSync(target);
  } catch {
    return false;
  }
}

export function isScript(file: SkillFile): boolean {
  return (file.data[0] === 0x23 && file.data[1] === 0x21) || SCRIPT_EXTENSIONS.has(path.extname(file.path).toLowerCase());
}

export function totalSize(files: SkillFile[]): number {
  return files.reduce((n, f) => n + f.data.byteLength, 0);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
