import path from 'node:path';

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
