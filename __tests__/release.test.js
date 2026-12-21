import { jest } from '@jest/globals'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { releaseDefaultBranch, resolveWorkDir, syncReleaseBranch } from '../src/release.js'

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
      rev: { HEAD: ['b1', 'm1', 'rel'], 'origin/release/main': ['rel'] },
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
    // Real, existing dir on any OS (macOS /tmp is a symlink to /private/tmp).
    const workDir = fs.realpathSync(os.tmpdir())
    await releaseDefaultBranch({ ...base, workDir, git, gitAuth, semanticRelease })
    expect(seen.ctx).toBe(workDir)
    expect(fs.realpathSync(seen.cwd)).toBe(workDir)
    expect(process.cwd()).toBe(before)
  })

  test('a failed attempt with no release commit of ours (head equals the merge) is retried', async () => {
    const { git, gitAuth } = makeGit({
      rev: { HEAD: ['b1', 'm1', 'm1'], 'origin/release/main': ['r2'], 'pkg-1.0.0^{commit}': ['c1'] },
      ancestor: true,
    })
    const semanticRelease = jest
      .fn()
      .mockRejectedValueOnce(new Error('push rejected'))
      .mockResolvedValueOnce({ nextRelease: { version: '1.0.0', gitTag: 'pkg-1.0.0' } })
    await releaseDefaultBranch({
      ...base,
      git,
      gitAuth,
      semanticRelease,
      attempts: 2,
      sleep: jest.fn().mockResolvedValue(),
    })
    expect(semanticRelease).toHaveBeenCalledTimes(2)
  })

  test('every sync resets and cleans the tree before checking out the release branch', async () => {
    const { git, gitAuth, calls } = makeGit({ rev: { HEAD: ['b1'], 'origin/release/main': ['b1'] } })
    await releaseDefaultBranch({ ...base, git, gitAuth, semanticRelease: jest.fn().mockResolvedValue(false) })
    const names = calls.map((c) => c.filter((a) => a !== '-c' && !/^(user\.|http\.)/.test(a))[0])
    const checkout = names.indexOf('checkout')
    expect(names.indexOf('reset')).toBeLessThan(checkout)
    expect(names.indexOf('clean')).toBeLessThan(checkout)
    expect(calls.find((c) => c[0] === 'clean')).toEqual(['clean', '-fd'])
  })
})

describe('syncReleaseBranch creating release/<branch>', () => {
  const args = { rb: 'release/main', sha: 'abc', defaultBranch: 'main', dryRun: false }
  // Scripted fake: ls-remote misses; `push` and the follow-up `fetch origin <rb>` are configurable.
  const makeFake = ({ pushError, fetchOk = true }) => {
    const calls = []
    const git = async (...a) => {
      calls.push(a)
      return { stdout: a.includes('rev-parse') ? 'h1' : '' }
    }
    const gitAuth = async (...a) => {
      calls.push(a)
      if (a[0] === 'ls-remote') throw new Error('no such ref')
      if (a[0] === 'push' && pushError) throw pushError
      if (a[0] === 'fetch' && a.length === 3 && !fetchOk) throw new Error('missing ref')
      return { stdout: '' }
    }
    return { git, gitAuth, calls }
  }
  const checkouts = (calls) => calls.filter((c) => c[0] === 'checkout' && c[1] === '-B').map((c) => c.slice(2))

  test('creates the branch from the default branch sha when the push succeeds', async () => {
    const { git, gitAuth, calls } = makeFake({})
    await syncReleaseBranch({ ...args, git, gitAuth })
    expect(checkouts(calls)).toEqual([['release/main', 'abc']])
    expect(calls.some((c) => c[0] === 'push')).toBe(true)
    expect(calls.some((c) => c[0] === 'fetch' && c[2] === 'release/main')).toBe(false)
  })

  test('continues via the existing-branch path when another job created it first', async () => {
    const { git, gitAuth, calls } = makeFake({ pushError: new Error('cannot lock ref') })
    const result = await syncReleaseBranch({ ...args, git, gitAuth })
    expect(checkouts(calls)).toEqual([
      ['release/main', 'abc'],
      ['release/main', 'origin/release/main'],
    ])
    expect(calls.some((c) => c[0] === 'fetch' && c[1] === 'origin' && c[2] === 'release/main')).toBe(true)
    expect(calls.some((c) => c.includes('merge') && c.includes('abc'))).toBe(true)
    expect(result).toEqual({ base: 'h1', merged: 'h1' })
  })

  test('rethrows the push error when the branch still does not exist', async () => {
    const { git, gitAuth } = makeFake({ pushError: new Error('permission denied'), fetchOk: false })
    await expect(syncReleaseBranch({ ...args, git, gitAuth })).rejects.toThrow('permission denied')
  })
})

describe('resolveWorkDir', () => {
  let root
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'wd-'))
    fs.mkdirSync(path.join(root, 'pkg'))
    fs.writeFileSync(path.join(root, 'file.txt'), 'x')
  })

  test('defaults to the repo root and resolves sub-folders', () => {
    expect(resolveWorkDir(root, '')).toBe(root)
    expect(resolveWorkDir(root, 'pkg')).toBe(path.join(root, 'pkg'))
  })

  test.each(['missing', 'file.txt'])('rejects %s (not an existing directory)', (wd) => {
    expect(() => resolveWorkDir(root, wd)).toThrow(/does not exist or is not a directory/)
  })

  test.each(['../outside', '/etc', 'pkg/../../x'])('rejects %s (outside the repository)', (wd) => {
    expect(() => resolveWorkDir(root, wd)).toThrow(/working-directory/)
  })
})
