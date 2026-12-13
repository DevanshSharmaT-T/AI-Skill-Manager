# Athenaeum

The skill registry for [skill-manager](https://github.com/DevanshSharmaT-T/AI-Skill-Manager). This branch holds only skills: each folder in `skills/` is one skill.

## Install a skill

```sh
npm install -g athenaeum-cli
skill-manager list --available
skill-manager add <name>
```

## Contribute a skill

```sh
skill-manager init ./my-skill       # creates SKILL.md and skill.yaml
skill-manager validate ./my-skill
skill-manager publish ./my-skill    # opens a pull request into this branch
```

Every change arrives as a pull request, and only the maintainer can merge. After a merge, CI does three things:
- tags the version as `<name>@<version>`;
- attaches `<name>-<version>.skillpkg` to a GitHub Release;
- updates `registry.json`.

That's when the version appears in `skill-manager list --available`.

## Rules

The `validate` check enforces these on every pull request:

- One folder per skill: `skills/<name>/` containing `SKILL.md` and `skill.yaml`.
- The folder name must equal the `name` in `SKILL.md`. Names use lowercase letters, digits and hyphens, at most 64 characters.
- `version` in `skill.yaml` is semver and must be higher than the skill's latest release. Every change to a skill needs a new version.
- No symlinks, no paths outside the skill folder, and at most 10 MB per skill.

