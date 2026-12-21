import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildOptions, validateInputs, resolveInside, DEFAULT_CHANGELOG } from '../src/options.js'

// The options object produced by v2 (src/index.js at c9f21ca) for default inputs.
const v2Options = (branch, tagPrefix = 'v', assets = '') => ({
  branches: [branch],
  releaseRules: [{ type: 'build', scope: 'deps', release: 'patch' }],
  preset: 'conventionalcommits',
  tagFormat: tagPrefix === 'v' ? 'v${version}' : `${tagPrefix}\${version}`,
  plugins: [
    '@semantic-release/commit-analyzer',
    '@semantic-release/release-notes-generator',
    ['@semantic-release/github', { assets: assets ? assets.split(',').map((a) => a.trim()) : [] }],
    '@semantic-release/changelog',
    ['@semantic-release/git', { assets: ['dist/**', 'CHANGELOG.md'] }],
  ],
})

describe('buildOptions', () => {
  test('defaults are identical to v2', () => {
    expect(buildOptions({ branch: 'release/master' })).toEqual(v2Options('release/master'))
  })

  test('v2 parity with tag prefix and assets', () => {
    expect(buildOptions({ branch: 'release/main', tagPrefix: 'kong-', assets: 'a.zip, b.zip' })).toEqual(
      v2Options('release/main', 'kong-', 'a.zip, b.zip'),
    )
  })

  test('monorepo adds extends and gitTag commit message', () => {
    const o = buildOptions({ branch: 'release/main', tagPrefix: 'pkg-', monorepo: true })
    expect(o.extends).toBe('semantic-release-monorepo')
    expect(o.tagFormat).toBe('pkg-${version}')
    const git = o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/git')
    expect(git[1].message).toBe('chore(release): ${nextRelease.gitTag} [skip ci]\n\n${nextRelease.notes}')
  })

  test('monorepo sets a per-package failTitle, non-monorepo keeps the plugin default', () => {
    const gh = (o) => o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/github')[1]
    expect(gh(buildOptions({ branch: 'b', tagPrefix: 'kong-resources-', monorepo: true })).failTitle).toBe(
      'The automated release of kong-resources is failing',
    )
    expect(gh(buildOptions({ branch: 'b', tagPrefix: 'a_', monorepo: true })).failTitle).toBe(
      'The automated release of a is failing',
    )
    expect('failTitle' in gh(buildOptions({ branch: 'b', tagPrefix: 'x-' }))).toBe(false)
  })

  test('empty tag-prefix gives bare version tags', () => {
    expect(buildOptions({ branch: 'b', tagPrefix: '' }).tagFormat).toBe('${version}')
  })

  test('non-monorepo has no extends and no custom message', () => {
    const o = buildOptions({ branch: 'b' })
    expect(o.extends).toBeUndefined()
    const git = o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/git')
    expect(git[1].message).toBeUndefined()
  })

  test('prepare-cmd inserts exec before git (and after changelog)', () => {
    const o = buildOptions({ branch: 'b', prepareCmd: 'yq -i \'.version = "${nextRelease.version}"\' Chart.yaml' })
    const names = o.plugins.map((p) => (Array.isArray(p) ? p[0] : p))
    expect(names.indexOf('@semantic-release/exec')).toBe(names.indexOf('@semantic-release/git') - 1)
    expect(names.indexOf('@semantic-release/changelog')).toBeLessThan(names.indexOf('@semantic-release/exec'))
    const exec = o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/exec')
    expect(exec[1]).toEqual({ prepareCmd: 'yq -i \'.version = "${nextRelease.version}"\' Chart.yaml' })
  })

  test('git-assets are parsed and trimmed, ignoring empties', () => {
    const o = buildOptions({ branch: 'b', gitAssets: 'CHANGELOG.md, Chart.yaml,' })
    const git = o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/git')
    expect(git[1].assets).toEqual(['CHANGELOG.md', 'Chart.yaml'])
  })

  test('changelog-file propagates to changelog plugin and default git assets', () => {
    const o = buildOptions({ branch: 'b', changelogFile: 'docs/CHANGES.md' })
    const cl = o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/changelog')
    expect(cl[1]).toEqual({ changelogFile: 'docs/CHANGES.md' })
    const git = o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/git')
    expect(git[1].assets).toEqual(['dist/**', 'docs/CHANGES.md'])
  })

  test('explicit git-assets win over changelog default', () => {
    const o = buildOptions({ branch: 'b', changelogFile: 'X.md', gitAssets: 'Chart.yaml' })
    const git = o.plugins.find((p) => Array.isArray(p) && p[0] === '@semantic-release/git')
    expect(git[1].assets).toEqual(['Chart.yaml'])
  })

  test('dry-run sets dryRun only when true', () => {
    expect(buildOptions({ branch: 'b', dryRun: true }).dryRun).toBe(true)
    expect('dryRun' in buildOptions({ branch: 'b', dryRun: false })).toBe(false)
  })

  test('default changelog constant', () => {
    expect(DEFAULT_CHANGELOG).toBe('CHANGELOG.md')
  })
})

