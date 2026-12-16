import fs from 'node:fs';
import path from 'node:path';
import type { Scope } from '../types.ts';
import { agentIds } from './agents/registry.ts';
import { lockFilePath, readLock } from './lockfile.ts';
import { findProjectRoot } from './paths.ts';
import { cachedIndex, fetchIndex, registryRepo } from './registry.ts';
import { scanSkills, skillRoots } from './scan.ts';
import { PATH_MARKER } from './shellpath.ts';

export const SHELLS = ['bash', 'zsh', 'fish'] as const;
export type Shell = (typeof SHELLS)[number];

// Each script calls `skill-manager __complete <words before the cursor> <word being typed>`, which prints one
// "value<TAB>description" line per candidate. The shell narrows them to what's typed.
const SCRIPTS: Record<Shell, string> = {
  bash: `# skill-manager tab completion for bash
_skill_manager() {
  local cur=\${COMP_WORDS[COMP_CWORD]}
  local IFS=$'\\n'
  COMPREPLY=($(compgen -W "$(skill-manager __complete "\${COMP_WORDS[@]:1:COMP_CWORD-1}" "$cur" 2>/dev/null | cut -f1)" -- "$cur"))
}
complete -o default -F _skill_manager skill-manager
`,
  zsh: `# skill-manager tab completion for zsh
_skill_manager() {
  local -a items
  local line
  for line in "\${(@f)$(skill-manager __complete "\${(@)words[2,CURRENT]}" 2>/dev/null)}"; do
    [[ -n $line ]] && items+=("\${\${line%%$'\\t'*}//:/\\\\:}:\${line#*$'\\t'}")
  done
  if (( \${#items} )); then _describe 'skill-manager' items; else _files; fi
}
if (( ! $+functions[compdef] )); then autoload -Uz compinit && compinit -i; fi
compdef _skill_manager skill-manager
`,
  fish: `# skill-manager tab completion for fish
complete -c skill-manager -f -a '(skill-manager __complete (commandline -opc)[2..-1] "" 2>/dev/null)'
complete -c skill-manager -n '__fish_seen_subcommand_from add init validate export publish' -F
`,
};

export function completionScript(shell: Shell): string {
  return SCRIPTS[shell];
}

export function isShell(name: string): name is Shell {
  return (SHELLS as readonly string[]).includes(name);
}

/** The user's shell from $SHELL, if it's one we support. */
export function detectShell(env: NodeJS.ProcessEnv): Shell | undefined {
  const name = path.basename(env.SHELL ?? '');
  return isShell(name) ? name : undefined;
}

export interface CompletionItem {
  value: string;
  description: string;
}

/** Skills in the agent folders of this project and the home folder, plus the registry's skills. */
export async function skillCandidates(cwd: string, opts: { registry: boolean; local: boolean }): Promise<CompletionItem[]> {
  const out = new Map<string, string>();
  if (opts.local) {
    for (const s of scanSkills(skillRoots(agentIds(), findProjectRoot(cwd)))) out.set(s.name, `local: ${oneLine(s.description)}`);
  }
  if (opts.registry) {
    const repo = registryRepo();
    // Pressing Tab must feel instant: use the cached index, and wait at most 1.5 s when there isn't one yet.
    const index =
      cachedIndex(repo) ??
      (await Promise.race([fetchIndex(repo).then((r) => r.index, () => undefined), new Promise<undefined>((r) => setTimeout(() => r(undefined), 1500).unref())]));
    for (const [slug, s] of Object.entries(index?.skills ?? {})) if (!out.has(slug)) out.set(slug, `Athenaeum: ${oneLine(s.description)}`);
  }
  return [...out].map(([value, description]) => ({ value, description })).sort((a, b) => a.value.localeCompare(b.value));
}

/** Skills recorded in the project's and the global lockfile. */
export function installedCandidates(cwd: string): CompletionItem[] {
  const root = findProjectRoot(cwd);
  const out = new Map<string, string>();
  for (const scope of ['project', 'global'] as Scope[]) {
    for (const [name, e] of Object.entries(readLock(lockFilePath(scope, root)).skills)) out.set(name, `${scope} ${e.version ?? ''}`.trim());
  }
  return [...out].map(([value, description]) => ({ value, description }));
}

const oneLine = (s = '') => {
  const line = s.replace(/\s+/g, ' ').trim();
  return line.length > 80 ? line.slice(0, 79) + '…' : line;
};

export interface CompletionSetup {
  /** The file with the completion script. */
  scriptFile: string;
  /** The shell startup file that loads it; undefined for fish, which loads it by itself. */
  rcFile?: string;
  /** False when everything was already in place. */
  written: boolean;
}

/**
 * Installs tab completion for `shell`: writes the script and, for bash and zsh, adds one line that loads it to
 * the startup file. Running it again only refreshes the script.
 */
export function installCompletion(shell: Shell, env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string, dataDir: string): CompletionSetup {
  if (shell === 'fish') {
    const scriptFile = path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'fish', 'completions', 'skill-manager.fish');
    return { scriptFile, written: writeIfChanged(scriptFile, completionScript(shell)) };
  }
  const scriptFile = path.join(dataDir, `completion.${shell}`);
  const scriptChanged = writeIfChanged(scriptFile, completionScript(shell));
  const rcFile = shell === 'zsh' ? path.join(env.ZDOTDIR || home, '.zshrc') : path.join(home, platform === 'darwin' ? '.bash_profile' : '.bashrc');
  const shown = scriptFile.startsWith(home + path.sep) ? `$HOME${scriptFile.slice(home.length)}` : scriptFile;
  const current = fs.existsSync(rcFile) ? fs.readFileSync(rcFile, 'utf8') : '';
  if (current.includes(shown) || current.includes(scriptFile)) return { scriptFile, rcFile, written: scriptChanged };
  fs.mkdirSync(path.dirname(rcFile), { recursive: true });
  fs.appendFileSync(rcFile, `${current && !current.endsWith('\n') ? '\n' : ''}\n[ -f "${shown}" ] && . "${shown}" ${PATH_MARKER}\n`);
  return { scriptFile, rcFile, written: true };
}

/** After `npm install -g athenaeum-cli`: installs tab completion for the user's shell. Undefined when skipped. */
export function setupCompletion(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: string, dataDir: string): CompletionSetup | undefined {
  if (env.npm_config_global !== 'true' && env.npm_config_location !== 'global') return undefined;
  if (env.CI || env.SKILL_MANAGER_NO_COMPLETION || platform === 'win32' || !home) return undefined;
  const shell = detectShell(env);
  return shell ? installCompletion(shell, env, platform, home, dataDir) : undefined;
}

function writeIfChanged(file: string, content: string): boolean {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === content) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return true;
}
