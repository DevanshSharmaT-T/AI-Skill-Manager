import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import semver from 'semver';
import type { Scope } from '../types.ts';
import { agentIds, builtInAdapters, requireAdapter, sharedSkillsDir } from '../core/agents/registry.ts';
import type { AgentAdapter } from '../core/agents/types.ts';
import { UserError } from '../core/errors.ts';
import { availableGenerators, generateBody, type Generator } from '../core/generate.ts';
import { pathExists } from '../core/fsutil.ts';
import { applyInstall, planInstall } from '../core/install.ts';
import { lockFilePath, readLock, writeLock } from '../core/lockfile.ts';
import { FrontmatterSchema, loadSkillDir, parseFrontmatter, renderSkillMd, renderSkillYaml, SKILL_FILE, SKILL_YAML, SLUG_RE } from '../core/manifest.ts';
import { displayPath, expandHome, findProjectRoot, homeDir, toPosix } from '../core/paths.ts';
import { canPrompt, decide, task, ui } from '../core/ui.ts';
import { gitUserName, titleCase } from './pick.ts';
import { showDir } from './shared.ts';

export interface InitOptions {
  name?: string;
  description?: string;
  version?: string;
  agent?: string[];
  scope?: Scope;
  /** Agent that writes the instructions (claude-code, codex, gemini-cli); false skips the question. */
  generate?: string | boolean;
}

const nameRule = (v: string) => (SLUG_RE.test(v) && v.length <= 64 ? undefined : 'Use lowercase letters, digits and hyphens, like "my-skill"');

/**
 * With a path: create (or adopt) a skill in that folder. Without one: create a skill for the chosen
 * agents. The files go in one folder (the shared .agents/skills when a chosen agent reads it, or when
 * no agent is chosen) and every other chosen agent's folder gets a symlink to it.
 */
export async function initCommand(dirArg: string | undefined, opts: InitOptions): Promise<void> {
  ui.intro();
  const version = opts.version ?? '1.0.0';
  if (semver.valid(version) !== version) throw new UserError(`--version must look like 1.0.0 (got "${version}").`);
  if (dirArg) return initInFolder(path.resolve(expandHome(dirArg)), version, opts);

  const name = await decide(opts.name, {
    flag: '--name <name>',
    what: 'a skill name',
    ask: () => ui.text('Skill name', { placeholder: 'my-skill', validate: nameRule }),
  });
  if (nameRule(name)) throw new UserError(`"${name}" isn't a valid skill name.`, 'Use lowercase letters, digits and hyphens, like "my-skill".');
  const description = await askDescription(opts);
  const scope = await decide<Scope>(opts.scope, {
    fallback: 'project',
    yes: !!opts.agent?.length,
    flag: '--scope project|global',
    what: 'a scope',
    ask: () =>
      ui.select<Scope>(
        'Create it for',
        [
          { value: 'project', label: 'This project', hint: 'only this project' },
          { value: 'global', label: 'Everywhere', hint: 'your home folder, every project' },
        ],
        'project',
      ),
  });
  const projectDir = scope === 'global' ? homeDir() : findProjectRoot(process.cwd());
  const agents = await chooseAgents(scope, projectDir, opts);

  const shared = path.join(sharedSkillsDir(scope, projectDir), name);
  const agentDirs = [...new Set(agents.map((a) => path.join(a.skillsDir(scope, projectDir), name)))];
  const home = agentDirs.length === 1 ? agentDirs[0]! : !agentDirs.length || agentDirs.includes(shared) ? shared : agentDirs[0]!;
  const links = agentDirs.filter((d) => d !== home);
  for (const dir of [home, ...links]) {
    if (pathExists(dir)) throw new UserError(`${showDir(dir, scope, projectDir)} already exists.`, `Pick another name, or prepare it with: skill-manager init ${showDir(dir, scope, projectDir)}`);
  }

  await writeNewSkill(home, name, description, version);
  ui.step(`Created ${showDir(home, scope, projectDir)}/ (${SKILL_FILE}, ${SKILL_YAML})`);
  const generated = await writeInstructions(home, name, description, agents.map((a) => a.id), projectDir, opts);

  if (links.length) {
    const lockFile = lockFilePath(scope, projectDir);
    const lock = readLock(lockFile);
    const skill = await loadSkillDir(home, { requireSkillYaml: true });
    const source = { type: 'folder' as const, path: scope === 'global' ? home : toPosix(path.relative(projectDir, home)) };
    const plan = planInstall({ skill, source, version: null, agents, scope, projectDir, lock, sourceDir: home });
    lock.skills[name] = applyInstall(plan);
    writeLock(lockFile, lock);
    for (const d of plan.dirs.filter((d) => d.kind === 'link')) {
      ui.step(`Symlinked ${showDir(d.dir, scope, projectDir)}/ → ${showDir(home, scope, projectDir)}/ (${d.agents.map((a) => a.displayName).join(', ')})`);
    }
  }

  const where = showDir(home, scope, projectDir);
  const readers = agents.length ? agents : builtInAdapters.filter((a) => a.skillsDir(scope, projectDir) === path.dirname(shared));
  ui.outro(
    [
      `${pc.green('Ready:')} type ${pc.cyan(`/${name}`)} in ${readers.map((a) => a.displayName).join(', ')}.`,
      `${generated ? 'Review' : 'Edit'} ${pc.cyan(`${where}/${SKILL_FILE}`)}${links.length ? ' (the symlinked agents see the change too)' : ''}.`,
      `Share it: ${pc.cyan(`skill-manager export ${where}`)} or ${pc.cyan(`skill-manager publish ${where}`)}`,
    ].join('\n'),
  );
}