describe('validateInputs', () => {
  let dir
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opts-'))
    fs.mkdirSync(path.join(dir, 'named'))
    fs.writeFileSync(path.join(dir, 'named/package.json'), '{"name":"named"}')
    fs.mkdirSync(path.join(dir, 'noname'))
    fs.writeFileSync(path.join(dir, 'noname/package.json'), '{}')
    fs.mkdirSync(path.join(dir, 'nopkg'))
  })

  test('non-monorepo never validates package.json', () => {
    expect(() =>
      validateInputs({ monorepo: false, tagPrefix: 'v', workDir: path.join(dir, 'nopkg'), repoRoot: dir }),
    ).not.toThrow()
  })

  test('monorepo with prefix and named package is valid', () => {
    expect(() =>
      validateInputs({ monorepo: true, tagPrefix: 'named-', workDir: path.join(dir, 'named'), repoRoot: dir }),
    ).not.toThrow()
  })

  test.each(['v', ''])("monorepo with prefix '%s' is rejected", (tagPrefix) => {
    expect(() =>
      validateInputs({ monorepo: true, tagPrefix, workDir: path.join(dir, 'named'), repoRoot: dir }),
    ).toThrow(/tag-prefix/)
  })

  test('empty prefix is fine without monorepo', () => {
    expect(() => validateInputs({ monorepo: false, tagPrefix: '', workDir: dir, repoRoot: dir })).not.toThrow()
  })

  test.each([
    'a b',
    'a;b',
    'a..b',
    'a$b',
    '${x}',
    'a`b',
    "a'b",
    'é',
    'pkg@{',
    '@{u}',
    'a~b',
    'a^b',
    'a:b',
    'a?b',
    'a*b',
    'a[b',
    'a\\b',
  ])("tag-prefix '%s' is rejected", (tagPrefix) => {
    expect(() => validateInputs({ monorepo: false, tagPrefix, workDir: dir, repoRoot: dir })).toThrow(/tag-prefix/)
  })

  test.each(['v', 'kong-', 'my.pkg_', 'team/pkg-', '', 'my-pkg@', '@scope/pkg@', 'pkg+'])(
    "tag-prefix '%s' is accepted",
    (tagPrefix) => {
      expect(() => validateInputs({ monorepo: false, tagPrefix, workDir: dir, repoRoot: dir })).not.toThrow()
    },
  )

  const prepare = (prepareCmd) => () =>
    validateInputs({ monorepo: false, tagPrefix: 'v', workDir: dir, repoRoot: dir, prepareCmd })

  test.each([
    'echo ${nextRelease.version}',
    'echo ${nextRelease.gitTag}',
    'echo ${nextRelease.type}',
    'echo ${nextRelease.name}',
    'echo ${lastRelease.version}',
    'echo ${lastRelease.gitTag}',
    'echo ${ nextRelease.version }',
    'yq -i \'.version = "${nextRelease.version}"\' Chart.yaml; echo ${nextRelease.gitTag} $HOME $VAR',
    '',
  ])('prepare-cmd %j is accepted', (cmd) => {
    expect(prepare(cmd)).not.toThrow()
  })

  test.each([
    'echo ${nextRelease.notes}',
    'echo ${nextRelease.gitHead}',
    'echo ${nextRelease.channel}',
    'echo ${nextRelease["notes"]}',
    "echo ${ nextRelease['notes'] }",
    'echo ${commits[0].message}',
    'echo ${ nextRelease.notes }',
    'echo ${config.x}',
    'echo ${branch.name}',
    'echo ${nextRelease.version.constructor}',
    'echo ${nextRelease.version}${HOME}',
    'echo <%= nextRelease.notes %>',
    'echo <%- nextRelease.notes %>',
    'echo <% const {notes}=nextRelease %>',
    'echo <% %>',
    'echo ${VAR}',
  ])('prepare-cmd %j is rejected', (cmd) => {
    expect(prepare(cmd)).toThrow(/prepare-cmd/)
  })

  test('prepare-cmd error names the rejected expression', () => {
    expect(prepare('echo ${ commits[0].message }')).toThrow(/\$\{ commits\[0\]\.message \}/)
  })

  test('repoRoot is required', () => {
    expect(() => validateInputs({ monorepo: false, tagPrefix: 'v', workDir: dir })).toThrow(/repoRoot is required/)
  })

  test.each([
    ['changelogFile', { changelogFile: '../../CHANGES.md' }],
    ['changelogFile', { changelogFile: '/etc/passwd' }],
    ['gitAssets', { gitAssets: 'CHANGELOG.md,../../x' }],
    ['gitAssets', { gitAssets: '/abs/path' }],
    ['gitAssets', { gitAssets: '!../../outside' }],
  ])('%s escaping the repository is rejected', (_n, extra) => {
    expect(() =>
      validateInputs({ monorepo: false, tagPrefix: 'v', workDir: path.join(dir, 'named'), repoRoot: dir, ...extra }),
    ).toThrow(/repository/)
  })

  test('changelog-file and git-assets inside the repo (relative to working-directory) are accepted', () => {
    expect(() =>
      validateInputs({
        monorepo: false,
        tagPrefix: 'v',
        workDir: path.join(dir, 'named'),
        repoRoot: dir,
        changelogFile: 'docs/CHANGES.md',
        gitAssets: 'dist/**, Chart.yaml, ../noname/x.md, !tmp/**',
      }),
    ).not.toThrow()
  })

  test('resolveInside rejects escapes and absolute paths', () => {
    expect(() => resolveInside(dir, path.join(dir, 'named'), '../../x', 'l')).toThrow(/inside the repository/)
    expect(() => resolveInside(dir, dir, '/x', 'l')).toThrow(/absolute/)
    expect(resolveInside(dir, path.join(dir, 'named'), '../noname', 'l')).toBe(path.join(dir, 'noname'))
    expect(() => resolveInside('', dir, 'x', 'l')).toThrow(/repoRoot is required/)
  })

  test('names starting with .. inside the repo are not false positives', () => {
    expect(resolveInside(dir, dir, '..cache/x', 'l')).toBe(path.join(dir, '..cache/x'))
    expect(() =>
      validateInputs({
        monorepo: false,
        tagPrefix: 'v',
        workDir: dir,
        repoRoot: dir,
        changelogFile: '..cache/CHANGES.md',
      }),
    ).not.toThrow()
  })

  describe('symlinks', () => {
    let repo
    let outside
    beforeAll(() => {
      const base = fs.mkdtempSync(path.join(os.tmpdir(), 'opts-link-'))
      repo = path.join(base, 'repo')
      outside = path.join(base, 'outside')
      fs.mkdirSync(repo)
      fs.mkdirSync(outside)
      fs.mkdirSync(path.join(repo, 'real'))
      fs.symlinkSync(outside, path.join(repo, 'escape'))
      fs.symlinkSync(path.join(repo, 'real'), path.join(repo, 'inside-link'))
      fs.symlinkSync(path.join(base, 'missing'), path.join(repo, 'dangling'))
    })

    test('working-directory symlinked outside the repo is rejected', () => {
      expect(() =>
        validateInputs({ monorepo: false, tagPrefix: 'v', workDir: path.join(repo, 'escape'), repoRoot: repo }),
      ).toThrow(/inside the repository/)
    })

    test('changelog-file through a symlinked parent directory (file not yet existing) is rejected', () => {
      expect(() =>
        validateInputs({
          monorepo: false,
          tagPrefix: 'v',
          workDir: repo,
          repoRoot: repo,
          changelogFile: 'escape/new/CHANGES.md',
        }),
      ).toThrow(/inside the repository/)
    })

    test('git-assets entry that is a symlink to outside is rejected', () => {
      expect(() =>
        validateInputs({ monorepo: false, tagPrefix: 'v', workDir: repo, repoRoot: repo, gitAssets: 'escape/file' }),
      ).toThrow(/inside the repository/)
    })

    test('dangling symlink is rejected', () => {
      expect(() => resolveInside(repo, repo, 'dangling', 'l')).toThrow(/cannot be resolved/)
    })

    test('symlink that stays inside the repo is accepted', () => {
      expect(() =>
        validateInputs({
          monorepo: false,
          tagPrefix: 'v',
          workDir: path.join(repo, 'inside-link'),
          repoRoot: repo,
          changelogFile: 'CHANGES.md',
        }),
      ).not.toThrow()
    })
  })

  test('monorepo with v prefix is rejected', () => {
    expect(() =>
      validateInputs({ monorepo: true, tagPrefix: 'v', workDir: path.join(dir, 'named'), repoRoot: dir }),
    ).toThrow(/tag-prefix/)
  })

  test('monorepo without package.json is rejected', () => {
    expect(() =>
      validateInputs({ monorepo: true, tagPrefix: 'x-', workDir: path.join(dir, 'nopkg'), repoRoot: dir }),
    ).toThrow(/package\.json/)
  })

  test('monorepo package.json without name is rejected', () => {
    expect(() =>
      validateInputs({ monorepo: true, tagPrefix: 'x-', workDir: path.join(dir, 'noname'), repoRoot: dir }),
    ).toThrow(/name/)
  })
})
