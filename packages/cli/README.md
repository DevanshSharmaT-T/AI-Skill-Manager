<p align="center"><img src="https://raw.githubusercontent.com/DevanshSharmaT-T/AI-Skill-Manager/master/docs/images/Cover.png" alt="Athenaeum Skill Manager" width="100%"></p>

# athenaeum-cli

[![npm](https://img.shields.io/npm/v/athenaeum-cli?color=cb3837&label=npm)](https://www.npmjs.com/package/athenaeum-cli)
[![node](https://img.shields.io/node/v/athenaeum-cli)](https://nodejs.org)
[![license](https://img.shields.io/npm/l/athenaeum-cli)](https://github.com/DevanshSharmaT-T/AI-Skill-Manager/blob/master/LICENSE)

**`skill-manager` is a package manager for AI agent skills.** Install, write, share and publish `SKILL.md` skills for **Claude Code, Cursor, GitHub Copilot, Gemini CLI, Codex and Zed** from one command.

A skill is a folder with a `SKILL.md` file (the open [Agent Skills](https://agentskills.io) format) that teaches an agent how to do one job: write commit messages, review a PR, follow your team's style. `skill-manager` puts skills where each agent reads them, records them in a lockfile your team can share, and keeps them up to date.

![skill-manager add installs a skill for Claude Code and Cursor](https://raw.githubusercontent.com/DevanshSharmaT-T/AI-Skill-Manager/master/docs/images/add.svg)

## Install

```sh
npm install -g athenaeum-cli --allow-scripts=athenaeum-cli
skill-manager --help
```

The package is `athenaeum-cli`; the command is `skill-manager`. It needs Node.js 22.12 or newer.

If npm's global folder isn't on your `PATH`, the install adds it to your shell's startup file (`~/.zshrc`, `~/.bashrc` or fish's `conf.d`), so new terminals find `skill-manager` straight away. npm 12 only runs that step with `--allow-scripts=athenaeum-cli`. Set `SKILL_MANAGER_NO_PATH_SETUP=1` to skip it.

It also sets up Tab completion for bash, zsh and fish, so `skill-manager info <Tab>` lists your skills and the registry's. Set `SKILL_MANAGER_NO_COMPLETION=1` to skip it, or run `skill-manager completion --install` later.

Try it without installing: `npx athenaeum-cli add <skill>`.

## Quick start

```sh
skill-manager add                    # pick a skill from the registry
skill-manager add caveman            # or install one by name
skill-manager add owner/repo         # any GitHub repo with skills in it
skill-manager list                   # what's installed, and where
skill-manager info caveman           # read a skill before you install it
skill-manager update --all           # newer versions of everything
skill-manager init                   # write your own skill
```

## Why skill-manager

- **One copy, every agent.** Agents are detected from their folders and pre-selected. A skill goes in `.agents/skills/<name>/`, and Claude Code and Copilot get a symlink to it. Edit it once and every agent sees the change.
- **Install from anywhere:** the Athenaeum registry by name, any GitHub repo (`owner/repo`), any git URL or GitHub folder link, a local folder, or a `.skillpkg` file.
- **Safe by default.** Installing never runs anything from a skill. Before anything is written you see every folder that changes, plus a scan for bundled scripts, `curl | sh`, credential paths and prompt-injection wording. Folders you edited are never overwritten without asking.
- **Reproducible for teams.** `.athenaeum/skills-lock.json` pins each skill's source, version and checksums. A teammate runs `skill-manager sync` and gets exactly the same skills.
- **Works in scripts and CI.** Nothing is asked without a terminal: a missing answer stops with the flag to pass, and `--yes`, `--dry-run` and `--json` work where they make sense.

## Write a skill with AI

`init` asks for a name and a description, creates the skill where your agents read it, and can have **Claude Code, Codex or Gemini CLI** write the instructions for you. The agent runs once and can't edit files; skill-manager writes its answer into `SKILL.md` for you to review.

![skill-manager init has Claude Code write a new skill](https://raw.githubusercontent.com/DevanshSharmaT-T/AI-Skill-Manager/master/docs/images/init.svg)

Pick the agent with `--generate claude-code|codex|gemini-cli`, or skip the step with `--no-generate`. Then check it with `skill-manager validate`.

## Share and publish

- **As a file:** `skill-manager export` packs a skill into `<name>-<version>.skillpkg`, with SHA-256 checksums. Anyone installs it with `skill-manager add ./<file>.skillpkg`.
- **In the registry:** `skill-manager publish` opens a pull request to [Athenaeum](https://github.com/DevanshSharmaT-T/AI-Skill-Manager/tree/Athenaeum), the official registry. CI checks it, and once it's merged everyone can `skill-manager add <name>`.

Publishing uses GitHub CLI. If `gh` is missing, `publish` downloads the official release for your system (checked against its published checksums, no admin rights) and starts the browser login for you.

![skill-manager publish sets up GitHub CLI and opens a pull request](https://raw.githubusercontent.com/DevanshSharmaT-T/AI-Skill-Manager/master/docs/images/publish.svg)

## Supported agents

| Agent | Project folder | Global folder |
|---|---|---|
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| GitHub Copilot | `.github/skills/` | `~/.copilot/skills/` |
| Cursor, Gemini CLI, Codex, Zed | `.agents/skills/` | `~/.agents/skills/` |

Install for one project (the default) or for every project with `--scope global`.

## Commands

| Command | What it does |
|---|---|
| `add [source]` | install skills; without a source, search and pick from the registry |
| `list` | installed skills; `--available` lists the registry |
| `info <name>` | a skill's description, instructions, versions, files and safety check |
| `update [name]` | install newer versions; `--all` for every skill |
| `sync` | install exactly what the lockfile pins |
| `remove <name>` | uninstall a skill |
| `init [path]` | create a skill, optionally written by an AI agent |
| `validate [path]` | check a skill against the format rules |
| `export [path]` | package a skill as a `.skillpkg` file |
| `publish [path]` | open a pull request to the registry |
| `upgrade` | upgrade skill-manager itself |
| `completion [shell]` | Tab completion for bash, zsh or fish; `--install` sets it up |

Run `skill-manager <command> --help` for every flag.

## Links

- [Full documentation](https://github.com/DevanshSharmaT-T/AI-Skill-Manager#readme)
- [Browse and contribute skills](https://github.com/DevanshSharmaT-T/AI-Skill-Manager/tree/Athenaeum)
- [Releases and standalone binaries](https://github.com/DevanshSharmaT-T/AI-Skill-Manager/releases) (no Node.js needed)
- [Report an issue](https://github.com/DevanshSharmaT-T/AI-Skill-Manager/issues)

MIT © 2026 Devansh Sharma and the Athenaeum Skill Manager contributors.
