import type { Command } from 'commander';
import pc from 'picocolors';
import { agentIds } from '../core/agents/registry.ts';
import { completionScript, type CompletionItem, detectShell, installCompletion, installedCandidates, isShell, SHELLS, skillCandidates } from '../core/completion.ts';
import { UserError } from '../core/errors.ts';
import { dataDir, displayPath, homeDir } from '../core/paths.ts';

export interface CompletionOptions {
  install?: boolean;
}

export function completionCommand(shell: string | undefined, opts: CompletionOptions): void {
  const chosen = shell ?? detectShell(process.env);
  if (!chosen || !isShell(chosen)) {
    throw new UserError(
      shell ? `Tab completion isn't available for ${shell}.` : "Couldn't tell which shell you use.",
      `Pass one of: ${SHELLS.join(', ')}, e.g. skill-manager completion zsh --install`,
    );
  }
  if (!opts.install) {
    process.stdout.write(completionScript(chosen));
    return;
  }
  const done = installCompletion(chosen, process.env, process.platform, homeDir(), dataDir());
  console.log(`${pc.green('✓')} Tab completion for ${chosen} is in ${displayPath(done.scriptFile)}${done.rcFile ? `, loaded from ${displayPath(done.rcFile)}` : ''}.`);
  console.log(done.rcFile ? `New terminals have it. In this one, run: source ${displayPath(done.rcFile)}` : 'New terminals have it.');
}

const isHidden = (c: Command) => (c as unknown as { _hidden?: boolean })._hidden === true;

/**
 * Answers the shell scripts: `words` are the words after `skill-manager`, the last one being the word under the
 * cursor. Prints one "value<TAB>description" line per candidate and never fails loudly.
 */
export async function complete(program: Command, words: string[]): Promise<void> {
  const cur = words.at(-1) ?? '';
  const before = words.slice(0, -1);
  const sub = program.commands.find((c) => !isHidden(c) && [c.name(), ...c.aliases()].includes(before.find((w) => !w.startsWith('-')) ?? ''));
  let items: CompletionItem[] = [];

  if (!before.some((w) => !w.startsWith('-'))) {
    items = program.commands.filter((c) => !isHidden(c)).map((c) => ({ value: c.name(), description: c.description() }));
  } else if (sub && cur.startsWith('-')) {
    items = sub.options.filter((o) => o.long).map((o) => ({ value: o.long!, description: o.description }));
  } else if (sub) {
    const last = before.at(-1);
    const positional = before.slice(before.indexOf(before.find((w) => !w.startsWith('-'))!) + 1).filter((w) => !w.startsWith('-'));
    if (last === '-a' || last === '--agent') items = agentIds().map((id) => ({ value: id, description: 'agent' }));
    else if (last === '--scope') items = ['project', 'global'].map((s) => ({ value: s, description: 'scope' }));
    else if (positional.length === 0) {
      switch (sub.name()) {
        case 'info':
          items = await skillCandidates(process.cwd(), { local: true, registry: true });
          break;
        case 'add':
          items = await skillCandidates(process.cwd(), { local: false, registry: true });
          break;
        case 'remove':
        case 'update':
          items = installedCandidates(process.cwd());
          break;
        case 'completion':
          items = SHELLS.map((s) => ({ value: s, description: 'shell' }));
          break;
      }
    }
  }
  process.stdout.write(items.map((i) => `${i.value}\t${i.description.replace(/\s+/g, ' ')}\n`).join(''));
}
