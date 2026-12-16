import type { Command } from 'commander';
import { type CompletionItem } from '../core/completion.ts';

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
  }
  process.stdout.write(items.map((i) => `${i.value}\t${i.description.replace(/\s+/g, ' ')}\n`).join(''));
}
