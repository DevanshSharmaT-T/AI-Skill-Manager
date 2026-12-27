<p align="center"><img src="docs/images/Golden Athenaeum Skill Manager Banner.png" alt="Athenaeum Skill Manager" width="100%"></p>

<p align="center">
  <a href="https://www.npmjs.com/package/athenaeum-cli"><img src="https://img.shields.io/npm/v/athenaeum-cli?color=cb3837&label=npm" alt="npm version"></a>
  <a href="https://github.com/DevanshSharmaT-T/AI-Skill-Manager/actions/workflows/ci.yml"><img src="https://github.com/DevanshSharmaT-T/AI-Skill-Manager/actions/workflows/ci.yml/badge.svg?branch=master" alt="CI"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/node/v/athenaeum-cli" alt="Node.js version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/athenaeum-cli" alt="MIT license"></a>
</p>

Install, export and publish skills for AI coding agents: Claude Code, Cursor, GitHub Copilot, Gemini CLI, Codex and Zed.

A skill is a folder with a `SKILL.md` file (the open [Agent Skills](https://agentskills.io) format) plus any scripts or reference files it needs. `skill-manager` copies skills into the folders your agents read, keeps track of what it installed, and lets you share your own skills as a single file or through the official registry.

## Install

```sh
npm install -g athenaeum-cli   # the command is skill-manager
skill-manager --help
```

If npm's global folder isn't on your `PATH` yet, the install adds it to your shell's startup file (`~/.zshrc`, `~/.bashrc` or fish's `conf.d`). New terminals pick it up; in the terminal you installed from, run the `source` line it prints once. npm 12 only runs that step with `--allow-scripts=athenaeum-cli`. Set `SKILL_MANAGER_NO_PATH_SETUP=1` to skip it.

The install also sets up Tab completion for bash, zsh and fish: `skill-manager info <Tab>` lists the skills in your agent folders and in the registry. Set `SKILL_MANAGER_NO_COMPLETION=1` to skip it, or set it up later with `skill-manager completion --install`.

Or run it once without installing: `npx athenaeum-cli add <skill>`.

It needs Node.js 22.12 or newer. Installing from git repos and publishing also need `git`.

From source: see [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md).

## Quick start

```sh
skill-manager add                  # search and pick from the registry (asks project or global first)
skill-manager add caveman          # or name it directly
skill-manager list                 # what's installed here
skill-manager info caveman         # everything about a skill before you install it
skill-manager update               # newer versions of your skills
skill-manager upgrade              # newer version of skill-manager itself
skill-manager remove caveman
```

`add` asks only what you didn't pass as flags, and shows what it will do before it writes anything:

```text
$ skill-manager add caveman
┌   Athenaeum Skill Manager  v1.2.3
│
◇  Source: caveman from the registry (DevanshSharmaT-T/AI-Skill-Manager)
◇  Skill index loaded
◇  Downloaded caveman@1.2.0
●  Skill: caveman 1.2.0
│  Terse caveman voice: answer first, fluff gone, every technical fact kept.
◇  Installation scope
│  Project
◇  Project directory
│  ~/code/my-app
◇  Detected 2 of 6 supported agents in ~/code/my-app: Claude Code, Cursor
◇  Which agents do you want to install to?
│  Claude Code, Cursor
◇  Installation method
│  Symlink (Recommended)
◇  Installation Summary ──────────────────────────────────────────────────────────────╮
│                                                                                     │
│  caveman@1.2.0  registry (DevanshSharmaT-T/AI-Skill-Manager)  ✓ checksum verified   │
│                                                                                     │
│  + .agents/skills/caveman/  2 files, 7.5 KB                                         │
│      read by Cursor                                                                 │
│      symlink → Claude Code (.claude/skills/caveman/)                                │
│                                                                                     │
├─────────────────────────────────────────────────────────────────────────────────────╯
◇  Safety Check ──────────────────────────────────────╮
│                                                     │
│  caveman  ✓ Low risk                                │
│    Source   official registry · checksum verified   │
│    Scripts  none                                    │
│    Findings none                                    │
│                                                     │
│  A quick local scan, not a security audit.          │
│                                                     │
├─────────────────────────────────────────────────────╯
◇  Proceed with installation?
│  Yes
◇  Installation complete · recorded in .athenaeum/skills-lock.json
◇  Installed 1 skill ─────────────────────────────────────╮
│                                                         │
│  ✓ caveman (copied) → .agents/skills/caveman/  Cursor   │
│    ✓ symlinked → .claude/skills/caveman/  Claude Code   │
│                                                         │
├─────────────────────────────────────────────────────────╯
│  Tip: type /caveman in Claude Code.
└  Done! Review skills before use; they run with your agents' permissions.
```

## What you can add

| Input | Example |
|---|---|
| Registry skill (any capitalization, optional version) | `caveman`, `Caveman`, `caveman@1.2.0`, `caveman@^1` |
| GitHub repo | `owner/repo`, `owner/repo#v1.0.0` |
| Any git URL, or a GitHub folder link | `https://github.com/o/r`, `git@github.com:o/r.git`, `https://github.com/o/r/tree/main/skills/foo` |
| Local folder | `./my-skill`, `~/skills/collection` |
| Package file or URL | `./caveman-1.2.0.skillpkg`, `https://…/caveman-1.2.0.skillpkg` |

When a repo or folder holds several skills, you choose which ones (or pass `--skill <name>`, repeatable). Git repos with version tags (`v1.2.0`, or `<name>@1.2.0`) get a version picker. Without tags, the latest commit is installed.

## Where skills go

| Agent | Project folder | Global folder (`--scope global`) |
|---|---|---|
| Claude Code | `.claude/skills/<name>/` | `~/.claude/skills/<name>/` |
| GitHub Copilot | `.github/skills/<name>/` | `~/.copilot/skills/<name>/` |
| Cursor, Gemini CLI, Codex, Zed | `.agents/skills/<name>/` (one shared copy) | `~/.agents/skills/<name>/` |

Agents are detected from their files (`.claude/`, `.cursor/`, `.gemini/`, …) and pre-selected.

When you pick agents that use different folders, you choose an installation method:
- **Symlink (recommended):** one copy goes in `.agents/skills/<name>/`, and Claude Code and Copilot get a symlink to it.
- **Copy (`--copy`):** each agent folder gets its own copy.

A skill folder that's already inside your project is never copied; agents get a symlink to it.

Installing never runs anything from the skill. The installation summary shows every folder that will be written, and the safety check lists bundled scripts. It also flags risky patterns such as `curl | sh`, credential paths and prompt-injection wording; it's a quick local scan, not an audit. Folders that skill-manager didn't create, or that you edited, are never overwritten without asking.

## Lockfile and teams

Project installs are recorded in `.athenaeum/skills-lock.json`: source, exact version or commit, checksums and the agents each skill went to. Commit it. A teammate who clones the project runs:

```sh
skill-manager sync
```

That installs exactly the locked versions. Committing the installed folders themselves is optional. Global installs use `~/.config/skill-manager/global-lock.json`.

## Writing and sharing skills

```sh
skill-manager init        # asks name, description, scope and agents, then creates it where they read it
skill-manager export      # pick from the skills in your agents' folders → <name>-<version>.skillpkg
skill-manager publish     # pick one and open a pull request to the registry
```

Where `init` puts the skill depends on how many agents you pick:

| You pick | The skill goes to |
|---|---|
| One agent, e.g. Gemini CLI | that agent's folder: `.agents/skills/<name>/` |
| Several agents | one copy in `.agents/skills/<name>/` (Cursor, Gemini CLI, Codex and Zed read it directly), with symlinks from `.claude/skills/<name>` and `.github/skills/<name>`. Edit it once and every agent sees the change. `/<name>` works in each agent. |
| No agents | `.agents/skills/<name>/` only. `skill-manager add ./.agents/skills/<name> --agent claude-code` symlinks it into Claude Code later. |

`init <path>` creates the skill in exactly that folder instead. Run it on a folder that already has a `SKILL.md` to add the `skill.yaml` it needs.

If Claude Code (`claude`), Codex (`codex`) or Gemini CLI (`gemini`) is installed, `init` offers to have it write the instructions from the name and description. The agent runs once, without permission to edit files, and skill-manager writes its answer into `SKILL.md` for you to review. `--generate claude-code|codex|gemini-cli` picks one without asking; `--no-generate` skips the question.

`export` and `publish` without a path ask which agents to look in. They scan those agents' folders in this project and in your home folder. A path works too: one skill (`.claude/skills/foo`) or a folder of skills (`.claude/skills`). Skills you wrote by hand don't need a `skill.yaml` first: you're asked for a version and one is created.

`.athenaeum/` is skill-manager's folder in your project. It holds the lockfile, so commit it.

`SKILL.md` holds the name and description:

```markdown
---
name: my-skill
description: What it does and when the agent should use it.
---
# My Skill
Instructions…
```

`skill.yaml` holds packaging info:

```yaml
version: 0.1.0                # required, semver
displayName: My Skill
author: Your Name
license: MIT
agents: [claude-code, cursor] # default: all
tags: [writing]
assets: ["scripts/**"]        # default: every file in the folder
dependencies: { other-skill: ^1.0.0 }  # shown as a hint, not installed automatically
minCliVersion: 1.2.0
```

Rules: the folder name must equal `name` (lowercase letters, digits and hyphens, at most 64 characters). No symlinks, no paths outside the folder, and at most 10 MB.

A `.skillpkg` is a zip containing the skill files, a `manifest.json`, and a `SHA256SUMS` file that `add` checks before installing.

## The registry

The official registry is the [`Athenaeum`](https://github.com/DevanshSharmaT-T/AI-Skill-Manager/tree/Athenaeum) branch of this repo:

- **What's on it:** skills only. The branch is protected, so every change arrives as a reviewed pull request.
- **Publishing:** `skill-manager publish` opens that pull request, from a fork if you can't push to the repo. CI validates it. After it's merged, CI tags the version, attaches the `.skillpkg` to a GitHub Release and updates the `registry.json` index.
- **Installing:** `skill-manager add <name>` downloads the index and package over HTTPS. It needs no git and no GitHub login.

Publishing uses [GitHub CLI](https://cli.github.com). If `gh` isn't installed, `publish` offers to download the official release for your system (checked against its published checksums, no admin rights needed) into skill-manager's own folder; your `PATH` isn't changed. If you aren't logged in, it starts the browser login: copy the one-time code and confirm it on GitHub. Without a terminal, pass `--yes` to allow the download and set `GH_TOKEN` to log in. Set `SKILL_MANAGER_REGISTRY=owner/repo` to use another registry, for example a fork for testing.

## Commands

| Command | |
|---|---|
| `add [source]` | install; without a source, search and pick from the registry or type any source (`--version`, `--scope`, `--dir`, `--agent`, `--skill`, `--copy`, `--yes`, `--force`, `--dry-run`) |
| `list` / `ls` | installed skills; `--available` for the registry; `--json` |
| `info <name>` | a skill's description, instructions, versions, files and safety check; the installed copy if there is one, else the registry's (`--registry`, `--version`, `--json`) |
| `update [name]` | newer versions of installed skills; `--all` |
| `upgrade` | upgrade skill-manager itself (npm, bun or pnpm installs); `--check` only reports |
| `sync` | install exactly what the lockfile pins |
| `remove <name>` / `rm` | uninstall; `--agent` to remove from one agent only |
| `init [path]` | create a skill for your agents (`--agent`, `--scope`, `--generate`), or adopt a `SKILL.md` folder |
| `validate [path]` | check a skill; `--json` |
| `export [path]` | write `.skillpkg` files; picks from your agents' skills without a path (`--agent`, `--skill`, `--out`) |
| `publish [path]` | pull request to the registry; `--bump`, `--dry-run` |
| `completion [shell]` | print the Tab-completion script for bash, zsh or fish; `--install` adds it to your shell |

In scripts and CI, nothing is asked. A missing answer stops with the flag to pass, and `--yes` accepts the defaults. With `--yes`, overwriting edited or unknown folders also needs `--force`.

## Contributing

Bug reports, feature ideas and pull requests are welcome. Start with [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for setup and the branch and commit conventions, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the code fits together. Changes per release are in [CHANGELOG.md](CHANGELOG.md).

Questions go to [SUPPORT.md](SUPPORT.md); vulnerabilities are reported privately as described in [SECURITY.md](SECURITY.md). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © 2026 Devansh Sharma and the Athenaeum Skill Manager contributors.

Skills in the registry belong to their authors. Each one states its own license in its `skill.yaml`.
