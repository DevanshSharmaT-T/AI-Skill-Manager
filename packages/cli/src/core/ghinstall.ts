import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { UserError } from './errors.ts';
import { sha256 } from './fsutil.ts';
import { run } from './git.ts';
import { dataDir } from './paths.ts';
import { download } from './registry.ts';

const RELEASES = 'https://github.com/cli/cli/releases';

/** Where skill-manager keeps its own copy of GitHub CLI. Nothing else uses it, and it isn't put on PATH. */
export function privateGhPath(platform: NodeJS.Platform = process.platform): string {
  return path.join(dataDir(), 'bin', platform === 'win32' ? 'gh.exe' : 'gh');
}

/** The release file for this machine, e.g. gh_2.107.0_linux_amd64.tar.gz. */
export function ghAssetName(version: string, platform: NodeJS.Platform, arch: string): string | undefined {
  const cpu = ({ x64: 'amd64', arm64: 'arm64', ia32: '386', arm: 'armv6' } as Record<string, string>)[arch];
  if (!cpu) return undefined;
  if (platform === 'linux') return `gh_${version}_linux_${cpu}.tar.gz`;
  if (platform === 'darwin' && (cpu === 'amd64' || cpu === 'arm64')) return `gh_${version}_macOS_${cpu}.zip`;
  if (platform === 'win32' && cpu !== 'armv6') return `gh_${version}_windows_${cpu}.zip`;
  return undefined;
}

/** The checksum for `file` from a release's gh_<version>_checksums.txt. */
export function checksumFor(checksums: string, file: string): string | undefined {
  for (const line of checksums.split('\n')) {
    const [hash, name] = line.trim().split(/\s+/);
    if (name === file && hash && /^[0-9a-f]{64}$/.test(hash)) return hash;
  }
  return undefined;
}

async function latestVersion(): Promise<string> {
  const res = await fetch('https://api.github.com/repos/cli/cli/releases/latest', {
    headers: { accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(30_000),
  }).catch((e: Error) => {
    throw new UserError(`Couldn't reach GitHub to find the latest GitHub CLI (${e.message}).`);
  });
  if (!res.ok) throw new UserError(`Couldn't find the latest GitHub CLI release (HTTP ${res.status}).`);
  const tag = ((await res.json()) as { tag_name?: string }).tag_name ?? '';
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new UserError(`Unexpected GitHub CLI release tag "${tag}".`);
  return tag.slice(1);
}

/**
 * Downloads the latest GitHub CLI release for this machine from github.com/cli/cli, checks it against the
 * release's checksums, and puts the gh program at privateGhPath(). Needs no admin rights. Returns its path.
 */
export async function installGh(): Promise<string> {
  const version = await latestVersion();
  const asset = ghAssetName(version, process.platform, process.arch);
  if (!asset) {
    throw new UserError(`GitHub CLI has no download for ${process.platform} ${process.arch}.`, 'Install it from https://cli.github.com, then run: gh auth login');
  }
  const base = `${RELEASES}/download/v${version}`;
  const [archive, checksums] = await Promise.all([download(`${base}/${asset}`), download(`${base}/gh_${version}_checksums.txt`)]);
  const expected = checksumFor(new TextDecoder().decode(checksums), asset);
  if (!expected || sha256(archive) !== expected) {
    throw new UserError(`The GitHub CLI download ${asset} doesn't match its published checksum, so it wasn't installed.`);
  }

  const program = asset.endsWith('.zip') ? fromZip(archive) : await fromTarGz(archive);
  const target = privateGhPath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.download`;
  fs.writeFileSync(tmp, program, { mode: 0o755 });
  fs.renameSync(tmp, target);
  return target;
}

const isGhProgram = (entry: string) => /(^|\/)bin\/gh(\.exe)?$/.test(entry);

function fromZip(archive: Uint8Array): Uint8Array {
  const files = unzipSync(archive, { filter: (f) => isGhProgram(f.name) });
  const entry = Object.keys(files)[0];
  if (!entry) throw new UserError('The GitHub CLI download has no gh program in it.');
  return files[entry]!;
}

async function fromTarGz(archive: Uint8Array): Promise<Uint8Array> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-manager-gh-'));
  try {
    const file = path.join(tmp, 'gh.tar.gz');
    fs.writeFileSync(file, archive);
    const { stdout } = await run('tar', ['-tzf', file]);
    const entry = stdout.split('\n').map((l) => l.trim()).find(isGhProgram);
    if (!entry) throw new UserError('The GitHub CLI download has no gh program in it.');
    await run('tar', ['-xzf', file, '-C', tmp, entry]);
    return fs.readFileSync(path.join(tmp, entry));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
