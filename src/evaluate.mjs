import { lanes, validateCheckName } from './evidence.mjs'

const unique = values => [...new Set(values)]
const issue = reason => ({ outcome: 'inconclusive', reason })
const priority = ['regression', 'not-fixed', 'still-broken', 'recurred', 'inconclusive']
const worst = outcomes => priority.find(s => outcomes.includes(s))
const exit = outcome => ['recovered', 'preserved'].includes(outcome) ? 0 : outcome === 'inconclusive' ? 2 : 1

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

// A cold check only exercises the final input. A repeat builds the state on
// the candidate itself and executes the entire sequence that exposed the bug.
function classifyRepeat(before, repeat) {
  if (!['pass', 'fail'].includes(repeat.status)) return issue(`repeat: ${repeat.reason ?? repeat.status}`)
  if (!['pass', 'fail'].includes(before.status)) return issue('repeat: no stable baseline')
  if (repeat.status === 'pass') return { outcome: 'pass' }
  if (before.status === 'pass') return { outcome: 'regression' }
  return before.signature === repeat.signature ? { outcome: 'recurred' } : issue('repeat: different failure')
}

// The lane and version checks precede all verdicts. Do not compare results from
// different platforms, mismatched baselines, or incomplete rounds.
export function evaluate(records, { minRounds = 1, requireRepeat = false, expect = 'recovery', requireChecks = [] } = {}) {
  if (!['recovery', 'preserved'].includes(expect)) throw new Error('Expected recovery or preserved')
  if (!Number.isInteger(minRounds) || minRounds < 1 || minRounds > 100) throw new Error('Round count must be 1–100')
  if (!Array.isArray(requireChecks) || requireChecks.length > 5000) throw new Error('Expected up to 5000 required checks')
  const pinned = unique(requireChecks.map(validateCheckName))
  const byLane = new Map(lanes.map(lane => [lane, records.filter(r => r.lane === lane)]))
  const primary = records.filter(r => r.lane !== 'repeat')
  const repeats = byLane.get('repeat')
  const withRepeat = requireRepeat || repeats.length > 0
  const required = lanes.filter(l => l !== 'repeat' && (l !== 'rebuild' || byLane.get(l).length))
  const expected = unique(primary.map(r => r.round)).sort((a, b) => a - b)
  const reasons = []
  const beforeVersions = unique(byLane.get('before').map(r => r.version))
  const candidates = unique(primary.filter(r => r.lane !== 'before').map(r => r.version))
  const sources = unique(primary.map(r => r.report.source))
  const environments = unique(primary.map(r => r.report.runtime))
  const meta = {
    ...(pinned.length ? { requiredChecks: pinned } : {}),
    source: sources[0], runtime: environments[0], from: beforeVersions[0], to: candidates[0],
    rounds: expected.length, lanes: withRepeat ? [...required, 'repeat'] : required, expect,
    measurements: records.filter(r => r.report.metrics).map(({ lane, round, report }) =>
      ({ lane, round, metrics: report.metrics }))
  }
  if (expected.length < minRounds) reasons.push(`Need at least ${minRounds} rounds`)
  if (records.some(r => !lanes.includes(r.lane))) reasons.push('Unknown lane')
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
  if (reasons.length) return { ...meta, outcome: 'inconclusive', recovery: 'inconclusive',
    repeat: withRepeat ? 'inconclusive' : 'not-tested', reasons, checks: [], exitCode: 2 }

  const indexed = new Map(records.map(r => [r, new Map(r.report.tests.map(t => [t.name, t]))]))
  const names = unique(primary.flatMap(r => r.report.tests.map(t => t.name))).sort()
  const known = new Set(names)
  // A test absent everywhere cannot be inferred from the other reports.
  // Pin critical assertions explicitly without trusting a report to define them.
  for (const name of pinned) {
    if (!known.has(name)) reasons.push('Required check absent from the primary reports: ' + name)
  }
  const repeatIssues = []
  if (withRepeat) {
    if (repeats.length !== expected.length || unique(repeats.map(r => r.round)).length !== expected.length ||
        repeats.some(r => !expected.includes(r.round))) repeatIssues.push('repeat: missing or duplicate round')
    if (repeats.some(r => r.version !== meta.to || r.from !== undefined ||
        r.report.source !== meta.source || r.report.runtime !== meta.runtime)) {
      repeatIssues.push('repeat: incompatible version, source or runtime')
    }
    if (repeats.some(r => r.report.tests.some(t => !known.has(t.name)))) repeatIssues.push('repeat: different test suite')
  }
  const checks = names.map(name => {
    const states = Object.fromEntries(required.map(lane => [
      lane, summarize(byLane.get(lane).map(r => indexed.get(r).get(name)))
    ]))
    // A failure that already existed cannot be evidence of lost behaviour.
    // Still evaluate other checks with their own passing baselines.
    const invalidBaseline = expect === 'preserved' && states.before.status !== 'pass'
    const base = invalidBaseline ? issue('before: expected pass') : classify(states)
    if (!withRepeat) return { name, states, ...base }
    states.repeat = repeatIssues.length ? { status: 'missing', count: repeats.length }
      : summarize(repeats.map(r => indexed.get(r).get(name)))
    const again = invalidBaseline ? { outcome: 'inconclusive' } : classifyRepeat(states.before, states.repeat)
    const outcome = worst([base.outcome, again.outcome]) ?? base.outcome
    const reason = [base.reason, !repeatIssues.length && again.reason].filter(Boolean).join(' · ')
    return { name, states, ...base, recovery: base.outcome, repeat: again.outcome, outcome,
      ...(reason ? { reason } : {}) }
  }).sort((a, b) => Number(a.outcome === 'guard-ok') - Number(b.outcome === 'guard-ok'))
  if (!names.length) reasons.push('No tests collected')
  else if (expect === 'preserved') {
    if (checks.some(c => c.states.before.status !== 'pass')) reasons.push('Preservation requires a passing baseline')
  } else if (checks.every(c => c.states.before.status === 'pass' && (c.recovery ?? c.outcome) !== 'regression')) {
    reasons.push('No failing baseline test')
  }
  const recovery = worst(checks.map(c => c.recovery ?? c.outcome)) ??
    (reasons.length ? 'inconclusive' : expect === 'preserved' ? 'preserved' : 'recovered')
  const repeat = !withRepeat ? 'not-tested' : !names.length || repeatIssues.length
    ? 'inconclusive' : worst(checks.map(c => c.repeat)) ?? 'pass'
  reasons.push(...repeatIssues)
  const outcome = worst([recovery, repeat]) ?? recovery
  return { ...meta, outcome, recovery, repeat, reasons, checks, exitCode: exit(outcome) }
}
