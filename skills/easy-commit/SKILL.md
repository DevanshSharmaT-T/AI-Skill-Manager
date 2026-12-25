---
name: easy-commit
description: This is a easy commit skill, the skill triggers when a user ask for the commiting code to git or any other version control system. Skill first ask user to give Agent a `config` for the commit `author` and `credentials`. Then the skill ask for the `time` (Sets GIT_AUTHOR_DATE and GIT_COMMITTER_DATE. GitHub and `git log` both show the chosen time, and history sorts correctly). Then Skill ask user to have a `co-author` it can be the Agent itself or Another user. Then finally skill commits the code block in the same manner as the user did past commits.
---

# Easy Commit

Commit the user's work with the identity, time and co-author they choose, in
the same style as their past commits. Ask the three questions in order (author
and credentials, time, co-author), then commit. Use the agent's question tool
if it has one; otherwise ask in chat and wait for the answer. Never commit
before all three are answered.

## When to use this skill

- The user asks to commit code: "commit this", "make a commit", "commit my
  changes", "check this in".
- The repository uses git or another version control system (Mercurial,
  Subversion, Fossil, ...). The steps are written for git; see
  [Other version control systems](#other-version-control-systems).

Do not use it to push, open pull requests, rewrite history (amend, rebase,
reset) or change commits that already exist, unless the user asks for that
too.

## Step 0: Read the repository first

Before asking anything, learn what is being committed and how the user
commits, so the questions can offer sensible defaults.

```bash
git status --short
git branch --show-current
git diff --stat; git diff --cached --stat
git config user.name; git config user.email
git log -15 --format='%h %an <%ae> | %ad | %G? | %s' --date=iso-strict
git log -5 --format='--- %h%n%B'   # full messages: bodies, trailers
```

Note from the history:

- **Message format**: prefix style (`Fix: ...`, `feat(scope): ...`, plain
  sentence), tense and capitalisation, subject length, whether there is a body.
- **Trailers**: `Co-Authored-By:`, `Signed-off-by:` (then commit with `-s`),
  issue references.
- **Signing**: `%G?` shows `G`, `U`, `E` or similar on signed commits and `N`
  on unsigned ones. If past commits are signed, sign this one too (`-S`).
- **Size and branch**: whether the user makes small, focused commits, and which
  branch they commit to (for example `develop`, never `main`).

If there are no past commits, use a short imperative subject and ask about
anything else.

## Step 1: Ask for the author config and credentials

Ask who the commit is by and how it should be authenticated. Offer the
current `user.name` / `user.email` as the default.

- **Author**: name and email, for example `Jane Doe <jane@example.com>`.
- **Credentials**: the identity used to sign, if any: an existing GPG key ID,
  an SSH signing key, or "no signing". Point out what past commits used.

Never ask the user to paste passwords, tokens or private keys into the chat.
Credentials mean a key or identity that is already set up on the machine
(GPG keyring, SSH agent, credential helper). If none is set up, tell the user
how to set it up themselves, or commit unsigned if they agree.

Apply the author to this commit only. Do not change global or repository
config unless the user asks:

```bash
export GIT_AUTHOR_NAME='Jane Doe' GIT_AUTHOR_EMAIL='jane@example.com'
export GIT_COMMITTER_NAME='Jane Doe' GIT_COMMITTER_EMAIL='jane@example.com'
# Signing, only if chosen:
#   GPG:  git commit -S<keyid> ...
#   SSH:  git -c gpg.format=ssh -c user.signingkey=~/.ssh/id_ed25519.pub commit -S ...
```

## Step 2: Ask for the time

Ask when the commit should be dated: **now** (the default), or a specific date
and time. The answer sets both `GIT_AUTHOR_DATE` and `GIT_COMMITTER_DATE`, so
GitHub and `git log` both show the chosen time and history sorts correctly.

- Turn the answer into ISO 8601 with a UTC offset, for example
  `2026-12-25T14:30:00+05:30`. Use the user's local offset (`date +%z`) unless
  they give another one.
- Relative answers ("yesterday 6 pm", "2 hours ago"): work out the exact time
  and read it back to the user before committing.
- Check it against the parent commit:
  `git log -1 --format=%cI`. If the chosen time is earlier than the parent's,
  the history no longer sorts in order. Warn the user and ask them to confirm
  or pick another time. Also warn about times in the future.

```bash
export GIT_AUTHOR_DATE='2026-12-25T14:30:00+05:30'
export GIT_COMMITTER_DATE="$GIT_AUTHOR_DATE"
```

For "now", leave both variables unset.

## Step 3: Ask for a co-author

Ask whether the commit should have a co-author:

- **None**.
- **The agent itself**: use the attribution line the agent is given (for
  Claude Code, the `Co-Authored-By` line in its instructions), or otherwise
  its model name with a no-reply address, for example
  `Co-Authored-By: Claude <noreply@anthropic.com>`.
- **Another user**: ask for their name and the email their account uses
  (GitHub links the co-author by that email, including
  `ID+username@users.noreply.github.com`).

Several co-authors are allowed, one trailer line each. If the user's rules say
never to add a co-author line, follow those and skip the trailer.

```
Co-Authored-By: Name <email@example.com>
```

## Step 4: Commit the way the user does

1. **Stage only the work being committed.** Add files by name. Leave out
   unrelated changes, untracked tool files, secrets (`.env`, keys, tokens) and
   build output. If the changes are really several commits in the user's
   usual style, propose splitting them.
2. **Check the branch** right before committing (`git branch --show-current`)
   and use the branch the user usually commits to. If that is not the current
   one, ask before switching.
3. **Write the message** in the format found in Step 0: same prefix, tense,
   length and body habits. Put a blank line before the trailers, then the
   co-author lines, then any `Signed-off-by` line git adds with `-s`.
4. **Show the plan** (files, message, author, date, co-author, signing) and
   commit once the user agrees. Pass the message through a file or a heredoc so
   the trailers keep their lines:

   ```bash
   git add path/to/file1 path/to/file2
   GIT_AUTHOR_NAME='Jane Doe' GIT_AUTHOR_EMAIL='jane@example.com' \
   GIT_COMMITTER_NAME='Jane Doe' GIT_COMMITTER_EMAIL='jane@example.com' \
   GIT_AUTHOR_DATE='2026-12-25T14:30:00+05:30' \
   GIT_COMMITTER_DATE='2026-12-25T14:30:00+05:30' \
   git commit -F - <<'EOF'
   Fix: Load the cutout on newer shells

   Co-Authored-By: Name <email@example.com>
   EOF
   ```

   Add `-s` or `-S` only if Step 0 or Step 1 called for it. Never use
   `--no-verify`: if a hook fails, show its output, fix the cause or ask the
   user.
5. **Verify** and show the result in one or two lines:

   ```bash
   git log -1 --format=fuller --show-signature
   ```

   Check that the author, both dates, the trailers and the signature are what
   the user chose.

Do not push unless the user asks.

## Other version control systems

Ask the same three questions, then use the system's own options:

| System | Author | Time | Co-author |
|---|---|---|---|
| Mercurial | `hg commit -u 'Name <email>'` | `hg commit -d '2026-12-25 14:30 +0530'` | `Co-Authored-By:` line in the message |
| Fossil | `fossil commit --user-override NAME` | `fossil commit --date-override '2026-12-25 09:00:00'` (UTC) | line in the message |
| Subversion | set by the server account; say so | set by the server; say so | line in the message |

If a system cannot set the author or the time, tell the user before
committing instead of silently ignoring their choice.
