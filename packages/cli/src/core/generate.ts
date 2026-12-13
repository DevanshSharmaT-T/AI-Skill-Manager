import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UserError } from './errors.ts';
import { commandExists, run } from './git.ts';
import { parseFrontmatter } from './manifest.ts';

/** An agent CLI that can write a skill's instructions in one non-interactive run. */
export interface Generator {
  agent: string;
  displayName: string;
  command: string;
  args(prompt: string, outFile: string): string[];
  /** The answer is written to outFile instead of stdout. */
  writesFile?: boolean;
}

// Each runs without permission to edit files (Claude Code's print mode, Codex's read-only sandbox,
// Gemini CLI's default approvals); skill-manager writes SKILL.md itself.
export const GENERATORS: Generator[] = [
  { agent: 'claude-code', displayName: 'Claude Code', command: 'claude', args: (prompt) => ['-p', prompt] },
  {
    agent: 'codex',
    displayName: 'Codex',
    command: 'codex',
    args: (prompt, outFile) => ['exec', '--skip-git-repo-check', '--output-last-message', outFile, prompt],
    writesFile: true,
  },
  { agent: 'gemini-cli', displayName: 'Gemini CLI', command: 'gemini', args: (prompt) => ['-p', prompt, '--output-format', 'text'] },
];

/** Installed generators, the ones for `preferred` agents first. */
export async function availableGenerators(preferred: string[]): Promise<Generator[]> {
  const installed: Generator[] = [];
  for (const g of GENERATORS) if (await commandExists(g.command)) installed.push(g);
  const rank = (g: Generator) => (preferred.includes(g.agent) ? 0 : 1);
  return installed.sort((a, b) => rank(a) - rank(b));
}

export function generatorPrompt(name: string, description: string): string {
  return [
    'Write the instructions for an Agent Skill: the Markdown body of its SKILL.md file.',
    '',
    `Skill name: ${name}`,
    `Description (what it does and when the agent should use it): ${description}`,
    '',
    'An AI coding agent reads these instructions when the description matches the task. Write:',
    '- a "# Title" heading, then one or two sentences on the goal;',
    '- "## When to use" with concrete triggers;',
    '- "## Steps": clear, imperative, numbered steps the agent follows;',
    '- "## Examples" with one or two short input and output examples;',
    '- "## Don\'t" with the common mistakes to avoid, if any.',
    'Keep it specific to this skill and under 200 lines.',
    '',
    'Reply with only the Markdown body. No YAML front matter, no code fence around the whole answer, and no',
    'comments before or after it. Don\'t use tools and don\'t create or edit files.',
  ].join('\n');
}

/** The Markdown body from an agent's answer: drops a wrapping code fence and any front matter. */
export function skillBody(answer: string): string {
  let text = answer.trim();
  const fenced = /^```[\w-]*\r?\n([\s\S]*?)\r?\n```$/.exec(text);
  if (fenced) text = fenced[1]!.trim();
  const front = parseFrontmatter(text);
  if (front) text = front.body.trim();
  if (!/^#\s/m.test(text) || text.length < 40) throw new UserError("The agent's answer doesn't look like skill instructions.");
  return text + '\n';
}

export async function generateBody(gen: Generator, name: string, description: string, cwd: string): Promise<string> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-manager-generate-'));
  try {
    const outFile = path.join(tmp, 'answer.md');
    const { stdout } = await run(gen.command, gen.args(generatorPrompt(name, description), outFile), { cwd });
    return skillBody(gen.writesFile ? fs.readFileSync(outFile, 'utf8') : stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
