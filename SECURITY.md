# Security Policy

## Supported versions

Security fixes go into the latest minor release of `athenaeum-cli`. Upgrade with `skill-manager upgrade` or `npm install -g athenaeum-cli@latest`.

| Version | Supported |
|---|---|
| 1.2.x | Yes |
| < 1.2 | No |

## Reporting a vulnerability

**Don't open a public issue.** Report it privately through GitHub: on this repository, open **Security → Report a vulnerability** ([direct link](https://github.com/DevanshSharmaT-T/AI-Skill-Manager/security/advisories/new)).

Please include:

- the `skill-manager --version` output, your OS and Node.js version;
- what an attacker can do, and what they need first (for example, a malicious skill the victim installs);
- steps or a minimal skill, repo or `.skillpkg` that reproduces it.

Response targets:

| Step | Target |
|---|---|
| Acknowledgement | 3 working days |
| First assessment | 7 working days |
| Fix or mitigation plan for a confirmed issue | 30 days |

Once a fix is released, the advisory is published with credit to you, unless you ask to stay anonymous.

## Scope

In scope:

- the `skill-manager` CLI (`packages/cli`), for example path traversal or symlink escapes while installing, checksum bypasses for `.skillpkg` files or registry downloads, writes outside the chosen agent folders, or command injection;
- the release and registry workflows in `.github/workflows/` on `master` and `Athenaeum`, for example a pull request that can run code with write access or publish a skill without review.

Out of scope:

- the content of skills in the registry. Each skill belongs to its author; report a harmful skill with the **Problem with a registry skill** issue form, or privately as above if it is malicious;
- findings the safety check misses. It is a quick local scan and makes no guarantee; see below.

## What the CLI does and doesn't promise

Skills are instructions and scripts that your agents run with your permissions. `skill-manager`:

- never runs anything from a skill while installing it;
- verifies checksums for registry downloads and `.skillpkg` files;
- refuses symlinks, paths outside the skill folder and skills over 10 MB;
- never overwrites folders it didn't create, or that you edited, without asking;
- shows every folder it will write and a safety check before installing.

The safety check flags risky patterns such as `curl | sh`, credential paths and prompt-injection wording. It is not a security audit. Read a skill before you use it.
