#!/usr/bin/env node
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { buildProgram } from './cli.ts';
import { complete } from './commands/completion.ts';
import { CancelledError, UserError } from './core/errors.ts';

async function main(): Promise<void> {
  // Called by the tab-completion scripts on every Tab press: answer quietly, never with an error.
  if (process.argv[2] === '__complete') {
    await complete(buildProgram(), process.argv.slice(3)).catch(() => undefined);
    process.exit(0);
  }
  try {
    await buildProgram().parseAsync(process.argv);
  } catch (e) {
    if (e instanceof CancelledError) {
      p.cancel('Cancelled.');
      process.exitCode = 130;
    } else if (e instanceof UserError) {
      p.log.error(e.message);
      if (e.hint) p.log.message(pc.dim(e.hint));
      process.exitCode = 1;
    } else {
      console.error(e);
      process.exitCode = 1;
    }
  }
}

void main();
