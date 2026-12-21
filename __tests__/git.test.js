import { jest } from '@jest/globals'
import { createGit, gitAuthArgs } from '../src/git.js'

describe('gitAuthArgs', () => {
  test('resets the persisted header before setting ours and masks the credential', () => {
    const mask = jest.fn()
    const { b64, args } = gitAuthArgs('tok', 'https://github.com', mask)
    expect(b64).toBe(Buffer.from('x-access-token:tok').toString('base64'))
    expect(mask).toHaveBeenCalledWith(b64)
    expect(args).toEqual([
      '-c',
      'http.https://github.com/.extraheader=',
      '-c',
      `http.https://github.com/.extraheader=AUTHORIZATION: basic ${b64}`,
    ])
  })
})

describe('createGit', () => {
  test('gitAuth prepends auth args, git does not, both run in repoRoot', async () => {
    const run = jest.fn().mockResolvedValue({ stdout: '' })
    const { git, gitAuth } = createGit({
      repoRoot: '/repo',
      token: 'tok',
      serverUrl: 'https://github.com',
      run,
      mask: jest.fn(),
    })
    await git('status')
    await gitAuth('push', 'origin', 'x')
    expect(run).toHaveBeenNthCalledWith(1, 'git', ['status'], { cwd: '/repo' })
    const [, args, opts] = run.mock.calls[1]
    expect(args.slice(0, 4).filter((a) => a === '-c')).toHaveLength(2)
    expect(args.slice(-3)).toEqual(['push', 'origin', 'x'])
    expect(args[1].endsWith('.extraheader=')).toBe(true)
    expect(opts).toEqual({ cwd: '/repo' })
  })

  test('redacts the credential from errors', async () => {
    const b64 = Buffer.from('x-access-token:tok').toString('base64')
    const run = jest.fn().mockRejectedValue(Object.assign(new Error(`failed basic ${b64}`), { command: `git ${b64}` }))
    const { gitAuth } = createGit({
      repoRoot: '/repo',
      token: 'tok',
      serverUrl: 'https://github.com',
      run,
      mask: jest.fn(),
    })
    const err = await gitAuth('fetch').catch((e) => e)
    expect(err.message).not.toContain(b64)
    expect(err.command).not.toContain(b64)
  })
})
