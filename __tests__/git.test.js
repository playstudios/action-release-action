import { jest } from '@jest/globals'

const debug = jest.fn()
jest.unstable_mockModule('@actions/core', () => ({ debug, setSecret: jest.fn() }))
const { createGit, gitAuthEnv } = await import('../src/git.js')

const B64 = Buffer.from('x-access-token:tok').toString('base64')

describe('gitAuthEnv', () => {
  test('resets the persisted header before setting ours and masks the credential', () => {
    const mask = jest.fn()
    const { b64, env } = gitAuthEnv('tok', 'https://github.com', mask, {})
    expect(b64).toBe(B64)
    expect(mask).toHaveBeenCalledWith(b64)
    expect(env).toEqual({
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: '',
      GIT_CONFIG_KEY_1: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${B64}`,
    })
    expect(Object.keys(env)).toEqual([
      'GIT_CONFIG_COUNT',
      'GIT_CONFIG_KEY_0',
      'GIT_CONFIG_VALUE_0',
      'GIT_CONFIG_KEY_1',
      'GIT_CONFIG_VALUE_1',
    ])
  })

  test('appends after GIT_CONFIG entries already in the caller environment', () => {
    const { env } = gitAuthEnv('tok', 'https://github.com', jest.fn(), { GIT_CONFIG_COUNT: '1' })
    expect(env.GIT_CONFIG_COUNT).toBe('3')
    expect(env.GIT_CONFIG_KEY_1).toBe('http.https://github.com/.extraheader')
    expect(env.GIT_CONFIG_VALUE_1).toBe('')
    expect(env.GIT_CONFIG_VALUE_2).toBe(`AUTHORIZATION: basic ${B64}`)
    expect(env.GIT_CONFIG_KEY_0).toBeUndefined()
  })
})

describe('createGit', () => {
  const make = (run, extra = {}) =>
    createGit({
      repoRoot: '/repo',
      token: 'tok',
      serverUrl: 'https://github.com',
      run,
      mask: jest.fn(),
      baseEnv: {},
      ...extra,
    })

  test('gitAuth passes the header via env only, git has no auth env, both run in repoRoot', async () => {
    const run = jest.fn().mockResolvedValue({ stdout: '' })
    const { git, gitAuth } = make(run, { baseEnv: { KEEP: '1' } })
    await git('status')
    await gitAuth('push', 'origin', 'x')
    expect(run).toHaveBeenNthCalledWith(1, 'git', ['status'], { cwd: '/repo' })
    const [, args, opts] = run.mock.calls[1]
    expect(args).toEqual(['push', 'origin', 'x']) // no -c and no credential in argv
    expect(opts.cwd).toBe('/repo')
    expect(opts.env.KEEP).toBe('1')
    expect(opts.env.GIT_CONFIG_VALUE_1).toBe(`AUTHORIZATION: basic ${B64}`)
  })

  test('debug logging prints a clean command and never the header or token', async () => {
    debug.mockClear()
    const run = jest.fn().mockResolvedValue({ stdout: '' })
    const { gitAuth } = make(run)
    await gitAuth('fetch', 'origin', 'main')
    expect(debug).toHaveBeenCalledWith('git fetch origin main')
    expect(JSON.stringify(debug.mock.calls)).not.toContain(B64)
  })

  test('redacts the credential from errors, including originalMessage and cause', async () => {
    const err = Object.assign(new Error(`failed basic ${B64} tok`), {
      command: `git ${B64}`,
      originalMessage: `orig ${B64}`,
      cause: Object.assign(new Error(`inner ${B64}`), { shortMessage: `short ${B64}` }),
    })
    const { gitAuth } = make(jest.fn().mockRejectedValue(err))
    const caught = await gitAuth('fetch').catch((e) => e)
    for (const text of [
      caught.message,
      caught.command,
      caught.originalMessage,
      caught.cause.message,
      caught.cause.shortMessage,
      caught.stack,
    ]) {
      expect(text).not.toContain(B64)
    }
    expect(caught.message).not.toContain('tok')
  })
})
