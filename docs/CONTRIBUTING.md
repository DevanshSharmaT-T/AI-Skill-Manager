# Contributing

## How the repo is organized

The CLI and the skills live on separate branches that are never merged into each other:

| Branch | Holds | Protected |
|---|---|---|
| `develop` | day-to-day work on the `skill-manager` CLI (`packages/cli`), docs, CI and release workflows | no |
| `release/<version>` | a CLI release being prepared; pushing it publishes to npm | no |
| `master` | the latest released CLI | no |
| `Athenaeum` | only skills (`skills/<name>/`), its README, and the workflows that check and release them | yes |

A new skill or skill version reaches users without any change to the CLI branches and without a new CLI release, because the CLI downloads the registry index each time it runs.

## Working on the CLI

You need [Bun](https://bun.sh) 1.4+, Node.js 22.12+ and git.

```sh
git clone https://github.com/DevanshSharmaT-T/AI-Skill-Manager.git
cd AI-Skill-Manager
bun install
bun run test         # unit and integration tests
bun run typecheck
bun run build        # → packages/cli/dist/index.js, runs on plain Node
cd packages/cli && npm link   # puts `skill-manager` on your PATH
```

While developing, run the source directly: `bun run --cwd packages/cli dev -- add ./some-skill`.

The published CLI runs on plain Node, not Bun, so `packages/cli/src` must not use `Bun.*` APIs (tests may). CI checks for this and runs the built file with Node.

## Sending a change

By taking part you agree to follow the [Code of Conduct](../CODE_OF_CONDUCT.md). Security problems go through [SECURITY.md](../SECURITY.md), not a pull request.

1. For anything bigger than a small fix, open an issue first so the design can be agreed before you write code.
2. Fork the repo and branch off `develop`: `git switch -c fix/sync-symlinks develop`.
3. Keep each commit to one change, with a `Category: Subject` message:

   | Category | For |
   |---|---|
   | `New:` | a feature or file |
   | `Fix:` | a bug fix |
   | `Update:` | a change to existing behavior, a dependency or a version |
   | `Docs:` | documentation only |
   | `Test:` | tests only |
   | `Security:` | a security fix |

   The subject says what changed from the user's side, for example `Fix: info shows installed skills when the registry is unreachable`.
4. Add tests in `packages/cli/test` for new behavior, update the README and `docs/` if the change is visible to users, and add a line under **Unreleased** in [CHANGELOG.md](../CHANGELOG.md).
5. Open a pull request into `develop` and fill in the template. CI must pass, and a code owner reviews it.

## Releasing the CLI

1. **A new minor version** (1.3.0): branch off `develop` with `git switch -c release/1.3.0 develop`. **A patch** (1.3.1): reuse that branch. A release branch serves its whole minor line.
2. Set `version` in `packages/cli/package.json`, run `bun install` to update `bun.lock`, and commit.
3. Push the branch: `git push -u origin release/1.3.0`. `release.yml` checks that `package.json` is in the branch's minor line, runs the type checks, tests and build, publishes `athenaeum-cli` to npm, then tags the commit `v<version>`. If that version is already on npm, it does nothing.
4. Merge the release branch into `master` with a pull request, and back into `develop`.

npm accepts these releases through trusted publishing: on npmjs.com, `athenaeum-cli` → Settings → Trusted publishing lists repository `DevanshSharmaT-T/AI-Skill-Manager`, workflow `release.yml`, with direct `npm publish` allowed. No npm token is stored anywhere.

## One-time setup of the Athenaeum branch

1. **Create the branch with its own history,** before turning protection on. The prepared files are in the `.worktrees/athenaeum` folder if you used the setup in this repo. Otherwise:
   ```sh
   git switch --orphan Athenaeum
   # add README.md, .github/CODEOWNERS, .github/workflows/validate.yml, .github/workflows/publish.yml
   git add . && git commit -m "Start the Athenaeum skills registry"
   git push -u origin Athenaeum
   ```
   Both workflows use the CLI at the tag in `CLI_REF` (currently `v1.0.0`), so that tag must exist first. The repo's commit IDs are SHA-256, which `actions/checkout` can't fetch, so the workflows check out with plain `git`.
2. **Protect it:** Settings → Rules → Rulesets → New branch ruleset, targeting `Athenaeum`:
   - Require a pull request before merging, with **1** approval, **Require review from Code Owners**, **Dismiss stale approvals** and **Require approval of the most recent reviewable push**. `.github/CODEOWNERS` on `Athenaeum` lists who can approve.
   - Require status checks to pass: add `validate`, and tick "Require branches to be up to date before merging".
   - Block force pushes, and restrict deletions.
   - Bypass list: **Repository admin**, mode **For pull requests only**. GitHub never lets you approve your own pull request, so this is how the maintainer merges their own.
3. `skill-manager publish` needs [GitHub CLI](https://cli.github.com) to push the branch and open the pull request. It downloads `gh` and runs the browser login itself when they're missing.
4. **To let more people merge,** add them as collaborators and to `.github/CODEOWNERS` on `Athenaeum`.

## How the registry CI works

**`validate.yml`** runs on every pull request into `Athenaeum`:

- It uses `pull_request`, with a read-only token and no secrets. GitHub blocks `pull_request_target` on public repos by default, and the check needs no write access.
- A PR runs its own copy of the workflow, so a PR that changes `.github/` could change its own check. The required code-owner review catches that, and the check warns about such PRs.
- The PR's files are checked out as data and validated with the pinned CLI. Nothing from the PR is executed.
- Each changed skill must pass `skill-manager validate`, and its version must be higher than its latest `<name>@x.y.z` tag.

**`publish.yml`** runs after each merge, one run at a time:

1. For every skill whose version has no tag yet, it validates the skill, exports a `.skillpkg`, and creates the release `<name>@<version>` with the package attached.
2. If a released version's files no longer match the branch, the run fails. This happens when someone changed a skill without bumping its version.
3. Finally it updates `registry.json`, which is attached to the always-updated `registry` release.

Nothing is ever committed back to `Athenaeum`. To change the CLI version CI uses, edit `CLI_REF` in both workflows through a pull request.

## Testing publishing safely

Point the CLI at a throwaway public repo that has an `Athenaeum` branch:

```sh
SKILL_MANAGER_REGISTRY=you/skills-test skill-manager publish ./my-skill --dry-run
SKILL_MANAGER_REGISTRY=you/skills-test skill-manager publish ./my-skill
SKILL_MANAGER_REGISTRY=you/skills-test skill-manager add my-skill
```
