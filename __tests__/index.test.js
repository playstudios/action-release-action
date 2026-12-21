import fs from 'fs'
import os from 'os'
import path from 'path'
import { jest } from '@jest/globals'

const inputs = {}
const core = {
  getInput: jest.fn((name) => inputs[name] ?? ''),
  getBooleanInput: jest.fn((name) => inputs[name] === 'true'),
  info: jest.fn(),
  debug: jest.fn(),
  warning: jest.fn(),
  setFailed: jest.fn(),
  setSecret: jest.fn(),
}
const github = {
  context: { ref: 'refs/heads/main', sha: 'abc123', payload: {}, repo: { owner: 'o', repo: 'r' } },
  getOctokit: jest.fn(),
}
const execa = jest.fn()
const assertGitVersion = jest.fn().mockResolvedValue(undefined)
const releaseDefaultBranch = jest.fn().mockResolvedValue(undefined)
const releaseOtherBranch = jest.fn().mockResolvedValue(undefined)
const realRelease = await import('../src/release.js')

jest.unstable_mockModule('@actions/core', () => core)
jest.unstable_mockModule('@actions/github', () => github)
jest.unstable_mockModule('execa', () => ({ execa }))
jest.unstable_mockModule('semantic-release', () => ({ default: jest.fn() }))
jest.unstable_mockModule('../src/git.js', () => ({
  createGit: () => ({ git: jest.fn(), gitAuth: jest.fn() }),
  assertGitVersion,
}))
jest.unstable_mockModule('../src/release.js', () => ({
  ...realRelease,
  releaseDefaultBranch,
  releaseOtherBranch,
}))

const { default: releaseActionMain } = await import('../src/index.js')

