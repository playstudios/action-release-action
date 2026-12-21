import fs from 'fs'

const readJson = (file) => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))
const pkg = readJson('package.json')
const lock = readJson('package-lock.json')

const EXACT = /^\d+\.\d+\.\d+$/

describe('dependency pins', () => {
  test('every runtime dependency is an exact version', () => {
    const loose = Object.entries(pkg.dependencies).filter(([, v]) => !EXACT.test(v))
    expect(loose).toEqual([])
  })

  test('semantic-release and semantic-release-monorepo are pinned as a pair', () => {
    expect(pkg.dependencies['semantic-release']).toBe('24.2.9')
    expect(pkg.dependencies['semantic-release-monorepo']).toBe('8.0.2')
  })

  test('semantic-release plugins and the preset are exact', () => {
    const names = Object.keys(pkg.dependencies).filter(
      (n) => n.startsWith('@semantic-release/') || n === 'conventional-changelog-conventionalcommits',
    )
    expect(names.length).toBeGreaterThan(0)
    for (const n of names) expect(pkg.dependencies[n]).toMatch(EXACT)
  })

  test('package-lock.json root matches package.json dependencies', () => {
    expect(lock.packages[''].dependencies).toEqual(pkg.dependencies)
  })

  test('lockfile resolves the pinned versions', () => {
    for (const [name, version] of Object.entries(pkg.dependencies)) {
      expect(lock.packages[`node_modules/${name}`]?.version).toBe(version)
    }
  })
})
