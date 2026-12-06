import fs from 'node:fs';
import path from 'node:path';
import type { Scope } from '../../types.ts';
import { UserError } from '../errors.ts';
import { homeDir } from '../paths.ts';
import type { AgentAdapter } from './types.ts';

interface AdapterDef {
  id: string;
  displayName: string;
  /** Skills folder relative to the project root. */
  projectDir: string;
  /** Skills folder relative to the home folder. */
  globalDir: string;
  /** Files or folders (relative to the project root) that show the agent is used. */
  projectMarkers: string[];
  /** Absolute paths that show the agent is installed on this machine. */
  homeMarkers: () => string[];
}

const home = (...parts: string[]) => path.join(homeDir(), ...parts);

function zedConfigDirs(): string[] {
  if (process.platform === 'win32') return [path.join(process.env.APPDATA ?? home('AppData', 'Roaming'), 'Zed')];
  return [path.join(process.env.XDG_CONFIG_HOME || home('.config'), 'zed'), home('.var', 'app', 'dev.zed.Zed', 'config', 'zed')];
}

function makeAdapter(def: AdapterDef): AgentAdapter {
  return {
    id: def.id,
    displayName: def.displayName,
    skillsDir: (scope: Scope, projectDir: string) =>
      scope === 'global' ? path.join(homeDir(), def.globalDir) : path.join(projectDir, def.projectDir),
    detect: (scope: Scope, projectDir: string) =>
      scope === 'global'
        ? def.homeMarkers().some((p) => fs.existsSync(p))
        : def.projectMarkers.some((p) => fs.existsSync(path.join(projectDir, p))),
  };
}

// Paths checked against each agent's docs on 2026-12-04. Cursor, Gemini CLI, Codex and Zed all read the
// shared .agents/skills folder, so they share one copy; Claude Code and Copilot get their own.
export const SHARED = '.agents/skills';

/** The shared .agents/skills folder for a scope. */
export function sharedSkillsDir(scope: Scope, projectDir: string): string {
  return path.join(scope === 'global' ? homeDir() : projectDir, SHARED);
}

export const builtInAdapters: AgentAdapter[] = [
  makeAdapter({
    id: 'claude-code',
    displayName: 'Claude Code',
    projectDir: '.claude/skills',
    globalDir: '.claude/skills',
    projectMarkers: ['.claude', 'CLAUDE.md'],
    homeMarkers: () => [home('.claude')],
  }),
  makeAdapter({
    id: 'cursor',
    displayName: 'Cursor',
    projectDir: SHARED,
    globalDir: SHARED,
    projectMarkers: ['.cursor', '.cursorrules'],
    homeMarkers: () => [home('.cursor')],
  }),
  makeAdapter({
    id: 'copilot',
    displayName: 'GitHub Copilot',
    projectDir: '.github/skills',
    globalDir: '.copilot/skills',
    projectMarkers: ['.github/copilot-instructions.md', '.github/instructions', '.github/skills'],
    homeMarkers: () => [home('.copilot')],
  }),
  makeAdapter({
    id: 'gemini-cli',
    displayName: 'Gemini CLI',
    projectDir: SHARED,
    globalDir: SHARED,
    projectMarkers: ['.gemini', 'GEMINI.md'],
    homeMarkers: () => [home('.gemini')],
  }),
  makeAdapter({
    id: 'codex',
    displayName: 'Codex',
    projectDir: SHARED,
    globalDir: SHARED,
    projectMarkers: ['.codex'],
    homeMarkers: () => [process.env.CODEX_HOME || home('.codex')],
  }),
  makeAdapter({
    id: 'zed',
    displayName: 'Zed',
    projectDir: SHARED,
    globalDir: SHARED,
    projectMarkers: ['.zed'],
    homeMarkers: zedConfigDirs,
  }),
];

export const agentIds = (): string[] => builtInAdapters.map((a) => a.id);

export function getAdapter(id: string): AgentAdapter | undefined {
  return builtInAdapters.find((a) => a.id === id);
}

export function requireAdapter(id: string): AgentAdapter {
  const adapter = getAdapter(id.toLowerCase());
  if (!adapter) throw new UserError(`Unknown agent "${id}".`, `Known agents: ${agentIds().join(', ')}`);
  return adapter;
}
