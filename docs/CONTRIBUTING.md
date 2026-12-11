# Contributing

## How the repo is organized

This repo has two branches that are never merged into each other:

| Branch | Holds | Protected |
|---|---|---|
| `main` | the `skill-manager` CLI (`packages/cli`), docs, CI and release workflows | no |
| `Athenaeum` | only skills (`skills/<name>/`), its README, and the workflows that check and release them | yes |

A new skill or skill version reaches users without any change to `main` and without a new CLI release, because the CLI downloads the registry index each time it runs.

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

## Releasing the CLI

1. Bump `version` in `packages/cli/package.json`.
2. Commit, then tag and push: `git tag v0.2.0 && git push origin main v0.2.0`.
3. `release.yml` runs the tests and publishes `athenaeum-cli` to npm.

The first release has to be published by hand. This also claims the npm name.

```sh
npm login
cd packages/cli && bun run build && npm publish --access public
```

Then on npmjs.com, open `athenaeum-cli` → Settings → Trusted publishing, and add GitHub Actions with repository `DevanshSharmaT-T/AI-Skill-Manager` and workflow `release.yml`. After that, releases need no npm token.

## One-time setup of the Athenaeum branch

1. **Create the branch with its own history,** before turning protection on. The prepared files are in the `.worktrees/athenaeum` folder if you used the setup in this repo. Otherwise:
   ```sh
   git switch --orphan Athenaeum
   # add README.md, .github/workflows/validate.yml, .github/workflows/publish.yml
   git add . && git commit -m "Start the Athenaeum skills registry"
   git push -u origin Athenaeum
   ```
   Both workflows use the CLI at the tag in `CLI_REF` (e.g. `v0.1.0`), so release the CLI first.
2. **Protect it:** Settings → Rules → Rulesets → New branch ruleset, targeting `Athenaeum`:
   - Require a pull request before merging, with **0** required approvals. GitHub never lets you approve your own pull request. Merging already needs write access, which only you have.
   - Require status checks to pass: add `validate`, and tick "Require branches to be up to date before merging".
   - Block force pushes, and restrict deletions.
   - Leave the bypass list empty.
3. Install [GitHub CLI](https://cli.github.com) and run `gh auth login`. `skill-manager publish` needs it to push the branch and open the pull request.
4. **Later, if you add collaborators** with write access, add a `CODEOWNERS` file containing `* @DevanshSharmaT-T`. Then require 1 approval and add yourself as a "pull requests only" bypass.

## How the registry CI works

**`validate.yml`** runs on every pull request into `Athenaeum`:

- It uses `pull_request_target`, so the copy of the workflow already on `Athenaeum` judges the PR. A PR can't edit its own check.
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
