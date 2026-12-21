// The release flow. It runs on the default branch (main/master); other branches only publish a build.
//
// How a release works (same as v2):
// - Releases happen on a separate release/<branch> branch, e.g. release/main. Each run merges
//   the default branch into it, then semantic-release commits the changelog/version bump there
//   and tags that commit.
// - The floating major tag (e.g. my-chart-1 or v1) is then force-moved to the new release. It is
//   taken from the release result, so it stays correct when one commit carries tags for several
//   packages.
//
// What v3 adds:
// - semantic-release runs from working-directory. semantic-release-monorepo reads the current
//   directory, so in monorepo mode each run releases only that package.
// - Retry on concurrent releases. When one push touches several packages, their jobs run in
//   parallel and all push to release/<branch>, so the slower job is rejected or silently skipped.
//   With release-attempts > 1 the action re-syncs and tries again, but only if the remote branch
//   moved, and never once its own release commit has landed (that would release twice).
// - First run: if another job creates release/<branch> at the same moment, continue on that
//   branch instead of failing.
// - Each attempt starts from a clean checkout: leftover files and stale local tags from a failed
//   attempt are discarded.
// - Merge commits are authored by github-actions[bot]. v2 produced "undefined <undefined>".
import fs from 'fs'
import { resolveInside } from './options.js'
import * as core from '@actions/core'

export const BOT_NAME = 'github-actions[bot]'
export const BOT_EMAIL = '41898282+github-actions[bot]@users.noreply.github.com'

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Name of the floating major tag for a release, or null for prereleases. */
export const floatingTag = (tagPrefix, version) => {
  if (version.includes('-')) return null
  return `${tagPrefix}${version.split('.')[0]}`
}

export async function withCwd(dir, fn) {
  const previous = process.cwd()
  process.chdir(dir)
  try {
    return await fn()
  } finally {
    process.chdir(previous)
  }
}

const identity = ['-c', `user.name=${BOT_NAME}`, '-c', `user.email=${BOT_EMAIL}`]

/**
 * Bring release/<branch> up to date with the default branch.
 * Returns the branch head before the merge (`base`) and after it (`merged`).
 */
export async function syncReleaseBranch({ git, gitAuth, rb, sha, defaultBranch, dryRun }) {
  // A failed earlier attempt may have left a dirty tree or untracked files; git clean runs
  // inside the checkout (build output was stashed with -u and is restored below).
  await git('reset', '--hard')
  await git('clean', '-fd')
  await gitAuth('fetch', 'origin', '--prune', '--prune-tags', '--force') // drops tags left by a failed attempt
  const remote = await gitAuth('ls-remote', '--exit-code', '--heads', 'origin', rb).catch(() => null)
  if (remote) {
    await git('checkout', '-B', rb, `origin/${rb}`)
  } else {
    await git('checkout', '-B', rb, sha)
    if (!dryRun) {
      try {
        await gitAuth('push', '-u', 'origin', rb)
      } catch (err) {
        // On a first run, parallel jobs race to create release/<branch>; the loser is rejected.
        // If the branch exists now, continue exactly as if it had existed all along.
        const exists = await gitAuth('fetch', 'origin', rb).then(
          () => true,
          () => false,
        )
        if (!exists) throw err
        core.info(`${rb} was created by another job; continuing`)
        await git('checkout', '-B', rb, `origin/${rb}`)
      }
    }
  }
  await git('reset', '--hard')
  const base = (await git('rev-parse', 'HEAD')).stdout.trim()
  await git(...identity, 'merge', sha, '-m', `Merge branch '${defaultBranch}' into ${rb}`)
  try {
    await git('checkout', 'stash^3', '.') // v2 behaviour: restore untracked build output
  } catch (err) {
    core.warning(`couldnt checkout anything from the stash, continuing\n\n${err.shortMessage || err.message}`)
  }
  const merged = (await git('rev-parse', 'HEAD')).stdout.trim()
  return { base, merged }
}

/**
 * Release from the default branch: sync release/<branch>, run semantic-release, retry when the
 * remote branch moves under us, then push the floating major tag.
 */
export async function releaseDefaultBranch({
  git,
  gitAuth,
  rb,
  sha,
  defaultBranch,
  workDir,
  options,
  env,
  attempts = 1,
  dryRun = false,
  tagPrefix = 'v',
  semanticRelease,
  sleep = defaultSleep,
}) {
  await git('stash', '-u')

  let result
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const { base, merged } = await syncReleaseBranch({ git, gitAuth, rb, sha, defaultBranch, dryRun })
    let error
    result = undefined
    try {
      result = await withCwd(workDir, () => semanticRelease(options, { cwd: workDir, env }))
    } catch (e) {
      error = e
    }
    if (result) break // the tag is pushed only after the release commit landed

    // Retry only when the remote moved under us. Charts release in parallel (separate
    // concurrency groups) and all push to release/<branch>, so the loser is rejected on
    // push or skipped by semantic-release as "behind the remote".
    const fetched = await gitAuth('fetch', 'origin', rb, '--tags', '--force').then(
      () => true,
      () => false,
    )
    if (!fetched) {
      // release/<branch> is not on the remote (e.g. dry-run before the first release): nothing to retry against.
      if (error) throw error
      return result
    }
    const head = (await git('rev-parse', 'HEAD')).stdout.trim()
    const remoteHead = (await git('rev-parse', `origin/${rb}`)).stdout.trim()
    const landed =
      head !== merged &&
      (await git('merge-base', '--is-ancestor', 'HEAD', `origin/${rb}`).then(
        () => true,
        () => false,
      ))
    if (error && landed) throw error // our release commit is on the remote: retrying would release twice
    const moved = remoteHead !== base
    if (!moved || attempt === attempts) {
      if (error) throw error
      return result
    }
    core.warning(
      `${rb} moved during attempt ${attempt}/${attempts}; retrying${error ? ` (error was: ${error.message})` : ''}`,
    )
    await sleep(5000 + Math.random() * 10000)
  }

  if (result?.nextRelease && !dryRun) {
    const { version, gitTag } = result.nextRelease
    const floating = floatingTag(tagPrefix, version)
    if (floating) {
      const tagSha = (await git('rev-parse', `${gitTag}^{commit}`)).stdout.trim()
      await gitAuth('push', '-f', 'origin', `${tagSha}:refs/tags/${floating}`)
    }
  }
  return result
}

/** Non-default branches publish the built action to release/<branch> as-is. */
export async function releaseOtherBranch({ git, gitAuth, rb }) {
  await git('add', '-A')
  try {
    await git(...identity, 'commit', '-m', 'chore(release): generate dist files')
  } catch (e) {
    core.warning(
      `i've tried to commit something but it didn't work, is there actually anything to commit?\n\n ${e.shortMessage || e.message}`,
    )
  }
  await gitAuth('push', '-f', 'origin', `HEAD:${rb}`)
}

/** Resolve working-directory inside the repo root; it must exist and be a directory. */
export const resolveWorkDir = (repoRoot, workingDirectory) => {
  const workDir = resolveInside(repoRoot, repoRoot, workingDirectory || '.', 'working-directory')
  if (!fs.existsSync(workDir) || !fs.statSync(workDir).isDirectory()) {
    throw new Error(`working-directory '${workingDirectory}' does not exist or is not a directory (${workDir})`)
  }
  return workDir
}
