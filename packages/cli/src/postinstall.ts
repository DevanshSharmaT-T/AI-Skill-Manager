// Runs after `npm install -g athenaeum-cli`. Never fails the install.
import fs from 'node:fs';
import os from 'node:os';
import { setupPath } from './core/shellpath.ts';

try {
  const done = setupPath(process.env, process.platform, os.homedir());
  if (done) {
    const rc = done.rcFile.replace(os.homedir(), '~');
    tell(
      [
        '',
        `skill-manager: ${done.binDir} isn't on your PATH.`,
        done.written ? `Added it in ${rc}. New terminals will find skill-manager.` : `${rc} already adds it. New terminals will find skill-manager.`,
        `In this terminal, run: source ${rc}`,
        '',
      ].join('\n'),
    );
  }
} catch {
  // Setting up PATH is a convenience; the install itself worked.
}

/** npm hides the output of install scripts, so write to the terminal directly when there is one. */
function tell(message: string): void {
  try {
    const fd = fs.openSync('/dev/tty', 'w');
    fs.writeSync(fd, message + '\n');
    fs.closeSync(fd);
  } catch {
    process.stderr.write(message + '\n');
  }
}
