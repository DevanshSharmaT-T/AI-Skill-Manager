export type Scope = 'project' | 'global';

/** Skill metadata merged from the SKILL.md header and skill.yaml. */
export interface SkillMeta {
  slug: string;
  description: string;
  version?: string;
  displayName?: string;
  author?: string;
  license?: string;
  agents?: string[];
  tags: string[];
  assets?: string[];
  dependencies: Record<string, string>;
  minCliVersion?: string;
}

export interface SkillFile {
  /** POSIX path relative to the skill folder. */
  path: string;
  data: Uint8Array;
}

export interface LoadedSkill {
  meta: SkillMeta;
  files: SkillFile[];
}

export type SkillSource =
  | { type: 'registry'; registry: string }
  | { type: 'git'; url: string; ref?: string; subpath: string; commit: string }
  | { type: 'file'; path: string; sha256: string }
  | { type: 'url'; url: string; sha256: string }
  | { type: 'folder'; path: string };

export interface LockInstall {
  agent: string;
  /** Relative to the project root for project scope, absolute for global scope. */
  path: string;
  filesHash: string;
  /** Set when the agent folder is a symlink to another install (same path format as `path`). */
  linkTo?: string;
}

export interface LockEntry {
  source: SkillSource;
  version: string | null;
  package?: { url: string; sha256: string };
  scope: Scope;
  installs: LockInstall[];
}

export interface Lockfile {
  lockfileVersion: 1;
  skills: Record<string, LockEntry>;
}
