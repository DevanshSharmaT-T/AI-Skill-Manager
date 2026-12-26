# Changelog

All notable changes to `skill-manager` (npm package [`athenaeum-cli`](https://www.npmjs.com/package/athenaeum-cli)) are listed here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Skills in the [Athenaeum registry](https://github.com/DevanshSharmaT-T/AI-Skill-Manager/tree/Athenaeum) have their own versions and releases (`<name>@<version>`) and are not listed here.

## [Unreleased]

### Added

- Community files: Code of Conduct, security policy, support guide, issue forms and a pull request template.
- Athenaeum banner and social preview image.

### Changed

- The README's install command uses npm without `sudo`.

## [1.2.3] - 2026-12-16

### Added

- `info <name>` shows a skill's description, instructions, versions, tags, agents, requirements and files, runs the safety check, and ends with the command that installs it.
- `info` reads the copy installed in your agent folders first; `--registry` and `--version` show a registry copy instead, and `--json` prints it for scripts.
- `info` suggests the skill a typo meant.
- Tab completion for bash, zsh and fish: commands, options, skill names for `add`, `remove`, `update` and `info`, and values for `--agent` and `--scope`.
- `completion [shell]` prints the completion script; `completion --install` adds it to your shell's startup file.
- A global npm install sets up Tab completion. Set `SKILL_MANAGER_NO_COMPLETION=1` to skip it.
- Terminal Markdown rendering for skill instructions: headings, paragraphs, lists, quotes, rules, fenced code blocks, aligned tables and inline styles, with word wrap that keeps colours.

### Changed

- `info` shows install folders relative to the project and skips a first heading that repeats the title.

### Fixed

- `info` shows installed skills when the registry is unreachable.

## [1.2.2] - 2026-12-14

### Added

- Type to search the registry list in `add`.

## [1.2.1] - 2026-12-13

### Changed

- A release branch (`release/<major>.<minor>`) publishes every patch of its minor version.
- npm description, keywords and links.

## [1.2.0] - 2026-12-13

### Added

- `init` can have Claude Code, Codex or Gemini CLI write the skill's instructions (`--generate`, `--no-generate`).
- `publish` downloads GitHub CLI, checked against its published checksums, and starts the browser login when needed.
- A global npm install puts `skill-manager` on your `PATH`. Set `SKILL_MANAGER_NO_PATH_SETUP=1` to skip it.
- `CODEOWNERS` for pull request reviews.

### Fixed

- Each `publish` pushes its own branch.
- `publish` checks for GitHub CLI before it starts.
- CI runs on `master`.
- The registry's `validate` check runs on pull requests into the `Athenaeum` branch.

## [1.0.1] - 2026-12-10

First release on npm.

### Fixed

- npm 12 dropped the `skill-manager` command from the published package.

## [1.0.0] - 2026-12-07

Tagged but not published to npm; 1.0.1 is the first npm release.

### Added

- Commands: `add`, `list`, `update`, `sync`, `remove`, `init`, `validate`, `export`, `publish` and `upgrade`.
- Installs for Claude Code, GitHub Copilot, Cursor, Gemini CLI, Codex and Zed, as symlinks to one shared copy or as separate copies.
- Sources: the registry, GitHub repos, git URLs, GitHub folder links, local folders and `.skillpkg` files.
- `.athenaeum/skills-lock.json` records each project install (source, version or commit, checksums, agents) so `sync` can reproduce it.
- `.skillpkg` packages with a `manifest.json` and `SHA256SUMS`, checked before install.
- Local safety check that lists bundled scripts and flags risky patterns before install.
- The `Athenaeum` registry branch, with CI that validates pull requests, releases each skill version and updates `registry.json`.
- CI and npm release workflows using trusted publishing.

[Unreleased]: https://github.com/DevanshSharmaT-T/AI-Skill-Manager/compare/v1.2.3...HEAD
[1.2.3]: https://github.com/DevanshSharmaT-T/AI-Skill-Manager/compare/v1.2.2...v1.2.3
[1.2.2]: https://github.com/DevanshSharmaT-T/AI-Skill-Manager/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/DevanshSharmaT-T/AI-Skill-Manager/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/DevanshSharmaT-T/AI-Skill-Manager/compare/release/1.0.1...v1.2.0
[1.0.1]: https://github.com/DevanshSharmaT-T/AI-Skill-Manager/compare/v1.0.0...release/1.0.1
[1.0.0]: https://github.com/DevanshSharmaT-T/AI-Skill-Manager/releases/tag/v1.0.0