async function chooseAgents(scope: Scope, projectDir: string, opts: InitOptions): Promise<AgentAdapter[]> {
  if (opts.agent?.length) return [...new Set(opts.agent.map(requireAdapter))];
  const detected = builtInAdapters.filter((a) => a.detect(scope, projectDir)).map((a) => a.id);
  const ids = await decide<string[]>(undefined, {
    flag: `--agent <id> (one of: ${agentIds().join(', ')})`,
    what: 'which agents get the skill',
    ask: () =>
      ui.multiselect(
        'Which agents should get it? (none: just .agents/skills, read by Cursor, Gemini CLI, Codex and Zed)',
        builtInAdapters.map((a) => ({ value: a.id, label: a.displayName, hint: showDir(a.skillsDir(scope, projectDir), scope, projectDir) })),
        detected,
        false,
      ),
  });
  return ids.map(requireAdapter);
}

function askDescription(opts: InitOptions): Promise<string> {
  return decide(opts.description, {
    flag: '--description "<what it does and when to use it>"',
    what: 'a description',
    ask: () =>
      ui.text('What does this skill do, and when should the agent use it?', {
        validate: (v) => (v.trim() ? undefined : 'A description is required'),
      }),
  }).then((d) => d.trim());
}

async function writeNewSkill(dir: string, name: string, description: string, version: string): Promise<void> {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, SKILL_FILE), renderSkillMd(name, description, titleCase(name)));
  fs.writeFileSync(path.join(dir, SKILL_YAML), renderSkillYaml({ version, displayName: titleCase(name), author: await gitUserName(), agents: agentIds() }));
}

/**
 * Offers to have an installed agent CLI (Claude Code, Codex or Gemini CLI) write the instructions from the
 * name and description. Returns true when SKILL.md now holds generated instructions.
 */
