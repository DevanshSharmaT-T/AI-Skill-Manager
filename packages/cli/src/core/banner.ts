import pc from 'picocolors';

// "ANSI Shadow" letters, six rows each.
const GLYPHS: Record<string, string[]> = {
  A: [' █████╗ ', '██╔══██╗', '███████║', '██╔══██║', '██║  ██║', '╚═╝  ╚═╝'],
  T: ['████████╗', '╚══██╔══╝', '   ██║   ', '   ██║   ', '   ██║   ', '   ╚═╝   '],
  H: ['██╗  ██╗', '██║  ██║', '███████║', '██╔══██║', '██║  ██║', '╚═╝  ╚═╝'],
  E: ['███████╗', '██╔════╝', '█████╗  ', '██╔══╝  ', '███████╗', '╚══════╝'],
  N: ['███╗   ██╗', '████╗  ██║', '██╔██╗ ██║', '██║╚██╗██║', '██║ ╚████║', '╚═╝  ╚═══╝'],
  U: ['██╗   ██╗', '██║   ██║', '██║   ██║', '██║   ██║', '╚██████╔╝', ' ╚═════╝ '],
  M: ['███╗   ███╗', '████╗ ████║', '██╔████╔██║', '██║╚██╔╝██║', '██║ ╚═╝ ██║', '╚═╝     ╚═╝'],
};

// Gold to bronze, top to bottom (256-colour palette).
const SHADES = [229, 222, 221, 214, 178, 136];

function word(text: string): string[] {
  return SHADES.map((_, row) => [...text].map((ch) => GLYPHS[ch]![row]).join(''));
}

/** The ATHENAEUM logo with a "Skill Manager" subtitle, or a one-line title when the terminal is narrow. */
export function banner(columns = process.stdout.columns ?? 80): string {
  const rows = word('ATHENAEUM');
  const width = rows[0]!.length;
  const subtitle = 'S K I L L   M A N A G E R';
  if (columns < width + 2) return pc.bold(pc.yellow('ATHENAEUM')) + pc.dim(' · Skill Manager');
  const paint = (row: string, i: number) => (pc.isColorSupported ? `\x1b[38;5;${SHADES[i]}m${row}\x1b[0m` : row);
  const pad = ' '.repeat(Math.max(0, Math.floor((width - subtitle.length) / 2)));
  return ['', ...rows.map(paint), pad + pc.dim(subtitle), ''].join('\n');
}
