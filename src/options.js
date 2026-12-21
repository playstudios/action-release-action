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

  const plugins = [
    '@semantic-release/commit-analyzer',
    '@semantic-release/release-notes-generator',
    ['@semantic-release/github', { assets: assets ? assets.split(',').map((asset) => asset.trim()) : [] }],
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

/** Throws an Error with a user-facing message when the inputs cannot work. */
export function validateInputs({ monorepo, tagPrefix, workDir }) {
  if (!monorepo) return
  if (tagPrefix === 'v') {
    throw new Error(
      "monorepo: true requires a package-specific 'tag-prefix' (e.g. 'my-chart-'); the default 'v' would make every package collide on vX.Y.Z tags",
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