async function writeInstructions(dir: string, name: string, description: string, agentIds: string[], cwd: string, opts: InitOptions): Promise<boolean> {
  if (opts.generate === false) return false;
  const gens = await availableGenerators(agentIds);
  let gen: Generator | undefined;
  if (typeof opts.generate === 'string') {
    gen = gens.find((g) => g.agent === opts.generate);
    if (!gen) throw new UserError(`--generate ${opts.generate}: that agent's CLI isn't installed.`, `Installed: ${gens.map((g) => g.agent).join(', ') || 'none'} (claude-code, codex and gemini-cli can write skills).`);
  } else {
    if (!gens.length || !canPrompt()) return false;
    const pick = await ui.select<string>(
      'Write the instructions with an AI agent?',
      [
        ...gens.map((g) => ({ value: g.agent, label: g.displayName, hint: `runs ${g.command} once, can't edit files` })),
        { value: 'none', label: "No, I'll write them" },
      ],
      gens[0]!.agent,
    );
    gen = gens.find((g) => g.agent === pick);
    if (!gen) return false;
  }
  const chosen = gen;
  try {
    const body = await task(`${chosen.displayName} is writing ${SKILL_FILE}`, () => generateBody(chosen, name, description, cwd), `${chosen.displayName} wrote ${SKILL_FILE}`);
    fs.writeFileSync(path.join(dir, SKILL_FILE), renderSkillMd(name, description, titleCase(name), body));
    return true;
  } catch (e) {
    ui.warn(`${chosen.displayName} couldn't write the instructions (${(e as Error).message}). ${SKILL_FILE} keeps the template.`);
    return false;
  }
}

/** `init <path>`: create a skill in that folder, or add skill.yaml to a folder that already has a SKILL.md. */
async function initInFolder(dir: string, version: string, opts: InitOptions): Promise<void> {
  const skillMd = path.join(dir, SKILL_FILE);
  if (fs.existsSync(path.join(dir, SKILL_YAML))) {
    throw new UserError(`${displayPath(dir)} already has a ${SKILL_YAML}.`, 'Check it with: skill-manager validate');
  }
  let name: string;
  let generated = false;
  if (fs.existsSync(skillMd)) {
    const header = FrontmatterSchema.safeParse(parseFrontmatter(fs.readFileSync(skillMd, 'utf8'))?.data);
    if (!header.success) {
      throw new UserError(
        `Fix the ${SKILL_FILE} header first: ${header.error.issues.map((i) => `${i.path.join('.') || 'header'} ${i.message}`).join('; ')}`,
        'It needs "name: my-skill" and "description: …" between --- lines at the top.',
      );
    }
    name = header.data.name;
    fs.writeFileSync(path.join(dir, SKILL_YAML), renderSkillYaml({ version, displayName: titleCase(name), author: await gitUserName(), agents: agentIds() }));
    ui.step(`Found ${SKILL_FILE} for ${pc.bold(name)}; created ${SKILL_YAML}`);
  } else {
    const fromFolder = path.basename(dir).toLowerCase();
    name = await decide(opts.name ?? (SLUG_RE.test(fromFolder) ? fromFolder : undefined), {
      flag: '--name <name>',
      what: `a skill name ("${path.basename(dir)}" can't be one)`,
      ask: () => ui.text('Skill name', { validate: nameRule }),
    });
    if (nameRule(name)) throw new UserError(`"${name}" isn't a valid skill name.`, 'Use lowercase letters, digits and hyphens, like "my-skill".');
    const description = await askDescription(opts);
    await writeNewSkill(dir, name, description, version);
    ui.step(`Created ${displayPath(dir)}/ (${SKILL_FILE}, ${SKILL_YAML})`);
    generated = await writeInstructions(dir, name, description, [], process.cwd(), opts);
  }
  if (path.basename(dir) !== name) {
    ui.warn(`The folder is "${path.basename(dir)}" but the skill is "${name}". Rename the folder to "${name}" before exporting or publishing.`);
  }
  const rel = path.relative(process.cwd(), dir) || '.';
  ui.outro(`Next: ${generated ? 'review' : 'edit'} ${SKILL_FILE}, then ${pc.cyan(`skill-manager validate ${rel}`)} and ${pc.cyan(`skill-manager export ${rel}`)} or ${pc.cyan(`skill-manager publish ${rel}`)}`);
}
