import { execa } from 'execa'
import * as core from '@actions/core'
import * as github from '@actions/github'
import semanticRelease from 'semantic-release'
import { buildOptions, validateInputs, DEFAULT_CHANGELOG } from './options.js'
import { createGit, assertGitVersion } from './git.js'
import { releaseDefaultBranch, releaseOtherBranch, resolveWorkDir } from './release.js'

export default async function releaseActionMain() {
  if (core.getInput('clean')) {
    await clean().catch(core.setFailed)
    return
  }
  core.debug('Initialization-successful')
  await release().catch(core.setFailed)
}

const clean = async () => {
  core.info(`deleted ref: ${github.context.payload.ref}`)

  if (github.context.payload.ref_type !== 'branch') {
    core.info('deleted ref is not a branch, skipping')
    return
  }

  if (github.context.payload.ref.startsWith('release/')) {
    core.info('deleted ref is a release branch, skipping')
    return
  }

  const branch = `release/${github.context.payload.ref}`
  const octokit = github.getOctokit(core.getInput('repo-token'))
  const ref = await octokit.rest.git.getRef({ ...github.context.repo, ref: `heads/${branch}` }).catch((e) => e)

  if (ref.data) {
    core.info(`deleting release branch ${ref.data.ref}`)
    await octokit.rest.git.deleteRef({ ...github.context.repo, ref: `heads/${branch}` })
  } else if (ref.status === 404) {
    core.info('release branch of deleted branch not found')
  } else {
    throw ref
  }
}

const release = async () => {
  const rb = github.context.ref.replace(/^refs\/heads/, 'release')
  core.info(`current ref is ${rb}`)
  const token = core.getInput('repo-token')

  await assertGitVersion()

  const workspace = process.env.GITHUB_WORKSPACE || process.cwd()
  const repoRoot = (await execa('git', ['rev-parse', '--show-toplevel'], { cwd: workspace })).stdout.trim()
  const { git, gitAuth } = createGit({ repoRoot, token })

  if (!['refs/heads/master', 'refs/heads/main'].includes(github.context.ref)) {
    await releaseOtherBranch({ git, gitAuth, rb })
    return
  }

  const tagPrefix = core.getInput('tag-prefix')
  const monorepo = core.getBooleanInput('monorepo')
  const workDir = resolveWorkDir(repoRoot, core.getInput('working-directory'))
  const prepareCmd = core.getInput('prepare-cmd')
  const changelogFile = core.getInput('changelog-file') || DEFAULT_CHANGELOG
  const gitAssets = core.getInput('git-assets')
  validateInputs({ monorepo, tagPrefix, workDir, repoRoot, prepareCmd, changelogFile, gitAssets })

  const attempts = Math.max(1, parseInt(core.getInput('release-attempts'), 10) || 1)
  const dryRun = core.getBooleanInput('dry-run')
  const options = buildOptions({
    branch: rb,
    tagPrefix,
    assets: core.getInput('assets'),
    monorepo,
    prepareCmd,
    changelogFile,
    gitAssets,
    dryRun,
  })

  await releaseDefaultBranch({
    git,
    gitAuth,
    rb,
    sha: github.context.sha,
    defaultBranch: github.context.ref.replace(/^refs\/heads\//, ''),
    workDir,
    options,
    env: { ...process.env, GITHUB_TOKEN: token, GITHUB_REF: rb },
    attempts,
    dryRun,
    tagPrefix,
    semanticRelease,
  })
}
