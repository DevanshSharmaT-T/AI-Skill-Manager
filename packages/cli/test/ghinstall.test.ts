import { expect, test } from 'bun:test';
import { checksumFor, ghAssetName } from '../src/core/ghinstall.ts';

test('the GitHub CLI download matches the machine', () => {
  expect(ghAssetName('2.107.0', 'linux', 'x64')).toBe('gh_2.107.0_linux_amd64.tar.gz');
  expect(ghAssetName('2.107.0', 'linux', 'arm64')).toBe('gh_2.107.0_linux_arm64.tar.gz');
  expect(ghAssetName('2.107.0', 'darwin', 'arm64')).toBe('gh_2.107.0_macOS_arm64.zip');
  expect(ghAssetName('2.107.0', 'win32', 'x64')).toBe('gh_2.107.0_windows_amd64.zip');
  expect(ghAssetName('2.107.0', 'freebsd', 'x64')).toBeUndefined();
  expect(ghAssetName('2.107.0', 'linux', 'riscv64')).toBeUndefined();
});

test('the checksum is read from the release checksums file', () => {
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  const file = `${a}  gh_2.107.0_linux_amd64.tar.gz\n${b}  gh_2.107.0_macOS_arm64.zip\n`;
  expect(checksumFor(file, 'gh_2.107.0_macOS_arm64.zip')).toBe(b);
  expect(checksumFor(file, 'gh_2.107.0_windows_amd64.zip')).toBeUndefined();
});
