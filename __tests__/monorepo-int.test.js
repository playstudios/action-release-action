import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { jest } from '@jest/globals'
import semanticRelease from 'semantic-release'
import { buildOptions } from '../src/options.js'
import { createGit } from '../src/git.js'
import { releaseDefaultBranch, syncReleaseBranch } from '../src/release.js'

jest.setTimeout(120000)

const sh = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

// The GitHub plugin needs the network; everything else is exercised for real.
const optionsFor = (name, extra = {}) => {
  const o = buildOptions({ branch: 'release/main', tagPrefix: `${name}-`, monorepo: true, ...extra })
  o.plugins = o.plugins.filter((p) => (Array.isArray(p) ? p[0] : p) !== '@semantic-release/github')
  o.ci = false
  return o
}

describe('monorepo release against a file:// remote', () => {
  let root
  let remote
  let work
  let rival
  let sha
  const commit = (cwd, file, msg) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true })
    fs.appendFileSync(path.join(cwd, file), `${msg}\n`)
    sh(cwd, 'add', '-A')
    sh(cwd, 'commit', '-m', msg)
  }
  const run = async (name, { attempts = 1, dryRun = false, wrap } = {}) => {
    const { git, gitAuth } = createGit({ repoRoot: work, token: 'unused', run: undefined, mask: () => {} })
    const sr = wrap ? wrap(semanticRelease) : semanticRelease
    return releaseDefaultBranch({
      git,
      gitAuth,
      rb: 'release/main',
      sha,
      defaultBranch: 'main',
      workDir: path.join(work, name),
      options: optionsFor(name, { dryRun }),
      env: { ...process.env, GITHUB_REF: 'release/main' },
      attempts,
      dryRun,
      tagPrefix: `${name}-`,
      semanticRelease: sr,
      sleep: async () => {},
    })
  }
  const remoteTags = () => sh(remote, 'tag', '--list').split('\n').filter(Boolean).sort()

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-int-'))
    remote = path.join(root, 'remote.git')
    work = path.join(root, 'work')
    rival = path.join(root, 'rival')
    execFileSync('git', ['init', '--bare', '-b', 'main', remote])
    execFileSync('git', ['clone', `file://${remote}`, work], { stdio: 'ignore' })
    for (const dir of [work]) {
      sh(dir, 'config', 'user.name', 'tester')
      sh(dir, 'config', 'user.email', 'tester@example.com')
      sh(dir, 'checkout', '-b', 'main')
    }
    for (const n of ['pkg-a', 'pkg-b']) {
      fs.mkdirSync(path.join(work, n))
      fs.writeFileSync(path.join(work, n, 'package.json'), JSON.stringify({ name: n, version: '0.0.0' }))
    }
    sh(work, 'add', '-A')
    sh(work, 'commit', '-m', 'chore: init')
    commit(work, 'pkg-a/a.txt', 'feat(a): first feature in a')
    sh(work, 'push', '-u', 'origin', 'main')
    sha = sh(work, 'rev-parse', 'HEAD')
    // semantic-release requires the release branch to exist on the remote, also in dry-run.
    sh(work, 'push', 'origin', 'main:release/main')
    process.env.GIT_COMMITTER_NAME = process.env.GIT_AUTHOR_NAME = 'tester'
    process.env.GIT_COMMITTER_EMAIL = process.env.GIT_AUTHOR_EMAIL = 'tester@example.com'
  })

  test('dry-run computes a version for pkg-a but pushes nothing', async () => {
    const result = await run('pkg-a', { dryRun: true })
    expect(result.nextRelease.version).toBe('1.0.0')
    expect(remoteTags()).toEqual([])
    expect(sh(remote, 'rev-parse', 'release/main')).toBe(sha)
  })

  test('commit touching only pkg-a releases pkg-a once and nothing for pkg-b', async () => {
    const a = await run('pkg-a')
    expect(a.nextRelease.gitTag).toBe('pkg-a-1.0.0')
    expect(remoteTags()).toEqual(['pkg-a-1', 'pkg-a-1.0.0'])
    const changelog = sh(remote, 'show', 'release/main:pkg-a/CHANGELOG.md')
    expect(changelog).toContain('first feature in a')

    const b = await run('pkg-b')
    expect(b).toBe(false)
    expect(remoteTags()).toEqual(['pkg-a-1', 'pkg-a-1.0.0'])
  })

  test('a lost race on release/main is retried and then releases', async () => {
    sh(work, 'checkout', 'main')
    commit(work, 'pkg-b/b.txt', 'feat(b): first feature in b')
    sh(work, 'push', 'origin', 'main')
    sha = sh(work, 'rev-parse', 'HEAD')

    // A rival job lands a commit on release/main while our first attempt is running.
    execFileSync('git', ['clone', '-b', 'release/main', `file://${remote}`, rival], { stdio: 'ignore' })
    sh(rival, 'config', 'user.name', 'rival')
    sh(rival, 'config', 'user.email', 'rival@example.com')
    let calls = 0
    const wrap = (real) => async (options, ctx) => {
      calls += 1
      if (calls === 1) {
        commit(rival, 'rival.txt', 'chore: rival release commit')
        sh(rival, 'push', 'origin', 'release/main')
      }
      return real(options, ctx)
    }
    const b = await run('pkg-b', { attempts: 3, wrap })
    expect(calls).toBe(2)
    expect(b.nextRelease.gitTag).toBe('pkg-b-1.0.0')
    expect(remoteTags()).toEqual(['pkg-a-1', 'pkg-a-1.0.0', 'pkg-b-1', 'pkg-b-1.0.0'])
    // The rival commit is preserved: our release commit was rebuilt on top of it.
    expect(sh(remote, 'log', '--format=%s', 'release/main')).toContain('chore: rival release commit')
    // pkg-b changelog has only b commits
    const changelog = sh(remote, 'show', 'release/main:pkg-b/CHANGELOG.md')
    expect(changelog).toContain('first feature in b')
    expect(changelog).not.toContain('feature in a')
  })
})

