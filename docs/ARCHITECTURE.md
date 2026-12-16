# Architecture

`skill-manager` is a Bun + TypeScript CLI compiled to plain Node JavaScript and published to npm as `athenaeum-cli`. Skills come from four kinds of source and all become the same `{ manifest, files }` value before the shared install step:
- the registry (the `Athenaeum` branch, served from GitHub Releases);
- any git repo;
- a local folder;
- a `.skillpkg` file.

## Branches

| Branch | Contents | Changes arrive by |
|---|---|---|
| `develop` | CLI source, docs, `ci.yml`, `release.yml` | normal development |
| `release/<version>` | a CLI release; pushing it publishes to npm | branched off `develop` |
| `master` | the latest released CLI | merged from `release/<version>` |
| `Athenaeum` | `skills/<name>/`, README, `CODEOWNERS`, `validate.yml`, `publish.yml` | pull requests only (protected) |

The CLI branches and `Athenaeum` are never merged into each other. Built files (`<name>-<version>.skillpkg` packages and `registry.json`) live on GitHub Releases, never in a branch.

## Agents

| Agent | Project folder | Global folder |
|---|---|---|
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| GitHub Copilot | `.github/skills/` | `~/.copilot/skills/` |
| Cursor, Gemini CLI, Codex, Zed | `.agents/skills/` (shared) | `~/.agents/skills/` |

All six read `SKILL.md` folders natively, so no format conversion is needed. By default (the symlink method), a skill is written once, to `.agents/skills/<name>/` when a chosen agent reads that folder. Claude Code's and Copilot's folders then get a symlink to it. A skill folder that's already inside the project is used in place, and the agents get symlinks. `--copy` writes a separate copy per folder. Claude Code 2.1 was checked to load skills through symlinks. Adding an agent means one entry in `src/core/agents/registry.ts`. The paths were checked against each agent's docs on 2026-12-04.

## Source map

```
packages/cli/src
├── index.ts               entry point: error handling and exit codes
├── cli.ts                 commands and flags
├── commands/              one file per command; shared.ts has the summary and confirmation
└── core/
    ├── source.ts          what `add <input>` refers to
    ├── fetchers.ts        registry / git / folder / package → { manifest, files }
    ├── install.ts         plans an install (conflicts, shared folders) and applies it
    ├── agents/registry.ts the agent adapters
    ├── manifest.ts        SKILL.md header and skill.yaml schemas
    ├── validate.ts        the rules for exporting and publishing
    ├── archive.ts         .skillpkg pack/unpack and its safety checks
    ├── lockfile.ts        .athenaeum/skills-lock.json
    ├── registry.ts        index download, cache and offline fallback
    ├── markdown.ts        renders a SKILL.md body in the terminal for `info`
    ├── completion.ts      Tab-completion scripts, candidates and setup
    ├── indexer.ts         registry.json builder used by CI
    ├── athenaeum.ts       publish: branch, commit, push
    ├── github.ts          GitHub CLI helpers
    ├── git.ts             git commands (shallow, sparse clones)
    ├── version.ts         version tags and picking
    ├── ui.ts              prompts and the no-terminal guard
    └── paths.ts, fsutil.ts, errors.ts
```

## Safety rules

- Installing never runs anything from a skill. The summary lists every folder written and flags bundled scripts.
- Package entries and skill files can't escape their folder: absolute paths, `..`, backslashes and symlinks are rejected. Packages are capped at 5000 files and 50 MB unpacked.
- Registry packages are checked against the sha256 in the index. Every package carries a `SHA256SUMS` file that is verified on install.
- skill-manager never overwrites a folder it didn't install, or one you edited, without asking. In scripts it also needs `--force`.
- Without a terminal, a missing answer stops with the flag to pass instead of hanging.

## Flows

### A. Overview
```
  ┌────────────┐                 ┌──────────────────┐               ┌──────────────────┐
  │   Author   │  publish → PR   │ Athenaeum branch │  merge → CI   │ GitHub Releases  │
  │ (any user) │ ──────────────► │ (you approve)    │ ────────────► │ .skillpkg, index │
  └─────┬──────┘                 └──────────────────┘               └────────┬─────────┘
        │ export                                                             │ HTTPS
        ▼                                                                    ▼
  ┌────────────┐                                                  ┌──────────────────────┐
  │ .skillpkg  │ ─── share the file directly ───────────────────► │ skill-manager CLI    │
  └────────────┘                                                  │ add · update · sync  │
  ┌────────────┐                                                  │ list · remove        │
  │ any git    │ ─── add <git-url> | owner/repo ────────────────► │                      │
  │ repo       │                                                  └──────────┬───────────┘
  └────────────┘                                                             │ adapters
                                                                             ▼
                                                        ┌────────────────────────────────┐
                                                        │ Target project                 │
                                                        │ .athenaeum/skills-lock.json       │
                                                        │ .claude/skills/<slug>/         │
                                                        │ .agents/skills/<slug>/         │
                                                        │ .github/skills/<slug>/         │
                                                        └────────────────────────────────┘
```

