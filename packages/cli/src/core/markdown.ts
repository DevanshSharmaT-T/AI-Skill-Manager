import pc from 'picocolors';
import { visibleLength } from './ui.ts';

type Style = (s: string) => string;
/** One word of a paragraph; `glue` joins it to the previous word without a space, e.g. a comma after `code`. */
interface Word {
  text: string;
  style: Style;
  glue: boolean;
}

const plain: Style = (s) => s;
const INLINE = /`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|(?<!\w)_([^_\s][^_]*)_(?!\w)|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Splits text into words, styling `code`, **bold**, *italic* and [links](url). */
function inlineWords(text: string): Word[] {
  const words: Word[] = [];
  let spaced = true;
  const push = (s: string, style: Style) => {
    for (const piece of s.split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece)) spaced = true;
      else {
        words.push({ text: piece, style, glue: !spaced && words.length > 0 });
        spaced = false;
      }
    }
  };
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    push(text.slice(last, m.index), plain);
    if (m[1] !== undefined) push(m[1], pc.cyan);
    else if (m[2] !== undefined || m[3] !== undefined) push(m[2] ?? m[3]!, pc.bold);
    else if (m[4] !== undefined || m[5] !== undefined) push(m[4] ?? m[5]!, pc.italic);
    else {
      push(m[6]!, pc.underline);
      push(` (${m[7]})`, pc.dim);
    }
    last = m.index + m[0].length;
  }
  push(text.slice(last), plain);
  return words;
}

/** Fills words into lines of at most `width` visible characters; `first` prefixes the first line, `indent` the rest. */
function wrap(words: Word[], width: number, indent = '', first = indent): string[] {
  const lines: string[] = [];
  let line = first;
  let len = visibleLength(first);
  let empty = true;
  for (const w of words) {
    if (!empty && !w.glue && len + 1 + w.text.length > width) {
      lines.push(line);
      line = indent;
      len = visibleLength(indent);
      empty = true;
    }
    const sep = empty || w.glue ? '' : ' ';
    line += sep + w.style(w.text);
    len += sep.length + w.text.length;
    empty = false;
  }
  if (!empty || !lines.length) lines.push(line);
  return lines;
}

const inline = (text: string) => wrap(inlineWords(text), Number.MAX_SAFE_INTEGER)[0]!;
const stripMarks = (text: string) => text.replace(/[`*]|(?<!\w)_|_(?!\w)/g, '');

function table(rows: string[], width: number): string[] {
  const cells = rows
    .map((r) => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|')))
    .filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
  const [header, ...body] = cells;
  if (!header) return [];
  const widths = header.map((_, i) => Math.max(...cells.map((r) => stripMarks(r[i] ?? '').length)));
  if (widths.reduce((n, w) => n + w + 3, 0) > width) {
    // Too wide for the terminal: one wrapped line per row instead of columns.
    return body.flatMap((r) => wrap(inlineWords(r.map((c, i) => (header[i] ? `**${header[i]}:** ${c}` : c)).join('  ')), width, '  ', pc.yellow('•') + ' '));
  }
  const line = (r: string[], style: Style) =>
    r.map((c, i) => style(inline(c)) + ' '.repeat(Math.max(0, widths[i]! - stripMarks(c).length))).join(pc.dim(' │ '));
  return [line(header, pc.bold), pc.dim(widths.map((w) => '─'.repeat(w)).join('─┼─')), ...body.map((r) => line(r, plain))];
}

/** Renders a SKILL.md body for the terminal: headings, lists, quotes, code blocks and tables, wrapped to `width`. Line breaks are kept. */
export function renderMarkdown(md: string, width: number): string[] {
  const out: string[] = [];
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = [];
  const gap = () => {
    if (out.length && out[out.length - 1] !== '') out.push('');
  };
  // Most SKILL.md files put one thought per line, so a line break is kept. A long line followed by more text is
  // prose wrapped by hand and is joined, unless the next line starts a label such as "Good:".
  const flush = () => {
    let text = '';
    para.forEach((line, i) => {
      text = text ? `${text} ${line}` : line;
      const next = para[i + 1];
      if (next === undefined || line.length < 60 || /^[A-Z][\w -]{0,20}:\s/.test(next)) {
        out.push(...wrap(inlineWords(text), width));
        text = '';
      }
    });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      flush();
      gap();
      while (++i < lines.length && !lines[i]!.trimStart().startsWith(fence[1]!)) out.push('  ' + pc.cyan(lines[i]!));
      gap();
      continue;
    }
    if (!line.trim()) {
      flush();
      gap();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      gap();
      const text = stripMarks(heading[2]!);
      out.push(heading[1]!.length <= 2 ? pc.bold(pc.yellow(text)) : pc.bold(text));
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      gap();
      out.push(pc.dim('─'.repeat(Math.min(width, 40))));
      gap();
      continue;
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      flush();
      let text = item[3]!;
      // Indented lines that follow belong to the same item.
      while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1]!) && !/^\s*([-*+]|\d+[.)])\s/.test(lines[i + 1]!)) text += ' ' + lines[++i]!.trim();
      const pad = '  '.repeat(Math.floor(item[1]!.length / 2));
      const marker = /\d/.test(item[2]!) ? item[2]! : '•';
      out.push(...wrap(inlineWords(text), width, pad + ' '.repeat(marker.length + 1), pad + pc.yellow(marker) + ' '));
      continue;
    }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      out.push(...wrap(inlineWords(quote[1]!), width, pc.dim('│ ')));
      continue;
    }
    if (/^\s*\|/.test(line)) {
      flush();
      const rows = [line];
      while (i + 1 < lines.length && /^\s*\|/.test(lines[i + 1]!)) rows.push(lines[++i]!);
      out.push(...table(rows, width));
      continue;
    }
    para.push(line.trim());
  }
  flush();
  while (out[0] === '') out.shift();
  while (out[out.length - 1] === '') out.pop();
  return out;
}
