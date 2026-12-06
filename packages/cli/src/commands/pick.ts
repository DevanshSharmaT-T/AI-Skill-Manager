import fs from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import { agentIds, builtInAdapters, requireAdapter } from '../core/agents/registry.ts';
import { UserError } from '../core/errors.ts';
import { git } from '../core/git.ts';
import { renderSkillYaml, SKILL_FILE, SKILL_YAML } from '../core/manifest.ts';
import { displayPath, expandHome, findProjectRoot } from '../core/paths.ts';
import { findSkillDirsBelow, type FoundSkill, readHeader, scanSkills, skillRoots } from '../core/scan.ts';
import { decide, truncate, ui } from '../core/ui.ts';

export interface PickOptions {
  agent?: string[];
  skill?: string[];
  yes?: boolean;
}

export const titleCase = (slug: string) => slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

export async function gitUserName(): Promise<string | undefined> {
  try {
    return (await git(['config', 'user.name'], { allowFail: true })).stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * The skill folders a command works on: a path to one skill, a folder holding several, or (without a
 * path) the skills found in the chosen agents' folders.
 */
export async function pickSkillDirs(dirArg: string | undefined, opts: PickOptions, verb: string, multiple: boolean): Promise<string[]> {
  if (dirArg) {
    const dir = path.resolve(expandHome(dirArg));
    if (!fs.existsSync(dir)) throw new UserError(`No such folder: ${dir}`);
    if (fs.existsSync(path.join(dir, SKILL_FILE))) return [dir];
    const below = findSkillDirsBelow(dir);
    if (!below.length) throw new UserError(`No ${SKILL_FILE} in ${displayPath(dir)} or the folders below it.`);
    return choose(
      below.map((rel) => describe(fs.realpathSync(path.join(dir, rel)), rel)),
      opts,
      verb,
      multiple,
    );
  }

  const projectDir = findProjectRoot(process.cwd());
  const detected = builtInAdapters.filter((a) => a.detect('project', projectDir) || a.detect('global', projectDir)).map((a) => a.id);
  const ids = opts.agent?.length
    ? opts.agent.map((a) => requireAdapter(a).id)
    : await decide<string[]>(undefined, {
        yes: opts.yes,
        fallback: agentIds(),
        flag: `--agent <id> (one of: ${agentIds().join(', ')}), or a path`,
        what: "which agents' skills to look through",
        ask: () =>
          ui.multiselect(
            "Which agents' skills should I look through?",
            builtInAdapters.map((a) => ({ value: a.id, label: a.displayName })),
            detected,
          ),
      });
  const found = scanSkills(skillRoots(ids, projectDir));
  if (!found.length) {
    throw new UserError(`No skills found for ${ids.join(', ')} in this project or your home folder.`, `Or pass a path: skill-manager ${verb} .claude/skills/<name>`);
  }
  return choose(found, opts, verb, multiple);
}

function describe(dir: string, place: string): FoundSkill {
  const header = readHeader(dir);
  return {
    dir,
    name: header?.name ?? path.basename(dir),
    description: header?.description,
    places: [place],
    hasSkillYaml: fs.existsSync(path.join(dir, SKILL_YAML)),
  };
}

async function choose(found: FoundSkill[], opts: PickOptions, verb: string, multiple: boolean): Promise<string[]> {
  if (opts.skill?.length) {
    return opts.skill.map((wanted) => {
      const hit = found.find((f) => f.name.toLowerCase() === wanted.toLowerCase());
      if (!hit) throw new UserError(`No skill called "${wanted}" here.`, `Found: ${found.map((f) => f.name).join(', ')}`);
      return hit.dir;
    });
  }
  if (found.length === 1) {
    ui.step(`Found ${found[0]!.name} (${found[0]!.places.join(', ')})`);
    return [found[0]!.dir];
  }
  const options = found.map((f) => ({
    value: f.dir,
    label: f.name,
    hint: [f.places.join(', '), f.hasSkillYaml ? '' : 'no skill.yaml yet', f.description ? truncate(f.description, 40) : '']
      .filter(Boolean)
      .join(' · '),
  }));
  return decide<string[]>(undefined, {
    flag: `--skill <name> (one of: ${found.map((f) => f.name).join(', ')})`,
    what: `which skill to ${verb}`,
    ask: async () =>
      multiple ? ui.multiselect(`Which skills do you want to ${verb}?`, options) : [await ui.select(`Which skill do you want to ${verb}?`, options)],
  });
}

/** Gives a hand-written skill (just a SKILL.md) a skill.yaml, asking which version it is. */
export async function ensureSkillYaml(dir: string, opts: { version?: string; yes?: boolean }): Promise<void> {
  if (fs.existsSync(path.join(dir, SKILL_YAML))) return;
  const header = readHeader(dir);
  if (!header) return; // validation reports what's wrong with SKILL.md
  const version = (
    await decide(opts.version, {
      yes: opts.yes,
      fallback: '0.1.0',
      flag: '--version <x.y.z>',
      what: `a version for ${header.name} (it has no skill.yaml yet)`,
      ask: () =>
        ui.text(`${header.name} has no skill.yaml yet. Which version is it?`, {
          initialValue: '0.1.0',
          validate: (v) => (semver.valid(v.trim()) === v.trim() ? undefined : 'Use a version like 1.0.0'),
        }),
    })
  ).trim();
  if (semver.valid(version) !== version) throw new UserError(`"${version}" isn't a version like 1.0.0.`);
  fs.writeFileSync(
    path.join(dir, SKILL_YAML),
    renderSkillYaml({ version, displayName: titleCase(header.name), author: await gitUserName(), agents: agentIds() }),
  );
  ui.step(`Created ${displayPath(path.join(dir, SKILL_YAML))}`);
}
