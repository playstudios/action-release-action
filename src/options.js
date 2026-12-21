// Builds the semantic-release configuration and validates the action's inputs.
//
// Why it exists:
// - v2 hard-coded one configuration for the whole repository. This file turns the v3 inputs
//   (monorepo, working-directory, prepare-cmd, changelog-file, git-assets, dry-run) into
//   semantic-release options. With no new inputs set, the result is identical to v2.
// - In monorepo mode it enables semantic-release-monorepo, so a package's version is computed
//   only from commits that touched its folder. It also gives each package its own release
//   commit message and its own GitHub failure issue, so packages don't close each other's issues.
//
// What the validation protects against (it runs before any git operation):
// - tag-prefix: limited to letters, digits and . _ / @ + -. It may not contain '..', '${' or
//   '@{'. In monorepo mode 'v' and '' are rejected, because every package would get the same tags.
// - Paths: working-directory, changelog-file and git-assets must stay inside the repository,
//   including after symlinks are resolved.
// - prepare-cmd: it runs in a shell with GITHUB_TOKEN in the environment, so only placeholders
//   derived from version numbers are allowed (${nextRelease.version}, ${nextRelease.gitTag}, ...).
//   Commit messages and release notes can never reach the shell. Write shell variables as $VAR.
import fs from 'fs'
import path from 'path'

export const DEFAULT_CHANGELOG = 'CHANGELOG.md'

const splitList = (value) =>
  (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

/**
 * Build the semantic-release options. With default inputs the result is
 * identical to what v2 of the action produced.
 */
export function buildOptions({
  branch,
  tagPrefix = 'v',
  assets = '',
  monorepo = false,
  prepareCmd = '',
  changelogFile = DEFAULT_CHANGELOG,
  gitAssets = '',
  dryRun = false,
}) {
  const changelogPlugin =
    changelogFile === DEFAULT_CHANGELOG
      ? '@semantic-release/changelog'
      : ['@semantic-release/changelog', { changelogFile }]

  const gitConfig = { assets: gitAssets.trim() ? splitList(gitAssets) : ['dist/**', changelogFile] }
  if (monorepo) {
    // Plain strings on purpose: ${...} is a lodash template evaluated by semantic-release.
    gitConfig.message = 'chore(release): ${nextRelease.gitTag} [skip ci]\n\n${nextRelease.notes}'
  }

  const githubConfig = { assets: assets ? assets.split(',').map((asset) => asset.trim()) : [] }
  if (monorepo) {
    // @semantic-release/github finds its failure issue by title; without a per-package title one
    // package's successful release would close another package's failure issue.
    githubConfig.failTitle = `The automated release of ${tagPrefix.replace(/[-_.]+$/, '')} is failing`
  }

  const plugins = [
    '@semantic-release/commit-analyzer',
    '@semantic-release/release-notes-generator',
    ['@semantic-release/github', githubConfig],
    changelogPlugin,
  ]
  if (prepareCmd) plugins.push(['@semantic-release/exec', { prepareCmd }])
  plugins.push(['@semantic-release/git', gitConfig])

  const options = {
    branches: [branch],
    releaseRules: [{ type: 'build', scope: 'deps', release: 'patch' }],
    preset: 'conventionalcommits',
    tagFormat: tagPrefix === 'v' ? 'v${version}' : `${tagPrefix}\${version}`,
    plugins,
  }
  if (monorepo) options.extends = 'semantic-release-monorepo'
  if (dryRun) options.dryRun = true
  return options
}

// '@' and '+' are allowed (e.g. 'my-pkg@'); '{', '$', whitespace and git-special characters are not.
const TAG_PREFIX_PATTERN = /^[A-Za-z0-9._/@+-]*$/

// prepare-cmd is rendered as a lodash template and then run by a shell with GITHUB_TOKEN in its
// environment. Only these expressions (all derived from versions/tag names, not free text) may appear.
const ALLOWED_PREPARE_EXPRESSIONS = new Set([
  'nextRelease.version',
  'nextRelease.gitTag',
  'nextRelease.type',
  'nextRelease.name',
  'lastRelease.version',
  'lastRelease.gitTag',
])

/** Allowlist check for prepare-cmd; throws naming the first rejected template construct. */
export function validatePrepareCmd(prepareCmd) {
  const allowed = [...ALLOWED_PREPARE_EXPRESSIONS].map((e) => `\${${e}}`).join(', ')
  if (prepareCmd.includes('<%')) {
    throw new Error(
      `prepare-cmd must not contain '<%' (lodash template code blocks are not allowed); allowed expressions: ${allowed}`,
    )
  }
  for (const match of prepareCmd.matchAll(/\$\{([^}]*)\}/g)) {
    if (!ALLOWED_PREPARE_EXPRESSIONS.has(match[1].trim())) {
      throw new Error(
        `prepare-cmd must not use '${match[0]}': only ${allowed} are allowed (write shell variables as $VAR, not \${VAR})`,
      )
    }
  }
}

