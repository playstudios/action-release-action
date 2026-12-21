import { activeAllowlist, evaluate, summarize } from '../scripts/audit-gate.js'

const vuln = (severity, nodes, via = [{ title: 't', url: 'u' }]) => ({ severity, nodes, via })
const allow = [{ package: 'undici', reason: 'r', expires: '2027-03-31' }]
const before = new Date('2026-12-21T00:00:00Z')
const after = new Date('2027-04-01T00:00:00Z')

describe('audit gate', () => {
  test('allowlist entries expire', () => {
    expect(activeAllowlist(allow, before)).toHaveLength(1)
    expect(activeAllowlist(allow, new Date('2027-03-31T12:00:00Z'))).toHaveLength(1)
    expect(activeAllowlist(allow, after)).toHaveLength(0)
  })

  test('moderate never gates', () => {
    const r = evaluate({ vulnerabilities: { a: vuln('moderate', ['node_modules/a']) } }, [], before)
    expect(r.failing).toEqual([])
  })

  test('reachable high fails, allowlisted passes until expiry', () => {
    const audit = { vulnerabilities: { undici: vuln('high', ['node_modules/undici']) } }
    expect(evaluate(audit, allow, before).failing).toEqual([])
    expect(evaluate(audit, allow, before).allowed).toHaveLength(1)
    expect(evaluate(audit, allow, after).failing).toHaveLength(1)
    expect(evaluate(audit, [], before).failing).toHaveLength(1)
  })

  test('critical reachable fails', () => {
    const audit = { vulnerabilities: { x: vuln('critical', ['node_modules/x']) } }
    expect(evaluate(audit, allow, before).failing).toHaveLength(1)
  })

  test('only advisories under node_modules/npm are unreachable', () => {
    const audit = {
      vulnerabilities: {
        npm: vuln('high', ['node_modules/npm']),
        tar: vuln('high', ['node_modules/npm/node_modules/tar']),
        mixed: vuln('high', ['node_modules/npm/node_modules/mixed', 'node_modules/mixed']),
        lookalike: vuln('high', ['node_modules/npm-evil']),
      },
    }
    const r = evaluate(audit, [], before)
    expect(r.unreachable.map((e) => e.name)).toEqual(['npm', 'tar'])
    expect(r.failing.map((e) => e.name)).toEqual(['mixed', 'lookalike'])
  })

  test('summary has counts, table and verdict', () => {
    const audit = { vulnerabilities: { x: vuln('high', ['node_modules/x']), m: vuln('moderate', ['node_modules/m']) } }
    const text = summarize(evaluate(audit, [], before))
    expect(text).toMatch(/\| high \| 1 \|/)
    expect(text).toMatch(/\| moderate \| 1 \|/)
    expect(text).toMatch(/\| x \| high \| node_modules\/x \|/)
    expect(text).toMatch(/Gate: FAILED/)
  })
})