describe('first run: a rival job creates release/main between the existence check and the push', () => {
  test('the loser continues on the rival branch instead of failing', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mono-first-'))
    const remote = path.join(root, 'remote.git')
    const work = path.join(root, 'work')
    execFileSync('git', ['init', '--bare', '-b', 'main', remote])
    execFileSync('git', ['clone', `file://${remote}`, work], { stdio: 'ignore' })
    sh(work, 'config', 'user.name', 'tester')
    sh(work, 'config', 'user.email', 'tester@example.com')
    sh(work, 'checkout', '-b', 'main')
    fs.writeFileSync(path.join(work, 'a.txt'), 'a\n')
    sh(work, 'add', '-A')
    sh(work, 'commit', '-m', 'chore: init')
    sh(work, 'push', '-u', 'origin', 'main')
    const sha = sh(work, 'rev-parse', 'HEAD')

    const { git, gitAuth } = createGit({ repoRoot: work, token: 'unused', run: undefined, mask: () => {} })
    let raced = false
    const racingAuth = async (...args) => {
      if (args[0] === 'push' && !raced) {
        raced = true
        // The rival wins: release/main appears on the remote with its own commit on top of main.
        const rival = path.join(root, 'rival')
        execFileSync('git', ['clone', '-b', 'main', `file://${remote}`, rival], { stdio: 'ignore' })
        sh(rival, 'config', 'user.name', 'rival')
        sh(rival, 'config', 'user.email', 'rival@example.com')
        fs.writeFileSync(path.join(rival, 'rival.txt'), 'r\n')
        sh(rival, 'add', '-A')
        sh(rival, 'commit', '-m', 'chore: rival')
        sh(rival, 'push', 'origin', 'HEAD:refs/heads/release/main')
      }
      return gitAuth(...args)
    }
    const rivalHead = () => sh(remote, 'rev-parse', 'release/main')

    const { base, merged } = await syncReleaseBranch({
      git,
      gitAuth: racingAuth,
      rb: 'release/main',
      sha,
      defaultBranch: 'main',
      dryRun: false,
    })
    expect(raced).toBe(true)
    expect(base).toBe(rivalHead())
    expect(base).not.toBe(sha)
    expect(sh(work, 'rev-parse', 'HEAD')).toBe(merged)
    expect(sh(work, 'branch', '--show-current')).toBe('release/main')
    expect(fs.existsSync(path.join(work, 'rival.txt'))).toBe(true)
  })
})
