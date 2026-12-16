import { Command, Option } from 'commander';
import { addCommand } from './commands/add.ts';
import { completionCommand } from './commands/completion.ts';
import { exportCommand } from './commands/export.ts';
import { infoCommand } from './commands/info.ts';
import { initCommand } from './commands/init.ts';
import { listCommand } from './commands/list.ts';
import { publishCommand } from './commands/publish.ts';
import { registryIndexCommand } from './commands/registry-index.ts';
import { removeCommand } from './commands/remove.ts';
import { syncCommand } from './commands/sync.ts';
import { updateCommand } from './commands/update.ts';
import { upgradeCommand } from './commands/upgrade.ts';
import { validateCommand } from './commands/validate.ts';
import { agentIds } from './core/agents/registry.ts';
import { banner } from './core/banner.ts';
import { CLI_VERSION } from './version.ts';

/** Accepts both `--agent a --agent b` and `--agent a,b`. */
const collect = (value: string, previous: string[] = []) => [...previous, ...value.split(',').map((v) => v.trim()).filter(Boolean)];
const scopeOption = () => new Option('--scope <scope>', 'project or global').choices(['project', 'global']);
const dirOption = () => new Option('--dir <path>', 'project folder (default: the project you are in)');

export function buildProgram(): Command {
  const program = new Command('skill-manager')
    .description('Install, export and publish skills for AI coding agents.')
    .version(CLI_VERSION, '-v, --version', 'print the skill-manager version')
    .helpOption('-h, --help', 'show help')
    .enablePositionalOptions()
    .addHelpText('beforeAll', () => (process.stdout.isTTY ? banner() : ''))
    .showHelpAfterError('(run with --help for usage)')
    .addHelpText(
      'after',
      `
Agents: ${agentIds().join(', ')}

Examples:
  skill-manager add caveman                   install from the registry
  skill-manager add owner/repo --skill name   install from a GitHub repo
  skill-manager add ./my-skill.skillpkg       install a package file
  skill-manager info caveman                  show a skill's details and instructions
  skill-manager init                          create a skill for your agents
  skill-manager export                        pick one of your skills and package it
  skill-manager publish                       pick one and open a PR to the registry`,
    );

  program
    .command('add')
    .description('install skills; with no source, pick from the registry')
    .argument('[source]', 'skill name (name@version works), git URL, owner/repo, ./folder, or .skillpkg file/URL')
    .option('--version <version>', 'version or range to install, e.g. 1.2.0 or ^1.2')
    .addOption(scopeOption())
    .addOption(dirOption())
    .option('-a, --agent <id>', 'agent to install for (repeatable)', collect)
    .option('-s, --skill <name>', 'skill to pick when the source has several (repeatable)', collect)
    .option('--copy', 'copy the skill into each agent folder instead of one copy plus symlinks')
    .option('-y, --yes', 'accept the defaults without asking')
    .option('--force', "with --yes, overwrite folders you edited or that skill-manager didn't install")
    .option('--dry-run', 'show what would happen without writing anything')
    .option('--refresh', 'download the registry index even if a fresh copy is cached')
    .action((source: string | undefined, opts) => addCommand(source, opts));

  program
    .command('list')
    .alias('ls')
    .description('list installed skills, or the skills available in the registry')
    .option('--installed', 'installed skills (the default)')
    .option('--available', 'skills in the registry')
    .addOption(scopeOption())
    .addOption(dirOption())
    .option('--json', 'print JSON')
    .option('--refresh', 'download the registry index even if a fresh copy is cached')
    .action((opts) => listCommand(opts));

  program
    .command('info')
    .description("show everything about a skill: description, instructions, versions, files and safety check")
    .argument('<name>', 'skill in your agent folders or the registry (press Tab to list them)')
    .option('--version <version>', 'show this registry version, e.g. 1.2.0 or ^1')
    .option('--registry', 'show the registry copy even when the skill is installed here')
    .addOption(scopeOption())
    .addOption(dirOption())
    .option('--json', 'print JSON')
    .option('--refresh', 'download the registry index even if a fresh copy is cached')
    .action((name: string, opts) => infoCommand(name, opts));

  program
    .command('update')
    .description('update installed skills to their newest version')
    .argument('[name]', 'skill to update (default: pick from the ones with updates)')
    .option('--all', 'update every skill that has an update')
    .addOption(scopeOption())
    .addOption(dirOption())
    .option('-y, --yes', "don't ask for confirmation")
    .option('--force', 'with --yes, overwrite your local edits')
    .option('--dry-run', 'show what would happen without writing anything')
    .option('--refresh', 'download the registry index even if a fresh copy is cached')
    .action((name: string | undefined, opts) => updateCommand(name, opts));

  program
    .command('upgrade')
    .description('upgrade skill-manager itself to the newest release')
    .option('--check', 'only report whether a newer release exists')
    .option('-y, --yes', "don't ask for confirmation")
    .action((opts) => upgradeCommand(opts));

  program
    .command('sync')
    .description('install exactly what the lockfile pins (e.g. after cloning a project)')
    .addOption(scopeOption())
    .addOption(dirOption())
    .option('-y, --yes', "don't ask for confirmation")
    .option('--force', 'with --yes, overwrite your local edits')
    .option('--dry-run', 'show what would happen without writing anything')
    .action((opts) => syncCommand(opts));

  program
    .command('remove')
    .alias('rm')
    .description('uninstall a skill')
    .argument('<name>', 'installed skill')
    .option('-a, --agent <id>', 'only remove it for this agent (repeatable)', collect)
    .addOption(scopeOption())
    .addOption(dirOption())
    .option('-y, --yes', "don't ask for confirmation")
    .option('--force', 'with --yes, delete folders that have local edits')
    .action((name: string, opts) => removeCommand(name, opts));

  program
    .command('init')
    .description('create a skill for your agents, or prepare an existing SKILL.md folder for export and publishing')
    .argument('[path]', 'create the skill in exactly this folder instead of asking where it goes')
    .option('--name <name>', 'skill name')
    .option('--description <text>', 'what the skill does and when to use it')
    .option('-a, --agent <id>', 'agent to create it for (repeatable); the others get a symlink to one copy', collect)
    .addOption(scopeOption())
    .option('--version <version>', 'starting version (default: 1.0.0)')
    .option('--generate <agent>', 'have this agent CLI write the instructions: claude-code, codex or gemini-cli')
    .option('--no-generate', "don't offer to write the instructions with an AI agent")
    .action((dir: string | undefined, opts) => initCommand(dir, opts));

  program
    .command('validate')
    .description('check a skill against the rules for exporting and publishing')
    .argument('[path]', 'skill folder (default: current folder)')
    .option('--json', 'print JSON')
    .option('--against <git-url>', 'also require a version newer than the "<name>@x.y.z" tags in this repo')
    .action((dir: string | undefined, opts) => validateCommand(dir, opts));

  program
    .command('export')
    .description('package skills as single .skillpkg files')
    .argument('[path]', 'a skill folder, or a folder of skills (default: pick from your agents\' skills)')
    .option('-a, --agent <id>', 'agents whose skills to look through (repeatable)', collect)
    .option('-s, --skill <name>', 'skill to export (repeatable)', collect)
    .option('--version <version>', "version to give a skill that has no skill.yaml yet")
    .option('-y, --yes', 'accept the defaults without asking')
    .option('-o, --out <file>', 'output file (default: <name>-<version>.skillpkg)')
    .option('--tag <tag>', 'record the release tag in the package')
    .option('--json', 'print JSON')
    .action((dir: string | undefined, opts) => exportCommand(dir, opts));

  program
    .command('publish')
    .description('open a pull request that adds the skill to the registry (the Athenaeum branch)')
    .argument('[path]', "skill folder (default: pick from your agents' skills)")
    .option('-a, --agent <id>', 'agents whose skills to look through (repeatable)', collect)
    .option('-s, --skill <name>', 'skill to publish', collect)
    .option('--version <version>', 'version to give a skill that has no skill.yaml yet')
    .addOption(new Option('--bump <part>', 'raise the version if it is already published').choices(['patch', 'minor', 'major']))
    .option('-y, --yes', "don't ask for confirmation")
    .option('--dry-run', 'commit locally but do not push')
    .action((dir: string | undefined, opts) => publishCommand(dir, opts));

  program
    .command('completion')
    .description('tab completion for bash, zsh or fish: prints the script, or installs it with --install')
    .argument('[shell]', 'bash, zsh or fish (default: your shell)')
    .option('--install', "add it to your shell's startup file")
    .action((shell: string | undefined, opts) => completionCommand(shell, opts));

  program
    .command('registry-index', { hidden: true })
    .description('CI: build registry.json from the skills folder and released packages')
    .requiredOption('--skills-dir <dir>')
    .requiredOption('--repo <owner/repo>')
    .requiredOption('--out <file>')
    .option('--previous <file>')
    .option('--package <file>', 'released .skillpkg (repeatable)', collect)
    .action((opts) => registryIndexCommand(opts));

  return program;
}

