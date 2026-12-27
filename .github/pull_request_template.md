<!--
Publishing a skill? `skill-manager publish` opens that pull request for you, with its own description.
This template is for changes to the CLI, docs and workflows. Target the `develop` branch.
-->

## What and why

<!-- What this changes and why. Link the issue it closes, e.g. "Closes #12". -->

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Breaking change (a command, flag, file format or lockfile changes behavior)
- [ ] Docs
- [ ] CI or release workflows

## How it was tested

<!-- Commands you ran and what you checked. Paste terminal output for user-facing changes. -->

## Checklist

- [ ] `bun run typecheck`, `bun run test` and `bun run build` pass.
- [ ] `packages/cli/src` uses no `Bun.*` APIs (the CLI ships to plain Node).
- [ ] New behavior has tests in `packages/cli/test`.
- [ ] The README, `packages/cli/README.md` and `docs/` match the change.
- [ ] `CHANGELOG.md` has an entry under **Unreleased**.
- [ ] Commits follow `Category: Subject`, e.g. `Fix: sync keeps symlinks`.
