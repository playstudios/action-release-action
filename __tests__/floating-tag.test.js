import { floatingTag } from '../src/release.js'

describe('floatingTag', () => {
  test.each([
    ['v', '3.0.0', 'v3'],
    ['v', '2.2.1', 'v2'],
    ['', '1.4.0', '1'],
    ['kong-resources-', '1.4.0', 'kong-resources-1'],
    ['playai-', '12.0.1', 'playai-12'],
  ])('prefix %j version %s -> %s', (prefix, version, expected) => {
    expect(floatingTag(prefix, version)).toBe(expected)
  })

  test.each(['3.0.0-beta.1', '1.0.0-rc.2'])('prerelease %s -> null', (version) => {
    expect(floatingTag('v', version)).toBeNull()
  })
})
