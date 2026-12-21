// Decides whether the weekly dependency audit (.github/workflows/audit.yml) passes or fails.
//
// Why it exists:
// - Dependencies are pinned exactly, and Dependabot ignores semantic-release-monorepo, so
//   nothing else would report a new vulnerability in them.
// - Plain `npm audit` is too noisy to use as a gate. Most high/critical findings sit in a copy
//   of the npm CLI bundled inside @semantic-release/npm. The action never loads that plugin,
//   because it passes its own plugin list. A job that is red every week gets ignored.
//
// Rules:
// - The full audit is always written to the job summary, so nothing is hidden.
// - The gate fails only on high/critical advisories in code the action can actually load.
//   Anything that exists only under node_modules/npm/ is skipped. Moderate and lower never fail it.
// - Known, accepted issues go in .github/audit-allowlist.json. Each entry names the exact
//   advisories it covers and has an expiry date. A new advisory, or an expired entry, fails again.
// - It fails safe: if npm audit errors out (e.g. the registry can't be reached) or returns
//   unusable output, the gate fails instead of reporting a clean result.
//
// Usage: node scripts/audit-gate.js <audit.json> [allowlist.json]
// Set NPM_AUDIT_EXIT to npm's exit code. 0 and 1 are normal (1 means vulnerabilities were found);
// anything else fails the gate. Exit codes: 0 passed, 1 a reachable advisory, 2 audit or input error.
import fs from 'fs'

const GATED = new Set(['high', 'critical'])
const ORDER = ['critical', 'high', 'moderate', 'low', 'info']

// @semantic-release/npm bundles npm under node_modules/npm; the action passes an explicit plugin
// list that never loads @semantic-release/npm, so those copies are unreachable.
const isBundledNpm = (node) => node === 'node_modules/npm' || node.startsWith('node_modules/npm/')

const MAX_ADVISORIES = 3

const advisories = (vuln) => {
  const own = vuln.via.filter((v) => typeof v === 'object').map((v) => `${v.title} (${v.url})`)
  const parents = vuln.via.filter((v) => typeof v === 'string')
  const shown = own.slice(0, MAX_ADVISORIES)
  if (own.length > MAX_ADVISORIES) shown.push(`and ${own.length - MAX_ADVISORIES} more`)
  if (!own.length) shown.push(`via ${parents.join(', ')}`)
  return shown.join('; ')
}

const validDate = (d) => {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const t = new Date(`${d}T00:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d
}

/** Allowlist entries whose `expires` (YYYY-MM-DD) is today or later. Throws on a malformed entry. */
export function activeAllowlist(allowlist, now = new Date()) {
  const today = now.toISOString().slice(0, 10)
  for (const e of allowlist) {
    if (!e.package) throw new Error('allowlist entry without a package')
    if (!validDate(e.expires)) throw new Error(`allowlist entry ${e.package}: expires must be a real YYYY-MM-DD date`)
    if (e.advisories !== undefined && (!Array.isArray(e.advisories) || !e.advisories.length))
      throw new Error(`allowlist entry ${e.package}: advisories must be a non-empty array when present`)
  }
  return allowlist.filter((e) => e.expires >= today)
}

/** Throws unless the audit JSON is a real report (npm error output and partial JSON must not pass). */
export function assertReport(audit) {
  if (!audit || typeof audit !== 'object') throw new Error('audit output is not a JSON object')
  if (audit.error) throw new Error(`npm audit reported an error: ${JSON.stringify(audit.error)}`)
  if (!audit.vulnerabilities || typeof audit.vulnerabilities !== 'object' || Array.isArray(audit.vulnerabilities))
    throw new Error('audit output has no vulnerabilities object')
  if (!audit.metadata || typeof audit.metadata !== 'object') throw new Error('audit output has no metadata')
}

/** npm audit exits 0 (clean) or 1 (vulnerabilities found); anything else means the audit itself failed. */
export function assertNpmExit(code) {
  if (code === undefined || code === '') return
  if (!['0', '1'].includes(String(code))) throw new Error(`npm audit exited with code ${code}`)
}

// An entry with `advisories` only covers a package whose own advisories (GHSA id, URL or source id) are all listed.
const covers = (entry, vuln) => {
  if (!entry.advisories) return true
  const known = new Set(entry.advisories.map(String))
  return vuln.via
    .filter((v) => typeof v === 'object')
    .every((v) => known.has(String(v.source)) || known.has(v.url) || known.has(String(v.url).split('/').pop()))
}

export function evaluate(audit, allowlist = [], now = new Date()) {
  assertReport(audit)
  const active = activeAllowlist(allowlist, now)
  const result = { counts: {}, gated: [], allowed: [], unreachable: [], failing: [] }
  for (const [name, vuln] of Object.entries(audit.vulnerabilities)) {
    result.counts[vuln.severity] = (result.counts[vuln.severity] || 0) + 1
    if (!GATED.has(vuln.severity)) continue
    const entry = { name, severity: vuln.severity, nodes: vuln.nodes || [], advisories: advisories(vuln) }
    const nodes = vuln.nodes || []
    if (nodes.length > 0 && nodes.every(isBundledNpm)) result.unreachable.push(entry)
    else if (active.some((e) => e.package === name && covers(e, vuln))) result.allowed.push(entry)
    else result.failing.push(entry)
    result.gated.push(entry)
  }
  return result
}

export function summarize(result) {
  const lines = ['## npm audit (runtime dependencies)', '', '| Severity | Count |', '|---|---|']
  for (const s of ORDER) lines.push(`| ${s} | ${result.counts[s] || 0} |`)
  const rows = (title, list) => {
    if (!list.length) return
    lines.push('', `### ${title}`, '', '| Package | Severity | Path | Advisory |', '|---|---|---|---|')
    for (const e of list) {
      const cell = (t) => t.replace(/\|/g, '\\|')
      lines.push(`| ${e.name} | ${e.severity} | ${cell(e.nodes.join('<br>'))} | ${cell(e.advisories)} |`)
    }
  }
  rows('Failing: reachable high/critical, not allowlisted', result.failing)
  rows('Allowlisted (time-boxed)', result.allowed)
  if (result.unreachable.length) {
    const names = result.unreachable.map((e) => e.name).join(', ')
    lines.push(
      '',
      `Ignored (${result.unreachable.length} high/critical packages only under node_modules/npm, bundled in @semantic-release/npm and never loaded): ${names}`,
    )
  }
  lines.push('', result.failing.length ? 'Gate: FAILED' : 'Gate: passed', '')
  return lines.join('\n')
}

function main(argv) {
  const [auditPath, allowPath = '.github/audit-allowlist.json'] = argv
  if (!auditPath) throw new Error('usage: audit-gate.js <audit.json> [allowlist.json]')
  assertNpmExit(process.env.NPM_AUDIT_EXIT)
  const audit = JSON.parse(fs.readFileSync(auditPath, 'utf8'))
  const allowlist = JSON.parse(fs.readFileSync(allowPath, 'utf8'))
  const result = evaluate(audit, allowlist)
  const summary = summarize(result)
  process.stdout.write(`${summary}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
  for (const e of activeAllowlist(allowlist))
    process.stdout.write(`allowlist: ${e.package} until ${e.expires} (${e.reason})\n`)
  if (result.failing.length) {
    process.stderr.write(`audit gate failed: ${result.failing.map((e) => `${e.name} (${e.severity})`).join(', ')}\n`)
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    main(process.argv.slice(2))
  } catch (err) {
    process.stderr.write(`audit gate failed: ${err.message}\n`)
    process.exit(2)
  }
}
