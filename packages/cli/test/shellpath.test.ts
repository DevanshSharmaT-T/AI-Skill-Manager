import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { PATH_MARKER, setupPath } from '../src/core/shellpath.ts';
import { tmpDir } from './helpers.ts';

function globalInstall(home: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { npm_config_global: 'true', npm_config_prefix: path.join(home, '.npm-global'), PATH: '/usr/bin:/bin', SHELL: '/bin/zsh', ...extra };
}

test('a global install adds the npm bin folder to .zshrc once', () => {
  const home = tmpDir();
  fs.writeFileSync(path.join(home, '.zshrc'), 'alias ll="ls -l"');
  const first = setupPath(globalInstall(home), 'linux', home);
  expect(first).toEqual({ binDir: path.join(home, '.npm-global', 'bin'), rcFile: path.join(home, '.zshrc'), written: true });
  expect(fs.readFileSync(path.join(home, '.zshrc'), 'utf8')).toBe(`alias ll="ls -l"\n\nexport PATH="$HOME/.npm-global/bin:$PATH" ${PATH_MARKER}\n`);

  expect(setupPath(globalInstall(home), 'linux', home)?.written).toBe(false);
  expect(fs.readFileSync(path.join(home, '.zshrc'), 'utf8').split(PATH_MARKER)).toHaveLength(2);
});

test('bash, fish and other shells get their own startup file', () => {
  const home = tmpDir();
  expect(setupPath(globalInstall(home, { SHELL: '/bin/bash' }), 'linux', home)?.rcFile).toBe(path.join(home, '.bashrc'));
  expect(setupPath(globalInstall(home, { SHELL: '/bin/bash' }), 'darwin', home)?.rcFile).toBe(path.join(home, '.bash_profile'));
  expect(setupPath(globalInstall(home, { SHELL: '/bin/sh' }), 'linux', home)?.rcFile).toBe(path.join(home, '.profile'));
  const fish = path.join(home, '.config', 'fish', 'conf.d', 'skill-manager.fish');
  expect(setupPath(globalInstall(home, { SHELL: '/usr/bin/fish' }), 'linux', home)?.rcFile).toBe(fish);
  expect(fs.readFileSync(fish, 'utf8')).toContain('fish_add_path "$HOME/.npm-global/bin"');
});

test('nothing changes when the bin folder is on PATH, or outside a global install', () => {
  const home = tmpDir();
  const bin = path.join(home, '.npm-global', 'bin');
  expect(setupPath(globalInstall(home, { PATH: `/usr/bin:${bin}` }), 'linux', home)).toBeUndefined();
  expect(setupPath({ ...globalInstall(home), npm_config_global: undefined }, 'linux', home)).toBeUndefined();
  expect(setupPath(globalInstall(home, { CI: 'true' }), 'linux', home)).toBeUndefined();
  expect(setupPath(globalInstall(home, { SKILL_MANAGER_NO_PATH_SETUP: '1' }), 'linux', home)).toBeUndefined();
  expect(setupPath(globalInstall(home), 'win32', home)).toBeUndefined();
  expect(fs.existsSync(path.join(home, '.zshrc'))).toBe(false);
});
