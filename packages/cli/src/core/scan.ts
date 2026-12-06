import fs from 'node:fs';
import path from 'node:path';
import type { Scope } from '../types.ts';
import { builtInAdapters } from './agents/registry.ts';
import type { AgentAdapter } from './agents/types.ts';
import { isIgnoredName } from './fsutil.ts';
import { FrontmatterSchema, parseFrontmatter, SKILL_FILE, SKILL_YAML } from './manifest.ts';

export interface FoundSkill {
  /** The real folder (links resolved), so a linked skill is listed once. */
  dir: string;
  name: string;
  description?: string;
  /** Where it was found, e.g. "Claude Code", "Gemini CLI (global)". */
  places: string[];
  hasSkillYaml: boolean;
}

export function readHeader(dir: string): { name: string; description: string } | undefined {
  try {
    const parsed = FrontmatterSchema.safeParse(parseFrontmatter(fs.readFileSync(path.join(dir, SKILL_FILE), 'utf8'))?.data);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Skills folders to look in for the given agents, with a label for each. */
export function skillRoots(ids: string[], projectDir: string, scopes: Scope[] = ['project', 'global']): Map<string, string[]> {
  const roots = new Map<string, string[]>();
  const add = (dir: string, label: string) => roots.set(dir, [...(roots.get(dir) ?? []), label]);
  for (const scope of scopes) {
    const suffix = scope === 'global' ? ' (global)' : '';
    for (const adapter of builtInAdapters.filter((a: AgentAdapter) => ids.includes(a.id))) {
      add(adapter.skillsDir(scope, projectDir), adapter.displayName + suffix);
    }
  }
  return roots;
}

/** Every skill folder (one level deep) inside the given roots, de-duplicated by real path. */
export function scanSkills(roots: Map<string, string[]>): FoundSkill[] {
  const found = new Map<string, FoundSkill>();
  for (const [root, labels] of roots) {
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!(entry.isDirectory() || entry.isSymbolicLink())) continue;
      const dir = path.join(root, entry.name);
      if (!fs.existsSync(path.join(dir, SKILL_FILE))) continue;
      const real = fs.realpathSync(dir);
      const existing = found.get(real);
      if (existing) {
        existing.places.push(...labels.filter((l) => !existing.places.includes(l)));
        continue;
      }
      const header = readHeader(real);
      found.set(real, {
        dir: real,
        name: header?.name ?? entry.name,
        description: header?.description,
        places: [...labels],
        hasSkillYaml: fs.existsSync(path.join(real, SKILL_YAML)),
      });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Folders below `root` (up to `maxDepth` levels) that contain a SKILL.md, as relative POSIX paths. */
export function findSkillDirsBelow(root: string, maxDepth = 4): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string, depth: number) => {
    if (depth > maxDepth) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (!(entry.isDirectory() || entry.isSymbolicLink()) || isIgnoredName(entry.name)) continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const childAbs = path.join(abs, entry.name);
      if (!fs.existsSync(childAbs) || !fs.statSync(childAbs).isDirectory()) continue;
      if (fs.existsSync(path.join(childAbs, SKILL_FILE))) out.push(childRel);
      else if (entry.isDirectory()) walk(childAbs, childRel, depth + 1);
    }
  };
  walk(root, '', 1);
  return out.sort();
}
