import path from 'node:path';
import { UserError } from './errors.ts';
import { expandHome } from './paths.ts';

export type ResolvedInput =
  | { kind: 'package-file'; path: string }
  | { kind: 'package-url'; url: string }
  | { kind: 'folder'; path: string }
  | { kind: 'git'; url: string; ref?: string; subpath?: string }
  | { kind: 'registry'; name: string; version?: string };

const URL_RE = /^(https?|ssh|git|file):\/\//i;
const SCP_RE = /^[\w.-]+@[\w.-]+:/; // git@github.com:owner/repo
const LOCAL_RE = /^(\.{1,2}([\\/]|$)|[\\/]|~([\\/]|$)|[A-Za-z]:[\\/])/;
const GITHUB_SHORTHAND_RE = /^([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:#(.+))?$/;
const GITHUB_TREE_RE = /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)\/(?:tree|blob)\/([^/]+)(?:\/(.+?))?\/?$/;

/**
 * Works out what `skill-manager add <input>` refers to. First match wins:
 * .skillpkg file/URL → local folder → git URL → owner/repo → registry name.
 */
export function resolveInput(input: string, cwd: string): ResolvedInput {
  const s = input.trim();
  if (!s) throw new UserError('Say what to add: a skill name, a git URL, owner/repo, a folder, or a .skillpkg file.');
  const isUrl = URL_RE.test(s) || SCP_RE.test(s);

  if (/\.skillpkg$/i.test(s.split(/[?#]/)[0]!)) {
    return isUrl ? { kind: 'package-url', url: s } : { kind: 'package-file', path: path.resolve(cwd, expandHome(s)) };
  }
  if (!isUrl && LOCAL_RE.test(s)) return { kind: 'folder', path: path.resolve(cwd, expandHome(s)) };
  if (isUrl) {
    const [url, ref] = s.split('#', 2) as [string, string | undefined];
    const tree = GITHUB_TREE_RE.exec(url);
    if (tree) {
      const subpath = tree[4]?.replace(/\/?SKILL\.md$/, '') || undefined;
      return { kind: 'git', url: `https://github.com/${tree[1]}/${tree[2]}.git`, ref: ref ?? tree[3], subpath };
    }
    return { kind: 'git', url, ref };
  }
  const gh = GITHUB_SHORTHAND_RE.exec(s);
  if (gh) return { kind: 'git', url: `https://github.com/${gh[1]}/${gh[2]}.git`, ref: gh[3] };

  const at = s.lastIndexOf('@');
  if (at > 0) return { kind: 'registry', name: s.slice(0, at).toLowerCase(), version: s.slice(at + 1) };
  return { kind: 'registry', name: s.toLowerCase() };
}
