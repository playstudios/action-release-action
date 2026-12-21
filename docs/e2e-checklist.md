# v3 E2E checklist (sandbox repo)

Run before tagging v3.0.0. Use a throwaway repo under the organisation with two chart-like folders
(`pkg-a/`, `pkg-b/`, each with a `package.json` containing a `name`), one workflow per package that
uses the action at `@release/feat/v3-monorepo` and these inputs:

```yaml
monorepo: true
working-directory: pkg-a        # pkg-b for the second workflow
tag-prefix: pkg-a-              # pkg-b- for the second workflow
release-attempts: 3
```

Each workflow: `permissions: contents: write, issues: write, pull-requests: write`, its own
`concurrency` group, `actions/checkout` with `fetch-depth: 0`. Authors must be `github-actions[bot]`
on every merge and release commit (never `undefined`). Tick every box and record the run URL.

## Release scenarios

- [ ] **One-folder commit**: push `feat: x` touching only `pkg-a/`. Expected: one release, tag `pkg-a-1.0.0`
      (then `pkg-a-1`), a GitHub release for it, `pkg-b` workflow releases nothing.
- [ ] **Two-folder commit**: push one `feat:` commit touching `pkg-a/` and `pkg-b/` (both workflows run at once).
      Expected: both release; logs of the loser contain `retrying`; no duplicate tags; `release/<branch>` has
      both release commits; `release-attempts: 3` is enough.
- [ ] **Root-only commit**: push a commit touching only the repo root. Expected: no release for either package.
- [ ] **Dry run after `release/<branch>` exists**: rerun one workflow with `dry-run: true` and a releasable commit.
      Expected: log shows the would-be version, no new tag, no push, no GitHub release, floating tag unchanged.

## Git authentication

- [ ] `actions/checkout` with `persist-credentials: true`: release succeeds (the persisted header is reset, no
      duplicate Authorization header, no "too many headers" or 400 from git).
- [ ] `actions/checkout` with `persist-credentials: false`: release succeeds.
- [ ] In both runs the token and its base64 form are masked in the log and `.git/config` of the runner workspace
      contains no `extraheader` written by the action.

## Release artefacts

- [ ] **Floating-tag force push**: after `pkg-a-1.0.0` then `pkg-a-1.1.0`, tag `pkg-a-1` points at the `1.1.0`
      commit (force-pushed). A prerelease does not move it.
- [ ] **`@semantic-release/github` through semantic-release-monorepo**: a GitHub release is created for the tag
      with notes, and `assets:` files (if configured) are attached.
- [ ] **Per-package `failTitle`**: force a failure in `pkg-a` only (e.g. a failing `prepare-cmd`). Expected: an
      issue titled `The automated release of pkg-a is failing`. A successful `pkg-b` release does not close it;
      a later successful `pkg-a` release does.
- [ ] **`tag-prefix: ''` in a single-package repo** (non-monorepo, second sandbox repo or branch): tags are bare
      `1.0.0` and floating `1`. With `monorepo: true` the same input fails fast with a `tag-prefix` error.

## Clean path

- [ ] Delete a branch **with** a matching `release/<branch>`: the clean workflow deletes `release/<branch>`.
- [ ] Delete a branch **without** one: log says `release branch of deleted branch not found`, job succeeds.
- [ ] Delete a `release/*` branch: skipped.

## Input validation (fail fast, before any push)

- [ ] `working-directory: ../x` and a missing directory fail with a clear message.
- [ ] `prepare-cmd` containing `${nextRelease.notes}` fails; `${nextRelease.version}` works.