describe('input wiring in src/index.js', () => {
  let root
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'idx-'))
    fs.mkdirSync(path.join(root, 'pkg'))
    fs.writeFileSync(path.join(root, 'pkg/package.json'), '{"name":"pkg"}')
    execa.mockResolvedValue({ stdout: `${root}\n` })
  })

  beforeEach(() => {
    for (const k of Object.keys(inputs)) delete inputs[k]
    Object.assign(inputs, { 'repo-token': 'tok', 'tag-prefix': 'v', monorepo: 'false', 'dry-run': 'false' })
    github.context.ref = 'refs/heads/main'
    github.context.payload = {}
    jest.clearAllMocks()
  })

  const call = () => releaseDefaultBranch.mock.calls[0][0]
  const gitPlugin = (o) => o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/git')[1]

  test('default inputs reproduce the v2 behaviour', async () => {
    await releaseActionMain()
    expect(core.setFailed).not.toHaveBeenCalled()
    const a = call()
    expect(a.tagPrefix).toBe('v')
    expect(a.options.tagFormat).toBe('v${version}')
    expect(a.options.extends).toBeUndefined()
    expect(a.attempts).toBe(1)
    expect(a.dryRun).toBe(false)
    expect(a.workDir).toBe(root)
    expect(a.rb).toBe('release/main')
    expect(a.sha).toBe('abc123')
    expect(a.defaultBranch).toBe('main')
    expect(a.env).toMatchObject({ GITHUB_TOKEN: 'tok', GITHUB_REF: 'release/main' })
    expect(gitPlugin(a.options).assets).toEqual(['dist/**', 'CHANGELOG.md'])
  })

  test("an explicit empty tag-prefix stays empty (bare X.Y.Z tags, floating tag '1')", async () => {
    inputs['tag-prefix'] = ''
    await releaseActionMain()
    expect(core.setFailed).not.toHaveBeenCalled()
    expect(call().tagPrefix).toBe('')
    expect(call().options.tagFormat).toBe('${version}')
    expect(realRelease.floatingTag(call().tagPrefix, '1.2.3')).toBe('1')
  })

  test('a custom tag-prefix is used for the tag format', async () => {
    inputs['tag-prefix'] = 'foo-'
    await releaseActionMain()
    expect(call().tagPrefix).toBe('foo-')
    expect(call().options.tagFormat).toBe('foo-${version}')
  })

  test.each([
    ['3', 3],
    ['0', 1],
    ['-2', 1],
    ['abc', 1],
    ['', 1],
  ])('release-attempts %j is parsed as %i', async (raw, expected) => {
    inputs['release-attempts'] = raw
    await releaseActionMain()
    expect(call().attempts).toBe(expected)
  })

  test('dry-run, assets, prepare-cmd, changelog-file and git-assets are mapped', async () => {
    Object.assign(inputs, {
      'dry-run': 'true',
      assets: 'a.zip, b.zip',
      'prepare-cmd': 'echo ${nextRelease.version}',
      'changelog-file': 'docs/CHANGES.md',
      'git-assets': 'docs/CHANGES.md, Chart.yaml',
    })
    await releaseActionMain()
    const o = call().options
    expect(call().dryRun).toBe(true)
    expect(o.dryRun).toBe(true)
    expect(o.plugins.find((p) => p[0] === '@semantic-release/github')[1].assets).toEqual(['a.zip', 'b.zip'])
    expect(o.plugins.find((p) => p[0] === '@semantic-release/exec')[1].prepareCmd).toBe('echo ${nextRelease.version}')
    expect(gitPlugin(o).assets).toEqual(['docs/CHANGES.md', 'Chart.yaml'])
  })

  test.each(['v', ''])("monorepo with tag-prefix '%s' fails before releasing", async (prefix) => {
    Object.assign(inputs, { monorepo: 'true', 'working-directory': 'pkg', 'tag-prefix': prefix })
    await releaseActionMain()
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringMatching(/tag-prefix/) }),
    )
    expect(releaseDefaultBranch).not.toHaveBeenCalled()
  })

  test('monorepo with a package prefix passes and maps the working directory', async () => {
    Object.assign(inputs, { monorepo: 'true', 'working-directory': 'pkg', 'tag-prefix': 'pkg-' })
    await releaseActionMain()
    expect(core.setFailed).not.toHaveBeenCalled()
    expect(call().workDir).toBe(path.join(root, 'pkg'))
    expect(call().options.extends).toBe('semantic-release-monorepo')
    expect(call().tagPrefix).toBe('pkg-')
  })

  test.each([
    ['working-directory', '../escape'],
    ['working-directory', 'missing'],
    ['changelog-file', '../../x.md'],
    ['git-assets', '/abs'],
    ['prepare-cmd', 'echo ${nextRelease.notes}'],
    ['tag-prefix', 'a b'],
  ])('%s=%j fails before releasing', async (name, value) => {
    inputs[name] = value
    await releaseActionMain()
    expect(core.setFailed).toHaveBeenCalled()
    expect(releaseDefaultBranch).not.toHaveBeenCalled()
  })

  test('non-default branches publish as-is without validating release inputs', async () => {
    github.context.ref = 'refs/heads/feature/x'
    await releaseActionMain()
    expect(releaseOtherBranch).toHaveBeenCalledWith(expect.objectContaining({ rb: 'release/feature/x' }))
    expect(releaseDefaultBranch).not.toHaveBeenCalled()
  })
})

describe('clean', () => {
  const octokit = { rest: { git: { getRef: jest.fn(), deleteRef: jest.fn() } } }
  beforeEach(() => {
    for (const k of Object.keys(inputs)) delete inputs[k]
    Object.assign(inputs, { clean: 'true', 'repo-token': 'tok' })
    github.context.payload = { ref: 'feature', ref_type: 'branch' }
    github.getOctokit.mockReturnValue(octokit)
    jest.clearAllMocks()
    github.getOctokit.mockReturnValue(octokit)
  })

  test('a numeric 404 means the release branch does not exist and is not a failure', async () => {
    octokit.rest.git.getRef.mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }))
    await releaseActionMain()
    expect(core.setFailed).not.toHaveBeenCalled()
    expect(octokit.rest.git.deleteRef).not.toHaveBeenCalled()
    expect(core.info).toHaveBeenCalledWith('release branch of deleted branch not found')
  })

  test('other errors fail the run', async () => {
    octokit.rest.git.getRef.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }))
    await releaseActionMain()
    expect(core.setFailed).toHaveBeenCalled()
  })

  test('an existing release branch is deleted', async () => {
    octokit.rest.git.getRef.mockResolvedValue({ data: { ref: 'refs/heads/release/feature' } })
    await releaseActionMain()
    expect(octokit.rest.git.deleteRef).toHaveBeenCalledWith(expect.objectContaining({ ref: 'heads/release/feature' }))
  })
})
