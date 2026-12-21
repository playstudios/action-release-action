// Gate for `npm audit --omit=dev --json` output. Usage:
//   node scripts/audit-gate.js <audit.json> [allowlist.json]
// Writes a summary to $GITHUB_STEP_SUMMARY (when set) and exits 1 when a high/critical advisory is
// reachable and not covered by an unexpired allowlist entry. Moderate and lower never gate.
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

/** Allowlist entries whose `expires` (YYYY-MM-DD) is today or later. */
export function activeAllowlist(allowlist, now = new Date()) {
  const today = now.toISOString().slice(0, 10)
  return allowlist.filter((e) => e.package && e.expires && e.expires >= today)
}

export function evaluate(audit, allowlist = [], now = new Date()) {
  const active = new Set(activeAllowlist(allowlist, now).map((e) => e.package))
  const result = { counts: {}, gated: [], allowed: [], unreachable: [], failing: [] }
  for (const [name, vuln] of Object.entries(audit.vulnerabilities || {})) {
    result.counts[vuln.severity] = (result.counts[vuln.severity] || 0) + 1
    if (!GATED.has(vuln.severity)) continue
    const entry = { name, severity: vuln.severity, nodes: vuln.nodes, advisories: advisories(vuln) }
    if (vuln.nodes.every(isBundledNpm)) result.unreachable.push(entry)
    else if (active.has(name)) result.allowed.push(entry)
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

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) main(process.argv.slice(2))
