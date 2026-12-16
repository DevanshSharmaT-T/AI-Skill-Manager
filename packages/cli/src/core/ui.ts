import * as p from '@clack/prompts';
import pc from 'picocolors';
import { CLI_VERSION } from '../version.ts';
import { banner } from './banner.ts';
import { CancelledError, UserError } from './errors.ts';

/** Prompts need a real terminal on both ends, and never run in CI. */
export const canPrompt = (): boolean => Boolean(process.stdin.isTTY && process.stdout.isTTY) && !process.env.CI;

function unwrap<T>(value: T | symbol): T {
  if (p.isCancel(value)) throw new CancelledError();
  return value as T;
}

export interface Choice<T extends string> {
  value: T;
  label?: string;
  hint?: string;
}

/** A choice for ui.searchMultiselect. `search` is the text typing matches against; without it, the choice always shows. */
export interface SearchChoice<T extends string> extends Choice<T> {
  search?: string;
}

/** True when every word typed appears somewhere in `text`, in any order and any case. */
export function matchesSearch(typed: string, text: string): boolean {
  const haystack = text.toLowerCase();
  return typed.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

export const ui = {
  intro: () => {
    if (process.stdout.isTTY) console.log(banner());
    p.intro(`${pc.bgYellow(pc.black(' Athenaeum Skill Manager '))} ${pc.dim(`v${CLI_VERSION}`)}`);
  },
  message: (message: string) => p.log.message(message),
  outro: (message: string) => p.outro(message),
  info: (message: string) => p.log.info(message),
  step: (message: string) => p.log.step(message),
  success: (message: string) => p.log.success(message),
  warn: (message: string) => p.log.warn(message),
  error: (message: string) => p.log.error(message),
  note: (body: string, title?: string) => p.note(body, title),

  async select<T extends string>(message: string, options: Choice<T>[], initialValue?: T): Promise<T> {
    return unwrap<T>(await p.select<T>({ message, options: options as never, initialValue }));
  },
  async multiselect<T extends string>(message: string, options: Choice<T>[], initialValues: T[] = [], required = true): Promise<T[]> {
    return unwrap<T[]>(await p.multiselect<T>({ message, options: options as never, initialValues, required }));
  },
  /** A multiselect with a search box: typing narrows the list, and choices stay selected while the search changes. */
  async searchMultiselect<T extends string>(message: string, options: SearchChoice<T>[], maxItems = 10): Promise<T[]> {
    return unwrap<T[]>(
      await p.autocompleteMultiselect<T>({
        message,
        options: options.map(({ value, label, hint }) => ({ value, label, hint })) as never,
        filter: (typed, option) => {
          const text = options.find((o) => o.value === option.value)?.search;
          return text === undefined || matchesSearch(typed, text);
        },
        maxItems,
        required: true,
      }),
    );
  },
  async confirm(message: string, initialValue = true): Promise<boolean> {
    return unwrap<boolean>(await p.confirm({ message, initialValue }));
  },
  async text(message: string, opts: { initialValue?: string; placeholder?: string; validate?: (v: string) => string | undefined } = {}): Promise<string> {
    return unwrap<string>(
      await p.text({
        message,
        initialValue: opts.initialValue,
        placeholder: opts.placeholder,
        validate: opts.validate ? (v) => opts.validate!(v ?? '') : undefined,
      }),
    );
  },
};

/**
 * Resolves one decision: a flag wins; `--yes` takes the default; otherwise ask. Without a terminal,
 * fail with the flag to pass instead of hanging.
 */
export async function decide<T>(
  given: T | undefined,
  opts: { yes?: boolean; fallback?: T; flag: string; what: string; ask: () => Promise<T> },
): Promise<T> {
  if (given !== undefined) return given;
  if (opts.yes && opts.fallback !== undefined) return opts.fallback;
  if (canPrompt()) return opts.ask();
  throw new UserError(
    `Need ${opts.what}, but there's no terminal to ask in.`,
    `Pass ${opts.flag}${opts.fallback !== undefined ? ', or --yes to accept the default' : ''}.`,
  );
}

/** Runs a step with a spinner in a terminal, or a plain log line otherwise; `done` replaces the message when it finishes. */
export async function task<T>(message: string, fn: () => Promise<T>, done?: string | ((result: T) => string)): Promise<T> {
  const finished = (result: T) => (typeof done === 'function' ? done(result) : (done ?? message));
  if (!canPrompt()) {
    const result = await fn();
    p.log.step(finished(result));
    return result;
  }
  const spin = p.spinner();
  spin.start(message);
  try {
    const result = await fn();
    spin.stop(finished(result));
    return result;
  } catch (e) {
    spin.error(message);
    throw e;
  }
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;
export const visibleLength = (s: string) => s.replace(ANSI, '').length;

/** Prints aligned columns (colours allowed in cells); the last column is cut to fit the terminal. */
export function printTable(header: string[], rows: string[][]): void {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => visibleLength(r[i] ?? ''))));
  const pad = (c: string, w: number) => c + ' '.repeat(Math.max(0, w - visibleLength(c)));
  const room = (process.stdout.columns ?? 120) - widths.slice(0, -1).reduce((n, w) => n + w + 2, 0);
  const line = (cells: string[], fit: (s: string) => string) =>
    cells.map((c, i) => (i === cells.length - 1 ? fit(c) : pad(c, widths[i]!))).join('  ');
  console.log(pc.bold(pc.underline(line(header, (s) => s))));
  for (const row of rows) {
    console.log(line(row, (s) => (room > 20 && visibleLength(s) > room ? fitColored(s, room) : s)));
  }
}

/** Cuts text that may carry one colour wrapper down to `max` visible characters. */
function fitColored(s: string, max: number): string {
  const codes = s.match(ANSI) ?? [];
  const plain = s.replace(ANSI, '');
  const cut = truncate(plain, max);
  return codes.length >= 2 ? `${codes[0]}${cut}${codes[codes.length - 1]}` : cut;
}

export function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? oneLine.slice(0, max - 1) + '…' : oneLine;
}
