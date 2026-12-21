import { jest } from '@jest/globals'
import { releaseDefaultBranch } from '../src/release.js'

// A scripted fake git: `heads` maps a key to a queue of stdout values.
const makeGit = ({ rev = {}, ancestor = false } = {}) => {
  const calls = []
  const revQueues = Object.fromEntries(Object.entries(rev).map(([k, v]) => [k, [...v]]))
  const impl = async (...args) => {
    calls.push(args)
    const cmd = args.filter((a) => a !== '-c' && !/^(user\.|http\.)/.test(a))
    if (cmd[0] === 'rev-parse') {
      const q = revQueues[cmd[1]]
      return { stdout: q.length > 1 ? q.shift() : q[0] }
    }
    if (cmd[0] === 'merge-base') {
      if (ancestor) return { stdout: '' }
      throw new Error('not ancestor')
    }
    return { stdout: '' }
  }
  return { git: impl, gitAuth: impl, calls }
}

const base = {
  rb: 'release/main',
  sha: 'abc',
  defaultBranch: 'main',
  workDir: process.cwd(),
  options: {},
  env: {},
  tagPrefix: 'pkg-',
}

describe('releaseDefaultBranch', () => {
  test('single attempt with a release pushes the floating tag from nextRelease', async () => {
    const { git, gitAuth, calls } = makeGit({ rev: { HEAD: ['b1'], 'pkg-1.2.0^{commit}': ['c9'] } })
    const semanticRelease = jest.fn().mockResolvedValue({ nextRelease: { version: '1.2.0', gitTag: 'pkg-1.2.0' } })
    await releaseDefaultBranch({ ...base, git, gitAuth, semanticRelease })
    expect(semanticRelease).toHaveBeenCalledTimes(1)
    const push = calls.find((c) => c.includes('push') && c.some((a) => String(a).includes('refs/tags/')))
    expect(push.slice(-4)).toEqual(['push', '-f', 'origin', 'c9:refs/tags/pkg-1'])
  })

  test('dry-run never pushes the floating tag', async () => {
    const { git, gitAuth, calls } = makeGit({ rev: { HEAD: ['b1'] } })
    const semanticRelease = jest.fn().mockResolvedValue({ nextRelease: { version: '1.2.0', gitTag: 'pkg-1.2.0' } })
    await releaseDefaultBranch({ ...base, git, gitAuth, semanticRelease, dryRun: true })
    expect(calls.some((c) => c.includes('push'))).toBe(false)
  })

  test('no release and remote unchanged: returns without retry', async () => {
    const { git, gitAuth } = makeGit({ rev: { HEAD: ['b1'], 'origin/release/main': ['b1'] } })
    const semanticRelease = jest.fn().mockResolvedValue(false)
    const sleep = jest.fn()
    await releaseDefaultBranch({ ...base, git, gitAuth, semanticRelease, attempts: 3, sleep })
    expect(semanticRelease).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  test('retries when release/<branch> moved during the attempt', async () => {
    // HEAD is the pre-merge base on the first sync; the remote then moves to r2.
    const { git, gitAuth } = makeGit({
      rev: { HEAD: ['b1', 'b1', 'b1', 'r2', 'r2', 'r2'], 'origin/release/main': ['r2'], 'pkg-1.0.0^{commit}': ['c1'] },
    })
    const semanticRelease = jest
      .fn()
      .mockRejectedValueOnce(new Error('push rejected'))
      .mockResolvedValueOnce({ nextRelease: { version: '1.0.0', gitTag: 'pkg-1.0.0' } })
    const sleep = jest.fn().mockResolvedValue()
    const result = await releaseDefaultBranch({ ...base, git, gitAuth, semanticRelease, attempts: 3, sleep })
    expect(semanticRelease).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(result.nextRelease.version).toBe('1.0.0')
  })

  test('does not retry when the release commit already landed', async () => {
    const { git, gitAuth } = makeGit({
      rev: { HEAD: ['b1', 'rel'], 'origin/release/main': ['rel'] },
      ancestor: true,
    })
    const semanticRelease = jest.fn().mockRejectedValue(new Error('tag push failed'))
    await expect(
      releaseDefaultBranch({ ...base, git, gitAuth, semanticRelease, attempts: 3, sleep: jest.fn() }),
    ).rejects.toThrow('tag push failed')
    expect(semanticRelease).toHaveBeenCalledTimes(1)
  })

  test('rethrows the error on the last attempt even if the remote moved', async () => {
    const { git, gitAuth } = makeGit({ rev: { HEAD: ['b1'], 'origin/release/main': ['r2'] } })
    const semanticRelease = jest.fn().mockRejectedValue(new Error('boom'))
    await expect(
      releaseDefaultBranch({
        ...base,
        git,
        gitAuth,
        semanticRelease,
        attempts: 2,
        sleep: jest.fn().mockResolvedValue(),
      }),
    ).rejects.toThrow('boom')
    expect(semanticRelease).toHaveBeenCalledTimes(2)
  })

  test('semantic-release runs with cwd = workDir and restores the previous cwd', async () => {
    const { git, gitAuth } = makeGit({ rev: { HEAD: ['b1'], 'origin/release/main': ['b1'] } })
    const before = process.cwd()
    let seen
    const semanticRelease = jest.fn(async (_o, ctx) => {
      seen = { cwd: process.cwd(), ctx: ctx.cwd }
      return false
    })
    await releaseDefaultBranch({ ...base, workDir: '/private/tmp', git, gitAuth, semanticRelease })
    expect(seen.ctx).toBe('/private/tmp')
    expect(seen.cwd).toMatch(/tmp$/)
    expect(process.cwd()).toBe(before)
  })
})
