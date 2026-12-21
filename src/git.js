import { execa } from 'execa'
import * as core from '@actions/core'

/**
 * Per-command authentication arguments. The credential is passed with `-c` so it is never
 * written to .git/config. The empty value first resets any header persisted by
 * actions/checkout, so git never sends a duplicate Authorization header.
 */
export const gitAuthArgs = (token, serverUrl, mask = core.setSecret) => {
  const b64 = Buffer.from(`x-access-token:${token}`).toString('base64')
  mask(b64) // the derived credential is not auto-masked by the runner
  const key = `http.${serverUrl}/.extraheader`
  return { b64, args: ['-c', `${key}=`, '-c', `${key}=AUTHORIZATION: basic ${b64}`] }
}

const redact = (err, secrets) => {
  for (const field of ['message', 'shortMessage', 'command', 'escapedCommand', 'stderr', 'stdout']) {
    if (typeof err[field] === 'string') {
      for (const s of secrets) err[field] = err[field].split(s).join('***')
    }
  }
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
}) {
  const { b64, args: auth } = gitAuthArgs(token, serverUrl, mask)
  const secrets = [b64, token].filter(Boolean)
  const exec = async (args) => {
    core.debug(`git ${args.filter((a) => !secrets.some((s) => a.includes(s))).join(' ')}`)
    try {
      return await run('git', args, { cwd: repoRoot })
    } catch (e) {
      throw redact(e, secrets)
    }
  }
  return {
    git: (...args) => exec(args),
    gitAuth: (...args) => exec([...auth, ...args]),
  }
}
