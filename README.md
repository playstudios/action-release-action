# Release Action

Release GitHub action with [semantic-release](https://github.com/semantic-release/semantic-release).

All assets built in the `dist` dir for branch `<branch>` are released in the branch `release/<branch>`.
Git tags `vx.x.x` and `vx` are also created for the default branch.

Preset used is `conventional-changelog-conventionalcommits`.

## Tag version format

> [!WARNING]
> Do no mix'n'match tag formats within a single repo!
>
> If the latest release in a repo is `3.2.0` and you change the format to prefix the numbers with a `v` then the next release will be `v1.0.0`.
> i.e. There will be a parallel release channel... maybe this is what you want?
>
> More information can be found [here](https://github.com/semantic-release/semantic-release/blob/master/docs/usage/configuration.md#existing-version-tags)

An optional `tag-prefix` input can be provided to control the format of the tag created.

More information can be found [here](https://github.com/semantic-release/semantic-release/blob/master/docs/usage/configuration.md#tagformat)

The following example will create a release in the format `X.Y.Z`
```
      - uses: playstudios/action-release-action@v3
        with:
          repo-token: ${{ github.token }}
          tag-prefix: ''
```

The following example will create a release in the format `mysuperrelease-X.Y.Z`
```
      - uses: playstudios/action-release-action@v3
        with:
          repo-token: ${{ github.token }}
          tag-prefix: 'mysuperrelease-'
```

If `tag-prefix` is not included, the release format is `vX.Y.Z`

### Full example using default tag format

```yaml
name: Release
on:
  push:
    branches-ignore:
      - release/**

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
        with:
          fetch-depth: 0
      - name: Build
        run: |
          echo ::group::install deps
          npm ci
          echo ::group::lint
          npm run lint
          echo ::group::test
          npm test
          echo ::group::pack
          npm run pack
      - uses: playstudios/action-release-action@v3
        with:
          repo-token: ${{ github.token }}
```

To clean up obsolete release branches:

```yaml
name: Clean
on: delete

jobs:
  clean-release:
    runs-on: ubuntu-latest
    steps:
      - uses: playstudios/action-release-action@v3
        with:
          repo-token: ${{ github.token }}
          clean: true
```
## Include Assets to Release
Input require to include assets to release, using `assets` that accept string with the list files and folders, see example below.

> [!Note]
> The assets can be a Glob or and Array of globs and Objects,
> more information about assets bundle with github release can be found [here](https://github.com/semantic-release/github#assets)

### The following example will create release with assets Binary files
```
name: Release
on:
  push:
    branches-ignore:
      - release/**

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
        with:
          fetch-depth: 0
      - name: Build
        # env: 
        #   INPUT_DOCKERPASSWORD: ${{ secrets.DOCKER_PASSWORD }}
        #   REPO_TOKEN: ${{ secrets.REPO_TOKEN }}
        run: |
          echo "foo binary" >> foo.exe
          echo "bar binary" >> bar.exe
      - uses: playstudios/action-release-action@release/henry/do-1636
        with:
          repo-token: ${{ github.token }}
          tag-prefix: ''
          tag-format: ''
          assets: 'binary.exe, bar.exe'
```
## v3: monorepo support and other changes

v3 is backwards compatible in behaviour for the inputs above; every new input is optional and defaults to the v2 behaviour.

### Inputs

| Input | Default | Description |
|---|---|---|
| `repo-token` | required | GitHub token. |
| `clean` | | Clean up obsolete release branches (see above). |
| `tag-prefix` | `v` | Tag prefix. An explicit empty string gives bare `X.Y.Z` tags. Only letters, digits, `.`, `_`, `/` and `-` are allowed (no `..`). Must be neither `v` nor empty when `monorepo: true`. |
| `assets` | `''` | Globs uploaded to the GitHub release. |
| `working-directory` | `.` | Directory, relative to the repository root, where semantic-release runs. Changelog, git assets and `prepare-cmd` resolve relative to it. Branch sync and git pushes still run from the repository root. |
| `monorepo` | `false` | Release one package from a sub-folder using [semantic-release-monorepo](https://github.com/pmowrer/semantic-release-monorepo). Only commits touching `working-directory` are analysed. Requires `working-directory/package.json` with a `name` and a `tag-prefix` other than `v` or empty. The release commit message becomes `chore(release): <tag> [skip ci]`. Each package gets its own failure issue title (`The automated release of <prefix> is failing`). |
| `prepare-cmd` | `''` | Shell command run before the release commit (via `@semantic-release/exec`), e.g. `yq -i '.version = "${nextRelease.version}"' Chart.yaml`. Use only `${nextRelease.version}` and `${nextRelease.gitTag}` (see the warning below). |
| `changelog-file` | `CHANGELOG.md` | Changelog file, relative to `working-directory`. Must stay inside the repository. |
| `git-assets` | `''` | Comma-separated globs committed in the release commit. Empty means `dist/**` and the changelog file. List files touched by `prepare-cmd` here explicitly. Entries are relative to `working-directory` and must stay inside the repository (no absolute or escaping paths). |
| `release-attempts` | `1` | Maximum attempts when `release/<branch>` is moved by another job during an attempt. |
| `dry-run` | `false` | Run semantic-release with `dryRun`: nothing is pushed or published and the floating tag is not moved. `release/<branch>` must already exist on the remote (semantic-release requires it). |

> [!WARNING]
> `prepare-cmd` is rendered as a lodash template by semantic-release and then run by a shell. Placeholders that carry
> commit-derived data are an injection sink, so only `${nextRelease.version}` and `${nextRelease.gitTag}` are
> supported. The action rejects `prepare-cmd` values containing `nextRelease.notes`, `nextRelease.gitHead` or
> `nextRelease.channel`. `working-directory` must be an existing directory inside the repository.

### Monorepo example (one workflow per package)

```yaml
name: Release kong-resources
on:
  push:
    branches: [main]
    paths:
      - infra-charts/kong-resources/**
  workflow_dispatch:

concurrency:
  group: release-kong-resources
  cancel-in-progress: false

jobs:
  release:
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions:
      contents: write
      issues: write
      pull-requests: write
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: playstudios/action-release-action@<full commit SHA> # v3.0.0
        with:
          repo-token: ${{ secrets.GITHUB_TOKEN }}
          monorepo: true
          working-directory: infra-charts/kong-resources
          tag-prefix: kong-resources-
          prepare-cmd: yq -i '.version = "${nextRelease.version}"' Chart.yaml
          git-assets: CHANGELOG.md,Chart.yaml
          release-attempts: 3
```

Notes:

- **Pin the action by full commit SHA** with a version comment, and let Dependabot (`github-actions` ecosystem) bump it.
- **`persist-credentials: false`** is recommended on `actions/checkout`. The action authenticates each git network command itself (the header is passed through git's `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n` environment variables, so it is neither on the command line nor written to `.git/config`) and resets any header persisted by checkout.
- **Floating tag**: the floating major tag is derived from the release (`<tag-prefix><major>`, e.g. `kong-resources-1`) and force-pushed. It is skipped for prereleases and in dry-run.
- **Races and `release-attempts`**: a push touching several packages starts several workflows that all push to `release/<branch>`. The loser is rejected before any tag is created. With `release-attempts` greater than 1 the action re-syncs the branch and retries (5 to 15 seconds apart). It does not retry if its release commit already landed. A third or fourth simultaneous release can exhaust 3 attempts: re-run the workflow, or raise the number.
- **Never hand-edit a version file (e.g. `Chart.yaml` `version:`) on the default branch** if `prepare-cmd` bumps it on `release/<branch>`: the next merge of the default branch into `release/<branch>` would conflict and the release would fail.
- **Changelog headings**: semantic-release-monorepo renders headings as `<package-name>-v<version>`. This is cosmetic.
- Per-package `.releaserc*` files are ignored: the options built by the action take precedence over them, and `package.json` must not carry a `release` key.
- Runs on GitHub-hosted runners. v3 uses `runs.using: node24`, which needs Actions runner v2.328.0 or newer; self-hosted and GHES runners must be at least that version.

### Migrating from v2

- `runs.using` is now `node24`.
- semantic-release is now 24.2.9 with the conventionalcommits preset 8; release-notes formatting may differ slightly. Tag computation is unchanged.
- The action no longer runs `npm i semantic-release ...` in the consumer repository (it had no effect on resolution and created `package.json`, `package-lock.json` and `node_modules` in your workspace).
- Merge commits on `release/<branch>` are authored by `github-actions[bot]` (v2 produced `undefined <undefined>`).
- The floating major tag now comes from the release result instead of `git describe`.
- Dependencies are installed with `npm ci --omit=dev --ignore-scripts` from a committed lockfile.

### Maintainer notes

- `semantic-release` (24.2.9) and `semantic-release-monorepo` (8.0.2) are pinned **as a pair**, together with all `@semantic-release/*` plugins and the conventionalcommits preset: exact versions only, no ranges. `semantic-release-monorepo` is unmaintained (last release 2024-02) and relies on semantic-release internals and `process.cwd()`.
- `__tests__/pins.test.js` and `.github/workflows/ci.yml` (`npm ci` then `npm ls semantic-release-monorepo@8.0.2 semantic-release@24.2.9`) enforce this. `.github/dependabot.yml` ignores `semantic-release-monorepo` and semantic-release / plugin / preset majors; minor and patch updates arrive as PRs that must pass CI.
- A semantic-release major bump is a deliberate manual change: update the pins, the lockfile and the pin tests together, and re-run the monorepo integration test (`__tests__/monorepo-int.test.js`) and the sandbox E2E scenarios before releasing.
- Fallback if a future semantic-release breaks the plugin: vendor its MIT source into `src/vendor/semantic-release-monorepo/` (keep its licence) and point `extends` at it.
- Never run `npm install` at runtime; the action uses `npm ci`.
- `semantic-release` is ignored entirely by Dependabot (it is pinned as a pair with the monorepo plugin and minor/patch PRs would fail `pins.test.js`). Upgrading it is manual and must re-run the integration test and the E2E checklist.
- `.github/workflows/audit.yml` runs `npm audit --omit=dev --audit-level=high` weekly (and on demand), because pinned dependencies never pick up fixes on their own. Findings are handled as manual dependency bumps.
- The action's own `release.yml` and `clean.yml` declare job-level `permissions` and use `persist-credentials: false` on checkout.

### Testing v3

Unit and integration tests: `npm test` (includes a real semantic-release + semantic-release-monorepo run against a local `file://` remote, with a forced push race). The pre-release sandbox run is the checklist in [docs/e2e-checklist.md](docs/e2e-checklist.md).
