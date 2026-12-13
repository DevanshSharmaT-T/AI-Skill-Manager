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

## Releasing the CLI

1. Branch off `develop`: `git switch -c release/1.2.0 develop`.
2. Set `version` in `packages/cli/package.json` to the same version, run `bun install` to update `bun.lock`, and commit.
3. Push the branch: `git push -u origin release/1.2.0`. `release.yml` checks that the branch name and `package.json` agree, runs the type checks, tests and build, publishes `athenaeum-cli` to npm, then tags the commit `v1.2.0`. If that version is already on npm, it does nothing.
4. Merge the release branch into `master` and back into `develop`.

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
   # add README.md, .github/CODEOWNERS, .github/workflows/validate.yml, .github/workflows/publish.yml
   git add . && git commit -m "Start the Athenaeum skills registry"
   git push -u origin Athenaeum
   ```
   Both workflows use the CLI at the tag in `CLI_REF` (currently `v1.0.0`), so that tag must exist first. The repo's commit IDs are SHA-256, which `actions/checkout` can't fetch, so the workflows check out with plain `git`.
2. **Protect it:** Settings → Rules → Rulesets → New branch ruleset, targeting `Athenaeum`:
   - Require a pull request before merging, with **0** required approvals. GitHub never lets you approve your own pull request. Merging already needs write access, which only you have.
   - Require status checks to pass: add `validate`, and tick "Require branches to be up to date before merging".
   - Block force pushes, and restrict deletions.
   - Leave the bypass list empty.
3. `skill-manager publish` needs [GitHub CLI](https://cli.github.com) to push the branch and open the pull request. It downloads `gh` and runs the browser login itself when they're missing.
4. **Later, if you add collaborators** with write access, add a `CODEOWNERS` file containing `* @DevanshSharmaT-T`. Then require 1 approval and add yourself as a "pull requests only" bypass.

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
