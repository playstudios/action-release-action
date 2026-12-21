// Runs git for the action, with or without the GitHub token.
//
// Why it exists:
// - v2 ran git through shell strings and relied on whatever credentials actions/checkout left
//   in .git/config. v3 passes every git argument as a list, so branch and tag names never go
//   through a shell.
// - Network commands (fetch, push, ls-remote) get the token for that one command only, through
//   git's GIT_CONFIG_* environment variables. The token is never written to .git/config and
//   never appears in the process list. This works whether the workflow's checkout uses
//   persist-credentials: true or false. An empty first entry clears checkout's saved header, so
//   git never sends two Authorization headers.
// - The token and its base64 form are masked in the log and stripped from error messages.
//
// Requirement: git 2.31 or newer, the first version that reads GIT_CONFIG_COUNT. Older git
// would silently ignore the token, so the action checks the version up front and fails with a
// clear error.
import { execa } from 'execa'
import * as core from '@actions/core'

export const MIN_GIT_VERSION = [2, 31]

/** Parse the output of `git --version` (e.g. 'git version 2.39.5 (Apple Git-154)') into [major, minor]. */
export const parseGitVersion = (output) => {
  const match = /git version (\d+)\.(\d+)/.exec(output || '')
  return match ? [Number(match[1]), Number(match[2])] : null
}

/** Throws unless the git on PATH supports GIT_CONFIG_COUNT (git >= 2.31). Runs before any network operation. */
export const assertGitVersion = async (run = (...args) => execa(...args)) => {
  const { stdout } = await run('git', ['--version'])
  const version = parseGitVersion(stdout)
  const [major, minor] = MIN_GIT_VERSION
  if (!version) throw new Error(`could not parse the git version from '${stdout}'`)
  if (version[0] < major || (version[0] === major && version[1] < minor)) {
    throw new Error(
      `git ${major}.${minor} or newer is required (GIT_CONFIG_COUNT is used for authentication), found ${version.join('.')}`,
    )
  }
}

/**
 * Per-command authentication via git's environment config (GIT_CONFIG_COUNT/KEY_n/VALUE_n), so the
 * credential is neither written to .git/config nor visible in the process argument list. The empty
 * value comes first and resets any header persisted by actions/checkout, so git never sends a
 * duplicate Authorization header. Entries are appended after any GIT_CONFIG_* already in baseEnv.
 */
export const gitAuthEnv = (token, serverUrl, mask = core.setSecret, baseEnv = process.env) => {
  const b64 = Buffer.from(`x-access-token:${token}`).toString('base64')
  mask(b64) // the derived credential is not auto-masked by the runner
  const key = `http.${serverUrl}/.extraheader`
  const start = parseInt(baseEnv.GIT_CONFIG_COUNT, 10) || 0
  return {
    b64,
    env: {
      GIT_CONFIG_COUNT: String(start + 2),
      [`GIT_CONFIG_KEY_${start}`]: key,
      [`GIT_CONFIG_VALUE_${start}`]: '',
      [`GIT_CONFIG_KEY_${start + 1}`]: key,
      [`GIT_CONFIG_VALUE_${start + 1}`]: `AUTHORIZATION: basic ${b64}`,
    },
  }
}

const REDACTED_FIELDS = [
  'message',
  'originalMessage',
  'shortMessage',
  'command',
  'escapedCommand',
  'stderr',
  'stdout',
  'stack',
]

const redact = (err, secrets, depth = 0) => {
  if (!err || typeof err !== 'object') return err
  for (const field of REDACTED_FIELDS) {
    if (typeof err[field] === 'string') {
      for (const s of secrets) err[field] = err[field].split(s).join('***')
    }
  }
  if (err.cause && depth < 3) redact(err.cause, secrets, depth + 1)
  return err
}

/**
 * Returns `git` (unauthenticated) and `gitAuth` (network commands) bound to repoRoot.
 * Both resolve with the execa result (stdout is trimmed by execa).
 */
export function createGit({
  repoRoot,
  token,
  serverUrl = process.env.GITHUB_SERVER_URL || 'https://github.com',
  run = execa,
  mask = core.setSecret,
  baseEnv = process.env,
}) {
  const { b64, env: authEnv } = gitAuthEnv(token, serverUrl, mask, baseEnv)
  const secrets = [b64, token].filter(Boolean)
  const exec = async (args, options) => {
    // The credential is only ever in the environment, never in args; redact defensively anyway.
    core.debug(`git ${secrets.reduce((line, s) => line.split(s).join('***'), args.join(' '))}`)
    try {
      return await run('git', args, options)
    } catch (e) {
      throw redact(e, secrets)
    }
  }
  return {
    git: (...args) => exec(args, { cwd: repoRoot }),
    gitAuth: (...args) => exec(args, { cwd: repoRoot, env: { ...baseEnv, ...authEnv } }),
  }
}
