import { activeAllowlist, assertNpmExit, evaluate, summarize } from '../scripts/audit-gate.js'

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
    const r = evaluate({ metadata: {}, vulnerabilities: { a: vuln('moderate', ['node_modules/a']) } }, [], before)
    expect(r.failing).toEqual([])
  })

  test('reachable high fails, allowlisted passes until expiry', () => {
    const audit = { metadata: {}, vulnerabilities: { undici: vuln('high', ['node_modules/undici']) } }
    expect(evaluate(audit, allow, before).failing).toEqual([])
    expect(evaluate(audit, allow, before).allowed).toHaveLength(1)
    expect(evaluate(audit, allow, after).failing).toHaveLength(1)
    expect(evaluate(audit, [], before).failing).toHaveLength(1)
  })

  test('critical reachable fails', () => {
    const audit = { metadata: {}, vulnerabilities: { x: vuln('critical', ['node_modules/x']) } }
    expect(evaluate(audit, allow, before).failing).toHaveLength(1)
  })

  test('only advisories under node_modules/npm are unreachable', () => {
    const audit = {
      metadata: {},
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
    const audit = {
      metadata: {},
      vulnerabilities: { x: vuln('high', ['node_modules/x']), m: vuln('moderate', ['node_modules/m']) },
    }
    const text = summarize(evaluate(audit, [], before))
    expect(text).toMatch(/\| high \| 1 \|/)
    expect(text).toMatch(/\| moderate \| 1 \|/)
    expect(text).toMatch(/\| x \| high \| node_modules\/x \|/)
    expect(text).toMatch(/Gate: FAILED/)
  })

  test('fails closed on npm error output and partial reports', () => {
    expect(() => evaluate({ error: { code: 'ENOTFOUND' } }, [], before)).toThrow(/error/)
    expect(() => evaluate({ auditReportVersion: 2 }, [], before)).toThrow(/vulnerabilities/)
    expect(() => evaluate({ vulnerabilities: {} }, [], before)).toThrow(/metadata/)
    expect(() => evaluate({ metadata: {}, vulnerabilities: [] }, [], before)).toThrow(/vulnerabilities/)
    expect(evaluate({ metadata: {}, vulnerabilities: {} }, [], before).failing).toEqual([])
  })

  test('npm exit code: 0 and 1 are evaluated, 2+ fails', () => {
    expect(() => assertNpmExit('0')).not.toThrow()
    expect(() => assertNpmExit('1')).not.toThrow()
    expect(() => assertNpmExit(undefined)).not.toThrow()
    expect(() => assertNpmExit('2')).toThrow(/exited with code 2/)
    expect(() => assertNpmExit('127')).toThrow(/127/)
  })

  test('empty or missing nodes count as reachable', () => {
    const audit = { metadata: {}, vulnerabilities: { a: vuln('high', []), b: { severity: 'high', via: [] } } }
    const r = evaluate(audit, [], before)
    expect(r.unreachable).toEqual([])
    expect(r.failing.map((e) => e.name)).toEqual(['a', 'b'])
  })

  test('allowlist expires must be a real YYYY-MM-DD date', () => {
    for (const expires of ['2027-3-1', '2027-02-30', '2027-13-01', 'soon', '2027-03-31T00:00:00Z', undefined, 20270331])
      expect(() => activeAllowlist([{ package: 'undici', expires }], before)).toThrow(/expires/)
    expect(() => activeAllowlist([{ package: 'undici', expires: '2027-02-28' }], before)).not.toThrow()
  })

  test('advisories restricts an entry to the listed advisories', () => {
    const via = (id, source) => ({ title: 't', url: `https://github.com/advisories/${id}`, source })
    const list = [{ package: 'undici', expires: '2027-03-31', advisories: ['GHSA-aaaa', '1234'] }]
    const ok = {
      metadata: {},
      vulnerabilities: { undici: vuln('high', ['node_modules/undici'], [via('GHSA-aaaa', 1), 'x']) },
    }
    expect(evaluate(ok, list, before).allowed).toHaveLength(1)
    const bySource = {
      metadata: {},
      vulnerabilities: { undici: vuln('high', ['node_modules/undici'], [via('GHSA-zzzz', 1234)]) },
    }
    expect(evaluate(bySource, list, before).allowed).toHaveLength(1)
    const extra = {
      metadata: {},
      vulnerabilities: { undici: vuln('high', ['node_modules/undici'], [via('GHSA-aaaa', 1), via('GHSA-new', 9)]) },
    }
    expect(evaluate(extra, list, before).failing).toHaveLength(1)
    expect(() => activeAllowlist([{ package: 'u', expires: '2027-03-31', advisories: [] }], before)).toThrow(
      /advisories/,
    )
  })
})