### B. `skill-manager add`
```
skill-manager add <input> [--version] [--scope] [--dir] [--agent …] [--yes] [--dry-run]
│
├─ 1. Work out what the input is (first match wins)
│     *.skillpkg  (path or URL)      → package file
│     ./  ../  /  ~                  → local skill folder
│     https://  ssh://  git@         → git repo  (#ref; --skill picks a folder)
│     owner/repo                     → github.com/owner/repo
│     anything else                  → registry name, any case  (Caveman → caveman)
│
├─ 2. Find versions
│     registry   registry.json (cached, refreshed over HTTPS) → released versions
│     git        git ls-remote --tags → <slug>@x.y.z or vx.y.z; none → HEAD only
│     file/dir   exactly one version
│
├─ 3. Ask only what the flags didn't answer
│     ◇ Version     default: newest stable        (skipped when there's only one)
│     ◇ Scope       project | global
│     ◇ Directory   default: current project root (project scope only)
│     ◇ Agents      pre-checked: agents detected in that directory
│     not in a terminal + an answer missing → exit and print the flags to pass
│
├─ 4. Download → { manifest, files }
│     registry   download <slug>-<ver>.skillpkg and check its sha256
│                (if the file is missing: sparse clone at the tag)
│     git        sparse clone at the ref
│     package    unzip; reject ../ paths, symlinks, oversized archives
│     checks     schema · minCliVersion · chosen agents listed in skill.yaml
│
├─ 5. Summary → ◇ Proceed?   (--yes skips the question, --dry-run stops here)
│     skill@version · source · every file that will be written · bundled scripts flagged
│     warns: external source · untracked folder in the way · same name, other source
│
├─ 6. Install: each agent's adapter copies into its skills folder (can't write outside it)
│
└─ 7. Record in .athenaeum/skills-lock.json: source · version/commit · sha256 · installs
```

### C. Publishing: from author to everyone
```
YOU / ANY AUTHOR                  GITHUB · Athenaeum                  EVERYONE
────────────────                  ──────────────────                  ────────
init ./my-skill
 └ new skill, or adopt a SKILL.md
validate ./my-skill
publish ./my-skill
 ├ validate (preflight)
 ├ version > latest? offer bump
 ├ refresh Athenaeum cache
 ├ branch publish/<slug>-<ver>-<id>
 ├ copy → skills/<slug>/, commit
 ├ push with gh: to the repo, or an automatic fork
 └ open PR ─────────────────────► PR (base: Athenaeum)
                                  ├ validate.yml (required check)
                                  │   schema · slug = folder = name
                                  │   version > latest tag
                                  │   safe paths · size cap
                                  ├ you review → merge
                                  └ publish.yml (one run at a time)
                                      tag <slug>@<ver> at the merge
                                      build .skillpkg (pinned CLI)
                                      release + asset (sha256)
                                      update registry.json ─────────► list --available
                                                                      add <slug>
                                                                      update
                                                                      sync

export ./my-skill
 └► my-skill-1.0.0.skillpkg ── shared directly, no registry ────────► add ./<file>.skillpkg
```

### D. Keeping installs current
```
update [<slug> | --all]
  lock entry ─► newer?  registry: index · git: remote HEAD commit
             ─► edited locally? (filesHash differs → ask) ─► reinstall ─► lock updated

sync [--scope global]
  lock entry ─► download that exact version/commit (the lock keeps package URL + sha256)
             ─► missing or changed on disk? (ask) ─► reinstall
             ─► file/folder sources: only if the file is still there with the same hash

remove <slug> [--agent a]
  install    ─► edited locally? (ask) ─► delete files ─► drop from lock
```

### E. Releasing and installing the tool
```
develop / master ── every PR/push ──► ci.yml   typecheck · test · build · run dist with node
 │
 └── push release/X.Y.Z ──► release.yml   test · build · npm publish (OIDC) · tag vX.Y.Z
                            │
                            ├──► npm: athenaeum-cli ──► npm i -g athenaeum-cli   → skill-manager
                            │                           npx athenaeum-cli add caveman
                            └──► same tag pinned by Athenaeum CI (CLI_REF) for validate + export

contributors   git clone … → bun install → cd packages/cli → bun run build → npm link
```
Skill updates never pass through this diagram: `Athenaeum` is never merged into the CLI branches, and new skills don't need a tool release.

### F. Example session
```
$ skill-manager add Caveman
┌  Athenaeum Skill Manager  v1.2.3
│
◇  Found caveman (registry · Athenaeum)
│  Teaches the agent to write extremely simple, blunt explanations.
│
◇  Version
│  1.2.0 (latest)
│
◇  Installation scope
│  Project
│
◇  Project directory
│  ~/code/my-app
│
◇  Which agents? (detected: Claude Code, Cursor)
│  Claude Code, Cursor
│
◇  Summary ─────────────────────────────────────────╮
│                                                   │
│  caveman@1.2.0  registry  checksum verified       │
│  + .claude/skills/caveman/  Claude Code           │
│  + .agents/skills/caveman/  Cursor                │
│  3 files, 4.1 KB                                  │
│                                                   │
├───────────────────────────────────────────────────╯
│
◇  Install?
│  Yes
│
└  Installed caveman@1.2.0 for 2 agents · .athenaeum/skills-lock.json updated
```
