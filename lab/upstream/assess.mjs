// Offline only. Check the ordinary four lanes and the independent full
// sequence on the candidate. A green in-place retry alone is insufficient.
import { isDeepStrictEqual } from 'node:util'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { loadJSON, loadCase, caseNames, receipt, saveReceipt } from '../../src/evidence.mjs'
import { evaluate } from '../../src/evaluate.mjs'
import { expectations } from './contract.mjs'
import { projects, casesFor, identityFor } from './projects.mjs'

const extra = ['parentNoIgnore', 'candidateCollision', 'candidateCollisionNoIgnore', 'candidateCollisionContent']

function requireThat(ok, why) {
  if (!ok) throw new Error(why)
}

function checkMetrics(name, m, cache) {
  requireThat(typeof m?.targetMet === 'boolean' && typeof m.preserved === 'boolean' && m.hadCache === cache,
    'Missing measurement or incorrect cache state')
  const exit = m.targetMet ? { eslint: 1, stylelint: 2, prettier: 0 }[name] : 0
  requireThat(m.cliExit === exit, 'The exit code disagrees with the measured behaviour')
}

// The raw harness already ran the entire sequence. Expose that observation to
// the general CLI without changing a byte of the versioned harness or inputs.
function repeatReceipt(plan, control) {
  const [goal, signature] = expectations[plan.project.name]
  const metrics = control.controls.candidateWarm
  return receipt({
    lane: 'repeat', version: plan.pair[1], round: control.round,
    report: { source: control.source, runtime: control.runtime, metrics, tests: [
      { name: goal, ...(metrics.targetMet ? { status: 'pass' } : { status: 'fail', signature }) },
      { name: 'other project inputs preserved', ...(metrics.preserved ? { status: 'pass' } :
        { status: 'fail', signature: 'changed-input' }) }
    ] }
  })
}

export function assess(plan, records, controls, minRounds = 1) {
  const { id, project: { name }, pair } = plan
  const original = records.filter(r => r.lane !== 'repeat')
  const result = evaluate(original, { minRounds })
  const { from, to, runtime, source, rounds, outcome } = result
  requireThat(!result.reasons.length && outcome !== 'inconclusive' &&
    result.checks.every(c => c.outcome !== 'inconclusive'), 'Incomplete or inconsistent observations')
  requireThat(result.lanes.length === 4 && controls.length === rounds, 'Missing rebuild or control')
  requireThat(isDeepStrictEqual([from, to], pair) && source === identityFor(plan), 'Different case, harness or lockfile')
  const [goal, signature] = expectations[name]
  for (const { lane, report } of original) {
    const m = report.metrics
    checkMetrics(name, m, lane === 'before' || lane === 'upgrade')
    requireThat(isDeepStrictEqual(report.tests, [
      { name: goal, ...(m.targetMet ? { status: 'pass' } : { status: 'fail', signature }) },
      { name: 'other project inputs preserved',
        ...(m.preserved ? { status: 'pass' } : { status: 'fail', signature: 'changed-input' }) }
    ]), 'Test results disagree with the measurements')
    if (lane === 'before') requireThat(!m.targetMet && m.preserved, 'Expected the isolated baseline failure')
  }
  const repeats = []
  let probes
  for (const [i, item] of controls.entries()) {
    requireThat(item.id === id && item.round === i + 1 && item.source === source &&
      item.runtime === runtime && isDeepStrictEqual(item.versions, pair), 'Mismatched control')
    const c = item.controls
    const hasProbes = name === 'prettier' && i === 0
    const keys = ['parentCold', 'candidateWarm', ...(hasProbes ? extra : [])]
    requireThat(c && isDeepStrictEqual(Object.keys(c).sort(), keys.sort()), 'Unexpected or missing control')
    for (const key of keys) checkMetrics(name, c[key], key !== 'parentCold')
    requireThat(c.parentCold.targetMet && c.parentCold.preserved, 'The parent failed without its cache')
    if (hasProbes) {
      requireThat(extra.every(k => c[k].preserved) && c.parentNoIgnore.targetMet,
        'The control without an ignored edit failed or probe inputs changed')
      probes = Object.fromEntries(extra.map(k => [k, c[k].targetMet]))
    }
    repeats.push(c.candidateWarm)
  }
  requireThat(repeats.every(m => isDeepStrictEqual(m, repeats[0])), 'The repeated sequence is unstable')
  const saved = records.filter(r => r.lane === 'repeat')
  if (saved.length) {
    requireThat(saved.length === rounds && saved.every(r => controls[r.round - 1] &&
      isDeepStrictEqual(r, repeatReceipt(plan, controls[r.round - 1]))), 'Repeat differs from control')
    const combined = evaluate(records, { minRounds, requireRepeat: true })
    requireThat(combined.recovery === outcome && combined.repeat !== 'inconclusive' &&
      (combined.repeat === 'pass') === (repeats[0].targetMet && repeats[0].preserved),
      'Repeat result does not agree with control')
  }
  const again = repeats[0].targetMet && repeats[0].preserved
  const passed = lane => records.filter(r => r.lane === lane).every(r =>
    r.report.metrics.targetMet && r.report.metrics.preserved)
  return {
    id, runtime, rounds, from, to, recovery: outcome,
    fresh: passed('clean'), inPlace: passed('upgrade'), rebuild: passed('rebuild'),
    repeat: again, ...(probes ? { probes } : {}), exitCode: result.exitCode === 0 && again ? 0 : 1
  }
}

export async function readExperiment(dir, { only, mode = 'all', minRounds = 1, saveRepeat = false } = {}) {
  requireThat(Number.isInteger(minRounds) && minRounds >= 1 && minRounds <= 10, 'Expected --min-rounds 1..10')
  requireThat(['all', 'source', 'release'].includes(mode), 'Unknown mode')
  const plans = projects.filter(p => only === undefined || p.name === only).flatMap(casesFor)
    .filter(p => mode === 'all' || (mode === 'source') === (p.mode === 'source'))
  requireThat(plans.length && isDeepStrictEqual(await caseNames(dir), plans.map(p => p.id).sort()),
    'Expected the exact case set. Match --only and --mode to the replay command.')
  const folder = join(dir, '.controls')
  requireThat((await lstat(folder)).isDirectory(), 'Expected a controls directory')
  const files = new Set(await readdir(folder))
  const rows = []
  const pending = []
  for (const plan of plans) {
    const records = await loadCase(join(dir, plan.id))
    const rounds = new Set(records.map(r => r.round)).size
    const controls = []
    for (let i = 1; i <= rounds; i++) {
      const file = plan.id + '.' + i + '.json'
      requireThat(files.delete(file), 'Missing ' + file)
      controls.push(await loadJSON(join(folder, file)))
    }
    try {
      if (saveRepeat) {
        const existing = new Set(records.filter(r => r.lane === 'repeat').map(r => r.round))
        for (const c of controls) {
          if (existing.has(c.round)) continue
          const record = repeatReceipt(plan, c)
          records.push(record)
          pending.push([join(dir, plan.id), record])
        }
      }
      rows.push(assess(plan, records, controls, minRounds))
    } catch (error) {
      throw new Error(plan.id + ' — ' + error.message)
    }
  }
  requireThat(!files.size, 'Unexpected control files')
  requireThat(rows.every(row => row.runtime === rows[0].runtime && row.rounds === rows[0].rounds),
    'Mixed environments or round counts')
  // Validate all cases before the first write. Exclusive writes also allow
  // restarting an interrupted export without replacing previous receipts.
  for (const [path, record] of pending) await saveReceipt(path, record)
  return rows
}
