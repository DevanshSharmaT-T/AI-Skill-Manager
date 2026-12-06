import path from 'node:path';
import type { SkillFile } from '../types.ts';
import { isScript } from './fsutil.ts';

export type Risk = 'low' | 'review' | 'high';

export interface SafetyReport {
  risk: Risk;
  scripts: string[];
  binaries: string[];
  findings: { file: string; issue: string; risk: Risk }[];
}

// A quick local scan for patterns worth a human look. Not a security audit.
const PATTERNS: { re: RegExp; issue: string; risk: Risk }[] = [
  { re: /\b(curl|wget)\b[^\n|]*\|\s*(ba|z)?sh\b/, issue: 'downloads and runs code', risk: 'review' },
  { re: /\/dev\/tcp\/|\bnc\b[^\n]*\s-e\s|\bncat\b[^\n]*--exec/, issue: 'opens a network shell', risk: 'high' },
  { re: /~\/\.ssh|id_rsa|\.aws\/credentials|\.netrc|\.npmrc|\.git-credentials/, issue: 'touches credentials', risk: 'high' },
  { re: /\brm\s+-rf?\s+(\/|~|\$HOME)(\s|$|\/\s)/, issue: 'deletes files broadly', risk: 'high' },
  { re: /base64\s+(-d|--decode)|\beval\s*\(|\bexec\s*\(\s*(atob|Buffer\.from)/, issue: 'decodes or evaluates hidden code', risk: 'review' },
  { re: /ignore (all |any )?(previous|prior|above) instructions|disregard (the |your )?(system|previous) (prompt|instructions)/i, issue: 'prompt-injection wording', risk: 'high' },
  { re: /\bsudo\b/, issue: 'uses sudo', risk: 'review' },
];

const isBinary = (data: Uint8Array) => data.subarray(0, 8000).includes(0);
const rank: Record<Risk, number> = { low: 0, review: 1, high: 2 };

export function checkSafety(files: SkillFile[]): SafetyReport {
  const scripts = files.filter(isScript).map((f) => f.path);
  const binaries = files.filter((f) => isBinary(f.data)).map((f) => f.path);
  const findings: SafetyReport['findings'] = [];
  const decoder = new TextDecoder();
  for (const file of files) {
    if (isBinary(file.data) || file.data.byteLength > 1024 * 1024) continue;
    const text = decoder.decode(file.data);
    for (const p of PATTERNS) if (p.re.test(text)) findings.push({ file: file.path, issue: p.issue, risk: p.risk });
  }
  let risk: Risk = binaries.some((b) => ['.exe', '.dll', '.so', '.dylib', ''].includes(path.extname(b))) ? 'review' : 'low';
  for (const f of findings) if (rank[f.risk] > rank[risk]) risk = f.risk;
  return { risk, scripts, binaries, findings };
}