const isInside = (root, target) => {
  const relative = path.relative(root, target)
  return !(relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
}

/** realpath of `target`, or of its nearest existing ancestor when it does not exist yet. */
const realpathOfNearest = (target) => {
  let current = target
  for (;;) {
    try {
      fs.lstatSync(current)
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return current
      current = parent
      continue
    }
    // A dangling symlink has no realpath: realpathSync throws, which is a rejection.
    return fs.realpathSync(current)
  }
}

/**
 * Resolve `rel` against `base` and require the result to stay inside `repoRoot`, both lexically
 * and after resolving symlinks (for a path that does not exist yet, its nearest existing parent).
 * Absolute paths and paths escaping the repository root are rejected.
 */
export function resolveInside(repoRoot, base, rel, label) {
  if (!repoRoot) throw new Error(`${label}: repoRoot is required to validate paths`)
  if (path.isAbsolute(rel) || path.win32.isAbsolute(rel)) {
    throw new Error(`${label} must be relative to the repository, got an absolute path: ${rel}`)
  }
  const resolved = path.resolve(base, rel)
  const outside = new Error(`${label} must stay inside the repository, '${rel}' resolves outside it`)
  if (!isInside(repoRoot, resolved)) throw outside
  let real
  try {
    real = realpathOfNearest(resolved)
  } catch {
    throw new Error(`${label} '${rel}' cannot be resolved (dangling symlink?)`)
  }
  if (!isInside(fs.realpathSync(repoRoot), real)) throw outside
  return resolved
}

/** Throws an Error with a user-facing message when the inputs cannot work or are unsafe. */
export function validateInputs({
  monorepo,
  tagPrefix,
  workDir,
  repoRoot,
  prepareCmd = '',
  changelogFile = '',
  gitAssets = '',
}) {
  if (!repoRoot) throw new Error('repoRoot is required to validate inputs')
  if (
    !TAG_PREFIX_PATTERN.test(tagPrefix) ||
    tagPrefix.includes('..') ||
    tagPrefix.includes('${') ||
    tagPrefix.includes('@{')
  ) {
    throw new Error(
      `tag-prefix '${tagPrefix}' may only contain letters, digits, '.', '_', '/', '-', '@' and '+' (no '..', '\${' or '@{')`,
    )
  }
  validatePrepareCmd(prepareCmd)
  resolveInside(repoRoot, repoRoot, path.relative(repoRoot, workDir) || '.', 'working-directory')
  if (changelogFile) resolveInside(repoRoot, workDir, changelogFile, 'changelog-file')
  for (const asset of splitList(gitAssets)) {
    resolveInside(repoRoot, workDir, asset.replace(/^!/, ''), `git-assets entry '${asset}'`)
  }
  if (!monorepo) return
  if (tagPrefix === 'v' || tagPrefix === '') {
    throw new Error(
      `monorepo: true requires a package-specific 'tag-prefix' (e.g. 'my-chart-'); '${tagPrefix}' would make every package collide on the same tags`,
    )
  }
  const pkgPath = path.join(workDir, 'package.json')
  if (!fs.existsSync(pkgPath)) {
    throw new Error(
      `monorepo: true requires ${pkgPath} to exist (semantic-release-monorepo reads the package name from it)`,
    )
  }
  let pkg
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  } catch (e) {
    throw new Error(`${pkgPath} is not valid JSON: ${e.message}`)
  }
  if (!pkg.name) throw new Error(`${pkgPath} must have a "name" field when monorepo: true`)
}
