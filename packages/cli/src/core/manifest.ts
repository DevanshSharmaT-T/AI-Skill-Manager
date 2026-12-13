import fs from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import { glob } from 'tinyglobby';
import YAML from 'yaml';
import { z } from 'zod';
import type { LoadedSkill, SkillFile, SkillMeta } from '../types.ts';
import { UserError } from './errors.ts';
import { listFiles, readSkillFiles } from './fsutil.ts';

export const SKILL_FILE = 'SKILL.md';
export const SKILL_YAML = 'skill.yaml';
export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const slug = z
  .string()
  .max(64, 'must be at most 64 characters')
  .regex(SLUG_RE, 'must use lowercase letters, digits and single hyphens, like "my-skill"');
const exactVersion = z.string().refine((v) => semver.valid(v) === v, 'must be a version like 1.0.0');

export const FrontmatterSchema = z.object({
  name: slug,
  description: z.string().trim().min(1, 'is required').max(1024, 'must be at most 1024 characters'),
});

export const SkillYamlSchema = z.strictObject({
  version: exactVersion,
  displayName: z.string().trim().min(1).optional(),
  author: z.string().trim().min(1).optional(),
  license: z.string().trim().min(1).optional(),
  agents: z.array(z.string()).min(1).optional(),
  tags: z.array(z.string()).default([]),
  assets: z.array(z.string()).optional(),
  dependencies: z
    .record(slug, z.string().refine((r) => semver.validRange(r) !== null, 'must be a version range like ^1.0.0'))
    .default({}),
  minCliVersion: exactVersion.optional(),
});

export function parseFrontmatter(text: string): { data: unknown; body: string } | null {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (!m) return null;
  return { data: YAML.parse(m[1] ?? '') ?? {}, body: m[2] ?? '' };
}

function issues(prefix: string, error: z.ZodError): string[] {
  return error.issues.map((i) => {
    const where = i.path.length ? `${i.path.join('.')} ` : '';
    return `${prefix}: ${where}${i.message}`;
  });
}

export interface SkillInspection {
  meta?: SkillMeta;
  errors: string[];
  warnings: string[];
}

/** Reads SKILL.md (+ skill.yaml) and reports every problem instead of stopping at the first. */
export function readSkillMeta(dir: string, opts: { requireSkillYaml: boolean }): SkillInspection {
  const errors: string[] = [];
  const warnings: string[] = [];
  const skillMd = path.join(dir, SKILL_FILE);
  if (!fs.existsSync(skillMd)) return { errors: [`No ${SKILL_FILE} in ${dir}`], warnings };

  let header: z.infer<typeof FrontmatterSchema> | undefined;
  try {
    const parsed = parseFrontmatter(fs.readFileSync(skillMd, 'utf8'));
    if (!parsed) {
      errors.push(`${SKILL_FILE}: needs a header with name and description between --- lines`);
    } else {
      const result = FrontmatterSchema.safeParse(parsed.data);
      if (result.success) header = result.data;
      else errors.push(...issues(SKILL_FILE, result.error));
    }
  } catch (e) {
    errors.push(`${SKILL_FILE}: the header isn't valid YAML (${(e as Error).message.split('\n')[0]})`);
  }

  let pkg: z.infer<typeof SkillYamlSchema> | undefined;
  const yamlFile = path.join(dir, SKILL_YAML);
  if (fs.existsSync(yamlFile)) {
    try {
      const result = SkillYamlSchema.safeParse(YAML.parse(fs.readFileSync(yamlFile, 'utf8')) ?? {});
      if (result.success) pkg = result.data;
      else errors.push(...issues(SKILL_YAML, result.error));
    } catch (e) {
      errors.push(`${SKILL_YAML}: isn't valid YAML (${(e as Error).message.split('\n')[0]})`);
    }
  } else if (opts.requireSkillYaml) {
    errors.push(`No ${SKILL_YAML}: run "skill-manager init" in this folder to create one`);
  }

  if (errors.length || !header) return { errors, warnings };
  return {
    meta: {
      slug: header.name,
      description: header.description,
      version: pkg?.version,
      displayName: pkg?.displayName,
      author: pkg?.author,
      license: pkg?.license,
      agents: pkg?.agents,
      tags: pkg?.tags ?? [],
      assets: pkg?.assets,
      dependencies: pkg?.dependencies ?? {},
      minCliVersion: pkg?.minCliVersion,
    },
    errors,
    warnings,
  };
}

/** A glob that can only match inside the skill folder. */
export function isSafeGlob(pattern: string): boolean {
  return !!pattern && !pattern.startsWith('/') && !pattern.includes('\\') && !/^[A-Za-z]:/.test(pattern) && !pattern.split('/').includes('..');
}

/** Files that make up the skill: everything in the folder, or SKILL.md + skill.yaml + `assets` matches. */
export async function collectSkillFiles(dir: string, meta: SkillMeta): Promise<SkillFile[]> {
  if (!meta.assets) return readSkillFiles(dir, listFiles(dir));
  for (const pattern of meta.assets) {
    if (!isSafeGlob(pattern)) throw new UserError(`${SKILL_YAML}: assets pattern "${pattern}" must stay inside the skill folder`);
  }
  const matched = await glob(meta.assets, {
    cwd: dir,
    onlyFiles: true,
    followSymbolicLinks: false,
    ignore: ['**/node_modules/**', '**/.git/**', '**/*.skillpkg', '**/.DS_Store'],
  });
  const base = [SKILL_FILE, ...(fs.existsSync(path.join(dir, SKILL_YAML)) ? [SKILL_YAML] : [])];
  return readSkillFiles(dir, [...new Set([...base, ...matched])]);
}

export async function loadSkillDir(dir: string, opts: { requireSkillYaml: boolean }): Promise<LoadedSkill> {
  const { meta, errors } = readSkillMeta(dir, opts);
  if (!meta) throw new UserError(`${dir} isn't a valid skill:\n  - ${errors.join('\n  - ')}`);
  return { meta, files: await collectSkillFiles(dir, meta) };
}

/** Changes only the version in skill.yaml, keeping comments and formatting. */
export function writeSkillYamlVersion(dir: string, version: string): void {
  const file = path.join(dir, SKILL_YAML);
  const doc = YAML.parseDocument(fs.readFileSync(file, 'utf8'));
  doc.set('version', version);
  fs.writeFileSync(file, String(doc));
}

export function renderSkillYaml(fields: { version: string; displayName?: string; author?: string; agents: string[] }): string {
  const lines = [
    '# Packaging info for skill-manager. The name and description live in SKILL.md.',
    `version: ${fields.version}`,
    ...(fields.displayName ? [`displayName: ${YAML.stringify(fields.displayName).trim()}`] : []),
    ...(fields.author ? [`author: ${YAML.stringify(fields.author).trim()}`] : []),
    '# license: MIT',
    `agents: [${fields.agents.join(', ')}]`,
    'tags: []',
    '# assets: ["scripts/**", "references/**"]   # default: every file in this folder',
    '# minCliVersion: 1.0.0',
  ];
  return lines.join('\n') + '\n';
}

/** A SKILL.md with the given header; `body` replaces the placeholder instructions. */
export function renderSkillMd(name: string, description: string, title: string, body?: string): string {
  const header = ['---', `name: ${name}`, `description: ${YAML.stringify(description, { lineWidth: 0 }).trim()}`, '---', ''];
  if (body) return [...header, body].join('\n');
  return [
    ...header,
    `# ${title}`,
    '',
    'Describe what the agent should do, step by step.',
    '',
    '## When to use this skill',
    '',
    '- …',
    '',
  ].join('\n');
}
