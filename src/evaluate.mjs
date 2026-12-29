import { lanes } from './evidence.mjs'

const unique = values => [...new Set(values)]
const issue = reason => ({ outcome: 'inconclusive', reason })
const problem = outcome => ['regression', 'not-fixed', 'still-broken'].includes(outcome)

function summarize(tests) {
  const count = tests.length
  if (!count || tests.some(test => !test)) return { status: 'missing', count }
  const states = unique(tests.map(t => JSON.stringify(t)))
  if (states.length !== 1) return { status: 'mixed', count }
  const { name, ...result } = tests[0]
  return { ...result, count }
}

function classify({ before, clean, upgrade, rebuild }) {
  for (const [lane, state] of Object.entries({ before, clean, upgrade, rebuild })) {
    if (state && !['pass', 'fail'].includes(state.status)) {
      return issue(`${lane}: ${state.reason ?? state.status}`)
    }
  }
  if (before.status === 'pass') {
    if ([clean, upgrade, rebuild].some(t => t?.status === 'fail')) return { outcome: 'regression' }
    return { outcome: 'guard-ok' }
  }
  if (clean.status === 'fail') {
    return before.signature === clean.signature
      ? { outcome: 'not-fixed' } : issue('clean: different failure')
  }
  if (upgrade.status === 'fail') {
    if (before.signature !== upgrade.signature) return issue('upgrade: different failure')
    return { outcome: 'still-broken', ...(rebuild?.status === 'pass' ? { rebuildOnly: true } : {}) }
  }
  if (rebuild?.status === 'fail') {
    return before.signature === rebuild.signature
      ? { outcome: 'still-broken', rebuildFailed: true } : issue('rebuild: different failure')
  }
  return { outcome: 'recovered' }
}

// The lane and version checks precede all verdicts. Do not compare results from
// different platforms, mismatched baselines, or incomplete rounds.
export function evaluate(records, { minRounds = 1 } = {}) {
  const byLane = new Map(lanes.map(lane => [lane, records.filter(r => r.lane === lane)]))
  const required = byLane.get('rebuild').length ? lanes : lanes.slice(0, 3)
  const expected = unique(records.map(r => r.round)).sort((a, b) => a - b)
  const reasons = []
  const beforeVersions = unique(byLane.get('before').map(r => r.version))
  const candidates = unique(records.filter(r => r.lane !== 'before').map(r => r.version))
  const sources = unique(records.map(r => r.report.source))
  const environments = unique(records.map(r => r.report.runtime))
  const meta = {
    source: sources[0], runtime: environments[0], from: beforeVersions[0], to: candidates[0],
    rounds: expected.length, lanes: required,
    measurements: records.filter(r => r.report.metrics).map(({ lane, round, report }) =>
      ({ lane, round, metrics: report.metrics }))
  }
  if (expected.length < minRounds) reasons.push(`Need at least ${minRounds} rounds`)
  if (expected.some((n, i) => n !== i + 1)) reasons.push('Missing round number')
  for (const lane of required) {
    const rows = byLane.get(lane)
    if (!rows.length || rows.length !== expected.length || unique(rows.map(r => r.round)).length !== expected.length) {
      reasons.push(`${lane}: missing or duplicate round`)
    }
  }
  if (beforeVersions.length !== 1 || candidates.length !== 1) reasons.push('Inconsistent versions')
  if (sources.length !== 1 || environments.length !== 1) reasons.push('Source or runtime changed')
  if (records.some(r => ['upgrade', 'rebuild'].includes(r.lane) && r.from !== beforeVersions[0])) {
    reasons.push('Upgrade did not start from the baseline version')
  }
  if (reasons.length) return { ...meta, outcome: 'inconclusive', reasons, checks: [], exitCode: 2 }

  const indexed = new Map(records.map(r => [r, new Map(r.report.tests.map(t => [t.name, t]))]))
  const names = unique(records.flatMap(r => r.report.tests.map(t => t.name))).sort()
  const checks = names.map(name => {
    const states = Object.fromEntries(required.map(lane => [
      lane, summarize(byLane.get(lane).map(r => indexed.get(r).get(name)))
    ]))
    return { name, states, ...classify(states) }
  }).sort((a, b) => Number(a.outcome === 'guard-ok') - Number(b.outcome === 'guard-ok'))
  if (!names.length) reasons.push('No tests collected')
  else if (checks.every(c => c.outcome === 'guard-ok')) reasons.push('No failing baseline test')
  const outcomes = new Set(checks.map(c => c.outcome))
  const outcome = ['regression', 'not-fixed', 'still-broken', 'inconclusive'].find(s => outcomes.has(s)) ??
    (reasons.length ? 'inconclusive' : 'recovered')
  const exitCode = problem(outcome) ? 1 : outcome === 'recovered' ? 0 : 2
  return { ...meta, outcome, reasons, checks, exitCode }
}
